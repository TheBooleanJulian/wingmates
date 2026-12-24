import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url)); // works from any folder

const { version } = JSON.parse(readFileSync(here('package.json'), 'utf8')) as { version: string };
let hash = 'nogit';
try { hash = execSync('git rev-parse --short HEAD', { cwd: here('.') }).toString().trim(); } catch { /* built from a source archive */ }

const label = `v${version} (${hash})`;

export default defineConfig({
  plugins: [{ name: 'version', transformIndexHtml: (html) => html.replaceAll('%VERSION%', label) }], // for the startup splash
  root: here('client'),
  base: './', // relative, so the itch.io embed works from any path
  define: { __VERSION__: JSON.stringify(label) },
  server: { port: 8797, strictPort: true, host: '127.0.0.1', fs: { allow: [here('.')] },
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } }, // npm run dev:server
  build: { outDir: here('dist'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 900 },
});
