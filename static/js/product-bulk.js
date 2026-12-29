/* ===== Bulk actions: price, category, delete request ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, escapeHTML, formatIDR } from './util.js';
import { toastSuccess } from './toast.js';
import {
  getSelectedProducts, productPayload, readNumber, setAlert, setBusy
} from './product-helpers.js';

let handlers = {};
let priceBusy = false;
let categoryBusy = false;

const $id = (id) => document.getElementById(id);

export function updateBulkPriceHint() {
  const hint = $id('bulkPriceHint');
  if (!hint) return;
  const first = getSelectedProducts()[0];
  if (!first) { hint.textContent = ''; return; }
  const raw = ($id('bulkPriceValue')?.value || '').trim();
  const value = readNumber('bulkPriceValue', NaN);
  if (raw === '' || !Number.isFinite(value)) {
    hint.textContent = 'Masukkan persentase atau nominal perubahan untuk melihat contoh.';
    return;
  }
  const mode = $id('bulkPriceMode')?.value || 'percent';
  const base = Number(first.price) || 0;
  const next = Math.round(mode === 'percent' ? base * (1 + value / 100) : base + value);
  hint.innerHTML = `Contoh pada <b>${escapeHTML(first.name)}</b>: ${formatIDR(base)} → <b>${formatIDR(Math.max(0, next))}</b>${next < 0 ? ' (tidak valid)' : ''}.`;
}

export function openBulkPriceDialog() {
  if (!state.selected.size) return;
  const dialog = $id('bulkPriceDialog');
  const form = $id('bulkPriceForm');
  if (!dialog || !form) return;
  priceBusy = false;
  form.reset();
  setAlert('bulkPriceError', '');
  const mode = $id('bulkPriceMode');
  if (mode) mode.value = 'percent';
  const count = $id('bulkPriceCount');
  if (count) count.textContent = String(state.selected.size);
  updateBulkPriceHint();
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('bulkPriceValue')?.focus());
}

async function submitBulkPrice(event) {
  event.preventDefault();
  if (priceBusy) return;
  const dialog = $id('bulkPriceDialog');
  const btn = $id('applyBulkPriceBtn');
  setAlert('bulkPriceError', '');
  const raw = ($id('bulkPriceValue')?.value || '').trim();
  const value = readNumber('bulkPriceValue', NaN);
  if (raw === '' || !Number.isFinite(value)) {
    setAlert('bulkPriceError', 'Masukkan angka persentase atau nominal yang valid.');
    $id('bulkPriceValue')?.focus();
    return;
  }
  if (value === 0) {
    setAlert('bulkPriceError', 'Nilai perubahan tidak boleh 0.');
    $id('bulkPriceValue')?.focus();
    return;
  }
  const mode = $id('bulkPriceMode')?.value || 'percent';
  const selected = getSelectedProducts();
  const updates = [];
  for (const p of selected) {
    const base = Number(p.price) || 0;
    const next = Math.round(mode === 'percent' ? base * (1 + value / 100) : base + value);
    if (!Number.isFinite(next) || next < 0) {
      setAlert('bulkPriceError', `Perubahan membuat harga "${p.name}" menjadi negatif. Kurangi nilai perubahan.`);
      $id('bulkPriceValue')?.focus();
      return;
    }
    updates.push({ p, next });
  }
  if (!updates.length) return;

  priceBusy = true;
  setBusy(btn, true);
  let done = 0;
  try {
    for (const item of updates) {
      await api(`/api/products/${item.p.id}`, {
        method: 'PUT',
        body: productPayload(item.p, { price: item.next })
      });
      done++;
    }
    if (dialog?.open) dialog.close();
    state.selected.clear();
    await handlers.refresh?.();
    toastSuccess(`${done} harga produk diperbarui.`);
  } catch (err) {
    await handlers.refresh?.();
    const prefix = done > 0 ? `${done} dari ${updates.length} produk sempat diperbarui. ` : '';
    setAlert('bulkPriceError', prefix + (err.message || 'Gagal memperbarui harga.'));
  } finally {
    priceBusy = false;
    setBusy(btn, false);
  }
}

export function openBulkCategoryDialog() {
  if (!state.selected.size) return;
  const dialog = $id('bulkCategoryDialog');
  const form = $id('bulkCategoryForm');
  if (!dialog || !form) return;
  categoryBusy = false;
  form.reset();
  setAlert('bulkCategoryError', '');
  const count = $id('bulkCategoryCount');
  if (count) count.textContent = String(state.selected.size);
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('bulkCategoryInput')?.focus());
}

async function submitBulkCategory(event) {
  event.preventDefault();
  if (categoryBusy) return;
  const dialog = $id('bulkCategoryDialog');
  const btn = $id('applyBulkCategoryBtn');
  setAlert('bulkCategoryError', '');
  const category = ($id('bulkCategoryInput')?.value || '').trim();
  if (!category) {
    setAlert('bulkCategoryError', 'Kategori baru wajib diisi.');
    $id('bulkCategoryInput')?.focus();
    return;
  }
  const updates = getSelectedProducts();
  if (!updates.length) return;

  categoryBusy = true;
  setBusy(btn, true);
  let done = 0;
  try {
    for (const p of updates) {
      await api(`/api/products/${p.id}`, {
        method: 'PUT',
        body: productPayload(p, { category })
      });
      done++;
    }
    if (dialog?.open) dialog.close();
    state.selected.clear();
    await handlers.refresh?.();
    toastSuccess(`${done} produk dipindahkan ke kategori "${category}".`);
  } catch (err) {
    await handlers.refresh?.();
    const prefix = done > 0 ? `${done} dari ${updates.length} produk sempat diperbarui. ` : '';
    setAlert('bulkCategoryError', prefix + (err.message || 'Gagal memperbarui kategori.'));
  } finally {
    categoryBusy = false;
    setBusy(btn, false);
  }
}

export function openBulkDelete() {
  const selected = getSelectedProducts();
  if (!selected.length) return;
  const ids = selected.map((p) => p.id);
  handlers.confirmDelete?.({
    kind: 'products',
    ids,
    title: `Hapus ${ids.length} produk?`,
    kindLabel: 'Produk',
    name: `${ids.length} produk terpilih`,
    suffix: 'akan dihapus permanen dari database. Riwayat stok tetap tersimpan.',
    confirmLabel: `Hapus ${ids.length} produk`
  });
}

export function initBulkDialogs(nextHandlers = {}) {
  handlers = nextHandlers;

  $id('bulkPriceForm')?.addEventListener('submit', submitBulkPrice);
  $id('cancelBulkPriceBtn')?.addEventListener('click', () => $id('bulkPriceDialog')?.close());
  $id('bulkPriceMode')?.addEventListener('change', updateBulkPriceHint);
  $id('bulkPriceValue')?.addEventListener('input', updateBulkPriceHint);
  $id('bulkPriceDialog')?.addEventListener('close', () => setAlert('bulkPriceError', ''));

  $id('bulkCategoryForm')?.addEventListener('submit', submitBulkCategory);
  $id('cancelBulkCategoryBtn')?.addEventListener('click', () => $id('bulkCategoryDialog')?.close());
  $id('bulkCategoryDialog')?.addEventListener('close', () => setAlert('bulkCategoryError', ''));
}
