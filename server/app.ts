// The HTTP API. Every design that reaches the database passes the same zod
// schema the editor uses (validateDesignPayload), so a bad payload can never
// be stored and break the editor on load.

import { Hono } from 'hono';
import { z } from 'zod';
import { getChallenge } from '../src/challenges';
import { INTERVIEW_POOL } from '../src/interview/draw';
import { followUpFor } from '../src/interview/followUps';
import { STAGES } from '../src/interview/stages';
import { validateDesignPayload } from '../src/simulator/engine/designSchema';
import type { Db } from './db';

const MAX_BODY_BYTES = 600_000;


const metricsSchema = z.object({
  p95Ms: z.number().nonnegative(),
  successRate: z.number().min(0).max(1),
  costPerHour: z.number().nonnegative(),
  deliveryRate: z.number().min(0).max(1).optional(),
  deliveryP95Ms: z.number().nonnegative().optional(),
});

const evaluationSchema = z.object({
  designHash: z.string().regex(/^[0-9a-f]{64}$/),
  passed: z.boolean(),
  metrics: metricsSchema,
  /** The design that was evaluated, validated like an attempt; absent from evaluations queued before it was sent. */
  design: z.unknown().optional(),
  /** Set by the browser so a resent evaluation is recorded once. */
  clientId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
  /** Challenge version the browser evaluated against; absent from evaluations queued before versions. */
  challengeVersion: z.number().int().min(1).max(1_000_000).optional(),
});

const timedStage = z.enum(['requirements', 'estimates', 'design', 'deepDive']);
const epochMs = z.number().int().nonnegative();

/** The interview clock comes from the browser: absolute deadlines, so a closed tab does not pause it. */
const clockSchema = z.object({
  stage: z.enum(STAGES),
  stageStartedAt: epochMs,
  deadline: epochMs.nullable(),
  spentMs: z.partialRecord(timedStage, z.number().int().nonnegative()),
}).refine((c) => (c.stage === 'result') === (c.deadline === null), 'Only the result has no deadline');

const runSchema = z.object({ passed: z.boolean(), metrics: metricsSchema, failed: z.array(z.string().max(40)).max(20) });

const interviewCreateSchema = z.object({ challengeId: z.string().max(200), clock: clockSchema });
const interviewPatchSchema = z.object({
  status: z.enum(['active', 'finished', 'abandoned']).optional(),
  clock: clockSchema.optional(),
  estimates: z.object({ peak: z.number().positive().max(1e15).nullable() }).optional(),
  design: z.unknown().optional(),
  deepDesign: z.unknown().optional(),
  result: z.object({
    base: runSchema,
    followUp: runSchema,
    estimate: z.object({ given: z.number().positive().nullable(), answer: z.number().positive(), grade: z.enum(['close', 'order', 'off', 'missing']) }),
  }).optional(),
});

const sandboxCreateSchema = z.object({ title: z.string().trim().min(1).max(120), design: z.unknown() });
const sandboxUpdateSchema = z.object({ title: z.string().trim().min(1).max(120).optional(), design: z.unknown().optional() });

interface AttemptRow { challenge_id: string; design: string; updated_at: string }
interface EvaluationRow { id: number; challenge_id: string; design_hash: string; passed: number; metrics: string; created_at: string; challenge_version: number | null; design: string | null }
interface SandboxRow { id: number; title: string; design: string; updated_at: string }
interface InterviewRow {
  id: number; challenge_id: string; challenge_version: number; follow_up: string; status: string; clock: string;
  estimates: string; design: string | null; deep_design: string | null; result: string | null; created_at: string; updated_at: string;
}

const now = () => new Date().toISOString();

function evaluationDto(r: EvaluationRow) {
  return {
    id: r.id,
    challengeId: r.challenge_id,
    designHash: r.design_hash,
    passed: r.passed === 1,
    metrics: JSON.parse(r.metrics),
    createdAt: r.created_at,
    challengeVersion: r.challenge_version,
    hasDesign: r.design !== null,
  };
}

function interviewSummaryDto(r: InterviewRow) {
  const clock = JSON.parse(r.clock);
  return {
    id: r.id,
    challengeId: r.challenge_id,
    challengeVersion: r.challenge_version,
    status: r.status,
    stage: clock.stage,
    result: r.result === null ? null : JSON.parse(r.result),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function interviewDto(r: InterviewRow) {
  return {
    ...interviewSummaryDto(r),
    followUp: JSON.parse(r.follow_up),
    clock: JSON.parse(r.clock),
    estimates: JSON.parse(r.estimates),
    design: r.design === null ? null : JSON.parse(r.design),
    deepDesign: r.deep_design === null ? null : JSON.parse(r.deep_design),
  };
}

function sandboxDto(r: SandboxRow) {
  return { id: r.id, title: r.title, design: JSON.parse(r.design), updatedAt: r.updated_at };
}

/** Parse the JSON body, rejecting oversized payloads before parsing. */
async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'Payload too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

class HttpError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 413, message: string) {
    super(message);
  }
}

