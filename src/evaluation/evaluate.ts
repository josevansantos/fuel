// Evaluation: run a design through the challenge's scenario and compare the
// measured numbers with the targets. Pure and deterministic: the same design
// and challenge always give the same result (fixed seed, no wall clock).

import { requiredKindsOf, toChallengeDesign } from '../challenges/graph';
import { explainRun, type RunSecond, type StoryEvent, type Trigger } from './explain';
import type { ChallengeGraph, ChallengeSimulation } from '../challenges/types';
import { evaluateCompliance, findDualWrites, type ComplianceRuleId, type DesignRuleEdge, type DesignRuleNode } from '../simulator/engine/compliance';
import { SIM_DT_SECONDS, SIM_TRACE_SAMPLES } from '../simulator/engine/constants';
import { makeLoadProfile } from '../simulator/engine/scenarios';
import { Simulator } from '../simulator/engine/simulator';
import type { NodeKind, SystemMetrics } from '../simulator/engine/types';

export type CheckId = 'p95' | 'successRate' | 'budget' | 'delivery' | 'deliveryP95' | 'rules' | 'requiredKinds';

export interface CheckResult {
  id: CheckId;
  passed: boolean;
  /** Measured value (ms, fraction or USD/h); absent for structural checks. */
  value?: number;
  target?: number;
  /** Broken rules or missing kinds, for structural checks. */
  missing?: string[];
  /** Required kinds the design has but no request reaches after the warm-up. */
  idle?: string[];
}

export interface EvaluationPoint {
  time: number;
  p95: number;
  successRate: number;
  offeredLoad: number;
  costPerHour: number;
  /** Delivered share of the asynchronous messages tried this second; null when none were. */
  deliveryRate: number | null;
}

export interface EvaluationResult {
  passed: boolean;
  checks: CheckResult[];
  metrics: {
    p95Ms: number;
    successRate: number;
    costPerHour: number;
    offered: number;
    succeeded: number;
    /** Delivered share of asynchronous messages (1 when the design has none). */
    deliveryRate: number;
    /** p95 of the per-second delivery p95, over seconds with deliveries (0 when none). */
    deliveryP95Ms: number;
  };
  /** One point per simulated second, for the result chart. */
  series: EvaluationPoint[];
  /** Components that hit 100% utilization at some point after warm-up, by label. */
  bottlenecks: string[];
  /** The same components by id, to point them out on the canvas. */
  bottleneckIds: string[];
  /** "Por que aconteceu": what happened during the run, in time order. */
  story: StoryEvent[];
  /** What the scenario did on purpose (spike, scheduled failures), to mark on the charts. */
  triggers: Trigger[];
}

/** Nearest-rank percentile of a list of numbers (0 for an empty list). */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

function profileFor(sim: ChallengeSimulation) {
  const base = makeLoadProfile(sim.load.profile);
  const mult = sim.load.multiplier ?? 1;
  return mult === 1 ? base : { ...base, multiplierAt: (t: number) => base.multiplierAt(t) * mult };
}

/** Incremental evaluator so the UI can run it in chunks without freezing. */
export class Evaluation {
  private readonly sim: Simulator;
  private readonly spec: ChallengeSimulation;
  private readonly structural: CheckResult[];
  private tickCount = 0;
  private readonly frames: SystemMetrics[] = [];
  private readonly series: EvaluationPoint[] = [];
  private readonly bottlenecks = new Set<string>();
  private readonly bottleneckIds = new Set<string>();
  /**
   * Requests that reached each node after the warm-up, from the edge flow
   * (node metrics are rounded to 0.1 req/s, which hides a slow cron's calls).
   */
  private readonly arrivals = new Map<string, number>();
  private readonly edgeTargets: Map<string, string>;
  private readonly kinds: Map<string, NodeKind>;
  private readonly seconds: RunSecond[] = [];
  private readonly labels: Record<string, string>;
  private readonly triggers: Trigger[];

