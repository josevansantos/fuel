// Fluid / rate-based steady-state solver.
//
// Computes per-node arrival rates, throughput, utilization, failures and the
// routing probabilities the latency tracer needs. Cycles (retry loops, queue
// feedback, replication) are handled by Gauss-Seidel relaxation: we iterate the
// whole graph until edge flows converge, reading the previous iteration's
// failure estimates for retry amplification.

import {
  brokerDrainRate,
  EdgeSpec,
  type FanOutMode,
  isAsyncEdge,
  isBroker,
  isCdcSource,
  isReplicationEdge,
  usesWriteFraction,
  NodeConfig,
  nodeCapacity,
  requestedFanOut,
  serverServiceRate,
  servesHits,
} from './types.js';
import { isOnCycle, Topology } from './topology.js';
import { storeCapacity, storeProfile } from './distributedStore.js';
import { boundedQueueMetrics, mmcMetrics, QueueMetrics } from './queueing.js';
import {
  afterRetryFailProb,
  combineFailureProbs,
  expectedAttempts,
  responseTimeoutFailureProb,
} from './failureModel.js';

/** Mutable cross-tick state owned by the simulator and threaded through solves. */
export interface EngineState {
  /** messageQueue id -> current backlog length. */
  queueLengths: Map<string, number>;
  /** circuitBreaker id -> fraction of traffic to shed this tick [0..1]. */
  breakerShed: Map<string, number>;
  /** Half-open breaker id -> maximum probe requests in this tick. */
  breakerProbeLimit?: Map<string, number>;
  /** Chaos-unavailable nodes reject work without consuming durable backlog. */
  unavailableNodes?: Set<string>;
  /** autoScaler id -> current replica count override. */
  replicaOverride: Map<string, number>;
  /**
   * node id -> failure probability the previous tick converged to. The next
   * tick starts from it, so a healthy system stays on its healthy equilibrium
   * and a retry storm needs a real overload to start (and to end).
   */
  lastEffFail?: Map<string, number>;
  /** node id -> converged failure probability of the last ticks, oldest first. */
  failHistory?: Map<string, number[]>;
  dtSeconds: number;
}

export type { FanOutMode };

export interface RouteBranch {
  edgeId: string;
  target: string;
  prob: number;
  /** Share of writes this caller sends to a store target (for the latency trace). */
  writeFraction?: number;
}

export interface NodeRuntime {
  cfg: NodeConfig;
  /** Effective replicas this tick (autoscaler may override). */
  replicas: number;
  servers: number;
  /** Offered load reaching the node (req/s), retries included. */
  arrival: number;
  /** Requests admitted into service after shedding/throttling (req/s). */
  processed: number;
  /** Requests that completed successfully here (req/s). */
  throughput: number;
  failed: number;
  dropped: number;
  retried: number;
  utilization: number;
  queue: QueueMetrics;
  /** Per-request probability a caller's request fails at this node or below. */
  effFailProb: number;
  /** Fraction of processed traffic that terminates here (cache hit / sink). */
  terminateProb: number;
  branches: RouteBranch[];
  /** Set when every branch receives the full forwarded flow. */
  fanOut?: FanOutMode;
  cacheHits?: number;
  cacheMisses?: number;
  shardLoads?: number[];
}

export interface SolveResult {
  runtime: Map<string, NodeRuntime>;
  edgeFlow: Map<string, number>;
  /** Fire-and-forget and CDC edges, out of every caller's success rate. */
  asyncEdges: Set<string>;
  iterations: number;
  converged: boolean;
}

const MAX_ITERS = 80;
/** Longest health-check delay a load balancer can have, in ticks. */
const MAX_DETECTION_TICKS = 60;
const EPSILON = 0.25; // req/s convergence tolerance

