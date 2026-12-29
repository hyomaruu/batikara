/* ===== Product dialogs: add/edit, restock, detail ===== */
import { api } from './api.js';
import { state } from './state.js';
import {
  $, escapeHTML, formatIDR, formatNumber, formatDate, formatDateTime, formatPercent,
  statusBadgeHTML, productValue, marginPercent, swatchHTML, movementTypeLabel,
  movementClass, signedDelta
} from './util.js';
import { toastSuccess, toastError } from './toast.js';
import {
  findProduct, productPayload, readInt, setAlert, setBusy, clearInvalid
} from './product-helpers.js';

let handlers = {};
let editingId = null;
let restockProductId = null;
let productBusy = false;
let restockBusy = false;

const PRODUCT_DRAFT_KEY = 'kb-product-draft';
const PRODUCT_FIELDS = ['pSku', 'pName', 'pMotif', 'pCategory', 'pMaterial', 'pOrigin', 'pSupplier', 'pDescription', 'pPrice', 'pCost', 'pStock', 'pMinStock'];

function readProductDraft() {
  try {
    const raw = localStorage.getItem(PRODUCT_DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || !d.values) return null;
    return d;
  } catch { return null; }
}

function saveProductDraft() {
  try {
    const values = {};
    for (const id of PRODUCT_FIELDS) values[id] = $id(id)?.value ?? '';
    const hasContent = PRODUCT_FIELDS.some((id) => String(values[id] || '').trim() !== '' && String(values[id]) !== '0');
    if (!hasContent) { localStorage.removeItem(PRODUCT_DRAFT_KEY); return; }
    localStorage.setItem(PRODUCT_DRAFT_KEY, JSON.stringify({ editingId, values, savedAt: Date.now() }));
  } catch { /* abaikan */ }
}

function clearProductDraft() {
  try { localStorage.removeItem(PRODUCT_DRAFT_KEY); } catch { /* abaikan */ }
}

const $id = (id) => document.getElementById(id);

/* ---------- Add / edit product ---------- */
function val(id) {
  const el = $id(id);
  return el ? el.value : '';
}

export function updateProductMarginPreview() {
  const el = $id('productMarginPreview');
  if (!el) return;
  const price = readInt('pPrice', 0);
  const cost = readInt('pCost', 0);
  const stock = Math.max(0, readInt('pStock', 0));
  if (price <= 0) {
    el.innerHTML = 'Isi harga jual untuk melihat proyeksi margin.';
    return;
  }
  if (cost <= 0) {
    el.innerHTML = `Harga pokok belum diisi — potensi margin kotor <b>${formatIDR(price * stock)}</b> untuk ${formatNumber(stock)} unit.`;
    return;
  }
  const mp = marginPercent({ price, cost });
  const margin = price - cost;
  el.innerHTML = `Margin per unit <b>${formatIDR(margin)}</b> (${formatPercent(mp, 1)}) · potensi margin stok <b>${formatIDR(margin * stock)}</b>.`;
}

