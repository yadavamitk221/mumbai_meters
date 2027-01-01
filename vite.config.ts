import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
  server: { watch: { ignored: ['**/tools/raw/**', '**/shots/**'] } },
});
