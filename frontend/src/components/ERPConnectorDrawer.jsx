import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Upload, RefreshCw, Send } from 'lucide-react';
import { api } from '../api';
import { useERPConfig } from '../context/ERPConfigContext';
import { SPRING_DRAWER, UnderlineTabs } from './MotionPrimitives';

export function ERPConnectorDrawer({ isOpen, onClose, onDataMutated }) {
  const { activeProfileId, profile, profiles, updateProfile } = useERPConfig();
  const [tab, setTab] = useState('profile');
  const [draftProfileId, setDraftProfileId] = useState(activeProfileId);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [buyerCap, setBuyerCap] = useState('10000');
  const [execCap, setExecCap] = useState('50000');
  const [quarantineLoc, setQuarantineLoc] = useState('SLOC-Q001');
  const [mappingText, setMappingText] = useState('{}');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [csvText, setCsvText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);

  const [webhookLogs, setWebhookLogs] = useState([]);
  const [expandedHookId, setExpandedHookId] = useState(null);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [testingHook, setTestingHook] = useState(false);

  useEffect(() => {
    setDraftProfileId(activeProfileId);
    setWebhookUrl(profile.webhook_url || '');
    setBuyerCap(String(profile.buyer_value_cap_usd ?? 10000));
    setExecCap(String(profile.exec_value_cap_usd ?? 50000));
    setQuarantineLoc(profile.quarantine_loc || 'SLOC-Q001');
    setMappingText(JSON.stringify(profile.field_mapping || {}, null, 2));
  }, [activeProfileId, profile]);

  const draftProfile = profiles.find((p) => p.profile_id === draftProfileId) || profile;

  const handleDraftSelectChange = (newId) => {
    setDraftProfileId(newId);
    const chosen = profiles.find((p) => p.profile_id === newId);
    if (chosen) {
      setWebhookUrl(chosen.webhook_url || '');
      setBuyerCap(String(chosen.buyer_value_cap_usd ?? 10000));
      setExecCap(String(chosen.exec_value_cap_usd ?? 50000));
      setQuarantineLoc(chosen.quarantine_loc || 'HOLD-ZONE');
      setMappingText(JSON.stringify(chosen.field_mapping || {}, null, 2));
    }
  };

  const loadWebhookLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await api.getWebhookLogs(50);
      setWebhookLogs(res.logs || []);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (isOpen && tab === 'webhooks') {
      loadWebhookLogs();
    }
  }, [isOpen, tab]);

  const handleSaveProfile = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const parsedMapping = JSON.parse(mappingText);
      await updateProfile({
        active_profile: draftProfileId,
        webhook_url: webhookUrl,
        buyer_value_cap_usd: Number(buyerCap),
        exec_value_cap_usd: Number(execCap),
        quarantine_loc: quarantineLoc.trim().toUpperCase(),
        field_mapping: parsedMapping,
      });
      setFeedback({ tone: 'ok', text: `Saved and activated ${draftProfile.display_name}.` });
      if (onDataMutated) await onDataMutated();
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleLoadSampleCsv = () => {
    const fm = profile.field_mapping || {};
    const h = [
      fm.doc_number || 'doc_number',
      fm.item_no || 'item_no',
      fm.part_number || 'part_number',
      fm.open_qty || 'open_qty',
      fm.mrp_demand_qty || 'mrp_demand_qty',
      fm.invoiced_qty || 'invoiced_qty',
      fm.shipment_id || 'shipment_id',
      fm.invoice_number || 'invoice_number',
      fm.truck_number || 'truck_number',
    ];
    const r1 = [
      '5500004001', '00010', 'AXL-SHF-440', '0', '300', '150',
      `SHP-${Math.floor(1000 + Math.random() * 9000)}`,
      `INV-${Math.floor(70000 + Math.random() * 9000)}`,
      'TRK-CSV9',
    ];
    setCsvText(`${h.join(',')}\n${r1.join(',')}`);
  };

  const uploadCsvFileObj = async (file) => {
    if (!file) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const res = await api.uploadInboundCsvFile(file);
      setUploadResult(res);
      if (onDataMutated) await onDataMutated();
    } catch (err) {
      setUploadResult({ errors: [err.message] });
    } finally {
      setUploading(false);
    }
  };

  const handleSubmitCsvText = async () => {
    if (!csvText.trim()) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const res = await api.uploadInboundCsvText(csvText);
      setUploadResult(res);
      if (onDataMutated) await onDataMutated();
    } catch (err) {
      setUploadResult({ errors: [err.message] });
    } finally {
      setUploading(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingHook(true);
    setFeedback(null);
    try {
      await api.triggerTestWebhook();
      await loadWebhookLogs();
      setFeedback({ tone: 'ok', text: `Sent signed test webhook for ${profile.display_name}.` });
    } catch (err) {
      setFeedback({ tone: 'err', text: err.message });
    } finally {
      setTestingHook(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="erp-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-40"
            style={{ backgroundColor: 'var(--overlay)', backdropFilter: 'blur(3px)' }}
            onClick={onClose}
          />
          <motion.aside
            key="erp-drawer"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING_DRAWER}
            className="gf-frosted-drawer fixed inset-y-0 right-0 z-50 flex w-[480px] max-w-full flex-col"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b px-5" style={{ borderColor: 'var(--hairline)' }}>
              <div className="flex items-center gap-2.5">
                <span className="pulse-live h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--ok-solid)' }} />
                <span className="display-title text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  ERP Connector &amp; Config
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close ERP connector"
                className="rounded-[8px] p-1.5 transition-colors hover:bg-[var(--bg-hover)] active:scale-[0.94]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b px-5 pt-2" style={{ borderColor: 'var(--hairline)' }}>
              <UnderlineTabs
                layoutId="erp-drawer-tabs"
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'profile', label: 'Profile & Driver' },
                  { id: 'csv', label: 'Mapping & CSV' },
                  { id: 'webhooks', label: 'Webhooks' },
                ]}
              />
            </div>

      <div className="flex-1 overflow-y-auto p-5">
        {feedback && (
          <div className={`mb-4 rounded-lg px-3.5 py-2.5 text-[13px] ${feedback.tone === 'ok' ? 'pill-ok' : 'pill-err'}`}>
            {feedback.text}
          </div>
        )}

        {tab === 'profile' && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Active ERP profile
              </span>
              <select
                aria-label="ERP Profile Selector"
                value={draftProfileId}
                onChange={(e) => handleDraftSelectChange(e.target.value)}
                className="gf-input w-full"
              >
                {profiles.map((p) => (
                  <option key={p.profile_id} value={p.profile_id}>
                    {p.display_name} ({p.profile_id})
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-lg border p-4 text-[13px]" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
              <div className="mb-2.5 text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Terminology preview
              </div>
              <dl className="space-y-2">
                {[
                  ['Commitment', draftProfile.commitment_label],
                  ['Shipment', draftProfile.shipment_label],
                  ['Approver group', draftProfile.approver_group_label],
                  ['Receipt', draftProfile.receipt_label],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt style={{ color: 'var(--text-muted)' }}>{k}</dt>
                    <dd className="font-medium" style={{ color: 'var(--ok-text)' }}>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Buyer cap ($)</span>
                <input type="number" value={buyerCap} onChange={(e) => setBuyerCap(e.target.value)} className="gf-input mono-num w-full" />
              </label>
              <label className="space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Executive cap ($)</span>
                <input type="number" value={execCap} onChange={(e) => setExecCap(e.target.value)} className="gf-input mono-num w-full" />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Quarantine hold location</span>
              <input type="text" value={quarantineLoc} onChange={(e) => setQuarantineLoc(e.target.value)} className="gf-input mono-num w-full" />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Outbound webhook URL</span>
              <input type="text" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} className="gf-input mono-num w-full text-[12px]" />
            </label>

            <button type="button" disabled={saving} onClick={handleSaveProfile} className="gf-btn-primary w-full">
              {saving ? 'Saving...' : 'Save & activate profile'}
            </button>
          </div>
        )}

        {tab === 'csv' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>Field mapping (JSON)</span>
              <textarea
                rows={7}
                value={mappingText}
                onChange={(e) => setMappingText(e.target.value)}
                className="mono-num w-full rounded-md border p-3 text-[11px] leading-relaxed"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
              />
              <button type="button" disabled={saving} onClick={handleSaveProfile} className="gf-btn-secondary !h-8 !text-[12px]">
                Save mapping
              </button>
            </div>

            <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--border-color)' }}>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) uploadCsvFileObj(f);
                }}
                className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-6 text-center"
                style={{
                  borderColor: dragActive ? 'var(--ok-text)' : 'var(--border-strong)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <Upload className="mb-2 h-5 w-5" style={{ color: 'var(--text-muted)' }} />
                <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>Drag and drop a CSV file here</div>
                <label className="gf-btn-secondary mt-3 !h-8 cursor-pointer !text-[12px]">
                  Browse file
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadCsvFileObj(f); e.target.value = ''; }} />
                </label>
              </div>

              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Or paste CSV text</span>
                <button type="button" onClick={handleLoadSampleCsv} className="font-medium hover:underline" style={{ color: 'var(--ok-text)' }}>
                  Load sample row
                </button>
              </div>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="mono-num w-full rounded-md border p-2.5 text-[11px]"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
              />
              <button type="button" disabled={uploading || !csvText.trim()} onClick={handleSubmitCsvText} className="gf-btn-primary w-full">
                {uploading ? 'Uploading...' : 'Import CSV into Gate Queue'}
              </button>
              {uploadResult && (
                <div className="rounded-lg border p-3 text-[12px]" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                  <div>Imported shipments: <strong>{uploadResult.ingested_asns?.length ?? 0}</strong></div>
                  <div>Updated commitments: <strong>{uploadResult.updated_commitments?.length ?? 0}</strong></div>
                  {uploadResult.errors?.length > 0 && (
                    <div className="mt-1" style={{ color: 'var(--err-text)' }}>{uploadResult.errors.join(' · ')}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'webhooks' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {webhookLogs.length} signed payloads
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={testingHook} onClick={handleTestWebhook} className="gf-btn-primary !h-8 !text-[12px]">
                  <Send className="h-3.5 w-3.5" />
                  <span>{testingHook ? 'Sending...' : 'Test webhook'}</span>
                </button>
                <button type="button" onClick={loadWebhookLogs} className="gf-btn-secondary !h-8 !px-2.5">
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {webhookLogs.length === 0 ? (
              <div className="rounded-lg border p-8 text-center text-[13px]" style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}>
                No webhooks dispatched yet.
              </div>
            ) : (
              <div className="space-y-2">
                {webhookLogs.map((log) => {
                  const expanded = expandedHookId === log.id;
                  return (
                    <div key={log.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                      <button type="button" onClick={() => setExpandedHookId(expanded ? null : log.id)} className="w-full text-left">
                        <div className="flex items-center justify-between gap-2">
                          <span className="pill-ok rounded-full px-2 py-0.5 text-[11px] font-medium">{log.event_type}</span>
                          <span className="mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>{log.profile_id}</span>
                        </div>
                        <div className="mono-num mt-1.5 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>{log.target_url}</div>
                      </button>
                      {expanded && (
                        <pre className="mono-num mt-2 overflow-x-auto rounded-md border p-2.5 text-[11px]" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}>
                          {JSON.stringify(log.payload, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
