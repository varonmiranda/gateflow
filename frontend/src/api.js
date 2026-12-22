let authToken = null;
try {
  authToken = localStorage.getItem('gateflow-auth-token');
} catch {
  authToken = null;
}

export function setAuthToken(token) {
  authToken = token || null;
  try {
    if (token) localStorage.setItem('gateflow-auth-token', token);
    else localStorage.removeItem('gateflow-auth-token');
  } catch {
    // ignore storage errors
  }
}

export function getAuthToken() {
  return authToken;
}

// Uses VITE_API_URL when explicitly provided; otherwise relative /api
// (proxied by Vite dev server locally and by Nginx in Docker production).
export const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

function resolveUrl(url) {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/api')) return `${API_BASE}${url.slice(4)}`;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

async function request(url, options = {}) {
  const authHeader = authToken ? { Authorization: `Bearer ${authToken}` } : {};
  const res = await fetch(resolveUrl(url), {
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...(options.headers || {}),
    },
    ...options,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const rawDetail = data && (data.detail || data.message);
    const msg =
      typeof rawDetail === 'string'
        ? rawDetail
        : Array.isArray(rawDetail)
        ? rawDetail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : rawDetail
        ? JSON.stringify(rawDetail)
        : `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  getSummary: () => request('/api/dashboard/summary'),
  getBuyers: () => request('/api/buyers'),
  getTrucks: () => request('/api/trucks'),
  getAsns: (truckNumber = 'ALL', filter = 'all') => {
    const params = new URLSearchParams();
    if (truckNumber && truckNumber !== 'ALL') params.set('truck_number', truckNumber);
    if (filter && filter !== 'all') params.set('filter', filter);
    return request(`/api/asns?${params.toString()}`);
  },
  createAsn: (payload) =>
    request('/api/asns', { method: 'POST', body: JSON.stringify(payload) }),
  validateTruck: (truckNumber) =>
    request(`/api/gate/validate-truck/${encodeURIComponent(truckNumber)}`, {
      method: 'POST',
    }),
  getEmails: (recipientEmail = 'ALL', role = 'ALL') => {
    const params = new URLSearchParams();
    if (recipientEmail && recipientEmail !== 'ALL') params.set('recipient_email', recipientEmail);
    if (role && role !== 'ALL') params.set('role', role);
    return request(`/api/emails?${params.toString()}`);
  },
  markEmailRead: (emailId) =>
    request(`/api/emails/${emailId}/read`, { method: 'POST' }),
  postActionUrl: (url, body = {}) =>
    request(url, { method: 'POST', body: JSON.stringify(body) }),
  getSchedulingAgreements: () => request('/api/sap/scheduling-agreements'),
  getAuditLogs: (limit = 150) => request(`/api/audit-logs?limit=${limit}`),
  getAnalyticsOverview: (shift = 'ALL', days = 14) =>
    request(`/api/analytics/overview?shift=${encodeURIComponent(shift)}&days=${encodeURIComponent(days)}`),
  toggleSupplierGreenChannel: (vendorName, enabled) =>
    request(`/api/suppliers/${encodeURIComponent(vendorName)}/green-channel`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  getGateManagerView: (shift = 'ALL') =>
    request(`/api/views/manager/gate?shift=${encodeURIComponent(shift)}`),
  provisionalGateIn: (truckNumber) =>
    request(`/api/gate/trucks/${encodeURIComponent(truckNumber)}/provisional-gate-in`, {
      method: 'POST',
    }),
  getProcManagerView: (days = 14) =>
    request(`/api/views/manager/procurement?days=${encodeURIComponent(days)}`),
  procApproveException: (exceptionId) =>
    request(`/api/exceptions/${exceptionId}/proc-approve`, { method: 'POST' }),
  reassignExceptionBuyer: (exceptionId, buyerEmail) =>
    request(`/api/exceptions/${exceptionId}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ buyer_email: buyerEmail }),
    }),
  getScHeadView: (days = 14) =>
    request(`/api/views/manager/sc-head?days=${encodeURIComponent(days)}`),
  scHeadOverride: (exceptionId) =>
    request(`/api/exceptions/${exceptionId}/sc-override`, { method: 'POST' }),
  getMrpView: () => request('/api/views/mrp'),
  toggleMrpLineStop: (saNumber, itemNo) =>
    request(`/api/mrp/${encodeURIComponent(saNumber)}/${encodeURIComponent(itemNo)}/flag-line-stop`, {
      method: 'POST',
    }),
  getScMetrics: (days = 14, shift = 'ALL') =>
    request(`/api/analytics/sc-metrics?days=${encodeURIComponent(days)}&shift=${encodeURIComponent(shift)}`),
  getRegressions: () => request('/api/analytics/regressions'),
  runRegressions: () => request('/api/analytics/regressions/run', { method: 'POST' }),
  getErpConfig: () => request('/api/config/erp'),
  patchErpConfig: (payload) =>
    request('/api/config/erp', { method: 'PATCH', body: JSON.stringify(payload) }),
  uploadInboundCsvText: (csvText) =>
    request('/api/v1/inbound/csv-upload', {
      method: 'POST',
      body: JSON.stringify({ csv_text: csvText }),
    }),
  uploadInboundCsvFile: async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const res = await fetch(resolveUrl('/api/v1/inbound/csv-upload'), { method: 'POST', headers, body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || `Upload failed (${res.status})`);
    return data;
  },
  getWebhookLogs: (limit = 50) => request(`/api/v1/webhooks/logs?limit=${limit}`),
  triggerTestWebhook: () =>
    request('/api/v1/webhooks/approval-executed', { method: 'POST', body: JSON.stringify({}) }),
  getDecisions: (role = 'ALL') =>
    request(`/api/decisions?role=${encodeURIComponent(role)}`),
  getAutopilotPolicies: () => request('/api/policies/autopilot'),
  patchAutopilotPolicies: (policies) =>
    request('/api/policies/autopilot', {
      method: 'PATCH',
      body: JSON.stringify({ policies }),
    }),
  runAutopilot: () => request('/api/policies/run', { method: 'POST' }),
  simulatePolicy: (payload) =>
    request('/api/analytics/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  applySimulatedPolicy: (payload) =>
    request('/api/analytics/simulate/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resetDemo: () => request('/api/admin/reset', { method: 'POST' }),
  // Auth & RBAC multi-stakeholder endpoints
  login: (email, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request('/api/auth/me'),
  advanceClock: (minutes = 15, exceptionId = null) =>
    request('/api/demo/advance-clock', {
      method: 'POST',
      body: JSON.stringify({ minutes, exception_id: exceptionId }),
    }),
  getAgentInterventions: (path = 'ALL') =>
    request(`/api/agent-interventions?path=${encodeURIComponent(path)}`),
  completeCleanupDebt: (id) =>
    request(`/api/cleanup-debt/${id}/complete`, { method: 'POST' }),
  nudgeBuyer: (saNumber, itemNo) =>
    request(`/api/mrp/nudge-buyer/${encodeURIComponent(saNumber)}/${encodeURIComponent(itemNo)}`, { method: 'POST' }),
  getRoleDeo: (truckNumber = 'ALL') =>
    request(`/api/views/role/deo?truck_number=${encodeURIComponent(truckNumber)}`),
  getRoleBuyer: () => request('/api/views/role/buyer'),
  getRoleMrpc: () => request('/api/views/role/mrpc'),
  getRoleLogistics: () => request('/api/views/role/logistics'),
  getRoleScHead: () => request('/api/views/role/sc-head'),
  getRolePlantHead: (days = 14) =>
    request(`/api/views/role/plant-head?days=${encodeURIComponent(days)}`),
  tierApprove: (exceptionId, overrideReason = null) =>
    request(`/api/exceptions/${exceptionId}/tier-approve`, {
      method: 'POST',
      body: JSON.stringify(overrideReason ? { override_reason: overrideReason } : {}),
    }),
  tierReject: (exceptionId, reason = 'Rejected during review.') =>
    request(`/api/exceptions/${exceptionId}/tier-reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  quarantinePallet: (exceptionId) =>
    request(`/api/exceptions/${exceptionId}/quarantine-pallet`, { method: 'POST' }),
  // Master Data Safeguards & Leave Delegation
  bounceWrongOwner: (exceptionId, note) =>
    request(`/api/exceptions/${exceptionId}/bounce-wrong-owner`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  getRoutingOverrides: () => request('/api/routing/overrides'),
  createRoutingOverride: (payload) =>
    request('/api/routing/overrides', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeRoutingOverride: (id) =>
    request(`/api/routing/overrides/${id}`, { method: 'DELETE' }),
  getLeaveSchedules: () => request('/api/mrpc/leave-schedules'),
  createLeaveSchedule: (payload) =>
    request('/api/mrpc/leave-schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelLeaveSchedule: (id) =>
    request(`/api/mrpc/leave-schedules/${id}`, { method: 'DELETE' }),
  getHygieneDebt: () => request('/api/master-data/hygiene-debt'),
  resolveHygieneDebt: (id, deactivateOverride = false) =>
    request(`/api/master-data/hygiene-debt/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ deactivate_override: deactivateOverride }),
    }),
  getHealth: () => request('/api/health'),
  resetDemoSandbox: () => request('/api/demo/reset', { method: 'POST' }),
  getDrilldown: (kpiType, scope = null) => {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
    return request(`/api/drilldown/${encodeURIComponent(kpiType)}${qs}`);
  },
  getScopedAnalytics: (role = '', scopeId = '', days = 14) => {
    const params = new URLSearchParams();
    if (role) params.set('role', role);
    if (scopeId) params.set('scope_id', scopeId);
    params.set('days', String(days));
    return request(`/api/analytics/scoped?${params.toString()}`);
  },
  exportHygieneDebtCsv: async () => {
    const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};
    const res = await fetch(resolveUrl('/api/master-data/hygiene-debt/export'), { headers });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res.text();
  },
};
