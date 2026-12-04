import { NextRequest, NextResponse } from 'next/server';
import { addAuditLog, genId, getDb, nowIso } from '@/lib/db/client';
import { ensureDatabaseSeeded } from '@/lib/rcm/seed';
import { extractMockDocumentFields } from '@/lib/rcm/ai-engine';
import { DocumentType } from '@/lib/rcm/types';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);

    const documents = db
      .prepare(
        `SELECT cd.*, c.claim_number, p.first_name || ' ' || p.last_name AS patient_name
         FROM claim_documents cd
         LEFT JOIN claims c ON c.id = cd.claim_id
         LEFT JOIN patients p ON p.id = cd.patient_id
         ORDER BY cd.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const extractions = db.prepare(`SELECT * FROM document_extractions`).all() as Array<Record<string, unknown>>;
    const enriched = documents.map((d) => ({
      ...d,
      extraction: extractions.find((e) => e.document_id === d.id) || null,
    }));

    return NextResponse.json({ documents: enriched });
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
    const docId = genId('doc');
    const docType = (body.doc_type || 'Supporting Document') as DocumentType;

    let context: Record<string, unknown> = {};
    if (body.claim_id) {
      const cl = db
        .prepare(
          `SELECT c.*, p.first_name || ' ' || p.last_name AS patient_name, pol.member_id
           FROM claims c
           JOIN patients p ON p.id = c.patient_id
           JOIN insurance_policies pol ON pol.id = c.insurance_policy_id
           WHERE c.id = ?`
        )
        .get(body.claim_id) as Record<string, unknown> | undefined;
      if (cl) {
        context = {
          patientName: cl.patient_name,
          memberId: cl.member_id,
          claimNumber: cl.claim_number,
          dos: cl.date_of_service,
          totalBilled: cl.total_billed_amount,
          authNumber: cl.authorization_number,
        };
      }
    }

    const contentText = String(body.content_text || `Uploaded ${docType}: ${body.file_name || body.title}`);
    db.prepare(
      `INSERT INTO claim_documents
       (id, patient_id, encounter_id, claim_id, denial_id, appeal_case_id, doc_type, title, file_name, mime_type, file_size, content_text, preview_data_url, extraction_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'extracted', ?)`
    ).run(
      docId,
      body.patient_id || null,
      body.encounter_id || null,
      body.claim_id || null,
      body.denial_id || null,
      body.appeal_case_id || null,
      docType,
      String(body.title || body.file_name || docType),
      String(body.file_name || 'document.pdf'),
      String(body.mime_type || 'application/pdf'),
      Number(body.file_size || contentText.length),
      contentText,
      body.preview_data_url ? String(body.preview_data_url) : null,
      ts
    );

    const ext = extractMockDocumentFields(docType, contentText, context);
    const extId = genId('ext');
    db.prepare(
      `INSERT INTO document_extractions (id, document_id, extracted_fields_json, overall_confidence, missing_fields_json, manually_corrected, extracted_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    ).run(extId, docId, JSON.stringify(ext.extractedFields), ext.overallConfidence, JSON.stringify(ext.missingFields), ts);

    addAuditLog(db, {
      claimId: body.claim_id || null,
      entityType: 'claim_document',
      entityId: docId,
      action: 'document_uploaded_and_extracted',
      actor: 'Document Intake',
      details: { docType, title: body.title, confidence: ext.overallConfidence },
    });

    return NextResponse.json({ id: docId, extractionId: extId, extraction: ext });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { document_id, extracted_fields } = body as {
      document_id: string;
      extracted_fields: Record<string, { value: string; confidence: number }>;
    };

    const existing = db.prepare(`SELECT id FROM document_extractions WHERE document_id = ?`).get(document_id) as { id?: string } | undefined;
    const ts = nowIso();
    if (existing?.id) {
      db.prepare(
        `UPDATE document_extractions
         SET extracted_fields_json = ?, overall_confidence = 1.0, missing_fields_json = '[]', manually_corrected = 1, extracted_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(extracted_fields), ts, existing.id);
    } else {
      db.prepare(
        `INSERT INTO document_extractions (id, document_id, extracted_fields_json, overall_confidence, missing_fields_json, manually_corrected, extracted_at)
         VALUES (?, ?, ?, 1.0, '[]', 1, ?)`
      ).run(genId('ext'), document_id, JSON.stringify(extracted_fields), ts);
    }

    addAuditLog(db, {
      entityType: 'document_extraction',
      entityId: document_id,
      action: 'extraction_manually_corrected',
      actor: 'Document Specialist',
      details: { fields: Object.keys(extracted_fields) },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
