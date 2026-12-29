/* ===== Products view: filters, sorting, pagination, export ===== */
import { api } from './api.js';
import { state, savePrefs } from './state.js';
import { $, $$, escapeHTML, debounce } from './util.js';
import {
  filterCounts, emptyProductsHTML, productRowHTML, productCardHTML
} from './product-render.js';
import {
  openProductForm, openRestock, openProductDetail, initProductDialogs
} from './product-dialogs.js';
import {
  initBulkDialogs, openBulkPriceDialog, openBulkCategoryDialog, openBulkDelete
} from './product-bulk.js';
import { initImportDialog, openImportDialog } from './product-import.js';
import {
  findProduct, getSelectedProducts, exportProductsCSV, todayStamp
} from './product-helpers.js';

let handlers = {};
let visibleIds = [];
let pageSeq = 0;
let virtScrollTop = 0;

const DEFAULT_MOTIFS = ['Kawung', 'Parang', 'Mega Mendung', 'Truntum', 'Sekar Jagad', 'Watu Pecah', 'Ceplok'];
const DEFAULT_ORIGINS = ['Solo', 'Yogyakarta', 'Pekalongan', 'Cirebon'];

function uniqueSorted(values) {
  return [...new Set(values.filter((v) => typeof v === 'string' && v.trim() !== ''))].sort((a, b) => a.localeCompare(b, 'id'));
}

function syncDatalists() {
  const cats = uniqueSorted(state.products.map((p) => p.category));
  const motifs = uniqueSorted([...DEFAULT_MOTIFS, ...state.products.map((p) => p.motif)]);
  const origins = uniqueSorted([...DEFAULT_ORIGINS, ...state.products.map((p) => p.origin)]);
  const suppliers = uniqueSorted(state.products.map((p) => p.supplier));
  const fill = (id, values) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = values.map((v) => `<option value="${escapeHTML(v)}"></option>`).join('');
  };
  fill('catList', cats);
  fill('motifList', motifs);
  fill('originList', origins);
  fill('supplierList', suppliers);
}

function syncFilterOptions() {
  const cats = uniqueSorted(state.products.map((p) => p.category));
  const motifs = uniqueSorted(state.products.map((p) => p.motif));
  if (state.filters.category && !cats.includes(state.filters.category)) state.filters.category = '';
  if (state.filters.motif && !motifs.includes(state.filters.motif)) state.filters.motif = '';
  const catSelect = $('#filterCat');
  if (catSelect) {
    catSelect.innerHTML = '<option value="">Semua kategori</option>' +
      cats.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    catSelect.value = state.filters.category;
  }
  const motifSelect = $('#filterMotif');
  if (motifSelect) {
    motifSelect.innerHTML = '<option value="">Semua motif</option>' +
      motifs.map((m) => `<option value="${escapeHTML(m)}">${escapeHTML(m)}</option>`).join('');
    motifSelect.value = state.filters.motif;
  }
}

function matchQuery(p, query) {
  const terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = [p.name, p.sku, p.motif, p.category, p.supplier, p.origin, p.material, p.description]
    .filter(Boolean).join(' ').toLowerCase();
  return terms.every((t) => hay.includes(t));
}

function baseProducts() {
  const f = state.filters;
  const min = f.priceMin === '' ? null : Number(f.priceMin);
  const max = f.priceMax === '' ? null : Number(f.priceMax);
  return state.products.filter((p) => {
    if (!matchQuery(p, f.query)) return false;
    if (f.category && p.category !== f.category) return false;
    if (f.motif && p.motif !== f.motif) return false;
    const price = Number(p.price) || 0;
    if (min !== null && Number.isFinite(min) && price < min) return false;
    if (max !== null && Number.isFinite(max) && price > max) return false;
    return true;
  });
}

function applyStatus(list, status) {
  if (!status) return list;
  return list.filter((p) => statusOfProduct(p) === status);
}

