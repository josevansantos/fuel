// A challenge teaches through the way the obvious design fails. The naive
// client → server → database has to fail a target the scenario measures,
// and a reference turned into a dual write has to break the outbox rule.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { graph, node } from '../graph';
import { STARTER_CLIENT_ID, type ChallengeGraph } from '../types';
import { evaluateDesign } from '../../evaluation/evaluate';
import type { NodeKind } from '../../simulator/engine/types';

const naive = graph(
  [node('server', 'api', 'API', 400, 150), node('database', 'db', 'Banco', 400, 300)],
  [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
);

const NUMERIC = new Set(['p95', 'successRate', 'budget', 'delivery', 'deliveryP95']);

/**
 * Challenges whose scenario the naive design meets: it fails only because a
 * required kind is missing. In the AI track that is the lesson (without a
 * model the naive design is fast and cheap, and the challenge is about using
 * one). A new challenge joins this list only on purpose.
 */
const NAIVE_MEETS_TARGETS = [
  'ia-assistente-suporte-rag',
  'ia-busca-corporativa-permissoes',
  'ia-agente-atendimento-acoes',
  'ia-agente-programacao-sandbox',
  'ia-workflow-analise-sinistros',
  'ia-pesquisa-multi-agente',
];

describe.each(CHALLENGES.map((c) => [c.id, c] as const))('%s', (id, c) => {
  it('the naive design fails a measured target, or only a required kind on purpose', () => {
    const failed = evaluateDesign(c.simulation, naive).checks.filter((k) => !k.passed).map((k) => k.id);
    if (NAIVE_MEETS_TARGETS.includes(id)) {
      expect(failed).toEqual(['requiredKinds']);
    } else {
      expect(failed.some((k) => NUMERIC.has(k))).toBe(true);
    }
  }, 60_000);
});

describe('checkout saga', () => {
  it('a checkout that waits for the payment provider misses the latency target', () => {
    const { simulation } = CHALLENGES.find((c) => c.id === 'desafio-checkout-saga')!;
    // Sized so only the wait can fail it: room in the API, the database and the provider.
    const synchronous = graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130),
        node('server', 'checkout', 'Checkout API', 400, 260, { replicas: 4, serviceTimeMs: 20, concurrency: 8, callMode: 'sequential', timeoutMs: 10000 }),
        node('database', 'orders', 'Pedidos', 200, 390, { concurrency: 32, writeFraction: 0.2 }),
        node('externalDependency', 'psp', 'Provedor de pagamento', 600, 390, { variant: 'paymentProvider', concurrency: 128, replicas: 50, timeoutMs: 5000 }),
      ],
      [[STARTER_CLIENT_ID, 'gw'], ['gw', 'checkout'], ['checkout', 'orders'], ['checkout', 'psp']],
    );
    const result = evaluateDesign(simulation, synchronous);
    expect(result.bottlenecks).toEqual([]);
    expect(result.checks.find((k) => k.id === 'p95')?.passed).toBe(false);
  });
});

const STORES = new Set<NodeKind>(['database', 'replicatedDb', 'nosqlDb']);
const BROKERS = new Set<NodeKind>(['messageQueue', 'eventStream']);

/**
 * The reference with its outbox undone: every change capture from a store
 * to a broker goes, and each service that writes to that store publishes to
 * the broker itself, after answering.
 */
function dualWrite(g: ChallengeGraph): ChallengeGraph {
  const kind = new Map(g.nodes.map((n) => [n.id, n.config.kind]));
  const cdc = g.edges.filter((e) => STORES.has(kind.get(e.source)!) && BROKERS.has(kind.get(e.target)!));
  const publish = cdc.flatMap((c) =>
    g.edges
      .filter((e) => e.target === c.source && !e.async && kind.get(e.source) !== 'client' && !STORES.has(kind.get(e.source)!))
      .map((w) => ({ id: `e-${w.source}-${c.target}-dual`, source: w.source, target: c.target, async: true })),
  );
  return { nodes: g.nodes, edges: [...g.edges.filter((e) => !cdc.includes(e)), ...publish] };
}

const outboxChallenges = CHALLENGES.filter((c) => c.simulation.rules?.includes('no_dual_write'));

describe('dual write', () => {
  it('is a rule in the six outbox challenges', () => {
    expect(outboxChallenges.map((c) => c.id)).toHaveLength(6);
  });

  it.each(outboxChallenges.map((c) => [c.id, c] as const))('%s: the reference turned into a dual write breaks the outbox rule', (_id, c) => {
    const g = dualWrite(c.simulation.reference);
    expect(g.edges).not.toEqual(c.simulation.reference.edges);
    const rules = evaluateDesign(c.simulation, g).checks.find((k) => k.id === 'rules');
    expect(rules?.missing).toContain('no_dual_write');
  }, 60_000);
});
