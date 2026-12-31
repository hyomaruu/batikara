import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Location, Product, Transfer } from '../../lib/types';
import { formatDate, formatIDR, formatNumber } from '../../lib/format';
import { Drawer, Modal, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './LocationsPage.module.css';

type LocationsPageProps = {
  products: Product[];
  onDataChanged?: () => void;
};

type TransferDraft = { product_id: number; qty: number };

export function LocationsPage({ products, onDataChanged }: LocationsPageProps) {
  const toast = useToast();
  const [locations, setLocations] = useState<Location[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [locOpen, setLocOpen] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locKind, setLocKind] = useState('gudang');
  const [locAddress, setLocAddress] = useState('');
  const [locDefault, setLocDefault] = useState(false);

  const [trOpen, setTrOpen] = useState(false);
  const [trBusy, setTrBusy] = useState(false);
  const [trError, setTrError] = useState('');
  const [trFrom, setTrFrom] = useState(0);
  const [trTo, setTrTo] = useState(0);
  const [trNote, setTrNote] = useState('');
  const [trItems, setTrItems] = useState<TransferDraft[]>([{ product_id: 0, qty: 1 }]);

  const [stockModal, setStockModal] = useState<Location | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [lres, tres] = await Promise.all([
        api<{ locations: Location[] }>('/api/locations'),
        api<{ transfers: Transfer[] }>('/api/transfers'),
      ]);
      setLocations(Array.isArray(lres?.locations) ? lres.locations : []);
      setTransfers(Array.isArray(tres?.transfers) ? tres.transfers : []);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat lokasi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const submitLocation = async (event: FormEvent) => {
    event.preventDefault();
    if (locBusy) return;
    const code = locCode.trim().toUpperCase();
    const name = locName.trim();
    if (!code || !name) { setLocError('Kode dan nama lokasi wajib diisi.'); return; }
    setLocBusy(true);
    setLocError('');
    try {
      await api('/api/locations', { method: 'POST', body: { code, name, kind: locKind, address: locAddress.trim(), is_default: locDefault } });
      setLocOpen(false);
      toast.success(`Lokasi "${name}" ditambahkan.`);
      await load();
    } catch (err) {
      setLocError(err instanceof ApiError ? err.message : 'Gagal menambah lokasi.');
    } finally {
      setLocBusy(false);
    }
  };

  const submitTransfer = async (event: FormEvent) => {
    event.preventDefault();
    if (trBusy) return;
    const valid = trItems.filter((i) => i.product_id > 0 && i.qty > 0);
    if (!valid.length) { setTrError('Tambahkan minimal satu item.'); return; }
    if (!trFrom || !trTo) { setTrError('Pilih lokasi asal dan tujuan.'); return; }
    if (trFrom === trTo) { setTrError('Lokasi asal dan tujuan tidak boleh sama.'); return; }
    setTrBusy(true);
    setTrError('');
    try {
      const tr = await api<Transfer>('/api/transfers', {
        method: 'POST',
        body: { from_location_id: trFrom, to_location_id: trTo, note: trNote.trim(), items: valid },
      });
      setTrOpen(false);
      toast.success(`Transfer ${tr?.code || ''} selesai.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setTrError(err instanceof ApiError ? err.message : 'Gagal membuat transfer.');
    } finally {
      setTrBusy(false);
    }
  };

  const openTransfer = () => {
    const first = locations[0]?.id || 0;
    const second = locations[1]?.id || first;
    setTrFrom(first);
    setTrTo(second);
    setTrNote('');
    setTrItems([{ product_id: products[0]?.id || 0, qty: 1 }]);
    setTrError('');
    setTrOpen(true);
  };

  const locationCode = (id: number) => locations.find((l) => l.id === id)?.code || String(id);

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Inventaris multi-lokasi</p>
          <h1 className={styles.title}>Lokasi & Transfer</h1>
          <p className={styles.sub}>Gudang/toko dan perpindahan stok antar lokasi.</p>
        </div>
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" onClick={openTransfer} disabled={locations.length < 2}>Transfer stok</TactileButton>
          <TactileButton type="button" onClick={() => { setLocError(''); setLocOpen(true); }}>Tambah lokasi</TactileButton>
        </div>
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
            <thead>
              <tr>
                <th scope="col">Kode</th>
                <th scope="col">Nama</th>
                <th scope="col">Jenis</th>
                <th scope="col">Alamat</th>
                <th scope="col" className={styles.num}>Stok per produk</th>
              </tr>
            </thead>
            <tbody>
              {loading && locations.length === 0 ? (
                <tr><td colSpan={5}><WarmSkeleton lines={3} /></td></tr>
              ) : locations.length === 0 ? (
                <tr><td colSpan={5}>
                  <div className={styles.empty}><strong>Belum ada lokasi</strong><p>Tambah gudang/toko untuk mulai.</p></div>
                </td></tr>
              ) : (
                locations.map((l) => (
                  <tr key={l.id}>
                    <td><strong className={styles.mono}>{l.code}</strong></td>
                    <td>{l.name}{l.is_default ? <span className={[styles.tag, styles.tagOutline].join(' ')}> default</span> : null}</td>
                    <td>{l.kind || 'gudang'}</td>
                    <td>{l.address || '—'}</td>
                    <td className={[styles.num].join(' ')}>
                      <TactileButton type="button" variant="outline" size="sm" onClick={() => setStockModal(l)}>Stok per produk</TactileButton>
                    </td>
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
            <h2>Riwayat transfer</h2>
            <p className={styles.panelSub}>Perpindahan stok antar lokasi yang tercatat.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Kode</th>
                <th scope="col">Rute</th>
                <th scope="col">Item</th>
                <th scope="col">Tanggal</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {transfers.length === 0 ? (
                <tr><td colSpan={5}>
                  <div className={styles.empty}><strong>Belum ada transfer</strong><p>Transfer stok antar lokasi akan tampil di sini.</p></div>
                </td></tr>
              ) : (
                transfers.map((t) => (
                  <tr key={t.id}>
                    <td className={styles.mono}>{t.code}</td>
                    <td>{locationCode(t.from_location_id)} → {locationCode(t.to_location_id)}</td>
                    <td>{(t.items || []).map((i) => `${productById.get(i.product_id)?.name || `#${i.product_id}`} ×${formatNumber(i.qty)}`).join(', ')}</td>
                    <td>{formatDate(t.created_at)}</td>
                    <td>{t.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer
        open={locOpen}
        onOpenChange={(open) => { if (!locBusy) setLocOpen(open); }}
        title="Tambah lokasi"
        description="Gudang atau toko baru untuk distribusi stok."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={locBusy} onClick={() => setLocOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="locationForm" loading={locBusy}>Simpan lokasi</TactileButton>
          </>
        )}
      >
        <form id="locationForm" onSubmit={submitLocation} noValidate>
          {locError ? <div className={styles.alert} role="alert">{locError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="locCode">Kode</label>
              <input id="locCode" value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="mis. GUD1" className={styles.mono} />
            </div>
            <div className={styles.field}>
              <label htmlFor="locName">Nama</label>
              <input id="locName" value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="Nama lokasi" />
            </div>
            <div className={styles.field}>
              <label htmlFor="locKind">Jenis</label>
              <select id="locKind" value={locKind} onChange={(e) => setLocKind(e.target.value)}>
                <option value="gudang">Gudang</option>
                <option value="toko">Toko</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="locAddress">Alamat</label>
              <input id="locAddress" value={locAddress} onChange={(e) => setLocAddress(e.target.value)} placeholder="Alamat (opsional)" />
            </div>
          </div>
          <label className={styles.checkField}>
            <input type="checkbox" checked={locDefault} onChange={(e) => setLocDefault(e.target.checked)} />
            Jadikan lokasi default
          </label>
        </form>
      </Drawer>

      <Drawer
        open={trOpen}
        onOpenChange={(open) => { if (!trBusy) setTrOpen(open); }}
        title="Transfer stok"
        description="Pindahkan stok antar lokasi; stok asal harus mencukupi."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={trBusy} onClick={() => setTrOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="transferForm" loading={trBusy}>Buat transfer</TactileButton>
          </>
        )}
      >
        <form id="transferForm" onSubmit={submitTransfer} noValidate>
          {trError ? <div className={styles.alert} role="alert">{trError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="trFrom">Dari lokasi</label>
              <select id="trFrom" value={trFrom} onChange={(e) => setTrFrom(Number(e.target.value) || 0)}>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="trTo">Ke lokasi</label>
              <select id="trTo" value={trTo} onChange={(e) => setTrTo(Number(e.target.value) || 0)}>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
              </select>
            </div>
            <div className={styles.fieldFull}>
              <label htmlFor="trNote">Catatan</label>
              <input id="trNote" value={trNote} onChange={(e) => setTrNote(e.target.value)} placeholder="Opsional" />
            </div>
          </div>
          <div className={styles.itemsHead}>
            <span>Item transfer</span>
            <TactileButton type="button" variant="outline" size="sm" onClick={() => setTrItems((prev) => [...prev, { product_id: products[0]?.id || 0, qty: 1 }])}>Tambah item</TactileButton>
          </div>
          <div className={styles.itemRows}>
            {trItems.map((it, idx) => (
              <div key={idx} className={styles.itemRow}>
                <div className={styles.field}>
                  <label className={styles.srOnly} htmlFor={`trProd-${idx}`}>Produk</label>
                  <select
                    id={`trProd-${idx}`}
                    value={it.product_id || ''}
                    onChange={(e) => setTrItems((prev) => prev.map((r, i) => (i === idx ? { ...r, product_id: Number(e.target.value) || 0 } : r)))}
                  >
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku || ''}) — stok {formatNumber(p.stock)}</option>)}
                  </select>
                </div>
                <div className={styles.fieldQty}>
                  <label className={styles.srOnly} htmlFor={`trQty-${idx}`}>Jumlah</label>
                  <input id={`trQty-${idx}`} type="number" min={1} step={1} inputMode="numeric" value={it.qty} onChange={(e) => setTrItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.trunc(Number(e.target.value) || 0) } : r)))} />
                </div>
                <button
                  type="button"
                  className={styles.iconBtn}
                  title="Hapus item"
                  aria-label="Hapus item"
                  disabled={trItems.length <= 1}
                  onClick={() => setTrItems((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                </button>
              </div>
            ))}
          </div>
        </form>
      </Drawer>

      <Modal
        open={stockModal !== null}
        onOpenChange={(open) => { if (!open) setStockModal(null); }}
        title={stockModal ? `Stok per lokasi · ${stockModal.name}` : 'Stok per lokasi'}
        description="Detail lengkap per produk tersedia di Katalog Produk."
      >
        <LocationStockBody location={stockModal} products={products} />
      </Modal>
    </div>
  );
}

function LocationStockBody({ location, products }: { location: Location | null; products: Product[] }) {
  if (!location) return null;
  const withLoc = products.filter((p) => p.locations && p.locations.length > 0);
  if (withLoc.length === 0) {
    return <p className={styles.sub}>Belum ada stok tercatat per lokasi untuk produk di katalog.</p>;
  }
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead><tr><th scope="col">Produk</th><th scope="col" className={styles.num}>Stok di lokasi</th></tr></thead>
        <tbody>
          {withLoc.map((p) => {
            const entry = (p.locations || []).find((l) => l.location_id === location.id || l.location_name === location.name);
            const stock = entry ? entry.stock : 0;
            return (
              <tr key={p.id}>
                <td>{p.name}<span className={[styles.cellSub, styles.mono].join(' ')}>{p.sku || '—'}</span></td>
                <td className={[styles.num, styles.numCell].join(' ')}>{formatNumber(stock)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={styles.footnote}>Nilai stok dari katalog ({formatIDR(0)} per lokasi ditampilkan apa adanya).</p>
    </div>
  );
}
