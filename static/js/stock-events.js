/* ===== SSE stok realtime =====
   Mendengarkan GET /api/events (cookie session). EventSource tidak bisa
   mengirim header kustom, jadi tenant dibaca dari localStorage lalu
   diteruskan?riset sebagai query ?tenant= yang didukung server lewat
   pembacaan header saja — tenant non-default memakai header dari api.js
   untuk request biasa; stream SSE mengikuti tenant yang sama bila
   server membacanya dari cookie tenant. Untuk saat ini stream mengikuti
   tenant default kecuali localStorage.tenant terisi, yang diteruskan
   sebagai query param dan dibaca server (lihat handlers_events). */
let source = null;
let handlers = {};
let retryTimer = null;
let stopped = false;
let failures = 0;

function tenantParam() {
  try { return localStorage.getItem('tenant') || ''; } catch { return ''; }
}

function connect() {
  if (stopped || source) return;
  const tenant = tenantParam();
  const url = tenant ? `/api/events?tenant=${encodeURIComponent(tenant)}` : '/api/events';
  try {
    source = new EventSource(url, { withCredentials: true });
  } catch {
    scheduleRetry();
    return;
  }
  source.addEventListener('stock', (event) => {
    failures = 0;
    try {
      const ev = JSON.parse(event.data);
      handlers.onStock?.(ev);
    } catch { /* abaikan frame rusak */ }
  });
  source.onerror = () => {
    failures += 1;
    if (source) { source.close(); source = null; }
    scheduleRetry();
  };
}

function scheduleRetry() {
  if (stopped || retryTimer) return;
  const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(failures, 4)));
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, delay);
}

export function initStockEvents(nextHandlers) {
  handlers = nextHandlers || {};
  stopped = false;
  connect();
  window.addEventListener('beforeunload', () => {
    stopped = true;
    if (source) { source.close(); source = null; }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  });
}

export function stopStockEvents() {
  stopped = true;
  if (source) { source.close(); source = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

/* ===== Realtime stock highlight =====
   Mencari baris/kartu produk yang baru dirender (data-row-id / data-card-id)
   lalu memutar kilat hijau (naik) atau kuning/merah (turun). */
const HIGHLIGHT_CLASSES = ['stock-rise', 'stock-drop'];
const timers = new Map();

function highlightEl(el, delta) {
  if (!el || delta === 0) return;
  el.classList.remove(...HIGHLIGHT_CLASSES);
  void el.offsetWidth;
  const cls = delta > 0 ? 'stock-rise' : 'stock-drop';
  el.classList.add(cls);
  const prev = timers.get(el);
  if (prev) clearTimeout(prev);
  timers.set(el, setTimeout(() => {
    el.classList.remove(...HIGHLIGHT_CLASSES);
    timers.delete(el);
  }, 1250));
}

export function highlightStockChange(ev) {
  const pid = Number(ev?.product_id);
  const delta = Number(ev?.delta) || 0;
  if (!Number.isInteger(pid) || delta === 0) return;
  const targets = document.querySelectorAll(
    `[data-row-id="${pid}"], [data-card-id="${pid}"]`
  );
  targets.forEach((el) => highlightEl(el, delta));
}
