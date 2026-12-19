import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

// The unauthenticated shell contains no data. Register only the two hashed Vite
// entry assets, not a directory server, source maps, a dev proxy or SPA fallback.
export function mountShell(api: FastifyInstance) {
  const load = (file: string) => {
    const path = resolve('apps/dashboard/dist', file);
    const info = lstatSync(path);
    if (!info.isFile() || info.nlink !== 1 || realpathSync(path) !== path || info.size > 2_000_000) throw new Error('unsafe asset');
    return readFileSync(path);
  };
  const index = load('index.html');
  const paths = new Set<string>();
  function add(url: string, mime: string, content: Buffer) {
    paths.add(url);
    api.get(url, (_req, reply) => reply.type(mime).header('referrer-policy', 'no-referrer')
      .header('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
      .header('cross-origin-resource-policy', 'same-origin').send(content));
  }
  add('/', 'text/html; charset=utf-8', index);
  for (const [, url, ext] of index.toString().matchAll(/"(\/assets\/[\w-]+\.(js|css))"/g)) {
    add(url!, ext === 'js' ? 'text/javascript' : 'text/css', load(url!.slice(1)));
  }
  if (paths.size !== 3) throw new Error('incomplete dashboard build');
  add('/favicon.ico', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 38 40"><path fill="#56F2C4" d="M2 5 18 0l18 5v15L19 40 2 20Zm5 6v8l12 14 12-14v-8l-12 6Z"/></svg>'));
  return paths;
}
