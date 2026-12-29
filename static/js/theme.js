/* ===== Theme: light / dark / system ===== */
const KEY = 'kb-theme';
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let choice = 'system';

function stored() {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolvedTheme(value = choice) {
  if (value === 'light' || value === 'dark') return value;
  return media && media.matches ? 'dark' : 'light';
}

export function applyTheme(next, persist = true) {
  choice = next === 'light' || next === 'dark' || next === 'system' ? next : 'system';
  document.documentElement.dataset.theme = resolvedTheme(choice);
  if (persist) {
    try { localStorage.setItem(KEY, choice); } catch { /* abaikan */ }
  }
  syncThemeControls();
  window.dispatchEvent(new CustomEvent('kb:themechange', { detail: { choice, resolved: resolvedTheme(choice) } }));
}

export function toggleTheme() {
  applyTheme(resolvedTheme(choice) === 'dark' ? 'light' : 'dark');
}

export function syncThemeControls() {
  const toggle = document.getElementById('themeToggle');
  if (toggle) {
    const dark = resolvedTheme() === 'dark';
    toggle.setAttribute('aria-pressed', String(dark));
    toggle.setAttribute('title', dark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
    toggle.setAttribute('aria-label', dark ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
  }
  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    const active = btn.dataset.themeChoice === choice;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

export function initTheme() {
  choice = stored();
  applyTheme(choice, false);

  const toggle = document.getElementById('themeToggle');
  if (toggle) toggle.addEventListener('click', toggleTheme);

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });

  const onChange = () => {
    if (choice === 'system') applyTheme('system', false);
  };
  if (media) {
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
}
