/* ===== Theme: light / dark / system + preset aksen per-tenant ===== */
const KEY = 'kb-theme';
export const ACCENTS = ['sogan', 'indigo', 'pekalongan', 'keraton'];
const ACCENT_LABELS = {
  sogan: 'Merah Sogan',
  indigo: 'Biru Indigo',
  pekalongan: 'Hijau Pekalongan',
  keraton: 'Emas Keraton'
};
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let choice = 'system';
let currentAccent = 'sogan';

function tenantKey() {
  try { return localStorage.getItem('tenant') || 'default'; } catch { return 'default'; }
}

function normalizeAccent(value) {
  const v = String(value || '').toLowerCase();
  return ACCENTS.includes(v) ? v : 'sogan';
}

function storedAccent() {
  try {
    const tenant = localStorage.getItem('tenant') || 'default';
    return normalizeAccent(localStorage.getItem(`kb-accent:${tenant}`));
  } catch {
    return 'sogan';
  }
}

export function applyAccent(value, persist = true) {
  const accent = normalizeAccent(value);
  const root = document.documentElement;
  currentAccent = accent;
  if (accent === 'sogan') root.removeAttribute('data-accent');
  else root.dataset.accent = accent;
  if (persist) {
    try {
      localStorage.setItem(`kb-accent:${tenantKey()}`, accent);
    } catch { /* abaikan */ }
  }
  syncAccentControls();
  return accent;
}

export function accentLabel(value = currentAccent) {
  return ACCENT_LABELS[value] || ACCENT_LABELS.sogan;
}

export function syncAccentControls() {
  const current = normalizeAccent(document.documentElement.dataset.accent || 'sogan');
  document.querySelectorAll('[data-accent-choice]').forEach((btn) => {
    const active = btn.dataset.accentChoice === current;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-checked', String(active));
  });
  const select = document.getElementById('workspaceAccent');
  if (select && !select.disabled) select.value = current;
}

export { ACCENT_LABELS };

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
  applyAccent(storedAccent(), false);

  const toggle = document.getElementById('themeToggle');
  if (toggle) toggle.addEventListener('click', toggleTheme);

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  });

  const accentWrap = document.getElementById('accentOptions');
  if (accentWrap) {
    accentWrap.addEventListener('click', (event) => {
      const btn = event.target.closest?.('[data-accent-choice]');
      if (!btn) return;
      applyAccent(btn.dataset.accentChoice);
      window.dispatchEvent(new CustomEvent('kb:accentchange', {
        detail: { accent: normalizeAccent(btn.dataset.accentChoice) }
      }));
    });
  }
  syncAccentControls();

  const onChange = () => {
    if (choice === 'system') applyTheme('system', false);
  };
  if (media) {
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
}
