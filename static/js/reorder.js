/* ===== Reorder: saran pembelian ulang (restok) ===== */
import { api } from './api.js';
import { state } from './state.js';
import { escapeHTML, formatIDR, formatNumber, downloadCSV } from './util.js';
import { toastError } from './toast.js';
import { setBusy } from './product-helpers.js';

let handlers = {};
let report = null;
let loading = false;

const $id = (id) => document.getElementById(id);

function statusOfItem(item) {
  return { stock: item.stock, min_stock: item.min_stock };
}

function renderReorder() {
  const body = $id('reorderBody');
  const summary = $id('reorderSummary');
  const exportBtn = $id('exportReorderBtn');
  if (!body) return;
  const items = report?.items || [];
  if (exportBtn) exportBtn.disabled = !items.length;
  if (summary) {
    summary.textContent = items.length
      ? `${report.total_items} produk perlu dibeli ulang (${formatNumber(report.total_units)} unit). Estimasi biaya ${formatIDR(report.estimated_cost)}.`
      : 'Semua stok di atas batas minimum. Tidak ada yang perlu dibeli ulang saat ini.';
  }
  if (!items.length) {
    body.innerHTML = '<tr><td colspan="6"><div class="empty-state"><strong>Stok aman</strong><p>Tidak ada produk di bawah stok minimum.</p></div></td></tr>';
    return;
  }
  const admin = state.user?.role === 'admin';
  body.innerHTML = items.map((it) => {
    const st = statusOfItem(it);
    const badge = `<span class="status-badge status-${it.status}">${it.status === 'out' ? 'Habis' : 'Menipis'}</span>`;
    const action = admin
      ? `<button type="button" class="text-btn" data-reorder-restock="${it.product_id}">Sesuaikan stok</button>`
      : '';
    return `<tr>
      <td><strong>${escapeHTML(it.name)}</strong><small class="cell-sub mono">${escapeHTML(it.sku || '-')}</small></td>
      <td>${badge}<span class="cell-sub"> stok ${formatNumber(it.stock)} / min ${formatNumber(it.min_stock)}</span></td>
      <td class="num">${formatNumber(it.suggest_qty)}</td>
      <td class="num">${it.cost > 0 ? formatIDR(it.cost) : '-'}</td>
      <td class="num"><strong>${it.cost > 0 ? formatIDR(it.estimated_cost) : '-'}</strong></td>
      <td class="num">${action}</td>
    </tr>`;
  }).join('');
}

async function loadReorder({ silent = false } = {}) {
  if (loading) return report;
  loading = true;
  try {
    report = await api('/api/reorder');
  } catch (err) {
    if (!silent) toastError(err?.message || 'Gagal memuat saran restok.');
  } finally {
    loading = false;
  }
  return report;
}

export async function refreshReorderReport() {
  return loadReorder({ silent: true });
}

export function getReorderReport() {
  return report;
}

export async function openReorderDialog() {
  const dialog = $id('reorderDialog');
  if (!dialog) return;
  const btn = $id('reorderRefreshBtn');
  setBusy(btn, true);
  await loadReorder();
  renderReorder();
  setBusy(btn, false);
  if (!dialog.open) dialog.showModal();
}

function exportReorderCSV() {
  const items = report?.items || [];
  if (!items.length) return;
  const header = ['SKU', 'Nama', 'Kategori', 'Supplier', 'Stok', 'Min Stok', 'Target Stok', 'Saran Qty', 'HPP', 'Estimasi Biaya'];
  const rows = items.map((it) => [
    it.sku, it.name, it.category, it.supplier, it.stock, it.min_stock, it.target_stock,
    it.suggest_qty, it.cost, it.estimated_cost
  ]);
  downloadCSV(`rencana-restok-${new Date().toISOString().slice(0, 10)}.csv`, header, rows);
}

export function initReorder(nextHandlers = {}) {
  handlers = nextHandlers;
  $id('reorderRefreshBtn')?.addEventListener('click', async () => {
    const btn = $id('reorderRefreshBtn');
    setBusy(btn, true);
    await loadReorder();
    renderReorder();
    setBusy(btn, false);
  });
  $id('exportReorderBtn')?.addEventListener('click', exportReorderCSV);
  $id('closeReorderBtn')?.addEventListener('click', () => $id('reorderDialog')?.close());
  $id('reorderBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-reorder-restock]');
    if (!btn) return;
    const id = Number(btn.dataset.reorderRestock);
    $id('reorderDialog')?.close();
    handlers.openRestock?.(id);
  });
  $id('reorderDialog')?.addEventListener('close', () => { /* biarkan report tersimpan untuk KPI */ });
}
