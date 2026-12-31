/* ===== Business views: lokasi & transfer, pembelian (supplier/PO), pelanggan+piutang+retur, L/R ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, $$, escapeHTML, formatIDR, formatNumber, formatDate, icon } from './util.js';
import { isAdmin, findProduct, setAlert, setBusy } from './product-helpers.js';
import { toastSuccess, toastError, toastInfo } from './toast.js';

const $id = (id) => document.getElementById(id);
let handlers = {};
let locationsCache = [];
let suppliersCache = [];
let customersCache = [];
let transfersCache = [];
let posCache = [];
let receivablesCache = [];
let returnsCache = [];
let bizBusy = false;

function val(id) { return $id(id)?.value || ''; }
function num(id, fb = 0) { const n = Number(val(id)); return Number.isFinite(n) ? n : fb; }

async function loadLocations() {
  try {
    const res = await api('/api/locations');
    locationsCache = Array.isArray(res?.locations) ? res.locations : [];
  } catch { locationsCache = []; }
  return locationsCache;
}

async function loadTransfers() {
  try {
    const res = await api('/api/transfers');
    transfersCache = Array.isArray(res?.transfers) ? res.transfers : [];
  } catch { transfersCache = []; }
  return transfersCache;
}

async function loadPOs() {
  try {
    const res = await api('/api/purchase-orders');
    posCache = Array.isArray(res?.purchase_orders) ? res.purchase_orders : [];
  } catch { posCache = []; }
  return posCache;
}

async function loadReceivables() {
  try {
    const res = await api('/api/receivables');
    receivablesCache = Array.isArray(res?.receivables) ? res.receivables : [];
  } catch { receivablesCache = []; }
  return receivablesCache;
}

async function loadReturns() {
  try {
    const res = await api('/api/returns');
    returnsCache = Array.isArray(res?.returns) ? res.returns : [];
  } catch { returnsCache = []; }
  return returnsCache;
}

export async function loadBusinessData() {
  await Promise.all([loadLocations(), loadSuppliers(), loadCustomers(), loadTransfers(), loadPOs(), loadReceivables(), loadReturns()]);
  renderLocations();
  renderPurchases();
  renderCustomers();
}

/* ---------- Lokasi & transfer ---------- */
export function renderLocations() {
  const body = $id('locationBody');
  if (!body) return;
  if (!locationsCache.length) {
    body.innerHTML = '<tr><td colspan="5"><div class="empty-state"><strong>Belum ada lokasi</strong><p>Tambah gudang/toko untuk mulai.</p></div></td></tr>';
  } else {
    body.innerHTML = locationsCache.map((l) => `<tr>
      <td><strong>${escapeHTML(l.code)}</strong></td>
      <td>${escapeHTML(l.name)}${l.is_default ? ' <span class="tag tag-outline">default</span>' : ''}</td>
      <td>${escapeHTML(l.kind || 'gudang')}</td>
      <td>${escapeHTML(l.address || '—')}</td>
      <td class="num"><button type="button" class="btn btn-outline btn-sm" data-loc-product="${l.id}">Stok per produk</button></td>
    </tr>`).join('');
  }
  const tBody = $id('transferBody');
  if (tBody) renderTransfersInto(tBody);
  fillLocationSelects();
}

function fillLocationSelects() {
  for (const id of ['trFrom', 'trTo', 'poLocation']) {
    const sel = $id(id);
    if (!sel) continue;
    const cur = sel.value;
    sel.innerHTML = locationsCache.map((l) => `<option value="${l.id}">${escapeHTML(l.code)} — ${escapeHTML(l.name)}</option>`).join('');
    if (cur) sel.value = cur;
  }
}

function renderTransfersInto(tBody) {
  const list = transfersCache;
  tBody.innerHTML = list.length ? list.map((t) => {
    const from = locationsCache.find((l) => Number(l.id) === Number(t.from_location_id))?.code || t.from_location_id;
    const to = locationsCache.find((l) => Number(l.id) === Number(t.to_location_id))?.code || t.to_location_id;
    const items = (t.items || []).map((i) => `${escapeHTML(findProduct(i.product_id)?.name || ('#' + i.product_id))} ×${formatNumber(i.qty)}`).join(', ');
    return `<tr><td class="mono">${escapeHTML(t.code)}</td><td>${escapeHTML(from)} → ${escapeHTML(to)}</td><td>${escapeHTML(items)}</td><td>${escapeHTML(formatDate(t.created_at))}</td><td>${escapeHTML(t.status)}</td></tr>`;
  }).join('') : '<tr><td colspan="5"><div class="empty-state"><strong>Belum ada transfer</strong><p>Transfer stok antar lokasi akan tampil di sini.</p></div></td></tr>';
}

