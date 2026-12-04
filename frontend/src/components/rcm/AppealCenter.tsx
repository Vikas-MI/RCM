'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { CheckSquare, Download, Paperclip, RefreshCw, Save, Send } from 'lucide-react';
import { StatusBadge, formatMoney } from './StatusBadge';

interface AppealCenterProps {
  onRefreshParent: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
}

export default function AppealCenter({ onRefreshParent, onNavigateTab }: AppealCenterProps) {
  const [appeals, setAppeals] = useState<Array<Record<string, unknown>>>([]);
  const [documents, setDocuments] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [letterBody, setLetterBody] = useState('');
  const [attachDocId, setAttachDocId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const applyActiveAppeal = useCallback(
    (ap: Record<string, unknown> | undefined, docsList: Array<Record<string, unknown>>) => {
      if (!ap) return;
      const draft = ap.latestDraft as Record<string, unknown> | undefined;
      setSubject(String(draft?.subject_line || ''));
      setLetterBody(String(draft?.letter_body || ''));
      const claimDocs = docsList.filter((d) => d.claim_id === ap.claim_id);
      if (claimDocs[0]) setAttachDocId(String(claimDocs[0].id));
      else if (docsList[0]) setAttachDocId(String(docsList[0].id));
    },
    []
  );

  const loadData = useCallback(async () => {
    const [aRes, dRes] = await Promise.all([fetch('/api/rcm/appeals'), fetch('/api/rcm/documents')]);
    const aJson = await aRes.json();
    const dJson = await dRes.json();
    const list = (aJson.appeals || []) as Array<Record<string, unknown>>;
    const docsList = (dJson.documents || []) as Array<Record<string, unknown>>;
    setAppeals(list);
    setDocuments(docsList);
    const chosen = list.find((a) => a.id === selectedId) || list[0];
    if (chosen) {
      if (!selectedId) setSelectedId(String(chosen.id));
      applyActiveAppeal(chosen, docsList);
    }
  }, [selectedId, applyActiveAppeal]);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetch('/api/rcm/appeals').then((r) => r.json()), fetch('/api/rcm/documents').then((r) => r.json())]).then(
      ([aJson, dJson]) => {
        if (!mounted) return;
        const list = (aJson.appeals || []) as Array<Record<string, unknown>>;
        const docsList = (dJson.documents || []) as Array<Record<string, unknown>>;
        setAppeals(list);
        setDocuments(docsList);
        if (list.length > 0) {
          setSelectedId(String(list[0].id));
          applyActiveAppeal(list[0], docsList);
        }
      }
    );
    return () => {
      mounted = false;
    };
  }, [applyActiveAppeal]);

  const active = appeals.find((a) => a.id === selectedId) || appeals[0];

  async function callAppealPatch(payload: Record<string, unknown>) {
    if (!active) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/rcm/appeals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appeal_case_id: active.id, ...payload }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      await loadData();
      await onRefreshParent();
      return out;
    } catch (err) {
      setNotice((err as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  function exportMockPdf() {
    if (!active) return;
    const blob = new Blob(
      [`APPEAL CASE: ${active.appeal_number}\nSUBJECT: ${subject}\n\n${letterBody}\n`],
      { type: 'text/plain;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${active.appeal_number}_Appeal_Packet.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const latestDraft = active?.latestDraft as Record<string, unknown> | undefined;
  const policyRefs: string[] = latestDraft ? JSON.parse(String(latestDraft.policy_references_json || '[]')) : [];
  const checklist: Array<{ item: string; attached: boolean }> = latestDraft ? JSON.parse(String(latestDraft.checklist_json || '[]')) : [];
  const evidence = (active?.evidence || []) as Array<Record<string, unknown>>;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">AI Appeal Generation & Evidence Center</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Evidence-grounded appeal letters referencing real clinical notes, ERA/EOB CARC codes, and synthetic payer policies. Edit sections, attach records, export, and submit for mandatory Human Review.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-600 shrink-0">{appeals.length} Appeal Case(s)</span>
      </div>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {appeals.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
          No appeals drafted yet. Open the Denial Workbench to generate an AI appeal from a denied claim.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Queue */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-[700px] overflow-y-auto">
            {appeals.map((ap) => (
              <div
                key={String(ap.id)}
                onClick={() => {
                  setSelectedId(String(ap.id));
                  applyActiveAppeal(ap, documents);
                }}
                className={`p-3.5 cursor-pointer text-xs space-y-1 ${active?.id === ap.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900">{String(ap.appeal_number)}</span>
                  <StatusBadge status={String(ap.status)} />
                </div>
                <div className="text-slate-700 font-medium">{String(ap.patient_name)}</div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {String(ap.claim_number)} · {formatMoney(ap.requested_amount)}
                </div>
              </div>
            ))}
          </div>

          {/* Right Editor & Evidence Panel */}
          {active && (
            <div className="lg:col-span-9 grid grid-cols-1 xl:grid-cols-3 gap-5">
              {/* Letter Editor (2 cols) */}
              <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">{String(active.appeal_number)}</span>
                      <span className="text-xs text-slate-500">Level {String(active.appeal_level)}</span>
                      <StatusBadge status={String(active.status)} />
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {String(active.payer_name)} · {String(active.carc_code)} · Disputed {formatMoney(active.requested_amount)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={exportMockPdf}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" /> Export Packet
                    </button>
                    <button
                      onClick={() => callAppealPatch({ action: 'save_draft', subject_line: subject, letter_body: letterBody }).then((r) => r && setNotice(`Saved draft v${r.version}.`))}
                      disabled={busy}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Edits
                    </button>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Appeal Subject Line</label>
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-medium" />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-500">AI Regenerate Section:</span>
                    <button
                      onClick={() => callAppealPatch({ action: 'regenerate_section', section: 'clinical_and_policy_justification' }).then((r) => r && setNotice('Regenerated clinical justification section.'))}
                      disabled={busy}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      <RefreshCw className="w-3 h-3" /> Clinical & Policy Justification
                    </button>
                    <button
                      onClick={() => callAppealPatch({ action: 'regenerate_section', section: 'denial_summary' }).then((r) => r && setNotice('Regenerated denial summary section.'))}
                      disabled={busy}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      <RefreshCw className="w-3 h-3" /> Denial Summary
                    </button>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Appeal Letter Content (Full Editor)</label>
                    <textarea
                      rows={16}
                      value={letterBody}
                      onChange={(e) => setLetterBody(e.target.value)}
                      className="w-full px-3.5 py-3 border border-slate-300 rounded font-mono text-xs leading-relaxed text-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  {active.status === 'rejected' && (
                    <button
                      onClick={() => callAppealPatch({ action: 'escalate_level2' }).then((r) => r && setNotice('Escalated to Level 2 Appeal draft.'))}
                      className="px-3 py-2 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-900 rounded-md hover:bg-amber-100"
                    >
                      Escalate to Level 2 Appeal
                    </button>
                  )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      onClick={() => callAppealPatch({ action: 'send_to_review' }).then((r) => r && setNotice('Queued for mandatory Human Verification.'))}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send to Human Review Queue
                    </button>
                    <button onClick={() => onNavigateTab('review')} className="text-xs font-medium text-teal-700 hover:underline">
                      Open Human Review →
                    </button>
                  </div>
                </div>
              </div>

              {/* Evidence & Checklist (1 col) */}
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                  <h4 className="font-semibold text-slate-900">Attached Evidence ({evidence.length})</h4>
                  <div className="space-y-1.5">
                    {evidence.map((ev) => (
                      <div key={String(ev.id)} className="p-2 bg-slate-50 border border-slate-200 rounded flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-800">{String(ev.title)}</span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">{String(ev.doc_type)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <select value={attachDocId} onChange={(e) => setAttachDocId(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                      {documents.map((d) => (
                        <option key={String(d.id)} value={String(d.id)}>
                          {String(d.doc_type)}: {String(d.title)}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => callAppealPatch({ action: 'attach_evidence', document_id: attachDocId }).then((r) => r && setNotice('Evidence attached to appeal packet.'))}
                      disabled={busy || !attachDocId}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 border border-slate-300 rounded bg-white hover:bg-slate-50 font-medium"
                    >
                      <Paperclip className="w-3.5 h-3.5" /> Attach Document
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                  <h4 className="font-semibold text-slate-900">Supporting Document Checklist</h4>
                  <div className="space-y-1.5">
                    {checklist.map((c, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <CheckSquare className={`w-4 h-4 shrink-0 mt-0.5 ${c.attached ? 'text-emerald-600' : 'text-amber-500'}`} />
                        <span className={c.attached ? 'text-slate-800' : 'text-amber-800'}>
                          {c.item} {!c.attached && '(Missing)'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {policyRefs.length > 0 && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="font-semibold text-slate-700 mb-1">Synthetic Payer Policy Refs</div>
                      <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                        {policyRefs.map((p, i) => <li key={i}>{p}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
