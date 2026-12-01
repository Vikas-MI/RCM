"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CreditCard, ShieldCheck, Stethoscope, User } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { API_BASE } from "@/services/api";

type Patient = {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth?: string;
  gender?: string;
  phone?: string;
  email?: string;
  city?: string;
  state?: string;
  source: string;
  external_ehr_patient_id?: string;
};

type Encounter = {
  id: string;
  encounter_type?: string;
  encounter_status?: string;
  start_date?: string;
  reason?: string;
};

type Policy = {
  id: string;
  member_id: string;
  payer_name?: string;
  coverage_status: string;
  coverage_start_date?: string;
  coverage_end_date?: string;
};

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [patient, setPatient] = useState<Patient | null>(null);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const [p, e, i] = await Promise.all([
        fetch(`${API_BASE}/patients/${id}`).then((r) => r.json()),
        fetch(`${API_BASE}/patients/${id}/encounters`).then((r) => r.json()),
        fetch(`${API_BASE}/patients/${id}/insurance`).then((r) => r.json()),
      ]);
      setPatient(p);
      setEncounters(e.items ?? []);
      setPolicies(i.items ?? []);
    })();
  }, [id]);

  return (
    <AppShell activeHref="/patients">
      <div className="space-y-6">
        <Link
          href="/patients"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to patients</span>
        </Link>

        {!patient ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
            Loading patient chart…
          </div>
        ) : (
          <>
            <header className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-xs">
                    <User className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                        {patient.first_name} {patient.last_name}
                      </h2>
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                        {patient.source}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-slate-500">
                      EHR Chart ID: {patient.external_ehr_patient_id ?? patient.id}
                    </p>
                  </div>
                </div>

                {policies.length ? (
                  <Link
                    href={`/eligibility?patient_id=${id}&insurance_policy_id=${policies[0].id}`}
                    className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-700"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Verify Eligibility</span>
                  </Link>
                ) : null}
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                <Info label="Date of Birth" value={patient.date_of_birth} />
                <Info label="Gender" value={patient.gender} />
                <Info label="Phone" value={patient.phone} />
                <Info
                  label="Location"
                  value={[patient.city, patient.state].filter(Boolean).join(", ")}
                />
              </div>
            </header>

            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Stethoscope className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Clinical Encounters ({encounters.length})
                  </h3>
                </div>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {encounters.map((e) => (
                    <li
                      key={e.id}
                      className="rounded-xl border border-slate-200/70 bg-slate-50/50 px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="font-semibold text-slate-900">
                          {e.encounter_type ?? "Visit"}
                        </strong>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                          {e.encounter_status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {e.start_date
                          ? new Date(e.start_date).toLocaleDateString()
                          : "—"}
                        {e.reason ? ` — ${e.reason}` : ""}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Link
                          href={`/claims?patient_id=${id}&encounter_id=${e.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-700 ring-1 ring-inset ring-teal-600/20 hover:bg-teal-100"
                        >
                          Build 837P Claim →
                        </Link>
                      </div>
                    </li>
                  ))}
                  {!encounters.length ? (
                    <li className="text-sm text-slate-500">No encounters recorded.</li>
                  ) : null}
                </ul>
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <CreditCard className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Insurance Coverage ({policies.length})
                  </h3>
                </div>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {policies.map((p) => (
                    <li
                      key={p.id}
                      className="rounded-xl border border-slate-200/70 bg-slate-50/50 px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="font-semibold text-slate-900">
                          {p.payer_name ?? "Payer"}
                        </strong>
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                          {p.coverage_status}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-slate-600">
                        Member ID: {p.member_id}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {p.coverage_start_date ?? "?"} → {p.coverage_end_date ?? "Active / Open"}
                      </p>
                    </li>
                  ))}
                  {!policies.length ? (
                    <li className="text-sm text-slate-500">No policies on file.</li>
                  ) : null}
                </ul>
              </section>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function Info({ label, value }: { label: string; value?: string }) {
  return (
    <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 px-4 py-3">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="mt-1 font-medium capitalize text-slate-900">{value || "—"}</div>
    </div>
  );
}
