import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Relative asset paths so the built client works from any static host path.
  base: './',
  build: {
    outDir: 'dist',
  },
  resolve: {
    alias: {
      '@ace-brawl/shared': fileURLToPath(new URL('../shared/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
