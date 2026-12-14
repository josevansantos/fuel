import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { IMMUTABLE, REVALIDATE, mountSpa } from '../spaStatic';

// serveStatic resolves `root` against the working directory.
const dir = mkdtempSync(join(tmpdir(), 'spa-static-'));
mkdirSync(join(dir, 'assets'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><script src="/assets/index-abc.js"></script>');
writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log(1)');
writeFileSync(join(dir, 'favicon.svg'), '<svg/>');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const app = new Hono();
app.get('/api/health', (c) => c.json({ ok: true }));
mountSpa(app, relative(process.cwd(), dir));

const get = (path: string) => app.request(path);

describe('mountSpa', () => {
  it('lets browsers keep hashed bundles for a year', async () => {
    const res = await get('/assets/index-abc.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(IMMUTABLE);
  });

  it('makes browsers revalidate the HTML shell, so a redeploy is picked up', async () => {
    for (const path of ['/', '/index.html', '/editor', '/sistemas-ia/rag/simulator']) {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('/assets/index-abc.js');
      expect(res.headers.get('Cache-Control')).toBe(REVALIDATE);
    }
  });

  it('revalidates other files at the root', async () => {
    const res = await get('/favicon.svg');
    expect(res.headers.get('Cache-Control')).toBe(REVALIDATE);
  });

  it('answers 404 for a bundle that is gone instead of caching the shell as a script', async () => {
    const res = await get('/assets/index-old.js');
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBeNull();
  });

  it('leaves the API alone', async () => {
    const res = await get('/api/health');
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('Cache-Control')).toBeNull();
  });
});