function statusOfProduct(p) {
  if ((Number(p.stock) || 0) <= 0) return 'out';
  if ((Number(p.stock) || 0) <= (Number(p.min_stock) || 0)) return 'low';
  return 'ok';
}

function sortProducts(list) {
  const { key, dir } = state.sort;
  const mul = dir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    let va, vb;
    switch (key) {
      case 'price': va = Number(a.price) || 0; vb = Number(b.price) || 0; break;
      case 'stock': va = Number(a.stock) || 0; vb = Number(b.stock) || 0; break;
      case 'value': va = (Number(a.price) || 0) * (Number(a.stock) || 0); vb = (Number(b.price) || 0) * (Number(b.stock) || 0); break;
      case 'updated_at': va = Date.parse(a.updated_at) || 0; vb = Date.parse(b.updated_at) || 0; break;
      case 'category': va = a.category || ''; vb = b.category || ''; break;
      case 'motif': va = a.motif || ''; vb = b.motif || ''; break;
      default: va = a.name || ''; vb = b.name || '';
    }
    let cmp;
    if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb), 'id', { numeric: true, sensitivity: 'base' });
    if (cmp === 0) return (Number(a.id) || 0) - (Number(b.id) || 0);
    return cmp * mul;
  });
}

export function getFilteredProducts() {
  return sortProducts(applyStatus(baseProducts(), state.filters.status));
}

// --- Pagination server-side ---
// loadProductPage mengambil satu halaman dari /api/products (search/filter/sort/page
// dihitung server) lalu me-render. renderProducts() tetap sinkron dan memakai
// halaman server ini bila tersedia; bila gagal, ia turun ke filter lokal.
export async function loadProductPage() {
  const seq = ++pageSeq;
  const f = state.filters;
  const qs = new URLSearchParams();
  if (f.query) qs.set('search', f.query);
  if (f.category) qs.set('category', f.category);
  if (f.motif) qs.set('motif', f.motif);
  if (f.status) qs.set('status', f.status);
  qs.set('sort', state.sort.key);
  qs.set('dir', state.sort.dir);
  qs.set('page', String(state.page));
  qs.set('page_size', String(state.pageSize));
  try {
    const res = await api(`/api/products?${qs.toString()}`);
    if (seq !== pageSeq || !res || !Array.isArray(res.products)) {
      renderProducts();
      return;
    }
    // Terapkan filter harga lokal (server tidak mengenalnya) sebagai penyaring tambahan
    // hanya atas halaman ini â€” bila aktif, total server tidak akurat sehingga kembali ke lokal.
    if (f.priceMin || f.priceMax) {
      state.serverPage = null;
      renderProducts();
      return;
    }
    state.serverPage = res;
    state.page = Number(res.page) || state.page;
    // Gabungkan halaman ke cache lokal agar detail/edit tetap menemukan produk.
    const byId = new Map(state.products.map((p) => [Number(p.id), p]));
    for (const p of res.products) byId.set(Number(p.id), p);
    state.products = [...byId.values()];
    renderProducts();
  } catch {
    state.serverPage = null;
    renderProducts();
  }
}

function serverPageMatches() {
  const sp = state.serverPage;
  if (!sp || !Array.isArray(sp.products)) return false;
  return Number(sp.page) === state.page && Number(sp.page_size) === state.pageSize;
}

function resetFiltersState() {
  state.filters = { query: '', category: '', motif: '', status: '', priceMin: '', priceMax: '' };
  state.page = 1;
  const search = $('#filterSearch');
  if (search) search.value = '';
  const pMin = $('#filterPriceMin');
  const pMax = $('#filterPriceMax');
  if (pMin) pMin.value = '';
  if (pMax) pMax.value = '';
}

export function resetFiltersUI() {
  resetFiltersState();
  renderProducts();
}

function setCount(id, n) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(n);
}

