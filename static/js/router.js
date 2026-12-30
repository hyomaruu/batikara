/* ===== SPA hash router + deep link =====
   Format: #/overview | #/products?q=&status=&page= | #/orders | #/orders/{id}
   | #/users | #/activity | #/settings
   Router hanya membaca/menulis hash; navigasi tetap lewat navigate() di app.js
   agar guard role & pemuatan data tidak berubah. */
const VIEWS = ['overview', 'products', 'orders', 'users', 'activity', 'locations', 'purchases', 'customers', 'reports', 'settings'];

let onRoute = () => {};
let started = false;

export function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const view = VIEWS.includes(segments[0]) ? segments[0] : 'overview';
  const params = new URLSearchParams(queryPart || '');
  return { view, segments, params, raw };
}

export function routeFor(view, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== '' && v != null) qs.set(k, String(v));
  }
  const q = qs.toString();
  return `#/${view}${q ? `?${q}` : ''}`;
}

export function setRouteHash(view, params = {}) {
  const target = routeFor(view, params);
  if (location.hash === target) return;
  // replace agar tombol back tidak banjir entri saat mengetik filter.
  history.replaceState(null, '', target);
}

export function pushRouteHash(view, params = {}) {
  const target = routeFor(view, params);
  if (location.hash === target) return;
  location.hash = target;
}

export function initRouter(handler) {
  if (started) return;
  started = true;
  onRoute = handler || onRoute;
  window.addEventListener('hashchange', () => runTransition(() => onRoute(parseHash())));
}

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

let transitionSeq = 0;
export function runTransition(update) {
  if (typeof update !== 'function') return;
  const seq = ++transitionSeq;
  if (typeof document.startViewTransition === 'function' && !prefersReducedMotion()) {
    try {
      const transition = document.startViewTransition(() => { if (seq === transitionSeq) update(); });
      transition.finished?.catch?.(() => {});
      transition.ready?.catch?.(() => {});
      return;
    } catch { /* turun ke fallback */ }
  }
  update();
}

export function currentRoute() {
  return parseHash();
}
