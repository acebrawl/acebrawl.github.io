import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@ace-brawl/shared': fileURLToPath(new URL('../shared/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Same-origin in production; proxied to the authoritative server in dev.
      '/ws': {
        target: 'http://localhost:3001',
        ws: true,
      },
    },
  },
});
