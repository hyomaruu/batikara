/* ===== View: customers (markup dipindah dari index.html) ===== */

const CUSTOMERS_HTML = `<section id="view-customers" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Penjualan</p><h1>Pelanggan &amp; Piutang</h1><p class="page-sub">Master pelanggan, piutang terbuka, dan retur/refund.</p></div>
          <div class="head-actions">
            <button id="addCustomerBtn" class="btn btn-outline admin-only" type="button">Tambah pelanggan</button>
            <button id="addReturnBtn" class="btn btn-primary admin-only" type="button">Catat retur</button>
          </div>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Nama</th><th>Telepon</th><th class="num">Batas kredit</th></tr></thead><tbody id="customerBody"></tbody></table>
          </div>
        </div>
        <h2 class="section-title">Piutang terbuka</h2>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Pesanan</th><th>Pelanggan</th><th class="num">Total</th><th class="num">Direfund</th><th class="num">Sisa</th><th class="num">Aksi</th></tr></thead><tbody id="receivableBody"></tbody></table>
          </div>
        </div>
        <h2 class="section-title">Riwayat retur</h2>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Pesanan</th><th>Alasan</th><th class="num">Refund</th><th>Stok</th></tr></thead><tbody id="returnBody"></tbody></table>
          </div>
        </div>
      </section>`;

export function mountCustomersView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-customers')) return;
  const next = mainEl.querySelector('#view-reports');
  if (next) next.insertAdjacentHTML('beforebegin', CUSTOMERS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', CUSTOMERS_HTML);
}
