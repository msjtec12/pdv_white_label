import './style.css';
import { api } from './api.js';

const ALL_MODULES = [
  { key: 'pos', label: 'Frente de Caixa (PDV)' },
  { key: 'products', label: 'Produtos e Categorias' },
  { key: 'inventory', label: 'Estoque e Movimentações' },
  { key: 'purchases', label: 'Compras e Fornecedores' },
  { key: 'customers', label: 'Clientes e CRM' },
  { key: 'financial', label: 'Financeiro (Pagar/Receber)' },
  { key: 'reports', label: 'Relatórios Gerenciais' },
  { key: 'backup', label: 'Backup e Restauração' },
  { key: 'sync', label: 'Sincronização Remota' },
  { key: 'audit', label: 'Auditoria' },
];

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'companies', label: 'Empresas' },
  { id: 'installations', label: 'Instalações' },
  { id: 'licenses', label: 'Licenças Ed25519' },
  { id: 'whitelabel', label: 'White Label' },
  { id: 'audit', label: 'Auditoria e Sync' },
];

const state = {
  authenticated: false,
  adminEmail: '',
  health: { checked: false, ok: false },
  activeTab: 'dashboard',
  mobileMenuOpen: false,
  loading: false,
  error: '',
  notice: '',

  dashboard: null,
  companies: [],
  installations: [],
  licenses: [],
  brandConfigs: [],
  auditLogs: [],
  syncEvents: [],

  // UI auxiliares
  companySearch: '',
  editingCompanyId: null,
  revealedSyncToken: null,
  issuedKlic: null,
  selectedBrandCompanyId: '',
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCnpj(digits) {
  const clean = String(digits || '').replace(/\D/g, '');
  if (clean.length !== 14) return clean || '—';
  return clean.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('pt-BR');
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('pt-BR');
}

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyText(text, label = 'Conteúdo') {
  try {
    await navigator.clipboard.writeText(text);
    state.notice = `${label} copiado para a área de transferência.`;
    state.error = '';
    render();
  } catch {
    state.error = 'Não foi possível copiar automaticamente. Copie manualmente do bloco exibido.';
    render();
  }
}

async function loadTabData(tab = state.activeTab) {
  state.loading = true;
  state.error = '';
  render();

  try {
    if (tab === 'dashboard') {
      state.dashboard = await api.dashboard();
    } else if (tab === 'companies') {
      state.companies = await api.listCompanies();
    } else if (tab === 'installations') {
      const [companies, installations] = await Promise.all([api.listCompanies(), api.listInstallations()]);
      state.companies = companies;
      state.installations = installations;
    } else if (tab === 'licenses') {
      const [companies, installations, licenses] = await Promise.all([
        api.listCompanies(),
        api.listInstallations(),
        api.listLicenses(),
      ]);
      state.companies = companies;
      state.installations = installations;
      state.licenses = licenses;
    } else if (tab === 'whitelabel') {
      state.brandConfigs = await api.listBrandConfigs();
      if (!state.selectedBrandCompanyId && state.brandConfigs.length > 0) {
        state.selectedBrandCompanyId = state.brandConfigs[0].company_id;
      }
    } else if (tab === 'audit') {
      const [auditLogs, syncEvents] = await Promise.all([api.listAuditLogs(), api.listSyncEvents()]);
      state.auditLogs = auditLogs;
      state.syncEvents = syncEvents;
    }
  } catch (err) {
    if (err.status === 401) {
      state.authenticated = false;
      state.error = 'Sua sessão expirou. Faça login novamente.';
    } else {
      state.error = err.message || 'Falha ao carregar dados do servidor.';
    }
  } finally {
    state.loading = false;
    render();
  }
}

function renderLogin() {
  const dotClass = !state.health.checked ? '' : state.health.ok ? 'ok' : 'err';
  const healthLabel = !state.health.checked
    ? 'Verificando conexão com Gateway e Neon...'
    : state.health.ok
    ? 'Gateway e banco remoto Neon conectados'
    : 'Serviço indisponível ou variáveis não configuradas';

  return `
    <div class="login-shell">
      <div class="login-card">
        <div class="brand-mark">
          <div class="brand-icon">KX</div>
          <div>
            <h1 class="brand-title">Konnexy PDV</h1>
            <p class="brand-sub">Painel Administrativo Comercial</p>
          </div>
        </div>

        <div class="health-pill" role="status">
          <span class="health-dot ${dotClass}"></span>
          <span>${esc(healthLabel)}</span>
        </div>

        ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ''}
        ${state.notice ? `<div class="alert alert-success">${esc(state.notice)}</div>` : ''}

        <form id="login-form">
          <div class="field">
            <label for="login-email">E-mail administrativo</label>
            <input id="login-email" name="email" type="email" class="input" placeholder="admin@empresa.com.br" required autocomplete="username" />
          </div>
          <div class="field">
            <label for="login-password">Senha</label>
            <input id="login-password" name="password" type="password" class="input" placeholder="••••••••••••" required autocomplete="current-password" />
          </div>
          <button type="submit" class="btn btn-primary btn-block" ${state.loading ? 'disabled' : ''}>
            ${state.loading ? 'Autenticando...' : 'Entrar no Painel'}
          </button>
        </form>
      </div>
    </div>
  `;
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return `<div class="card"><div class="empty-state">Carregando indicadores...</div></div>`;

  return `
    <div class="kpi-grid">
      <div class="card">
        <div class="kpi-label">Empresas Cadastradas</div>
        <div class="kpi-value">${d.companies_total}</div>
        <div class="kpi-note">Tenants isolados no Neon</div>
      </div>
      <div class="card">
        <div class="kpi-label">Instalações Ativas</div>
        <div class="kpi-value">${d.installations_active} / ${d.installations_total}</div>
        <div class="kpi-note">Terminais desktop autorizados</div>
      </div>
      <div class="card">
        <div class="kpi-label">Licenças Ed25519 Ativas</div>
        <div class="kpi-value">${d.licenses_active}</div>
        <div class="kpi-note">${d.licenses_expired} expirada(s) • ${d.licenses_total} emitida(s)</div>
      </div>
      <div class="card">
        <div class="kpi-label">Eventos Sincronizados</div>
        <div class="kpi-value">${d.sync_events_total}</div>
        <div class="kpi-note">Último recebimento: ${esc(formatDateTime(d.last_sync_event_at))}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Assinatura Offline Ed25519</h3>
          <p class="card-sub">A chave privada permanece apenas na Vercel (serviço Core). Incorpore somente a chave pública abaixo nos instaladores desktop.</p>
        </div>
        <span class="badge ${d.ed25519_configured ? 'badge-success' : 'badge-warning'}">
          ${d.ed25519_configured ? 'Chave Privada Configurada' : 'Chave Não Configurada'}
        </span>
      </div>
      ${
        d.ed25519_configured
          ? `
            <div class="code-box">KONNEXY_LICENSE_PUBLIC_KEY_HEX=${esc(d.ed25519_public_key_hex)}</div>
            <div class="actions-row" style="margin-top:12px">
              <button type="button" class="btn btn-secondary btn-sm" data-copy-pubkey="${esc(d.ed25519_public_key_hex)}">
                Copiar Chave Pública (Hex)
              </button>
            </div>
          `
          : `<div class="alert alert-warning" style="margin-bottom:0">Configure <code>LICENSE_ED25519_PRIVATE_KEY</code> nas variáveis de ambiente do serviço Core na Vercel para emitir licenças .klic assinadas.</div>`
      }
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Atividade Recente de Auditoria</h3>
          <p class="card-sub">Últimas ações administrativas registradas no PostgreSQL Neon.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh>Atualizar</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ação</th>
              <th>Entidade</th>
              <th>Data/Hora</th>
            </tr>
          </thead>
          <tbody>
            ${
              d.recent_audit?.length
                ? d.recent_audit
                    .map(
                      (log) => `
                      <tr>
                        <td><span class="badge badge-info">${esc(log.action)}</span></td>
                        <td class="mono">${esc(log.entity_id || '—')}</td>
                        <td>${esc(formatDateTime(log.created_at))}</td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="3" class="empty-state">Nenhum evento de auditoria registrado.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderCompanies() {
  const editing = state.companies.find((c) => c.id === state.editingCompanyId) || null;
  const term = state.companySearch.trim().toLowerCase();
  const filtered = state.companies.filter(
    (c) =>
      !term ||
      c.name.toLowerCase().includes(term) ||
      String(c.tax_id || '').includes(term.replace(/\D/g, ''))
  );

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${editing ? 'Editar Empresa' : 'Cadastrar Nova Empresa'}</h3>
          <p class="card-sub">Cada estabelecimento possui isolamento completo de instalações, licenças, marca e eventos de sincronização.</p>
        </div>
        ${editing ? `<button type="button" class="btn btn-secondary btn-sm" data-cancel-edit-company>Cancelar Edição</button>` : ''}
      </div>
      <form id="company-form">
        <div class="form-grid">
          <div class="field">
            <label for="comp-name">Razão Social / Nome Comercial *</label>
            <input id="comp-name" name="name" class="input" required maxlength="160" value="${esc(editing?.name || '')}" placeholder="Ex.: Mercado Central Ltda" />
          </div>
          <div class="field">
            <label for="comp-tax">CNPJ (14 dígitos, opcional)</label>
            <input id="comp-tax" name="tax_id" class="input" maxlength="18" value="${esc(editing?.tax_id || '')}" placeholder="00.000.000/0001-00" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">${editing ? 'Salvar Alterações' : 'Cadastrar Empresa'}</button>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Empresas Cadastradas (${filtered.length})</h3>
        </div>
        <input id="company-search" class="input" style="max-width:280px" placeholder="Buscar por nome ou CNPJ..." value="${esc(state.companySearch)}" />
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Empresa</th>
              <th>CNPJ</th>
              <th>Instalações</th>
              <th>Licenças Ativas</th>
              <th>Cadastro</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length
                ? filtered
                    .map(
                      (c) => `
                      <tr>
                        <td><strong>${esc(c.name)}</strong><div class="mono" style="color:#64748b">${esc(c.id)}</div></td>
                        <td class="mono">${esc(formatCnpj(c.tax_id))}</td>
                        <td>${c.installations_count ?? 0}</td>
                        <td><span class="badge ${(c.active_licenses_count ?? 0) > 0 ? 'badge-success' : 'badge-warning'}">${c.active_licenses_count ?? 0}</span></td>
                        <td>${esc(formatDate(c.created_at))}</td>
                        <td>
                          <div class="actions-row">
                            <button type="button" class="btn btn-secondary btn-sm" data-edit-company="${esc(c.id)}">Editar</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-open-brand="${esc(c.id)}">White Label</button>
                          </div>
                        </td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="6" class="empty-state">Nenhuma empresa encontrada.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderInstallations() {
  return `
    ${
      state.revealedSyncToken
        ? `
          <div class="card" style="border-color:#0284c7">
            <div class="card-header">
              <div>
                <h3 class="card-title">Token de Sincronização Gerado (Exibição Única)</h3>
                <p class="card-sub">Copie e configure no módulo Sincronização do PDV desktop. Apenas o hash SHA-256 foi salvo no Neon.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-close-token>Fechar</button>
            </div>
            <div class="code-box">Installation ID: ${esc(state.revealedSyncToken.installation_id)}
Machine ID: ${esc(state.revealedSyncToken.machine_id)}
Bearer Token: ${esc(state.revealedSyncToken.sync_token)}</div>
            <div class="actions-row" style="margin-top:12px">
              <button type="button" class="btn btn-primary btn-sm" data-copy-sync-token="${esc(state.revealedSyncToken.sync_token)}">Copiar Token</button>
              <button type="button" class="btn btn-secondary btn-sm" data-copy-inst-id="${esc(state.revealedSyncToken.installation_id)}">Copiar Installation ID</button>
            </div>
          </div>
        `
        : ''
    }

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Registrar Nova Instalação / Terminal</h3>
          <p class="card-sub">Vincule o Machine ID exibido na tela de Licenciamento do aplicativo desktop à empresa cliente.</p>
        </div>
      </div>
      <form id="installation-form">
        <div class="form-grid">
          <div class="field">
            <label for="inst-company">Empresa *</label>
            <select id="inst-company" name="company_id" class="select" required>
              <option value="">Selecione a empresa...</option>
              ${state.companies.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="inst-machine">Machine ID do Terminal *</label>
            <input id="inst-machine" name="machine_id" class="input mono" required maxlength="128" placeholder="KNX-XXXX-XXXX-XXXX" />
          </div>
          <div class="field">
            <label for="inst-label">Identificação do Caixa (opcional)</label>
            <input id="inst-label" name="label" class="input" maxlength="120" placeholder="Ex.: Caixa 01 - Matriz" />
          </div>
        </div>
        <button type="submit" class="btn btn-primary">Registrar Instalação</button>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Instalações Registradas (${state.installations.length})</h3>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh>Atualizar</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Machine ID / Rótulo</th>
              <th>Status</th>
              <th>Token Sync</th>
              <th>Último Contato</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.installations.length
                ? state.installations
                    .map(
                      (i) => `
                      <tr>
                        <td><strong>${esc(i.company_name)}</strong><div class="mono" style="color:#64748b">${esc(i.id)}</div></td>
                        <td><span class="mono">${esc(i.machine_id)}</span>${i.label ? `<div style="font-size:12px;color:#64748b">${esc(i.label)}</div>` : ''}</td>
                        <td><span class="badge ${i.active ? 'badge-success' : 'badge-danger'}">${i.active ? 'Ativa' : 'Bloqueada'}</span></td>
                        <td><span class="badge ${i.has_sync_token ? 'badge-info' : 'badge-warning'}">${i.has_sync_token ? 'Configurado' : 'Pendente'}</span></td>
                        <td>${esc(formatDateTime(i.last_seen_at))}</td>
                        <td>
                          <div class="actions-row">
                            <button type="button" class="btn btn-primary btn-sm" data-rotate-token="${esc(i.id)}">
                              ${i.has_sync_token ? 'Rotacionar Token' : 'Gerar Token Sync'}
                            </button>
                            <button type="button" class="btn ${i.active ? 'btn-danger' : 'btn-secondary'} btn-sm" data-toggle-inst="${esc(i.id)}" data-next-active="${i.active ? 'false' : 'true'}">
                              ${i.active ? 'Desativar' : 'Reativar'}
                            </button>
                          </div>
                        </td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="6" class="empty-state">Nenhuma instalação registrada.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderLicenses() {
  const defaultExpiry = new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10);

  return `
    ${
      state.issuedKlic
        ? `
          <div class="card" style="border-color:#059669">
            <div class="card-header">
              <div>
                <h3 class="card-title">Licença Offline Ed25519 Emitida (.klic)</h3>
                <p class="card-sub">Envie ou cole este JSON assinado no módulo Licenciamento do PDV desktop. Validação 100% offline.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-close-klic>Fechar</button>
            </div>
            <div class="code-box">${esc(JSON.stringify(state.issuedKlic, null, 2))}</div>
            <div class="actions-row" style="margin-top:12px">
              <button type="button" class="btn btn-primary btn-sm" data-download-issued-klic>Baixar license.klic</button>
              <button type="button" class="btn btn-secondary btn-sm" data-copy-issued-klic>Copiar JSON</button>
            </div>
          </div>
        `
        : ''
    }

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Emitir Nova Licença Assinada (Ed25519)</h3>
          <p class="card-sub">Assinada criptograficamente no servidor sem expor a chave privada ao aplicativo desktop.</p>
        </div>
      </div>
      <form id="license-form">
        <div class="form-grid">
          <div class="field">
            <label for="lic-company">Empresa *</label>
            <select id="lic-company" name="company_id" class="select" required>
              <option value="">Selecione a empresa...</option>
              ${state.companies.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="lic-installation">Instalação Específica (opcional)</label>
            <select id="lic-installation" name="installation_id" class="select">
              <option value="">Todas as instalações da empresa (*)</option>
              ${state.installations
                .map((i) => `<option value="${esc(i.id)}">${esc(i.company_name)} — ${esc(i.machine_id)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="lic-plan">Plano Comercial *</label>
            <select id="lic-plan" name="plan" class="select" required>
              <option value="Profissional">Profissional</option>
              <option value="Empresarial">Empresarial</option>
              <option value="Multi-Caixa">Multi-Caixa</option>
              <option value="Essencial">Essencial</option>
            </select>
          </div>
          <div class="field">
            <label for="lic-terminals">Limite de Terminais *</label>
            <input id="lic-terminals" name="max_terminals" type="number" min="1" max="500" value="1" class="input" required />
          </div>
          <div class="field">
            <label for="lic-expires">Validade (AAAA-MM-DD) *</label>
            <input id="lic-expires" name="expires_at" type="date" value="${esc(defaultExpiry)}" class="input" required />
          </div>
        </div>

        <div class="field">
          <label>Módulos Habilitados</label>
          <div class="module-checks">
            ${ALL_MODULES.map(
              (m) => `
              <label class="check-pill">
                <input type="checkbox" name="modules" value="${esc(m.key)}" checked />
                <span>${esc(m.label)}</span>
              </label>`
            ).join('')}
          </div>
        </div>

        <button type="submit" class="btn btn-primary">Emitir e Assinar Licença Ed25519</button>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Licenças Emitidas (${state.licenses.length})</h3>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh>Atualizar</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Terminal</th>
              <th>Plano</th>
              <th>Validade</th>
              <th>Status</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.licenses.length
                ? state.licenses
                    .map((l) => {
                      const expired = new Date(l.expires_at).getTime() < Date.now();
                      const statusBadge = !l.active
                        ? '<span class="badge badge-danger">Revogada</span>'
                        : expired
                        ? '<span class="badge badge-warning">Expirada</span>'
                        : '<span class="badge badge-success">Ativa</span>';
                      return `
                        <tr>
                          <td><strong>${esc(l.company_name)}</strong></td>
                          <td class="mono">${esc(l.machine_id || '* (Empresa)')}</td>
                          <td>${esc(l.plan)} (${l.max_terminals || 1} term.)</td>
                          <td>${esc(formatDate(l.expires_at))}</td>
                          <td>${statusBadge}</td>
                          <td>
                            <div class="actions-row">
                              ${
                                l.signed_payload
                                  ? `<button type="button" class="btn btn-secondary btn-sm" data-download-license="${esc(l.id)}">Baixar .klic</button>`
                                  : ''
                              }
                              ${
                                l.active
                                  ? `<button type="button" class="btn btn-danger btn-sm" data-revoke-license="${esc(l.id)}">Revogar</button>`
                                  : ''
                              }
                            </div>
                          </td>
                        </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="6" class="empty-state">Nenhuma licença emitida.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderWhiteLabel() {
  if (!state.brandConfigs.length) {
    return `<div class="card"><div class="empty-state">Cadastre uma empresa primeiro para configurar o perfil White Label.</div></div>`;
  }

  const current =
    state.brandConfigs.find((b) => b.company_id === state.selectedBrandCompanyId) || state.brandConfigs[0];
  const cfg = current.config || {};
  const primary = cfg.theme?.primaryColor || '#0284c7';
  const accent = cfg.theme?.accentColor || '#0ea5e9';
  const slug = cfg.brandId || current.company_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cliente';

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Configuração White Label por Cliente</h3>
          <p class="card-sub">Configure identidade visual, dados comerciais e módulos para gerar instaladores personalizados sem criar forks.</p>
        </div>
        <select id="brand-company-select" class="select" style="max-width:300px">
          ${state.brandConfigs
            .map(
              (b) =>
                `<option value="${esc(b.company_id)}" ${b.company_id === current.company_id ? 'selected' : ''}>${esc(b.company_name)}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="brand-preview" id="brand-preview" style="background:linear-gradient(135deg, ${esc(primary)}, ${esc(accent)})">
        <div>
          <strong style="font-size:18px" id="preview-app-name">${esc(cfg.appName || current.company_name)}</strong>
          <div style="font-size:12px;opacity:.9">${esc(cfg.tradeName || current.company_name)} • ${esc(formatCnpj(cfg.cnpj || current.tax_id))}</div>
        </div>
        <span class="badge" style="background:rgba(255,255,255,.2);color:#fff">Prévia de Marca</span>
      </div>

      <form id="brand-form" data-company-id="${esc(current.company_id)}">
        <div class="form-grid">
          <div class="field">
            <label for="wl-brand-id">Identificador da Marca (brandId) *</label>
            <input id="wl-brand-id" name="brandId" class="input mono" required value="${esc(slug)}" />
          </div>
          <div class="field">
            <label for="wl-app-name">Nome do Aplicativo *</label>
            <input id="wl-app-name" name="appName" class="input" required value="${esc(cfg.appName || current.company_name)}" />
          </div>
          <div class="field">
            <label for="wl-company-name">Razão Social *</label>
            <input id="wl-company-name" name="companyName" class="input" required value="${esc(cfg.companyName || current.company_name)}" />
          </div>
          <div class="field">
            <label for="wl-trade-name">Nome Fantasia</label>
            <input id="wl-trade-name" name="tradeName" class="input" value="${esc(cfg.tradeName || current.company_name)}" />
          </div>
          <div class="field">
            <label for="wl-cnpj">CNPJ</label>
            <input id="wl-cnpj" name="cnpj" class="input" value="${esc(cfg.cnpj || formatCnpj(current.tax_id))}" />
          </div>
          <div class="field">
            <label for="wl-phone">Telefone Comercial</label>
            <input id="wl-phone" name="phone" class="input" value="${esc(cfg.phone || '')}" placeholder="(11) 4002-8922" />
          </div>
          <div class="field">
            <label for="wl-email">E-mail de Suporte</label>
            <input id="wl-email" name="email" type="email" class="input" value="${esc(cfg.email || '')}" placeholder="suporte@cliente.com.br" />
          </div>
          <div class="field">
            <label for="wl-primary">Cor Primária (#RRGGBB)</label>
            <input id="wl-primary" name="primaryColor" type="color" class="input" style="height:42px;padding:4px" value="${esc(primary)}" />
          </div>
          <div class="field">
            <label for="wl-accent">Cor de Destaque (#RRGGBB)</label>
            <input id="wl-accent" name="accentColor" type="color" class="input" style="height:42px;padding:4px" value="${esc(accent)}" />
          </div>
        </div>

        <div class="field">
          <label for="wl-footer">Rodapé do Comprovante Não Fiscal</label>
          <input id="wl-footer" name="receiptFooter" class="input" value="${esc(cfg.receipt?.footer || 'Obrigado pela preferência! Volte sempre.')}" />
        </div>

        <div class="actions-row">
          <button type="submit" class="btn btn-primary">Salvar Configuração no Neon</button>
          <button type="button" class="btn btn-secondary" data-export-brand="${esc(current.company_id)}">
            Exportar brand.config.json (Instalador)
          </button>
        </div>
      </form>
    </div>
  `;
}

function renderAuditAndSync() {
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Eventos de Sincronização Recebidos (${state.syncEvents.length})</h3>
          <p class="card-sub">Registros enviados pelos caixas desktop via API autenticada (/api/sync/events).</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh>Atualizar</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Terminal</th>
              <th>Evento (UUID)</th>
              <th>Entidade / Operação</th>
              <th>Recebido em</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.syncEvents.length
                ? state.syncEvents
                    .map(
                      (ev) => `
                      <tr>
                        <td><strong>${esc(ev.company_name)}</strong></td>
                        <td class="mono">${esc(ev.machine_id)}</td>
                        <td class="mono">${esc(ev.event_id)}</td>
                        <td><span class="badge badge-info">${esc(ev.payload?.entity_name || 'event')} • ${esc(ev.payload?.operation || 'SYNC')}</span></td>
                        <td>${esc(formatDateTime(ev.received_at))}</td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" class="empty-state">Nenhum evento de sincronização recebido ainda.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Trilha de Auditoria Administrativa (${state.auditLogs.length})</h3>
          <p class="card-sub">Histórico imutável de logins, bloqueios, emissão/revogação de licenças e alterações.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ação</th>
              <th>Ator / IP</th>
              <th>Entidade</th>
              <th>Data/Hora</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.auditLogs.length
                ? state.auditLogs
                    .map(
                      (log) => `
                      <tr>
                        <td><span class="badge ${String(log.action).includes('FAIL') || String(log.action).includes('RATE') || String(log.action).includes('REVOKED') ? 'badge-danger' : 'badge-info'}">${esc(log.action)}</span></td>
                        <td class="mono">${esc(log.actor_email || 'admin')}${log.ip_address ? ` (${esc(log.ip_address)})` : ''}</td>
                        <td class="mono">${esc(log.entity_id || '—')}</td>
                        <td>${esc(formatDateTime(log.created_at))}</td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="4" class="empty-state">Nenhum log registrado.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderApp() {
  const activeNav = NAV_ITEMS.find((n) => n.id === state.activeTab) || NAV_ITEMS[0];

  let bodyHtml = '';
  if (state.activeTab === 'dashboard') bodyHtml = renderDashboard();
  else if (state.activeTab === 'companies') bodyHtml = renderCompanies();
  else if (state.activeTab === 'installations') bodyHtml = renderInstallations();
  else if (state.activeTab === 'licenses') bodyHtml = renderLicenses();
  else if (state.activeTab === 'whitelabel') bodyHtml = renderWhiteLabel();
  else if (state.activeTab === 'audit') bodyHtml = renderAuditAndSync();

  return `
    <div class="app-shell">
      <aside class="sidebar ${state.mobileMenuOpen ? 'open' : ''}">
        <div class="sidebar-brand">
          <div class="brand-icon" style="width:36px;height:36px;font-size:15px">KX</div>
          <div>
            <h2>Konnexy PDV</h2>
            <span>Gestão Comercial</span>
          </div>
        </div>
        <nav class="nav-list">
          ${NAV_ITEMS.map(
            (item) => `
            <button type="button" class="nav-btn ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
              ${esc(item.label)}
            </button>`
          ).join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user" title="${esc(state.adminEmail)}">${esc(state.adminEmail)}</div>
          <button type="button" class="btn btn-secondary btn-sm btn-block" id="logout-btn">Sair da Sessão</button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="menu-toggle" id="menu-toggle">☰</button>
            <h1>${esc(activeNav.label)}</h1>
          </div>
          <span class="badge ${state.health.ok ? 'badge-success' : 'badge-warning'}">
            ${state.health.ok ? 'Neon Conectado' : 'Verificando Core'}
          </span>
        </header>

        <main class="content">
          ${state.error ? `<div class="alert alert-error"><span>${esc(state.error)}</span><button type="button" class="btn btn-sm" data-dismiss-alert>✕</button></div>` : ''}
          ${state.notice ? `<div class="alert alert-success"><span>${esc(state.notice)}</span><button type="button" class="btn btn-sm" data-dismiss-alert>✕</button></div>` : ''}
          ${bodyHtml}
        </main>
      </div>
    </div>
  `;
}

function bindEvents() {
  const root = document.querySelector('#app');

  const loginForm = root.querySelector('#login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(loginForm);
      state.loading = true;
      state.error = '';
      state.notice = '';
      render();
      try {
        const res = await api.login(String(fd.get('email') || ''), String(fd.get('password') || ''));
        state.authenticated = true;
        state.adminEmail = res.admin?.email || String(fd.get('email') || '');
        state.activeTab = 'dashboard';
        await loadTabData('dashboard');
      } catch (err) {
        state.error = err.message || 'Falha ao autenticar.';
        state.loading = false;
        render();
      }
    });
    return;
  }

  root.querySelector('#menu-toggle')?.addEventListener('click', () => {
    state.mobileMenuOpen = !state.mobileMenuOpen;
    render();
  });

  root.querySelector('#logout-btn')?.addEventListener('click', async () => {
    try {
      await api.logout();
    } catch {
      // ignora erro de rede ao encerrar sessão localmente
    }
    state.authenticated = false;
    state.adminEmail = '';
    state.notice = 'Sessão encerrada com segurança.';
    state.error = '';
    render();
  });

  root.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      state.mobileMenuOpen = false;
      state.notice = '';
      state.error = '';
      loadTabData(state.activeTab);
    });
  });

  root.querySelectorAll('[data-refresh]').forEach((btn) => {
    btn.addEventListener('click', () => loadTabData(state.activeTab));
  });

  root.querySelectorAll('[data-dismiss-alert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.error = '';
      state.notice = '';
      render();
    });
  });

  root.querySelector('[data-copy-pubkey]')?.addEventListener('click', (e) => {
    copyText(e.currentTarget.dataset.copyPubkey, 'Chave pública Ed25519');
  });

  // Empresas
  root.querySelector('#company-search')?.addEventListener('input', (e) => {
    state.companySearch = e.target.value;
    render();
    const input = document.querySelector('#company-search');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  root.querySelector('#company-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get('name') || '').trim();
    const rawTax = String(fd.get('tax_id') || '').replace(/\D/g, '');
    const payload = { name, tax_id: rawTax || null };
    try {
      if (state.editingCompanyId) {
        await api.updateCompany(state.editingCompanyId, payload);
        state.notice = 'Empresa atualizada com sucesso.';
        state.editingCompanyId = null;
      } else {
        await api.createCompany(payload);
        state.notice = 'Empresa cadastrada com sucesso.';
      }
      await loadTabData('companies');
    } catch (err) {
      state.error = err.message;
      render();
    }
  });

  root.querySelector('[data-cancel-edit-company]')?.addEventListener('click', () => {
    state.editingCompanyId = null;
    render();
  });

  root.querySelectorAll('[data-edit-company]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingCompanyId = btn.dataset.editCompany;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  root.querySelectorAll('[data-open-brand]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedBrandCompanyId = btn.dataset.openBrand;
      state.activeTab = 'whitelabel';
      loadTabData('whitelabel');
    });
  });

  // Instalações
  root.querySelector('#installation-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api.createInstallation({
        company_id: String(fd.get('company_id') || ''),
        machine_id: String(fd.get('machine_id') || '').trim(),
        label: String(fd.get('label') || '').trim() || null,
      });
      state.notice = 'Instalação registrada com sucesso.';
      await loadTabData('installations');
    } catch (err) {
      state.error = err.message;
      render();
    }
  });

  root.querySelectorAll('[data-toggle-inst]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.updateInstallation(btn.dataset.toggleInst, {
          active: btn.dataset.nextActive === 'true',
        });
        state.notice = 'Status da instalação atualizado.';
        await loadTabData('installations');
      } catch (err) {
        state.error = err.message;
        render();
      }
    });
  });

  root.querySelectorAll('[data-rotate-token]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        state.revealedSyncToken = await api.rotateSyncToken(btn.dataset.rotateToken);
        state.notice = 'Token de sincronização gerado. Guarde-o com segurança.';
        await loadTabData('installations');
      } catch (err) {
        state.error = err.message;
        render();
      }
    });
  });

  root.querySelector('[data-close-token]')?.addEventListener('click', () => {
    state.revealedSyncToken = null;
    render();
  });

  root.querySelector('[data-copy-sync-token]')?.addEventListener('click', (e) => {
    copyText(e.currentTarget.dataset.copySyncToken, 'Token de sincronização');
  });

  root.querySelector('[data-copy-inst-id]')?.addEventListener('click', (e) => {
    copyText(e.currentTarget.dataset.copyInstId, 'Installation ID');
  });

  // Licenças
  root.querySelector('#license-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const modules = fd.getAll('modules').map(String);
    try {
      const res = await api.issueLicense({
        company_id: String(fd.get('company_id') || ''),
        installation_id: String(fd.get('installation_id') || '') || null,
        plan: String(fd.get('plan') || ''),
        max_terminals: Number(fd.get('max_terminals') || 1),
        expires_at: String(fd.get('expires_at') || ''),
        modules_enabled: modules,
      });
      state.issuedKlic = res.klic;
      state.notice = 'Licença assinada com Ed25519 emitida com sucesso.';
      await loadTabData('licenses');
    } catch (err) {
      state.error = err.message;
      render();
    }
  });

  root.querySelector('[data-close-klic]')?.addEventListener('click', () => {
    state.issuedKlic = null;
    render();
  });

  root.querySelector('[data-download-issued-klic]')?.addEventListener('click', () => {
    if (state.issuedKlic) downloadJson('license.klic', state.issuedKlic);
  });

  root.querySelector('[data-copy-issued-klic]')?.addEventListener('click', () => {
    if (state.issuedKlic) copyText(JSON.stringify(state.issuedKlic, null, 2), 'Arquivo .klic');
  });

  root.querySelectorAll('[data-download-license]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lic = state.licenses.find((l) => l.id === btn.dataset.downloadLicense);
      if (lic?.signed_payload) {
        downloadJson(`license-${lic.id.slice(0, 8)}.klic`, lic.signed_payload);
      }
    });
  });

  root.querySelectorAll('[data-revoke-license]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.revokeLicense(btn.dataset.revokeLicense);
        state.notice = 'Licença revogada e registrada em auditoria.';
        await loadTabData('licenses');
      } catch (err) {
        state.error = err.message;
        render();
      }
    });
  });

  // White Label
  root.querySelector('#brand-company-select')?.addEventListener('change', (e) => {
    state.selectedBrandCompanyId = e.target.value;
    render();
  });

  const updatePreview = () => {
    const p = root.querySelector('#wl-primary')?.value || '#0284c7';
    const a = root.querySelector('#wl-accent')?.value || '#0ea5e9';
    const n = root.querySelector('#wl-app-name')?.value || 'Konnexy PDV';
    const box = root.querySelector('#brand-preview');
    const title = root.querySelector('#preview-app-name');
    if (box) box.style.background = `linear-gradient(135deg, ${p}, ${a})`;
    if (title) title.textContent = n;
  };
  root.querySelector('#wl-primary')?.addEventListener('input', updatePreview);
  root.querySelector('#wl-accent')?.addEventListener('input', updatePreview);
  root.querySelector('#wl-app-name')?.addEventListener('input', updatePreview);

  root.querySelector('#brand-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const companyId = form.dataset.companyId;
    const fd = new FormData(form);
    const primaryColor = String(fd.get('primaryColor') || '#0284c7');
    const accentColor = String(fd.get('accentColor') || '#0ea5e9');
    const config = {
      brandId: String(fd.get('brandId') || '').trim(),
      appName: String(fd.get('appName') || '').trim(),
      companyName: String(fd.get('companyName') || '').trim(),
      tradeName: String(fd.get('tradeName') || '').trim(),
      cnpj: String(fd.get('cnpj') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      theme: {
        mode: 'light',
        primaryColor,
        primaryHover: primaryColor,
        accentColor,
        borderRadius: '0.5rem',
      },
      receipt: {
        showLogo: true,
        headerLines: [],
        footer: String(fd.get('receiptFooter') || '').trim(),
      },
    };
    try {
      await api.saveBrandConfig(companyId, config);
      state.notice = 'Configuração White Label salva no Neon.';
      await loadTabData('whitelabel');
    } catch (err) {
      state.error = err.message;
      render();
    }
  });

  root.querySelector('[data-export-brand]')?.addEventListener('click', (e) => {
    const companyId = e.currentTarget.dataset.exportBrand;
    const row = state.brandConfigs.find((b) => b.company_id === companyId);
    if (!row?.config) {
      state.error = 'Salve a configuração White Label antes de exportar o brand.config.json.';
      render();
      return;
    }
    downloadJson(`brand.${row.config.brandId || 'client'}.config.json`, row.config);
  });
}

function render() {
  const root = document.querySelector('#app');
  root.innerHTML = state.authenticated ? renderApp() : renderLogin();
  bindEvents();
}

async function bootstrap() {
  render();
  try {
    const h = await api.health();
    state.health = { checked: true, ok: h?.ok === true };
  } catch {
    state.health = { checked: true, ok: false };
  }

  try {
    const me = await api.me();
    if (me?.authenticated) {
      state.authenticated = true;
      state.adminEmail = me.email || '';
      await loadTabData('dashboard');
      return;
    }
  } catch {
    state.authenticated = false;
  }

  render();
}

bootstrap();
