import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, addTimelineEvent, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { HumanReviewDecision } from '@/lib/rcm/types';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const reviews = db
      .prepare(
        `SELECT hr.*, c.claim_number, c.total_billed_amount, c.denied_amount, c.status AS claim_status,
                p.first_name || ' ' || p.last_name AS patient_name,
                pay.name AS payer_name,
                d.carc_code, d.denial_category, d.payer_reason
         FROM human_reviews hr
         JOIN claims c ON c.id = hr.claim_id
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         LEFT JOIN denials d ON d.id = hr.denial_id
         ORDER BY CASE WHEN hr.decision = 'pending' THEN 0 ELSE 1 END, hr.created_at DESC`
      )
      .all();

    return NextResponse.json({ reviews });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { review_id, decision, reviewer_name, reviewer_comments, changes_made, edited_letter_body } = body as {
      review_id: string;
      decision: HumanReviewDecision;
      reviewer_name: string;
      reviewer_comments?: string;
      changes_made?: string;
      edited_letter_body?: string;
    };

    const review = db.prepare(`SELECT * FROM human_reviews WHERE id = ?`).get(review_id) as Record<string, unknown> | undefined;
    if (!review) return NextResponse.json({ error: 'Review item not found' }, { status: 404 });

    const ts = nowIso();
    const actor = reviewer_name || 'Clinical RCM Reviewer';

    db.prepare(
      `UPDATE human_reviews
       SET decision = ?, reviewer_name = ?, reviewer_comments = ?, changes_made = ?, reviewed_at = ?
       WHERE id = ?`
    ).run(decision, actor, reviewer_comments || '', changes_made || '', ts, review_id);

    if (edited_letter_body && review.target_type === 'appeal') {
      const latestDraft = db
        .prepare(`SELECT id FROM appeal_drafts WHERE appeal_case_id = ? ORDER BY version_number DESC LIMIT 1`)
        .get(review.target_id) as { id?: string } | undefined;
      if (latestDraft?.id) {
        db.prepare(`UPDATE appeal_drafts SET letter_body = ?, updated_at = ? WHERE id = ?`).run(
          edited_letter_body,
          ts,
          latestDraft.id
        );
      }
    }

    const isApproved = decision === 'approved' || decision === 'edited_and_approved';
    const nextClaimStatus = isApproved
      ? 'approved_for_resubmission'
      : decision === 'rejected'
        ? 'denied'
        : decision === 'more_info_requested'
          ? 'additional_info_requested'
          : 'awaiting_human_approval';

    db.prepare(`UPDATE claims SET status = ?, updated_at = ? WHERE id = ?`).run(nextClaimStatus, ts, review.claim_id);

    if (review.target_type === 'appeal') {
      db.prepare(`UPDATE appeal_cases SET status = ?, updated_at = ? WHERE id = ?`).run(
        isApproved ? 'approved_for_submission' : decision,
        ts,
        review.target_id
      );
    } else if (review.target_type === 'corrected_claim') {
      db.prepare(`UPDATE corrected_claims SET status = ? WHERE id = ?`).run(
        isApproved ? 'approved_for_submission' : decision,
        review.target_id
      );
    }

    addTimelineEvent(db, {
      claimId: String(review.claim_id),
      stepName: isApproved ? 'Approved' : 'Human Review',
      status: decision,
      actor,
      referenceId: review_id,
      summary: `Reviewer ${actor} marked ${review.target_type} as ${decision.replace(/_/g, ' ')}. ${reviewer_comments || ''}`,
    });

    addAuditLog(db, {
      claimId: String(review.claim_id),
      entityType: 'human_review',
      entityId: review_id,
      action: `human_review_${decision}`,
      actor,
      details: { target_type: review.target_type, target_id: review.target_id, reviewer_comments, changes_made },
    });

    return NextResponse.json({ ok: true, decision, nextClaimStatus });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
