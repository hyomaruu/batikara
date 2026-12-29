/* ===== Login form ===== */
import { api } from './api.js';
import { $ } from './util.js';

let onLoginHandler = async () => {};

function setBusy(busy) {
  const btn = $('#loginSubmit');
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
  btn.setAttribute('aria-busy', String(busy));
}

export function setLoginError(message) {
  const box = $('#loginError');
  if (!box) return;
  if (!message) {
    box.textContent = '';
    box.classList.remove('show');
    return;
  }
  box.textContent = message;
  box.classList.add('show');
}

export function resetLoginForm({ keepUsername = false } = {}) {
  const form = $('#loginForm');
  const username = $('#username');
  const password = $('#password');
  if (form) form.reset();
  if (keepUsername && username) username.value = username.dataset.lastValue || '';
  if (password) {
    password.type = 'password';
    password.value = '';
  }
  const toggle = $('#togglePassword');
  if (toggle) {
    toggle.textContent = 'Tampilkan';
    toggle.setAttribute('aria-pressed', 'false');
  }
  setLoginError('');
  setBusy(false);
}

export function focusLogin() {
  requestAnimationFrame(() => {
    const field = $('#username');
    if (field && !field.value) field.focus();
    else $('#password')?.focus();
  });
}

export function initAuth({ onLogin }) {
  onLoginHandler = onLogin || onLoginHandler;
  const form = $('#loginForm');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const usernameEl = $('#username');
    const passwordEl = $('#password');
    const username = usernameEl.value.trim();
    const password = passwordEl.value;

    if (!username || !password) {
      setLoginError('Username dan password wajib diisi.');
      (username ? passwordEl : usernameEl).focus();
      return;
    }

    setLoginError('');
    setBusy(true);
    try {
      const user = await api('/api/login', { method: 'POST', body: { username, password }, auth: false });
      usernameEl.dataset.lastValue = username;
      await onLoginHandler(user, { fromLogin: true });
    } catch (err) {
      setLoginError(err.message || 'Gagal masuk. Coba lagi.');
      passwordEl.value = '';
      passwordEl.focus();
    } finally {
      setBusy(false);
    }
  });

  const toggle = $('#togglePassword');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const password = $('#password');
      const show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Sembunyikan' : 'Tampilkan';
      toggle.setAttribute('aria-pressed', String(show));
      password.focus();
    });
  }

  document.querySelectorAll('[data-demo-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('#username').value = btn.dataset.demoUser;
      $('#password').value = btn.dataset.demoPass;
      setLoginError('');
      $('#loginSubmit')?.focus();
    });
  });
}
