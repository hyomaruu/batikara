/* ===== Overview dashboard ===== */
import { state } from './state.js';
import {
  $, escapeHTML, formatIDR, formatDate, formatDateTime, timeAgo, statusOf, productValue,
  swatchHTML, movementTypeLabel, movementClass, signedDelta, formatNumber, formatPercent
} from './util.js';

let handlers = {};

function byLowPriority(a, b) {
  const sa = statusOf(a), sb = statusOf(b);
  const ra = sa.key === 'out' ? -1 : (Number(a.min_stock) > 0 ? Number(a.stock) / Number(a.min_stock) : 1);
  const rb = sb.key === 'out' ? -1 : (Number(b.min_stock) > 0 ? Number(b.stock) / Number(b.min_stock) : 1);
  if (ra !== rb) return ra - rb;
  if ((Number(a.stock) || 0) !== (Number(b.stock) || 0)) return (Number(a.stock) || 0) - (Number(b.stock) || 0);
  return String(a.name).localeCompare(String(b.name), 'id');
}

function lowStockProducts() {
  return state.products.filter((p) => statusOf(p).key !== 'ok').sort(byLowPriority);
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function lowItemHTML(p) {
  const s = statusOf(p);
  const min = Number(p.min_stock) || 0;
  const stock = Number(p.stock) || 0;
  return `<li class="low-item">
    ${swatchHTML(p, 'sm')}
    <div class="low-main">
      <button type="button" class="low-name low-name-btn" data-detail-id="${p.id}">${escapeHTML(p.name)}</button>
      <span class="low-meta">${escapeHTML(p.category || 'Tanpa kategori')} · ${escapeHTML(p.sku || '—')} · stok ${formatNumber(stock)} / min ${formatNumber(min)}</span>
    </div>
    <div class="low-right">
      <span class="low-qty ${s.key}">${formatNumber(stock)} unit</span>
      <button type="button" class="text-btn admin-only" data-restock-id="${p.id}">Restok</button>
    </div>
  </li>`;
}

function renderLowList(low) {
  const el = $('#lowStockList');
  if (!el) return;
  if (!low.length) {
    el.innerHTML = '<li class="empty-mini">Semua produk berada di atas batas stok minimum.</li>';
    return;
  }
  el.innerHTML = low.slice(0, 5).map(lowItemHTML).join('');
}

function renderCategoryChart(products) {
  const el = $('#catChart');
  if (!el) return;
  const map = new Map();
  for (const p of products) {
    const key = (p.category || 'Tanpa kategori').trim() || 'Tanpa kategori';
    const cur = map.get(key) || { value: 0, count: 0 };
    cur.value += productValue(p);
    cur.count += 1;
    map.set(key, cur);
  }
  const rows = [...map.entries()].sort((a, b) => b[1].value - a[1].value);
  if (!rows.length) {
    el.innerHTML = '<p class="empty-mini">Belum ada produk untuk dihitung.</p>';
    return;
  }
  const max = Math.max(...rows.map(([, v]) => v.value), 0);
  el.innerHTML = rows.map(([name, info], i) => {
    const width = max > 0 ? Math.max(2, (info.value / max) * 100) : 0;
    return `<div class="bar-row">
      <div class="bar-top">
        <span class="bar-name">${escapeHTML(name)}<span class="bar-count">${info.count} produk</span></span>
        <span class="bar-val">${formatIDR(info.value)}</span>
      </div>
      <div class="bar-track" aria-hidden="true"><span class="bar-fill c${i % 4}" style="width:${width.toFixed(1)}%"></span></div>
    </div>`;
  }).join('');
}

function renderHealth(counts, total) {
  const chart = $('#stockHealthChart');
  const legend = $('#stockHealthLegend');
  if (chart) {
    if (!total) {
      chart.style.background = 'var(--surface-3)';
    } else {
      const okPct = (counts.ok / total) * 100;
      const lowPct = (counts.low / total) * 100;
      chart.style.background = `conic-gradient(var(--ok) 0 ${okPct.toFixed(2)}%, var(--low) ${okPct.toFixed(2)}% ${(okPct + lowPct).toFixed(2)}%, var(--out) ${(okPct + lowPct).toFixed(2)}% 100%)`;
    }
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', `Komposisi kesehatan stok: ${counts.ok} tersedia, ${counts.low} menipis, ${counts.out} habis.`);
  }
  if (legend) {
    const pct = (n) => (total ? formatPercent((n / total) * 100) : '0%');
    legend.innerHTML = `
      <div class="legend-row"><span class="legend-dot ok"></span>Tersedia<span><strong>${counts.ok}</strong> · ${pct(counts.ok)}</span></div>
      <div class="legend-row"><span class="legend-dot low"></span>Menipis<strong>${counts.low} · ${pct(counts.low)}</strong></div>
      <div class="legend-row"><span class="legend-dot out"></span>Habis<strong>${counts.out} · ${pct(counts.out)}</strong></div>
    `;
  }
}

function renderRecentMovements(movements) {
  const el = $('#recentMovements');
  if (!el) return;
  const list = movements.slice(0, 6);
  if (!list.length) {
    el.innerHTML = '<li class="empty-mini" style="grid-column:1/-1">Belum ada pergerakan stok. Mutasi akan tercatat saat produk dibuat atau stok disesuaikan.</li>';
    return;
  }
  el.innerHTML = list.map((m) => {
    const typeLabel = movementTypeLabel(m.type);
    const meta = [typeLabel, m.actor, m.note].filter(Boolean).map(escapeHTML).join(' · ');
    return `<li class="mv-item">
      <span class="mv-dir ${movementClass(m.type)}" title="${escapeHTML(typeLabel)}">${signedDelta(m.delta)}</span>
      <div class="mv-main">
        <span class="mv-name">${escapeHTML(m.product_name || 'Produk dihapus')}</span>
        <span class="mv-meta">${meta}</span>
      </div>
      <time class="mv-time" datetime="${escapeHTML(m.ts || '')}" title="${escapeHTML(formatDateTime(m.ts))}">${escapeHTML(timeAgo(m.ts))}</time>
    </li>`;
  }).join('');
}

function renderTopProducts(products) {
  const el = $('#topProductsList');
  if (!el) return;
  const top = [...products]
    .map((p) => ({ p, value: productValue(p) }))
    .sort((a, b) => b.value - a.value || String(a.p.name).localeCompare(String(b.p.name), 'id'))
    .slice(0, 5);
  if (!top.length) {
    el.innerHTML = '<li class="empty-mini">Belum ada produk untuk diperingkat.</li>';
    return;
  }
  el.innerHTML = top.map(({ p, value }, i) => `<li class="top-item">
    <span class="top-rank">${String(i + 1).padStart(2, '0')}</span>
    <div class="top-main">
      <span class="top-name">${escapeHTML(p.name)}</span>
      <span class="top-meta">${escapeHTML(p.sku || '—')} · ${formatNumber(p.stock)} unit · ${escapeHTML(p.category || '—')}</span>
    </div>
    <span class="top-val">${formatIDR(value)}</span>
  </li>`).join('');
}

export function renderOverview() {
  const user = state.user;
  const products = state.products;
  setText('heroName', user?.name || user?.username || 'Pengguna');
  setText('greetingEyebrow', `Ringkasan katalog · ${formatDate(new Date())}`);

  const counts = { ok: 0, low: 0, out: 0 };
  let totalUnits = 0;
  let totalValue = 0;
  let totalCost = 0;
  let potential = 0;
  const categories = new Set();

  for (const p of products) {
    const s = statusOf(p).key;
    counts[s] += 1;
    const price = Number(p.price) || 0;
    const cost = Number(p.cost) || 0;
    const stock = Number(p.stock) || 0;
    totalUnits += stock;
    totalValue += price * stock;
    totalCost += cost * stock;
    potential += (price - cost) * stock;
    if (p.category) categories.add(p.category);
  }
  const total = products.length;
  const need = counts.low + counts.out;
  const low = lowStockProducts();

  setText('kpiTotal', formatNumber(total));
  setText('kpiTotalSub', total ? `${categories.size} kategori · ${formatNumber(totalUnits)} unit stok` : 'Katalog masih kosong');

  const valueEl = $('#kpiValue');
  if (valueEl) { valueEl.textContent = formatIDR(totalValue); valueEl.title = formatIDR(totalValue); }
  setText('kpiValueSub', total ? `Modal terikat ${formatIDR(totalCost)}` : 'Belum ada nilai stok');

  const margin = totalValue > 0 ? (potential / totalValue) * 100 : 0;
  const marginEl = $('#kpiMargin');
  if (marginEl) marginEl.textContent = formatIDR(potential);
  setText('kpiMarginSub', total ? `Margin ${formatPercent(margin, 1)} dari nilai jual` : 'Belum ada margin terhitung');

  setText('kpiRestock', formatNumber(need));
  setText('kpiRestockSub', need ? `${counts.out} habis · ${counts.low} di bawah minimum` : 'Semua stok di atas batas minimum');

  const banner = $('#stockAlert');
  if (banner) {
    if (need > 0) {
      banner.classList.remove('hidden');
      setText('stockAlertTitle', `${formatNumber(need)} produk perlu perhatian restok`);
      setText('stockAlertText', `${counts.out} produk habis dan ${counts.low} produk menipis di bawah stok minimum. Segera lakukan restok agar katalog tetap siap.`);
    } else {
      banner.classList.add('hidden');
    }
  }

  renderCategoryChart(products);
  renderHealth(counts, total);
  renderLowList(low);
  renderTopProducts(products);
  renderRecentMovements(state.movements || []);
  renderRestockCost();
}

function renderRestockCost() {
  const report = handlers.reorder?.();
  const el = $('#kpiRestockCost');
  const sub = $('#kpiRestockCostSub');
  if (!el || !sub) return;
  if (!report) {
    el.textContent = '—';
    sub.textContent = 'Memuat…';
    return;
  }
  el.textContent = report.total_items ? formatIDR(report.estimated_cost) : 'Rp 0';
  el.title = el.textContent;
  sub.textContent = report.total_items
    ? `${report.total_items} produk · ${formatNumber(report.total_units)} unit saran pembelian`
    : 'Semua stok di atas batas minimum';
}

export function openLowDialog() {
  const dialog = $('#lowDialog');
  if (!dialog) return;
  const low = lowStockProducts();
  const counts = { low: 0, out: 0 };
  for (const p of low) counts[statusOf(p).key] += 1;
  setText('lowDialogSummary', low.length
    ? `${low.length} produk di bawah ambang minimum — ${counts.out} habis dan ${counts.low} menipis.`
    : 'Semua stok aman. Tidak ada produk di bawah batas minimum.');
  const list = $('#lowDialogList');
  if (list) {
    list.innerHTML = low.length ? low.map(lowItemHTML).join('') : '<li class="empty-mini">Tidak ada produk yang perlu restok saat ini.</li>';
  }
  if (!dialog.open) dialog.showModal();
}

export function initOverview(nextHandlers = {}) {
  handlers = nextHandlers;

  const view = $('#view-overview');
  if (view) {
    view.addEventListener('click', (event) => {
      const btn = event.target.closest('button');
      if (!btn) return;
      if (btn.id === 'quickExportBtn') { handlers.exportAll?.(); return; }
      if (btn.id === 'quickAddBtn') { handlers.openNew?.(); return; }
      if (btn.id === 'viewLowBtn') { openLowDialog(); return; }
      if (btn.id === 'openReorderBtn') { handlers.openReorder?.(); return; }
      if (btn.dataset.gotoView) { handlers.navigate?.(btn.dataset.gotoView); return; }
      if (btn.dataset.detailId) { handlers.openDetail?.(Number(btn.dataset.detailId)); return; }
      if (btn.dataset.restockId) { handlers.openRestock?.(Number(btn.dataset.restockId)); return; }
    });
  }

  const lowList = $('#lowDialogList');
  if (lowList) {
    lowList.addEventListener('click', (event) => {
      const btn = event.target.closest('button');
      if (!btn) return;
      const dialog = $('#lowDialog');
      if (btn.dataset.restockId) {
        dialog?.close();
        handlers.openRestock?.(Number(btn.dataset.restockId));
      } else if (btn.dataset.detailId) {
        dialog?.close();
        handlers.openDetail?.(Number(btn.dataset.detailId));
      }
    });
  }
  $('#closeLowBtn')?.addEventListener('click', () => $('#lowDialog')?.close());
}
