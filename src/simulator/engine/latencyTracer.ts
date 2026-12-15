// Sampled request tracing for tail-latency percentiles.
//
// The fluid solver gives us mean per-node response times and routing
// probabilities. To recover realistic p95/p99 we Monte-Carlo a batch of
// synthetic requests through the resolved graph, sampling each hop's service
// time from its configured distribution plus an exponential queue-wait whose
// mean equals the queue's Wq. End-to-end and per-node samples are reduced to
// percentiles.

import type { NodeRuntime, RouteBranch } from './fluidSolver.js';
import { isBroker, servesHits } from './types.js';
import { isStoreKind, kthFastest, storeProfile, type StoreProfile } from './distributedStore.js';
import { Rng } from './rng.js';

export interface Percentiles {
  p50: number;
  p95: number;
  p99: number;
}

export interface TraceResult {
  perNode: Map<string, Percentiles>;
  system: Percentiles;
  /** From a broker's admission to the end of its consumers' work (ms). */
  delivery: Percentiles;
}

const MAX_HOPS = 64;

export function traceLatency(
  runtime: Map<string, NodeRuntime>,
  rng: Rng,
  samples: number,
): TraceResult {
  const nodes = [...runtime.values()];
  // The safety limit must still permit a valid long acyclic architecture. A
  // fan-out request visits several subtrees, so it gets a larger budget.
  const hasFanOut = nodes.some((rt) => rt.fanOut);
  const maxHops = Math.max(MAX_HOPS, runtime.size * 2) * (hasFanOut ? 4 : 1);

  // Include scheduled workers as sources, and keep failed client attempts in
  // the latency population (a timeout must not disappear from the percentiles).
  const sources = nodes.map((rt) => ({
    rt,
    rate: rt.cfg.kind === 'client' ? rt.arrival : rt.cfg.cronEnabled ? Math.max(0, rt.cfg.cronRate ?? 0) : 0,
  })).filter((source) => source.rate > 0);
  const perNodeSamples = new Map<string, number[]>();
  const e2eSamples: number[] = [];

  const sourceTotal = sources.reduce((sum, source) => sum + source.rate, 0);

  // writeFraction: the caller's share of writes, when it differs from the
  // store's overall mix (per-edge writeFraction, replication inflow).
  const visit = (rt: NodeRuntime, budget: { hops: number }, delivery = false, writeFraction?: number): { latency: number; failed: boolean } => {
    if (budget.hops++ >= maxHops) return { latency: 0, failed: true };
    // Rejections do not spend a full service/queue time at the rejected node.
    const brokerAck = isBroker(rt.cfg.kind) && !delivery;
    const rejected = !delivery && rt.arrival > 0 && rng.next() < Math.min(1, rt.dropped / rt.arrival);
    const rawLatency = rejected ? 0 : hopLatency(rt, rng, brokerAck, writeFraction);
    // A broker's ACK timeout cannot expire messages waiting for delivery.
    const deadline = !delivery && rt.cfg.timeoutMs > 0 && Number.isFinite(rt.cfg.timeoutMs) ? rt.cfg.timeoutMs : Infinity;
    const localLatency = Math.min(rawLatency, deadline);
    if (!brokerAck) recordSample(perNodeSamples, rt.cfg.id, localLatency);
    if (rejected || rawLatency > deadline || (!delivery && rng.next() < localFailProb(rt, writeFraction))) {
      return { latency: localLatency, failed: true };
    }
    if (brokerAck) return { latency: localLatency, failed: false };
    if (rt.branches.length === 0) {
      return { latency: localLatency, failed: rt.cfg.kind === 'client' ||
        (servesHits(rt.cfg.kind) && rng.next() >= rt.terminateProb) };
    }
    if (rng.next() < rt.terminateProb) return { latency: localLatency, failed: false };

    if (rt.fanOut) return fanOut(rt, localLatency, budget);

    let latency = localLatency;
    const retries = Math.max(0, Math.floor(rt.cfg.retry?.maxRetries ?? 0));
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        const backoff = Math.max(0, rt.cfg.retry?.backoffBaseMs ?? 0) * 2 ** (attempt - 1);
        latency += rt.cfg.retry?.jitter ? rng.range(0, backoff) : backoff;
      }
      const branch = pickBranch(rt, rng);
      const child = branch ? runtime.get(branch.target) : undefined;
      if (!child) return { latency, failed: true };
      const result = visit(child, budget, false, branch?.writeFraction);
      latency += result.latency;
      if (!result.failed) return { latency, failed: false };
      if (budget.hops >= maxHops) break;
    }
    return { latency, failed: true };
  };

  // One call to a downstream, retried on its own with the caller's policy.
  const call = (caller: NodeRuntime, child: NodeRuntime, budget: { hops: number }, writeFraction?: number): { latency: number; failed: boolean } => {
    const retries = caller.fanOut === 'broadcast' ? 0 : Math.max(0, Math.floor(caller.cfg.retry?.maxRetries ?? 0));
    let latency = 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        const backoff = Math.max(0, caller.cfg.retry?.backoffBaseMs ?? 0) * 2 ** (attempt - 1);
        latency += caller.cfg.retry?.jitter ? rng.range(0, backoff) : backoff;
      }
      const result = visit(child, budget, false, writeFraction);
      latency += result.latency;
      if (!result.failed) return { latency, failed: false };
      if (budget.hops >= maxHops) break;
    }
    return { latency, failed: true };
  };

  // Every downstream is called: one after another (latencies add up and the
  // first failure stops the chain) or all at once (the slowest one decides).
  const fanOut = (rt: NodeRuntime, localLatency: number, budget: { hops: number }): { latency: number; failed: boolean } => {
    let sum = 0;
    let slowest = 0;
    let failed = false;
    for (const branch of rt.branches) {
      const child = runtime.get(branch.target);
      const result = child ? call(rt, child, budget, branch.writeFraction) : { latency: 0, failed: true };
      if (rt.fanOut === 'sequential') {
        sum += result.latency;
        if (result.failed) return { latency: localLatency + sum, failed: true };
      } else {
        slowest = Math.max(slowest, result.latency);
        failed ||= result.failed;
      }
    }
    return rt.fanOut === 'sequential'
      ? { latency: localLatency + sum, failed: false }
      : { latency: localLatency + slowest, failed };
  };

  for (let i = 0; sourceTotal > 0 && i < samples; i++) {
    let draw = rng.next() * sourceTotal;
    let source = sources[sources.length - 1].rt;
    for (const candidate of sources) {
      draw -= candidate.rate;
      if (draw <= 0) { source = candidate.rt; break; }
    }
    e2eSamples.push(visit(source, { hops: 0 }).latency);
  }

  // Consumers execute asynchronously after the producer's acknowledgement.
  // Trace their local/worker latency separately, without extending HTTP time.
  const queues = nodes.filter((rt) => isBroker(rt.cfg.kind) && rt.processed > 0);
  const deliveries = queues.reduce((sum, rt) => sum + rt.processed, 0);
  const deliverySamples: number[] = [];
  for (const queue of queues) {
    const count = Math.ceil(samples * queue.processed / deliveries);
    for (let i = 0; i < count; i++) deliverySamples.push(visit(queue, { hops: 0 }, true).latency);
  }

  const perNode = new Map<string, Percentiles>();
  runtime.forEach((_, id) => {
    perNode.set(id, percentiles(perNodeSamples.get(id) ?? []));
  });

  return { perNode, system: percentiles(e2eSamples), delivery: percentiles(deliverySamples) };
}

