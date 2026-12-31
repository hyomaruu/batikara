/* ===== View: orders (markup dipindah dari index.html) ===== */

const ORDERS_HTML = `<section id="view-orders" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Penjualan</p><h1>Pesanan</h1><p class="page-sub">Pesanan pelanggan: stok dipotong otomatis saat dibuat, dan kembali saat dibatalkan.</p></div>
          <div class="head-actions">
            <button id="exportOrdersBtn" class="btn btn-outline" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/></svg>Ekspor CSV</button>
            <button id="refreshOrdersBtn" class="btn btn-outline" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>Muat ulang</button>
            <button id="newOrderBtn" class="btn btn-primary" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Pesanan baru</button>
          </div>
        </div>
        <div class="mini-stats four">
          <article class="mini-stat"><span>Total pesanan</span><strong id="orderTotal">&ndash;</strong></article>
          <article class="mini-stat"><span>Menunggu bayar</span><strong id="orderPending">&ndash;</strong></article>
          <article class="mini-stat"><span>Lunas</span><strong id="orderPaid">&ndash;</strong></article>
          <article class="mini-stat"><span>Dibatalkan</span><strong id="orderCancelled">&ndash;</strong></article>
        </div>
        <div class="filter-card">
          <div class="toolbar">
            <div class="field grow"><label class="sr-only" for="orderSearch">Cari pesanan</label><div class="input-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="orderSearch" type="search" placeholder="Cari kode, pelanggan, atau produk&hellip;" autocomplete="off"></div></div>
            <div class="field"><label for="orderStatusFilter">Status</label><select id="orderStatusFilter"><option value="">Semua status</option><option value="pending">Menunggu bayar</option><option value="paid">Lunas</option><option value="cancelled">Dibatalkan</option></select></div>
            <div class="field"><label for="orderSort">Urutkan</label><select id="orderSort"><option value="newest">Terbaru</option><option value="oldest">Terlama</option><option value="total-desc">Total terbesar</option><option value="total-asc">Total terkecil</option><option value="customer">Pelanggan A&ndash;Z</option></select></div>
            <label class="check-inline"><input id="orderHideCancelled" type="checkbox"> Sembunyikan dibatalkan</label>
          </div>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Pelanggan</th><th>Item</th><th class="num">Total</th><th>Status</th><th>Tanggal</th><th class="num">Aksi</th></tr></thead><tbody id="orderBody"></tbody></table>
          </div>
        </div>
        <p class="footnote" id="orderCount"></p>
      </section>`;

export function mountOrdersView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-orders')) return;
  const next = mainEl.querySelector('#view-users');
  if (next) next.insertAdjacentHTML('beforebegin', ORDERS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', ORDERS_HTML);
}
