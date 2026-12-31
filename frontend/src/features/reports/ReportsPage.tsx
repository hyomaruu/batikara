import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { ProfitLoss, ReorderReport } from '../../lib/types';
import { downloadCSV, formatIDR, formatNumber } from '../../lib/format';
import { Drawer, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './ReportsPage.module.css';

type ReportsPageProps = {
  canRestock?: boolean;
  onRestock?: (productId: number) => void;
};

export function ReportsPage({ canRestock = false, onRestock }: ReportsPageProps) {
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pl, setPl] = useState<ProfitLoss | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorder, setReorder] = useState<ReorderReport | null>(null);
  const [reorderLoading, setReorderLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (from) qs.set('from', `${from}T00:00:00Z`);
    if (to) qs.set('to', `${to}T23:59:59Z`);
    try {
      const res = await api<ProfitLoss>(`/api/reports/profit-loss${qs.toString() ? `?${qs.toString()}` : ''}`);
      setPl(res);
      setError('');
    } catch (err) {
      setPl(null);
      setError(err instanceof ApiError ? err.message : 'Gagal memuat laporan.');
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadReorder = async () => {
    setReorderLoading(true);
    try {
      const res = await api<ReorderReport>('/api/reorder');
      setReorder(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat saran restok.');
    } finally {
      setReorderLoading(false);
    }
  };

  const openReorder = async () => {
    setReorderOpen(true);
    await loadReorder();
  };

  const exportReorder = () => {
    const items = reorder?.items || [];
    if (!items.length) return;
    downloadCSV(
      `rencana-restok-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Nama', 'Kategori', 'Supplier', 'Stok', 'Min Stok', 'Target Stok', 'Saran Qty', 'HPP', 'Estimasi Biaya'],
      items.map((it) => [it.sku, it.name, it.category, it.supplier, it.stock, it.min_stock, it.target_stock, it.suggest_qty, it.cost, it.estimated_cost]),
    );
    toast.success('Rencana restok diekspor ke CSV.');
  };

  const rows: [string, string][] = pl
    ? [
        ['Pesanan lunas', formatNumber(pl.orders_paid)],
        ['Pendapatan (total)', formatIDR(pl.revenue)],
        ['Diskon', formatIDR(pl.discounts)],
        ['Pajak', formatIDR(pl.taxes)],
        ['Refund retur', formatIDR(pl.refunds)],
        ['HPP (COGS)', formatIDR(pl.cogs)],
        ['Retur tercatat', formatNumber(pl.returns_count)],
        ['Laba kotor', formatIDR(pl.gross_profit)],
      ]
    : [];

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Laporan</p>
          <h1 className={styles.title}>Laba-Rugi & Rencana Restok</h1>
          <p className={styles.sub}>
            {pl ? `Periode ${from || 'awal'} s.d. ${to || 'kini'} · laba kotor ${formatIDR(pl.gross_profit)}` : 'Ringkasan laba-rugi periode atas order lunas.'}
          </p>
        </div>
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" onClick={() => void openReorder()}>Rencana restok</TactileButton>
          <TactileButton type="button" loading={loading} onClick={() => void load()}>Muat ulang</TactileButton>
        </div>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.field}>
          <span>Dari tanggal</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Dari tanggal" />
        </label>
        <label className={styles.field}>
          <span>Sampai tanggal</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Sampai tanggal" />
        </label>
        <TactileButton type="button" variant="outline" size="sm" onClick={() => { setFrom(''); setTo(''); }}>Semua periode</TactileButton>
      </div>

      {error ? (
        <div className={styles.alert} role="alert">
          <span>{error}</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
        </div>
      ) : null}

      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Komponen</th><th scope="col" className={styles.num}>Nilai</th></tr></thead>
            <tbody>
              {loading && !pl ? (
                <tr><td colSpan={2}><WarmSkeleton lines={4} /></td></tr>
              ) : pl ? (
                <>
                  {rows.map(([k, v]) => (
                    <tr key={k}><td>{k}</td><td className={[styles.num, styles.numCell].join(' ')}>{v}</td></tr>
                  ))}
                  <tr>
                    <td colSpan={2} className={styles.cellSub}>COGS memakai snapshot harga pokok per item saat order dibuat; order lama tanpa snapshot bernilai 0.</td>
                  </tr>
                </>
              ) : (
                <tr><td colSpan={2}>
                  <div className={styles.empty}><strong>Gagal memuat laporan</strong><p>{error || 'Tidak ada data untuk periode ini.'}</p></div>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer
        open={reorderOpen}
        onOpenChange={setReorderOpen}
        title="Rencana pembelian ulang"
        description={reorder && reorder.items.length
          ? `${reorder.total_items} produk perlu dibeli ulang (${formatNumber(reorder.total_units)} unit). Estimasi biaya ${formatIDR(reorder.estimated_cost)}.`
          : 'Saran pembelian untuk produk di bawah stok minimum.'}
        width={640}
        footer={(
          <>
            <TactileButton type="button" variant="outline" loading={reorderLoading} onClick={() => void loadReorder()}>Muat ulang</TactileButton>
            <TactileButton type="button" disabled={!reorder?.items.length} onClick={exportReorder}>Ekspor CSV</TactileButton>
          </>
        )}
      >
        {reorderLoading && !reorder ? (
          <WarmSkeleton lines={4} />
        ) : !reorder?.items.length ? (
          <p className={styles.sub}>Semua stok di atas batas minimum. Tidak ada yang perlu dibeli ulang saat ini.</p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Produk</th><th scope="col">Status</th><th scope="col" className={styles.num}>Saran</th><th scope="col" className={styles.num}>HPP</th><th scope="col" className={styles.num}>Estimasi</th><th scope="col" className={styles.num}>Aksi</th></tr></thead>
              <tbody>
                {reorder.items.map((it) => (
                  <tr key={it.product_id}>
                    <td>
                      <strong>{it.name}</strong>
                      <small className={[styles.cellSub, styles.mono].join(' ')}>{it.sku || '-'}</small>
                    </td>
                    <td>
                      <span className={[styles.badge, it.status === 'out' ? styles.badgeOut : styles.badgeLow].join(' ')}>{it.status === 'out' ? 'Habis' : 'Menipis'}</span>
                      <span className={styles.cellSub}>stok {formatNumber(it.stock)} / min {formatNumber(it.min_stock)}</span>
                    </td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{formatNumber(it.suggest_qty)}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{it.cost > 0 ? formatIDR(it.cost) : '-'}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}><strong>{it.cost > 0 ? formatIDR(it.estimated_cost) : '-'}</strong></td>
                    <td className={[styles.num].join(' ')}>
                      {canRestock && onRestock ? (
                        <button type="button" className={styles.textBtn} onClick={() => { setReorderOpen(false); onRestock(it.product_id); }}>Sesuaikan stok</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Drawer>
    </div>
  );
}
