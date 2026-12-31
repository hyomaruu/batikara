/* ===== View: products (markup dipindah dari index.html) ===== */

const PRODUCTS_HTML = `<section id="view-products" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Inventaris</p><h1>Produk</h1><p class="page-sub" id="productPageSub">Kelola katalog, harga, stok, dan pemasok produk batik.</p></div>
          <div class="head-actions">
            <button id="importBtn" class="btn btn-outline admin-only" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V9M7 14l5-5 5 5"/><path d="M4 5h16"/></svg>Impor</button>
            <button id="exportBtn" class="btn btn-outline" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/></svg>Ekspor</button>
            <button id="addProductBtn" class="btn btn-primary admin-only" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Tambah produk</button>
          </div>
        </div>

        <div class="filter-card">
          <div class="status-tabs" role="group" aria-label="Filter status stok">
            <button class="status-tab active" type="button" data-status="" aria-pressed="true">Semua <span class="tab-count" id="count-all">0</span></button>
            <button class="status-tab" type="button" data-status="ok" aria-pressed="false"><span class="status-dot status-ok"></span>Tersedia <span class="tab-count" id="count-ok">0</span></button>
            <button class="status-tab" type="button" data-status="low" aria-pressed="false"><span class="status-dot status-low"></span>Menipis <span class="tab-count" id="count-low">0</span></button>
            <button class="status-tab" type="button" data-status="out" aria-pressed="false"><span class="status-dot status-out"></span>Habis <span class="tab-count" id="count-out">0</span></button>
          </div>
          <div class="toolbar">
            <div class="field grow"><label class="sr-only" for="filterSearch">Cari produk</label><div class="input-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="filterSearch" type="search" placeholder="Cari nama, SKU, motif, atau supplier&hellip;" autocomplete="off"></div></div>
            <div class="field"><label for="filterCat">Kategori</label><select id="filterCat"><option value="">Semua kategori</option></select></div>
            <div class="field"><label for="filterMotif">Motif</label><select id="filterMotif"><option value="">Semua motif</option></select></div>
            <div class="field price-field"><label for="filterPriceMin">Harga min</label><input id="filterPriceMin" type="number" min="0" step="1000" inputmode="numeric" placeholder="0" autocomplete="off"></div>
            <div class="field price-field"><label for="filterPriceMax">Harga maks</label><input id="filterPriceMax" type="number" min="0" step="1000" inputmode="numeric" placeholder="Tak terbatas" autocomplete="off"></div>
            <div class="toolbar-end">
              <div class="seg-control" role="group" aria-label="Mode tampilan">
                <button id="viewTableBtn" class="seg-btn active" type="button" aria-pressed="true" title="Tampilan tabel" aria-label="Tampilan tabel"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Tabel</span></button>
                <button id="viewGridBtn" class="seg-btn" type="button" aria-pressed="false" title="Tampilan kartu" aria-label="Tampilan kartu"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><span>Kartu</span></button>
              </div>
              <button id="printBtn" class="icon-btn" type="button" aria-label="Cetak daftar produk" title="Cetak"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="6" y="14" width="12" height="7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg></button>
            </div>
          </div>
        </div>

        <div id="bulkBar" class="bulk-bar hidden admin-only" role="region" aria-label="Aksi massal">
          <span id="bulkCount" class="bulk-count"></span>
          <div class="bulk-actions">
            <button id="bulkPriceBtn" class="btn btn-sm" type="button">Ubah harga</button>
            <button id="bulkCategoryBtn" class="btn btn-sm" type="button">Ubah kategori</button>
            <button id="bulkExportBtn" class="btn btn-sm" type="button">Ekspor</button>
            <button id="bulkDeleteBtn" class="btn btn-sm btn-danger-ghost" type="button">Hapus</button>
            <button id="bulkClearBtn" class="text-btn" type="button">Batalkan</button>
          </div>
        </div>

        <div id="productTableCard" class="table-card">
          <div class="table-scroll">
            <table>
              <thead><tr>
                <th class="admin-only check-col"><input type="checkbox" id="checkAll" aria-label="Pilih semua produk di halaman ini"></th>
                <th data-sort-key="name" aria-sort="none"><button type="button" class="sort-btn" data-sort="name">Produk <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="category" aria-sort="none"><button type="button" class="sort-btn" data-sort="category">Kategori <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="motif" aria-sort="none"><button type="button" class="sort-btn" data-sort="motif">Motif <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="price" aria-sort="none" class="num"><button type="button" class="sort-btn" data-sort="price">Harga <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="stock" aria-sort="none" class="num"><button type="button" class="sort-btn" data-sort="stock">Stok <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="value" aria-sort="none" class="num"><button type="button" class="sort-btn" data-sort="value">Nilai <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th data-sort-key="updated_at" aria-sort="none"><button type="button" class="sort-btn" data-sort="updated_at">Diperbarui <span class="sort-arrow" aria-hidden="true"></span></button></th>
                <th class="num admin-only">Aksi</th>
              </tr></thead>
              <tbody id="productBody"></tbody>
            </table>
          </div>
        </div>

        <div id="productGrid" class="product-grid hidden"></div>

        <div class="table-foot">
          <p id="rowCount" class="count" aria-live="polite"></p>
          <div class="pagination">
            <span id="pageInfo" class="page-info" aria-live="polite"></span>
            <label for="pageSize" class="page-size-label">Per halaman</label>
            <select id="pageSize"><option value="5">5</option><option value="10" selected>10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select>
            <div class="page-btns">
              <button id="pagePrev" class="icon-btn" type="button" aria-label="Halaman sebelumnya"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>
              <button id="pageNext" class="icon-btn" type="button" aria-label="Halaman berikutnya"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>
            </div>
          </div>
        </div>
      </section>`;

export function mountProductsView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-products')) return;
  const next = mainEl.querySelector('#view-orders');
  if (next) next.insertAdjacentHTML('beforebegin', PRODUCTS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', PRODUCTS_HTML);
}
