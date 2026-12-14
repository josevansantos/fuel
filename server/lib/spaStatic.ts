// Serves the built SPA from a folder: a file when one matches the path,
// index.html for client-side routes. Never handles /api.
//
// Files under /assets/ have a content hash in
// their name, so browsers may keep them for a year. Everything else (above
// all index.html, which names the current bundles) must be revalidated on
// each visit, or a browser keeps loading the bundles of an older build after
// a redeploy.

import type { Env, Hono, MiddlewareHandler } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
export const REVALIDATE = 'public, max-age=0, must-revalidate';

const isApi = (path: string) => path === '/api' || path.startsWith('/api/');

export function staticCacheControl(path: string): string {
  return path.startsWith('/assets/') ? IMMUTABLE : REVALIDATE;
}

function withCacheControl(handler: MiddlewareHandler, cacheControl: (path: string) => string): MiddlewareHandler {
  return async (c, next) => {
    if (isApi(c.req.path)) return next();
    // serveStatic returns the file's response instead of setting it.
    const res = await handler(c, next);
    if (res instanceof Response) c.res = res;
    // When no file matched, `next` already ran the handlers below and they
    // set their own header; only label what this handler served.
    if (c.res.ok && !c.res.headers.has('Cache-Control')) {
      c.res.headers.set('Cache-Control', cacheControl(c.req.path));
    }
  };
}

export function mountSpa<E extends Env>(app: Hono<E>, root: string): void {
  const shell = serveStatic({ path: `${root.replace(/\/$/, '')}/index.html` });
  app.use('*', withCacheControl(serveStatic({ root }), staticCacheControl));
  app.get(
    '*',
    withCacheControl(
      // A missing bundle (say, from the build before a redeploy) is a 404,
      // never the HTML shell, which the browser would cache as that script.
      (c, next) => (c.req.path.startsWith('/assets/') ? next() : shell(c, next)),
      () => REVALIDATE,
    ),
  );
}
