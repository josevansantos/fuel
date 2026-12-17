import { describe, expect, it } from 'vitest';
import { getChallenge } from '../../challenges';
import type { ChallengeSimulation } from '../../challenges/types';
import { evaluateDesign, type EvaluationResult } from '../evaluate';
import { BISECT_STEPS, MAX_MULTIPLIER, findLoadLimit, scaledLoad } from '../limit';

const spec = getChallenge('desafio-encurtador-urls')!.simulation;

/** A stand-in evaluation that passes up to `edge` times the load. */
function passesUpTo(edge: number) {
  const tried: number[] = [];
  const evaluate = async (s: ChallengeSimulation): Promise<EvaluationResult> => {
    const m = (s.load.multiplier ?? 1) / (spec.load.multiplier ?? 1);
    tried.push(m);
    const passed = m <= edge;
    return {
      passed,
      checks: [{ id: 'p95', passed, value: 0, target: 0 }],
      bottlenecks: passed ? [] : ['Banco'],
    } as unknown as EvaluationResult;
  };
  return { evaluate, tried };
}

describe('findLoadLimit', () => {
  it('doubles until a run fails, then narrows the gap', async () => {
    const { evaluate, tried } = passesUpTo(2.6);
    const limit = await findLoadLimit(spec, spec.reference, undefined, evaluate);
    expect(tried.slice(0, 2)).toEqual([2, 4]);
    expect(limit.holds).toBeLessThanOrEqual(2.6);
    expect(limit.breaksAt).toBeGreaterThan(2.6);
    expect(limit.breaksAt! - limit.holds).toBeLessThanOrEqual(2 / 2 ** BISECT_STEPS + 0.01);
    expect(limit).toMatchObject({ failedChecks: ['p95'], bottlenecks: ['Banco'], runs: tried.length });
  });

  it('stops at the cap and says the design held', async () => {
    const { evaluate, tried } = passesUpTo(Infinity);
    const limit = await findLoadLimit(spec, spec.reference, undefined, evaluate);
    expect(limit).toEqual({ holds: MAX_MULTIPLIER, breaksAt: null, failedChecks: [], bottlenecks: [], runs: 4 });
    expect(tried).toEqual([2, 4, 8, 16]);
  });

  it('reports progress after each run', async () => {
    const seen: number[] = [];
    await findLoadLimit(spec, spec.reference, (runs) => seen.push(runs), passesUpTo(3).evaluate);
    expect(seen).toEqual(seen.map((_, i) => i + 1));
  });

  it('finds a limit the engine agrees with: the design passes at it and fails just above', async () => {
    const limit = await findLoadLimit(spec, spec.reference);
    expect(limit.breaksAt).not.toBeNull();
    expect(evaluateDesign(scaledLoad(spec, limit.holds), spec.reference).passed).toBe(true);
    expect(evaluateDesign(scaledLoad(spec, limit.breaksAt!), spec.reference).passed).toBe(false);
  }, 60_000);
});
