import { describe, expect, it } from 'vitest';
import { getChallenge } from '../../challenges';
import { graph, node, resolveChaos } from '../../challenges/graph';
import type { ChallengeSimulation } from '../../challenges/types';
import { Evaluation, evaluateDesign, evaluateDesignAsync, percentile } from '../evaluate';

const sim: ChallengeSimulation = {
  version: 1,
  scale: { realPerSimulated: 1, unit: 'req/s', realPeak: 1, peakSource: 'teste' },
  load: { profile: 'constant', baseRate: 100 },
  chaos: [],
  durationSec: 30,
  warmupSec: 5,
  seed: 42,
  targets: { p95Ms: 200, minSuccessRate: 0.99, budgetPerHour: 10 },
  rules: ['database_present', 'no_client_to_db'],
  requiredKinds: ['cache'],
  reference: { nodes: [], edges: [] },
  referenceNotes: '',
};

const withCache = graph(
  [node('server', 'api', 'API', 0, 100), node('cache', 'cache', 'Cache', 0, 200), node('database', 'db', 'Banco', 0, 300)],
  [['users', 'api'], ['api', 'cache'], ['cache', 'db']],
);

describe('percentile', () => {
  it('uses the nearest rank', () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([10, 1, 5], 50)).toBe(5);
  });
});

describe('evaluateDesign', () => {
  it('is deterministic for the same design and challenge', () => {
    const a = evaluateDesign(sim, withCache);
    const b = evaluateDesign(sim, withCache);
    expect(b.metrics).toEqual(a.metrics);
    expect(b.series).toEqual(a.series);
  });

  it('passes a design that meets every target and lists each check', () => {
    const r = evaluateDesign(sim, withCache);
    expect(r.checks.map((c) => c.id)).toEqual(['p95', 'successRate', 'budget', 'rules', 'requiredKinds']);
    expect(r.passed).toBe(true);
    expect(r.series).toHaveLength(30);
  });

  it('fails on a missing required kind and on broken rules', () => {
    const direct = graph([node('database', 'db', 'Banco', 0, 100)], [['users', 'db']]);
    const r = evaluateDesign(sim, direct);
    expect(r.checks.find((c) => c.id === 'requiredKinds')).toMatchObject({ passed: false, missing: ['cache'] });
    expect(r.checks.find((c) => c.id === 'rules')?.missing).toContain('no_client_to_db');
    expect(r.passed).toBe(false);
  });

  it('counts a required kind only when requests reach it', () => {
    const loose = graph(
      [node('server', 'api', 'API', 0, 100), node('cache', 'cache', 'Cache', 300, 100), node('database', 'db', 'Banco', 0, 300)],
      [['users', 'api'], ['api', 'db']],
    );
    const r = evaluateDesign(sim, loose);
    expect(r.checks.find((c) => c.id === 'requiredKinds')).toMatchObject({ passed: false, missing: [], idle: ['cache'] });
    expect(r.passed).toBe(false);
    expect(evaluateDesign(sim, withCache).checks.find((c) => c.id === 'requiredKinds')).toMatchObject({ passed: true, idle: [] });
  });

  it('requires the kinds of a "Conserte" starter to keep doing work', () => {
    // The starter has a cache: a fix that drops it, or leaves it where no
    // request reaches it, draws another system instead of repairing this one.
    const fix: ChallengeSimulation = { ...sim, requiredKinds: [], starter: withCache };
    const noCache = graph([node('server', 'api', 'API', 0, 100), node('database', 'db', 'Banco', 0, 300)], [['users', 'api'], ['api', 'db']]);
    expect(evaluateDesign(fix, noCache).checks.find((c) => c.id === 'requiredKinds')).toMatchObject({ passed: false, missing: ['cache'] });
    expect(evaluateDesign(fix, withCache).checks.find((c) => c.id === 'requiredKinds')).toMatchObject({ passed: true, missing: [], idle: [] });
  });

  it('names each bottleneck by label and by id', () => {
    const tiny = graph(
      [node('server', 'api', 'API', 0, 100, { replicas: 1, concurrency: 1 }), node('cache', 'cache', 'Cache', 0, 200), node('database', 'db', 'Banco', 0, 300)],
      [['users', 'api'], ['api', 'cache'], ['cache', 'db']],
    );
    const r = evaluateDesign(sim, tiny);
    expect(r.bottleneckIds).toContain('api');
    expect(r.bottlenecks).toContain('API');
    expect(evaluateDesign(sim, withCache).bottleneckIds).toEqual([]);
  });

  it('fails the budget when the design costs more than allowed', () => {
    const r = evaluateDesign({ ...sim, targets: { ...sim.targets, budgetPerHour: 0.01 } }, withCache);
    expect(r.checks.find((c) => c.id === 'budget')?.passed).toBe(false);
  });

  it('ignores the warm-up seconds in the targets', () => {
    const run = new Evaluation(sim, withCache);
    run.step(sim.warmupSec);
    // Only warm-up so far: no measured traffic, so nothing can pass yet.
    expect(run.result().metrics.offered).toBe(0);
    run.step(run.totalTicks);
    expect(run.result().metrics.offered).toBeGreaterThan(0);
  });

  it('always uses the challenge load, whatever rate the saved client has', () => {
    const tampered = { ...withCache, nodes: [node('client', 'users', 'Usuários', 0, 0, { baseRate: 1 }), ...withCache.nodes] };
    expect(evaluateDesign(sim, tampered).metrics.offered).toBeCloseTo(evaluateDesign(sim, withCache).metrics.offered);
  });

  it('async run gives the same result and reports progress', async () => {
    const progress: number[] = [];
    const r = await evaluateDesignAsync(sim, withCache, (f) => progress.push(f), 7);
    expect(r.metrics).toEqual(evaluateDesign(sim, withCache).metrics);
    expect(progress.at(-1)).toBe(1);
  });
});

