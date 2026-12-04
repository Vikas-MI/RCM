import { SqliteDatabase, addAuditLog, addTimelineEvent, genId, nowIso } from '../db/client';
import { runClaimScrub } from './scrubber';
import { simulatePayerAdjudication, submitApprovedWorkItemToPayer, submitClaimToMockPayer } from './simulator';
import { generateAppealDraftWithAI, extractMockDocumentFields } from './ai-engine';
import { DenialCategory, SimulatorOutcome } from './types';

export interface ScenarioTemplate {
  id: string;
  scenario_number: number;
  title: string;
  category: string;
  description: string;
  expected_workflow: string[];
  default_outcome: SimulatorOutcome;
  default_denial_category: DenialCategory | null;
}

export const SCENARIO_TEMPLATES: ScenarioTemplate[] = [
  {
    id: 'scn_01',
    scenario_number: 1,
    title: 'Clean Claim → Accepted → Fully Paid',
    category: 'Clean Claim Lifecycle',
    description: 'End-to-end clean CMS-1500 outpatient claim that passes scrubbing, receives clearinghouse 277CA acceptance, adjudicates with full fee-schedule payment, and reconciles cleanly.',
    expected_workflow: ['Create Patient & Active Policy', 'Create Encounter & CMS-1500', 'Pass 13-Point Scrub', 'Submit & Receive 277CA Accepted', 'Simulate Full Payment & ERA 835', 'Reconcile & Close Claim'],
    default_outcome: 'claim_paid',
    default_denial_category: null,
  },
  {
    id: 'scn_02',
    scenario_number: 2,
    title: 'Clean Claim → Accepted → Partially Paid',
    category: 'Partial Adjudication',
    description: 'Multi-line orthopedic encounter where primary procedure is paid and secondary line receives partial denial (CO-59), generating partial ERA 835 and denial analysis.',
    expected_workflow: ['Submit Clean Multi-Line Claim', 'Receive 277CA Accepted', 'Adjudicate Partial Payment (55%)', 'Detect Partial Denial & Run AI Analysis', 'Review Recovery Options'],
    default_outcome: 'claim_partially_paid',
    default_denial_category: 'coding_mismatch',
  },
  {
    id: 'scn_03',
    scenario_number: 3,
    title: 'Missing Authorization Denial → Corrected Docs → Appeal',
    category: 'Authorization Denial',
    description: 'MRI Lumbar Spine denied under CO-197 (missing prior auth) even though authorization exists in encounter chart. AI detects discrepancy and prepares Appeal with auth attachment.',
    expected_workflow: ['Submit MRI Claim', 'Simulate CO-197 Auth Denial', 'AI Detects Auth Proof on File', 'Draft AI Appeal & Attach Prior Auth', 'Human Approval → Resubmit → Recover'],
    default_outcome: 'claim_denied',
    default_denial_category: 'missing_authorization',
  },
  {
    id: 'scn_04',
    scenario_number: 4,
    title: 'Incorrect CPT → Corrected Claim → Accepted',
    category: 'Coding Correction',
    description: 'Procedure billed with incompatible E/M + Modifier 59 edit (CO-4). AI recommends Corrected Claim (Frequency Code 7) rather than Appeal, preserving original claim version.',
    expected_workflow: ['Submit Claim with Coding Mismatch', 'Simulate CO-4 Coding Denial', 'AI Recommends CORRECTED_CLAIM', 'Create Frequency-7 Corrected Version', 'Human Approval → Resubmit → Accepted'],
    default_outcome: 'claim_denied',
    default_denial_category: 'incorrect_cpt',
  },
  {
    id: 'scn_05',
    scenario_number: 5,
    title: 'Medical Necessity Denial → AI Evidence Analysis → Appeal',
    category: 'Medical Necessity',
    description: 'Cardiology stress echo denied under CO-50 (Medical Necessity). AI matches clinical progress notes and payer policy criteria to draft a formal medical necessity appeal.',
    expected_workflow: ['Submit Diagnostic Claim', 'Simulate CO-50 Denial', 'AI Analyzes Notes vs Payer Policy', 'Generate Appeal Letter + Checklist', 'Send to Human Review'],
    default_outcome: 'claim_denied',
    default_denial_category: 'medical_necessity',
  },
  {
    id: 'scn_06',
    scenario_number: 6,
    title: 'Missing Clinical Records → Document Collection → Appeal',
    category: 'Documentation Request',
    description: 'Surgical claim pended/denied under CO-16 / N30 for missing operative report. Upload or link clinical records, extract fields, attach evidence, and submit reconsideration.',
    expected_workflow: ['Simulate CO-16 Missing Records', 'AI Recommends ADDITIONAL_DOCUMENTATION', 'Attach Clinical Records in Document Hub', 'Draft Reconsideration & Human Approve'],
    default_outcome: 'claim_denied',
    default_denial_category: 'missing_clinical_records',
  },
  {
    id: 'scn_07',
    scenario_number: 7,
    title: 'Duplicate Claim Rejection',
    category: 'Duplicate Prevention',
    description: 'Duplicate claim triggers CO-18 / clearinghouse duplicate prevention. AI advises WRITE_OFF instead of wasteful appeal, and idempotency blocks re-transmission.',
    expected_workflow: ['Detect Duplicate Claim (CO-18)', 'AI Recommends WRITE_OFF', 'Block Duplicate Resubmission', 'Close Duplicate Record'],
    default_outcome: 'claim_denied',
    default_denial_category: 'duplicate_claim',
  },
  {
    id: 'scn_08',
    scenario_number: 8,
    title: 'Inactive Insurance Denial',
    category: 'Eligibility Error',
    description: 'Claim billed to terminated primary coverage receives CO-27 denial. AI flags inactive policy and recommends ELIGIBILITY_CORRECTION to active secondary coverage.',
    expected_workflow: ['Submit to Terminated Policy', 'Simulate CO-27 Inactive Coverage', 'AI Recommends ELIGIBILITY_CORRECTION', 'Switch to Active Secondary Policy & Rebill'],
    default_outcome: 'claim_denied',
    default_denial_category: 'inactive_insurance',
  },
  {
    id: 'scn_09',
    scenario_number: 9,
    title: 'Invalid Patient/Member Info → Corrected Claim',
    category: 'Demographic / Member Fix',
    description: 'Subscriber Member ID mismatch causes pre-adjudication or CO-16/N56 rejection. Fix Member ID, create corrected claim version, scrub, approve, and resubmit.',
    expected_workflow: ['Submit with Invalid Member ID', 'Simulate Rejection / CO-16 N56', 'AI Recommends CORRECTED_CLAIM', 'Fix Member ID & Re-Scrub', 'Human Approve & Resubmit'],
    default_outcome: 'claim_denied',
    default_denial_category: 'invalid_member_info',
  },
  {
    id: 'scn_10',
    scenario_number: 10,
    title: 'Timely Filing Denial → Valid/Invalid Appeal Assessment',
    category: 'Timely Filing',
    description: 'Older DOS triggers CO-29 timely filing denial. AI checks whether clearinghouse 277CA proof exists prior to 90-day cutoff to determine valid appeal vs manual review.',
    expected_workflow: ['Submit Aged Claim (CO-29)', 'AI Audits Timely Filing Window vs 277CA Proof', 'Assess Appeal Validity', 'Human Decision: Appeal or Escalate'],
    default_outcome: 'claim_denied',
    default_denial_category: 'timely_filing',
  },
  {
    id: 'scn_11',
    scenario_number: 11,
    title: 'Technical Submission Timeout → Successful Retry',
    category: 'Failure & Retry Management',
    description: 'Approved submission hits HTTP 504 Gateway Timeout from mock payer endpoint. System classifies as retryable technical failure and succeeds on exponential backoff retry.',
    expected_workflow: ['Submit Approved Claim/Appeal', 'Simulate 504 Technical Timeout', 'Classify as Retryable Technical Failure', 'Execute Backoff Retry → Succeeded'],
    default_outcome: 'technical_timeout',
    default_denial_category: null,
  },
  {
    id: 'scn_12',
    scenario_number: 12,
    title: 'Appeal → Missing Attachment Failure → Corrected Submission',
    category: 'Business Failure Handling',
    description: 'Appeal transmission fails with 422-PWK-MISSING (business failure). System blocks auto-retry, requires attaching clinical record and human re-approval before resubmitting.',
    expected_workflow: ['Submit Approved Appeal', 'Simulate 422 Missing Attachment', 'Auto-Retry Blocked (Business Failure)', 'Attach Evidence + Re-Approve + Resubmit'],
    default_outcome: 'missing_attachment',
    default_denial_category: 'medical_necessity',
  },
  {
    id: 'scn_13',
    scenario_number: 13,
    title: 'Appeal → Approved → Additional Payment Received',
    category: 'Appeal Recovery & Settlement',
    description: 'Denied claim is appealed, approved by human reviewer, transmitted, and approved by payer. Payment settlement is then posted separately and reconciled to zero balance.',
    expected_workflow: ['Denial → AI Appeal Draft', 'Human Approve → Resubmit', 'Simulate Appeal Approved (Separate Event)', 'Post Additional Appeal Recovery ERA', 'Reconcile & Close Claim'],
    default_outcome: 'appeal_approved',
    default_denial_category: 'medical_necessity',
  },
  {
    id: 'scn_14',
    scenario_number: 14,
    title: 'Appeal → Rejected → Secondary Review',
    category: 'Level 2 Escalation',
    description: 'First-level appeal is upheld/rejected by mock payer. Case routes to Human Review for secondary Level 2 escalation or administrative write-off.',
    expected_workflow: ['Submit Level 1 Appeal', 'Simulate Appeal Rejected', 'Escalate to Secondary Review', 'Initiate Level 2 Appeal or Close'],
    default_outcome: 'appeal_rejected',
    default_denial_category: 'medical_necessity',
  },
  {
    id: 'scn_15',
    scenario_number: 15,
    title: 'Multiple Denial Reasons → AI Analysis → Human Decision',
    category: 'Compound Denial',
    description: 'UB-04 inpatient/outpatient claim triggers compound CO-16 + CO-50 denials. AI dissects both root causes and routes to Human Review for sequenced action.',
    expected_workflow: ['Submit UB-04 Claim', 'Simulate Compound Denial (CO-16 + CO-50)', 'AI Breaks Down Multiple Root Causes', 'Human Override / Sequencing Decision'],
    default_outcome: 'claim_denied',
    default_denial_category: 'multiple_reasons',
  },
];

