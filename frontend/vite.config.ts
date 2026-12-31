import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// Proxy ke Go server lokal (8080) agar `npm run dev` tetap same-origin / cookie aman.
export default defineConfig({
  plugins: [react()],
  // Hasil build dibaca embed Go frontend v2 (default) dari internal/frontendv2/dist.
  build: {
    outDir: fileURLToPath(new URL('../internal/frontendv2/dist', import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/healthz': { target: 'http://localhost:8080', changeOrigin: true },
      '/readyz': { target: 'http://localhost:8080', changeOrigin: true },
      '/metrics': { target: 'http://localhost:8080', changeOrigin: true },
    },
  },
});
