import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import type { Movement, Product, Profile, ReorderReport } from '../../lib/types';
import {
  formatDate, formatDateTime, formatIDR, formatNumber, formatPercent, motifClass,
  movementClass, movementTypeLabel, productValue, signedDelta, statusOf, timeAgo,
} from '../../lib/format';
import { Modal, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import type { ViewKey } from '../../lib/router';
import styles from './OverviewPage.module.css';

type OverviewPageProps = {
  user: Profile | null;
  products: Product[];
  movements: Movement[];
  canWrite: boolean;
  onNavigate: (view: ViewKey) => void;
  onOpenProduct: (id: number) => void;
  onRestock: (id: number) => void;
  onQuickAdd: () => void;
};

function byLowPriority(a: Product, b: Product): number {
  const sa = statusOf(a);
  const sb = statusOf(b);
  const ra = sa.key === 'out' ? -1 : Number(a.min_stock) > 0 ? Number(a.stock) / Number(a.min_stock) : 1;
  const rb = sb.key === 'out' ? -1 : Number(b.min_stock) > 0 ? Number(b.stock) / Number(b.min_stock) : 1;
  if (ra !== rb) return ra - rb;
  if ((Number(a.stock) || 0) !== (Number(b.stock) || 0)) return (Number(a.stock) || 0) - (Number(b.stock) || 0);
  return String(a.name).localeCompare(String(b.name), 'id');
}

export function OverviewPage({ user, products, movements, canWrite, onNavigate, onOpenProduct, onRestock, onQuickAdd }: OverviewPageProps) {
  const toast = useToast();
  const [reorder, setReorder] = useState<ReorderReport | null>(null);
  const [lowOpen, setLowOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api<ReorderReport>('/api/reorder');
        if (!cancelled) setReorder(res);
      } catch {
        /* KPI restok opsional; abaikan bila gagal */
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const stats = useMemo(() => {
    const counts = { ok: 0, low: 0, out: 0 };
    let totalUnits = 0;
    let totalValue = 0;
    let totalCost = 0;
    let potential = 0;
    const categories = new Set<string>();
    for (const p of products) {
      counts[statusOf(p).key] += 1;
      const price = Number(p.price) || 0;
      const cost = Number(p.cost) || 0;
      const stock = Number(p.stock) || 0;
      totalUnits += stock;
      totalValue += price * stock;
      totalCost += cost * stock;
      potential += (price - cost) * stock;
      if (p.category) categories.add(p.category);
    }
    const total = products.length;
    const need = counts.low + counts.out;
    const low = products.filter((p) => statusOf(p).key !== 'ok').sort(byLowPriority);
    const margin = totalValue > 0 ? (potential / totalValue) * 100 : 0;
    return { counts, totalUnits, totalValue, totalCost, potential, categories: categories.size, total, need, low, margin };
  }, [products]);

  const catRows = useMemo(() => {
    const map = new Map<string, { value: number; count: number }>();
    for (const p of products) {
      const key = (p.category || 'Tanpa kategori').trim() || 'Tanpa kategori';
      const cur = map.get(key) || { value: 0, count: 0 };
      cur.value += productValue(p);
      cur.count += 1;
      map.set(key, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].value - a[1].value);
  }, [products]);
  const catMax = Math.max(0, ...catRows.map(([, v]) => v.value));

  const topProducts = useMemo(
    () =>
      [...products]
        .map((p) => ({ p, value: productValue(p) }))
        .sort((a, b) => b.value - a.value || String(a.p.name).localeCompare(String(b.p.name), 'id'))
        .slice(0, 5),
    [products],
  );

  const recent = movements.slice(0, 6);
  const { counts, total } = stats;
  const okPct = total > 0 ? (counts.ok / total) * 100 : 0;
  const lowPct = total > 0 ? (counts.low / total) * 100 : 0;
  const healthBg = !total
    ? 'var(--surface-3)'
    : `conic-gradient(var(--ok) 0 ${okPct.toFixed(2)}%, var(--low) ${okPct.toFixed(2)}% ${(okPct + lowPct).toFixed(2)}%, var(--out) ${(okPct + lowPct).toFixed(2)}% 100%)`;
  const pct = (n: number) => (total ? formatPercent((n / total) * 100) : '0%');

  const exportAll = () => {
    const header = ['SKU', 'Nama', 'Motif', 'Kategori', 'Bahan', 'Asal', 'Supplier', 'Harga', 'HPP', 'Stok', 'Min Stok', 'Status'];
    const rows = products.map((p) => [
      p.sku, p.name, p.motif, p.category, p.material, p.origin, p.supplier,
      p.price, p.cost, p.stock, p.min_stock, statusOf(p).label,
    ]);
    const lines = [header, ...rows].map((cols) => cols.map((c) => {
      const s = String(c ?? '');
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + lines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `katalog-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast.success('Katalog diekspor ke CSV.');
  };

  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>Ringkasan katalog · {formatDate(new Date())}</p>
          <h1 className={styles.title}>Halo, {user?.name || user?.username || 'Pengguna'}</h1>
          <p className={styles.sub}>Ringkasan stok, nilai, dan produk yang perlu perhatian restok.</p>
        </div>
        <div className={styles.quick}>
          <TactileButton type="button" variant="outline" onClick={exportAll}>Ekspor CSV</TactileButton>
          {canWrite ? <TactileButton type="button" onClick={onQuickAdd}>Tambah produk</TactileButton> : null}
        </div>
      </div>

      {stats.need > 0 ? (
        <div className={styles.banner} role="status">
          <div>
            <strong>{formatNumber(stats.need)} produk perlu perhatian restok</strong>
            <p>{formatNumber(counts.out)} produk habis dan {formatNumber(counts.low)} produk menipis di bawah stok minimum.</p>
          </div>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => setLowOpen(true)}>Lihat daftar</TactileButton>
        </div>
      ) : null}

      <div className={styles.kpis}>
        <Kpi label="Total produk" value={formatNumber(total)} sub={total ? `${stats.categories} kategori · ${formatNumber(stats.totalUnits)} unit stok` : 'Katalog masih kosong'} />
        <Kpi label="Nilai stok (jual)" value={formatIDR(stats.totalValue)} sub={total ? `Modal terikat ${formatIDR(stats.totalCost)}` : 'Belum ada nilai stok'} title={formatIDR(stats.totalValue)} />
        <Kpi label="Potensi margin" value={formatIDR(stats.potential)} sub={total ? `Margin ${formatPercent(stats.margin, 1)} dari nilai jual` : 'Belum ada margin terhitung'} />
        <Kpi label="Perlu restok" value={formatNumber(stats.need)} sub={stats.need ? `${counts.out} habis · ${counts.low} di bawah minimum` : 'Semua stok di atas batas minimum'} />
        <Kpi
          label="Estimasi biaya restok"
          value={reorder ? (reorder.total_items ? formatIDR(reorder.estimated_cost) : 'Rp 0') : 'Memuat…'}
          sub={reorder ? (reorder.total_items ? `${reorder.total_items} produk · ${formatNumber(reorder.total_units)} unit saran pembelian` : 'Semua stok di atas batas minimum') : 'Menghitung saran pembelian…'}
        />
      </div>

      <div className={styles.grid}>
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2>Nilai stok per kategori</h2>
              <p className={styles.panelSub}>Kontribusi harga × stok per kategori.</p>
            </div>
            <TactileButton type="button" variant="ghost" size="sm" onClick={() => onNavigate('products')}>Buka katalog</TactileButton>
          </div>
          {catRows.length === 0 ? (
            <p className={styles.emptyMini}>Belum ada produk untuk dihitung.</p>
          ) : (
            <div className={styles.bars}>
              {catRows.map(([name, info], i) => {
                const width = catMax > 0 ? Math.max(2, (info.value / catMax) * 100) : 0;
                return (
                  <div key={name} className={styles.barRow}>
                    <div className={styles.barTop}>
                      <span className={styles.barName}>{name}<span className={styles.barCount}>{info.count} produk</span></span>
                      <span className={styles.barVal}>{formatIDR(info.value)}</span>
                    </div>
                    <div className={styles.barTrack} aria-hidden="true">
                      <span className={[styles.barFill, styles[`c${i % 4}`]].join(' ')} style={{ width: `${width.toFixed(1)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2>Kesehatan katalog</h2>
              <p className={styles.panelSub}>Komposisi status stok seluruh produk.</p>
            </div>
          </div>
          <div className={styles.health}>
            <div className={styles.donut} role="img" aria-label={`Komposisi kesehatan stok: ${counts.ok} tersedia, ${counts.low} menipis, ${counts.out} habis.`} style={{ background: healthBg }} />
            <div className={styles.legend}>
              <LegendRow cls="ok" label="Tersedia" value={`${counts.ok} · ${pct(counts.ok)}`} strong={false} />
              <LegendRow cls="low" label="Menipis" value={`${counts.low} · ${pct(counts.low)}`} strong />
              <LegendRow cls="out" label="Habis" value={`${counts.out} · ${pct(counts.out)}`} strong />
            </div>
          </div>
          <div className={styles.healthFoot}>
            <TactileButton type="button" variant="ghost" size="sm" onClick={() => setLowOpen(true)}>Daftar restok ({formatNumber(stats.need)})</TactileButton>
            <TactileButton type="button" variant="ghost" size="sm" onClick={() => onNavigate('reports')}>Laporan laba-rugi</TactileButton>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2>Perlu perhatian</h2>
              <p className={styles.panelSub}>Prioritas habis dan menipis tertinggi.</p>
            </div>
          </div>
          {stats.low.length === 0 ? (
            <p className={styles.emptyMini}>Semua produk berada di atas batas stok minimum.</p>
          ) : (
            <ul className={styles.list}>
              {stats.low.slice(0, 5).map((p) => (
                <LowItem key={p.id} p={p} canWrite={canWrite} onOpen={onOpenProduct} onRestock={onRestock} />
              ))}
            </ul>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2>Produk bernilai tertinggi</h2>
              <p className={styles.panelSub}>Berdasarkan nilai stok (harga × stok).</p>
            </div>
          </div>
          {topProducts.length === 0 ? (
            <p className={styles.emptyMini}>Belum ada produk untuk diperingkat.</p>
          ) : (
            <ul className={styles.list}>
              {topProducts.map(({ p, value }, i) => (
                <li key={p.id} className={styles.topItem}>
                  <span className={styles.topRank}>{String(i + 1).padStart(2, '0')}</span>
                  <div className={styles.topMain}>
                    <span className={styles.topName}>{p.name}</span>
                    <span className={styles.topMeta}>{p.sku || '—'} · {formatNumber(p.stock)} unit · {p.category || '—'}</span>
                  </div>
                  <span className={styles.topVal}>{formatIDR(value)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={[styles.panel, styles.wide].join(' ')}>
          <div className={styles.panelHead}>
            <div>
              <h2>Mutasi stok terbaru</h2>
              <p className={styles.panelSub}>Pergerakan terakhir dari riwayat stok.</p>
            </div>
            <TactileButton type="button" variant="ghost" size="sm" onClick={() => onNavigate('activity')}>Buka aktivitas</TactileButton>
          </div>
          {recent.length === 0 ? (
            <p className={styles.emptyMini}>Belum ada pergerakan stok. Mutasi akan tercatat saat produk dibuat atau stok disesuaikan.</p>
          ) : (
            <ul className={styles.mvList}>
              {recent.map((m, i) => {
                const typeLabel = movementTypeLabel(m.type);
                const meta = [typeLabel, m.actor, m.note].filter(Boolean).join(' · ');
                return (
                  <li key={m.id ?? i} className={styles.mvItem}>
                    <span className={[styles.mvDir, styles[`mv-${movementClass(m.type)}`]].join(' ')} title={typeLabel}>{signedDelta(m.delta)}</span>
                    <div className={styles.mvMain}>
                      <span className={styles.mvName}>{m.product_name || 'Produk dihapus'}</span>
                      <span className={styles.mvMeta}>{meta}</span>
                    </div>
                    <time className={styles.mvTime} dateTime={m.ts || undefined} title={formatDateTime(m.ts)}>{timeAgo(m.ts)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <Modal
        open={lowOpen}
        onOpenChange={setLowOpen}
        title="Produk perlu restok"
        description={stats.low.length ? `${stats.low.length} produk di bawah ambang minimum — ${counts.out} habis dan ${counts.low} menipis.` : 'Semua stok aman. Tidak ada produk di bawah batas minimum.'}
      >
        {stats.low.length === 0 ? (
          <p className={styles.emptyMini}>Tidak ada produk yang perlu restok saat ini.</p>
        ) : (
          <ul className={styles.list}>
            {stats.low.map((p) => (
              <LowItem
                key={p.id}
                p={p}
                canWrite={canWrite}
                onOpen={(id) => { setLowOpen(false); onOpenProduct(id); }}
                onRestock={(id) => { setLowOpen(false); onRestock(id); }}
              />
            ))}
          </ul>
        )}
      </Modal>

      {reorder === null ? <span className={styles.srOnly} aria-hidden="true"><WarmSkeleton lines={1} /></span> : null}
    </div>
  );
}

function Kpi({ label, value, sub, title }: { label: string; value: string; sub: string; title?: string }) {
  return (
    <div className={styles.kpi}>
      <span className={styles.kpiLabel}>{label}</span>
      <span className={styles.kpiValue} title={title}>{value}</span>
      <span className={styles.kpiSub}>{sub}</span>
    </div>
  );
}

function LegendRow({ cls, label, value, strong }: { cls: string; label: string; value: string; strong: boolean }) {
  return (
    <div className={styles.legendRow}>
      <span className={[styles.legendDot, styles[`dot-${cls}`]].join(' ')} />
      <span>{label}</span>
      {strong ? <strong>{value}</strong> : <span>{value}</span>}
    </div>
  );
}

function LowItem({ p, canWrite, onOpen, onRestock }: { p: Product; canWrite: boolean; onOpen: (id: number) => void; onRestock: (id: number) => void }) {
  const s = statusOf(p);
  return (
    <li className={styles.lowItem}>
      <span className={[styles.swatch, styles.swatchSm, motifClass(p.motif)].join(' ')} aria-hidden="true" />
      <div className={styles.lowMain}>
        <button type="button" className={styles.lowName} onClick={() => onOpen(p.id)}>{p.name}</button>
        <span className={styles.lowMeta}>{p.category || 'Tanpa kategori'} · {p.sku || '—'} · stok {formatNumber(p.stock)} / min {formatNumber(p.min_stock)}</span>
      </div>
      <div className={styles.lowRight}>
        <span className={[styles.lowQty, styles[`qty-${s.key}`]].join(' ')}>{formatNumber(p.stock)} unit</span>
        {canWrite ? (
          <button type="button" className={styles.textBtn} onClick={() => onRestock(p.id)}>Restok</button>
        ) : null}
      </div>
    </li>
  );
}
