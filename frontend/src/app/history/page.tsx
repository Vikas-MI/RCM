"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type HistoryRow = {
  id: string;
  patient_id: string;
  insurance_policy_id: string;
  eligibility_request_id: string;
  previous_status?: string;
  current_status: string;
  action: string;
  created_at: string;
};

type EligibilityRow = {
  id: string;
  patient_id: string;
  member_id: string;
  request_status: string;
  scenario: string;
  service_date: string;
  requested_at: string;
};

export default function HistoryPage() {
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [requests, setRequests] = useState<EligibilityRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const [h, e] = await Promise.all([
          fetch(`${API_BASE}/eligibility-history`).then((r) => r.json()),
          fetch(`${API_BASE}/eligibility`).then((r) => r.json()),
        ]);
        setHistory(h ?? []);
        setRequests(e.items ?? []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <AppShell activeHref="/history">
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            Compliance &amp; Audit Trail
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Eligibility Verification History
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Immutable PostgreSQL audit log of coverage inquiries, FHIR responses, and status transitions.
          </p>
        </header>

        <ModuleGuide {...GUIDES.history} />

        {loading ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading verification history…
          </div>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                Status Change Audit Log ({history.length})
              </h3>
              <DataTable
                headers={[
                  "Timestamp",
                  "Action",
                  "Previous",
                  "Current Status",
                  "Patient",
                ]}
                empty={!history.length}
              >
                {history.map((h) => (
                  <tr key={h.id} className="transition-colors hover:bg-teal-50/30">
                    <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                      {new Date(h.created_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs font-medium text-slate-800">
                      {h.action}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {h.previous_status ?? "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                          h.current_status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                            : "bg-slate-100 text-slate-700 ring-slate-600/15"
                        }`}
                      >
                        {h.current_status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/patients/${h.patient_id}`}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-50"
                      >
                        <span>Chart</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </section>

            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                All Eligibility Requests ({requests.length})
              </h3>
              <DataTable
                headers={[
                  "Requested At",
                  "Status",
                  "Scenario / Source",
                  "Member ID",
                  "Service Date",
                ]}
                empty={!requests.length}
              >
                {requests.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-teal-50/30">
                    <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                      {new Date(r.requested_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                          r.request_status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                            : "bg-slate-100 text-slate-700 ring-slate-600/15"
                        }`}
                      >
                        {r.request_status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                      {r.scenario}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                      {r.member_id}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                      {r.service_date}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
