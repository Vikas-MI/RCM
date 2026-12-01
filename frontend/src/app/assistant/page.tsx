"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ModuleGuide } from "@/components/learn/ModuleGuide";
import { GUIDES } from "@/components/learn/guideContent";
import { API_BASE } from "@/services/api";

type Roadmap = {
  eli5: string;
  modules: Array<{ id: string; name: string; status: string }>;
  disclaimer: string;
};

const PROMPTS = [
  "Why was Derrick Lin's MRI claim denied and what policy supports an appeal?",
  "Summarize eligibility and documents for Liam",
  "What modules are connected in this Smart RCM assistant?",
];

export default function AssistantPage() {
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [question, setQuestion] = useState(PROMPTS[0]);
  const [answer, setAnswer] = useState("");
  const [modules, setModules] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch(`${API_BASE}/assistant/roadmap`)
      .then((r) => r.json())
      .then(setRoadmap);
  }, []);

  async function ask(q = question) {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/assistant/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      setAnswer(data.answer ?? "");
      setModules(data.modules_used ?? []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell activeHref="/assistant">
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            Unified Intelligence
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Capstone · Smart RCM Assistant
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Cross-module clinical, eligibility, policy, and claims reasoning across the revenue cycle.
          </p>
        </header>

        <ModuleGuide {...GUIDES.assistant} />

        {roadmap ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roadmap.modules.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm shadow-xs"
              >
                <span className="font-semibold text-slate-800">{m.name}</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                  {m.status}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap gap-2">
            {PROMPTS.map((p) => (
              <button
                key={p}
                onClick={() => {
                  setQuestion(p);
                  void ask(p);
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  question === p
                    ? "border-teal-300 bg-teal-50 text-teal-800"
                    : "border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <input
              className="flex-1 min-w-[240px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 shadow-xs focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void ask();
              }}
            />
            <button
              onClick={() => void ask()}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>{busy ? "Thinking…" : "Ask Capstone"}</span>
            </button>
          </div>
        </section>

        {modules.length ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium">Modules consulted:</span>
            {modules.map((m) => (
              <span
                key={m}
                className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
              >
                {m}
              </span>
            ))}
          </div>
        ) : null}

        {answer ? (
          <section className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
            <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
              Assistant Response
            </h3>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
              {answer}
            </pre>
          </section>
        ) : null}

        {roadmap?.disclaimer ? (
          <p className="text-xs text-slate-400">{roadmap.disclaimer}</p>
        ) : null}
      </div>
    </AppShell>
  );
}