export async function ensureDatabaseSeeded(db: SqliteDatabase): Promise<void> {
  const payerCount = (db.prepare(`SELECT COUNT(*) as cnt FROM payers`).get() as { cnt: number }).cnt;
  if (payerCount > 0) return;
  await seedBaseAndInitialData(db);
}

export async function resetAllDemoData(db: SqliteDatabase): Promise<void> {
  const tables = [
    'claim_timeline_events',
    'audit_logs',
    'ai_processing_logs',
    'reconciliation_records',
    'adjustments',
    'payments',
    'retry_history',
    'payer_responses',
    'submission_attempts',
    'human_reviews',
    'corrected_claims',
    'appeal_evidence',
    'appeal_drafts',
    'appeal_cases',
    'document_extractions',
    'claim_documents',
    'denial_analyses',
    'denials',
    'remittance_advice',
    'adjudications',
    'payer_acknowledgments',
    'claim_submissions',
    'claim_validations',
    'claim_line_items',
    'claim_versions',
    'claims',
    'demo_scenarios',
    'encounters',
    'insurance_policies',
    'payer_policies',
    'providers',
    'payers',
    'patients',
    'app_settings',
  ];
  db.exec('PRAGMA foreign_keys = OFF;');
  for (const t of tables) {
    db.exec(`DELETE FROM ${t};`);
  }
  db.exec('PRAGMA foreign_keys = ON;');
  await seedBaseAndInitialData(db);
}

