/* ===== App orchestration: auth lifecycle, data loading, navigation, shortcuts ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, $$, statusOf } from './util.js';
import { initTheme, toggleTheme } from './theme.js';
import { initAuth, setLoginError, resetLoginForm, focusLogin } from './auth.js';
import {
  initShell, applyRole, updateSidebarStats, showView, openShortcutsDialog
} from './shell.js';
import { initOverview, renderOverview, openLowDialog } from './overview.js';
import { initProducts, renderProducts, resetFiltersUI } from './products.js';
import { openImportDialog } from './product-import.js';
import { openProductForm, openRestock, openProductDetail } from './product-dialogs.js';
import { openOrderDetailById } from './orders.js';
import { exportProductsCSV, todayStamp } from './product-helpers.js';
import { initUsers, renderUsers } from './users.js';
import { initOrders, renderOrders, loadOrders, cancelOrderViaDelete } from './orders.js';
import { initActivity, loadActivity, renderActivity, applyActivityFilterOptions } from './activity.js';
import {
  initSettings, renderSettings, readLastLogin, rememberLastLogin
} from './settings.js';
import { initPalette, openPalette } from './palette.js';
import { initRouter, parseHash, setRouteHash, pushRouteHash, runTransition } from './router.js';
import { initStockEvents, highlightStockChange } from './stock-events.js';
import { initBusiness, loadBusinessData, renderProfitLoss } from './business.js';
import { initReorder, openReorderDialog, refreshReorderReport, getReorderReport } from './reorder.js';
import { initDeleteDialog, openDeleteDialog } from './delete-dialog.js';
import { toastSuccess, toastError, toastInfo } from './toast.js';
import { mountReportsView } from './views/reports.js';
import { mountOverviewView } from './views/overview.js';
import { mountProductsView } from './views/products.js';
import { mountOrdersView } from './views/orders.js';
import { mountUsersView } from './views/users.js';
import { mountActivityView } from './views/activity.js';
import { mountLocationsView } from './views/locations.js';
import { mountPurchasesView } from './views/purchases.js';
import { mountCustomersView } from './views/customers.js';
import { mountSettingsView } from './views/settings.js';

let booted = false;
let gPrefixAt = 0;

/* ---------- Data loading ---------- */
async function loadCoreData() {
  const isAdmin = state.user?.role === 'admin';
  const [data, users, ordersRes] = await Promise.all([
    api('/api/data'),
    isAdmin ? api('/api/users') : Promise.resolve({ users: [] }),
    api('/api/orders').catch(() => null),
    refreshReorderReport().catch(() => null)
  ]);
  if (!state.user) return;
  state.products = Array.isArray(data?.products) ? data.products : [];
  state.movements = Array.isArray(data?.movements) ? data.movements : [];
  state.users = isAdmin && Array.isArray(users?.users) ? users.users : [];
  if (ordersRes && Array.isArray(ordersRes.orders)) state.orders = ordersRes.orders;
}

function renderAfterData() {
  if (!state.user) return;
  updateSidebarStats(state.products);
  renderOverview();
  renderProducts();
  renderOrders();
  if (state.user.role === 'admin') renderUsers();
  if (state.view === 'activity') renderActivity();
  if (state.view === 'settings') renderSettings();
}

async function refreshData() {
  try {
    await loadCoreData();
  } catch (err) {
    if (err?.status === 401) return false;
    toastError(err?.message ? `Data terbaru gagal dimuat: ${err.message}` : 'Data terbaru gagal dimuat.');
  }
  renderAfterData();
  return true;
}

/* ---------- Navigation ---------- */
function applyStockEvent(ev) {
  if (!state.user) return;
  const pid = Number(ev?.product_id);
  const stock = Number(ev?.stock);
  if (!Number.isInteger(pid) || !Number.isFinite(stock)) return;
  const idx = state.products.findIndex((p) => Number(p.id) === pid);
  if (idx < 0) {
    // Produk baru/asing: muat ulang data agar daftar akurat.
    refreshData();
    return;
  }
  const prev = Number(state.products[idx].stock) || 0;
  state.products[idx] = { ...state.products[idx], stock };
  updateSidebarStats(state.products);
  if (state.view === 'products') renderProducts();
  else if (state.view === 'overview') renderOverview();
  if (stock !== prev) window.dispatchEvent(new CustomEvent('kb:stocksignal', {
    detail: { product_id: pid, delta: stock - prev, stock }
  }));
}

