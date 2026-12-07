import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, addTimelineEvent, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const payerId = searchParams.get('payerId');
    const q = (searchParams.get('q') || '').trim().toLowerCase();

    let rows = db
      .prepare(
        `SELECT c.*, p.first_name || ' ' || p.last_name AS patient_name, p.patient_code,
                pay.name AS payer_name, pay.payer_code, prv.name AS provider_name,
                pol.member_id, pol.status AS policy_status
         FROM claims c
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         JOIN providers prv ON prv.id = c.provider_id
         JOIN insurance_policies pol ON pol.id = c.insurance_policy_id
         ORDER BY c.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    if (status && status !== 'all') {
      rows = rows.filter((r) => r.status === status);
    }
    if (payerId && payerId !== 'all') {
      rows = rows.filter((r) => r.payer_id === payerId);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          String(r.claim_number).toLowerCase().includes(q) ||
          String(r.patient_name).toLowerCase().includes(q) ||
          String(r.payer_name).toLowerCase().includes(q) ||
          String(r.member_id).toLowerCase().includes(q)
      );
    }

    return NextResponse.json({ claims: rows });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const ts = nowIso();

    const claimId = genId('clm');
    const claimNumber = String(body.claim_number || `CLM-2026-${Math.floor(10000 + Math.random() * 89999)}`);
    const lineItems = Array.isArray(body.line_items) ? body.line_items : [];
    const totalBilled = Number(
      lineItems.reduce((s: number, l: Record<string, unknown>) => s + Number(l.units || 1) * Number(l.charge_amount || 0), 0).toFixed(2)
    );
    const icdCodes = Array.isArray(body.icd10_codes)
      ? body.icd10_codes
      : String(body.icd10_codes || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    db.exec('PRAGMA foreign_keys = OFF;');
    db.prepare(
      `INSERT INTO claims
       (id, claim_number, patient_id, insurance_policy_id, secondary_policy_id, payer_id, provider_id, billing_provider_id, encounter_id, claim_format, frequency_code, place_of_service, date_of_service, icd10_codes, authorization_number, total_billed_amount, remaining_balance, status, current_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?)`
    ).run(
      claimId,
      claimNumber,
      String(body.patient_id),
      String(body.insurance_policy_id),
      body.secondary_policy_id ? String(body.secondary_policy_id) : null,
      String(body.payer_id),
      String(body.provider_id),
      String(body.billing_provider_id || body.provider_id),
      String(body.encounter_id),
      String(body.claim_format || 'CMS-1500'),
      String(body.place_of_service || '11'),
      String(body.date_of_service),
      JSON.stringify(icdCodes),
      String(body.authorization_number || ''),
      totalBilled,
      totalBilled,
      ts,
      ts
    );

    lineItems.forEach((l: Record<string, unknown>, idx: number) => {
      const units = Number(l.units || 1);
      const charge = Number(l.charge_amount || 0);
      db.prepare(
        `INSERT INTO claim_line_items (id, claim_id, version_number, line_number, cpt_code, modifiers, diagnosis_pointers, description, service_date, place_of_service, units, charge_amount, total_charge)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        genId('cli'),
        claimId,
        idx + 1,
        String(l.cpt_code || ''),
        String(l.modifiers || ''),
        String(l.diagnosis_pointers || 'A'),
        String(l.description || 'Medical Procedure'),
        String(l.service_date || body.date_of_service),
        String(l.place_of_service || body.place_of_service || '11'),
        units,
        charge,
        Number((units * charge).toFixed(2))
      );
    });

    db.prepare(
      `INSERT INTO claim_versions (id, claim_id, version_number, frequency_code, snapshot_json, change_summary, created_by, created_at)
       VALUES (?, ?, 1, '1', ?, 'Initial claim creation', 'Billing Specialist', ?)`
    ).run(genId('cver'), claimId, JSON.stringify({ claimNumber, icdCodes, lineItems, totalBilled }), ts);

    addTimelineEvent(db, {
      claimId,
      stepName: 'Claim Created',
      status: 'draft',
      actor: 'Billing Specialist',
      referenceId: claimNumber,
      summary: `Created ${body.claim_format || 'CMS-1500'} claim ${claimNumber} ($${totalBilled.toFixed(2)}).`,
    });

    addAuditLog(db, {
      claimId,
      entityType: 'claim',
      entityId: claimId,
      action: 'claim_created',
      actor: 'Billing Specialist',
      details: { claimNumber, totalBilled },
    });

    return NextResponse.json({ id: claimId, claim_number: claimNumber, total_billed_amount: totalBilled });
  } catch (error) {
    console.error('Create claim error:', error);
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
