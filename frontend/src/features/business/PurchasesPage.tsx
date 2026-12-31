import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Location, Product, PurchaseOrder, Supplier } from '../../lib/types';
import { formatIDR, formatNumber } from '../../lib/format';
import { Drawer, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './PurchasesPage.module.css';

type PurchasesPageProps = {
  products: Product[];
  isAdmin: boolean;
  onDataChanged?: () => void;
};

type PODraft = { product_id: number; qty: number; cost: number };

export function PurchasesPage({ products, isAdmin, onDataChanged }: PurchasesPageProps) {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [supOpen, setSupOpen] = useState(false);
  const [supBusy, setSupBusy] = useState(false);
  const [supError, setSupError] = useState('');
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');

  const [poOpen, setPoOpen] = useState(false);
  const [poBusy, setPoBusy] = useState(false);
  const [poError, setPoError] = useState('');
  const [poSupplier, setPoSupplier] = useState(0);
  const [poLocation, setPoLocation] = useState(0);
  const [poNote, setPoNote] = useState('');
  const [poItems, setPoItems] = useState<PODraft[]>([{ product_id: 0, qty: 1, cost: 0 }]);

  const [receivingId, setReceivingId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [sres, pres, lres] = await Promise.all([
        api<{ suppliers: Supplier[] }>('/api/suppliers'),
        api<{ purchase_orders: PurchaseOrder[] }>('/api/purchase-orders'),
        api<{ locations: Location[] }>('/api/locations'),
      ]);
      setSuppliers(Array.isArray(sres?.suppliers) ? sres.suppliers : []);
      setPos(Array.isArray(pres?.purchase_orders) ? pres.purchase_orders : []);
      setLocations(Array.isArray(lres?.locations) ? lres.locations : []);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data pembelian.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const submitSupplier = async (event: FormEvent) => {
    event.preventDefault();
    if (supBusy) return;
    const name = supName.trim();
    if (!name) { setSupError('Nama supplier wajib diisi.'); return; }
    setSupBusy(true);
    setSupError('');
    try {
      await api('/api/suppliers', { method: 'POST', body: { name, contact: supContact.trim(), email: supEmail.trim(), phone: supPhone.trim(), address: supAddress.trim() } });
      setSupOpen(false);
      toast.success(`Supplier "${name}" ditambahkan.`);
      await load();
    } catch (err) {
      setSupError(err instanceof ApiError ? err.message : 'Gagal menambah supplier.');
    } finally {
      setSupBusy(false);
    }
  };

  const submitPO = async (event: FormEvent) => {
    event.preventDefault();
    if (poBusy) return;
    const valid = poItems.filter((i) => i.product_id > 0 && i.qty > 0);
    if (!valid.length) { setPoError('Tambahkan minimal satu item.'); return; }
    if (!poSupplier) { setPoError('Pilih supplier terlebih dahulu.'); return; }
    setPoBusy(true);
    setPoError('');
    try {
      const po = await api<PurchaseOrder>('/api/purchase-orders', {
        method: 'POST',
        body: { supplier_id: poSupplier, location_id: poLocation || 0, note: poNote.trim(), items: valid },
      });
      setPoOpen(false);
      toast.success(`PO ${po?.code || ''} dibuat (draf).`);
      await load();
    } catch (err) {
      setPoError(err instanceof ApiError ? err.message : 'Gagal membuat PO.');
    } finally {
      setPoBusy(false);
    }
  };

  const receivePO = async (id: number) => {
    if (receivingId !== null) return;
    setReceivingId(id);
    try {
      const po = await api<PurchaseOrder>(`/api/purchase-orders/${id}/receive`, { method: 'POST', body: {} });
      toast.success(`PO ${po?.code || ''} diterima. Stok bertambah.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menerima PO.');
    } finally {
      setReceivingId(null);
    }
  };

  const openPO = () => {
    setPoSupplier(suppliers[0]?.id || 0);
    setPoLocation(locations.find((l) => l.is_default)?.id || locations[0]?.id || 0);
    setPoNote('');
    setPoItems([{ product_id: products[0]?.id || 0, qty: 1, cost: 0 }]);
    setPoError('');
    setPoOpen(true);
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Pembelian</p>
          <h1 className={styles.title}>Supplier & Purchase Order</h1>
          <p className={styles.sub}>Pemasok dan pesanan pembelian; penerimaan menambah stok.</p>
        </div>
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" onClick={() => { setSupError(''); setSupOpen(true); }}>Tambah supplier</TactileButton>
          <TactileButton type="button" onClick={openPO}>Buat PO</TactileButton>
        </div>
      </div>

      {error ? (
        <div className={styles.alert} role="alert">
          <span>{error}</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
        </div>
      ) : null}

      <div className={styles.tableCard}>
        <div className={styles.panelHead}>
          <div>
            <h2>Supplier</h2>
            <p className={styles.panelSub}>Pemasok terdaftar untuk purchase order.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Kode</th><th scope="col">Nama</th><th scope="col">Kontak</th><th scope="col">Telepon</th></tr></thead>
            <tbody>
              {loading && suppliers.length === 0 ? (
                <tr><td colSpan={4}><WarmSkeleton lines={2} /></td></tr>
              ) : suppliers.length === 0 ? (
                <tr><td colSpan={4}><div className={styles.empty}><strong>Belum ada supplier</strong><p>Tambah supplier untuk membuat PO.</p></div></td></tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className={styles.mono}>{s.code}</td>
                    <td>{s.name}</td>
                    <td>{s.contact || '—'}</td>
                    <td>{s.phone || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className={styles.tableCard}>
        <div className={styles.panelHead}>
          <div>
            <h2>Purchase order</h2>
            <p className={styles.panelSub}>PO draf dapat diterima untuk menambah stok lokasi tujuan.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Kode</th><th scope="col">Supplier</th><th scope="col">Item</th><th scope="col" className={styles.num}>Total</th><th scope="col">Status</th><th scope="col" className={styles.num}>Aksi</th></tr></thead>
            <tbody>
              {pos.length === 0 ? (
                <tr><td colSpan={6}><div className={styles.empty}><strong>Belum ada PO</strong><p>Purchase order akan tampil di sini.</p></div></td></tr>
              ) : (
                pos.map((po) => {
                  const sup = suppliers.find((s) => s.id === po.supplier_id);
                  const itemsText = (po.items || []).map((i) => `${i.product_name || productById.get(i.product_id)?.name || `#${i.product_id}`} ×${formatNumber(i.qty)}`).join(', ');
                  const canReceive = po.status === 'draft' || po.status === 'ordered';
                  return (
                    <tr key={po.id}>
                      <td className={styles.mono}>{po.code}</td>
                      <td>{sup?.name || `#${po.supplier_id}`}</td>
                      <td>{itemsText}</td>
                      <td className={[styles.num, styles.numCell].join(' ')}>{formatIDR(po.total)}</td>
                      <td><span className={[styles.tag, po.status === 'received' ? styles.tagAdmin : styles.tagOutline].join(' ')}>{po.status}</span></td>
                      <td className={[styles.num].join(' ')}>
                        {canReceive && isAdmin ? (
                          <TactileButton type="button" variant="outline" size="sm" loading={receivingId === po.id} disabled={receivingId !== null} onClick={() => void receivePO(po.id)}>Terima PO</TactileButton>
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

      <Drawer
        open={supOpen}
        onOpenChange={(open) => { if (!supBusy) setSupOpen(open); }}
        title="Tambah supplier"
        description="Pemasok baru untuk purchase order."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={supBusy} onClick={() => setSupOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="supplierForm" loading={supBusy}>Simpan supplier</TactileButton>
          </>
        )}
      >
        <form id="supplierForm" onSubmit={submitSupplier} noValidate>
          {supError ? <div className={styles.alert} role="alert">{supError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="supName">Nama supplier</label>
              <input id="supName" value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Nama supplier" />
            </div>
            <div className={styles.field}>
              <label htmlFor="supContact">Kontak</label>
              <input id="supContact" value={supContact} onChange={(e) => setSupContact(e.target.value)} placeholder="Nama kontak" />
            </div>
            <div className={styles.field}>
              <label htmlFor="supEmail">Email</label>
              <input id="supEmail" type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} placeholder="email@supplier.id" />
            </div>
            <div className={styles.field}>
              <label htmlFor="supPhone">Telepon</label>
              <input id="supPhone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="08…" />
            </div>
            <div className={styles.fieldFull}>
              <label htmlFor="supAddress">Alamat</label>
              <input id="supAddress" value={supAddress} onChange={(e) => setSupAddress(e.target.value)} placeholder="Alamat (opsional)" />
            </div>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={poOpen}
        onOpenChange={(open) => { if (!poBusy) setPoOpen(open); }}
        title="Buat purchase order"
        description="PO dibuat sebagai draf; terima untuk menambah stok."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={poBusy} onClick={() => setPoOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="poForm" loading={poBusy}>Buat PO</TactileButton>
          </>
        )}
      >
        <form id="poForm" onSubmit={submitPO} noValidate>
          {poError ? <div className={styles.alert} role="alert">{poError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="poSupplier">Supplier</label>
              <select id="poSupplier" value={poSupplier} onChange={(e) => setPoSupplier(Number(e.target.value) || 0)}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="poLocation">Lokasi tujuan</label>
              <select id="poLocation" value={poLocation} onChange={(e) => setPoLocation(Number(e.target.value) || 0)}>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
              </select>
            </div>
            <div className={styles.fieldFull}>
              <label htmlFor="poNote">Catatan</label>
              <input id="poNote" value={poNote} onChange={(e) => setPoNote(e.target.value)} placeholder="Opsional" />
            </div>
          </div>
          <div className={styles.itemsHead}>
            <span>Item PO</span>
            <TactileButton type="button" variant="outline" size="sm" onClick={() => setPoItems((prev) => [...prev, { product_id: products[0]?.id || 0, qty: 1, cost: 0 }])}>Tambah item</TactileButton>
          </div>
          <div className={styles.itemRows}>
            {poItems.map((it, idx) => (
              <div key={idx} className={styles.itemRow}>
                <div className={styles.field}>
                  <label className={styles.srOnly} htmlFor={`poProd-${idx}`}>Produk</label>
                  <select id={`poProd-${idx}`} value={it.product_id || ''} onChange={(e) => setPoItems((prev) => prev.map((r, i) => (i === idx ? { ...r, product_id: Number(e.target.value) || 0 } : r)))}>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku || ''})</option>)}
                  </select>
                </div>
                <div className={styles.fieldQty}>
                  <label className={styles.srOnly} htmlFor={`poQty-${idx}`}>Jumlah</label>
                  <input id={`poQty-${idx}`} type="number" min={1} step={1} inputMode="numeric" value={it.qty} onChange={(e) => setPoItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.trunc(Number(e.target.value) || 0) } : r)))} />
                </div>
                <div className={styles.fieldQty}>
                  <label className={styles.srOnly} htmlFor={`poCost-${idx}`}>Harga pokok per unit</label>
                  <input id={`poCost-${idx}`} type="number" min={0} step={1} inputMode="numeric" value={it.cost} onChange={(e) => setPoItems((prev) => prev.map((r, i) => (i === idx ? { ...r, cost: Math.trunc(Number(e.target.value) || 0) } : r)))} />
                </div>
                <button type="button" className={styles.iconBtn} title="Hapus item" aria-label="Hapus item" disabled={poItems.length <= 1} onClick={() => setPoItems((prev) => prev.filter((_, i) => i !== idx))}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                </button>
              </div>
            ))}
          </div>
        </form>
      </Drawer>
    </div>
  );
}
