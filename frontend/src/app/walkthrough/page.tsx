"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Layers, Zap } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { API_BASE } from "@/services/api";

const CAPSTONE_TASKS = [
  {
    taskNo: 1,
    title: "EHR Integration (Epic on FHIR R4)",
    reqs: [
      "Authenticate via RS384 Private Key JWT against Epic OAuth2.",
      "Retrieve live patient information via Epic FHIR R4 Patient resources.",
      "Maintain EHR patient and encounter identifiers (external_ehr_patient_id, external_ehr_encounter_id) in PostgreSQL.",
    ],
    status: "Fulfilled",
    href: "/patients",
    buttonLabel: "View Synced Patients",
  },
  {
    taskNo: 2,
    title: "PostgreSQL – Insurance Policy & Payer Records",
    reqs: [
      "Maintain patient and encounter records in relational tables.",
      "Maintain insurance policy records linked to patients & payers.",
      "Map insurance providers to Availity Payer IDs.",
      "Initiate eligibility verification requests and persist them.",
      "Store eligibility responses and verification history in PostgreSQL.",
    ],
    status: "Fulfilled",
    href: "/insurance",
    buttonLabel: "View Policies in DB",
  },
  {
    taskNo: 3,
    title: "Availity – Payer Mapping",
    reqs: [
      "Retrieve supported payer directory and Availity Payer Identifiers (e.g. AVAIL-ACME-001, AVAIL-BCBS-001).",
      "Submit insurance eligibility verification requests mapped to Availity IDs.",
      "Receive eligibility and benefit information from payer.",
      "Return structured verification results to RCM application.",
    ],
    status: "Fulfilled",
    href: "/payers",
    buttonLabel: "View Payer Mappings",
  },
  {
    taskNo: 4,
    title: "Eligibility Verification (Availity API)",
    reqs: [
      "Authenticate via OAuth2 Client Credentials against Availity Developer Portal.",
      "Submit real-time 270/271 Benefit Inquiries via Availity Coverages API v1.",
      "Support standard benefit scenarios: ACTIVE, TERMINATED, DEDUCTIBLE_MET, PRIOR_AUTH_REQUIRED.",
    ],
    status: "Fulfilled",
    href: "/eligibility",
    buttonLabel: "Run Eligibility Check",
  },
  {
    taskNo: 5,
    title: "Eligibility Results & Audit UI",
    reqs: [
      "Display verified benefits card (copay, deductible, deductible remaining, coinsurance).",
      "Display transaction trace IDs, FHIR Resource IDs, and service dates.",
      "Provide durable audit history log for compliance and appeals.",
    ],
    status: "Fulfilled",
    href: "/history",
    buttonLabel: "View Verification History",
  },
];

const SIXTEEN_PHASES = [
  { n: 1, phase: "Healthcare Foundation", focus: "US Healthcare Ecosystem", screen: "/walkthrough", deliverable: "Ecosystem Fund & Claim Flow", status: "Active" },
  { n: 2, phase: "Healthcare Foundation", focus: "Insurance Fundamentals", screen: "/insurance", deliverable: "HMO/PPO Deductible & Copay Model", status: "Active" },
  { n: 3, phase: "Healthcare Foundation", focus: "Medical Terminology", screen: "/claims", deliverable: "ICD-10 & CPT Code Crosswalk", status: "Active" },
  { n: 4, phase: "Healthcare Foundation", focus: "Healthcare Systems & EHR", screen: "/patients", deliverable: "EHR / PMS Vendor Interoperability", status: "Active" },
  { n: 5, phase: "Healthcare Foundation", focus: "Healthcare Standards", screen: "/patients", deliverable: "Live Epic on FHIR R4 API (fhir.epic.com)", status: "Active" },
  { n: 6, phase: "RCM Foundation", focus: "Provider Workflow & RCM", screen: "/dashboard", deliverable: "End-to-End Revenue Cycle Pipeline", status: "Active" },
  { n: 7, phase: "RCM Foundation", focus: "Eligibility Verification", screen: "/eligibility", deliverable: "Live FHIR & EDI 270/271 Verification", status: "Active" },
  { n: 8, phase: "RCM Foundation", focus: "Claims Creation", screen: "/claims", deliverable: "CMS-1500 & FHIR Claim Ingestion", status: "Active" },
  { n: 9, phase: "Claims Management", focus: "Clearinghouses", screen: "/payers", deliverable: "Availity Payer Mapping & Routing", status: "Active" },
  { n: 10, phase: "Claims Management", focus: "Claim Adjudication", screen: "/claims", deliverable: "Payer Coverage & Contract Rules", status: "Active" },
  { n: 11, phase: "Claims Management", focus: "Payment Processing", screen: "/history", deliverable: "835 ERA Remittance & Audit Ledger", status: "Active" },
  { n: 12, phase: "Denials & Appeals", focus: "Denial Management", screen: "/claims", deliverable: "CARC/RARC Root Cause Triage", status: "Active" },
  { n: 13, phase: "Denials & Appeals", focus: "Appeals Management", screen: "/claims", deliverable: "Level 1 Clinical Appeal Letter", status: "Active" },
  { n: 14, phase: "AI & Automation", focus: "Healthcare Documents", screen: "/documents", deliverable: "FHIR DocumentReference & OCR", status: "Active" },
  { n: 15, phase: "AI & Automation", focus: "Healthcare RAG & Copilot", screen: "/policy", deliverable: "CMS Policy & FHIR PlanDefinition RAG", status: "Active" },
  { n: 16, phase: "Capstone", focus: "Smart RCM Assistant", screen: "/assistant", deliverable: "Unified Autonomous RCM Copilot", status: "Active" },
];

