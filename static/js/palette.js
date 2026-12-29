/* ===== Command palette ===== */
import { state } from './state.js';
import { $, escapeHTML, formatNumber, icon, swatchHTML } from './util.js';

let handlers = {};
let items = [];
let activeIndex = 0;

const $id = (id) => document.getElementById(id);

function pageItems() {
  const pages = [
    { id: 'overview', label: 'Ringkasan', sub: 'KPI, nilai stok, dan prioritas restok', icon: 'home', keywords: 'dashboard beranda overview' },
    { id: 'products', label: 'Produk', sub: 'Katalog, filter, stok, dan harga', icon: 'box', keywords: 'katalog inventaris barang' },
    { id: 'orders', label: 'Pesanan', sub: 'Pesanan pelanggan dan status pembayaran', icon: 'box', keywords: 'order penjualan checkout pelanggan' },
    { id: 'users', label: 'Pengguna', sub: 'Kelola akun dan peran', icon: 'users', keywords: 'user akun admin', admin: true },
    { id: 'activity', label: 'Aktivitas', sub: 'Jejak audit aksi terbaru', icon: 'activity', keywords: 'log audit riwayat' },
    { id: 'settings', label: 'Pengaturan', sub: 'Profil, tema, dan preferensi lokal', icon: 'settings', keywords: 'setting preferensi tema profil' }
  ];
  return pages
    .filter((p) => !p.admin || state.user?.role === 'admin')
    .map((p) => ({
      group: 'Halaman',
      label: p.label,
      sub: p.sub,
      keywords: p.keywords,
      hint: 'Halaman',
      icon: p.icon,
      run: () => handlers.navigate?.(p.id)
    }));
}

function actionItems() {
  const admin = state.user?.role === 'admin';
  const list = [];
  list.push({
    group: 'Aksi',
    label: 'Pesanan baru',
    sub: 'Buat pesanan dari katalog yang tersedia',
    keywords: 'order checkout penjualan buat pesanan',
    hint: 'Aksi',
    icon: 'plus',
    run: () => handlers.openOrder?.()
  });
  if (admin) {
    list.push({
      group: 'Aksi',
      label: 'Tambah produk baru',
      sub: 'Buka formulir produk baru',
      keywords: 'new buat tambah produk',
      hint: 'N',
      icon: 'plus',
      run: () => handlers.openNew?.()
    });
    list.push({
      group: 'Aksi',
      label: 'Impor produk dari CSV',
      sub: 'Unggah banyak produk sekaligus',
      keywords: 'import csv unggah upload',
      hint: 'Aksi',
      icon: 'upload',
      run: () => handlers.openImport?.()
    });
  }
  list.push({
    group: 'Aksi',
    label: 'Ekspor katalog ke CSV',
    sub: 'Unduh semua produk sebagai file CSV',
    keywords: 'export csv unduh download',
    hint: 'Aksi',
    icon: 'download',
    run: () => handlers.openExport?.()
  });
  list.push({
    group: 'Aksi',
    label: 'Ekspor pesanan ke CSV',
    sub: 'Unduh daftar pesanan sesuai filter yang tampil',
    keywords: 'export csv pesanan order unduh download',
    hint: 'Aksi',
    icon: 'download',
    run: () => handlers.exportOrders?.()
  });
  list.push({
    group: 'Aksi',
    label: 'Rencana pembelian ulang',
    sub: 'Saran restok produk menipis dan habis beserta estimasi biaya',
    keywords: 'reorder restok saran pembelian pengadaan beli',
    hint: 'G B',
    icon: 'layers',
    run: () => handlers.openReorder?.()
  });
  if (admin) {
    list.push({
      group: 'Aksi',
      label: 'Backup JSON',
      sub: 'Unduh salinan lengkap data katalog',
      keywords: 'backup cadangan unduh download json',
      hint: 'Aksi',
      icon: 'shield',
      run: () => handlers.openBackup?.()
    });
    list.push({
      group: 'Aksi',
      label: 'Pulihkan backup JSON',
      sub: 'Timpa seluruh data dari file backup (admin)',
      keywords: 'restore pulihkan backup cadangan json timpa',
      hint: 'Aksi',
      icon: 'shield',
      run: () => handlers.openRestore?.()
    });
  }
  list.push({
    group: 'Aksi',
    label: 'Muat ulang data',
    sub: 'Ambil data produk dan stok terbaru dari server',
    keywords: 'refresh reload muat ulang sinkron',
    hint: 'Aksi',
    icon: 'refresh',
    run: () => handlers.refresh?.()
  });
  list.push({
    group: 'Aksi',
    label: 'Ganti tema tampilan',
    sub: 'Beralih antara tema terang dan gelap',
    keywords: 'theme tema gelap terang dark light',
    hint: 'Aksi',
    icon: 'moon',
    run: () => handlers.toggleTheme?.()
  });
  list.push({
    group: 'Aksi',
    label: 'Pintasan keyboard',
    sub: 'Lihat semua pintasan yang tersedia',
    keywords: 'shortcut keyboard bantuan help',
    hint: '?',
    icon: 'info',
    run: () => handlers.openShortcuts?.()
  });
  list.push({
    group: 'Aksi',
    label: 'Keluar dari akun',
    sub: 'Akhiri sesi di browser ini',
    keywords: 'logout keluar sign out',
    hint: 'Aksi',
    icon: 'arrowRight',
    run: () => handlers.openLogout?.()
  });
  return list;
}

