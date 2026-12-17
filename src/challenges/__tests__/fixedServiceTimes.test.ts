// The outside world's time per request is the challenge's, not the user's:
// the editor and the evaluation put it back whatever the design says.

import { describe, expect, it } from 'vitest';
import { CHALLENGES, getChallenge } from '..';
import { FIXED_SERVICE_TIMES } from '../fixedServiceTimes';
import { graph, node, toChallengeDesign } from '../graph';
import { STARTER_CLIENT_ID } from '../types';
import { evaluateDesign } from '../../evaluation/evaluate';
import { fixedServiceTimeFor } from '../../simulator/engine/fixedServiceTimes';
import { defaultsForKind } from '../../simulator/engine/types';
import { NODE_VARIANTS } from '../../simulator/ui/nodeCatalog';

describe('fixed service times', () => {
  it('match what the palette creates, kind by kind and variant by variant', () => {
    for (const f of FIXED_SERVICE_TIMES) {
      const base = defaultsForKind(f.kind, 'x', 'x');
      const created = f.variant ? { ...base, ...NODE_VARIANTS[f.variant].overrides } : base;
      expect(created.kind, f.variant).toBe(f.kind);
      expect(created.serviceTimeMs, `${f.kind}:${f.variant ?? ''}`).toBe(f.serviceTimeMs);
      if (f.writeServiceMs !== undefined) expect(created.writeServiceMs, f.kind).toBe(f.writeServiceMs);
    }
  });

  it('picks the variant entry, else the plain kind entry', () => {
    expect(fixedServiceTimeFor({ kind: 'externalDependency', variant: 'paymentProvider' }, FIXED_SERVICE_TIMES)?.serviceTimeMs).toBe(300);
    expect(fixedServiceTimeFor({ kind: 'externalDependency' }, FIXED_SERVICE_TIMES)?.serviceTimeMs).toBe(80);
    expect(fixedServiceTimeFor({ kind: 'server' }, FIXED_SERVICE_TIMES)).toBeUndefined();
  });

  it.each(CHALLENGES.map((c) => [c.id, c] as const))('%s reference already uses them', (_id, c) => {
    for (const n of c.simulation.reference.nodes) {
      const f = fixedServiceTimeFor(n.config, FIXED_SERVICE_TIMES);
      if (!f) continue;
      expect(n.config.serviceTimeMs, n.id).toBe(f.serviceTimeMs);
      if (f.writeServiceMs !== undefined && n.config.writeServiceMs !== undefined) expect(n.config.writeServiceMs, n.id).toBe(f.writeServiceMs);
    }
  });

  it('are put back when a challenge design types a faster number', () => {
    const sim = getChallenge('desafio-encurtador-urls')!.simulation;
    const typed = graph(
      [
        node('server', 'api', 'API', 0, 100, { serviceTimeMs: 1 }),
        node('database', 'db', 'Banco', 0, 200, { serviceTimeMs: 1 }),
        node('nosqlDb', 'kv', 'KV', 0, 300, { serviceTimeMs: 1, writeServiceMs: 1 }),
      ],
      [[STARTER_CLIENT_ID, 'api'], ['api', 'db'], ['api', 'kv']],
    );
    const byId = Object.fromEntries(toChallengeDesign(sim, typed).nodes.map((n) => [n.id, n.config]));
    expect(byId.api.serviceTimeMs).toBe(1);
    expect(byId.db.serviceTimeMs).toBe(15);
    expect(byId.kv).toMatchObject({ serviceTimeMs: 4, writeServiceMs: 2 });
  });

  it('make a typed database time evaluate the same as the real one', () => {
    const sim = getChallenge('desafio-encurtador-urls')!.simulation;
    const design = (dbMs: number) =>
      graph(
        [node('server', 'api', 'API', 0, 100), node('database', 'db', 'Banco', 0, 200, { serviceTimeMs: dbMs, concurrency: 128 })],
        [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
      );
    expect(evaluateDesign(sim, design(1)).metrics).toEqual(evaluateDesign(sim, design(15)).metrics);
  });
});
