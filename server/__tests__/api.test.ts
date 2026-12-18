import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../src/challenges';
import { node, starterDesign } from '../../src/challenges/graph';
import { createApp } from '../app';
import { FOLLOW_UPS } from '../../src/interview/followUps';
import { advance, startClock } from '../../src/interview/stages';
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
    expect(names).toEqual([{ name: '0001_initial.sql' }, { name: '0002_evaluation_client_id.sql' }, { name: '0003_evaluation_challenge_version.sql' }, { name: '0004_evaluation_design.sql' }, { name: '0005_interview_sessions.sql' }]);
  });

  it('upgrades a database on 0001 without losing its evaluations', () => {
    const oldDir = join(dir, 'migrations-0001');
    mkdirSync(oldDir);
    copyFileSync(join(__dirname, '..', 'migrations', '0001_initial.sql'), join(oldDir, '0001_initial.sql'));
    const old = new Database(join(dir, 'old.db'));
    try {
      migrate(old, oldDir);
      old.prepare("INSERT INTO evaluations (challenge_id, design_hash, passed, metrics, created_at) VALUES ('x', 'h', 1, '{}', '2026-01-01T00:00:00Z')").run();
      expect(migrate(old)).toEqual(['0002_evaluation_client_id.sql', '0003_evaluation_challenge_version.sql', '0004_evaluation_design.sql', '0005_interview_sessions.sql']);
      expect(old.prepare('SELECT challenge_id, client_id, challenge_version, design FROM evaluations').all()).toEqual([
        { challenge_id: 'x', client_id: null, challenge_version: null, design: null },
      ]);
    } finally {
      old.close();
    }
  });
});