export function solveFlow(
  nodes: NodeConfig[],
  edges: EdgeSpec[],
  topo: Topology,
  state: EngineState,
): SolveResult {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edgeFlow = new Map<string, number>();
  edges.forEach((e) => edgeFlow.set(e.id, 0));

  // effFailProb from the previous iteration, used for retry amplification.
  const effFail = new Map<string, number>();
  // Nodes on a cycle start conservatively: a closed, lossless cycle never
  // answers a request, and solving it from zero would assign it 100% success
  // forever. The greatest failure fixed point discounts only paths that reach
  // a real sink. Elsewhere the tick starts from where the previous one
  // converged, and the first tick from a healthy system (0). Starting every
  // tick at 1 pushed any design whose retries could overload a node,
  // (1 + retries) × load above capacity, into the retry-storm equilibrium
  // even when it was healthy. Starting from the previous tick keeps the
  // hysteresis real systems have: a storm needs an overload to start, and
  // once it starts it lasts until the load drops (a metastable failure).
  nodes.forEach((n) => {
    const cyclic = topo.cyclicSccs.has(topo.sccOf.get(n.id) ?? -1);
    const previous = state.lastEffFail?.get(n.id);
    effFail.set(n.id, cyclic ? 1 : previous ?? 0);
  });
  // Relaxation iterations solve ONE tick. Never advance a stateful queue while
  // finding the fixed point, otherwise node ordering/iteration count changes time.
  const tickState = { ...state, queueLengths: new Map(state.queueLengths) };
  const fanOutOf = resolveFanOut(nodes, topo);
  const asyncEdges = new Set(edges
    .filter((e) => isAsyncEdge(e, nodeById.get(e.source)?.kind, nodeById.get(e.target)?.kind))
    .map((e) => e.id));

  // Per-edge write share into stores: the edge's own, 1 for replication,
  // otherwise the store's configured mix.
  const edgeById = new Map(edges.map((e) => [e.id, e]));
  const replication = new Set(edges
    .filter((e) => isReplicationEdge(nodeById.get(e.source)?.kind, nodeById.get(e.target)?.kind))
    .map((e) => e.id));
  const edgeWrites = (e: EdgeSpec): number => {
    if (replication.has(e.id)) return 1;
    const target = nodeById.get(e.target);
    return clamp01(e.writeFraction ?? target?.writeFraction ?? 0.2);
  };
  const mixesWrites = (id: string) => (topo.incoming.get(id) ?? []).some((e) => replication.has(e.id) || e.writeFraction !== undefined);

  let iterations = 0;
  let converged = false;
  let runtime = new Map<string, NodeRuntime>();

  for (let iter = 0; iter < Math.max(MAX_ITERS, nodes.length * 2 + 1); iter++) {
    iterations = iter + 1;
    const nextEffFail = new Map<string, number>();
    let maxDelta = 0;
    let maxFailureDelta = 0;
    runtime = new Map<string, NodeRuntime>();

    for (const node of nodes) {
      const incoming = topo.incoming.get(node.id) ?? [];
      // Cron-enabled nodes self-generate load on a schedule, so they act as a
      // source: their arrival is the incoming edge flow plus their own cron rate.
      const cronRate = node.cronEnabled ? Math.max(0, node.cronRate ?? 0) : 0;
      const arrival =
        node.kind === 'client'
          ? Math.max(0, node.baseRate ?? 0)
          : incoming.reduce((sum, e) => sum + (edgeFlow.get(e.id) ?? 0), 0) + cronRate;

      // Async edges (fire-and-forget, CDC) are not calls the node waits on:
      // they stay out of its routing, retries and failure probability.
      const allOutgoing = topo.outgoing.get(node.id) ?? [];
      const outgoing = allOutgoing.filter((e) => !asyncEdges.has(e.id));
      // A store's operation mix follows its callers (and the writes it
      // receives by replication); ownWrites are the writes it commits for its
      // own callers, the only ones its replication edges carry onward.
      let effective = node;
      let ownWrites = clamp01(node.writeFraction ?? 0.2);
      if (usesWriteFraction(node.kind) && mixesWrites(node.id)) {
        let total = 0;
        let writes = 0;
        let own = 0;
        for (const e of incoming) {
          const flow = edgeFlow.get(e.id) ?? 0;
          total += flow;
          writes += flow * edgeWrites(e);
          if (!replication.has(e.id)) own += flow * edgeWrites(e);
        }
        if (total > 0) {
          effective = { ...node, writeFraction: writes / total };
          ownWrites = own / total;
        }
      }
      const rt = processNode(effective, arrival, outgoing, tickState, effFail, nodeById, fanOutOf.get(node.id));
      for (const b of rt.branches) {
        const target = nodeById.get(b.target);
        const e = edgeById.get(b.edgeId);
        if (target && e && usesWriteFraction(target.kind) && mixesWrites(target.id)) b.writeFraction = edgeWrites(e);
      }
      runtime.set(node.id, rt);
      nextEffFail.set(node.id, rt.effFailProb);
      maxFailureDelta = Math.max(maxFailureDelta, Math.abs(rt.effFailProb - (effFail.get(node.id) ?? 0)));

      // Each completed request emits one message on every async edge; a
      // database's CDC and replication edges only carry its committed writes.
      for (const e of allOutgoing) {
        if (!asyncEdges.has(e.id)) continue;
        const flow = rt.throughput * (isCdcSource(node.kind) ? ownWrites : 1);
        maxDelta = Math.max(maxDelta, Math.abs(flow - (edgeFlow.get(e.id) ?? 0)));
        edgeFlow.set(e.id, flow);
      }

      // Push forwarded flow onto outgoing edges with retry amplification.
      const forwarded = rt.throughput * (1 - rt.terminateProb);
      if (rt.fanOut) {
        rt.retried = 0;
        for (const { branch, flow, retried } of fanOutFlows(rt, forwarded, effFail)) {
          rt.retried += retried;
          const prev = edgeFlow.get(branch.edgeId) ?? 0;
          maxDelta = Math.max(maxDelta, Math.abs(flow - prev));
          edgeFlow.set(branch.edgeId, flow);
        }
        continue;
      }
      const downstreamFail = weightedDownstreamFail(rt.branches, effFail);
      const attempts = expectedAttempts(downstreamFail, node.retry);
      const amplified = forwarded * attempts;

      rt.retried = amplified - forwarded;

      for (const b of rt.branches) {
        const flow = amplified * b.prob;
        const prev = edgeFlow.get(b.edgeId) ?? 0;
        maxDelta = Math.max(maxDelta, Math.abs(flow - prev));
        edgeFlow.set(b.edgeId, flow);
      }
    }

    nextEffFail.forEach((v, k) => effFail.set(k, v));

    if (maxDelta < EPSILON && maxFailureDelta < 1e-7) {
      converged = true;
      break;
    }
  }

  runtime.forEach((rt, id) => {
    if (isBroker(rt.cfg.kind)) state.queueLengths.set(id, rt.queue.queueLength);
    state.lastEffFail?.set(id, rt.effFailProb);
    if (state.failHistory) {
      const past = state.failHistory.get(id) ?? [];
      past.push(rt.effFailProb);
      if (past.length > MAX_DETECTION_TICKS) past.shift();
      state.failHistory.set(id, past);
    }
  });

  return { runtime, edgeFlow, asyncEdges, iterations, converged };
}

