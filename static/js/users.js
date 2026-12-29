/* ===== Users view ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, escapeHTML, initials, icon } from './util.js';
import { toastSuccess, toastError } from './toast.js';
import { setAlert, setBusy } from './product-helpers.js';

let handlers = {};
let busy = false;

const $id = (id) => document.getElementById(id);

function openUserDialog() {
  const dialog = $id('userDialog');
  const form = $id('userForm');
  if (!dialog || !form) return;
  busy = false;
  form.reset();
  setAlert('userDialogError', '');
  const save = $id('saveUserBtn');
  if (save) save.textContent = 'Tambah pengguna';
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $id('uUsername')?.focus());
}

async function submitUser(event) {
  event.preventDefault();
  if (busy) return;
  const dialog = $id('userDialog');
  const save = $id('saveUserBtn');
  setAlert('userDialogError', '');
  const username = ($id('uUsername')?.value || '').trim();
  const name = ($id('uName')?.value || '').trim();
  const role = $id('uRole')?.value || 'user';
  const password = $id('uPassword')?.value || '';
  if (!username || /[ /]/.test(username)) {
    setAlert('userDialogError', 'Username wajib diisi dan tidak boleh mengandung spasi atau garis miring.');
    $id('uUsername')?.focus();
    return;
  }
  if (!name) { setAlert('userDialogError', 'Nama wajib diisi.'); $id('uName')?.focus(); return; }
  if (role !== 'admin' && role !== 'user') { setAlert('userDialogError', 'Peran harus admin atau user.'); return; }
  if (password.length < 6) { setAlert('userDialogError', 'Password minimal 6 karakter.'); $id('uPassword')?.focus(); return; }

  busy = true;
  setBusy(save, true);
  try {
    const created = await api('/api/users', { method: 'POST', body: { username, name, role, password } });
    if (dialog?.open) dialog.close();
    await handlers.refresh?.();
    toastSuccess(`Pengguna "${created?.name || name}" ditambahkan.`);
  } catch (err) {
    if (dialog?.open) setAlert('userDialogError', err.message || 'Gagal menambah pengguna.');
    else toastError(err.message || 'Gagal menambah pengguna.');
  } finally {
    busy = false;
    setBusy(save, false);
  }
}

export function renderUsers() {
  const users = Array.isArray(state.users) ? state.users : [];
  const adminCount = users.filter((u) => u.role === 'admin').length;
  const total = $id('userTotal');
  const admins = $id('userAdmins');
  const regular = $id('userUsers');
  if (total) total.textContent = String(users.length);
  if (admins) admins.textContent = String(adminCount);
  if (regular) regular.textContent = String(users.length - adminCount);

  const body = $id('userBody');
  if (!body) return;
  if (!users.length) {
    body.innerHTML = '<tr><td colspan="4"><div class="empty-state"><div class="empty-ico">' + icon('users', 22) + '</div><strong>Belum ada pengguna</strong><p>Data pengguna tidak ditemukan.</p></div></td></tr>';
    return;
  }
  body.innerHTML = users.map((u) => {
    const self = state.user?.username === u.username;
    const lastAdmin = u.role === 'admin' && adminCount <= 1;
    const blocked = self || lastAdmin;
    const reason = self ? 'Tidak dapat menghapus akun sendiri.' : (lastAdmin ? 'Admin terakhir tidak dapat dihapus.' : 'Hapus pengguna');
    const displayName = u.name || u.username;
    const action = blocked
      ? `<span class="self-note">${self ? 'Akun Anda' : 'Admin terakhir'}</span>`
      : `<button type="button" class="icon-btn" data-user-delete="${escapeHTML(u.username)}" title="${reason}" aria-label="Hapus pengguna ${escapeHTML(displayName)}">${icon('trash', 16)}</button>`;
    return `<tr>
      <td><div class="user-cell"><span class="avatar sm" aria-hidden="true">${escapeHTML(initials(displayName))}</span><div><strong>${escapeHTML(u.username)}</strong>${self ? '<span class="user-you">Anda</span>' : ''}<small>${escapeHTML(u.role === 'admin' ? 'Administrator' : 'Pengguna')}</small></div></div></td>
      <td>${escapeHTML(displayName)}</td>
      <td><span class="tag ${u.role === 'admin' ? 'tag-admin' : 'tag-user'}">${escapeHTML(u.role)}</span></td>
      <td class="num"><div class="user-actions">${action}</div></td>
    </tr>`;
  }).join('');
}

export function initUsers(nextHandlers = {}) {
  handlers = nextHandlers;
  $id('addUserBtn')?.addEventListener('click', openUserDialog);
  $id('userForm')?.addEventListener('submit', submitUser);
  $id('cancelUserBtn')?.addEventListener('click', () => $id('userDialog')?.close());
  $id('userDialog')?.addEventListener('close', () => setAlert('userDialogError', ''));
  $id('userBody')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-user-delete]');
    if (!btn) return;
    const username = btn.dataset.userDelete;
    const u = state.users.find((item) => item.username === username);
    if (!u) return;
    handlers.confirmDelete?.({
      kind: 'user',
      id: u.username,
      name: u.name || u.username,
      title: 'Hapus pengguna?',
      kindLabel: 'Pengguna',
      suffix: 'tidak akan bisa masuk lagi. Aktivitas lama tetap tersimpan.',
      confirmLabel: 'Hapus pengguna'
    });
  });
}
