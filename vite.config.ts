import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
  },
  resolve: {
    alias: {
      '@vladmandic/face-api': '@vladmandic/face-api/dist/face-api.esm.js',
    },
  },
  optimizeDeps: {
    exclude: ['@vladmandic/face-api'],
  },
  build: {
    target: 'es2020',
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
});