/**
 * Messages per second that asynchronous work tried to deliver and how many
 * arrived. A broker's admission losses and every consumer group's failures
 * count (a stream delivers to each group), as do fire-and-forget calls to a
 * failing service. The producers' success rate sees none of this.
 */
export function deliveryFlows(result: SolveResult, edges: EdgeSpec[]): { attempted: number; ok: number } {
  let attempted = 0;
  let ok = 0;
  const fail = (id: string) => result.runtime.get(id)?.effFailProb ?? 1;
  result.runtime.forEach((rt) => {
    if (!isBroker(rt.cfg.kind)) return;
    const drained = rt.processed;
    const lost = rt.dropped + rt.failed;
    if (rt.branches.length === 0) {
      attempted += drained + lost;
      ok += drained;
    } else if (rt.fanOut === 'broadcast') {
      for (const b of rt.branches) {
        attempted += drained + lost;
        ok += drained * (1 - fail(b.target));
      }
    } else {
      attempted += drained + lost;
      const total = rt.branches.reduce((s, b) => s + b.prob, 0) || 1;
      for (const b of rt.branches) ok += drained * (b.prob / total) * (1 - fail(b.target));
    }
  });
  const kindOf = (id: string) => result.runtime.get(id)?.cfg.kind;
  for (const e of edges) {
    if (!result.asyncEdges.has(e.id)) continue;
    const target = kindOf(e.target);
    if (!target || isBroker(target)) continue; // the broker's own count covers it
    const flow = result.edgeFlow.get(e.id) ?? 0;
    attempted += flow;
    ok += flow * (1 - fail(e.target));
  }
  return { attempted, ok };
}

/**
 * Which nodes actually fan out this tick. A node on a cycle cannot: calling
 * every downstream on each lap would grow the flow without bound, so it keeps
 * splitting (validateTopology reports FANOUT_IN_CYCLE).
 */
