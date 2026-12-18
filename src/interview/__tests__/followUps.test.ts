// Each deep dive must be a fair question: the reference survives it, the
// naive design does not, and it reaches something the reference has. If the
// engine changes and this breaks, recalibrate the table in followUps.ts.

import { describe, expect, it } from 'vitest';
import { getChallenge } from '../../challenges';
import { graph, node } from '../../challenges/graph';
import { STARTER_CLIENT_ID } from '../../challenges/types';
import { evaluateDesign } from '../../evaluation/evaluate';
import { INTERVIEW_POOL } from '../draw';
import { applyFollowUp, FOLLOW_UPS, followUpQuestion, slowdownWindow } from '../followUps';

const naive = graph(
  [node('server', 'api', 'API', 400, 150), node('database', 'db', 'Banco', 400, 300)],
  [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
);

describe('follow-up table', () => {
  it('has one follow-up for every problem in the interview bank, and no other', () => {
    expect(Object.keys(FOLLOW_UPS).sort()).toEqual(INTERVIEW_POOL.map((c) => c.id).sort());
  });

  it('asks the question in Portuguese, with the numbers of the scenario', () => {
    const sim = getChallenge('desafio-sincronizacao-arquivos')!.simulation;
    const { startSec, endSec } = slowdownWindow(sim);
    expect(followUpQuestion(FOLLOW_UPS['desafio-sincronizacao-arquivos'], sim)).toBe(`O provedor externo fica 3× mais lento entre ${startSec} s e ${endSec} s. Ajuste o desenho para continuar dentro das metas.`);
    expect(followUpQuestion({ type: 'traffic', multiplier: 1.5 }, sim)).toBe('O produto cresceu: o tráfego agora é 1,5× o do enunciado, do começo ao fim. Ajuste o desenho para continuar dentro das metas.');
  });

  it('changes the traffic or adds the slowdown, and keeps the targets', () => {
    const sim = getChallenge('desafio-encurtador-urls')!.simulation;
    expect(applyFollowUp(sim, { type: 'traffic', multiplier: 1.5 }).load.multiplier).toBe(1.5);
    const slowed = applyFollowUp(sim, { type: 'slowdown', kind: 'nosqlDb', magnitude: 3 });
    expect(slowed.chaos.at(-1)).toMatchObject({ type: 'latencyInjection', kind: 'nosqlDb', pick: 'all', magnitude: 3, startSec: slowdownWindow(sim).startSec });
    expect(slowed.targets).toBe(sim.targets);
  });
});

describe.each(INTERVIEW_POOL.map((c) => [c.id, c] as const))('%s follow-up', (id, c) => {
  const f = FOLLOW_UPS[id];

  it('reaches a component the reference has, and one the challenge itself does not already fail', () => {
    if (f.type === 'traffic') {
      expect(f.multiplier).toBeGreaterThan(1);
      return;
    }
    expect(c.simulation.reference.nodes.some((n) => n.config.kind === f.kind)).toBe(true);
    expect(c.simulation.chaos.some((ch) => ch.kind === f.kind)).toBe(false);
  });

  it('the reference survives it and the naive design does not', () => {
    const sim = applyFollowUp(c.simulation, f);
    const ref = evaluateDesign(sim, c.simulation.reference);
    expect(ref.checks.filter((k) => !k.passed)).toEqual([]);
    expect(evaluateDesign(sim, naive).passed).toBe(false);
  }, 60_000);
});