function parseDesign(value: unknown) {
  try {
    return validateDesignPayload(value);
  } catch {
    throw new HttpError(400, 'Invalid design');
  }
}

export function createApi(db: Db): Hono {
  const api = new Hono();

  api.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Internal error' }, 500);
  });

  api.get('/health', (c) => {
    db.prepare('SELECT 1').get();
    return c.json({ ok: true });
  });

  // --- Attempts: one autosaved design per challenge ---
  const knownChallenge = (id: string) => {
    if (!getChallenge(id)) throw new HttpError(404, 'Unknown challenge');
  };

  api.get('/attempts/:id', (c) => {
    const id = c.req.param('id');
    knownChallenge(id);
    const row = db.prepare('SELECT * FROM attempts WHERE challenge_id = ?').get(id) as AttemptRow | undefined;
    if (!row) return c.json({ error: 'No attempt yet' }, 404);
    return c.json({ challengeId: row.challenge_id, design: JSON.parse(row.design), updatedAt: row.updated_at });
  });

  api.put('/attempts/:id', async (c) => {
    const id = c.req.param('id');
    knownChallenge(id);
    const body = (await readJson(c.req.raw)) as { design?: unknown };
    const design = parseDesign(body?.design);
    const updatedAt = now();
    db.prepare(
      'INSERT INTO attempts (challenge_id, design, updated_at) VALUES (?, ?, ?) ON CONFLICT(challenge_id) DO UPDATE SET design = excluded.design, updated_at = excluded.updated_at',
    ).run(id, JSON.stringify(design), updatedAt);
    return c.json({ challengeId: id, design, updatedAt });
  });

  api.get('/attempts/:id/evaluations', (c) => {
    const id = c.req.param('id');
    knownChallenge(id);
    const rows = db.prepare('SELECT * FROM evaluations WHERE challenge_id = ? ORDER BY id DESC LIMIT 50').all(id) as EvaluationRow[];
    return c.json(rows.map(evaluationDto));
  });

  api.post('/attempts/:id/evaluations', async (c) => {
    const id = c.req.param('id');
    knownChallenge(id);
    const parsed = evaluationSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) throw new HttpError(400, 'Invalid evaluation');
    const e = parsed.data;
    const design = e.design === undefined ? null : JSON.stringify(parseDesign(e.design));
    // With a clientId already recorded, this is a resend: answer with the stored row.
    const info = db
      .prepare('INSERT OR IGNORE INTO evaluations (challenge_id, design_hash, passed, metrics, created_at, client_id, challenge_version, design) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, e.designHash, e.passed ? 1 : 0, JSON.stringify(e.metrics), now(), e.clientId ?? null, e.challengeVersion ?? null, design);
    const row = (info.changes === 1
      ? db.prepare('SELECT * FROM evaluations WHERE id = ?').get(info.lastInsertRowid)
      : db.prepare('SELECT * FROM evaluations WHERE challenge_id = ? AND client_id = ?').get(id, e.clientId)) as EvaluationRow;
    return c.json(evaluationDto(row), info.changes === 1 ? 201 : 200);
  });

  api.get('/attempts/:id/evaluations/:evaluationId/design', (c) => {
    const id = c.req.param('id');
    knownChallenge(id);
    const row = db
      .prepare('SELECT design FROM evaluations WHERE challenge_id = ? AND id = ?')
      .get(id, Number(c.req.param('evaluationId'))) as { design: string | null } | undefined;
    if (!row?.design) throw new HttpError(404, 'No design for this evaluation');
    return c.json({ design: JSON.parse(row.design) });
  });

  // --- Progress for the challenge list ---
  api.get('/progress', (c) => {
    // A pass counts for the challenge as it stands only on its current version.
    const passedVersions = new Map<string, number[]>();
    for (const r of db.prepare('SELECT DISTINCT challenge_id, challenge_version FROM evaluations WHERE passed = 1').all() as { challenge_id: string; challenge_version: number | null }[]) {
      passedVersions.set(r.challenge_id, [...(passedVersions.get(r.challenge_id) ?? []), r.challenge_version ?? 0]);
    }
    const status = (id: string) => {
      const versions = passedVersions.get(id);
      if (!versions) return 'started';
      return versions.includes(getChallenge(id)?.simulation.version ?? -1) ? 'passed' : 'outdated';
    };
    const rows = db
      .prepare(
        `SELECT ids.challenge_id,
                COUNT(e.id) AS evaluations,
                MAX(COALESCE(a.updated_at, ''), COALESCE(MAX(e.created_at), '')) AS updated_at
           FROM (SELECT challenge_id FROM attempts UNION SELECT challenge_id FROM evaluations) AS ids
           LEFT JOIN attempts a ON a.challenge_id = ids.challenge_id
           LEFT JOIN evaluations e ON e.challenge_id = ids.challenge_id
          GROUP BY ids.challenge_id`,
      )
      .all() as { challenge_id: string; evaluations: number; updated_at: string }[];
    return c.json(rows.map((r) => ({ challengeId: r.challenge_id, status: status(r.challenge_id), updatedAt: r.updated_at, evaluations: r.evaluations })));
  });

  // --- Mock interviews ---
  const interviewRow = (id: string) => {
    const row = db.prepare('SELECT * FROM interview_sessions WHERE id = ?').get(Number(id)) as InterviewRow | undefined;
    if (!row) throw new HttpError(404, 'Interview not found');
    return row;
  };

  api.get('/interviews', (c) => {
    const rows = db.prepare('SELECT * FROM interview_sessions ORDER BY id DESC LIMIT 50').all() as InterviewRow[];
    return c.json(rows.map(interviewSummaryDto));
  });

  api.get('/interviews/:id', (c) => c.json(interviewDto(interviewRow(c.req.param('id')))));

  api.post('/interviews', async (c) => {
    const parsed = interviewCreateSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) throw new HttpError(400, 'Invalid interview');
    const { challengeId, clock } = parsed.data;
    // Only the interview bank: a "Conserte" challenge does not start from scratch.
    const challenge = INTERVIEW_POOL.find((ch) => ch.id === challengeId);
    const followUp = followUpFor(challengeId);
    if (!challenge || !followUp) throw new HttpError(404, 'Unknown interview problem');
    const at = now();
    const info = db
      .prepare('INSERT INTO interview_sessions (challenge_id, challenge_version, follow_up, status, clock, estimates, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(challengeId, challenge.simulation.version, JSON.stringify(followUp), 'active', JSON.stringify(clock), JSON.stringify({ peak: null }), at, at);
    return c.json(interviewDto(interviewRow(String(info.lastInsertRowid))), 201);
  });

  api.put('/interviews/:id', async (c) => {
    const row = interviewRow(c.req.param('id'));
    const parsed = interviewPatchSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) throw new HttpError(400, 'Invalid interview');
    // A finished or abandoned interview is a record: it does not change.
    if (row.status !== 'active') throw new HttpError(409, 'Interview is over');
    const p = parsed.data;
    const design = p.design === undefined ? row.design : JSON.stringify(parseDesign(p.design));
    const deepDesign = p.deepDesign === undefined ? row.deep_design : JSON.stringify(parseDesign(p.deepDesign));
    db.prepare('UPDATE interview_sessions SET status = ?, clock = ?, estimates = ?, design = ?, deep_design = ?, result = ?, updated_at = ? WHERE id = ?').run(
      p.status ?? row.status,
      p.clock === undefined ? row.clock : JSON.stringify(p.clock),
      p.estimates === undefined ? row.estimates : JSON.stringify(p.estimates),
      design,
      deepDesign,
      p.result === undefined ? row.result : JSON.stringify(p.result),
      now(),
      row.id,
    );
    return c.json(interviewDto(interviewRow(String(row.id))));
  });

  // --- Free simulator designs ---
  api.get('/sandbox', (c) => {
    const rows = db.prepare('SELECT id, title, updated_at FROM sandbox_designs ORDER BY updated_at DESC').all() as Omit<SandboxRow, 'design'>[];
    return c.json(rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at })));
  });

  const sandboxRow = (id: string) => {
    const row = db.prepare('SELECT * FROM sandbox_designs WHERE id = ?').get(Number(id)) as SandboxRow | undefined;
    if (!row) throw new HttpError(404, 'Design not found');
    return row;
  };

  api.get('/sandbox/:id', (c) => c.json(sandboxDto(sandboxRow(c.req.param('id')))));

  api.post('/sandbox', async (c) => {
    const parsed = sandboxCreateSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) throw new HttpError(400, 'Invalid design');
    const design = parseDesign(parsed.data.design);
    const info = db.prepare('INSERT INTO sandbox_designs (title, design, updated_at) VALUES (?, ?, ?)').run(parsed.data.title, JSON.stringify(design), now());
    return c.json(sandboxDto(sandboxRow(String(info.lastInsertRowid))), 201);
  });

  api.put('/sandbox/:id', async (c) => {
    const row = sandboxRow(c.req.param('id'));
    const parsed = sandboxUpdateSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) throw new HttpError(400, 'Invalid design');
    const title = parsed.data.title ?? row.title;
    const design = parsed.data.design === undefined ? row.design : JSON.stringify(parseDesign(parsed.data.design));
    db.prepare('UPDATE sandbox_designs SET title = ?, design = ?, updated_at = ? WHERE id = ?').run(title, design, now(), row.id);
    return c.json(sandboxDto(sandboxRow(String(row.id))));
  });

  api.delete('/sandbox/:id', (c) => {
    const row = sandboxRow(c.req.param('id'));
    db.prepare('DELETE FROM sandbox_designs WHERE id = ?').run(row.id);
    return c.body(null, 204);
  });

  api.notFound((c) => c.json({ error: 'Not found' }, 404));
  return api;
}

/** The full app: API under /api, plus the built SPA when a folder is given. */
export function createApp(db: Db, mount?: (app: Hono) => void): Hono {
  const app = new Hono();
  app.route('/api', createApi(db));
  mount?.(app);
  return app;
}
