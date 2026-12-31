// Boot tema sebelum render: light/dark + aksen tenant dari localStorage.
// File eksternal agar CSP produksi (script-src 'self') tidak perlu diubah.
(function () {
  try {
    var t = localStorage.getItem('kb-theme');
    var dark = t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var a = localStorage.getItem('kb-accent:' + (localStorage.getItem('tenant') || 'default'));
    if (a && a !== 'sogan') document.documentElement.dataset.accent = a;
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
