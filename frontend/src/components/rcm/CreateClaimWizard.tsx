'use client';

import React, { useState } from 'react';
import { CheckCircle2, Plus, Trash2, ShieldCheck, Send } from 'lucide-react';
import { ScrubResult } from '@/lib/rcm/types';
import { formatMoney } from './StatusBadge';

interface CreateClaimWizardProps {
  patients: Array<Record<string, unknown>>;
  payers: Array<Record<string, unknown>>;
  policies: Array<Record<string, unknown>>;
  providers: Array<Record<string, unknown>>;
  encounters: Array<Record<string, unknown>>;
  onRefresh: () => Promise<void>;
  onOpenClaim: (claimId: string) => void;
}

export default function CreateClaimWizard({
  patients,
  payers,
  policies,
  providers,
  encounters,
  onRefresh,
  onOpenClaim,
}: CreateClaimWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Step 1: Patient
  const [selectedPatientId, setSelectedPatientId] = useState<string>(String(patients[0]?.id || ''));
  const [patForm, setPatForm] = useState({
    first_name: 'Jordan',
    last_name: 'Ellison',
    dob: '1982-06-14',
    gender: 'Female',
    address_line1: '1040 Oakridge Blvd',
    city: 'Austin',
    state: 'TX',
    zip: '78704',
    phone: '(512) 555-0148',
    email: 'jordan.ellison@synthetic.example',
  });

  // Step 2: Insurance Policy
  const patientPolicies = policies.filter((p) => p.patient_id === selectedPatientId);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>(String(patientPolicies[0]?.id || policies[0]?.id || ''));
  const [secondaryPolicyId, setSecondaryPolicyId] = useState<string>('');
  const [polForm, setPolForm] = useState({
    payer_id: String(payers[0]?.id || 'pay_aetna'),
    priority: 'primary',
    member_id: 'MEM48291045',
    group_number: 'GRP-88420',
    coverage_start: '2026-01-01',
    coverage_end: '2026-12-31',
    copay_amount: 30,
    deductible_remaining: 100,
    coinsurance_pct: 20,
    status: 'active',
  });

  // Step 3: Provider & Encounter
  const [selectedProviderId, setSelectedProviderId] = useState<string>(String(providers[0]?.id || ''));
  const patientEncounters = encounters.filter((e) => e.patient_id === selectedPatientId);
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>(String(patientEncounters[0]?.id || ''));
  const [encForm, setEncForm] = useState({
    date_of_service: '2026-11-18',
    place_of_service: '11',
    primary_diagnosis: 'M54.16',
    secondary_diagnoses: 'M51.26',
    procedure_summary: 'MRI Lumbar Spine without contrast for persistent radiculopathy',
    clinical_notes:
      'Patient has 8 weeks of progressive lumbar radiculopathy failing physical therapy and NSAIDs. Neuro exam demonstrates positive straight leg raise.',
    authorization_number: 'AUTH-2026-99102',
  });

  // Step 4: Claim Builder
  const [claimFormat, setClaimFormat] = useState<'CMS-1500' | 'UB-04'>('CMS-1500');
  const [icd10Input, setIcd10Input] = useState('M54.16, M51.26');
  const [authNumber, setAuthNumber] = useState('AUTH-2026-99102');
  const [lineItems, setLineItems] = useState([
    {
      cpt_code: '72148',
      modifiers: '',
      diagnosis_pointers: 'A',
      description: 'MRI lumbar spine without contrast',
      units: 1,
      charge_amount: 1450,
    },
  ]);

  const [createdClaimId, setCreatedClaimId] = useState<string | null>(null);
  const [scrubResult, setScrubResult] = useState<ScrubResult | null>(null);
  const [submitOutcome, setSubmitOutcome] = useState('claim_accepted');

  async function handleCreatePatient(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/rcm/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: 'patient', data: patForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await onRefresh();
      setSelectedPatientId(data.id);
      setMessage(`Synthetic patient ${patForm.first_name} ${patForm.last_name} (${data.patient_code}) created.`);
      setStep(2);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPatientId) return setMessage('Please select or create a patient first.');
    setBusy(true);
    setMessage(null);
    try {
      const pat = patients.find((p) => p.id === selectedPatientId);
      const res = await fetch('/api/rcm/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: 'insurance_policy',
          data: {
            ...polForm,
            patient_id: selectedPatientId,
            subscriber_name: pat ? `${pat.first_name} ${pat.last_name}` : 'Self',
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await onRefresh();
      if (polForm.priority === 'primary') setSelectedPolicyId(data.id);
      else setSecondaryPolicyId(data.id);
      setMessage(`Insurance policy ${polForm.member_id} added.`);
      if (polForm.priority === 'primary') setStep(3);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateEncounter(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPatientId) return setMessage('Select a patient first.');
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/rcm/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: 'encounter',
          data: {
            ...encForm,
            patient_id: selectedPatientId,
            provider_id: selectedProviderId,
            secondary_diagnoses: encForm.secondary_diagnoses.split(',').map((s) => s.trim()).filter(Boolean),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await onRefresh();
      setSelectedEncounterId(data.id);
      setIcd10Input([encForm.primary_diagnosis, encForm.secondary_diagnoses].filter(Boolean).join(', '));
      setAuthNumber(encForm.authorization_number);
      setMessage(`Encounter ${data.encounter_code} created.`);
      setStep(4);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateClaimAndScrub() {
    const activePol = policies.find((p) => p.id === selectedPolicyId) || patientPolicies[0];
    const activeEnc = encounters.find((e) => e.id === selectedEncounterId) || patientEncounters[0];
    if (!selectedPatientId || !activePol || !activeEnc) {
      return setMessage('Ensure Patient, Primary Insurance Policy, and Encounter are selected.');
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/rcm/claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_id: selectedPatientId,
          insurance_policy_id: activePol.id,
          secondary_policy_id: secondaryPolicyId || null,
          payer_id: activePol.payer_id,
          provider_id: selectedProviderId,
          billing_provider_id: selectedProviderId,
          encounter_id: activeEnc.id,
          claim_format: claimFormat,
          place_of_service: activeEnc.place_of_service || (claimFormat === 'UB-04' ? '21' : '11'),
          date_of_service: activeEnc.date_of_service || encForm.date_of_service,
          icd10_codes: icd10Input,
          authorization_number: authNumber,
          line_items: lineItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // Immediately run 13-point scrub
      const scrubRes = await fetch(`/api/rcm/claims/${data.id}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scrub' }),
      });
      const scrubData = await scrubRes.json();
      setCreatedClaimId(data.id);
      setScrubResult(scrubData.scrub);
      await onRefresh();
      setMessage(`Claim ${data.claim_number} created and scrubbed.`);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitCreatedClaim() {
    if (!createdClaimId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/rcm/claims/${createdClaimId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit', configured_outcome: submitOutcome }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await onRefresh();
      onOpenClaim(createdClaimId);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const totalBilled = lineItems.reduce((s, l) => s + Number(l.units || 1) * Number(l.charge_amount || 0), 0);

  return (
    <div className="space-y-5">
      {/* Stepper Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">End-to-End Claim Creation & Scrubbing Wizard</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Start from zero: create a synthetic patient, add primary/secondary insurance, document clinical encounter, build CMS-1500/UB-04 claim, and run scrubbing.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {[
              { id: 1, label: '1. Patient' },
              { id: 2, label: '2. Insurance' },
              { id: 3, label: '3. Encounter' },
              { id: 4, label: '4. Claim & Scrub' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setStep(s.id as 1 | 2 | 3 | 4)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
                  step === s.id
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {message && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-3 rounded-lg flex items-center justify-between">
          <span>{message}</span>
          {createdClaimId && (
            <button onClick={() => onOpenClaim(createdClaimId)} className="font-semibold underline">
              Open Claim Detail
            </button>
          )}
        </div>
      )}

      {/* STEP 1: PATIENT */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Select Existing Synthetic Patient</h3>
            <select
              value={selectedPatientId}
              onChange={(e) => {
                setSelectedPatientId(e.target.value);
                const pol = policies.find((p) => p.patient_id === e.target.value);
                if (pol) setSelectedPolicyId(String(pol.id));
                const enc = encounters.find((en) => en.patient_id === e.target.value);
                if (enc) setSelectedEncounterId(String(enc.id));
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            >
              {patients.map((p) => (
                <option key={String(p.id)} value={String(p.id)}>
                  {String(p.first_name)} {String(p.last_name)} ({String(p.patient_code)}) · DOB {String(p.dob)}
                </option>
              ))}
            </select>
            <div className="flex justify-end">
              <button
                onClick={() => setStep(2)}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Continue with Selected Patient →
              </button>
            </div>
          </div>

          <form onSubmit={handleCreatePatient} className="hidden bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Or Create New Synthetic Patient</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">First Name</label>
                <input value={patForm.first_name} onChange={(e) => setPatForm({ ...patForm, first_name: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Last Name</label>
                <input value={patForm.last_name} onChange={(e) => setPatForm({ ...patForm, last_name: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Date of Birth</label>
                <input type="date" value={patForm.dob} onChange={(e) => setPatForm({ ...patForm, dob: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Gender</label>
                <select value={patForm.gender} onChange={(e) => setPatForm({ ...patForm, gender: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded">
                  <option>Female</option>
                  <option>Male</option>
                  <option>Other</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Street Address</label>
                <input value={patForm.address_line1} onChange={(e) => setPatForm({ ...patForm, address_line1: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">City / State / ZIP</label>
                <div className="flex gap-1.5">
                  <input value={patForm.city} onChange={(e) => setPatForm({ ...patForm, city: e.target.value })} className="w-1/2 px-2 py-2 border border-slate-300 rounded" />
                  <input value={patForm.state} onChange={(e) => setPatForm({ ...patForm, state: e.target.value })} className="w-1/4 px-2 py-2 border border-slate-300 rounded" />
                  <input value={patForm.zip} onChange={(e) => setPatForm({ ...patForm, zip: e.target.value })} className="w-1/4 px-2 py-2 border border-slate-300 rounded" />
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Phone</label>
                <input value={patForm.phone} onChange={(e) => setPatForm({ ...patForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800">
                {busy ? 'Creating...' : 'Create Synthetic Patient'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STEP 2: INSURANCE & PAYER */}
      {step === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Select Patient Insurance Policies</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Primary Insurance Policy</label>
                <select value={selectedPolicyId} onChange={(e) => setSelectedPolicyId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded">
                  {patientPolicies.length === 0 && <option value="">No policies yet — create one on the right</option>}
                  {patientPolicies.map((pol) => (
                    <option key={String(pol.id)} value={String(pol.id)}>
                      {String(pol.payer_name)} · {String(pol.member_id)} ({String(pol.priority)} / {String(pol.status)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="hidden">
                <label className="block text-slate-600 mb-1">Secondary Insurance (Optional)</label>
                <select value={secondaryPolicyId} onChange={(e) => setSecondaryPolicyId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded">
                  <option value="">None</option>
                  {patientPolicies.map((pol) => (
                    <option key={String(pol.id)} value={String(pol.id)}>
                      {String(pol.payer_name)} · {String(pol.member_id)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setStep(3)}
                disabled={patientPolicies.length === 0}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40"
              >
                Continue to Encounter →
              </button>
            </div>
          </div>

          <form onSubmit={handleCreatePolicy} className="hidden bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Add Mock Insurance Policy</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Simulated Payer</label>
                <select value={polForm.payer_id} onChange={(e) => setPolForm({ ...polForm, payer_id: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded">
                  {payers.map((py) => (
                    <option key={String(py.id)} value={String(py.id)}>
                      {String(py.name)} ({String(py.plan_type)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Priority</label>
                <select value={polForm.priority} onChange={(e) => setPolForm({ ...polForm, priority: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded">
                  <option value="primary">Primary</option>
                  <option value="secondary">Secondary</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Member ID</label>
                <input value={polForm.member_id} onChange={(e) => setPolForm({ ...polForm, member_id: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Group Number</label>
                <input value={polForm.group_number} onChange={(e) => setPolForm({ ...polForm, group_number: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Coverage Start</label>
                <input type="date" value={polForm.coverage_start} onChange={(e) => setPolForm({ ...polForm, coverage_start: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Coverage End</label>
                <input type="date" value={polForm.coverage_end} onChange={(e) => setPolForm({ ...polForm, coverage_end: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Status</label>
                <select value={polForm.status} onChange={(e) => setPolForm({ ...polForm, status: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded">
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Copay ($)</label>
                <input type="number" value={polForm.copay_amount} onChange={(e) => setPolForm({ ...polForm, copay_amount: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800">
                {busy ? 'Saving...' : 'Add Insurance Policy'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STEP 3: PROVIDER & ENCOUNTER */}
      {step === 3 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Select Provider & Existing Encounter</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Rendering / Billing Provider</label>
                <select value={selectedProviderId} onChange={(e) => setSelectedProviderId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded">
                  {providers.map((pr) => (
                    <option key={String(pr.id)} value={String(pr.id)}>
                      {String(pr.name)} · NPI {String(pr.npi)} ({String(pr.specialty)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Patient Encounter</label>
                <select
                  value={selectedEncounterId}
                  onChange={(e) => {
                    setSelectedEncounterId(e.target.value);
                    const enc = encounters.find((en) => en.id === e.target.value);
                    if (enc) {
                      setAuthNumber(String(enc.authorization_number || ''));
                      setIcd10Input(String(enc.primary_diagnosis || ''));
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded"
                >
                  {patientEncounters.length === 0 && <option value="">No encounters for patient — create one on the right</option>}
                  {patientEncounters.map((en) => (
                    <option key={String(en.id)} value={String(en.id)}>
                      {String(en.encounter_code)} {String(en.date_of_service)} — {String(en.clinical_notes || en.primary_diagnosis)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setStep(4)}
                disabled={patientEncounters.length === 0}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40"
              >
                Continue to Claim Builder →
              </button>
            </div>
          </div>

          <form onSubmit={handleCreateEncounter} className="hidden bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Clinical Encounter</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Date of Service</label>
                <input type="date" value={encForm.date_of_service} onChange={(e) => setEncForm({ ...encForm, date_of_service: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Place of Service (POS)</label>
                <select value={encForm.place_of_service} onChange={(e) => setEncForm({ ...encForm, place_of_service: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded">
                  <option value="11">11 - Office</option>
                  <option value="22">22 - On Campus Outpatient Hospital</option>
                  <option value="21">21 - Inpatient Hospital</option>
                  <option value="24">24 - Ambulatory Surgical Center</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Primary ICD-10</label>
                <input value={encForm.primary_diagnosis} onChange={(e) => setEncForm({ ...encForm, primary_diagnosis: e.target.value })} required className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Prior Auth Number</label>
                <div className="flex items-center gap-2">
                  <input
                    value={encForm.authorization_number}
                    onChange={(e) => setEncForm({ ...encForm, authorization_number: e.target.value })}
                    placeholder="Optional or click 278 Check"
                    className="w-full px-3 py-2 border border-slate-300 rounded font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const code = encForm.authorization_number.trim() || `AUTH-278-${Math.floor(10000 + Math.random() * 90000)}`;
                      setEncForm({ ...encForm, authorization_number: code });
                    }}
                    title="X12 278 Prior Auth Check: Asks the insurer before treatment if they approve this procedure, and fills in an AUTH number."
                    className="px-2.5 py-2 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 whitespace-nowrap shrink-0"
                  >
                    Run 278 Check
                  </button>
                </div>
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Clinical Notes</label>
                <textarea rows={3} value={encForm.clinical_notes} onChange={(e) => setEncForm({ ...encForm, clinical_notes: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded" />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800">
                {busy ? 'Creating...' : 'Create Encounter'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STEP 4: CLAIM BUILDER & SCRUBBING */}
      {step === 4 && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">CMS-1500 / UB-04 Claim Builder</h3>
              <div className="flex items-center gap-2 text-xs">
                <button
                  onClick={() => setClaimFormat('CMS-1500')}
                  title="CMS-1500 Professional: Used by doctors, clinics, and outpatient specialists (e.g. office visits, MRIs). Click to bill as a professional claim."
                  className={`px-3 py-1.5 rounded border font-medium ${claimFormat === 'CMS-1500' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}
                >
                  CMS-1500 Professional
                </button>
                <button
                  onClick={() => setClaimFormat('UB-04')}
                  title="UB-04 Institutional: Used by hospitals and inpatient/outpatient facilities for room, board, and facility charges. Click to bill as a hospital claim."
                  className={`px-3 py-1.5 rounded border font-medium ${claimFormat === 'UB-04' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}
                >
                  UB-04 Institutional
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">ICD-10 Diagnosis Codes (comma separated)</label>
                <input value={icd10Input} onChange={(e) => setIcd10Input(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Prior Authorization # (Box 23)</label>
                <input value={authNumber} onChange={(e) => setAuthNumber(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Auto-Calculated Total Billed</label>
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(totalBilled)}
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Service Line Items (Box 24)</span>
                <button
                  type="button"
                  onClick={() =>
                    setLineItems([
                      ...lineItems,
                      { cpt_code: '99214', modifiers: '25', diagnosis_pointers: 'A', description: 'Follow-up evaluation', units: 1, charge_amount: 210 },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Service Line
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">CPT/HCPCS</th>
                      <th className="py-2 px-3">Modifiers</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3 w-20">Units</th>
                      <th className="py-2 px-3 w-28">Charge ($)</th>
                      <th className="py-2 px-3 w-28 text-right">Line Total</th>
                      <th className="py-2 px-3 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {lineItems.map((l, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            value={l.cpt_code}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].cpt_code = e.target.value;
                              setLineItems(next);
                            }}
                            className="w-24 px-2 py-1.5 border border-slate-300 rounded font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={l.modifiers}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].modifiers = e.target.value;
                              setLineItems(next);
                            }}
                            placeholder="25, 59"
                            className="w-20 px-2 py-1.5 border border-slate-300 rounded font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={l.description}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].description = e.target.value;
                              setLineItems(next);
                            }}
                            className="w-full px-2 py-1.5 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={1}
                            value={l.units}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].units = Number(e.target.value);
                              setLineItems(next);
                            }}
                            className="w-16 px-2 py-1.5 border border-slate-300 rounded font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={l.charge_amount}
                            onChange={(e) => {
                              const next = [...lineItems];
                              next[idx].charge_amount = Number(e.target.value);
                              setLineItems(next);
                            }}
                            className="w-24 px-2 py-1.5 border border-slate-300 rounded font-mono"
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-medium">
                          {formatMoney(Number(l.units || 1) * Number(l.charge_amount || 0))}
                        </td>
                        <td className="p-2 text-right">
                          {lineItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLineItems(lineItems.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                onClick={handleCreateClaimAndScrub}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {busy ? 'Creating & Scrubbing...' : 'Create Claim & Run 13-Point Scrub'}
              </button>
            </div>
          </div>

          {scrubResult && createdClaimId && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className={`w-5 h-5 ${scrubResult.passed ? 'text-emerald-600' : 'text-rose-600'}`} />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Scrub Result: {scrubResult.passed ? 'Passed — Ready for Submission' : `Failed (${scrubResult.error_count} error(s))`}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={submitOutcome}
                    onChange={(e) => setSubmitOutcome(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="claim_accepted">Simulate: Claim Accepted (277CA)</option>
                    <option value="claim_rejected">Simulate: Pre-Adjudication Reject</option>
                    <option value="pending">Simulate: Pended by Payer</option>
                    <option value="technical_timeout">Simulate: 504 Technical Timeout</option>
                  </select>
                  <button
                    onClick={handleSubmitCreatedClaim}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Submit to Mock Payer
                  </button>
                  <button
                    onClick={() => onOpenClaim(createdClaimId)}
                    className="px-3 py-2 text-xs font-medium text-teal-700 border border-teal-200 bg-teal-50 rounded-md"
                  >
                    Edit / Inspect Claim
                  </button>
                </div>
              </div>

              <div className="hidden divide-y divide-slate-200 border border-slate-200 rounded-md text-xs">
                {scrubResult.checks.map((chk, idx) => (
                  <div key={idx} className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-slate-700 mr-2">{chk.rule_code}</span>
                      <span className="font-medium text-slate-900">{chk.category}:</span>{' '}
                      <span className="text-slate-600">{chk.message}</span>
                      {chk.severity !== 'pass' && (
                        <div className="text-amber-700 mt-1">Recommendation: {chk.recommendation}</div>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-medium uppercase text-[11px] shrink-0 ${
                        chk.severity === 'pass'
                          ? 'bg-emerald-50 text-emerald-700'
                          : chk.severity === 'warning'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {chk.severity}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
