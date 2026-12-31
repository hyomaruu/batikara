/* ===== View: locations (markup dipindah dari index.html) ===== */

const LOCATIONS_HTML = `<section id="view-locations" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Inventaris</p><h1>Lokasi &amp; Transfer</h1><p class="page-sub">Gudang dan toko beserta stok per lokasi; pindahkan stok antar lokasi.</p></div>
          <div class="head-actions">
            <button id="addLocationBtn" class="btn btn-outline admin-only" type="button">Tambah lokasi</button>
            <button id="addTransferBtn" class="btn btn-primary admin-only" type="button">Transfer stok</button>
          </div>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Nama</th><th>Jenis</th><th>Alamat</th><th class="num">Stok produk</th></tr></thead><tbody id="locationBody"></tbody></table>
          </div>
        </div>
        <h2 class="section-title">Riwayat transfer</h2>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Rute</th><th>Item</th><th>Tanggal</th><th>Status</th></tr></thead><tbody id="transferBody"></tbody></table>
          </div>
        </div>
        <p class="footnote">Stok produk adalah total semua lokasi. Transfer dicatat sebagai mutasi keluar di asal dan masuk di tujuan.</p>
      </section>`;

export function mountLocationsView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-locations')) return;
  const next = mainEl.querySelector('#view-purchases');
  if (next) next.insertAdjacentHTML('beforebegin', LOCATIONS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', LOCATIONS_HTML);
}