export function openLocationDialog() {
  $id('locationDialog')?.showModal();
  requestAnimationFrame(() => $id('locCode')?.focus());
}

async function submitLocation(event) {
  event.preventDefault();
  if (bizBusy) return;
  const body = { code: val('locCode').trim().toUpperCase(), name: val('locName').trim(), kind: val('locKind') || 'gudang', address: val('locAddress').trim(), is_default: Boolean($id('locDefault')?.checked) };
  if (!body.code || !body.name) { setAlert('locationError', 'Kode dan nama lokasi wajib diisi.'); return; }
  bizBusy = true; setBusy($id('saveLocationBtn'), true);
  try {
    await api('/api/locations', { method: 'POST', body });
    $id('locationDialog')?.close();
    await loadLocations(); renderLocations();
    toastSuccess(`Lokasi "${body.name}" ditambahkan.`);
  } catch (err) { setAlert('locationError', err.message || 'Gagal menambah lokasi.'); }
  finally { bizBusy = false; setBusy($id('saveLocationBtn'), false); }
}

export function openTransferDialog() {
  fillLocationSelects();
  const box = $id('trItems');
  if (box) {
    const opts = state.products.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} (${escapeHTML(p.sku || '')}) — stok ${formatNumber(p.stock)}</option>`).join('');
    box.innerHTML = `<div class="tr-row"><select class="tr-product">${opts}</select><input class="tr-qty" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="Jumlah"></div>`;
  }
  $id('transferDialog')?.showModal();
}

async function submitTransfer(event) {
  event.preventDefault();
  if (bizBusy) return;
  const items = $$('#trItems .tr-row').map((row) => ({
    product_id: Number(row.querySelector('.tr-product')?.value) || 0,
    qty: Number(row.querySelector('.tr-qty')?.value) || 0,
  })).filter((i) => i.product_id > 0 && i.qty > 0);
  if (!items.length) { setAlert('transferError', 'Tambahkan minimal satu item.'); return; }
  const body = { from_location_id: Number(val('trFrom')) || 0, to_location_id: Number(val('trTo')) || 0, note: val('trNote').trim(), items };
  bizBusy = true; setBusy($id('saveTransferBtn'), true);
  try {
    const tr = await api('/api/transfers', { method: 'POST', body });
    $id('transferDialog')?.close();
    await Promise.all([handlers.refresh?.(), loadLocations(), loadTransfers()]);
    renderLocations();
    toastSuccess(`Transfer ${tr?.code || ''} selesai.`);
  } catch (err) { setAlert('transferError', err.message || 'Gagal membuat transfer.'); }
  finally { bizBusy = false; setBusy($id('saveTransferBtn'), false); }
}

async function showLocationStock(locationId) {
  try {
    const loc = locationsCache.find((l) => Number(l.id) === Number(locationId));
    const res = await api(`/api/locations?product_id=${encodeURIComponent(state.products[0]?.id || '')}`);
    const stocks = Array.isArray(res?.stocks) ? res.stocks : [];
    const rows = stocks.length ? stocks.map((s) => `<tr><td>${escapeHTML(s.location_code)} — ${escapeHTML(s.location_name)}</td><td class="num">${formatNumber(s.stock)}</td></tr>`).join('') : `<tr><td colspan="2">Belum ada stok tercatat untuk produk ini.</td></tr>`;
    const content = $id('bizInfoContent');
    const title = $id('bizInfoTitle');
    if (title) title.textContent = `Stok per lokasi${loc ? ` · ${loc.name}` : ''}`;
    if (content) content.innerHTML = `<div class="table-scroll"><table><thead><tr><th>Lokasi</th><th class="num">Stok</th></tr></thead><tbody>${rows}</tbody></table></div><p class="footnote">Menampilkan produk pertama dalam katalog. Pilih produk dari daftar Produk untuk detail lengkap per lokasi.</p>`;
    $id('bizInfoDialog')?.showModal();
  } catch (err) { toastError(err.message || 'Gagal memuat stok lokasi.'); }
}

/* ---------- Supplier & PO ---------- */
async function loadSuppliers() {
  try {
    const res = await api('/api/suppliers');
    suppliersCache = Array.isArray(res?.suppliers) ? res.suppliers : [];
  } catch { suppliersCache = []; }
  const sel = $id('poSupplier');
  if (sel) sel.innerHTML = suppliersCache.map((s) => `<option value="${s.id}">${escapeHTML(s.code)} — ${escapeHTML(s.name)}</option>`).join('');
  return suppliersCache;
}

export function renderPurchases() {
  const supBody = $id('supplierBody');
  if (supBody) {
    supBody.innerHTML = suppliersCache.length ? suppliersCache.map((s) => `<tr><td class="mono">${escapeHTML(s.code)}</td><td>${escapeHTML(s.name)}</td><td>${escapeHTML(s.contact || '—')}</td><td>${escapeHTML(s.phone || '—')}</td></tr>`).join('')
      : '<tr><td colspan="4"><div class="empty-state"><strong>Belum ada supplier</strong><p>Tambah supplier untuk membuat PO.</p></div></td></tr>';
  }
  const poBody = $id('poBody');
  if (poBody) renderPOsInto(poBody);
}

function renderPOsInto(poBody) {
  const list = posCache;
  poBody.innerHTML = list.length ? list.map((po) => {
    const sup = suppliersCache.find((s) => Number(s.id) === Number(po.supplier_id));
    const items = (po.items || []).map((i) => `${escapeHTML(i.product_name || findProduct(i.product_id)?.name || ('#' + i.product_id))} ×${formatNumber(i.qty)}`).join(', ');
    const canReceive = po.status === 'draft' || po.status === 'ordered';
    return `<tr><td class="mono">${escapeHTML(po.code)}</td><td>${escapeHTML(sup?.name || ('#' + po.supplier_id))}</td><td>${escapeHTML(items)}</td><td class="num">${formatIDR(po.total)}</td><td><span class="tag ${po.status === 'received' ? 'tag-admin' : 'tag-outline'}">${escapeHTML(po.status)}</span></td><td class="num">${canReceive && isAdmin() ? `<button type="button" class="btn btn-outline btn-sm" data-po-receive="${po.id}">Terima PO</button>` : ''}</td></tr>`;
  }).join('') : '<tr><td colspan="6"><div class="empty-state"><strong>Belum ada PO</strong><p>Purchase order akan tampil di sini.</p></div></td></tr>';
}

export function openSupplierDialog() { $id('supplierDialog')?.showModal(); requestAnimationFrame(() => $id('supName')?.focus()); }

async function submitSupplier(event) {
  event.preventDefault();
  if (bizBusy) return;
  const body = { name: val('supName').trim(), contact: val('supContact').trim(), email: val('supEmail').trim(), phone: val('supPhone').trim(), address: val('supAddress').trim() };
  if (!body.name) { setAlert('supplierError', 'Nama supplier wajib diisi.'); return; }
  bizBusy = true; setBusy($id('saveSupplierBtn'), true);
  try {
    await api('/api/suppliers', { method: 'POST', body });
    $id('supplierDialog')?.close();
    await loadSuppliers(); renderPurchases();
    toastSuccess(`Supplier "${body.name}" ditambahkan.`);
  } catch (err) { setAlert('supplierError', err.message || 'Gagal menambah supplier.'); }
  finally { bizBusy = false; setBusy($id('saveSupplierBtn'), false); }
}

export function openPODialog() {
  loadSuppliers();
  fillLocationSelects();
  const box = $id('poItems');
  if (box) {
    const opts = state.products.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} (${escapeHTML(p.sku || '')})</option>`).join('');
    box.innerHTML = `<div class="po-row"><select class="po-product">${opts}</select><input class="po-qty" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="Jumlah"><input class="po-cost" type="number" min="0" step="1" value="0" inputmode="numeric" aria-label="Harga pokok per unit"></div>`;
  }
  $id('poDialog')?.showModal();
}

