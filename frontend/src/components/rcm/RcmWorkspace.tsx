'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  CheckSquare,
  DollarSign,
  FilePlus,
  FileText,
  FolderOpen,
  History,
  LayoutDashboard,
  PlaySquare,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { DashboardMetrics } from '@/lib/rcm/types';
import OverviewDashboard from './OverviewDashboard';
import ScenarioCenter from './ScenarioCenter';
import ClaimsLedger from './ClaimsLedger';
import ClaimDetailWorkspace from './ClaimDetailWorkspace';
import CreateClaimWizard from './CreateClaimWizard';
import DocumentsWorkspace from './DocumentsWorkspace';
import DenialWorkbench from './DenialWorkbench';
import AppealCenter from './AppealCenter';
import HumanReviewQueue from './HumanReviewQueue';
import SubmissionTracking from './SubmissionTracking';
import PaymentRecovery from './PaymentRecovery';
import AuditTrailView from './AuditTrailView';
import ConfigurationView from './ConfigurationView';

type InternalTab =
  | 'overview'
  | 'scenarios'
  | 'claims'
  | 'create'
  | 'documents'
  | 'denials'
  | 'appeals'
  | 'review'
  | 'submissions'
  | 'payments'
  | 'audit'
  | 'config';

const INTERNAL_TABS: Array<{ id: InternalTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'scenarios', label: 'Scenario Center', icon: PlaySquare },
  { id: 'claims', label: 'Claims', icon: FileText },
  { id: 'create', label: 'Create Claim', icon: FilePlus },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'denials', label: 'Denial Workbench', icon: AlertTriangle },
  { id: 'appeals', label: 'AI Appeal Center', icon: Sparkles },
  { id: 'review', label: 'Human Review', icon: CheckSquare },
  { id: 'submissions', label: 'Submission Tracking', icon: Send },
  { id: 'payments', label: 'Payment & Recovery', icon: DollarSign },
  { id: 'audit', label: 'Audit Trail', icon: History },
  { id: 'config', label: 'Configuration', icon: Settings },
];

