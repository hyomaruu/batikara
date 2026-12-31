/* ===== View: Laporan Laba-Rugi (markup dipindah dari index.html) ===== */

const REPORTS_HTML = `
      <section id="view-reports" class="view hidden">
        <div class="page-head">
          <div><p class="eyebrow">Keuangan</p><h1>Laporan Laba-Rugi</h1><p class="page-sub">Atas pesanan lunas dalam periode; HPP dari snapshot harga pokok per item.</p></div>
          <div class="head-actions">
            <div class="field"><label for="plFrom">Dari</label><input id="plFrom" type="date"></div>
            <div class="field"><label for="plTo">Sampai</label><input id="plTo" type="date"></div>
            <button id="refreshPLBtn" class="btn btn-outline" type="button">Muat ulang</button>
          </div>
        </div>
        <p class="footnote" id="plSummary"></p>
        <div class="table-card">
          <div class="table-scroll">
            <table><thead><tr><th>Komponen</th><th class="num">Nilai</th></tr></thead><tbody id="plBody"></tbody></table>
          </div>
        </div>
      </section>`;

export function mountReportsView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-reports')) return;
  const settings = mainEl.querySelector('#view-settings');
  if (settings) settings.insertAdjacentHTML('beforebegin', REPORTS_HTML);
  else mainEl.insertAdjacentHTML('beforeend', REPORTS_HTML);
}
