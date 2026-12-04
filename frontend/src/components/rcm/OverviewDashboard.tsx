'use client';

import React from 'react';
import { DashboardMetrics } from '@/lib/rcm/types';
import { formatMoney } from './StatusBadge';
import { ArrowRight, Play, PlusCircle, ShieldCheck } from 'lucide-react';

interface OverviewDashboardProps {
  metrics: DashboardMetrics;
  onNavigate: (tab: string) => void;
}

export default function OverviewDashboard({ metrics, onNavigate }: OverviewDashboardProps) {
  const kpiCards = [
    { label: 'Total Claims', value: metrics.totalClaims, sub: `${metrics.draftClaims} draft · ${metrics.submittedClaims} in flight` },
    { label: 'Accepted / Paid', value: metrics.paidClaims + metrics.acceptedClaims, sub: `${metrics.paidClaims} paid/closed · ${metrics.partiallyPaidClaims} partial` },
    { label: 'Denied / Rejected', value: metrics.deniedClaims + metrics.rejectedClaims, sub: `${metrics.deniedClaims} denied · ${metrics.rejectedClaims} rejected` },
    { label: 'Awaiting Human Review', value: metrics.awaitingHumanApproval, sub: `${metrics.appealsDrafted} appeals · ${metrics.correctedClaims} corrected`, action: 'review' },
    { label: 'Appeals Outcomes', value: `${metrics.appealsApproved}/${metrics.appealsSubmitted}`, sub: `${metrics.appealsRejected} rejected · ${metrics.technicalFailures} tech failures`, action: 'appeals' },
    { label: 'Total Billed', value: formatMoney(metrics.totalBilledAmount), sub: `Denied: ${formatMoney(metrics.totalDeniedAmount)}`, isMoney: true },
    { label: 'Potential Recovery', value: formatMoney(metrics.potentialRecovery), sub: 'AI-identified recoverable revenue', isMoney: true, accent: 'text-teal-700' },
    { label: 'Actual Recovered', value: formatMoney(metrics.actualRecoveredAmount), sub: 'Posted post-appeal/correction', isMoney: true, accent: 'text-emerald-700' },
  ];

  const maxLifecycle = Math.max(1, ...metrics.lifecycleDistribution.map((d) => d.count));
  const maxDenialAmt = Math.max(1, ...metrics.denialCategories.map((d) => d.amount));
  const maxFinancial = Math.max(
    1,
    metrics.financialRecovery.billed,
    metrics.financialRecovery.initialPaid + metrics.financialRecovery.recovered + metrics.financialRecovery.denied
  );

  const appealTotal = Math.max(
    1,
    metrics.appealOutcomes.approved +
      metrics.appealOutcomes.partiallyApproved +
      metrics.appealOutcomes.rejected +
      metrics.appealOutcomes.pending
  );

  return (
    <div className="space-y-6">
      {/* Executive Header Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Revenue Cycle Operations Overview</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Live database metrics across intake, claim scrubbing, clearinghouse transmission, AI denial triage, human verification, and ERA 835 reconciliation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => onNavigate('scenarios')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 text-teal-700" />
            Run 15 Demo Scenarios
          </button>
          <button
            onClick={() => onNavigate('review')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            Human Review Queue ({metrics.awaitingHumanApproval})
          </button>
          <button
            onClick={() => onNavigate('create')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            New Claim Workflow
          </button>
        </div>
      </div>

      {/* Primary KPI Grid (8 crisp single-elevation tiles) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((k) => (
          <div
            key={k.label}
            onClick={k.action ? () => onNavigate(k.action!) : undefined}
            className={`bg-white border border-slate-200 rounded-lg p-4 ${k.action ? 'cursor-pointer hover:border-teal-400 transition-colors' : ''}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{k.label}</span>
              {k.action && <ArrowRight className="w-3.5 h-3.5 text-slate-400" />}
            </div>
            <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${k.accent || 'text-slate-900'}`}>
              {k.value}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums truncate">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Status Breakdown Strip (Exact granular counts requested) */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="text-xs font-semibold text-slate-700 mb-3">Granular Pipeline Inventory</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
          {[
            ['Draft / Scrub', metrics.draftClaims],
            ['Submitted / Pending', metrics.submittedClaims],
            ['Accepted', metrics.acceptedClaims],
            ['Rejected', metrics.rejectedClaims],
            ['Paid / Closed', metrics.paidClaims],
            ['Partially Paid', metrics.partiallyPaidClaims],
            ['Denied / ADR', metrics.deniedClaims],
            ['Corrected Claims', metrics.correctedClaims],
            ['Appeals Drafted', metrics.appealsDrafted],
            ['Awaiting Approval', metrics.awaitingHumanApproval],
            ['Appeals Submitted', metrics.appealsSubmitted],
            ['Appeals Approved', metrics.appealsApproved],
            ['Appeals Rejected', metrics.appealsRejected],
            ['Technical Failures', metrics.technicalFailures],
          ].map(([name, val]) => (
            <div key={String(name)} className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200/70 rounded">
              <span className="text-slate-600 truncate pr-2">{name}</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">{val}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Charts Row 1: Lifecycle Distribution + Denial Categories + Financial Recovery */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart 1: Claim Lifecycle Distribution */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Claim Lifecycle Distribution</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Active claims by current state and billed volume</p>
          <div className="space-y-2.5">
            {metrics.lifecycleDistribution.length === 0 ? (
              <p className="text-xs text-slate-400">No claims recorded.</p>
            ) : (
              metrics.lifecycleDistribution.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize text-slate-700 font-medium">{item.label.replace(/_/g, ' ')}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {item.count} · {formatMoney(item.amount)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded overflow-hidden">
                    <div
                      className="h-full bg-teal-600 rounded"
                      style={{ width: `${Math.max(6, (item.count / maxLifecycle) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Chart 2: Denial Categories */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Denial Categories by Dollar Impact</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Root-cause breakdown across detected denials</p>
          <div className="space-y-2.5">
            {metrics.denialCategories.length === 0 ? (
              <p className="text-xs text-slate-400">No denials detected yet.</p>
            ) : (
              metrics.denialCategories.map((d) => (
                <div key={d.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize text-slate-700 font-medium">{d.category.replace(/_/g, ' ')}</span>
                    <span className="font-mono tabular-nums text-rose-700">
                      {d.count} · {formatMoney(d.amount)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded overflow-hidden">
                    <div
                      className="h-full bg-rose-600 rounded"
                      style={{ width: `${Math.max(8, (d.amount / maxDenialAmt) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Chart 3: Financial Recovery Breakdown */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Financial Recovery Ledger</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Billed vs initial paid, denied, and recovered revenue</p>
          <div className="space-y-3">
            {[
              { label: 'Total Billed', amt: metrics.financialRecovery.billed, color: 'bg-slate-700' },
              { label: 'Initial Payer Payment', amt: metrics.financialRecovery.initialPaid, color: 'bg-teal-600' },
              { label: 'Denied At Risk', amt: metrics.financialRecovery.denied, color: 'bg-rose-600' },
              { label: 'Appeal / Correction Recovered', amt: metrics.financialRecovery.recovered, color: 'bg-emerald-600' },
              { label: 'Patient Responsibility', amt: metrics.financialRecovery.patientResp, color: 'bg-amber-500' },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 font-medium">{row.label}</span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">{formatMoney(row.amt)}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded overflow-hidden">
                  <div
                    className={`h-full rounded ${row.color}`}
                    style={{ width: `${row.amt > 0 ? Math.max(4, (row.amt / maxFinancial) * 100) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts Row 2: Payer Denial Trends + Appeal Success & Corrected Claims + Technical Failures */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart 4: Payer-Wise Denial Trends */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Payer-Wise Denial Trends</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Claim volume and adverse rate by simulated payer</p>
          <div className="space-y-2.5">
            {metrics.payerDenialTrends.map((p) => (
              <div key={p.payer} className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-slate-100 last:border-b-0">
                <span className="font-mono font-semibold text-slate-800 w-20 shrink-0">{p.payer}</span>
                <div className="flex-1 h-2 bg-slate-100 rounded overflow-hidden flex">
                  <div
                    className="bg-emerald-600 h-full"
                    style={{ width: `${p.total > 0 ? (p.paid / p.total) * 100 : 0}%` }}
                  />
                  <div
                    className="bg-rose-500 h-full"
                    style={{ width: `${p.total > 0 ? (p.denied / p.total) * 100 : 0}%` }}
                  />
                </div>
                <span className="font-mono tabular-nums text-slate-600 w-24 text-right shrink-0">
                  {p.total} clm · {p.denialRate}%
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 5 & 6: Appeal Success Rate & Corrected Claim Performance */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Appeal Outcomes</h3>
            <p className="text-xs text-slate-500 mt-0.5 mb-3">Decision split across drafted & submitted appeals</p>
            <div className="h-3 bg-slate-100 rounded overflow-hidden flex">
              <div className="bg-emerald-600" style={{ width: `${(metrics.appealOutcomes.approved / appealTotal) * 100}%` }} title="Approved" />
              <div className="bg-teal-500" style={{ width: `${(metrics.appealOutcomes.partiallyApproved / appealTotal) * 100}%` }} title="Partially Approved" />
              <div className="bg-amber-400" style={{ width: `${(metrics.appealOutcomes.pending / appealTotal) * 100}%` }} title="In Review / Pending" />
              <div className="bg-rose-600" style={{ width: `${(metrics.appealOutcomes.rejected / appealTotal) * 100}%` }} title="Rejected" />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3 text-xs font-mono tabular-nums">
              <div className="text-emerald-700">Approved: {metrics.appealOutcomes.approved}</div>
              <div className="text-teal-700">Partial: {metrics.appealOutcomes.partiallyApproved}</div>
              <div className="text-amber-700">Pending/Draft: {metrics.appealOutcomes.pending}</div>
              <div className="text-rose-700">Rejected: {metrics.appealOutcomes.rejected}</div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Corrected Claim Performance</h3>
            <div className="grid grid-cols-4 gap-2 mt-2 text-xs">
              <div className="bg-slate-50 p-2 rounded border border-slate-200/70 text-center">
                <div className="text-slate-500">Total</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">{metrics.correctedClaimStats.total}</div>
              </div>
              <div className="bg-slate-50 p-2 rounded border border-slate-200/70 text-center">
                <div className="text-slate-500">Accepted</div>
                <div className="font-mono font-semibold text-emerald-700 mt-0.5">{metrics.correctedClaimStats.accepted}</div>
              </div>
              <div className="bg-slate-50 p-2 rounded border border-slate-200/70 text-center">
                <div className="text-slate-500">Paid</div>
                <div className="font-mono font-semibold text-teal-700 mt-0.5">{metrics.correctedClaimStats.paid}</div>
              </div>
              <div className="bg-slate-50 p-2 rounded border border-slate-200/70 text-center">
                <div className="text-slate-500">Review</div>
                <div className="font-mono font-semibold text-amber-700 mt-0.5">{metrics.correctedClaimStats.pending}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Chart 7: Technical & Business Failure Analysis */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Submission Failure Analysis</h3>
              <p className="text-xs text-slate-500 mt-0.5">Technical vs business failure classification</p>
            </div>
            <button
              onClick={() => onNavigate('submissions')}
              className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap shrink-0"
            >
              View Queue
            </button>
          </div>
          <div className="mt-4 space-y-2.5">
            {metrics.failureAnalysis.length === 0 ? (
              <div className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded border border-dashed border-slate-200">
                Zero transmission failures logged. Run Scenario 11 or 12 to test retry and attachment failure workflows.
              </div>
            ) : (
              metrics.failureAnalysis.map((f) => (
                <div key={f.type} className="flex items-center justify-between text-xs py-2 px-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="font-mono text-slate-800">{f.type}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {f.count} failure(s) · {f.retried} retried
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