export default function WalkthroughPage() {
  const [syncMsg, setSyncMsg] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function handleLiveEpicSync() {
    setSyncing(true);
    setSyncMsg("Connecting to Live Epic on FHIR R4 (https://fhir.epic.com)…");
    try {
      const resEhr = await fetch(`${API_BASE}/ehr/epic/sync/all?mock_only=false`, {
        method: "POST",
      });
      const data = (await resEhr.json()) as {
        detail?: string;
        patients?: { updated?: number; created?: number };
      };
      if (!resEhr.ok) {
        setSyncMsg(`Sync error: ${data.detail ?? JSON.stringify(data)}`);
        return;
      }
      const patCount = (data.patients?.created ?? 0) + (data.patients?.updated ?? 0);
      setSyncMsg(
        `Live Epic FHIR Sync Success! Processed ${patCount} live Epic patients, encounters, and coverage into PostgreSQL.`
      );
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setSyncMsg(`Sync error: ${errMsg}`);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <AppShell activeHref="/walkthrough">
      <div className="space-y-8">
        {/* Executive Hero Header */}
        <header className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="https://www.mindinventory.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center transition-opacity hover:opacity-85"
                  title="MindInventory"
                >
                  <Image
                    src="/mindinventory-logo-light.svg"
                    alt="MindInventory"
                    width={112}
                    height={40}
                    className="h-8 w-auto"
                    priority
                  />
                </a>
                <span className="text-slate-300">|</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-700 ring-1 ring-inset ring-teal-600/20">
                  <Layers className="h-3 w-3" />
                  Platform Architecture &amp; Walkthrough
                </span>
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
                Revenue Cycle Management (RCM) &amp; Eligibility System
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                End-to-end healthcare interoperability platform integrating live{" "}
                <strong className="font-semibold text-slate-900">HL7 FHIR R4</strong>{" "}
                clinical records, relational{" "}
                <strong className="font-semibold text-slate-900">PostgreSQL</strong>{" "}
                persistence, real-time{" "}
                <strong className="font-semibold text-slate-900">
                  Eligibility Verification
                </strong>
                , and AI-assisted appeals.
              </p>
            </div>
            <button
              onClick={() => void handleLiveEpicSync()}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-teal-700 disabled:opacity-50 active:scale-[0.99]"
            >
              <Zap className="h-4 w-4" />
              <span>
                {syncing ? "Syncing Epic FHIR…" : "Sync Live Epic FHIR"}
              </span>
            </button>
          </div>

          {syncMsg ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800">
              {syncMsg}
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-3 pt-1">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 text-xs">
              <p className="font-semibold text-slate-900">Live Epic EHR Integration</p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Authenticates via RS384 JWT and syncs live FHIR R4 patients from{" "}
                <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-teal-700 ring-1 ring-slate-200">
                  fhir.epic.com
                </code>
                .
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 text-xs">
              <p className="font-semibold text-slate-900">Live Availity Clearinghouse</p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Executes live OAuth2 eligibility inquiries against{" "}
                <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-teal-700 ring-1 ring-slate-200">
                  api.availity.com/availity/v1/coverages
                </code>
                .
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 text-xs">
              <p className="font-semibold text-slate-900">PostgreSQL Persistence</p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Maintains normalized patient demographics, encounters, policies, payer mappings, and audit logs.
              </p>
            </div>
          </div>
        </header>

        {/* Capstone Requirements Scorecard (Tasks 1 - 5) */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold tracking-tight text-slate-900">
              Core System Verification Scorecard
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              <CheckCircle2 className="h-3.5 w-3.5" />
              All 5 Modules Verified
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {CAPSTONE_TASKS.map((t) => (
              <div
                key={t.taskNo}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition-all duration-200 hover:border-teal-300/80 hover:shadow-md"
              >
                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      Module 0{t.taskNo}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                      <CheckCircle2 className="h-3 w-3" />
                      {t.status}
                    </span>
                  </div>
                  <h4 className="mb-3 text-sm font-semibold text-slate-900">
                    {t.title}
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-600">
                    {t.reqs.map((r, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                        <span className="leading-relaxed">{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-3.5">
                  <Link
                    href={t.href}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-600"
                  >
                    <span>{t.buttonLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 16-Phase Healthcare RCM Matrix */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold tracking-tight text-slate-900">
              16-Phase Healthcare IT &amp; RCM Matrix
            </h3>
            <span className="font-mono text-xs text-slate-500">
              Phases 01–16 Active
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200/80 text-left text-xs">
                <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">#</th>
                    <th className="px-4 py-3.5">Phase Category</th>
                    <th className="px-4 py-3.5">Domain Focus</th>
                    <th className="px-4 py-3.5">Deliverable</th>
                    <th className="px-4 py-3.5">Route</th>
                    <th className="px-4 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {SIXTEEN_PHASES.map((p) => (
                    <tr key={p.n} className="transition-colors hover:bg-teal-50/30">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-500 tabular-nums">
                        {String(p.n).padStart(2, "0")}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{p.phase}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {p.focus}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{p.deliverable}</td>
                      <td className="px-4 py-3">
                        <Link
                          href={p.screen}
                          className="font-mono font-medium text-teal-700 hover:underline"
                        >
                          {p.screen}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