describe('two processes on one file, as during a deploy', () => {
  const migrationsDir = join(__dirname, '..', 'migrations');
  const last = '0005_interview_sessions.sql';

  /** A database one migration behind, like the one the old container is using. */
  function openOn0004(file: string): Db {
    const oldDir = join(dir, 'migrations-0004');
    mkdirSync(oldDir);
    for (const f of readdirSync(migrationsDir).filter((name) => name < last)) copyFileSync(join(migrationsDir, f), join(oldDir, f));
    const old = new Database(file);
    old.pragma('journal_mode = WAL');
    old.pragma('busy_timeout = 5000');
    migrate(old, oldDir);
    return old;
  }

  /** Opens the file with the current code in another process; resolves when it exits. */
  function openInAnotherProcess(file: string): { started: Promise<void>; exited: Promise<{ code: number | null; output: string }> } {
    const script = "import { openDb } from './server/db.ts'; console.log('started'); const db = openDb(process.argv[1]); console.log(db.prepare('SELECT COUNT(*) AS n FROM interview_sessions').get().n); db.close();";
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script, file], { cwd: join(__dirname, '..', '..') });
    let output = '';
    let onStart = () => {};
    const started = new Promise<void>((resolve) => { onStart = resolve; });
    child.stdout.on('data', (d) => { output += d; if (output.includes('started')) onStart(); });
    child.stderr.on('data', (d) => { output += d; });
    const exited = new Promise<{ code: number | null; output: string }>((resolve) => child.on('close', (code) => { onStart(); resolve({ code, output }); }));
    return { started, exited };
  }

  it('keeps the old process reading and writing after the new one adds the interviews table', async () => {
    const file = join(dir, 'deploy.db');
    const old = openOn0004(file);
    try {
      const save = old.prepare("INSERT INTO attempts (challenge_id, design, updated_at) VALUES (?, '{}', '2026-01-01T00:00:00Z')");
      save.run('before');
      expect(await openInAnotherProcess(file).exited).toMatchObject({ code: 0 });
      save.run('after');
      expect(old.prepare('SELECT challenge_id FROM attempts ORDER BY rowid').all()).toEqual([{ challenge_id: 'before' }, { challenge_id: 'after' }]);
    } finally {
      old.close();
    }
  }, 30_000);

  // Bug: the list of applied migrations was read before taking the write
  // lock, so a process that waited for another one applied the same
  // migration again and died with "table interview_sessions already exists".
  it('applies a migration once when another process is applying it at the same time', async () => {
    const file = join(dir, 'race.db');
    const first = openOn0004(file);
    try {
      first.exec('BEGIN IMMEDIATE');
      first.exec(readFileSync(join(migrationsDir, last), 'utf8'));
      first.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(last, '2026-01-01T00:00:00Z');
      const second = openInAnotherProcess(file);
      await second.started;
      // Let it read the old list and wait for the lock before this one commits.
      await new Promise((resolve) => setTimeout(resolve, 500));
      first.exec('COMMIT');
      const { code, output } = await second.exited;
      expect(output).not.toContain('already exists');
      expect(code).toBe(0);
      expect(first.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE name = ?').get(last)).toEqual({ n: 1 });
    } finally {
      first.close();
    }
  }, 30_000);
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

  it('keeps the groups of a design', async () => {
    const region = { id: 'regiao-a', label: 'Região A', position: { x: -50, y: -50 }, width: 400, height: 300 };
    const grouped = { ...design, nodes: design.nodes.map((n) => ({ ...n, group: region.id })), groups: [region] };
    expect((await app.request(`/api/attempts/${challenge.id}`, json('PUT', { design: grouped }))).status).toBe(200);
    const body = await (await app.request(`/api/attempts/${challenge.id}`)).json();
    expect(body.design.groups).toEqual([region]);
    expect(body.design.nodes[0].group).toBe(region.id);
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

    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics, challengeVersion: challenge.simulation.version }));
    const history = await (await app.request(`/api/attempts/${challenge.id}/evaluations`)).json();
    expect(history.map((h: { passed: boolean }) => h.passed)).toEqual([true, false]);
    expect(history.map((h: { challengeVersion: number | null }) => h.challengeVersion)).toEqual([challenge.simulation.version, null]);

    progress = await (await app.request('/api/progress')).json();
    expect(progress[0]).toMatchObject({ status: 'passed', evaluations: 2 });
  });

  it('reports a pass on an older challenge version as outdated until it passes on the current one', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    const current = challenge.simulation.version;
    // Before versions (no challengeVersion) and on an older version.
    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics }));
    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics, challengeVersion: current + 1 }));
    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: false, metrics, challengeVersion: current }));
    let progress = await (await app.request('/api/progress')).json();
    expect(progress[0]).toMatchObject({ status: 'outdated', evaluations: 3 });

    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics, challengeVersion: current }));
    progress = await (await app.request('/api/progress')).json();
    expect(progress[0]).toMatchObject({ status: 'passed', evaluations: 4 });
  });

  it('keeps the evaluated design and its delivery metrics, and serves the design on its own', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3, deliveryRate: 0.97, deliveryP95Ms: 800 };
    const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: false, metrics, design }));
    const saved = await res.json();
    expect(saved).toMatchObject({ hasDesign: true, metrics });
    expect(saved.design).toBeUndefined();
    const fetched = await app.request(`/api/attempts/${challenge.id}/evaluations/${saved.id}/design`);
    expect((await fetched.json()).design.nodes.map((n: { id: string }) => n.id)).toEqual(design.nodes.map((n) => n.id));

    const without = await (await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: false, metrics }))).json();
    expect(without.hasDesign).toBe(false);
    expect((await app.request(`/api/attempts/${challenge.id}/evaluations/${without.id}/design`)).status).toBe(404);
    expect((await app.request(`/api/attempts/${CHALLENGES[1].id}/evaluations/${saved.id}/design`)).status).toBe(404);
  });

  it('rejects an evaluation whose design fails the schema', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: false, metrics, design: { nodes: 'x' } }));
    expect(res.status).toBe(400);
  });

  it('rejects a malformed challenge version', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    for (const challengeVersion of [0, 1.5, '1']) {
      const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics, challengeVersion }));
      expect(res.status).toBe(400);
    }
  });

  it('records a resent evaluation once when the browser sends the same clientId again', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    const body = { designHash: hash, passed: true, metrics, clientId: '0b6f7c1e-3a7d-4c55-9a8e-2f1d6c9b4e21' };
    const first = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', body));
    const again = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', body));
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe((await first.json()).id);

    const history = await (await app.request(`/api/attempts/${challenge.id}/evaluations`)).json();
    expect(history).toHaveLength(1);
    // Without a clientId every POST is a new evaluation, as before.
    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics }));
    await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics }));
    expect(await (await app.request(`/api/attempts/${challenge.id}/evaluations`)).json()).toHaveLength(3);
  });

  it('rejects a malformed clientId', async () => {
    const metrics = { p95Ms: 120, successRate: 0.98, costPerHour: 3 };
    const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: hash, passed: true, metrics, clientId: 'x'.repeat(200) }));
    expect(res.status).toBe(400);
  });

  it('rejects malformed evaluations', async () => {
    const res = await app.request(`/api/attempts/${challenge.id}/evaluations`, json('POST', { designHash: 'x', passed: true, metrics: {} }));
    expect(res.status).toBe(400);
  });
});

