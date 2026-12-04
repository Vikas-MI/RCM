import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { entityType, data } = body as { entityType: string; data: Record<string, unknown> };
    const ts = nowIso();

    if (entityType === 'patient') {
      const id = genId('pat');
      const code = String(data.patient_code || `PAT-${Math.floor(10000 + Math.random() * 89999)}`);
      db.prepare(
        `INSERT INTO patients (id, patient_code, first_name, last_name, dob, gender, address_line1, city, state, zip, phone, email, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        String(data.first_name || ''),
        String(data.last_name || ''),
        String(data.dob || ''),
        String(data.gender || 'Other'),
        String(data.address_line1 || ''),
        String(data.city || ''),
        String(data.state || ''),
        String(data.zip || ''),
        String(data.phone || ''),
        String(data.email || ''),
        ts
      );
      addAuditLog(db, { entityType: 'patient', entityId: id, action: 'patient_created', actor: 'Intake Coordinator', details: { code } });
      return NextResponse.json({ id, patient_code: code });
    }

    if (entityType === 'insurance_policy') {
      const id = genId('pol');
      db.prepare(
        `INSERT INTO insurance_policies (id, patient_id, payer_id, priority, member_id, group_number, subscriber_name, relationship, coverage_start, coverage_end, copay_amount, deductible_remaining, coinsurance_pct, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        String(data.patient_id),
        String(data.payer_id),
        String(data.priority || 'primary'),
        String(data.member_id || ''),
        String(data.group_number || ''),
        String(data.subscriber_name || ''),
        String(data.relationship || 'Self'),
        String(data.coverage_start || '2026-01-01'),
        String(data.coverage_end || '2026-12-31'),
        Number(data.copay_amount || 25),
        Number(data.deductible_remaining || 0),
        Number(data.coinsurance_pct || 20),
        String(data.status || 'active'),
        ts
      );
      addAuditLog(db, { entityType: 'insurance_policy', entityId: id, action: 'insurance_policy_created', actor: 'Eligibility Desk', details: { member_id: data.member_id } });
      return NextResponse.json({ id });
    }

    if (entityType === 'provider') {
      const id = genId('prv');
      db.prepare(
        `INSERT INTO providers (id, name, npi, tax_id, facility_name, specialty, taxonomy_code, address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        String(data.name || ''),
        String(data.npi || ''),
        String(data.tax_id || ''),
        String(data.facility_name || ''),
        String(data.specialty || ''),
        String(data.taxonomy_code || '207Q00000X'),
        String(data.address || ''),
        ts
      );
      addAuditLog(db, { entityType: 'provider', entityId: id, action: 'provider_created', actor: 'Credentialing Admin', details: { npi: data.npi } });
      return NextResponse.json({ id });
    }

    if (entityType === 'encounter') {
      const id = genId('enc');
      const code = String(data.encounter_code || `ENC-${Math.floor(10000 + Math.random() * 89999)}`);
      db.prepare(
        `INSERT INTO encounters (id, encounter_code, patient_id, provider_id, date_of_service, place_of_service, primary_diagnosis, secondary_diagnoses, procedure_summary, clinical_notes, authorization_number, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        String(data.patient_id),
        String(data.provider_id),
        String(data.date_of_service),
        String(data.place_of_service || '11'),
        String(data.primary_diagnosis || ''),
        JSON.stringify(data.secondary_diagnoses || []),
        String(data.procedure_summary || ''),
        String(data.clinical_notes || ''),
        String(data.authorization_number || ''),
        ts
      );
      addAuditLog(db, { entityType: 'encounter', entityId: id, action: 'encounter_created', actor: 'Clinical EHR', details: { code } });
      return NextResponse.json({ id, encounter_code: code });
    }

    if (entityType === 'payer') {
      const id = genId('pay');
      db.prepare(
        `INSERT INTO payers (id, payer_code, name, plan_type, timely_filing_days, requires_auth_above, auth_required_cpts, electronic_payer_id, mock_rules_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        String(data.payer_code || 'CUSTOM').toUpperCase(),
        String(data.name || ''),
        String(data.plan_type || 'PPO'),
        Number(data.timely_filing_days || 90),
        Number(data.requires_auth_above || 500),
        JSON.stringify(data.auth_required_cpts || []),
        String(data.electronic_payer_id || '99999'),
        JSON.stringify(data.mock_rules || {}),
        String(data.status || 'active'),
        ts
      );
      addAuditLog(db, { entityType: 'payer', entityId: id, action: 'payer_created', actor: 'RCM Admin', details: { name: data.name } });
      return NextResponse.json({ id });
    }

    return NextResponse.json({ error: 'Unsupported entityType' }, { status: 400 });
  } catch (error) {
    console.error('Entity creation error:', error);
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { action } = body as { action: string };
    const ts = nowIso();

    if (action === 'update_setting') {
      db.prepare(`INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
        String(body.key),
        String(body.value),
        ts
      );
      addAuditLog(db, { entityType: 'settings', entityId: String(body.key), action: 'setting_updated', actor: 'RCM Admin', details: { value: body.value } });
      return NextResponse.json({ ok: true });
    }

    if (action === 'update_policy') {
      db.prepare(`UPDATE insurance_policies SET member_id = ?, group_number = ?, status = ?, coverage_start = ?, coverage_end = ? WHERE id = ?`).run(
        String(body.member_id),
        String(body.group_number),
        String(body.status),
        String(body.coverage_start),
        String(body.coverage_end),
        String(body.id)
      );
      addAuditLog(db, { entityType: 'insurance_policy', entityId: String(body.id), action: 'policy_updated', actor: 'Eligibility Desk', details: body });
      return NextResponse.json({ ok: true });
    }

    if (action === 'update_payer') {
      db.prepare(`UPDATE payers SET timely_filing_days = ?, requires_auth_above = ?, status = ? WHERE id = ?`).run(
        Number(body.timely_filing_days),
        Number(body.requires_auth_above),
        String(body.status),
        String(body.id)
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
