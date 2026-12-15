// Core simulation types for the distributed-systems engine.
//
// The engine is framework-agnostic and deterministic: given the same graph,
// configuration and seed, it always produces the same SimulationFrame stream.
// Nothing here imports React or ReactFlow.

import { isStoreKind, storeCapacity } from './distributedStore.js';
import { llmLatencyMs, resolveDerived } from './aiModels.js';

/**
 * Every node kind the engine knows, in one place. The design schema, the
 * palette and the kind-coverage test all read this list, so a new kind cannot
 * be half-registered.
 */
export const NODE_KINDS = [
  'client',
  'loadBalancer',
  'apiGateway',
  'cache',
  'server',
  'database',
  'replicatedDb',
  'shardRouter',
  'messageQueue',
  'circuitBreaker',
  'autoScaler',
  'externalDependency',
  'cdn',
  'objectStorage',
  'nosqlDb',
  'searchIndex',
  'eventStream',
  'llm',
  'embeddingModel',
  'vectorDb',
] as const;

export type NodeKind = (typeof NODE_KINDS)[number];

/** Kinds that answer a share of requests themselves (hitRate) and forward misses. */
const HIT_SERVING_KINDS: ReadonlySet<NodeKind> = new Set<NodeKind>(['cache', 'cdn']);

export function servesHits(kind: NodeKind): boolean {
  return HIT_SERVING_KINDS.has(kind);
}

/**
 * How a node uses several outgoing edges:
 * - split: each request goes to ONE downstream (even or weighted). Default.
 * - sequential: each request calls EVERY downstream, one after another, in the
 *   order the edges were created; a failed call stops the chain.
 * - parallel: each request calls EVERY downstream at once and waits for all.
 */
export type CallMode = 'split' | 'sequential' | 'parallel';

/**
 * A node that sends each request to ALL its downstreams instead of one:
 * sequential/parallel calls from an orchestrating service, or broadcast
 * delivery from an event stream to every consumer group.
 */
export type FanOutMode = 'sequential' | 'parallel' | 'broadcast';

/** Kinds that orchestrate calls and may fan out to all their downstreams. */
export function canFanOut(kind: NodeKind): boolean {
  return kind === 'server' || kind === 'autoScaler';
}

/** Databases whose committed writes a change-data-capture edge can publish. */
export function isCdcSource(kind: NodeKind): boolean {
  return kind === 'database' || kind === 'replicatedDb' || kind === 'nosqlDb';
}

/**
 * Whether an edge is fire-and-forget. A database → broker edge is always
 * change data capture (CDC), which runs after the commit, so it is async too.
 */
export function isAsyncEdge(edge: Pick<EdgeSpec, 'async'>, sourceKind: NodeKind | undefined, targetKind: NodeKind | undefined): boolean {
  if (edge.async) return true;
  return !!sourceKind && !!targetKind && isCdcSource(sourceKind) && (isBroker(targetKind) || isCdcSource(targetKind));
}

/**
 * Asynchronous replication: a database's edge to another database carries
 * the writes the source committed for its own callers (not the ones it
 * received by replication), and every one of them is a write at the target.
 */
export function isReplicationEdge(sourceKind: NodeKind | undefined, targetKind: NodeKind | undefined): boolean {
  return !!sourceKind && !!targetKind && isCdcSource(sourceKind) && isCdcSource(targetKind);
}

/** Kinds whose work depends on the share of writes (writeFraction). */
export function usesWriteFraction(kind: NodeKind): boolean {
  return isCdcSource(kind) || kind === 'searchIndex';
}

/** Durable brokers: they acknowledge producers and deliver from a backlog. */
export function isBroker(kind: NodeKind): boolean {
  return kind === 'messageQueue' || kind === 'eventStream';
}

/** The fan-out a node asks for, or undefined when it splits its traffic. */
export function requestedFanOut(cfg: Pick<NodeConfig, 'kind' | 'callMode'>): FanOutMode | undefined {
  // Every consumer group of a stream reads every event.
  if (cfg.kind === 'eventStream') return 'broadcast';
  if (!canFanOut(cfg.kind)) return undefined;
  return cfg.callMode === 'sequential' || cfg.callMode === 'parallel' ? cfg.callMode : undefined;
}

/** Messages per second a broker delivers (to each consumer group, for a stream). */
export function brokerDrainRate(cfg: NodeConfig): number {
  if (cfg.kind === 'eventStream') {
    return Math.max(0, cfg.partitions ?? 1) * Math.max(0, cfg.perPartitionRate ?? 0);
  }
  return Math.max(0, cfg.dequeueRate ?? 50);
}

