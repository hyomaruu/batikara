/* ===== View: settings (markup dipindah dari index.html) ===== */

const SETTINGS_HTML = `<section id="view-settings" class="view hidden">
        <div class="page-head"><div><p class="eyebrow">Preferensi</p><h1>Pengaturan</h1><p class="page-sub">Profil akun, tampilan, dan preferensi lokal browser.</p></div></div>
        <div class="settings-grid">
          <article class="panel settings-panel workspace-panel">
            <div class="panel-head">
              <div><h2>Workspace</h2><p class="panel-sub">Ringkasan paket dan pemakaian kuota tenant aktif.</p></div>
              <div class="workspace-badges"><span id="workspacePlan" class="tag tag-outline">&mdash;</span><span id="workspaceStatus" class="tag">&mdash;</span></div>
            </div>
            <div class="workspace-identity"><strong id="workspaceName">&mdash;</strong><span id="workspaceSlug" class="mono">&mdash;</span></div>
            <div id="workspaceError" class="alert" role="alert"></div>
            <div id="workspaceQuota" class="quota-list"></div>
            <div class="form-grid workspace-accent">
              <div class="field">
                <label for="workspaceAccent">Warna aksen workspace</label>
                <select id="workspaceAccent" disabled>
                  <option value="sogan">Merah Sogan</option>
                  <option value="indigo">Biru Indigo</option>
                  <option value="pekalongan">Hijau Pekalongan</option>
                  <option value="keraton">Emas Keraton</option>
                </select>
              </div>
              <p id="workspaceAccentHint" class="field-hint">Hanya pengelola tenant default yang dapat mengubah aksen.</p>
            </div>
          </article>
          <article class="panel settings-panel">
            <div class="panel-head"><div><h2>Profil</h2><p class="panel-sub">Nama ini tampil di header dan catatan aktivitas.</p></div></div>
            <div class="setting-row"><span class="setting-k">Username</span><span id="setUsername" class="mono"></span></div>
            <div class="setting-row"><span class="setting-k">Peran</span><span id="setRole" class="tag"></span></div>
            <div class="setting-row"><span class="setting-k">Login terakhir</span><span id="lastLogin">&mdash;</span></div>
            <form id="profileForm" novalidate>
              <div class="field"><label for="setName">Nama tampil</label><input id="setName" autocomplete="name" required></div>
              <div id="setError" class="alert" role="alert"></div>
              <div class="settings-actions"><button id="saveProfileBtn" class="btn btn-primary" type="submit">Simpan nama</button></div>
            </form>
          </article>
          <article class="panel">
            <div class="panel-head"><div><h2>Ganti password</h2><p class="panel-sub">Verifikasi password lama; sesi lain Anda dicabut otomatis.</p></div></div>
            <form id="passwordForm" novalidate>
              <div class="field"><label for="pwOld">Password lama</label><input id="pwOld" type="password" autocomplete="current-password" required></div>
              <div class="field"><label for="pwNew">Password baru (min. 6 karakter)</label><input id="pwNew" type="password" autocomplete="new-password" required></div>
              <div class="field"><label for="pwConfirm">Ulangi password baru</label><input id="pwConfirm" type="password" autocomplete="new-password" required></div>
              <div id="pwError" class="alert" role="alert"></div>
              <div class="settings-actions"><button id="savePasswordBtn" class="btn btn-primary" type="submit">Ganti password</button></div>
            </form>
          </article>
          <article class="panel">
            <div class="panel-head"><div><h2>Tenant (cabang)</h2><p class="panel-sub">Pilih tenant aktif untuk seluruh aplikasi (header X-Tenant-Id). Berlaku setelah muat ulang data.</p></div></div>
            <div class="setting-row"><span class="setting-k">Tenant aktif</span><span id="tenantCurrent" class="mono">default</span></div>
            <div class="form-grid">
              <div class="field"><label for="tenantSelect">Pilih tenant</label><select id="tenantSelect"></select></div>
              <div class="settings-actions"><button id="tenantApplyBtn" class="btn btn-outline" type="button">Terapkan</button></div>
            </div>
            <form id="tenantForm" class="admin-only" novalidate>
              <div class="field"><label for="tenantSlug">Slug tenant baru</label><input id="tenantSlug" maxlength="40" placeholder="mis. cabangsolo"></div>
              <div class="form-grid">
                <div class="field"><label for="tenantAdminUser">Username admin</label><input id="tenantAdminUser" maxlength="60"></div>
                <div class="field"><label for="tenantAdminName">Nama admin</label><input id="tenantAdminName" maxlength="120"></div>
              </div>
              <div class="field"><label for="tenantAdminPass">Password admin (min. 6)</label><input id="tenantAdminPass" type="password" autocomplete="new-password"></div>
              <div id="tenantError" class="alert" role="alert"></div>
              <div class="settings-actions"><button id="createTenantBtn" class="btn btn-primary" type="submit">Buat tenant</button></div>
            </form>
            <div id="tenantAdminPanel" class="tenant-admin hidden">
              <h3 class="tenant-admin-title">Manajemen tenant</h3>
              <div id="tenantAdminError" class="alert" role="alert"></div>
              <div class="table-scroll tenant-admin-table">
                <table>
                  <thead><tr><th>Tenant</th><th>Paket</th><th>Status</th><th class="num">Aksi</th></tr></thead>
                  <tbody id="tenantAdminBody"></tbody>
                </table>
              </div>
            </div>
          </article>
          <article class="panel">
            <div class="panel-head"><div><h2>Tampilan</h2><p class="panel-sub">Tema mengikuti preferensi sistem atau pilihan manual.</p></div></div>
            <div id="themeOptions" class="theme-options" role="group" aria-label="Pilihan tema">
              <button type="button" class="theme-option" data-theme-choice="light"><span class="theme-preview theme-light" aria-hidden="true"></span><strong>Terang</strong><small>Kanvas kertas hangat</small></button>
              <button type="button" class="theme-option" data-theme-choice="dark"><span class="theme-preview theme-dark" aria-hidden="true"></span><strong>Gelap</strong><small>Permukaan arang lembut</small></button>
              <button type="button" class="theme-option" data-theme-choice="system"><span class="theme-preview theme-system" aria-hidden="true"></span><strong>Sistem</strong><small>Ikuti perangkat</small></button>
            </div>
            <div class="panel-head" style="margin-top:18px"><div><h2>Aksen warna</h2><p class="panel-sub">Preset aksen tersimpan per tenant di browser ini.</p></div></div>
            <div id="accentOptions" class="accent-cards" role="group" aria-label="Preset aksen warna">
              <button type="button" class="accent-card" data-accent-choice="sogan" aria-pressed="false"><span class="swatch-row" aria-hidden="true"><span class="accent-chip accent-chip--solid" style="background:#a6192e"></span><span class="accent-chip accent-chip--soft" style="background:#f4e0df"></span></span><strong>Merah Sogan</strong><small>Klasik Solo</small><span class="check" aria-hidden="true">&#10003;</span></button>
              <button type="button" class="accent-card" data-accent-choice="indigo" aria-pressed="false"><span class="swatch-row" aria-hidden="true"><span class="accent-chip accent-chip--solid" style="background:#2c4263"></span><span class="accent-chip accent-chip--soft" style="background:#e4e9f1"></span></span><strong>Biru Indigo</strong><small>Tenang, formal</small><span class="check" aria-hidden="true">&#10003;</span></button>
              <button type="button" class="accent-card" data-accent-choice="pekalongan" aria-pressed="false"><span class="swatch-row" aria-hidden="true"><span class="accent-chip accent-chip--solid" style="background:#1f6b4a"></span><span class="accent-chip accent-chip--soft" style="background:#e2efe5"></span></span><strong>Hijau Pekalongan</strong><small>Segar, alami</small><span class="check" aria-hidden="true">&#10003;</span></button>
              <button type="button" class="accent-card" data-accent-choice="keraton" aria-pressed="false"><span class="swatch-row" aria-hidden="true"><span class="accent-chip accent-chip--solid" style="background:#9a6b1c"></span><span class="accent-chip accent-chip--soft" style="background:#f6ecd7"></span></span><strong>Emas Keraton</strong><small>Hangat, mewah</small><span class="check" aria-hidden="true">&#10003;</span></button>
            </div>
          </article>
          <article class="panel">
            <div class="panel-head"><div><h2>Preferensi lokal</h2><p class="panel-sub">Tersimpan di browser ini, bukan di database server.</p></div></div>
            <p class="panel-sub">Reset ukuran halaman, urutan, mode tampilan, dan filter produk ke bawaan.</p>
            <div class="settings-actions"><button id="resetPrefsBtn" class="btn btn-outline" type="button">Reset preferensi</button></div>
          </article>
          <article class="panel">
            <div class="panel-head"><div><h2>Sumber data</h2><p class="panel-sub">Semua perubahan produk dan stok tersimpan ke file JSON lokal.</p></div></div>
            <div class="setting-row"><span class="setting-k">Penyimpanan</span><span class="mono">data.db (SQLite)</span></div>
            <div class="setting-row"><span class="setting-k">Riwayat stok</span><span>Persisten</span></div>
            <div class="setting-row"><span class="setting-k">Audit aktivitas</span><span>Memori server</span></div>
            <div class="settings-actions admin-only"><button id="backupBtn" class="btn btn-outline" type="button">Unduh backup JSON</button><button id="restoreBtn" class="btn btn-outline" type="button">Pulihkan dari backup JSON</button><input id="restoreFile" type="file" accept=".json,application/json" hidden></div>
            <p class="field-hint admin-only">Database memakai SQLite lokal (<span class="mono">data.db</span>); <span class="mono">data.json</span> lama diimpor otomatis sekali saat pertama kali. Salinan JSON lengkap (pengguna, produk, pesanan, riwayat stok) untuk arsip manual. Pemulihan menimpa seluruh data saat ini; salinan keamanan <span class="mono">data.json.pre-restore.bak</span> dibuat otomatis sebelum ditimpa.</p>
          </article>
        </div>
      </section>`;

export function mountSettingsView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-settings')) return;
  const next = null;
  if (next) next.insertAdjacentHTML('beforebegin', SETTINGS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', SETTINGS_HTML);
}
