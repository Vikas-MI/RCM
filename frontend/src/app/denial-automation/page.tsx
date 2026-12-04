"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Play, Plus, RefreshCw, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { API_BASE } from "@/services/api";

type DashboardData = {
  total_claims: number;
  denied_claims: number;
  appeals_approved: number;
  actual_recovered_amount: number;
  appeal_success_rate: number;
};

type DenialCase = {
  id: string;
  claim_number: string;
  patient_name: string;
  payer_name: string;
  cpt_codes: string[];
  billed_amount: string;
  denied_amount: string;
  recovered_amount: string;
  status: string;
  carc_code: string | null;
  denial_reason: string | null;
  appeal_letter: string | null;
  payer_response: { outcome?: string; retry_eligible?: boolean } | null;
};

export default function DenialAutomationPage() {
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [cases, setCases] = useState<DenialCase[]>([]);
  const [selected, setSelected] = useState<DenialCase | null>(null);
  const [letterDraft, setLetterDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");

  async function loadAll(keepId?: string) {
    const [dRes, cRes] = await Promise.all([
      fetch(`${API_BASE}/denial-automation/dashboard`, { cache: "no-store" }),
      fetch(`${API_BASE}/denial-automation/cases`, { cache: "no-store" }),
    ]);
    setDash(await dRes.json());
    const list: DenialCase[] = (await cRes.json()).items ?? [];
    setCases(list);
    const target = keepId ? list.find((x) => x.id === keepId) : selected ? list.find((x) => x.id === selected.id) : list[0];
    if (target) {
      setSelected(target);
      setLetterDraft(target.appeal_letter ?? "");
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function postAction(path: string, body?: object, msg?: string) {
    if (!selected) return;
    setBusy(true);
    setBanner("");
    try {
      const res = await fetch(`${API_BASE}/denial-automation/cases/${selected.id}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (res.ok) {
        setSelected(data);
        setLetterDraft(data.appeal_letter ?? "");
        if (msg) setBanner(msg);
        await loadAll(data.id);
      } else {
        setBanner(`Error: ${data.detail ?? JSON.stringify(data)}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function createQuickClaim() {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/denial-automation/claims/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_name: "Demo Patient",
          patient_id: `PAT-${Math.floor(1000 + Math.random() * 9000)}`,
          payer_name: "Aetna Commercial",
          provider_name: "Dr. Elena Vance, MD",
          service_date: "2026-12-01",
          icd10_codes: ["M54.5"],
          cpt_codes: ["72148"],
          billed_amount: 450,
        }),
      });
      const created = await res.json();
      setSelected(created);
      setBanner(`Created ${created.claim_number}. Click the button below to walk through each step.`);
      await loadAll(created.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell activeHref="/denial-automation">
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">AI Claims &amp; Denial Management</h2>
            <p className="text-sm text-slate-500">
              Simple step-by-step claim lifecycle: Create → Scrub → Submit → AI Appeal → Human Approve → Pay &amp; Close
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() => void createQuickClaim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            New Demo Claim ($450)
          </button>
        </header>

        {dash ? (
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Total Claims</p>
              <p className="text-2xl font-bold text-slate-900">{dash.total_claims}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Denied / In Review</p>
              <p className="text-2xl font-bold text-rose-700">{dash.denied_claims}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Appeals Approved</p>
              <p className="text-2xl font-bold text-emerald-700">{dash.appeals_approved}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Recovered ($)</p>
              <p className="text-2xl font-bold text-teal-700">${dash.actual_recovered_amount.toFixed(2)}</p>
            </div>
          </div>
        ) : null}

        {banner ? (
          <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
            {banner}
          </div>
        ) : null}

        {selected ? (
          <section className="rounded-2xl border border-teal-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Selected: {selected.claim_number} · {selected.patient_name} ({selected.payer_name})
                </h3>
                <p className="text-xs text-slate-500">
                  CPT {selected.cpt_codes.join(", ")} · Billed ${selected.billed_amount} ·{" "}
                  {selected.carc_code ? `${selected.carc_code}: ${selected.denial_reason}` : "Ready"}
                </p>
              </div>
              <span className="rounded-full bg-teal-50 px-3 py-1 font-mono text-xs font-bold text-teal-800">
                {selected.status}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {selected.status === "Draft" ? (
                <button disabled={busy} onClick={() => void postAction("/scrub", undefined, "1. Scrubbed!")} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white">
                  <Play className="h-3.5 w-3.5" /> Step 1: Scrub Claim
                </button>
              ) : selected.status === "Ready for Submission" ? (
                <button disabled={busy} onClick={() => void postAction("/submit-claim", undefined, "2. Submitted!")} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white">
                  <Play className="h-3.5 w-3.5" /> Step 2: Submit to Payer
                </button>
              ) : selected.status === "Submitted" ? (
                <>
                  <button disabled={busy} onClick={() => void postAction("/adjudicate", { outcome: "Denied", carc: "CO-50" }, "Payer denied claim (CO-50).")} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white">
                    Step 3: Simulate Denial (CO-50)
                  </button>
                  <button disabled={busy} onClick={() => void postAction("/adjudicate", { outcome: "Paid" }, "Payer paid claim!")} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white">
                    Simulate Paid
                  </button>
                </>
              ) : ["Denied", "Appeal Recommended", "Awaiting Documentation", "Corrected Claim Recommended"].includes(selected.status) ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    void (async () => {
                      await postAction("/analyze");
                      await postAction("/draft-appeal", {}, "4. AI drafted appeal letter -> Ready for Human Approval.");
                    })()
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Step 4: AI Analyze &amp; Draft Appeal
                </button>
              ) : selected.status === "Awaiting Human Approval" ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      "/human-review",
                      { reviewer_id: "REV-ADMIN-01", decision: "EDIT_AND_APPROVE", comments: "Approved", edited_letter: letterDraft },
                      "5. Human Reviewer Approved!"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Step 5: Human Approve Appeal
                </button>
              ) : selected.status === "Approved for Submission" ? (
                <>
                  <button disabled={busy} onClick={() => void postAction("/submit", { channel: "Electronic", simulate_outcome: "Appeal Approved" }, "6. Appeal Approved by Payer!")} className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white">
                    Step 6: Submit Appeal (Approved)
                  </button>
                  <button disabled={busy} onClick={() => void postAction("/submit", { channel: "Electronic", simulate_outcome: "Submission Timeout" }, "Simulated Payer Timeout -> Click Retry!")} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800">
                    Simulate Timeout Failure
                  </button>
                </>
              ) : selected.status === "Submission Failed" && selected.payer_response?.retry_eligible ? (
                <button disabled={busy} onClick={() => void postAction("/retry", undefined, "Retry succeeded -> Appeal Approved!")} className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white">
                  <RefreshCw className="h-3.5 w-3.5" /> Retry Technical Failure
                </button>
              ) : ["Appeal Approved", "Appeal Partially Approved"].includes(selected.status) ? (
                <button disabled={busy} onClick={() => void postAction("/post-payment", undefined, "7. Payment Posted & Claim Closed!")} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Step 7: Post Payment &amp; Close
                </button>
              ) : null}
            </div>

            {selected.appeal_letter ? (
              <textarea
                rows={5}
                value={letterDraft}
                onChange={(e) => setLetterDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs text-slate-800"
              />
            ) : null}
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="mb-3 text-sm font-bold text-slate-900">Claims List (Click any row to work on it)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Claim #</th>
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Payer</th>
                  <th className="py-2 pr-3">Billed</th>
                  <th className="py-2 pr-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cases.slice(0, 12).map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setSelected(c);
                      setLetterDraft(c.appeal_letter ?? "");
                    }}
                    className={`cursor-pointer hover:bg-teal-50/40 ${selected?.id === c.id ? "bg-teal-50/60" : ""}`}
                  >
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{c.claim_number}</td>
                    <td className="py-2.5 pr-3">{c.patient_name}</td>
                    <td className="py-2.5 pr-3">{c.payer_name}</td>
                    <td className="py-2.5 pr-3">${c.billed_amount}</td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