function applyHashRoute(route) {
  if (!state.user) return;
  const { view, segments, params } = route;
  if (view === 'products') {
    state.filters.query = params.get('q') || '';
    state.filters.category = params.get('category') || '';
    state.filters.motif = params.get('motif') || '';
    state.filters.status = params.get('status') || '';
    const page = Number(params.get('page'));
    if (Number.isInteger(page) && page > 0) state.page = page;
    navigate('products', { push: false });
    // Deep link produk: #/products/{id}
    const pid = Number(segments[1]);
    if (Number.isInteger(pid) && pid > 0) {
      requestAnimationFrame(() => openProductDetail(pid));
    }
    return;
  }
  if (view === 'orders' && segments[1]) {
    navigate('orders', { push: false });
    const oid = Number(segments[1]);
    if (Number.isInteger(oid) && oid > 0) {
      // orders dimuat asinkron; coba segera dan sekali lagi setelah load.
      requestAnimationFrame(() => {
        if (!openOrderDetailById(oid)) {
          loadOrders().then(() => openOrderDetailById(oid));
        }
      });
    }
    return;
  }
  navigate(view, { push: false });
}

function routeParamsFor(view) {
  if (view !== 'products') return {};
  const params = {};
  if (state.filters.query) params.q = state.filters.query;
  if (state.filters.category) params.category = state.filters.category;
  if (state.filters.motif) params.motif = state.filters.motif;
  if (state.filters.status) params.status = state.filters.status;
  if (state.page > 1) params.page = String(state.page);
  return params;
}

function navigate(view, { push = true } = {}) {
  if (!state.user) return;
  const allowed = ['overview', 'products', 'orders', 'users', 'activity', 'locations', 'purchases', 'customers', 'reports', 'settings'];
  let next = allowed.includes(view) ? view : 'overview';
  if (next === 'users' && state.user.role !== 'admin') {
    toastInfo('Halaman Pengguna hanya dapat diakses admin.');
    next = 'overview';
  }
  state.view = next;
  runTransition(() => {
    showView(next);
    if (next === 'overview') renderOverview();
    else if (next === 'products') renderProducts();
    else if (next === 'orders') {
      renderOrders();
      loadOrders();
    }
    else if (next === 'users') renderUsers();
    else if (next === 'activity') {
      renderActivity();
      loadActivity();
    }
    else if (next === 'locations' || next === 'purchases' || next === 'customers') loadBusinessData();
    else if (next === 'reports') renderProfitLoss();
    else if (next === 'settings') renderSettings();
  });
  if (push) {
    if (next === 'products') setRouteHash(next, routeParamsFor(next));
    else pushRouteHash(next);
  }
}

/* ---------- Login / session lifecycle ---------- */
function exitToLogin() {
  $$('dialog[open]').forEach((dialog) => {
    try { dialog.close(); } catch { /* abaikan */ }
  });
  state.user = null;
  state.products = [];
  state.movements = [];
  state.orders = [];
  state.users = [];
  state.activities = [];
  state.selected.clear();
  state.detailId = null;
  state.view = 'overview';
  state.lastLogin = null;
  resetFiltersUI();
  $('#dashView')?.classList.add('hidden');
  $('#loginView')?.classList.remove('hidden');
  document.body.classList.remove('role-user');
  delete document.body.dataset.role;
  document.title = 'Katalog Batik — Ruang Kerja Inventaris';
}

function handleUnauthorized() {
  if (!state.user) return;
  exitToLogin();
  resetLoginForm();
  setLoginError('Sesi berakhir. Silakan masuk kembali.');
  focusLogin();
}

