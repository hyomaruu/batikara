/* ===== View: activity (markup dipindah dari index.html) ===== */

const ACTIVITY_HTML = `<section id="view-activity" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Jejak audit</p><h1>Aktivitas</h1><p class="page-sub">Catatan aksi terakhir di sistem, terbaru di atas.</p></div>
          <div class="head-actions">
            <div class="field"><label class="sr-only" for="activityFilter">Filter jenis aktivitas</label><select id="activityFilter"><option value="">Semua aktivitas</option><option value="product">Produk</option><option value="stock">Stok</option><option value="user">Pengguna</option><option value="auth">Masuk / keluar</option><option value="profile">Profil</option></select></div>
            <button id="refreshActivityBtn" class="btn btn-outline" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>Muat ulang</button>
          </div>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr></thead><tbody id="activityBody"></tbody></table>
          </div>
        </div>
        <p class="footnote" id="activityCount">Audit trail tersimpan permanen di database SQLite (retensi otomatis: 50 entri terbaru, maks. 30 hari). Riwayat pergerakan stok juga permanen di database SQLite (<code>data.db</code>).</p>
      </section>`;

export function mountActivityView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-activity')) return;
  const next = mainEl.querySelector('#view-locations');
  if (next) next.insertAdjacentHTML('beforebegin', ACTIVITY_HTML);
  else mainEl.insertAdjacentHTML('beforeend', ACTIVITY_HTML);
}
