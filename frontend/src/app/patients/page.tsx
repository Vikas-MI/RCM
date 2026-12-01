"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Globe, RefreshCw, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type Patient = {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth?: string;
  gender?: string;
  phone?: string;
  city?: string;
  source: string;
  external_ehr_patient_id?: string;
};

export default function PatientsPage() {
  const [items, setItems] = useState<Patient[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [epicStatus, setEpicStatus] = useState<{
    configured: boolean;
    live: boolean;
    has_smart_session?: boolean;
  } | null>(null);

  async function load(search = q) {
    setLoading(true);
    try {
      const [res, eRes] = await Promise.all([
        fetch(`${API_BASE}/patients?q=${encodeURIComponent(search)}`, {
          cache: "no-store",
        }),
        fetch(`${API_BASE}/ehr/epic/status`, { cache: "no-store" }).catch(() => null),
      ]);
      const data = await res.json();
      setItems(data.items ?? []);
      if (eRes && eRes.ok) {
        setEpicStatus(await eRes.json());
      }
    } catch {
      setMsg("Could not reach API. Is the backend running on :8080?");
    } finally {
      setLoading(false);
    }
  }

  async function syncEpic() {
    setMsg("Syncing LIVE Epic on FHIR (fhir.epic.com R4) → PostgreSQL (patients, encounters, insurance)…");
    try {
      const res = await fetch(
        `${API_BASE}/ehr/epic/sync/all?mock_only=false`,
        { method: "POST" },
      );
      const data = await res.json();
      if (!res.ok) {
        setMsg(`Sync failed (${res.status}): ${data.detail ?? JSON.stringify(data)}`);
        return;
      }
      setMsg(
        `Live Epic FHIR Sync Complete: ${data.patients?.created ?? 0} created, ${data.patients?.updated ?? 0} updated in PostgreSQL.`,
      );
      await load();
    } catch (e) {
      setMsg("Sync failed: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function connectEpicSmart() {
    try {
      const res = await fetch(`${API_BASE}/ehr/epic/oauth/authorize`);
      const data = await res.json();
      if (data.authorize_url) {
        window.location.href = data.authorize_url;
      } else {
        setMsg(data.detail || "Unable to initiate Epic SMART launch.");
      }
    } catch (e) {
      setMsg("Epic OAuth error: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell activeHref="/patients">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              EHR Directory
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Patients
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              EHR patient roster synchronized live from Epic on FHIR (US Core R4) into PostgreSQL.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {epicStatus?.live ? "Live Epic FHIR R4" : "Epic FHIR R4"}
            </span>
            {epicStatus?.configured && !epicStatus?.live ? (
              <button
                onClick={() => void connectEpicSmart()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-indigo-700 active:scale-[0.99]"
              >
                <span>Connect Epic (SMART Login)</span>
              </button>
            ) : (
              <button
                onClick={() => void syncEpic()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-teal-700 active:scale-[0.99]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Sync Live Epic FHIR Patients</span>
              </button>
            )}
          </div>
        </header>

        <div className="flex items-center gap-2.5 rounded-xl border border-teal-200/80 bg-teal-50/60 px-4 py-2.5 text-xs font-medium text-teal-900">
          <Globe className="h-4 w-4 shrink-0 text-teal-600" />
          <span>
            <strong>Live Epic on FHIR Integration Active:</strong> Connects directly via RS384 OAuth2 JWT to{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-teal-800 ring-1 ring-teal-200">
              https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4
            </code>
          </span>
        </div>

        <ModuleGuide {...GUIDES.patients} />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full max-w-md items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void load();
                }}
                placeholder="Search by patient name or EHR ID…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <button
              onClick={() => void load()}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              Search
            </button>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {items.length} patient{items.length === 1 ? "" : "s"} shown
          </span>
        </div>

        {msg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-800">
            {msg}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading patients…
          </div>
        ) : (
          <DataTable
            headers={["Patient", "DOB", "Gender", "Phone", "City", "Source", ""]}
            empty={!items.length}
          >
            {items.map((p) => (
              <tr
                key={p.id}
                className="transition-colors hover:bg-teal-50/30"
              >
                <td className="px-5 py-3.5">
                  <div className="font-semibold text-slate-900">
                    {p.first_name} {p.last_name}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {p.external_ehr_patient_id}
                  </div>
                </td>
                <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                  {p.date_of_birth ?? "—"}
                </td>
                <td className="px-5 py-3.5 capitalize text-slate-600">
                  {p.gender ?? "—"}
                </td>
                <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                  {p.phone ?? "—"}
                </td>
                <td className="px-5 py-3.5 text-slate-600">{p.city ?? "—"}</td>
                <td className="px-5 py-3.5">
                  <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
                    {p.source}
                  </span>
                </td>
                <td className="px-5 py-3.5 text-right">
                  <Link
                    href={`/patients/${p.id}`}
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
