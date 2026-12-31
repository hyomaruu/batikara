export const VIEW_KEYS = ['overview', 'products', 'orders', 'users', 'activity', 'locations', 'purchases', 'customers', 'reports', 'settings'] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];

export const VIEW_TITLES: Record<ViewKey, string> = {
  overview: 'Ringkasan',
  products: 'Produk',
  orders: 'Pesanan',
  users: 'Pengguna',
  activity: 'Aktivitas',
  locations: 'Lokasi',
  purchases: 'Pembelian',
  customers: 'Pelanggan',
  reports: 'Laporan',
  settings: 'Pengaturan',
};

export function parseHash(hash: string): { view: ViewKey; segments: string[]; params: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '').split('?');
  const path = raw[0] || '';
  const query = raw[1] || '';
  const segments = path.split('/').filter(Boolean);
  const first = segments[0] as ViewKey | undefined;
  const view: ViewKey = first && (VIEW_KEYS as readonly string[]).includes(first) ? first : 'overview';
  return { view, segments, params: new URLSearchParams(query) };
}

export function buildHash(view: ViewKey, params?: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
  }
  const q = qs.toString();
  return `#/${view}${q ? `?${q}` : ''}`;
}
