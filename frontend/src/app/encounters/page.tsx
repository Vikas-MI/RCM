"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type Encounter = {
  id: string;
  patient_id: string;
  external_ehr_encounter_id?: string;
  encounter_type?: string;
  encounter_status?: string;
  encounter_class?: string;
  start_date?: string;
  reason?: string;
};

export default function EncountersPage() {
  const [items, setItems] = useState<Encounter[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/encounters`, { cache: "no-store" });
        const data = await res.json();
        setItems(data.items ?? []);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <AppShell activeHref="/encounters">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Clinical Visits
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Encounters
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Outpatient, emergency, and consultation episodes synced from HL7 FHIR.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {items.length} encounter{items.length === 1 ? "" : "s"}
          </span>
        </header>

        <ModuleGuide {...GUIDES.encounters} />

        {loading ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading encounters…
          </div>
        ) : (
          <DataTable
            headers={[
              "Visit Type",
              "Status",
              "Class",
              "Start Date",
              "Reason",
              "FHIR / EHR ID",
              "Patient",
            ]}
            empty={!items.length}
          >
            {items.map((e) => (
              <tr key={e.id} className="transition-colors hover:bg-teal-50/30">
                <td className="px-5 py-3.5 font-semibold text-slate-900">
                  {e.encounter_type ?? "—"}
                </td>
                <td className="px-5 py-3.5">
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                    {e.encounter_status ?? "—"}
                  </span>
                </td>
                <td className="px-5 py-3.5">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                    {e.encounter_class ?? "—"}
                  </span>
                </td>
                <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                  {e.start_date
                    ? new Date(e.start_date).toLocaleString()
                    : "—"}
                </td>
                <td className="px-5 py-3.5 text-slate-600">{e.reason ?? "—"}</td>
                <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                  {e.external_ehr_encounter_id ?? "—"}
                </td>
                <td className="px-5 py-3.5">
                  <Link
                    href={`/patients/${e.patient_id}`}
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