export function resolveFanOut(nodes: NodeConfig[], topo: Topology): Map<string, FanOutMode> {
  const modes = new Map<string, FanOutMode>();
  for (const node of nodes) {
    const mode = requestedFanOut(node);
    if (mode && !isOnCycle(topo, node.id)) modes.set(node.id, mode);
  }
  return modes;
}

/** Every outgoing edge receives the full flow. */
function allBranches(outgoing: EdgeSpec[]): RouteBranch[] {
  return outgoing.map((e) => ({ edgeId: e.id, target: e.target, prob: 1 }));
}

/**
 * Flow on each edge of a fan-out node. Each call is retried on its own. In
 * sequential mode a call only happens if every earlier call succeeded.
 */
function fanOutFlows(
  rt: NodeRuntime,
  forwarded: number,
  effFail: Map<string, number>,
): { branch: RouteBranch; flow: number; retried: number }[] {
  const retry = rt.fanOut === 'broadcast' ? undefined : rt.cfg.retry;
  let reached = forwarded;
  return rt.branches.map((branch) => {
    const fail = effFail.get(branch.target) ?? 0;
    const attempts = expectedAttempts(fail, retry);
    const flow = reached * attempts;
    const result = { branch, flow, retried: flow - reached };
    if (rt.fanOut === 'sequential') reached *= 1 - afterRetryFailProb(fail, retry);
    return result;
  });
}

/** A fan-out request fails if any of its calls fails after retries. */
function fanOutFailProb(branches: RouteBranch[], effFail: Map<string, number>, retry: NodeConfig['retry']): number {
  let ok = 1;
  for (const b of branches) ok *= 1 - afterRetryFailProb(effFail.get(b.target) ?? 0, retry);
  return 1 - ok;
}

function weightedDownstreamFail(branches: RouteBranch[], effFail: Map<string, number>): number {
  if (branches.length === 0) return 0;
  let acc = 0;
  let total = 0;
  for (const b of branches) {
    acc += b.prob * (effFail.get(b.target) ?? 0);
    total += b.prob;
  }
  return total > 0 ? acc / total : 0;
}

