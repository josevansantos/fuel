// The outbox challenges publish through the database's CDC edge. Before the
// no_dual_write rule, a service that wrote the database and published to the
// stream itself got the same numbers, although a crash between the two writes
// loses the event or publishes one that never committed.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { evaluateDesign } from '../../evaluation/evaluate';
import type { ChallengeGraph } from '../types';

const outbox = CHALLENGES.filter((c) => c.simulation.rules?.includes('no_dual_write'));

/** Move every CDC publish to the service that writes the database: a dual write. */
function dualWrite(g: ChallengeGraph, mode: 'sequential' | 'async'): ChallengeGraph {
  const cdc = g.edges.filter((e) => e.async && ['database', 'replicatedDb', 'nosqlDb'].includes(g.nodes.find((n) => n.id === e.source)!.config.kind));
  const writers = new Map(cdc.map((e) => [e, g.edges.find((w) => w.target === e.source && g.nodes.find((n) => n.id === w.source)!.config.kind === 'server')!.source]));
  return {
    nodes: g.nodes.map((n) => ([...writers.values()].includes(n.id) && mode === 'sequential' ? { ...n, config: { ...n.config, callMode: 'sequential' } } : n)),
    edges: g.edges.map((e) => (writers.has(e) ? { id: `${e.id}-dual`, source: writers.get(e)!, target: e.target, ...(mode === 'async' ? { async: true } : {}) } : e)),
  };
}

describe('outbox challenges', () => {
  it('covers the six challenges whose references use an outbox', () => {
    expect(outbox.map((c) => c.id).sort()).toEqual([
      'desafio-checkout-saga',
      'entrevista-entrega-webhooks',
      'entrevista-migracao-monolito-eventos',
      'entrevista-pagamentos-ledger',
      'ia-plataforma-execucao-duravel-agentes',
      'ia-workflow-analise-sinistros',
    ]);
  });

  it.each(outbox.flatMap((c) => (['sequential', 'async'] as const).map((mode) => [c.id, mode, c] as const)))(
    '%s fails a %s dual write',
    (_id, mode, c) => {
      const result = evaluateDesign(c.simulation, dualWrite(c.simulation.reference, mode));
      expect(result.checks.find((check) => check.id === 'rules')).toMatchObject({ passed: false, missing: expect.arrayContaining(['no_dual_write']) });
    },
  );
});