export function openProductForm(id = null) {
  const dialog = $id('productDialog');
  const form = $id('productForm');
  if (!dialog || !form) return;
  const p = id == null ? null : findProduct(id);
  if (id != null && !p) {
    toastError('Produk tidak ditemukan. Muat ulang data lalu coba lagi.');
    return;
  }
  editingId = p ? p.id : null;
  form.reset();
  clearInvalid(form);
  setAlert('dialogError', '');

  const values = p ? {
    pName: p.name || '', pSku: p.sku || '', pCategory: p.category || '', pMotif: p.motif || '',
    pMaterial: p.material || '', pOrigin: p.origin || '', pSupplier: p.supplier || '',
    pPrice: Number(p.price) || 0, pCost: Number(p.cost) || 0, pStock: Number(p.stock) || 0,
    pMinStock: Number(p.min_stock) || 0, pDescription: p.description || ''
  } : {
    pName: '', pSku: '', pCategory: '', pMotif: '', pMaterial: '', pOrigin: '', pSupplier: '',
    pPrice: '', pCost: 0, pStock: 0, pMinStock: 5, pDescription: ''
  };
  for (const [key, value] of Object.entries(values)) {
    const el = $id(key);
    if (el) el.value = value;
  }
  // Pulihkan draft offline bila untuk produk yang sama (atau produk baru).
  const draft = readProductDraft();
  if (draft && (draft.editingId ?? null) === (p ? p.id : null)) {
    for (const id of PRODUCT_FIELDS) {
      const el = $id(id);
      if (el && draft.values[id] != null) el.value = draft.values[id];
    }
  }
  const sku = $id('pSku');
  if (sku) sku.placeholder = p ? '' : 'Otomatis jika kosong';
  const eyebrow = $id('productDialogEyebrow');
  if (eyebrow) eyebrow.textContent = p ? `Ubah produk · ${p.sku || 'tanpa SKU'}` : 'Inventaris · produk baru';
  const title = $id('dialogTitle');
  if (title) title.textContent = p ? 'Ubah produk' : 'Tambah produk';
  const save = $id('saveProductBtn');
  if (save) save.textContent = p ? 'Simpan perubahan' : 'Simpan produk';

  updateProductMarginPreview();
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('pName')?.focus());
}

async function submitProduct(event) {
  event.preventDefault();
  if (productBusy) return;
  const form = $id('productForm');
  if (!form) return;
  clearInvalid(form);
  setAlert('dialogError', '');
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const payload = {
    sku: val('pSku').trim().toUpperCase(),
    name: val('pName').trim(),
    motif: val('pMotif').trim(),
    category: val('pCategory').trim(),
    material: val('pMaterial').trim(),
    origin: val('pOrigin').trim(),
    supplier: val('pSupplier').trim(),
    description: val('pDescription').trim(),
    price: readInt('pPrice', 0),
    cost: readInt('pCost', 0),
    stock: readInt('pStock', 0),
    min_stock: readInt('pMinStock', 0)
  };
  if (!payload.name) { setAlert('dialogError', 'Nama produk wajib diisi.'); $id('pName')?.focus(); return; }
  if (!payload.category) { setAlert('dialogError', 'Kategori wajib diisi.'); $id('pCategory')?.focus(); return; }
  if (payload.price < 0 || payload.cost < 0 || payload.stock < 0 || payload.min_stock < 0) {
    setAlert('dialogError', 'Harga, stok, dan stok minimum tidak boleh negatif.');
    return;
  }

  const wasEdit = editingId !== null;
  const productId = editingId;
  if (wasEdit) {
    const current = findProduct(productId);
    if (current?.version) payload.version = current.version;
  }
  const dialog = $id('productDialog');
  const btn = $id('saveProductBtn');
  productBusy = true;
  setBusy(btn, true);
  // Optimistic UI: terapkan perubahan ke state lokal lebih dulu, rollback bila server menolak.
  const snapshot = state.products.map((p) => ({ ...p }));
  const optimisticId = wasEdit ? productId : -Date.now();
  const optimisticProduct = {
    id: optimisticId,
    sku: payload.sku, name: payload.name, motif: payload.motif, category: payload.category,
    material: payload.material, origin: payload.origin, supplier: payload.supplier,
    description: payload.description, price: payload.price, cost: payload.cost,
    stock: payload.stock, min_stock: payload.min_stock, version: payload.version || 1,
  };
  const idxOpt = state.products.findIndex((p) => Number(p.id) === Number(optimisticId));
  if (idxOpt >= 0) state.products[idxOpt] = { ...state.products[idxOpt], ...optimisticProduct };
  else state.products.unshift(optimisticProduct);
  handlers.renderProducts?.();
  try {
    const saved = await api(wasEdit ? `/api/products/${productId}` : '/api/products', {
      method: wasEdit ? 'PUT' : 'POST',
      body: payload
    });
    clearProductDraft();
    if (dialog?.open) dialog.close();
    if (!wasEdit) {
      handlers.resetFiltersAfterCreate?.();
      state.page = 1;
    }
    await handlers.refresh?.();
    toastSuccess(wasEdit
      ? `Produk "${saved?.name || payload.name}" diperbarui.`
      : `Produk "${saved?.name || payload.name}" ditambahkan.`);
  } catch (err) {
    state.products = snapshot;
    handlers.renderProducts?.();
    setAlert('dialogError', err.message || 'Gagal menyimpan produk.');
  } finally {
    productBusy = false;
    setBusy(btn, false);
  }
}

