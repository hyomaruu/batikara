/* ===== Shared helpers for product features ===== */
import { state } from './state.js';
import { downloadCSV } from './util.js';
import { toastInfo, toastSuccess } from './toast.js';

export const isAdmin = () => state.user?.role === 'admin';

export function findProduct(id) {
  const numId = Number(id);
  return state.products.find((p) => Number(p.id) === numId);
}

export function getSelectedProducts() {
  return state.products.filter((p) => state.selected.has(p.id));
}

export function readInt(id, fallback = 0) {
  const el = document.getElementById(id);
  if (!el) return fallback;
  const raw = String(el.value ?? '').trim();
  if (raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function readNumber(id, fallback = NaN) {
  const el = document.getElementById(id);
  if (!el) return fallback;
  const raw = String(el.value ?? '').trim();
  if (raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function productPayload(p, overrides = {}) {
  return {
    sku: p.sku || '',
    name: p.name || '',
    motif: p.motif || '',
    category: p.category || '',
    material: p.material || '',
    origin: p.origin || '',
    supplier: p.supplier || '',
    description: p.description || '',
    price: Number(p.price) || 0,
    cost: Number(p.cost) || 0,
    stock: Number(p.stock) || 0,
    min_stock: Number(p.min_stock) || 0,
    ...overrides
  };
}

export function setAlert(id, message, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message || '';
  el.classList.toggle('show', Boolean(message));
  el.classList.toggle('success', Boolean(message) && type === 'success');
}

export function setBusy(btn, busy) {
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
  btn.setAttribute('aria-busy', String(busy));
}

export function clearInvalid(root) {
  root?.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
}

export function todayStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const EXPORT_HEADER = [
  'SKU', 'Nama', 'Motif', 'Kategori', 'Bahan', 'Asal', 'Supplier',
  'Harga', 'Harga Pokok', 'Stok', 'Stok Minimum', 'Nilai Stok', 'Deskripsi'
];

export function exportProductsCSV(products, filename) {
  const list = Array.isArray(products) ? products : [];
  if (!list.length) {
    toastInfo('Tidak ada produk untuk diekspor.');
    return false;
  }
  const rows = list.map((p) => [
    p.sku || '', p.name || '', p.motif || '', p.category || '', p.material || '',
    p.origin || '', p.supplier || '', Number(p.price) || 0, Number(p.cost) || 0,
    Number(p.stock) || 0, Number(p.min_stock) || 0,
    (Number(p.price) || 0) * (Number(p.stock) || 0), p.description || ''
  ]);
  downloadCSV(filename || `katalog-batik-${todayStamp()}.csv`, EXPORT_HEADER, rows);
  toastSuccess(`${list.length} produk diekspor ke CSV.`);
  return true;
}