  constructor(spec: ChallengeSimulation, g: ChallengeGraph) {
    this.spec = spec;
    // Normalize first: the client and scenario always come from the challenge.
    const design = toChallengeDesign(spec, g);
    this.sim = new Simulator({
      nodes: design.nodes.map((n) => n.config),
      edges: design.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, ...(e.async ? { async: true } : {}) })),
      seed: spec.seed,
      dtSeconds: SIM_DT_SECONDS,
      traceSamples: SIM_TRACE_SAMPLES,
    });
    this.sim.setProfile(profileFor(spec));
    this.sim.setChaos(design.chaos);
    const ruleNodes = design.nodes.map((n) => ({ id: n.id, kind: n.config.kind, callMode: n.config.callMode }));
    this.kinds = new Map(ruleNodes.map((n) => [n.id, n.kind]));
    this.edgeTargets = new Map(design.edges.map((e) => [e.id, e.target]));
    this.labels = Object.fromEntries(design.nodes.map((n) => [n.id, n.config.label]));
    this.triggers = scenarioTriggers(spec, design.chaos.map((e) => e.id));
    // A scheduled job makes its own work, with or without incoming calls.
    for (const n of design.nodes) {
      if (n.config.cronEnabled && (n.config.cronRate ?? 0) > 0) this.arrivals.set(n.id, Infinity);
    }
    this.structural = ruleChecks(spec, ruleNodes, design.edges);
  }

  get done(): boolean {
    return this.tickCount >= this.totalTicks;
  }

  get totalTicks(): number {
    return Math.ceil(this.spec.durationSec / SIM_DT_SECONDS);
  }

  get progress(): number {
    return this.totalTicks === 0 ? 1 : this.tickCount / this.totalTicks;
  }

  /** Advance up to `n` ticks. */
  step(n: number): void {
    for (let i = 0; i < n && !this.done; i++) {
      const frame = this.sim.tick();
      this.tickCount++;
      const s = frame.system;
      this.series.push({
        time: frame.time,
        p95: s.p95,
        successRate: s.successRate,
        offeredLoad: s.offeredLoad,
        costPerHour: s.costPerHour,
        deliveryRate: s.deliveryAttempted > 0 ? Math.min(1, s.deliveryOk / s.deliveryAttempted) : null,
      });
      this.seconds.push({
        time: frame.time,
        p95: s.p95,
        successRate: s.successRate,
        nodes: Object.fromEntries(
          Object.entries(frame.nodeMetrics).map(([id, m]) => [
            id,
            { utilization: m.utilization, arrivalRate: m.arrivalRate, failedRate: m.failedRate, droppedRate: m.droppedRate, retriedRate: m.retriedRate },
          ]),
        ),
      });
      if (frame.time <= this.spec.warmupSec) continue;
      this.frames.push(s);
      for (const [edgeId, flow] of Object.entries(frame.edgeFlow)) {
        const target = this.edgeTargets.get(edgeId);
        if (target !== undefined) this.arrivals.set(target, (this.arrivals.get(target) ?? 0) + flow * SIM_DT_SECONDS);
      }
      for (const w of s.warnings) if (w.startsWith('BOTTLENECK:')) this.bottlenecks.add(w.slice('BOTTLENECK:'.length));
      // Same rule as the engine's BOTTLENECK warning, which names the label.
      for (const [id, m] of Object.entries(frame.nodeMetrics)) if (m.utilization >= 1) this.bottleneckIds.add(id);
    }
  }

  result(): EvaluationResult {
    const { targets } = this.spec;
    const offered = this.frames.reduce((sum, f) => sum + f.offeredLoad * SIM_DT_SECONDS, 0);
    const succeeded = this.frames.reduce((sum, f) => sum + f.totalThroughput * SIM_DT_SECONDS, 0);
    const successRate = offered > 0 ? Math.min(1, succeeded / offered) : 0;
    // Seconds where nothing completed carry no latency sample.
    const p95Ms = percentile(this.frames.filter((f) => f.totalThroughput > 0).map((f) => f.p95), 95);
    const costPerHour = this.frames.length > 0 ? this.frames.reduce((sum, f) => sum + f.costPerHour, 0) / this.frames.length : 0;
    const attempted = this.frames.reduce((sum, f) => sum + f.deliveryAttempted, 0);
    const delivered = this.frames.reduce((sum, f) => sum + f.deliveryOk, 0);
    const deliveryRate = attempted > 0 ? Math.min(1, delivered / attempted) : 1;
    const deliveryP95Ms = percentile(this.frames.filter((f) => f.deliveryAttempted > 0).map((f) => f.deliveryP95), 95);

    const checks: CheckResult[] = [
      { id: 'p95', passed: succeeded > 0 && p95Ms <= targets.p95Ms, value: p95Ms, target: targets.p95Ms },
      { id: 'successRate', passed: successRate >= targets.minSuccessRate, value: successRate, target: targets.minSuccessRate },
    ];
    if (targets.budgetPerHour !== undefined) {
      checks.push({ id: 'budget', passed: costPerHour <= targets.budgetPerHour, value: costPerHour, target: targets.budgetPerHour });
    }
    if (targets.minDeliveryRate !== undefined) {
      checks.push({ id: 'delivery', passed: deliveryRate >= targets.minDeliveryRate, value: deliveryRate, target: targets.minDeliveryRate });
    }
    if (targets.deliveryP95Ms !== undefined) {
      checks.push({ id: 'deliveryP95', passed: deliveryP95Ms <= targets.deliveryP95Ms, value: deliveryP95Ms, target: targets.deliveryP95Ms });
    }
    checks.push(...this.structural);
    const required = requiredKindsCheck(this.spec, this.kinds, this.arrivals);
    if (required) checks.push(required);

    return {
      passed: checks.every((c) => c.passed),
      checks,
      metrics: { p95Ms, successRate, costPerHour, offered, succeeded, deliveryRate, deliveryP95Ms },
      series: this.series,
      bottlenecks: [...this.bottlenecks].sort(),
      bottleneckIds: [...this.bottleneckIds].sort(),
      triggers: this.triggers,
      story: explainRun({ seconds: this.seconds, labels: this.labels, targets, warmupSec: this.spec.warmupSec, triggers: this.triggers }),
    };
  }
}

