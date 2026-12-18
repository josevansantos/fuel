// What an interview session keeps: the estimates typed, the two designs and,
// at the end, the result. The browser runs the evaluations (the engine is
// deterministic) and the API stores the summary.

import type { EvaluationResult } from '../evaluation/evaluate';
import type { EstimateGrade } from './estimate';

export type InterviewStatus = 'active' | 'finished' | 'abandoned';

export interface InterviewEstimates {
  /** The real peak the user estimated, in the challenge's unit; null when blank. */
  peak: number | null;
}

/** One evaluation of the interview, as kept with the session. */
export interface RunSummary {
  passed: boolean;
  metrics: {
    p95Ms: number;
    successRate: number;
    costPerHour: number;
    deliveryRate?: number;
    deliveryP95Ms?: number;
  };
  /** The checks that failed (p95, successRate, budget, rules…). */
  failed: string[];
}

export interface InterviewResult {
  /** The design stage's design against the challenge's scenario. */
  base: RunSummary;
  /** The deep dive's design against the follow-up scenario. */
  followUp: RunSummary;
  estimate: { given: number | null; answer: number; grade: EstimateGrade };
}

export function summarizeRun(r: EvaluationResult): RunSummary {
  const m = r.metrics;
  return {
    passed: r.passed,
    metrics: { p95Ms: m.p95Ms, successRate: m.successRate, costPerHour: m.costPerHour, deliveryRate: m.deliveryRate, deliveryP95Ms: m.deliveryP95Ms },
    failed: r.checks.filter((c) => !c.passed).map((c) => c.id),
  };
}