/* ---------- Restock / stock adjustment ---------- */
const RESTOCK_LABELS = {
  in: 'Jumlah masuk',
  out: 'Jumlah keluar',
  set: 'Stok baru (hasil akhir)'
};

function restockCalc() {
  const p = findProduct(restockProductId);
  const mode = val('restockMode') || 'in';
  const stock = Number(p?.stock) || 0;
  const raw = val('restockQty').trim();
  if (!p) return { valid: false, msg: 'Produk tidak ditemukan.', mode, stock };
  if (raw === '') return { valid: false, msg: 'Masukkan jumlah untuk melihat perubahan stok.', p, mode, stock };
  const qty = Number(raw);
  if (!Number.isFinite(qty) || !Number.isInteger(qty)) {
    return { valid: false, msg: 'Jumlah harus berupa bilangan bulat.', p, mode, stock };
  }
  if (qty < 0) return { valid: false, msg: 'Jumlah tidak boleh negatif.', p, mode, stock };

  if (mode === 'in') {
    if (qty <= 0) return { valid: false, msg: 'Jumlah masuk harus lebih dari 0.', p, mode, stock, qty };
    return { valid: true, p, mode, stock, qty, delta: qty, after: stock + qty };
  }
  if (mode === 'out') {
    if (qty <= 0) return { valid: false, msg: 'Jumlah keluar harus lebih dari 0.', p, mode, stock, qty };
    if (qty > stock) return { valid: false, msg: `Melebihi stok saat ini (${formatNumber(stock)} unit).`, p, mode, stock, qty };
    return { valid: true, p, mode, stock, qty, delta: -qty, after: stock - qty };
  }
  const delta = qty - stock;
  if (delta === 0) return { valid: false, msg: 'Stok baru sama dengan stok saat ini.', p, mode, stock, qty };
  return { valid: true, p, mode, stock, qty, delta, after: qty };
}

export function updateRestockPreview() {
  const label = $id('restockQtyLabel');
  const mode = val('restockMode') || 'in';
  if (label) label.textContent = RESTOCK_LABELS[mode] || RESTOCK_LABELS.in;
  const preview = $id('restockPreview');
  const save = $id('saveRestockBtn');
  if (!preview) return;
  const calc = restockCalc();
  if (!calc.valid) {
    preview.classList.add('is-invalid');
    preview.innerHTML = `<span>${escapeHTML(calc.msg)}</span>`;
    if (save) save.disabled = true;
    return;
  }
  preview.classList.remove('is-invalid');
  preview.innerHTML = `<span>Stok ${formatNumber(calc.stock)} <span class="arrow">→</span> <b class="to-highlight">${formatNumber(calc.after)} unit</b></span><span>${signedDelta(calc.delta)} unit</span>`;
  if (save) save.disabled = restockBusy;
}

export function openRestock(id) {
  const dialog = $id('restockDialog');
  const form = $id('restockForm');
  if (!dialog || !form) return;
  const p = findProduct(id);
  if (!p) {
    toastError('Produk tidak ditemukan. Muat ulang data lalu coba lagi.');
    return;
  }
  restockProductId = p.id;
  restockBusy = false;
  form.reset();
  setAlert('restockError', '');
  const mode = $id('restockMode');
  if (mode) mode.value = 'in';
  const box = $id('restockProduct');
  if (box) {
    box.innerHTML = `${swatchHTML(p, 'lg')}
      <div class="rp-main"><strong>${escapeHTML(p.name)}</strong><small>${escapeHTML(p.sku || '—')} · ${escapeHTML(p.category || '—')} · min ${formatNumber(p.min_stock)}</small></div>
      <div class="rp-stock"><span>Stok kini</span><strong>${formatNumber(p.stock)}</strong></div>`;
  }
  updateRestockPreview();
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('restockQty')?.focus());
}

