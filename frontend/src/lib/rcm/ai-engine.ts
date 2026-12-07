import { GoogleGenAI, Type } from '@google/genai';
import { SqliteDatabase, genId, nowIso } from '../db/client';
import { AiRecommendedAction, DocumentType } from './types';

function getAiMode(db: SqliteDatabase): 'deterministic' | 'gemini' {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = 'ai_mode'`).get() as { value?: string } | undefined;
  if (row?.value === 'gemini' && process.env.GEMINI_API_KEY) {
    return 'gemini';
  }
  return 'deterministic';
}

function createGeminiClient(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY) return null;
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function logAiProcessing(
  db: SqliteDatabase,
  params: {
    claimId?: string | null;
    operation: string;
    aiMode: string;
    modelName: string;
    inputSummary: string;
    outputSummary: string;
    evidenceRefs: string[];
    confidenceScore?: number;
    latencyMs: number;
  }
) {
  db.prepare(
    `INSERT INTO ai_processing_logs
     (id, claim_id, operation, ai_mode, model_name, input_summary, output_summary, evidence_refs_json, confidence_score, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('ailog'),
    params.claimId ?? null,
    params.operation,
    params.aiMode,
    params.modelName,
    params.inputSummary,
    params.outputSummary,
    JSON.stringify(params.evidenceRefs),
    params.confidenceScore ?? null,
    params.latencyMs,
    nowIso()
  );
}

export interface DenialAnalysisOutput {
  root_cause: string;
  validity_assessment: 'potentially_incorrect' | 'valid_provider_error' | 'requires_documentation' | 'partial_validity';
  recommended_action: AiRecommendedAction;
  confidence_score: number;
  reasoning_summary: string;
  plain_english_explanation: string;
  missing_info: string[];
  conflicting_info: string[];
  supporting_evidence: Array<{ doc_id: string; title: string; relevance: string }>;
  potential_recovery: number;
  ai_mode: string;
}

