import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, addTimelineEvent, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded, createAppealAndQueueReview } from '@/lib/rcm/seed';
import { runClaimScrub } from '@/lib/rcm/scrubber';
import {
  postPaymentAndReconcile,
  simulatePayerAdjudication,
  submitClaimToMockPayer,
} from '@/lib/rcm/simulator';
import { analyzeDenialWithAI } from '@/lib/rcm/ai-engine';
import { AiRecommendedAction, DenialCategory, SimulatorOutcome } from '@/lib/rcm/types';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const { id } = await context.params;
    const body = await req.json();
    const { action } = body as { action: string };
    const ts = nowIso();

    const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!claim) return NextResponse.json({ error: 'Claim not found' }, { status: 404 });

    if (action === 'scrub') {
      const scrub = runClaimScrub(db, id);
      const valId = genId('val');
      db.prepare(
        `INSERT INTO claim_validations (id, claim_id, version_number, passed, error_count, warning_count, checks_json, validated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(valId, id, claim.current_version, scrub.passed ? 1 : 0, scrub.error_count, scrub.warning_count, JSON.stringify(scrub.checks), ts);

      const nextStatus = scrub.passed ? 'scrubbed_pass' : 'scrubbed_fail';
      db.prepare(`UPDATE claims SET status = ?, updated_at = ? WHERE id = ?`).run(nextStatus, ts, id);

      addTimelineEvent(db, {
        claimId: id,
        stepName: 'Claim Scrubbed',
        status: scrub.passed ? 'passed' : 'failed',
        actor: 'Claim Scrubbing Engine',
        referenceId: valId,
        summary: scrub.passed
          ? `Passed all checks (${scrub.warning_count} warning(s)). Ready for submission.`
          : `Failed with ${scrub.error_count} error(s) and ${scrub.warning_count} warning(s).`,
      });
      addAuditLog(db, {
        claimId: id,
        entityType: 'claim_validation',
        entityId: valId,
        action: `claim_scrubbed_${scrub.passed ? 'pass' : 'fail'}`,
        actor: 'Claim Scrubbing Engine',
        details: { error_count: scrub.error_count, warning_count: scrub.warning_count },
      });

      return NextResponse.json({ validationId: valId, scrub, status: nextStatus });
    }

    if (action === 'submit') {
      const outcome = (body.configured_outcome || 'claim_accepted') as SimulatorOutcome;
      const res = submitClaimToMockPayer(db, {
        claimId: id,
        configuredOutcome: outcome,
        actor: String(body.actor || 'Billing Coordinator'),
        idempotencyKey: body.idempotency_key ? String(body.idempotency_key) : undefined,
      });
      return NextResponse.json(res);
    }

    if (action === 'adjudicate') {
      const outcome = (body.outcome || 'claim_paid') as SimulatorOutcome;
      const denialCategory = body.denial_category as DenialCategory | undefined;
      const res = await simulatePayerAdjudication(db, {
        claimId: id,
        outcome,
        denialCategory,
        partialPayRatio: body.partial_pay_ratio ? Number(body.partial_pay_ratio) : undefined,
        actor: String(body.actor || 'Payer Adjudication Simulator'),
      });
      return NextResponse.json(res);
    }

    if (action === 'reanalyze_denial') {
      const denialId = String(body.denial_id);
      const aiOut = await analyzeDenialWithAI(db, denialId);
      const analysisId = genId('ana');
      db.prepare(
        `INSERT INTO denial_analyses
         (id, denial_id, claim_id, root_cause, validity_assessment, recommended_action, confidence_score, reasoning_summary, plain_english_explanation, missing_info_json, conflicting_info_json, supporting_evidence_json, potential_recovery, ai_mode, analyzed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        analysisId,
        denialId,
        id,
        aiOut.root_cause,
        aiOut.validity_assessment,
        aiOut.recommended_action,
        aiOut.confidence_score,
        aiOut.reasoning_summary,
        aiOut.plain_english_explanation,
        JSON.stringify(aiOut.missing_info),
        JSON.stringify(aiOut.conflicting_info),
        JSON.stringify(aiOut.supporting_evidence),
        aiOut.potential_recovery,
        aiOut.ai_mode,
        ts
      );
      addAuditLog(db, {
        claimId: id,
        entityType: 'denial_analysis',
        entityId: analysisId,
        action: 'ai_denial_reanalyzed',
        actor: `AI Engine (${aiOut.ai_mode})`,
        details: { recommended_action: aiOut.recommended_action },
      });
      return NextResponse.json({ analysisId, analysis: aiOut });
    }

    if (action === 'override_ai') {
      const analysisId = String(body.analysis_id);
      const overrideAction = String(body.override_action) as AiRecommendedAction;
      const reason = String(body.override_reason || 'Specialist clinical/billing determination');
      db.prepare(`UPDATE denial_analyses SET human_override_action = ?, override_reason = ? WHERE id = ?`).run(
        overrideAction,
        reason,
        analysisId
      );
      addTimelineEvent(db, {
        claimId: id,
        stepName: 'AI Decision Overridden',
        status: 'overridden',
        actor: String(body.actor || 'RCM Specialist'),
        referenceId: analysisId,
        summary: `Human specialist overrode AI recommendation to ${overrideAction}: ${reason}`,
      });
      addAuditLog(db, {
        claimId: id,
        entityType: 'denial_analysis',
        entityId: analysisId,
        action: 'ai_recommendation_overridden',
        actor: String(body.actor || 'RCM Specialist'),
        details: { overrideAction, reason },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'create_corrected_claim') {
      // Preserve original claim untouched; create new corrected claim record & version
      const lines = db
        .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ? ORDER BY line_number ASC`)
        .all(id, claim.current_version) as Array<Record<string, unknown>>;

      const newClaimId = genId('clm');
      const baseCorrNumber = `${claim.claim_number}-C${Number(claim.current_version) + 1}`;
      const existingCorr = db.prepare(`SELECT id FROM claims WHERE claim_number = ?`).get(baseCorrNumber);
      const corrNumber = existingCorr ? `${baseCorrNumber}-${Date.now().toString().slice(-3)}` : baseCorrNumber;
      const origIcn = String(claim.payer_claim_control_number || body.original_icn || 'ICN-ORIG-REF');
      const newLines = Array.isArray(body.line_items) ? body.line_items : lines;
      const newIcd = Array.isArray(body.icd10_codes)
        ? body.icd10_codes
        : body.icd10_codes
          ? String(body.icd10_codes).split(',').map((s) => s.trim()).filter(Boolean)
          : JSON.parse(String(claim.icd10_codes || '[]'));
      const newAuth = body.authorization_number !== undefined ? String(body.authorization_number) : String(claim.authorization_number || '');
      const newPayerId = String(body.payer_id || claim.payer_id);
      const newPolicyId = String(body.insurance_policy_id || claim.insurance_policy_id);
      const newDos = String(body.date_of_service || claim.date_of_service);
      const totalBilled = Number(
        newLines.reduce((s: number, l: Record<string, unknown>) => s + Number(l.units || 1) * Number(l.charge_amount || 0), 0).toFixed(2)
      );

      // Update member ID if corrected
      if (body.member_id) {
        db.prepare(`UPDATE insurance_policies SET member_id = ?, status = 'active' WHERE id = ?`).run(
          String(body.member_id),
          newPolicyId
        );
      }

      db.prepare(
        `INSERT INTO claims
         (id, claim_number, patient_id, insurance_policy_id, secondary_policy_id, payer_id, provider_id, billing_provider_id, encounter_id, claim_format, frequency_code, original_claim_id, payer_claim_control_number, place_of_service, date_of_service, icd10_codes, authorization_number, total_billed_amount, remaining_balance, status, current_version, scenario_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '7', ?, ?, ?, ?, ?, ?, ?, ?, 'scrubbed_pass', 1, ?, ?, ?)`
      ).run(
        newClaimId,
        corrNumber,
        claim.patient_id,
        newPolicyId,
        claim.secondary_policy_id,
        newPayerId,
        claim.provider_id,
        claim.billing_provider_id,
        claim.encounter_id,
        claim.claim_format,
        id,
        origIcn,
        claim.place_of_service,
        newDos,
        JSON.stringify(newIcd),
        newAuth,
        totalBilled,
        totalBilled,
        claim.scenario_id,
        ts,
        ts
      );

      newLines.forEach((l: Record<string, unknown>, idx: number) => {
        const units = Number(l.units || 1);
        const charge = Number(l.charge_amount || 0);
        db.prepare(
          `INSERT INTO claim_line_items (id, claim_id, version_number, line_number, cpt_code, modifiers, diagnosis_pointers, description, service_date, place_of_service, units, charge_amount, total_charge)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          genId('cli'),
          newClaimId,
          idx + 1,
          String(l.cpt_code || ''),
          String(l.modifiers || ''),
          String(l.diagnosis_pointers || 'A'),
          String(l.description || 'Corrected Service'),
          String(l.service_date || newDos),
          String(l.place_of_service || claim.place_of_service),
          units,
          charge,
          Number((units * charge).toFixed(2))
        );
      });

      const changedFields = body.changed_fields || [
        { field: 'frequency_code', original: claim.frequency_code, corrected: '7 (Replacement/Corrected)', reason: String(body.correction_reason || 'Billing correction') },
      ];

      const corrId = genId('cor');
      db.prepare(
        `INSERT INTO corrected_claims (id, original_claim_id, corrected_claim_id, denial_id, frequency_code, payer_original_icn, correction_reason, changed_fields_json, status, created_at)
         VALUES (?, ?, ?, ?, '7', ?, ?, ?, 'scrubbed_pass', ?)`
      ).run(
        corrId,
        id,
        newClaimId,
        body.denial_id ? String(body.denial_id) : null,
        origIcn,
        String(body.correction_reason || 'Corrected coding / subscriber details'),
        JSON.stringify(changedFields),
        ts
      );

      // Run scrub on corrected claim
      const scrub = runClaimScrub(db, newClaimId);
      db.prepare(
        `INSERT INTO claim_validations (id, claim_id, version_number, passed, error_count, warning_count, checks_json, validated_at)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?)`
      ).run(genId('val'), newClaimId, scrub.passed ? 1 : 0, scrub.error_count, scrub.warning_count, JSON.stringify(scrub.checks), ts);

      // Queue mandatory Human Review for the corrected claim
      const reviewId = genId('rev');
      db.prepare(
        `INSERT INTO human_reviews (id, claim_id, denial_id, target_type, target_id, ai_recommendation, potential_recovery, risk_indicators_json, missing_info_json, decision, created_at)
         VALUES (?, ?, ?, 'corrected_claim', ?, 'CORRECTED_CLAIM', ?, ?, ?, 'pending', ?)`
      ).run(
        reviewId,
        newClaimId,
        body.denial_id ? String(body.denial_id) : null,
        corrId,
        totalBilled,
        JSON.stringify(scrub.passed ? ['Verify Frequency 7 & Original ICN reference'] : ['Scrub warnings/errors detected on corrected claim']),
        JSON.stringify([]),
        ts
      );

      // Copy timeline baseline + add event on both claims
      addTimelineEvent(db, {
        claimId: id,
        stepName: 'Corrected Claim Created',
        status: 'corrected_draft',
        actor: String(body.actor || 'Billing Specialist'),
        referenceId: corrNumber,
        summary: `Created Corrected Claim ${corrNumber} (Freq 7, Ref ICN ${origIcn}); original claim preserved.`,
      });
      addTimelineEvent(db, {
        claimId: newClaimId,
        stepName: 'Corrected Claim Created',
        status: 'scrubbed_pass',
        actor: String(body.actor || 'Billing Specialist'),
        referenceId: corrNumber,
        summary: `Replacement claim for ${claim.claim_number} (ICN ${origIcn}) queued for Human Review.`,
      });
      addAuditLog(db, {
        claimId: newClaimId,
        entityType: 'corrected_claim',
        entityId: corrId,
        action: 'corrected_claim_created',
        actor: String(body.actor || 'Billing Specialist'),
        details: { originalClaimId: id, corrNumber, origIcn },
      });

      return NextResponse.json({ correctedClaimRecordId: corrId, correctedClaimId: newClaimId, claimNumber: corrNumber, reviewId, scrub });
    }

    if (action === 'generate_appeal') {
      const denialId = String(body.denial_id);
      const res = await createAppealAndQueueReview(db, id, denialId, String(body.actor || 'AI Appeal Center'));
      return NextResponse.json(res);
    }

    if (action === 'post_payment') {
      const res = postPaymentAndReconcile(db, {
        claimId: id,
        paymentAmount: Number(body.payment_amount || 0),
        paymentType: body.payment_type || 'appeal_recovery',
        contractualAdjustment: body.contractual_adjustment !== undefined ? Number(body.contractual_adjustment) : undefined,
        patientResponsibility: body.patient_responsibility !== undefined ? Number(body.patient_responsibility) : undefined,
        closeClaim: Boolean(body.close_claim),
        actor: String(body.actor || 'Revenue Reconciliation Specialist'),
      });
      return NextResponse.json(res);
    }

    if (action === 'close_claim') {
      db.prepare(`UPDATE claims SET status = 'closed', remaining_balance = 0, updated_at = ? WHERE id = ?`).run(ts, id);
      addTimelineEvent(db, {
        claimId: id,
        stepName: 'Claim Closed',
        status: 'closed',
        actor: String(body.actor || 'RCM Supervisor'),
        referenceId: String(claim.claim_number),
        summary: String(body.reason || 'Claim administratively reconciled and closed.'),
      });
      addAuditLog(db, {
        claimId: id,
        entityType: 'claim',
        entityId: id,
        action: 'claim_closed',
        actor: String(body.actor || 'RCM Supervisor'),
        details: { reason: body.reason || 'Closed' },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown claim action' }, { status: 400 });
  } catch (error) {
    console.error('Claim action error:', error);
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