async function enterApp(user) {
  state.user = user;
  state.products = [];
  state.movements = [];
  state.orders = [];
  state.users = [];
  state.activities = [];
  state.selected.clear();
  state.detailId = null;
  state.view = 'overview';
  state.page = 1;
  resetFiltersUI();
  $('#loginView')?.classList.add('hidden');
  $('#dashView')?.classList.remove('hidden');
  applyRole(user);
  updateSidebarStats([]);
  renderOverview();
  renderUsers();
  renderSettings();
  showView('overview');
  await refreshData();
  applyHashRoute(parseHash());
}

async function handleLogin(user, { fromLogin = false } = {}) {
  setLoginError('');
  if (fromLogin) {
    const previous = readLastLogin(user?.username);
    rememberLastLogin(user?.username);
    state.lastLogin = previous;
  } else {
    state.lastLogin = readLastLogin(user?.username);
  }
  await enterApp(user);
}

async function handleLogout() {
  try {
    await api('/api/logout', { method: 'POST', auth: false });
  } catch {
    /* tetap keluar dari tampilan lokal */
  }
  exitToLogin();
  resetLoginForm();
  focusLogin();
}

/* ---------- Shared actions ---------- */
function openNewProduct() {
  if (state.user?.role !== 'admin') return;
  openProductForm(null);
}

function openImport() {
  if (state.user?.role !== 'admin') return;
  openImportDialog();
}

function exportAllProducts() {
  exportProductsCSV(state.products, `katalog-batik-${todayStamp()}.csv`);
}

function handleBell() {
  const low = state.products.filter((p) => statusOf(p).key !== 'ok').length;
  if (low > 0) openLowDialog();
  else toastInfo('Semua stok aman. Tidak ada produk yang perlu restok.');
}

function handleResetPrefs() {
  resetFiltersUI();
  renderProducts();
  renderSettings();
}

function handleProfileUpdated() {
  if (!state.user) return;
  applyRole(state.user);
  renderOverview();
  if (state.user.role === 'admin') renderUsers();
}

