import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, addTimelineEvent, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { generateAppealDraftWithAI, AppealDraftSections } from '@/lib/rcm/ai-engine';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const appeals = db
      .prepare(
        `SELECT ac.*, c.claim_number, c.total_billed_amount, c.date_of_service, c.payer_claim_control_number,
                p.first_name || ' ' || p.last_name AS patient_name,
                pay.name AS payer_name, d.carc_code, d.rarc_code, d.denial_category, d.denied_amount, d.payer_reason
         FROM appeal_cases ac
         JOIN claims c ON c.id = ac.claim_id
         JOIN patients p ON p.id = c.patient_id
         JOIN payers pay ON pay.id = c.payer_id
         JOIN denials d ON d.id = ac.denial_id
         ORDER BY ac.updated_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const drafts = db.prepare(`SELECT * FROM appeal_drafts ORDER BY version_number DESC`).all() as Array<Record<string, unknown>>;
    const evidence = db
      .prepare(
        `SELECT ae.*, cd.title, cd.doc_type, cd.file_name
         FROM appeal_evidence ae
         JOIN claim_documents cd ON cd.id = ae.document_id`
      )
      .all() as Array<Record<string, unknown>>;

    const enriched = appeals.map((a) => ({
      ...a,
      latestDraft: drafts.find((d) => d.appeal_case_id === a.id) || null,
      drafts: drafts.filter((d) => d.appeal_case_id === a.id),
      evidence: evidence.filter((e) => e.appeal_case_id === a.id),
    }));

    return NextResponse.json({ appeals: enriched });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { action, appeal_case_id } = body as { action: string; appeal_case_id: string };
    const ts = nowIso();

    const appeal = db.prepare(`SELECT * FROM appeal_cases WHERE id = ?`).get(appeal_case_id) as Record<string, unknown> | undefined;
    if (!appeal) return NextResponse.json({ error: 'Appeal case not found' }, { status: 404 });

    if (action === 'save_draft') {
      const latest = db
        .prepare(`SELECT * FROM appeal_drafts WHERE appeal_case_id = ? ORDER BY version_number DESC LIMIT 1`)
        .get(appeal_case_id) as Record<string, unknown> | undefined;

      const nextVer = latest ? Number(latest.version_number) + 1 : 1;
      const draftId = genId('adft');
      db.prepare(
        `INSERT INTO appeal_drafts (id, appeal_case_id, version_number, subject_line, letter_body, sections_json, policy_references_json, checklist_json, ai_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        draftId,
        appeal_case_id,
        nextVer,
        String(body.subject_line || latest?.subject_line || 'Appeal Letter'),
        String(body.letter_body || ''),
        JSON.stringify(body.sections || JSON.parse(String(latest?.sections_json || '{}'))),
        JSON.stringify(body.policy_references || JSON.parse(String(latest?.policy_references_json || '[]'))),
        JSON.stringify(body.checklist || JSON.parse(String(latest?.checklist_json || '[]'))),
        'human_edited',
        ts,
        ts
      );
      db.prepare(`UPDATE appeal_cases SET updated_at = ? WHERE id = ?`).run(ts, appeal_case_id);
      addAuditLog(db, {
        claimId: String(appeal.claim_id),
        entityType: 'appeal_draft',
        entityId: draftId,
        action: 'appeal_letter_edited',
        actor: 'Appeals Specialist',
        details: { version: nextVer },
      });
      return NextResponse.json({ draftId, version: nextVer });
    }

    if (action === 'regenerate_section') {
      const section = body.section as keyof AppealDraftSections | undefined;
      const generated = await generateAppealDraftWithAI(db, appeal_case_id, section);
      const latest = db
        .prepare(`SELECT * FROM appeal_drafts WHERE appeal_case_id = ? ORDER BY version_number DESC LIMIT 1`)
        .get(appeal_case_id) as Record<string, unknown> | undefined;
      const nextVer = latest ? Number(latest.version_number) + 1 : 1;
      const draftId = genId('adft');
      db.prepare(
        `INSERT INTO appeal_drafts (id, appeal_case_id, version_number, subject_line, letter_body, sections_json, policy_references_json, checklist_json, ai_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        draftId,
        appeal_case_id,
        nextVer,
        generated.subject_line,
        generated.letter_body,
        JSON.stringify(generated.sections),
        JSON.stringify(generated.policy_references),
        JSON.stringify(generated.checklist),
        generated.ai_mode,
        ts,
        ts
      );
      return NextResponse.json({ draftId, generated });
    }

    if (action === 'attach_evidence') {
      const docId = String(body.document_id);
      const doc = db.prepare(`SELECT * FROM claim_documents WHERE id = ?`).get(docId) as Record<string, unknown> | undefined;
      if (!doc) return NextResponse.json({ error: 'Document not found' }, { status: 404 });

      const existing = db
        .prepare(`SELECT id FROM appeal_evidence WHERE appeal_case_id = ? AND document_id = ?`)
        .get(appeal_case_id, docId);
      if (!existing) {
        db.prepare(
          `INSERT INTO appeal_evidence (id, appeal_case_id, document_id, evidence_label, relevance_note, attached_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(genId('aev'), appeal_case_id, docId, String(doc.doc_type), String(body.relevance_note || `Attached ${doc.title}`), ts);
      }
      addAuditLog(db, {
        claimId: String(appeal.claim_id),
        entityType: 'appeal_evidence',
        entityId: docId,
        action: 'evidence_attached_to_appeal',
        actor: 'Appeals Specialist',
        details: { title: doc.title },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'send_to_review') {
      const revId = genId('rev');
      db.prepare(
        `INSERT INTO human_reviews (id, claim_id, denial_id, target_type, target_id, ai_recommendation, potential_recovery, risk_indicators_json, missing_info_json, decision, created_at)
         VALUES (?, ?, ?, 'appeal', ?, 'APPEAL', ?, ?, ?, 'pending', ?)`
      ).run(
        revId,
        appeal.claim_id,
        appeal.denial_id,
        appeal_case_id,
        Number(appeal.requested_amount || 0),
        JSON.stringify(['Updated appeal packet ready for verification']),
        JSON.stringify([]),
        ts
      );
      db.prepare(`UPDATE appeal_cases SET status = 'awaiting_human_approval', updated_at = ? WHERE id = ?`).run(ts, appeal_case_id);
      db.prepare(`UPDATE claims SET status = 'awaiting_human_approval', updated_at = ? WHERE id = ?`).run(ts, appeal.claim_id);
      addTimelineEvent(db, {
        claimId: String(appeal.claim_id),
        stepName: 'Human Review',
        status: 'pending',
        actor: 'Appeals Specialist',
        referenceId: String(appeal.appeal_number),
        summary: `Submitted ${appeal.appeal_number} to Human Review Queue.`,
      });
      return NextResponse.json({ reviewId: revId });
    }

    if (action === 'escalate_level2') {
      db.prepare(`UPDATE appeal_cases SET appeal_level = appeal_level + 1, status = 'draft', updated_at = ? WHERE id = ?`).run(ts, appeal_case_id);
      const generated = await generateAppealDraftWithAI(db, appeal_case_id);
      db.prepare(
        `INSERT INTO appeal_drafts (id, appeal_case_id, version_number, subject_line, letter_body, sections_json, policy_references_json, checklist_json, ai_mode, created_at, updated_at)
         VALUES (?, ?, 99, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        genId('adft'),
        appeal_case_id,
        `[LEVEL 2 ESCALATION] ${generated.subject_line}`,
        generated.letter_body,
        JSON.stringify(generated.sections),
        JSON.stringify(generated.policy_references),
        JSON.stringify(generated.checklist),
        generated.ai_mode,
        ts,
        ts
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown appeal action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
