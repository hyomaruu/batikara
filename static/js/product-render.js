/* ===== Product list templates: table rows, cards, empty states ===== */
import {
  escapeHTML, formatIDR, formatIDRShort, formatNumber, formatDate, formatPercent,
  statusOf, statusBadgeHTML, productValue, marginPercent, swatchHTML, icon
} from './util.js';

export function filterCounts(base) {
  const counts = { all: base.length, ok: 0, low: 0, out: 0 };
  for (const p of base) counts[statusOf(p).key] += 1;
  return counts;
}

export function emptyProductsHTML(admin, hasAnyProducts) {
  if (!hasAnyProducts) {
    return `<div class="empty-state">
      <div class="empty-ico">${icon('box', 22)}</div>
      <strong>Belum ada produk</strong>
      <p>Mulai bangun katalog dengan menambahkan produk batik pertama, atau impor daftar produk dari file CSV.</p>
      ${admin ? '<button type="button" class="btn btn-primary btn-sm" data-empty-add>Tambah produk</button>' : ''}
    </div>`;
  }
  return `<div class="empty-state">
    <div class="empty-ico">${icon('search', 22)}</div>
    <strong>Tidak ada produk yang cocok</strong>
    <p>Coba ubah kata kunci, kategori, motif, atau filter status untuk melihat produk lain.</p>
    <button type="button" class="btn btn-outline btn-sm" data-empty-reset>Reset filter</button>
  </div>`;
}

export function productRowHTML(p, admin, selected) {
  const s = statusOf(p);
  const price = Number(p.price) || 0;
  const cost = Number(p.cost) || 0;
  const stock = Number(p.stock) || 0;
  const min = Number(p.min_stock) || 0;
  const mp = marginPercent(p);
  const name = escapeHTML(p.name);
  const extra = [p.material, p.origin].filter(Boolean).map(escapeHTML).join(' · ');
  const priceSub = cost > 0 ? `margin ${formatPercent(mp)}` : 'HPP belum diisi';
  const actions = admin
    ? `<td class="num admin-only"><div class="row-actions">
        <button type="button" class="icon-btn" data-action="detail" data-id="${p.id}" title="Lihat detail" aria-label="Lihat detail ${name}">${icon('eye', 16)}</button>
        <button type="button" class="icon-btn" data-action="edit" data-id="${p.id}" title="Ubah produk" aria-label="Ubah ${name}">${icon('edit', 16)}</button>
        <button type="button" class="icon-btn" data-action="restock" data-id="${p.id}" title="Sesuaikan stok" aria-label="Sesuaikan stok ${name}">${icon('sliders', 16)}</button>
        <button type="button" class="icon-btn" data-action="delete" data-id="${p.id}" title="Hapus produk" aria-label="Hapus ${name}">${icon('trash', 16)}</button>
      </div></td>`
    : '';

  return `<tr data-row-id="${p.id}" class="${selected ? 'is-selected' : ''}">
    ${admin ? `<td class="check-col admin-only"><input type="checkbox" data-select-id="${p.id}" ${selected ? 'checked' : ''} aria-label="Pilih ${name}"></td>` : ''}
    <td><div class="prod-cell">${swatchHTML(p)}<div class="prod-main">
      <button type="button" class="prod-name-btn" data-action="detail" data-id="${p.id}" title="${name}">${name}</button>
      <div class="prod-meta"><span class="sku-chip">${escapeHTML(p.sku || '—')}</span>${extra ? `<span>${extra}</span>` : ''}</div>
    </div></div></td>
    <td><span class="tag">${escapeHTML(p.category || '—')}</span></td>
    <td>${escapeHTML(p.motif || '—')}</td>
    <td class="num"><div class="price-main">${formatIDR(price)}</div><div class="cell-sub">${priceSub}</div></td>
    <td class="num"><div class="stock-cell">${statusBadgeHTML(p)}<span class="cell-sub">${formatNumber(stock)} unit · min ${formatNumber(min)}</span></div></td>
    <td class="num"><div class="price-main">${formatIDR(productValue(p))}</div></td>
    <td><span class="sub-line">${formatDate(p.updated_at)}</span></td>
    ${actions}
  </tr>`;
}

export function productCardHTML(p, admin, selected) {
  const price = Number(p.price) || 0;
  const stock = Number(p.stock) || 0;
  const min = Number(p.min_stock) || 0;
  const value = productValue(p);
  const name = escapeHTML(p.name);
  const checkbox = admin
    ? `<input type="checkbox" data-select-id="${p.id}" ${selected ? 'checked' : ''} aria-label="Pilih ${name}">`
    : '';
  const actions = admin
    ? `<div class="row-actions">
        <button type="button" class="icon-btn" data-action="restock" data-id="${p.id}" title="Sesuaikan stok" aria-label="Sesuaikan stok ${name}">${icon('sliders', 16)}</button>
        <button type="button" class="icon-btn" data-action="edit" data-id="${p.id}" title="Ubah produk" aria-label="Ubah ${name}">${icon('edit', 16)}</button>
        <button type="button" class="icon-btn" data-action="delete" data-id="${p.id}" title="Hapus produk" aria-label="Hapus ${name}">${icon('trash', 16)}</button>
      </div>`
    : `<span class="p-card-meta">${escapeHTML(p.motif || 'Tanpa motif')}</span>`;

  return `<article class="p-card ${selected ? 'is-selected' : ''}" data-card-id="${p.id}">
    <div class="p-card-top">
      <div class="p-card-head">
        ${swatchHTML(p, 'lg')}
        <div class="p-card-title">
          <button type="button" data-action="detail" data-id="${p.id}" title="${name}">${name}</button>
          <div class="p-card-meta">${escapeHTML(p.sku || '—')} · ${escapeHTML(p.category || '—')}</div>
        </div>
      </div>
      ${checkbox}
    </div>
    <div class="p-card-stats">
      <div><span>Harga</span><strong title="${formatIDR(price)}">${formatIDR(price)}</strong></div>
      <div><span>Stok</span><strong title="${formatNumber(stock)} / min ${formatNumber(min)}">${formatNumber(stock)} / min ${formatNumber(min)}</strong></div>
      <div><span>Nilai</span><strong title="${formatIDR(value)}">${formatIDRShort(value)}</strong></div>
    </div>
    <div class="p-card-actions">
      ${statusBadgeHTML(p)}
      ${actions}
    </div>
  </article>`;
}