export type LoadBalancerStrategy =
  | 'roundRobin'
  | 'leastConnections'
  | 'weighted'
  | 'hashing';

export type LatencyDistribution = 'exponential' | 'lognormal' | 'deterministic';

export type ConsistencyLevel = 'strong' | 'eventual' | 'quorum';

export type ShardStrategy = 'hash' | 'range';

export interface RetryPolicy {
  maxRetries: number;
  backoffBaseMs: number;
  jitter: boolean;
}

/**
 * A single node's full configuration. Many fields are optional and only
 * meaningful for specific kinds; `defaultsForKind` fills sensible values.
 */
export interface NodeConfig {
  id: string;
  kind: NodeKind;
  label: string;
  /**
   * Palette variant this node was created from (e.g. a "worker" server or a
   * "notifications" external dependency). Presentation only: the engine
   * simulates the kind and ignores the variant.
   */
  variant?: string;

  // --- Game mode (ignored by the engine and the normal editor) ---
  /** When true the component cannot be deleted by players (admin-locked seed). */
  locked?: boolean;
  /** Whether the node came from the match's starting architecture or a player. */
  origin?: 'seed' | 'player';

  // --- Capacity model (M/M/c) ---
  /** Mean service time per request on a single server, in milliseconds. */
  serviceTimeMs: number;
  /** Parallel servers/threads per replica (the `c` in M/M/c). */
  concurrency: number;
  /** Number of replicas; effective servers = concurrency * replicas. */
  replicas: number;

  // --- Reliability ---
  /** Intrinsic per-request failure probability [0..1] under normal load. */
  failureRate: number;
  /** Local processing/queue timeout in ms; not a propagated request deadline. */
  timeoutMs: number;
  retry?: RetryPolicy;

  // --- Latency shape (for the sampled tracer) ---
  latencyDistribution: LatencyDistribution;
  /** Coefficient of variation for lognormal latency (ignored otherwise). */
  latencyCv: number;

  // --- Queueing ---
  /** Bounded waiting room size (requests). Infinity means unbounded. */
  queueCapacity: number;

  // --- client ---
  /** Base offered request rate (req/s) before the load profile multiplier. */
  baseRate?: number;

  // --- cron / scheduled source (any processing node) ---
  /**
   * When true this node self-triggers on a schedule and acts as a traffic
   * source: it generates its own load (`cronRate`) even with no incoming edge,
   * modelling cron jobs, scheduled workers and periodic producers.
   */
  cronEnabled?: boolean;
  /** Self-generated request rate (req/s) when `cronEnabled`, before the load multiplier. */
  cronRate?: number;

  // --- server / autoScaler: how several downstreams are used ---
  callMode?: CallMode;

  // --- loadBalancer ---
  strategy?: LoadBalancerStrategy;
  /**
   * leastConnections only: seconds until the balancer notices a target
   * failing (health checks, error counts). 0 or unset = it knows at once.
   */
  detectionDelaySec?: number;
  /**
   * Per-outgoing-edge weights by target id. Used by the load balancer's
   * weighted strategy and by any other node that splits its traffic.
   */
  weights?: Record<string, number>;

  // --- server, autoScaler ---
  /**
   * Share of the requests this service completes that it forwards downstream,
   * 0..1. An aggregator that turns 100 clicks into one batched write uses
   * 0.01; the rest end here as successes. Unset means 1.
   */
  forwardRatio?: number;

  // --- apiGateway, externalDependency ---
  /**
   * Hard rate limit (req/s); the excess is rejected like an HTTP 429. On an
   * external dependency it is the provider's quota; 0 or unset means none.
   */
  rateLimit?: number;

  // --- cache ---
  /** Fraction of reads served from cache [0..1]; misses are forwarded. */
  hitRate?: number;
  /**
   * Legacy field kept so old designs still import. The engine never reads it:
   * per-key expiration is not modeled, so new components do not carry it.
   */
  ttlSeconds?: number;

  // --- messageQueue / eventStream ---
  /** Bounded backlog (messages); for a stream, its retention. */
  maxQueue?: number;
  /** Consumer drain rate (msgs/s). */
  dequeueRate?: number;
  /** eventStream: partitions of the topic; consumers in a group read one each. */
  partitions?: number;
  /** eventStream: messages/s one consumer drains from one partition. */
  perPartitionRate?: number;

  // --- replicatedDb ---
  replicaCount?: number;
  consistency?: ConsistencyLevel;
  replicationLagMs?: number;
  /** Fraction of operations that are writes [0..1]. */
  writeFraction?: number;

