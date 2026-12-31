import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Profile, TenantMeta, Workspace } from '../../lib/types';
import { formatDateTime, formatNumber } from '../../lib/format';
import { ACCENTS, ACCENT_LABELS, useTheme, type Accent } from '../../components/shell/ThemeProvider';
import { Drawer, Modal, TactileButton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './SettingsPage.module.css';

type SettingsPageProps = {
  user: Profile | null;
  workspace: Workspace | null;
  onWorkspaceChanged: (ws: Workspace | null) => void;
  onProfileUpdated: (user: Profile) => void;
  onTenantSwitched: () => void;
};

export function SettingsPage({ user, workspace, onWorkspaceChanged, onProfileUpdated, onTenantSwitched }: SettingsPageProps) {
  const toast = useToast();
  const { accent: themeAccent, setAccent: setThemeAccent } = useTheme();

  const [displayName, setDisplayName] = useState(user?.name || '');
  const [profileError, setProfileError] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);

  const [pwOld, setPwOld] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [tenants, setTenants] = useState<TenantMeta[]>([]);
  const [tenantError, setTenantError] = useState('');
  const [tenantBusy, setTenantBusy] = useState(false);
  const [newSlug, setNewSlug] = useState('');
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [currentTenant, setCurrentTenant] = useState(() => {
    try {
      return localStorage.getItem('tenant') || 'default';
    } catch {
      return 'default';
    }
  });
  const [pendingToggle, setPendingToggle] = useState<TenantMeta | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreData, setRestoreData] = useState<unknown>(null);
  const [restoreName, setRestoreName] = useState('');
  const [restoreSummary, setRestoreSummary] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const isAdmin = user?.role === 'admin';
  const canManage = currentTenant === 'default' && (workspace?.permissions?.includes('tenant.manage') ?? isAdmin);

  useEffect(() => {
    setDisplayName(user?.name || '');
  }, [user?.name]);

  const loadWorkspace = async () => {
    try {
      const ws = await api<Workspace>('/api/workspace');
      onWorkspaceChanged(ws);
      if (ws?.accent) setThemeAccent(String(ws.accent));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal memuat data workspace.');
    }
  };

  const loadTenants = async () => {
    if (!canManage) {
      setTenants([]);
      return;
    }
    try {
      const res = await api<{ tenants?: unknown[]; metadata?: TenantMeta[] }>('/api/tenants');
      const metas = Array.isArray(res?.metadata) && res.metadata.length
        ? res.metadata
        : Array.isArray(res?.tenants)
          ? (res.tenants as TenantMeta[])
          : [];
      setTenants(metas.filter((t) => t && typeof t === 'object' && t.slug));
      setTenantError('');
    } catch (err) {
      setTenantError(err instanceof ApiError ? err.message : 'Gagal memuat daftar tenant.');
    }
  };

  useEffect(() => {
    void loadTenants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  const submitProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (profileBusy) return;
    const name = displayName.trim();
    if (!name) { setProfileError('Nama tampil wajib diisi.'); return; }
    if (name.length > 120) { setProfileError('Nama tampil maksimal 120 karakter.'); return; }
    setProfileBusy(true);
    setProfileError('');
    try {
      const updated = await api<Profile>('/api/me', { method: 'PUT', body: { name } });
      onProfileUpdated(updated);
      toast.success('Nama tampil diperbarui.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setProfileBusy(false);
    }
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (pwBusy) return;
    if (pwNew.length < 6) { setPwError('Password baru minimal 6 karakter.'); return; }
    if (pwNew !== pwConfirm) { setPwError('Konfirmasi password baru tidak cocok.'); return; }
    setPwBusy(true);
    setPwError('');
    try {
      await api('/api/me/password', { method: 'PUT', body: { old_password: pwOld, new_password: pwNew } });
      setPwOld('');
      setPwNew('');
      setPwConfirm('');
      toast.success('Password berhasil diganti. Sesi lain Anda telah dicabut.');
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : 'Gagal mengganti password.');
    } finally {
      setPwBusy(false);
    }
  };

  const updateTenant = async (slug: string, body: Record<string, unknown>, success: string) => {
    setTenantError('');
    try {
      await api(`/api/tenants/${encodeURIComponent(slug)}`, { method: 'PATCH', body });
      toast.success(success);
      await loadWorkspace();
      await loadTenants();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memperbarui tenant.';
      setTenantError(msg);
      toast.error(msg);
    }
  };

  const applyAccent = async (next: Accent) => {
    setThemeAccent(next);
    await updateTenant(currentTenant, { accent: next }, `Warna aksen diubah ke ${ACCENT_LABELS[next]}.`);
  };

  const toggleTenant = async () => {
    if (!pendingToggle) return;
    const next = pendingToggle.status === 'active' ? 'suspended' : 'active';
    setToggleBusy(true);
    try {
      await updateTenant(
        pendingToggle.slug,
        { status: next },
        next === 'suspended' ? `Tenant "${pendingToggle.slug}" dinonaktifkan.` : `Tenant "${pendingToggle.slug}" diaktifkan kembali.`,
      );
      setPendingToggle(null);
    } finally {
      setToggleBusy(false);
    }
  };

  const createTenant = async (event: FormEvent) => {
    event.preventDefault();
    if (tenantBusy) return;
    const slug = newSlug.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(slug) || slug === 'default') {
      setTenantError('Slug tidak valid (2-40 karakter huruf kecil/angka/-/_).');
      return;
    }
    if (!newAdminUser.trim()) { setTenantError('Username admin wajib diisi.'); return; }
    if (newAdminPass.length < 6) { setTenantError('Password admin minimal 6 karakter.'); return; }
    setTenantBusy(true);
    setTenantError('');
    try {
      await api('/api/tenants', {
        method: 'POST',
        body: { slug, admin_username: newAdminUser.trim(), admin_name: newAdminName.trim(), admin_password: newAdminPass },
      });
      toast.success(`Tenant "${slug}" dibuat.`);
      setNewSlug('');
      setNewAdminUser('');
      setNewAdminName('');
      setNewAdminPass('');
      await loadTenants();
    } catch (err) {
      setTenantError(err instanceof ApiError ? err.message : 'Gagal membuat tenant.');
    } finally {
      setTenantBusy(false);
    }
  };

  const switchTenant = (slug: string) => {
    try {
      localStorage.setItem('tenant', slug);
    } catch {
      /* abaikan */
    }
    setCurrentTenant(slug);
    toast.info(`Tenant aktif: ${slug}. Memuat ulang data…`);
    onTenantSwitched();
  };

  const downloadBackup = async () => {
    if (!isAdmin) return;
    setBackupBusy(true);
    try {
      const res = await fetch('/api/backup', { credentials: 'same-origin' });
      if (!res.ok) {
        let msg = `Permintaan gagal (${res.status}).`;
        try {
          const data = await res.json();
          if (data?.error) msg = data.error;
        } catch {
          /* abaikan */
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : 'katalog-batik-backup.json';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      toast.success('Backup JSON diunduh.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengunduh backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const onRestoreFile = async (file: File | null) => {
    if (!file) return;
    setRestoreError('');
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('File backup terlalu besar (maks 5 MB).');
      const text = await file.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('File bukan JSON yang valid.');
      }
      const problem = validateBackupShape(data);
      if (problem) throw new Error(problem);
      const shaped = data as { users: unknown[]; products?: unknown[]; orders?: unknown[]; movements?: unknown[] };
      setRestoreData(data);
      setRestoreName(file.name);
      setRestoreSummary(`Isi backup: ${shaped.users.length} pengguna, ${Array.isArray(shaped.products) ? shaped.products.length : 0} produk, ${Array.isArray(shaped.orders) ? shaped.orders.length : 0} pesanan, ${Array.isArray(shaped.movements) ? shaped.movements.length : 0} mutasi stok.`);
      setRestoreOpen(true);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Gagal membaca file backup.');
      toast.error(err instanceof Error ? err.message : 'Gagal membaca file backup.');
    }
  };

  const confirmRestore = async () => {
    if (!restoreData || restoreBusy) return;
    setRestoreBusy(true);
    setRestoreError('');
    try {
      await api('/api/restore', { method: 'POST', body: { confirm: true, data: restoreData } });
      setRestoreData(null);
      setRestoreOpen(false);
      try {
        sessionStorage.setItem('kb-restore-ok', '1');
      } catch {
        /* abaikan */
      }
      toast.success('Backup dipulihkan. Memuat ulang data…');
      setTimeout(() => window.location.reload(), 700);
    } catch (err) {
      setRestoreError(err instanceof ApiError ? err.message : 'Gagal memulihkan backup.');
      setRestoreBusy(false);
    }
  };

  const lastLogin = (() => {
    if (!user?.username) return null;
    try {
      const raw = localStorage.getItem(`kb-last-login:${user.username}`);
      return raw && !Number.isNaN(Date.parse(raw)) ? raw : null;
    } catch {
      return null;
    }
  })();

  const plans = ['free', 'pro', 'enterprise'] as const;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Pengaturan</p>
          <h1 className={styles.title}>Pengaturan</h1>
          <p className={styles.sub}>Profil, keamanan, workspace, dan data.</p>
        </div>
      </div>

      <div className={styles.grid}>
        <section className={styles.panel} aria-label="Profil">
          <h2>Profil saya</h2>
          <p className={styles.panelSub}>Nama tampil dipakai di daftar pengguna dan aktivitas.</p>
          <div className={styles.kv}>
            <span className={styles.k}>Username</span><span>{user?.username || '—'}</span>
            <span className={styles.k}>Peran</span>
            <span><span className={[styles.tag, isAdmin ? styles.tagAdmin : styles.tagUser].join(' ')}>{user?.role || 'user'}</span></span>
            <span className={styles.k}>Login terakhir</span><span>{lastLogin ? formatDateTime(lastLogin) : 'Belum ada catatan login sebelumnya'}</span>
          </div>
          <form onSubmit={submitProfile} noValidate>
            {profileError ? <div className={styles.alert} role="alert">{profileError}</div> : null}
            <div className={styles.field}>
              <label htmlFor="setName">Nama tampil</label>
              <input id="setName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <TactileButton type="submit" loading={profileBusy}>Simpan profil</TactileButton>
          </form>
        </section>

        <section className={styles.panel} aria-label="Keamanan">
          <h2>Ganti password</h2>
          <p className={styles.panelSub}>Sesi lain Anda akan dicabut setelah password diganti.</p>
          <form onSubmit={submitPassword} noValidate>
            {pwError ? <div className={styles.alert} role="alert">{pwError}</div> : null}
            <div className={styles.field}>
              <label htmlFor="pwOld">Password saat ini</label>
              <input id="pwOld" type="password" value={pwOld} onChange={(e) => setPwOld(e.target.value)} autoComplete="current-password" />
            </div>
            <div className={styles.field}>
              <label htmlFor="pwNew">Password baru</label>
              <input id="pwNew" type="password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} placeholder="Minimal 6 karakter" autoComplete="new-password" />
            </div>
            <div className={styles.field}>
              <label htmlFor="pwConfirm">Konfirmasi password baru</label>
              <input id="pwConfirm" type="password" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} autoComplete="new-password" />
            </div>
            <TactileButton type="submit" loading={pwBusy}>Ganti password</TactileButton>
          </form>
        </section>

        <section className={[styles.panel, styles.wide].join(' ')} aria-label="Workspace">
          <h2>Workspace</h2>
          <p className={styles.panelSub}>Identitas, paket, status, dan kuota tenant aktif.</p>
          {workspace ? (
            <>
              <div className={styles.wsGrid}>
                <div><span className={styles.k}>Nama</span><strong className={styles.wsName}>{workspace.name || workspace.slug || '—'}</strong></div>
                <div><span className={styles.k}>Slug</span><span className={styles.mono}>{workspace.slug || currentTenant}</span></div>
                <div><span className={styles.k}>Paket</span><span className={[styles.tag, styles.tagOutline].join(' ')}>{String(workspace.plan || 'free').toLowerCase()}</span></div>
                <div>
                  <span className={styles.k}>Status</span>
                  <span className={[styles.tag, String(workspace.status).toLowerCase() === 'active' ? styles.tagAdmin : styles.tagDanger].join(' ')}>
                    {String(workspace.status || 'active').toLowerCase()}
                  </span>
                </div>
              </div>
              <div className={styles.quota}>
                <QuotaRow label="Produk" used={workspace.usage?.products} limit={workspace.limits?.products} />
                <QuotaRow label="Pengguna" used={workspace.usage?.users} limit={workspace.limits?.users} />
                <QuotaRow label="Lokasi" used={workspace.usage?.locations} limit={workspace.limits?.locations} />
              </div>
              <div className={styles.accentBox}>
                <span className={styles.k}>Aksen workspace</span>
                <div className={styles.accentCards} role="radiogroup" aria-label="Preset aksen workspace">
                  {ACCENTS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={themeAccent === a}
                      className={[styles.accentCard, themeAccent === a ? styles.accentCardActive : ''].filter(Boolean).join(' ')}
                      disabled={!canManage}
                      onClick={() => void applyAccent(a)}
                    >
                      <span className={[styles.accentChip, styles[`chip-${a}`]].join(' ')} aria-hidden="true" />
                      <strong>{ACCENT_LABELS[a]}</strong>
                    </button>
                  ))}
                </div>
                <p className={styles.hint}>
                  {canManage ? 'Preset diterapkan ke seluruh tombol, tab aktif, dan indikator workspace ini.' : 'Hanya pengelola tenant default yang dapat mengubah aksen.'}
                </p>
              </div>
            </>
          ) : (
            <p className={styles.panelSub}>Data workspace tidak tersedia. Muat ulang halaman atau periksa tenant aktif.</p>
          )}
        </section>

        <section className={[styles.panel, styles.wide].join(' ')} aria-label="Tenant">
          <h2>Tenant</h2>
          <p className={styles.panelSub}>Pilih tenant aktif dan kelola paket/status (hanya pengelola tenant default).</p>
          {tenantError ? <div className={styles.alert} role="alert">{tenantError}</div> : null}
          <div className={styles.tenantSwitch}>
            <label className={styles.fieldInline}>
              <span>Tenant aktif</span>
              <select value={currentTenant} onChange={(e) => switchTenant(e.target.value)} aria-label="Tenant aktif">
                {canManage && tenants.length > 0
                  ? tenants.map((t) => <option key={t.slug} value={t.slug}>{t.slug}</option>)
                  : <option value={currentTenant}>{currentTenant}</option>}
              </select>
            </label>
            <span className={styles.hint}>Tenant aktif: <strong className={styles.mono}>{currentTenant}</strong></span>
          </div>

          {canManage ? (
            <>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead><tr><th scope="col">Tenant</th><th scope="col">Paket</th><th scope="col">Status</th><th scope="col" className={styles.num}>Aksi</th></tr></thead>
                  <tbody>
                    {tenants.length === 0 ? (
                      <tr><td colSpan={4}><div className={styles.empty}><strong>Belum ada tenant</strong><p>Buat tenant baru di bawah.</p></div></td></tr>
                    ) : (
                      tenants.map((t) => {
                        const isDefault = t.slug === 'default';
                        const status = t.status === 'suspended' ? 'suspended' : 'active';
                        return (
                          <tr key={t.slug}>
                            <td>
                              <strong>{t.name || t.slug}</strong>
                              <span className={styles.cellSub + ' ' + styles.mono}>{t.slug}</span>
                              <span className={styles.cellSub}>
                                Produk {limitText(t.limits?.products)} · Pengguna {limitText(t.limits?.users)} · Lokasi {limitText(t.limits?.locations)}
                              </span>
                            </td>
                            <td>
                              <select
                                value={String(t.plan || 'free').toLowerCase()}
                                aria-label={`Paket tenant ${t.slug}`}
                                onChange={(e) => void updateTenant(t.slug, { plan: e.target.value }, `Paket tenant "${t.slug}" diubah ke ${e.target.value}.`)}
                              >
                                {plans.map((p) => <option key={p} value={p}>{p}</option>)}
                              </select>
                            </td>
                            <td><span className={[styles.tag, status === 'active' ? styles.tagAdmin : styles.tagDanger].join(' ')}>{status}</span></td>
                            <td className={[styles.num].join(' ')}>
                              <TactileButton
                                type="button"
                                variant={status === 'active' ? 'danger' : 'outline'}
                                size="sm"
                                disabled={isDefault && status === 'active'}
                                title={isDefault && status === 'active' ? 'Tenant default tidak dapat dinonaktifkan' : undefined}
                                onClick={() => setPendingToggle(t)}
                              >
                                {status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                              </TactileButton>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <form onSubmit={createTenant} noValidate className={styles.createTenant}>
                <h3>Buat tenant baru</h3>
                <div className={styles.formGrid}>
                  <div className={styles.field}>
                    <label htmlFor="tenantSlug">Slug tenant</label>
                    <input id="tenantSlug" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="mis. cabang-solo" className={styles.mono} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="tenantAdminUser">Username admin tenant</label>
                    <input id="tenantAdminUser" value={newAdminUser} onChange={(e) => setNewAdminUser(e.target.value)} placeholder="username admin" />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="tenantAdminName">Nama admin</label>
                    <input id="tenantAdminName" value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)} placeholder="Nama admin tenant" />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="tenantAdminPass">Password admin</label>
                    <input id="tenantAdminPass" type="password" value={newAdminPass} onChange={(e) => setNewAdminPass(e.target.value)} placeholder="Minimal 6 karakter" autoComplete="new-password" />
                  </div>
                </div>
                <TactileButton type="submit" loading={tenantBusy}>Buat tenant</TactileButton>
              </form>
            </>
          ) : (
            <p className={styles.hint}>Panel pengelolaan tenant hanya tersedia untuk pengelola tenant default.</p>
          )}
        </section>

        <section className={[styles.panel, styles.wide].join(' ')} aria-label="Data">
          <h2>Data & preferensi lokal</h2>
          <p className={styles.panelSub}>Backup JSON hanya untuk admin; restore menimpa data tenant aktif.</p>
          {restoreError ? <div className={styles.alert} role="alert">{restoreError}</div> : null}
          <div className={styles.dataActions}>
            <TactileButton type="button" variant="outline" loading={backupBusy} disabled={!isAdmin} onClick={() => void downloadBackup()}>Unduh backup JSON</TactileButton>
            <label className={styles.fileLabel}>
              <span>Restore dari file JSON</span>
              <input
                type="file"
                accept="application/json,.json"
                disabled={!isAdmin}
                onChange={(e) => void onRestoreFile(e.target.files?.[0] || null)}
              />
            </label>
            <TactileButton
              type="button"
              variant="outline"
              onClick={() => {
                try {
                  localStorage.removeItem('kb-prefs');
                  localStorage.removeItem('kb-order-prefs');
                } catch {
                  /* abaikan */
                }
                setThemeAccent('sogan');
                toast.success('Preferensi lokal direset ke bawaan.');
              }}
            >
              Reset preferensi lokal
            </TactileButton>
          </div>
          {!isAdmin ? <p className={styles.hint}>Backup dan restore hanya tersedia untuk administrator.</p> : null}
        </section>
      </div>

      <Modal
        open={pendingToggle !== null}
        onOpenChange={(open) => { if (!open && !toggleBusy) setPendingToggle(null); }}
        title={pendingToggle?.status === 'active' ? 'Nonaktifkan tenant?' : 'Aktifkan tenant?'}
        description={pendingToggle ? `Tenant "${pendingToggle.slug}" ${pendingToggle.status === 'active' ? 'tidak dapat diakses sementara' : 'akan dapat diakses kembali'}.` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={toggleBusy} onClick={() => setPendingToggle(null)}>Batal</TactileButton>
            <TactileButton type="button" variant={pendingToggle?.status === 'active' ? 'danger' : 'primary'} loading={toggleBusy} onClick={() => void toggleTenant()}>
              {pendingToggle?.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
            </TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>
          {pendingToggle?.status === 'active'
            ? 'Pengguna tenant ini tidak dapat masuk sampai tenant diaktifkan kembali.'
            : 'Tenant ini akan dapat diakses kembali oleh penggunanya.'}
        </p>
      </Modal>

      <Drawer
        open={restoreOpen}
        onOpenChange={(open) => { if (!open && !restoreBusy) { setRestoreOpen(false); setRestoreData(null); } }}
        title="Pulihkan backup?"
        description={restoreName ? `File: ${restoreName}` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={restoreBusy} onClick={() => { setRestoreOpen(false); setRestoreData(null); }}>Batal</TactileButton>
            <TactileButton type="button" variant="danger" loading={restoreBusy} onClick={() => void confirmRestore()}>Pulihkan sekarang</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>{restoreSummary}</p>
        <p className={styles.sub}>Restore menimpa seluruh data tenant aktif dan tidak dapat dibatalkan. Pastikan file backup benar sebelum melanjutkan.</p>
        {restoreError ? <div className={styles.alert} role="alert">{restoreError}</div> : null}
      </Drawer>
    </div>
  );
}

function QuotaRow({ label, used, limit }: { label: string; used?: number; limit?: number }) {
  const u = Number(used) || 0;
  const lim = Number(limit) || 0;
  const unlimited = lim <= 0;
  const pct = unlimited ? 0 : Math.min(100, Math.round((u / lim) * 100));
  const fillClass = unlimited ? '' : u >= lim ? styles.fillOut : pct >= 80 ? styles.fillLow : '';
  const valueText = unlimited ? `${formatNumber(u)} / Tak terbatas` : `${formatNumber(u)} / ${formatNumber(lim)}`;
  return (
    <div className={styles.quotaRow}>
      <div className={styles.quotaHead}><span>{label}</span><span>{valueText}</span></div>
      {unlimited ? (
        <div className={styles.progress} aria-hidden="true"><span className={styles.progressFill} style={{ width: '0%' }} /></div>
      ) : (
        <div className={styles.progress} role="progressbar" aria-label={`Kuota ${label}`} aria-valuemin={0} aria-valuemax={lim} aria-valuenow={Math.min(u, lim)}>
          <span className={[styles.progressFill, fillClass].join(' ')} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

function limitText(lim?: number): string {
  const n = Number(lim);
  if (!Number.isFinite(n) || n <= 0) return 'Tak terbatas';
  return String(n);
}

function validateBackupShape(data: unknown): string {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'File backup harus berupa objek JSON.';
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.users) || obj.users.length === 0) return 'Backup tidak memiliki daftar pengguna.';
  if (!obj.users.some((u) => u && typeof u === 'object' && (u as { role?: string }).role === 'admin')) return 'Backup harus memiliki minimal satu admin.';
  for (const key of ['products', 'movements', 'orders']) {
    if (obj[key] != null && !Array.isArray(obj[key])) return `Bagian "${key}" pada backup harus berupa array.`;
  }
  return '';
}
