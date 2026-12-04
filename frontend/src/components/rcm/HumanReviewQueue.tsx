'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react';
import { HumanReviewDecision } from '@/lib/rcm/types';
import { StatusBadge, formatDateTime, formatMoney } from './StatusBadge';

interface HumanReviewQueueProps {
  onOpenClaim: (claimId: string) => void;
  onNavigateTab: (tab: string) => void;
  onRefreshParent: () => Promise<void>;
}

export default function HumanReviewQueue({ onOpenClaim, onNavigateTab, onRefreshParent }: HumanReviewQueueProps) {
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewerName, setReviewerName] = useState('Dr. Sarah Lin (RCM Compliance Lead)');
  const [comments, setComments] = useState('');
  const [changesMade, setChangesMade] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    const res = await fetch('/api/rcm/reviews');
    const json = await res.json();
    const list = (json.reviews || []) as Array<Record<string, unknown>>;
    setReviews(list);
    if (list.length > 0 && !selectedId) {
      setSelectedId(String(list[0].id));
    }
  }, [selectedId]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/reviews')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        const list = (json.reviews || []) as Array<Record<string, unknown>>;
        setReviews(list);
        if (list.length > 0) setSelectedId((prev) => prev || String(list[0].id));
      });
    return () => {
      mounted = false;
    };
  }, []);

  const active = reviews.find((r) => r.id === selectedId) || reviews[0];

  async function submitDecision(decision: HumanReviewDecision) {
    if (!active) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/rcm/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          review_id: active.id,
          decision,
          reviewer_name: reviewerName,
          reviewer_comments: comments,
          changes_made: changesMade,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setComments('');
      setChangesMade('');
      await loadReviews();
      await onRefreshParent();
      setNotice(`Recorded decision "${decision.replace(/_/g, ' ')}". Backend compliance gate updated.`);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = reviews.filter((r) => r.decision === 'pending').length;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Mandatory Human Review & Approval Queue</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Backend-enforced human verification gate. Corrected claims and AI-drafted appeals cannot be transmitted to mock payers until approved here.
          </p>
        </div>
        <div className="font-mono text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded shrink-0">
          {pendingCount} Pending Verification
        </div>
      </div>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {reviews.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
          Human Review Queue is empty. Draft an appeal or create a corrected claim to trigger mandatory verification.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-[650px] overflow-y-auto">
            {reviews.map((r) => (
              <div
                key={String(r.id)}
                onClick={() => setSelectedId(String(r.id))}
                className={`p-3.5 cursor-pointer text-xs space-y-1 ${active?.id === r.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900">{String(r.claim_number)}</span>
                  <StatusBadge status={String(r.decision)} />
                </div>
                <div className="text-slate-700 font-medium capitalize">
                  {String(r.target_type).replace(/_/g, ' ')} · {String(r.patient_name)}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  Recovery: {formatMoney(r.potential_recovery)} · {String(r.payer_name)}
                </div>
              </div>
            ))}
          </div>

          {/* Right Review Card */}
          {active && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-700" />
                    <h3 className="text-base font-semibold text-slate-900 capitalize">
                      {String(active.target_type).replace(/_/g, ' ')} Review — {String(active.claim_number)}
                    </h3>
                    <StatusBadge status={String(active.decision)} />
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {String(active.patient_name)} · {String(active.payer_name)} · Potential Recovery:{' '}
                    <span className="font-mono font-semibold text-emerald-700">{formatMoney(active.potential_recovery)}</span>
                  </div>
                </div>
                <button
                  onClick={() => onOpenClaim(String(active.claim_id))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded"
                >
                  Inspect Full Claim <ExternalLink className="w-3 h-3" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <div className="font-semibold text-slate-700 mb-1">Denial & AI Recommendation</div>
                  <div>CARC: <span className="font-mono font-semibold">{String(active.carc_code || 'N/A')}</span></div>
                  <div>AI Action: <span className="font-semibold text-teal-800">{String(active.ai_recommendation)}</span></div>
                  <div className="text-slate-600 mt-1">{String(active.payer_reason || 'Corrected claim ready for compliance check.')}</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <div className="font-semibold text-slate-700 mb-1">Risk Indicators & Missing Info</div>
                  {(() => {
                    const risks = JSON.parse(String(active.risk_indicators_json || '[]')) as string[];
                    const miss = JSON.parse(String(active.missing_info_json || '[]')) as string[];
                    return (
                      <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                        {risks.map((rk, i) => <li key={`r${i}`}>{rk}</li>)}
                        {miss.map((ms, i) => <li key={`m${i}`} className="text-amber-800">Missing: {ms}</li>)}
                      </ul>
                    );
                  })()}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-600 mb-1">Reviewer Name / Credentials</label>
                  <input value={reviewerName} onChange={(e) => setReviewerName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Changes Made Summary (for Edit & Approve)</label>
                  <input value={changesMade} onChange={(e) => setChangesMade(e.target.value)} placeholder="e.g., Verified auth attachment & modifier 25" className="w-full px-3 py-2 border border-slate-300 rounded" />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-slate-600 mb-1">Reviewer Audit Comments</label>
                  <textarea rows={2} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Document clinical/compliance rationale..." className="w-full px-3 py-2 border border-slate-300 rounded" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => submitDecision('approved')} disabled={busy} className="inline-flex items-center gap-1 px-3 py-2 bg-emerald-700 text-white rounded font-medium hover:bg-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button onClick={() => submitDecision('edited_and_approved')} disabled={busy} className="px-3 py-2 bg-teal-700 text-white rounded font-medium hover:bg-teal-800">
                    Edit & Approve
                  </button>
                  <button onClick={() => submitDecision('more_info_requested')} disabled={busy} className="px-3 py-2 border border-amber-300 bg-amber-50 text-amber-900 rounded font-medium">
                    Request More Info
                  </button>
                  <button onClick={() => submitDecision('returned_to_ai')} disabled={busy} className="px-3 py-2 border border-slate-300 bg-white text-slate-700 rounded font-medium">
                    Return to AI
                  </button>
                  <button onClick={() => submitDecision('escalated')} disabled={busy} className="px-3 py-2 border border-slate-300 bg-white text-slate-700 rounded font-medium">
                    Escalate
                  </button>
                  <button onClick={() => submitDecision('rejected')} disabled={busy} className="px-3 py-2 border border-rose-300 bg-rose-50 text-rose-800 rounded font-medium">
                    Reject
                  </button>
                </div>

                {(active.decision === 'approved' || active.decision === 'edited_and_approved') && (
                  <button
                    onClick={() => onNavigateTab('submissions')}
                    className="px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                  >
                    Transmit in Submission Tracking →
                  </button>
                )}
              </div>

              {Boolean(active.reviewed_at) && (
                <div className="text-[11px] text-slate-500 font-mono">
                  Last reviewed by {String(active.reviewer_name)} on {formatDateTime(active.reviewed_at)} · {String(active.reviewer_comments || '')}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
