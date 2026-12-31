/* ===== View: purchases (markup dipindah dari index.html) ===== */

const PURCHASES_HTML = `<section id="view-purchases" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Pengadaan</p><h1>Pembelian</h1><p class="page-sub">Supplier dan purchase order; penerimaan menambah stok lokasi tujuan.</p></div>
          <div class="head-actions">
            <button id="addSupplierBtn" class="btn btn-outline admin-only" type="button">Tambah supplier</button>
            <button id="addPoBtn" class="btn btn-primary admin-only" type="button">Buat PO</button>
          </div>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Nama</th><th>Kontak</th><th>Telepon</th></tr></thead><tbody id="supplierBody"></tbody></table>
          </div>
        </div>
        <h2 class="section-title">Purchase order</h2>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Kode</th><th>Supplier</th><th>Item</th><th class="num">Total</th><th>Status</th><th class="num">Aksi</th></tr></thead><tbody id="poBody"></tbody></table>
          </div>
        </div>
      </section>`;

export function mountPurchasesView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-purchases')) return;
  const next = mainEl.querySelector('#view-customers');
  if (next) next.insertAdjacentHTML('beforebegin', PURCHASES_HTML);
  else mainEl.insertAdjacentHTML('beforeend', PURCHASES_HTML);
}
