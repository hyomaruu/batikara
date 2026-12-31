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
