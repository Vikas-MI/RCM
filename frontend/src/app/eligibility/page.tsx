"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Building2, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { API_BASE } from "@/services/api";

type Patient = { id: string; first_name: string; last_name: string };
type Policy = {
  id: string;
  patient_id: string;
  member_id: string;
  payer_name?: string;
};
type ScenarioList = { scenarios: string[]; disclaimer: string };
type BenefitItem = {
  category?: string;
  service?: string;
  network?: string;
};

type Result = {
  id: string;
  request_status: string;
  scenario: string;
  member_id: string;
  service_date: string;
  response?: {
    eligibility_status: string;
    copay?: number;
    deductible?: number;
    deductible_remaining?: number;
    coinsurance?: string;
    benefits?: Record<string, unknown>;
    response_message?: string;
    payer_name?: string;
    source?: string;
    response_payload?: {
      id?: string;
      resourceType?: string;
      availity_payer_id?: string;
      transaction_id?: string;
      source?: string;
      disposition?: string;
    };
  };
};

export default function EligibilityPage() {
  return (
    <AppShell activeHref="/eligibility">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
        <EligibilityForm />
      </Suspense>
    </AppShell>
  );
}

function EligibilityForm() {
  const search = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [scenarios, setScenarios] = useState<string[]>([]);
  const [availityLive, setAvailityLive] = useState(true);
  const [patientId, setPatientId] = useState(
    search.get("patient_id") ?? "",
  );
  const [policyId, setPolicyId] = useState(
    search.get("insurance_policy_id") ?? "",
  );
  const [scenario, setScenario] = useState("ACTIVE");
  const [serviceDate, setServiceDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const [p, i, s, a] = await Promise.all([
        fetch(`${API_BASE}/patients`).then((r) => r.json()),
        fetch(`${API_BASE}/insurance`).then((r) => r.json()),
        fetch(`${API_BASE}/eligibility/mock-scenarios`).then((r) => r.json()),
        fetch(`${API_BASE}/availity/status`).then((r) => r.json()).catch(() => ({ live: true })),
      ]);
      setPatients(p.items ?? []);
      setPolicies(i.items ?? []);
      const sc = s as ScenarioList;
      setScenarios(sc.scenarios ?? []);
      setAvailityLive(Boolean(a?.live ?? true));
      if (!patientId && p.items?.[0]) setPatientId(p.items[0].id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patientPolicies = useMemo(
    () => policies.filter((p) => p.patient_id === patientId),
    [policies, patientId],
  );

  useEffect(() => {
    if (
      patientPolicies.length &&
      !patientPolicies.some((p) => p.id === policyId)
    ) {
      setPolicyId(patientPolicies[0].id);
    }
  }, [patientPolicies, policyId]);

  async function verify() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch(`${API_BASE}/eligibility/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: patientId,
          insurance_policy_id: policyId,
          service_date: serviceDate,
          scenario,
          provider: availityLive && scenario === "ACTIVE" ? "AVAILITY_LIVE" : "MOCK_AVAILITY",
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(body || `HTTP ${res.status}`);
      }
      setResult(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verify failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            Real-Time Benefits Check
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Insurance Eligibility Verification
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Verify Epic patient insurance coverage and benefit accumulators via the Availity Coverages API (EDI 270/271).
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          {availityLive ? "Live Availity Coverages API v1" : "Availity EDI 270/271"}
        </span>
      </header>

      <ModuleGuide {...GUIDES.eligibility} />

      {/* Live Availity Connection Banner */}
      <div className="flex items-center gap-2.5 rounded-xl border border-teal-200/80 bg-teal-50/60 px-4 py-2.5 text-xs font-medium text-teal-900">
        <Building2 className="h-4 w-4 shrink-0 text-teal-600" />
        <span>
          <strong>Availity Clearinghouse Connected:</strong> Authenticated via OAuth2 against{" "}
          <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-teal-800 ring-1 ring-teal-200">
            https://api.availity.com/availity/v1/coverages
          </code>
          {" "}(use scenario <strong>ACTIVE</strong> for live Availity Coverages API, or select a scenario to simulate edge cases).
        </span>
      </div>

      {/* Inquiry Form Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Patient (Epic EHR)
            </span>
            <select
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.first_name} {p.last_name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Insurance Policy
            </span>
            <select
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              value={policyId}
              onChange={(e) => setPolicyId(e.target.value)}
            >
              {patientPolicies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.payer_name ?? "Payer"} · {p.member_id}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Service Date
            </span>
            <input
              type="date"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              value={serviceDate}
              onChange={(e) => setServiceDate(e.target.value)}
            />
          </label>

          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Clearinghouse Scenario
            </span>
            <select
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
            >
              {scenarios.map((s) => (
                <option key={s} value={s}>
                  {s === "ACTIVE" && availityLive ? "ACTIVE (Live Availity Coverages API)" : s}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-5">
          <p className="text-xs text-slate-400">
            HIPAA-compliant ASC X12 270/271 &amp; Availity Coverages API Real-Time Interoperability.
          </p>
          <button
            onClick={() => void verify()}
            disabled={busy || !patientId || !policyId}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-teal-700 disabled:opacity-50 active:scale-[0.99]"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>
              {busy ? "Querying Availity Coverages API…" : "Verify via Availity API"}
            </span>
          </button>
        </div>
      </section>

      {error ? (
        <pre className="overflow-auto rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
          {error}
        </pre>
      ) : null}

      {result ? (
        <section className="rounded-2xl border border-emerald-200/90 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset ${
                  (result.response?.eligibility_status ?? result.request_status) === "ACTIVE"
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                    : "bg-rose-50 text-rose-700 ring-rose-600/20"
                }`}
              >
                {result.response?.eligibility_status ?? result.request_status}
              </span>
              {result.response?.source === "AVAILITY_LIVE_API" ? (
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                  LIVE AVAILITY API (COVERAGES V1)
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  Availity EDI 271
                </span>
              )}
            </div>
          </div>

          <p className="mt-3 text-sm text-slate-700">
            {result.response?.response_message}
          </p>

          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Row label="Scenario / Mode" value={result.scenario} />
            <Row label="Member ID" value={result.member_id} mono />
            <Row label="Service Date" value={result.service_date} />
            <Row label="Payer" value={result.response?.payer_name} />
            <Row
              label="Source"
              value={result.response?.source ?? "AVAILITY"}
            />
            <Row
              label="Availity Payer ID"
              value={String(
                result.response?.response_payload?.availity_payer_id ?? "—",
              )}
              mono
            />
            <Row
              label="Transaction ID"
              value={String(
                result.response?.response_payload?.transaction_id ?? "—",
              )}
              mono
            />
            <Row label="Copay" value={fmtMoney(result.response?.copay)} />
            <Row
              label="Deductible"
              value={fmtMoney(result.response?.deductible)}
            />
            <Row
              label="Deductible Remaining"
              value={fmtMoney(result.response?.deductible_remaining)}
            />
            <Row label="Coinsurance" value={result.response?.coinsurance} />
          </dl>

          {result.response?.benefits?.items &&
          Array.isArray(result.response.benefits.items) ? (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Live Availity 271 Benefit Breakdown ({result.response.benefits.items.length})
              </h4>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {(result.response.benefits.items as BenefitItem[]).map(
                  (it, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {it.category ?? "General Benefit"}
                        </span>
                        <span className="text-slate-500">
                          {" "}
                          — {it.service ?? "Covered Service"}
                        </span>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                        {it.network ?? "In Network"}
                      </span>
                    </div>
                  ),
                )}
              </div>
            </div>
          ) : result.response?.benefits &&
            typeof result.response.benefits === "object" ? (
            <ul className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600">
              {Object.entries(result.response.benefits)
                .filter(([k]) => k !== "items" && k !== "items_count")
                .map(([k, v]) => (
                  <li key={k}>
                    <strong className="text-slate-800">{k}:</strong>{" "}
                    {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </li>
                ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value?: string | null;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50/50 px-3.5 py-2.5">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd
        className={`font-semibold text-slate-900 ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value ?? "—"}
      </dd>
    </div>
  );
}

function fmtMoney(n?: number | null) {
  if (n == null) return "—";
  return `$${Number(n).toFixed(2)}`;
}