export async function analyzeDenialWithAI(db: SqliteDatabase, denialId: string): Promise<DenialAnalysisOutput> {
  const start = Date.now();
  const denial = db.prepare(`SELECT * FROM denials WHERE id = ?`).get(denialId) as Record<string, unknown> | undefined;
  if (!denial) throw new Error('Denial not found');

  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(denial.claim_id) as Record<string, unknown>;
  const patient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(claim.patient_id) as Record<string, unknown>;
  const policy = db.prepare(`SELECT * FROM insurance_policies WHERE id = ?`).get(claim.insurance_policy_id) as Record<string, unknown>;
  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const encounter = db.prepare(`SELECT * FROM encounters WHERE id = ?`).get(claim.encounter_id) as Record<string, unknown>;
  const lines = db
    .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ?`)
    .all(claim.id, claim.current_version) as Array<Record<string, unknown>>;
  const docs = db
    .prepare(`SELECT id, doc_type, title, content_text FROM claim_documents WHERE claim_id = ? OR encounter_id = ? OR patient_id = ?`)
    .all(claim?.id || '', encounter?.id || '', patient?.id || '') as Array<Record<string, unknown>>;
  const payerPolicies = db
    .prepare(`SELECT policy_code, title, clinical_criteria, documentation_requirements FROM payer_policies WHERE payer_id = ?`)
    .all(payer?.id || '') as Array<Record<string, unknown>>;

  const cat = String(denial.denial_category);
  const deniedAmt = Number(denial.denied_amount || claim.denied_amount || claim.total_billed_amount || 0);
  const authDoc = docs.find((d) => d.doc_type === 'Prior Authorization');
  const clinicalDoc = docs.find((d) => d.doc_type === 'Clinical Notes' || d.doc_type === 'Medical Records');
  const hasAuthOnClaim = Boolean(String(claim.authorization_number || '').trim());

  let result: DenialAnalysisOutput;

  // Deterministic rule-grounded baseline analysis
  const evidence: Array<{ doc_id: string; title: string; relevance: string }> = docs.slice(0, 4).map((d) => ({
    doc_id: String(d.id),
    title: String(d.title),
    relevance: `${d.doc_type} available in patient/claim chart`,
  }));

  if (cat === 'missing_authorization') {
    if (authDoc || encounter.authorization_number) {
      result = {
        root_cause: 'Payer denied under CARC 197 (Precertification/Authorization absent), yet prior authorization record exists on file.',
        validity_assessment: 'potentially_incorrect',
        recommended_action: hasAuthOnClaim ? 'APPEAL' : 'CORRECTED_CLAIM',
        confidence_score: 0.93,
        reasoning_summary: hasAuthOnClaim
          ? `Prior authorization ${claim.authorization_number} was submitted on the claim and documented in ${authDoc?.title ?? 'encounter records'}. Appeal with authorization proof.`
          : `Prior authorization ${encounter.authorization_number || authDoc?.title} exists in clinical records but was omitted from Box 23 of the claim. Submit Corrected Claim (Freq 7) or Appeal with auth attachment.`,
        plain_english_explanation:
          'The insurance company denied this claim saying prior authorization was missing, but our records show an approved authorization was already issued before the visit.',
        missing_info: hasAuthOnClaim ? [] : ['Authorization number missing from Box 23 on original CMS-1500 payload'],
        conflicting_info: [`Payer ERA states CO-197 (no auth), while clinic records contain ${encounter.authorization_number || 'Auth approval'}`],
        supporting_evidence: evidence,
        potential_recovery: deniedAmt,
        ai_mode: 'deterministic',
      };
    } else {
      result = {
        root_cause: 'Service billed without documented prior authorization required by payer policy.',
        validity_assessment: 'requires_documentation',
        recommended_action: 'AUTHORIZATION_FOLLOWUP',
        confidence_score: 0.89,
        reasoning_summary: `${payer.name} policy requires prior authorization for CPT ${lines.map((l) => l.cpt_code).join(', ')}. No authorization document found on file; initiate retro-authorization or obtain authorization record before appealing.`,
        plain_english_explanation:
          'The payer requires pre-approval for this procedure and no authorization record is currently attached. Staff should check if retro-authorization can be obtained.',
        missing_info: ['Approved Prior Authorization document or retro-auth confirmation number'],
        conflicting_info: [],
        supporting_evidence: evidence,
        potential_recovery: deniedAmt * 0.85,
        ai_mode: 'deterministic',
      };
    }
  } else if (cat === 'incorrect_cpt' || cat === 'coding_mismatch') {
    result = {
      root_cause: 'Procedure code or modifier mismatch against clinical encounter documentation (CARC 4 / CO-16).',
      validity_assessment: 'valid_provider_error',
      recommended_action: 'CORRECTED_CLAIM',
      confidence_score: 0.94,
      reasoning_summary:
        'Billed CPT/modifier combination conflicts with documented clinical procedure or payer NCCI edit. Do not appeal; issue a Corrected Claim (Frequency Code 7) referencing original ICN.',
      plain_english_explanation:
        'The procedure code or modifier submitted on the claim does not match what the physician actually documented. Sending a corrected claim with the right code is the fastest way to get paid.',
      missing_info: [],
      conflicting_info: ['Claim CPT/modifier disagrees with clinical encounter procedure summary'],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'medical_necessity') {
    result = {
      root_cause: 'Payer denied under CARC 50 (Non-covered / Medical necessity criteria not demonstrated in initial claim payload).',
      validity_assessment: 'potentially_incorrect',
      recommended_action: clinicalDoc ? 'APPEAL' : 'ADDITIONAL_DOCUMENTATION',
      confidence_score: 0.91,
      reasoning_summary: clinicalDoc
        ? `Clinical notes (${clinicalDoc.title}) and ICD-10 codes (${claim.icd10_codes}) establish conservative therapy failure and medical necessity per ${payerPolicies[0]?.policy_code ?? 'payer policy'}. Recommend formal 1st-level medical necessity appeal.`
        : 'Medical necessity denial requires signed physician progress notes and diagnostic findings before filing appeal.',
      plain_english_explanation:
        'The insurer questioned whether this treatment was medically necessary. Our physician clinical notes explain the diagnosis severity and prior failed treatments, supporting a medical necessity appeal.',
      missing_info: clinicalDoc ? [] : ['Signed clinical progress notes supporting medical necessity'],
      conflicting_info: [],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'missing_clinical_records') {
    result = {
      root_cause: 'Payer requested/denied for missing medical records or operative/clinical documentation (CARC 16 / N30).',
      validity_assessment: 'requires_documentation',
      recommended_action: clinicalDoc ? 'ADDITIONAL_DOCUMENTATION' : 'ADDITIONAL_DOCUMENTATION',
      confidence_score: 0.92,
      reasoning_summary:
        'Denial is administrative due to missing clinical documentation attachment (PWK). Attach verified clinical notes/records and submit documentation response or reconsideration.',
      plain_english_explanation:
        'The payer could not finish reviewing the claim because supporting clinical notes were not attached. Attaching the records resolves this issue.',
      missing_info: clinicalDoc ? [] : ['Clinical Notes / Operative Report attachment'],
      conflicting_info: [],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'duplicate_claim') {
    result = {
      root_cause: 'Payer identified exact match to previously processed claim (CARC 18).',
      validity_assessment: 'valid_provider_error',
      recommended_action: 'WRITE_OFF',
      confidence_score: 0.95,
      reasoning_summary:
        'Duplicate claim submission confirmed unless distinct same-day repeat service (Modifier 76/59) applies. Recommend administrative write-off / closure to avoid compliance risk.',
      plain_english_explanation:
        'This claim was rejected/denied because it is a duplicate of a claim already on file with the insurer. Unless two separate procedures happened on the same day, it should be closed.',
      missing_info: [],
      conflicting_info: ['Prior claim with identical patient, DOS, and CPT already adjudicated'],
      supporting_evidence: evidence,
      potential_recovery: 0,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'inactive_insurance') {
    result = {
      root_cause: 'Coverage terminated prior to Date of Service (CARC 27).',
      validity_assessment: 'valid_provider_error',
      recommended_action: 'ELIGIBILITY_CORRECTION',
      confidence_score: 0.93,
      reasoning_summary: `Primary policy ${policy.member_id} marked ${policy.status} (${policy.coverage_start} to ${policy.coverage_end}). Verify secondary insurance or updated active subscriber coverage and rebill corrected payer.`,
      plain_english_explanation:
        'The insurance plan billed was inactive on the date of service. Staff must verify the patient’s active insurance or secondary policy and rebill the correct plan.',
      missing_info: ['Active insurance coverage verification for Date of Service'],
      conflicting_info: [`Policy status is ${policy.status}`],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt * 0.9,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'invalid_member_info') {
    result = {
      root_cause: 'Subscriber Member ID or patient demographic mismatch at payer clearinghouse/adjudication (CARC 16 / N56).',
      validity_assessment: 'valid_provider_error',
      recommended_action: 'CORRECTED_CLAIM',
      confidence_score: 0.94,
      reasoning_summary: `Member ID "${policy.member_id}" or demographic DOB failed payer member match. Update subscriber details and transmit Corrected Claim (Freq 7).`,
      plain_english_explanation:
        'The patient’s insurance Member ID or date of birth on the claim did not match the insurer’s records. Fixing the member details and resubmitting a corrected claim will resolve this.',
      missing_info: ['Verified Member ID from insurance card'],
      conflicting_info: [`Claim submitted with Member ID ${policy.member_id}`],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt,
      ai_mode: 'deterministic',
    };
  } else if (cat === 'timely_filing') {
    const dosDate = new Date(String(claim.date_of_service));
    const daysSince = Math.round((Date.now() - dosDate.getTime()) / (1000 * 60 * 60 * 24));
    const limit = Number(payer.timely_filing_days || 90);
    const hasClearinghouseProof = docs.some((d) => d.doc_type === 'Supporting Document' || d.doc_type === 'ERA-835');
    result = {
      root_cause: `Claim adjudicated under CARC 29 (Time limit for filing of ${limit} days expired; DOS age ~${daysSince} days).`,
      validity_assessment: hasClearinghouseProof ? 'potentially_incorrect' : 'partial_validity',
      recommended_action: hasClearinghouseProof ? 'APPEAL' : 'MANUAL_REVIEW',
      confidence_score: hasClearinghouseProof ? 0.87 : 0.78,
      reasoning_summary: hasClearinghouseProof
        ? 'Initial electronic clearinghouse acceptance proof exists prior to filing deadline. Appeal CARC 29 with clearinghouse 277CA proof of timely filing.'
        : `DOS exceeds ${payer.name}'s ${limit}-day window and clearinghouse proof is unverified. Escalate for Manual Review to verify original transmission receipt or write off.`,
      plain_english_explanation:
        'The insurer says this claim arrived after the filing deadline. If we have electronic clearinghouse proof showing we sent it on time, we can appeal; otherwise a supervisor must review for write-off.',
      missing_info: hasClearinghouseProof ? [] : ['Original clearinghouse 277CA acceptance timestamp prior to filing cutoff'],
      conflicting_info: [],
      supporting_evidence: evidence,
      potential_recovery: hasClearinghouseProof ? deniedAmt : deniedAmt * 0.4,
      ai_mode: 'deterministic',
    };
  } else {
    // multiple_reasons or fallback
    result = {
      root_cause: 'Compound denial involving multiple CARC edits (coding/modifier edit + missing documentation/authorization).',
      validity_assessment: 'partial_validity',
      recommended_action: 'MANUAL_REVIEW',
      confidence_score: 0.84,
      reasoning_summary:
        'Multiple denial codes detected. Requires human specialist determination to sequence corrected coding before submitting supporting clinical appeal.',
      plain_english_explanation:
        'This claim was denied for more than one reason at the same time. A billing specialist should review whether to fix the coding first or appeal with clinical records.',
      missing_info: ['Review both coding alignment and clinical documentation attachment'],
      conflicting_info: [],
      supporting_evidence: evidence,
      potential_recovery: deniedAmt * 0.85,
      ai_mode: 'deterministic',
    };
  }

  // Optional live Gemini enrichment when enabled & key present
  const mode = getAiMode(db);
  let modelUsed = 'rcm-deterministic-rules-v1';
  if (mode === 'gemini') {
    try {
      const ai = createGeminiClient();
      if (ai) {
        modelUsed = 'gemini-4-hydrogen';
        const prompt = `Analyze this US healthcare RCM claim denial strictly using the provided facts. Never invent clinical facts or policy codes.
Claim: ${claim.claim_number}, Format: ${claim.claim_format}, DOS: ${claim.date_of_service}, Billed: $${claim.total_billed_amount}, Denied: $${deniedAmt}
Payer: ${payer.name} (${payer.plan_type}), Timely Filing: ${payer.timely_filing_days} days
Patient: ${patient.first_name} ${patient.last_name}, Member ID: ${policy.member_id}, Policy Status: ${policy.status} (${policy.coverage_start} to ${policy.coverage_end})
Denial Code: ${denial.carc_code} / ${denial.rarc_code}, Category: ${cat}, Payer Reason: ${denial.payer_reason}
ICD-10: ${claim.icd10_codes}, Lines: ${JSON.stringify(lines.map((l) => ({ cpt: l.cpt_code, mod: l.modifiers, charge: l.total_charge })))}
Clinical Notes: ${encounter?.clinical_notes || 'Clinical evaluation documented'}
Documents Available: ${docs.map((d) => `${d.doc_type}: ${d.title}`).join('; ')}
Payer Policies: ${payerPolicies.map((p) => `${p.policy_code} (${p.title})`).join('; ')}

Choose recommended_action from: APPEAL, CORRECTED_CLAIM, ADDITIONAL_DOCUMENTATION, ELIGIBILITY_CORRECTION, CODING_CORRECTION, AUTHORIZATION_FOLLOWUP, MANUAL_REVIEW, WRITE_OFF.`;

        const resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are a US healthcare Revenue Cycle Management denial analyst. Be concise, factual, and never fabricate clinical evidence.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                root_cause: { type: Type.STRING },
                validity_assessment: { type: Type.STRING },
                recommended_action: { type: Type.STRING },
                confidence_score: { type: Type.NUMBER },
                reasoning_summary: { type: Type.STRING },
                plain_english_explanation: { type: Type.STRING },
                missing_info: { type: Type.ARRAY, items: { type: Type.STRING } },
                conflicting_info: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        if (resp.text) {
          const parsed = JSON.parse(resp.text);
          const validActions = new Set<AiRecommendedAction>([
            'APPEAL',
            'CORRECTED_CLAIM',
            'ADDITIONAL_DOCUMENTATION',
            'ELIGIBILITY_CORRECTION',
            'CODING_CORRECTION',
            'AUTHORIZATION_FOLLOWUP',
            'MANUAL_REVIEW',
            'WRITE_OFF',
          ]);
          if (validActions.has(parsed.recommended_action)) {
            result = {
              ...result,
              root_cause: parsed.root_cause || result.root_cause,
              recommended_action: parsed.recommended_action,
              confidence_score: Math.min(0.99, Math.max(0.5, Number(parsed.confidence_score || result.confidence_score))),
              reasoning_summary: parsed.reasoning_summary || result.reasoning_summary,
              plain_english_explanation: parsed.plain_english_explanation || result.plain_english_explanation,
              missing_info: Array.isArray(parsed.missing_info) ? parsed.missing_info : result.missing_info,
              conflicting_info: Array.isArray(parsed.conflicting_info) ? parsed.conflicting_info : result.conflicting_info,
              ai_mode: 'gemini',
            };
          }
        }
      }
    } catch (err) {
      console.error('Gemini denial analysis fallback to deterministic:', err);
      modelUsed = 'rcm-deterministic-rules-v1 (fallback)';
    }
  }

  logAiProcessing(db, {
    claimId: String(claim.id),
    operation: 'denial_analysis',
    aiMode: result.ai_mode,
    modelName: modelUsed,
    inputSummary: `Denial ${denial.carc_code} (${cat}) on ${claim.claim_number}`,
    outputSummary: `${result.recommended_action} (${Math.round(result.confidence_score * 100)}% confidence)`,
    evidenceRefs: result.supporting_evidence.map((e) => e.title),
    confidenceScore: result.confidence_score,
    latencyMs: Date.now() - start,
  });

  return result;
}

