import { SqliteDatabase, addAuditLog, addTimelineEvent, genId, nowIso } from '../db/client';
import { analyzeDenialWithAI } from './ai-engine';
import { DenialCategory, SimulatorOutcome } from './types';

function makeRef(prefix: string): string {
  return `${prefix}-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;
}

const DENIAL_CATALOG: Record<
  DenialCategory,
  { carc: string; rarc: string; denialCode: string; explanation: string }
> = {
  missing_authorization: {
    carc: 'CO-197',
    rarc: 'N56',
    denialCode: 'AUTH-197',
    explanation: 'Precertification/authorization/notification absent prior to date of service.',
  },
  medical_necessity: {
    carc: 'CO-50',
    rarc: 'N115',
    denialCode: 'MED-050',
    explanation: 'These are non-covered services because this is not deemed a medical necessity by the payer.',
  },
  incorrect_cpt: {
    carc: 'CO-4',
    rarc: 'MA130',
    denialCode: 'COD-004',
    explanation: 'The procedure code is inconsistent with the modifier used or a required modifier is missing.',
  },
  missing_clinical_records: {
    carc: 'CO-16',
    rarc: 'N30',
    denialCode: 'DOC-016',
    explanation: 'Claim/service lacks information or has submission/billing error(s): missing clinical records/operative note.',
  },
  duplicate_claim: {
    carc: 'CO-18',
    rarc: 'N522',
    denialCode: 'DUP-018',
    explanation: 'Exact duplicate claim/service already processed on prior claim reference.',
  },
  inactive_insurance: {
    carc: 'CO-27',
    rarc: 'N30',
    denialCode: 'ELG-027',
    explanation: 'Expenses incurred after coverage terminated; member policy inactive on date of service.',
  },
  invalid_member_info: {
    carc: 'CO-16',
    rarc: 'N56',
    denialCode: 'ELG-016',
    explanation: 'Claim lacks valid subscriber/member identifier or demographic match.',
  },
  timely_filing: {
    carc: 'CO-29',
    rarc: 'N115',
    denialCode: 'TFL-029',
    explanation: 'The time limit for filing has expired per contracted payer timely filing threshold.',
  },
  multiple_reasons: {
    carc: 'CO-16 / CO-50',
    rarc: 'N30 / N115',
    denialCode: 'MLT-901',
    explanation: 'Multiple edits triggered: incomplete clinical documentation and medical necessity not established.',
  },
  coding_mismatch: {
    carc: 'CO-11',
    rarc: 'MA130',
    denialCode: 'COD-011',
    explanation: 'The diagnosis is inconsistent with the procedure billed.',
  },
};

export function submitClaimToMockPayer(
  db: SqliteDatabase,
  params: {
    claimId: string;
    configuredOutcome?: SimulatorOutcome;
    actor?: string;
    idempotencyKey?: string;
  }
) {
  const actor = params.actor || 'Billing Coordinator';
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(params.claimId) as Record<string, unknown> | undefined;
  if (!claim) throw new Error('Claim not found');

  const lines = db
    .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ? ORDER BY line_number ASC`)
    .all(claim.id, claim.current_version);
  const patient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(claim.patient_id) as Record<string, unknown>;
  const policy = db.prepare(`SELECT * FROM insurance_policies WHERE id = ?`).get(claim.insurance_policy_id) as Record<string, unknown>;
  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const provider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.provider_id) as Record<string, unknown>;

  const outcome: SimulatorOutcome = params.configuredOutcome || 'claim_accepted';
  const idemKey = params.idempotencyKey || `${claim.id}_v${claim.current_version}_${Date.now()}`;

  // Check duplicate submission prevention when explicitly requested or same idempotency key
  const existingAttempt = db
    .prepare(`SELECT * FROM claim_submissions WHERE idempotency_key = ?`)
    .get(idemKey) as Record<string, unknown> | undefined;
  if (existingAttempt) {
    return {
      blockedDuplicate: true,
      submission: existingAttempt,
      message: `Duplicate prevented by idempotency key. Existing submission ref: ${existingAttempt.submission_reference}`,
    };
  }

  const submissionId = genId('sub');
  const submissionRef = makeRef('SUB');
  const clearinghouseRef = makeRef('CLH');
  const icn = outcome === 'claim_rejected' || outcome === 'technical_timeout' || outcome === 'payer_unavailable' ? null : makeRef('ICN');
  const ts = nowIso();

  const payload = {
    transaction_set: 'X12-837P/I',
    claim_number: claim.claim_number,
    claim_format: claim.claim_format,
    frequency_code: claim.frequency_code,
    original_icn: claim.payer_claim_control_number,
    payer: { id: payer.electronic_payer_id, name: payer.name },
    subscriber: { member_id: policy?.member_id || 'MBR-EPIC', group_number: policy?.group_number || 'GRP-EPIC', name: `${patient?.first_name || ''} ${patient?.last_name || ''}`.trim() || 'Epic Patient' },
    rendering_provider: { name: provider.name, npi: provider.npi },
    date_of_service: claim.date_of_service,
    icd10_codes: JSON.parse(String(claim.icd10_codes || '[]')),
    authorization_number: claim.authorization_number,
    total_billed: claim.total_billed_amount,
    line_items: lines,
  };

  let ackCode = '277CA-A1';
  let ackStatus = 'accepted';
  let ackMessage = `Claim ${claim.claim_number} accepted by ${payer.name} clearinghouse gateway.`;
  let newClaimStatus = 'accepted';
  let subStatus = 'accepted';

  if (outcome === 'claim_rejected' || outcome === 'invalid_request' || outcome === 'invalid_claim_reference') {
    ackCode = '999-R';
    ackStatus = 'rejected';
    subStatus = 'rejected';
    newClaimStatus = 'rejected';
    ackMessage =
      outcome === 'invalid_claim_reference'
        ? `Front-end rejection: Original Payer Claim Control Number missing or invalid for frequency code ${claim.frequency_code}.`
        : `Front-end clearinghouse rejection (999/277CA): Invalid subscriber/claim loop data on ${claim.claim_number}.`;
  } else if (outcome === 'pending') {
    ackCode = '277CA-P1';
    ackStatus = 'pending';
    subStatus = 'pending';
    newClaimStatus = 'pending';
    ackMessage = `Claim queued by ${payer.name} for manual adjudication review.`;
  } else if (outcome === 'technical_timeout' || outcome === 'payer_unavailable') {
    ackCode = outcome === 'technical_timeout' ? '504-TIMEOUT' : '503-UNAVAILABLE';
    ackStatus = 'technical_failure';
    subStatus = 'failed';
    newClaimStatus = 'technical_failure';
    ackMessage =
      outcome === 'technical_timeout'
        ? `Gateway timeout waiting for ${payer.name} clearinghouse endpoint after 30,000ms.`
        : `${payer.name} EDI gateway returned HTTP 503 Service Unavailable (scheduled maintenance).`;
  } else if (outcome === 'duplicate_submission') {
    ackCode = '277CA-DUP';
    ackStatus = 'rejected';
    subStatus = 'blocked_duplicate';
    newClaimStatus = 'rejected';
    ackMessage = `Clearinghouse detected duplicate active submission for ${claim.claim_number}.`;
  }

  db.prepare(
    `INSERT INTO claim_submissions
     (id, claim_id, submission_type, submission_reference, clearinghouse_ref, payer_claim_control_number, idempotency_key, configured_outcome, payload_json, status, submitted_by, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    submissionId,
    claim.id,
    claim.frequency_code === '7' ? 'corrected' : 'initial',
    submissionRef,
    clearinghouseRef,
    icn,
    idemKey,
    outcome,
    JSON.stringify(payload),
    subStatus,
    actor,
    ts
  );

  const ackId = genId('ack');
  db.prepare(
    `INSERT INTO payer_acknowledgments
     (id, submission_id, claim_id, ack_code, ack_status, clearinghouse_trace, message, raw_response_json, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    ackId,
    submissionId,
    claim.id,
    ackCode,
    ackStatus,
    clearinghouseRef,
    ackMessage,
    JSON.stringify({ ackCode, ackStatus, clearinghouseRef, icn, timestamp: ts }),
    ts
  );

  // Also record submission_attempts & payer_responses for unified Submission Tracking / Failure Management
  const attemptId = genId('att');
  const isTechFail = outcome === 'technical_timeout' || outcome === 'payer_unavailable';
  const isBizFail = outcome === 'claim_rejected' || outcome === 'invalid_request' || outcome === 'invalid_claim_reference' || outcome === 'duplicate_submission';
  db.prepare(
    `INSERT INTO submission_attempts
     (id, claim_id, target_type, target_id, human_review_id, submission_method, idempotency_key, attempt_number, request_payload_json, status, failure_type, error_code, error_message, can_retry, recommended_next_step, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    attemptId,
    claim.id,
    'claim',
    claim.id,
    null,
    'X12-837 EDI Clearinghouse',
    idemKey,
    1,
    JSON.stringify(payload),
    isTechFail || isBizFail ? 'failed' : 'succeeded',
    isTechFail ? 'technical' : isBizFail ? 'business' : null,
    isTechFail || isBizFail ? ackCode : null,
    isTechFail || isBizFail ? ackMessage : null,
    isTechFail ? 1 : 0,
    isTechFail
      ? 'Retry transmission with exponential backoff (eligible technical failure).'
      : isBizFail
        ? 'Correct claim fields, re-scrub, and resubmit (automatic retry blocked for business rejections).'
        : 'Proceed to payer adjudication simulation.',
    ts
  );

  db.prepare(
    `INSERT INTO payer_responses
     (id, submission_attempt_id, claim_id, response_code, outcome, payer_reference, response_message, response_payload_json, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('prsp'),
    attemptId,
    claim.id,
    ackCode,
    outcome,
    icn || clearinghouseRef,
    ackMessage,
    JSON.stringify({ ackCode, icn, clearinghouseRef, message: ackMessage }),
    ts
  );

  db.prepare(`UPDATE claims SET status = ?, payer_claim_control_number = COALESCE(?, payer_claim_control_number), updated_at = ? WHERE id = ?`).run(
    newClaimStatus,
    icn,
    ts,
    claim.id
  );

  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: 'Claim Submitted',
    status: subStatus,
    actor,
    referenceId: submissionRef,
    summary: `Submitted via ${clearinghouseRef} (${outcome})`,
  });
  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: 'Payer Acknowledgment',
    status: ackStatus,
    actor: String(payer.name),
    referenceId: ackCode,
    summary: ackMessage,
  });
  addAuditLog(db, {
    claimId: String(claim.id),
    entityType: 'claim_submission',
    entityId: submissionId,
    action: `claim_submitted_${outcome}`,
    actor,
    details: { submissionRef, clearinghouseRef, icn, ackCode },
  });

  return {
    blockedDuplicate: false,
    submissionId,
    submissionRef,
    clearinghouseRef,
    icn,
    ackCode,
    ackStatus,
    ackMessage,
    newClaimStatus,
    attemptId,
  };
}