async function submitPO(event) {
  event.preventDefault();
  if (bizBusy) return;
  const items = $$('#poItems .po-row').map((row) => ({
    product_id: Number(row.querySelector('.po-product')?.value) || 0,
    qty: Number(row.querySelector('.po-qty')?.value) || 0,
    cost: Number(row.querySelector('.po-cost')?.value) || 0,
  })).filter((i) => i.product_id > 0 && i.qty > 0);
  if (!items.length) { setAlert('poError', 'Tambahkan minimal satu item.'); return; }
  const body = { supplier_id: Number(val('poSupplier')) || 0, location_id: Number(val('poLocation')) || 0, note: val('poNote').trim(), items };
  bizBusy = true; setBusy($id('savePoBtn'), true);
  try {
    const po = await api('/api/purchase-orders', { method: 'POST', body });
    $id('poDialog')?.close();
    await loadPOs(); renderPurchases();
    toastSuccess(`PO ${po?.code || ''} dibuat (draf).`);
  } catch (err) { setAlert('poError', err.message || 'Gagal membuat PO.'); }
  finally { bizBusy = false; setBusy($id('savePoBtn'), false); }
}

async function receivePO(id) {
  if (bizBusy) return;
  bizBusy = true;
  try {
    const po = await api(`/api/purchase-orders/${id}/receive`, { method: 'POST', body: {} });
    await Promise.all([handlers.refresh?.(), loadLocations(), loadPOs()]);
    renderPurchases(); renderLocations();
    toastSuccess(`PO ${po?.code || ''} diterima. Stok bertambah.`);
  } catch (err) { toastError(err.message || 'Gagal menerima PO.'); }
  finally { bizBusy = false; }
}

