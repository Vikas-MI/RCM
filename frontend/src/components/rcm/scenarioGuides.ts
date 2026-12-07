export interface ScenarioGuide {
  scenarioNumber: number;
  title: string;
  goal: string;
  sampleData: { label: string; value: string }[];
  steps: string[];
  presentationScript: string;
}

export const SCENARIO_GUIDES: Record<number, ScenarioGuide> = {
  1: {
    scenarioNumber: 1,
    title: 'Clean Claim Lifecycle (Clean → Paid)',
    goal: 'Show a happy-path outpatient claim passing 13-point scrubbing, getting accepted, paid in full, and reconciled to $0.00.',
    sampleData: [
      { label: 'Patient', value: 'Liam Carter (DOB: 1985-04-12, Member ID: MBR-1001)' },
      { label: 'Payer', value: 'Aetna Commercial · Group GRP-8801 (Active)' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: Z00.00 · CPT: 99213 · Price: $185.00' },
    ],
    steps: [
      'Click Create Claim (top-right green button or Create Claim tab).',
      'Step 1 (Patient): Enter Liam Carter, DOB 1985-04-12, Member ID MBR-1001 → Next.',
      'Step 2 (Insurance & Payer): Select Aetna Commercial, Group GRP-8801 → Next.',
      'Step 3 (Provider & Encounter): Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Step 4 (Claim & Scrub): Enter ICD-10 Z00.00, CPT 99213, Price $185.00 → click Create Claim & Run 13-Point Scrub.',
      'Open the claim → click Transmit Claim (receives 277CA Accepted).',
      'In Simulate Payer Adjudication, select Paid (Full Payment) → click Run Payer Adjudication & ERA 835.',
      'Open Payment & Recovery → click Post Payment & Generate ERA → claim closes at $0.00 (optional: check Contractual Fee Schedule & PR-1/PR-2/PR-3 Patient Statement below).',
    ],
    presentationScript:
      'Notice how the 13-point scrubber catches zero errors on a clean claim, transmits immediately, and reconciles the ERA 835 payment down to $0.00 with zero manual touch.',
  },
  2: {
    scenarioNumber: 2,
    title: 'Partial Adjudication (Multi-line → 55% Paid)',
    goal: 'Demonstrate multi-line billing where one line pays and the second line receives a CO-59 bundling denial.',
    sampleData: [
      { label: 'Patient', value: 'Maya Patel (DOB: 1979-08-22, Member ID: MBR-1002)' },
      { label: 'Payer', value: 'BlueCross BlueShield · Group GRP-8802' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPTs', value: 'ICD-10: M25.51 · Line 1: 99214 ($240.00) · Line 2: 20610 ($180.00)' },
    ],
    steps: [
      'Click Create Claim → enter Maya Patel (DOB 1979-08-22, MBR-1002) → Next.',
      'Select BlueCross BlueShield, Group GRP-8802 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 M25.51, Line 1 CPT 99214 ($240.00) and Line 2 CPT 20610 ($180.00) → Create Claim & Run 13-Point Scrub.',
      'Open the claim → click Transmit Claim.',
      'In Simulate Payer Adjudication, select Partially Paid (CO-59) → click Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → click Run AI Analysis → open Payment & Recovery → click Post Payment & Generate ERA.',
    ],
    presentationScript:
      'When payers pay only part of a multi-line claim, our platform isolates the denied line (CO-59), runs AI root-cause analysis, and posts the partial ERA without holding up the paid portion.',
  },
  3: {
    scenarioNumber: 3,
    title: 'Authorization Denial (CO-197 → Appeal with Auth)',
    goal: 'Show how a CO-197 missing-authorization denial is resolved by attaching the existing Prior Auth # and appealing.',
    sampleData: [
      { label: 'Patient', value: 'Noah Brooks (DOB: 1990-02-15, Member ID: MBR-1003)' },
      { label: 'Payer', value: 'UnitedHealthcare · Group GRP-8803' },
      { label: 'Provider & Auth', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01 · Auth #: AUTH-99421' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: M54.5 · CPT: 72148 · Price: $450.00' },
    ],
    steps: [
      'Click Create Claim → enter Noah Brooks (DOB 1990-02-15, MBR-1003) → Next.',
      'Select UnitedHealthcare, Group GRP-8803 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01, Auth # AUTH-99421 (or click Run 278 Check) → Next.',
      'Enter ICD-10 M54.5, CPT 72148, Price $450.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-197 (Missing Auth) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → open AI Appeal Center → Draft AI Appeal (attach Prior Auth).',
      'Open Human Review → Approve → open Submission Tracking → select Appeal Approved → Transmit Approved Packet.',
      'Open Payment & Recovery → Post Payment & Generate ERA.',
    ],
    presentationScript:
      'Even when a payer denies for missing authorization, the AI finds AUTH-99421 already on file, drafts the appeal packet, routes it through human sign-off, and recovers the full $450.00.',
  },
  4: {
    scenarioNumber: 4,
    title: 'Coding Correction (CO-4 → Corrected Claim)',
    goal: 'Show how a CO-4 modifier denial triggers a Frequency 7 Corrected Claim instead of a traditional appeal.',
    sampleData: [
      { label: 'Patient', value: 'Ava Chen (DOB: 1982-11-03, Member ID: MBR-1004)' },
      { label: 'Payer', value: 'Cigna Health · Group GRP-8804' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: E11.9 · CPT: 99214 → fix to 99214-25 · Price: $240.00' },
    ],
    steps: [
      'Click Create Claim → enter Ava Chen (DOB 1982-11-03, MBR-1004) → Next.',
      'Select Cigna Health, Group GRP-8804 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 E11.9, CPT 99214, Price $240.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-4 (Coding/Modifier) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → click Create Corrected Claim (Frequency 7), update CPT to 99214-25 → Run Claim Scrub.',
      'Open Human Review → Approve → open Submission Tracking → select Claim Accepted → Transmit Approved Packet.',
    ],
    presentationScript:
      'Instead of wasting weeks on a formal appeal for a modifier issue, the AI recommends a Frequency 7 Corrected Claim, applies modifier -25, re-scrubs, and gets accepted.',
  },
  5: {
    scenarioNumber: 5,
    title: 'Medical Necessity (CO-50 → AI Appeal)',
    goal: 'Demonstrate an AI-drafted medical necessity appeal citing clinical notes for a high-dollar stress echo.',
    sampleData: [
      { label: 'Patient', value: 'Ethan Ross (DOB: 1968-06-19, Member ID: MBR-1005)' },
      { label: 'Payer', value: 'Aetna Commercial · Group GRP-8801' },
      { label: 'Provider & Note', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01 · Note: Chest pain' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: R07.9 · CPT: 93350 · Price: $620.00' },
    ],
    steps: [
      'Click Create Claim → enter Ethan Ross (DOB 1968-06-19, MBR-1005) → Next.',
      'Select Aetna Commercial, Group GRP-8801 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01, Note: Chest pain → Next.',
      'Enter ICD-10 R07.9, CPT 93350, Price $620.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-50 (Medical Necessity) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → AI Appeal Center → Draft AI Appeal.',
      'Open Human Review → Approve → Submission Tracking → select Appeal Approved → Transmit Approved Packet.',
    ],
    presentationScript:
      'For CO-50 medical necessity denials, the AI reads the encounter note ("Chest pain"), cites clinical guidelines, and drafts a payer-ready appeal letter in seconds.',
  },
  6: {
    scenarioNumber: 6,
    title: 'Documentation Request (CO-16 → Upload Records)',
    goal: 'Show how missing clinical records (CO-16) are attached from the Documents tab before appealing.',
    sampleData: [
      { label: 'Patient', value: 'Sofia Diaz (DOB: 1974-09-28, Member ID: MBR-1006)' },
      { label: 'Payer', value: 'Humana Medicare · Group GRP-8805' },
      { label: 'Provider & Note', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01 · Note: Op report' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: K80.20 · CPT: 47562 · Price: $1,850.00' },
    ],
    steps: [
      'Click Create Claim → enter Sofia Diaz (DOB 1974-09-28, MBR-1006) → Next.',
      'Select Humana Medicare, Group GRP-8805 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01, Note: Op report → Next.',
      'Enter ICD-10 K80.20, CPT 47562, Price $1,850.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-16 (Missing Records) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → go to Documents tab and upload/link Clinical Notes.',
      'Open AI Appeal Center → Draft AI Appeal → Human Review → Approve → Submission Tracking → Appeal Approved → Transmit Approved Packet.',
    ],
    presentationScript:
      'When a payer requests an operative report (CO-16), the platform flags the missing document, lets staff link it from Documents, and bundles it into the appeal packet.',
  },
  7: {
    scenarioNumber: 7,
    title: 'Duplicate Prevention (CO-18 → Write-Off)',
    goal: 'Show that the AI knows when NOT to appeal—recommending a clean write-off for a true duplicate claim.',
    sampleData: [
      { label: 'Patient', value: 'Lucas Reed (DOB: 1992-01-10, Member ID: MBR-1007)' },
      { label: 'Payer', value: 'BlueCross BlueShield · Group GRP-8802' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: J06.9 · CPT: 99213 · Price: $165.00' },
    ],
    steps: [
      'Click Create Claim → enter Lucas Reed (DOB 1992-01-10, MBR-1007) → Next.',
      'Select BlueCross BlueShield, Group GRP-8802 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 J06.9, CPT 99213, Price $165.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-18 (Duplicate Claim) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis (recommends WRITE_OFF) → click Close Claim.',
    ],
    presentationScript:
      'Smart RCM is also about knowing what NOT to work. On a CO-18 duplicate, the AI recommends a write-off so your team never wastes time appealing an uncollectible duplicate.',
  },
  8: {
    scenarioNumber: 8,
    title: 'Eligibility Error (CO-27 → Secondary Policy)',
    goal: 'Recover a CO-27 inactive-coverage denial by switching the claim to the active secondary policy on file.',
    sampleData: [
      { label: 'Patient', value: 'Chloe Kim (DOB: 1988-05-14, Member ID: MBR-1008)' },
      { label: 'Payers', value: 'Inactive Primary: Cigna Health · Active Secondary: Aetna Commercial' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: Z00.00 · CPT: 99214 · Price: $210.00' },
    ],
    steps: [
      'Click Create Claim → enter Chloe Kim (DOB 1988-05-14, MBR-1008) → Next.',
      'Select Inactive Primary Cigna Health (with Active Secondary Aetna Commercial on file) → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 Z00.00, CPT 99214, Price $210.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-27 (Inactive Coverage) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → switch claim to Active Secondary Aetna Commercial → Run Claim Scrub → Transmit Claim.',
    ],
    presentationScript:
      'Instead of billing the patient when primary coverage lapses, the AI detects the active secondary Aetna policy on file, re-routes the claim, and recovers the $210.00.',
  },
  9: {
    scenarioNumber: 9,
    title: 'Demographic / Member Fix (CO-16 / N56)',
    goal: 'Fix an invalid Member ID rejection (CO-16 / N56) using a Corrected Claim.',
    sampleData: [
      { label: 'Patient', value: 'Owen Scott (DOB: 1976-12-01, Bad ID: BAD-ID-99 → Fix: MBR-1009)' },
      { label: 'Payer', value: 'UnitedHealthcare · Group GRP-8803' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: R51.9 · CPT: 70450 · Price: $520.00' },
    ],
    steps: [
      'Click Create Claim → enter Owen Scott, DOB 1976-12-01, Member ID BAD-ID-99 → Next.',
      'Select UnitedHealthcare, Group GRP-8803 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 R51.9, CPT 70450, Price $520.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Rejected / CO-16 N56 → Run Payer Adjudication & ERA 835.',
      'Click Create Corrected Claim, fix Member ID to MBR-1009 → Run Claim Scrub.',
      'Open Human Review → Approve → Submission Tracking → select Claim Accepted → Transmit Approved Packet.',
    ],
    presentationScript:
      'Front-desk typos happen. Here, BAD-ID-99 triggers an N56 rejection, which is corrected to MBR-1009, re-scrubbed, approved, and accepted by the payer.',
  },
  10: {
    scenarioNumber: 10,
    title: 'Timely Filing (CO-29)',
    goal: 'Demonstrate timely-filing denial handling (DOS > 90 days) with human review and escalation.',
    sampleData: [
      { label: 'Patient', value: 'Grace Hall (DOB: 1965-03-30, Member ID: MBR-1010)' },
      { label: 'Payer', value: 'Aetna Commercial · Group GRP-8801' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-07-01 (>90 days)' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: R07.9 · CPT: 93000 · Price: $190.00' },
    ],
    steps: [
      'Click Create Claim → enter Grace Hall (DOB 1965-03-30, MBR-1010) → Next.',
      'Select Aetna Commercial, Group GRP-8801 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-07-01 (>90 days) → Next.',
      'Enter ICD-10 R07.9, CPT 93000, Price $190.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Denied — CO-29 (Timely Filing) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → open Human Review → Approve (or Escalate).',
    ],
    presentationScript:
      'For timely-filing denials (CO-29), the system flags the >90-day gap and routes it to Human Review so compliance can attach clearinghouse proof of timely submission or escalate.',
  },
  11: {
    scenarioNumber: 11,
    title: 'Failure & Retry (504 Technical Timeout)',
    goal: 'Show automatic/manual exponential-backoff retry recovering from a transient 504 gateway timeout.',
    sampleData: [
      { label: 'Patient', value: 'Leo Ward (DOB: 1981-07-07, Member ID: MBR-1011)' },
      { label: 'Payer', value: 'BlueCross BlueShield · Group GRP-8802' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: M54.5 · CPT: 72148 · Price: $450.00' },
    ],
    steps: [
      'Click Create Claim → enter Leo Ward (DOB 1981-07-07, MBR-1011) → Next.',
      'Select BlueCross BlueShield, Group GRP-8802 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 M54.5, CPT 72148, Price $450.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → adjudicate Denied — CO-50 → Denial Workbench (Run AI Analysis) → AI Appeal Center (Draft AI Appeal) → Human Review (Approve).',
      'Open Submission Tracking → in Simulated Response dropdown select 11. Technical Timeout (504 - Retryable) → click Transmit Approved Packet (you can also switch between JSON, 837P EDI, 277CA, and 835 ERA in the inspector).',
      'Click Retry Technical Failure → exponential backoff retry executes and recovers to Succeeded.',
    ],
    presentationScript:
      'Clearinghouse gateways occasionally time out (504). Our platform distinguishes transient technical failures from business errors and recovers automatically with exponential backoff.',
  },
  12: {
    scenarioNumber: 12,
    title: 'Business Failure (422 Missing Attachment)',
    goal: 'Show how a 422 business failure blocks blind retries until the missing attachment is added.',
    sampleData: [
      { label: 'Patient', value: 'Nora Bell (DOB: 1989-10-18, Member ID: MBR-1012)' },
      { label: 'Payer', value: 'Cigna Health · Group GRP-8804' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: I10 · CPT: 99215 · Price: $320.00' },
    ],
    steps: [
      'Click Create Claim → enter Nora Bell (DOB 1989-10-18, MBR-1012) → Next.',
      'Select Cigna Health, Group GRP-8804 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 I10, CPT 99215, Price $320.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → adjudicate Denied — CO-16 → AI Appeal Center (Draft) → Human Review (Approve).',
      'Open Submission Tracking → select Missing Attachment (422) → click Transmit Approved Packet (auto-retry is blocked).',
      'Open Documents tab → attach missing record → Human Review → Approve → Submission Tracking → Transmit Approved Packet.',
    ],
    presentationScript:
      'Unlike a 504 timeout, a 422 Missing Attachment is a business error—retrying blindly would fail every time. We block auto-retry, prompt for the missing file, and resubmit cleanly.',
  },
  13: {
    scenarioNumber: 13,
    title: 'Appeal Recovery & Settlement',
    goal: 'Walk through full financial recovery after an appeal is approved, settling the claim to $0.00.',
    sampleData: [
      { label: 'Patient', value: 'Eli Price (DOB: 1972-04-25, Member ID: MBR-1013)' },
      { label: 'Payer', value: 'UnitedHealthcare · Group GRP-8803' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: S93.40 · CPT: 99284 · Price: $680.00' },
    ],
    steps: [
      'Click Create Claim → enter Eli Price (DOB 1972-04-25, MBR-1013) → Next.',
      'Select UnitedHealthcare, Group GRP-8803 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 S93.40, CPT 99284, Price $680.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → adjudicate Denied — CO-22 → AI Appeal Center (Draft) → Human Review (Approve).',
      'Open Submission Tracking → select Appeal Approved → click Transmit Approved Packet.',
      'Open Payment & Recovery → click Post Payment & Generate ERA → $0.00 balance, Closed (optional: generate a PR-1/PR-2/PR-3 Patient Statement or Payment Plan).',
    ],
    presentationScript:
      'This closes the loop from denial to cash in the bank: once the appeal is approved, Payment & Recovery posts the ERA 835 and reconciles the $680.00 balance to $0.00.',
  },
  14: {
    scenarioNumber: 14,
    title: 'Level 2 Escalation',
    goal: 'Show what happens when a Level 1 appeal is rejected and escalated to Level 2 review.',
    sampleData: [
      { label: 'Patient', value: 'Zoe Adams (DOB: 1994-08-09, Member ID: MBR-1014)' },
      { label: 'Payer', value: 'Humana Medicare · Group GRP-8805' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Diagnosis & CPT', value: 'ICD-10: M54.2 · CPT: 99213 · Price: $175.00' },
    ],
    steps: [
      'Click Create Claim → enter Zoe Adams (DOB 1994-08-09, MBR-1014) → Next.',
      'Select Humana Medicare, Group GRP-8805 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Enter ICD-10 M54.2, CPT 99213, Price $175.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → adjudicate Denied — CO-185 → AI Appeal Center (Draft) → Human Review (Approve).',
      'Open Submission Tracking → select Appeal Rejected → click Transmit Approved Packet.',
      'Open Human Review → click Escalate to trigger Level 2 Escalation.',
    ],
    presentationScript:
      'When a payer rejects a Level 1 appeal, the claim doesn’t fall through the cracks—Human Review surfaces a one-click Escalate action to route it to Level 2.',
  },
  15: {
    scenarioNumber: 15,
    title: 'Compound Denial (UB-04 with CO-16 + CO-50)',
    goal: 'Demonstrate a complex institutional UB-04 claim with two simultaneous denial codes (CO-16 + CO-50).',
    sampleData: [
      { label: 'Patient', value: 'Jack Stone (DOB: 1960-11-11, Member ID: MBR-1015)' },
      { label: 'Payer', value: 'Aetna Commercial · Group GRP-8801' },
      { label: 'Provider & DOS', value: 'Dr. Elena Vance, MD · DOS: 2026-12-01' },
      { label: 'Format & Codes', value: 'UB-04 · ICD-10: M54.5 · CPT: 72148 · Price: $950.00' },
    ],
    steps: [
      'Click Create Claim → enter Jack Stone (DOB 1960-11-11, MBR-1015) → Next.',
      'Select Aetna Commercial, Group GRP-8801 → Next.',
      'Select Dr. Elena Vance, MD, DOS 2026-12-01 → Next.',
      'Select UB-04 format, enter ICD-10 M54.5, CPT 72148, Price $950.00 → Create Claim & Run 13-Point Scrub.',
      'Open claim → Transmit Claim → select Compound Denial (CO-16 + CO-50) → Run Payer Adjudication & ERA 835.',
      'Open Denial Workbench → Run AI Analysis → open Human Review (sequence/override & Approve) → Submission Tracking → Appeal Approved → Transmit Approved Packet.',
    ],
    presentationScript:
      'Institutional UB-04 claims often come back with multiple denial codes at once. Here the AI sequences both CO-16 and CO-50 together so nothing is missed on resubmission.',
  },
};
