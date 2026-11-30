"use client";

import { useEffect, useState } from "react";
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
        <header>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-semibold">CMS Policy & FHIR Plan Copilot (RAG)</h2>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              Live HAPI FHIR + CMS
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Ask coverage-rule questions and clinical protocols. Retrieves across synthetic CMS Medicare rules and live HL7 FHIR PlanDefinitions from HAPI FHIR.
          </p>
        </header>
        <ModuleGuide {...GUIDES.policy} />

        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => {
                setQuestion(s);
                void ask(s);
              }}
              className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-50"
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about coverage rules or FHIR clinical care plans…"
          />
          <button
            onClick={() => void ask()}
            disabled={busy}
            className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? "Searching…" : "Ask"}
          </button>
        </div>

        {answer ? (
          <section className="rounded-xl border border-teal-200 bg-teal-50/40 p-5">
            <h3 className="text-sm font-semibold">Answer</h3>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-slate-800">
              {answer}
            </pre>
            <div className="mt-4 space-y-2">
              {citations.map((c, i) => (
                <div
                  key={c.policy_id + i}
                  className="rounded-md bg-white p-3 text-xs shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{c.policy_id}</span>
                      {c.source === "LIVE_HAPI_FHIR" ? (
                        <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                          LIVE HAPI FHIR
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          CMS Guideline
                        </span>
                      )}
                      <span className="text-slate-400">· score {c.score}</span>
                    </div>
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-teal-600 hover:underline"
                      >
                        View FHIR Resource ↗
                      </a>
                    ) : null}
                  </div>
                  <div className="mt-1 font-medium text-slate-700">{c.title}</div>
                  <p className="mt-1 text-slate-600">{c.snippet}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">
              Corpus Chunks ({chunks.length}) — CMS Medicare & Live HL7 FHIR PlanDefinitions
            </h3>
            <span className="text-xs text-slate-500">
              {chunks.filter((c) => c.source === "LIVE_HAPI_FHIR").length} Live FHIR ·{" "}
              {chunks.filter((c) => c.source !== "LIVE_HAPI_FHIR").length} CMS
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {chunks.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{c.policy_id}</span>
                    {c.source === "LIVE_HAPI_FHIR" ? (
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        LIVE HAPI FHIR
                      </span>
                    ) : (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-medium text-slate-700">
                        CMS
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-medium text-slate-800">{c.title}</div>
                </div>
                <div className="mt-2 flex items-center justify-between text-slate-500">
                  <span className="capitalize">{c.category.replace("_", " ")}</span>
                  {c.url ? (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-teal-600 hover:underline"
                    >
                      HAPI FHIR ↗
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
