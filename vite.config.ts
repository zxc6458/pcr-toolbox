import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api/account': { target: 'http://127.0.0.1:3100', changeOrigin: false },
      '/api/master': { target: 'http://127.0.0.1:3100', changeOrigin: false },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    proxy: {
      '/api/account': { target: 'http://127.0.0.1:3100', changeOrigin: false },
      '/api/master': { target: 'http://127.0.0.1:3100', changeOrigin: false },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