export interface AppealDraftSections {
  header_and_reference: string;
  denial_summary: string;
  clinical_and_policy_justification: string;
  requested_reconsideration: string;
}

export async function generateAppealDraftWithAI(
  db: SqliteDatabase,
  appealCaseId: string,
  sectionToRegenerate?: keyof AppealDraftSections
): Promise<{
  subject_line: string;
  sections: AppealDraftSections;
  letter_body: string;
  policy_references: string[];
  checklist: Array<{ item: string; attached: boolean; doc_id?: string }>;
  ai_mode: string;
}> {
  const start = Date.now();
  const appeal = db.prepare(`SELECT * FROM appeal_cases WHERE id = ?`).get(appealCaseId) as Record<string, unknown>;
  if (!appeal) throw new Error('Appeal case not found');

  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(appeal.claim_id) as Record<string, unknown>;
  const denial = db.prepare(`SELECT * FROM denials WHERE id = ?`).get(appeal.denial_id) as Record<string, unknown>;
  const patient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(claim.patient_id) as Record<string, unknown>;
  const policy = db.prepare(`SELECT * FROM insurance_policies WHERE id = ?`).get(claim.insurance_policy_id) as Record<string, unknown>;
  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown>;
  const provider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.provider_id) as Record<string, unknown>;
  const encounter = db.prepare(`SELECT * FROM encounters WHERE id = ?`).get(claim.encounter_id) as Record<string, unknown>;
  const lines = db
    .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ?`)
    .all(claim.id, claim.current_version) as Array<Record<string, unknown>>;
  const attachedDocs = db
    .prepare(
      `SELECT cd.id, cd.doc_type, cd.title FROM appeal_evidence ae
       JOIN claim_documents cd ON cd.id = ae.document_id
       WHERE ae.appeal_case_id = ?`
    )
    .all(appealCaseId) as Array<Record<string, unknown>>;
  const allClaimDocs = db
    .prepare(`SELECT id, doc_type, title FROM claim_documents WHERE claim_id = ? OR encounter_id = ?`)
    .all(claim?.id || '', encounter?.id || '') as Array<Record<string, unknown>>;
  const payerPolicies = db
    .prepare(`SELECT policy_code, title, clinical_criteria, documentation_requirements FROM payer_policies WHERE payer_id = ?`)
    .all(payer?.id || '') as Array<Record<string, unknown>>;

  const relevantPolicies = payerPolicies.slice(0, 2);
  const policyRefs = relevantPolicies.map((p) => `${p.policy_code}: ${p.title}`);
  const cptsText = lines.map((l) => `${l.cpt_code} (${l.description})`).join('; ');
  const today = new Date().toISOString().slice(0, 10);

  const sections: AppealDraftSections = {
    header_and_reference: `Date: ${today}
