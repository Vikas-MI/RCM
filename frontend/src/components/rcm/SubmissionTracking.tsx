'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { AlertCircle, ExternalLink, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { SimulatorOutcome } from '@/lib/rcm/types';
import { StatusBadge, formatDateTime, formatMoney } from './StatusBadge';

interface SubmissionTrackingProps {
  onOpenClaim: (claimId: string) => void;
  onRefreshParent: () => Promise<void>;
}

const ALL_16_OUTCOMES: Array<{ value: SimulatorOutcome; label: string }> = [
  { value: 'claim_accepted', label: '1. Claim Accepted (277CA)' },
  { value: 'claim_rejected', label: '2. Claim Rejected (999/277CA)' },
  { value: 'claim_paid', label: '3. Claim Paid' },
  { value: 'claim_partially_paid', label: '4. Claim Partially Paid' },
  { value: 'claim_denied', label: '5. Claim Denied' },
  { value: 'appeal_approved', label: '6. Appeal Approved' },
  { value: 'appeal_partially_approved', label: '7. Appeal Partially Approved' },
  { value: 'appeal_rejected', label: '8. Appeal Rejected' },
  { value: 'additional_docs_requested', label: '9. Additional Documents Requested' },
  { value: 'pending', label: '10. Pending Payer Review' },
  { value: 'technical_timeout', label: '11. Technical Timeout (504 - Retryable)' },
  { value: 'invalid_request', label: '12. Invalid Request (400 - Business Failure)' },
  { value: 'duplicate_submission', label: '13. Duplicate Submission (409 Blocked)' },
  { value: 'missing_attachment', label: '14. Missing Attachment (422 PWK)' },
  { value: 'invalid_claim_reference', label: '15. Invalid Claim Reference (422 ICN)' },
  { value: 'payer_unavailable', label: '16. Payer Unavailable (503 - Retryable)' },
];

