// Outside-world limits (a provider's quota, a hot shard, transient failures)
// belong to the challenge, not to the user: they apply to every component of
// the kind in any design.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { applyLimits, graph, node, toChallengeDesign } from '../graph';
import { evaluateDesign } from '../../evaluation/evaluate';
import { STARTER_CLIENT_ID } from '../types';

const cotacao = CHALLENGES.find((c) => c.id === 'desafio-api-cotacao-moedas')!;

describe('challenge limits', () => {
  it('forces the quota on every component of the kind, whatever the user set', () => {
    const g = graph(
      [node('externalDependency', 'a', 'A', 0, 0), node('externalDependency', 'b', 'B', 0, 0, { rateLimit: 500 }), node('server', 's', 'S', 0, 0)],
      [],
    );
    const nodes = applyLimits(g.nodes, [{ kind: 'externalDependency', rateLimit: 1 }]);
    expect(nodes.map((n) => n.config.rateLimit)).toEqual([1, 1, undefined]);
    const quota = cotacao.simulation.limits![0].rateLimit;
    expect(toChallengeDesign(cotacao.simulation, g).nodes.filter((n) => n.config.kind === 'externalDependency').every((n) => n.config.rateLimit === quota)).toBe(true);
  });

  it('forces a hot shard and transient failures too, and leaves the fields it does not name', () => {
    const g = graph(
      [
        node('shardRouter', 'r', 'R', 0, 0, { skew: 0 }),
        node('database', 'db', 'DB', 0, 0, { failureRate: 0, concurrency: 32 }),
        node('database', 'db2', 'DB2', 0, 0),
      ],
      [],
    );
    const nodes = applyLimits(g.nodes, [
      { kind: 'shardRouter', skew: 0.6 },
      { kind: 'database', failureRate: 0.03 },
    ]);
    expect(nodes.map((n) => [n.config.skew, n.config.failureRate])).toEqual([[0.6, 0], [undefined, 0.03], [undefined, 0.03]]);
    // The user's own choices on the same component stay.
    expect(nodes[1].config.concurrency).toBe(32);
    expect(nodes[1].config.rateLimit).toBeUndefined();
  });

  it('forces the time per request of a system handed over as it is', () => {
    const g = graph([node('autoScaler', 'api', 'API', 0, 0, { serviceTimeMs: 9, minReplicas: 7 })], []);
    const [api] = applyLimits(g.nodes, [{ kind: 'autoScaler', serviceTimeMs: 30 }]);
    expect(api.config).toMatchObject({ serviceTimeMs: 30, minReplicas: 7 });
  });

  it('returns the same component when its limits are already in place', () => {
    const g = graph([node('shardRouter', 'r', 'R', 0, 0, { skew: 0.6 })], []);
    expect(applyLimits(g.nodes, [{ kind: 'shardRouter', skew: 0.6 }])[0]).toBe(g.nodes[0]);
  });

  // Bug: the provider's 60 calls/min was not enforced, so a design that
  // called the provider on every cache miss passed the quote challenge.
  it('fails a quote design that calls the provider on the request path', () => {
    const cacheAside = graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 0, 0, { rateLimit: 5000 }),
        node('server', 'api', 'API', 0, 0, { replicas: 2, serviceTimeMs: 5, concurrency: 8 }),
        // 5% of misses: 40 sim req/s reach a provider that admits 0.1.
        node('cache', 'cache', 'Cache', 0, 0, { hitRate: 0.95 }),
        node('database', 'store', 'Banco', 0, 0, { writeFraction: 0.1 }),
        node('externalDependency', 'provider', 'Provedor', 0, 0, { concurrency: 4, timeoutMs: 5000 }),
      ],
      [[STARTER_CLIENT_ID, 'gw'], ['gw', 'api'], ['api', 'cache'], ['cache', 'provider'], ['provider', 'store']],
    );
    const result = evaluateDesign(cotacao.simulation, cacheAside);
    // The structure is legal (misses reach a database through the provider): only the quota fails it.
    expect(result.checks.find((c) => c.id === 'rules')?.passed).toBe(true);
    expect(result.checks.find((c) => c.id === 'successRate')?.passed).toBe(false);
  });
});