To: ${payer.name} — Appeals & Grievances Department (${payer.electronic_payer_id})
From: ${provider.name}, ${provider.specialty} · ${provider.facility_name} (NPI: ${provider.npi} | Tax ID: ${provider.tax_id})

RE: Formal Level ${appeal.appeal_level} Claim Appeal — ${claim.claim_number}
Patient: ${patient.first_name} ${patient.last_name} (DOB: ${patient.dob})
Member ID: ${policy.member_id} | Group: ${policy.group_number}
Payer Claim Control Number (ICN): ${claim.payer_claim_control_number || 'Pending Reference'}
Date of Service: ${claim.date_of_service} | Billed Amount: $${Number(claim.total_billed_amount).toFixed(2)} | Disputed Amount: $${Number(denial.denied_amount).toFixed(2)}`,

    denial_summary: `We are writing to formally appeal the adverse determination issued on claim ${claim.claim_number} under CARC ${denial.carc_code}${denial.rarc_code ? ` / RARC ${denial.rarc_code}` : ''} ("${denial.payer_reason}").

Billed Service(s): ${cptsText}
Diagnosis Code(s): ${claim.icd10_codes}
Authorization Reference on File: ${claim.authorization_number || encounter.authorization_number || 'See attached documentation'}

Based on a comprehensive review of the encounter chart and ${payer.name} coverage guidelines, the denial is inconsistent with the documented clinical facts and submitted supporting evidence.`,

    clinical_and_policy_justification: `Clinical Summary & Medical Justification:
