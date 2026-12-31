import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Product, ProductInput, ProductPage, StockEvent } from '../../lib/types';
import { formatDateTime, formatIDR, formatNumber, formatPercent, marginPercent, motifClass, productValue, statusOf } from '../../lib/format';
import { useProductStockEvents } from '../../lib/stockEvents';
import { Drawer, Modal, SlidingTabs, StockFlash, SmoothExpand, TactileButton, WarmSkeleton } from '../../components/motion';
import styles from './ProductsPage.module.css';

type ProductsPageProps = {
  canWrite: boolean;
  canDelete: boolean;
  // Deep link dari Ringkasan (#/products/{id}): bila produk ada di halaman
  // katalog berjalan, Drawer ubah dibuka otomatis sekali.
  focusProductId?: number | null;
};

type StatusFilter = '' | 'ok' | 'low' | 'out';

const PAGE_SIZE = 20;

function emptyForm(p?: Product | null): ProductInput {
  if (!p) {
    return { sku: '', name: '', motif: '', category: '', material: '', origin: '', supplier: '', description: '', price: 0, cost: 0, stock: 0, min_stock: 5, version: 0 };
  }
  return {
    sku: p.sku || '', name: p.name || '', motif: p.motif || '', category: p.category || '',
    material: p.material || '', origin: p.origin || '', supplier: p.supplier || '',
    description: p.description || '', price: p.price || 0, cost: p.cost || 0,
    stock: p.stock || 0, min_stock: p.min_stock || 0, version: p.version || 0,
  };
}

