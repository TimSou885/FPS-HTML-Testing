import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: 'assets',
  server: {
    port: Number(process.env.PORT ?? 5173),
    strictPort: true
  },
  preview: {
    port: Number(process.env.PREVIEW_PORT ?? 4173),
    strictPort: true
  },
  build: {
    target: 'es2022',
    manifest: true,
    sourcemap: 'hidden'
  }
});
