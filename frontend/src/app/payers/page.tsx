"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type Payer = {
  id: string;
  payer_name: string;
  payer_code: string;
  description?: string;
  is_active: boolean;
};

type Mapping = {
  id: string;
  internal_payer_id: string;
  external_payer_identifier: string;
  mapping_source: string;
};

type AvailityPayer = {
  availity_payer_id: string;
  payer_name: string;
  internal_payer_code: string;
};

export default function PayersPage() {
  const [items, setItems] = useState<Payer[]>([]);
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [availity, setAvaility] = useState<AvailityPayer[]>([]);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [p, m, a] = await Promise.all([
        fetch(`${API_BASE}/payers`).then((r) => r.json()),
        fetch(`${API_BASE}/payer-mappings`).then((r) => r.json()),
        fetch(`${API_BASE}/availity/payers`).then((r) => r.json()),
      ]);
      setItems(p.items ?? []);
      setMappings(m ?? []);
      setAvaility(a.payers ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function syncAvailityMaps() {
    setMsg("Writing Availity Clearinghouse payer IDs into PostgreSQL…");
    const res = await fetch(`${API_BASE}/availity/payers/sync-mappings`, {
      method: "POST",
    });
    const data = await res.json();
    setMsg(`Availity Payer Mappings Synced: ${data.created ?? 0} created, ${data.existing ?? 0} active.`);
    await load();
  }

  const availityMaps = mappings.filter((m) => m.mapping_source === "AVAILITY" || m.mapping_source === "MOCK_AVAILITY");

  return (
    <AppShell activeHref="/payers">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Clearinghouse Routing
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Payers &amp; Clearinghouse ID Mapping
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Internal healthcare payers in PostgreSQL mapped to Availity EDI clearinghouse payer identifiers.
            </p>
          </div>
          <button
            onClick={() => void syncAvailityMaps()}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-teal-700 active:scale-[0.99]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Sync Availity Mappings</span>
          </button>
        </header>

        <ModuleGuide {...GUIDES.payers} />

        {msg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-800">
            {msg}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading payer directory…
          </div>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                Internal Healthcare Payers ({items.length})
              </h3>
              <DataTable
                headers={["Payer Name", "Internal Code", "Description", "Status"]}
                empty={!items.length}
              >
                {items.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-teal-50/30">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      {p.payer_name}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                      {p.payer_code}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {p.description ?? "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                          p.is_active
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                            : "bg-slate-100 text-slate-600 ring-slate-600/15"
                        }`}
                      >
                        {p.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section>
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  Availity Payer Directory
                </h3>
                <DataTable
                  headers={["Availity Payer ID", "Name", "Internal Code"]}
                  empty={!availity.length}
                >
                  {availity.map((a) => (
                    <tr key={a.availity_payer_id} className="transition-colors hover:bg-teal-50/30">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-teal-700">
                        {a.availity_payer_id}
                      </td>
                      <td className="px-5 py-3.5 text-slate-800">{a.payer_name}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                        {a.internal_payer_code}
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </section>

              <section>
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  PostgreSQL Clearinghouse Mappings
                </h3>
                <DataTable
                  headers={["Availity / External ID", "Source", "Internal Payer"]}
                  empty={!availityMaps.length}
                >
                  {availityMaps.map((m) => (
                    <tr key={m.id} className="transition-colors hover:bg-teal-50/30">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900">
                        {m.external_payer_identifier}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                          {m.mapping_source.replace("MOCK_", "")}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                        {m.internal_payer_id.slice(0, 8)}…
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </section>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
