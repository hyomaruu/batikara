/* ===== Entry point ===== */
import { initApp } from './app.js';

initApp().catch((err) => {
  console.error('Gagal memulai aplikasi:', err);
  const box = document.getElementById('loginError');
  if (box) {
    box.textContent = 'Gagal memuat aplikasi. Muat ulang halaman lalu coba lagi.';
    box.classList.add('show');
  }
});
