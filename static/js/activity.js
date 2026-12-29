/* ===== Activity log view ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, escapeHTML, formatDateTime, activityInfo, icon } from './util.js';
import { toastError } from './toast.js';
import { setBusy } from './product-helpers.js';

let filter = '';
let loading = false;

const $id = (id) => document.getElementById(id);

export function renderActivity() {
  const all = Array.isArray(state.activities) ? state.activities : [];
  const list = filter ? all.filter((a) => activityInfo(a.action).group === filter) : all;
  const body = $id('activityBody');
  if (body) {
    if (!list.length) {
      const title = all.length ? 'Tidak ada aktivitas untuk filter ini' : 'Belum ada aktivitas';
      const text = all.length ? 'Pilih jenis aktivitas lain atau tampilkan semua.' : 'Aksi pengguna akan muncul di sini setelah ada aktivitas di ruang kerja.';
      body.innerHTML = `<tr><td colspan="4"><div class="empty-state"><div class="empty-ico">${icon('activity', 22)}</div><strong>${title}</strong><p>${text}</p></div></td></tr>`;
    } else {
      body.innerHTML = list.map((a) => {
        const info = activityInfo(a.action);
        const detail = a.detail || '—';
        return `<tr>
          <td><time class="activity-time" datetime="${escapeHTML(a.ts || '')}">${escapeHTML(formatDateTime(a.ts))}</time></td>
          <td><span class="activity-actor">${escapeHTML(a.actor || 'sistem')}</span></td>
          <td><div class="activity-action"><span class="${info.tag}">${escapeHTML(info.label)}</span></div></td>
          <td><div class="activity-detail" title="${escapeHTML(detail)}">${escapeHTML(detail)}</div></td>
        </tr>`;
      }).join('');
    }
  }
  const count = $id('activityCount');
  if (count) {
    const prefix = all.length ? `${list.length} dari ${all.length} aktivitas ditampilkan. ` : '';
    count.textContent = `${prefix}Audit trail tersimpan permanen di database SQLite (retensi otomatis: 50 entri terbaru, maks. 30 hari). Riwayat pergerakan stok juga permanen di database SQLite (data.db).`;
  }
}

export function applyActivityFilterOptions() {
  const select = $id('activityFilter');
  if (!select) return;
  if (!select.querySelector('option[value="order"]')) {
    const opt = document.createElement('option');
    opt.value = 'order';
    opt.textContent = 'Pesanan';
    select.appendChild(opt);
  }
}

export async function loadActivity() {
  if (loading) return;
  loading = true;
  const btn = $id('refreshActivityBtn');
  setBusy(btn, true);
  try {
    const res = await api('/api/activity');
    if (state.user) state.activities = Array.isArray(res?.activities) ? res.activities : [];
  } catch (err) {
    if (err?.status !== 401) toastError(err?.message || 'Gagal memuat aktivitas.');
  } finally {
    loading = false;
    setBusy(btn, false);
    if (state.user) renderActivity();
  }
}

export function initActivity() {
  $id('activityFilter')?.addEventListener('change', (event) => {
    filter = event.target.value || '';
    renderActivity();
  });
  $id('refreshActivityBtn')?.addEventListener('click', () => { loadActivity(); });
}
