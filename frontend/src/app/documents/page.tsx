"use client";

import { useEffect, useState } from "react";
import { FileScan } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type DocType = { id: string; label: string; eli5: string };
type Doc = {
  id: string;
  filename: string;
  doc_type: string;
  ocr_provider: string;
  ocr_status: string;
  extracted_fields?: Record<string, unknown>;
  notes?: string;
  created_at?: string;
};

export default function DocumentsPage() {
  const [types, setTypes] = useState<DocType[]>([]);
  const [items, setItems] = useState<Doc[]>([]);
  const [docType, setDocType] = useState("insurance_card");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Doc | null>(null);

  async function load() {
    const [t, d] = await Promise.all([
      fetch(`${API_BASE}/documents/types`).then((r) => r.json()),
      fetch(`${API_BASE}/documents`).then((r) => r.json()),
    ]);
    setTypes(t.types ?? []);
    setItems(d.items ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function runExtract() {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/documents/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: `demo-${docType}.pdf`,
          doc_type: docType,
          use_azure: false,
        }),
      });
      const data = await res.json();
      setLast(data);
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell activeHref="/documents">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Document Intelligence
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Healthcare Documents (OCR &amp; FHIR)
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Clinical notes, insurance cards, and EOBs stored and extracted via Document Intelligence.
            </p>
          </div>
        </header>

        <ModuleGuide {...GUIDES.documents} />

        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3.5">
            <FileScan className="h-4 w-4 text-teal-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Extract Clinical Document Intelligence
            </h3>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="min-w-[240px] flex-1 max-w-sm text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Document Type
              </span>
              <select
                className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
              >
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => void runExtract()}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              <FileScan className="h-4 w-4" />
              <span>
                {busy ? "Extracting…" : "Extract with Azure Document Intelligence"}
              </span>
            </button>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {types.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200/70 bg-slate-50/60 px-3.5 py-2.5 text-xs text-slate-600"
              >
                <strong className="text-slate-900">{t.label}:</strong> {t.eli5}
              </div>
            ))}
          </div>
        </section>

        {last?.extracted_fields ? (
          <section className="rounded-2xl border border-teal-200 bg-teal-50/40 p-6 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900">
              Extracted Structured Fields
            </h3>
            <pre className="mt-3 overflow-auto rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs text-slate-800">
              {JSON.stringify(last.extracted_fields, null, 2)}
            </pre>
            {last.notes ? (
              <p className="mt-2.5 text-xs text-slate-600">{last.notes}</p>
            ) : null}
          </section>
        ) : null}

        <DataTable
          headers={["Document", "Type", "Provider", "Status", "Synced At"]}
          empty={!items.length}
        >
          {items.map((d) => (
            <tr key={d.id} className="transition-colors hover:bg-teal-50/30">
              <td className="px-5 py-3.5">
                <div className="font-semibold text-slate-900">{d.filename}</div>
                {d.ocr_provider === "FHIR_DOCUMENT_REFERENCE" ||
                d.ocr_provider === "HAPI_FHIR_DOCUMENT_REFERENCE" ? (
                  <span className="mt-1 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
                    FHIR DOCUMENT
                  </span>
                ) : null}
              </td>
              <td className="px-5 py-3.5 capitalize text-slate-700">
                {d.doc_type.replace(/_/g, " ")}
              </td>
              <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                {d.ocr_provider}
              </td>
              <td className="px-5 py-3.5">
                <span className="inline-flex rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-teal-700 ring-1 ring-inset ring-teal-600/20">
                  {d.ocr_status}
                </span>
              </td>
              <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums">
                {d.created_at ? new Date(d.created_at).toLocaleString() : "—"}
              </td>
            </tr>
          ))}
        </DataTable>
      </div>
    </AppShell>
  );
}