export async function simulatePayerAdjudication(
  db: SqliteDatabase,
  params: {
    claimId: string;
    outcome: SimulatorOutcome;
    denialCategory?: DenialCategory;
    partialPayRatio?: number;
    actor?: string;
  }
) {
  const actor = params.actor || 'Mock Payer Adjudication Engine';
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(params.claimId) as Record<string, unknown> | undefined;
  if (!claim) throw new Error('Claim not found');

  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const policy = db.prepare(`SELECT * FROM insurance_policies WHERE id = ?`).get(claim.insurance_policy_id) as Record<string, unknown>;
  const lastSub = db
    .prepare(`SELECT * FROM claim_submissions WHERE claim_id = ? ORDER BY submitted_at DESC LIMIT 1`)
    .get(claim.id) as Record<string, unknown> | undefined;

  const billed = Number(claim.total_billed_amount || 0);
  const ts = nowIso();
  const adjId = genId('adj');
  const eraNumber = makeRef('ERA835');
  const checkNum = makeRef('ACH');

  let adjStatus = 'paid';
  let allowed = Number((billed * 0.82).toFixed(2));
  let paid = 0;
  let contractual = Number((billed - allowed).toFixed(2));
  let deductible = 0;
  let coinsurance = 0;
  let copay = 0;
  let patientResp = 0;
  let denied = 0;
  let carcCodes: Array<{ code: string; description: string; amount: number }> = [];
  let rarcCodes: Array<{ code: string; description: string }> = [];
  let explanation = '';
  let newClaimStatus = 'paid';
  let createDenialCat: DenialCategory | null = null;

  const outcome = params.outcome;

  if (outcome === 'claim_paid') {
    copay = Math.min(Number(policy?.copay_amount || 0), allowed * 0.15);
    deductible = Math.min(Number(policy?.deductible_remaining || 0), (allowed - copay) * 0.15);
    coinsurance = 0;
    patientResp = Number((copay + deductible + coinsurance).toFixed(2));
    paid = Number((allowed - patientResp).toFixed(2));
    adjStatus = 'paid';
    newClaimStatus = 'paid';
    carcCodes = [
      { code: 'CO-45', description: 'Charge exceeds fee schedule/maximum allowable contracted amount', amount: contractual },
      ...(copay > 0 ? [{ code: 'PR-3', description: 'Co-payment Amount', amount: copay }] : []),
      ...(deductible > 0 ? [{ code: 'PR-1', description: 'Deductible Amount', amount: deductible }] : []),
    ];
    explanation = `Claim adjudicated and paid in full per ${payer.name} contracted fee schedule.`;
  } else if (outcome === 'claim_partially_paid') {
    const ratio = params.partialPayRatio ?? 0.55;
    allowed = Number((billed * 0.78).toFixed(2));
    contractual = Number((billed - allowed).toFixed(2));
    paid = Number((allowed * ratio).toFixed(2));
    denied = Number((allowed - paid).toFixed(2));
    copay = Number(policy?.copay_amount || 0);
    patientResp = Number(Math.min(copay, denied * 0.25).toFixed(2));
    denied = Number((allowed - paid - patientResp).toFixed(2));
    adjStatus = 'partially_paid';
    newClaimStatus = 'partially_paid';
    createDenialCat = params.denialCategory || 'coding_mismatch';
    carcCodes = [
      { code: 'CO-45', description: 'Contractual fee schedule adjustment', amount: contractual },
      { code: 'CO-59', description: 'Processed based on multiple or concurrent procedure rules (partial line denial)', amount: denied },
    ];
    rarcCodes = [{ code: 'N362', description: 'Number of days or units of service exceeds acceptable maximum.' }];
    explanation = `Partial payment issued ($${paid.toFixed(2)}); remaining $${denied.toFixed(2)} denied under partial line edit.`;
  } else if (outcome === 'claim_rejected') {
    allowed = 0;
    contractual = 0;
    paid = 0;
    denied = 0;
    adjStatus = 'rejected_pre_adjudication';
    newClaimStatus = 'rejected';
    carcCodes = [{ code: 'REJECT-999', description: 'Pre-adjudication front-end rejection before payer adjudication', amount: billed }];
    explanation = 'Claim rejected prior to adjudication due to invalid demographic/member or format errors. Must correct and re-submit.';
  } else if (outcome === 'pending') {
    allowed = 0;
    contractual = 0;
    paid = 0;
    denied = 0;
    adjStatus = 'pending';
    newClaimStatus = 'pending';
    rarcCodes = [{ code: 'N350', description: 'Missing/incomplete/invalid claim adjudication status — claim pended.' }];
    explanation = `Claim is currently pended with ${payer.name} awaiting routine medical review.`;
  } else if (outcome === 'additional_docs_requested') {
    allowed = 0;
    contractual = 0;
    paid = 0;
    denied = billed;
    adjStatus = 'additional_info_requested';
    newClaimStatus = 'additional_info_requested';
    createDenialCat = 'missing_clinical_records';
    carcCodes = [{ code: 'CO-16', description: 'Claim lacks clinical documentation / requested records', amount: billed }];
    rarcCodes = [{ code: 'N30', description: 'Patient/clinical records requested prior to adjudication.' }];
    explanation = `${payer.name} issued an Additional Documentation Request (ADR) for clinical notes and medical records.`;
  } else {
    // claim_denied
    const cat: DenialCategory = params.denialCategory || 'medical_necessity';
    createDenialCat = cat;
    const catInfo = DENIAL_CATALOG[cat];
    allowed = 0;
    contractual = 0;
    paid = 0;
    denied = billed;
    adjStatus = 'denied';
    newClaimStatus = 'denied';
    carcCodes = [{ code: catInfo.carc, description: catInfo.explanation, amount: billed }];
    rarcCodes = [{ code: catInfo.rarc, description: `Remittance Remark for ${catInfo.denialCode}` }];
    explanation = catInfo.explanation;
  }

  db.prepare(
    `INSERT INTO adjudications
     (id, claim_id, submission_id, adjudication_status, billed_amount, allowed_amount, paid_amount, contractual_adjustment, deductible_amount, coinsurance_amount, copay_amount, patient_responsibility, denied_amount, carc_codes_json, rarc_codes_json, explanation, adjudicated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    adjId,
    claim.id,
    lastSub?.id ?? null,
    adjStatus,
    billed,
    allowed,
    paid,
    contractual,
    deductible,
    coinsurance,
    copay,
    patientResp,
    denied,
    JSON.stringify(carcCodes),
    JSON.stringify(rarcCodes),
    explanation,
    ts
  );

  // Generate mock ERA 835 for any adjudicated result (not pre-adjudication rejection or pending)
  let eraId: string | null = null;
  if (outcome !== 'claim_rejected' && outcome !== 'pending') {
    eraId = genId('era');
    const eraPayload = {
      isa_control: eraNumber,
      payer_name: payer.name,
      payer_id: payer.electronic_payer_id,
      claim_number: claim.claim_number,
      icn: claim.payer_claim_control_number || makeRef('ICN'),
      payment_method: paid > 0 ? 'ACH' : 'NON-PAYMENT-EOB',
      check_eft_number: checkNum,
      clp_summary: {
        billed_amount: billed,
        allowed_amount: allowed,
        paid_amount: paid,
        contractual_adjustment: contractual,
        patient_responsibility: patientResp,
        denied_amount: denied,
      },
      carc_codes: carcCodes,
      rarc_codes: rarcCodes,
      issued_at: ts,
    };

    db.prepare(
      `INSERT INTO remittance_advice
       (id, claim_id, adjudication_id, era_number, payer_id, payment_method, check_eft_number, total_paid, era_835_json, issued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(eraId, claim.id, adjId, eraNumber, payer.id, paid > 0 ? 'ACH' : 'NON', checkNum, paid, JSON.stringify(eraPayload), ts);

    // Also store a readable ERA/EOB document record
    db.prepare(
      `INSERT INTO claim_documents
       (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      genId('doc'),
      claim.patient_id,
      claim.encounter_id,
      claim.id,
      'ERA-835',
      `ERA 835 / EOB — ${claim.claim_number} (${adjStatus})`,
      `${eraNumber}.json`,
      'application/json',
      JSON.stringify(eraPayload).length,
      `ERA Number: ${eraNumber}\nClaim #: ${claim.claim_number}\nPayer: ${payer.name}\nBilled: $${billed.toFixed(2)}\nAllowed: $${allowed.toFixed(2)}\nPaid: $${paid.toFixed(2)}\nDenied: $${denied.toFixed(2)}\nCARC: ${carcCodes.map((c) => c.code).join(', ')}\nExplanation: ${explanation}`,
      'extracted',
      ts
    );
  }

  const remainingBalance = Number(Math.max(0, billed - paid - contractual - patientResp).toFixed(2));
  db.prepare(
    `UPDATE claims
     SET allowed_amount = ?, paid_amount = ?, patient_responsibility = ?, contractual_adjustment = ?, denied_amount = ?, remaining_balance = ?, status = ?, updated_at = ?
     WHERE id = ?`
  ).run(allowed, paid, patientResp, contractual, denied, remainingBalance, newClaimStatus, ts, claim.id);

  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: 'Adjudication',
    status: adjStatus,
    actor,
    referenceId: adjId,
    summary: explanation,
  });

  if (eraId) {
    addTimelineEvent(db, {
      claimId: String(claim.id),
      stepName: 'EOB/ERA Received',
      status: paid > 0 ? 'payment_remitted' : 'adverse_eob',
      actor: String(payer.name),
      referenceId: eraNumber,
      summary: `ERA ${eraNumber}: Billed $${billed.toFixed(2)} | Allowed $${allowed.toFixed(2)} | Paid $${paid.toFixed(2)} | Denied $${denied.toFixed(2)}`,
    });
  }

  // Automatic Denial Detection & AI Analysis
  let denialId: string | null = null;
  let analysisId: string | null = null;
  if (createDenialCat && denied > 0) {
    const catInfo = DENIAL_CATALOG[createDenialCat];
    denialId = genId('den');
    db.prepare(
      `INSERT INTO denials
       (id, claim_id, adjudication_id, denial_code, carc_code, rarc_code, denial_category, denied_amount, payer_reason, status, detected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      denialId,
      claim.id,
      adjId,
      catInfo.denialCode,
      catInfo.carc,
      catInfo.rarc,
      createDenialCat,
      denied,
      explanation,
      'detected',
      ts
    );

    addTimelineEvent(db, {
      claimId: String(claim.id),
      stepName: 'Denial Detected',
      status: 'detected',
      actor: 'Automated Denial Detector',
      referenceId: catInfo.carc,
      summary: `Detected ${catInfo.carc} (${createDenialCat.replace(/_/g, ' ')}) for $${denied.toFixed(2)}`,
    });

    const aiOut = await analyzeDenialWithAI(db, denialId);
    analysisId = genId('ana');
    db.prepare(
      `INSERT INTO denial_analyses
       (id, denial_id, claim_id, root_cause, validity_assessment, recommended_action, confidence_score, reasoning_summary, plain_english_explanation, missing_info_json, conflicting_info_json, supporting_evidence_json, potential_recovery, ai_mode, analyzed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      analysisId,
      denialId,
      claim.id,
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
      nowIso()
    );

    db.prepare(`UPDATE denials SET status = 'analyzed' WHERE id = ?`).run(denialId);

    addTimelineEvent(db, {
      claimId: String(claim.id),
      stepName: 'AI Analysis',
      status: 'analyzed',
      actor: `AI Engine (${aiOut.ai_mode})`,
      referenceId: analysisId,
      summary: `Recommended ${aiOut.recommended_action} (${Math.round(aiOut.confidence_score * 100)}% confidence): ${aiOut.plain_english_explanation}`,
    });
  }

  addAuditLog(db, {
    claimId: String(claim.id),
    entityType: 'adjudication',
    entityId: adjId,
    action: `adjudicated_${adjStatus}`,
    actor,
    details: { billed, allowed, paid, denied, eraNumber: eraId ? eraNumber : null, denialId },
  });

  return {
    adjudicationId: adjId,
    eraId,
    eraNumber: eraId ? eraNumber : null,
    denialId,
    analysisId,
    status: newClaimStatus,
    billed,
    allowed,
    paid,
    denied,
    patientResp,
    contractual,
  };
}

