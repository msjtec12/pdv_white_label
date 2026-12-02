/**
 * Cliente HTTP autenticado para o Gateway (/api/* -> PDV_CORE_URL).
 * Todas as requisições mutáveis enviam X-PDV-Request: 1 (proteção CSRF)
 * e cookies HttpOnly via credentials: 'include'.
 */

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(!['GET', 'HEAD'].includes(method) ? { 'X-PDV-Request': '1' } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    cache: 'no-store',
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const err = new Error(data?.error || `Erro HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  return data;
}

export const api = {
  health: () => request('/api/health'),
  me: () => request('/api/admin/me'),
  login: (email, password) => request('/api/admin/login', { method: 'POST', body: { email, password } }),
  logout: () => request('/api/admin/logout', { method: 'POST' }),
  dashboard: () => request('/api/admin/dashboard'),

  listCompanies: () => request('/api/admin/companies'),
  createCompany: (payload) => request('/api/admin/companies', { method: 'POST', body: payload }),
  updateCompany: (id, payload) => request(`/api/admin/companies/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),

  listInstallations: () => request('/api/admin/installations'),
  createInstallation: (payload) => request('/api/admin/installations', { method: 'POST', body: payload }),
  updateInstallation: (id, payload) => request(`/api/admin/installations/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  rotateSyncToken: (id) => request(`/api/admin/installations/${encodeURIComponent(id)}/sync-token`, { method: 'POST' }),

  listLicenses: () => request('/api/admin/licenses'),
  issueLicense: (payload) => request('/api/admin/licenses', { method: 'POST', body: payload }),
  revokeLicense: (id) => request(`/api/admin/licenses/${encodeURIComponent(id)}/revoke`, { method: 'PATCH' }),
  getPublicKey: () => request('/api/admin/license-public-key'),

  listBrandConfigs: () => request('/api/admin/brand-configs'),
  saveBrandConfig: (companyId, config) =>
    request(`/api/admin/brand-configs/${encodeURIComponent(companyId)}`, { method: 'PUT', body: config }),

  listAuditLogs: () => request('/api/admin/audit-logs'),
  listSyncEvents: () => request('/api/admin/sync-events'),
};