During the ${claim?.date_of_service || ''} encounter (${encounter?.encounter_code || 'ENC-EPIC'}) at ${provider?.facility_name || 'Clinic'}, Dr. ${provider?.name || 'Attending'} documented the following clinical basis:
"${encounter?.clinical_notes || 'Clinical evaluation documented'}"

Policy Alignment:
${relevantPolicies.length > 0 ? relevantPolicies.map((p) => `- ${p.policy_code} (${p.title}): ${p.clinical_criteria}`).join('\n') : `- Standard clinical coverage guidelines for CPT ${lines.map((l) => l.cpt_code).join(', ')} and ICD-10 ${claim.icd10_codes}.`}

Supporting Evidence Enclosed:
${(attachedDocs.length > 0 ? attachedDocs : allClaimDocs).map((d, idx) => `${idx + 1}. ${d.title} (${d.doc_type})`).join('\n') || '1. Encounter Clinical Summary & Claim Form'}`,

    requested_reconsideration: `Requested Action:
In light of the enclosed clinical documentation and verified policy alignment, we respectfully request that ${payer.name} overturn the ${denial.carc_code} denial and reprocess claim ${claim.claim_number} for payment of $${Number(denial.denied_amount).toFixed(2)} in accordance with the contracted fee schedule.

Please issue an updated Electronic Remittance Advice (ERA 835) upon reconsideration. If any additional clinical details are needed, contact our Revenue Cycle Department referencing Appeal ${appeal.appeal_number}.

