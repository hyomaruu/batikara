/* ===== Generic delete confirmation dialog ===== */
import { $ } from './util.js';

let confirmHandler = async () => {};
let currentTarget = null;

function setBusy(busy) {
  const btn = $('#confirmDeleteBtn');
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
  btn.setAttribute('aria-busy', String(busy));
}

function showError(message) {
  const box = $('#deleteError');
  if (!box) return;
  box.textContent = message || '';
  box.classList.toggle('show', Boolean(message));
}

export function initDeleteDialog(onConfirm) {
  confirmHandler = onConfirm || confirmHandler;
  const dialog = $('#deleteDialog');
  if (!dialog) return;

  $('#cancelDeleteBtn')?.addEventListener('click', () => dialog.close());
  $('#confirmDeleteBtn')?.addEventListener('click', async () => {
    if (!currentTarget) return;
    showError('');
    setBusy(true);
    try {
      await confirmHandler(currentTarget);
      dialog.close();
      currentTarget = null;
    } catch (err) {
      showError(err.message || 'Gagal menghapus data.');
    } finally {
      setBusy(false);
    }
  });

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    currentTarget = null;
    showError('');
    setBusy(false);
  });
}

export function openDeleteDialog(target) {
  const dialog = $('#deleteDialog');
  if (!dialog || !target) return;
  currentTarget = target;
  showError('');
  setBusy(false);
  const title = $('#deleteTitle');
  const kind = $('#delKind');
  const name = $('#delName');
  const suffix = $('#delSuffix');
  if (title) title.textContent = target.title || `Hapus ${String(target.kindLabel || 'data').toLowerCase()}?`;
  if (kind) kind.textContent = target.kindLabel || 'Data';
  if (name) name.textContent = target.name || '';
  if (suffix) suffix.textContent = target.suffix || 'akan dihapus permanen.';
  const btn = $('#confirmDeleteBtn');
  if (btn) btn.textContent = target.confirmLabel || 'Hapus';
  dialog.showModal();
}