/** Probability a request fails inside this node (not counting downstream). */
function localFailProb(rt: NodeRuntime, writeFraction?: number): number {
  return isStoreKind(rt.cfg.kind) ? storeProfile(withWrites(rt.cfg, writeFraction)).failProb : rt.cfg.failureRate;
}

function withWrites(cfg: NodeRuntime['cfg'], writeFraction?: number): NodeRuntime['cfg'] {
  return writeFraction === undefined ? cfg : { ...cfg, writeFraction };
}

/** A store operation waits for the k-th fastest of n replica (or shard) responses. */
function storeServiceSample(cfg: NodeRuntime['cfg'], profile: StoreProfile, rng: Rng): number {
  const op = rng.next() < profile.writeFraction ? profile.write : profile.read;
  const samples: number[] = [];
  for (let i = 0; i < op.n; i++) samples.push(sampleService(op.serviceMs, cfg.latencyDistribution, cfg.latencyCv, rng));
  return kthFastest(samples, op.k);
}

function hopLatency(rt: NodeRuntime, rng: Rng, brokerAck = false, writeFraction?: number): number {
  const cfg = withWrites(rt.cfg, writeFraction);
  const service = isStoreKind(cfg.kind)
    ? storeServiceSample(cfg, storeProfile(cfg), rng)
    : sampleService(cfg.serviceTimeMs, cfg.latencyDistribution, cfg.latencyCv, rng);
  // Queue wait is approximately exponential with mean Wq.
  const wait = !brokerAck && rt.queue.waitMs > 0 ? rng.exponential(rt.queue.waitMs) : 0;
  let total = service + wait;
  // Only synchronous WRITES wait for replica acknowledgement; reads and
  // eventual writes must not all inherit the configured replication delay.
  if (cfg.kind === 'replicatedDb' && (cfg.replicaCount ?? 1) > 1 && cfg.consistency !== 'eventual'
    && rng.next() < Math.min(1, Math.max(0, cfg.writeFraction ?? 0.2))) {
    total += cfg.replicationLagMs ?? 0;
  }
  return total;
}

function sampleService(
  meanMs: number,
  dist: string,
  cv: number,
  rng: Rng,
): number {
  if (meanMs <= 0) return 0;
  switch (dist) {
    case 'deterministic':
      return meanMs;
    case 'exponential':
      return rng.exponential(meanMs);
    case 'lognormal':
    default:
      return rng.lognormal(meanMs, cv);
  }
}

function pickBranch(rt: NodeRuntime, rng: Rng): RouteBranch | undefined {
  const total = rt.branches.reduce((s, b) => s + b.prob, 0);
  if (total <= 0) return undefined;
  let r = rng.next() * total;
  for (const b of rt.branches) {
    r -= b.prob;
    if (r <= 0) return b;
  }
  return rt.branches[rt.branches.length - 1];
}

function recordSample(map: Map<string, number[]>, id: string, value: number): void {
  const arr = map.get(id);
  if (arr) arr.push(value);
  else map.set(id, [value]);
}

export function percentiles(samples: number[]): Percentiles {
  if (samples.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    p99: quantile(sorted, 0.99),
  };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(q * sorted.length));
  return sorted[idx];
}
