'use client';

import React, { useState } from 'react';
import { ExternalLink, PlusCircle, Search } from 'lucide-react';
import { StatusBadge, formatMoney } from './StatusBadge';

interface ClaimRow {
  id: string;
  claim_number: string;
  patient_name: string;
  patient_code: string;
  payer_name: string;
  payer_id: string;
  provider_name: string;
  member_id: string;
  claim_format: string;
  frequency_code: string;
  date_of_service: string;
  total_billed_amount: number;
  paid_amount: number;
  denied_amount: number;
  recovered_amount: number;
  remaining_balance: number;
  status: string;
}

interface ClaimsLedgerProps {
  claims: ClaimRow[];
  payers: Array<{ id: string; name: string }>;
  onOpenClaim: (claimId: string) => void;
  onCreateNew: () => void;
}

export default function ClaimsLedger({ claims, payers, onOpenClaim, onCreateNew }: ClaimsLedgerProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [payerFilter, setPayerFilter] = useState('all');

  const filtered = claims.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (payerFilter !== 'all' && c.payer_id !== payerFilter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        c.claim_number.toLowerCase().includes(q) ||
        c.patient_name.toLowerCase().includes(q) ||
        c.payer_name.toLowerCase().includes(q) ||
        c.member_id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const statuses = ['all', 'draft', 'scrubbed_pass', 'scrubbed_fail', 'accepted', 'rejected', 'paid', 'partially_paid', 'denied', 'awaiting_human_approval', 'approved_for_resubmission', 'appeal_approved', 'appeal_rejected', 'technical_failure', 'reconciled', 'closed'];

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search claim #, patient, member ID, payer..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            {statuses.map((st) => (
              <option key={st} value={st}>
                {st === 'all' ? 'All Lifecycle Statuses' : st.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            value={payerFilter}
            onChange={(e) => setPayerFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="all">All Payers</option>
            {payers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={onCreateNew}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          Create Claim
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Claim #</th>
                <th className="py-3 px-4">Patient</th>
                <th className="py-3 px-4">Payer & Member ID</th>
                <th className="py-3 px-4">DOS</th>
                <th className="py-3 px-4 text-right">Billed</th>
                <th className="py-3 px-4 text-right">Paid / Recov.</th>
                <th className="py-3 px-4 text-right">Denied</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No claims match your filters. Create a new claim or run a Demo Scenario.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenClaim(c.id)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      <div>{c.claim_number}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.claim_format} · Freq {c.frequency_code}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{c.patient_name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{c.patient_code}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{c.payer_name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{c.member_id}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">{c.date_of_service}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatMoney(c.total_billed_amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatMoney(c.paid_amount)}
                      {Number(c.recovered_amount) > 0 && (
                        <div className="text-[11px] text-teal-700">+{formatMoney(c.recovered_amount)} recov</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">
                      {formatMoney(c.denied_amount)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenClaim(c.id);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded border border-teal-200 whitespace-nowrap shrink-0"
                      >
                        Open
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
