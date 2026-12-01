"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Database,
  FileText,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Users,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { StatCard } from "@/components/dashboard/StatCard";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { API_BASE } from "@/services/api";

type Metrics = {
  patients: number;
  encounters: number;
  insurance_policies: number;
  eligibility_verifications: number;
  documents?: number;
  claims?: number;
  denials?: number;
  appeals?: number;
  active_eligibility: number;
  inactive_eligibility: number;
  pending_eligibility: number;
  recent_activity: Array<{
    id: string;
    status: string;
    scenario: string;
    member_id: string;
    requested_at: string;
  }>;
  disclaimer: string;
};

type Health = {
  status: string;
  app: string;
  env: string;
  database: { connected: boolean };
};

type Integrations = {
  ehr?: {
    epic?: { mode: string; live: boolean };
    oracle_health?: { mode: string; live: boolean };
    hapi_fhir?: { mode: string; base_url?: string };
  };
  eligibility_provider?: { active: string; status: string };
  availity?: { mode?: string; live?: boolean; enabled?: boolean; note?: string };
  disclaimer?: string;
  hapi_fhir?: { base_url: string };
};

export default function DashboardPage() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [integrations, setIntegrations] = useState<Integrations | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [m, h, i] = await Promise.all([
          fetch(`${API_BASE}/dashboard/metrics`, { cache: "no-store" }).then((r) =>
            r.json(),
          ),
          fetch(`${API_BASE}/health`, { cache: "no-store" }).then((r) => r.json()),
          fetch(`${API_BASE}/integrations/status`, { cache: "no-store" }).then((r) =>
            r.json(),
          ),
        ]);
        setMetrics(m);
        setHealth(h);
        setIntegrations(i);
      } catch (err) {
        console.error("Dashboard fetch error:", err, "API_BASE:", API_BASE);
      }
    })();
  }, []);

  return (
    <AppShell activeHref="/dashboard">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Operations Overview
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Executive RCM Dashboard
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Real-time interoperability metrics, coverage verification throughput, and claims posture.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                health?.database?.connected ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            <span>PostgreSQL {health?.database?.connected ? "Connected" : "Checking"}</span>
          </div>
        </header>

        <ModuleGuide {...GUIDES.dashboard} />

        {/* Core Clinical Metrics */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Patients"
            value={String(metrics?.patients ?? "—")}
            accent="teal"
            icon={<Users className="h-4 w-4" />}
          />
          <StatCard
            label="Encounters"
            value={String(metrics?.encounters ?? "—")}
            accent="sky"
            icon={<Stethoscope className="h-4 w-4" />}
          />
          <StatCard
            label="Insurance Policies"
            value={String(metrics?.insurance_policies ?? "—")}
            accent="indigo"
            icon={<CreditCard className="h-4 w-4" />}
          />
          <StatCard
            label="Eligibility Checks"
            value={String(metrics?.eligibility_verifications ?? "—")}
            accent="emerald"
            icon={<ShieldCheck className="h-4 w-4" />}
          />
        </div>

        {/* RCM Pipeline Metrics */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Documents (OCR)"
            value={String(metrics?.documents ?? 0)}
            accent="sky"
            icon={<FileText className="h-4 w-4" />}
          />
          <StatCard
            label="Claims"
            value={String(metrics?.claims ?? 0)}
            accent="teal"
            icon={<ClipboardCheck className="h-4 w-4" />}
          />
          <StatCard
            label="Denials"
            value={String(metrics?.denials ?? 0)}
            accent="rose"
            icon={<ShieldAlert className="h-4 w-4" />}
          />
          <StatCard
            label="Appeals"
            value={String(metrics?.appeals ?? 0)}
            accent="amber"
            icon={<Scale className="h-4 w-4" />}
          />
        </div>

        {/* Eligibility Status Breakdown */}
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Active Coverage"
            value={String(metrics?.active_eligibility ?? 0)}
            accent="emerald"
            icon={<CheckCircle2 className="h-4 w-4" />}
          />
          <StatCard
            label="Inactive / Terminated"
            value={String(metrics?.inactive_eligibility ?? 0)}
            accent="rose"
            icon={<XCircle className="h-4 w-4" />}
          />
          <StatCard
            label="Pending Review"
            value={String(metrics?.pending_eligibility ?? 0)}
            accent="amber"
            icon={<Clock className="h-4 w-4" />}
          />
        </div>

        {/* System Health & Interoperability */}
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                  <Server className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Backend Infrastructure
                </h3>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {health?.status ?? "ok"}
              </span>
            </div>

            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500">Service</dt>
                <dd className="font-medium text-slate-900">{health?.app ?? "—"}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500">Environment</dt>
                <dd className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                  {health?.env ?? "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Database className="h-3.5 w-3.5 text-slate-400" />
                  <span>PostgreSQL Database</span>
                </dt>
                <dd
                  className={`font-semibold ${
                    health?.database?.connected
                      ? "text-emerald-700"
                      : "text-rose-600"
                  }`}
                >
                  {health?.database?.connected ? "Connected" : "Not connected"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <Activity className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Interoperability Gateway
                </h3>
              </div>
              <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-inset ring-teal-600/20">
                FHIR R4
              </span>
            </div>

            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-slate-500">Epic on FHIR R4</dt>
                <dd
                  className={`text-xs font-semibold ${
                    integrations?.ehr?.epic?.live
                      ? "text-emerald-700"
                      : "text-slate-600"
                  }`}
                >
                  {integrations?.ehr?.epic?.live
                    ? "LIVE (Epic Sandbox R4)"
                    : integrations?.ehr?.epic?.mode ?? "SANDBOX"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500">Availity Clearinghouse</dt>
                <dd
                  className={`text-xs font-semibold ${
                    integrations?.availity?.live ? "text-emerald-700" : "text-slate-700"
                  }`}
                >
                  {integrations?.availity?.live
                    ? "LIVE (Coverages API v1)"
                    : integrations?.availity?.mode ?? "EDI 270/271"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-slate-500">Eligibility Engine</dt>
                <dd className="font-mono text-xs font-semibold text-teal-700">
                  {integrations?.eligibility_provider?.active ??
                    "AVAILITY_LIVE_API"}
                </dd>
              </div>
            </dl>
            <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Live Epic on FHIR R4 EHR integration paired with Availity Coverages API v1 real-time eligibility verification.
            </p>
          </section>
        </div>

        {/* Recent Activity */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Eligibility Verifications
            </h3>
            <span className="text-xs font-medium text-emerald-700">
              Real-Time Epic + Availity Audit Stream
            </span>
          </div>

          {metrics?.recent_activity?.length ? (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {metrics.recent_activity.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                        a.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                          : a.status === "INACTIVE"
                          ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                          : "bg-amber-50 text-amber-700 ring-amber-600/20"
                      }`}
                    >
                      {a.status}
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-700">
                      {a.scenario}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-xs text-slate-600">
                      {a.member_id}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {new Date(a.requested_at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No eligibility checks recorded yet. Open Eligibility to verify patient coverage.
            </p>
          )}
        </section>
      </div>
    </AppShell>
  );
}
