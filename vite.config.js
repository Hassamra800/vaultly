import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Strict CSP for production only (Vite's dev server injects inline scripts for HMR).
// style-src needs 'unsafe-inline' because Sonner injects its stylesheet at runtime.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: (html) =>
        html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
    },
    {
      // Emit sw.js with every built file precached, so the app works fully offline after first load.
      name: 'sw-precache',
      apply: 'build',
      generateBundle(_, bundle) {
        const files = [...Object.keys(bundle), ...readdirSync('public')].map((f) => './' + f);
        const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10);
        const src = readFileSync('src/sw.js', 'utf8')
          .replace('__PRECACHE__', JSON.stringify(files))
          .replace('__VERSION__', JSON.stringify(version));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
      },
    },
  ],
  build: { sourcemap: false },
});
