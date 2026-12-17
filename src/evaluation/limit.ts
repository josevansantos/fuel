// "Quanto aguenta?": how far the challenge's load can be multiplied before a
// design that passes stops meeting the targets. The load is doubled until a
// run fails, then the gap is bisected. Same scenario, seed and targets as the
// evaluation; only the multiplier on the load profile changes. The idea comes
// from loadsketch's "Find limit".

import type { ChallengeGraph, ChallengeSimulation } from '../challenges/types';
import { evaluateDesignAsync, type CheckId, type EvaluationResult } from './evaluate';

/** The search stops doubling here and reports "at least". */
export const MAX_MULTIPLIER = 16;
/** Bisection steps between the last pass and the first failure. */
export const BISECT_STEPS = 4;

export interface LoadLimit {
  /** Highest multiplier of the challenge's load that still passed. */
  holds: number;
  /** Lowest multiplier tried that failed; null when it held up to MAX_MULTIPLIER. */
  breaksAt: number | null;
  /** The targets missed at `breaksAt`. */
  failedChecks: CheckId[];
  /** Components at 100% at `breaksAt`, by label. */
  bottlenecks: string[];
  /** How many evaluations the search ran. */
  runs: number;
}

/** The challenge with its load multiplied by `m` on top of its own multiplier. */
export function scaledLoad(spec: ChallengeSimulation, m: number): ChallengeSimulation {
  return { ...spec, load: { ...spec.load, multiplier: (spec.load.multiplier ?? 1) * m } };
}

/**
 * Search the load limit of a design that passes at 1×. `evaluate` is the
 * evaluation to run (the chunked one by default, so the page stays usable);
 * `onProgress` gets the number of runs done.
 */
export async function findLoadLimit(
  spec: ChallengeSimulation,
  design: ChallengeGraph,
  onProgress?: (runs: number) => void,
  evaluate: (spec: ChallengeSimulation, design: ChallengeGraph) => Promise<EvaluationResult> = (s, d) => evaluateDesignAsync(s, d),
): Promise<LoadLimit> {
  let runs = 0;
  const run = async (m: number) => {
    const r = await evaluate(scaledLoad(spec, m), design);
    runs++;
    onProgress?.(runs);
    return r;
  };

  let holds = 1;
  let breaksAt: number | null = null;
  let failure: EvaluationResult | null = null;
  for (let m = 2; m <= MAX_MULTIPLIER; m *= 2) {
    const r = await run(m);
    if (r.passed) {
      holds = m;
    } else {
      breaksAt = m;
      failure = r;
      break;
    }
  }
  if (breaksAt === null || failure === null) return { holds, breaksAt: null, failedChecks: [], bottlenecks: [], runs };

  let fails: number = breaksAt;
  for (let i = 0; i < BISECT_STEPS; i++) {
    const mid: number = Math.round(((holds + fails) / 2) * 100) / 100;
    if (mid <= holds || mid >= fails) break;
    const r = await run(mid);
    if (r.passed) {
      holds = mid;
    } else {
      fails = mid;
      failure = r;
    }
  }
  return {
    holds,
    breaksAt: fails,
    failedChecks: failure.checks.filter((c) => !c.passed).map((c) => c.id),
    bottlenecks: failure.bottlenecks,
    runs,
  };
}
