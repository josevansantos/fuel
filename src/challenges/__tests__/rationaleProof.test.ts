// A rationale that says a component is needed has to be right about the
// engine: taking the component out must fail the targets it claims to meet.
// `withoutItFails` marks the decisions whose benefit the evaluation measures.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { graph, node, removeComponents } from '../graph';
import { STARTER_CLIENT_ID } from '../types';
import { evaluateDesign } from '../../evaluation/evaluate';

describe('removeComponents', () => {
  const g = graph(
    [node('client', STARTER_CLIENT_ID, 'Usuários', 0, 0), node('server', 'api', 'API', 0, 0), node('cache', 'cache', 'Cache', 0, 0), node('database', 'db', 'Banco', 0, 0), node('messageQueue', 'q', 'Fila', 0, 0), node('server', 'w', 'Worker', 0, 0)],
    [[STARTER_CLIENT_ID, 'api'], ['api', 'cache', { writeFraction: 0.3 }], ['cache', 'db'], ['api', 'q', 'async'], ['q', 'w']],
  );

  it('wires each caller to what the removed component called', () => {
    const out = removeComponents(g, ['cache']);
    expect(out.nodes.map((n) => n.id)).toEqual([STARTER_CLIENT_ID, 'api', 'db', 'q', 'w']);
    expect(out.edges).toContainEqual({ id: 'e-api-db', source: 'api', target: 'db', writeFraction: 0.3 });
    expect(out.edges.some((e) => e.source === 'cache' || e.target === 'cache')).toBe(false);
  });

  it('keeps a bridged call asynchronous when the removed path was', () => {
    expect(removeComponents(g, ['q']).edges).toContainEqual({ id: 'e-api-w', source: 'api', target: 'w', async: true });
  });

  it('walks through several removed components and never removes the client', () => {
    const out = removeComponents(g, ['api', 'cache', STARTER_CLIENT_ID]);
    expect(out.nodes.map((n) => n.id)).toContain(STARTER_CLIENT_ID);
    expect(out.edges).toContainEqual({ id: `e-${STARTER_CLIENT_ID}-db`, source: STARTER_CLIENT_ID, target: 'db' });
    expect(out.edges).toContainEqual({ id: `e-${STARTER_CLIENT_ID}-q`, source: STARTER_CLIENT_ID, target: 'q', async: true });
  });
});

const proven = CHALLENGES.flatMap((c) =>
  c.rationale.decisions.filter((d) => d.withoutItFails).map((d) => [`${c.id}: ${d.topic}`, c, d] as const),
);

describe('rationale proof', () => {
  it('proves at least the 20 decisions measured when it was written', () => {
    expect(proven.length).toBeGreaterThanOrEqual(20);
  });

  it.each(proven)('%s', (_name, c, d) => {
    expect(d.components.length).toBeGreaterThan(0);
    const result = evaluateDesign(c.simulation, removeComponents(c.simulation.reference, d.components));
    const failed = result.checks.filter((k) => !k.passed).map((k) => k.id);
    for (const target of d.withoutItFails!) expect(failed, target).toContain(target);
  }, 60_000);
});