async function submitRestock(event) {
  event.preventDefault();
  if (restockBusy) return;
  setAlert('restockError', '');
  const calc = restockCalc();
  if (!calc.valid) {
    setAlert('restockError', calc.msg);
    updateRestockPreview();
    return;
  }
  let note = val('restockNote').trim();
  if (!note && calc.mode === 'set') note = `Penyesuaian stok menjadi ${formatNumber(calc.qty)} unit`;

  const dialog = $id('restockDialog');
  const btn = $id('saveRestockBtn');
  restockBusy = true;
  setBusy(btn, true);
  // Optimistic UI: terapkan stok baru lokal lebih dulu, rollback bila ditolak.
  const beforeStock = Number(calc.p.stock) || 0;
  const idx = state.products.findIndex((x) => Number(x.id) === Number(calc.p.id));
  if (idx >= 0) {
    state.products[idx] = { ...state.products[idx], stock: calc.after };
    handlers.renderProducts?.();
  }
  try {
    const updated = await api(`/api/products/${calc.p.id}/stock`, {
      method: 'POST',
      body: calc.p.version ? { delta: calc.delta, note, version: calc.p.version } : { delta: calc.delta, note }
    });
    if (dialog?.open) dialog.close();
    await handlers.refresh?.();
    toastSuccess(`Stok "${updated?.name || calc.p.name}" kini ${formatNumber(updated?.stock ?? calc.after)} unit.`);
  } catch (err) {
    if (idx >= 0) {
      state.products[idx] = { ...state.products[idx], stock: beforeStock };
      handlers.renderProducts?.();
    }
    setAlert('restockError', err.message || 'Gagal menyimpan perubahan stok.');
  } finally {
    restockBusy = false;
    setBusy(btn, false);
    if (dialog?.open) updateRestockPreview();
  }
}

/* ---------- Product detail ---------- */
function statHTML(label, valueHTML, { big = false, title = '' } = {}) {
  return `<div class="detail-stat"><span>${escapeHTML(label)}</span><strong class="${big ? 'big' : ''}"${title ? ` title="${escapeHTML(title)}"` : ''}>${valueHTML}</strong></div>`;
}

