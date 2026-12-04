'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Save, Upload } from 'lucide-react';
import { DocumentType } from '@/lib/rcm/types';
import { StatusBadge, formatDateTime } from './StatusBadge';

interface DocumentsWorkspaceProps {
  claims: Array<Record<string, unknown>>;
  onRefreshParent: () => Promise<void>;
}

const DOC_TYPES: DocumentType[] = [
  'CMS-1500',
  'UB-04',
  'EOB',
  'ERA-835',
  'Denial Letter',
  'Clinical Notes',
  'Medical Records',
  'Prior Authorization',
  'Supporting Document',
];

export default function DocumentsWorkspace({ claims, onRefreshParent }: DocumentsWorkspaceProps) {
  const [docs, setDocs] = useState<Array<Record<string, unknown>>>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Upload form
  const [uploadClaimId, setUploadClaimId] = useState<string>(String(claims[0]?.id || ''));
  const [uploadType, setUploadType] = useState<DocumentType>('Clinical Notes');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadText, setUploadText] = useState('');
  const [uploadFile, setUploadFile] = useState<{ name: string; mime: string; size: number; dataUrl?: string } | null>(null);

  // Manual extraction edit state
  const [editedFields, setEditedFields] = useState<Record<string, { value: string; confidence: number }>>({});

  const applyDocFields = useCallback((doc: Record<string, unknown> | undefined) => {
    if (doc && doc.extraction) {
      try {
        const ext = doc.extraction as Record<string, unknown>;
        setEditedFields(JSON.parse(String(ext.extracted_fields_json || '{}')));
      } catch {
        setEditedFields({});
      }
    } else {
      setEditedFields({});
    }
  }, []);

  const loadDocs = useCallback(async () => {
    const res = await fetch('/api/rcm/documents');
    const json = await res.json();
    const list = (json.documents || []) as Array<Record<string, unknown>>;
    setDocs(list);
    const chosen = list.find((d) => d.id === selectedDocId) || list[0];
    if (chosen) {
      if (!selectedDocId) setSelectedDocId(String(chosen.id));
      applyDocFields(chosen);
    }
  }, [selectedDocId, applyDocFields]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rcm/documents')
      .then((res) => res.json())
      .then((json) => {
        if (!mounted) return;
        const list = (json.documents || []) as Array<Record<string, unknown>>;
        setDocs(list);
        if (list.length > 0) {
          setSelectedDocId(String(list[0].id));
          applyDocFields(list[0]);
        }
      });
    return () => {
      mounted = false;
    };
  }, [applyDocFields]);

  const selectedDoc = docs.find((d) => d.id === selectedDocId) || docs[0];

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadTitle(f.name.replace(/\.[^/.]+$/, ''));
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setUploadFile({
        name: f.name,
        mime: f.type || 'application/octet-stream',
        size: f.size,
        dataUrl: f.type.startsWith('image/') || f.type === 'application/pdf' ? result : undefined,
      });
      if (f.type.startsWith('text/')) {
        setUploadText(result);
      }
    };
    if (f.type.startsWith('text/')) reader.readAsText(f);
    else reader.readAsDataURL(f);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const claim = claims.find((c) => c.id === uploadClaimId);
      const res = await fetch('/api/rcm/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim_id: uploadClaimId || null,
          patient_id: claim?.patient_id || null,
          encounter_id: claim?.encounter_id || null,
          doc_type: uploadType,
          title: uploadTitle || `${uploadType} Document`,
          file_name: uploadFile?.name || `${uploadType.toLowerCase().replace(/\s+/g, '_')}.pdf`,
          mime_type: uploadFile?.mime || 'application/pdf',
          file_size: uploadFile?.size || uploadText.length || 512,
          content_text:
            uploadText ||
            `Synthetic ${uploadType} uploaded for Claim ${claim?.claim_number || ''}.\nPatient: ${claim?.patient_name || ''}\nDate of Service: ${claim?.date_of_service || ''}`,
          preview_data_url: uploadFile?.dataUrl || null,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setUploadTitle('');
      setUploadText('');
      setUploadFile(null);
      await loadDocs();
      await onRefreshParent();
      setSelectedDocId(out.id);
      setNotice(`Document uploaded & extracted (${Math.round(out.extraction.overallConfidence * 100)}% confidence).`);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveCorrectedFields() {
    if (!selectedDoc) return;
    setBusy(true);
    try {
      const res = await fetch('/api/rcm/documents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          document_id: selectedDoc.id,
          extracted_fields: editedFields,
        }),
      });
      if (!res.ok) throw new Error('Failed to save corrections');
      await loadDocs();
      setNotice('Extracted fields manually verified and saved (100% confidence).');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const filteredDocs = typeFilter === 'all' ? docs : docs.filter((d) => d.doc_type === typeFilter);
  const extraction = selectedDoc?.extraction as Record<string, unknown> | undefined;
  const missingFields: string[] = extraction ? JSON.parse(String(extraction.missing_fields_json || '[]')) : [];

  return (
    <div className="space-y-5">
      {/* Upload Bar */}
      <form onSubmit={handleUpload} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Document Management & Mock OCR Extraction</h2>
            <p className="text-xs text-slate-600">
              Upload PDF, PNG, JPG, or clinical text files, inspect side-by-side extractions, correct low-confidence fields, and link to claims.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs pt-2">
          <div>
            <label className="block text-slate-600 mb-1">Link to Claim</label>
            <select value={uploadClaimId} onChange={(e) => setUploadClaimId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded bg-white">
              {claims.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.claim_number)} · {String(c.patient_name)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Document Type</label>
            <select value={uploadType} onChange={(e) => setUploadType(e.target.value as DocumentType)} className="w-full px-3 py-2 border border-slate-300 rounded bg-white">
              {DOC_TYPES.map((dt) => (
                <option key={dt} value={dt}>{dt}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Document Title</label>
            <input
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="e.g., Operative Report / Prior Auth"
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">File (PDF / PNG / JPG / TXT)</label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.txt"
              onChange={handleFileChange}
              className="w-full text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-slate-100 file:text-slate-700"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end text-xs">
          <div className="flex-1">
            <label className="block text-slate-600 mb-1">Clinical / Document Content (optional text for mock extraction)</label>
            <input
              value={uploadText}
              onChange={(e) => setUploadText(e.target.value)}
              placeholder="Paste clinical notes, authorization #, CARC code, or leave blank to auto-populate from linked claim..."
              className="w-full px-3 py-2 border border-slate-300 rounded"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload & Extract Fields
          </button>
        </div>
      </form>

      {notice && <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs px-4 py-2.5 rounded-lg">{notice}</div>}

      {/* Main Split: Document List + Side-by-Side Viewer & Extraction */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Document Inventory */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col max-h-[640px]">
          <div className="p-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">Repository ({filteredDocs.length})</span>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="all">All Types</option>
              {DOC_TYPES.map((dt) => (
                <option key={dt} value={dt}>{dt}</option>
              ))}
            </select>
          </div>
          <div className="divide-y divide-slate-200 overflow-y-auto flex-1">
            {filteredDocs.map((d) => (
              <div
                key={String(d.id)}
                onClick={() => {
                  setSelectedDocId(String(d.id));
                  applyDocFields(d);
                }}
                className={`p-3 cursor-pointer transition-colors text-xs ${
                  selectedDoc?.id === d.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-slate-900 truncate">{String(d.title)}</div>
                  <StatusBadge status={String(d.extraction_status)} />
                </div>
                <div className="text-[11px] text-slate-500 mt-1 font-mono">
                  {String(d.doc_type)} · {String(d.claim_number || 'Unlinked')}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Side-by-Side Document Preview + Extracted Fields */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          {!selectedDoc ? (
            <div className="py-12 text-center text-xs text-slate-500">Select a document to inspect preview and extracted fields.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{String(selectedDoc.title)}</h3>
                  <div className="text-xs text-slate-500 font-mono">
                    {String(selectedDoc.doc_type)} · {String(selectedDoc.file_name)} · {formatDateTime(selectedDoc.created_at)}
                  </div>
                </div>
                {extraction && (
                  <div className="flex items-center gap-2 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span className="font-mono font-semibold text-slate-800">
                      Confidence: {Math.round(Number(extraction.overall_confidence) * 100)}%
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Document Preview */}
                <div className="border border-slate-200 rounded-md bg-slate-50 p-4 space-y-2 max-h-[460px] overflow-y-auto">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <FileText className="w-3.5 h-3.5" />
                    Document Preview
                  </div>
                  {selectedDoc.preview_data_url && String(selectedDoc.mime_type).startsWith('image/') ? (
                    <object
                      data={String(selectedDoc.preview_data_url)}
                      type={String(selectedDoc.mime_type)}
                      aria-label={String(selectedDoc.title)}
                      className="max-w-full w-full h-72 rounded border border-slate-200 bg-white"
                    />
                  ) : (
                    <pre className="text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {String(selectedDoc.content_text)}
                    </pre>
                  )}
                </div>

                {/* Extracted Fields + Manual Correction */}
                <div className="border border-slate-200 rounded-md p-4 space-y-3 max-h-[460px] overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">Extracted Structured Fields</span>
                    <button
                      onClick={saveCorrectedFields}
                      disabled={busy}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 rounded hover:bg-teal-800"
                    >
                      <Save className="w-3 h-3" />
                      Save Corrections
                    </button>
                  </div>

                  {missingFields.length > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                      <div>
                        <div className="font-semibold">Missing Field Warnings</div>
                        <ul className="list-disc pl-4 mt-0.5">
                          {missingFields.map((mf, i) => (
                            <li key={i}>{mf}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5 text-xs">
                    {Object.entries(editedFields).length === 0 ? (
                      <p className="text-slate-400">No structured fields extracted yet.</p>
                    ) : (
                      Object.entries(editedFields).map(([k, v]) => (
                        <div key={k} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="font-medium text-slate-700 capitalize">{k.replace(/_/g, ' ')}</label>
                            <span className="font-mono text-[11px] text-slate-500">
                              {Math.round(Number(v.confidence || 0) * 100)}%
                            </span>
                          </div>
                          <input
                            value={v.value}
                            onChange={(e) =>
                              setEditedFields({
                                ...editedFields,
                                [k]: { value: e.target.value, confidence: 1.0 },
                              })
                            }
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-slate-900"
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
