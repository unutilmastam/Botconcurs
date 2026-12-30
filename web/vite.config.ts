import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/app/',
  plugins: [react()],
  build: {
    outDir: 'dist', assetsInlineLimit: 0, sourcemap: false, target: 'es2020',
    // Ikki alohida sahifa: Mini App (index.html) va zavod paneli (panel.html)
    rollupOptions: { input: { app: 'index.html', panel: 'panel.html' } },
  },
  server: { port: 5300, proxy: { '/api': 'http://127.0.0.1:3000', '/panel/api': 'http://127.0.0.1:3000' } },
});
