/**
 * Vite plugin, dev server only: serves third-party audio imported for local evaluation (assets/imports/, git-ignored)
 * at /local-audio/. `apply: 'serve'` keeps it out of `vite build`, so these files never reach dist/ or a deployment.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'imports');

export function localAudio() {
  return {
    name: 'local-audio',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/local-audio/', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        const file = resolve(ROOT, rel);
        if (!file.startsWith(ROOT + sep) || !/\.(wav|ogg)$/i.test(file) || !existsSync(file)) return next();
        res.setHeader('Content-Type', /\.ogg$/i.test(file) ? 'audio/ogg' : 'audio/wav');
        res.setHeader('Content-Length', String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
  };
}