function processNode(
  node: NodeConfig,
  arrival: number,
  outgoing: EdgeSpec[],
  state: EngineState,
  effFail: Map<string, number>,
  nodeById: Map<string, NodeConfig>,
  fanOut?: FanOutMode,
): NodeRuntime {
  const replicas = state.replicaOverride.get(node.id) ?? node.replicas;
  const mu = serverServiceRate(node);
  const servers = Math.max(1, Math.round(node.concurrency * replicas));

  // Default branch routing: split across outgoing edges (even unless weighted).
  const evenBranches = (): RouteBranch[] => splitBranches(node, outgoing);

  const base: NodeRuntime = {
    cfg: node,
    replicas,
    servers,
    arrival,
    processed: arrival,
    throughput: arrival,
    failed: 0,
    dropped: 0,
    retried: 0,
    utilization: 0,
    queue: mmcMetrics(arrival, mu, servers),
    effFailProb: 0,
    terminateProb: outgoing.length === 0 ? 1 : 0,
    branches: evenBranches(),
  };

  if (state.unavailableNodes?.has(node.id)) {
    const backlog = isBroker(node.kind) ? state.queueLengths.get(node.id) ?? 0 : 0;
    return { ...base, processed: 0, throughput: 0, dropped: arrival, effFailProb: 1,
      queue: { rho: 0, waitMs: backlog > 0 ? 60000 : 0, responseMs: backlog > 0 ? 60000 : 0,
        queueLength: backlog, inSystem: backlog, saturated: backlog > 0 } };
  }

  // Closures capture the effective replica count so capacity helpers report it.
  const capNode = (arr: number, m: number, srv: number, out: EdgeSpec[], ef: Map<string, number>, extra: Partial<NodeRuntime>) =>
    capacityNode(node, arr, m, srv, out, ef, extra, replicas);
  const capNodeWithCap = (arr: number, cap: number, srv: number, m: number, out: EdgeSpec[], ef: Map<string, number>, extra: Partial<NodeRuntime>) =>
    capacityNodeWithCap(node, arr, cap, srv, m, out, ef, extra, replicas);

  switch (node.kind) {
    case 'client': {
      // Clients generate load; they do not queue. Their own failure rate models
      // client-side errors. They always forward downstream.
      const fail = arrival * node.failureRate;
      base.processed = arrival;
      base.failed = fail;
      base.throughput = arrival - fail;
      base.terminateProb = 0;
      base.utilization = 0;
      base.queue = mmcMetrics(0, mu, servers);
      base.effFailProb = combineFailureProbs(node.failureRate,
        outgoing.length === 0 ? 1 : afterRetryFailProb(weightedDownstreamFail(base.branches, effFail), node.retry));
      return base;
    }

    case 'cache':
    case 'cdn': {
      const hit = clamp01(node.hitRate ?? 0.8);
      return capNode(arrival, mu, servers, outgoing, effFail, {
        terminateProb: hit,
        cacheHits: 0, // filled below
        cacheMisses: 0,
      });
    }

    case 'apiGateway': {
      return throttled(arrival, node.rateLimit ?? Infinity, (admitted) => capNode(admitted, mu, servers, outgoing, effFail, {}));
    }

    case 'llm': {
      // The provider's token quota rejects excess requests (HTTP 429). A
      // response that asks for a tool goes to the outgoing edges (the tools,
      // whose results usually loop back here); the rest is the final answer.
      const toolShare = outgoing.length > 0 ? clamp01(node.toolCallProbability ?? 0) : 0;
      return throttled(arrival, node.rateLimit ?? Infinity, (admitted) =>
        capNode(admitted, mu, servers, outgoing, effFail, { terminateProb: 1 - toolShare }));
    }

    case 'embeddingModel': {
      return throttled(arrival, node.rateLimit ?? Infinity, (admitted) => capNode(admitted, mu, servers, outgoing, effFail, {}));
    }

    case 'messageQueue':
    case 'eventStream': {
      return queueNode(node, arrival, outgoing, state, fanOut);
    }

    case 'circuitBreaker': {
      const shed = clamp01(state.breakerShed.get(node.id) ?? 0);
      const probes = state.breakerProbeLimit?.get(node.id);
      const admitted = probes === undefined ? arrival * (1 - shed) : Math.min(arrival, Math.max(0, probes) / state.dtSeconds);
      const rejected = arrival - admitted;
      const rt = capNode(admitted, mu, servers, outgoing, effFail, {});
      rt.arrival = arrival;
      rt.dropped += rejected;
      rt.effFailProb = combineFailureProbs(rt.effFailProb, arrival > 0 ? rejected / arrival : 0);
      return rt;
    }

    case 'shardRouter': {
      const shards = Math.max(1, node.shardCount ?? 1);
      const skew = clamp01(node.skew ?? 0);
      // Hot-shard skew: the hottest shard receives a disproportionate share,
      // so effective capacity is throttled by the busiest shard.
      const hotShare = 1 / shards + skew * (1 - 1 / shards);
      const effectiveCapacity = mu * servers * (1 / Math.max(hotShare * shards, 1e-9));
      // The first downstream destination is the hot partition. Keep displayed
      // shard imbalance and actual downstream traffic consistent.
      const destinationHotShare = outgoing.length > 0 ? 1 / outgoing.length + skew * (1 - 1 / outgoing.length) : 0;
      const branches = outgoing.map((e, i) => ({ edgeId: e.id, target: e.target,
        prob: i === 0 ? destinationHotShare : (1 - destinationHotShare) / Math.max(1, outgoing.length - 1) }));
      const rt = capNodeWithCap(arrival, effectiveCapacity, servers, mu, outgoing, effFail, { branches });
      const loads: number[] = [];
      for (let i = 0; i < shards; i++) {
        const share = i === 0 ? hotShare : (1 - hotShare) / Math.max(shards - 1, 1);
        loads.push(rt.processed * share);
      }
      rt.shardLoads = loads;
      return rt;
    }

    case 'nosqlDb':
    case 'searchIndex': {
      // Cluster capacity depends on how much replica work each operation costs;
      // failures come from losing the quorum, not from one node's error rate.
      const capacity = storeCapacity(node, replicas);
      return capacityNodeWithCap(node, arrival, capacity, servers, mu, outgoing, effFail, {}, replicas,
        storeProfile(node).failProb);
    }

    case 'replicatedDb': {
      // For a replicated DB the replica set size is a single knob (replicaCount):
      // one primary plus read replicas. Each node has `concurrency` workers.
      const replicaCount = Math.max(1, node.replicaCount ?? 1);
      const perNode = Math.max(1, node.concurrency);
      // Reads spread across the whole set; writes are serialized on the primary.
      const effectiveCapacity = nodeCapacity(node);
      const totalServers = Math.max(1, Math.round(perNode * replicaCount));
      const rt = capNodeWithCap(arrival, effectiveCapacity, totalServers, mu, outgoing, effFail, {});
      rt.replicas = replicaCount;
      return rt;
    }

    case 'externalDependency': {
      // A third-party quota (e.g. 60 calls/min) rejects the excess like a 429.
      // No limit (undefined or 0) means the provider only has its capacity.
      const limit = node.rateLimit !== undefined && node.rateLimit > 0 ? node.rateLimit : Infinity;
      const extra: Partial<NodeRuntime> = fanOut && outgoing.length > 0 ? { branches: allBranches(outgoing), fanOut } : {};
      return throttled(arrival, limit, (admitted) => capNode(admitted, mu, servers, outgoing, effFail, extra));
    }

    default: {
      // server, database, autoScaler, objectStorage, loadBalancer.
      const extra: Partial<NodeRuntime> = node.kind === 'loadBalancer'
        ? { branches: balancerBranches(node, outgoing, nodeById, effFail, state) }
        : fanOut && outgoing.length > 0
          ? { branches: allBranches(outgoing), fanOut }
          : {};
      // An aggregator absorbs most of what it completes and forwards a batch.
      if ((node.kind === 'server' || node.kind === 'autoScaler') && node.forwardRatio !== undefined && outgoing.length > 0) {
        extra.terminateProb = 1 - clamp01(node.forwardRatio);
      }
      return capNode(arrival, mu, servers, outgoing, effFail, extra);
    }
  }
}

