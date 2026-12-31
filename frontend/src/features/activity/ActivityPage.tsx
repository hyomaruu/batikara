import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { ActivityEntry } from '../../lib/types';
import { activityInfo, formatDateTime } from '../../lib/format';
import { TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './ActivityPage.module.css';

type ActivityPageProps = {
  canPurge?: boolean;
};

const FILTERS = [
  { value: '', label: 'Semua' },
  { value: 'auth', label: 'Autentikasi' },
  { value: 'product', label: 'Produk' },
  { value: 'stock', label: 'Stok' },
  { value: 'order', label: 'Pesanan' },
  { value: 'user', label: 'Pengguna & peran' },
  { value: 'profile', label: 'Profil' },
  { value: 'other', label: 'Lainnya' },
] as const;

export function ActivityPage({ canPurge = false }: ActivityPageProps) {
  const toast = useToast();
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [purging, setPurging] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api<{ activities: ActivityEntry[] }>('/api/activity');
      setActivities(Array.isArray(res?.activities) ? res.activities : []);
      setError('');
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) {
        setError(err instanceof ApiError ? err.message : 'Gagal memuat aktivitas.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = useMemo(
    () => (filter ? activities.filter((a) => activityInfo(a.action).group === filter) : activities),
    [activities, filter],
  );

  const purge = async () => {
    setPurging(true);
    try {
      const res = await api<{ ok: boolean; removed: number }>('/api/activity', { method: 'DELETE' });
      toast.success(`${res.removed} entri aktivitas dibersihkan.`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal membersihkan aktivitas.');
    } finally {
      setPurging(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Audit trail</p>
          <h1 className={styles.title}>Aktivitas</h1>
          <p className={styles.sub}>Catatan aksi pengguna yang tersimpan permanen di database SQLite.</p>
        </div>
        <div className={styles.headActions}>
          {canPurge ? (
            <TactileButton type="button" variant="danger" size="sm" loading={purging} onClick={() => void purge()}>Bersihkan audit</TactileButton>
          ) : null}
          <TactileButton type="button" variant="outline" size="sm" loading={loading} onClick={() => void load()}>Muat ulang</TactileButton>
        </div>
      </div>

      {error ? (
        <div className={styles.alert} role="alert">
          <span>{error}</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
        </div>
      ) : null}

      <div className={styles.toolbar}>
        <label className={styles.selectField}>
          <span>Jenis aktivitas</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter jenis aktivitas">
            {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <p className={styles.count} aria-live="polite">
          {activities.length
            ? `${list.length} dari ${activities.length} aktivitas ditampilkan. `
            : ''}
          Audit trail tersimpan permanen di database SQLite (retensi otomatis: 50 entri terbaru, maks. 30 hari). Riwayat pergerakan stok juga permanen di database SQLite (data.db).
        </p>
      </div>

      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Waktu</th>
                <th scope="col">Aktor</th>
                <th scope="col">Aksi</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {loading && activities.length === 0 ? (
                <tr><td colSpan={4}><WarmSkeleton lines={4} /></td></tr>
              ) : list.length === 0 ? (
                <tr>
                  <td colSpan={4}>
                    <div className={styles.empty}>
                      <div className={styles.emptyIco} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l2.5-6 5 12L17 12h4" /></svg>
                      </div>
                      <strong>{activities.length ? 'Tidak ada aktivitas untuk filter ini' : 'Belum ada aktivitas'}</strong>
                      <p>{activities.length ? 'Pilih jenis aktivitas lain atau tampilkan semua.' : 'Aksi pengguna akan muncul di sini setelah ada aktivitas di ruang kerja.'}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                list.map((a, i) => {
                  const info = activityInfo(a.action);
                  return (
                    <tr key={`${a.ts}-${i}`}>
                      <td><time className={styles.time} dateTime={a.ts || undefined}>{formatDateTime(a.ts)}</time></td>
                      <td><span className={styles.actor}>{a.actor || 'sistem'}</span></td>
                      <td><span className={[styles.tag, styles[info.cls]].join(' ')}>{info.label}</span></td>
                      <td><div className={styles.detail} title={a.detail || '—'}>{a.detail || '—'}</div></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