  // --- nosqlDb / searchIndex (see distributedStore.ts) ---
  // `replicas` is the number of cluster nodes and `serviceTimeMs` the read
  // (or per-shard query) time.
  /** Time to apply one write on one replica, in ms. */
  writeServiceMs?: number;
  /** nosqlDb: copies of each partition (N). */
  replicationFactor?: number;
  /** nosqlDb: replica acks a write waits for (W). */
  writeQuorum?: number;
  /** nosqlDb: replicas a read waits for (R). */
  readQuorum?: number;

  // --- llm / embeddingModel (see aiModels.ts) ---
  /** Prompt tokens per request (for RAG: question + retrieved context). */
  inputTokens?: number;
  /** Completion tokens per request (llm only). */
  outputTokens?: number;
  /** Time to first token, ms. */
  ttftMs?: number;
  /** Decoding speed, tokens per second. */
  tokensPerSec?: number;
  /** Provider quota in tokens per minute; requests above it get HTTP 429. */
  tpmLimit?: number;
  /** USD per million input tokens. */
  inputPricePerM?: number;
  /** USD per million output tokens. */
  outputPricePerM?: number;
  /**
   * llm: probability a response asks for a tool call. The share that does is
   * forwarded to the outgoing edges (the tools); the rest is the final answer.
   */
  toolCallProbability?: number;

  // --- vectorDb (HNSW) ---
  vectorCount?: number;
  dimensions?: number;
  /** Candidate list size at query time: higher = better recall, slower. */
  efSearch?: number;
  /** Graph links per vector: higher = better recall, more memory. */
  hnswM?: number;

  // --- shardRouter (also searchIndex primary shards) ---
  shardCount?: number;
  /** Hot-shard skew [0..1]; 0 = uniform, 1 = all load on one shard. */
  skew?: number;
  shardStrategy?: ShardStrategy;

  // --- circuitBreaker ---
  /** Error rate that trips the breaker open [0..1]. */
  errorThreshold?: number;
  /** Time the breaker stays open before half-open probing (ms). */
  resetTimeoutMs?: number;

  // --- autoScaler (also used by any node with autoScaleEnabled) ---
  /**
   * When true this node scales its own replica count at runtime to hold
   * `targetUtilization`, bounded by `minReplicas`/`maxReplicas` — the same
   * behaviour as a dedicated autoScaler node, but built into the node itself.
   */
  autoScaleEnabled?: boolean;
  /** Target utilization the scaler tries to hold [0..1]. */
  targetUtilization?: number;
  minReplicas?: number;
  maxReplicas?: number;
}

export interface EdgeSpec {
  id: string;
  source: string;
  target: string;
  /**
   * Fire-and-forget call. The target receives one message per request the
   * source completes (per committed write, for a database's CDC edge), but
   * the caller neither waits for it nor fails with it: the edge is out of
   * the caller's latency and success rate.
   */
  async?: boolean;
  /**
   * Share of writes among the operations this edge sends to a store, 0..1.
   * Unset = the store's own writeFraction. A store's mix is the flow-weighted
   * mix of its incoming edges, so a write-heavy caller and a read-only caller
   * can share one database.
   */
  writeFraction?: number;
  /** Optional handle anchors (which side of each box the edge attaches to). Ignored by the engine. */
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export type CircuitState = 'closed' | 'open' | 'halfOpen';

/** Per-node, per-tick computed metrics. */
export interface NodeMetrics {
  /** Offered load reaching this node (req/s), including retries. */
  arrivalRate: number;
  /** Requests successfully processed and forwarded/answered (req/s). */
  throughput: number;
  /** Utilization rho = lambda / (servers * mu). Can exceed 1 when overloaded. */
  utilization: number;
  /** Mean number in system (Little's Law: L = lambda * W). */
  inFlight: number;
  /** Mean number waiting in queue (Lq). */
  queueLength: number;
  /** Mean queue wait (ms). */
  waitMs: number;
  /** Mean response time at this node = service + wait (ms). */
  responseTimeMs: number;
  /** Failed requests/s (intrinsic + overload + timeout + breaker). */
  failedRate: number;
  /** Dropped/shed requests/s (capacity overflow or bounded queue). */
  droppedRate: number;
  /** Extra attempts/s generated by this node's retry policy. */
  retriedRate: number;
  /** Effective servers in use this tick (replicas * concurrency). */
  servers: number;
  replicas: number;

  // Per-node response-time percentiles (ms), from the sampled tracer.
  p50: number;
  p95: number;
  p99: number;

