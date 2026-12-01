"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, ChevronUp, Sparkles } from "lucide-react";

export type ModuleGuideProps = {
  title: string;
  plainEnglish: string;
  whyItMatters: string;
  howItWorks?: string;
  nextStep?: { href: string; label: string; reason: string };
  terms?: Array<{ term: string; meaning: string }>;
  mockNote?: string;
  demoTip?: string;
};

export function ModuleGuide({
  title,
  plainEnglish,
  whyItMatters,
  howItWorks,
  nextStep,
  terms,
  mockNote,
  demoTip,
}: ModuleGuideProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white/90 shadow-xs overflow-hidden transition-all">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-gradient-to-r from-slate-50/90 via-white to-teal-50/30">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-600/20">
            <BookOpen className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                Workflow Guide · {title}
              </span>
              {mockNote ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  {mockNote}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              {plainEnglish}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {nextStep ? (
            <Link
              href={nextStep.href}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 ring-1 ring-inset ring-teal-600/20 transition-colors hover:bg-teal-100"
            >
              <span>{nextStep.label}</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <span>{expanded ? "Hide details" : "Details"}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Details */}
      {expanded ? (
        <div className="border-t border-slate-100 bg-slate-50/40 px-5 py-4 text-xs text-slate-700 space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Why it matters
              </p>
              <p className="mt-1.5 leading-relaxed text-slate-700">{whyItMatters}</p>
            </div>
            {howItWorks ? (
              <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  How it works
                </p>
                <p className="mt-1.5 leading-relaxed text-slate-700">{howItWorks}</p>
              </div>
            ) : null}
          </div>

          {demoTip ? (
            <div className="flex items-start gap-2 rounded-xl border border-teal-200/80 bg-teal-50/60 px-3.5 py-2.5 text-teal-900">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" />
              <p>
                <span className="font-semibold">Quick walkthrough tip: </span>
                {demoTip}
              </p>
            </div>
          ) : null}

          {terms?.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {terms.map((t) => (
                <div
                  key={t.term}
                  className="rounded-xl border border-slate-200/70 bg-white px-3.5 py-2.5"
                >
                  <dt className="font-semibold text-slate-900">{t.term}</dt>
                  <dd className="mt-0.5 text-slate-600 leading-relaxed">{t.meaning}</dd>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
