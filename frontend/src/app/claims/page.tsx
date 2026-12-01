"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, Send, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { DataTable } from "@/components/ui/DataTable";
import { API_BASE } from "@/services/api";

type PatientOption = {
  id: string;
  first_name: string;
  last_name: string;
  external_ehr_patient_id?: string;
};

type Denial = {
  id: string;
  denial_code: string;
  denial_reason: string;
  category: string;
  is_appealable: boolean;
};
type Appeal = {
  id: string;
  appeal_status: string;
  appeal_letter?: string;
  policy_citations?: unknown[];
};
type Claim = {
  id: string;
  claim_number: string;
  claim_status: string;
  source?: string;
  service_date?: string;
  cpt_codes?: string[];
  billed_amount?: string;
  paid_amount?: string;
  notes?: string;
  denials: Denial[];
  appeals: Appeal[];
};

function ClaimsContent() {
  const searchParams = useSearchParams();
  const qPatientId = searchParams.get("patient_id") ?? "";
  const qEncounterId = searchParams.get("encounter_id") ?? "";

  const [items, setItems] = useState<Claim[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [patientId, setPatientId] = useState(qPatientId);
  const [encounterId, setEncounterId] = useState(qEncounterId);
  const [serviceDate, setServiceDate] = useState("2026-12-01");
  const [cptInput, setCptInput] = useState("72148");
  const [icdInput, setIcdInput] = useState("M54.5");
  const [billedAmount, setBilledAmount] = useState("450.00");
  const [statusBanner, setStatusBanner] = useState("");
  const [letter, setLetter] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [cRes, pRes] = await Promise.all([
      fetch(`${API_BASE}/claims`, { cache: "no-store" }),
      fetch(`${API_BASE}/patients?limit=20`, { cache: "no-store" }),
    ]);
    const cData = await cRes.json();
    const pData = await pRes.json();
    setItems(cData.items ?? []);
    const pList: PatientOption[] = pData.items ?? [];
    setPatients(pList);
    if (!patientId && pList.length > 0) {
      setPatientId(qPatientId || pList[0].id);
    }
  }

  useEffect(() => {
    if (qPatientId) setPatientId(qPatientId);
    if (qEncounterId) setEncounterId(qEncounterId);
  }, [qPatientId, qEncounterId]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submitClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!patientId) return;
    setBusy(true);
    setStatusBanner("");
    try {
      const res = await fetch(`${API_BASE}/claims/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: patientId,
          encounter_id: encounterId || null,
          service_date: serviceDate,
          cpt_codes: cptInput.split(",").map((s) => s.trim()).filter(Boolean),
          diagnosis_codes: icdInput.split(",").map((s) => s.trim()).filter(Boolean),
          billed_amount: billedAmount,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setStatusBanner(`Submitted 837P claim ${data.claim_number} to clearinghouse.`);
        await load();
      } else {
        setStatusBanner(`Submit error: ${data.detail ?? JSON.stringify(data)}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function trackStatus(claimId: string) {
    setBusy(true);
    setStatusBanner("");
    try {
      const res = await fetch(`${API_BASE}/claims/${claimId}/track-status`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        setStatusBanner(
          `X12 276/277 (${data.claim_number}): ${data.stc_code} — ${data.stc_description}`
        );
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function appeal(denialId: string) {
    setBusy(true);
    setLetter("");
    try {
      const res = await fetch(`${API_BASE}/denials/${denialId}/appeal`, {
        method: "POST",
      });
      const data = await res.json();
      setLetter(data.appeal_letter ?? JSON.stringify(data));
      setStatusBanner("Drafted clinical appeal letter for denied claim.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function submitAppeal(appealId: string) {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/appeals/${appealId}/submit`, {
        method: "POST",
      });
      if (res.ok) {
        setStatusBanner("Appeal submitted to payer for reconsideration.");
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell activeHref="/claims">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Billing &amp; Adjudication
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Claims · Denials · Appeals
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Build 837P claims for live Epic patients, track X12 276/277 clearinghouse status, and appeal denials.
            </p>
          </div>
        </header>

        <ModuleGuide {...GUIDES.claims} />

        {/* Build & Submit 837P Claim Form */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Build &amp; Submit 837P Claim
            </h3>
            <span className="text-[11px] font-medium text-slate-500">
              Tip: CPT 72148 / 99215 triggers CO-50 denial on 276/277 check; CPT 99213 pays 80%
            </span>
          </div>
          <form onSubmit={(e) => void submitClaim(e)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end">
            <label className="text-xs lg:col-span-2">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                Epic Patient
              </span>
              <select
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.first_name} {p.last_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                Service Date
              </span>
              <input
                type="date"
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                CPT Code(s)
              </span>
              <input
                type="text"
                value={cptInput}
                onChange={(e) => setCptInput(e.target.value)}
                placeholder="72148 or 99213"
                className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                ICD-10 Code(s)
              </span>
              <input
                type="text"
                value={icdInput}
                onChange={(e) => setIcdInput(e.target.value)}
                placeholder="M54.5"
                className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                Billed ($)
              </span>
              <input
                type="number"
                step="0.01"
                value={billedAmount}
                onChange={(e) => setBilledAmount(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !patientId}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>Submit 837P</span>
            </button>
          </form>
        </section>

        {statusBanner ? (
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs font-medium text-teal-900">
            {statusBanner}
          </div>
        ) : null}

        <DataTable
          headers={[
            "Claim #",
            "Status",
            "Service Date",
            "CPT Codes",
            "Billed",
            "Paid",
            "Denials & Appeals",
          ]}
          empty={!items.length}
        >
          {items.map((c) => (
            <tr key={c.id} className="align-top transition-colors hover:bg-teal-50/30">
              <td className="px-5 py-3.5">
                <div className="font-mono text-xs font-semibold text-slate-900">
                  {c.claim_number}
                </div>
                {c.source ? (
                  <span className="mt-1 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
                    {c.source}
                  </span>
                ) : null}
              </td>
              <td className="px-5 py-3.5">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ring-1 ring-inset ${c.claim_status.toLowerCase() === "paid"
                      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                      : c.claim_status.toLowerCase() === "denied"
                        ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                        : "bg-sky-50 text-sky-700 ring-sky-600/20"
                    }`}
                >
                  {c.claim_status}
                </span>
              </td>
              <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                {c.service_date ?? "—"}
              </td>
              <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                {(c.cpt_codes ?? []).join(", ") || "—"}
              </td>
              <td className="px-5 py-3.5 font-medium text-slate-900 tabular-nums">
                {c.billed_amount ? `$${c.billed_amount}` : "—"}
              </td>
              <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                {c.paid_amount ? `$${c.paid_amount}` : "—"}
              </td>
              <td className="px-5 py-3.5 text-xs">
                {c.denials?.length ? (
                  c.denials.map((d) => (
                    <div key={d.id} className="mb-2 last:mb-0">
                      <div className="text-slate-700">
                        <span className="font-mono font-bold text-rose-700">
                          {d.denial_code}
                        </span>{" "}
                        — {d.denial_reason}
                      </div>
                      {d.is_appealable ? (
                        <button
                          disabled={busy}
                          onClick={() => void appeal(d.id)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 ring-1 ring-inset ring-teal-600/20 transition-colors hover:bg-teal-100"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Draft AI Appeal</span>
                        </button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <span className="text-slate-400">—</span>
                )}
                {c.appeals?.length ? (
                  <div className="mt-1.5 space-y-1 text-[11px] font-medium text-slate-600">
                    {c.appeals.map((a) => (
                      <div key={a.id} className="flex items-center gap-2">
                        <span>Appeal: {a.appeal_status}</span>
                        {a.appeal_status === "draft" ? (
                          <button
                            disabled={busy}
                            onClick={() => void submitAppeal(a.id)}
                            className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20 hover:bg-indigo-100"
                          >
                            Submit Appeal
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                <button
                  disabled={busy}
                  onClick={() => void trackStatus(c.id)}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Track 276/277</span>
                </button>
              </td>
            </tr>
          ))}
        </DataTable>

        {letter ? (
          <section className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Sparkles className="h-4 w-4 text-teal-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Generated Appeal Letter Draft
              </h3>
            </div>
            <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {letter}
            </pre>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}

export default function ClaimsPage() {
  return (
    <Suspense fallback={null}>
      <ClaimsContent />
    </Suspense>
  );
}
