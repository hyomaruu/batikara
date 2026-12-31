/* ===== Settings view: profile, theme handled by theme.js, local prefs ===== */
import { api } from './api.js';
import { state, resetPrefs } from './state.js';
import { $, escapeHTML, formatDateTime } from './util.js';
import { applyRole } from './shell.js';
import { applyAccent, accentLabel, syncAccentControls } from './theme.js';
import { toastSuccess, toastError, toastInfo } from './toast.js';
import { setAlert, setBusy } from './product-helpers.js';

const LAST_LOGIN_PREFIX = 'kb-last-login:';
const RESTORE_FLAG = 'kb-restore-ok';
let handlers = {};
let busy = false;
let pendingRestore = null;

const $id = (id) => document.getElementById(id);

export function readLastLogin(username) {
  if (!username) return null;
  try {
    const raw = localStorage.getItem(LAST_LOGIN_PREFIX + username);
    return raw && !Number.isNaN(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function rememberLastLogin(username, when = new Date()) {
  if (!username) return null;
  try {
    const d = when instanceof Date ? when : new Date(when);
    if (Number.isNaN(d.getTime())) return null;
    const iso = d.toISOString();
    localStorage.setItem(LAST_LOGIN_PREFIX + username, iso);
    return iso;
  } catch {
    return null;
  }
}

function currentTenant() {
  try { return localStorage.getItem('tenant') || 'default'; } catch { return 'default'; }
}

let workspaceCache = null;

function canManageTenants() {
  if (currentTenant() !== 'default') return false;
  // Kontrak /api/workspace tidak menjamin field permissions; bila backend
  // mengirimnya pakai itu, fallback ke role admin (seed admin = tenant.manage).
  const perms = workspaceCache?.permissions;
  if (Array.isArray(perms)) return perms.includes('tenant.manage');
  return state.user?.role === 'admin';
}

// Normalisasi respons workspace ke bentuk kontrak:
// {slug,name,plan,status,limits:{products,users,locations},usage:{...}}
// Toleran bentuk lama (ws.tenant + max_* / usage datar) hanya sebagai fallback.
function normalizeWorkspace(ws) {
  if (!ws || typeof ws !== 'object') return null;
  const tenant = ws.tenant && typeof ws.tenant === 'object' ? ws.tenant : {};
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');
  const limits = (ws.limits && typeof ws.limits === 'object') ? ws.limits : {};
  const usage = (ws.usage && typeof ws.usage === 'object') ? ws.usage : {};
  const usageFrom = {
    products: pick(usage.products, ws.products, tenant.products),
    users: pick(usage.users, ws.users, tenant.users),
    locations: pick(usage.locations, ws.locations, tenant.locations),
  };
  return {
    slug: pick(ws.slug, tenant.slug),
    name: pick(ws.name, tenant.name),
    plan: pick(ws.plan, tenant.plan),
    status: pick(ws.status, tenant.status),
    accent: pick(ws.accent, tenant.accent),
    permissions: ws.permissions,
    limits: {
      products: pick(limits.products, tenant.max_products, ws.max_products),
      users: pick(limits.users, tenant.max_users, ws.max_users),
      locations: pick(limits.locations, tenant.max_locations, ws.max_locations),
    },
    usage: usageFrom,
    raw: ws,
  };
}

// Normalisasi satu TenantMeta (GET /api/tenants metadata / PATCH response)
// ke bentuk kontrak {slug,name,plan,status,limits:{...}}.
function normalizeTenantMeta(t) {
  if (!t || typeof t !== 'object') return null;
  const limits = (t.limits && typeof t.limits === 'object') ? t.limits : {};
  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');
  return {
    slug: pick(t.slug),
    name: pick(t.name),
    plan: pick(t.plan),
    status: pick(t.status),
    limits: {
      products: pick(limits.products, t.max_products),
      users: pick(limits.users, t.max_users),
      locations: pick(limits.locations, t.max_locations),
    },
  };
}

function quotaRow(label, used, limit) {
  const u = Number(used) || 0;
  const lim = Number(limit) || 0;
  const unlimited = lim <= 0;
  const pct = unlimited ? 0 : Math.min(100, Math.round((u / lim) * 100));
  const fillClass = unlimited ? '' : u >= lim ? ' is-out' : pct >= 80 ? ' is-low' : '';
  const valueText = unlimited ? `${u} / Tak terbatas` : `${u} / ${lim}`;
  const bar = unlimited
    ? '<div class="progress" aria-hidden="true"><span class="progress-fill" style="width:0%"></span></div>'
    : `<div class="progress" role="progressbar" aria-label="Kuota ${escapeHTML(label)}" aria-valuemin="0" aria-valuemax="${lim}" aria-valuenow="${Math.min(u, lim)}"><span class="progress-fill${fillClass}" style="width:${pct}%"></span></div>`;
  return `<div class="quota-row"><div class="quota-head"><span>${escapeHTML(label)}</span><span>${escapeHTML(valueText)}</span></div>${bar}</div>`;
}

function renderWorkspace() {
  const ws = normalizeWorkspace(workspaceCache);
  if (!ws) return;
  const { usage, limits } = ws;
  const plan = String(ws.plan || 'free').toLowerCase();
  const status = String(ws.status || 'active').toLowerCase();
  const accent = String(ws.accent || 'sogan').toLowerCase();
  const nameEl = $id('workspaceName');
  const slugEl = $id('workspaceSlug');
  const planEl = $id('workspacePlan');
  const statusEl = $id('workspaceStatus');
  const quotaEl = $id('workspaceQuota');
  const accentEl = $id('workspaceAccent');
  const accentHint = $id('workspaceAccentHint');
  const canManage = canManageTenants();
  if (accentEl) {
    accentEl.value = accent;
    accentEl.disabled = !canManage;
  }
  syncAccentControls();
  if (accentHint) {
    accentHint.textContent = canManage
      ? 'Preset diterapkan ke seluruh tombol, tab aktif, dan indikator.'
      : 'Hanya pengelola tenant default yang dapat mengubah aksen.';
  }
  if (nameEl) nameEl.textContent = ws.name || ws.slug || '—';
  if (slugEl) slugEl.textContent = ws.slug || currentTenant() || '—';
  if (planEl) {
    planEl.textContent = plan;
    planEl.className = 'tag tag-outline';
  }
  if (statusEl) {
    statusEl.textContent = status;
    statusEl.className = `tag ${status === 'active' ? 'tag-admin' : 'tag-danger'}`;
  }
  if (quotaEl) {
    quotaEl.innerHTML = [
      quotaRow('Produk', usage.products, limits.products),
      quotaRow('Pengguna', usage.users, limits.users),
      quotaRow('Lokasi', usage.locations, limits.locations),
    ].join('');
  }
}

function renderWorkspaceError(message) {
  setAlert('workspaceError', message);
  for (const id of ['workspaceName', 'workspaceSlug', 'workspacePlan', 'workspaceStatus']) {
    const el = $id(id);
    if (el) el.textContent = '—';
  }
  const quotaEl = $id('workspaceQuota');
  if (quotaEl) quotaEl.innerHTML = '';
}

function tenantLimitText(lim) {
  const n = Number(lim);
  if (!Number.isFinite(n) || n <= 0) return 'Tak terbatas';
  return String(n);
}

function renderTenantAdmin(metas = [], show = false) {
  const panel = $id('tenantAdminPanel');
  const body = $id('tenantAdminBody');
  if (!panel || !body) return;
  panel.classList.toggle('hidden', !show);
  if (!show) {
    body.innerHTML = '';
    return;
  }
  setAlert('tenantAdminError', '');
  const plans = ['free', 'pro', 'enterprise'];
  const rows = (Array.isArray(metas) ? metas : [])
    .map(normalizeTenantMeta)
    .filter((t) => t && t.slug);
  body.innerHTML = rows.map((t) => {
    const slug = String(t.slug || '');
    const status = t.status === 'suspended' ? 'suspended' : 'active';
    const plan = String(t.plan || 'free').toLowerCase();
    const options = plans.map((p) => `<option value="${p}"${p === plan ? ' selected' : ''}>${p}</option>`).join('');
    const isDefault = slug === 'default';
    const actionLabel = status === 'active' ? 'Nonaktifkan' : 'Aktifkan';
    const disabled = isDefault && status === 'active'
      ? ' disabled title="Tenant default tidak dapat dinonaktifkan"'
      : '';
    const limitsText = `Produk ${tenantLimitText(t.limits.products)} · Pengguna ${tenantLimitText(t.limits.users)} · Lokasi ${tenantLimitText(t.limits.locations)}`;
    return `<tr>
      <td><strong>${escapeHTML(t.name || slug)}</strong><span class="cell-sub mono">${escapeHTML(slug)}</span><span class="cell-sub">${escapeHTML(limitsText)}</span></td>
      <td><select data-tenant-plan="${escapeHTML(slug)}" aria-label="Paket tenant ${escapeHTML(slug)}">${options}</select></td>
      <td><span class="tag ${status === 'active' ? 'tag-admin' : 'tag-danger'}">${escapeHTML(status)}</span></td>
      <td class="num"><button type="button" class="btn btn-sm ${status === 'active' ? 'btn-danger-ghost' : 'btn-outline'}" data-tenant-toggle="${escapeHTML(slug)}" data-tenant-status="${status}"${disabled}>${actionLabel}</button></td>
    </tr>`;
  }).join('');
}

async function updateTenant(slug, body, successMessage) {
  setAlert('tenantAdminError', '');
  try {
    const updated = await api(`/api/tenants/${encodeURIComponent(slug)}`, { method: 'PATCH', body });
    const meta = normalizeTenantMeta(updated);
    if (meta && meta.slug === currentTenant()) {
      workspaceCache = {
        ...(workspaceCache || {}),
        slug: meta.slug,
        name: meta.name ?? workspaceCache?.name,
        plan: meta.plan ?? workspaceCache?.plan,
        status: meta.status ?? workspaceCache?.status,
        limits: meta.limits,
      };
    }
    toastSuccess(successMessage);
  } catch (err) {
    const msg = err?.message || 'Gagal memperbarui tenant.';
    setAlert('tenantAdminError', msg);
    toastError(msg);
  }
  await loadSettingsData();
}

function onTenantAdminChange(event) {
  const sel = event.target.closest?.('[data-tenant-plan]');
  if (!sel) return;
  const slug = sel.dataset.tenantPlan;
  const plan = sel.value;
  sel.disabled = true;
  updateTenant(slug, { plan }, `Paket tenant "${slug}" diubah ke ${plan}.`);
}

function onWorkspaceAccentChange(event) {
  if (event.type === 'kb:accentchange') {
    const accent = event.detail?.accent;
    const sel = $id('workspaceAccent');
    if (!sel || sel.disabled || !accent) return;
    sel.value = accent;
    sel.disabled = true;
    syncAccentControls();
    updateTenant(currentTenant(), { accent }, `Warna aksen diubah ke ${accentLabel(accent)}.`);
    return;
  }
  const sel = event.target;
  if (!sel || sel.id !== 'workspaceAccent' || sel.disabled) return;
  const accent = applyAccent(sel.value);
  sel.disabled = true;
  updateTenant(currentTenant(), { accent }, `Warna aksen diubah ke ${accentLabel(accent)}.`);
}

function onTenantAdminClick(event) {
  const btn = event.target.closest?.('[data-tenant-toggle]');
  if (!btn || btn.disabled) return;
  const slug = btn.dataset.tenantToggle;
  const next = btn.dataset.tenantStatus === 'active' ? 'suspended' : 'active';
  if (next === 'suspended' && !window.confirm(`Nonaktifkan tenant "${slug}"? Workspace tidak dapat diakses sementara.`)) {
    return;
  }
  btn.disabled = true;
  const message = next === 'suspended'
    ? `Tenant "${slug}" dinonaktifkan.`
    : `Tenant "${slug}" diaktifkan kembali.`;
  updateTenant(slug, { status: next }, message);
}

async function loadSettingsData() {
  try {
    const raw = await api('/api/workspace');
    workspaceCache = normalizeWorkspace(raw);
    if (!workspaceCache) throw new Error('Data workspace tidak valid.');
    setAlert('workspaceError', '');
    renderWorkspace();
  } catch (err) {
    workspaceCache = null;
    renderWorkspaceError(err?.message || 'Gagal memuat data workspace.');
  }
  if (workspaceCache) applyAccent(workspaceCache.accent || 'sogan', false);
  syncAccentControls();
  await loadTenantList();
}

async function loadTenantList() {
  const sel = $id('tenantSelect');
  const cur = $id('tenantCurrent');
  if (cur) cur.textContent = currentTenant();
  if (!sel) return;
  if (!canManageTenants()) {
    sel.innerHTML = `<option value="${escapeHTML(currentTenant())}">${escapeHTML(currentTenant())}</option>`;
    sel.value = currentTenant();
    renderTenantAdmin([], false);
    return;
  }
  try {
    const res = await api('/api/tenants');
    // Kontrak: GET /api/tenants berisi per-tenant plan/status/limits.
    // Backend saat ini: {tenants: [slug], metadata: [TenantMeta]} — terima keduanya.
    const asObjects = Array.isArray(res?.tenants) && res.tenants.every((t) => t && typeof t === 'object');
    const metas = asObjects
      ? res.tenants
      : (Array.isArray(res?.metadata) ? res.metadata : []);
    const slugs = metas
      .map((t) => (typeof t === 'string' ? t : t?.slug))
      .filter(Boolean);
    const list = (Array.isArray(res?.tenants) && !asObjects ? res.tenants : slugs);
    const finalList = list.length ? list : ['default'];
    sel.innerHTML = finalList.map((t) => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('');
    sel.value = currentTenant();
    renderTenantAdmin(metas.length ? metas : finalList.map((s) => ({ slug: s })), true);
  } catch (err) {
    sel.innerHTML = `<option value="${escapeHTML(currentTenant())}">${escapeHTML(currentTenant())}</option>`;
    setAlert('tenantAdminError', err?.message || 'Gagal memuat daftar tenant.');
    renderTenantAdmin([], false);
  }
}

async function submitPassword(event) {
  event.preventDefault();
  if (busy) return;
  setAlert('pwError', '');
  const oldPass = $id('pwOld')?.value || '';
  const nw = $id('pwNew')?.value || '';
  const confirm = $id('pwConfirm')?.value || '';
  if (nw.length < 6) { setAlert('pwError', 'Password baru minimal 6 karakter.'); $id('pwNew')?.focus(); return; }
  if (nw !== confirm) { setAlert('pwError', 'Konfirmasi password baru tidak cocok.'); $id('pwConfirm')?.focus(); return; }
  busy = true; setBusy($id('savePasswordBtn'), true);
  try {
    await api('/api/me/password', { method: 'PUT', body: { old_password: oldPass, new_password: nw } });
    $id('pwOld').value = ''; $id('pwNew').value = ''; $id('pwConfirm').value = '';
    toastSuccess('Password berhasil diganti. Sesi lain Anda telah dicabut.');
  } catch (err) { setAlert('pwError', err?.message || 'Gagal mengganti password.'); }
  finally { busy = false; setBusy($id('savePasswordBtn'), false); }
}

async function submitTenantCreate(event) {
  event.preventDefault();
  if (busy) return;
  setAlert('tenantError', '');
  const body = {
    slug: ($id('tenantSlug')?.value || '').trim().toLowerCase(),
    admin_username: ($id('tenantAdminUser')?.value || '').trim(),
    admin_name: ($id('tenantAdminName')?.value || '').trim(),
    admin_password: $id('tenantAdminPass')?.value || '',
  };
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(body.slug) || body.slug === 'default') { setAlert('tenantError', 'Slug tidak valid (2-40 karakter huruf kecil/angka/-/_).'); return; }
  if (!body.admin_username) { setAlert('tenantError', 'Username admin wajib diisi.'); return; }
  if (body.admin_password.length < 6) { setAlert('tenantError', 'Password admin minimal 6 karakter.'); return; }
  busy = true; setBusy($id('createTenantBtn'), true);
  try {
    await api('/api/tenants', { method: 'POST', body });
    await loadTenantList();
    toastSuccess(`Tenant "${body.slug}" dibuat.`);
  } catch (err) { setAlert('tenantError', err?.message || 'Gagal membuat tenant.'); }
  finally { busy = false; setBusy($id('createTenantBtn'), false); }
}

function applyTenantChoice() {
  const sel = $id('tenantSelect');
  const next = sel?.value || 'default';
  try { localStorage.setItem('tenant', next); } catch { /* abaikan */ }
  const cur = $id('tenantCurrent');
  if (cur) cur.textContent = next;
  toastInfo(`Tenant aktif: ${next}. Muat ulang data…`);
  handlers.refresh?.();
}
export function renderSettings() {
  const user = state.user;
  if (!user) return;
  const usernameEl = $id('setUsername');
  const roleEl = $id('setRole');
  const nameEl = $id('setName');
  const lastEl = $id('lastLogin');
  if (usernameEl) usernameEl.textContent = user.username || '—';
  if (roleEl) {
    roleEl.textContent = user.role || 'user';
    roleEl.className = `tag ${user.role === 'admin' ? 'tag-admin' : 'tag-user'}`;
  }
  if (nameEl && document.activeElement !== nameEl) nameEl.value = user.name || '';
  if (lastEl) {
    lastEl.textContent = state.lastLogin
      ? formatDateTime(state.lastLogin)
      : 'Belum ada catatan login sebelumnya';
  }
  setAlert('setError', '');
  loadSettingsData();
}

async function submitProfile(event) {
  event.preventDefault();
  if (busy) return;
  setAlert('setError', '');
  const name = ($id('setName')?.value || '').trim();
  if (!name) {
    setAlert('setError', 'Nama tampil wajib diisi.');
    $id('setName')?.focus();
    return;
  }
  if (name.length > 120) {
    setAlert('setError', 'Nama tampil maksimal 120 karakter.');
    $id('setName')?.focus();
    return;
  }
  const btn = $id('saveProfileBtn');
  busy = true;
  setBusy(btn, true);
  try {
    const updated = await api('/api/me', { method: 'PUT', body: { name } });
    state.user = updated;
    if (Array.isArray(state.users)) {
      const idx = state.users.findIndex((u) => u.username === updated.username);
      if (idx >= 0) state.users[idx] = { ...state.users[idx], ...updated };
    }
    applyRole(updated);
    renderSettings();
    handlers.onProfileUpdated?.(updated);
    toastSuccess('Nama tampil diperbarui.');
  } catch (err) {
    setAlert('setError', err?.message || 'Gagal menyimpan profil.');
  } finally {
    busy = false;
    setBusy(btn, false);
  }
}

async function downloadBackup() {
  if (state.user?.role !== 'admin') return;
  const btn = $id('backupBtn');
  setBusy(btn, true);
  try {
    const res = await fetch('/api/backup', { credentials: 'same-origin' });
    if (!res.ok) {
      let msg = `Permintaan gagal (${res.status}).`;
      try { const data = await res.json(); if (data?.error) msg = data.error; } catch { /* abaikan */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : 'katalog-batik-backup.json';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toastSuccess('Backup JSON diunduh.');
  } catch (err) {
    toastError(err?.message || 'Gagal mengunduh backup.');
  } finally {
    setBusy(btn, false);
  }
}

function validateBackupShape(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'File backup harus berupa objek JSON.';
  if (!Array.isArray(data.users) || data.users.length === 0) return 'Backup tidak memiliki daftar pengguna.';
  if (!data.users.some((u) => u && u.role === 'admin')) return 'Backup harus memiliki minimal satu admin.';
  for (const key of ['products', 'movements', 'orders']) {
    if (data[key] != null && !Array.isArray(data[key])) return `Bagian "${key}" pada backup harus berupa array.`;
  }
  return '';
}

async function onRestoreFileChange(event) {
  const input = event.target;
  const file = input?.files && input.files[0];
  if (!file) return;
  setAlert('restoreError', '');
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('File backup terlalu besar (maks 5 MB).');
    const text = await file.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('File bukan JSON yang valid.');
    }
    const problem = validateBackupShape(data);
    if (problem) throw new Error(problem);
    pendingRestore = { data };
    const nameEl = $id('restoreFileName');
    if (nameEl) nameEl.textContent = file.name;
    const sumEl = $id('restoreSummary');
    if (sumEl) {
      const products = Array.isArray(data.products) ? data.products.length : 0;
      const orders = Array.isArray(data.orders) ? data.orders.length : 0;
      const movements = Array.isArray(data.movements) ? data.movements.length : 0;
      sumEl.textContent = `Isi backup: ${data.users.length} pengguna, ${products} produk, ${orders} pesanan, ${movements} mutasi stok.`;
    }
    $id('restoreDialog')?.showModal();
  } catch (err) {
    pendingRestore = null;
    input.value = '';
    toastError(err?.message || 'Gagal membaca file backup.');
  }
}

async function confirmRestore() {
  if (!pendingRestore || busy) return;
  const btn = $id('confirmRestoreBtn');
  busy = true;
  setBusy(btn, true);
  setAlert('restoreError', '');
  try {
    await api('/api/restore', { method: 'POST', body: { confirm: true, data: pendingRestore.data } });
    pendingRestore = null;
    $id('restoreDialog')?.close();
    try { sessionStorage.setItem(RESTORE_FLAG, '1'); } catch { /* abaikan */ }
    toastSuccess('Backup dipulihkan. Memuat ulang data…');
    setTimeout(() => location.reload(), 700);
  } catch (err) {
    setAlert('restoreError', err?.message || 'Gagal memulihkan backup.');
    busy = false;
    setBusy(btn, false);
  }
}

export function initSettings(nextHandlers = {}) {
  handlers = nextHandlers;
  $id('profileForm')?.addEventListener('submit', submitProfile);
  $id('passwordForm')?.addEventListener('submit', submitPassword);
  $id('tenantForm')?.addEventListener('submit', submitTenantCreate);
  $id('tenantApplyBtn')?.addEventListener('click', applyTenantChoice);
  $id('tenantAdminBody')?.addEventListener('change', onTenantAdminChange);
  $id('tenantAdminBody')?.addEventListener('click', onTenantAdminClick);
  $id('workspaceAccent')?.addEventListener('change', onWorkspaceAccentChange);
  window.addEventListener('kb:accentchange', onWorkspaceAccentChange);
  $id('backupBtn')?.addEventListener('click', downloadBackup);
  $id('restoreBtn')?.addEventListener('click', () => {
    if (state.user?.role !== 'admin') return;
    setAlert('restoreError', '');
    $id('restoreFile')?.click();
  });
  $id('restoreFile')?.addEventListener('change', onRestoreFileChange);
  $id('cancelRestoreBtn')?.addEventListener('click', () => $id('restoreDialog')?.close());
  $id('restoreDialog')?.addEventListener('close', () => {
    pendingRestore = null;
    const input = $id('restoreFile');
    if (input) input.value = '';
    const btn = $id('confirmRestoreBtn');
    if (btn) setBusy(btn, false);
  });
  $id('confirmRestoreBtn')?.addEventListener('click', confirmRestore);
  try {
    if (sessionStorage.getItem(RESTORE_FLAG)) {
      sessionStorage.removeItem(RESTORE_FLAG);
      toastSuccess('Data berhasil dipulihkan dari backup.');
    }
  } catch { /* abaikan */ }
  $id('resetPrefsBtn')?.addEventListener('click', () => {
    resetPrefs();
    applyAccent('sogan');
    syncAccentControls();
    handlers.onResetPrefs?.();
    toastSuccess('Preferensi lokal direset ke bawaan.');
  });
}