function detailHTML(p) {
  const price = Number(p.price) || 0;
  const cost = Number(p.cost) || 0;
  const stock = Number(p.stock) || 0;
  const min = Number(p.min_stock) || 0;
  const mp = marginPercent(p);
  const margin = price - cost;
  const history = (state.movements || []).filter((m) => m.product_id === p.id).slice(0, 8);

  const historyHTML = history.length
    ? history.map((m) => `<li class="mv-history-item">
        <span class="mv-dir ${movementClass(m.type)}">${signedDelta(m.delta)}</span>
        <div class="mv-history-main">
          <strong>${escapeHTML(movementTypeLabel(m.type))} — ${formatNumber(m.before)} → ${formatNumber(m.after)} unit</strong>
          <small>${escapeHTML(m.note || '—')} · ${escapeHTML(m.actor || 'sistem')} · ${escapeHTML(formatDateTime(m.ts))}</small>
        </div>
      </li>`).join('')
    : '<li class="empty-mini">Belum ada riwayat mutasi stok untuk produk ini.</li>';

  return `<div class="detail-hero">
    ${swatchHTML(p, 'xl')}
    <div class="detail-title-wrap">
      <h3>${escapeHTML(p.name)}</h3>
      <div class="detail-badges">
        <span class="sku-chip">${escapeHTML(p.sku || '—')}</span>
        <span class="tag">${escapeHTML(p.category || 'Tanpa kategori')}</span>
        ${statusBadgeHTML(p)}
      </div>
    </div>
  </div>
  <div class="detail-grid">
    ${statHTML('Stok saat ini', `${formatNumber(stock)} unit`, { big: true })}
    ${statHTML('Harga jual', formatIDR(price), { big: true, title: formatIDR(price) })}
    ${statHTML('Harga pokok', cost > 0 ? formatIDR(cost) : '—')}
    ${statHTML('Margin / unit', cost > 0 ? `${formatIDR(margin)} · ${formatPercent(mp, 1)}` : '—')}
  </div>
  <div class="detail-grid">
    ${statHTML('Motif', escapeHTML(p.motif || '—'))}
    ${statHTML('Bahan', escapeHTML(p.material || '—'))}
    ${statHTML('Asal daerah', escapeHTML(p.origin || '—'))}
    ${statHTML('Supplier', escapeHTML(p.supplier || '—'))}
  </div>
  <div class="detail-grid">
    ${statHTML('Nilai stok', formatIDR(productValue(p)), { title: formatIDR(productValue(p)) })}
    ${statHTML('Stok minimum', `${formatNumber(min)} unit`)}
    ${statHTML('SKU', `<span class="mono">${escapeHTML(p.sku || '—')}</span>`)}
    ${statHTML('Diperbarui', formatDate(p.updated_at))}
  </div>
  <p class="detail-desc">${p.description ? escapeHTML(p.description) : 'Belum ada deskripsi untuk produk ini.'}</p>
  <div class="detail-section-title"><span>Riwayat stok</span><span>${history.length} mutasi terbaru</span></div>
  <ul class="detail-history">${historyHTML}</ul>`;
}

export function openProductDetail(id) {
  const p = findProduct(id);
  if (!p) {
    toastError('Produk tidak ditemukan. Muat ulang data lalu coba lagi.');
    return;
  }
  const dialog = $id('detailDialog');
  const content = $id('detailContent');
  if (!dialog || !content) return;
  state.detailId = p.id;
  content.innerHTML = detailHTML(p);
  if (!dialog.open) dialog.showModal();
}

/* ---------- Wiring ---------- */
export function initProductDialogs(nextHandlers = {}) {
  handlers = nextHandlers;

  $id('productForm')?.addEventListener('submit', submitProduct);
  $id('cancelProductBtn')?.addEventListener('click', () => $id('productDialog')?.close());
  ['pPrice', 'pCost', 'pStock'].forEach((id) => $id(id)?.addEventListener('input', updateProductMarginPreview));
  // Offline draft: simpan perubahan isi dialog produk (debounce sederhana via rAF).
  let draftRaf = 0;
  $id('productForm')?.addEventListener('input', () => {
    cancelAnimationFrame(draftRaf);
    draftRaf = requestAnimationFrame(saveProductDraft);
  });
  $id('productDialog')?.addEventListener('close', () => {
    editingId = null;
    setAlert('dialogError', '');
  });

  $id('restockForm')?.addEventListener('submit', submitRestock);
  $id('cancelRestockBtn')?.addEventListener('click', () => $id('restockDialog')?.close());
  $id('restockMode')?.addEventListener('change', updateRestockPreview);
  $id('restockQty')?.addEventListener('input', updateRestockPreview);
  $id('restockDialog')?.addEventListener('close', () => {
    restockProductId = null;
    setAlert('restockError', '');
  });

  $id('closeDetailBtn')?.addEventListener('click', () => $id('detailDialog')?.close());
  $id('detailEditBtn')?.addEventListener('click', () => {
    const id = state.detailId;
    $id('detailDialog')?.close();
    if (id != null) openProductForm(id);
  });
  $id('detailRestockBtn')?.addEventListener('click', () => {
    const id = state.detailId;
    $id('detailDialog')?.close();
    if (id != null) openRestock(id);
  });
  $id('detailDialog')?.addEventListener('close', () => {
    state.detailId = null;
  });
}
