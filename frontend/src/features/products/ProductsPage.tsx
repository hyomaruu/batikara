import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Movement, Product, ProductInput, ProductPage, StockEvent } from '../../lib/types';
import {
  downloadCSV, formatDate, formatDateTime, formatIDR, formatNumber, formatPercent,
  marginPercent, motifClass, movementClass, movementTypeLabel, parseCSV, parseLooseInt,
  productValue, signedDelta, statusOf,
} from '../../lib/format';
import { useProductStockEvents } from '../../lib/stockEvents';
import { useToast } from '../../components/shell/Toast';
import { Drawer, Modal, SlidingTabs, StockFlash, SmoothExpand, TactileButton, WarmSkeleton } from '../../components/motion';
import styles from './ProductsPage.module.css';

type ProductsPageProps = {
  canWrite: boolean;
  canDelete: boolean;
  isAdmin?: boolean;
  // Deep link Ringkasan (#/products/{id}): action 'detail' | 'edit' | 'stock' | 'new' | null.
  focusProductId?: number | null;
  focusAction?: 'detail' | 'edit' | 'stock' | 'new' | null;
  movements?: Movement[];
  onDataChanged?: () => void;
};

type StatusFilter = '' | 'ok' | 'low' | 'out';
type SortKey = 'name' | 'category' | 'motif' | 'price' | 'stock' | 'value' | 'updated_at';
type DisplayMode = 'table' | 'grid';

const PAGE_SIZES = [5, 10, 25, 50, 100];
const DRAFT_KEY = 'kb-product-draft';
const PREFS_KEY = 'kb-prefs';
const IMPORT_ALIASES: Record<string, string[]> = {
  name: ['nama', 'name', 'namaproduk', 'product', 'produk'],
  sku: ['sku', 'kode', 'kodesku', 'kodebarang'],
  motif: ['motif'],
  category: ['kategori', 'category', 'jenis'],
  material: ['bahan', 'material'],
  origin: ['asal', 'asaldaerah', 'origin'],
  supplier: ['supplier', 'pemasok'],
  description: ['deskripsi', 'description', 'keterangan', 'catatan'],
  price: ['harga', 'hargajual', 'price'],
  cost: ['hargapokok', 'hpp', 'cost', 'modal', 'hargabeli'],
  stock: ['stok', 'stock', 'jumlah', 'qty'],
  min_stock: ['stokmin', 'stokminimum', 'minstock', 'minstok', 'minimum'],
};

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

function productPayload(p: Product, overrides: Partial<ProductInput> = {}): ProductInput {
  return {
    sku: p.sku || '', name: p.name || '', motif: p.motif || '', category: p.category || '',
    material: p.material || '', origin: p.origin || '', supplier: p.supplier || '',
    description: p.description || '', price: Number(p.price) || 0, cost: Number(p.cost) || 0,
    stock: Number(p.stock) || 0, min_stock: Number(p.min_stock) || 0,
    ...(p.version ? { version: p.version } : {}),
    ...overrides,
  };
}

function todayStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const EXPORT_HEADER = ['SKU', 'Nama', 'Motif', 'Kategori', 'Bahan', 'Asal', 'Supplier', 'Harga', 'Harga Pokok', 'Stok', 'Stok Minimum', 'Nilai Stok', 'Deskripsi'];

function exportProductsCSV(list: Product[], filename?: string): boolean {
  if (!list.length) return false;
  const rows = list.map((p) => [
    p.sku || '', p.name || '', p.motif || '', p.category || '', p.material || '',
    p.origin || '', p.supplier || '', Number(p.price) || 0, Number(p.cost) || 0,
    Number(p.stock) || 0, Number(p.min_stock) || 0,
    (Number(p.price) || 0) * (Number(p.stock) || 0), p.description || '',
  ]);
  downloadCSV(filename || `katalog-batik-${todayStamp()}.csv`, EXPORT_HEADER, rows);
  return true;
}

function readPrefs(): { sortKey: SortKey; sortDir: 'asc' | 'desc'; pageSize: number; display: DisplayMode } {
  const fallback = { sortKey: 'name' as SortKey, sortDir: 'asc' as const, pageSize: 10, display: 'table' as DisplayMode };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as { sort?: { key?: string; dir?: string }; pageSize?: number; display?: string };
    const keys: SortKey[] = ['name', 'category', 'motif', 'price', 'stock', 'value', 'updated_at'];
    const sortKey = p?.sort?.key && keys.includes(p.sort.key as SortKey) ? (p.sort.key as SortKey) : fallback.sortKey;
    const sortDir = p?.sort?.dir === 'desc' ? 'desc' : 'asc';
    const pageSize = p?.pageSize && PAGE_SIZES.includes(p.pageSize) ? p.pageSize : fallback.pageSize;
    const display = p?.display === 'grid' ? 'grid' : 'table';
    return { sortKey, sortDir, pageSize, display };
  } catch {
    return fallback;
  }
}

function savePrefs(sortKey: SortKey, sortDir: 'asc' | 'desc', pageSize: number, display: DisplayMode) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sort: { key: sortKey, dir: sortDir }, pageSize, display }));
  } catch {
    /* abaikan */
  }
}

type ProductDraft = { editingId: number | null; values: Record<string, string>; savedAt: number };

function readDraft(): ProductDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as ProductDraft;
    if (!d || typeof d !== 'object' || !d.values) return null;
    return d;
  } catch {
    return null;
  }
}

