import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { DashboardMetrics } from '@/lib/rcm/types';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    let claims = db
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

    let patients = db.prepare(`SELECT * FROM patients ORDER BY created_at DESC`).all() as Array<Record<string, unknown>>;
    let policies = db
      .prepare(
        `SELECT ip.*, pay.name AS payer_name, pay.plan_type
         FROM insurance_policies ip
         JOIN payers pay ON pay.id = ip.payer_id
         ORDER BY ip.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const providers = db.prepare(`SELECT * FROM providers ORDER BY name ASC`).all();
    let encounters = db
      .prepare(
        `SELECT e.*, p.first_name || ' ' || p.last_name AS patient_name, prv.name AS provider_name
         FROM encounters e
         JOIN patients p ON p.id = e.patient_id
         JOIN providers prv ON prv.id = e.provider_id
         ORDER BY e.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    // Use ONLY live Epic/Availity patients & encounters from FastAPI backend when available
    const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8080';
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      const [livePatRes, liveEncRes, liveInsRes] = await Promise.all([
        fetch(`${backendUrl}/api/patients`, { signal: AbortSignal.timeout(5000), cache: 'no-store' }),
        fetch(`${backendUrl}/api/encounters`, { signal: AbortSignal.timeout(5000), cache: 'no-store' }),
        fetch(`${backendUrl}/api/insurance`, { signal: AbortSignal.timeout(5000), cache: 'no-store' }),
      ]);
      if (livePatRes.ok) {
        const livePatJson = await livePatRes.json();
        const livePatients = (Array.isArray(livePatJson) ? livePatJson : livePatJson?.items || []) as Array<Record<string, unknown>>;
        if (livePatients.length > 0) {
          let insertPat: ReturnType<typeof db.prepare> | null = null;
          try {
            insertPat = db.prepare(
              `INSERT OR IGNORE INTO patients (id, patient_code, first_name, last_name, dob, gender, address_line1, city, state, zip, phone, email, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            );
          } catch {
            insertPat = null;
          }
          patients = livePatients.map((lp) => {
            const row = {
              id: lp.id,
              patient_code: lp.external_ehr_patient_id || lp.mrn || lp.fhir_id || String(lp.id).slice(0, 8),
              first_name: lp.first_name || '',
              last_name: lp.last_name || '',
              dob: lp.date_of_birth || lp.dob || lp.birth_date || '1980-01-01',
              source: lp.source || 'EPIC_FHIR',
              created_at: lp.created_at || new Date().toISOString(),
            };
            try {
              insertPat?.run(
                row.id,
                row.patient_code,
                row.first_name,
                row.last_name,
                row.dob,
                lp.gender || 'unknown',
                lp.address || '123 Epic Way',
                lp.city || 'Madison',
                lp.state || 'WI',
                lp.postal_code || '53703',
                lp.phone || '555-0100',
                lp.email || '',
                row.created_at
              );
            } catch {
              // ignore sqlite sync error
            }
            return row;
          });
          const livePatIds = new Set(patients.map((p) => String(p.id)));
          claims = claims.filter((c) => livePatIds.has(String(c.patient_id)));
          metrics.deniedClaims = claims.filter((c) => c.status === 'denied').length;
          metrics.awaitingHumanApproval = claims.filter((c) => c.status === 'awaiting_human_approval').length;
          metrics.totalClaims = claims.length;
        }
      }
      if (liveEncRes.ok) {
        const liveEncJson = await liveEncRes.json();
        const liveEncounters = (Array.isArray(liveEncJson) ? liveEncJson : liveEncJson?.items || []) as Array<Record<string, unknown>>;
        if (liveEncounters.length > 0) {
          const insertEnc = db.prepare(
            `INSERT OR IGNORE INTO encounters (id, encounter_code, patient_id, provider_id, date_of_service, place_of_service, primary_diagnosis, clinical_notes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          encounters = liveEncounters.map((le) => {
            const row = {
              id: le.id,
              encounter_code: le.title || le.encounter_type || le.reason || le.encounter_code || le.external_ehr_encounter_id || `ENC-${String(le.id).slice(0, 6).toUpperCase()}`,
              patient_id: le.patient_id,
              provider_id: le.provider_id || (providers[0] as Record<string, unknown> | undefined)?.id || '',
              date_of_service: le.date_of_service || le.encounter_date || le.service_date || new Date().toISOString().slice(0, 10),
              encounter_date: le.date_of_service || le.encounter_date || le.service_date || new Date().toISOString().slice(0, 10),
              place_of_service: le.place_of_service || le.encounter_type || '11 - Office',
              primary_diagnosis: le.primary_diagnosis || le.icd10_code || 'Z00.00',
              clinical_notes: le.clinical_notes || le.reason || 'Live Epic FHIR Encounter',
              patient_name: le.patient_name || 'Live Patient',
              provider_name: le.provider_name || 'Attending Provider',
              created_at: le.created_at || new Date().toISOString(),
            };
            try {
              insertEnc.run(
                row.id,
                row.encounter_code,
                row.patient_id,
                row.provider_id,
                row.date_of_service,
                row.place_of_service,
                row.primary_diagnosis,
                row.clinical_notes,
                row.created_at
              );
            } catch {
              // ignore sqlite sync error
            }
            return row;
          });
          const livePatIds = new Set(patients.map((p) => String(p.id)));
          claims = claims.filter((c) => livePatIds.has(String(c.patient_id)));
          metrics.deniedClaims = claims.filter((c) => c.status === 'denied').length;
          metrics.awaitingHumanApproval = claims.filter((c) => c.status === 'awaiting_human_approval').length;
          metrics.totalClaims = claims.length;
        }
      }
      if (liveInsRes.ok) {
        const liveInsJson = await liveInsRes.json();
        const livePolicies = (Array.isArray(liveInsJson) ? liveInsJson : liveInsJson?.items || []) as Array<Record<string, unknown>>;
        // Also fetch per-patient insurance for all live patients so none are missed by pagination
        if (patients.length > 0) {
          const perPatIns = await Promise.all(
            patients.map(async (p) => {
              try {
                const r = await fetch(`${backendUrl}/api/insurance?patient_id=${encodeURIComponent(String(p.id))}`, {
                  signal: AbortSignal.timeout(3000),
                  cache: 'no-store',
                });
                if (!r.ok) return [];
                const j = await r.json();
                return (Array.isArray(j) ? j : j?.items || []) as Array<Record<string, unknown>>;
              } catch {
                return [];
              }
            })
          );
          const seenPolIds = new Set(livePolicies.map((lp) => String(lp.id)));
          for (const arr of perPatIns) {
            for (const lp of arr) {
              if (!seenPolIds.has(String(lp.id))) {
                seenPolIds.add(String(lp.id));
                livePolicies.push(lp);
              }
            }
          }
        }
        if (livePolicies.length > 0) {
          const fallbackPayerId = (payers[0] as Record<string, unknown> | undefined)?.id || 'payer-aetna';
          let insertPol: ReturnType<typeof db.prepare> | null = null;
          try {
            insertPol = db.prepare(
              `INSERT OR IGNORE INTO insurance_policies (id, patient_id, payer_id, priority, member_id, group_number, subscriber_name, relationship, coverage_start, coverage_end, copay_amount, deductible_remaining, coinsurance_pct, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            );
          } catch {
            insertPol = null;
          }
          policies = livePolicies.map((lp) => {
            const payerExists = payers.some((py) => String((py as Record<string, unknown>).id) === String(lp.payer_id));
            const resolvedPayerId = payerExists ? lp.payer_id : fallbackPayerId;
            const row = {
              id: lp.id,
              patient_id: lp.patient_id,
              payer_id: resolvedPayerId,
              payer_name: lp.payer_name || lp.policy_type || 'Epic Payer',
              plan_type: lp.policy_type || 'commercial',
              member_id: lp.member_id || '',
              group_number: lp.group_number || '',
              coverage_priority: lp.is_primary ? 'primary' : 'secondary',
              status: lp.coverage_status || (lp.is_active ? 'active' : 'inactive'),
              created_at: lp.created_at || new Date().toISOString(),
            };
            try {
              insertPol?.run(
                row.id,
                row.patient_id,
                row.payer_id,
                row.coverage_priority,
                row.member_id,
                row.group_number,
                'Self',
                'self',
                lp.coverage_start_date || '2026-01-01',
                lp.coverage_end_date || '2026-12-31',
                Number(lp.copay_amount || 30),
                Number(lp.deductible_remaining || 0),
                Number(lp.coinsurance_pct || 20),
                row.status,
                row.created_at
              );
            } catch {
              // ignore sqlite sync error
            }
            return row;
          });
          const livePatIds = new Set(patients.map((p) => String(p.id)));
          claims = claims.filter((c) => livePatIds.has(String(c.patient_id)));
          metrics.deniedClaims = claims.filter((c) => c.status === 'denied').length;
          metrics.awaitingHumanApproval = claims.filter((c) => c.status === 'awaiting_human_approval').length;
          metrics.totalClaims = claims.length;
        }
      }
    } catch {
      // Backend offline or timeout; continue with SQLite data
    }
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
