'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Cpu, ExternalLink, FileEdit, GitBranch, RefreshCw } from 'lucide-react';
import { AiRecommendedAction } from '@/lib/rcm/types';
import { StatusBadge, formatMoney } from './StatusBadge';

interface DenialWorkbenchProps {
  onOpenClaim: (claimId: string) => void;
  onNavigateTab: (tab: string) => void;
  onRefreshParent: () => Promise<void>;
}

const ACTIONS: AiRecommendedAction[] = [
  'APPEAL',
  'CORRECTED_CLAIM',
  'ADDITIONAL_DOCUMENTATION',
  'ELIGIBILITY_CORRECTION',
  'CODING_CORRECTION',
  'AUTHORIZATION_FOLLOWUP',
  'MANUAL_REVIEW',
  'WRITE_OFF',
];

export default function DenialWorkbench({ onOpenClaim, onNavigateTab, onRefreshParent }: DenialWorkbenchProps) {
  const [denials, setDenials] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [overrideVal, setOverrideVal] = useState<AiRecommendedAction>('APPEAL');
  const [overrideReason, setOverrideReason] = useState('');

  const loadDenials = useCallback(async () => {
    const res = await fetch('/api/rcm/audit');
    const json = await res.json();
    const list = (json.denials || []) as Array<Record<string, unknown>>;
    setDenials(list);
    if (list.length > 0 && !selectedId) {
      setSelectedId(String(list[0].id));
    }
  }, [selectedId]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/audit')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        const list = (json.denials || []) as Array<Record<string, unknown>>;
        setDenials(list);
        if (list.length > 0) setSelectedId((prev) => prev || String(list[0].id));
      });
    return () => {
      mounted = false;
    };
  }, []);

  const active = denials.find((d) => d.id === selectedId) || denials[0];

  async function triggerAction(claimId: string, action: string, payload: Record<string, unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/rcm/claims/${claimId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'Action failed');
      await loadDenials();
      await onRefreshParent();
      return out;
    } catch (err) {
      setNotice((err as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">AI Denial Workbench & Decision Engine</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Automatic denial detection, root-cause diagnostics, validity scoring, evidence matching, and 8-way intelligent routing with human override.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-600 tabular-nums shrink-0">{denials.length} Denial Case(s)</span>
      </div>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {denials.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
          No denials detected yet. Run a denial scenario from the Scenario Center or simulate a denial on any claim.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Queue */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-200 max-h-[680px] overflow-y-auto">
            {denials.map((d) => {
              const rec = String(d.human_override_action || d.recommended_action || 'MANUAL_REVIEW');
              return (
                <div
                  key={String(d.id)}
                  onClick={() => setSelectedId(String(d.id))}
                  className={`p-4 cursor-pointer transition-colors text-xs space-y-1.5 ${
                    active?.id === d.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{String(d.claim_number)}</span>
                    <span className="font-mono font-semibold text-rose-700 tabular-nums">{formatMoney(d.denied_amount)}</span>
                  </div>
                  <div className="text-slate-700 font-medium">{String(d.patient_name)} · {String(d.payer_name)}</div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono">{String(d.carc_code)}</span>
                    <span className="font-medium text-teal-800">{rec.replace(/_/g, ' ')}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Analysis Detail */}
          {active && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold font-mono text-slate-900">{String(active.claim_number)}</h3>
                    <StatusBadge status={String(active.claim_status)} />
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {String(active.patient_name)} · {String(active.payer_name)} · DOS {String(active.date_of_service)} · CARC{' '}
                    <span className="font-mono text-rose-700 font-semibold">{String(active.carc_code)}</span>
                  </div>
                </div>
                <button
                  onClick={() => onOpenClaim(String(active.claim_id))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                >
                  Open Claim 360°
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Payer Reason & Financial Impact */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="md:col-span-2 p-3 bg-rose-50/70 border border-rose-200 rounded">
                  <div className="font-semibold text-rose-900 mb-1">Payer Denial Explanation ({String(active.carc_code)})</div>
                  <div className="text-rose-800">{String(active.payer_reason)}</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <div className="text-slate-500">Potential Recovery</div>
                  <div className="font-mono text-lg font-semibold text-teal-700 tabular-nums mt-0.5">
                    {formatMoney(active.potential_recovery ?? active.denied_amount)}
                  </div>
                  <div className="text-[11px] text-slate-500">Denied: {formatMoney(active.denied_amount)}</div>
                </div>
              </div>

              {/* AI Root Cause & Recommendation */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Cpu className="w-4 h-4 text-teal-700" />
                    AI Recommendation: {String(active.human_override_action || active.recommended_action || 'MANUAL_REVIEW').replace(/_/g, ' ')}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-600">
                      Confidence: {Math.round(Number(active.confidence_score || 0.85) * 100)}%
                    </span>
                    <button
                      onClick={() => triggerAction(String(active.claim_id), 'reanalyze_denial', { denial_id: active.id }).then((r) => r && setNotice('AI denial analysis refreshed.'))}
                      disabled={busy}
                      title="Re-Analyze: Runs AI root-cause analysis on this denial to recommend Appeal, Corrected Claim, or Write-Off."
                      className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 bg-white rounded hover:bg-slate-100"
                    >
                      <RefreshCw className="w-3 h-3" /> Re-Analyze
                    </button>
                  </div>
                </div>

                <div>
                  <div className="font-semibold text-slate-700">Simple English Explanation</div>
                  <p className="text-slate-800 mt-0.5">{String(active.plain_english_explanation || '')}</p>
                </div>

                <div>
                  <div className="font-semibold text-slate-700">Technical Root Cause & Reasoning</div>
                  <p className="text-slate-600 mt-0.5">{String(active.root_cause || '')} — {String(active.reasoning_summary || '')}</p>
                </div>

                {(() => {
                  const missing = JSON.parse(String(active.missing_info_json || '[]')) as string[];
                  const conflicting = JSON.parse(String(active.conflicting_info_json || '[]')) as string[];
                  const evidence = JSON.parse(String(active.supporting_evidence_json || '[]')) as Array<{ title: string; relevance: string }>;
                  return (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      <div className="bg-white border border-slate-200 rounded p-2.5">
                        <div className="font-semibold text-slate-700 mb-1">Missing / Conflicting Warnings</div>
                        {missing.length === 0 && conflicting.length === 0 ? (
                          <span className="text-emerald-700">All required evidence verified.</span>
                        ) : (
                          <ul className="list-disc pl-4 text-amber-800 space-y-0.5">
                            {missing.map((m, i) => <li key={`m${i}`}>{m}</li>)}
                            {conflicting.map((c, i) => <li key={`c${i}`}>{c}</li>)}
                          </ul>
                        )}
                      </div>
                      <div className="bg-white border border-slate-200 rounded p-2.5">
                        <div className="font-semibold text-slate-700 mb-1">Matched Evidence References</div>
                        <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                          {evidence.map((e, i) => <li key={i}>{e.title}</li>)}
                        </ul>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Human Override + Action Buttons */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-2 border-t border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={overrideVal}
                    onChange={(e) => setOverrideVal(e.target.value as AiRecommendedAction)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    {ACTIONS.map((a) => (
                      <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                  <input
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Reason for human override..."
                    className="px-2.5 py-1.5 border border-slate-300 rounded w-48"
                  />
                  <button
                    onClick={() =>
                      triggerAction(String(active.claim_id), 'override_ai', {
                        analysis_id: active.analysis_id,
                        override_action: overrideVal,
                        override_reason: overrideReason || 'Specialist override',
                      }).then((r) => r && setNotice(`Overrode AI recommendation to ${overrideVal}.`))
                    }
                    disabled={busy}
                    className="px-3 py-1.5 border border-slate-300 rounded bg-white hover:bg-slate-50 font-medium"
                  >
                    Save Override
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {['CORRECTED_CLAIM', 'ELIGIBILITY_CORRECTION', 'WRITE_OFF'].includes(String(active.recommended_action || '')) ? (
                    <>
                      <span className="px-2.5 py-1 text-[11px] font-medium rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Small Fix · Appeal Not Needed
                      </span>
                      <button
                        onClick={() => onOpenClaim(String(active.claim_id))}
                        title="Corrected Claim: Opens the claim to fix coding/modifier/member ID errors (Frequency 7) instead of filing a formal appeal."
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white rounded-md hover:bg-teal-800 font-medium"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        Fix &amp; Resubmit (Corrected Claim)
                      </button>
                    </>
                  ) : (
                    <span className="px-2.5 py-1 text-[11px] font-medium rounded bg-teal-50 text-teal-800 border border-teal-200">
                      Formal Appeal Required
                    </span>
                  )}
                  <button
                    onClick={() =>
                      triggerAction(String(active.claim_id), 'generate_appeal', { denial_id: active.id }).then((r) => {
                        if (r) {
                          onNavigateTab('appeals');
                        }
                      })
                    }
                    disabled={busy}
                    title="Draft AI Appeal: Uses AI to write a formal appeal letter and opens AI Appeal Center to submit."
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white rounded-md hover:bg-teal-800 font-medium"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                    Draft AI Appeal
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
