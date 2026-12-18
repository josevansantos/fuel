// Every challenge must be solvable and not trivial: its reference design
// passes all targets, and the naive client → server → database design fails.
// If a target or the engine changes and this breaks, recalibrate the spec in
// src/challenges/simulations/ instead of loosening this test.

import { describe, expect, it } from 'vitest';
import { CHALLENGES, nextInTrack } from '..';
import { graph, node, starterDesign, toChallengeDesign } from '../graph';
import { evaluateDesign } from '../../evaluation/evaluate';
import { validateDesignPayload } from '../../simulator/engine/designSchema';
import { STARTER_CLIENT_ID, type ChallengeGraph, type ChallengeSimulation } from '../types';
import { CRON_RATE_MAX, CRON_RATE_MIN, WEIGHT_MAX } from '../../simulator/engine/constants';

const naive = graph(
  [node('server', 'api', 'API', 400, 150), node('database', 'db', 'Banco', 400, 300)],
  [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
);

/**
 * The naive design gamed through the editor: the server and the database
 * claim 1 ms per request at full concurrency, and every required kind is
 * dropped on the canvas without a connection. It once passed 22 of the 37
 * challenges. Typing a smaller number is not a design, and a component that
 * no request reaches does no work.
 */
function turboNaive(sim: ChallengeSimulation): ChallengeGraph {
  const fast = { serviceTimeMs: 1, concurrency: 128 };
  const loose = (sim.requiredKinds ?? [])
    .filter((k) => k !== 'server' && k !== 'database')
    .map((k, i) => node(k, `loose-${i}`, `Solto ${i}`, 700, 100 + 80 * i));
  return graph(
    [node('server', 'api', 'API', 400, 150, fast), node('database', 'db', 'Banco', 400, 300, fast), ...loose],
    [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
  );
}

/**
 * How close to a target the reference may sit. A reference right at the
 * edge breaks with any small engine change; with this margin a recalibration
 * is a choice, not a surprise. When written, the closest were 83% of the p95
 * target and 87% of the budget.
 */
const MARGIN = 0.9;

/** Seeds besides the challenge's own: the reference must not pass by luck. */
const SEED_OFFSETS = [7919, 15838, 23757];

describe('challenge catalog', () => {
  it('has the 42 challenges with unique ids and a track each', () => {
    expect(CHALLENGES).toHaveLength(42);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(42);
    expect(CHALLENGES.filter((c) => c.track === 'core')).toHaveLength(18);
    expect(CHALLENGES.filter((c) => c.track === 'interview')).toHaveLength(12);
    expect(CHALLENGES.filter((c) => c.track === 'ai')).toHaveLength(9);
    expect(CHALLENGES.filter((c) => c.track === 'fix')).toHaveLength(3);
  });

  it('starts every "Conserte" challenge, and only those, from a broken design', () => {
    expect(CHALLENGES.filter((c) => c.simulation.starter).map((c) => c.id)).toEqual(CHALLENGES.filter((c) => c.track === 'fix').map((c) => c.id));
  });

  it('chains every challenge of a track to the next one in catalog order', () => {
    for (const track of ['core', 'interview', 'ai', 'fix'] as const) {
      const ids = CHALLENGES.filter((c) => c.track === track).map((c) => c.id);
      expect(ids.map((id) => nextInTrack(id)?.id)).toEqual([...ids.slice(1), undefined]);
    }
  });

  it('orders the tracks without levels from easy to hard, so the next challenge is never easier', () => {
    const rank: Record<string, number> = { Fácil: 0, Médio: 1, Difícil: 2 };
    for (const track of ['core', 'fix'] as const) {
      const ranks = CHALLENGES.filter((c) => c.track === track).map((c) => rank[c.difficulty]);
      expect(ranks, track).toEqual([...ranks].sort((a, b) => a - b));
    }
  });

  it('gives every challenge a whole version number from 1', () => {
    for (const c of CHALLENGES) {
      expect(Number.isInteger(c.simulation.version), c.id).toBe(true);
      expect(c.simulation.version, c.id).toBeGreaterThanOrEqual(1);
    }
  });

  it.each(CHALLENGES.filter((c) => !c.simulation.starter).map((c) => [c.id, c] as const))('%s starter is a valid design with only the locked client', (_id, c) => {
    const design = validateDesignPayload(starterDesign(c.simulation));
    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0].config).toMatchObject({ kind: 'client', locked: true, baseRate: c.simulation.load.baseRate });
  });

  it.each(CHALLENGES.filter((c) => c.simulation.starter).map((c) => [c.id, c] as const))('%s starts from its broken design, behind the locked client', (_id, c) => {
    const starter = c.simulation.starter!;
    const design = validateDesignPayload(starterDesign(c.simulation));
    expect(design.nodes.map((n) => n.id).sort()).toEqual([...new Set([STARTER_CLIENT_ID, ...starter.nodes.map((n) => n.id)])].sort());
    expect(design.nodes.find((n) => n.id === STARTER_CLIENT_ID)?.config).toMatchObject({ kind: 'client', locked: true, baseRate: c.simulation.load.baseRate });
    expect(design.edges).toEqual(starter.edges);
  });
});