export default function SubmissionTracking({ onOpenClaim, onRefreshParent }: SubmissionTrackingProps) {
  const [data, setData] = useState<{
    submissions: Array<Record<string, unknown>>;
    attempts: Array<Record<string, unknown>>;
    responses: Array<Record<string, unknown>>;
    retries: Array<Record<string, unknown>>;
    approvedQueue: Array<Record<string, unknown>>;
  }>({ submissions: [], attempts: [], responses: [], retries: [], approvedQueue: [] });

  const [selectedOutcome, setSelectedOutcome] = useState<SimulatorOutcome>('appeal_approved');
  const [retryOutcome, setRetryOutcome] = useState<SimulatorOutcome>('claim_accepted');
  const [inspectedAttempt, setInspectedAttempt] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetch('/api/rcm/submissions');
    const json = await res.json();
    setData(json);
    if (!inspectedAttempt && json.attempts?.length > 0) {
      setInspectedAttempt(json.attempts[0]);
    }
  }, [inspectedAttempt]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/submissions')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        setData(json);
        if (json.attempts?.length > 0) {
          setInspectedAttempt((prev) => prev || json.attempts[0]);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function transmitApproved(item: Record<string, unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/rcm/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_approved',
          claim_id: item.claim_id,
          target_type: item.target_type,
          target_id: item.target_id,
          configured_outcome: selectedOutcome,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      await loadData();
      await onRefreshParent();
      setNotice(out.respMessage || out.message);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function retryAttempt(attemptId: string) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/rcm/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'retry',
          attempt_id: attemptId,
          retry_outcome: retryOutcome,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      await loadData();
      await onRefreshParent();
      setNotice(out.notes);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const failedAttempts = data.attempts.filter((a) => a.status === 'failed');

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Submission Tracking, Payer Simulator & Failure Retry</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Transmit human-approved appeals and corrected claims with 16 configurable payer outcomes, inspect payloads, and manage technical vs business failures.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-600">Simulated Response:</span>
          <select
            value={selectedOutcome}
            onChange={(e) => setSelectedOutcome(e.target.value as SimulatorOutcome)}
            className="px-3 py-2 border border-slate-300 rounded-md bg-white font-medium"
          >
            {ALL_16_OUTCOMES.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {/* Approved Queue Ready for Resubmission */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Human-Approved Ready for Mock Resubmission ({data.approvedQueue.length})</h3>
        {data.approvedQueue.length === 0 ? (
          <p className="text-xs text-slate-500">No newly approved items waiting. Approve an appeal or corrected claim in Human Review first.</p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded text-xs">
            {data.approvedQueue.map((item) => (
              <div key={String(item.id)} className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 capitalize">
                    {String(item.claim_number)} · {String(item.target_type).replace(/_/g, ' ')}
                  </div>
                  <div className="text-slate-500">
                    {String(item.patient_name)} · {String(item.payer_name)} · Approved by {String(item.reviewer_name)} · Recovery {formatMoney(item.potential_recovery)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => onOpenClaim(String(item.claim_id))}
                    className="px-2.5 py-1.5 border border-slate-300 rounded hover:bg-slate-50"
                  >
                    Inspect Claim
                  </button>
                  <button
                    onClick={() => transmitApproved(item)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white rounded font-medium hover:bg-teal-800"
                  >
                    <Send className="w-3.5 h-3.5" /> Transmit Approved Packet
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Failure Management & Retry Console */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-semibold text-slate-900">Failure Management & Retry Controls ({failedAttempts.length})</h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-600">Retry Outcome:</span>
            <select
              value={retryOutcome}
              onChange={(e) => setRetryOutcome(e.target.value as SimulatorOutcome)}
              className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
            >
              <option value="claim_accepted">Retry Succeeds (Accepted)</option>
              <option value="appeal_approved">Retry Succeeds (Appeal Approved)</option>
              <option value="technical_timeout">Retry Hits Timeout Again</option>
            </select>
          </div>
        </div>

        {failedAttempts.length === 0 ? (
          <p className="text-xs text-slate-500">No failed transmissions recorded. Test Technical Timeout or Missing Attachment via the Simulator above.</p>
        ) : (
          <div className="space-y-3">
            {failedAttempts.map((fa) => {
              const isTech = fa.failure_type === 'technical' && Number(fa.can_retry) === 1;
              const faRetries = data.retries.filter((r) => r.submission_attempt_id === fa.id);
              return (
                <div key={String(fa.id)} className="border border-slate-200 rounded-md p-4 space-y-2 text-xs bg-slate-50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">{String(fa.claim_number)}</span>
                      <StatusBadge status={isTech ? 'technical_failure' : 'rejected'} />
                      <span className="font-mono text-rose-700 font-semibold">{String(fa.error_code)}</span>
                    </div>
                    <span className="text-slate-500 capitalize">
                      Classification: <strong>{String(fa.failure_type)} failure</strong> · Attempt #{String(fa.attempt_number)}
                    </span>
                  </div>
                  <p className="text-slate-800">{String(fa.error_message)}</p>
                  <div className="text-slate-600 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Next Step: {String(fa.recommended_next_step)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <span className="font-mono text-[11px] text-slate-500">
                      Retries executed: {faRetries.length}/3 · Idempotency: {String(fa.idempotency_key)}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setInspectedAttempt(fa)}
                        className="px-2.5 py-1 border border-slate-300 bg-white rounded hover:bg-slate-100"
                      >
                        Inspect Request/Response
                      </button>
                      {isTech ? (
                        <button
                          onClick={() => retryAttempt(String(fa.id))}
                          disabled={busy}
                          className="inline-flex items-center gap-1 px-3 py-1 bg-teal-700 text-white rounded font-medium hover:bg-teal-800"
                        >
                          <RefreshCw className="w-3 h-3" /> Retry with Backoff
                        </button>
                      ) : (
                        <button
                          onClick={() => onOpenClaim(String(fa.claim_id))}
                          className="inline-flex items-center gap-1 px-3 py-1 bg-slate-900 text-white rounded font-medium hover:bg-slate-800"
                        >
                          Fix Claim / Evidence <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Submission Attempts History & Payload Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
            All Submission Attempts ({data.attempts.length})
          </div>
          <div className="divide-y divide-slate-200 max-h-[420px] overflow-y-auto text-xs">
            {data.attempts.map((a) => (
              <div
                key={String(a.id)}
                onClick={() => setInspectedAttempt(a)}
                className={`p-3 cursor-pointer flex items-center justify-between gap-3 ${
                  inspectedAttempt?.id === a.id ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="font-mono font-semibold text-slate-900">
                    {String(a.claim_number)} · {String(a.target_type)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {String(a.submission_method)} · {formatDateTime(a.created_at)}
                  </div>
                </div>
                <StatusBadge status={String(a.status)} />
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <h4 className="font-semibold text-slate-900">Request & Mock Payer Response Inspector</h4>
          {!inspectedAttempt ? (
            <p className="text-slate-500">Select a submission attempt to inspect its X12/API payload and mock payer response.</p>
          ) : (
            (() => {
              const resp = data.responses.find((r) => r.submission_attempt_id === inspectedAttempt.id);
              return (
                <div className="space-y-3">
                  <div>
                    <div className="font-semibold text-slate-700 mb-1">Outbound Request Payload</div>
                    <pre className="p-2.5 bg-slate-900 text-slate-100 rounded text-[11px] font-mono overflow-x-auto max-h-44">
                      {JSON.stringify(JSON.parse(String(inspectedAttempt.request_payload_json || '{}')), null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-700 mb-1">Mock Payer Response</div>
                    <pre className="p-2.5 bg-slate-50 border border-slate-200 text-slate-800 rounded text-[11px] font-mono overflow-x-auto max-h-44">
                      {resp ? JSON.stringify(JSON.parse(String(resp.response_payload_json || '{}')), null, 2) : 'No response payload'}
                    </pre>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
