import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, addTimelineEvent, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const { id } = await context.params;

    const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!claim) return NextResponse.json({ error: 'Claim not found' }, { status: 404 });

    const patient = db.prepare(`SELECT * FROM patients WHERE id = ?`).get(claim.patient_id);
    const policy = db
      .prepare(
        `SELECT ip.*, pay.name AS payer_name FROM insurance_policies ip JOIN payers pay ON pay.id = ip.payer_id WHERE ip.id = ?`
      )
      .get(claim.insurance_policy_id);
    const secondaryPolicy = claim.secondary_policy_id
      ? db
          .prepare(
            `SELECT ip.*, pay.name AS payer_name FROM insurance_policies ip JOIN payers pay ON pay.id = ip.payer_id WHERE ip.id = ?`
          )
          .get(claim.secondary_policy_id)
      : null;
    const payer = db.prepare(`SELECT * FROM payers WHERE id = ?`).get(claim.payer_id);
    const provider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.provider_id);
    const billingProvider = db.prepare(`SELECT * FROM providers WHERE id = ?`).get(claim.billing_provider_id);
    const encounter = db.prepare(`SELECT * FROM encounters WHERE id = ?`).get(claim.encounter_id);

    const lineItems = db
      .prepare(`SELECT * FROM claim_line_items WHERE claim_id = ? AND version_number = ? ORDER BY line_number ASC`)
      .all(id, claim.current_version);
    const versions = db.prepare(`SELECT * FROM claim_versions WHERE claim_id = ? ORDER BY version_number DESC`).all(id);
    const validations = db.prepare(`SELECT * FROM claim_validations WHERE claim_id = ? ORDER BY validated_at DESC`).all(id);
    const submissions = db.prepare(`SELECT * FROM claim_submissions WHERE claim_id = ? ORDER BY submitted_at DESC`).all(id);
    const acknowledgments = db.prepare(`SELECT * FROM payer_acknowledgments WHERE claim_id = ? ORDER BY received_at DESC`).all(id);
    const adjudications = db.prepare(`SELECT * FROM adjudications WHERE claim_id = ? ORDER BY adjudicated_at DESC`).all(id);
    const remittances = db.prepare(`SELECT * FROM remittance_advice WHERE claim_id = ? ORDER BY issued_at DESC`).all(id);
    const denials = db.prepare(`SELECT * FROM denials WHERE claim_id = ? ORDER BY detected_at DESC`).all(id);
    const denialAnalyses = db.prepare(`SELECT * FROM denial_analyses WHERE claim_id = ? ORDER BY analyzed_at DESC`).all(id);
    const correctedClaims = db
      .prepare(`SELECT * FROM corrected_claims WHERE original_claim_id = ? OR corrected_claim_id = ? ORDER BY created_at DESC`)
      .all(id, id);
    const appeals = db.prepare(`SELECT * FROM appeal_cases WHERE claim_id = ? ORDER BY created_at DESC`).all(id);
    const appealDrafts = db
      .prepare(
        `SELECT ad.* FROM appeal_drafts ad JOIN appeal_cases ac ON ac.id = ad.appeal_case_id WHERE ac.claim_id = ? ORDER BY ad.version_number DESC`
      )
      .all(id);
    const appealEvidence = db
      .prepare(
        `SELECT ae.*, cd.title, cd.doc_type, cd.file_name FROM appeal_evidence ae
         JOIN appeal_cases ac ON ac.id = ae.appeal_case_id
         JOIN claim_documents cd ON cd.id = ae.document_id
         WHERE ac.claim_id = ?`
      )
      .all(id);
    const humanReviews = db.prepare(`SELECT * FROM human_reviews WHERE claim_id = ? ORDER BY created_at DESC`).all(id);
    const submissionAttempts = db.prepare(`SELECT * FROM submission_attempts WHERE claim_id = ? ORDER BY created_at DESC`).all(id);
    const payerResponses = db.prepare(`SELECT * FROM payer_responses WHERE claim_id = ? ORDER BY received_at DESC`).all(id);
    const retryHistory = db.prepare(`SELECT * FROM retry_history WHERE claim_id = ? ORDER BY retried_at DESC`).all(id);
    const payments = db.prepare(`SELECT * FROM payments WHERE claim_id = ? ORDER BY posted_at DESC`).all(id);
    const adjustments = db.prepare(`SELECT * FROM adjustments WHERE claim_id = ? ORDER BY created_at DESC`).all(id);
    const reconciliations = db.prepare(`SELECT * FROM reconciliation_records WHERE claim_id = ? ORDER BY reconciled_at DESC`).all(id);
    const documents = db
      .prepare(`SELECT * FROM claim_documents WHERE claim_id = ? OR encounter_id = ? ORDER BY created_at DESC`)
      .all(id, claim.encounter_id);
    const timeline = db.prepare(`SELECT * FROM claim_timeline_events WHERE claim_id = ? ORDER BY created_at ASC`).all(id);
    const auditLogs = db.prepare(`SELECT * FROM audit_logs WHERE claim_id = ? ORDER BY created_at DESC`).all(id);
    const aiLogs = db.prepare(`SELECT * FROM ai_processing_logs WHERE claim_id = ? ORDER BY created_at DESC`).all(id);

    return NextResponse.json({
      claim,
      patient,
      policy,
      secondaryPolicy,
      payer,
      provider,
      billingProvider,
      encounter,
      lineItems,
      versions,
      validations,
      submissions,
      acknowledgments,
      adjudications,
      remittances,
      denials,
      denialAnalyses,
      correctedClaims,
      appeals,
      appealDrafts,
      appealEvidence,
      humanReviews,
      submissionAttempts,
      payerResponses,
      retryHistory,
      payments,
      adjustments,
      reconciliations,
      documents,
      timeline,
      auditLogs,
      aiLogs,
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const { id } = await context.params;
    const body = await req.json();
    const ts = nowIso();

    const claim = db.prepare(`SELECT * FROM claims WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!claim) return NextResponse.json({ error: 'Claim not found' }, { status: 404 });

    const icdCodes = Array.isArray(body.icd10_codes)
      ? body.icd10_codes
      : body.icd10_codes
        ? String(body.icd10_codes)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : JSON.parse(String(claim.icd10_codes || '[]'));

    const lineItems = Array.isArray(body.line_items) ? body.line_items : null;
    let totalBilled = Number(claim.total_billed_amount);

    if (lineItems) {
      db.prepare(`DELETE FROM claim_line_items WHERE claim_id = ? AND version_number = ?`).run(id, claim.current_version);
      totalBilled = Number(
        lineItems.reduce((s: number, l: Record<string, unknown>) => s + Number(l.units || 1) * Number(l.charge_amount || 0), 0).toFixed(2)
      );
      lineItems.forEach((l: Record<string, unknown>, idx: number) => {
        const units = Number(l.units || 1);
        const charge = Number(l.charge_amount || 0);
        db.prepare(
          `INSERT INTO claim_line_items (id, claim_id, version_number, line_number, cpt_code, modifiers, diagnosis_pointers, description, service_date, place_of_service, units, charge_amount, total_charge)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          genId('cli'),
          id,
          claim.current_version,
          idx + 1,
          String(l.cpt_code || ''),
          String(l.modifiers || ''),
          String(l.diagnosis_pointers || 'A'),
          String(l.description || 'Service'),
          String(l.service_date || body.date_of_service || claim.date_of_service),
          String(l.place_of_service || body.place_of_service || claim.place_of_service),
          units,
          charge,
          Number((units * charge).toFixed(2))
        );
      });
    }

    db.prepare(
      `UPDATE claims
       SET insurance_policy_id = ?, payer_id = ?, place_of_service = ?, date_of_service = ?, icd10_codes = ?, authorization_number = ?, total_billed_amount = ?, remaining_balance = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      String(body.insurance_policy_id || claim.insurance_policy_id),
      String(body.payer_id || claim.payer_id),
      String(body.place_of_service || claim.place_of_service),
      String(body.date_of_service || claim.date_of_service),
      JSON.stringify(icdCodes),
      String(body.authorization_number ?? claim.authorization_number),
      totalBilled,
      totalBilled,
      ts,
      id
    );

    if (body.member_id && claim.insurance_policy_id) {
      db.prepare(`UPDATE insurance_policies SET member_id = ?, status = COALESCE(?, status) WHERE id = ?`).run(
        String(body.member_id),
        body.policy_status ? String(body.policy_status) : null,
        String(body.insurance_policy_id || claim.insurance_policy_id)
      );
    }

    addTimelineEvent(db, {
      claimId: id,
      stepName: 'Claim Updated',
      status: 'updated',
      actor: 'Billing Specialist',
      referenceId: String(claim.claim_number),
      summary: 'Updated claim fields / line items to resolve validation or payer edits.',
    });

    addAuditLog(db, {
      claimId: id,
      entityType: 'claim',
      entityId: id,
      action: 'claim_updated',
      actor: 'Billing Specialist',
      details: { totalBilled, icdCodes },
    });

    return NextResponse.json({ ok: true, total_billed_amount: totalBilled });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
