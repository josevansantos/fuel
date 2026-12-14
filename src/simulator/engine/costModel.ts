// Cost model. Instead of a flat per-node price, cost is driven by the simulated
// workload: provisioned compute (servers/replicas) plus usage-based charges
// (requests through gateways/queues, calls to external dependencies).

import { NodeRuntime } from './fluidSolver';
import type { NodeConfig, NodeKind } from './types';
import { tokenCostPerRequest, vectorShardsPerReplica } from './aiModels';

export type CloudProvider = 'aws' | 'gcp';

interface Rates {
  /** USD per server-hour for compute-style nodes. */
  serverHour: number;
  /** USD per replica-hour for database-style nodes. */
  dbReplicaHour: number;
  /** USD per million requests for usage-billed nodes. */
  perMillionRequests: number;
  /** USD per million external dependency calls. */
  externalPerMillion: number;
  /** USD per million requests served from CDN edges. */
  cdnPerMillion: number;
  /** USD per million object-storage requests (blended GET/PUT). */
  objectStoragePerMillion: number;
}

const RATES: Record<CloudProvider, Rates> = {
  aws: { serverHour: 0.0416, dbReplicaHour: 0.136, perMillionRequests: 1.0, externalPerMillion: 5.0, cdnPerMillion: 0.75, objectStoragePerMillion: 0.9 },
  gcp: { serverHour: 0.0395, dbReplicaHour: 0.128, perMillionRequests: 0.9, externalPerMillion: 4.5, cdnPerMillion: 0.75, objectStoragePerMillion: 0.8 },
};

const COMPUTE_KINDS: NodeKind[] = [
  'server',
  'autoScaler',
  'loadBalancer',
  'cache',
  'circuitBreaker',
  'shardRouter',
];

/** USD per million requests for managed, pay-per-request kinds; undefined otherwise. */
function perMillionRate(kind: NodeKind, rates: Rates): number | undefined {
  switch (kind) {
    case 'apiGateway':
    case 'messageQueue':
    case 'eventStream':
      return rates.perMillionRequests;
    case 'externalDependency':
      return rates.externalPerMillion;
    case 'cdn':
      return rates.cdnPerMillion;
    case 'objectStorage':
      return rates.objectStoragePerMillion;
    default:
      return undefined;
  }
}

/** Provisioned clusters billed per node: NoSQL and search. */
const STORE_KINDS: NodeKind[] = ['nosqlDb', 'searchIndex'];

/** Kinds billed for provisioned capacity rather than per request. */
function isProvisioned(kind: NodeKind): boolean {
  return COMPUTE_KINDS.includes(kind) || kind === 'database' || kind === 'replicatedDb' || STORE_KINDS.includes(kind);
}

/**
 * Reference service time (ms) that maps to a "1x" priced instance. Provisioning
 * a faster server (lower service time) needs beefier/more expensive compute, so
 * cost scales with how much faster than this baseline the node runs.
 */
const SERVICE_TIME_BASELINE_MS = 20;
/** The default database instance exposes eight parallel workers. */
const DB_WORKERS_PER_INSTANCE = 8;

/** Effective configured workers before the first runtime metrics arrive. */
export function configuredWorkers(config: NodeConfig): number {
  const replicas = config.kind === 'replicatedDb' ? config.replicaCount ?? 1 : config.replicas;
  return Math.max(1, Math.round(config.concurrency * replicas));
}

/**
 * Compute price premium driven by per-request service time. A node that serves
 * requests faster than the baseline is treated as a more powerful (pricier)
 * instance; a slower one is cheaper. Clamped so the curve stays sane at the
 * extremes (e.g. 1ms caches don't cost 20x, 500ms externals don't go to zero).
 */
export function serviceTimePremium(serviceTimeMs: number): number {
  if (!serviceTimeMs || serviceTimeMs <= 0) return 4; // "instant" => max-tier compute
  const ratio = SERVICE_TIME_BASELINE_MS / serviceTimeMs;
  return Math.min(4, Math.max(0.4, ratio));
}

/**
 * Illustrative hourly provisioning estimate, rather than a provider quote.
 * `servers` already includes concurrency * effective replicas. A default DB
 * instance has eight workers; charging worker-equivalents makes DB capacity
 * upgrades affect the bill just as compute upgrades do.
 */
function computeCostPerHour(
  kind: NodeKind,
  servers: number,
  serviceTimeMs: number,
  rates: Rates,
): number {
  const premium = serviceTimePremium(serviceTimeMs);
  if (COMPUTE_KINDS.includes(kind)) {
    return Math.max(0, servers) * rates.serverHour * premium;
  }
  if (kind === 'database' || kind === 'replicatedDb') {
    const instanceEquivalents = Math.max(0, servers) / DB_WORKERS_PER_INSTANCE;
    return instanceEquivalents * rates.dbReplicaHour * premium;
  }
  if (STORE_KINDS.includes(kind)) {
    // Clusters are priced per node; their fast per-replica times are not a
    // sign of premium hardware, so no service-time premium applies.
    return (Math.max(0, servers) / DB_WORKERS_PER_INSTANCE) * rates.dbReplicaHour;
  }
  return 0;
}

