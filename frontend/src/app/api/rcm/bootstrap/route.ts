import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { DashboardMetrics } from '@/lib/rcm/types';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const claims = db
      .prepare(
        `SELECT c.*, p.first_name || ' ' || p.last_name AS patient_name, p.patient_code,
                pay.name AS payer_name, pay.payer_code, prv.name AS provider_name,
                pol.member_id, pol.status AS policy_status
         FROM claims c
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         JOIN providers prv ON prv.id = c.provider_id
         JOIN insurance_policies pol ON pol.id = c.insurance_policy_id
         ORDER BY c.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const appeals = db.prepare(`SELECT * FROM appeal_cases`).all() as Array<Record<string, unknown>>;
    const reviews = db.prepare(`SELECT * FROM human_reviews`).all() as Array<Record<string, unknown>>;
    const corrected = db.prepare(`SELECT * FROM corrected_claims`).all() as Array<Record<string, unknown>>;
    const denials = db
      .prepare(
        `SELECT d.*, da.recommended_action, da.potential_recovery
         FROM denials d
         LEFT JOIN denial_analyses da ON da.denial_id = d.id`
      )
      .all() as Array<Record<string, unknown>>;
    const attempts = db.prepare(`SELECT * FROM submission_attempts`).all() as Array<Record<string, unknown>>;
    const retries = db.prepare(`SELECT * FROM retry_history`).all() as Array<Record<string, unknown>>;

    const countStatus = (st: string) => claims.filter((c) => c.status === st).length;

    const totalBilledAmount = claims.reduce((s, c) => s + Number(c.total_billed_amount || 0), 0);
    const totalDeniedAmount = claims.reduce((s, c) => s + Number(c.denied_amount || 0), 0);
    const actualRecoveredAmount = claims.reduce((s, c) => s + Number(c.recovered_amount || 0), 0);
    const totalPaidAmount = claims.reduce((s, c) => s + Number(c.paid_amount || 0), 0);
    const totalPatResp = claims.reduce((s, c) => s + Number(c.patient_responsibility || 0), 0);

    const potentialRecovery = denials
      .filter((d) => d.recommended_action !== 'WRITE_OFF')
      .reduce((s, d) => s + Number(d.potential_recovery ?? d.denied_amount ?? 0), 0);

    // Lifecycle distribution
    const statusMap = new Map<string, { count: number; amount: number }>();
    for (const c of claims) {
      const st = String(c.status);
      const prev = statusMap.get(st) || { count: 0, amount: 0 };
      statusMap.set(st, { count: prev.count + 1, amount: prev.amount + Number(c.total_billed_amount || 0) });
    }
    const lifecycleDistribution = Array.from(statusMap.entries()).map(([label, v]) => ({
      label,
      count: v.count,
      amount: Number(v.amount.toFixed(2)),
    }));

    // Denial categories
    const catMap = new Map<string, { count: number; amount: number }>();
    for (const d of denials) {
      const cat = String(d.denial_category);
      const prev = catMap.get(cat) || { count: 0, amount: 0 };
      catMap.set(cat, { count: prev.count + 1, amount: prev.amount + Number(d.denied_amount || 0) });
    }
    const denialCategories = Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      count: v.count,
      amount: Number(v.amount.toFixed(2)),
    }));

    // Payer trends
    const payers = db.prepare(`SELECT * FROM payers ORDER BY name ASC`).all() as Array<Record<string, unknown>>;
    const payerDenialTrends = payers.map((py) => {
      const pClaims = claims.filter((c) => c.payer_id === py.id);
      const denied = pClaims.filter((c) => Number(c.denied_amount || 0) > 0 || ['denied', 'awaiting_human_approval', 'appeal_approved', 'appeal_rejected'].includes(String(c.status))).length;
      const paid = pClaims.filter((c) => ['paid', 'partially_paid', 'reconciled', 'closed'].includes(String(c.status))).length;
      return {
        payer: String(py.payer_code),
        total: pClaims.length,
        denied,
        paid,
        denialRate: pClaims.length > 0 ? Math.round((denied / pClaims.length) * 100) : 0,
      };
    });

    const failureMap = new Map<string, { count: number; retried: number }>();
    for (const a of attempts.filter((x) => x.status === 'failed')) {
      const key = `${a.failure_type || 'unknown'}:${a.error_code || 'ERR'}`;
      const prev = failureMap.get(key) || { count: 0, retried: 0 };
      const hasRetry = retries.some((r) => r.submission_attempt_id === a.id);
      failureMap.set(key, { count: prev.count + 1, retried: prev.retried + (hasRetry ? 1 : 0) });
    }

    const metrics: DashboardMetrics = {
      totalClaims: claims.length,
      draftClaims: countStatus('draft') + countStatus('scrubbed_pass') + countStatus('scrubbed_fail'),
      submittedClaims: countStatus('submitted') + countStatus('resubmitted') + countStatus('pending'),
      acceptedClaims: countStatus('accepted'),
      rejectedClaims: countStatus('rejected'),
      paidClaims: countStatus('paid') + countStatus('reconciled') + countStatus('closed'),
      partiallyPaidClaims: countStatus('partially_paid'),
      deniedClaims: countStatus('denied') + countStatus('additional_info_requested'),
      correctedClaims: corrected.length,
      appealsDrafted: appeals.length,
      awaitingHumanApproval: reviews.filter((r) => r.decision === 'pending').length,
      appealsSubmitted: appeals.filter((a) => ['submitted', 'approved', 'partially_approved', 'rejected'].includes(String(a.status))).length,
      appealsApproved: appeals.filter((a) => a.status === 'approved' || a.status === 'partially_approved').length,
      appealsRejected: appeals.filter((a) => a.status === 'rejected').length,
      technicalFailures: attempts.filter((a) => a.failure_type === 'technical').length,
      totalBilledAmount: Number(totalBilledAmount.toFixed(2)),
      totalDeniedAmount: Number(totalDeniedAmount.toFixed(2)),
      potentialRecovery: Number(potentialRecovery.toFixed(2)),
      actualRecoveredAmount: Number(actualRecoveredAmount.toFixed(2)),
      lifecycleDistribution,
      denialCategories,
      payerDenialTrends,
      appealOutcomes: {
        approved: appeals.filter((a) => a.status === 'approved').length,
        partiallyApproved: appeals.filter((a) => a.status === 'partially_approved').length,
        rejected: appeals.filter((a) => a.status === 'rejected').length,
        pending: appeals.filter((a) => ['draft', 'awaiting_human_approval', 'submitted'].includes(String(a.status))).length,
      },
      correctedClaimStats: {
        total: corrected.length,
        accepted: corrected.filter((c) => c.status === 'accepted').length,
        paid: corrected.filter((c) => c.status === 'paid' || c.status === 'reconciled').length,
        pending: corrected.filter((c) => c.status === 'draft' || c.status === 'awaiting_human_approval').length,
      },
      financialRecovery: {
        billed: Number(totalBilledAmount.toFixed(2)),
        initialPaid: Number(Math.max(0, totalPaidAmount - actualRecoveredAmount).toFixed(2)),
        denied: Number(totalDeniedAmount.toFixed(2)),
        recovered: Number(actualRecoveredAmount.toFixed(2)),
        patientResp: Number(totalPatResp.toFixed(2)),
      },
      failureAnalysis: Array.from(failureMap.entries()).map(([type, v]) => ({
        type,
        count: v.count,
        retried: v.retried,
      })),
    };

    const patients = db.prepare(`SELECT * FROM patients ORDER BY created_at DESC`).all();
    const policies = db
      .prepare(
        `SELECT ip.*, pay.name AS payer_name, pay.plan_type
         FROM insurance_policies ip
         JOIN payers pay ON pay.id = ip.payer_id
         ORDER BY ip.created_at DESC`
      )
      .all();
    const providers = db.prepare(`SELECT * FROM providers ORDER BY name ASC`).all();
    const encounters = db
      .prepare(
        `SELECT e.*, p.first_name || ' ' || p.last_name AS patient_name, prv.name AS provider_name
         FROM encounters e
         JOIN patients p ON p.id = e.patient_id
         JOIN providers prv ON prv.id = e.provider_id
         ORDER BY e.created_at DESC`
      )
      .all();
    const payerPolicies = db
      .prepare(
        `SELECT pp.*, pay.name AS payer_name FROM payer_policies pp JOIN payers pay ON pay.id = pp.payer_id`
      )
      .all();
    const scenarios = db.prepare(`SELECT * FROM demo_scenarios ORDER BY scenario_number ASC`).all();
    const settings = db.prepare(`SELECT * FROM app_settings`).all();

    return NextResponse.json({
      metrics,
      claims,
      patients,
      payers,
      policies,
      providers,
      encounters,
      payerPolicies,
      scenarios,
      settings,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
