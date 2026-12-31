/* ===== View: overview (markup dipindah dari index.html) ===== */

const OVERVIEW_HTML = `<section id="view-overview" class="view">
        <div class="overview-head">
          <div>
            <p class="eyebrow" id="greetingEyebrow">Ringkasan katalog</p>
            <h1>Halo, <span id="heroName">Admin</span>.</h1>
            <p class="page-sub">Pantau nilai stok, margin potensial, dan produk yang perlu segera direstok.</p>
          </div>
          <div class="head-actions">
            <button id="quickExportBtn" class="btn btn-outline" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/></svg>Ekspor CSV</button>
            <button id="quickAddBtn" class="btn btn-primary admin-only" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Tambah produk</button>
          </div>
        </div>

        <div id="stockAlert" class="alert-banner hidden" role="status">
          <span class="alert-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 9v4M12 17h.01"/></svg></span>
          <div class="alert-copy"><strong id="stockAlertTitle"></strong><p id="stockAlertText"></p></div>
          <button id="viewLowBtn" class="btn btn-sm" type="button">Lihat daftar restok</button>
        </div>

        <div class="kpi-grid">
          <article class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">Total produk</span><span class="kpi-ico" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5"/></svg></span></div>
            <p class="kpi-value" id="kpiTotal">&ndash;</p><p class="kpi-sub" id="kpiTotalSub">Memuat&hellip;</p>
          </article>
          <article class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">Nilai stok</span><span class="kpi-ico" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg></span></div>
            <p class="kpi-value" id="kpiValue">&ndash;</p><p class="kpi-sub" id="kpiValueSub">Memuat&hellip;</p>
          </article>
          <article class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">Margin potensial</span><span class="kpi-ico" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg></span></div>
            <p class="kpi-value" id="kpiMargin">&ndash;</p><p class="kpi-sub" id="kpiMarginSub">Memuat&hellip;</p>
          </article>
          <article class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">Perlu restok</span><span class="kpi-ico" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 9v4M12 17h.01"/></svg></span></div>
            <p class="kpi-value" id="kpiRestock">&ndash;</p><p class="kpi-sub" id="kpiRestockSub">Memuat&hellip;</p>
          </article>
          <article class="kpi-card">
            <div class="kpi-top"><span class="kpi-label">Estimasi restok</span><span class="kpi-ico" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/></svg></span></div>
            <p class="kpi-value" id="kpiRestockCost">&ndash;</p><p class="kpi-sub" id="kpiRestockCostSub">Memuat&hellip;</p>
            <button class="text-btn kpi-link" id="openReorderBtn" type="button">Lihat rencana pembelian</button>
          </article>
        </div>

        <div class="overview-grid">
          <article class="panel panel-cat">
            <div class="panel-head"><div><h2>Nilai stok per kategori</h2><p class="panel-sub">Harga jual &times; stok tersedia saat ini.</p></div></div>
            <div id="catChart" class="bar-list"></div>
          </article>
          <article class="panel panel-health">
            <div class="panel-head"><div><h2>Kesehatan stok</h2><p class="panel-sub">Status berdasarkan stok minimum.</p></div></div>
            <div class="health-wrap"><div id="stockHealthChart" class="health-chart"></div><div id="stockHealthLegend" class="health-legend"></div></div>
          </article>
          <article class="panel panel-low">
            <div class="panel-head"><div><h2>Prioritas restok</h2><p class="panel-sub">Stok paling dekat dengan batas minimum.</p></div><button class="text-btn" type="button" data-goto-view="products">Lihat semua</button></div>
            <ul id="lowStockList" class="low-list"></ul>
          </article>
          <article class="panel panel-top">
            <div class="panel-head"><div><h2>Produk bernilai tertinggi</h2><p class="panel-sub">Kontribusi nilai stok terbesar.</p></div></div>
            <ol id="topProductsList" class="top-list"></ol>
          </article>
          <article class="panel panel-movements">
            <div class="panel-head"><div><h2>Pergerakan stok terbaru</h2><p class="panel-sub">Restok, penjualan, dan koreksi terakhir.</p></div></div>
            <ul id="recentMovements" class="movement-list"></ul>
          </article>
        </div>
      </section>`;

export function mountOverviewView(mainEl) {
  if (!mainEl || mainEl.querySelector('#view-overview')) return;
  const next = mainEl.querySelector('#view-products');
  if (next) next.insertAdjacentHTML('beforebegin', OVERVIEW_HTML);
  else mainEl.insertAdjacentHTML('beforeend', OVERVIEW_HTML);
}