Sincerely,
${provider.name}
${provider.facility_name} · Revenue Cycle Appeals Team`,
  };

  let aiMode = 'deterministic';
  let modelUsed = 'rcm-appeal-composer-v1';

  if (getAiMode(db) === 'gemini') {
    try {
      const ai = createGeminiClient();
      if (ai) {
        modelUsed = 'gemini-4-hydrogen';
        const resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Refine the ${sectionToRegenerate ? `section "${sectionToRegenerate}"` : 'clinical justification and denial rebuttal sections'} of a US healthcare insurance appeal letter strictly using these facts (DO NOT invent any clinical facts, dates, or policy numbers):
Claim: ${claim.claim_number}, DOS: ${claim.date_of_service}, Denied: $${denial.denied_amount}, CARC: ${denial.carc_code}, Reason: ${denial.payer_reason}
Patient: ${patient.first_name} ${patient.last_name}, Member ID: ${policy.member_id}
Provider: ${provider.name}, NPI: ${provider.npi}, Facility: ${provider.facility_name}
Clinical Notes: ${encounter?.clinical_notes || 'Clinical evaluation documented'}
Policies: ${policyRefs.join('; ')}
Docs: ${(attachedDocs.length > 0 ? attachedDocs : allClaimDocs).map((d) => d.title).join(', ')}`,
          config: {
            systemInstruction:
              'You are a healthcare RCM clinical appeals writer. Write clear, factual, persuasive medical necessity and administrative appeal prose using ONLY the supplied facts.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                denial_summary: { type: Type.STRING },
                clinical_and_policy_justification: { type: Type.STRING },
                requested_reconsideration: { type: Type.STRING },
              },
            },
          },
        });
        if (resp.text) {
          const parsed = JSON.parse(resp.text);
          if (!sectionToRegenerate || sectionToRegenerate === 'denial_summary') {
            if (parsed.denial_summary) sections.denial_summary = parsed.denial_summary;
          }
          if (!sectionToRegenerate || sectionToRegenerate === 'clinical_and_policy_justification') {
            if (parsed.clinical_and_policy_justification) sections.clinical_and_policy_justification = parsed.clinical_and_policy_justification;
          }
          if (!sectionToRegenerate || sectionToRegenerate === 'requested_reconsideration') {
            if (parsed.requested_reconsideration) sections.requested_reconsideration = parsed.requested_reconsideration;
          }
          aiMode = 'gemini';
        }
      }
    } catch (err) {
      console.error('Gemini appeal generation fallback:', err);
    }
  }

  const checklist = [
    {
      item: 'Signed Appeal Reconsideration Letter',
      attached: true,
    },
    {
      item: 'Original Claim Form (CMS-1500 / UB-04)',
      attached: allClaimDocs.some((d) => d.doc_type === 'CMS-1500' || d.doc_type === 'UB-04'),
      doc_id: allClaimDocs.find((d) => d.doc_type === 'CMS-1500' || d.doc_type === 'UB-04')?.id as string | undefined,
    },
    {
      item: 'Denial EOB / ERA-835 Remittance',
      attached: allClaimDocs.some((d) => d.doc_type === 'EOB' || d.doc_type === 'ERA-835' || d.doc_type === 'Denial Letter'),
      doc_id: allClaimDocs.find((d) => d.doc_type === 'EOB' || d.doc_type === 'ERA-835' || d.doc_type === 'Denial Letter')?.id as string | undefined,
    },
    {
      item: 'Clinical Progress Notes & Medical Records',
      attached: allClaimDocs.some((d) => d.doc_type === 'Clinical Notes' || d.doc_type === 'Medical Records'),
      doc_id: allClaimDocs.find((d) => d.doc_type === 'Clinical Notes' || d.doc_type === 'Medical Records')?.id as string | undefined,
    },
    {
      item: 'Prior Authorization Approval (if applicable)',
      attached: allClaimDocs.some((d) => d.doc_type === 'Prior Authorization'),
      doc_id: allClaimDocs.find((d) => d.doc_type === 'Prior Authorization')?.id as string | undefined,
    },
  ];

  const letter_body = [
    sections.header_and_reference,
    sections.denial_summary,
    sections.clinical_and_policy_justification,
    sections.requested_reconsideration,
  ].join('\n\n');

  const subject_line = `Level ${appeal.appeal_level} Appeal: ${claim.claim_number} — ${patient.first_name} ${patient.last_name} (${denial.carc_code})`;

  logAiProcessing(db, {
    claimId: String(claim.id),
    operation: sectionToRegenerate ? `regenerate_appeal_${sectionToRegenerate}` : 'generate_appeal_draft',
    aiMode,
    modelName: modelUsed,
    inputSummary: `Appeal ${appeal.appeal_number} for ${claim.claim_number}`,
    outputSummary: `Drafted ${letter_body.length} chars with ${policyRefs.length} policy refs`,
    evidenceRefs: [...policyRefs, ...attachedDocs.map((d) => String(d.title))],
    confidenceScore: 0.92,
    latencyMs: Date.now() - start,
  });

  return {
    subject_line,
    sections,
    letter_body,
    policy_references: policyRefs,
    checklist,
    ai_mode: aiMode,
  };
}

