/* ===== Toasts ===== */
import { icon } from './util.js';

const TOAST_ICON = { success: 'check', error: 'alert', info: 'info' };

export function toast(message, type = 'info', timeout = 3400) {
  const host = document.getElementById('toasts');
  if (!host) return;
  while (host.children.length >= 4) host.firstElementChild.remove();

  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(TOAST_ICON[type] || 'info', 15)}<span></span>`;
  el.querySelector('span').textContent = String(message ?? '');
  host.appendChild(el);

  let timer = null;
  const dismiss = () => {
    if (!el.isConnected || el.classList.contains('is-leaving')) return;
    clearTimeout(timer);
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  };
  el.addEventListener('click', dismiss);
  timer = setTimeout(dismiss, timeout);
}

export const toastSuccess = (message, timeout) => toast(message, 'success', timeout);
export const toastError = (message, timeout) => toast(message, 'error', timeout || 4600);
export const toastInfo = (message, timeout) => toast(message, 'info', timeout);
