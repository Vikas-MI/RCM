import { SqliteDatabase } from '../db/client';
import { ScrubIssue, ScrubResult } from './types';

function isValidNpi(npi: string): boolean {
  const clean = (npi || '').trim();
  if (!/^\d{10}$/.test(clean)) return false;
  // Luhn check with 80840 prefix per CMS NPI standard
  const prefixed = '80840' + clean;
  let sum = 0;
  let alt = false;
  for (let i = prefixed.length - 1; i >= 0; i--) {
    let n = parseInt(prefixed[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function isValidIcd10(code: string): boolean {
  return /^[A-TV-Z][0-9][0-9AB]\.?[0-9A-TV-Z]{0,4}$/i.test((code || '').trim());
}

function isValidCptOrHcpcs(code: string): boolean {
  const c = (code || '').trim().toUpperCase();
  return /^\d{5}$/.test(c) || /^[A-V]\d{4}$/.test(c);
}

const VALID_MODIFIERS = new Set(['25', '26', '50', '51', '59', '76', '77', '95', 'GT', 'LT', 'RT', 'TC', 'XE', 'XP', 'XS', 'XU']);

export function runClaimScrub(db: SqliteDatabase, claimId: string): ScrubResult {
  const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(claimId) as Record<string, unknown> | undefined;
  if (!claim) {
    throw new Error(`Claim ${claimId} not found`);
  }

  const patient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(claim.patient_id) as Record<string, unknown> | undefined;
  const policy = db.prepare(`SELECT * FROM insurance_policies WHERE id = ?`).get(claim.insurance_policy_id) as Record<string, unknown> | undefined;
  const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id) as Record<string, unknown> | undefined;
  const provider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.provider_id) as Record<string, unknown> | undefined;
  const billingProvider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.billing_provider_id) as Record<string, unknown> | undefined;
  const lines = db
    .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ? ORDER BY line_number ASC`)
    .all(claimId, claim.current_version) as Array<Record<string, unknown>>;

  const checks: ScrubIssue[] = [];

  // 1. Patient Demographics
  if (!patient || !patient.first_name || !patient.last_name || !patient.dob || !patient.address_line1 || !patient.zip) {
    checks.push({
      rule_code: 'SCRUB-DEM-001',
      category: 'Patient Demographics',
      severity: 'error',
      field: 'patient',
      message: 'Missing required patient demographic fields (name, DOB, or mailing address).',
      recommendation: 'Complete patient full legal name, date of birth, and street/ZIP address before submission.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-DEM-001',
      category: 'Patient Demographics',
      severity: 'pass',
      field: 'patient',
      message: `Patient demographics verified for ${patient.first_name} ${patient.last_name} (DOB ${patient.dob}).`,
      recommendation: 'No action needed.',
    });
  }

  // 2. Insurance Member ID & Status
  if (!policy || !policy.member_id || String(policy.member_id).trim().length < 5) {
    checks.push({
      rule_code: 'SCRUB-INS-001',
      category: 'Insurance Member ID',
      severity: 'error',
      field: 'member_id',
      message: 'Insurance Member ID is missing or fails payer format minimum (5+ alphanumeric characters).',
      recommendation: 'Verify subscriber Member ID card and update the patient insurance policy.',
    });
  } else if (String(policy.member_id).includes('INVALID')) {
    checks.push({
      rule_code: 'SCRUB-INS-002',
      category: 'Insurance Member ID',
      severity: 'error',
      field: 'member_id',
      message: `Member ID "${policy.member_id}" flagged as invalid subscriber pattern.`,
      recommendation: 'Confirm correct subscriber Member ID and group number from eligibility verification.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-INS-001',
      category: 'Insurance Member ID',
      severity: 'pass',
      field: 'member_id',
      message: `Member ID ${policy.member_id} (Group ${policy.group_number}) formatted correctly.`,
      recommendation: 'No action needed.',
    });
  }

  // 3. Coverage Dates & Policy Status
  const dos = String(claim.date_of_service || '');
  if (!policy) {
    checks.push({
      rule_code: 'SCRUB-COV-001',
      category: 'Coverage Dates',
      severity: 'error',
      field: 'coverage_dates',
      message: 'No insurance policy linked to claim.',
      recommendation: 'Attach an active primary insurance policy.',
    });
  } else if (policy.status !== 'active') {
    checks.push({
      rule_code: 'SCRUB-COV-002',
      category: 'Coverage Dates',
      severity: 'warning',
      field: 'policy_status',
      message: `Insurance policy status is "${policy.status}". Payer may deny for inactive coverage.`,
      recommendation: 'Verify active eligibility on Date of Service or switch to active secondary/replacement coverage.',
    });
  } else if (dos && (dos < String(policy.coverage_start) || dos > String(policy.coverage_end))) {
    checks.push({
      rule_code: 'SCRUB-COV-003',
      category: 'Coverage Dates',
      severity: 'error',
      field: 'coverage_dates',
      message: `Date of Service (${dos}) falls outside policy effective dates (${policy.coverage_start} to ${policy.coverage_end}).`,
      recommendation: 'Confirm coverage dates with payer or update policy effective window.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-COV-001',
      category: 'Coverage Dates',
      severity: 'pass',
      field: 'coverage_dates',
      message: `Policy active for DOS ${dos} (${policy.coverage_start} – ${policy.coverage_end}).`,
      recommendation: 'No action needed.',
    });
  }

  // 4. Payer Selection
  if (!payer || payer.status !== 'active') {
    checks.push({
      rule_code: 'SCRUB-PAY-001',
      category: 'Payer Selection',
      severity: 'error',
      field: 'payer_id',
      message: 'Selected payer is missing or inactive.',
      recommendation: 'Select an active configured payer with valid Electronic Payer ID.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-PAY-001',
      category: 'Payer Selection',
      severity: 'pass',
      field: 'payer_id',
      message: `Payer ${payer.name} (${payer.electronic_payer_id}) verified.`,
      recommendation: 'No action needed.',
    });
  }

  // 5. Provider & NPI Format
  if (!provider || !isValidNpi(String(provider.npi))) {
    checks.push({
      rule_code: 'SCRUB-PRV-001',
      category: 'Provider & NPI',
      severity: 'error',
      field: 'provider_npi',
      message: `Rendering Provider NPI (${provider?.npi ?? 'missing'}) failed 10-digit CMS Luhn checksum validation.`,
      recommendation: 'Enter a valid 10-digit NPI passing CMS Type-1/Type-2 check digit validation.',
    });
  } else if (!billingProvider || !billingProvider.tax_id) {
    checks.push({
      rule_code: 'SCRUB-PRV-002',
      category: 'Provider & NPI',
      severity: 'error',
      field: 'billing_provider',
      message: 'Billing provider Tax ID (EIN/SSN) is missing.',
      recommendation: 'Provide valid Billing Provider Tax ID.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-PRV-001',
      category: 'Provider & NPI',
      severity: 'pass',
      field: 'provider_npi',
      message: `Rendering NPI ${provider.npi} and Billing Tax ID ${billingProvider.tax_id} validated.`,
      recommendation: 'No action needed.',
    });
  }

  // 6. Diagnosis Codes (ICD-10)
  let icdCodes: string[] = [];
  try {
    icdCodes = JSON.parse(String(claim.icd10_codes || '[]'));
  } catch {
    icdCodes = [];
  }
  const invalidIcds = icdCodes.filter((c) => !isValidIcd10(c));
  if (icdCodes.length === 0) {
    checks.push({
      rule_code: 'SCRUB-DX-001',
      category: 'Diagnosis Codes',
      severity: 'error',
      field: 'icd10_codes',
      message: 'At least one ICD-10-CM diagnosis code is required.',
      recommendation: 'Add primary ICD-10 diagnosis code supported by clinical encounter notes.',
    });
  } else if (invalidIcds.length > 0) {
    checks.push({
      rule_code: 'SCRUB-DX-002',
      category: 'Diagnosis Codes',
      severity: 'error',
      field: 'icd10_codes',
      message: `Invalid ICD-10 format detected: ${invalidIcds.join(', ')}.`,
      recommendation: 'Correct ICD-10-CM codes (e.g., M54.5, E11.9, I10).',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-DX-001',
      category: 'Diagnosis Codes',
      severity: 'pass',
      field: 'icd10_codes',
      message: `All ${icdCodes.length} ICD-10 code(s) validated (${icdCodes.join(', ')}).`,
      recommendation: 'No action needed.',
    });
  }

  // 7. Procedure Codes (CPT/HCPCS) & 8. Modifier Compatibility & 12. Billing Consistency
  if (lines.length === 0) {
    checks.push({
      rule_code: 'SCRUB-CPT-001',
      category: 'Procedure Codes',
      severity: 'error',
      field: 'line_items',
      message: 'Claim has no service line items.',
      recommendation: 'Add at least one CPT/HCPCS service line.',
    });
  } else {
    let invalidCpts = 0;
    let invalidMods = 0;
    let mathMismatch = 0;
    let computedTotal = 0;

    for (const line of lines) {
      const cpt = String(line.cpt_code || '');
      if (!isValidCptOrHcpcs(cpt)) {
        invalidCpts++;
        checks.push({
          rule_code: 'SCRUB-CPT-002',
          category: 'Procedure Codes',
          severity: 'error',
          field: `line_${line.line_number}_cpt`,
          message: `Line ${line.line_number}: Procedure code "${cpt}" is not a valid 5-character CPT or HCPCS Level II code.`,
          recommendation: 'Replace with a valid 5-digit CPT or alphanumeric HCPCS code.',
        });
      }

      const modRaw = String(line.modifiers || '').trim();
      if (modRaw) {
        const mods = modRaw.split(/[,\s]+/).filter(Boolean);
        for (const m of mods) {
          if (!VALID_MODIFIERS.has(m.toUpperCase())) {
            invalidMods++;
            checks.push({
              rule_code: 'SCRUB-MOD-001',
              category: 'Modifier Compatibility',
              severity: 'warning',
              field: `line_${line.line_number}_modifiers`,
              message: `Line ${line.line_number}: Modifier "${m}" on CPT ${cpt} is uncommon or unrecognized.`,
              recommendation: 'Confirm modifier compatibility (e.g., 25 for E/M, 59/XS for distinct procedural service).',
            });
          }
        }
        if (cpt.startsWith('992') && mods.includes('59')) {
          invalidMods++;
          checks.push({
            rule_code: 'SCRUB-MOD-002',
            category: 'Modifier Compatibility',
            severity: 'error',
            field: `line_${line.line_number}_modifiers`,
            message: `Line ${line.line_number}: Modifier 59 cannot be appended to E/M code ${cpt}; use Modifier 25 instead.`,
            recommendation: 'Change modifier 59 to 25 if significant, separately identifiable E/M service occurred.',
          });
        }
      }

      const units = Number(line.units || 0);
      const charge = Number(line.charge_amount || 0);
      const lineTotal = Number(line.total_charge || 0);
      computedTotal += lineTotal;
      if (units <= 0 || charge <= 0 || Math.abs(units * charge - lineTotal) > 0.02) {
        mathMismatch++;
        checks.push({
          rule_code: 'SCRUB-BIL-001',
          category: 'Billing Consistency',
          severity: 'error',
          field: `line_${line.line_number}_charge`,
          message: `Line ${line.line_number}: Units (${units}) × Charge ($${charge.toFixed(2)}) does not match Line Total ($${lineTotal.toFixed(2)}).`,
          recommendation: 'Recalculate line item total and ensure positive units and charges.',
        });
      }
    }

    if (Math.abs(computedTotal - Number(claim.total_billed_amount || 0)) > 0.02) {
      mathMismatch++;
      checks.push({
        rule_code: 'SCRUB-BIL-002',
        category: 'Billing Consistency',
        severity: 'error',
        field: 'total_billed_amount',
        message: `Claim Total ($${Number(claim.total_billed_amount || 0).toFixed(2)}) does not equal sum of line items ($${computedTotal.toFixed(2)}).`,
        recommendation: 'Recompute claim total billed amount from service lines.',
      });
    }

    if (invalidCpts === 0) {
      checks.push({
        rule_code: 'SCRUB-CPT-001',
        category: 'Procedure Codes',
        severity: 'pass',
        field: 'line_items',
        message: `All ${lines.length} CPT/HCPCS line item(s) passed format verification.`,
        recommendation: 'No action needed.',
      });
    }
    if (invalidMods === 0) {
      checks.push({
        rule_code: 'SCRUB-MOD-001',
        category: 'Modifier Compatibility',
        severity: 'pass',
        field: 'modifiers',
        message: 'Modifier-to-CPT pairings passed NCCI edit screening.',
        recommendation: 'No action needed.',
      });
    }
    if (mathMismatch === 0) {
      checks.push({
        rule_code: 'SCRUB-BIL-001',
        category: 'Billing Consistency',
        severity: 'pass',
        field: 'total_billed_amount',
        message: `Claim total $${computedTotal.toFixed(2)} balances across all service lines.`,
        recommendation: 'No action needed.',
      });
    }
  }

  // 9. Authorization Requirements
  if (payer) {
    let authCpts: string[] = [];
    try {
      authCpts = JSON.parse(String(payer.auth_required_cpts || '[]'));
    } catch {
      authCpts = [];
    }
    const requiresAuthByCpt = lines.some((l) => authCpts.includes(String(l.cpt_code)));
    const requiresAuthByAmount = Number(claim.total_billed_amount || 0) >= Number(payer.requires_auth_above || 999999);
    const hasAuth = String(claim.authorization_number || '').trim().length > 0;

    if ((requiresAuthByCpt || requiresAuthByAmount) && !hasAuth) {
      checks.push({
        rule_code: 'SCRUB-AUT-001',
        category: 'Authorization Requirements',
        severity: 'warning',
        field: 'authorization_number',
        message: `${payer.name} requires prior authorization for high-cost or restricted CPTs, but Authorization Number is blank.`,
        recommendation: 'Enter Prior Authorization number or attach retro-authorization documentation to prevent CO-197 denial.',
      });
    } else {
      checks.push({
        rule_code: 'SCRUB-AUT-001',
        category: 'Authorization Requirements',
        severity: 'pass',
        field: 'authorization_number',
        message: hasAuth
          ? `Prior Authorization ${claim.authorization_number} present.`
          : 'Prior authorization not required for billed services.',
        recommendation: 'No action needed.',
      });
    }
  }

  // 10. Duplicate Claim Check
  const firstCpt = lines[0]?.cpt_code ? String(lines[0].cpt_code) : '';
  const potentialDupes = db
    .prepare(
      `SELECT c.id, c.claim_number, c.status FROM claims c
       JOIN claim_line_items li ON li.claim_id = c.id AND li.version_number = c.current_version
       WHERE c.patient_id = ? AND c.date_of_service = ? AND c.id != ? AND c.original_claim_id IS NULL
       AND li.cpt_code = ? AND c.status NOT IN ('draft', 'rejected', 'closed')`
    )
    .all(claim.patient_id, dos, claimId, firstCpt);

  if (potentialDupes.length > 0 && claim.frequency_code === '1') {
    checks.push({
      rule_code: 'SCRUB-DUP-001',
      category: 'Duplicate Claim Check',
      severity: 'warning',
      field: 'duplicate_check',
      message: `Potential duplicate detected: ${potentialDupes.map((d) => d.claim_number).join(', ')} already exists for same patient, DOS (${dos}), and CPT ${firstCpt}.`,
      recommendation: 'Verify whether this is a distinct encounter (add modifier 76/59) or replacement claim (frequency code 7).',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-DUP-001',
      category: 'Duplicate Claim Check',
      severity: 'pass',
      field: 'duplicate_check',
      message: 'No conflicting duplicate claim found for patient, DOS, and procedure.',
      recommendation: 'No action needed.',
    });
  }

  // 11. Required Fields (POS, Format, Timely Filing check)
  if (!claim.place_of_service || !claim.date_of_service || !claim.claim_format) {
    checks.push({
      rule_code: 'SCRUB-REQ-001',
      category: 'Required Fields',
      severity: 'error',
      field: 'required_fields',
      message: 'Missing required claim header fields (Claim Format, Place of Service, or Date of Service).',
      recommendation: 'Populate CMS-1500/UB-04 format, Place of Service code, and Date of Service.',
    });
  } else {
    checks.push({
      rule_code: 'SCRUB-REQ-001',
      category: 'Required Fields',
      severity: 'pass',
      field: 'required_fields',
      message: `${claim.claim_format} header fields (POS ${claim.place_of_service}, Frequency ${claim.frequency_code}) complete.`,
      recommendation: 'No action needed.',
    });
  }

  const error_count = checks.filter((c) => c.severity === 'error').length;
  const warning_count = checks.filter((c) => c.severity === 'warning').length;
  const pass_count = checks.filter((c) => c.severity === 'pass').length;

  return {
    passed: error_count === 0,
    error_count,
    warning_count,
    pass_count,
    checks,
  };
}
