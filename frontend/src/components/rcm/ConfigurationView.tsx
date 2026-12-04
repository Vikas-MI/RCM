'use client';

import React, { useState } from 'react';
import { Cpu, RefreshCw, Settings } from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface ConfigurationViewProps {
  payers: Array<Record<string, unknown>>;
  payerPolicies: Array<Record<string, unknown>>;
  providers: Array<Record<string, unknown>>;
  settings: Array<Record<string, unknown>>;
  geminiConfigured: boolean;
  onRefresh: () => Promise<void>;
}

export default function ConfigurationView({
  payers,
  payerPolicies,
  providers,
  settings,
  geminiConfigured,
  onRefresh,
}: ConfigurationViewProps) {
  const aiMode = String(settings.find((s) => s.key === 'ai_mode')?.value || 'deterministic');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [newPayer, setNewPayer] = useState({
    payer_code: 'HUMANA',
    name: 'Humana Gold Plus',
    plan_type: 'Medicare Advantage',
    timely_filing_days: 90,
    requires_auth_above: 700,
    electronic_payer_id: '61101',
  });

  const [newProvider, setNewProvider] = useState({
    name: 'Dr. David Kim, MD',
    npi: '1234567893',
    tax_id: '88-1029384',
    facility_name: 'Beacon Multispecialty Clinic',
    specialty: 'Internal Medicine',
    address: '500 Beacon St, Boston, MA 02215',
  });

  async function toggleAiMode(nextMode: 'deterministic' | 'gemini') {
    setBusy(true);
    try {
      await fetch('/api/rcm/entities', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_setting', key: 'ai_mode', value: nextMode }),
      });
      await onRefresh();
      setNotice(`AI Engine switched to ${nextMode === 'gemini' ? 'Server-Side Gemini LLM (with deterministic fallback)' : 'Deterministic Mock AI Engine'}.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePayer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/rcm/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: 'payer', data: newPayer }),
      });
      if (!res.ok) throw new Error('Failed to add payer');
      await onRefresh();
      setNotice(`Added mock payer ${newPayer.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateProvider(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/rcm/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: 'provider', data: newProvider }),
      });
      if (!res.ok) throw new Error('Failed to add provider');
      await onRefresh();
      setNotice(`Added synthetic provider ${newProvider.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDb() {
    setBusy(true);
    try {
      await fetch('/api/rcm/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_all' }),
      });
      await onRefresh();
      setNotice('Demo database reset to clean seeded baseline.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Mock Payer Rules, Providers & AI Engine Configuration</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Simulated environment configuration. No real clearinghouse, Availity, Epic, or payer credentials required.
          </p>
        </div>
        <button
          onClick={handleResetDb}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-md hover:bg-rose-100 shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Reset Entire Demo DB
        </button>
      </div>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg">{notice}</div>}

      {/* AI Engine Mode Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Cpu className="w-4 h-4 text-teal-700" />
            AI Service Abstraction Mode
          </div>
          <p className="text-xs text-slate-600">
            Deterministic Mock AI runs 100% locally with zero API keys. Server-side Gemini mode enriches denial reasoning and appeal drafting when a server GEMINI_API_KEY is attached.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-xs">
          <button
            onClick={() => toggleAiMode('deterministic')}
            disabled={busy}
            className={`px-3 py-2 rounded-md border font-medium ${
              aiMode === 'deterministic' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Deterministic Mock AI
          </button>
          <button
            onClick={() => toggleAiMode('gemini')}
            disabled={busy || !geminiConfigured}
            title={geminiConfigured ? 'Use server-side Gemini model' : 'Server GEMINI_API_KEY not detected'}
            className={`px-3 py-2 rounded-md border font-medium disabled:opacity-40 ${
              aiMode === 'gemini' ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Gemini LLM {geminiConfigured ? '(Available)' : '(Key Not Set)'}
          </button>
        </div>
      </div>

      {/* Payers & Add Payer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2">
            <Settings className="w-3.5 h-3.5" /> Configured Mock Payers ({payers.length})
          </div>
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="py-2 px-4">Payer Name</th>
                <th className="py-2 px-4">Plan Type</th>
                <th className="py-2 px-4">EDI ID</th>
                <th className="py-2 px-4 text-right">Timely Filing</th>
                <th className="py-2 px-4 text-right">Auth Threshold</th>
                <th className="py-2 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {payers.map((p) => (
                <tr key={String(p.id)}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{String(p.name)}</td>
                  <td className="py-2.5 px-4 text-slate-600">{String(p.plan_type)}</td>
                  <td className="py-2.5 px-4 font-mono">{String(p.electronic_payer_id)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{String(p.timely_filing_days)}d</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">${String(p.requires_auth_above)}</td>
                  <td className="py-2.5 px-4"><StatusBadge status={String(p.status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleCreatePayer} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <h3 className="font-semibold text-slate-900">Add Mock Payer</h3>
          <input value={newPayer.name} onChange={(e) => setNewPayer({ ...newPayer, name: e.target.value })} placeholder="Payer Name" required className="w-full px-3 py-2 border border-slate-300 rounded" />
          <div className="grid grid-cols-2 gap-2">
            <input value={newPayer.payer_code} onChange={(e) => setNewPayer({ ...newPayer, payer_code: e.target.value })} placeholder="Code" required className="px-3 py-2 border border-slate-300 rounded font-mono" />
            <input value={newPayer.electronic_payer_id} onChange={(e) => setNewPayer({ ...newPayer, electronic_payer_id: e.target.value })} placeholder="EDI ID" required className="px-3 py-2 border border-slate-300 rounded font-mono" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" value={newPayer.timely_filing_days} onChange={(e) => setNewPayer({ ...newPayer, timely_filing_days: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded font-mono" />
            <input type="number" value={newPayer.requires_auth_above} onChange={(e) => setNewPayer({ ...newPayer, requires_auth_above: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded font-mono" />
          </div>
          <button type="submit" disabled={busy} className="w-full py-2 bg-slate-900 text-white rounded font-medium hover:bg-slate-800">
            Save Mock Payer
          </button>
        </form>
      </div>

      {/* Providers & Synthetic Policies */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <h3 className="font-semibold text-slate-900">Synthetic Clinical Policies & Providers</h3>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded">
            {payerPolicies.map((pp) => (
              <div key={String(pp.id)} className="p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-900">{String(pp.policy_code)}</span>
                  <span className="text-slate-500">{String(pp.payer_name)} · CPT {String(pp.cpt_codes)}</span>
                </div>
                <div className="font-medium text-slate-800">{String(pp.title)}</div>
                <div className="text-slate-600">{String(pp.clinical_criteria)}</div>
              </div>
            ))}
          </div>
          <div className="pt-2">
            <div className="font-semibold text-slate-700 mb-2">Synthetic Providers ({providers.length})</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {providers.map((pr) => (
                <div key={String(pr.id)} className="p-2.5 bg-slate-50 border border-slate-200 rounded">
                  <div className="font-medium text-slate-900">{String(pr.name)}</div>
                  <div className="font-mono text-[11px] text-slate-500">NPI {String(pr.npi)} · Tax {String(pr.tax_id)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateProvider} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs h-fit">
          <h3 className="font-semibold text-slate-900">Add Synthetic Provider</h3>
          <input value={newProvider.name} onChange={(e) => setNewProvider({ ...newProvider, name: e.target.value })} placeholder="Provider Name" required className="w-full px-3 py-2 border border-slate-300 rounded" />
          <div className="grid grid-cols-2 gap-2">
            <input value={newProvider.npi} onChange={(e) => setNewProvider({ ...newProvider, npi: e.target.value })} placeholder="10-digit NPI" required className="px-3 py-2 border border-slate-300 rounded font-mono" />
            <input value={newProvider.tax_id} onChange={(e) => setNewProvider({ ...newProvider, tax_id: e.target.value })} placeholder="Tax ID" required className="px-3 py-2 border border-slate-300 rounded font-mono" />
          </div>
          <input value={newProvider.facility_name} onChange={(e) => setNewProvider({ ...newProvider, facility_name: e.target.value })} placeholder="Facility" required className="w-full px-3 py-2 border border-slate-300 rounded" />
          <input value={newProvider.specialty} onChange={(e) => setNewProvider({ ...newProvider, specialty: e.target.value })} placeholder="Specialty" required className="w-full px-3 py-2 border border-slate-300 rounded" />
          <button type="submit" disabled={busy} className="w-full py-2 bg-teal-700 text-white rounded font-medium hover:bg-teal-800">
            Add Provider
          </button>
        </form>
      </div>
    </div>
  );
}