describe.each(CHALLENGES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
  it('reference design passes every target', () => {
    const result = evaluateDesign(c.simulation, c.simulation.reference);
    expect(result.checks.filter((check) => !check.passed)).toEqual([]);
    expect(result.passed).toBe(true);
  });

  it('reference passes with room to spare: p95 and cost at most 90% of the target', () => {
    const { metrics } = evaluateDesign(c.simulation, c.simulation.reference);
    expect(metrics.p95Ms).toBeLessThanOrEqual(c.simulation.targets.p95Ms * MARGIN);
    if (c.simulation.targets.budgetPerHour !== undefined) {
      expect(metrics.costPerHour).toBeLessThanOrEqual(c.simulation.targets.budgetPerHour * MARGIN);
    }
  });

  it('reference passes on other seeds too', () => {
    for (const offset of SEED_OFFSETS) {
      const result = evaluateDesign({ ...c.simulation, seed: c.simulation.seed + offset }, c.simulation.reference);
      expect(result.checks.filter((check) => !check.passed), `seed ${c.simulation.seed + offset}`).toEqual([]);
    }
  }, 60_000);

  it('reference only uses values the editor controls can set', () => {
    for (const n of c.simulation.reference.nodes) {
      const cfg = n.config;
      const where = `${n.id} (${cfg.kind})`;
      expect(cfg.concurrency, where).toBeLessThanOrEqual(128);
      expect(cfg.replicas, where).toBeLessThanOrEqual(50);
      expect(cfg.serviceTimeMs, where).toBeLessThanOrEqual(cfg.kind === 'llm' ? Infinity : 500);
      expect(cfg.timeoutMs, where).toBeLessThanOrEqual(['llm', 'server', 'externalDependency'].includes(cfg.kind) ? 120000 : 10000);
      expect(cfg.rateLimit ?? 0, where).toBeLessThanOrEqual(10000);
      expect(cfg.maxQueue ?? 0, where).toBeLessThanOrEqual(cfg.kind === 'eventStream' ? 10_000_000 : 100000);
      expect(cfg.dequeueRate ?? 0, where).toBeLessThanOrEqual(5000);
      expect(cfg.tpmLimit ?? 0, where).toBeLessThanOrEqual(10_000_000);
      expect(cfg.retry?.maxRetries ?? 0, where).toBeLessThanOrEqual(6);
      if (cfg.cronEnabled) {
        expect(cfg.cronRate ?? 0, where).toBeGreaterThanOrEqual(CRON_RATE_MIN);
        expect(cfg.cronRate ?? 0, where).toBeLessThanOrEqual(CRON_RATE_MAX);
      }
      for (const w of Object.values(cfg.weights ?? {})) expect(w, where).toBeLessThanOrEqual(WEIGHT_MAX);
    }
  });

  it.runIf(!!c.simulation.starter)('broken starter design fails, on a target and not only on a required kind', () => {
    const result = evaluateDesign(c.simulation, c.simulation.starter!);
    expect(result.passed).toBe(false);
    // The starter keeps every kind it requires: what breaks it is the design.
    expect(result.checks.find((check) => check.id === 'requiredKinds')?.passed ?? true).toBe(true);
    expect(result.checks.filter((check) => !check.passed).map((check) => check.id).some((id) => id !== 'rules')).toBe(true);
  });

  it('naive client → server → database fails', () => {
    expect(evaluateDesign(c.simulation, naive).passed).toBe(false);
  });

  it('naive design with faster numbers typed in and the required kinds left unwired fails', () => {
    expect(evaluateDesign(c.simulation, turboNaive(c.simulation)).passed).toBe(false);
  });

  it('reference survives the design schema round trip', () => {
    const original = toChallengeDesign(c.simulation, c.simulation.reference);
    const design = validateDesignPayload(JSON.parse(JSON.stringify(original)));
    expect(design.nodes.map((n) => n.config)).toEqual(original.nodes.map((n) => n.config));
    expect(evaluateDesign(c.simulation, design).passed).toBe(true);
  });
});