/**
 * Admit at most `limit` req/s and run the rest through `inner`. The excess is
 * rejected up front and folded into drops so the caller sees it as failures.
 */
function throttled(arrival: number, limit: number, inner: (admitted: number) => NodeRuntime): NodeRuntime {
  const rejected = Math.max(0, arrival - limit);
  const rt = inner(Math.min(arrival, limit));
  rt.arrival = arrival;
  rt.dropped += rejected;
  rt.effFailProb = combineFailureProbs(rt.effFailProb, arrival > 0 ? rejected / arrival : 0);
  return rt;
}

/** Standard capacity-limited node using M/M/c with capacity = servers * mu. */
function capacityNode(
  node: NodeConfig,
  arrival: number,
  mu: number,
  servers: number,
  outgoing: EdgeSpec[],
  effFail: Map<string, number>,
  extra: Partial<NodeRuntime>,
  replicas: number,
): NodeRuntime {
  const capacity = isFinite(mu) ? servers * mu : Infinity;
  return capacityNodeWithCap(node, arrival, capacity, servers, mu, outgoing, effFail, extra, replicas);
}

function capacityNodeWithCap(
  node: NodeConfig,
  arrival: number,
  capacity: number,
  servers: number,
  mu: number,
  outgoing: EdgeSpec[],
  effFail: Map<string, number>,
  extra: Partial<NodeRuntime>,
  replicas: number,
  localFailProb = node.failureRate,
): NodeRuntime {
  // A constrained replica/shard set must queue against its EFFECTIVE capacity,
  // rather than pretending every worker still offers its unconstrained rate.
  const effectiveMu = Number.isFinite(capacity) ? capacity / servers : mu;
  const bounded = Number.isFinite(node.queueCapacity)
    ? boundedQueueMetrics(arrival, effectiveMu, servers, node.queueCapacity)
    : undefined;
  const processed = bounded?.admittedRate ?? Math.min(arrival, capacity);
  const dropped = Math.max(0, arrival - processed);
  const queue = bounded ?? mmcMetrics(arrival, effectiveMu, servers);
  const timeoutP = nodeTimeoutFailure(node, queue.waitMs);
  const serviceFail = combineFailureProbs(localFailProb, timeoutP);
  const failedInService = processed * serviceFail;
  const throughput = processed - failedInService;

  const terminateProb = extra.terminateProb ?? (outgoing.length === 0 ? 1 : 0);
  const branches: RouteBranch[] = extra.branches ?? splitBranches(node, outgoing);

  // Local failure as seen by the caller: drops + in-service failures.
  const localFail = arrival > 0 ? (dropped + failedInService) / arrival : 0;
  // An isolated cache can answer its hits, but a miss without an origin fails.
  const downstreamFail = servesHits(node.kind) && branches.length === 0
    ? 1 : weightedDownstreamFail(branches, effFail);
  const downstreamAfterRetry = extra.fanOut
    ? fanOutFailProb(branches, effFail, node.retry)
    : afterRetryFailProb(downstreamFail, node.retry);
  const forwardShare = 1 - terminateProb;
  const effFailProb = combineFailureProbs(localFail, forwardShare * downstreamAfterRetry);

  const rt: NodeRuntime = {
    cfg: node,
    replicas,
    servers,
    arrival,
    processed,
    throughput,
    failed: failedInService,
    dropped,
    retried: 0,
    utilization: capacity > 0 && isFinite(capacity) ? arrival / capacity : 0,
    queue,
    effFailProb,
    terminateProb,
    branches,
    fanOut: extra.fanOut,
  };

  if (extra.cacheHits !== undefined) {
    rt.cacheHits = throughput * (extra.terminateProb ?? 0);
    rt.cacheMisses = throughput * (1 - (extra.terminateProb ?? 0));
  }

  return rt;
}

