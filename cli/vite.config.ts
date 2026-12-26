import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

// Bundles the command-line tool into cli/dist/price-list-pdf.mjs. pdf-lib is inside the file, so it runs with Node.js
// alone, without node_modules; the licences of what is inside go next to it.
export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify(version) },
  ssr: { noExternal: true },
  build: {
    ssr: 'price-list-pdf.ts',
    outDir: 'dist',
    target: 'node24',
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
    rolldownOptions: { output: { entryFileNames: 'price-list-pdf.mjs' } },
  },
});