export function submitApprovedWorkItemToPayer(
  db: SqliteDatabase,
  params: {
    claimId: string;
    targetType: 'appeal' | 'corrected_claim';
    targetId: string;
    configuredOutcome: SimulatorOutcome;
    actor?: string;
    idempotencyKey?: string;
  }
) {
  const actor = params.actor || 'RCM Specialist';
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(params.claimId) as Record<string, unknown> | undefined;
  if (!claim) throw new Error('Claim not found');

  // STRICT BACKEND ENFORCEMENT: Human verification must be approved or edited_and_approved
  const review = db
    .prepare(
      `SELECT * FROM human_reviews
       WHERE target_type = ? AND target_id = ? AND decision IN ('approved', 'edited_and_approved')
       ORDER BY reviewed_at DESC LIMIT 1`
    )
    .get(params.targetType, params.targetId) as Record<string, unknown> | undefined;

  if (!review) {
    throw new Error(
      `Submission blocked by compliance gate: ${params.targetType} (${params.targetId}) requires mandatory Human Review approval before payer submission.`
    );
  }

  const idemKey = params.idempotencyKey || `${params.targetType}_${params.targetId}_${Date.now()}`;
  const duplicate = db
    .prepare(`SELECT * FROM submission_attempts WHERE idempotency_key = ?`)
    .get(idemKey) as Record<string, unknown> | undefined;
  if (duplicate) {
    return {
      blockedDuplicate: true,
      attempt: duplicate,
      message: `Duplicate submission blocked. Existing attempt reference: ${duplicate.id}`,
    };
  }

  const outcome = params.configuredOutcome;
  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const ts = nowIso();
  const attemptId = genId('att');
  const payerRef = makeRef('PRSP');

  const isTechFail = outcome === 'technical_timeout' || outcome === 'payer_unavailable';
  const isBizFail =
    outcome === 'invalid_request' ||
    outcome === 'duplicate_submission' ||
    outcome === 'missing_attachment' ||
    outcome === 'invalid_claim_reference' ||
    outcome === 'claim_rejected';

  const requestPayload = {
    submission_channel: 'Mock Clearinghouse / Payer Appeals API',
    target_type: params.targetType,
    target_id: params.targetId,
    human_review_id: review.id,
    approved_by: review.reviewer_name,
    approved_at: review.reviewed_at,
    claim_number: claim.claim_number,
    payer_claim_control_number: claim.payer_claim_control_number,
    payer: payer.name,
  };

  let respCode = '200-OK';
  let respMessage = '';
  let attemptStatus = 'succeeded';
  let failureType: string | null = null;
  let canRetry = 0;
  let nextStep = '';
  let newClaimStatus = String(claim.status);

  if (isTechFail) {
    attemptStatus = 'failed';
    failureType = 'technical';
    canRetry = 1;
    respCode = outcome === 'technical_timeout' ? '504-GATEWAY-TIMEOUT' : '503-SERVICE-UNAVAILABLE';
    respMessage =
      outcome === 'technical_timeout'
        ? `Technical failure: ${payer.name} endpoint timed out after 30s.`
        : `Technical failure: ${payer.name} EDI gateway temporarily unavailable.`;
    nextStep = 'Retry with exponential backoff (technical failure eligible for retry).';
    newClaimStatus = 'technical_failure';
  } else if (isBizFail) {
    attemptStatus = 'failed';
    failureType = 'business';
    canRetry = 0;
    if (outcome === 'missing_attachment') {
      respCode = '422-PWK-MISSING';
      respMessage = 'Business rejection: Required clinical supporting attachment (PWK) missing from appeal packet.';
      nextStep = 'Attach required clinical/supporting document, re-approve in Human Review, and resubmit.';
    } else if (outcome === 'invalid_claim_reference') {
      respCode = '422-INVALID-ICN';
      respMessage = 'Business rejection: Original Payer Claim Control Number (ICN) invalid or missing.';
      nextStep = 'Correct Original Claim Reference (Box 64 / Ref*F8), revalidate, and request human re-approval.';
    } else if (outcome === 'duplicate_submission') {
      respCode = '409-DUPLICATE';
      respMessage = 'Duplicate submission blocked: Active appeal/resubmission already queued with payer.';
      nextStep = 'Do not resubmit. Track existing payer reference.';
    } else {
      respCode = '400-INVALID-REQ';
      respMessage = 'Business rejection: Payer rejected submission payload due to invalid coding or claim fields.';
      nextStep = 'Correct invalid claim fields, re-scrub, and route through Human Review.';
    }
    newClaimStatus = 'rejected';
  } else {
    // Successful transmission -> update claim / appeal / corrected claim status based on outcome
    if (params.targetType === 'appeal') {
      if (outcome === 'appeal_approved') {
        respCode = '200-APPEAL-OVERTURNED';
        respMessage = `Appeal approved in full by ${payer.name}. Ready for payment settlement posting.`;
        newClaimStatus = 'appeal_approved';
        const appealRow = db.prepare(`SELECT requested_amount FROM appeal_cases WHERE id = ?`).get(params.targetId) as { requested_amount?: number } | undefined;
        db.prepare(`UPDATE appeal_cases SET status = 'approved', approved_amount = ?, payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
          Number(appealRow?.requested_amount || claim.denied_amount || 0),
          respMessage,
          ts,
          params.targetId
        );
      } else if (outcome === 'appeal_partially_approved') {
        respCode = '200-APPEAL-PARTIAL';
        const appealRow = db.prepare(`SELECT requested_amount FROM appeal_cases WHERE id = ?`).get(params.targetId) as { requested_amount?: number } | undefined;
        const partialApproved = Number((Number(appealRow?.requested_amount || claim.denied_amount || 0) * 0.6).toFixed(2));
        respMessage = `Appeal partially approved for $${partialApproved.toFixed(2)}. Ready for payment posting.`;
        newClaimStatus = 'appeal_partially_approved';
        db.prepare(`UPDATE appeal_cases SET status = 'partially_approved', approved_amount = ?, payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
          partialApproved,
          respMessage,
          ts,
          params.targetId
        );
      } else if (outcome === 'appeal_rejected') {
        respCode = '200-APPEAL-UPHELD';
        respMessage = `Appeal upheld (rejected) by ${payer.name}. Eligible for Level 2 secondary review or write-off evaluation.`;
        newClaimStatus = 'appeal_rejected';
        db.prepare(`UPDATE appeal_cases SET status = 'rejected', approved_amount = 0, payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
          respMessage,
          ts,
          params.targetId
        );
      } else if (outcome === 'additional_docs_requested') {
        respCode = '202-ADR-ISSUED';
        respMessage = `${payer.name} requested additional clinical evidence prior to final appeal determination.`;
        newClaimStatus = 'additional_info_requested';
        db.prepare(`UPDATE appeal_cases SET status = 'additional_docs_requested', payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
          respMessage,
          ts,
          params.targetId
        );
      } else {
        respCode = '202-APPEAL-SUBMITTED';
        respMessage = `Appeal packet submitted and acknowledged by ${payer.name} (${payerRef}).`;
        newClaimStatus = 'resubmitted';
        db.prepare(`UPDATE appeal_cases SET status = 'submitted', payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
          respMessage,
          ts,
          params.targetId
        );
      }
    } else {
      // Corrected claim
      if (outcome === 'claim_paid') {
        respCode = '200-CORRECTED-PAID';
        respMessage = `Corrected claim accepted and adjudicated for payment by ${payer.name}.`;
        newClaimStatus = 'accepted';
      } else if (outcome === 'claim_accepted') {
        respCode = '200-CORRECTED-ACCEPTED';
        respMessage = `Corrected claim (Frequency 7) accepted by ${payer.name} for reprocessing (${payerRef}).`;
        newClaimStatus = 'accepted';
      } else if (outcome === 'pending') {
        respCode = '202-CORRECTED-PENDING';
        respMessage = `Corrected claim pended for payer review (${payerRef}).`;
        newClaimStatus = 'pending';
      } else {
        respCode = '200-RESUBMITTED';
        respMessage = `Corrected claim transmitted (${outcome}).`;
        newClaimStatus = 'resubmitted';
      }
      db.prepare(`UPDATE corrected_claims SET status = ? WHERE id = ? OR corrected_claim_id = ?`).run(
        newClaimStatus,
        params.targetId,
        params.targetId
      );
    }
    nextStep = 'Monitor payer settlement / post ERA payment.';
  }

  db.prepare(
    `INSERT INTO submission_attempts
     (id, claim_id, target_type, target_id, human_review_id, submission_method, idempotency_key, attempt_number, request_payload_json, status, failure_type, error_code, error_message, can_retry, recommended_next_step, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    attemptId,
    claim.id,
    params.targetType,
    params.targetId,
    review.id,
    params.targetType === 'appeal' ? 'Electronic Appeal Portal / esMD' : 'X12-837 Frequency 7 Replacement',
    idemKey,
    1,
    JSON.stringify(requestPayload),
    attemptStatus,
    failureType,
    isTechFail || isBizFail ? respCode : null,
    isTechFail || isBizFail ? respMessage : null,
    canRetry,
    nextStep,
    ts
  );

  db.prepare(
    `INSERT INTO payer_responses
     (id, submission_attempt_id, claim_id, response_code, outcome, payer_reference, response_message, response_payload_json, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('prsp'),
    attemptId,
    claim.id,
    respCode,
    outcome,
    payerRef,
    respMessage,
    JSON.stringify({ respCode, outcome, payerRef, message: respMessage, timestamp: ts }),
    ts
  );

  db.prepare(`UPDATE claims SET status = ?, updated_at = ? WHERE id = ?`).run(newClaimStatus, ts, claim.id);

  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: attemptStatus === 'failed' ? 'Submission Failed' : 'Resubmitted',
    status: attemptStatus,
    actor,
    referenceId: payerRef,
    summary: respMessage,
  });

  if (attemptStatus === 'succeeded' && (outcome.startsWith('appeal_') || outcome === 'claim_accepted' || outcome === 'claim_paid')) {
    addTimelineEvent(db, {
      claimId: String(claim.id),
      stepName: 'Payer Response',
      status: outcome,
      actor: String(payer.name),
      referenceId: payerRef,
      summary: respMessage,
    });
  }

  addAuditLog(db, {
    claimId: String(claim.id),
    entityType: 'submission_attempt',
    entityId: attemptId,
    action: `${params.targetType}_submission_${outcome}`,
    actor,
    details: { respCode, payerRef, failureType, canRetry: Boolean(canRetry) },
  });

  return {
    blockedDuplicate: false,
    attemptId,
    payerRef,
    respCode,
    respMessage,
    attemptStatus,
    failureType,
    canRetry: Boolean(canRetry),
    newClaimStatus,
  };
}

export function retryFailedSubmission(
  db: SqliteDatabase,
  params: {
    attemptId: string;
    retryOutcome?: SimulatorOutcome;
    actor?: string;
  }
) {
  const actor = params.actor || 'Operations Engineer';
  const attempt = db.prepare(`SELECT * FROM submission_attempts WHERE id = ?`).get(params.attemptId) as Record<string, unknown> | undefined;
  if (!attempt) throw new Error('Submission attempt not found');

  if (attempt.failure_type === 'business' || Number(attempt.can_retry) !== 1) {
    throw new Error(
      'Automatic or direct retry blocked: Business rejections and payer denials cannot be retried without correcting the underlying claim/documents and obtaining Human Review approval.'
    );
  }

  const existingRetries = db
    .prepare(`SELECT COUNT(*) as cnt FROM retry_history WHERE submission_attempt_id = ?`)
    .get(attempt.id) as { cnt: number };
  const retryNum = Number(existingRetries.cnt || 0) + 1;
  if (retryNum > 3) {
    throw new Error('Retry limit (max 3 attempts) reached for this submission. Escalate for manual payer portal follow-up.');
  }

  const backoffMs = 1000 * Math.pow(2, retryNum);
  const outcome: SimulatorOutcome = params.retryOutcome || 'claim_accepted';
  const ts = nowIso();
  const payerRef = makeRef('RETRY');

  const stillFails = outcome === 'technical_timeout' || outcome === 'payer_unavailable';
  const notes = stillFails
    ? `Retry #${retryNum} (backoff ${backoffMs}ms) encountered ${outcome}.`
    : `Retry #${retryNum} succeeded after ${backoffMs}ms backoff. Payer ref ${payerRef}.`;

  db.prepare(
    `INSERT INTO retry_history (id, submission_attempt_id, claim_id, retry_number, backoff_ms, outcome, notes, retried_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(genId('rtry'), attempt.id, attempt.claim_id, retryNum, backoffMs, stillFails ? 'failed' : 'succeeded', notes, ts);

  if (!stillFails) {
    db.prepare(`UPDATE submission_attempts SET status = 'succeeded', can_retry = 0, attempt_number = ? WHERE id = ?`).run(
      retryNum + 1,
      attempt.id
    );
    const nextClaimStatus =
      outcome === 'appeal_approved'
        ? 'appeal_approved'
        : outcome === 'appeal_partially_approved'
          ? 'appeal_partially_approved'
          : 'accepted';
    db.prepare(`UPDATE claims SET status = ?, updated_at = ? WHERE id = ?`).run(nextClaimStatus, ts, attempt.claim_id);
    if (attempt.target_type === 'appeal' && outcome === 'appeal_approved') {
      const claim = db.prepare(`SELECT denied_amount FROM claims WHERE id = ?`).get(attempt.claim_id) as { denied_amount?: number };
      db.prepare(`UPDATE appeal_cases SET status = 'approved', approved_amount = ?, payer_decision_notes = ?, updated_at = ? WHERE id = ?`).run(
        Number(claim?.denied_amount || 0),
        notes,
        ts,
        attempt.target_id
      );
    }
  } else {
    db.prepare(`UPDATE submission_attempts SET attempt_number = ? WHERE id = ?`).run(retryNum + 1, attempt.id);
  }

  db.prepare(
    `INSERT INTO payer_responses
     (id, submission_attempt_id, claim_id, response_code, outcome, payer_reference, response_message, response_payload_json, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('prsp'),
    attempt.id,
    attempt.claim_id,
    stillFails ? '504-RETRY-FAIL' : '200-RETRY-OK',
    outcome,
    payerRef,
    notes,
    JSON.stringify({ retryNum, backoffMs, outcome, payerRef }),
    ts
  );

  addTimelineEvent(db, {
    claimId: String(attempt.claim_id),
    stepName: 'Retry Attempt',
    status: stillFails ? 'failed' : 'succeeded',
    actor,
    referenceId: payerRef,
    summary: notes,
  });

  addAuditLog(db, {
    claimId: String(attempt.claim_id),
    entityType: 'retry_history',
    entityId: String(attempt.id),
    action: `retry_${retryNum}_${stillFails ? 'failed' : 'succeeded'}`,
    actor,
    details: { retryNum, backoffMs, outcome, payerRef },
  });

  return { retryNum, backoffMs, succeeded: !stillFails, payerRef, notes };
}

export function postPaymentAndReconcile(
  db: SqliteDatabase,
  params: {
    claimId: string;
    paymentAmount: number;
    paymentType: 'initial_era' | 'appeal_recovery' | 'corrected_claim_payment' | 'patient_payment';
    contractualAdjustment?: number;
    patientResponsibility?: number;
    closeClaim?: boolean;
    actor?: string;
  }
) {
  const actor = params.actor || 'Revenue Reconciliation Specialist';
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(params.claimId) as Record<string, unknown> | undefined;
  if (!claim) throw new Error('Claim not found');

  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const ts = nowIso();
  const payId = genId('pay');
  const eraNum = makeRef('ERA-POST');
  const refNum = makeRef('EFT');

  const billed = Number(claim.total_billed_amount || 0);
  const prevPaid = Number(claim.paid_amount || 0);
  const prevRecovered = Number(claim.recovered_amount || 0);
  const addPay = Number(params.paymentAmount || 0);
  const contractual = params.contractualAdjustment ?? Number(claim.contractual_adjustment || Math.max(0, billed - (prevPaid + addPay)) * 0.4);
  const patResp = params.patientResponsibility ?? Number(claim.patient_responsibility || 0);

  const isRecovery = params.paymentType === 'appeal_recovery' || params.paymentType === 'corrected_claim_payment';
  const newTotalPaid = Number((prevPaid + addPay).toFixed(2));
  const newRecovered = Number((prevRecovered + (isRecovery ? addPay : 0)).toFixed(2));
  const newAllowed = Math.max(Number(claim.allowed_amount || 0), Number((newTotalPaid + patResp).toFixed(2)));
  const remainingBalance = Number(Math.max(0, billed - newTotalPaid - contractual - patResp).toFixed(2));

  // Create ERA record for settlement
  const eraId = genId('era');
  db.prepare(
    `INSERT INTO remittance_advice
     (id, claim_id, adjudication_id, era_number, payer_id, payment_method, check_eft_number, total_paid, era_835_json, issued_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    eraId,
    claim.id,
    null,
    eraNum,
    payer.id,
    'ACH',
    refNum,
    addPay,
    JSON.stringify({
      era_number: eraNum,
      payment_type: params.paymentType,
      paid_amount: addPay,
      contractual_adjustment: contractual,
      patient_responsibility: patResp,
      remaining_balance: remainingBalance,
      issued_at: ts,
    }),
    ts
  );

  db.prepare(
    `INSERT INTO payments (id, claim_id, remittance_id, payment_type, amount, payer_name, reference_number, posted_by, posted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(payId, claim.id, eraId, params.paymentType, addPay, String(payer.name), refNum, actor, ts);

  if (contractual > 0) {
    db.prepare(
      `INSERT INTO adjustments (id, claim_id, payment_id, group_code, carc_code, description, amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(genId('adjm'), claim.id, payId, 'CO', 'CO-45', 'Contractual fee schedule adjustment upon settlement', contractual, ts);
  }

  const finalStatus = params.closeClaim ? 'closed' : remainingBalance <= 0.01 ? 'reconciled' : 'partially_paid';

  const recId = genId('rec');
  db.prepare(
    `INSERT INTO reconciliation_records
     (id, claim_id, billed_amount, allowed_amount, initial_payment, additional_recovery, total_paid, contractual_adjustment, patient_responsibility, remaining_balance, status, reconciled_by, reconciled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    recId,
    claim.id,
    billed,
    newAllowed,
    isRecovery ? prevPaid : addPay,
    newRecovered,
    newTotalPaid,
    contractual,
    patResp,
    remainingBalance,
    finalStatus,
    actor,
    ts
  );

  db.prepare(
    `UPDATE claims
     SET allowed_amount = ?, paid_amount = ?, recovered_amount = ?, contractual_adjustment = ?, patient_responsibility = ?, denied_amount = ?, remaining_balance = ?, status = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    newAllowed,
    newTotalPaid,
    newRecovered,
    contractual,
    patResp,
    isRecovery ? Math.max(0, Number(claim.denied_amount || 0) - addPay) : Number(claim.denied_amount || 0),
    remainingBalance,
    finalStatus,
    ts,
    claim.id
  );

  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: 'Payment Posted',
    status: 'posted',
    actor,
    referenceId: refNum,
    summary: `Posted ${params.paymentType.replace(/_/g, ' ')} of $${addPay.toFixed(2)} (ERA ${eraNum})`,
  });

  addTimelineEvent(db, {
    claimId: String(claim.id),
    stepName: 'Reconciliation',
    status: finalStatus,
    actor,
    referenceId: recId,
    summary: `Total Paid $${newTotalPaid.toFixed(2)} | Recovered $${newRecovered.toFixed(2)} | Remaining Balance $${remainingBalance.toFixed(2)}`,
  });

  if (params.closeClaim) {
    addTimelineEvent(db, {
      claimId: String(claim.id),
      stepName: 'Claim Closed',
      status: 'closed',
      actor,
      referenceId: String(claim.claim_number),
      summary: `Claim ${claim.claim_number} financially reconciled and closed.`,
    });
  }

  addAuditLog(db, {
    claimId: String(claim.id),
    entityType: 'reconciliation',
    entityId: recId,
    action: `payment_posted_${finalStatus}`,
    actor,
    details: { addPay, newTotalPaid, newRecovered, remainingBalance, eraNum },
  });

  return {
    paymentId: payId,
    reconciliationId: recId,
    eraNumber: eraNum,
    newTotalPaid,
    newRecovered,
    remainingBalance,
    finalStatus,
  };
}
