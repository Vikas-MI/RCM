import type { ReactNode } from "react";

export function StatCard({
  label,
  value,
  hint,
  accent = "teal",
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: "teal" | "emerald" | "sky" | "amber" | "rose" | "indigo";
  icon?: ReactNode;
}) {
  const accentRing = {
    teal: "bg-teal-50 text-teal-600 ring-teal-600/15",
    emerald: "bg-emerald-50 text-emerald-600 ring-emerald-600/15",
    sky: "bg-sky-50 text-sky-600 ring-sky-600/15",
    amber: "bg-amber-50 text-amber-600 ring-amber-600/15",
    rose: "bg-rose-50 text-rose-600 ring-rose-600/15",
    indigo: "bg-indigo-50 text-indigo-600 ring-indigo-600/15",
  }[accent];

  return (
    <div className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {label}
        </p>
        {icon ? (
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${accentRing}`}
          >
            {icon}
          </div>
        ) : null}
      </div>
      <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
        {value}
      </p>
      {hint ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}
