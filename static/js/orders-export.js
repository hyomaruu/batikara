/* ===== Orders CSV export (filtered list as shown) ===== */
import { downloadCSV } from './util.js';

const STATUS_LABEL = { paid: 'Lunas', cancelled: 'Dibatalkan', pending: 'Menunggu bayar' };

export function exportOrdersCSV(list) {
  const header = ['Kode', 'Pelanggan', 'Catatan', 'Status', 'Total', 'Tanggal', 'Dibuat oleh', 'Item'];
  const rows = (Array.isArray(list) ? list : []).map((o) => [
    o.code || '',
    o.customer || '',
    o.note || '',
    STATUS_LABEL[o.status] || 'Menunggu bayar',
    Number(o.total) || 0,
    o.created_at || '',
    o.created_by || '',
    (o.items || []).map((i) => `${i.sku || ''} ${i.product_name || ''} x${Number(i.qty) || 0}`).join('; ')
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadCSV(`pesanan-${stamp}.csv`, header, rows);
  return rows.length;
}