async function performDelete(target) {
  if (!state.user) throw new Error('Sesi tidak aktif.');
  if (target.kind === 'product') {
    await api(`/api/products/${target.id}`, { method: 'DELETE' });
    state.selected.delete(Number(target.id));
    await refreshData();
    toastSuccess(`Produk "${target.name}" dihapus.`);
    return;
  }
  if (target.kind === 'products') {
    const ids = Array.isArray(target.ids) ? target.ids : [];
    let done = 0;
    try {
      for (const id of ids) {
        await api(`/api/products/${id}`, { method: 'DELETE' });
        state.selected.delete(Number(id));
        done += 1;
      }
    } catch (err) {
      if (done > 0) await refreshData();
      const detail = err?.message || 'Gagal menghapus produk.';
      throw new Error(done > 0 ? `${done} dari ${ids.length} produk terhapus. ${detail}` : detail);
    }
    await refreshData();
    toastSuccess(`${done} produk dihapus.`);
    return;
  }
  if (target.kind === 'user') {
    await api(`/api/users/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
    await refreshData();
    toastSuccess(`Pengguna "${target.name}" dihapus.`);
    return;
  }
  if (target.kind === 'order-cancel') {
    await cancelOrderViaDelete(target.id);
    return;
  }
  throw new Error('Jenis data tidak dikenal.');
}

/* ---------- Global UI bindings ---------- */
function isTypingTarget(target) {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function hasOpenDialog() {
  return Boolean(document.querySelector('dialog[open]'));
}

function handleGlobalKeydown(event) {
  if (event.repeat) return;
  const key = event.key || '';
  const modifier = event.ctrlKey || event.metaKey;

  if (modifier && key.toLowerCase() === 'k') {
    if (!state.user || hasOpenDialog()) return;
    event.preventDefault();
    openPalette();
    return;
  }
  if (!state.user || modifier || event.altKey) return;
  if (hasOpenDialog() || isTypingTarget(event.target)) return;

  if (key === '/') {
    event.preventDefault();
    navigate('products');
    requestAnimationFrame(() => {
      const input = $('#filterSearch');
      input?.focus();
      input?.select?.();
    });
    return;
  }
  if ((key === 'n' || key === 'N') && state.user.role === 'admin') {
    event.preventDefault();
    openNewProduct();
    return;
  }
  if (key === 'g' || key === 'G') {
    gPrefixAt = Date.now();
    return;
  }
  if (gPrefixAt && Date.now() - gPrefixAt < 1200) {
    gPrefixAt = 0;
    const map = { r: 'overview', p: 'products', o: 'orders', u: 'users', a: 'activity', s: 'settings' };
    const dest = map[key.toLowerCase()];
    if (dest) {
      if (dest === 'users' && state.user.role !== 'admin') { toastInfo('Halaman Pengguna hanya dapat diakses admin.'); return; }
      event.preventDefault();
      navigate(dest);
      return;
    }
    if (key === 'b' || key === 'B') {
      event.preventDefault();
      openReorderDialog();
      return;
    }
  }
  if (key === '?') {
    event.preventDefault();
    openShortcutsDialog();
  }
}

function bindGlobalUi() {
  window.addEventListener('kb:unauthorized', handleUnauthorized);

  $$('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  $$('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.closeDialog;
      if (id) document.getElementById(id)?.close();
    });
  });

  document.addEventListener('keydown', handleGlobalKeydown);
}

export async function initApp() {
  if (booted) return;
  booted = true;

  const mainEl = document.getElementById('mainContent');
  mountOverviewView(mainEl);
  mountProductsView(mainEl);
  mountOrdersView(mainEl);
  mountUsersView(mainEl);
  mountActivityView(mainEl);
  mountLocationsView(mainEl);
  mountPurchasesView(mainEl);
  mountCustomersView(mainEl);
  mountReportsView(mainEl);
  mountSettingsView(mainEl);
  initTheme();
  initAuth({ onLogin: handleLogin });
  initShell({
    onNavigate: navigate,
    onLogout: handleLogout,
    onPalette: () => { if (state.user) openPalette(); },
    onBell: handleBell
  });
  initOverview({
    exportAll: exportAllProducts,
    openNew: openNewProduct,
    openDetail: openProductDetail,
    openRestock,
    openReorder: openReorderDialog,
    reorder: getReorderReport,
    navigate
  });
  initReorder({ openRestock });
  initProducts({ refresh: refreshData, confirmDelete: openDeleteDialog });
  initOrders({ refresh: refreshData, confirmDelete: openDeleteDialog });
  initUsers({ refresh: refreshData, confirmDelete: openDeleteDialog });
  initActivity();
  applyActivityFilterOptions();
  initSettings({
    onResetPrefs: handleResetPrefs,
    onProfileUpdated: handleProfileUpdated
  });
  initPalette({
    navigate,
    openNew: openNewProduct,
    openReorder: openReorderDialog,
    openBackup: () => { if (state.user?.role === 'admin') document.getElementById('backupBtn')?.click(); },
    openRestore: () => { if (state.user?.role === 'admin') document.getElementById('restoreBtn')?.click(); },
    openOrder: () => {
      if (!state.user) return;
      navigate('orders');
      requestAnimationFrame(() => document.getElementById('newOrderBtn')?.click());
    },
    exportOrders: () => {
      if (!state.user) return;
      const btn = document.getElementById('exportOrdersBtn');
      navigate('orders');
      requestAnimationFrame(() => btn?.click());
    },
    openImport,
    openExport: exportAllProducts,
    refresh: refreshData,
    toggleTheme,
    openShortcuts: openShortcutsDialog,
    openLogout: handleLogout,
    openDetail: openProductDetail
  });
  initDeleteDialog(performDelete);
  initBusiness({ refresh: refreshData });
  bindGlobalUi();
  initRouter((route) => applyHashRoute(route));
  initStockEvents({
    onStock: (ev) => applyStockEvent(ev),
    refresh: refreshData,
  });
  window.addEventListener('kb:stocksignal', (event) => highlightStockChange(event.detail));

  try {
    const me = await api('/api/me', { auth: false });
    await handleLogin(me, { fromLogin: false });
  } catch (err) {
    exitToLogin();
    resetLoginForm();
    if (err?.status === 401) {
      setLoginError('');
    } else {
      setLoginError(err?.message || 'Tidak dapat memeriksa sesi. Silakan masuk kembali.');
    }
    focusLogin();
  }
}