function productItems() {
  return state.products.map((p) => ({
    group: 'Produk',
    label: p.name || 'Tanpa nama',
    sub: `${p.sku || '—'} · ${p.category || 'Tanpa kategori'} · stok ${formatNumber(p.stock)}`,
    keywords: `${p.sku || ''} ${p.motif || ''} ${p.category || ''} ${p.supplier || ''} ${p.origin || ''}`,
    hint: 'Detail',
    swatch: p,
    run: () => handlers.openDetail?.(p.id)
  }));
}

function buildItems(query) {
  const q = String(query || '').trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const match = (item) => {
    if (!terms.length) return true;
    const hay = `${item.label} ${item.sub || ''} ${item.keywords || ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  };
  const commands = [...pageItems(), ...actionItems()].filter(match);
  const products = productItems().filter(match).slice(0, terms.length ? 8 : 5);
  return [...commands, ...products];
}

function render() {
  const input = $id('paletteInput');
  const results = $id('paletteResults');
  if (!input || !results) return;
  const query = input.value || '';
  items = buildItems(query);
  activeIndex = 0;
  if (!items.length) {
    results.innerHTML = `<div class="palette-empty">Tidak ada hasil untuk “${escapeHTML(query.trim())}”.<br>Coba nama produk, SKU, atau aksi lain.</div>`;
    return;
  }
  let html = '';
  let lastGroup = '';
  items.forEach((item, index) => {
    if (item.group !== lastGroup) {
      html += `<div class="palette-group-label" role="presentation">${escapeHTML(item.group)}</div>`;
      lastGroup = item.group;
    }
    const iconHTML = item.swatch
      ? swatchHTML(item.swatch, 'sm')
      : icon(item.icon || 'search', 16);
    html += `<button type="button" class="palette-item${index === 0 ? ' active' : ''}" data-index="${index}" role="option" aria-selected="${index === 0}">
      <span class="palette-item-ico" aria-hidden="true">${iconHTML}</span>
      <span class="palette-item-main"><strong>${escapeHTML(item.label)}</strong><small>${escapeHTML(item.sub || '')}</small></span>
      <span class="palette-item-hint">${escapeHTML(item.hint || '')}</span>
    </button>`;
  });
  results.innerHTML = html;
  results.scrollTop = 0;
}

function setActive(nextIndex) {
  const results = $id('paletteResults');
  if (!results || !items.length) return;
  activeIndex = (nextIndex + items.length) % items.length;
  results.querySelectorAll('.palette-item').forEach((el) => {
    const on = Number(el.dataset.index) === activeIndex;
    el.classList.toggle('active', on);
    el.setAttribute('aria-selected', String(on));
    if (on) el.scrollIntoView({ block: 'nearest' });
  });
}

function runItem(item) {
  const dialog = $id('paletteDialog');
  if (dialog?.open) dialog.close();
  if (!item) return;
  try {
    const result = item.run?.();
    if (result && typeof result.catch === 'function') {
      result.catch((err) => console.error('Palette action failed:', err));
    }
  } catch (err) {
    console.error('Palette action failed:', err);
  }
}

export function openPalette(initialQuery = '') {
  const dialog = $id('paletteDialog');
  const input = $id('paletteInput');
  if (!dialog || !input) return;
  input.value = initialQuery;
  render();
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => {
    input.focus();
    if (initialQuery) input.setSelectionRange(input.value.length, input.value.length);
    else input.select();
  });
}

export function initPalette(nextHandlers = {}) {
  handlers = nextHandlers;
  const dialog = $id('paletteDialog');
  const input = $id('paletteInput');
  const results = $id('paletteResults');
  if (!dialog || !input || !results) return;

  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runItem(items[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    }
  });

  results.addEventListener('click', (event) => {
    const btn = event.target.closest('.palette-item');
    if (!btn) return;
    const item = items[Number(btn.dataset.index)];
    runItem(item);
  });

  $id('closePaletteBtn')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    items = [];
    activeIndex = 0;
    input.value = '';
    results.innerHTML = '';
  });
}
