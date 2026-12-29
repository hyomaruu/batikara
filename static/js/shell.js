/* ===== App shell: sidebar, navigation, role, stock health ===== */
import { $, $$, initials, statusOf } from './util.js';

const VIEW_META = {
  overview: { eyebrow: 'Ruang kerja', title: 'Ringkasan' },
  products: { eyebrow: 'Inventaris', title: 'Produk' },
  orders: { eyebrow: 'Penjualan', title: 'Pesanan' },
  users: { eyebrow: 'Akses', title: 'Pengguna' },
  activity: { eyebrow: 'Jejak audit', title: 'Aktivitas' },
  locations: { eyebrow: 'Inventaris', title: 'Lokasi & Transfer' },
  purchases: { eyebrow: 'Pengadaan', title: 'Pembelian' },
  customers: { eyebrow: 'Penjualan', title: 'Pelanggan & Piutang' },
  reports: { eyebrow: 'Keuangan', title: 'Laporan Laba-Rugi' },
  settings: { eyebrow: 'Preferensi', title: 'Pengaturan' }
};

let callbacks = {};
const SIDEBAR_KEY = 'kb-sidebar';

function readCollapsed() {
  try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { return false; }
}

function applyCollapsed(collapsed, { persist = true } = {}) {
  const shell = $('#dashView');
  if (!shell) return;
  shell.classList.toggle('sidebar-collapsed', collapsed);
  const btn = $('#sidebarCollapse');
  if (btn) {
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.setAttribute('aria-label', collapsed ? 'Buka navigasi' : 'Ciutkan navigasi');
    btn.setAttribute('title', collapsed ? 'Buka navigasi' : 'Ciutkan navigasi');
  }
  if (persist) {
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open'); } catch { /* abaikan */ }
  }
}

export function toggleSidebarCollapsed() {
  const shell = $('#dashView');
  if (!shell) return;
  applyCollapsed(!shell.classList.contains('sidebar-collapsed'));
}

export function openSidebar() {
  $('#sidebar')?.classList.add('open');
  $('#navScrim')?.classList.add('open');
  $('#menuBtn')?.setAttribute('aria-expanded', 'true');
}

export function closeSidebar() {
  $('#sidebar')?.classList.remove('open');
  $('#navScrim')?.classList.remove('open');
  $('#menuBtn')?.setAttribute('aria-expanded', 'false');
}

export function openShortcutsDialog() {
  const dialog = $('#shortcutsDialog');
  if (dialog && !dialog.open) dialog.showModal();
}

export function applyRole(user) {
  if (!user) return;
  const isUser = user.role !== 'admin';
  document.body.classList.toggle('role-user', isUser);
  document.body.dataset.role = user.role || 'user';
  const nameEl = $('#userName');
  const roleEl = $('#userRole');
  const avatarEl = $('#avatar');
  if (nameEl) nameEl.textContent = user.name || user.username;
  if (roleEl) roleEl.textContent = user.role === 'admin' ? 'Administrator' : 'Pengguna';
  if (avatarEl) avatarEl.textContent = initials(user.name || user.username);
}

export function updateSidebarStats(products) {
  const list = Array.isArray(products) ? products : [];
  const total = list.length;
  let ok = 0, low = 0, out = 0;
  for (const p of list) {
    const s = statusOf(p).key;
    if (s === 'ok') ok++;
    else if (s === 'low') low++;
    else out++;
  }
  const need = low + out;
  const pct = total ? Math.round((ok / total) * 100) : 0;

  const pctEl = $('#sideStockPct');
  const fill = $('#sideStockFill');
  const label = $('#sideStockLabel');
  if (pctEl) pctEl.textContent = total ? `${pct}%` : 'â€”';
  if (fill) {
    fill.style.width = total ? `${pct}%` : '0%';
    fill.classList.toggle('is-low', total > 0 && pct < 50 && pct > 0);
    fill.classList.toggle('is-out', total > 0 && pct === 0);
  }
  if (label) {
    label.textContent = total
      ? (need === 0 ? `${ok} dari ${total} produk aman stok.` : `${ok} dari ${total} produk aman stok Â· ${need} perlu restok.`)
      : 'Belum ada produk di katalog.';
  }

  const productCount = $('#navProductCount');
  const lowCount = $('#navLowCount');
  const bell = $('#bellBadge');
  if (productCount) productCount.textContent = String(total);
  if (lowCount) {
    lowCount.textContent = String(need);
    lowCount.classList.toggle('hidden', need === 0);
  }
  if (bell) {
    bell.textContent = need > 99 ? '99+' : String(need);
    bell.classList.toggle('hidden', need === 0);
  }
}

export function showView(view) {
  const meta = VIEW_META[view] || VIEW_META.overview;
  $$('.nav-item').forEach((btn) => {
    const active = btn.dataset.view === view;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  $$('.view').forEach((section) => {
    const active = section.id === `view-${view}`;
    section.classList.toggle('hidden', !active);
    if (active) {
      section.classList.remove('view-enter');
      void section.offsetWidth;
      section.classList.add('view-enter');
    }
  });
  const eyebrow = $('#pageEyebrow');
  const title = $('#pageTitle');
  if (eyebrow) eyebrow.textContent = meta.eyebrow;
  if (title) title.textContent = meta.title;
  document.title = `${meta.title} Â· Katalog Batik`;
  closeSidebar();
}

export function initShell(handlers = {}) {
  callbacks = handlers;

  $$('.nav-item').forEach((btn) => {
    const label = btn.querySelector('span')?.textContent?.trim();
    if (label && !btn.title) btn.title = label;
    btn.addEventListener('click', () => callbacks.onNavigate?.(btn.dataset.view));
  });

  applyCollapsed(readCollapsed(), { persist: false });
  $('#sidebarCollapse')?.addEventListener('click', toggleSidebarCollapsed);
  $('#menuBtn')?.addEventListener('click', openSidebar);
  $('#sidebarClose')?.addEventListener('click', closeSidebar);
  $('#navScrim')?.addEventListener('click', closeSidebar);
  $('#paletteBtn')?.addEventListener('click', () => callbacks.onPalette?.());
  $('#bellBtn')?.addEventListener('click', () => callbacks.onBell?.());
  $('#logoutBtn')?.addEventListener('click', () => callbacks.onLogout?.());
  $('#shortcutsBtn')?.addEventListener('click', openShortcutsDialog);
  $('#closeShortcutsBtn')?.addEventListener('click', () => $('#shortcutsDialog')?.close());

  window.addEventListener('resize', () => {
    if (window.innerWidth > 960) closeSidebar();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && $('#sidebar')?.classList.contains('open')) closeSidebar();
  });
}
