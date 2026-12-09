'use client';

import React, { useState } from 'react';
import { BookOpen, ExternalLink, Play, RotateCcw, RefreshCw, X } from 'lucide-react';
import { StatusBadge, formatDateTime } from './StatusBadge';
import { SCENARIO_GUIDES, ScenarioGuide } from './scenarioGuides';

interface ScenarioRow {
  id: string;
  scenario_number: number;
  title: string;
  category: string;
  description: string;
  expected_workflow_json: string;
  default_outcome: string;
  default_denial_category: string | null;
  status: string;
  last_claim_id: string | null;
  last_run_at: string | null;
}

interface ScenarioCenterProps {
  scenarios: ScenarioRow[];
  onRefresh: () => Promise<void>;
  onOpenClaim: (claimId: string) => void;
}

export default function ScenarioCenter({ scenarios, onRefresh, onOpenClaim }: ScenarioCenterProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [banner, setBanner] = useState<{ text: string; claimId?: string } | null>(null);
  const [guideScenario, setGuideScenario] = useState<ScenarioGuide | null>(null);

  const categories = ['all', ...Array.from(new Set(scenarios.map((s) => s.category)))];
  const filtered = categoryFilter === 'all' ? scenarios : scenarios.filter((s) => s.category === categoryFilter);

  async function runScenario(id: string) {
    setBusyId(id);
    setBanner(null);
    try {
      const res = await fetch('/api/rcm/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run', scenario_id: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to run scenario');
      await onRefresh();
      setBanner({ text: data.summary, claimId: data.claimId });
    } catch (err) {
      setBanner({ text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  async function resetScenario(id: string) {
    setBusyId(id);
    try {
      await fetch('/api/rcm/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_scenario', scenario_id: id }),
      });
      await onRefresh();
      setBanner({ text: 'Scenario reset cleanly.' });
    } finally {
      setBusyId(null);
    }
  }

  async function resetAll() {
    setBusyId('ALL');
    try {
      await fetch('/api/rcm/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_all' }),
      });
      await onRefresh();
      setBanner({ text: 'Entire demo database reset to initial seeded baseline.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-lg p-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">End-to-End Demo Scenario Center (15 Workflows)</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Load complete synthetic patients, payers, encounters, documents, and expected RCM outcomes on demand. All scenarios persist to SQLite and can be inspected or reset anytime.
          </p>
        </div>
        <button
          onClick={resetAll}
          disabled={busyId === 'ALL'}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busyId === 'ALL' ? 'animate-spin' : ''}`} />
          Reset All Demo Data
        </button>
      </div>

      {banner && (
        <div className="flex items-center justify-between gap-4 bg-teal-50 border border-teal-200 rounded-lg px-4 py-3 text-sm text-teal-900">
          <span>{banner.text}</span>
          {banner.claimId && (
            <button
              onClick={() => onOpenClaim(banner.claimId!)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              Inspect Claim Lifecycle
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Category Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === cat
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {cat === 'all' ? 'All 15 Scenarios' : cat}
          </button>
        ))}
      </div>

      {/* Scenarios Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.map((s) => {
          let steps: string[] = [];
          try {
            steps = JSON.parse(s.expected_workflow_json || '[]');
          } catch {
            steps = [];
          }
          const isBusy = busyId === s.id;

          return (
            <div key={s.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs text-slate-500 font-medium">
                    Scenario {String(s.scenario_number).padStart(2, '0')} · {s.category}
                  </div>
                  <StatusBadge status={s.status === 'executed' ? 'completed' : 'draft'} />
                </div>

                <h3 className="text-base font-semibold text-slate-900">{s.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{s.description}</p>

                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-500 mb-1.5">Expected Workflow Sequence</div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700">
                    {steps.map((step, i) => (
                      <React.Fragment key={step}>
                        <span>{step}</span>
                        {i < steps.length - 1 && <span className="text-slate-400">→</span>}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {s.last_run_at ? `Last run ${formatDateTime(s.last_run_at)}` : 'Ready to execute'}
                </div>

                <div className="flex items-center gap-2">
                  {s.last_claim_id && (
                    <>
                      <button
                        onClick={() => onOpenClaim(s.last_claim_id!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 whitespace-nowrap shrink-0"
                      >
                        Open Claim
                        <ExternalLink className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => resetScenario(s.id)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    </>
                  )}
                  {SCENARIO_GUIDES[s.scenario_number] && (
                    <button
                      onClick={() => setGuideScenario(SCENARIO_GUIDES[s.scenario_number])}
                      title="Step-by-Step Guide: Opens the sample data, click-by-click instructions, and plain-English sales script for this scenario."
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3 h-3" />
                      Step-by-Step Guide
                    </button>
                  )}
                  <button
                    onClick={() => runScenario(s.id)}
                    disabled={isBusy}
                    title="Run Demo: Automatically creates and executes this entire workflow in one click so you can inspect the result."
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3" />
                    {isBusy ? 'Running...' : 'Run Demo'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {guideScenario && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setGuideScenario(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                  Scenario {String(guideScenario.scenarioNumber).padStart(2, '0')} · Manual Walkthrough
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mt-0.5">{guideScenario.title}</h3>
                <p className="text-xs text-slate-600 mt-1">{guideScenario.goal}</p>
              </div>
              <button
                onClick={() => setGuideScenario(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100"
                aria-label="Close guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Sample Data to Enter
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                {guideScenario.sampleData.map((item) => (
                  <div key={item.label} className="text-xs">
                    <div className="font-medium text-slate-500">{item.label}</div>
                    <div className="text-slate-900 font-medium mt-0.5">{item.value}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Step-by-Step Instructions
              </h4>
              <ol className="space-y-2">
                {guideScenario.steps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-50 text-teal-700 font-semibold shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="bg-teal-50 border border-teal-200 rounded-lg p-3.5">
              <div className="text-xs font-semibold text-teal-800 mb-1">Presentation Script (Plain English)</div>
              <p className="text-xs text-teal-900 leading-relaxed">&ldquo;{guideScenario.presentationScript}&rdquo;</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
