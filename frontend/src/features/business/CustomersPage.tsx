import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Customer, Order, Receivable, ReturnRecord } from '../../lib/types';
import { formatIDR, formatNumber } from '../../lib/format';
import { Drawer, Modal, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './CustomersPage.module.css';

type CustomersPageProps = {
  orders: Order[];
  isAdmin: boolean;
  onDataChanged?: () => void;
};

type ReturnDraft = { product_id: number; qty: number; price: number };

export function CustomersPage({ orders, isAdmin, onDataChanged }: CustomersPageProps) {
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [receivables, setReceivables] = useState<Receivable[]>([]);
  const [returns, setReturns] = useState<ReturnRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [cusOpen, setCusOpen] = useState(false);
  const [cusBusy, setCusBusy] = useState(false);
  const [cusError, setCusError] = useState('');
  const [cusName, setCusName] = useState('');
  const [cusEmail, setCusEmail] = useState('');
  const [cusPhone, setCusPhone] = useState('');
  const [cusAddress, setCusAddress] = useState('');
  const [cusCredit, setCusCredit] = useState(0);

  const [retOpen, setRetOpen] = useState(false);
  const [retBusy, setRetBusy] = useState(false);
  const [retError, setRetError] = useState('');
  const [retOrderId, setRetOrderId] = useState(0);
  const [retReason, setRetReason] = useState('');
  const [retRefund, setRetRefund] = useState(false);
  const [retRefundAmount, setRetRefundAmount] = useState(0);
  const [retRestock, setRetRestock] = useState(true);
  const [retItems, setRetItems] = useState<ReturnDraft[]>([]);

  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [pendingSettle, setPendingSettle] = useState<Receivable | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [cres, rres, tres] = await Promise.all([
        api<{ customers: Customer[] }>('/api/customers'),
        api<{ receivables: Receivable[] }>('/api/receivables'),
        api<{ returns: ReturnRecord[] }>('/api/returns'),
      ]);
      setCustomers(Array.isArray(cres?.customers) ? cres.customers : []);
      setReceivables(Array.isArray(rres?.receivables) ? rres.receivables : []);
      setReturns(Array.isArray(tres?.returns) ? tres.returns : []);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat pelanggan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeOrders = useMemo(() => orders.filter((o) => o.status !== 'cancelled'), [orders]);
  const selectedOrder = useMemo(() => orders.find((o) => o.id === retOrderId) || null, [orders, retOrderId]);

  useEffect(() => {
    if (!retOpen) return;
    if (!selectedOrder) {
      setRetItems([]);
      return;
    }
    setRetItems((selectedOrder.items || []).map((i) => ({ product_id: i.product_id, qty: 0, price: i.price || 0 })));
  }, [retOpen, selectedOrder]);

  const submitCustomer = async (event: FormEvent) => {
    event.preventDefault();
    if (cusBusy) return;
    const name = cusName.trim();
    if (!name) { setCusError('Nama pelanggan wajib diisi.'); return; }
    setCusBusy(true);
    setCusError('');
    try {
      await api('/api/customers', {
        method: 'POST',
        body: { name, email: cusEmail.trim(), phone: cusPhone.trim(), address: cusAddress.trim(), credit_limit: Math.trunc(Number(cusCredit) || 0) },
      });
      setCusOpen(false);
      toast.success(`Pelanggan "${name}" ditambahkan.`);
      await load();
    } catch (err) {
      setCusError(err instanceof ApiError ? err.message : 'Gagal menambah pelanggan.');
    } finally {
      setCusBusy(false);
    }
  };

  const submitReturn = async (event: FormEvent) => {
    event.preventDefault();
    if (retBusy) return;
    const valid = retItems.filter((i) => i.product_id > 0 && i.qty > 0);
    if (!valid.length) { setRetError('Pilih minimal satu item dengan qty retur > 0.'); return; }
    if (!retOrderId) { setRetError('Pilih pesanan terlebih dahulu.'); return; }
    setRetBusy(true);
    setRetError('');
    try {
      const ret = await api<ReturnRecord>('/api/returns', {
        method: 'POST',
        body: {
          order_id: retOrderId,
          reason: retReason.trim(),
          is_refund: retRefund,
          refund_amount: Math.trunc(Number(retRefundAmount) || 0),
          restock: retRestock,
          items: valid,
        },
      });
      setRetOpen(false);
      toast.success(`Retur ${ret?.code || ''} tercatat.`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setRetError(err instanceof ApiError ? err.message : 'Gagal mencatat retur.');
    } finally {
      setRetBusy(false);
    }
  };

  const settle = async () => {
    if (!pendingSettle || settlingId !== null) return;
    setSettlingId(pendingSettle.order_id);
    try {
      await api(`/api/receivables/${pendingSettle.order_id}/settle`, { method: 'POST', body: {} });
      toast.success('Piutang dilunasi.');
      setPendingSettle(null);
      await load();
      onDataChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal melunasi piutang.');
    } finally {
      setSettlingId(null);
    }
  };

  const openReturn = () => {
    setRetOrderId(activeOrders[0]?.id || 0);
    setRetReason('');
    setRetRefund(false);
    setRetRefundAmount(0);
    setRetRestock(true);
    setRetError('');
    setRetOpen(true);
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Penjualan</p>
          <h1 className={styles.title}>Pelanggan, Piutang & Retur</h1>
          <p className={styles.sub}>Master pelanggan, piutang terbuka, dan retur/refund.</p>
        </div>
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" onClick={openReturn}>Catat retur</TactileButton>
          <TactileButton type="button" onClick={() => { setCusError(''); setCusOpen(true); }}>Tambah pelanggan</TactileButton>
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
            <h2>Master pelanggan</h2>
            <p className={styles.panelSub}>Dipakai untuk snapshot pesanan dan batas kredit.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Kode</th><th scope="col">Nama</th><th scope="col">Telepon</th><th scope="col" className={styles.num}>Batas kredit</th></tr></thead>
            <tbody>
              {loading && customers.length === 0 ? (
                <tr><td colSpan={4}><WarmSkeleton lines={2} /></td></tr>
              ) : customers.length === 0 ? (
                <tr><td colSpan={4}><div className={styles.empty}><strong>Belum ada pelanggan</strong><p>Master pelanggan belum diisi.</p></div></td></tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id}>
                    <td className={styles.mono}>{c.code}</td>
                    <td>{c.name}</td>
                    <td>{c.phone || '—'}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{c.credit_limit ? formatIDR(c.credit_limit) : '—'}</td>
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
            <h2>Piutang terbuka</h2>
            <p className={styles.panelSub}>Pesanan pending dikurangi retur.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Pesanan</th><th scope="col">Pelanggan</th><th scope="col" className={styles.num}>Total</th><th scope="col" className={styles.num}>Sudah diretur</th><th scope="col" className={styles.num}>Sisa</th><th scope="col" className={styles.num}>Aksi</th></tr></thead>
            <tbody>
              {receivables.length === 0 ? (
                <tr><td colSpan={6}><div className={styles.empty}><strong>Tidak ada piutang terbuka</strong><p>Semua pesanan sudah lunas.</p></div></td></tr>
              ) : (
                receivables.map((r) => (
                  <tr key={r.order_id}>
                    <td className={styles.mono}>{r.order_code}</td>
                    <td>{r.customer_name}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{formatIDR(r.total)}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{formatIDR(r.refunded)}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}><strong>{formatIDR(r.outstanding)}</strong></td>
                    <td className={[styles.num].join(' ')}>
                      {isAdmin ? (
                        <TactileButton type="button" variant="outline" size="sm" onClick={() => setPendingSettle(r)}>Lunasi</TactileButton>
                      ) : null}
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
            <h2>Retur / refund</h2>
            <p className={styles.panelSub}>Retur tercatat mengurangi piutang dan dapat mengembalikan stok.</p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Kode</th><th scope="col">Pesanan</th><th scope="col">Alasan</th><th scope="col" className={styles.num}>Refund</th><th scope="col">Stok</th></tr></thead>
            <tbody>
              {returns.length === 0 ? (
                <tr><td colSpan={5}><div className={styles.empty}><strong>Belum ada retur</strong><p>Retur/refund akan tampil di sini.</p></div></td></tr>
              ) : (
                returns.map((r) => (
                  <tr key={r.id}>
                    <td className={styles.mono}>{r.code}</td>
                    <td>{r.order_id}</td>
                    <td>{r.reason || '—'}</td>
                    <td className={[styles.num, styles.numCell].join(' ')}>{r.is_refund ? formatIDR(r.refund_amount) : '—'}</td>
                    <td>{r.restock ? 'Restok' : 'Tanpa restok'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer
        open={cusOpen}
        onOpenChange={(open) => { if (!cusBusy) setCusOpen(open); }}
        title="Tambah pelanggan"
        description="Master pelanggan untuk pesanan dan piutang."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={cusBusy} onClick={() => setCusOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="customerForm" loading={cusBusy}>Simpan pelanggan</TactileButton>
          </>
        )}
      >
        <form id="customerForm" onSubmit={submitCustomer} noValidate>
          {cusError ? <div className={styles.alert} role="alert">{cusError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="cusName">Nama pelanggan</label>
              <input id="cusName" value={cusName} onChange={(e) => setCusName(e.target.value)} placeholder="Nama pelanggan" />
            </div>
            <div className={styles.field}>
              <label htmlFor="cusPhone">Telepon</label>
              <input id="cusPhone" value={cusPhone} onChange={(e) => setCusPhone(e.target.value)} placeholder="08…" />
            </div>
            <div className={styles.field}>
              <label htmlFor="cusEmail">Email</label>
              <input id="cusEmail" type="email" value={cusEmail} onChange={(e) => setCusEmail(e.target.value)} placeholder="email@pelanggan.id" />
            </div>
            <div className={styles.field}>
              <label htmlFor="cusCredit">Batas kredit (Rp, 0 = tanpa batas)</label>
              <input id="cusCredit" type="number" min={0} step={1} inputMode="numeric" value={cusCredit} onChange={(e) => setCusCredit(Math.trunc(Number(e.target.value) || 0))} className={styles.numCell} />
            </div>
            <div className={styles.fieldFull}>
              <label htmlFor="cusAddress">Alamat</label>
              <input id="cusAddress" value={cusAddress} onChange={(e) => setCusAddress(e.target.value)} placeholder="Alamat (opsional)" />
            </div>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={retOpen}
        onOpenChange={(open) => { if (!retBusy) setRetOpen(open); }}
        title="Catat retur / refund"
        description="Pilih pesanan aktif lalu isi qty retur per item."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={retBusy} onClick={() => setRetOpen(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="returnForm" loading={retBusy}>Catat retur</TactileButton>
          </>
        )}
      >
        <form id="returnForm" onSubmit={submitReturn} noValidate>
          {retError ? <div className={styles.alert} role="alert">{retError}</div> : null}
          <div className={styles.field}>
            <label htmlFor="retOrder">Pesanan</label>
            <select id="retOrder" value={retOrderId} onChange={(e) => setRetOrderId(Number(e.target.value) || 0)}>
              {activeOrders.length === 0 ? <option value="">(tidak ada pesanan aktif)</option> : null}
              {activeOrders.map((o) => <option key={o.id} value={o.id}>{o.code} — {o.customer} ({formatIDR(o.total)})</option>)}
            </select>
          </div>
          <div className={styles.retItems}>
            {selectedOrder ? (
              (selectedOrder.items || []).map((item, idx) => {
                const draft = retItems[idx] || { product_id: item.product_id, qty: 0, price: item.price || 0 };
                return (
                  <div key={item.product_id} className={styles.retRow}>
                    <span className={styles.retLabel}>{item.product_name} — terjual ×{formatNumber(item.qty)}</span>
                    <div className={styles.fieldQty}>
                      <label className={styles.srOnly} htmlFor={`retQty-${idx}`}>Qty retur</label>
                      <input
                        id={`retQty-${idx}`}
                        type="number"
                        min={0}
                        max={item.qty}
                        step={1}
                        inputMode="numeric"
                        value={draft.qty}
                        onChange={(e) => setRetItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.trunc(Number(e.target.value) || 0) } : r)))}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className={styles.sub}>Belum ada pesanan aktif untuk diretur.</p>
            )}
          </div>
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="retReason">Alasan retur</label>
              <input id="retReason" value={retReason} onChange={(e) => setRetReason(e.target.value)} placeholder="Opsional" />
            </div>
            <div className={styles.field}>
              <label htmlFor="retRefundAmount">Jumlah refund (Rp)</label>
              <input id="retRefundAmount" type="number" min={0} step={1} inputMode="numeric" value={retRefundAmount} disabled={!retRefund} onChange={(e) => setRetRefundAmount(Math.trunc(Number(e.target.value) || 0))} className={styles.numCell} />
            </div>
          </div>
          <label className={styles.checkField}>
            <input type="checkbox" checked={retRefund} onChange={(e) => setRetRefund(e.target.checked)} />
            Sertakan refund uang
          </label>
          <label className={styles.checkField}>
            <input type="checkbox" checked={retRestock} onChange={(e) => setRetRestock(e.target.checked)} />
            Kembalikan stok ke katalog (restok)
          </label>
        </form>
      </Drawer>

      <Modal
        open={pendingSettle !== null}
        onOpenChange={(open) => { if (!open && settlingId === null) setPendingSettle(null); }}
        title="Lunasi piutang?"
        description={pendingSettle ? `Tandai pesanan ${pendingSettle.order_code} lunas.` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={settlingId !== null} onClick={() => setPendingSettle(null)}>Batal</TactileButton>
            <TactileButton type="button" loading={settlingId !== null} onClick={() => void settle()}>Lunasi sekarang</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>
          Sisa piutang <strong>{pendingSettle ? formatIDR(pendingSettle.outstanding) : '—'}</strong> akan ditandai lunas.
        </p>
      </Modal>
    </div>
  );
}
