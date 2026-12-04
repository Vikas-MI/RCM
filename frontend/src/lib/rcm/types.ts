export type ClaimFormat = 'CMS-1500' | 'UB-04';

export type ClaimStatus =
  | 'draft'
  | 'scrubbed_pass'
  | 'scrubbed_fail'
  | 'submitted'
  | 'accepted'
  | 'rejected'
  | 'pending'
  | 'additional_info_requested'
  | 'paid'
  | 'partially_paid'
  | 'denied'
  | 'corrected_draft'
  | 'appeal_drafted'
  | 'awaiting_human_approval'
  | 'approved_for_resubmission'
  | 'resubmitted'
  | 'appeal_approved'
  | 'appeal_partially_approved'
  | 'appeal_rejected'
  | 'technical_failure'
  | 'reconciled'
  | 'closed';

export type SimulatorOutcome =
  | 'claim_accepted'
  | 'claim_rejected'
  | 'claim_paid'
  | 'claim_partially_paid'
  | 'claim_denied'
  | 'appeal_approved'
  | 'appeal_partially_approved'
  | 'appeal_rejected'
  | 'additional_docs_requested'
  | 'pending'
  | 'technical_timeout'
  | 'invalid_request'
  | 'duplicate_submission'
  | 'missing_attachment'
  | 'invalid_claim_reference'
  | 'payer_unavailable';

export type DenialCategory =
  | 'missing_authorization'
  | 'medical_necessity'
  | 'incorrect_cpt'
  | 'missing_clinical_records'
  | 'duplicate_claim'
  | 'inactive_insurance'
  | 'invalid_member_info'
  | 'timely_filing'
  | 'multiple_reasons'
  | 'coding_mismatch';

export type AiRecommendedAction =
  | 'APPEAL'
  | 'CORRECTED_CLAIM'
  | 'ADDITIONAL_DOCUMENTATION'
  | 'ELIGIBILITY_CORRECTION'
  | 'CODING_CORRECTION'
  | 'AUTHORIZATION_FOLLOWUP'
  | 'MANUAL_REVIEW'
  | 'WRITE_OFF';

export type HumanReviewDecision =
  | 'pending'
  | 'approved'
  | 'edited_and_approved'
  | 'rejected'
  | 'more_info_requested'
  | 'returned_to_ai'
  | 'escalated';

export type DocumentType =
  | 'CMS-1500'
  | 'UB-04'
  | 'EOB'
  | 'ERA-835'
  | 'Denial Letter'
  | 'Clinical Notes'
  | 'Medical Records'
  | 'Prior Authorization'
  | 'Supporting Document';

export interface PatientRecord {
  id: string;
  patient_code: string;
  first_name: string;
  last_name: string;
  dob: string;
  gender: string;
  address_line1: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  email: string;
  created_at: string;
}

export interface PayerRecord {
  id: string;
  payer_code: string;
  name: string;
  plan_type: string;
  timely_filing_days: number;
  requires_auth_above: number;
  auth_required_cpts: string;
  electronic_payer_id: string;
  mock_rules_json: string;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface InsurancePolicyRecord {
  id: string;
  patient_id: string;
  payer_id: string;
  payer_name?: string;
  plan_type?: string;
  priority: 'primary' | 'secondary';
  member_id: string;
  group_number: string;
  subscriber_name: string;
  relationship: string;
  coverage_start: string;
  coverage_end: string;
  copay_amount: number;
  deductible_remaining: number;
  coinsurance_pct: number;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface ProviderRecord {
  id: string;
  name: string;
  npi: string;
  tax_id: string;
  facility_name: string;
  specialty: string;
  taxonomy_code: string;
  address: string;
  created_at: string;
}

export interface EncounterRecord {
  id: string;
  encounter_code: string;
  patient_id: string;
  provider_id: string;
  date_of_service: string;
  place_of_service: string;
  primary_diagnosis: string;
  secondary_diagnoses: string;
  procedure_summary: string;
  clinical_notes: string;
  authorization_number: string;
  created_at: string;
}

export interface ClaimLineItemRecord {
  id: string;
  claim_id: string;
  version_number: number;
  line_number: number;
  cpt_code: string;
  modifiers: string;
  diagnosis_pointers: string;
  description: string;
  service_date: string;
  place_of_service: string;
  units: number;
  charge_amount: number;
  total_charge: number;
}

export interface ClaimRecord {
  id: string;
  claim_number: string;
  patient_id: string;
  insurance_policy_id: string;
  secondary_policy_id: string | null;
  payer_id: string;
  provider_id: string;
  billing_provider_id: string;
  encounter_id: string;
  claim_format: ClaimFormat;
  frequency_code: string;
  original_claim_id: string | null;
  payer_claim_control_number: string | null;
  place_of_service: string;
  date_of_service: string;
  icd10_codes: string;
  authorization_number: string;
  total_billed_amount: number;
  allowed_amount: number;
  paid_amount: number;
  patient_responsibility: number;
  contractual_adjustment: number;
  denied_amount: number;
  recovered_amount: number;
  remaining_balance: number;
  status: ClaimStatus;
  current_version: number;
  scenario_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScrubIssue {
  rule_code: string;
  category: string;
  severity: 'error' | 'warning' | 'pass';
  field: string;
  message: string;
  recommendation: string;
}

export interface ScrubResult {
  passed: boolean;
  error_count: number;
  warning_count: number;
  pass_count: number;
  checks: ScrubIssue[];
}

export interface DashboardMetrics {
  totalClaims: number;
  draftClaims: number;
  submittedClaims: number;
  acceptedClaims: number;
  rejectedClaims: number;
  paidClaims: number;
  partiallyPaidClaims: number;
  deniedClaims: number;
  correctedClaims: number;
  appealsDrafted: number;
  awaitingHumanApproval: number;
  appealsSubmitted: number;
  appealsApproved: number;
  appealsRejected: number;
  technicalFailures: number;
  totalBilledAmount: number;
  totalDeniedAmount: number;
  potentialRecovery: number;
  actualRecoveredAmount: number;
  lifecycleDistribution: Array<{ label: string; count: number; amount: number }>;
  denialCategories: Array<{ category: string; count: number; amount: number }>;
  payerDenialTrends: Array<{ payer: string; total: number; denied: number; paid: number; denialRate: number }>;
  appealOutcomes: { approved: number; partiallyApproved: number; rejected: number; pending: number };
  correctedClaimStats: { total: number; accepted: number; paid: number; pending: number };
  financialRecovery: { billed: number; initialPaid: number; denied: number; recovered: number; patientResp: number };
  failureAnalysis: Array<{ type: string; count: number; retried: number }>;
}
