import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../src/challenges';
import { node, starterDesign } from '../../src/challenges/graph';
import { createApp } from '../app';
import { migrate, openDb, type Db } from '../db';

const challenge = CHALLENGES[0];
const design = starterDesign(challenge.simulation);
const hash = 'a'.repeat(64);

let dir: string;
let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fuel-api-'));
  db = openDb(join(dir, 'fuel.db'));
  app = createApp(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const json = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('database', () => {
  it('uses WAL and a busy timeout so two processes can share the file', () => {
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('applies each migration once', () => {
    expect(migrate(db)).toEqual([]);
    const names = db.prepare('SELECT name FROM schema_migrations').all();
    expect(names).toEqual([{ name: '0001_initial.sql' }]);
  });
});

describe('attempts', () => {
  it('returns 404 before the first save and the design after it', async () => {
    expect((await app.request(`/api/attempts/${challenge.id}`)).status).toBe(404);
    const put = await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design }));
    expect(put.status).toBe(200);
    const res = await app.request(`/api/attempts/${challenge.id}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.design.nodes).toHaveLength(1);
    expect(body.design.nodes[0].config.locked).toBe(true);
  });

  it('overwrites the attempt on each save', async () => {
    await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design }));
    const changed = { ...design, nodes: [...design.nodes, node('database', 'db', 'Banco', 0, 300)] };
    expect((await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design: changed }))).status).toBe(200);
    const body = await (await app.request(`/api/attempts/${challenge.id}`)).json();
    expect(body.design.nodes).toHaveLength(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM attempts').get()).toEqual({ n: 1 });
  });

  it('rejects an invalid design and unknown challenges', async () => {
    const bad = await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design: { version: '2.0', nodes: 'x' } }));
    expect(bad.status).toBe(400);
    const dangling = { ...design, edges: [{ id: 'e', source: 'users', target: 'missing' }] };
    expect((await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design: dangling }))).status).toBe(400);
    expect((await app.request('/api/attempts/nao-existe', json('PUT', { design }))).status).toBe(404);
    expect(db.prepare('SELECT COUNT(*) AS n FROM attempts').get()).toEqual({ n: 0 });
  });

  it('rejects malformed JSON and oversized bodies', async () => {
    const res = await app.request(`/api/attempts/${challenge.id}`, { method: 'PUT', body: '{not json' });
    expect(res.status).toBe(400);
    const huge = await app.request(`/api/attempts/${challenge.id}`, { method: 'PUT', body: 'x'.repeat(700_000) });
    expect(huge.status).toBe(413);
  });
});

describe('evaluations and progress', () => {
  it('keeps the evaluation history newest first and reports progress', async () => {
    await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design }));
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    expect((await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: false, metrics }))).status).toBe(201);

    let progress = await (await app.request('/api/progress')).json();
    expect(progress).toEqual([expect.objectContaining({ challengeId: challenge.id, status: 'started', evaluations: 1 })]);

    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics }));
    const history = await (await app.request(`/api/attempts/${challenge.id}/evaluations`)).json();
    expect(history.map((h: { passed: boolean }) => h.passed)).toEqual([true, false]);

    progress = await (await app.request('/api/progress')).json();
    expect(progress[0]).toMatchObject({ status: 'passed', evaluations: 2 });
  });

  it('rejects malformed evaluations', async () => {
    const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: 'x', passed: true, metrics: {} }));
    expect(res.status).toBe(400);
  });
});

describe('sandbox designs', () => {
  it('creates, lists, updates and deletes', async () => {
    const created = await (await app.request('/api/sandbox', json('POST', { title: 'Meu teste', design }))).json();
    expect(created).toMatchObject({ title: 'Meu teste' });
    const list = await (await app.request('/api/sandbox')).json();
    expect(list).toEqual([expect.objectContaining({ id: created.id, title: 'Meu teste' })]);

    const renamed = await (await app.request(`/api/sandbox/${created.id}`, json('PUT', { title: 'Renomeado' }))).json();
    expect(renamed.title).toBe('Renomeado');
    expect(renamed.design.nodes).toHaveLength(1);

    expect((await app.request(`/api/sandbox/${created.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await app.request(`/api/sandbox/${created.id}`)).status).toBe(404);
  });

  it('rejects a sandbox design that fails the schema', async () => {
    expect((await app.request('/api/sandbox', json('POST', { title: 'x', design: { nodes: [] } }))).status).toBe(400);
  });
});

describe('health', () => {
  it('answers on /api/health', async () => {
    expect(await (await app.request('/api/health')).json()).toEqual({ ok: true });
  });
});
