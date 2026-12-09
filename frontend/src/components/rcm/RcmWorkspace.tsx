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
  Lock,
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
  { id: 'claims', label: 'Claims', icon: FileText },
  // { id: 'create', label: 'Create Claim', icon: FilePlus },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'denials', label: 'Denial & Appeal Workflow', icon: AlertTriangle },
  // { id: 'submissions', label: 'Submission Tracking', icon: Send },
  { id: 'payments', label: 'Payment & Recovery', icon: DollarSign },
  // { id: 'audit', label: 'Audit Trail', icon: History },
  // { id: 'config', label: 'Configuration', icon: Settings },
  { id: 'scenarios', label: 'Scenario Center', icon: PlaySquare },
];

export default function RcmWorkspace() {
  const [activeTab, setActiveTab] = useState<InternalTab>('overview');
  const [denialFlowStep, setDenialFlowStep] = useState<1 | 2 | 3>(1);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'Billing Specialist' | 'Compliance Lead' | 'HIPAA Auditor'>('Compliance Lead');
  const [phiMasked, setPhiMasked] = useState(false);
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
    if (tab === 'appeals') {
      setActiveTab('denials');
      setDenialFlowStep(2);
      return;
    }
    if (tab === 'review') {
      setActiveTab('denials');
      setDenialFlowStep(3);
      return;
    }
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

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <select
                value={userRole}
                onChange={(e) => setUserRole(e.target.value as 'Billing Specialist' | 'Compliance Lead' | 'HIPAA Auditor')}
                aria-label="RBAC Role"
                className="text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
              >
                <option value="Compliance Lead">Role: Compliance Lead</option>
                <option value="Billing Specialist">Role: Billing Specialist</option>
                <option value="HIPAA Auditor">Role: HIPAA Auditor (Read-Only)</option>
              </select>
            </div>
            <button
              onClick={() => setPhiMasked((v) => !v)}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                phiMasked
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
              title="Toggle HIPAA PHI Masking"
            >
              <Lock className="w-3 h-3" />
              {phiMasked ? 'PHI Masked (HIPAA)' : 'HIPAA Audit Active'}
            </button>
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
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { step: 1, label: '1. Denial Workbench' },
                          { step: 2, label: '2. AI Appeal Center' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.step}
                          type="button"
                          onClick={() => setDenialFlowStep(item.step)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                            denialFlowStep === item.step
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {denialFlowStep > 1 && (
                        <button
                          type="button"
                          onClick={() => setDenialFlowStep(1)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                        >
                          ← Back
                        </button>
                      )}
                      {denialFlowStep < 2 && (
                        <button
                          type="button"
                          onClick={() => setDenialFlowStep(2)}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                        >
                          Next →
                        </button>
                      )}
                    </div>
                  </div>

                  {denialFlowStep === 1 && (
                    <DenialWorkbench
                      onOpenClaim={openClaim}
                      onNavigateTab={switchTab}
                      onRefreshParent={loadBootstrap}
                    />
                  )}
                  {denialFlowStep === 2 && (
                    <AppealCenter onRefreshParent={loadBootstrap} onNavigateTab={switchTab} />
                  )}
                  {denialFlowStep === 3 && (
                    <HumanReviewQueue
                      onOpenClaim={openClaim}
                      onNavigateTab={switchTab}
                      onRefreshParent={loadBootstrap}
                    />
                  )}
                </div>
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
