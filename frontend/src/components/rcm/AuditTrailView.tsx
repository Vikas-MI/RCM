'use client';

import React, { useEffect, useState } from 'react';
import { Cpu, History, Search } from 'lucide-react';
import { formatDateTime } from './StatusBadge';

interface AuditTrailViewProps {
  onOpenClaim: (claimId: string) => void;
}

export default function AuditTrailView({ onOpenClaim }: AuditTrailViewProps) {
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [aiLogs, setAiLogs] = useState<Array<Record<string, unknown>>>([]);
  const [tab, setTab] = useState<'audit' | 'ai'>('audit');
  const [query, setQuery] = useState('');

  useEffect(() => {
    fetch('/api/rcm/audit')
      .then((r) => r.json())
      .then((d) => {
        setAuditLogs(d.auditLogs || []);
        setAiLogs(d.aiLogs || []);
      });
  }, []);

  const q = query.trim().toLowerCase();
  const filteredAudit = auditLogs.filter(
    (a) =>
      !q ||
      String(a.action).toLowerCase().includes(q) ||
      String(a.actor).toLowerCase().includes(q) ||
      String(a.claim_number || '').toLowerCase().includes(q) ||
      String(a.entity_type).toLowerCase().includes(q)
  );
  const filteredAi = aiLogs.filter(
    (l) =>
      !q ||
      String(l.operation).toLowerCase().includes(q) ||
      String(l.output_summary).toLowerCase().includes(q) ||
      String(l.claim_number || '').toLowerCase().includes(q)
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Immutable Audit Trail & AI Processing Logs</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Full traceability of every database transaction, human approval, payer transmission, and AI decision with evidence references.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
              tab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Audit Logs ({auditLogs.length})
          </button>
          <button
            onClick={() => setTab('ai')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
              tab === 'ai' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" /> AI Logs ({aiLogs.length})
          </button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by claim #, actor, action, or operation..."
          className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
        />
      </div>

      {tab === 'audit' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Claim #</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Entity</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredAudit.map((a) => (
                <tr key={String(a.id)} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                  <td className="py-2.5 px-4 font-mono font-medium text-teal-700">
                    {a.claim_id ? (
                      <button onClick={() => onOpenClaim(String(a.claim_id))} className="hover:underline">
                        {String(a.claim_number || a.claim_id)}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-900">{String(a.action)}</td>
                  <td className="py-2.5 px-4 text-slate-600">{String(a.entity_type)}</td>
                  <td className="py-2.5 px-4 text-slate-800">{String(a.actor)}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 truncate max-w-xs">{String(a.details_json)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Claim #</th>
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4">Mode / Model</th>
                <th className="py-2.5 px-4">Output Summary</th>
                <th className="py-2.5 px-4 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredAi.map((l) => (
                <tr key={String(l.id)} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                  <td className="py-2.5 px-4 font-mono text-teal-700">
                    {l.claim_id ? (
                      <button onClick={() => onOpenClaim(String(l.claim_id))} className="hover:underline">
                        {String(l.claim_number || l.claim_id)}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-900">{String(l.operation)}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600">{String(l.ai_mode)} · {String(l.model_name)}</td>
                  <td className="py-2.5 px-4 text-slate-700">{String(l.output_summary)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">{String(l.latency_ms)}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
