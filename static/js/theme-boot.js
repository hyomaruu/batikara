try {
  const t = localStorage.getItem('kb-theme');
  const d = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  const tenant = localStorage.getItem('tenant') || 'default';
  const accent = localStorage.getItem(`kb-accent:${tenant}`);
  if (['sogan', 'indigo', 'pekalongan', 'keraton'].includes(accent)) {
    document.documentElement.dataset.accent = accent;
  }
} catch {
  document.documentElement.dataset.theme = 'light';
}
