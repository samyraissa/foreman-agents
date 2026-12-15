import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { loadConfig } from '../src/config.ts';
import { webSourcesHash } from '../src/dist-stamp.ts';

// the server's port: FA_PORT for `serve --port N`, else as `serve` without --port picks it (foreman-agents.conf, else 4790)
const { port } = loadConfig(process.env.FA_PORT ? ['--port', process.env.FA_PORT] : []);

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    react(),
    // web/dist is committed; test/dist.test.ts compares this stamp with the sources
    { name: 'sources-stamp', generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sources.sha256', source: webSourcesHash(fileURLToPath(new URL('..', import.meta.url))) + '\n' });
    } },
  ],
  // license: the bundled packages are MIT, which requires shipping their notices with web/dist
  build: { outDir: 'dist', emptyOutDir: true, license: { fileName: 'THIRD-PARTY-LICENSES.md' } },
  // changeOrigin: the server's Host check lets only 127.0.0.1:<port> / localhost:<port> in
  server: { proxy: Object.fromEntries(['/events', '/api'].map(p => [p, { target: `http://127.0.0.1:${port}`, changeOrigin: true }])) },
});
