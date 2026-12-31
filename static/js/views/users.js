/* ===== View: users (markup dipindah dari index.html) ===== */

const USERS_HTML = `<section id="view-users" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Akses</p><h1>Pengguna</h1><p class="page-sub">Kelola akun dan peran yang dapat mengakses ruang kerja.</p></div>
          <div class="head-actions"><button id="addUserBtn" class="btn btn-primary" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Tambah pengguna</button></div>
        </div>
        <div class="mini-stats">
          <article class="mini-stat"><span>Total akun</span><strong id="userTotal">&ndash;</strong></article>
          <article class="mini-stat"><span>Admin</span><strong id="userAdmins">&ndash;</strong></article>
          <article class="mini-stat"><span>Pengguna</span><strong id="userUsers">&ndash;</strong></article>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Username</th><th>Nama</th><th>Peran</th><th class="num">Aksi</th></tr></thead><tbody id="userBody"></tbody></table>
          </div>
        </div>
        <p class="footnote">Akun tersimpan di database SQLite lokal (<code>data.db</code>) dengan password ter-hash bcrypt, sesi persisten (12 jam), dan proteksi CSRF + lockout login. Jangan gunakan pola ini di produksi.</p>
      </section>`;

export function mountUsersView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-users')) return;
  const next = mainEl.querySelector('#view-activity');
  if (next) next.insertAdjacentHTML('beforebegin', USERS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', USERS_HTML);
}
