import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Served from https://zetaone.github.io/Pub-Figurine/ on GitHub Pages.
export default defineConfig({
  base: process.env.PUBFIG_BASE ?? '/Pub-Figurine/',
  plugins: [svelte()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