  // Kind-specific extras
  cacheHits?: number;
  cacheMisses?: number;
  hitRate?: number;
  circuitState?: CircuitState;
  shardLoads?: number[];
  /** vectorDb: estimated recall of the approximate search, percent. */
  recall?: number;
}

export interface SystemMetrics {
  /** Simulated time in seconds since the run started. */
  time: number;
  offeredLoad: number;
  /** Successful requests per second (end-to-end). */
  totalThroughput: number;
  /** Successful fraction of offered load [0..1]. */
  successRate: number;
  /** Failed fraction of offered load [0..1]. */
  errorRate: number;
  /** Failed requests per second (end-to-end) = offered - successful throughput. */
  failedRate: number;
  inFlightTotal: number;
  /** End-to-end response-time percentiles across all completed traces (ms). */
  p50: number;
  p95: number;
  p99: number;
  /** Estimated cost for this instant, normalized to USD/hour. */
  costPerHour: number;
  /**
   * Asynchronous work (after a broker, fire-and-forget calls): messages per
   * second tried and delivered, and the p95 from broker admission to the
   * end of the consumers' work. Zero when the design has none.
   */
  deliveryAttempted: number;
  deliveryOk: number;
  deliveryP95: number;
  warnings: string[];
}

export interface SimulationFrame {
  time: number;
  nodeMetrics: Record<string, NodeMetrics>;
  edgeFlow: Record<string, number>;
  system: SystemMetrics;
}

export interface SimConfig {
  nodes: NodeConfig[];
  edges: EdgeSpec[];
  /** RNG seed for reproducible runs. */
  seed: number;
  /** Simulation step in seconds (default 1). */
  dtSeconds: number;
  /** Number of sampled traces per tick for percentile estimation. */
  traceSamples: number;
}

/** Fill in defaults for a node of a given kind. */
export function defaultsForKind(kind: NodeKind, id: string, label: string): NodeConfig {
  const base: NodeConfig = {
    id,
    kind,
    label,
    serviceTimeMs: 20,
    concurrency: 4,
    replicas: 1,
    failureRate: 0,
    timeoutMs: 1000,
    latencyDistribution: 'lognormal',
    latencyCv: 0.5,
    queueCapacity: Infinity,
  };

  switch (kind) {
    case 'client':
      return { ...base, baseRate: 50, serviceTimeMs: 0, concurrency: 1, timeoutMs: 2000 };
    case 'loadBalancer':
      return { ...base, serviceTimeMs: 2, concurrency: 16, strategy: 'roundRobin' };
    case 'apiGateway':
      return { ...base, serviceTimeMs: 5, concurrency: 16, rateLimit: 1000 };
    case 'cache':
      return { ...base, serviceTimeMs: 2, concurrency: 32, hitRate: 0.8 };
    case 'server':
      return { ...base, serviceTimeMs: 30, concurrency: 4, replicas: 2 };
    case 'database':
      return { ...base, serviceTimeMs: 15, concurrency: 8, writeFraction: 0.2 };
    case 'replicatedDb':
      return {
        ...base,
        serviceTimeMs: 15,
        concurrency: 8,
        replicaCount: 3,
        consistency: 'quorum',
        replicationLagMs: 50,
        writeFraction: 0.2,
      };
    case 'shardRouter':
      return { ...base, serviceTimeMs: 2, concurrency: 16, shardCount: 4, skew: 0, shardStrategy: 'hash' };
    case 'messageQueue':
      return { ...base, serviceTimeMs: 1, concurrency: 1, maxQueue: 1000, dequeueRate: 100 };
    case 'eventStream':
      // Kafka-style log: retention holds a large backlog; partitions cap parallelism.
      return { ...base, serviceTimeMs: 2, concurrency: 1, maxQueue: 1_000_000, partitions: 6, perPartitionRate: 100 };
    case 'llm': {
      // Illustrative hosted frontier model; prices and limits are examples.
      const llm: NodeConfig = {
        ...base,
        // Hosted APIs serve many requests at once; the token quota binds first.
        concurrency: 128,
        timeoutMs: 30000,
        inputTokens: 2000,
        outputTokens: 300,
        ttftMs: 400,
        tokensPerSec: 80,
        tpmLimit: 2_000_000,
        inputPricePerM: 3,
        outputPricePerM: 15,
        toolCallProbability: 0,
      };
      return { ...llm, serviceTimeMs: llmLatencyMs(llm) };
    }
    case 'embeddingModel':
      return {
        ...base,
        serviceTimeMs: 40,
        concurrency: 64,
        timeoutMs: 5000,
        latencyCv: 0.4,
        inputTokens: 50,
        tpmLimit: 5_000_000,
        inputPricePerM: 0.02,
      };
    case 'vectorDb':
      return {
        ...base,
        serviceTimeMs: 10,
        concurrency: 8,
        replicas: 2,
        latencyCv: 0.4,
        vectorCount: 1_000_000,
        dimensions: 768,
        efSearch: 64,
        hnswM: 16,
      };
    case 'circuitBreaker':
      return { ...base, serviceTimeMs: 1, concurrency: 64, errorThreshold: 0.5, resetTimeoutMs: 5000 };
    case 'autoScaler':
      return {
        ...base,
        serviceTimeMs: 30,
        concurrency: 4,
        replicas: 1,
        targetUtilization: 0.7,
        minReplicas: 1,
        maxReplicas: 20,
      };
    case 'externalDependency':
      return { ...base, serviceTimeMs: 80, concurrency: 8, failureRate: 0.01, latencyCv: 1.0 };
    case 'cdn':
      // Edge PoPs answer close to the user; capacity is effectively elastic.
      return { ...base, serviceTimeMs: 8, concurrency: 128, replicas: 8, hitRate: 0.9, latencyCv: 0.4 };
    case 'nosqlDb':
      // Leaderless wide-column/key-value store with LSM storage: cheap writes.
      return {
        ...base,
        serviceTimeMs: 4,
        writeServiceMs: 2,
        concurrency: 8,
        replicas: 6,
        replicationFactor: 3,
        writeQuorum: 2,
        readQuorum: 2,
        writeFraction: 0.5,
        skew: 0,
        latencyCv: 0.6,
      };
    case 'searchIndex':
      return {
        ...base,
        serviceTimeMs: 15,
        writeServiceMs: 10,
        concurrency: 8,
        replicas: 3,
        shardCount: 3,
        replicaCount: 1,
        writeFraction: 0.1,
        latencyCv: 0.8,
      };
    case 'objectStorage':
      // Managed blob store (S3/GCS): slower per request, long tail, huge capacity.
      return { ...base, serviceTimeMs: 50, concurrency: 128, replicas: 8, failureRate: 0.001, timeoutMs: 2000, latencyCv: 1.0 };
    default:
      return base;
  }
}

/** Service rate per single server (req/s). Guards against zero service time. */
export function serverServiceRate(cfg: NodeConfig): number {
  if (cfg.serviceTimeMs <= 0) return Infinity;
  return 1000 / cfg.serviceTimeMs;
}

/** Total capacity of a node in req/s (servers * mu). */
export function nodeCapacity(cfg: NodeConfig): number {
  const mu = serverServiceRate(cfg);
  if (isBroker(cfg.kind)) return brokerDrainRate(cfg);
  if (cfg.kind === 'replicatedDb') {
    const replicaCount = Math.max(1, cfg.replicaCount ?? 1);
    const writeFrac = Math.min(1, Math.max(0, cfg.writeFraction ?? 0.2));
    const perNode = Math.max(1, cfg.concurrency);
    // The primary handles all writes and its share of reads. Synchronous
    // replication occupies a primary worker while it waits for acknowledgement.
    const ackMs = replicaCount > 1 && cfg.consistency !== 'eventual' ? Math.max(0, cfg.replicationLagMs ?? 0) : 0;
    const primaryWorkMs = (1 - writeFrac) * cfg.serviceTimeMs / replicaCount
      + writeFrac * (cfg.serviceTimeMs + ackMs);
    return primaryWorkMs > 0 ? perNode * 1000 / primaryWorkMs : Infinity;
  }
  if (isStoreKind(cfg.kind)) return storeCapacity(cfg);
  if (cfg.kind === 'llm' || cfg.kind === 'embeddingModel' || cfg.kind === 'vectorDb') {
    // Capacity follows the derived latency, capped by the provider's quota.
    const derived = resolveDerived(cfg);
    const derivedMu = serverServiceRate(derived);
    const servers = Math.max(1, derived.concurrency * derived.replicas);
    return Math.min(servers * derivedMu, derived.rateLimit ?? Infinity);
  }
  if (!isFinite(mu)) return Infinity;
  const servers = Math.max(1, cfg.concurrency * cfg.replicas);
  if (cfg.kind === 'externalDependency' && cfg.rateLimit !== undefined && cfg.rateLimit > 0) {
    return Math.min(servers * mu, cfg.rateLimit);
  }
  if (cfg.kind === 'shardRouter') {
    const shards = Math.max(1, cfg.shardCount ?? 1);
    const skew = Math.min(1, Math.max(0, cfg.skew ?? 0));
    const hotShare = 1 / shards + skew * (1 - 1 / shards);
    return servers * mu / (hotShare * shards);
  }
  return servers * mu;
}
