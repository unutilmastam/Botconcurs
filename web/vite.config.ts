import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/app/',
  plugins: [react()],
  build: { outDir: 'dist', assetsInlineLimit: 0, sourcemap: false, target: 'es2020' },
  server: { port: 5300, proxy: { '/api': 'http://127.0.0.1:3000' } },
});