function syncBulkUI() {
  const admin = state.user?.role === 'admin';
  const count = state.selected.size;
  const bar = $('#bulkBar');
  if (bar) bar.classList.toggle('hidden', !admin || count === 0);
  const label = $('#bulkCount');
  if (label) label.textContent = `${count} produk dipilih`;
  const checkAll = $('#checkAll');
  if (checkAll) {
    const total = visibleIds.length;
    const onPage = visibleIds.filter((id) => state.selected.has(id)).length;
    checkAll.disabled = total === 0;
    checkAll.checked = total > 0 && onPage === total;
    checkAll.indeterminate = onPage > 0 && onPage < total;
  }
}

function syncSelectionUI() {
  $$('[data-select-id]').forEach((cb) => {
    const id = Number(cb.dataset.selectId);
    const on = state.selected.has(id);
    cb.checked = on;
    cb.closest('[data-row-id],[data-card-id]')?.classList.toggle('is-selected', on);
  });
  syncBulkUI();
}

function handleSelectionChange(cb) {
  const id = Number(cb.dataset.selectId);
  if (cb.checked) state.selected.add(id);
  else state.selected.delete(id);
  $$(`[data-select-id="${id}"]`).forEach((other) => {
    other.checked = cb.checked;
    other.closest('[data-row-id],[data-card-id]')?.classList.toggle('is-selected', cb.checked);
  });
  syncBulkUI();
}

function handleCheckAll(checked) {
  for (const id of visibleIds) {
    if (checked) state.selected.add(id);
    else state.selected.delete(id);
  }
  syncSelectionUI();
}