export default function RcmWorkspace() {
  const [activeTab, setActiveTab] = useState<InternalTab>('overview');
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<{
    metrics: DashboardMetrics;
    claims: Array<Record<string, unknown>>;
    patients: Array<Record<string, unknown>>;
    payers: Array<Record<string, unknown>>;
    policies: Array<Record<string, unknown>>;
    providers: Array<Record<string, unknown>>;
    encounters: Array<Record<string, unknown>>;
    payerPolicies: Array<Record<string, unknown>>;
    scenarios: Array<Record<string, unknown>>;
    settings: Array<Record<string, unknown>>;
    geminiConfigured: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/rcm/bootstrap', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load workspace');
      setBootstrap(data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/bootstrap', { cache: 'no-store' })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!mounted) return;
        if (!ok) setError(data.error || 'Failed to load workspace');
        else {
          setBootstrap(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (mounted) setError((err as Error).message);
      });
    return () => {
      mounted = false;
    };
  }, []);

  function openClaim(claimId: string) {
    setSelectedClaimId(claimId);
    setActiveTab('claims');
  }

  function switchTab(tab: string) {
    setSelectedClaimId(null);
    setActiveTab(tab as InternalTab);
  }

  const activeTabMeta = INTERNAL_TABS.find((t) => t.id === activeTab);

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* MAIN WORKSPACE CANVAS */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left, Demo Indicator + Primary CTA on Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <span className="font-semibold text-slate-900 whitespace-nowrap">AI Claims & Denial Management</span>
            <span className="text-slate-400">/</span>
            <span className="text-slate-600 truncate">
              {selectedClaimId ? 'Claim 360° Workspace' : activeTabMeta?.label || 'Overview'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-block text-xs text-slate-500 whitespace-nowrap">
              Simulated Demo Environment · Synthetic Data Only
            </span>
            <button
              onClick={() => switchTab('create')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus className="w-3.5 h-3.5" />
              Create Claim
            </button>
          </div>
        </header>

        {/* Internal Module Sub-Navigation Bar */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 overflow-x-auto shrink-0">
          <nav className="flex items-center gap-1 py-2">
            {INTERNAL_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const badgeCount =
                tab.id === 'review'
                  ? bootstrap?.metrics.awaitingHumanApproval
                  : tab.id === 'denials'
                    ? bootstrap?.metrics.deniedClaims
                    : undefined;

              return (
                <button
                  key={tab.id}
                  onClick={() => switchTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-teal-50 text-teal-800 border border-teal-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {badgeCount !== undefined && badgeCount > 0 && (
                    <span className="font-mono text-[11px] text-amber-700 font-semibold">({badgeCount})</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Main Viewport */}
        <main className="flex-1 p-5 sm:p-6 max-w-[1440px] w-full mx-auto">
          {error && (
            <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-800 text-xs px-4 py-3 rounded-lg">
              {error}
            </div>
          )}

          {!bootstrap ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
              Initializing AI Claims & Denial Management workspace...
            </div>
          ) : (
            <motion.div
              key={`${activeTab}-${selectedClaimId || 'list'}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'overview' && (
                <OverviewDashboard metrics={bootstrap.metrics} onNavigate={switchTab} />
              )}

              {activeTab === 'scenarios' && (
                <ScenarioCenter
                  scenarios={bootstrap.scenarios as never}
                  onRefresh={loadBootstrap}
                  onOpenClaim={openClaim}
                />
              )}

              {activeTab === 'claims' && !selectedClaimId && (
                <ClaimsLedger
                  claims={bootstrap.claims as never}
                  payers={bootstrap.payers as never}
                  onOpenClaim={openClaim}
                  onCreateNew={() => switchTab('create')}
                />
              )}

              {activeTab === 'claims' && selectedClaimId && (
                <ClaimDetailWorkspace
                  claimId={selectedClaimId}
                  onBack={() => setSelectedClaimId(null)}
                  onRefreshParent={loadBootstrap}
                  onNavigateTab={switchTab}
                  onOpenClaim={openClaim}
                />
              )}

              {activeTab === 'create' && (
                <CreateClaimWizard
                  patients={bootstrap.patients}
                  payers={bootstrap.payers}
                  policies={bootstrap.policies}
                  providers={bootstrap.providers}
                  encounters={bootstrap.encounters}
                  onRefresh={loadBootstrap}
                  onOpenClaim={openClaim}
                />
              )}

              {activeTab === 'documents' && (
                <DocumentsWorkspace claims={bootstrap.claims} onRefreshParent={loadBootstrap} />
              )}

              {activeTab === 'denials' && (
                <DenialWorkbench
                  onOpenClaim={openClaim}
                  onNavigateTab={switchTab}
                  onRefreshParent={loadBootstrap}
                />
              )}

              {activeTab === 'appeals' && (
                <AppealCenter onRefreshParent={loadBootstrap} onNavigateTab={switchTab} />
              )}

              {activeTab === 'review' && (
                <HumanReviewQueue
                  onOpenClaim={openClaim}
                  onNavigateTab={switchTab}
                  onRefreshParent={loadBootstrap}
                />
              )}

              {activeTab === 'submissions' && (
                <SubmissionTracking onOpenClaim={openClaim} onRefreshParent={loadBootstrap} />
              )}

              {activeTab === 'payments' && (
                <PaymentRecovery
                  claims={bootstrap.claims}
                  onOpenClaim={openClaim}
                  onRefreshParent={loadBootstrap}
                />
              )}

              {activeTab === 'audit' && <AuditTrailView onOpenClaim={openClaim} />}

              {activeTab === 'config' && (
                <ConfigurationView
                  payers={bootstrap.payers}
                  payerPolicies={bootstrap.payerPolicies}
                  providers={bootstrap.providers}
                  settings={bootstrap.settings}
                  geminiConfigured={bootstrap.geminiConfigured}
                  onRefresh={loadBootstrap}
                />
              )}
            </motion.div>
          )}
        </main>
      </div>
    </div>
  );
}