/* ---------- Pelanggan, piutang, retur ---------- */
async function loadCustomers() {
  try {
    const res = await api('/api/customers');
    customersCache = Array.isArray(res?.customers) ? res.customers : [];
  } catch { customersCache = []; }
  return customersCache;
}

export function renderCustomers() {
  const body = $id('customerBody');
  if (!body) return;
  body.innerHTML = customersCache.length ? customersCache.map((c) => `<tr><td class="mono">${escapeHTML(c.code)}</td><td>${escapeHTML(c.name)}</td><td>${escapeHTML(c.phone || '—')}</td><td class="num">${c.credit_limit ? formatIDR(c.credit_limit) : '—'}</td></tr>`).join('')
    : '<tr><td colspan="4"><div class="empty-state"><strong>Belum ada pelanggan</strong><p>Master pelanggan belum diisi.</p></div></td></tr>';
  const recBody = $id('receivableBody');
  if (recBody) renderReceivablesInto(recBody);
  const retBody = $id('returnBody');
  if (retBody) renderReturnsInto(retBody);
}

function renderReceivablesInto(recBody) {
  const list = receivablesCache;
  recBody.innerHTML = list.length ? list.map((r) => `<tr><td class="mono">${escapeHTML(r.order_code)}</td><td>${escapeHTML(r.customer_name)}</td><td class="num">${formatIDR(r.total)}</td><td class="num">${formatIDR(r.refunded)}</td><td class="num"><strong>${formatIDR(r.outstanding)}</strong></td><td class="num">${isAdmin() ? `<button type="button" class="btn btn-outline btn-sm" data-rec-settle="${r.order_id}">Lunasi</button>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="6"><div class="empty-state"><strong>Tidak ada piutang terbuka</strong><p>Semua pesanan sudah lunas.</p></div></td></tr>';
}

function renderReturnsInto(retBody) {
  const list = returnsCache;
  retBody.innerHTML = list.length ? list.map((r) => `<tr><td class="mono">${escapeHTML(r.code)}</td><td>${escapeHTML(r.order_id)}</td><td>${escapeHTML(r.reason || '—')}</td><td class="num">${r.is_refund ? formatIDR(r.refund_amount) : '—'}</td><td>${r.restock ? 'Restok' : 'Tanpa restok'}</td></tr>`).join('')
    : '<tr><td colspan="5"><div class="empty-state"><strong>Belum ada retur</strong><p>Retur/refund akan tampil di sini.</p></div></td></tr>';
}

export function openCustomerDialog() { $id('customerDialog')?.showModal(); requestAnimationFrame(() => $id('cusName')?.focus()); }

async function submitCustomer(event) {
  event.preventDefault();
  if (bizBusy) return;
  const body = { name: val('cusName').trim(), email: val('cusEmail').trim(), phone: val('cusPhone').trim(), address: val('cusAddress').trim(), credit_limit: num('cusCredit', 0) };
  if (!body.name) { setAlert('customerError', 'Nama pelanggan wajib diisi.'); return; }
  bizBusy = true; setBusy($id('saveCustomerBtn'), true);
  try {
    await api('/api/customers', { method: 'POST', body });
    $id('customerDialog')?.close();
    await loadCustomers(); renderCustomers();
    toastSuccess(`Pelanggan "${body.name}" ditambahkan.`);
  } catch (err) { setAlert('customerError', err.message || 'Gagal menambah pelanggan.'); }
  finally { bizBusy = false; setBusy($id('saveCustomerBtn'), false); }
}

async function settleReceivable(orderId) {
  if (bizBusy) return;
  bizBusy = true;
  try {
    await api(`/api/receivables/${orderId}/settle`, { method: 'POST', body: {} });
    await Promise.all([handlers.refresh?.(), loadReceivables()]);
    renderCustomers();
    toastSuccess('Piutang dilunasi.');
  } catch (err) { toastError(err.message || 'Gagal melunasi piutang.'); }
  finally { bizBusy = false; }
}

export function openReturnDialog() {
  const sel = $id('retOrder');
  if (sel) {
    const opts = state.orders.filter((o) => o.status !== 'cancelled').map((o) => `<option value="${o.id}">${escapeHTML(o.code)} — ${escapeHTML(o.customer)} (${formatIDR(o.total)})</option>`).join('');
    sel.innerHTML = opts || '<option value="">(tidak ada pesanan aktif)</option>';
    if (sel.options.length) sel.dispatchEvent(new Event('change'));
  }
  $id('returnDialog')?.showModal();
}

function fillReturnItems() {
  const sel = $id('retOrder');
  const box = $id('retItems');
  if (!sel || !box) return;
  const order = state.orders.find((o) => Number(o.id) === Number(sel.value));
  if (!order) { box.innerHTML = ''; return; }
  box.innerHTML = (order.items || []).map((i) => `<label class="ret-row"><input type="checkbox" class="ret-check" value="${i.product_id}" data-price="${i.price}"> <span>${escapeHTML(i.product_name)} — terjual ×${formatNumber(i.qty)}</span> <input class="ret-qty" type="number" min="0" max="${i.qty}" step="1" value="0" inputmode="numeric" aria-label="Qty retur"></label>`).join('');
}

async function submitReturn(event) {
  event.preventDefault();
  if (bizBusy) return;
  const items = $$('#retItems .ret-row').map((row) => ({
    product_id: Number(row.querySelector('.ret-check')?.value) || 0,
    qty: Number(row.querySelector('.ret-qty')?.value) || 0,
    price: Number(row.querySelector('.ret-check')?.dataset.price) || 0,
  })).filter((i) => i.product_id > 0 && i.qty > 0);
  if (!items.length) { setAlert('returnError', 'Pilih minimal satu item dengan qty retur > 0.'); return; }
  const body = {
    order_id: Number(val('retOrder')) || 0,
    reason: val('retReason').trim(),
    is_refund: Boolean($id('retRefund')?.checked),
    refund_amount: num('retRefundAmount', 0),
    restock: Boolean($id('retRestock')?.checked),
    items,
  };
  bizBusy = true; setBusy($id('saveReturnBtn'), true);
  try {
    const ret = await api('/api/returns', { method: 'POST', body });
    $id('returnDialog')?.close();
    await Promise.all([handlers.refresh?.(), loadReturns(), loadReceivables()]);
    renderCustomers();
    toastSuccess(`Retur ${ret?.code || ''} tercatat.`);
  } catch (err) { setAlert('returnError', err.message || 'Gagal mencatat retur.'); }
  finally { bizBusy = false; setBusy($id('saveReturnBtn'), false); }
}

/* ---------- Laporan laba-rugi ---------- */
export async function renderProfitLoss() {
  const body = $id('plBody');
  const summary = $id('plSummary');
  if (!body) return;
  const from = val('plFrom'), to = val('plTo');
  const qs = new URLSearchParams();
  if (from) qs.set('from', `${from}T00:00:00Z`);
  if (to) qs.set('to', `${to}T23:59:59Z`);
  try {
    const pl = await api(`/api/reports/profit-loss${qs.toString() ? `?${qs}` : ''}`);
    const rows = [
      ['Pesanan lunas', formatNumber(pl.orders_paid)],
      ['Pendapatan (total)', formatIDR(pl.revenue)],
      ['Diskon', formatIDR(pl.discounte ?? pl.discounts)],
      ['Pajak', formatIDR(pl.taxes)],
      ['Refund retur', formatIDR(pl.refunds)],
      ['HPP (COGS)', formatIDR(pl.cogs)],
      ['Retur tercatat', formatNumber(pl.returns_count)],
      ['Laba kotor', formatIDR(pl.gross_profit)],
    ];
    body.innerHTML = rows.map(([k, v]) => `<tr><td>${escapeHTML(k)}</td><td class="num">${v}</td></tr>`).join('')
      + '<tr><td colspan="2" class="cell-sub">COGS memakai snapshot harga pokok per item saat order dibuat; order lama tanpa snapshot bernilai 0.</td></tr>';
    if (summary) summary.textContent = `Periode ${from || 'awal'} s.d. ${to || 'kini'} · laba kotor ${formatIDR(pl.gross_profit)}`;
  } catch (err) {
    body.innerHTML = `<tr><td colspan="2"><div class="empty-state"><strong>Gagal memuat laporan</strong><p>${escapeHTML(err.message || '')}</p></div></td></tr>`;
  }
}

/* ---------- Wiring ---------- */
export function initBusiness(nextHandlers = {}) {
  handlers = nextHandlers;

  $id('addLocationBtn')?.addEventListener('click', openLocationDialog);
  $id('addTransferBtn')?.addEventListener('click', openTransferDialog);
  $id('addSupplierBtn')?.addEventListener('click', openSupplierDialog);
  $id('addPoBtn')?.addEventListener('click', openPODialog);
  $id('addCustomerBtn')?.addEventListener('click', openCustomerDialog);
  $id('addReturnBtn')?.addEventListener('click', openReturnDialog);
  $id('refreshPLBtn')?.addEventListener('click', renderProfitLoss);

  $id('locationForm')?.addEventListener('submit', submitLocation);
  $id('transferForm')?.addEventListener('submit', submitTransfer);
  $id('supplierForm')?.addEventListener('submit', submitSupplier);
  $id('poForm')?.addEventListener('submit', submitPO);
  $id('customerForm')?.addEventListener('submit', submitCustomer);
  $id('returnForm')?.addEventListener('submit', submitReturn);
  $id('retOrder')?.addEventListener('change', fillReturnItems);

  $('[data-close-dialog="locationDialog"]')?.addEventListener('click', () => $id('locationDialog')?.close());
  $('[data-close-dialog="transferDialog"]')?.addEventListener('click', () => $id('transferDialog')?.close());
  $('[data-close-dialog="supplierDialog"]')?.addEventListener('click', () => $id('supplierDialog')?.close());
  $('[data-close-dialog="poDialog"]')?.addEventListener('click', () => $id('poDialog')?.close());
  $('[data-close-dialog="customerDialog"]')?.addEventListener('click', () => $id('customerDialog')?.close());
  $('[data-close-dialog="returnDialog"]')?.addEventListener('click', () => $id('returnDialog')?.close());
  $('[data-close-dialog="bizInfoDialog"]')?.addEventListener('click', () => $id('bizInfoDialog')?.close());

  $id('view-locations')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-loc-product]');
    if (btn) showLocationStock(btn.dataset.locProduct);
  });
  $id('view-purchases')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-po-receive]');
    if (btn) receivePO(Number(btn.dataset.poReceive));
  });
  $id('view-customers')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-rec-settle]');
    if (btn) settleReceivable(Number(btn.dataset.recSettle));
  });
  $id('trAddItemBtn')?.addEventListener('click', () => {
    const box = $id('trItems');
    if (!box) return;
    const opts = state.products.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} (${escapeHTML(p.sku || '')}) — stok ${formatNumber(p.stock)}</option>`).join('');
    box.insertAdjacentHTML('beforeend', `<div class="tr-row"><select class="tr-product">${opts}</select><input class="tr-qty" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="Jumlah"></div>`);
  });
  $id('poAddItemBtn')?.addEventListener('click', () => {
    const box = $id('poItems');
    if (!box) return;
    const opts = state.products.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} (${escapeHTML(p.sku || '')})</option>`).join('');
    box.insertAdjacentHTML('beforeend', `<div class="po-row"><select class="po-product">${opts}</select><input class="po-qty" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="Jumlah"><input class="po-cost" type="number" min="0" step="1" value="0" inputmode="numeric" aria-label="Harga pokok per unit"></div>`);
  });
  void toastInfo;
}
