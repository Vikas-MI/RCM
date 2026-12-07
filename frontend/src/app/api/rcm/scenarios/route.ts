import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { ensureDatabaseSeeded, resetAllDemoData, runDemoScenario } from '@/lib/rcm/seed';

export async function GET() {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const scenarios = db.prepare(`SELECT * FROM demo_scenarios ORDER BY scenario_number ASC`).all();
    return NextResponse.json({ scenarios });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    await ensureDatabaseSeeded(db);
    const body = await req.json();
    const { action, scenario_id } = body as { action: string; scenario_id?: string };

    if (action === 'clear_all') {
      const tables = [
        'retry_history', 'payer_responses', 'submission_attempts', 'human_reviews',
        'appeal_evidence', 'appeal_drafts', 'appeal_cases', 'corrected_claims',
        'denial_analyses', 'denials', 'document_extractions', 'claim_documents',
        'payments', 'adjustments', 'reconciliation_records', 'ai_processing_logs',
        'audit_logs', 'claim_timeline_events', 'adjudications', 'remittance_advice',
        'payer_acknowledgments', 'claim_submissions', 'claim_validations',
        'claim_line_items', 'claim_versions', 'claims',
      ];
      for (const t of tables) {
        try {
          db.prepare(`DELETE FROM ${t}`).run();
        } catch {
          // ignore
        }
      }
      return NextResponse.json({ ok: true, cleared: true });
    }

    if (action === 'run' && scenario_id) {
      const res = await runDemoScenario(db, scenario_id);
      return NextResponse.json(res);
    }

    if (action === 'reset_scenario' && scenario_id) {
      const scn = db.prepare(`SELECT last_claim_id FROM demo_scenarios WHERE id = ?`).get(scenario_id) as { last_claim_id?: string } | undefined;
      if (scn?.last_claim_id) {
        db.prepare(`DELETE FROM claims WHERE id = ?`).run(scn.last_claim_id);
      }
      db.prepare(`DELETE FROM claims WHERE scenario_id = ?`).run(scenario_id);
      db.prepare(`UPDATE demo_scenarios SET status = 'ready', last_claim_id = NULL, last_run_at = NULL WHERE id = ?`).run(scenario_id);
      return NextResponse.json({ ok: true });
    }

    if (action === 'reset_all') {
      await resetAllDemoData(db);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid scenario action' }, { status: 400 });
  } catch (error) {
    console.error('Scenario error:', error);
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
