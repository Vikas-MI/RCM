'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

export function formatMoney(val: unknown): string {
  const num = Number(val || 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(num);
}

export function formatDateTime(iso: unknown): string {
  if (!iso) return '—';
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StatusBadge({ status }: { status: string }) {
  const s = (status || 'draft').toLowerCase();

  let style = 'bg-slate-100 text-slate-700 border-slate-200';
  let Icon = FileEdit;

  if (['paid', 'approved', 'appeal_approved', 'reconciled', 'closed', 'accepted', 'scrubbed_pass', 'succeeded', 'passed', 'completed', 'active'].includes(s)) {
    style = 'bg-emerald-50 text-emerald-800 border-emerald-200';
    Icon = CheckCircle2;
  } else if (['partially_paid', 'appeal_partially_approved', 'pending', 'awaiting_human_approval', 'approved_for_resubmission', 'submitted', 'resubmitted', 'additional_info_requested', 'analyzed', 'more_info_requested', 'escalated', 'edited_and_approved'].includes(s)) {
    style = 'bg-amber-50 text-amber-800 border-amber-200';
    Icon = Clock;
  } else if (['denied', 'rejected', 'appeal_rejected', 'scrubbed_fail', 'technical_failure', 'failed', 'inactive', 'blocked_duplicate'].includes(s)) {
    style = 'bg-rose-50 text-rose-800 border-rose-200';
    Icon = s === 'technical_failure' || s === 'failed' ? ShieldAlert : XCircle;
  } else if (['detected', 'corrected_draft', 'appeal_drafted'].includes(s)) {
    style = 'bg-teal-50 text-teal-800 border-teal-200';
    Icon = Send;
  } else if (s === 'warning') {
    style = 'bg-amber-50 text-amber-800 border-amber-200';
    Icon = AlertTriangle;
  }

  const label = s.replace(/_/g, ' ');

  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap shrink-0 capitalize ${style}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
