import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const auditLogs = db
      .prepare(
        `SELECT a.*, c.claim_number
         FROM audit_logs a
         LEFT JOIN claims c ON c.id = a.claim_id
         ORDER BY a.created_at DESC LIMIT 200`
      )
      .all();

    const aiLogs = db
      .prepare(
        `SELECT l.*, c.claim_number
         FROM ai_processing_logs l
         LEFT JOIN claims c ON c.id = l.claim_id
         ORDER BY l.created_at DESC LIMIT 100`
      )
      .all();

    const denials = db
      .prepare(
        `SELECT d.*, c.claim_number, c.total_billed_amount, c.status AS claim_status, c.date_of_service,
                p.first_name || ' ' || p.last_name AS patient_name, pay.name AS payer_name,
                da.id AS analysis_id, da.root_cause, da.validity_assessment, da.recommended_action,
                da.confidence_score, da.reasoning_summary, da.plain_english_explanation,
                da.missing_info_json, da.conflicting_info_json, da.supporting_evidence_json,
                da.potential_recovery, da.human_override_action, da.override_reason, da.ai_mode
         FROM denials d
         JOIN claims c ON c.id = d.claim_id
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         LEFT JOIN denial_analyses da ON da.denial_id = d.id
         ORDER BY d.detected_at DESC`
      )
      .all();

    const payments = db
      .prepare(
        `SELECT pm.*, c.claim_number, c.total_billed_amount, c.allowed_amount, c.paid_amount,
                c.recovered_amount, c.remaining_balance, c.patient_responsibility, c.contractual_adjustment,
                c.status AS claim_status, p.first_name || ' ' || p.last_name AS patient_name
         FROM payments pm
         JOIN claims c ON c.id = pm.claim_id
         JOIN patients p ON p.id = c.patient_id
         ORDER BY pm.posted_at DESC`
      )
      .all();

    const reconciliations = db
      .prepare(
        `SELECT r.*, c.claim_number, p.first_name || ' ' || p.last_name AS patient_name, pay.name AS payer_name
         FROM reconciliation_records r
         JOIN claims c ON c.id = r.claim_id
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         ORDER BY r.reconciled_at DESC`
      )
      .all();

    return NextResponse.json({ auditLogs, aiLogs, denials, payments, reconciliations });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
