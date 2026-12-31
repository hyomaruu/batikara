// Port fungsi format dari static/js/util.js (id-ID, tanpa dependensi eksternal).
const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

export function formatNumber(value: unknown): string {
  return num.format(Number(value) || 0);
}

export function formatIDR(value: unknown): string {
  const n = Math.round(Number(value) || 0);
  return `${n < 0 ? '−' : ''}Rp ${idr.format(Math.abs(n))}`;
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function validDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: unknown): string {
  const d = validDate(value);
  return d ? dateFmt.format(d) : '—';
}

export function formatDateTime(value: unknown): string {
  const d = validDate(value);
  return d ? dateTimeFmt.format(d) : '—';
}

export function initials(name: unknown): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export type ProductStatus = { key: 'ok' | 'low' | 'out'; label: string };

export function statusOf(product: { stock?: number; min_stock?: number } | null | undefined): ProductStatus {
  const stock = Number(product?.stock) || 0;
  const min = Number(product?.min_stock) || 0;
  if (stock <= 0) return { key: 'out', label: 'Habis' };
  if (stock <= min) return { key: 'low', label: 'Menipis' };
  return { key: 'ok', label: 'Tersedia' };
}

export function productValue(p: { price?: number; stock?: number } | null | undefined): number {
  return (Number(p?.price) || 0) * (Number(p?.stock) || 0);
}

export function marginPercent(p: { price?: number; cost?: number } | null | undefined): number | null {
  const price = Number(p?.price) || 0;
  const cost = Number(p?.cost) || 0;
  if (price <= 0) return null;
  return ((price - cost) / price) * 100;
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${num.format(Number(value.toFixed(digits)))}%`;
}

export function motifClass(motif: unknown): string {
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

export function timeAgo(value: unknown): string {
  if (!value) return '—';
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return '—';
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

export function movementTypeLabel(type: string): string {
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

export function movementClass(type: string): string {
  return ['initial', 'in', 'out', 'adjust'].includes(type) ? type : 'adjust';
}

export function signedDelta(delta: unknown): string {
  const n = Number(delta) || 0;
  if (n > 0) return `+${num.format(n)}`;
  if (n < 0) return `−${num.format(Math.abs(n))}`;
  return '0';
}

export type ActivityInfo = { group: string; label: string; cls: string };

export function activityInfo(action: string): ActivityInfo {
  const map: Record<string, ActivityInfo> = {
    'login': { group: 'auth', label: 'Masuk', cls: 'tag-outline' },
    'login.failed': { group: 'auth', label: 'Login gagal', cls: 'tag-outline' },
    'login.locked': { group: 'auth', label: 'Login terkunci', cls: 'tag-outline' },
    'role.create': { group: 'user', label: 'Tambah peran', cls: 'tag-user' },
    'role.update': { group: 'user', label: 'Ubah izin peran', cls: 'tag-user' },
    'role.delete': { group: 'user', label: 'Hapus peran', cls: 'tag-user' },
    'activity.purge': { group: 'other', label: 'Bersihkan audit', cls: 'tag-outline' },
    'logout': { group: 'auth', label: 'Keluar', cls: 'tag-outline' },
    'product.create': { group: 'product', label: 'Tambah produk', cls: 'tag-admin' },
    'product.update': { group: 'product', label: 'Ubah produk', cls: 'tag-admin' },
    'product.delete': { group: 'product', label: 'Hapus produk', cls: 'tag-admin' },
    'order.create': { group: 'order', label: 'Buat pesanan', cls: 'tag-admin' },
    'order.pay': { group: 'order', label: 'Lunas', cls: 'tag-admin' },
    'order.cancel': { group: 'order', label: 'Batal pesanan', cls: 'tag-admin' },
    'stock.adjust': { group: 'stock', label: 'Stok', cls: 'tag-admin' },
    'user.create': { group: 'user', label: 'Tambah pengguna', cls: 'tag-user' },
    'user.delete': { group: 'user', label: 'Hapus pengguna', cls: 'tag-user' },
    'profile.update': { group: 'profile', label: 'Profil', cls: 'tag-outline' },
    'backup.export': { group: 'other', label: 'Backup data', cls: 'tag-outline' },
    'backup.restore': { group: 'other', label: 'Pulihkan data', cls: 'tag-outline' },
  };
  return map[action] || { group: 'other', label: action || 'Aksi', cls: 'tag-outline' };
}

export function csvEscape(value: unknown): string {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCSV(filename: string, header: string[], rows: (string | number)[][]): void {
  const esc = (cols: (string | number)[]) => cols.map(csvEscape).join(',');
  const lines = [header, ...rows].map(esc).join('\r\n');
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

// Port parseCSV + parseLooseInt dari static/js/util.js (impor CSV produk).
export function parseLooseInt(value: unknown, fallback = 0): number {
  const raw = String(value ?? '').trim();
  if (raw === '') return fallback;
  const negative = raw.startsWith('-');
  const digits = raw.replace(/[^\d]/g, '');
  if (digits === '') return fallback;
  const n = Number(digits);
  if (!Number.isFinite(n)) return fallback;
  return negative ? -n : n;
}

export function parseCSV(text: string): string[][] {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const tabs = (firstLine.match(/\t/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const delim = tabs > commas && tabs >= semis ? '\t' : (semis > commas ? ';' : ',');

  const rows: string[][] = [];
  let row: string[] = [];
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
    } else field += ch;
  }
  if (field !== '' || row.length) pushRow();
  return rows;
}