/** Kinds billed per token: only admitted requests (not 429s) are charged. */
export function isTokenBilled(kind: NodeKind): boolean {
  return kind === 'llm' || kind === 'embeddingModel';
}

/**
 * AI kinds: token usage for model APIs, and RAM-sized machines for a vector
 * index (every replica holds the whole index, spread over enough machines).
 */
function aiCostPerHour(config: NodeConfig, requestsPerSec: number, replicas: number, rates: Rates): number | undefined {
  if (isTokenBilled(config.kind)) return Math.max(0, requestsPerSec) * 3600 * tokenCostPerRequest(config);
  if (config.kind === 'vectorDb') return Math.max(1, replicas) * vectorShardsPerReplica(config) * rates.dbReplicaHour;
  return undefined;
}

export function estimateNodeCostPerHour(rt: NodeRuntime, provider: CloudProvider = 'aws'): number {
  const rates = RATES[provider];
  const kind = rt.cfg.kind;
  const ai = aiCostPerHour(rt.cfg, rt.processed, rt.replicas, rates);
  if (ai !== undefined) return ai;

  if (isProvisioned(kind)) {
    return computeCostPerHour(kind, rt.servers, rt.cfg.serviceTimeMs, rates);
  }
  const perMillion = perMillionRate(kind, rates);
  if (perMillion !== undefined) {
    return ((rt.arrival * 3600) / 1_000_000) * perMillion;
  }
  return 0;
}

export function providerLabel(provider: CloudProvider): string {
  return provider === 'aws' ? 'AWS' : 'Google Cloud';
}

/**
 * Cost of a node computed directly from its live metrics (servers/arrival),
 * mirroring estimateNodeCostPerHour but without needing a NodeRuntime — handy
 * for the UI bill which only has NodeMetrics.
 */
export function estimateCostFromMetrics(
  kind: NodeKind,
  servers: number,
  arrivalPerSec: number,
  // Kept for existing callers; effective servers already includes this count.
  _replicaCount: number | undefined,
  provider: CloudProvider,
  serviceTimeMs = SERVICE_TIME_BASELINE_MS,
  /** Needed for token- and memory-priced AI kinds. */
  config?: NodeConfig,
): number {
  const rates = RATES[provider];
  if (config) {
    const ai = aiCostPerHour(config, arrivalPerSec, config.replicas, rates);
    if (ai !== undefined) return ai;
  }
  if (isProvisioned(kind)) {
    return computeCostPerHour(kind, servers, serviceTimeMs, rates);
  }
  const perMillion = perMillionRate(kind, rates);
  if (perMillion !== undefined) {
    return ((arrivalPerSec * 3600) / 1_000_000) * perMillion;
  }
  return 0;
}

/** Marketing name of the cloud product a node maps to, per provider. */
export function productName(kind: NodeKind, provider: CloudProvider): string {
  const aws = provider === 'aws';
  switch (kind) {
    case 'server':
      return aws ? 'EC2' : 'Compute Engine';
    case 'autoScaler':
      return aws ? 'EC2 Auto Scaling' : 'Managed Instance Group';
    case 'loadBalancer':
      return aws ? 'Elastic Load Balancing' : 'Cloud Load Balancing';
    case 'cache':
      return aws ? 'ElastiCache' : 'Memorystore';
    case 'circuitBreaker':
      return aws ? 'App Mesh' : 'Traffic Director';
    case 'shardRouter':
      return aws ? 'EC2 (sharding)' : 'Compute Engine (sharding)';
    case 'database':
      return aws ? 'RDS' : 'Cloud SQL';
    case 'replicatedDb':
      return aws ? 'RDS Multi-AZ' : 'Cloud SQL HA';
    case 'apiGateway':
      return aws ? 'API Gateway' : 'API Gateway (Apigee)';
    case 'messageQueue':
      return aws ? 'SQS' : 'Pub/Sub';
    case 'externalDependency':
      return aws ? 'Third-party API' : 'Third-party API';
    case 'cdn':
      return aws ? 'CloudFront' : 'Cloud CDN';
    case 'objectStorage':
      return aws ? 'S3' : 'Cloud Storage';
    case 'nosqlDb':
      return aws ? 'DynamoDB / Keyspaces' : 'Bigtable';
    case 'searchIndex':
      return aws ? 'OpenSearch Service' : 'Elastic Cloud';
    case 'eventStream':
      return aws ? 'MSK (Kafka)' : 'Managed Kafka';
    case 'llm':
      return aws ? 'Bedrock (LLM)' : 'Vertex AI (LLM)';
    case 'embeddingModel':
      return aws ? 'Bedrock (Embeddings)' : 'Vertex AI Embeddings';
    case 'vectorDb':
      return aws ? 'OpenSearch (k-NN)' : 'Vertex AI Vector Search';
    default:
      return aws ? 'AWS' : 'GCP';
  }
}