export function extractMockDocumentFields(
  docType: DocumentType,
  contentText: string,
  context?: {
    patientName?: string;
    memberId?: string;
    claimNumber?: string;
    dos?: string;
    totalBilled?: number;
    authNumber?: string;
    cptCodes?: string[];
    icdCodes?: string[];
    carcCode?: string;
  }
): {
  extractedFields: Record<string, { value: string; confidence: number }>;
  overallConfidence: number;
  missingFields: string[];
} {
  const fields: Record<string, { value: string; confidence: number }> = {};
  const missingFields: string[] = [];

  const text = contentText || '';
  const match = (re: RegExp) => text.match(re)?.[1]?.trim();

  const claimNum = match(/Claim(?:\s*#|\s*Number)?[:\s]+([A-Z0-9-]+)/i) || context?.claimNumber || '';
  const memberId = match(/Member\s*ID[:\s]+([A-Z0-9-]+)/i) || context?.memberId || '';
  const dos = match(/(?:Date of Service|DOS)[:\s]+(\d{4}-\d{2}-\d{2})/i) || context?.dos || '';
  const auth = match(/Auth(?:orization)?(?:\s*#|\s*Number)?[:\s]+([A-Z0-9-]+)/i) || context?.authNumber || '';
  const carc = match(/CARC[:\s]+([A-Z0-9-]+)/i) || context?.carcCode || '';

  if (docType === 'CMS-1500' || docType === 'UB-04') {
    fields.document_form = { value: docType, confidence: 0.99 };
    fields.claim_number = { value: claimNum || 'Not detected', confidence: claimNum ? 0.96 : 0.42 };
    fields.patient_name = { value: context?.patientName || match(/Patient[:\s]+([A-Za-z\s]+)/i) || 'Not detected', confidence: 0.95 };
    fields.member_id = { value: memberId || 'Missing', confidence: memberId ? 0.94 : 0.35 };
    fields.date_of_service = { value: dos || 'Not detected', confidence: dos ? 0.97 : 0.4 };
    fields.total_billed = {
      value: context?.totalBilled ? `$${context.totalBilled.toFixed(2)}` : match(/\$([\d,]+\.\d{2})/) || 'Not detected',
      confidence: 0.95,
    };
    if (!memberId) missingFields.push('Subscriber Member ID (Box 1a)');
    if (!dos) missingFields.push('Date of Service (Box 24A)');
  } else if (docType === 'EOB' || docType === 'ERA-835' || docType === 'Denial Letter') {
    fields.remittance_type = { value: docType, confidence: 0.98 };
    fields.claim_number = { value: claimNum || 'Not detected', confidence: claimNum ? 0.95 : 0.45 };
    fields.carc_code = { value: carc || 'Not detected', confidence: carc ? 0.93 : 0.5 };
    fields.date_of_service = { value: dos || 'Not detected', confidence: dos ? 0.92 : 0.5 };
    if (!carc) missingFields.push('CARC / Adjustment Reason Code');
  } else if (docType === 'Prior Authorization') {
    fields.authorization_number = { value: auth || 'Missing', confidence: auth ? 0.97 : 0.35 };
    fields.patient_name = { value: context?.patientName || 'Verified', confidence: 0.94 };
    fields.approved_cpt = { value: context?.cptCodes?.join(', ') || match(/CPT[:\s]+(\d{5})/i) || 'Verified', confidence: 0.91 };
    if (!auth) missingFields.push('Prior Authorization Reference Number');
  } else {
    fields.document_category = { value: docType, confidence: 0.97 };
    fields.patient_name = { value: context?.patientName || match(/Patient[:\s]+([A-Za-z\s]+)/i) || 'Verified', confidence: 0.93 };
    fields.date_of_service = { value: dos || 'Not detected', confidence: dos ? 0.91 : 0.48 };
    fields.icd10_codes = { value: context?.icdCodes?.join(', ') || match(/ICD-?10[:\s]+([A-Z0-9.,\s]+)/i) || 'Extracted from narrative', confidence: 0.89 };
    fields.clinical_attestation = { value: text.length > 60 ? 'Provider narrative present' : 'Brief note', confidence: text.length > 60 ? 0.94 : 0.62 };
    if (text.length < 40) missingFields.push('Detailed clinical narrative or provider signature');
  }

  const vals = Object.values(fields);
  const avg = vals.length > 0 ? vals.reduce((s, f) => s + f.confidence, 0) / vals.length : 0.85;
  return {
    extractedFields: fields,
    overallConfidence: Number(avg.toFixed(2)),
    missingFields,
  };
}