export function ProductsPage({ canWrite, canDelete, focusProductId }: ProductsPageProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [motif, setMotif] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [page, setPage] = useState(1);
  const [pageData, setPageData] = useState<ProductPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductInput>(() => emptyForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const seqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 280);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, category, motif, status]);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    const qs = new URLSearchParams();
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (category) qs.set('category', category);
    if (motif) qs.set('motif', motif);
    if (status) qs.set('status', status);
    qs.set('sort', 'name');
    qs.set('dir', 'asc');
    qs.set('page', String(page));
    qs.set('page_size', String(PAGE_SIZE));
    try {
      const res = await api<ProductPage>(`/api/products?${qs.toString()}`);
      if (seq !== seqRef.current) return;
      setPageData(res);
      setError('');
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat produk.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [debouncedSearch, category, motif, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const onStock = useCallback((ev: StockEvent) => {
    setPageData((prev) => {
      if (!prev) return prev;
      let changed = false;
      const next = prev.products.map((p) => {
        if (p.id === ev.product_id && p.stock !== ev.stock) {
          changed = true;
          return { ...p, stock: ev.stock };
        }
        return p;
      });
      return changed ? { ...prev, products: next } : prev;
    });
  }, []);

  useProductStockEvents(onStock);

  const products = pageData?.products ?? [];
  const categories = pageData?.categories ?? [];
  const motifs = pageData?.motifs ?? [];
  const total = pageData?.total ?? 0;
  const totalPages = pageData?.total_pages ?? 1;

  const counts = useMemo(() => {
    // Hitung status dari halaman server yang sedang tampil (bukan total DB).
    const c = { all: total, ok: 0, low: 0, out: 0 };
    for (const p of products) c[statusOf(p).key] += 1;
    return c;
  }, [products, total]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setFormError('');
    setDrawerOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm(emptyForm(p));
    setFormError('');
    setDrawerOpen(true);
  };

  // Deep link Ringkasan: buka Drawer ubah sekali bila produk ada di halaman berjalan.
  const focusHandledRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusProductId || !canWrite || drawerOpen) return;
    if (focusHandledRef.current === focusProductId) return;
    const target = products.find((p) => p.id === focusProductId);
    if (target) {
      focusHandledRef.current = focusProductId;
      openEdit(target);
    }
  }, [focusProductId, canWrite, drawerOpen, products]);

  const setField = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    if (!form.name.trim()) return setFormError('Nama produk wajib diisi.');
    if (!form.category.trim()) return setFormError('Kategori wajib diisi.');
    if (form.price < 0 || form.cost < 0 || form.stock < 0 || form.min_stock < 0) {
      return setFormError('Nilai numerik tidak boleh negatif.');
    }
    setSaving(true);
    try {
      if (editing) {
        await api<Product>(`/api/products/${editing.id}`, { method: 'PUT', body: form });
        setNotice(`Produk “${form.name}” diperbarui.`);
      } else {
        await api<Product>('/api/products', { method: 'POST', body: form });
        setNotice(`Produk “${form.name}” ditambahkan.`);
      }
      setDrawerOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api(`/api/products/${pendingDelete.id}`, { method: 'DELETE' });
      setNotice(`Produk “${pendingDelete.name}” dihapus.`);
      setPendingDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus produk.');
    } finally {
      setDeleting(false);
    }
  };

  const margin = marginPercent(form);
  const marginStock = (Number(form.price) || 0) * (Number(form.stock) || 0);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Inventaris</p>
          <h1 className={styles.title}>Katalog Produk</h1>
          <p className={styles.sub}>
            {loading && !pageData ? 'Memuat katalog…' : `${formatNumber(total)} produk${status ? ` · status ${status}` : ''}${debouncedSearch ? ` · “${debouncedSearch}”` : ''}`}
          </p>
        </div>
        {canWrite ? (
          <TactileButton type="button" onClick={openCreate}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Tambah produk
          </TactileButton>
        ) : null}
      </div>

      {notice ? (
        <div className={styles.success} role="status">{notice}</div>
      ) : null}
      {error ? (
        <div className={styles.alert} role="alert">
          <span>{error}</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
        </div>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input
            type="search"
            aria-label="Cari produk"
            placeholder="Cari nama, SKU, motif, supplier…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label className={styles.selectField}>
          <span>Kategori</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter kategori">
            <option value="">Semua kategori</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className={styles.selectField}>
          <span>Motif</span>
          <select value={motif} onChange={(e) => setMotif(e.target.value)} aria-label="Filter motif">
            <option value="">Semua motif</option>
            {motifs.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <SlidingTabs
          ariaLabel="Filter status stok"
          value={status}
          onValueChange={(v) => setStatus(v as StatusFilter)}
          items={[
            { value: '', label: 'Semua', count: counts.all },
            { value: 'ok', label: 'Tersedia', count: counts.ok },
            { value: 'low', label: 'Menipis', count: counts.low },
            { value: 'out', label: 'Habis', count: counts.out },
          ]}
        />
      </div>

      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Produk</th>
                <th scope="col">SKU</th>
                <th scope="col">Motif</th>
                <th scope="col" className={styles.num}>Harga</th>
                <th scope="col" className={styles.num}>Stok</th>
                <th scope="col">Status</th>
                <th scope="col"><span className={styles.srOnly}>Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {loading && !pageData ? (
                <tr><td colSpan={7}><WarmSkeleton lines={4} /></td></tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className={styles.empty}>
                      <div className={styles.emptyIco} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></svg>
                      </div>
                      <strong>Tidak ada produk yang cocok</strong>
                      <p>Coba longgarkan kata kunci atau filter di atas.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const expanded = expandedId === p.id;
                  return (
                    <FragmentRow
                      key={p.id}
                      product={p}
                      expanded={expanded}
                      canWrite={canWrite}
                      canDelete={canDelete}
                      onToggle={() => setExpandedId(expanded ? null : p.id)}
                      onEdit={() => openEdit(p)}
                      onDelete={() => setPendingDelete(p)}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {pageData ? (
          <div className={styles.pager}>
            <span className={styles.pagerInfo}>
              Halaman {formatNumber(pageData.page)} dari {formatNumber(Math.max(1, totalPages))} · {formatNumber(total)} produk
            </span>
            <div className={styles.pagerBtns}>
              <TactileButton type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((n) => Math.max(1, n - 1))}>Sebelumnya</TactileButton>
              <TactileButton type="button" variant="outline" size="sm" disabled={page >= totalPages || loading} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Berikutnya</TactileButton>
            </div>
          </div>
        ) : null}
      </div>

      <Drawer
        open={drawerOpen}
        onOpenChange={(open) => { if (!saving) setDrawerOpen(open); }}
        title={editing ? 'Ubah produk' : 'Tambah produk'}
        description={editing ? `Ubah produk · ${editing.sku || 'tanpa SKU'}` : 'Inventaris · produk baru'}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={saving} onClick={() => setDrawerOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="productForm" loading={saving}>{editing ? 'Simpan perubahan' : 'Simpan produk'}</TactileButton>
          </>
        )}
      >
        <form id="productForm" onSubmit={save} noValidate>
          {formError ? <div className={styles.alert} role="alert">{formError}</div> : null}
          <div className={styles.formGrid}>
            <Field label="Nama produk" required>
              <input value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="mis. Batik Mega Mendung Biru" />
            </Field>
            <Field label="SKU" hint={editing ? undefined : 'Otomatis jika kosong'}>
              <input value={form.sku} onChange={(e) => setField('sku', e.target.value)} className={styles.mono} placeholder={editing ? '' : 'Otomatis jika kosong'} />
            </Field>
            <Field label="Kategori" required>
              <input value={form.category} onChange={(e) => setField('category', e.target.value)} placeholder="mis. Kemeja" list="catList" />
            </Field>
            <Field label="Motif">
              <input value={form.motif} onChange={(e) => setField('motif', e.target.value)} placeholder="mis. Kawung" list="motifList" />
            </Field>
            <Field label="Bahan">
              <input value={form.material} onChange={(e) => setField('material', e.target.value)} placeholder="mis. Katun primissima" />
            </Field>
            <Field label="Asal">
              <input value={form.origin} onChange={(e) => setField('origin', e.target.value)} placeholder="mis. Solo" />
            </Field>
            <Field label="Supplier">
              <input value={form.supplier} onChange={(e) => setField('supplier', e.target.value)} placeholder="Nama pemasok" />
            </Field>
            <Field label="Harga jual (Rp)">
              <input type="number" min={0} step={1} value={form.price} onChange={(e) => setField('price', Number(e.target.value) || 0)} className={styles.numInput} />
            </Field>
            <Field label="Harga pokok (Rp)">
              <input type="number" min={0} step={1} value={form.cost} onChange={(e) => setField('cost', Number(e.target.value) || 0)} className={styles.numInput} />
            </Field>
            <Field label="Stok">
              <input type="number" min={0} step={1} value={form.stock} onChange={(e) => setField('stock', Number(e.target.value) || 0)} className={styles.numInput} />
            </Field>
            <Field label="Stok minimum">
              <input type="number" min={0} step={1} value={form.min_stock} onChange={(e) => setField('min_stock', Number(e.target.value) || 0)} className={styles.numInput} />
            </Field>
          </div>
          <div className={styles.fullField}>
            <Field label="Deskripsi">
              <textarea rows={4} value={form.description} onChange={(e) => setField('description', e.target.value)} placeholder="Catatan produk (maks. 500 karakter)" />
            </Field>
          </div>
          <datalist id="catList">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
          <datalist id="motifList">
            {motifs.map((m) => <option key={m} value={m} />)}
          </datalist>
          <p className={styles.marginHint} aria-live="polite">
            {Number(form.price) <= 0
              ? 'Isi harga jual untuk melihat proyeksi margin.'
              : Number(form.cost) <= 0
                ? <>Harga pokok belum diisi — potensi margin kotor <b>{formatIDR(marginStock)}</b> untuk {formatNumber(form.stock)} unit.</>
                : <>Margin per unit <b>{formatIDR(Number(form.price) - Number(form.cost))}</b> ({formatPercent(margin, 1)}) · potensi margin stok <b>{formatIDR(marginStock)}</b>.</>}
          </p>
        </form>
      </Drawer>

      <Modal
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}
        title="Hapus produk?"
        description={pendingDelete ? `“${pendingDelete.name}” akan dihapus permanen dari katalog.` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={deleting} onClick={() => setPendingDelete(null)}>Batal</TactileButton>
            <TactileButton type="button" variant="danger" loading={deleting} onClick={() => void confirmDelete()}>Hapus permanen</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>
          Tindakan ini tidak dapat dibatalkan. Stok dan riwayat terkait produk ini akan ikut terhapus dari katalog aktif.
        </p>
        {pendingDelete ? (
          <p className={styles.deleteMeta}>
            SKU <span className={styles.mono}>{pendingDelete.sku || '—'}</span> · Stok {formatNumber(pendingDelete.stock)} · {formatIDR(pendingDelete.price)}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div className={styles.field}>
      <label>{label}{required ? <span className={styles.req} aria-hidden="true"> *</span> : null}</label>
      {children}
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </div>
  );
}

function FragmentRow({
  product: p,
  expanded,
  canWrite,
  canDelete,
  onToggle,
  onEdit,
  onDelete,
}: {
  product: Product;
  expanded: boolean;
  canWrite: boolean;
  canDelete: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const st = statusOf(p);
  return (
    <>
      <tr data-row-id={p.id}>
        <td>
          <div className={styles.prodCell}>
            <span className={[styles.swatch, motifClass(p.motif)].join(' ')} aria-hidden="true" />
            <div className={styles.prodMain}>
              <button type="button" className={styles.prodNameBtn} onClick={onToggle} aria-expanded={expanded}>{p.name}</button>
              <div className={styles.subLine}>{[p.category, p.material].filter(Boolean).join(' · ') || '—'}</div>
            </div>
          </div>
        </td>
        <td><span className={styles.mono}>{p.sku || '—'}</span></td>
        <td>{p.motif || '—'}</td>
        <td className={styles.numCell}>{formatIDR(p.price)}</td>
        <td className={styles.numCell}>
          <StockFlash value={p.stock}>{formatNumber(p.stock)}</StockFlash>
        </td>
        <td><span className={[styles.badge, styles[`badge-${st.key}`]].join(' ')}>{st.label}</span></td>
        <td className={styles.actions}>
          <button type="button" className={styles.iconBtn} onClick={onToggle} aria-expanded={expanded} aria-label={`Detail ${p.name}`} title="Detail">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" style={{ transform: expanded ? 'rotate(45deg)' : undefined, transformOrigin: 'center', transition: 'transform 140ms' }} /></svg>
          </button>
          {canWrite ? (
            <button type="button" className={styles.iconBtn} onClick={onEdit} aria-label={`Ubah ${p.name}`} title="Ubah">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" className={styles.iconBtnDanger} onClick={onDelete} aria-label={`Hapus ${p.name}`} title="Hapus">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
            </button>
          ) : null}
        </td>
      </tr>
      <tr className={expanded ? undefined : styles.detailRowHidden} aria-hidden={!expanded || undefined}>
        <td colSpan={7} className={styles.detailCell}>
          <SmoothExpand open={expanded}>
            <div className={styles.detailGrid}>
              <DetailItem label="Supplier" value={p.supplier || '—'} />
              <DetailItem label="Asal" value={p.origin || '—'} />
              <DetailItem label="Harga pokok" value={formatIDR(p.cost)} />
              <DetailItem label="Stok minimum" value={formatNumber(p.min_stock)} />
              <DetailItem label="Nilai stok" value={formatIDR(productValue(p))} />
              <DetailItem label="Terakhir diubah" value={formatDateTime(p.updated_at)} />
              <div className={styles.detailWide}>
                <span className={styles.detailLabel}>Deskripsi</span>
                <p className={styles.detailValue}>{p.description || '—'}</p>
              </div>
              {p.locations && p.locations.length > 0 ? (
                <div className={styles.detailWide}>
                  <span className={styles.detailLabel}>Stok per lokasi</span>
                  <p className={styles.detailValue}>
                    {p.locations.map((l) => `${l.location_name || `#${l.location_id ?? ''}`}: ${formatNumber(l.stock)}`).join(' · ')}
                  </p>
                </div>
              ) : null}
            </div>
          </SmoothExpand>
        </td>
      </tr>
    </>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className={styles.detailLabel}>{label}</span>
      <p className={styles.detailValue}>{value}</p>
    </div>
  );
}
