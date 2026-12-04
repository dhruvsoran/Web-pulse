import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Serves the same /api/*.js handlers that Vercel deploys, so `npm run dev`
// and `npm run preview` run the real backend locally.
function api() {
  const route = (load) => async (req, res, next) => {
    const m = req.url.match(/^\/api\/([a-z]+)(?:[/?]|$)/);
    if (!m) return next();
    const file = resolve('api', `${m[1]}.js`);
    if (!existsSync(file)) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: 'No such route' }));
    }
    try {
      const mod = await load(m[1], file);
      await mod.default(req, res);
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(e?.message || e) }));
    }
  };
  return {
    name: 'webpulse-api',
    configureServer(server) {
      server.middlewares.use(route((name) => server.ssrLoadModule(`/api/${name}.js`)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(route((_n, file) => import(pathToFileURL(file).href)));
    },
  };
}

// `npm run build`        -> normal build for Vercel (with service worker and /api functions)
// `npm run build:single` -> one self-contained index.html (uses the in-browser demo server)
export default defineConfig(({ mode }) => ({
  plugins: [react(), api(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: mode === 'single' ? { outDir: 'dist-single' } : {},
}));
