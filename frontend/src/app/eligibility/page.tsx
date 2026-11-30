"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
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
  const [disclaimer, setDisclaimer] = useState("");
  const [providerMode, setProviderMode] = useState<"HAPI_FHIR" | "MOCK_AVAILITY">("HAPI_FHIR");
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
      const [p, i, s] = await Promise.all([
        fetch(`${API_BASE}/patients`).then((r) => r.json()),
        fetch(`${API_BASE}/insurance`).then((r) => r.json()),
        fetch(`${API_BASE}/eligibility/mock-scenarios`).then((r) => r.json()),
      ]);
      setPatients(p.items ?? []);
      setPolicies(i.items ?? []);
      const sc = s as ScenarioList;
      setScenarios(sc.scenarios ?? []);
      setDisclaimer(sc.disclaimer ?? "");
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
          scenario: providerMode === "HAPI_FHIR" ? "ACTIVE" : scenario,
          provider: providerMode,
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
      <header>
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-semibold">
            Insurance Eligibility Verification
          </h2>
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
            Live HAPI FHIR + Availity EDI
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Verify coverage and benefit accumulators in real time. Query live HL7 FHIR CoverageEligibilityResponse from HAPI FHIR or simulate Availity EDI 270/271 clearinghouse transactions.
        </p>
      </header>
      <ModuleGuide {...GUIDES.eligibility} />

      {/* Provider selection tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setProviderMode("HAPI_FHIR")}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            providerMode === "HAPI_FHIR"
              ? "bg-emerald-700 text-white shadow-sm"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <span>🟢</span>
          <span>Live HAPI FHIR (CoverageEligibilityResponse R4)</span>
        </button>
        <button
          type="button"
          onClick={() => setProviderMode("MOCK_AVAILITY")}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            providerMode === "MOCK_AVAILITY"
              ? "bg-teal-700 text-white shadow-sm"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <span>🏢</span>
          <span>Availity Clearinghouse (Simulated EDI 270/271)</span>
        </button>
      </div>

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2">
        <label className="block text-sm">
          <span className="text-slate-500">Patient</span>
          <select
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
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
          <span className="text-slate-500">Insurance policy</span>
          <select
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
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
          <span className="text-slate-500">Service date</span>
          <input
            type="date"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            value={serviceDate}
            onChange={(e) => setServiceDate(e.target.value)}
          />
        </label>
        {providerMode === "MOCK_AVAILITY" ? (
          <label className="block text-sm">
            <span className="text-slate-500">Clearinghouse Scenario</span>
            <select
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
            >
              {scenarios.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="flex flex-col justify-center rounded-md bg-emerald-50/60 p-3 text-xs text-emerald-900 border border-emerald-200">
            <div className="font-semibold text-emerald-800">Live HAPI FHIR Server Connected</div>
            <div className="mt-0.5 text-emerald-700">
              Direct verification against <code className="bg-emerald-100 px-1 rounded">https://hapi.fhir.org/baseR4</code> for real Coverage & Benefit accumulators.
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => void verify()}
        disabled={busy || !patientId || !policyId}
        className={`rounded-md px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 ${
          providerMode === "HAPI_FHIR"
            ? "bg-emerald-700 hover:bg-emerald-800"
            : "bg-teal-700 hover:bg-teal-800"
        }`}
      >
        {busy
          ? providerMode === "HAPI_FHIR"
            ? "Querying Live HAPI FHIR Server…"
            : "Checking Mock Availity…"
          : providerMode === "HAPI_FHIR"
          ? "Verify via Live HAPI FHIR"
          : "Verify via Mock Availity"}
      </button>

      {error ? (
        <pre className="overflow-auto rounded-lg bg-red-50 p-3 text-xs text-red-800">
          {error}
        </pre>
      ) : null}

      {result ? (
        <section className={`rounded-xl border p-5 ${
          result.response?.source === "HAPI_FHIR"
            ? "border-emerald-300 bg-emerald-50/40"
            : "border-teal-200 bg-teal-50/40"
        }`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">
                Result: {result.response?.eligibility_status ?? result.request_status}
              </h3>
              {result.response?.source === "HAPI_FHIR" ? (
                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                  LIVE HAPI FHIR R4
                </span>
              ) : (
                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Mock Availity EDI
                </span>
              )}
            </div>
            {result.response?.source === "HAPI_FHIR" && result.response?.benefits?.fhir_id ? (
              <a
                href={`https://hapi.fhir.org/baseR4/CoverageEligibilityResponse/${result.response.benefits.fhir_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-emerald-700 underline hover:text-emerald-900"
              >
                View HAPI FHIR Resource {result.response.benefits.fhir_id} ↗
              </a>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-700">
            {result.response?.response_message}
          </p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <Row label="Scenario / Mode" value={result.scenario} />
            <Row label="Member" value={result.member_id} />
            <Row label="Service date" value={result.service_date} />
            <Row label="Payer" value={result.response?.payer_name} />
            <Row
              label="Source"
              value={result.response?.source ?? "MOCK_AVAILITY"}
            />
            {result.response?.source === "HAPI_FHIR" ? (
              <Row
                label="FHIR Response ID"
                value={result.response?.benefits?.fhir_id ?? "FHIR-RESP"}
              />
            ) : (
              <>
                <Row
                  label="Availity payer ID"
                  value={String(
                    result.response?.response_payload?.availity_payer_id ?? "—",
                  )}
                />
                <Row
                  label="Transaction ID"
                  value={String(
                    result.response?.response_payload?.transaction_id ?? "—",
                  )}
                />
              </>
            )}
            <Row label="Copay" value={fmtMoney(result.response?.copay)} />
            <Row
              label="Deductible"
              value={fmtMoney(result.response?.deductible)}
            />
            <Row
              label="Deductible remaining"
              value={fmtMoney(result.response?.deductible_remaining)}
            />
            <Row label="Coinsurance" value={result.response?.coinsurance} />
          </dl>
          {result.response?.benefits?.items && Array.isArray(result.response.benefits.items) ? (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Live FHIR Benefit Items & Accumulators ({result.response.benefits.items.length})
              </h4>
              <div className="mt-2 space-y-1.5">
                {(result.response.benefits.items as BenefitItem[]).map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-md bg-white/80 px-3 py-1.5 text-xs border border-emerald-100"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{it.category ?? "General Benefit"}</span>
                      <span className="text-slate-500"> — {it.service ?? "Covered Service"}</span>
                    </div>
                    <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                      {it.network ?? "In Network"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : result.response?.benefits && typeof result.response.benefits === "object" ? (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {Object.entries(result.response.benefits)
                .filter(([k]) => k !== "items" && k !== "items_count")
                .map(([k, v]) => (
                  <li key={k}>
                    <strong>{k}:</strong> {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </li>
                ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <p className="text-xs text-slate-500">{disclaimer}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-2 rounded-md bg-white/70 px-3 py-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium">{value ?? "—"}</dd>
    </div>
  );
}

function fmtMoney(n?: number | null) {
  if (n == null) return "—";
  return `$${Number(n).toFixed(2)}`;
}
