// Properties the engine keeps for any design a person could load, checked on
// random designs (fast-check). The examples and goldens cover the shapes
// someone thought of; these look for the ones nobody did.
//
// The fast-check seed is fixed so the suite stays deterministic. To search
// further, run with FC_SEED=<n> (and FC_RUNS=<n>) and keep any design it
// finds as a regular test.

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { validateDesignPayload } from '../designSchema';
import { Simulator } from '../simulator';
import { defaultsForKind, NODE_KINDS, type NodeKind } from '../types';
import type { ChaosEvent } from '../scenarios';
import type { DesignV2 } from '../../ui/persistence';

const SEED = Number(process.env.FC_SEED ?? 20261217);
const RUNS = Number(process.env.FC_RUNS ?? 60);
const TICKS = 15;

const WORK_KINDS = NODE_KINDS.filter((k) => k !== 'client') as NodeKind[];

/** A design of 2 to 8 components: a client and random kinds, sizes, calls and failures. */
const designArb: fc.Arbitrary<DesignV2> = fc
  .record({
    rate: fc.integer({ min: 0, max: 3000 }),
    parts: fc.array(
      fc.record({
        kind: fc.constantFrom(...WORK_KINDS),
        replicas: fc.integer({ min: 1, max: 20 }),
        concurrency: fc.integer({ min: 1, max: 128 }),
        serviceTimeMs: fc.integer({ min: 1, max: 500 }),
        retries: fc.integer({ min: 0, max: 4 }),
        timeoutMs: fc.integer({ min: 50, max: 10000 }),
      }),
      { minLength: 1, maxLength: 7 },
    ),
    links: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 14 }),
    chaos: fc.option(fc.record({ target: fc.nat(), type: fc.constantFrom<ChaosEvent['type']>('killNode', 'latencyInjection'), start: fc.integer({ min: 0, max: 10 }) })),
    seed: fc.integer({ min: 1, max: 1_000_000 }),
  })
  .map(({ rate, parts, links, chaos, seed }) => {
    const client = { ...defaultsForKind('client', 'c0', 'Users'), baseRate: rate };
    const configs = [
      client,
      ...parts.map((p, i) => ({
        ...defaultsForKind(p.kind, `n${i + 1}`, `N${i + 1}`),
        replicas: p.replicas,
        concurrency: p.concurrency,
        serviceTimeMs: p.serviceTimeMs,
        timeoutMs: p.timeoutMs,
        retry: { maxRetries: p.retries, backoffBaseMs: 50, jitter: true },
      })),
    ];
    const ids = configs.map((c) => c.id);
    const seen = new Set<string>();
    const edges = links
      .map(([a, b, async]) => ({ source: ids[a % ids.length], target: ids[b % ids.length], async }))
      .filter((e) => e.source !== e.target && e.target !== 'c0' && !seen.has(`${e.source}>${e.target}`) && seen.add(`${e.source}>${e.target}`))
      .map((e) => ({ id: `e-${e.source}-${e.target}`, source: e.source, target: e.target, ...(e.async ? { async: true } : {}) }));
    const events: ChaosEvent[] = chaos
      ? [{ id: 'chaos', type: chaos.type, targetId: ids[1 + (chaos.target % (ids.length - 1))], startSec: chaos.start, durationSec: 5, ...(chaos.type === 'latencyInjection' ? { magnitude: 4 } : {}) }]
      : [];
    return {
      version: '2.0' as const,
      seed,
      profileType: 'constant' as const,
      chaos: events,
      nodes: configs.map((config, i) => ({ id: config.id, position: { x: 200 * i, y: 100 }, config })),
      edges,
    };
  });

/** The design as the editor would load it, or null when the schema refuses it. */
function loadable(design: DesignV2): DesignV2 | null {
  try {
    return validateDesignPayload(JSON.parse(JSON.stringify(design)));
  } catch {
    return null;
  }
}

function run(design: DesignV2) {
  const sim = new Simulator({ nodes: design.nodes.map((n) => n.config), edges: design.edges, seed: design.seed, dtSeconds: 1, traceSamples: 500 });
  sim.setChaos(design.chaos);
  return Array.from({ length: TICKS }, () => sim.tick());
}

const finiteNumbers = (value: unknown, path: string, out: string[]) => {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push(`${path} = ${value}`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) finiteNumbers(v, `${path}.${k}`, out);
  }
};

describe('engine properties on random loadable designs', () => {
  it('loading a design twice gives the same design', async () => {
    await fc.assert(
      fc.property(designArb, (design) => {
        const once = loadable(design);
        fc.pre(once !== null);
        expect(validateDesignPayload(JSON.parse(JSON.stringify(once)))).toEqual(once);
      }),
      { seed: SEED, numRuns: RUNS * 2 },
    );
  });

  it('reports only finite numbers, ordered percentiles and no more success than offered', async () => {
    await fc.assert(
      fc.property(designArb, (raw) => {
        const design = loadable(raw);
        fc.pre(design !== null);
        for (const frame of run(design!)) {
          const bad: string[] = [];
          finiteNumbers(frame, `t${frame.time}`, bad);
          expect(bad).toEqual([]);
          const s = frame.system;
          expect(s.successRate).toBeGreaterThanOrEqual(0);
          expect(s.successRate).toBeLessThanOrEqual(1);
          expect(s.totalThroughput).toBeLessThanOrEqual(s.offeredLoad * (1 + 1e-9) + 1e-6);
          expect(s.p50).toBeLessThanOrEqual(s.p95);
          expect(s.p95).toBeLessThanOrEqual(s.p99);
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
  }, 120_000);

  it('gives the same frames for the same design and seed', async () => {
    await fc.assert(
      fc.property(designArb, (raw) => {
        const design = loadable(raw);
        fc.pre(design !== null);
        expect(run(design!)).toEqual(run(design!));
      }),
      { seed: SEED, numRuns: Math.ceil(RUNS / 2) },
    );
  }, 120_000);
});
