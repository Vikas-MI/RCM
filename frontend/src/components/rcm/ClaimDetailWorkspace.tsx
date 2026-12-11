'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  DollarSign,
  FileCheck,
  FileText,
  GitBranch,
  Play,
  Send,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { StatusBadge, formatDateTime, formatMoney } from './StatusBadge';
import { AiRecommendedAction, DenialCategory, ScrubIssue, SimulatorOutcome } from '@/lib/rcm/types';

interface ClaimDetailWorkspaceProps {
  claimId: string;
  onBack: () => void;
  onRefreshParent: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onOpenClaim: (claimId: string) => void;
}

export default function ClaimDetailWorkspace({
  claimId,
  onBack,
  onRefreshParent,
  onNavigateTab,
  onOpenClaim,
}: ClaimDetailWorkspaceProps) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'lifecycle' | 'era' | 'denials' | 'timeline' | 'docs'>('lifecycle');

  // Simulator controls
  const [submitOutcome, setSubmitOutcome] = useState<SimulatorOutcome>('claim_accepted');
  const [adjOutcome, setAdjOutcome] = useState<SimulatorOutcome>('claim_paid');
  const [denialCat, setDenialCat] = useState<DenialCategory>('medical_necessity');

  // Edit / Correction modal states
  const [editMode, setEditMode] = useState(false);
  const [editIcd, setEditIcd] = useState('');
  const [editAuth, setEditAuth] = useState('');
  const [editMemberId, setEditMemberId] = useState('');
  const [editLines, setEditLines] = useState<Array<{ cpt_code: string; modifiers: string; description: string; units: number; charge_amount: number }>>([]);

  // Corrected Claim form
  const [showCorrectedModal, setShowCorrectedModal] = useState(false);
  const [corrReason, setCorrReason] = useState('Corrected CPT/modifier and subscriber details per payer edit');
  const [corrAuth, setCorrAuth] = useState('');
  const [corrIcd, setCorrIcd] = useState('');
  const [corrMemberId, setCorrMemberId] = useState('');
  const [corrLines, setCorrLines] = useState<Array<{ cpt_code: string; modifiers: string; description: string; units: number; charge_amount: number }>>([]);

  // AI Override state
  const [overrideAction, setOverrideAction] = useState<AiRecommendedAction>('APPEAL');
  const [overrideReason, setOverrideReason] = useState('');

  // Payment post state
  const [payAmount, setPayAmount] = useState('0');
  const [payType, setPayType] = useState<'initial_era' | 'appeal_recovery' | 'corrected_claim_payment'>('appeal_recovery');
  const [closeAfterPay, setCloseAfterPay] = useState(true);

  const applyClaimData = useCallback((json: Record<string, unknown>) => {
    setData(json);
    if (json.claim) {
      const claimObj = json.claim as Record<string, unknown>;
      const polObj = json.policy as Record<string, unknown> | undefined;
      const encObj = json.encounter as Record<string, unknown> | undefined;
      const icds = JSON.parse(String(claimObj.icd10_codes || '[]'));
      setEditIcd(icds.join(', '));
      setEditAuth(String(claimObj.authorization_number || ''));
      setEditMemberId(String(polObj?.member_id || ''));
      const lines = ((json.lineItems as Array<Record<string, unknown>>) || []).map((l) => ({
        cpt_code: String(l.cpt_code),
        modifiers: String(l.modifiers || ''),
        description: String(l.description || ''),
        units: Number(l.units || 1),
        charge_amount: Number(l.charge_amount || 0),
      }));
      setEditLines(lines);
      setCorrIcd(icds.join(', '));
      setCorrAuth(String(claimObj.authorization_number || encObj?.authorization_number || ''));
      setCorrMemberId(String(polObj?.member_id || ''));
      setCorrLines(lines.map((x) => ({ ...x })));
      const suggestedPay = Number(claimObj.denied_amount || claimObj.remaining_balance || 0);
      setPayAmount(suggestedPay > 0 ? suggestedPay.toFixed(2) : '0.00');
    }
  }, []);

  const loadDetail = useCallback(async () => {
    const res = await fetch(`/api/rcm/claims/${claimId}`);
    const json = await res.json();
    applyClaimData(json);
    setLoading(false);
  }, [claimId, applyClaimData]);

  useEffect(() => {
    let active = true;
    fetch(`/api/rcm/claims/${claimId}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        applyClaimData(json);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [claimId, applyClaimData]);

  async function runAction(action: string, payload: Record<string, unknown> = {}) {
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
      await loadDetail();
      await onRefreshParent();
      return out;
    } catch (err) {
      setNotice((err as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveClaimEdits() {
    setBusy(true);
    try {
      const res = await fetch(`/api/rcm/claims/${claimId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          icd10_codes: editIcd,
          authorization_number: editAuth,
          member_id: editMemberId,
          policy_status: 'active',
          line_items: editLines,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setEditMode(false);
      await loadDetail();
      await onRefreshParent();
      setNotice('Claim updated. Run Claim Scrubbing again to confirm validation.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading || !data || !data.claim) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
        Loading 360° claim lifecycle record...
      </div>
    );
  }

  const claim = data.claim as Record<string, unknown>;
  const patient = data.patient as Record<string, unknown>;
  const policy = data.policy as Record<string, unknown>;
  const payer = data.payer as Record<string, unknown>;
  const provider = data.provider as Record<string, unknown>;
  const encounter = data.encounter as Record<string, unknown>;
  const lineItems = (data.lineItems || []) as Array<Record<string, unknown>>;
  const validations = (data.validations || []) as Array<Record<string, unknown>>;
  const submissions = (data.submissions || []) as Array<Record<string, unknown>>;
  const adjudications = (data.adjudications || []) as Array<Record<string, unknown>>;
  const remittances = (data.remittances || []) as Array<Record<string, unknown>>;
  const denials = (data.denials || []) as Array<Record<string, unknown>>;
  const analyses = (data.denialAnalyses || []) as Array<Record<string, unknown>>;
  const correctedClaims = (data.correctedClaims || []) as Array<Record<string, unknown>>;
  const appeals = (data.appeals || []) as Array<Record<string, unknown>>;
  const documents = (data.documents || []) as Array<Record<string, unknown>>;
  const timeline = (data.timeline || []) as Array<Record<string, unknown>>;

  const latestScrub = validations[0];
  let scrubChecks: ScrubIssue[] = [];
  try {
    scrubChecks = latestScrub ? JSON.parse(String(latestScrub.checks_json || '[]')) : [];
  } catch {
    scrubChecks = [];
  }

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Claims Ledger
            </button>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold font-mono text-slate-900">{String(claim.claim_number)}</h2>
              <StatusBadge status={String(claim.status)} />
              {Boolean(claim.original_claim_id) && (
                <button
                  onClick={() => onOpenClaim(String(claim.original_claim_id))}
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  Corrected Version (Freq {String(claim.frequency_code)}) · View Original
                </button>
              )}
            </div>
            <div className="text-xs text-slate-500">
              {String(patient?.first_name || '')} {String(patient?.last_name || '')} · DOB {String(patient?.dob || 'N/A')} · {String(payer?.name || 'N/A')} · Member{' '}
              <span className="font-mono text-slate-700">{String(policy?.member_id || 'N/A')}</span> · {String(claim?.claim_format || 'CMS-1500')} · DOS{' '}
              <span className="font-mono">{String(claim?.date_of_service || '')}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => setEditMode(!editMode)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              {editMode ? 'Cancel Edit' : 'Edit Claim'}
            </button>
            <button
              onClick={() => runAction('scrub').then((r) => r && setNotice(`Scrub completed: ${r.scrub.error_count} error(s), ${r.scrub.warning_count} warning(s).`))}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
              Run Claim Scrub
            </button>
            {(claim?.status === 'denied' || claim?.status === 'partially_paid') && (
              <button
                onClick={() => onNavigateTab('denials')}
                title="Open Denial Workbench to review AI root-cause analysis."
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Go to Denial Workbench →
              </button>
            )}
            {['CORRECTED_CLAIM', 'ELIGIBILITY_CORRECTION', 'WRITE_OFF'].includes(
              String((analyses?.[0] as Record<string, unknown> | undefined)?.recommended_action || '')
            ) ? (
              <>
                <span className="px-2.5 py-1.5 text-[11px] font-medium rounded bg-amber-50 text-amber-800 border border-amber-200">
                  Small Fix · Appeal Not Needed
                </span>
                <button
                  onClick={() => setShowCorrectedModal(!showCorrectedModal)}
                  title="Small Fix (No Appeal Needed): Create a Frequency-7 Corrected Claim and resubmit directly."
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  Fix &amp; Resubmit (Corrected Claim)
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setShowCorrectedModal(!showCorrectedModal)}
                  title="Create a Frequency-7 Corrected Claim and resubmit directly."
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  Create Corrected Claim
                </button>
                {(claim?.status === 'denied' || claim?.status === 'partially_paid' || claim?.status === 'appeal_approved') && (
                  <button
                    onClick={() => onNavigateTab('appeals')}
                    title="Appeal Required: Open AI Appeal Center for this claim to draft and submit a formal appeal."
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    Go to Appeal →
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Financial Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mt-5 pt-4 border-t border-slate-200 text-xs">
          {[
            ['Billed Amount', formatMoney(claim.total_billed_amount), 'text-slate-900'],
            ['Allowed Amount', formatMoney(claim.allowed_amount), 'text-slate-700'],
            ['Paid Amount', formatMoney(claim.paid_amount), 'text-emerald-700'],
            ['Contractual Adj', formatMoney(claim.contractual_adjustment), 'text-slate-600'],
            ['Patient Resp', formatMoney(claim.patient_responsibility), 'text-amber-700'],
            ['Denied Amount', formatMoney(claim.denied_amount), 'text-rose-700'],
            ['Remaining Balance', formatMoney(claim.remaining_balance), 'text-slate-900'],
          ].map(([lbl, val, cls]) => (
            <div key={String(lbl)} className="bg-slate-50 border border-slate-200/70 rounded p-2.5">
              <div className="text-slate-500 text-[11px]">{lbl}</div>
              <div className={`font-mono font-semibold tabular-nums mt-0.5 text-sm ${cls}`}>{val}</div>
            </div>
          ))}
        </div>
      </div>

      {notice && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">
          {notice}
        </div>
      )}

      {/* Edit Mode Panel */}
      {editMode && (
        <div className="bg-white border border-slate-300 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Edit Claim & Fix Validation / Payer Errors</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">ICD-10 Codes</label>
              <input value={editIcd} onChange={(e) => setEditIcd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Authorization #</label>
              <input value={editAuth} onChange={(e) => setEditAuth(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Subscriber Member ID</label>
              <input value={editMemberId} onChange={(e) => setEditMemberId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-slate-700">Service Lines</div>
            {editLines.map((l, i) => (
              <div key={i} className="grid grid-cols-5 gap-2">
                <input value={l.cpt_code} onChange={(e) => { const n = [...editLines]; n[i].cpt_code = e.target.value; setEditLines(n); }} className="px-2 py-1.5 border border-slate-300 rounded font-mono" placeholder="CPT" />
                <input value={l.modifiers} onChange={(e) => { const n = [...editLines]; n[i].modifiers = e.target.value; setEditLines(n); }} className="px-2 py-1.5 border border-slate-300 rounded font-mono" placeholder="Modifiers" />
                <input value={l.description} onChange={(e) => { const n = [...editLines]; n[i].description = e.target.value; setEditLines(n); }} className="col-span-2 px-2 py-1.5 border border-slate-300 rounded" />
                <input type="number" value={l.charge_amount} onChange={(e) => { const n = [...editLines]; n[i].charge_amount = Number(e.target.value); setEditLines(n); }} className="px-2 py-1.5 border border-slate-300 rounded font-mono" />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={() => setEditMode(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded">Cancel</button>
            <button onClick={saveClaimEdits} disabled={busy} className="px-4 py-1.5 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800">
              Save Updates
            </button>
          </div>
        </div>
      )}

      {/* Corrected Claim Workflow Panel */}
      {showCorrectedModal && (
        <div className="bg-white border border-teal-300 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Create Corrected Claim (Frequency Code 7 Replacement)</h3>
              <p className="text-xs text-slate-600">Original claim {String(claim.claim_number)} is preserved untouched. Corrected claim links via ICN {String(claim.payer_claim_control_number || 'ICN-ORIG-REF')} and routes to mandatory Human Review.</p>
            </div>
            <button onClick={() => setShowCorrectedModal(false)} className="text-xs text-slate-500">Close</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Correction Reason</label>
              <input value={corrReason} onChange={(e) => setCorrReason(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Corrected Authorization #</label>
              <input value={corrAuth} onChange={(e) => setCorrAuth(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Corrected Member ID</label>
              <input value={corrMemberId} onChange={(e) => setCorrMemberId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs bg-slate-50 p-3 rounded border border-slate-200">
            <div>
              <div className="font-semibold text-slate-700 mb-1">Original Values (Preserved)</div>
              <div>Member ID: <span className="font-mono">{String(policy.member_id)}</span></div>
              <div>Auth #: <span className="font-mono">{String(claim.authorization_number || 'None')}</span></div>
              <div>Line 1: <span className="font-mono">{String(lineItems[0]?.cpt_code)} Mod [{String(lineItems[0]?.modifiers || 'None')}]</span></div>
            </div>
            <div>
              <div className="font-semibold text-teal-800 mb-1">Corrected Values (Editable)</div>
              <div className="space-y-1.5">
                {corrLines.map((cl, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input value={cl.cpt_code} onChange={(e) => { const n = [...corrLines]; n[idx].cpt_code = e.target.value; setCorrLines(n); }} className="w-24 px-2 py-1 border border-slate-300 rounded font-mono bg-white" />
                    <input value={cl.modifiers} onChange={(e) => { const n = [...corrLines]; n[idx].modifiers = e.target.value; setCorrLines(n); }} placeholder="Mod (e.g. 25)" className="w-24 px-2 py-1 border border-slate-300 rounded font-mono bg-white" />
                    <input type="number" value={cl.charge_amount} onChange={(e) => { const n = [...corrLines]; n[idx].charge_amount = Number(e.target.value); setCorrLines(n); }} className="w-24 px-2 py-1 border border-slate-300 rounded font-mono bg-white" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              onClick={async () => {
                const res = await runAction('create_corrected_claim', {
                  correction_reason: corrReason,
                  authorization_number: corrAuth,
                  icd10_codes: corrIcd,
                  member_id: corrMemberId,
                  line_items: corrLines,
                  denial_id: denials[0]?.id,
                });
                if (res?.correctedClaimId) {
                  setShowCorrectedModal(false);
                  setNotice(`Corrected Claim ${res.claimNumber} created and approved.`);
                  await onRefreshParent();
                  onSelectClaim(String(res.correctedClaimId));
                }
              }}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
            >
              Generate Corrected Claim &amp; Approve
            </button>
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {[
          { id: 'lifecycle', label: 'Lifecycle & Simulator' },
          { id: 'era', label: `EOB / ERA 835 (${remittances.length})` },
          { id: 'denials', label: `Denials & AI Analysis (${denials.length})` },
          { id: 'timeline', label: `Complete Timeline (${timeline.length})` },
          { id: 'docs', label: `Documents (${documents.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              subTab === t.id
                ? 'border-teal-700 text-teal-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: LIFECYCLE CONTROLS & SIMULATOR */}
      {subTab === 'lifecycle' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 cols: Line items + Scrubbing + Corrected claims */}
          <div className="lg:col-span-2 space-y-5">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Clinical Encounter & Service Lines</h3>
                <span className="text-xs text-slate-500 font-mono">
                  ICD-10: {String(claim.icd10_codes)} · Auth: {String(claim.authorization_number || 'None')}
                </span>
              </div>
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded p-3">
                <span className="font-semibold text-slate-800">{String(provider?.name || 'Attending Provider')} ({String(provider?.facility_name || 'Clinic')}):</span>{' '}
                {String(encounter?.clinical_notes || 'No clinical notes recorded.')}
              </p>
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">CPT/HCPCS</th>
                      <th className="py-2 px-3">Mod</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3 text-right">Units</th>
                      <th className="py-2 px-3 text-right">Total Charge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {lineItems.map((l) => (
                      <tr key={String(l.id)}>
                        <td className="py-2 px-3 font-mono">{String(l.line_number)}</td>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">{String(l.cpt_code)}</td>
                        <td className="py-2 px-3 font-mono text-slate-600">{String(l.modifiers || '—')}</td>
                        <td className="py-2 px-3 text-slate-800">{String(l.description)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{String(l.units)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-medium">{formatMoney(l.total_charge)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Scrubbing Output */}
            <div className="hidden bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">13-Point Claim Scrubbing Engine</h3>
                {latestScrub ? <StatusBadge status={Number(latestScrub.passed) === 1 ? 'passed' : 'failed'} /> : <span className="text-xs text-slate-400">Not scrubbed yet</span>}
              </div>
              {scrubChecks.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded text-xs max-h-64 overflow-y-auto">
                  {scrubChecks.map((chk, idx) => (
                    <div key={idx} className="p-2.5 flex items-start justify-between gap-3">
                      <div>
                        <span className="font-mono font-semibold text-slate-700 mr-2">{chk.rule_code}</span>
                        <span className="text-slate-900 font-medium">{chk.category}:</span>{' '}
                        <span className="text-slate-600">{chk.message}</span>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded uppercase text-[10px] font-medium shrink-0 ${
                        chk.severity === 'pass' ? 'bg-emerald-50 text-emerald-700' : chk.severity === 'warning' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'
                      }`}>
                        {chk.severity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Linked Corrected Claims or Appeals */}
            {(correctedClaims.length > 0 || appeals.length > 0) && (
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Linked Recovery Workflows</h3>
                {correctedClaims.map((cc) => (
                  <div key={String(cc.id)} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">Corrected Claim (Freq {String(cc.frequency_code)})</span>
                      <span className="text-slate-500 ml-2">Orig ICN: {String(cc.payer_original_icn)} · {String(cc.correction_reason)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={String(cc.status)} />
                      {cc.corrected_claim_id !== claim.id && (
                        <button onClick={() => onOpenClaim(String(cc.corrected_claim_id))} className="text-teal-700 font-medium hover:underline">
                          Open Corrected
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {appeals.map((ap) => (
                  <div key={String(ap.id)} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                    <div>
                      <span className="font-mono font-semibold text-slate-900">{String(ap.appeal_number)}</span>
                      <span className="text-slate-500 ml-2">Level {String(ap.appeal_level)} · Requested {formatMoney(ap.requested_amount)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={String(ap.status)} />
                      <button onClick={() => onNavigateTab('appeals')} className="text-teal-700 font-medium hover:underline">
                        Open in Appeal Center
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Col: Payer Simulator + Payment Settlement Controls */}
          <div className="space-y-5">
            {/* Step 6: Submit to Mock Payer */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Send className="w-4 h-4 text-teal-700" />
                Submit Claim to Mock Payer
              </div>
              <select
                value={submitOutcome}
                onChange={(e) => setSubmitOutcome(e.target.value as SimulatorOutcome)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="claim_accepted">Outcome: Accepted (277CA-A1)</option>
                <option value="claim_rejected">Outcome: Pre-Adjudication Reject (999-R)</option>
                <option value="pending">Outcome: Pended by Clearinghouse</option>
                <option value="technical_timeout">Outcome: 504 Technical Timeout</option>
                <option value="payer_unavailable">Outcome: 503 Payer Unavailable</option>
                <option value="duplicate_submission">Outcome: Duplicate Blocked</option>
              </select>
              <button
                onClick={() => runAction('submit', { configured_outcome: submitOutcome }).then((r) => r && setNotice(r.ackMessage || r.message))}
                disabled={busy}
                className="w-full py-2 px-3 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Transmit Claim ({submissions.length} sent)
              </button>
            </div>

            {/* Step 7: Payer Adjudication Simulator */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Play className="w-4 h-4 text-teal-700" />
                Simulate Payer Adjudication
              </div>
              <select
                value={adjOutcome}
                onChange={(e) => setAdjOutcome(e.target.value as SimulatorOutcome)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="claim_paid">A. Fully Paid Claim</option>
                <option value="claim_partially_paid">B. Partially Paid Claim</option>
                <option value="claim_denied">C. Denied Claim (Auto AI Analysis)</option>
                <option value="claim_rejected">D. Pre-Adjudication Rejection</option>
                <option value="pending">E. Pended Claim</option>
                <option value="additional_docs_requested">F. Additional Docs Requested (ADR)</option>
              </select>

              {adjOutcome === 'claim_denied' && (
                <select
                  value={denialCat}
                  onChange={(e) => setDenialCat(e.target.value as DenialCategory)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="medical_necessity">CO-50: Medical Necessity</option>
                  <option value="missing_authorization">CO-197: Missing Authorization</option>
                  <option value="incorrect_cpt">CO-4: Incorrect CPT / Modifier</option>
                  <option value="missing_clinical_records">CO-16: Missing Clinical Records</option>
                  <option value="duplicate_claim">CO-18: Duplicate Claim</option>
                  <option value="inactive_insurance">CO-27: Inactive Insurance</option>
                  <option value="invalid_member_info">CO-16/N56: Invalid Member Info</option>
                  <option value="timely_filing">CO-29: Timely Filing</option>
                  <option value="multiple_reasons">CO-16/CO-50: Multiple Denial Reasons</option>
                </select>
              )}

              <button
                onClick={() =>
                  runAction('adjudicate', { outcome: adjOutcome, denial_category: denialCat }).then(
                    (r) => r && setNotice(`Adjudication complete: Status ${r.status}${r.denialId ? ' · Denial detected & analyzed by AI' : ''}`)
                  )
                }
                disabled={busy}
                className="w-full py-2 px-3 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
              >
                Run Payer Adjudication & ERA 835
              </button>
            </div>

            {/* Step 16: Post Payment & Reconcile */}
            <div className={`${claim?.status === 'denied' ? 'hidden ' : ''}bg-white border border-slate-200 rounded-lg p-4 space-y-3`}>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <DollarSign className="w-4 h-4 text-emerald-700" />
                Payment Settlement & Reconciliation
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-slate-600 mb-1">Amount ($)</label>
                  <input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Payment Type</label>
                  <select value={payType} onChange={(e) => setPayType(e.target.value as typeof payType)} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white">
                    <option value="appeal_recovery">Appeal Recovery</option>
                    <option value="corrected_claim_payment">Corrected Claim ERA</option>
                    <option value="initial_era">Initial ERA Payment</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={closeAfterPay} onChange={(e) => setCloseAfterPay(e.target.checked)} />
                Close claim after financial reconciliation
              </label>
              <button
                onClick={() =>
                  runAction('post_payment', {
                    payment_amount: Number(payAmount),
                    payment_type: payType,
                    close_claim: closeAfterPay,
                  }).then((r) => r && setNotice(`Posted ${formatMoney(payAmount)} (${r.eraNumber}). Remaining balance: ${formatMoney(r.remainingBalance)}`))
                }
                disabled={busy}
                className="w-full py-2 px-3 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
              >
                Post Payment & Reconcile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EOB / ERA 835 */}
      {subTab === 'era' && (
        <div className="space-y-4">
          {adjudications.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No adjudications or ERA 835 remittances received yet. Use Simulate Payer Adjudication first.
            </div>
          ) : (
            adjudications.map((adj) => {
              const carcs = JSON.parse(String(adj.carc_codes_json || '[]')) as Array<{ code: string; description: string; amount: number }>;
              const era = remittances.find((r) => r.adjudication_id === adj.id);
              return (
                <div key={String(adj.id)} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-sm font-semibold text-slate-900">{era ? String(era.era_number) : 'Pre-Adjudication Notice'}</span>
                      <span className="text-xs text-slate-500 ml-2">{formatDateTime(adj.adjudicated_at)}</span>
                    </div>
                    <StatusBadge status={String(adj.adjudication_status)} />
                  </div>
                  <p className="text-xs text-slate-700">{String(adj.explanation)}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-slate-500">Billed</div><div className="font-mono font-semibold">{formatMoney(adj.billed_amount)}</div></div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-slate-500">Allowed</div><div className="font-mono font-semibold">{formatMoney(adj.allowed_amount)}</div></div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-slate-500">Paid</div><div className="font-mono font-semibold text-emerald-700">{formatMoney(adj.paid_amount)}</div></div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-slate-500">Patient Resp</div><div className="font-mono font-semibold text-amber-700">{formatMoney(adj.patient_responsibility)}</div></div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-slate-500">Denied</div><div className="font-mono font-semibold text-rose-700">{formatMoney(adj.denied_amount)}</div></div>
                  </div>
                  {carcs.length > 0 && (
                    <div className="text-xs space-y-1">
                      <div className="font-semibold text-slate-700">CARC / RARC Reason Codes</div>
                      {carcs.map((c, idx) => (
                        <div key={idx} className="flex justify-between py-1 border-b border-slate-100">
                          <span><span className="font-mono font-semibold text-slate-900">{c.code}</span> — {c.description}</span>
                          <span className="font-mono tabular-nums">{formatMoney(c.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: DENIALS & AI ANALYSIS */}
      {subTab === 'denials' && (
        <div className="space-y-4">
          {denials.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No denials detected on this claim.
            </div>
          ) : (
            denials.map((den) => {
              const ana = analyses.find((a) => a.denial_id === den.id);
              const evidence = ana ? (JSON.parse(String(ana.supporting_evidence_json || '[]')) as Array<{ title: string; relevance: string }>) : [];
              const missing = ana ? (JSON.parse(String(ana.missing_info_json || '[]')) as string[]) : [];
              return (
                <div key={String(den.id)} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-rose-700">{String(den.carc_code)}</span>
                      <span className="text-xs text-slate-600 capitalize">{String(den.denial_category).replace(/_/g, ' ')}</span>
                    </div>
                    <span className="font-mono text-sm font-semibold text-rose-700">{formatMoney(den.denied_amount)}</span>
                  </div>
                  <p className="text-xs text-slate-700">{String(den.payer_reason)}</p>

                  {ana && (
                    <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          <Cpu className="w-4 h-4 text-teal-700" />
                          AI Decision: {String(ana.human_override_action || ana.recommended_action).replace(/_/g, ' ')}
                          <span className="font-mono text-slate-500 font-normal">
                            ({Math.round(Number(ana.confidence_score) * 100)}% confidence · {String(ana.ai_mode)})
                          </span>
                        </div>
                        <StatusBadge status={String(ana.validity_assessment)} />
                      </div>
                      <div className="text-slate-800 font-medium">{String(ana.plain_english_explanation)}</div>
                      <div className="text-slate-600">{String(ana.reasoning_summary)}</div>

                      {missing.length > 0 && (
                        <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                          Missing Info Warning: {missing.join('; ')}
                        </div>
                      )}

                      {evidence.length > 0 && (
                        <div>
                          <div className="font-semibold text-slate-700 mb-1">Evidence References</div>
                          <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                            {evidence.map((e, i) => (
                              <li key={i}>{e.title} — {e.relevance}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                        <div className="flex items-center gap-2">
                          <select
                            value={overrideAction}
                            onChange={(e) => setOverrideAction(e.target.value as AiRecommendedAction)}
                            className="px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                          >
                            <option value="APPEAL">APPEAL</option>
                            <option value="CORRECTED_CLAIM">CORRECTED_CLAIM</option>
                            <option value="ADDITIONAL_DOCUMENTATION">ADDITIONAL_DOCUMENTATION</option>
                            <option value="ELIGIBILITY_CORRECTION">ELIGIBILITY_CORRECTION</option>
                            <option value="CODING_CORRECTION">CODING_CORRECTION</option>
                            <option value="AUTHORIZATION_FOLLOWUP">AUTHORIZATION_FOLLOWUP</option>
                            <option value="MANUAL_REVIEW">MANUAL_REVIEW</option>
                            <option value="WRITE_OFF">WRITE_OFF</option>
                          </select>
                          <input
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Override rationale..."
                            className="px-2 py-1.5 border border-slate-300 rounded bg-white text-xs w-44"
                          />
                          <button
                            onClick={() => runAction('override_ai', { analysis_id: ana.id, override_action: overrideAction, override_reason: overrideReason })}
                            className="px-2.5 py-1.5 border border-slate-300 bg-white rounded hover:bg-slate-100 font-medium"
                          >
                            Override AI
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setShowCorrectedModal(true)}
                            className="px-3 py-1.5 border border-slate-300 bg-white text-slate-800 rounded font-medium hover:bg-slate-100"
                          >
                            Corrected Claim
                          </button>
                          <button
                            onClick={async () => {
                              const r = await runAction('generate_appeal', { denial_id: den.id });
                              if (r) setNotice('AI Appeal Draft generated and sent to Human Review.');
                            }}
                            disabled={busy}
                            className="px-3 py-1.5 bg-teal-700 text-white rounded font-medium hover:bg-teal-800"
                          >
                            Generate AI Appeal Draft
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: COMPLETE 20-STEP TIMELINE */}
      {subTab === 'timeline' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Complete End-to-End Claim Lifecycle Timeline</h3>
          <div className="space-y-3">
            {timeline.map((ev, idx) => (
              <div key={String(ev.id)} className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-b-0 text-xs">
                <div className="w-6 h-6 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{String(ev.step_name)}</span>
                      <StatusBadge status={String(ev.status)} />
                      {Boolean(ev.reference_id) && <span className="font-mono text-slate-500">{String(ev.reference_id)}</span>}
                    </div>
                    <span className="font-mono text-slate-500 tabular-nums">{formatDateTime(ev.created_at)}</span>
                  </div>
                  <p className="text-slate-600 mt-1">{String(ev.summary)}</p>
                  <div className="text-[11px] text-slate-400 mt-0.5">Actor: {String(ev.actor)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: DOCUMENTS */}
      {subTab === 'docs' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Linked Claim Documents</h3>
            <button onClick={() => onNavigateTab('documents')} className="text-xs font-medium text-teal-700 hover:underline">
              Open Document Manager →
            </button>
          </div>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded text-xs">
            {documents.map((d) => (
              <div key={String(d.id)} className="p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-slate-500" />
                  <div>
                    <div className="font-medium text-slate-900">{String(d.title)}</div>
                    <div className="text-slate-500 font-mono text-[11px]">
                      {String(d.doc_type)} · {String(d.file_name)}
                    </div>
                  </div>
                </div>
                <StatusBadge status={String(d.extraction_status)} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