describe('resolveChaos', () => {
  it('targets every matching component, or only the first by id', () => {
    const nodes = [{ id: 'b', config: { kind: 'server' as const } }, { id: 'a', config: { kind: 'server' as const } }, { id: 'c', config: { kind: 'cache' as const } }];
    const base = { type: 'killNode' as const, kind: 'server' as const, startSec: 10, durationSec: 5, description: '' };
    expect(resolveChaos([{ ...base, pick: 'all' }], nodes).map((e) => e.targetId)).toEqual(['a', 'b']);
    expect(resolveChaos([{ ...base, pick: 'one' }], nodes).map((e) => e.targetId)).toEqual(['a']);
    expect(resolveChaos([{ ...base, kind: 'llm', pick: 'all' }], nodes)).toEqual([]);
  });

  it('makes a chaos challenge harder than the same run without failures', () => {
    const c = getChallenge('desafio-api-cotacao-moedas')!;
    const naive = graph([node('server', 'api', 'API', 0, 100, { replicas: 8 }), node('externalDependency', 'p', 'Provedor', 0, 200, { concurrency: 128, replicas: 4 })], [['users', 'api'], ['api', 'p']]);
    // Without the provider quota and at the 800 req/s this design was sized
    // for: this measures the latency failure alone.
    const spec = { ...c.simulation, limits: [], load: { ...c.simulation.load, baseRate: 800 } };
    const calm = evaluateDesign({ ...spec, chaos: [] }, naive);
    const stormy = evaluateDesign(spec, naive);
    expect(stormy.metrics.p95Ms).toBeGreaterThan(calm.metrics.p95Ms);
  });
});

describe('delivery targets', () => {
  const deliverySim: ChallengeSimulation = {
    ...sim,
    targets: { p95Ms: 200, minSuccessRate: 0.99, minDeliveryRate: 0.99, deliveryP95Ms: 500 },
    rules: [],
    requiredKinds: [],
  };
  const queued = (workerReplicas: number) => graph(
    [
      node('server', 'api', 'API', 0, 100),
      node('messageQueue', 'q', 'Fila', 0, 200),
      node('server', 'worker', 'Worker', 0, 300, { variant: 'worker', serviceTimeMs: 50, concurrency: 4, replicas: workerReplicas, timeoutMs: 2000 }),
    ],
    [['users', 'api'], ['api', 'q'], ['q', 'worker']],
  );

  // Limitation: an evaluation saw only the producer. Messages a broker
  // accepted and its consumers never finished counted as successes.
  it('fails a design whose consumers cannot keep up, even with the producer at 100%', () => {
    const slow = evaluateDesign(deliverySim, queued(1));
    expect(slow.metrics.successRate).toBeGreaterThan(0.99);
    expect(slow.metrics.deliveryRate).toBeLessThan(0.9);
    expect(slow.checks.find((c) => c.id === 'delivery')?.passed).toBe(false);
  });

  it('passes when the consumers keep up', () => {
    const ok = evaluateDesign(deliverySim, queued(4));
    expect(ok.metrics.deliveryRate).toBeGreaterThan(0.99);
    expect(ok.checks.find((c) => c.id === 'delivery')?.passed).toBe(true);
    expect(ok.checks.find((c) => c.id === 'deliveryP95')?.passed).toBe(true);
  });

  it('reports full delivery and no check for designs without asynchronous work', () => {
    const r = evaluateDesign(sim, withCache);
    expect(r.metrics.deliveryRate).toBe(1);
    expect(r.checks.some((c) => c.id === 'delivery')).toBe(false);
  });
});
