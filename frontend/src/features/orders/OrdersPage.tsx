import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Order, Product } from '../../lib/types';
import { downloadCSV, formatDateTime, formatIDR } from '../../lib/format';
import { Drawer, Modal, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './OrdersPage.module.css';

type OrdersPageProps = {
  products: Product[];
  isAdmin: boolean;
  onDataChanged?: () => void;
  deepLinkOrderId?: number | null;
};

type DraftItem = { product_id: number; qty: number };

const PREFS_KEY = 'kb-order-prefs';
const DRAFT_KEY = 'kb-order-draft';

const SORTS = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'oldest', label: 'Terlama' },
  { value: 'total-desc', label: 'Total terbesar' },
  { value: 'total-asc', label: 'Total terkecil' },
  { value: 'customer', label: 'Pelanggan A–Z' },
] as const;
type SortKey = (typeof SORTS)[number]['value'];

function loadPrefs(): { sort: SortKey; hideCancelled: boolean } {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { sort: 'newest', hideCancelled: false };
    const p = JSON.parse(raw) as { sort?: string; hideCancelled?: boolean };
    const sort = SORTS.some((s) => s.value === p?.sort) ? (p!.sort as SortKey) : 'newest';
    return { sort, hideCancelled: Boolean(p?.hideCancelled) };
  } catch {
    return { sort: 'newest', hideCancelled: false };
  }
}

function savePrefs(sort: SortKey, hideCancelled: boolean) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sort, hideCancelled }));
  } catch {
    /* abaikan */
  }
}

function sortOrders(list: Order[], sort: SortKey): Order[] {
  const arr = [...list];
  const time = (o: Order) => Date.parse(o.created_at) || 0;
  switch (sort) {
    case 'oldest': return arr.sort((a, b) => time(a) - time(b));
    case 'total-desc': return arr.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    case 'total-asc': return arr.sort((a, b) => (Number(a.total) || 0) - (Number(b.total) || 0));
    case 'customer': return arr.sort((a, b) => String(a.customer || '').localeCompare(String(b.customer || ''), 'id', { sensitivity: 'base' }));
    default: return arr.sort((a, b) => time(b) - time(a) || (Number(b.id) || 0) - (Number(a.id) || 0));
  }
}

function readDraft(): { customer: string; note: string; items: DraftItem[] } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { customer?: unknown; note?: unknown; items?: unknown };
    if (!d || typeof d !== 'object') return null;
    return {
      customer: String(d.customer || ''),
      note: String(d.note || ''),
      items: Array.isArray(d.items)
        ? (d.items as DraftItem[]).filter((it) => Number(it?.product_id) > 0).map((it) => ({ product_id: Number(it.product_id), qty: Math.max(1, Math.trunc(Number(it.qty) || 1)) }))
        : [],
    };
  } catch {
    return null;
  }
}

function saveDraft(draft: { customer: string; note: string; items: DraftItem[] }) {
  try {
    if (!draft.customer.trim() && !draft.note.trim() && !draft.items.length) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* abaikan */
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* abaikan */
  }
}

function newIdempotencyKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `ord-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function statusInfo(status: string): { label: string; cls: string } {
  switch (status) {
    case 'paid': return { label: 'Lunas', cls: styles.tagPaid };
    case 'cancelled': return { label: 'Dibatalkan', cls: styles.tagCancelled };
    default: return { label: 'Menunggu bayar', cls: styles.tagPending };
  }
}

export function OrdersPage({ products, isAdmin, onDataChanged, deepLinkOrderId }: OrdersPageProps) {
  const toast = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [prefs, setPrefs] = useState(() => loadPrefs());

  const [createOpen, setCreateOpen] = useState(false);
  const [customer, setCustomer] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<DraftItem[]>([{ product_id: 0, qty: 1 }]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const idemRef = useRef('');

  const [detail, setDetail] = useState<Order | null>(null);
  const [pendingCancel, setPendingCancel] = useState<Order | null>(null);
  const [patching, setPatching] = useState(false);

  const idemKey = () => {
    if (!idemRef.current) idemRef.current = newIdempotencyKey();
    return idemRef.current;
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await api<{ orders: Order[] }>('/api/orders');
      setOrders(Array.isArray(res?.orders) ? res.orders : []);
      setError('');
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) setError(err instanceof ApiError ? err.message : 'Gagal memuat pesanan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (deepLinkOrderId) {
      const found = orders.find((o) => o.id === deepLinkOrderId);
      if (found) setDetail(found);
    }
  }, [deepLinkOrderId, orders]);

  const available = useMemo(() => products.filter((p) => Number(p.stock) > 0), [products]);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = orders.filter((o) => {
      if (prefs.hideCancelled && o.status === 'cancelled') return false;
      if (statusFilter && o.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${o.code || ''} ${o.customer || ''} ${(o.items || []).map((i) => `${i.product_name} ${i.sku}`).join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((t) => hay.includes(t));
    });
    return sortOrders(list, prefs.sort);
  }, [orders, query, statusFilter, prefs]);

  const counts = useMemo(() => ({
    all: orders.length,
    pending: orders.filter((o) => o.status === 'pending').length,
    paid: orders.filter((o) => o.status === 'paid').length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
  }), [orders]);

  const orderTotal = items.reduce((sum, it) => {
    const p = productById.get(it.product_id);
    return sum + (p ? (Number(p.price) || 0) * Math.max(0, Math.trunc(Number(it.qty) || 0)) : 0);
  }, 0);

  useEffect(() => {
    if (!createOpen) return;
    const t = setTimeout(() => {
      saveDraft({ customer, note, items: items.filter((i) => i.product_id > 0 && i.qty > 0) });
    }, 250);
    return () => clearTimeout(t);
  }, [createOpen, customer, note, items]);

  const openCreate = (copyFrom?: Order | null) => {
    idemRef.current = newIdempotencyKey();
    setFormError('');
    if (copyFrom) {
      setCustomer('');
      setNote(`Salinan dari ${copyFrom.code || 'pesanan'}`);
      const usable = (copyFrom.items || []).filter((it) => available.some((p) => p.id === it.product_id));
      setItems(usable.length ? usable.map((it) => ({ product_id: it.product_id, qty: Math.max(1, Number(it.qty) || 1) })) : [{ product_id: 0, qty: 1 }]);
    } else {
      const draft = readDraft();
      if (draft && (draft.customer || draft.note || draft.items.length)) {
        setCustomer(draft.customer);
        setNote(draft.note);
        const usable = draft.items.filter((it) => available.some((p) => p.id === it.product_id));
        setItems(usable.length ? usable : [{ product_id: 0, qty: 1 }]);
        toast.info('Draft pesanan sebelumnya dipulihkan.');
      } else {
        setCustomer('');
        setNote('');
        setItems([{ product_id: 0, qty: 1 }]);
      }
    }
    setCreateOpen(true);
  };

  const submitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const cust = customer.trim();
    const validItems = items.filter((i) => i.product_id > 0 && i.qty > 0);
    if (!cust) { setFormError('Nama pelanggan wajib diisi.'); return; }
    if (!validItems.length) { setFormError('Tambahkan minimal satu item dengan jumlah yang valid.'); return; }
    setSaving(true);
    try {
      const created = await api<Order>('/api/orders', {
        method: 'POST',
        body: { customer: cust, note: note.trim(), items: validItems, idempotency_key: idemKey() },
      });
      idemRef.current = '';
      clearDraft();
      setCreateOpen(false);
      toast.success(`Pesanan ${created?.code || ''} untuk ${cust} dibuat.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) idemRef.current = newIdempotencyKey();
      setFormError(err instanceof ApiError ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setSaving(false);
    }
  };

  const patchStatus = async (id: number, status: 'paid' | 'cancelled') => {
    const order = orders.find((o) => o.id === id);
    if (!order) return;
    setPatching(true);
    try {
      const updated = await api<Order>(`/api/orders/${id}`, {
        method: 'PATCH',
        body: order.version ? { status, version: order.version } : { status },
      });
      if (detail?.id === id) setDetail(null);
      if (pendingCancel?.id === id) setPendingCancel(null);
      if (status === 'paid') toast.success(`Pesanan ${updated?.code || order.code} ditandai lunas.`);
      else toast.info(`Pesanan ${updated?.code || order.code} dibatalkan. Stok dikembalikan ke katalog.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengubah status pesanan.');
    } finally {
      setPatching(false);
    }
  };

  const exportCSV = () => {
    const header = ['Kode', 'Pelanggan', 'Catatan', 'Status', 'Total', 'Tanggal', 'Dibuat oleh', 'Item'];
    const label: Record<string, string> = { paid: 'Lunas', cancelled: 'Dibatalkan', pending: 'Menunggu bayar' };
    const rows = filtered.map((o) => [
      o.code || '', o.customer || '', o.note || '', label[o.status] || 'Menunggu bayar',
      Number(o.total) || 0, o.created_at || '', o.created_by || '',
      (o.items || []).map((i) => `${i.sku || ''} ${i.product_name || ''} x${Number(i.qty) || 0}`).join('; '),
    ]);
    downloadCSV(`pesanan-${new Date().toISOString().slice(0, 10)}.csv`, header, rows);
    toast.success(`${rows.length} pesanan diekspor ke CSV.`);
  };

  const updatePrefs = (next: { sort: SortKey; hideCancelled: boolean }) => {
    setPrefs(next);
    savePrefs(next.sort, next.hideCancelled);
  };

  return (
    <div className={styles.page}>
      <section id="view-orders" aria-label="Pesanan">
        <div className={styles.head}>
          <div>
            <p className={styles.eyebrow}>Penjualan</p>
            <h1 className={styles.title}>Pesanan</h1>
            <p className={styles.sub}>Daftar pesanan, pembuatan pesanan, dan transisi status.</p>
          </div>
          <div className={styles.headActions}>
            <TactileButton type="button" variant="outline" size="sm" onClick={exportCSV}>Ekspor CSV</TactileButton>
            <TactileButton type="button" variant="outline" size="sm" loading={loading} onClick={() => void load()}>Muat ulang</TactileButton>
            <TactileButton type="button" onClick={() => openCreate()}>Pesanan baru</TactileButton>
          </div>
        </div>

        {error ? (
          <div className={styles.alert} role="alert">
            <span>{error}</span>
            <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
          </div>
        ) : null}

        <div className={styles.kpis}>
          <div className={styles.kpi}><span className={styles.kpiLabel}>Total pesanan</span><span className={styles.kpiValue}>{counts.all}</span></div>
          <div className={styles.kpi}><span className={styles.kpiLabel}>Menunggu bayar</span><span className={styles.kpiValue}>{counts.pending}</span></div>
          <div className={styles.kpi}><span className={styles.kpiLabel}>Lunas</span><span className={styles.kpiValue}>{counts.paid}</span></div>
          <div className={styles.kpi}><span className={styles.kpiLabel}>Dibatalkan</span><span className={styles.kpiValue}>{counts.cancelled}</span></div>
        </div>

        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="search" aria-label="Cari pesanan" placeholder="Cari kode, pelanggan, atau produk…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <label className={styles.selectField}>
            <span>Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter status pesanan">
              <option value="">Semua status</option>
              <option value="pending">Menunggu bayar</option>
              <option value="paid">Lunas</option>
              <option value="cancelled">Dibatalkan</option>
            </select>
          </label>
          <label className={styles.selectField}>
            <span>Urutkan</span>
            <select value={prefs.sort} onChange={(e) => updatePrefs({ ...prefs, sort: e.target.value as SortKey })} aria-label="Urutan pesanan">
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className={styles.checkField}>
            <input type="checkbox" checked={prefs.hideCancelled} onChange={(e) => updatePrefs({ ...prefs, hideCancelled: e.target.checked })} />
            Sembunyikan dibatalkan
          </label>
        </div>

        <p className={styles.count} aria-live="polite">
          {counts.all
            ? `Menampilkan ${filtered.length} dari ${counts.all} pesanan.${prefs.hideCancelled && counts.cancelled > 0 ? ' Pesanan dibatalkan disembunyikan.' : ''} Stok yang dibatalkan otomatis kembali ke katalog.`
            : 'Pesanan disimpan permanen di database SQLite.'}
        </p>

        <div className={styles.tableCard}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Kode</th>
                  <th scope="col">Pelanggan</th>
                  <th scope="col">Item</th>
                  <th scope="col" className={styles.num}>Total</th>
                  <th scope="col">Status</th>
                  <th scope="col">Dibuat</th>
                  <th scope="col" className={styles.num}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loading && orders.length === 0 ? (
                  <tr><td colSpan={7}><WarmSkeleton lines={4} /></td></tr>
                ) : orders.length === 0 ? (
                  <tr><td colSpan={7}>
                    <div className={styles.empty}>
                      <div className={styles.emptyIco} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 7h15l-1.5 10h-12z" /><path d="M6 7L5.5 3H2" /><circle cx="9" cy="20" r="1.6" /><circle cx="18" cy="20" r="1.6" /></svg>
                      </div>
                      <strong>Belum ada pesanan</strong>
                      <p>Buat pesanan baru dari katalog untuk mulai menjual.</p>
                    </div>
                  </td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={7}>
                    <div className={styles.empty}>
                      <div className={styles.emptyIco} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                      </div>
                      <strong>Tidak ada pesanan yang cocok</strong>
                      <p>Coba ubah kata kunci atau filter status.</p>
                    </div>
                  </td></tr>
                ) : (
                  filtered.map((o) => {
                    const info = statusInfo(o.status);
                    const ordItems = o.items || [];
                    const itemText = ordItems.length <= 2
                      ? ordItems.map((i) => i.product_name).join(', ')
                      : `${ordItems[0].product_name}, ${ordItems[1].product_name} +${ordItems.length - 2} lain`;
                    const itemCount = ordItems.reduce((s, i) => s + (Number(i.qty) || 0), 0);
                    const canManage = isAdmin && o.status === 'pending';
                    return (
                      <tr key={o.id} data-order-row={o.id}>
                        <td className={styles.mono}>{o.code || '—'}</td>
                        <td>
                          <strong>{o.customer || '—'}</strong>
                          {o.note ? <small className={styles.cellSub}>{o.note}</small> : null}
                        </td>
                        <td><span className={styles.cellSub}>{itemText} <span className={styles.tabCount}>{itemCount} item</span></span></td>
                        <td className={[styles.num, styles.numCell].join(' ')}><strong>{formatIDR(o.total)}</strong></td>
                        <td><span className={[styles.tag, info.cls].join(' ')}>{info.label}</span></td>
                        <td><time dateTime={o.created_at || undefined}>{formatDateTime(o.created_at)}</time></td>
                        <td className={[styles.num, styles.actions].join(' ')}>
                          <button type="button" className={styles.textBtn} onClick={() => setDetail(o)}>Detail</button>
                          {canManage ? (
                            <>
                              <button type="button" className={styles.iconBtn} title="Tandai lunas" aria-label={`Tandai lunas ${o.code}`} disabled={patching} onClick={() => void patchStatus(o.id, 'paid')}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
                              </button>
                              <button type="button" className={styles.iconBtn} title="Batalkan pesanan" aria-label={`Batalkan pesanan ${o.code}`} disabled={patching} onClick={() => setPendingCancel(o)}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                              </button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <Drawer
        open={createOpen}
        onOpenChange={(open) => { if (!saving) setCreateOpen(open); }}
        title="Buat pesanan"
        description="Harga diambil dari katalog saat ini di server."
        footer={(
          <>
            <TactileButton type="button" variant="ghost" size="sm" disabled={saving} onClick={() => { clearDraft(); setItems([{ product_id: 0, qty: 1 }]); setCustomer(''); setNote(''); toast.info('Draft pesanan dihapus.'); }}>Hapus draft</TactileButton>
            <TactileButton type="button" variant="outline" disabled={saving} onClick={() => setCreateOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="orderForm" loading={saving}>Buat pesanan</TactileButton>
          </>
        )}
      >
        <form id="orderForm" onSubmit={submitOrder} noValidate>
          {formError ? <div className={styles.alert} role="alert">{formError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="oCustomer">Nama pelanggan</label>
              <input id="oCustomer" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nama pelanggan" />
            </div>
            <div className={styles.field}>
              <label htmlFor="oNote">Catatan</label>
              <input id="oNote" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opsional" />
            </div>
          </div>
          <div className={styles.itemsHead}>
            <span>Item pesanan</span>
            <TactileButton type="button" variant="outline" size="sm" onClick={() => setItems((prev) => [...prev, { product_id: 0, qty: 1 }])}>Tambah item</TactileButton>
          </div>
          <div className={styles.itemRows}>
            {items.map((it, idx) => {
              const p = productById.get(it.product_id);
              const subtotal = p ? (Number(p.price) || 0) * Math.max(0, Math.trunc(Number(it.qty) || 0)) : 0;
              return (
                <div key={idx} className={styles.itemRow}>
                  <div className={styles.field}>
                    <label className={styles.srOnly} htmlFor={`oProd-${idx}`}>Produk</label>
                    <select
                      id={`oProd-${idx}`}
                      value={it.product_id || ''}
                      onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, product_id: Number(e.target.value) || 0 } : r)))}
                    >
                      <option value="">— Pilih produk —</option>
                      {available.map((prod) => (
                        <option key={prod.id} value={prod.id}>{prod.name} · {prod.sku || '—'} · stok {Number(prod.stock) || 0} · {formatIDR(prod.price)}</option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.fieldQty}>
                    <label className={styles.srOnly} htmlFor={`oQty-${idx}`}>Jumlah</label>
                    <input
                      id={`oQty-${idx}`}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={it.qty}
                      onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.trunc(Number(e.target.value) || 0) } : r)))}
                    />
                  </div>
                  <div className={[styles.itemSubtotal, styles.mono].join(' ')}>{p ? formatIDR(subtotal) : '—'}</div>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title="Hapus item"
                    aria-label="Hapus item"
                    disabled={items.length <= 1}
                    onClick={() => {
                      if (items.length <= 1) { toast.info('Pesanan harus memiliki minimal satu item.'); return; }
                      setItems((prev) => prev.filter((_, i) => i !== idx));
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                  </button>
                </div>
              );
            })}
          </div>
          <p className={styles.preview} aria-live="polite">Total pesanan: <strong>{formatIDR(orderTotal)}</strong></p>
          <p className={styles.hint}>Draft tersimpan otomatis di browser ini dan dipulihkan saat dialog dibuka lagi.</p>
        </form>
      </Drawer>

      <Drawer
        open={detail !== null}
        onOpenChange={(open) => { if (!open && !patching) setDetail(null); }}
        title={detail ? `${detail.code || 'Pesanan'} · ${detail.customer || ''}` : 'Detail pesanan'}
        description={detail ? `Dibuat oleh ${detail.created_by || '—'}` : undefined}
        footer={detail ? (
          <>
            <TactileButton type="button" variant="outline" onClick={() => { const copy = detail; setDetail(null); openCreate(copy); }}>Duplikat</TactileButton>
            <TactileButton type="button" variant="outline" onClick={() => detail && printReceipt(detail)}>Cetak nota</TactileButton>
            {isAdmin && detail.status === 'pending' ? (
              <>
                <TactileButton type="button" variant="danger" loading={patching} onClick={() => setPendingCancel(detail)}>Batalkan</TactileButton>
                <TactileButton type="button" loading={patching} onClick={() => void patchStatus(detail.id, 'paid')}>Tandai lunas</TactileButton>
              </>
            ) : (
              <TactileButton type="button" variant="outline" onClick={() => setDetail(null)}>Tutup</TactileButton>
            )}
          </>
        ) : undefined}
      >
        {detail ? <OrderDetailBody order={detail} /> : null}
      </Drawer>

      <Modal
        open={pendingCancel !== null}
        onOpenChange={(open) => { if (!open && !patching) setPendingCancel(null); }}
        title="Batalkan pesanan?"
        description={pendingCancel ? `Pesanan ${pendingCancel.code} untuk ${pendingCancel.customer} akan dibatalkan.` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={patching} onClick={() => setPendingCancel(null)}>Kembali</TactileButton>
            <TactileButton type="button" variant="danger" loading={patching} onClick={() => pendingCancel && void patchStatus(pendingCancel.id, 'cancelled')}>Batalkan pesanan</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>Stok akan dikembalikan ke katalog dan pesanan ditandai dibatalkan.</p>
      </Modal>
    </div>
  );
}

function OrderDetailBody({ order }: { order: Order }) {
  const info = statusInfo(order.status);
  return (
    <div>
      <div className={styles.detailRow}><span className={styles.detailK}>Status</span><span className={[styles.tag, info.cls].join(' ')}>{info.label}</span></div>
      <div className={styles.detailRow}><span className={styles.detailK}>Pelanggan</span><span>{order.customer || '—'}</span></div>
      {order.note ? <div className={styles.detailRow}><span className={styles.detailK}>Catatan</span><span>{order.note}</span></div> : null}
      <div className={styles.detailRow}><span className={styles.detailK}>Dibuat oleh</span><span>{order.created_by || '—'} · {formatDateTime(order.created_at)}</span></div>
      <div className={styles.detailRow}><span className={styles.detailK}>Terakhir diubah</span><span>{formatDateTime(order.updated_at)}</span></div>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr><th scope="col">Produk</th><th scope="col" className={styles.num}>Harga</th><th scope="col" className={styles.num}>Jumlah</th><th scope="col" className={styles.num}>Subtotal</th></tr>
          </thead>
          <tbody>
            {(order.items || []).map((i, idx) => (
              <tr key={idx}>
                <td><strong>{i.product_name}</strong><small className={[styles.cellSub, styles.mono].join(' ')}>{i.sku || '—'}</small></td>
                <td className={[styles.num, styles.numCell].join(' ')}>{formatIDR(i.price)}</td>
                <td className={[styles.num, styles.numCell].join(' ')}>{Number(i.qty) || 0}</td>
                <td className={[styles.num, styles.numCell].join(' ')}>{formatIDR(i.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.detailTotal}>Total: <strong>{formatIDR(order.total)}</strong></p>
    </div>
  );
}

function printReceipt(order: Order) {
  const info = statusInfo(order.status);
  const rows = (order.items || []).map((i) => `<tr>
    <td>${escapeHtml(i.product_name)}<span class="sku">${escapeHtml(i.sku || '-')}</span></td>
    <td class="num">${Number(i.qty) || 0}</td>
    <td class="num">${escapeHtml(formatIDR(i.price))}</td>
    <td class="num">${escapeHtml(formatIDR(i.subtotal))}</td>
  </tr>`).join('');
  const note = order.note ? `<p class="note"><strong>Catatan:</strong> ${escapeHtml(order.note)}</p>` : '';
  const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>Nota ${escapeHtml(order.code || 'Pesanan')}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #111; margin: 0; font-size: 12px; }
  .nota { max-width: 640px; margin: 0 auto; }
  .nota-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
  .nota-brand { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .nota-brand small { display: block; font-weight: 400; font-size: 11px; color: #444; margin-top: 2px; }
  .nota-title { text-align: right; }
  .nota-title strong { font-size: 14px; display: block; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 14px; }
  .meta div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #bbb; padding: 3px 0; }
  .meta span:first-child { color: #444; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { padding: 6px 4px; border-bottom: 1px solid #ccc; text-align: left; vertical-align: top; }
  th { border-bottom: 1.5px solid #111; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .num { text-align: right; white-space: nowrap; }
  .sku { display: block; color: #555; font-size: 10.5px; }
  .total { display: flex; justify-content: flex-end; gap: 16px; font-size: 14px; font-weight: 700; border-top: 2px solid #111; padding-top: 8px; margin-top: 4px; }
  .note { margin: 10px 0 0; padding: 8px 10px; border: 1px solid #ccc; border-radius: 6px; font-size: 11px; color: #333; }
  .foot { margin-top: 18px; text-align: center; color: #555; font-size: 11px; }
</style></head>
<body><div class="nota">
  <div class="nota-head">
    <div class="nota-brand">Katalog Batik<small>Nota penjualan</small></div>
    <div class="nota-title"><strong>${escapeHtml(order.code || 'Pesanan')}</strong><span>${escapeHtml(formatDateTime(order.created_at))}</span></div>
  </div>
  <div class="meta">
    <div><span>Pelanggan</span><span>${escapeHtml(order.customer || '-')}</span></div>
    <div><span>Status</span><span>${escapeHtml(info.label)}</span></div>
    <div><span>Kasir</span><span>${escapeHtml(order.created_by || '-')}</span></div>
    <div><span>Terakhir diubah</span><span>${escapeHtml(formatDateTime(order.updated_at))}</span></div>
  </div>
  <table>
    <thead><tr><th>Produk</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="total"><span>Total</span><span>${escapeHtml(formatIDR(order.total))}</span></div>
  ${note}
  <p class="foot">Terima kasih telah berbelanja di Katalog Batik.</p>
</div></body></html>`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const cleanup = () => { if (iframe.parentNode) iframe.remove(); };
  const win = iframe.contentWindow;
  if (!win) { cleanup(); return; }
  const doc = win.document;
  doc.open();
  doc.write(html);
  doc.close();
  let printed = false;
  const trigger = () => {
    if (printed || !iframe.parentNode) return;
    printed = true;
    try {
      win.addEventListener('afterprint', () => setTimeout(cleanup, 200), { once: true });
      win.focus();
      win.print();
      setTimeout(cleanup, 2000);
    } catch {
      cleanup();
    }
  };
  setTimeout(trigger, 50);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