/** Message queue with cross-tick backlog (req/s in, bounded buffer, drain). */
function queueNode(
  node: NodeConfig,
  arrival: number,
  outgoing: EdgeSpec[],
  state: EngineState,
  fanOut?: FanOutMode,
): NodeRuntime {
  const maxQueue = node.maxQueue ?? Infinity;
  // A stream delivers every message to each consumer group at this rate; the
  // groups share one backlog here (they are assumed to keep the same pace).
  const drainRate = brokerDrainRate(node);
  const dt = state.dtSeconds;
  const initialBacklog = state.queueLengths.get(node.id) ?? 0;

  const enqueueFailed = arrival * clamp01(node.failureRate);
  const incoming = (arrival - enqueueFailed) * dt;
  // Producers and consumers run concurrently over the tick. Filling the whole
  // input batch before draining falsely drops traffic even when drain >= input.
  const available = initialBacklog + incoming;
  const drained = Math.min(available, drainRate * dt);
  const dropped = Math.max(0, available - drained - maxQueue);
  const backlog = Math.max(0, available - drained - dropped);

  const drainPerSec = drained / dt;
  const droppedPerSec = dropped / dt;

  // Queue wait grows with backlog: Wq ~ backlog / drainRate.
  const waitMs = drainRate > 0 ? ((initialBacklog + backlog) / 2 / drainRate) * 1000 : 60000;
  const serviceMs = node.serviceTimeMs;
  const responseMs = waitMs + serviceMs;

  // timeoutMs is the producer ACK budget, not a message TTL. Accepted durable
  // messages keep waiting and drain at the configured rate. Worker timeouts
  // apply at the worker; delivery acknowledgements/requeue are not modeled.
  const throughput = drainPerSec;

  const terminateProb = outgoing.length === 0 ? 1 : 0;
  const branches: RouteBranch[] = fanOut ? allBranches(outgoing) : splitBranches(node, outgoing);
  // A durable broker acknowledges a producer on admission. Worker failures or
  // later delivery timeouts cannot retroactively fail an accepted request.
  const enqueueTimeout = responseTimeoutFailureProb(serviceMs, 0, node.timeoutMs, node.latencyDistribution, node.latencyCv);
  const localFail = arrival > 0 ? (droppedPerSec + enqueueFailed) / arrival : 0;
  const effFailProb = combineFailureProbs(localFail, enqueueTimeout);

  return {
    cfg: node,
    replicas: node.replicas,
    servers: 1,
    arrival,
    processed: drainPerSec,
    throughput,
    failed: enqueueFailed,
    dropped: droppedPerSec,
    retried: 0,
    utilization: drainRate > 0 ? Math.min(2, arrival / drainRate) : 1,
    queue: {
      rho: drainRate > 0 ? arrival / drainRate : 1,
      waitMs,
      responseMs,
      queueLength: backlog,
      inSystem: backlog + drainPerSec * (serviceMs / 1000),
      saturated: arrival > drainRate,
    },
    effFailProb,
    terminateProb,
    branches,
    fanOut: fanOut && outgoing.length > 0 ? fanOut : undefined,
  };
}