export function renderProducts() {
  const existing = new Set(state.products.map((p) => p.id));
  for (const id of [...state.selected]) {
    if (!existing.has(id)) state.selected.delete(id);
  }

  syncFilterOptions();
  syncDatalists();

  const base = baseProducts();
  const counts = filterCounts(base);
  setCount('count-all', counts.all);
  setCount('count-ok', counts.ok);
  setCount('count-low', counts.low);
  setCount('count-out', counts.out);
  const activeStatus = state.filters.status || '';
  $$('.status-tab').forEach((btn) => {
    const active = (btn.dataset.status || '') === activeStatus;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  $$('#view-products thead th[data-sort-key]').forEach((th) => {
    const active = th.dataset.sortKey === state.sort.key;
    th.setAttribute('aria-sort', active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  });

  const useServer = serverPageMatches() && !state.filters.priceMin && !state.filters.priceMax;
  let filtered;
  let pageItems;
  let totalPages;
  let totalItems;
  if (useServer) {
    const sp = state.serverPage;
    totalItems = Number(sp.total) || 0;
    totalPages = Math.max(1, Number(sp.total_pages) || 1);
    state.page = Math.min(Math.max(1, state.page), totalPages);
    pageItems = sp.products;
    filtered = sp.products; // khusus label hitungan server di bawah
  } else {
    filtered = sortProducts(applyStatus(base, activeStatus));
    totalItems = filtered.length;
    const pageSize = state.pageSize;
    totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * pageSize;
    pageItems = filtered.slice(start, start + pageSize);
  }
  const pageSize = state.pageSize;
  const start = (state.page - 1) * pageSize;
  visibleIds = pageItems.map((p) => p.id);
  const admin = state.user?.role === 'admin';
  const empty = emptyProductsHTML(admin, state.products.length > 0);

  const tbody = $('#productBody');
  if (tbody) {
    // Virtualisasi ringan: bila satu halaman besar (>=50), render hanya jendela
    // baris di sekitar posisi scroll container agar DOM tetap kecil.
    const useVirtual = pageItems.length >= 50 && state.display !== 'grid';
    if (useVirtual) {
      const rowH = 44;
      const viewport = 480;
      const first = Math.max(0, Math.floor(virtScrollTop / rowH) - 5);
      const win = pageItems.slice(first, first + 40);
      const topPad = first * rowH;
      const bottomPad = Math.max(0, (pageItems.length - first - win.length) * rowH);
      tbody.innerHTML = (topPad ? `<tr aria-hidden="true"><td colspan="${admin ? 9 : 8}" style="height:${topPad}px;padding:0;border:0"></td></tr>` : '')
        + win.map((p) => productRowHTML(p, admin, state.selected.has(p.id))).join('')
        + (bottomPad ? `<tr aria-hidden="true"><td colspan="${admin ? 9 : 8}" style="height:${bottomPad}px;padding:0;border:0"></td></tr>` : '');
      void viewport;
    } else {
      tbody.innerHTML = pageItems.length
        ? pageItems.map((p) => productRowHTML(p, admin, state.selected.has(p.id))).join('')
        : `<tr><td colspan="${admin ? 9 : 8}">${empty}</td></tr>`;
    }
  }
  const grid = $('#productGrid');
  if (grid) {
    grid.innerHTML = pageItems.length
      ? pageItems.map((p) => productCardHTML(p, admin, state.selected.has(p.id))).join('')
      : empty;
  }

  const isGrid = state.display === 'grid';
  $('#productTableCard')?.classList.toggle('hidden', isGrid);
  grid?.classList.toggle('hidden', !isGrid);
  const tableBtn = $('#viewTableBtn');
  const gridBtn = $('#viewGridBtn');
  if (tableBtn) { tableBtn.classList.toggle('active', !isGrid); tableBtn.setAttribute('aria-pressed', String(!isGrid)); }
  if (gridBtn) { gridBtn.classList.toggle('active', isGrid); gridBtn.setAttribute('aria-pressed', String(isGrid)); }

  const pageSizeSelect = $('#pageSize');
  if (pageSizeSelect) pageSizeSelect.value = String(state.pageSize);

  const rowCount = $('#rowCount');
  if (rowCount) {
    if (!totalItems) rowCount.textContent = 'Tidak ada produk yang ditampilkan';
    else {
      const end = start + pageItems.length;
      const extra = totalItems !== state.products.length ? ` Â· dari ${state.products.length} total produk` : '';
      rowCount.textContent = `Menampilkan ${start + 1}â€“${end} dari ${totalItems} produk${extra}`;
    }
  }
  const pageInfo = $('#pageInfo');
  if (pageInfo) pageInfo.textContent = `Halaman ${state.page} dari ${totalPages}`;
  const prev = $('#pagePrev');
  const next = $('#pageNext');
  if (prev) prev.disabled = state.page <= 1;
  if (next) next.disabled = state.page >= totalPages;

  syncSelectionUI();
}

function setDisplay(mode) {
  if (state.display === mode) return;
  state.display = mode;
  savePrefs();
  renderProducts();
}

function exportFiltered() {
  exportProductsCSV(getFilteredProducts(), `katalog-batik-filter-${todayStamp()}.csv`);
}

function exportSelected() {
  const list = getSelectedProducts();
  if (!list.length) return;
  exportProductsCSV(list, `produk-terpilih-${todayStamp()}.csv`);
}

export function initProducts(nextHandlers = {}) {
  handlers = nextHandlers;

  initProductDialogs({
    refresh: handlers.refresh,
    resetFiltersAfterCreate: resetFiltersState,
    renderProducts
  });
  initBulkDialogs({
    refresh: handlers.refresh,
    confirmDelete: handlers.confirmDelete
  });
  initImportDialog({ refresh: handlers.refresh });

  $('#addProductBtn')?.addEventListener('click', () => openProductForm(null));
  $('#importBtn')?.addEventListener('click', openImportDialog);
  $('#exportBtn')?.addEventListener('click', exportFiltered);
  $('#printBtn')?.addEventListener('click', () => window.print());
  $('#bulkPriceBtn')?.addEventListener('click', openBulkPriceDialog);
  $('#bulkCategoryBtn')?.addEventListener('click', openBulkCategoryDialog);
  $('#bulkExportBtn')?.addEventListener('click', exportSelected);
  $('#bulkDeleteBtn')?.addEventListener('click', openBulkDelete);
  $('#bulkClearBtn')?.addEventListener('click', () => {
    state.selected.clear();
    syncSelectionUI();
  });

  const onSearch = debounce(() => {
    const q = $('#filterSearch')?.value || '';
    if (q === state.filters.query) return;
    state.filters.query = q;
    state.page = 1;
    loadProductPage();
  }, 140);
  $('#filterSearch')?.addEventListener('input', onSearch);
  $('#filterCat')?.addEventListener('change', (event) => {
    state.filters.category = event.target.value;
    state.page = 1;
    renderProducts();
  });
  $('#filterMotif')?.addEventListener('change', (event) => {
    state.filters.motif = event.target.value;
    state.page = 1;
    renderProducts();
  });

  const onPrice = debounce(() => {
    const min = ($('#filterPriceMin')?.value || '').trim();
    const max = ($('#filterPriceMax')?.value || '').trim();
    if (min === state.filters.priceMin && max === state.filters.priceMax) return;
    state.filters.priceMin = min;
    state.filters.priceMax = max;
    state.page = 1;
    renderProducts();
  }, 180);
  $('#filterPriceMin')?.addEventListener('input', onPrice);
  $('#filterPriceMax')?.addEventListener('input', onPrice);

  $$('.status-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.status = btn.dataset.status || '';
      state.page = 1;
      renderProducts();
    });
  });

  $$('#view-products thead th[data-sort-key] .sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sort;
      if (!key) return;
      if (state.sort.key === key) {
        state.sort = { key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' };
      } else {
        const descFirst = ['price', 'stock', 'value', 'updated_at'].includes(key);
        state.sort = { key, dir: descFirst ? 'desc' : 'asc' };
      }
      state.page = 1;
      savePrefs();
      renderProducts();
    });
  });

  $('#viewTableBtn')?.addEventListener('click', () => setDisplay('table'));
  $('#viewGridBtn')?.addEventListener('click', () => setDisplay('grid'));

  $('#pageSize')?.addEventListener('change', (event) => {
    const size = Number(event.target.value);
    if ([5, 10, 25, 50, 100].includes(size)) {
      state.pageSize = size;
      state.page = 1;
      savePrefs();
      renderProducts();
    }
  });
  $('#pagePrev')?.addEventListener('click', () => {
    if (state.page > 1) { state.page -= 1; loadProductPage(); }
  });
  $('#pageNext')?.addEventListener('click', () => {
    state.page += 1;
    loadProductPage();
  });

  $('#checkAll')?.addEventListener('change', (event) => handleCheckAll(event.target.checked));

  const view = $('#view-products');
  if (view) {
    view.addEventListener('click', (event) => {
      const emptyAdd = event.target.closest('[data-empty-add]');
      if (emptyAdd) { openProductForm(null); return; }
      const emptyReset = event.target.closest('[data-empty-reset]');
      if (emptyReset) { resetFiltersUI(); return; }
      const btn = event.target.closest('[data-action]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const p = findProduct(id);
      switch (btn.dataset.action) {
        case 'detail': openProductDetail(id); break;
        case 'edit': openProductForm(id); break;
        case 'restock': openRestock(id); break;
        case 'delete':
          if (!p) return;
          handlers.confirmDelete?.({
            kind: 'product',
            id: p.id,
            name: p.name,
            title: 'Hapus produk?',
            kindLabel: 'Produk',
            suffix: 'akan dihapus permanen dari database. Riwayat stok tetap tersimpan.',
            confirmLabel: 'Hapus produk'
          });
          break;
        default: break;
      }
    });
    view.addEventListener('change', (event) => {
      const cb = event.target.closest('input[data-select-id]');
      if (cb) handleSelectionChange(cb);
    });
  }
}