/**
 * What the scenario does on purpose: the spike and the steps of the load
 * profile, and each scheduled failure that hits a component of this design
 * (`chaosIds` are the resolved events, `chaos-<spec index>-<target>`).
 */
function scenarioTriggers(spec: ChallengeSimulation, chaosIds: string[]): Trigger[] {
  const triggers: Trigger[] = [];
  const mult = spec.load.multiplier ?? 1;
  const times = (x: number) => `${Number((x * mult).toFixed(2)).toString().replace('.', ',')}×`;
  if (spec.load.profile === 'spike') triggers.push({ time: 20, until: 30, text: `A carga sobe para ${times(4)} a base até 30 s.` });
  if (spec.load.profile === 'step') {
    for (let t = 30, k = 2; t < spec.durationSec; t += 30, k++) triggers.push({ time: t, text: `A carga sobe para ${times(k)} a base.` });
  }
  spec.chaos.forEach((c, i) => {
    if (!chaosIds.some((id) => id.startsWith(`chaos-${i}-`))) return;
    triggers.push({ time: c.startSec, until: c.startSec + c.durationSec, text: c.description });
  });
  return triggers;
}

function ruleChecks(
  spec: ChallengeSimulation,
  nodes: (DesignRuleNode & { kind: NodeKind })[],
  edges: DesignRuleEdge[],
): CheckResult[] {
  if (!spec.rules || spec.rules.length === 0) return [];
  const violations: ComplianceRuleId[] = [...evaluateCompliance(nodes, edges).violations];
  if (findDualWrites(nodes, edges).length > 0) violations.push('no_dual_write');
  const broken = violations.filter((v): v is ComplianceRuleId => spec.rules!.includes(v));
  return [{ id: 'rules', passed: broken.length === 0, missing: broken }];
}

/**
 * Fewer requests than this over the whole measured window means no request
 * reaches the component: below the slowest cron (one run every 100 s).
 */
export const IDLE_REQUESTS = 0.01;

/**
 * Each required kind (the challenge's and, in a "Conserte" challenge, the
 * starter's: `requiredKindsOf`) must be in the design and do work: a component dropped
 * on the canvas without a connection, or wired where no request reaches it,
 * does not count. `missing` lists the absent kinds, `idle` the ones present
 * but reached by no request after the warm-up.
 */
function requiredKindsCheck(spec: ChallengeSimulation, kinds: Map<string, NodeKind>, arrivals: Map<string, number>): CheckResult | null {
  const required = requiredKindsOf(spec);
  if (required.length === 0) return null;
  const present = new Set(kinds.values());
  const working = new Set([...kinds].filter(([id]) => (arrivals.get(id) ?? 0) >= IDLE_REQUESTS).map(([, kind]) => kind));
  const missing = required.filter((k) => !present.has(k));
  const idle = required.filter((k) => present.has(k) && !working.has(k));
  return { id: 'requiredKinds', passed: missing.length === 0 && idle.length === 0, missing, idle };
}

/** Run the whole evaluation at once (tests, server-side checks). */
export function evaluateDesign(spec: ChallengeSimulation, g: ChallengeGraph): EvaluationResult {
  const run = new Evaluation(spec, g);
  run.step(run.totalTicks);
  return run.result();
}

/** Run in chunks, yielding to the browser between them. */
export async function evaluateDesignAsync(
  spec: ChallengeSimulation,
  g: ChallengeGraph,
  onProgress?: (fraction: number) => void,
  chunk = 10,
): Promise<EvaluationResult> {
  const run = new Evaluation(spec, g);
  while (!run.done) {
    run.step(chunk);
    onProgress?.(run.progress);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return run.result();
}