export function ProductsPage({ canWrite, canDelete, isAdmin = false, focusProductId, focusAction, movements = [], onDataChanged }: ProductsPageProps) {
  const toast = useToast();
  const admin = isAdmin || canDelete;

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [motif, setMotif] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [debPrice, setDebPrice] = useState({ min: '', max: '' });
  const [initialPrefs] = useState(readPrefs);
  const [sortKey, setSortKey] = useState<SortKey>(initialPrefs.sortKey);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialPrefs.sortDir);
  const [pageSize, setPageSize] = useState(initialPrefs.pageSize);
  const [display, setDisplay] = useState<DisplayMode>(initialPrefs.display);
  const [page, setPage] = useState(1);
  const [pageData, setPageData] = useState<ProductPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductInput>(() => emptyForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  const [restockProduct, setRestockProduct] = useState<Product | null>(null);
  const [restockMode, setRestockMode] = useState<'in' | 'out' | 'set'>('in');
  const [restockQty, setRestockQty] = useState('');
  const [restockNote, setRestockNote] = useState('');
  const [restockError, setRestockError] = useState('');
  const [restockBusy, setRestockBusy] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [pendingBulkDelete, setPendingBulkDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [bulkPriceMode, setBulkPriceMode] = useState<'percent' | 'nominal'>('percent');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [bulkPriceError, setBulkPriceError] = useState('');
  const [bulkPriceBusy, setBulkPriceBusy] = useState(false);

  const [bulkCatOpen, setBulkCatOpen] = useState(false);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkCatError, setBulkCatError] = useState('');
  const [bulkCatBusy, setBulkCatBusy] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<{ kind: '' | 'ok' | 'warn' | 'err'; text: string; details: string[] }>({ kind: '', text: '', details: [] });
  const [importBusy, setImportBusy] = useState(false);

  const seqRef = useRef(0);
  const focusHandledRef = useRef<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 140);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => setDebPrice({ min: priceMin.trim(), max: priceMax.trim() }), 180);
    return () => clearTimeout(t);
  }, [priceMin, priceMax]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, category, motif, status, debPrice, sortKey, sortDir, pageSize]);

  useEffect(() => {
    savePrefs(sortKey, sortDir, pageSize, display);
  }, [sortKey, sortDir, pageSize, display]);

  const hasPriceFilter = debPrice.min !== '' || debPrice.max !== '';

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    const qs = new URLSearchParams();
    if (debouncedSearch) qs.set('search', debouncedSearch);
    if (category) qs.set('category', category);
    if (motif) qs.set('motif', motif);
    if (status) qs.set('status', status);
    qs.set('sort', sortKey);
    qs.set('dir', sortDir);
    qs.set('page', String(page));
    qs.set('page_size', String(pageSize));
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
  }, [debouncedSearch, category, motif, status, sortKey, sortDir, page, pageSize]);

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

  const serverProducts = pageData?.products ?? [];
  const categories = pageData?.categories ?? [];
  const motifs = pageData?.motifs ?? [];

  // Filter harga lokal persis v1: server tidak mengenalnya, jadi saring halaman berjalan.
  const visibleProducts = useMemo(() => {
    if (!hasPriceFilter) return serverProducts;
    const min = debPrice.min === '' ? null : Number(debPrice.min);
    const max = debPrice.max === '' ? null : Number(debPrice.max);
    return serverProducts.filter((p) => {
      const price = Number(p.price) || 0;
      if (min !== null && Number.isFinite(min) && price < min) return false;
      if (max !== null && Number.isFinite(max) && price > max) return false;
      return true;
    });
  }, [serverProducts, hasPriceFilter, debPrice]);

  const total = hasPriceFilter ? visibleProducts.length : pageData?.total ?? 0;
  const totalPages = hasPriceFilter ? Math.max(1, Math.ceil(visibleProducts.length / pageSize)) : pageData?.total_pages ?? 1;
  const displayProducts = hasPriceFilter
    ? visibleProducts.slice((page - 1) * pageSize, page * pageSize)
    : visibleProducts;

  const counts = useMemo(() => {
    // Hitung status dari data halaman server sebelum filter harga lokal.
    const c = { all: pageData?.total ?? 0, ok: 0, low: 0, out: 0 };
    for (const p of serverProducts) c[statusOf(p).key] += 1;
    return c;
  }, [serverProducts, pageData]);

  const visibleIds = displayProducts.map((p) => p.id);
  const selectedProducts = useMemo(
    () => serverProducts.filter((p) => selected.has(p.id)),
    [serverProducts, selected],
  );
  const onPageSelected = visibleIds.filter((id) => selected.has(id)).length;

  const patchLocalProduct = useCallback((id: number, patch: Partial<Product>) => {
    setPageData((prev) => {
      if (!prev) return prev;
      let changed = false;
      const next = prev.products.map((p) => {
        if (p.id === id) {
          changed = true;
          return { ...p, ...patch };
        }
        return p;
      });
      return changed ? { ...prev, products: next } : prev;
    });
  }, []);

  const resetFilters = () => {
    setSearch('');
    setCategory('');
    setMotif('');
    setStatus('');
    setPriceMin('');
    setPriceMax('');
    setPage(1);
  };

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      const descFirst: SortKey[] = ['price', 'stock', 'value', 'updated_at'];
      setSortKey(key);
      setSortDir(descFirst.includes(key) ? 'desc' : 'asc');
    }
  };

  const persistDraft = useCallback((next: ProductInput, editingId: number | null) => {
    const values: Record<string, string> = {
      pSku: next.sku || '', pName: next.name || '', pMotif: next.motif || '',
      pCategory: next.category || '', pMaterial: next.material || '', pOrigin: next.origin || '',
      pSupplier: next.supplier || '', pDescription: next.description || '',
      pPrice: String(next.price ?? 0), pCost: String(next.cost ?? 0),
      pStock: String(next.stock ?? 0), pMinStock: String(next.min_stock ?? 0),
    };
    const hasContent = Object.values(values).some((v) => v.trim() !== '' && v !== '0');
    try {
      if (!hasContent) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ editingId, values, savedAt: Date.now() }));
    } catch {
      /* abaikan */
    }
  }, []);

  const clearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* abaikan */
    }
  };

  const applyDraft = (base: ProductInput, forId: number | null): ProductInput => {
    const draft = readDraft();
    if (!draft || (draft.editingId ?? null) !== forId) return base;
    const v = draft.values;
    return {
      ...base,
      sku: v.pSku ?? base.sku, name: v.pName ?? base.name, motif: v.pMotif ?? base.motif,
      category: v.pCategory ?? base.category, material: v.pMaterial ?? base.material,
      origin: v.pOrigin ?? base.origin, supplier: v.pSupplier ?? base.supplier,
      description: v.pDescription ?? base.description,
      price: v.pPrice !== undefined ? Math.trunc(Number(v.pPrice) || 0) : base.price,
      cost: v.pCost !== undefined ? Math.trunc(Number(v.pCost) || 0) : base.cost,
      stock: v.pStock !== undefined ? Math.trunc(Number(v.pStock) || 0) : base.stock,
      min_stock: v.pMinStock !== undefined ? Math.trunc(Number(v.pMinStock) || 0) : base.min_stock,
    };
  };

  const openCreate = () => {
    setEditing(null);
    setForm(applyDraft(emptyForm(), null));
    setFormError('');
    setDrawerOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm(applyDraft(emptyForm(p), p.id));
    setFormError('');
    setDrawerOpen(true);
  };

  const openDetail = (p: Product) => setDetailProduct(p);

  const openRestock = (p: Product) => {
    setRestockProduct(p);
    setRestockMode('in');
    setRestockQty('');
    setRestockNote('');
    setRestockError('');
  };

  // Deep link: #/products/{id} (detail) | ?action=stock (restok) | ?action=new (form baru).
  useEffect(() => {
    const key = `${focusProductId ?? ''}:${focusAction ?? ''}`;
    if (focusHandledRef.current === key) return;
    if (focusAction === 'new') {
      if (!canWrite) return;
      focusHandledRef.current = key;
      openCreate();
      return;
    }
    if (!focusProductId) return;
    const target = serverProducts.find((p) => p.id === focusProductId);
    if (!target) return;
    if (focusAction === 'stock') {
      if (!canWrite) return;
      focusHandledRef.current = key;
      openRestock(target);
    } else if (focusAction === 'detail') {
      focusHandledRef.current = key;
      setDetailProduct(target);
    } else {
      if (!canWrite) return;
      focusHandledRef.current = key;
      openEdit(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusProductId, focusAction, canWrite, serverProducts]);

  const setField = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => persistDraft(next, editing?.id ?? null), 250);
      return next;
    });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFormError('');
    if (!form.name.trim()) return setFormError('Nama produk wajib diisi.');
    if (!form.category.trim()) return setFormError('Kategori wajib diisi.');
    if (form.price < 0 || form.cost < 0 || form.stock < 0 || form.min_stock < 0) {
      return setFormError('Harga, stok, dan stok minimum tidak boleh negatif.');
    }

    const wasEdit = editing !== null;
    const snapshot = pageData ? pageData.products.map((p) => ({ ...p })) : null;
    if (wasEdit && editing) {
      patchLocalProduct(editing.id, { ...form, name: form.name.trim(), category: form.category.trim() });
    }

    setSaving(true);
    try {
      if (wasEdit && editing) {
        const saved = await api<Product>(`/api/products/${editing.id}`, { method: 'PUT', body: form });
        clearDraft();
        setDrawerOpen(false);
        setNotice(`Produk “${saved?.name || form.name}” diperbarui.`);
      } else {
        const saved = await api<Product>('/api/products', { method: 'POST', body: form });
        clearDraft();
        setDrawerOpen(false);
        resetFilters();
        setPage(1);
        setNotice(`Produk “${saved?.name || form.name}” ditambahkan.`);
      }
      await load();
      onDataChanged?.();
    } catch (err) {
      if (snapshot) {
        setPageData((prev) => (prev ? { ...prev, products: snapshot } : prev));
      }
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const restockCalc = useMemo(() => {
    if (!restockProduct) return { valid: false, msg: 'Pilih produk terlebih dahulu.', delta: 0, after: 0, qty: 0 };
    const stock = Number(restockProduct.stock) || 0;
    const raw = restockQty.trim();
    if (raw === '') return { valid: false, msg: 'Masukkan jumlah untuk melihat perubahan stok.', delta: 0, after: stock, qty: 0 };
    const qty = Number(raw);
    if (!Number.isFinite(qty) || !Number.isInteger(qty)) return { valid: false, msg: 'Jumlah harus berupa bilangan bulat.', delta: 0, after: stock, qty: 0 };
    if (qty < 0) return { valid: false, msg: 'Jumlah tidak boleh negatif.', delta: 0, after: stock, qty };
    if (restockMode === 'in') {
      if (qty <= 0) return { valid: false, msg: 'Jumlah masuk harus lebih dari 0.', delta: 0, after: stock, qty };
      return { valid: true, msg: '', delta: qty, after: stock + qty, qty };
    }
    if (restockMode === 'out') {
      if (qty <= 0) return { valid: false, msg: 'Jumlah keluar harus lebih dari 0.', delta: 0, after: stock, qty };
      if (qty > stock) return { valid: false, msg: `Melebihi stok saat ini (${formatNumber(stock)} unit).`, delta: 0, after: stock, qty };
      return { valid: true, msg: '', delta: -qty, after: stock - qty, qty };
    }
    const delta = qty - stock;
    if (delta === 0) return { valid: false, msg: 'Stok baru sama dengan stok saat ini.', delta: 0, after: stock, qty };
    return { valid: true, msg: '', delta, after: qty, qty };
  }, [restockProduct, restockMode, restockQty]);

  const submitRestock = async (event: FormEvent) => {
    event.preventDefault();
    if (restockBusy || !restockProduct) return;
    if (!restockCalc.valid) {
      setRestockError(restockCalc.msg);
      return;
    }
    let noteText = restockNote.trim();
    if (!noteText && restockMode === 'set') noteText = `Penyesuaian stok menjadi ${formatNumber(restockCalc.qty)} unit`;
    const beforeStock = Number(restockProduct.stock) || 0;
    const version = restockProduct.version || 0;
    patchLocalProduct(restockProduct.id, { stock: restockCalc.after });
    setRestockBusy(true);
    setRestockError('');
    try {
      const body: Record<string, unknown> = { delta: restockCalc.delta, note: noteText };
      if (version) body.version = version;
      const updated = await api<Product>(`/api/products/${restockProduct.id}/stock`, { method: 'POST', body });
      setRestockProduct(null);
      toast.success(`Stok “${updated?.name || restockProduct.name}” kini ${formatNumber(updated?.stock ?? restockCalc.after)} unit.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      patchLocalProduct(restockProduct.id, { stock: beforeStock });
      setRestockError(err instanceof ApiError ? err.message : 'Gagal menyimpan perubahan stok.');
    } finally {
      setRestockBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api(`/api/products/${pendingDelete.id}`, { method: 'DELETE' });
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(pendingDelete.id);
        return next;
      });
      setNotice(`Produk “${pendingDelete.name}” dihapus.`);
      setPendingDelete(null);
      await load();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus produk.');
    } finally {
      setDeleting(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (deleting || !selectedProducts.length) return;
    setDeleting(true);
    let done = 0;
    try {
      for (const p of selectedProducts) {
        await api(`/api/products/${p.id}`, { method: 'DELETE' });
        done++;
      }
      setSelected(new Set());
      setPendingBulkDelete(false);
      setNotice(`${done} produk dihapus.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setSelected(new Set());
      setPendingBulkDelete(false);
      setError(`${done > 0 ? `${done} produk sempat terhapus. ` : ''}${err instanceof ApiError ? err.message : 'Gagal menghapus produk.'}`);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelect = (id: number, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleSelectAll = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) visibleIds.forEach((id) => next.add(id));
      else visibleIds.forEach((id) => next.delete(id));
      return next;
    });
  };

  const bulkHint = useMemo(() => {
    const first = selectedProducts[0];
    if (!first) return '';
    const value = Number(bulkPriceValue);
    if (bulkPriceValue.trim() === '' || !Number.isFinite(value)) return 'Masukkan persentase atau nominal perubahan untuk melihat contoh.';
    const base = Number(first.price) || 0;
    const next = Math.round(bulkPriceMode === 'percent' ? base * (1 + value / 100) : base + value);
    return `Contoh pada ${first.name}: ${formatIDR(base)} → ${formatIDR(Math.max(0, next))}${next < 0 ? ' (tidak valid)' : ''}.`;
  }, [selectedProducts, bulkPriceValue, bulkPriceMode]);

  const submitBulkPrice = async (event: FormEvent) => {
    event.preventDefault();
    if (bulkPriceBusy) return;
    const value = Number(bulkPriceValue);
    if (bulkPriceValue.trim() === '' || !Number.isFinite(value)) { setBulkPriceError('Masukkan angka persentase atau nominal yang valid.'); return; }
    if (value === 0) { setBulkPriceError('Nilai perubahan tidak boleh 0.'); return; }
    const updates: { p: Product; next: number }[] = [];
    for (const p of selectedProducts) {
      const base = Number(p.price) || 0;
      const next = Math.round(bulkPriceMode === 'percent' ? base * (1 + value / 100) : base + value);
      if (!Number.isFinite(next) || next < 0) {
        setBulkPriceError(`Perubahan membuat harga "${p.name}" menjadi negatif. Kurangi nilai perubahan.`);
        return;
      }
      updates.push({ p, next });
    }
    if (!updates.length) return;
    setBulkPriceBusy(true);
    setBulkPriceError('');
    let done = 0;
    try {
      for (const item of updates) {
        await api(`/api/products/${item.p.id}`, { method: 'PUT', body: productPayload(item.p, { price: item.next }) });
        done++;
      }
      setBulkPriceOpen(false);
      setSelected(new Set());
      toast.success(`${done} harga produk diperbarui.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      const prefix = done > 0 ? `${done} dari ${updates.length} produk sempat diperbarui. ` : '';
      setBulkPriceError(prefix + (err instanceof ApiError ? err.message : 'Gagal memperbarui harga.'));
      await load();
    } finally {
      setBulkPriceBusy(false);
    }
  };

  const submitBulkCategory = async (event: FormEvent) => {
    event.preventDefault();
    if (bulkCatBusy) return;
    const cat = bulkCategory.trim();
    if (!cat) { setBulkCatError('Kategori baru wajib diisi.'); return; }
    const updates = [...selectedProducts];
    if (!updates.length) return;
    setBulkCatBusy(true);
    setBulkCatError('');
    let done = 0;
    try {
      for (const p of updates) {
        await api(`/api/products/${p.id}`, { method: 'PUT', body: productPayload(p, { category: cat }) });
        done++;
      }
      setBulkCatOpen(false);
      setSelected(new Set());
      toast.success(`${done} produk dipindahkan ke kategori "${cat}".`);
      await load();
      onDataChanged?.();
    } catch (err) {
      const prefix = done > 0 ? `${done} dari ${updates.length} produk sempat diperbarui. ` : '';
      setBulkCatError(prefix + (err instanceof ApiError ? err.message : 'Gagal memperbarui kategori.'));
      await load();
    } finally {
      setBulkCatBusy(false);
    }
  };

  const submitImport = async () => {
    if (importBusy) return;
    if (!importFile) {
      setImportResult({ kind: 'err', text: 'Pilih file CSV terlebih dahulu.', details: [] });
      return;
    }
    setImportBusy(true);
    setImportResult({ kind: '', text: '', details: [] });
    try {
      if (importFile.size > 2 * 1024 * 1024) throw new Error('Ukuran file melebihi 2 MB. Pecah file menjadi beberapa bagian.');
      const text = await importFile.text();
      const rows = parseCSV(text);
      if (rows.length < 2) throw new Error('File CSV kosong atau hanya berisi baris header.');
      const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normalized = rows[0].map(norm);
      const map: Record<string, number> = {};
      for (const [key, aliases] of Object.entries(IMPORT_ALIASES)) {
        const idx = normalized.findIndex((h) => aliases.includes(h));
        if (idx >= 0) map[key] = idx;
      }
      const missing: string[] = [];
      if (map.name == null) missing.push('Nama');
      if (map.category == null) missing.push('Kategori');
      if (missing.length) throw new Error(`Header wajib memuat kolom ${missing.join(' dan ')}. Contoh: Nama,Motif,Kategori,Harga,Stok`);
      const dataRows = rows.slice(1);
      if (dataRows.length > 500) throw new Error('Maksimal 500 baris produk per impor. Pecah file menjadi beberapa bagian.');

      const errors: string[] = [];
      const valid: { rowNo: number; payload: ProductInput }[] = [];
      dataRows.forEach((cells, index) => {
        const rowNo = index + 2;
        const get = (key: string) => (map[key] == null ? '' : String(cells[map[key]] ?? '').trim());
        const name = get('name');
        const cat = get('category');
        if (!name) { errors.push(`Baris ${rowNo}: nama produk wajib diisi.`); return; }
        if (!cat) { errors.push(`Baris ${rowNo}: kategori wajib diisi.`); return; }
        const sku = get('sku').toUpperCase();
        if (sku && !/^[A-Z0-9-]{1,24}$/.test(sku)) {
          errors.push(`Baris ${rowNo}: SKU hanya boleh huruf, angka, dan tanda hubung (maks. 24 karakter).`);
          return;
        }
        const price = get('price') === '' ? 0 : parseLooseInt(get('price'), NaN);
        const cost = get('cost') === '' ? 0 : parseLooseInt(get('cost'), NaN);
        const stock = get('stock') === '' ? 0 : parseLooseInt(get('stock'), NaN);
        const minRaw = get('min_stock');
        const minStock = minRaw === '' ? 5 : parseLooseInt(minRaw, NaN);
        if (![price, cost, stock, minStock].every((n) => Number.isFinite(n) && n >= 0)) {
          errors.push(`Baris ${rowNo}: harga, harga pokok, stok, atau stok minimum tidak valid.`);
          return;
        }
        valid.push({
          rowNo,
          payload: {
            sku, name, motif: get('motif'), category: cat, material: get('material'),
            origin: get('origin'), supplier: get('supplier'), description: get('description'),
            price, cost, stock, min_stock: minStock,
          },
        });
      });

      if (!valid.length) {
        setImportResult({ kind: 'err', text: 'Tidak ada baris valid untuk diimpor.', details: errors });
        return;
      }

      let ok = 0;
      for (const item of valid) {
        try {
          await api('/api/products', { method: 'POST', body: item.payload });
          ok++;
        } catch (err) {
          errors.push(`Baris ${item.rowNo}: ${err instanceof ApiError ? err.message : 'Gagal mengimpor.'}`);
        }
      }
      if (ok > 0) {
        setSelected(new Set());
        await load();
        onDataChanged?.();
        toast.success(`${ok} produk diimpor dari CSV.`);
      }
      setImportResult({
        kind: errors.length ? (ok > 0 ? 'warn' : 'err') : 'ok',
        text: `${ok} produk berhasil diimpor${errors.length ? `, ${errors.length} baris bermasalah` : ''}.`,
        details: errors,
      });
    } catch (err) {
      setImportResult({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengimpor file CSV.', details: [] });
    } finally {
      setImportBusy(false);
    }
  };

  const exportFiltered = () => {
    // Ekspor mengikuti filter berjalan; server tidak mengenal filter harga
    // sehingga hasil lokal dipakai apa adanya dari cache halaman + tampil.
    const list = hasPriceFilter ? visibleProducts : serverProducts;
    if (!exportProductsCSV(list, `katalog-batik-filter-${todayStamp()}.csv`)) {
      toast.info('Tidak ada produk untuk diekspor.');
      return;
    }
    toast.success(`${list.length} produk diekspor ke CSV.`);
  };

  const exportSelected = () => {
    if (!exportProductsCSV(selectedProducts, `produk-terpilih-${todayStamp()}.csv`)) {
      toast.info('Tidak ada produk untuk diekspor.');
      return;
    }
    toast.success(`${selectedProducts.length} produk diekspor ke CSV.`);
  };

  const margin = marginPercent(form);
  const marginStock = (Number(form.price) || 0) * (Number(form.stock) || 0);
  const bulkBarVisible = canWrite && selected.size > 0;

  const sortLabel = (key: SortKey) => {
    const active = key === sortKey;
    const arrow = active ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '';
    return arrow;
  };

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
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => window.print()}>Cetak</TactileButton>
          <TactileButton type="button" variant="outline" size="sm" onClick={exportFiltered}>Ekspor CSV</TactileButton>
          {canWrite ? (
            <TactileButton type="button" variant="outline" size="sm" onClick={() => { setImportFile(null); setImportResult({ kind: '', text: '', details: [] }); setImportOpen(true); }}>Impor CSV</TactileButton>
          ) : null}
          {canWrite ? (
            <TactileButton type="button" onClick={openCreate}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Tambah produk
            </TactileButton>
          ) : null}
        </div>
      </div>

      {notice ? <div className={styles.success} role="status">{notice}</div> : null}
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
        <label className={styles.selectField}>
          <span>Harga min (Rp)</span>
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            aria-label="Harga minimum"
            placeholder="Tanpa batas"
            value={priceMin}
            onChange={(e) => setPriceMin(e.target.value)}
            className={styles.numInput}
          />
        </label>
        <label className={styles.selectField}>
          <span>Harga maks (Rp)</span>
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            aria-label="Harga maksimum"
            placeholder="Tanpa batas"
            value={priceMax}
            onChange={(e) => setPriceMax(e.target.value)}
            className={styles.numInput}
          />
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
        <label className={styles.selectField}>
          <span>Per halaman</span>
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value) || 10)} aria-label="Jumlah per halaman">
            {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div className={styles.viewToggle} role="group" aria-label="Mode tampilan">
          <button
            type="button"
            className={[styles.viewBtn, display === 'table' ? styles.viewBtnActive : ''].filter(Boolean).join(' ')}
            aria-pressed={display === 'table'}
            onClick={() => setDisplay('table')}
          >
            Tabel
          </button>
          <button
            type="button"
            className={[styles.viewBtn, display === 'grid' ? styles.viewBtnActive : ''].filter(Boolean).join(' ')}
            aria-pressed={display === 'grid'}
            onClick={() => setDisplay('grid')}
          >
            Grid
          </button>
        </div>
      </div>

      {bulkBarVisible ? (
        <div className={styles.bulkBar} role="region" aria-label="Aksi massal">
          <span>{formatNumber(selected.size)} produk dipilih</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => { setBulkPriceValue(''); setBulkPriceMode('percent'); setBulkPriceError(''); setBulkPriceOpen(true); }}>Ubah harga</TactileButton>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => { setBulkCategory(''); setBulkCatError(''); setBulkCatOpen(true); }}>Ubah kategori</TactileButton>
          <TactileButton type="button" variant="outline" size="sm" onClick={exportSelected}>Ekspor terpilih</TactileButton>
          {canDelete ? (
            <TactileButton type="button" variant="danger" size="sm" onClick={() => setPendingBulkDelete(true)}>Hapus {formatNumber(selected.size)} produk</TactileButton>
          ) : null}
          <TactileButton type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Bersihkan</TactileButton>
        </div>
      ) : null}

      {display === 'grid' ? (
        <div className={styles.gridWrap}>
          {loading && !pageData ? (
            <WarmSkeleton lines={4} />
          ) : displayProducts.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIco} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></svg>
              </div>
              <strong>Tidak ada produk yang cocok</strong>
              <p>Coba longgarkan kata kunci atau filter di atas.</p>
              <div className={styles.emptyActions}>
                {canWrite ? <TactileButton type="button" size="sm" onClick={openCreate}>Tambah produk</TactileButton> : null}
                <TactileButton type="button" variant="outline" size="sm" onClick={resetFilters}>Atur ulang filter</TactileButton>
              </div>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {displayProducts.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  selected={selected.has(p.id)}
                  canWrite={canWrite}
                  canDelete={canDelete}
                  showSelect={admin}
                  onToggleSelect={(checked) => toggleSelect(p.id, checked)}
                  onOpenDetail={() => openDetail(p)}
                  onEdit={() => openEdit(p)}
                  onRestock={() => openRestock(p)}
                  onDelete={() => setPendingDelete(p)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className={styles.tableCard}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {admin ? (
                    <th scope="col" className={styles.checkCol}>
                      <input
                        type="checkbox"
                        aria-label="Pilih semua di halaman ini"
                        checked={visibleIds.length > 0 && onPageSelected === visibleIds.length}
                        ref={(el) => { if (el) el.indeterminate = onPageSelected > 0 && onPageSelected < visibleIds.length; }}
                        onChange={(e) => toggleSelectAll(e.target.checked)}
                      />
                    </th>
                  ) : null}
                  <th scope="col" aria-sort={sortKey === 'name' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={styles.sortBtn} data-sort="name" onClick={() => toggleSort('name')}>Produk<span aria-hidden="true">{sortLabel('name')}</span></button>
                  </th>
                  <th scope="col">SKU</th>
                  <th scope="col" aria-sort={sortKey === 'motif' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={styles.sortBtn} data-sort="motif" onClick={() => toggleSort('motif')}>Motif<span aria-hidden="true">{sortLabel('motif')}</span></button>
                  </th>
                  <th scope="col" className={styles.num} aria-sort={sortKey === 'price' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={styles.sortBtn} data-sort="price" onClick={() => toggleSort('price')}>Harga<span aria-hidden="true">{sortLabel('price')}</span></button>
                  </th>
                  <th scope="col" className={styles.num} aria-sort={sortKey === 'stock' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className={styles.sortBtn} data-sort="stock" onClick={() => toggleSort('stock')}>Stok<span aria-hidden="true">{sortLabel('stock')}</span></button>
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className={styles.srOnly}>Aksi</span></th>
                </tr>
              </thead>
              <tbody>
                {loading && !pageData ? (
                  <tr><td colSpan={admin ? 8 : 7}><WarmSkeleton lines={4} /></td></tr>
                ) : displayProducts.length === 0 ? (
                  <tr>
                    <td colSpan={admin ? 8 : 7}>
                      <div className={styles.empty}>
                        <div className={styles.emptyIco} aria-hidden="true">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></svg>
                        </div>
                        <strong>Tidak ada produk yang cocok</strong>
                        <p>Coba longgarkan kata kunci atau filter di atas.</p>
                        <div className={styles.emptyActions}>
                          {canWrite ? <TactileButton type="button" size="sm" onClick={openCreate}>Tambah produk pertama</TactileButton> : null}
                          <TactileButton type="button" variant="outline" size="sm" onClick={resetFilters}>Atur ulang filter</TactileButton>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  displayProducts.map((p) => {
                    const expanded = expandedId === p.id;
                    return (
                      <FragmentRow
                        key={p.id}
                        product={p}
                        expanded={expanded}
                        canWrite={canWrite}
                        canDelete={canDelete}
                        showSelect={admin}
                        selected={selected.has(p.id)}
                        onToggle={() => setExpandedId(expanded ? null : p.id)}
                        onToggleSelect={(checked) => toggleSelect(p.id, checked)}
                        onOpenDetail={() => openDetail(p)}
                        onEdit={() => openEdit(p)}
                        onRestock={() => openRestock(p)}
                        onDelete={() => setPendingDelete(p)}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pageData ? (
        <div className={styles.pager}>
          <span className={styles.pagerInfo}>
            {total === 0
              ? 'Tidak ada produk yang ditampilkan'
              : `Menampilkan ${formatNumber((page - 1) * pageSize + 1)}–${formatNumber(Math.min(total, (page - 1) * pageSize + displayProducts.length))} dari ${formatNumber(total)} produk${hasPriceFilter ? ' (filter harga lokal)' : ''}`}
            {' · '}Halaman {formatNumber(page)} dari {formatNumber(Math.max(1, totalPages))}
          </span>
          <div className={styles.pagerBtns}>
            <TactileButton type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((n) => Math.max(1, n - 1))}>Sebelumnya</TactileButton>
            <TactileButton type="button" variant="outline" size="sm" disabled={page >= totalPages || loading} onClick={() => setPage((n) => Math.min(totalPages, n + 1))}>Berikutnya</TactileButton>
          </div>
        </div>
      ) : null}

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

      <Drawer
        open={detailProduct !== null}
        onOpenChange={(open) => { if (!open) setDetailProduct(null); }}
        title={detailProduct?.name || 'Detail produk'}
        description={detailProduct ? `${detailProduct.sku || '—'} · ${detailProduct.category || 'Tanpa kategori'}` : undefined}
        footer={detailProduct ? (
          <>
            {canWrite ? <TactileButton type="button" variant="outline" onClick={() => { const p = detailProduct; setDetailProduct(null); openRestock(p); }}>Sesuaikan stok</TactileButton> : null}
            {canWrite ? <TactileButton type="button" onClick={() => { const p = detailProduct; setDetailProduct(null); openEdit(p); }}>Ubah produk</TactileButton> : null}
            {!canWrite ? <TactileButton type="button" variant="outline" onClick={() => setDetailProduct(null)}>Tutup</TactileButton> : null}
          </>
        ) : undefined}
      >
        {detailProduct ? <ProductDetailBody product={detailProduct} movements={movements} /> : null}
      </Drawer>

      <Drawer
        open={restockProduct !== null}
        onOpenChange={(open) => { if (!open && !restockBusy) setRestockProduct(null); }}
        title="Sesuaikan stok"
        description={restockProduct ? `${restockProduct.name} · ${restockProduct.sku || '—'} · min ${formatNumber(restockProduct.min_stock)}` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={restockBusy} onClick={() => setRestockProduct(null)}>Batal</TactileButton>
            <TactileButton type="submit" form="restockForm" loading={restockBusy} disabled={!restockCalc.valid}>Simpan stok</TactileButton>
          </>
        )}
      >
        <form id="restockForm" onSubmit={submitRestock} noValidate>
          {restockError ? <div className={styles.alert} role="alert">{restockError}</div> : null}
          {restockProduct ? (
            <div className={styles.restockHead}>
              <span className={[styles.swatchLg, motifClass(restockProduct.motif)].join(' ')} aria-hidden="true" />
              <div className={styles.restockMain}>
                <strong>{restockProduct.name}</strong>
                <small>{restockProduct.sku || '—'} · {restockProduct.category || '—'} · min {formatNumber(restockProduct.min_stock)}</small>
              </div>
              <div className={styles.restockNow}>
                <span>Stok kini</span>
                <strong>{formatNumber(restockProduct.stock)}</strong>
              </div>
            </div>
          ) : null}
          <div className={styles.formGrid}>
            <Field label="Mode">
              <select value={restockMode} onChange={(e) => setRestockMode(e.target.value as 'in' | 'out' | 'set')} aria-label="Mode penyesuaian stok">
                <option value="in">Stok masuk (+)</option>
                <option value="out">Stok keluar (−)</option>
                <option value="set">Atur stok baru</option>
              </select>
            </Field>
            <Field label={restockMode === 'set' ? 'Stok baru (hasil akhir)' : restockMode === 'in' ? 'Jumlah masuk' : 'Jumlah keluar'}>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={restockQty}
                onChange={(e) => setRestockQty(e.target.value)}
                placeholder="0"
                className={styles.numInput}
                autoFocus={restockProduct !== null}
              />
            </Field>
          </div>
          <div className={styles.fullField}>
            <Field label="Catatan">
              <input value={restockNote} onChange={(e) => setRestockNote(e.target.value)} placeholder="Alasan penyesuaian (opsional)" />
            </Field>
          </div>
          <p className={styles.restockPreview} aria-live="polite">
            {restockCalc.valid && restockProduct ? (
              <>Stok {formatNumber(Number(restockProduct.stock) || 0)} → <b>{formatNumber(restockCalc.after)} unit</b> ({signedDelta(restockCalc.delta)} unit)</>
            ) : (
              restockCalc.msg
            )}
          </p>
        </form>
      </Drawer>

      <Drawer
        open={bulkPriceOpen}
        onOpenChange={(open) => { if (!open && !bulkPriceBusy) setBulkPriceOpen(false); }}
        title="Ubah harga massal"
        description={`${formatNumber(selected.size)} produk dipilih`}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={bulkPriceBusy} onClick={() => setBulkPriceOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="bulkPriceForm" loading={bulkPriceBusy}>Terapkan harga</TactileButton>
          </>
        )}
      >
        <form id="bulkPriceForm" onSubmit={submitBulkPrice} noValidate>
          {bulkPriceError ? <div className={styles.alert} role="alert">{bulkPriceError}</div> : null}
          <div className={styles.formGrid}>
            <Field label="Mode perubahan">
              <select value={bulkPriceMode} onChange={(e) => setBulkPriceMode(e.target.value as 'percent' | 'nominal')} aria-label="Mode perubahan harga">
                <option value="percent">Persentase (%)</option>
                <option value="nominal">Nominal (Rp)</option>
              </select>
            </Field>
            <Field label={bulkPriceMode === 'percent' ? 'Persentase (%)' : 'Nominal (Rp)'}>
              <input type="number" step="any" value={bulkPriceValue} onChange={(e) => setBulkPriceValue(e.target.value)} placeholder="mis. 10 atau -5" className={styles.numInput} autoFocus={bulkPriceOpen} />
            </Field>
          </div>
          <p className={styles.marginHint} aria-live="polite">{bulkHint}</p>
        </form>
      </Drawer>

      <Drawer
        open={bulkCatOpen}
        onOpenChange={(open) => { if (!open && !bulkCatBusy) setBulkCatOpen(false); }}
        title="Ubah kategori massal"
        description={`${formatNumber(selected.size)} produk dipilih`}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={bulkCatBusy} onClick={() => setBulkCatOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="bulkCategoryForm" loading={bulkCatBusy}>Terapkan kategori</TactileButton>
          </>
        )}
      >
        <form id="bulkCategoryForm" onSubmit={submitBulkCategory} noValidate>
          {bulkCatError ? <div className={styles.alert} role="alert">{bulkCatError}</div> : null}
          <Field label="Kategori baru" required>
            <input value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} placeholder="Kategori baru" list="catList" autoFocus={bulkCatOpen} />
          </Field>
        </form>
      </Drawer>

      <Drawer
        open={importOpen}
        onOpenChange={(open) => { if (!open && !importBusy) setImportOpen(false); }}
        title="Impor produk dari CSV"
        description="Maksimal 500 baris, 2 MB. Header wajib: Nama dan Kategori."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={importBusy} onClick={() => setImportOpen(false)}>Tutup</TactileButton>
            <TactileButton type="button" loading={importBusy} disabled={!importFile} onClick={() => void submitImport()}>Impor sekarang</TactileButton>
          </>
        )}
      >
        <div className={styles.field}>
          <label htmlFor="importFile">File CSV</label>
          <input
            id="importFile"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              setImportFile(e.target.files?.[0] || null);
              setImportResult({ kind: '', text: '', details: [] });
            }}
          />
          <span className={styles.hint}>Kolom yang dikenali: Nama, SKU, Motif, Kategori, Bahan, Asal, Supplier, Deskripsi, Harga, HPP, Stok, Stok Minimum. Pemisah otomatis (, ; tab).</span>
        </div>
        {importResult.text ? (
          <div className={[styles.importResult, importResult.kind === 'ok' ? styles.importOk : importResult.kind === 'warn' ? styles.importWarn : styles.importErr].join(' ')} role="alert">
            <p>{importResult.text}</p>
            {importResult.details.length ? (
              <ul>
                {importResult.details.slice(0, 10).map((d) => <li key={d}>{d}</li>)}
                {importResult.details.length > 10 ? <li>…dan {importResult.details.length - 10} masalah lainnya.</li> : null}
              </ul>
            ) : null}
          </div>
        ) : null}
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
          Tindakan ini tidak dapat dibatalkan. Riwayat stok tetap tersimpan di audit.
        </p>
        {pendingDelete ? (
          <p className={styles.deleteMeta}>
            SKU <span className={styles.mono}>{pendingDelete.sku || '—'}</span> · Stok {formatNumber(pendingDelete.stock)} · {formatIDR(pendingDelete.price)}
          </p>
        ) : null}
      </Modal>

      <Modal
        open={pendingBulkDelete}
        onOpenChange={(open) => { if (!open && !deleting) setPendingBulkDelete(false); }}
        title={`Hapus ${formatNumber(selected.size)} produk?`}
        description="Produk terpilih akan dihapus permanen dari database."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={deleting} onClick={() => setPendingBulkDelete(false)}>Batal</TactileButton>
            <TactileButton type="button" variant="danger" loading={deleting} onClick={() => void confirmBulkDelete()}>Hapus {formatNumber(selected.size)} produk</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>Riwayat stok tetap tersimpan. Tindakan ini tidak dapat dibatalkan.</p>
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

function ProductDetailBody({ product: p, movements }: { product: Product; movements: Movement[] }) {
  const st = statusOf(p);
  const price = Number(p.price) || 0;
  const cost = Number(p.cost) || 0;
  const mp = marginPercent(p);
  const history = movements.filter((m) => m.product_id === p.id).slice(0, 8);
  return (
    <div>
      <div className={styles.detailHero}>
        <span className={[styles.swatchXl, motifClass(p.motif)].join(' ')} aria-hidden="true" />
        <div className={styles.detailTitleWrap}>
          <h3 className={styles.detailTitle}>{p.name}</h3>
          <div className={styles.detailBadges}>
            <span className={styles.skuChip}>{p.sku || '—'}</span>
            <span className={styles.tag}>{p.category || 'Tanpa kategori'}</span>
            <span className={[styles.badge, styles[`badge-${st.key}`]].join(' ')}>{st.label}</span>
          </div>
        </div>
      </div>
      <div className={styles.detailStats}>
        <DetailStat label="Stok saat ini" value={`${formatNumber(p.stock)} unit`} big />
        <DetailStat label="Harga jual" value={formatIDR(price)} big title={formatIDR(price)} />
        <DetailStat label="Harga pokok" value={cost > 0 ? formatIDR(cost) : '—'} />
        <DetailStat label="Margin / unit" value={cost > 0 ? `${formatIDR(price - cost)} · ${formatPercent(mp, 1)}` : '—'} />
        <DetailStat label="Motif" value={p.motif || '—'} />
        <DetailStat label="Bahan" value={p.material || '—'} />
        <DetailStat label="Asal daerah" value={p.origin || '—'} />
        <DetailStat label="Supplier" value={p.supplier || '—'} />
        <DetailStat label="Nilai stok" value={formatIDR(productValue(p))} title={formatIDR(productValue(p))} />
        <DetailStat label="Stok minimum" value={`${formatNumber(p.min_stock)} unit`} />
        <DetailStat label="SKU" value={p.sku || '—'} mono />
        <DetailStat label="Diperbarui" value={formatDate(p.updated_at)} />
      </div>
      <p className={styles.detailDesc}>{p.description || 'Belum ada deskripsi untuk produk ini.'}</p>
      {p.locations && p.locations.length > 0 ? (
        <div className={styles.detailSection}>
          <span className={styles.detailSectionTitle}>Stok per lokasi</span>
          <p className={styles.detailValue}>
            {p.locations.map((l) => `${l.location_name || `#${l.location_id ?? ''}`}: ${formatNumber(l.stock)}`).join(' · ')}
          </p>
        </div>
      ) : null}
      <div className={styles.detailSection}>
        <div className={styles.detailSectionHead}>
          <span className={styles.detailSectionTitle}>Riwayat stok</span>
          <span className={styles.detailSectionCount}>{history.length} mutasi terbaru</span>
        </div>
        {history.length === 0 ? (
          <p className={styles.emptyMini}>Belum ada riwayat mutasi stok untuk produk ini.</p>
        ) : (
          <ul className={styles.historyList}>
            {history.map((m) => (
              <li key={m.id} className={styles.historyItem}>
                <span className={[styles.mvDir, styles[`mv-${movementClass(m.type)}`]].join(' ')}>{signedDelta(m.delta)}</span>
                <div className={styles.historyMain}>
                  <strong>{movementTypeLabel(m.type)} — {formatNumber(m.before)} → {formatNumber(m.after)} unit</strong>
                  <small>{m.note || '—'} · {m.actor || 'sistem'} · {formatDateTime(m.ts)}</small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DetailStat({ label, value, big = false, title, mono = false }: { label: string; value: string; big?: boolean; title?: string; mono?: boolean }) {
  return (
    <div className={styles.detailStat}>
      <span>{label}</span>
      <strong className={[big ? styles.detailStatBig : '', mono ? styles.mono : ''].filter(Boolean).join(' ')} title={title}>{value}</strong>
    </div>
  );
}

function FragmentRow({
  product: p,
  expanded,
  canWrite,
  canDelete,
  showSelect,
  selected,
  onToggle,
  onToggleSelect,
  onOpenDetail,
  onEdit,
  onRestock,
  onDelete,
}: {
  product: Product;
  expanded: boolean;
  canWrite: boolean;
  canDelete: boolean;
  showSelect: boolean;
  selected: boolean;
  onToggle: () => void;
  onToggleSelect: (checked: boolean) => void;
  onOpenDetail: () => void;
  onEdit: () => void;
  onRestock: () => void;
  onDelete: () => void;
}) {
  const st = statusOf(p);
  const colSpan = showSelect ? 8 : 7;
  return (
    <>
      <tr data-row-id={p.id} className={selected ? styles.rowSelected : undefined}>
        {showSelect ? (
          <td className={styles.checkCell}>
            <input
              type="checkbox"
              aria-label={`Pilih ${p.name}`}
              checked={selected}
              onChange={(e) => onToggleSelect(e.target.checked)}
            />
          </td>
        ) : null}
        <td>
          <div className={styles.prodCell}>
            <span className={[styles.swatch, motifClass(p.motif)].join(' ')} aria-hidden="true" />
            <div className={styles.prodMain}>
              <button type="button" className={styles.prodNameBtn} onClick={onOpenDetail}>{p.name}</button>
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
          <button type="button" className={styles.iconBtn} onClick={onToggle} aria-expanded={expanded} aria-label={`Ringkasan cepat ${p.name}`} title="Ringkasan cepat">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" style={{ transform: expanded ? 'rotate(45deg)' : undefined, transformOrigin: 'center', transition: 'transform 140ms' }} /></svg>
          </button>
          {canWrite ? (
            <button type="button" className={styles.iconBtn} onClick={onEdit} aria-label={`Ubah ${p.name}`} title="Ubah">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
          ) : null}
          {canWrite ? (
            <button type="button" className={styles.iconBtn} onClick={onRestock} aria-label={`Sesuaikan stok ${p.name}`} title="Sesuaikan stok">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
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
        <td colSpan={colSpan} className={styles.detailCell}>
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

function ProductCard({
  product: p,
  selected,
  canWrite,
  canDelete,
  showSelect,
  onToggleSelect,
  onOpenDetail,
  onEdit,
  onRestock,
  onDelete,
}: {
  product: Product;
  selected: boolean;
  canWrite: boolean;
  canDelete: boolean;
  showSelect: boolean;
  onToggleSelect: (checked: boolean) => void;
  onOpenDetail: () => void;
  onEdit: () => void;
  onRestock: () => void;
  onDelete: () => void;
}) {
  const st = statusOf(p);
  return (
    <article className={[styles.pCard, selected ? styles.pCardSelected : ''].filter(Boolean).join(' ')} data-card-id={p.id}>
      <div className={styles.pCardTop}>
        <span className={[styles.swatch, motifClass(p.motif)].join(' ')} aria-hidden="true" />
        <div className={styles.pCardMain}>
          <button type="button" className={styles.prodNameBtn} onClick={onOpenDetail}>{p.name}</button>
          <div className={styles.subLine}>{[p.category, p.material].filter(Boolean).join(' · ') || '—'}</div>
        </div>
        {showSelect ? (
          <input
            type="checkbox"
            aria-label={`Pilih ${p.name}`}
            checked={selected}
            onChange={(e) => onToggleSelect(e.target.checked)}
          />
        ) : null}
      </div>
      <div className={styles.pCardMeta}>
        <span className={styles.mono}>{p.sku || '—'}</span>
        <span>{p.motif || '—'}</span>
      </div>
      <div className={styles.pCardStats}>
        <span><small>Harga</small><strong>{formatIDR(p.price)}</strong></span>
        <span><small>Stok</small><strong><StockFlash value={p.stock}>{formatNumber(p.stock)}</StockFlash></strong></span>
        <span className={[styles.badge, styles[`badge-${st.key}`]].join(' ')}>{st.label}</span>
      </div>
      <div className={styles.pCardActions}>
        {canWrite ? <TactileButton type="button" variant="outline" size="sm" onClick={onEdit}>Ubah</TactileButton> : null}
        {canWrite ? <TactileButton type="button" variant="outline" size="sm" onClick={onRestock}>Stok</TactileButton> : null}
        {canDelete ? <TactileButton type="button" variant="danger" size="sm" onClick={onDelete}>Hapus</TactileButton> : null}
      </div>
    </article>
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