async function seedBaseAndInitialData(db: SqliteDatabase): Promise<void> {
  const ts = nowIso();

  // Settings
  db.prepare(`INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
    'ai_mode',
    'deterministic',
    ts
  );

  // Payers (6 simulated payers)
  const payers = [
    {
      id: 'pay_aetna',
      payer_code: 'AETNA',
      name: 'Aetna Commercial PPO',
      plan_type: 'PPO',
      timely_filing_days: 90,
      requires_auth_above: 750,
      auth_required_cpts: JSON.stringify(['72148', '70553', '93350', '29881']),
      electronic_payer_id: '60054',
      mock_rules_json: JSON.stringify({ requires_referral: false, strict_modifier_25: true }),
    },
    {
      id: 'pay_uhc',
      payer_code: 'UHC',
      name: 'UnitedHealthcare Choice Plus',
      plan_type: 'POS',
      timely_filing_days: 90,
      requires_auth_above: 600,
      auth_required_cpts: JSON.stringify(['72148', '70553', '45380', '27447']),
      electronic_payer_id: '87726',
      mock_rules_json: JSON.stringify({ requires_referral: false, strict_ncci: true }),
    },
    {
      id: 'pay_cigna',
      payer_code: 'CIGNA',
      name: 'Cigna Open Access Plus',
      plan_type: 'OAP',
      timely_filing_days: 90,
      requires_auth_above: 800,
      auth_required_cpts: JSON.stringify(['72148', '93350', '64483']),
      electronic_payer_id: '62308',
      mock_rules_json: JSON.stringify({ requires_referral: false }),
    },
    {
      id: 'pay_bcbs',
      payer_code: 'BCBS',
      name: 'Blue Cross Blue Shield',
      plan_type: 'PPO',
      timely_filing_days: 180,
      requires_auth_above: 1000,
      auth_required_cpts: JSON.stringify(['27447', '72148', '93350']),
      electronic_payer_id: '00590',
      mock_rules_json: JSON.stringify({ allows_retro_auth_days: 14 }),
    },
    {
      id: 'pay_medicare',
      payer_code: 'MEDICARE',
      name: 'Medicare Part B (MAC)',
      plan_type: 'Federal FFS',
      timely_filing_days: 365,
      requires_auth_above: 5000,
      auth_required_cpts: JSON.stringify(['27447']),
      electronic_payer_id: '00882',
      mock_rules_json: JSON.stringify({ lcd_ncd_enforced: true }),
    },
    {
      id: 'pay_medicaid',
      payer_code: 'MEDICAID',
      name: 'State Medicaid Managed Care',
      plan_type: 'HMO',
      timely_filing_days: 120,
      requires_auth_above: 400,
      auth_required_cpts: JSON.stringify(['72148', '70553', '99214']),
      electronic_payer_id: '77019',
      mock_rules_json: JSON.stringify({ pcp_referral_required: true }),
    },
  ];

  for (const p of payers) {
    db.prepare(
      `INSERT INTO payers (id, payer_code, name, plan_type, timely_filing_days, requires_auth_above, auth_required_cpts, electronic_payer_id, mock_rules_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(
      p.id,
      p.payer_code,
      p.name,
      p.plan_type,
      p.timely_filing_days,
      p.requires_auth_above,
      p.auth_required_cpts,
      p.electronic_payer_id,
      p.mock_rules_json,
      ts
    );
  }

  // Payer Policies (Synthetic)
  const policies = [
    {
      id: 'pol_aet_mri',
      payer_id: 'pay_aetna',
      policy_code: 'CPB-0236 (Synthetic)',
      title: 'Diagnostic Lumbar Spine MRI Medical Necessity & Precertification',
      cpt_codes: '72148, 72149',
      clinical_criteria: 'Requires documented radiculopathy or 6 weeks of failed conservative physical therapy/NSAIDs prior to imaging.',
      documentation_requirements: 'Signed clinical progress note, neurologic exam, and prior authorization reference.',
      effective_date: '2026-01-01',
    },
    {
      id: 'pol_uhc_cardio',
      payer_id: 'pay_uhc',
      policy_code: 'UHC-MED-0412 (Synthetic)',
      title: 'Stress Echocardiography Clinical Indications',
      cpt_codes: '93350, 93351',
      clinical_criteria: 'Covered for intermediate pretest probability of CAD with abnormal baseline ECG or exertional chest pain.',
      documentation_requirements: 'Cardiology consult note, ECG tracings, and symptom onset history.',
      effective_date: '2026-01-01',
    },
    {
      id: 'pol_bcbs_ortho',
      payer_id: 'pay_bcbs',
      policy_code: 'BCBS-SURG-109 (Synthetic)',
      title: 'Knee Arthroscopy & Meniscectomy Coverage Policy',
      cpt_codes: '29881, 29880',
      clinical_criteria: 'Mechanical symptoms with MRI-confirmed meniscal tear and failure of conservative management.',
      documentation_requirements: 'Operative report, MRI findings, and orthopedic clinic notes.',
      effective_date: '2026-01-01',
    },
    {
      id: 'pol_medicare_lcd',
      payer_id: 'pay_medicare',
      policy_code: 'LCD-L35008 (Synthetic)',
      title: 'Outpatient Evaluation & Management and Diagnostic Testing',
      cpt_codes: '99214, 99215, 93000',
      clinical_criteria: 'Documentation must support medical decision making complexity or total encounter time.',
      documentation_requirements: 'Signed progress note with assessment and plan.',
      effective_date: '2026-01-01',
    },
  ];
  for (const pol of policies) {
    db.prepare(
      `INSERT INTO payer_policies (id, payer_id, policy_code, title, cpt_codes, clinical_criteria, documentation_requirements, effective_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(pol.id, pol.payer_id, pol.policy_code, pol.title, pol.cpt_codes, pol.clinical_criteria, pol.documentation_requirements, pol.effective_date);
  }

  // Providers (4 synthetic providers with valid CMS Luhn NPIs)
  const providers = [
    {
      id: 'prv_1',
      name: 'Dr. Elena Rostova, MD',
      npi: '1234567893',
      tax_id: '84-2910482',
      facility_name: 'Meridian Outpatient Spine & Ortho Center',
      specialty: 'Orthopedic Spine Surgery',
      taxonomy_code: '207XS0117X',
      address: '450 Medical Plaza Dr, Suite 300, Austin, TX 78701',
    },
    {
      id: 'prv_2',
      name: 'Dr. Marcus Vance, MD, FACC',
      npi: '1982736450',
      tax_id: '84-2910482',
      facility_name: 'Heartland Cardiology Associates',
      specialty: 'Cardiovascular Disease',
      taxonomy_code: '207RC0000X',
      address: '1200 Heart Institute Way, Chicago, IL 60611',
    },
    {
      id: 'prv_3',
      name: 'Dr. Priya Nair, MD',
      npi: '1457829103',
      tax_id: '75-8834120',
      facility_name: 'Summit Diagnostic Imaging & Radiology',
      specialty: 'Diagnostic Radiology',
      taxonomy_code: '2085R0202X',
      address: '890 Summit Ave, Denver, CO 80203',
    },
    {
      id: 'prv_4',
      name: 'Pacific General Medical Center',
      npi: '1679034219',
      tax_id: '94-3321098',
      facility_name: 'Pacific General Medical Center (Institutional)',
      specialty: 'Acute Care Hospital',
      taxonomy_code: '282N00000X',
      address: '2100 Harbor Blvd, Seattle, WA 98101',
    },
  ];
  for (const pr of providers) {
    db.prepare(
      `INSERT INTO providers (id, name, npi, tax_id, facility_name, specialty, taxonomy_code, address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(pr.id, pr.name, pr.npi, pr.tax_id, pr.facility_name, pr.specialty, pr.taxonomy_code, pr.address, ts);
  }

  // Seed Demo Scenarios metadata
  for (const s of SCENARIO_TEMPLATES) {
    db.prepare(
      `INSERT INTO demo_scenarios (id, scenario_number, title, category, description, expected_workflow_json, default_outcome, default_denial_category, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready')`
    ).run(
      s.id,
      s.scenario_number,
      s.title,
      s.category,
      s.description,
      JSON.stringify(s.expected_workflow),
      s.default_outcome,
      s.default_denial_category
    );
  }

  // Seed 5 starter claims across realistic RCM stages so dashboard & queues are rich from first load
  await seedStarterWorkflowRecords(db);
}

async function seedStarterWorkflowRecords(db: SqliteDatabase): Promise<void> {
  // 1) Paid Clean Claim
  const c1 = await createScenarioEntities(db, {
    codeSuffix: '101',
    firstName: 'Arthur',
    lastName: 'Pendelton',
    dob: '1972-04-18',
    gender: 'Male',
    payerId: 'pay_medicare',
    memberId: 'MCR88492011A',
    groupNum: 'MED-B-01',
    providerId: 'prv_2',
    dos: '2026-10-14',
    icd10: ['I10', 'E11.9'],
    lines: [{ cpt: '99214', mod: '', desc: 'Established patient office visit, moderate complexity', units: 1, charge: 245.0 }],
    authNum: '',
    clinicalNotes: 'Follow-up hypertension and Type 2 diabetes management. Labs reviewed, medication adjusted. 35 minutes spent.',
    claimFormat: 'CMS-1500',
  });
  runClaimScrub(db, c1.claimId);
  submitClaimToMockPayer(db, { claimId: c1.claimId, configuredOutcome: 'claim_accepted' });
  await simulatePayerAdjudication(db, { claimId: c1.claimId, outcome: 'claim_paid' });

  // 2) Denied Claim (Missing Auth - Ready in Denial Workbench + AI Appeal Drafted)
  const c2 = await createScenarioEntities(db, {
    codeSuffix: '102',
    firstName: 'Clara',
    lastName: 'Holloway',
    dob: '1984-09-23',
    gender: 'Female',
    payerId: 'pay_aetna',
    memberId: 'AET993847102',
    groupNum: 'GRP-44210',
    providerId: 'prv_3',
    dos: '2026-10-20',
    icd10: ['M54.16', 'M51.26'],
    lines: [{ cpt: '72148', mod: '', desc: 'MRI lumbar spine without contrast', units: 1, charge: 1480.0 }],
    authNum: 'AUTH-AET-77821',
    clinicalNotes: 'Patient presents with 8 weeks of progressive L5 radiculopathy unresponsive to 6 weeks physical therapy and NSAIDs. Prior auth AUTH-AET-77821 approved.',
    claimFormat: 'CMS-1500',
    includeAuthDoc: true,
  });
  runClaimScrub(db, c2.claimId);
  submitClaimToMockPayer(db, { claimId: c2.claimId, configuredOutcome: 'claim_accepted' });
  const adj2 = await simulatePayerAdjudication(db, {
    claimId: c2.claimId,
    outcome: 'claim_denied',
    denialCategory: 'missing_authorization',
  });
  if (adj2.denialId) {
    await createAppealAndQueueReview(db, c2.claimId, adj2.denialId, 'AI Appeal Drafter');
  }

  // 3) Denied Claim (Medical Necessity - sitting in Denial Workbench for triage)
  const c3 = await createScenarioEntities(db, {
    codeSuffix: '103',
    firstName: 'Raymond',
    lastName: 'Castillo',
    dob: '1965-11-02',
    gender: 'Male',
    payerId: 'pay_uhc',
    memberId: 'UHC551928374',
    groupNum: 'GRP-90112',
    providerId: 'prv_2',
    dos: '2026-10-28',
    icd10: ['R07.9', 'I25.10'],
    lines: [{ cpt: '93350', mod: '', desc: 'Transthoracic stress echocardiography, complete', units: 1, charge: 1120.0 }],
    authNum: 'AUTH-UHC-31209',
    clinicalNotes: 'Exertional angina with equivocal baseline EKG changes and intermediate CAD risk. Stress echo ordered per ACC/AHA criteria.',
    claimFormat: 'CMS-1500',
    includeAuthDoc: true,
  });
  runClaimScrub(db, c3.claimId);
  submitClaimToMockPayer(db, { claimId: c3.claimId, configuredOutcome: 'claim_accepted' });
  await simulatePayerAdjudication(db, {
    claimId: c3.claimId,
    outcome: 'claim_denied',
    denialCategory: 'medical_necessity',
  });

  // 4) Partially Paid Claim
  const c4 = await createScenarioEntities(db, {
    codeSuffix: '104',
    firstName: 'Nadia',
    lastName: 'Kowalski',
    dob: '1978-02-11',
    gender: 'Female',
    payerId: 'pay_bcbs',
    memberId: 'BCB448201928',
    groupNum: 'GRP-78201',
    providerId: 'prv_1',
    dos: '2026-10-18',
    icd10: ['M23.21', 'M17.11'],
    lines: [
      { cpt: '29881', mod: 'RT', desc: 'Arthroscopy, knee, surgical; with meniscectomy', units: 1, charge: 2450.0 },
      { cpt: '99213', mod: '25', desc: 'Outpatient evaluation & management', units: 1, charge: 195.0 },
    ],
    authNum: 'AUTH-BCB-66201',
    clinicalNotes: 'Right knee medial meniscal tear confirmed by MRI with mechanical locking. Arthroscopic partial meniscectomy performed.',
    claimFormat: 'CMS-1500',
    includeAuthDoc: true,
  });
  runClaimScrub(db, c4.claimId);
  submitClaimToMockPayer(db, { claimId: c4.claimId, configuredOutcome: 'claim_accepted' });
  await simulatePayerAdjudication(db, {
    claimId: c4.claimId,
    outcome: 'claim_partially_paid',
    partialPayRatio: 0.62,
  });

  // 5) Appeal Approved & Reconciled (Full Recovery Story)
  const c5 = await createScenarioEntities(db, {
    codeSuffix: '105',
    firstName: 'Samuel',
    lastName: 'Whitaker',
    dob: '1959-07-30',
    gender: 'Male',
    payerId: 'pay_cigna',
    memberId: 'CIG771029384',
    groupNum: 'GRP-11029',
    providerId: 'prv_1',
    dos: '2026-09-25',
    icd10: ['M48.06', 'M54.5'],
    lines: [{ cpt: '64483', mod: 'LT', desc: 'Injection, anesthetic/steroid, transforaminal epidural', units: 1, charge: 980.0 }],
    authNum: 'AUTH-CIG-99012',
    clinicalNotes: 'Lumbar spinal stenosis with severe left L4 radicular pain failing oral steroids and PT. Transforaminal ESI performed under fluoroscopy.',
    claimFormat: 'CMS-1500',
    includeAuthDoc: true,
  });
  runClaimScrub(db, c5.claimId);
  submitClaimToMockPayer(db, { claimId: c5.claimId, configuredOutcome: 'claim_accepted' });
  const adj5 = await simulatePayerAdjudication(db, {
    claimId: c5.claimId,
    outcome: 'claim_denied',
    denialCategory: 'medical_necessity',
  });
  if (adj5.denialId) {
    const app5 = await createAppealAndQueueReview(db, c5.claimId, adj5.denialId, 'AI Appeal Drafter');
    const ts = nowIso();
    db.prepare(
      `UPDATE human_reviews SET decision = 'approved', reviewer_name = 'Dr. Sarah Lin (Compliance Lead)', reviewer_comments = 'Clinical notes & fluoroscopy record verify medical necessity.', reviewed_at = ? WHERE id = ?`
    ).run(ts, app5.reviewId);
    submitApprovedWorkItemToPayer(db, {
      claimId: c5.claimId,
      targetType: 'appeal',
      targetId: app5.appealId,
      configuredOutcome: 'appeal_approved',
      actor: 'Dr. Sarah Lin (Compliance Lead)',
    });
  }
}

export async function createAppealAndQueueReview(
  db: SqliteDatabase,
  claimId: string,
  denialId: string,
  actor = 'AI Appeal Center'
): Promise<{ appealId: string; draftId: string; reviewId: string }> {
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(claimId) as Record<string, unknown>;
  const denial = db.prepare(`SELECT * FROM denials WHERE id = ?`).get(denialId) as Record<string, unknown>;
  const ts = nowIso();
  const appealId = genId('apl');
  const appealNum = `APL-${Date.now().toString().slice(-5)}-${Math.floor(10 + Math.random() * 89)}`;

  db.prepare(
    `INSERT INTO appeal_cases (id, appeal_number, claim_id, denial_id, appeal_level, status, requested_amount, approved_amount, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, 'draft', ?, 0, ?, ?)`
  ).run(appealId, appealNum, claimId, denialId, Number(denial.denied_amount || claim.denied_amount || 0), ts, ts);

  // Attach available claim documents as evidence
  const docs = db
    .prepare(`SELECT id, doc_type, title FROM claim_documents WHERE claim_id = ? OR encounter_id = ?`)
    .all(claimId, claim.encounter_id) as Array<Record<string, unknown>>;
  for (const d of docs) {
    if (d.doc_type !== 'ERA-835') {
      db.prepare(
        `INSERT INTO appeal_evidence (id, appeal_case_id, document_id, evidence_label, relevance_note, attached_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(genId('aev'), appealId, d.id, String(d.doc_type), `Attached ${d.title}`, ts);
    }
  }

  const draft = await generateAppealDraftWithAI(db, appealId);
  const draftId = genId('adft');
  db.prepare(
    `INSERT INTO appeal_drafts (id, appeal_case_id, version_number, subject_line, letter_body, sections_json, policy_references_json, checklist_json, ai_mode, created_at, updated_at)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    draftId,
    appealId,
    draft.subject_line,
    draft.letter_body,
    JSON.stringify(draft.sections),
    JSON.stringify(draft.policy_references),
    JSON.stringify(draft.checklist),
    draft.ai_mode,
    ts,
    ts
  );

  const reviewId = genId('rev');
  db.prepare(
    `INSERT INTO human_reviews (id, claim_id, denial_id, target_type, target_id, ai_recommendation, potential_recovery, risk_indicators_json, missing_info_json, decision, created_at)
     VALUES (?, ?, ?, 'appeal', ?, 'APPEAL', ?, ?, ?, 'pending', ?)`
  ).run(
    reviewId,
    claimId,
    denialId,
    appealId,
    Number(denial.denied_amount || 0),
    JSON.stringify(['Mandatory compliance verification required before payer transmission']),
    JSON.stringify(draft.checklist.filter((c) => !c.attached).map((c) => c.item)),
    ts
  );

  db.prepare(`UPDATE claims SET status = 'awaiting_human_approval', updated_at = ? WHERE id = ?`).run(ts, claimId);
  db.prepare(`UPDATE appeal_cases SET status = 'awaiting_human_approval', updated_at = ? WHERE id = ?`).run(ts, appealId);

  addTimelineEvent(db, {
    claimId,
    stepName: 'AI Draft Generated',
    status: 'awaiting_human_approval',
    actor,
    referenceId: appealNum,
    summary: `Generated Level 1 Appeal ${appealNum} and routed to Human Review Queue.`,
  });

  addAuditLog(db, {
    claimId,
    entityType: 'appeal_case',
    entityId: appealId,
    action: 'appeal_drafted_and_queued',
    actor,
    details: { appealNum, reviewId },
  });

  return { appealId, draftId, reviewId };
}

export async function createScenarioEntities(
  db: SqliteDatabase,
  opts: {
    codeSuffix: string;
    firstName: string;
    lastName: string;
    dob: string;
    gender: string;
    payerId: string;
    memberId: string;
    groupNum: string;
    providerId: string;
    dos: string;
    icd10: string[];
    lines: Array<{ cpt: string; mod: string; desc: string; units: number; charge: number }>;
    authNum: string;
    clinicalNotes: string;
    claimFormat: 'CMS-1500' | 'UB-04';
    policyStatus?: 'active' | 'inactive';
    secondaryPayerId?: string;
    scenarioId?: string;
    includeAuthDoc?: boolean;
    includeClinicalDoc?: boolean;
    includeTimelyProofDoc?: boolean;
  }
): Promise<{ patientId: string; policyId: string; encounterId: string; claimId: string; claimNumber: string }> {
  const ts = nowIso();
  const patientId = genId('pat');
  const patientCode = `PAT-${opts.codeSuffix}-${Math.floor(100 + Math.random() * 899)}`;
  const policyId = genId('pol');
  const encounterId = genId('enc');
  const encounterCode = `ENC-${opts.codeSuffix}-${Math.floor(100 + Math.random() * 899)}`;
  const claimId = genId('clm');
  const claimNumber = `CLM-2026-${opts.codeSuffix}-${Math.floor(100 + Math.random() * 899)}`;

  db.prepare(
    `INSERT INTO patients (id, patient_code, first_name, last_name, dob, gender, address_line1, city, state, zip, phone, email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    patientId,
    patientCode,
    opts.firstName,
    opts.lastName,
    opts.dob,
    opts.gender,
    '742 Evergreen Terrace',
    'Austin',
    'TX',
    '78701',
    '(512) 555-0194',
    `${opts.firstName.toLowerCase()}.${opts.lastName.toLowerCase()}@synthetic.example`,
    ts
  );

  db.prepare(
    `INSERT INTO insurance_policies (id, patient_id, payer_id, priority, member_id, group_number, subscriber_name, relationship, coverage_start, coverage_end, copay_amount, deductible_remaining, coinsurance_pct, status, created_at)
     VALUES (?, ?, ?, 'primary', ?, ?, ?, 'Self', '2026-01-01', '2026-12-31', 35, 150, 20, ?, ?)`
  ).run(
    policyId,
    patientId,
    opts.payerId,
    opts.memberId,
    opts.groupNum,
    `${opts.firstName} ${opts.lastName}`,
    opts.policyStatus || 'active',
    ts
  );

  let secPolicyId: string | null = null;
  if (opts.secondaryPayerId) {
    secPolicyId = genId('pol');
    db.prepare(
      `INSERT INTO insurance_policies (id, patient_id, payer_id, priority, member_id, group_number, subscriber_name, relationship, coverage_start, coverage_end, copay_amount, deductible_remaining, coinsurance_pct, status, created_at)
       VALUES (?, ?, ?, 'secondary', ?, ?, ?, 'Self', '2026-01-01', '2026-12-31', 20, 0, 10, 'active', ?)`
    ).run(secPolicyId, patientId, opts.secondaryPayerId, `SEC-${opts.memberId}`, 'SEC-GRP-01', `${opts.firstName} ${opts.lastName}`, ts);
  }

  db.prepare(
    `INSERT INTO encounters (id, encounter_code, patient_id, provider_id, date_of_service, place_of_service, primary_diagnosis, secondary_diagnoses, procedure_summary, clinical_notes, authorization_number, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    encounterId,
    encounterCode,
    patientId,
    opts.providerId,
    opts.dos,
    opts.claimFormat === 'UB-04' ? '21' : '11',
    opts.icd10[0] || 'Z00.00',
    JSON.stringify(opts.icd10.slice(1)),
    opts.lines.map((l) => `${l.cpt}: ${l.desc}`).join('; '),
    opts.clinicalNotes,
    opts.authNum,
    ts
  );

  const totalBilled = Number(opts.lines.reduce((s, l) => s + l.units * l.charge, 0).toFixed(2));

  db.prepare(
    `INSERT INTO claims
     (id, claim_number, patient_id, insurance_policy_id, secondary_policy_id, payer_id, provider_id, billing_provider_id, encounter_id, claim_format, frequency_code, place_of_service, date_of_service, icd10_codes, authorization_number, total_billed_amount, remaining_balance, status, current_version, scenario_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?)`
  ).run(
    claimId,
    claimNumber,
    patientId,
    policyId,
    secPolicyId,
    opts.payerId,
    opts.providerId,
    opts.providerId,
    encounterId,
    opts.claimFormat,
    opts.claimFormat === 'UB-04' ? '21' : '11',
    opts.dos,
    JSON.stringify(opts.icd10),
    opts.authNum,
    totalBilled,
    totalBilled,
    opts.scenarioId ?? null,
    ts,
    ts
  );

  opts.lines.forEach((l, i) => {
    db.prepare(
      `INSERT INTO claim_line_items (id, claim_id, version_number, line_number, cpt_code, modifiers, diagnosis_pointers, description, service_date, place_of_service, units, charge_amount, total_charge)
       VALUES (?, ?, 1, ?, ?, ?, 'A', ?, ?, ?, ?, ?, ?)`
    ).run(
      genId('cli'),
      claimId,
      i + 1,
      l.cpt,
      l.mod,
      l.desc,
      opts.dos,
      opts.claimFormat === 'UB-04' ? '21' : '11',
      l.units,
      l.charge,
      Number((l.units * l.charge).toFixed(2))
    );
  });

  db.prepare(
    `INSERT INTO claim_versions (id, claim_id, version_number, frequency_code, snapshot_json, change_summary, created_by, created_at)
     VALUES (?, ?, 1, '1', ?, 'Initial claim creation', 'System / Intake', ?)`
  ).run(genId('cver'), claimId, JSON.stringify({ claimNumber, lines: opts.lines, icd10: opts.icd10 }), ts);

  // Create preloaded synthetic documents
  const cmsDocId = genId('doc');
  const cmsText = `${opts.claimFormat} Claim Form\nClaim Number: ${claimNumber}\nPatient: ${opts.firstName} ${opts.lastName} (DOB ${opts.dob})\nMember ID: ${opts.memberId}\nDate of Service: ${opts.dos}\nICD-10: ${opts.icd10.join(', ')}\nAuthorization #: ${opts.authNum || 'None'}\nTotal Billed: $${totalBilled.toFixed(2)}`;
  db.prepare(
    `INSERT INTO claim_documents (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'text/plain', ?, ?, 'extracted', ?)`
  ).run(cmsDocId, patientId, encounterId, claimId, opts.claimFormat, `${opts.claimFormat} Claim — ${claimNumber}`, `${claimNumber}.txt`, cmsText.length, cmsText, ts);

  const extCms = extractMockDocumentFields(opts.claimFormat, cmsText, {
    patientName: `${opts.firstName} ${opts.lastName}`,
    memberId: opts.memberId,
    claimNumber,
    dos: opts.dos,
    totalBilled,
  });
  db.prepare(
    `INSERT INTO document_extractions (id, document_id, extracted_fields_json, overall_confidence, missing_fields_json, extracted_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(genId('ext'), cmsDocId, JSON.stringify(extCms.extractedFields), extCms.overallConfidence, JSON.stringify(extCms.missingFields), ts);

  if (opts.includeClinicalDoc !== false) {
    const clinDocId = genId('doc');
    const clinText = `Encounter Clinical Progress Note (${encounterCode})\nPatient: ${opts.firstName} ${opts.lastName}\nDate of Service: ${opts.dos}\nICD-10: ${opts.icd10.join(', ')}\nNarrative: ${opts.clinicalNotes}`;
    db.prepare(
      `INSERT INTO claim_documents (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
       VALUES (?, ?, ?, ?, 'Clinical Notes', ?, ?, 'text/plain', ?, ?, 'extracted', ?)`
    ).run(clinDocId, patientId, encounterId, claimId, `Clinical Progress Note — ${opts.firstName} ${opts.lastName}`, `${encounterCode}_note.txt`, clinText.length, clinText, ts);
    const extClin = extractMockDocumentFields('Clinical Notes', clinText, {
      patientName: `${opts.firstName} ${opts.lastName}`,
      dos: opts.dos,
      icdCodes: opts.icd10,
    });
    db.prepare(
      `INSERT INTO document_extractions (id, document_id, extracted_fields_json, overall_confidence, missing_fields_json, extracted_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(genId('ext'), clinDocId, JSON.stringify(extClin.extractedFields), extClin.overallConfidence, JSON.stringify(extClin.missingFields), ts);
  }

  if (opts.includeAuthDoc && opts.authNum) {
    const authDocId = genId('doc');
    const authText = `Prior Authorization Approval\nAuthorization Number: ${opts.authNum}\nPatient: ${opts.firstName} ${opts.lastName}\nMember ID: ${opts.memberId}\nApproved CPT: ${opts.lines.map((l) => l.cpt).join(', ')}\nStatus: Approved Prior to Service`;
    db.prepare(
      `INSERT INTO claim_documents (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
       VALUES (?, ?, ?, ?, 'Prior Authorization', ?, ?, 'text/plain', ?, ?, 'extracted', ?)`
    ).run(authDocId, patientId, encounterId, claimId, `Prior Authorization ${opts.authNum}`, `${opts.authNum}.txt`, authText.length, authText, ts);
  }

  if (opts.includeTimelyProofDoc) {
    const tfDocId = genId('doc');
    const tfText = `Clearinghouse 277CA Electronic Transmission Receipt\nClaim: ${claimNumber}\nOriginal Accepted Date: ${opts.dos}\nTrace ID: CLH-PROOF-99210`;
    db.prepare(
      `INSERT INTO claim_documents (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
       VALUES (?, ?, ?, ?, 'Supporting Document', ?, ?, 'text/plain', ?, ?, 'extracted', ?)`
    ).run(tfDocId, patientId, encounterId, claimId, `277CA Timely Filing Proof — ${claimNumber}`, `${claimNumber}_277CA.txt`, tfText.length, tfText, ts);
  }

  // Timeline events for creation steps
  addTimelineEvent(db, { claimId, stepName: 'Patient Created', status: 'completed', actor: 'Intake Desk', referenceId: patientCode, summary: `Synthetic patient ${opts.firstName} ${opts.lastName} registered.` });
  addTimelineEvent(db, { claimId, stepName: 'Insurance Added', status: 'completed', actor: 'Eligibility Desk', referenceId: opts.memberId, summary: `Policy ${opts.memberId} (${opts.policyStatus || 'active'}) linked.` });
  addTimelineEvent(db, { claimId, stepName: 'Encounter Created', status: 'completed', actor: 'Clinical EHR', referenceId: encounterCode, summary: `Encounter ${encounterCode} documented for ${opts.dos}.` });
  addTimelineEvent(db, { claimId, stepName: 'Claim Created', status: 'draft', actor: 'RCM Billing', referenceId: claimNumber, summary: `Created ${opts.claimFormat} claim totaling $${totalBilled.toFixed(2)}.` });

  addAuditLog(db, {
    claimId,
    entityType: 'claim',
    entityId: claimId,
    action: 'claim_created',
    actor: 'RCM System',
    details: { claimNumber, totalBilled },
  });

  return { patientId, policyId, encounterId, claimId, claimNumber };
}

export async function runDemoScenario(db: SqliteDatabase, scenarioId: string): Promise<{ claimId: string; scenarioId: string; summary: string }> {
  const scenario = SCENARIO_TEMPLATES.find((s) => s.id === scenarioId);
  if (!scenario) throw new Error(`Scenario ${scenarioId} not found`);

  const ts = nowIso();
  let claimId = '';
  let summary = '';

  switch (scenario.scenario_number) {
    case 1: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S01',
        firstName: 'Evelyn',
        lastName: 'Mercer',
        dob: '1981-05-12',
        gender: 'Female',
        payerId: 'pay_bcbs',
        memberId: 'BCB10293847',
        groupNum: 'GRP-5501',
        providerId: 'prv_1',
        dos: '2026-11-05',
        icd10: ['M54.5'],
        lines: [{ cpt: '99214', mod: '', desc: 'Office/outpatient visit, established patient', units: 1, charge: 225.0 }],
        authNum: '',
        clinicalNotes: 'Chronic low back pain follow-up. Conservative home exercise regimen reviewed.',
        claimFormat: 'CMS-1500',
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_paid' });
      summary = 'Clean claim scrubbed, accepted, paid in full with ERA 835 generated.';
      break;
    }
    case 2: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S02',
        firstName: 'Marcus',
        lastName: 'Delgado',
        dob: '1970-08-19',
        gender: 'Male',
        payerId: 'pay_uhc',
        memberId: 'UHC88201938',
        groupNum: 'GRP-7721',
        providerId: 'prv_1',
        dos: '2026-11-08',
        icd10: ['M17.11', 'M23.21'],
        lines: [
          { cpt: '29881', mod: 'RT', desc: 'Arthroscopy, knee, with meniscectomy', units: 1, charge: 2100.0 },
          { cpt: '99213', mod: '25', desc: 'Established E/M same day', units: 1, charge: 185.0 },
        ],
        authNum: 'AUTH-UHC-55210',
        clinicalNotes: 'Right knee arthroscopy and separate E/M evaluation.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_partially_paid', partialPayRatio: 0.55 });
      summary = 'Multi-line claim partially paid (55%) with CO-59 partial denial analyzed by AI.';
      break;
    }
    case 3: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S03',
        firstName: 'Hannah',
        lastName: 'Gallagher',
        dob: '1988-03-22',
        gender: 'Female',
        payerId: 'pay_aetna',
        memberId: 'AET66391028',
        groupNum: 'GRP-3310',
        providerId: 'prv_3',
        dos: '2026-11-10',
        icd10: ['M54.16'],
        lines: [{ cpt: '72148', mod: '', desc: 'MRI lumbar spine without contrast', units: 1, charge: 1520.0 }],
        authNum: '',
        clinicalNotes: 'Approved prior authorization AUTH-AET-88412 issued prior to MRI for lumbar radiculopathy.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
      });
      // Inject authorization into encounter even though omitted on claim Box 23
      db.prepare(`UPDATE encounters SET authorization_number = 'AUTH-AET-88412' WHERE id = ?`).run(c.encounterId);
      db.prepare(
        `INSERT INTO claim_documents (id, patient_id, encounter_id, claim_id, doc_type, title, file_name, mime_type, file_size, content_text, extraction_status, created_at)
         VALUES (?, ?, ?, ?, 'Prior Authorization', 'Prior Auth Approval AUTH-AET-88412', 'AUTH-AET-88412.txt', 'text/plain', 180, 'Authorization #: AUTH-AET-88412\nApproved CPT: 72148', 'extracted', ?)`
      ).run(genId('doc'), c.patientId, c.encounterId, c.claimId, ts);
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      const adj = await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'missing_authorization' });
      if (adj.denialId) await createAppealAndQueueReview(db, claimId, adj.denialId, 'Scenario Runner');
      summary = 'CO-197 Missing Auth denial detected; auth proof found on file and appeal queued for human review.';
      break;
    }
    case 4: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S04',
        firstName: 'Trevor',
        lastName: 'Benson',
        dob: '1976-12-01',
        gender: 'Male',
        payerId: 'pay_cigna',
        memberId: 'CIG44019283',
        groupNum: 'GRP-2201',
        providerId: 'prv_1',
        dos: '2026-11-12',
        icd10: ['M54.5'],
        lines: [{ cpt: '99214', mod: '59', desc: 'Established patient visit (erroneous Mod 59)', units: 1, charge: 240.0 }],
        authNum: '',
        clinicalNotes: 'Separate identifiable E/M service requiring Modifier 25 instead of Modifier 59.',
        claimFormat: 'CMS-1500',
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'incorrect_cpt' });
      summary = 'CO-4 Coding denial created; AI recommended CORRECTED_CLAIM (Frequency 7) instead of Appeal.';
      break;
    }
    case 5: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S05',
        firstName: 'Miriam',
        lastName: 'Okafor',
        dob: '1963-06-15',
        gender: 'Female',
        payerId: 'pay_uhc',
        memberId: 'UHC77192045',
        groupNum: 'GRP-6612',
        providerId: 'prv_2',
        dos: '2026-11-09',
        icd10: ['I25.10', 'R07.9'],
        lines: [{ cpt: '93350', mod: '', desc: 'Stress echocardiography complete', units: 1, charge: 1180.0 }],
        authNum: 'AUTH-UHC-99811',
        clinicalNotes: 'Progressive exertional chest tightness with baseline ST-T abnormalities; stress echo medically indicated per UHC-MED-0412.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      const adj = await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'medical_necessity' });
      if (adj.denialId) await createAppealAndQueueReview(db, claimId, adj.denialId, 'Scenario Runner');
      summary = 'CO-50 Medical Necessity denial analyzed against UHC policy; AI Appeal letter drafted and awaiting human approval.';
      break;
    }
    case 6: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S06',
        firstName: 'Derrick',
        lastName: 'Cho',
        dob: '1979-01-27',
        gender: 'Male',
        payerId: 'pay_bcbs',
        memberId: 'BCB55019284',
        groupNum: 'GRP-8840',
        providerId: 'prv_1',
        dos: '2026-11-04',
        icd10: ['M51.26'],
        lines: [{ cpt: '63030', mod: '', desc: 'Lumbar laminotomy (hemilaminectomy)', units: 1, charge: 3850.0 }],
        authNum: 'AUTH-BCB-41209',
        clinicalNotes: 'Operative report pending upload from surgical suite.',
        claimFormat: 'CMS-1500',
        includeClinicalDoc: false,
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'missing_clinical_records' });
      summary = 'CO-16 Missing Clinical Records denial detected; ready for document upload & extraction in Documents tab.';
      break;
    }
    case 7: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S07',
        firstName: 'Patricia',
        lastName: 'Alvarez',
        dob: '1969-10-03',
        gender: 'Female',
        payerId: 'pay_aetna',
        memberId: 'AET33019284',
        groupNum: 'GRP-1204',
        providerId: 'prv_2',
        dos: '2026-11-01',
        icd10: ['I10'],
        lines: [{ cpt: '99213', mod: '', desc: 'Established outpatient visit', units: 1, charge: 175.0 }],
        authNum: '',
        clinicalNotes: 'Routine hypertension check.',
        claimFormat: 'CMS-1500',
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'duplicate_claim' });
      summary = 'CO-18 Duplicate Claim denial detected; AI recommended WRITE_OFF rather than appeal.';
      break;
    }
    case 8: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S08',
        firstName: 'Gregory',
        lastName: 'Sato',
        dob: '1957-09-14',
        gender: 'Male',
        payerId: 'pay_cigna',
        memberId: 'CIG00918273',
        groupNum: 'GRP-TERM',
        providerId: 'prv_2',
        dos: '2026-11-07',
        icd10: ['E11.9'],
        lines: [{ cpt: '99214', mod: '', desc: 'Diabetes management office visit', units: 1, charge: 235.0 }],
        authNum: '',
        clinicalNotes: 'Quarterly diabetes visit. Secondary Medicare active.',
        claimFormat: 'CMS-1500',
        policyStatus: 'inactive',
        secondaryPayerId: 'pay_medicare',
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'inactive_insurance' });
      summary = 'CO-27 Inactive Insurance denial detected; AI recommended ELIGIBILITY_CORRECTION to active secondary coverage.';
      break;
    }
    case 9: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S09',
        firstName: 'Brianna',
        lastName: 'Thornton',
        dob: '1991-07-08',
        gender: 'Female',
        payerId: 'pay_medicaid',
        memberId: 'INVALID-991',
        groupNum: 'MCD-09',
        providerId: 'prv_1',
        dos: '2026-11-11',
        icd10: ['S83.511A'],
        lines: [{ cpt: '99213', mod: '', desc: 'Knee injury evaluation', units: 1, charge: 190.0 }],
        authNum: '',
        clinicalNotes: 'Acute right knee sprain.',
        claimFormat: 'CMS-1500',
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'invalid_member_info' });
      summary = 'Invalid Member ID denial (CO-16 / N56) triggered; ready for Corrected Claim workflow.';
      break;
    }
    case 10: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S10',
        firstName: 'Walter',
        lastName: 'Simmons',
        dob: '1954-02-25',
        gender: 'Male',
        payerId: 'pay_aetna',
        memberId: 'AET77829104',
        groupNum: 'GRP-4421',
        providerId: 'prv_3',
        dos: '2026-06-15',
        icd10: ['G89.29'],
        lines: [{ cpt: '70553', mod: '', desc: 'MRI brain with and without contrast', units: 1, charge: 1690.0 }],
        authNum: 'AUTH-AET-11029',
        clinicalNotes: 'Original 277CA clearinghouse receipt confirms electronic filing within 90-day window.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
        includeTimelyProofDoc: true,
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'timely_filing' });
      summary = 'CO-29 Timely Filing denial assessed against 90-day threshold and 277CA clearinghouse proof.';
      break;
    }
    case 11: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S11',
        firstName: 'Olivia',
        lastName: 'Park',
        dob: '1986-11-19',
        gender: 'Female',
        payerId: 'pay_uhc',
        memberId: 'UHC33910294',
        groupNum: 'GRP-3319',
        providerId: 'prv_2',
        dos: '2026-11-15',
        icd10: ['I48.91'],
        lines: [{ cpt: '93000', mod: '', desc: 'Electrocardiogram complete', units: 1, charge: 145.0 }],
        authNum: '',
        clinicalNotes: 'Atrial fibrillation rate control follow-up.',
        claimFormat: 'CMS-1500',
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'technical_timeout' });
      summary = 'Claim submission failed with 504 Gateway Timeout; classified as retryable technical failure in Submission Tracking.';
      break;
    }
    case 12: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S12',
        firstName: 'Victor',
        lastName: 'Morales',
        dob: '1973-04-04',
        gender: 'Male',
        payerId: 'pay_cigna',
        memberId: 'CIG99018273',
        groupNum: 'GRP-5520',
        providerId: 'prv_1',
        dos: '2026-11-06',
        icd10: ['M54.16'],
        lines: [{ cpt: '64483', mod: '', desc: 'Epidural steroid injection lumbar', units: 1, charge: 960.0 }],
        authNum: 'AUTH-CIG-44102',
        clinicalNotes: 'Radiculopathy refractory to conservative care.',
        claimFormat: 'CMS-1500',
        includeClinicalDoc: false,
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      const adj = await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'medical_necessity' });
      if (adj.denialId) {
        const app = await createAppealAndQueueReview(db, claimId, adj.denialId, 'Scenario Runner');
        db.prepare(`UPDATE human_reviews SET decision = 'approved', reviewer_name = 'QA Reviewer', reviewed_at = ? WHERE id = ?`).run(ts, app.reviewId);
        submitApprovedWorkItemToPayer(db, {
          claimId,
          targetType: 'appeal',
          targetId: app.appealId,
          configuredOutcome: 'missing_attachment',
          actor: 'QA Reviewer',
        });
      }
      summary = 'Appeal rejected by payer for 422-PWK-MISSING attachment; auto-retry blocked until document attached & re-approved.';
      break;
    }
    case 13: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S13',
        firstName: 'Lydia',
        lastName: 'Chen',
        dob: '1980-08-29',
        gender: 'Female',
        payerId: 'pay_bcbs',
        memberId: 'BCB88120394',
        groupNum: 'GRP-7102',
        providerId: 'prv_2',
        dos: '2026-10-12',
        icd10: ['I25.10'],
        lines: [{ cpt: '93350', mod: '', desc: 'Stress echocardiography', units: 1, charge: 1240.0 }],
        authNum: 'AUTH-BCB-77120',
        clinicalNotes: 'Documented symptomatic CAD workup.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      const adj = await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'medical_necessity' });
      if (adj.denialId) {
        const app = await createAppealAndQueueReview(db, claimId, adj.denialId, 'Scenario Runner');
        db.prepare(`UPDATE human_reviews SET decision = 'approved', reviewer_name = 'Appeals Director', reviewed_at = ? WHERE id = ?`).run(ts, app.reviewId);
        submitApprovedWorkItemToPayer(db, {
          claimId,
          targetType: 'appeal',
          targetId: app.appealId,
          configuredOutcome: 'appeal_approved',
          actor: 'Appeals Director',
        });
      }
      summary = 'Appeal approved by payer! Ready in Payment & Recovery to post additional settlement separately.';
      break;
    }
    case 14: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S14',
        firstName: 'Kenneth',
        lastName: 'Brooks',
        dob: '1961-12-17',
        gender: 'Male',
        payerId: 'pay_aetna',
        memberId: 'AET11203948',
        groupNum: 'GRP-8801',
        providerId: 'prv_1',
        dos: '2026-10-05',
        icd10: ['M48.06'],
        lines: [{ cpt: '22612', mod: '', desc: 'Lumbar arthrodesis posterior', units: 1, charge: 4200.0 }],
        authNum: 'AUTH-AET-33910',
        clinicalNotes: 'Severe spinal stenosis with instability.',
        claimFormat: 'CMS-1500',
        includeAuthDoc: true,
      });
      claimId = c.claimId;
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      const adj = await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'medical_necessity' });
      if (adj.denialId) {
        const app = await createAppealAndQueueReview(db, claimId, adj.denialId, 'Scenario Runner');
        db.prepare(`UPDATE human_reviews SET decision = 'approved', reviewer_name = 'Clinical Appeals Nurse', reviewed_at = ? WHERE id = ?`).run(ts, app.reviewId);
        submitApprovedWorkItemToPayer(db, {
          claimId,
          targetType: 'appeal',
          targetId: app.appealId,
          configuredOutcome: 'appeal_rejected',
          actor: 'Clinical Appeals Nurse',
        });
      }
      summary = 'Level 1 Appeal upheld/rejected by payer; claim routed for Level 2 secondary review.';
      break;
    }
    case 15:
    default: {
      const c = await createScenarioEntities(db, {
        codeSuffix: 'S15',
        firstName: 'Beatrice',
        lastName: 'Navarro',
        dob: '1966-05-03',
        gender: 'Female',
        payerId: 'pay_medicare',
        memberId: 'MCR99102837B',
        groupNum: 'PART-A-01',
        providerId: 'prv_4',
        dos: '2026-11-02',
        icd10: ['J18.9', 'I50.9'],
        lines: [
          { cpt: '99223', mod: '', desc: 'Initial hospital inpatient care, high complexity', units: 1, charge: 890.0 },
          { cpt: '71046', mod: '26', desc: 'Radiologic exam, chest, 2 views', units: 1, charge: 320.0 },
        ],
        authNum: '',
        clinicalNotes: 'Inpatient pneumonia and acute decompensated heart failure admission.',
        claimFormat: 'UB-04',
      });
      claimId = c.claimId;
      runClaimScrub(db, claimId);
      submitClaimToMockPayer(db, { claimId, configuredOutcome: 'claim_accepted' });
      await simulatePayerAdjudication(db, { claimId, outcome: 'claim_denied', denialCategory: 'multiple_reasons' });
      summary = 'UB-04 institutional claim hit compound CO-16 + CO-50 denial; AI decomposed causes and routed for human decision.';
      break;
    }
  }

  db.prepare(`UPDATE demo_scenarios SET status = 'executed', last_claim_id = ?, last_run_at = ? WHERE id = ?`).run(
    claimId,
    nowIso(),
    scenario.id
  );

  return { claimId, scenarioId: scenario.id, summary };
}