describe('mock interviews', () => {
  const T0 = Date.UTC(2026, 11, 18, 19, 0, 0);
  const problem = 'desafio-encurtador-urls';
  const create = (body: unknown) => app.request('/api/interviews', json('POST', body));
  const run = { passed: true, metrics: { p95Ms: 40, successRate: 1, costPerHour: 10 }, failed: [] };

  it('starts a session with the browser\'s clock and the problem\'s follow-up', async () => {
    const res = await create({ challengeId: problem, clock: startClock(T0) });
    expect(res.status).toBe(201);
    const s = await res.json();
    expect(s).toMatchObject({
      challengeId: problem, status: 'active', stage: 'requirements', followUp: FOLLOW_UPS[problem],
      clock: { stage: 'requirements', stageStartedAt: T0, deadline: T0 + 5 * 60_000 }, estimates: { peak: null }, design: null, deepDesign: null, result: null,
    });
    expect((await (await app.request(`/api/interviews/${s.id}`)).json()).id).toBe(s.id);
  });

  it('only draws from the interview bank: no "Conserte" challenge, no unknown one', async () => {
    expect((await create({ challengeId: 'conserte-shard-quente', clock: startClock(T0) })).status).toBe(404);
    expect((await create({ challengeId: 'nope', clock: startClock(T0) })).status).toBe(404);
  });

  it('rejects a clock that is not one', async () => {
    expect((await create({ challengeId: problem, clock: { ...startClock(T0), stage: 'coffee' } })).status).toBe(400);
    expect((await create({ challengeId: problem, clock: { ...startClock(T0), deadline: null } })).status).toBe(400);
    expect((await create({ challengeId: problem })).status).toBe(400);
  });

  it('saves the stages as they go, validating the designs, and lists the sessions newest first', async () => {
    const s = await (await create({ challengeId: problem, clock: startClock(T0) })).json();
    const put = (body: unknown) => app.request(`/api/interviews/${s.id}`, json('PUT', body));
    const clock = advance(startClock(T0), T0 + 60_000);
    let res = await put({ clock, estimates: { peak: 150_000 }, design });
    expect(res.status).toBe(200);
    const saved = await res.json();
    expect(saved).toMatchObject({ stage: 'estimates', clock, estimates: { peak: 150_000 } });
    expect(saved.design.nodes.map((n: { id: string }) => n.id)).toEqual(design.nodes.map((n) => n.id));
    expect((await put({ deepDesign: { nodes: 'nope' } })).status).toBe(400);
    expect((await put({ estimates: { peak: -1 } })).status).toBe(400);
    const second = await (await create({ challengeId: CHALLENGES[1].id, clock: startClock(T0) })).json();
    expect((await (await app.request('/api/interviews')).json()).map((x: { id: number }) => x.id)).toEqual([second.id, s.id]);
  });

  it('keeps a finished or abandoned interview as it ended', async () => {
    const s = await (await create({ challengeId: problem, clock: startClock(T0) })).json();
    const put = (body: unknown) => app.request(`/api/interviews/${s.id}`, json('PUT', body));
    const result = { base: run, followUp: { ...run, passed: false, failed: ['p95'] }, estimate: { given: 100_000, answer: 150_000, grade: 'close' } };
    const res = await put({ status: 'finished', result });
    expect(await res.json()).toMatchObject({ status: 'finished', result });
    expect((await put({ status: 'active' })).status).toBe(409);
    const gone = await (await create({ challengeId: problem, clock: startClock(T0) })).json();
    expect((await app.request(`/api/interviews/${gone.id}`, json('PUT', { status: 'abandoned' }))).status).toBe(200);
    expect((await app.request(`/api/interviews/${gone.id}`, json('PUT', { design }))).status).toBe(409);
  });

  it('rejects a malformed result and answers 404 for an unknown session', async () => {
    const s = await (await create({ challengeId: problem, clock: startClock(T0) })).json();
    expect((await app.request(`/api/interviews/${s.id}`, json('PUT', { result: { base: run } }))).status).toBe(400);
    expect((await app.request('/api/interviews/9999')).status).toBe(404);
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
