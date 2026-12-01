"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type Policy = {
  id: string;
  patient_id: string;
  payer_id: string;
  payer_name?: string;
  member_id: string;
  group_number?: string;
  policy_number?: string;
  coverage_status: string;
  coverage_start_date?: string;
  coverage_end_date?: string;
  is_primary: boolean;
  is_active: boolean;
};

export default function InsurancePage() {
  const [items, setItems] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/insurance`, { cache: "no-store" });
        const data = await res.json();
        setItems(data.items ?? []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <AppShell activeHref="/insurance">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Subscriber Coverage
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Insurance Policies
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Active HL7 FHIR Coverage cards and subscriber member identifiers stored in PostgreSQL.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {items.length} polic{items.length === 1 ? "y" : "ies"}
          </span>
        </header>

        <ModuleGuide {...GUIDES.insurance} />

        {loading ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading insurance policies…
          </div>
        ) : (
          <DataTable
            headers={[
              "Payer",
              "Member ID",
              "Status",
              "Coverage Period",
              "Primary",
              "Patient",
            ]}
            empty={!items.length}
          >
            {items.map((p) => (
              <tr key={p.id} className="transition-colors hover:bg-teal-50/30">
                <td className="px-5 py-3.5 font-semibold text-slate-900">
                  {p.payer_name ?? p.payer_id.slice(0, 8)}
                </td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                  {p.member_id}
                </td>
                <td className="px-5 py-3.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ring-1 ring-inset ${
                      p.coverage_status.toLowerCase() === "active"
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                        : "bg-slate-100 text-slate-700 ring-slate-600/15"
                    }`}
                  >
                    {p.coverage_status}
                  </span>
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                  {p.coverage_start_date ?? "?"} → {p.coverage_end_date ?? "Open"}
                </td>
                <td className="px-5 py-3.5">
                  <span
                    className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${
                      p.is_primary
                        ? "bg-teal-50 text-teal-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {p.is_primary ? "Primary" : "Secondary"}
                  </span>
                </td>
                <td className="px-5 py-3.5">
                  <Link
                    href={`/patients/${p.patient_id}`}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-50"
                  >
                    <span>Chart</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </div>
    </AppShell>
  );
}
