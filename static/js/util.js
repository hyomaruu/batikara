/* ===== Pure utilities: escaping, numbers, dates, CSV, labels ===== */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC[ch]);
}

export function icon(name, size = 16) {
  const path = ICONS[name] || ICONS.box;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export const ICONS = {
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5"/><path d="M4 5h16"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>',
  settings: '<path d="M4 8h10M18 8h2M4 16h4M12 16h8"/><circle cx="16" cy="8" r="2.2"/><circle cx="10" cy="16" r="2.2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.5 15.3c2 .8 3.5 2.3 3.5 4.7"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c0-3.5 3-5.5 7.5-5.5s7.5 2 7.5 5.5"/>',
  activity: '<path d="M3 12h4l2.5-6 5 12L17 12h4"/>',
  chart: '<path d="M4 19V5M4 19h16"/><path d="M8 16v-5M12 16V8M16 16v-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 9v4M12 17h.01"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V4a1 1 0 0 1 1-1h9l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5c0-3-4-5-9-5z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  refresh: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>'
};

/* ---------- Numbers ---------- */
const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

export function toInt(value, fallback = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : fallback;
  const cleaned = String(value ?? '').replace(/[^\d-]/g, '');
  if (cleaned === '' || cleaned === '-') return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function parseLooseInt(value, fallback = 0) {
  const raw = String(value ?? '').trim();
  if (raw === '') return fallback;
  const negative = raw.startsWith('-');
  const digits = raw.replace(/[^\d]/g, '');
  if (digits === '') return fallback;
  const n = Number(digits);
  if (!Number.isFinite(n)) return fallback;
  return negative ? -n : n;
}

export function formatNumber(value) {
  return num.format(Number(value) || 0);
}

export function formatIDR(value) {
  const n = Math.round(Number(value) || 0);
  return `${n < 0 ? '−' : ''}Rp ${idr.format(Math.abs(n))}`;
}

export function formatIDRShort(value) {
  const n = Math.abs(Number(value) || 0);
  const sign = (Number(value) || 0) < 0 ? '−' : '';
  if (n >= 1e9) return `${sign}Rp ${num.format(n / 1e9)} M`;
  if (n >= 1e6) return `${sign}Rp ${num.format(n / 1e6)} jt`;
  if (n >= 1e3) return `${sign}Rp ${num.format(n / 1e3)} rb`;
  return `${sign}Rp ${idr.format(Math.round(n))}`;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/* ---------- Dates ---------- */
const dateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function validDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value) {
  const d = validDate(value);
  return d ? dateFmt.format(d) : '—';
}

export function formatDateTime(value) {
  const d = validDate(value);
  return d ? dateTimeFmt.format(d) : '—';
}

export function timeAgo(value) {
  const d = validDate(value);
  if (!d) return '—';
  const diff = Date.now() - d.getTime();
  if (diff < 0) return formatDate(d);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'baru saja';
  if (min < 60) return `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} hr lalu`;
  return formatDate(d);
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/* ---------- Products ---------- */
export function statusOf(product) {
  const stock = Number(product?.stock) || 0;
  const min = Number(product?.min_stock) || 0;
  if (stock <= 0) return { key: 'out', label: 'Habis' };
  if (stock <= min) return { key: 'low', label: 'Menipis' };
  return { key: 'ok', label: 'Tersedia' };
}

export function statusBadgeHTML(product) {
  const s = statusOf(product);
  return `<span class="status-badge status-${s.key}">${s.label}</span>`;
}

export function productValue(p) {
  return (Number(p?.price) || 0) * (Number(p?.stock) || 0);
}

export function marginPercent(p) {
  const price = Number(p?.price) || 0;
  const cost = Number(p?.cost) || 0;
  if (price <= 0) return null;
  return ((price - cost) / price) * 100;
}

export function formatPercent(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${num.format(Number(value.toFixed(digits)))}%`;
}

/* ---------- Catalog labels ---------- */
export function motifClass(motif) {
  const m = String(motif || '').toLowerCase();
  if (m.includes('kawung')) return 'motif-kawung';
  if (m.includes('parang')) return 'motif-parang';
  if (m.includes('mega')) return 'motif-mega-mendung';
  if (m.includes('truntum')) return 'motif-truntum';
  if (m.includes('sekar') || m.includes('jagad')) return 'motif-sekar-jagad';
  if (m.includes('watu') || m.includes('pecah')) return 'motif-watu-pecah';
  if (m.includes('ceplok')) return 'motif-ceplok';
  return 'motif-lainnya';
}

export function swatchHTML(product, extra = '') {
  return `<span class="swatch ${extra} ${motifClass(product?.motif)}" aria-hidden="true"></span>`;
}

export function movementTypeLabel(type) {
  switch (type) {
    case 'initial': return 'Stok awal';
    case 'in': return 'Stok masuk';
    case 'out': return 'Stok keluar';
    case 'adjust': return 'Koreksi stok';
    case 'order': return 'Keluar (pesanan)';
    case 'order-cancel': return 'Kembali (batal pesanan)';
    default: return 'Mutasi stok';
  }
}

export function movementClass(type) {
  return ['initial', 'in', 'out', 'adjust'].includes(type) ? type : 'adjust';
}

export function signedDelta(delta) {
  const n = Number(delta) || 0;
  if (n > 0) return `+${num.format(n)}`;
  if (n < 0) return `−${num.format(Math.abs(n))}`;
  return '0';
}

export function activityInfo(action) {
  const map = {
    'login': { group: 'auth', label: 'Masuk', tag: 'tag tag-outline' },
    'login.failed': { group: 'auth', label: 'Login gagal', tag: 'tag tag-outline' },
    'login.locked': { group: 'auth', label: 'Login terkunci', tag: 'tag tag-outline' },
    'role.create': { group: 'user', label: 'Tambah peran', tag: 'tag tag-user' },
    'role.update': { group: 'user', label: 'Ubah izin peran', tag: 'tag tag-user' },
    'role.delete': { group: 'user', label: 'Hapus peran', tag: 'tag tag-user' },
    'activity.purge': { group: 'other', label: 'Bersihkan audit', tag: 'tag tag-outline' },
    'logout': { group: 'auth', label: 'Keluar', tag: 'tag tag-outline' },
    'product.create': { group: 'product', label: 'Tambah produk', tag: 'tag tag-admin' },
    'product.update': { group: 'product', label: 'Ubah produk', tag: 'tag tag-admin' },
    'product.delete': { group: 'product', label: 'Hapus produk', tag: 'tag tag-admin' },
    'order.create': { group: 'order', label: 'Buat pesanan', tag: 'tag tag-admin' },
    'order.pay': { group: 'order', label: 'Lunas', tag: 'tag tag-admin' },
    'order.cancel': { group: 'order', label: 'Batal pesanan', tag: 'tag tag-admin' },
    'stock.adjust': { group: 'stock', label: 'Stok', tag: 'tag tag-admin' },
    'user.create': { group: 'user', label: 'Tambah pengguna', tag: 'tag tag-user' },
    'user.delete': { group: 'user', label: 'Hapus pengguna', tag: 'tag tag-user' },
    'profile.update': { group: 'profile', label: 'Profil', tag: 'tag tag-outline' },
    'backup.export': { group: 'other', label: 'Backup data', tag: 'tag tag-outline' },
    'backup.restore': { group: 'other', label: 'Pulihkan data', tag: 'tag tag-outline' }
  };
  return map[action] || { group: 'other', label: action || 'Aksi', tag: 'tag tag-outline' };
}

/* ---------- CSV ---------- */
export function csvEscape(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCSV(filename, header, rows) {
  const lines = [header, ...rows].map((cols) => cols.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + lines], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function parseCSV(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const tabs = (firstLine.match(/\t/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const delim = tabs > commas && tabs >= semis ? '\t' : (semis > commas ? ';' : ',');

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.some((v) => v.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) pushRow();
  return rows;
}

export function debounce(fn, wait = 150) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}
