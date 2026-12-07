'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, DollarSign, ExternalLink } from 'lucide-react';
import { StatusBadge, formatDateTime, formatMoney } from './StatusBadge';

interface PaymentRecoveryProps {
  claims: Array<Record<string, unknown>>;
  onOpenClaim: (claimId: string) => void;
  onRefreshParent: () => Promise<void>;
}

export default function PaymentRecovery({ claims, onOpenClaim, onRefreshParent }: PaymentRecoveryProps) {
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [reconciliations, setReconciliations] = useState<Array<Record<string, unknown>>>([]);
  const defaultClaim =
    claims.find((c) => c.status === 'appeal_approved' || c.status === 'appeal_partially_approved') ||
    claims.find((c) => Number(c.remaining_balance || 0) > 0) ||
    claims[0];

  const [selectedClaimId, setSelectedClaimId] = useState<string>(() => (defaultClaim ? String(defaultClaim.id) : ''));
  const [paymentAmount, setPaymentAmount] = useState<string>(() =>
    defaultClaim ? Number(defaultClaim.denied_amount || defaultClaim.remaining_balance || 0).toFixed(2) : '0.00'
  );
  const [paymentType, setPaymentType] = useState<'appeal_recovery' | 'initial_era' | 'corrected_claim_payment' | 'patient_payment'>('appeal_recovery');
  const [closeClaim, setCloseClaim] = useState(true);
  const [pr1Deductible, setPr1Deductible] = useState('50.00');
  const [pr2Coinsurance, setPr2Coinsurance] = useState('25.00');
  const [pr3Copay, setPr3Copay] = useState('30.00');
  const [statementBanner, setStatementBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetch('/api/rcm/audit');
    const json = await res.json();
    setPayments(json.payments || []);
    setReconciliations(json.reconciliations || []);
  }, []);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/audit')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        setPayments(json.payments || []);
        setReconciliations(json.reconciliations || []);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function handlePostPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClaimId) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/rcm/claims/${selectedClaimId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'post_payment',
          payment_amount: Number(paymentAmount),
          payment_type: paymentType,
          close_claim: closeClaim,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      await loadData();
      await onRefreshParent();
      setNotice(`Posted ${formatMoney(paymentAmount)} via ${out.eraNumber}. Total Paid: ${formatMoney(out.newTotalPaid)} · Remaining Balance: ${formatMoney(out.remainingBalance)}.`);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const settlementReady = claims.filter((c) => c.status === 'appeal_approved' || c.status === 'appeal_partially_approved');

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-slate-900">Payment Posting & Financial Reconciliation (ERA 835)</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Appeal approvals and payment settlement are tracked as separate events. Post ERA 835 payments, track before-and-after appeal recovery, reconcile adjustments, and close claims.
        </p>
      </div>

      {notice && <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {/* Approved Appeals Pending Settlement */}
      {settlementReady.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-2 text-xs">
          <div className="font-semibold text-amber-900">
            Approved Appeals Awaiting Payment Settlement ({settlementReady.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {settlementReady.map((c) => (
              <button
                key={String(c.id)}
                onClick={() => {
                  setSelectedClaimId(String(c.id));
                  setPaymentAmount(Number(c.denied_amount || c.remaining_balance || 0).toFixed(2));
                  setPaymentType('appeal_recovery');
                }}
                className="px-3 py-1.5 bg-white border border-amber-300 rounded font-mono text-amber-900 hover:bg-amber-100"
              >
                {String(c.claim_number)} · Recover {formatMoney(c.denied_amount || c.remaining_balance)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Post Payment Form */}
      <form onSubmit={handlePostPayment} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <DollarSign className="w-4 h-4 text-emerald-700" />
          Post Simulated ERA 835 Payment & Reconcile
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="md:col-span-2">
            <label className="block text-slate-600 mb-1">Select Claim</label>
            <select
              value={selectedClaimId}
              onChange={(e) => {
                setSelectedClaimId(e.target.value);
                const c = claims.find((x) => x.id === e.target.value);
                if (c) setPaymentAmount(Number(c.denied_amount || c.remaining_balance || 0).toFixed(2));
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded bg-white"
            >
              {claims.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.claim_number)} · {String(c.patient_name)} · Status: {String(c.status)} · Bal: {formatMoney(c.remaining_balance)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Payment Type</label>
            <select value={paymentType} onChange={(e) => setPaymentType(e.target.value as typeof paymentType)} className="w-full px-3 py-2 border border-slate-300 rounded bg-white">
              <option value="appeal_recovery">Appeal Recovery Settlement</option>
              <option value="corrected_claim_payment">Corrected Claim ERA</option>
              <option value="initial_era">Initial ERA 835 Payment</option>
              <option value="patient_payment">Patient Responsibility Payment</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Payment Amount ($)</label>
            <input type="number" step="0.01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} required className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={closeClaim} onChange={(e) => setCloseClaim(e.target.checked)} />
            Close claim upon reconciliation
          </label>
          <button
            type="submit"
            disabled={busy || !selectedClaimId}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {busy ? 'Posting...' : 'Post Payment & Generate ERA'}
          </button>
        </div>
      </form>

      {/* Reconciliation Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
          Financial Reconciliation Ledger ({reconciliations.length} records · {payments.length} payment transactions)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Claim #</th>
                <th className="py-2.5 px-4">Patient & Payer</th>
                <th className="py-2.5 px-4 text-right">Billed</th>
                <th className="py-2.5 px-4 text-right">Initial Paid</th>
                <th className="py-2.5 px-4 text-right">Appeal Recovery</th>
                <th className="py-2.5 px-4 text-right">Total Paid</th>
                <th className="py-2.5 px-4 text-right">Contractual Adj</th>
                <th className="py-2.5 px-4 text-right">Balance</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Reconciled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {reconciliations.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    No reconciled settlements posted yet. Select an approved appeal above and post its payment.
                  </td>
                </tr>
              ) : (
                reconciliations.map((r) => (
                  <tr key={String(r.id)} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                      <button onClick={() => onOpenClaim(String(r.claim_id))} className="inline-flex items-center gap-1 hover:text-teal-700">
                        {String(r.claim_number)} <ExternalLink className="w-3 h-3" />
                      </button>
                    </td>
                    <td className="py-2.5 px-4">
                      <div>{String(r.patient_name)}</div>
                      <div className="text-[11px] text-slate-500">{String(r.payer_name)}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.billed_amount)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.initial_payment)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-teal-700 font-semibold">+{formatMoney(r.additional_recovery)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">{formatMoney(r.total_paid)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{formatMoney(r.contractual_adjustment)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.remaining_balance)}</td>
                    <td className="py-2.5 px-4"><StatusBadge status={String(r.status)} /></td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{formatDateTime(r.reconciled_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Contractual Fee Schedule & Patient Responsibility (PR-1 / PR-2 / PR-3) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Contractual Fee Schedule &amp; Underpayment Audit</h3>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
              Payer Rate Tables
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Compares payer allowed/paid amounts against contracted fee schedules (Commercial 85% · Medicare 72%) to flag underpayment variances.
          </p>
          <div className="border border-slate-200 rounded-md overflow-hidden text-xs">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 px-3">Payer</th>
                  <th className="py-2 px-3 text-right">Contracted %</th>
                  <th className="py-2 px-3 text-right">Expected</th>
                  <th className="py-2 px-3 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="py-2 px-3 font-medium text-slate-800">Aetna Commercial</td>
                  <td className="py-2 px-3 text-right font-mono">85%</td>
                  <td className="py-2 px-3 text-right font-mono">{formatMoney(Number(paymentAmount || 0) * 0.85)}</td>
                  <td className="py-2 px-3 text-right font-mono text-emerald-700">$0.00 (In-Contract)</td>
                </tr>
                <tr>
                  <td className="py-2 px-3 font-medium text-slate-800">Humana Medicare</td>
                  <td className="py-2 px-3 text-right font-mono">72%</td>
                  <td className="py-2 px-3 text-right font-mono">{formatMoney(Number(paymentAmount || 0) * 0.72)}</td>
                  <td className="py-2 px-3 text-right font-mono text-amber-700">Audit Ready</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Patient Responsibility (PR-1 / PR-2 / PR-3) &amp; Collections</h3>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-teal-50 text-teal-700">
              Self-Pay &amp; Statements
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">PR-1 Deductible</label>
              <input
                type="number"
                step="0.01"
                value={pr1Deductible}
                onChange={(e) => setPr1Deductible(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">PR-2 Coinsurance</label>
              <input
                type="number"
                step="0.01"
                value={pr2Coinsurance}
                onChange={(e) => setPr2Coinsurance(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">PR-3 Copay</label>
              <input
                type="number"
                step="0.01"
                value={pr3Copay}
                onChange={(e) => setPr3Copay(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-slate-700">
              Total Patient Responsibility:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {formatMoney(Number(pr1Deductible || 0) + Number(pr2Coinsurance || 0) + Number(pr3Copay || 0))}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setStatementBanner(
                    `Patient Statement generated for ${formatMoney(Number(pr1Deductible || 0) + Number(pr2Coinsurance || 0) + Number(pr3Copay || 0))} (PR-1/PR-2/PR-3).`
                  )
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
              >
                Generate Statement
              </button>
              <button
                type="button"
                onClick={() => {
                  const total = Number(pr1Deductible || 0) + Number(pr2Coinsurance || 0) + Number(pr3Copay || 0);
                  setStatementBanner(`3-Month Payment Plan created: ${formatMoney(total / 3)}/mo.`);
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800"
              >
                Create Payment Plan
              </button>
            </div>
          </div>
          {statementBanner && (
            <div className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded px-3 py-2">
              {statementBanner}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
