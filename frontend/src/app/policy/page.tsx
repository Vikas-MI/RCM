"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Scale, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { API_BASE } from "@/services/api";

type Chunk = {
  id: string;
  title: string;
  policy_id: string;
  category: string;
  source?: string;
  url?: string;
};
type Citation = {
  id?: string;
  title: string;
  policy_id: string;
  score: number;
  snippet: string;
  source?: string;
  url?: string;
};

const SUGGESTIONS = [
  "When is MRI for low back pain covered?",
  "What is the routine child visit care plan (FHIR 82074)?",
  "What are the qSOFA sepsis screening criteria (FHIR 883104)?",
  "What does denial CO-50 medical necessity mean?",
  "What is the clinical protocol for hypertensive crisis (FHIR 883108)?",
  "Is outpatient physical therapy covered?",
];

export default function PolicyPage() {
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [question, setQuestion] = useState(SUGGESTIONS[0]);
  const [answer, setAnswer] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch(`${API_BASE}/policy/corpus`)
      .then((r) => r.json())
      .then((d) => setChunks(d.chunks ?? []));
  }, []);

  async function ask(q = question) {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/policy/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, top_k: 3 }),
      });
      const data = await res.json();
      setAnswer(data.answer ?? "");
      setCitations(data.citations ?? []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell activeHref="/policy">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Clinical Decision &amp; Coverage RAG
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              CMS Policy &amp; FHIR Plan Copilot
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Ask coverage-rule questions and clinical protocols across CMS Medicare guidelines and live HL7 FHIR PlanDefinitions.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            CMS + FHIR Care Plans
          </span>
        </header>

        <ModuleGuide {...GUIDES.policy} />

        {/* Question Card */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => {
                  setQuestion(s);
                  void ask(s);
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  question === s
                    ? "border-teal-300 bg-teal-50 text-teal-800"
                    : "border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-slate-100"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void ask();
                }}
                placeholder="Ask about coverage rules or FHIR clinical care plans…"
              />
            </div>
            <button
              onClick={() => void ask()}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              <Scale className="h-4 w-4" />
              <span>{busy ? "Searching…" : "Ask Copilot"}</span>
            </button>
          </div>
        </section>

        {answer ? (
          <section className="rounded-2xl border border-teal-200/90 bg-white p-6 shadow-sm">
            <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Retrieved Policy &amp; Protocol Answer
            </h3>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {answer}
            </pre>
            <div className="mt-5 grid gap-3 sm:grid-cols-1">
              {citations.map((c, i) => (
                <div
                  key={c.policy_id + i}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {c.policy_id}
                      </span>
                      {c.source === "LIVE_HAPI_FHIR" ? (
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
                          FHIR PLAN
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          CMS Guideline
                        </span>
                      )}
                      <span className="text-slate-400 tabular-nums">
                        · score {c.score}
                      </span>
                    </div>
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                      >
                        <span>View FHIR Resource</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                  <div className="mt-1.5 font-semibold text-slate-800">
                    {c.title}
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-600">{c.snippet}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Indexed Knowledge Corpus ({chunks.length})
            </h3>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {chunks.filter((c) => c.source === "LIVE_HAPI_FHIR").length} Clinical Plans ·{" "}
              {chunks.filter((c) => c.source !== "LIVE_HAPI_FHIR").length} CMS
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {chunks.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 text-xs transition-colors hover:border-slate-300"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {c.policy_id}
                    </span>
                    {c.source === "LIVE_HAPI_FHIR" ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20">
                        FHIR PLAN
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        CMS
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 font-semibold text-slate-800">
                    {c.title}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-slate-500">
                  <span className="capitalize">{c.category.replace(/_/g, " ")}</span>
                  {c.url ? (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                    >
                      <span>FHIR Resource</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
