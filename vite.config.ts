import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version?: string;
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version ?? '0.0.0'),
  },
  resolve: {
    alias: {
      '@sim': path.resolve(__dirname, 'src/sim'),
      '@render': path.resolve(__dirname, 'src/render'),
      '@ui': path.resolve(__dirname, 'src/ui'),
      '@debug': path.resolve(__dirname, 'src/debug'),
    },
  },
  server: {
    port: 5174,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
