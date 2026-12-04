export const RCM_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  patient_code TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  dob TEXT NOT NULL,
  gender TEXT NOT NULL,
  address_line1 TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  zip TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payers (
  id TEXT PRIMARY KEY,
  payer_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  plan_type TEXT NOT NULL,
  timely_filing_days INTEGER NOT NULL DEFAULT 90,
  requires_auth_above REAL NOT NULL DEFAULT 500,
  auth_required_cpts TEXT NOT NULL DEFAULT '[]',
  electronic_payer_id TEXT NOT NULL,
  mock_rules_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS insurance_policies (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  payer_id TEXT NOT NULL REFERENCES payers(id),
  priority TEXT NOT NULL DEFAULT 'primary',
  member_id TEXT NOT NULL,
  group_number TEXT NOT NULL,
  subscriber_name TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Self',
  coverage_start TEXT NOT NULL,
  coverage_end TEXT NOT NULL,
  copay_amount REAL NOT NULL DEFAULT 25,
  deductible_remaining REAL NOT NULL DEFAULT 0,
  coinsurance_pct REAL NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  npi TEXT NOT NULL,
  tax_id TEXT NOT NULL,
  facility_name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  taxonomy_code TEXT NOT NULL,
  address TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS encounters (
  id TEXT PRIMARY KEY,
  encounter_code TEXT NOT NULL UNIQUE,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES providers(id),
  date_of_service TEXT NOT NULL,
  place_of_service TEXT NOT NULL,
  primary_diagnosis TEXT NOT NULL,
  secondary_diagnoses TEXT NOT NULL DEFAULT '[]',
  procedure_summary TEXT NOT NULL,
  clinical_notes TEXT NOT NULL,
  authorization_number TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS demo_scenarios (
  id TEXT PRIMARY KEY,
  scenario_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  expected_workflow_json TEXT NOT NULL,
  default_outcome TEXT NOT NULL,
  default_denial_category TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  last_claim_id TEXT,
  last_run_at TEXT
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  claim_number TEXT NOT NULL UNIQUE,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  insurance_policy_id TEXT NOT NULL REFERENCES insurance_policies(id),
  secondary_policy_id TEXT REFERENCES insurance_policies(id),
  payer_id TEXT NOT NULL REFERENCES payers(id),
  provider_id TEXT NOT NULL REFERENCES providers(id),
  billing_provider_id TEXT NOT NULL REFERENCES providers(id),
  encounter_id TEXT NOT NULL REFERENCES encounters(id),
  claim_format TEXT NOT NULL DEFAULT 'CMS-1500',
  frequency_code TEXT NOT NULL DEFAULT '1',
  original_claim_id TEXT REFERENCES claims(id),
  payer_claim_control_number TEXT,
  place_of_service TEXT NOT NULL DEFAULT '11',
  date_of_service TEXT NOT NULL,
  icd10_codes TEXT NOT NULL DEFAULT '[]',
  authorization_number TEXT NOT NULL DEFAULT '',
  total_billed_amount REAL NOT NULL DEFAULT 0,
  allowed_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  patient_responsibility REAL NOT NULL DEFAULT 0,
  contractual_adjustment REAL NOT NULL DEFAULT 0,
  denied_amount REAL NOT NULL DEFAULT 0,
  recovered_amount REAL NOT NULL DEFAULT 0,
  remaining_balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  current_version INTEGER NOT NULL DEFAULT 1,
  scenario_id TEXT REFERENCES demo_scenarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_versions (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  frequency_code TEXT NOT NULL DEFAULT '1',
  snapshot_json TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_line_items (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  line_number INTEGER NOT NULL,
  cpt_code TEXT NOT NULL,
  modifiers TEXT NOT NULL DEFAULT '',
  diagnosis_pointers TEXT NOT NULL DEFAULT 'A',
  description TEXT NOT NULL,
  service_date TEXT NOT NULL,
  place_of_service TEXT NOT NULL DEFAULT '11',
  units INTEGER NOT NULL DEFAULT 1,
  charge_amount REAL NOT NULL DEFAULT 0,
  total_charge REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS claim_validations (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  passed INTEGER NOT NULL,
  error_count INTEGER NOT NULL DEFAULT 0,
  warning_count INTEGER NOT NULL DEFAULT 0,
  checks_json TEXT NOT NULL,
  validated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_submissions (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  submission_type TEXT NOT NULL DEFAULT 'initial',
  submission_reference TEXT NOT NULL UNIQUE,
  clearinghouse_ref TEXT NOT NULL,
  payer_claim_control_number TEXT,
  idempotency_key TEXT NOT NULL,
  configured_outcome TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  submitted_by TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payer_acknowledgments (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES claim_submissions(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  ack_code TEXT NOT NULL,
  ack_status TEXT NOT NULL,
  clearinghouse_trace TEXT NOT NULL,
  message TEXT NOT NULL,
  raw_response_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS adjudications (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  submission_id TEXT REFERENCES claim_submissions(id),
  adjudication_status TEXT NOT NULL,
  billed_amount REAL NOT NULL,
  allowed_amount REAL NOT NULL,
  paid_amount REAL NOT NULL,
  contractual_adjustment REAL NOT NULL,
  deductible_amount REAL NOT NULL,
  coinsurance_amount REAL NOT NULL,
  copay_amount REAL NOT NULL,
  patient_responsibility REAL NOT NULL,
  denied_amount REAL NOT NULL,
  carc_codes_json TEXT NOT NULL DEFAULT '[]',
  rarc_codes_json TEXT NOT NULL DEFAULT '[]',
  explanation TEXT NOT NULL,
  adjudicated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS remittance_advice (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  adjudication_id TEXT REFERENCES adjudications(id),
  era_number TEXT NOT NULL UNIQUE,
  payer_id TEXT NOT NULL REFERENCES payers(id),
  payment_method TEXT NOT NULL DEFAULT 'ACH',
  check_eft_number TEXT NOT NULL,
  total_paid REAL NOT NULL,
  era_835_json TEXT NOT NULL,
  issued_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS denials (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  adjudication_id TEXT REFERENCES adjudications(id),
  denial_code TEXT NOT NULL,
  carc_code TEXT NOT NULL,
  rarc_code TEXT NOT NULL DEFAULT '',
  denial_category TEXT NOT NULL,
  denied_amount REAL NOT NULL,
  payer_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'detected',
  detected_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payer_policies (
  id TEXT PRIMARY KEY,
  payer_id TEXT NOT NULL REFERENCES payers(id) ON DELETE CASCADE,
  policy_code TEXT NOT NULL,
  title TEXT NOT NULL,
  cpt_codes TEXT NOT NULL,
  clinical_criteria TEXT NOT NULL,
  documentation_requirements TEXT NOT NULL,
  effective_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS denial_analyses (
  id TEXT PRIMARY KEY,
  denial_id TEXT NOT NULL REFERENCES denials(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  root_cause TEXT NOT NULL,
  validity_assessment TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  confidence_score REAL NOT NULL,
  reasoning_summary TEXT NOT NULL,
  plain_english_explanation TEXT NOT NULL,
  missing_info_json TEXT NOT NULL DEFAULT '[]',
  conflicting_info_json TEXT NOT NULL DEFAULT '[]',
  supporting_evidence_json TEXT NOT NULL DEFAULT '[]',
  potential_recovery REAL NOT NULL DEFAULT 0,
  human_override_action TEXT,
  override_reason TEXT,
  ai_mode TEXT NOT NULL DEFAULT 'deterministic',
  analyzed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT REFERENCES patients(id),
  encounter_id TEXT REFERENCES encounters(id),
  claim_id TEXT REFERENCES claims(id) ON DELETE CASCADE,
  denial_id TEXT REFERENCES denials(id),
  appeal_case_id TEXT,
  submission_id TEXT,
  doc_type TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  content_text TEXT NOT NULL,
  preview_data_url TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_extractions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES claim_documents(id) ON DELETE CASCADE,
  extracted_fields_json TEXT NOT NULL,
  overall_confidence REAL NOT NULL,
  missing_fields_json TEXT NOT NULL DEFAULT '[]',
  manually_corrected INTEGER NOT NULL DEFAULT 0,
  extracted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appeal_cases (
  id TEXT PRIMARY KEY,
  appeal_number TEXT NOT NULL UNIQUE,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  denial_id TEXT NOT NULL REFERENCES denials(id) ON DELETE CASCADE,
  appeal_level INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  requested_amount REAL NOT NULL DEFAULT 0,
  approved_amount REAL NOT NULL DEFAULT 0,
  payer_decision_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appeal_drafts (
  id TEXT PRIMARY KEY,
  appeal_case_id TEXT NOT NULL REFERENCES appeal_cases(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  subject_line TEXT NOT NULL,
  letter_body TEXT NOT NULL,
  sections_json TEXT NOT NULL,
  policy_references_json TEXT NOT NULL DEFAULT '[]',
  checklist_json TEXT NOT NULL DEFAULT '[]',
  ai_mode TEXT NOT NULL DEFAULT 'deterministic',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appeal_evidence (
  id TEXT PRIMARY KEY,
  appeal_case_id TEXT NOT NULL REFERENCES appeal_cases(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES claim_documents(id) ON DELETE CASCADE,
  evidence_label TEXT NOT NULL,
  relevance_note TEXT NOT NULL,
  attached_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corrected_claims (
  id TEXT PRIMARY KEY,
  original_claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  corrected_claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  denial_id TEXT REFERENCES denials(id),
  frequency_code TEXT NOT NULL DEFAULT '7',
  payer_original_icn TEXT NOT NULL,
  correction_reason TEXT NOT NULL,
  changed_fields_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS human_reviews (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  denial_id TEXT REFERENCES denials(id),
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  ai_recommendation TEXT NOT NULL,
  potential_recovery REAL NOT NULL DEFAULT 0,
  risk_indicators_json TEXT NOT NULL DEFAULT '[]',
  missing_info_json TEXT NOT NULL DEFAULT '[]',
  decision TEXT NOT NULL DEFAULT 'pending',
  reviewer_name TEXT,
  reviewer_comments TEXT,
  changes_made TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submission_attempts (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  human_review_id TEXT REFERENCES human_reviews(id),
  submission_method TEXT NOT NULL DEFAULT 'X12-837P / Portal API',
  idempotency_key TEXT NOT NULL UNIQUE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  request_payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  failure_type TEXT,
  error_code TEXT,
  error_message TEXT,
  can_retry INTEGER NOT NULL DEFAULT 0,
  recommended_next_step TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payer_responses (
  id TEXT PRIMARY KEY,
  submission_attempt_id TEXT NOT NULL REFERENCES submission_attempts(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  response_code TEXT NOT NULL,
  outcome TEXT NOT NULL,
  payer_reference TEXT NOT NULL,
  response_message TEXT NOT NULL,
  response_payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retry_history (
  id TEXT PRIMARY KEY,
  submission_attempt_id TEXT NOT NULL REFERENCES submission_attempts(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  retry_number INTEGER NOT NULL,
  backoff_ms INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  notes TEXT NOT NULL,
  retried_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  remittance_id TEXT REFERENCES remittance_advice(id),
  payment_type TEXT NOT NULL,
  amount REAL NOT NULL,
  payer_name TEXT NOT NULL,
  reference_number TEXT NOT NULL,
  posted_by TEXT NOT NULL,
  posted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS adjustments (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  payment_id TEXT REFERENCES payments(id),
  group_code TEXT NOT NULL,
  carc_code TEXT NOT NULL,
  description TEXT NOT NULL,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reconciliation_records (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  billed_amount REAL NOT NULL,
  allowed_amount REAL NOT NULL,
  initial_payment REAL NOT NULL,
  additional_recovery REAL NOT NULL,
  total_paid REAL NOT NULL,
  contractual_adjustment REAL NOT NULL,
  patient_responsibility REAL NOT NULL,
  remaining_balance REAL NOT NULL,
  status TEXT NOT NULL,
  reconciled_by TEXT NOT NULL,
  reconciled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_processing_logs (
  id TEXT PRIMARY KEY,
  claim_id TEXT REFERENCES claims(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  ai_mode TEXT NOT NULL,
  model_name TEXT NOT NULL,
  input_summary TEXT NOT NULL,
  output_summary TEXT NOT NULL,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  confidence_score REAL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  claim_id TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claim_timeline_events (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  step_name TEXT NOT NULL,
  status TEXT NOT NULL,
  actor TEXT NOT NULL,
  reference_id TEXT,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;
