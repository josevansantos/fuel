// Outside-world limits (a provider's quota) belong to the challenge, not to
// the user: they apply to every component of the kind in any design.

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
