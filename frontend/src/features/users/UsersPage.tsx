import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Profile, Role } from '../../lib/types';
import { formatNumber, initials } from '../../lib/format';
import { Drawer, Modal, TactileButton, WarmSkeleton } from '../../components/motion';
import { useToast } from '../../components/shell/Toast';
import styles from './UsersPage.module.css';

type UsersPageProps = {
  currentUser: Profile | null;
  onUsersChanged?: () => void;
};

const PERMISSIONS = [
  'product.read', 'product.write', 'product.delete', 'stock.adjust',
  'order.read', 'order.write', 'order.status',
  'user.read', 'user.write', 'user.delete',
  'activity.read', 'activity.purge',
  'tenant.manage',
] as const;

export function UsersPage({ currentUser, onUsersChanged }: UsersPageProps) {
  const toast = useToast();
  const [users, setUsers] = useState<Profile[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [userDrawer, setUserDrawer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uName, setUName] = useState('');
  const [uRole, setURole] = useState('user');
  const [uPassword, setUPassword] = useState('');

  const [pendingDelete, setPendingDelete] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [roleDrawer, setRoleDrawer] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [rName, setRName] = useState('');
  const [rLabel, setRLabel] = useState('');
  const [rPerms, setRPerms] = useState<string[]>([]);
  const [roleError, setRoleError] = useState('');
  const [roleBusy, setRoleBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [ures, rres] = await Promise.all([
        api<{ users: Profile[] }>('/api/users'),
        api<Role[]>('/api/roles').catch(() => [] as Role[]),
      ]);
      setUsers(Array.isArray(ures?.users) ? ures.users : []);
      setRoles(Array.isArray(rres) ? rres : []);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat pengguna.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const adminCount = users.filter((u) => u.role === 'admin').length;

  const openCreateUser = () => {
    setUUsername('');
    setUName('');
    setURole('user');
    setUPassword('');
    setFormError('');
    setUserDrawer(true);
  };

  const submitUser = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const username = uUsername.trim();
    const name = uName.trim();
    if (!username || /[ /]/.test(username)) { setFormError('Username wajib diisi dan tidak boleh mengandung spasi atau garis miring.'); return; }
    if (!name) { setFormError('Nama wajib diisi.'); return; }
    if (uPassword.length < 6) { setFormError('Password minimal 6 karakter.'); return; }
    setBusy(true);
    setFormError('');
    try {
      const created = await api<Profile>('/api/users', { method: 'POST', body: { username, name, role: uRole, password: uPassword } });
      setUserDrawer(false);
      toast.success(`Pengguna "${created?.name || name}" ditambahkan.`);
      await load();
      onUsersChanged?.();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menambah pengguna.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api(`/api/users/${encodeURIComponent(pendingDelete.username)}`, { method: 'DELETE' });
      toast.success(`Pengguna "${pendingDelete.name || pendingDelete.username}" dihapus.`);
      setPendingDelete(null);
      await load();
      onUsersChanged?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus pengguna.');
    } finally {
      setDeleting(false);
    }
  };

  const openCreateRole = () => {
    setEditingRole(null);
    setRName('');
    setRLabel('');
    setRPerms(['product.read']);
    setRoleError('');
    setRoleDrawer(true);
  };

  const openEditRole = (role: Role) => {
    setEditingRole(role);
    setRName(role.name);
    setRLabel(role.label || '');
    setRPerms([...(role.permissions || [])]);
    setRoleError('');
    setRoleDrawer(true);
  };

  const togglePerm = (perm: string) => {
    setRPerms((prev) => (prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]));
  };

  const submitRole = async (event: FormEvent) => {
    event.preventDefault();
    if (roleBusy) return;
    const name = rName.trim().toLowerCase();
    const label = rLabel.trim();
    if (!name) { setRoleError('Nama peran wajib diisi.'); return; }
    if (!editingRole && !label) { setRoleError('Label peran wajib diisi.'); return; }
    if (rPerms.length === 0) { setRoleError('Pilih minimal satu izin.'); return; }
    setRoleBusy(true);
    setRoleError('');
    try {
      if (editingRole) {
        await api(`/api/roles/${encodeURIComponent(editingRole.name)}`, { method: 'PUT', body: { label, permissions: rPerms } });
        toast.success(`Peran "${editingRole.name}" diperbarui.`);
      } else {
        await api('/api/roles', { method: 'POST', body: { name, label, permissions: rPerms } });
        toast.success(`Peran "${name}" dibuat.`);
      }
      setRoleDrawer(false);
      await load();
    } catch (err) {
      setRoleError(err instanceof ApiError ? err.message : 'Gagal menyimpan peran.');
    } finally {
      setRoleBusy(false);
    }
  };

  const deleteRole = async (role: Role) => {
    if (role.is_system) return;
    try {
      await api(`/api/roles/${encodeURIComponent(role.name)}`, { method: 'DELETE' });
      toast.success(`Peran "${role.label || role.name}" dihapus.`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus peran.');
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Ruang kerja</p>
          <h1 className={styles.title}>Pengguna & Peran</h1>
          <p className={styles.sub}>Kelola akun login dan izin granular per peran.</p>
        </div>
        <div className={styles.headActions}>
          <TactileButton type="button" variant="outline" size="sm" onClick={openCreateRole}>Tambah peran</TactileButton>
          <TactileButton type="button" onClick={openCreateUser}>Tambah pengguna</TactileButton>
        </div>
      </div>

      {error ? (
        <div className={styles.alert} role="alert">
          <span>{error}</span>
          <TactileButton type="button" variant="outline" size="sm" onClick={() => void load()}>Coba lagi</TactileButton>
        </div>
      ) : null}

      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>Total pengguna</span>
          <span className={styles.kpiValue}>{formatNumber(users.length)}</span>
        </div>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>Administrator</span>
          <span className={styles.kpiValue}>{formatNumber(adminCount)}</span>
        </div>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>Pengguna biasa</span>
          <span className={styles.kpiValue}>{formatNumber(users.length - adminCount)}</span>
        </div>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>Peran terdaftar</span>
          <span className={styles.kpiValue}>{formatNumber(roles.length)}</span>
        </div>
      </div>

      <div className={styles.tableCard}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Pengguna</th>
                <th scope="col">Nama tampil</th>
                <th scope="col">Peran</th>
                <th scope="col" className={styles.num}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 ? (
                <tr><td colSpan={4}><WarmSkeleton lines={3} /></td></tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={4}>
                    <div className={styles.empty}>
                      <div className={styles.emptyIco} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5" /><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.5 15.3c2 .8 3.5 2.3 3.5 4.7" /></svg>
                      </div>
                      <strong>Belum ada pengguna</strong>
                      <p>Data pengguna tidak ditemukan.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const self = currentUser?.username === u.username;
                  const lastAdmin = u.role === 'admin' && adminCount <= 1;
                  const blocked = self || lastAdmin;
                  const displayName = u.name || u.username;
                  return (
                    <tr key={u.username}>
                      <td>
                        <div className={styles.userCell}>
                          <span className={styles.avatar} aria-hidden="true">{initials(displayName)}</span>
                          <div>
                            <strong>{u.username}</strong>
                            {self ? <span className={styles.you}>Anda</span> : null}
                            <small>{u.role === 'admin' ? 'Administrator' : 'Pengguna'}</small>
                          </div>
                        </div>
                      </td>
                      <td>{displayName}</td>
                      <td><span className={[styles.tag, u.role === 'admin' ? styles.tagAdmin : styles.tagUser].join(' ')}>{u.role}</span></td>
                      <td className={[styles.num, styles.actions].join(' ')}>
                        {blocked ? (
                          <span className={styles.selfNote}>{self ? 'Akun Anda' : 'Admin terakhir'}</span>
                        ) : (
                          <button
                            type="button"
                            className={styles.iconBtn}
                            title="Hapus pengguna"
                            aria-label={`Hapus pengguna ${displayName}`}
                            onClick={() => setPendingDelete(u)}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <section className={styles.rolesPanel}>
        <div className={styles.panelHead}>
          <div>
            <h2>Peran & izin</h2>
            <p className={styles.panelSub}>Peran sistem tidak dapat dihapus; izin menentukan akses menu dan mutasi.</p>
          </div>
          <TactileButton type="button" variant="outline" size="sm" onClick={openCreateRole}>Tambah peran</TactileButton>
        </div>
        {roles.length === 0 && !loading ? (
          <p className={styles.emptyMini}>Belum ada peran terdaftar.</p>
        ) : (
          <div className={styles.roleGrid}>
            {roles.map((role) => (
              <article key={role.name} className={styles.roleCard}>
                <div className={styles.roleTop}>
                  <strong>{role.label || role.name}</strong>
                  <span className={[styles.tag, role.is_system ? styles.tagAdmin : styles.tagOutline].join(' ')}>
                    {role.is_system ? 'Sistem' : role.name}
                  </span>
                </div>
                <p className={styles.perms}>
                  {(role.permissions || []).length ? role.permissions.join(' · ') : '—'}
                </p>
                {!role.is_system ? (
                  <div className={styles.roleActions}>
                    <TactileButton type="button" variant="outline" size="sm" onClick={() => openEditRole(role)}>Ubah izin</TactileButton>
                    <TactileButton type="button" variant="danger" size="sm" onClick={() => void deleteRole(role)}>Hapus</TactileButton>
                  </div>
                ) : (
                  <p className={styles.sysNote}>Peran bawaan sistem.</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <Drawer
        open={userDrawer}
        onOpenChange={(open) => { if (!busy) setUserDrawer(open); }}
        title="Tambah pengguna"
        description="Akun baru langsung dapat dipakai untuk masuk."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={busy} onClick={() => setUserDrawer(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="userForm" loading={busy}>Tambah pengguna</TactileButton>
          </>
        )}
      >
        <form id="userForm" onSubmit={submitUser} noValidate>
          {formError ? <div className={styles.alert} role="alert">{formError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="uUsername">Username</label>
              <input id="uUsername" value={uUsername} onChange={(e) => setUUsername(e.target.value)} placeholder="mis. siti" autoComplete="off" />
            </div>
            <div className={styles.field}>
              <label htmlFor="uName">Nama lengkap</label>
              <input id="uName" value={uName} onChange={(e) => setUName(e.target.value)} placeholder="Nama tampil" />
            </div>
            <div className={styles.field}>
              <label htmlFor="uRole">Peran</label>
              <select id="uRole" value={uRole} onChange={(e) => setURole(e.target.value)}>
                <option value="user">Pengguna</option>
                <option value="admin">Administrator</option>
              </select>
              <span className={styles.hint}>Daftar peran kustom tersedia di panel Peran & izin; pembuatan user memakai peran bawaan.</span>
            </div>
            <div className={styles.field}>
              <label htmlFor="uPassword">Password</label>
              <input id="uPassword" type="password" value={uPassword} onChange={(e) => setUPassword(e.target.value)} placeholder="Minimal 6 karakter" autoComplete="new-password" />
            </div>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={roleDrawer}
        onOpenChange={(open) => { if (!roleBusy) setRoleDrawer(open); }}
        title={editingRole ? `Ubah izin · ${editingRole.label || editingRole.name}` : 'Tambah peran'}
        description="Nama peran dipakai sebagai role pengguna; izin menentukan akses."
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={roleBusy} onClick={() => setRoleDrawer(false)}>Batal</TactileButton>
            <TactileButton type="submit" form="roleForm" loading={roleBusy}>{editingRole ? 'Simpan izin' : 'Buat peran'}</TactileButton>
          </>
        )}
      >
        <form id="roleForm" onSubmit={submitRole} noValidate>
          {roleError ? <div className={styles.alert} role="alert">{roleError}</div> : null}
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="rName">Nama peran</label>
              <input id="rName" value={rName} onChange={(e) => setRName(e.target.value)} disabled={!!editingRole} placeholder="mis. kasir" />
              {editingRole ? <span className={styles.hint}>Nama peran tidak dapat diubah.</span> : null}
            </div>
            <div className={styles.field}>
              <label htmlFor="rLabel">Label tampil</label>
              <input id="rLabel" value={rLabel} onChange={(e) => setRLabel(e.target.value)} placeholder="mis. Kasir Toko" />
            </div>
          </div>
          <fieldset className={styles.permBox}>
            <legend>Izin</legend>
            <div className={styles.permGrid}>
              {PERMISSIONS.map((perm) => (
                <label key={perm} className={styles.permItem}>
                  <input type="checkbox" checked={rPerms.includes(perm)} onChange={() => togglePerm(perm)} />
                  <span className={styles.mono}>{perm}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      </Drawer>

      <Modal
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}
        title="Hapus pengguna?"
        description={pendingDelete ? `Akun “${pendingDelete.name || pendingDelete.username}” akan dihapus permanen.` : undefined}
        footer={(
          <>
            <TactileButton type="button" variant="outline" disabled={deleting} onClick={() => setPendingDelete(null)}>Batal</TactileButton>
            <TactileButton type="button" variant="danger" loading={deleting} onClick={() => void confirmDelete()}>Hapus permanen</TactileButton>
          </>
        )}
      >
        <p className={styles.sub}>Sesi aktif pengguna ini akan berakhir. Tindakan ini tidak dapat dibatalkan.</p>
      </Modal>
    </div>
  );
}
