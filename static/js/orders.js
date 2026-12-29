/* ===== Orders view: daftar pesanan, pembuatan pesanan, detail, transisi status ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, $$, escapeHTML, icon, formatIDR, formatDateTime, debounce } from './util.js';
import { toastSuccess, toastError, toastInfo } from './toast.js';
import { setAlert, setBusy, isAdmin } from './product-helpers.js';
import {
  orderPrefs, loadOrderPrefs, saveOrderPrefs, sortOrderList,
  readOrderDraft, saveOrderDraft, clearOrderDraft
} from './order-prefs.js';
import { exportOrdersCSV } from './orders-export.js';

let handlers = {};
let filterQuery = '';
let filterStatus = '';
let detailOrderId = null;
let orderIdempotencyKey = '';

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `ord-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const $id = (id) => document.getElementById(id);

/* ---------- Status ---------- */

export function orderStatusInfo(status) {
  switch (status) {
    case 'paid': return { label: 'Lunas', cls: 'tag tag-admin' };
    case 'cancelled': return { label: 'Dibatalkan', cls: 'tag tag-danger' };
    default: return { label: 'Menunggu bayar', cls: 'tag tag-outline' };
  }
}

/* ---------- Nota cetak ---------- */

function buildOrderReceiptHTML(order) {
  const info = orderStatusInfo(order.status);
  const rows = (order.items || []).map((i) => `<tr>
    <td>${escapeHTML(i.product_name)}<span class="sku">${escapeHTML(i.sku || '-')}</span></td>
    <td class="num">${Number(i.qty) || 0}</td>
    <td class="num">${escapeHTML(formatIDR(i.price))}</td>
    <td class="num">${escapeHTML(formatIDR(i.subtotal))}</td>
  </tr>`).join('');
  const note = order.note
    ? `<p class="note"><strong>Catatan:</strong> ${escapeHTML(order.note)}</p>`
    : '';
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>Nota ${escapeHTML(order.code || 'Pesanan')}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #111; margin: 0; font-size: 12px; }
  .nota { max-width: 640px; margin: 0 auto; }
  .nota-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
  .nota-brand { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .nota-brand small { display: block; font-weight: 400; font-size: 11px; color: #444; margin-top: 2px; }
  .nota-title { text-align: right; }
  .nota-title strong { font-size: 14px; display: block; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 14px; }
  .meta div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #bbb; padding: 3px 0; }
  .meta span:first-child { color: #444; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { padding: 6px 4px; border-bottom: 1px solid #ccc; text-align: left; vertical-align: top; }
  th { border-bottom: 1.5px solid #111; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .num { text-align: right; white-space: nowrap; }
  .sku { display: block; color: #555; font-size: 10.5px; }
  .total { display: flex; justify-content: flex-end; gap: 16px; font-size: 14px; font-weight: 700; border-top: 2px solid #111; padding-top: 8px; margin-top: 4px; }
  .note { margin: 10px 0 0; padding: 8px 10px; border: 1px solid #ccc; border-radius: 6px; font-size: 11px; color: #333; }
  .foot { margin-top: 18px; text-align: center; color: #555; font-size: 11px; }
</style></head>
<body><div class="nota">
  <div class="nota-head">
    <div class="nota-brand">Katalog Batik<small>Nota penjualan</small></div>
    <div class="nota-title"><strong>${escapeHTML(order.code || 'Pesanan')}</strong><span>${escapeHTML(formatDateTime(order.created_at))}</span></div>
  </div>
  <div class="meta">
    <div><span>Pelanggan</span><span>${escapeHTML(order.customer || '-')}</span></div>
    <div><span>Status</span><span>${escapeHTML(info.label)}</span></div>
    <div><span>Kasir</span><span>${escapeHTML(order.created_by || '-')}</span></div>
    <div><span>Terakhir diubah</span><span>${escapeHTML(formatDateTime(order.updated_at))}</span></div>
  </div>
  <table>
    <thead><tr><th>Produk</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="total"><span>Total</span><span>${escapeHTML(formatIDR(order.total))}</span></div>
  ${note}
  <p class="foot">Terima kasih telah berbelanja di Katalog Batik.</p>
</div></body></html>`;
}

function printOrderReceipt(order) {
  if (!order) return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const cleanup = () => { if (iframe.parentNode) iframe.remove(); };
  const win = iframe.contentWindow;
  if (!win) {
    cleanup();
    toastError('Gagal menyiapkan nota untuk dicetak.');
    return;
  }
  const doc = win.document;
  doc.open();
  doc.write(buildOrderReceiptHTML(order));
  doc.close();
  let printed = false;
  const trigger = () => {
    if (printed || !iframe.parentNode) return;
    printed = true;
    try {
      win.addEventListener('afterprint', () => setTimeout(cleanup, 200), { once: true });
      win.focus();
      win.print();
      setTimeout(cleanup, 2000);
    } catch {
      cleanup();
      toastError('Gagal membuka dialog cetak.');
    }
  };
  setTimeout(trigger, 50);
}

function filteredOrders() {
  const q = filterQuery.trim().toLowerCase();
  const list = state.orders.filter((o) => {
    if (orderPrefs.hideCancelled && o.status === 'cancelled') return false;
    if (filterStatus && o.status !== filterStatus) return false;
    if (!q) return true;
    const hay = `${o.code || ''} ${o.customer || ''} ${(o.items || []).map((i) => `${i.product_name} ${i.sku}`).join(' ')}`.toLowerCase();
    return q.split(/\s+/).every((t) => hay.includes(t));
  });
  return sortOrderList(list, orderPrefs.sort);
}

function syncOrderControls() {
  const sortSelect = $id('orderSort');
  if (sortSelect) sortSelect.value = orderPrefs.sort;
  const hide = $id('orderHideCancelled');
  if (hide) hide.checked = orderPrefs.hideCancelled;
}

/* ---------- Loading ---------- */

export async function loadOrders() {
  try {
    const res = await api('/api/orders');
    if (!state.user) return;
    state.orders = Array.isArray(res?.orders) ? res.orders : [];
  } catch (err) {
    if (err?.status !== 401) toastError(err?.message || 'Gagal memuat pesanan.');
  }
  renderOrders();
}

/* ---------- Render daftar ---------- */

export function renderOrders() {
  syncOrderControls();
  const all = Array.isArray(state.orders) ? state.orders : [];
  const pending = all.filter((o) => o.status === 'pending').length;
  const paid = all.filter((o) => o.status === 'paid').length;
  const cancelled = all.filter((o) => o.status === 'cancelled').length;

  const set = (id, v) => { const el = $id(id); if (el) el.textContent = v; };
  set('orderTotal', String(all.length));
  set('orderPending', String(pending));
  set('orderPaid', String(paid));
  set('orderCancelled', String(cancelled));
  set('navOrderCount', String(pending));

  const list = filteredOrders();
  const body = $id('orderBody');
  if (body) {
    if (!all.length) {
      body.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-ico">${icon('box', 22)}</div><strong>Belum ada pesanan</strong><p>Buat pesanan baru dari katalog untuk mulai menjual.</p></div></td></tr>`;
    } else if (!list.length) {
      body.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-ico">${icon('search', 22)}</div><strong>Tidak ada pesanan yang cocok</strong><p>Coba ubah kata kunci atau filter status.</p></div></td></tr>`;
    } else {
      body.innerHTML = list.map((o) => {
        const info = orderStatusInfo(o.status);
        const items = o.items || [];
        const itemText = items.length <= 2
          ? items.map((i) => escapeHTML(i.product_name)).join(', ')
          : `${escapeHTML(items[0].product_name)}, ${escapeHTML(items[1].product_name)} +${items.length - 2} lain`;
        const canManage = isAdmin() && o.status === 'pending';
        const actions = canManage
          ? `<button type="button" class="icon-btn" data-order-pay="${o.id}" title="Tandai lunas" aria-label="Tandai lunas ${escapeHTML(o.code)}">${icon('check', 16)}</button>`
            + `<button type="button" class="icon-btn" data-order-cancel="${o.id}" title="Batalkan pesanan" aria-label="Batalkan pesanan ${escapeHTML(o.code)}">${icon('x', 16)}</button>`
          : '';
        const detailBtn = `<button type="button" class="text-btn" data-order-detail="${o.id}">Detail</button>`;
        return `<tr data-order-row="${o.id}">
          <td class="mono">${escapeHTML(o.code || 'â€”')}</td>
          <td><strong>${escapeHTML(o.customer || 'â€”')}</strong>${o.note ? `<small class="cell-sub">${escapeHTML(o.note)}</small>` : ''}</td>
          <td><span class="cell-sub">${itemText} <span class="tab-count">${items.reduce((s, i) => s + (Number(i.qty) || 0), 0)} item</span></span></td>
          <td class="num"><strong>${escapeHTML(formatIDR(o.total))}</strong></td>
          <td><span class="${info.cls}">${escapeHTML(info.label)}</span></td>
          <td><time datetime="${escapeHTML(o.created_at || '')}">${escapeHTML(formatDateTime(o.created_at))}</time></td>
          <td class="num"><div class="user-actions">${detailBtn}${actions}</div></td>
        </tr>`;
      }).join('');
    }
  }

  const count = $id('orderCount');
  if (count) {
    const hiddenNote = orderPrefs.hideCancelled && cancelled > 0 ? ' Pesanan dibatalkan disembunyikan.' : '';
    count.textContent = all.length
      ? `Menampilkan ${list.length} dari ${all.length} pesanan.${hiddenNote} Stok yang dibatalkan otomatis kembali ke katalog.`
      : 'Pesanan disimpan permanen di database SQLite.';
  }
}

/* ---------- Dialog pembuatan pesanan ---------- */

function availableProducts() {
  return state.products.filter((p) => Number(p.stock) > 0);
}

function productOptions(selectedId) {
  const opts = ['<option value="">â€” Pilih produk â€”</option>'];
  for (const p of availableProducts()) {
    const sel = Number(p.id) === Number(selectedId) ? ' selected' : '';
    opts.push(`<option value="${p.id}"${sel}>${escapeHTML(p.name)} Â· ${escapeHTML(p.sku || 'â€”')} Â· stok ${Number(p.stock) || 0} Â· ${escapeHTML(formatIDR(p.price))}</option>`);
  }
  return opts.join('');
}

function addOrderItemRow(productId = '', qty = 1) {
  const wrap = $id('orderItems');
  if (!wrap) return;
  const row = document.createElement('div');
  row.className = 'order-item-row';
  row.innerHTML = `
    <div class="field grow"><label class="sr-only">Produk</label><select class="order-item-product">${productOptions(productId)}</select></div>
    <div class="field order-item-qty"><label class="sr-only">Jumlah</label><input type="number" class="order-item-qty-input" min="1" step="1" inputmode="numeric" value="${qty}"></div>
    <div class="order-item-subtotal mono">â€”</div>
    <button type="button" class="icon-btn order-item-remove" title="Hapus item" aria-label="Hapus item">${icon('trash', 16)}</button>`;
  wrap.appendChild(row);
  updateOrderPreview();
}

function orderItemsTotal() {
  let total = 0;
  $$('.order-item-row').forEach((row) => {
    const sel = row.querySelector('.order-item-product');
    const qtyInput = row.querySelector('.order-item-qty-input');
    const product = state.products.find((p) => Number(p.id) === Number(sel?.value));
    const qty = Math.max(0, Math.trunc(Number(qtyInput?.value) || 0));
    const subtotal = product ? (Number(product.price) || 0) * qty : 0;
    const subtotalEl = row.querySelector('.order-item-subtotal');
    if (subtotalEl) subtotalEl.textContent = product ? formatIDR(subtotal) : 'â€”';
    total += subtotal;
  });
  return total;
}

function updateOrderPreview() {
  const el = $id('orderTotalPreview');
  if (!el) return;
  el.textContent = `Total pesanan: ${formatIDR(orderItemsTotal())}`;
}

function readOrderItems() {
  const items = [];
  $$('.order-item-row').forEach((row) => {
    const sel = row.querySelector('.order-item-product');
    const qtyInput = row.querySelector('.order-item-qty-input');
    const productId = Number(sel?.value);
    const qty = Math.trunc(Number(qtyInput?.value) || 0);
    if (productId && qty > 0) items.push({ product_id: productId, qty });
  });
  return items;
}

function collectDraft() {
  return {
    customer: $id('oCustomer')?.value || '',
    note: $id('oNote')?.value || '',
    items: readOrderItems()
  };
}

function persistDraft() {
  saveOrderDraft(collectDraft());
}

function openOrderDialog({ copyFrom = null } = {}) {
  const dialog = $id('orderDialog');
  const form = $id('orderForm');
  if (!dialog || !form) return;
  form.reset();
  setAlert('orderError', '');
  orderIdempotencyKey = newIdempotencyKey();
  const wrap = $id('orderItems');
  if (wrap) wrap.innerHTML = '';
  const save = $id('saveOrderBtn');
  if (save) save.textContent = 'Buat pesanan';

  if (copyFrom) {
    const customerEl = $id('oCustomer');
    const noteEl = $id('oNote');
    if (customerEl) customerEl.value = '';
    if (noteEl) noteEl.value = `Salinan dari ${copyFrom.code || 'pesanan'}`;
    const items = (copyFrom.items || []).filter((it) => availableProducts().some((p) => Number(p.id) === Number(it.product_id)));
    if (items.length) items.forEach((it) => addOrderItemRow(it.product_id, Math.max(1, Number(it.qty) || 1)));
    else addOrderItemRow();
  } else {
    const draft = readOrderDraft();
    if (draft && (draft.customer || draft.note || draft.items.length)) {
      const customerEl = $id('oCustomer');
      const noteEl = $id('oNote');
      if (customerEl) customerEl.value = draft.customer;
      if (noteEl) noteEl.value = draft.note;
      const usable = draft.items.filter((it) => availableProducts().some((p) => Number(p.id) === it.product_id));
      if (usable.length) usable.forEach((it) => addOrderItemRow(it.product_id, it.qty));
      else addOrderItemRow();
      toastInfo('Draft pesanan sebelumnya dipulihkan.');
    } else {
      addOrderItemRow();
    }
  }
  updateOrderPreview();
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('oCustomer')?.focus());
}

async function submitOrder(event) {
  event.preventDefault();
  const dialog = $id('orderDialog');
  const save = $id('saveOrderBtn');
  setAlert('orderError', '');

  const customer = ($id('oCustomer')?.value || '').trim();
  const note = ($id('oNote')?.value || '').trim();
  const items = readOrderItems();

  if (!customer) { setAlert('orderError', 'Nama pelanggan wajib diisi.'); $id('oCustomer')?.focus(); return; }
  if (!items.length) { setAlert('orderError', 'Tambahkan minimal satu item dengan jumlah yang valid.'); return; }

  setBusy(save, true);
  try {
    if (!orderIdempotencyKey) orderIdempotencyKey = newIdempotencyKey();
    const created = await api('/api/orders', {
      method: 'POST',
      body: { customer, note, items, idempotency_key: orderIdempotencyKey }
    });
    orderIdempotencyKey = '';
    clearOrderDraft();
    if (dialog?.open) dialog.close();
    await handlers.refresh?.();
    await loadOrders();
    toastSuccess(`Pesanan ${created?.code || ''} untuk ${customer} dibuat.`);
  } catch (err) {
    if (err?.status === 409) orderIdempotencyKey = newIdempotencyKey();
    if (dialog?.open) setAlert('orderError', err.message || 'Gagal membuat pesanan.');
    else toastError(err.message || 'Gagal membuat pesanan.');
  } finally {
    setBusy(save, false);
  }
}

/* ---------- Detail pesanan ---------- */

function findOrder(id) {
  return state.orders.find((o) => Number(o.id) === Number(id));
}

function openOrderDetail(id) {
  const order = findOrder(id);
  if (!order) return false;
  detailOrderId = order.id;

  const dialog = $id('orderDetailDialog');
  const content = $id('orderDetailContent');
  const title = $id('orderDetailTitle');
  if (!dialog || !content) return;
  if (title) title.textContent = `${order.code || 'Pesanan'} Â· ${order.customer || ''}`;

  const info = orderStatusInfo(order.status);
  const rows = (order.items || []).map((i) => `<tr>
    <td><strong>${escapeHTML(i.product_name)}</strong><small class="cell-sub mono">${escapeHTML(i.sku || 'â€”')}</small></td>
    <td class="num">${escapeHTML(formatIDR(i.price))}</td>
    <td class="num">${Number(i.qty) || 0}</td>
    <td class="num">${escapeHTML(formatIDR(i.subtotal))}</td>
  </tr>`).join('');

  content.innerHTML = `
    <div class="setting-row"><span class="setting-k">Status</span><span class="${info.cls}">${escapeHTML(info.label)}</span></div>
    <div class="setting-row"><span class="setting-k">Pelanggan</span><span>${escapeHTML(order.customer || 'â€”')}</span></div>
    ${order.note ? `<div class="setting-row"><span class="setting-k">Catatan</span><span>${escapeHTML(order.note)}</span></div>` : ''}
    <div class="setting-row"><span class="setting-k">Dibuat oleh</span><span>${escapeHTML(order.created_by || 'â€”')} Â· ${escapeHTML(formatDateTime(order.created_at))}</span></div>
    <div class="setting-row"><span class="setting-k">Terakhir diubah</span><span>${escapeHTML(formatDateTime(order.updated_at))}</span></div>
    <div class="table-scroll order-detail-table">
      <table><thead><tr><th>Produk</th><th class="num">Harga</th><th class="num">Jumlah</th><th class="num">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <p class="order-detail-total">Total: <strong>${escapeHTML(formatIDR(order.total))}</strong></p>`;

  const isPending = order.status === 'pending';
  const payBtn = $id('orderDetailPayBtn');
  const cancelBtn = $id('orderDetailCancelBtn');
  const admin = isAdmin();
  if (payBtn) payBtn.classList.toggle('hidden', !(isPending && admin));
  if (cancelBtn) cancelBtn.classList.toggle('hidden', !(isPending && admin));

  if (!dialog.open) dialog.showModal();
  return true;
}

// openOrderDetailById membuka detail pesanan dari deep link (#/orders/{id}).
export function openOrderDetailById(id) {
  return openOrderDetail(id);
}

/* ---------- Transisi status ---------- */

async function patchOrderStatus(id, status, { rethrow = false } = {}) {
  const order = findOrder(id);
  if (!order) return;
  try {
    const body = order.version ? { status, version: order.version } : { status };
    const updated = await api(`/api/orders/${id}`, { method: 'PATCH', body });
    if (detailOrderId === id && $id('orderDetailDialog')?.open) {
      $id('orderDetailDialog').close();
    }
    await handlers.refresh?.();
    await loadOrders();
    if (status === 'paid') toastSuccess(`Pesanan ${updated?.code || order.code} ditandai lunas.`);
    else toastInfo(`Pesanan ${updated?.code || order.code} dibatalkan. Stok dikembalikan ke katalog.`);
  } catch (err) {
    if (!rethrow) toastError(err.message || 'Gagal mengubah status pesanan.');
    throw err;
  }
}

function confirmCancelOrder(id) {
  const order = findOrder(id);
  if (!order) return;
  handlers.confirmDelete?.({
    kind: 'order-cancel',
    id: order.id,
    name: `${order.code} untuk ${order.customer}`,
    title: 'Batalkan pesanan?',
    kindLabel: 'Pesanan',
    suffix: 'Stok akan dikembalikan ke katalog dan pesanan ditandai dibatalkan.',
    confirmLabel: 'Batalkan pesanan'
  });
}

/* ---------- Init ---------- */

export function initOrders(nextHandlers = {}) {
  handlers = nextHandlers;

  $id('newOrderBtn')?.addEventListener('click', openOrderDialog);
  $id('orderForm')?.addEventListener('submit', submitOrder);
  $id('cancelOrderBtn')?.addEventListener('click', () => $id('orderDialog')?.close());
  $id('orderItems')?.addEventListener('input', updateOrderPreview);
  $id('orderItems')?.addEventListener('change', updateOrderPreview);
  $id('orderItems')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.order-item-remove');
    if (!btn) return;
    const wrap = $id('orderItems');
    if (!wrap || wrap.children.length <= 1) {
      toastInfo('Pesanan harus memiliki minimal satu item.');
      return;
    }
    btn.closest('.order-item-row')?.remove();
    updateOrderPreview();
  });
  $id('addOrderItemBtn')?.addEventListener('click', () => addOrderItemRow());

  $id('refreshOrdersBtn')?.addEventListener('click', async () => {
    setBusy($id('refreshOrdersBtn'), true);
    try { await loadOrders(); }
    finally { setBusy($id('refreshOrdersBtn'), false); }
  });

  const debouncedSearch = debounce((value) => {
    filterQuery = value;
    renderOrders();
  }, 200);
  $id('orderSearch')?.addEventListener('input', (event) => {
    debouncedSearch(event.target.value || '');
    filterQuery = event.target.value || '';
    renderOrders();
  });
  $id('orderStatusFilter')?.addEventListener('change', (event) => {
    filterStatus = event.target.value || '';
    renderOrders();
  });

  $id('orderBody')?.addEventListener('click', (event) => {
    const pay = event.target.closest('[data-order-pay]');
    if (pay) { patchOrderStatus(Number(pay.dataset.orderPay), 'paid'); return; }
    const cancel = event.target.closest('[data-order-cancel]');
    if (cancel) { confirmCancelOrder(Number(cancel.dataset.orderCancel)); return; }
    const detail = event.target.closest('[data-order-detail]');
    if (detail) openOrderDetail(Number(detail.dataset.orderDetail));
  });

  $id('closeOrderDetailBtn')?.addEventListener('click', () => $id('orderDetailDialog')?.close());
  $id('orderDetailPayBtn')?.addEventListener('click', () => {
    if (detailOrderId != null) patchOrderStatus(detailOrderId, 'paid');
  });
  $id('orderDetailCancelBtn')?.addEventListener('click', () => {
    const id = detailOrderId;
    $id('orderDetailDialog')?.close();
    if (id != null) confirmCancelOrder(id);
  });
  $id('orderDetailDuplicateBtn')?.addEventListener('click', () => {
    const order = detailOrderId != null ? findOrder(detailOrderId) : null;
    if (!order) return;
    $id('orderDetailDialog')?.close();
    openOrderDialog({ copyFrom: order });
  });
  $id('orderDetailPrintBtn')?.addEventListener('click', () => {
    const order = detailOrderId != null ? findOrder(detailOrderId) : null;
    if (order) printOrderReceipt(order);
  });

  loadOrderPrefs();
  $id('orderSort')?.addEventListener('change', (event) => {
    orderPrefs.sort = event.target.value || 'newest';
    saveOrderPrefs();
    renderOrders();
  });
  $id('orderHideCancelled')?.addEventListener('change', (event) => {
    orderPrefs.hideCancelled = Boolean(event.target.checked);
    saveOrderPrefs();
    renderOrders();
  });
  $id('exportOrdersBtn')?.addEventListener('click', () => {
    const count = exportOrdersCSV(filteredOrders());
    if (count) toastSuccess(`${count} pesanan diekspor ke CSV.`);
    else toastInfo('Tidak ada pesanan untuk diekspor.');
  });

  const persistDraftDebounced = debounce(persistDraft, 250);
  $id('orderForm')?.addEventListener('input', persistDraftDebounced);
  $id('orderForm')?.addEventListener('change', persistDraftDebounced);
  $id('clearDraftBtn')?.addEventListener('click', () => {
    clearOrderDraft();
    $id('orderForm')?.reset();
    const wrap = $id('orderItems');
    if (wrap) wrap.innerHTML = '';
    addOrderItemRow();
    updateOrderPreview();
    setAlert('orderError', '');
    toastInfo('Draft pesanan dihapus.');
  });
}

export function cancelOrderViaDelete(id) {
  return patchOrderStatus(Number(id), 'cancelled', { rethrow: true });
}
