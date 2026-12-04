import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { retryFailedSubmission, submitApprovedWorkItemToPayer } from '@/lib/rcm/simulator';
import { SimulatorOutcome } from '@/lib/rcm/types';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const submissions = db
      .prepare(
        `SELECT cs.*, c.claim_number, pay.name AS payer_name, p.first_name || ' ' || p.last_name AS patient_name
         FROM claim_submissions cs
         JOIN claims c ON c.id = cs.claim_id
         JOIN payers pay ON pay.id = c.payer_id
         JOIN patients p ON p.id = c.patient_id
         ORDER BY cs.submitted_at DESC`
      )
      .all();

    const attempts = db
      .prepare(
        `SELECT sa.*, c.claim_number, pay.name AS payer_name, p.first_name || ' ' || p.last_name AS patient_name
         FROM submission_attempts sa
         JOIN claims c ON c.id = sa.claim_id
         JOIN payers pay ON pay.id = c.payer_id
         JOIN patients p ON p.id = c.patient_id
         ORDER BY sa.created_at DESC`
      )
      .all();

    const responses = db.prepare(`SELECT * FROM payer_responses ORDER BY received_at DESC`).all();
    const retries = db.prepare(`SELECT * FROM retry_history ORDER BY retried_at DESC`).all();
    const approvedQueue = db
      .prepare(
        `SELECT hr.*, c.claim_number, c.total_billed_amount, c.denied_amount,
                p.first_name || ' ' || p.last_name AS patient_name, pay.name AS payer_name
         FROM human_reviews hr
         JOIN claims c ON c.id = hr.claim_id
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         WHERE hr.decision IN ('approved', 'edited_and_approved')
         ORDER BY hr.reviewed_at DESC`
      )
      .all();

    return NextResponse.json({ submissions, attempts, responses, retries, approvedQueue });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { action } = body as { action: string };

    if (action === 'submit_approved') {
      const res = submitApprovedWorkItemToPayer(db, {
        claimId: String(body.claim_id),
        targetType: body.target_type as 'appeal' | 'corrected_claim',
        targetId: String(body.target_id),
        configuredOutcome: (body.configured_outcome || 'appeal_approved') as SimulatorOutcome,
        actor: String(body.actor || 'RCM Submissions Specialist'),
        idempotencyKey: body.idempotency_key ? String(body.idempotency_key) : undefined,
      });
      return NextResponse.json(res);
    }

    if (action === 'retry') {
      const res = retryFailedSubmission(db, {
        attemptId: String(body.attempt_id),
        retryOutcome: (body.retry_outcome || 'claim_accepted') as SimulatorOutcome,
        actor: String(body.actor || 'RCM Operations Engineer'),
      });
      return NextResponse.json(res);
    }

    return NextResponse.json({ error: 'Unknown submission action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