/**
 * Split routing: each request goes to exactly one outgoing edge. Even by
 * default; when the node carries per-target weights the split follows them
 * (missing targets weigh 1, an all-zero set falls back to even).
 */
export function splitBranches(node: NodeConfig, outgoing: EdgeSpec[]): RouteBranch[] {
  if (outgoing.length === 0) return [];
  // A load balancer only honours weights under its weighted strategy.
  const weights = node.kind === 'loadBalancer' && node.strategy !== 'weighted' ? undefined : node.weights;
  if (!weights || Object.keys(weights).length === 0) {
    return outgoing.map((e) => ({ edgeId: e.id, target: e.target, prob: 1 / outgoing.length }));
  }
  const raw = outgoing.map((e) => Math.max(0, weights[e.target] ?? 1));
  const total = raw.reduce((sum, w) => sum + w, 0);
  return outgoing.map((e, i) => ({ edgeId: e.id, target: e.target, prob: total > 0 ? raw[i] / total : 1 / outgoing.length }));
}

/** Load-balancer routing weights by strategy. */
function balancerBranches(
  node: NodeConfig,
  outgoing: EdgeSpec[],
  nodeById: Map<string, NodeConfig>,
  effFail: Map<string, number>,
  state: EngineState,
): RouteBranch[] {
  if (outgoing.length === 0) return [];
  const strategy = node.strategy ?? 'roundRobin';

  if (strategy === 'weighted') {
    const weights = node.weights ?? {};
    const raw = outgoing.map((e) => Math.max(0, weights[e.target] ?? 1));
    const total = raw.reduce((s, w) => s + w, 0);
    return outgoing.map((e, i) => ({ edgeId: e.id, target: e.target, prob: total > 0 ? raw[i] / total : 1 / outgoing.length }));
  }

  if (strategy === 'leastConnections') {
    // Approximate least-connections by steering away from saturated targets:
    // weight inversely with the target's effective failure probability + a
    // capacity-aware term keeps the split balanced under uniform health.
    // A real balancer learns that a target is down from failed health checks
    // or requests, detectionDelaySec after it happens; until then it keeps
    // sending that target its share.
    const delayTicks = Math.min(MAX_DETECTION_TICKS, Math.round(Math.max(0, node.detectionDelaySec ?? 0) / state.dtSeconds));
    const observed = (target: string) => {
      if (delayTicks === 0) return effFail.get(target) ?? 0;
      const past = state.failHistory?.get(target) ?? [];
      return past.length >= delayTicks ? past[past.length - delayTicks] : 0;
    };
    const raw = outgoing.map((e) => {
      const fail = observed(e.target);
      const target = nodeById.get(e.target);
      if (!target) return 0;
      const replicas = state.replicaOverride.get(target.id) ?? target.replicas;
      const targetCapacity = nodeCapacity({ ...target, replicas });
      const capacity = Number.isFinite(targetCapacity) ? targetCapacity : 1e9;
      return capacity * (1 - fail);
    });
    const total = raw.reduce((s, w) => s + w, 0);
    return outgoing.map((e, i) => ({ edgeId: e.id, target: e.target, prob: total > 0 ? raw[i] / total : 1 / outgoing.length }));
  }

  // roundRobin and hashing both produce an even aggregate split.
  return outgoing.map((e) => ({ edgeId: e.id, target: e.target, prob: 1 / outgoing.length }));
}

function clamp01(x: number): number {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

function nodeTimeoutFailure(node: NodeConfig, waitMs: number): number {
  const tail = (ackMs: number) => node.timeoutMs > 0 && Number.isFinite(node.timeoutMs) && ackMs >= node.timeoutMs
    ? 1 : responseTimeoutFailureProb(node.serviceTimeMs, waitMs, node.timeoutMs - ackMs, node.latencyDistribution, node.latencyCv);
  if (node.kind !== 'replicatedDb' || (node.replicaCount ?? 1) <= 1 || node.consistency === 'eventual') return tail(0);
  const writes = clamp01(node.writeFraction ?? 0.2);
  return (1 - writes) * tail(0) + writes * tail(Math.max(0, node.replicationLagMs ?? 0));
}
