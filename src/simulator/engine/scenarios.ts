// Load profiles, chaos events and a library of preset topologies.

import { EdgeSpec, NodeConfig, defaultsForKind } from './types.js';

export type LoadProfileType = 'constant' | 'ramp' | 'spike' | 'diurnal' | 'step';

export interface LoadProfile {
  type: LoadProfileType;
  /** Multiplier applied to every client's base rate at time t (seconds). */
  multiplierAt: (t: number) => number;
  label: string;
}

export function makeLoadProfile(type: LoadProfileType): LoadProfile {
  switch (type) {
    case 'ramp':
      return {
        type,
        label: 'Ramp',
        // Linear ramp from 0.2x to 2x over 60s, then hold.
        multiplierAt: (t) => 0.2 + Math.min(1.8, (t / 60) * 1.8),
      };
    case 'spike':
      return {
        type,
        label: 'Spike',
        // Baseline 1x with a sharp 4x spike between 20s and 30s.
        multiplierAt: (t) => (t >= 20 && t < 30 ? 4 : 1),
      };
    case 'diurnal':
      return {
        type,
        label: 'Diurnal',
        // Sine wave between 0.3x and 1.7x with a 120s period.
        multiplierAt: (t) => 1 + 0.7 * Math.sin((2 * Math.PI * t) / 120),
      };
    case 'step':
      return {
        type,
        label: 'Step',
        // Steps up every 30s: 1x, 2x, 3x, ...
        multiplierAt: (t) => 1 + Math.floor(t / 30),
      };
    case 'constant':
    default:
      return { type: 'constant', label: 'Constant', multiplierAt: () => 1 };
  }
}

export type ChaosType = 'killNode' | 'latencyInjection' | 'partition';

export interface ChaosEvent {
  id: string;
  type: ChaosType;
  targetId: string;
  startSec: number;
  durationSec: number;
  /** For latencyInjection: service-time multiplier. */
  magnitude?: number;
}

export function isChaosActive(event: ChaosEvent, t: number): boolean {
  return t >= event.startSec && t < event.startSec + event.durationSec;
}

export interface PresetNode {
  config: NodeConfig;
  position: { x: number; y: number };
}

export interface Preset {
  id: string;
  name: string;
  nodes: PresetNode[];
  edges: EdgeSpec[];
  seed: number;
}

function node(kind: Parameters<typeof defaultsForKind>[0], id: string, label: string, x: number, y: number, overrides: Partial<NodeConfig> = {}): PresetNode {
  return { config: { ...defaultsForKind(kind, id, label), ...overrides }, position: { x, y } };
}

function edge(source: string, target: string): EdgeSpec {
  return { id: `e-${source}-${target}`, source, target };
}

/** Three-tier web app: client -> LB -> servers -> database. */
function threeTier(): Preset {
  return {
    id: 'three-tier',
    name: 'Three-Tier Web App',
    seed: 1,
    nodes: [
      node('client', 'c1', 'Users', 400, 0, { baseRate: 120 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 140),
      node('server', 's1', 'App Server 1', 200, 300, { replicas: 1 }),
      node('server', 's2', 'App Server 2', 600, 300, { replicas: 1 }),
      node('database', 'db', 'Database', 400, 460),
    ],
    edges: [edge('c1', 'lb'), edge('lb', 's1'), edge('lb', 's2'), edge('s1', 'db'), edge('s2', 'db')],
  };
}

/** Read-heavy app with a cache fronting the database. */
function readHeavyCache(): Preset {
  return {
    id: 'read-heavy-cache',
    name: 'Read-Heavy + Cache',
    seed: 2,
    nodes: [
      node('client', 'c1', 'Users', 400, 0, { baseRate: 300 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 500 }),
      node('cache', 'cache', 'Cache', 400, 270, { hitRate: 0.85 }),
      node('server', 's1', 'App Server', 400, 410, { replicas: 2 }),
      node('database', 'db', 'Database', 400, 560),
    ],
    edges: [edge('c1', 'gw'), edge('gw', 'cache'), edge('cache', 's1'), edge('s1', 'db')],
  };
}

/** Event-driven pipeline with a buffering queue and a circuit breaker. */
function eventDriven(): Preset {
  return {
    id: 'event-driven',
    name: 'Event-Driven + Queue',
    seed: 3,
    nodes: [
      node('client', 'c1', 'Producers', 400, 0, { baseRate: 200 }),
      node('apiGateway', 'gw', 'Ingest API', 400, 130),
      node('messageQueue', 'q', 'Message Queue', 400, 270, { maxQueue: 2000, dequeueRate: 150 }),
      node('circuitBreaker', 'cb', 'Circuit Breaker', 400, 410),
      node('server', 'w', 'Worker Pool', 400, 550, { replicas: 3, serviceTimeMs: 40 }),
      node('externalDependency', 'ext', 'Payment API', 400, 700, { failureRate: 0.05 }),
    ],
    edges: [edge('c1', 'gw'), edge('gw', 'q'), edge('q', 'cb'), edge('cb', 'w'), edge('w', 'ext')],
  };
}

/** Sharded datastore behind a router. */
function shardedStore(): Preset {
  return {
    id: 'sharded-store',
    name: 'Sharded Datastore',
    seed: 4,
    nodes: [
      node('client', 'c1', 'Users', 400, 0, { baseRate: 400 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
      node('shardRouter', 'sr', 'Shard Router', 400, 270, { shardCount: 4, skew: 0.2 }),
      node('replicatedDb', 'db1', 'Shard A (replicated)', 150, 430, { replicaCount: 3 }),
      node('replicatedDb', 'db2', 'Shard B (replicated)', 400, 430, { replicaCount: 3 }),
      node('replicatedDb', 'db3', 'Shard C (replicated)', 650, 430, { replicaCount: 3 }),
    ],
    edges: [edge('c1', 'lb'), edge('lb', 'sr'), edge('sr', 'db1'), edge('sr', 'db2'), edge('sr', 'db3')],
  };
}

/** Autoscaling microservice mesh. */
function microserviceMesh(): Preset {
  return {
    id: 'microservice-mesh',
    name: 'Microservice Mesh',
    seed: 5,
    nodes: [
      node('client', 'c1', 'Clients', 400, 0, { baseRate: 250 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 120),
      node('autoScaler', 'svcA', 'Service A (auto)', 200, 270, { targetUtilization: 0.7 }),
      node('autoScaler', 'svcB', 'Service B (auto)', 600, 270, { targetUtilization: 0.7 }),
      node('cache', 'cache', 'Shared Cache', 400, 420, { hitRate: 0.7 }),
      node('replicatedDb', 'db', 'Primary DB', 400, 560, { replicaCount: 2, consistency: 'quorum' }),
    ],
    edges: [
      edge('c1', 'gw'),
      edge('gw', 'svcA'),
      edge('gw', 'svcB'),
      edge('svcA', 'cache'),
      edge('svcB', 'cache'),
      edge('cache', 'db'),
    ],
  };
}

/** URL shortener: extremely read-heavy redirect path fronted by a hot cache. */
function urlShortener(): Preset {
  return {
    id: 'url-shortener',
    name: 'URL Shortener',
    seed: 6,
    nodes: [
      node('client', 'c1', 'Users', 400, 0, { baseRate: 500 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 140, { rateLimit: 1500 }),
      node('cache', 'cache', 'Redirect Cache', 400, 280, { hitRate: 0.92, ttlSeconds: 300 }),
      node('autoScaler', 'app', 'Redirect Service', 400, 420, { targetUtilization: 0.7, serviceTimeMs: 12 }),
      node('replicatedDb', 'db', 'Key-Value Store', 400, 560, { replicaCount: 3, consistency: 'eventual', writeFraction: 0.05 }),
    ],
    edges: [edge('c1', 'gw'), edge('gw', 'cache'), edge('cache', 'app'), edge('app', 'db')],
  };
}

/** Ticket booking: spiky on-sale traffic, a waiting-room queue and payments. */
function ticketBooking(): Preset {
  return {
    id: 'ticket-booking',
    name: 'Ticket Booking Site',
    seed: 7,
    nodes: [
      node('client', 'c1', 'Fans', 400, 0, { baseRate: 600 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
      node('apiGateway', 'gw', 'API Gateway', 400, 270, { rateLimit: 400 }),
      node('messageQueue', 'q', 'Waiting Room', 400, 410, { maxQueue: 5000, dequeueRate: 200 }),
      node('server', 'app', 'Booking Service', 400, 550, { replicas: 3, serviceTimeMs: 35 }),
      node('database', 'db', 'Inventory DB', 200, 700, { writeFraction: 0.6, serviceTimeMs: 18 }),
      node('externalDependency', 'pay', 'Payment Gateway', 600, 700, { failureRate: 0.03, serviceTimeMs: 120 }),
    ],
    edges: [
      edge('c1', 'lb'),
      edge('lb', 'gw'),
      edge('gw', 'q'),
      edge('q', 'app'),
      edge('app', 'db'),
      edge('app', 'pay'),
    ],
  };
}

/** WhatsApp-style chat: persistent connections, fan-out bus and sharded store. */
function chatMessaging(): Preset {
  return {
    id: 'chat-messaging',
    name: 'Chat / Messaging (WhatsApp)',
    seed: 8,
    nodes: [
      node('client', 'c1', 'Devices', 400, 0, { baseRate: 450 }),
      node('loadBalancer', 'lb', 'Edge LB', 400, 130),
      node('autoScaler', 'gw', 'Chat Gateway', 400, 270, { targetUtilization: 0.65, serviceTimeMs: 8 }),
      node('cache', 'presence', 'Presence Cache', 130, 410, { hitRate: 0.8 }),
      node('messageQueue', 'q', 'Message Bus', 430, 410, { maxQueue: 10000, dequeueRate: 400 }),
      node('server', 'fan', 'Fan-out Workers', 430, 550, { replicas: 4, serviceTimeMs: 15 }),
      node('shardRouter', 'sr', 'Message Router', 430, 690, { shardCount: 6, skew: 0.15 }),
      node('replicatedDb', 'db', 'Message Store', 430, 830, { replicaCount: 3, consistency: 'eventual' }),
    ],
    edges: [
      edge('c1', 'lb'),
      edge('lb', 'gw'),
      edge('gw', 'presence'),
      edge('gw', 'q'),
      edge('q', 'fan'),
      edge('fan', 'sr'),
      edge('sr', 'db'),
    ],
  };
}

/** Social feed: fan-out on write plus a cache-fronted read path. */
function socialFeed(): Preset {
  return {
    id: 'social-feed',
    name: 'Social News Feed',
    seed: 9,
    nodes: [
      node('client', 'c1', 'Users', 400, 0, { baseRate: 400 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 800 }),
      node('cache', 'feed', 'Feed Cache', 180, 290, { hitRate: 0.85 }),
      node('autoScaler', 'app', 'Feed Service', 620, 290, { targetUtilization: 0.7 }),
      node('messageQueue', 'q', 'Fan-out Queue', 620, 440, { maxQueue: 5000, dequeueRate: 250 }),
      node('server', 'w', 'Timeline Workers', 620, 590, { replicas: 3, serviceTimeMs: 25 }),
      node('replicatedDb', 'db', 'Posts DB', 400, 740, { replicaCount: 3, consistency: 'eventual' }),
    ],
    edges: [
      edge('c1', 'gw'),
      edge('gw', 'feed'),
      edge('gw', 'app'),
      edge('app', 'q'),
      edge('q', 'w'),
      edge('w', 'db'),
      edge('feed', 'db'),
    ],
  };
}

/** Video streaming: CDN edge cache, metadata service and object storage. */
function videoStreaming(): Preset {
  return {
    id: 'video-streaming',
    name: 'Video Streaming',
    seed: 10,
    nodes: [
      node('client', 'c1', 'Viewers', 400, 0, { baseRate: 700 }),
      node('cache', 'cdn', 'CDN Edge', 400, 130, { hitRate: 0.95, ttlSeconds: 600 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 280, { rateLimit: 1200 }),
      node('autoScaler', 'app', 'Streaming Service', 400, 420, { targetUtilization: 0.7 }),
      node('replicatedDb', 'meta', 'Metadata DB', 200, 570, { replicaCount: 3, consistency: 'eventual' }),
      node('externalDependency', 'store', 'Object Storage', 600, 570, { serviceTimeMs: 60, failureRate: 0.005 }),
    ],
    edges: [
      edge('c1', 'cdn'),
      edge('cdn', 'gw'),
      edge('gw', 'app'),
      edge('app', 'meta'),
      edge('app', 'store'),
    ],
  };
}

/** Media delivery: CDN in front, uploads and originals in object storage. */
function mediaCdn(): Preset {
  return {
    id: 'media-cdn',
    name: 'Media: CDN + Object Storage',
    seed: 11,
    nodes: [
      node('client', 'c1', 'Viewers', 400, 0, { baseRate: 1500 }),
      node('cdn', 'cdn', 'CDN', 400, 130, { hitRate: 0.92 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 280),
      node('server', 'media', 'Media Service', 400, 420, { replicas: 3 }),
      node('cache', 'meta-cache', 'Metadata Cache', 180, 570, { hitRate: 0.9 }),
      node('database', 'meta', 'Metadata DB', 180, 720),
      node('objectStorage', 'blobs', 'Object Storage', 620, 570),
    ],
    edges: [
      edge('c1', 'cdn'),
      edge('cdn', 'lb'),
      edge('lb', 'media'),
      edge('media', 'meta-cache'),
      edge('meta-cache', 'meta'),
      edge('media', 'blobs'),
    ],
  };
}

/** Write-heavy key-value workload on a leaderless NoSQL cluster. */
function nosqlKeyValue(): Preset {
  return {
    id: 'nosql-kv',
    name: 'Distributed Key-Value (Cassandra)',
    seed: 12,
    nodes: [
      node('client', 'c1', 'Devices', 400, 0, { baseRate: 3000 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 140),
      node('server', 'api', 'Ingest API', 400, 290, { serviceTimeMs: 10, concurrency: 8, replicas: 6 }),
      node('nosqlDb', 'kv', 'Events Store', 400, 450, { writeFraction: 0.7 }),
    ],
    edges: [edge('c1', 'lb'), edge('lb', 'api'), edge('api', 'kv')],
  };
}

/** Product search: queries hit the index; catalog changes reach it through a queue. */
function productSearch(): Preset {
  return {
    id: 'product-search',
    name: 'Product Search',
    seed: 13,
    nodes: [
      node('client', 'shoppers', 'Shoppers', 200, 0, { baseRate: 600 }),
      node('client', 'sellers', 'Sellers', 650, 0, { baseRate: 40 }),
      node('apiGateway', 'gw', 'API Gateway', 200, 140),
      node('server', 'search', 'Search Service', 200, 290, { serviceTimeMs: 20, replicas: 6 }),
      node('server', 'catalog', 'Catalog Service', 650, 140, { callMode: 'parallel' }),
      node('database', 'db', 'Catalog DB', 850, 290),
      node('messageQueue', 'q', 'Index Updates', 650, 290, { dequeueRate: 200 }),
      node('server', 'indexer', 'Indexer', 650, 440, { variant: 'worker', serviceTimeMs: 40 }),
      node('searchIndex', 'idx', 'Search Index', 400, 590, { writeFraction: 0.06, replicas: 6 }),
    ],
    edges: [
      edge('shoppers', 'gw'),
      edge('gw', 'search'),
      edge('search', 'idx'),
      edge('sellers', 'catalog'),
      edge('catalog', 'db'),
      edge('catalog', 'q'),
      edge('q', 'indexer'),
      edge('indexer', 'idx'),
    ],
  };
}

/** Social feed with fan-out on write: every post event reaches three consumer groups. */
function kafkaFanout(): Preset {
  return {
    id: 'kafka-fanout',
    name: 'Feed Fan-out with Kafka',
    seed: 14,
    nodes: [
      node('client', 'writers', 'Posting Users', 150, 0, { baseRate: 200 }),
      node('client', 'readers', 'Reading Users', 650, 0, { baseRate: 2000 }),
      node('server', 'post', 'Post Service', 150, 140, { replicas: 2 }),
      node('eventStream', 'events', 'Post Events', 150, 290, { partitions: 6, perPartitionRate: 100 }),
      node('server', 'fanout', 'Timeline Fan-out', 0, 440, { variant: 'worker', serviceTimeMs: 20, replicas: 3 }),
      node('server', 'notify', 'Notifier', 200, 440, { variant: 'worker', serviceTimeMs: 20 }),
      node('server', 'indexer', 'Search Indexer', 400, 440, { variant: 'worker', serviceTimeMs: 20 }),
      node('externalDependency', 'push', 'Push Provider', 200, 590, { variant: 'notifications', serviceTimeMs: 150, concurrency: 64, failureRate: 0.01, timeoutMs: 3000 }),
      node('searchIndex', 'idx', 'Post Search', 400, 590, { writeFraction: 1 }),
      node('loadBalancer', 'lb', 'Load Balancer', 650, 140),
      node('server', 'feed', 'Feed Service', 650, 290, { serviceTimeMs: 10, concurrency: 8, replicas: 4 }),
      node('cache', 'tl-cache', 'Timeline Cache', 650, 440, { hitRate: 0.9 }),
      node('nosqlDb', 'timelines', 'Timelines', 300, 740, { writeFraction: 0.5 }),
    ],
    edges: [
      edge('writers', 'post'),
      edge('post', 'events'),
      edge('events', 'fanout'),
      edge('events', 'notify'),
      edge('events', 'indexer'),
      edge('fanout', 'timelines'),
      edge('notify', 'push'),
      edge('indexer', 'idx'),
      edge('readers', 'lb'),
      edge('lb', 'feed'),
      edge('feed', 'tl-cache'),
      edge('tl-cache', 'timelines'),
    ],
  };
}

/**
 * RAG: a semantic cache in front of an orchestrator that, for each question,
 * embeds it, searches the vector index, reranks the chunks and calls the LLM
 * with them, in that order. Context = top-K (5) × chunk (300 tokens) + question.
 */
function ragPipeline(): Preset {
  return {
    id: 'rag-pipeline',
    name: 'RAG Pipeline',
    seed: 15,
    nodes: [
      node('client', 'users', 'Users', 400, 0, { baseRate: 20 }),
      node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 200 }),
      node('cache', 'semcache', 'Semantic Cache', 400, 260, { hitRate: 0.3 }),
      node('server', 'orch', 'RAG Orchestrator', 400, 400, { callMode: 'sequential', replicas: 2, serviceTimeMs: 15 }),
      node('embeddingModel', 'embed', 'Embedding Model', 0, 570),
      node('vectorDb', 'vectors', 'Vector DB', 260, 570, { vectorCount: 1_000_000 }),
      node('server', 'rerank', 'Reranker', 520, 570, { variant: 'reranker', serviceTimeMs: 120, concurrency: 8, replicas: 2, timeoutMs: 2000 }),
      node('llm', 'llm', 'LLM', 780, 570, { inputTokens: 1600, outputTokens: 300 }),
    ],
    edges: [
      edge('users', 'gw'),
      edge('gw', 'semcache'),
      edge('semcache', 'orch'),
      edge('orch', 'embed'),
      edge('orch', 'vectors'),
      edge('orch', 'rerank'),
      edge('orch', 'llm'),
    ],
  };
}

/** Semantic search: embed the query, search the index, then load the matching documents. */
function vectorSearch(): Preset {
  return {
    id: 'vector-search',
    name: 'Semantic Search',
    seed: 16,
    nodes: [
      node('client', 'users', 'Users', 400, 0, { baseRate: 300 }),
      node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
      node('server', 'search', 'Search API', 400, 270, { callMode: 'sequential', replicas: 3, serviceTimeMs: 10 }),
      node('embeddingModel', 'embed', 'Embedding Model', 100, 430, { inputTokens: 30 }),
      node('vectorDb', 'vectors', 'Vector DB', 400, 430, { vectorCount: 10_000_000, replicas: 3 }),
      node('nosqlDb', 'docs', 'Documents', 700, 430, { writeFraction: 0.02 }),
    ],
    edges: [edge('users', 'lb'), edge('lb', 'search'), edge('search', 'embed'), edge('search', 'vectors'), edge('search', 'docs')],
  };
}

/**
 * Tool-using agent: 60% of LLM responses ask for a tool and come back with
 * its result, so each request makes 1 / (1 - 0.6) = 2.5 LLM calls on average.
 */
function toolAgent(): Preset {
  return {
    id: 'tool-agent',
    name: 'Agent with Tools',
    seed: 17,
    nodes: [
      node('client', 'users', 'Users', 400, 0, { baseRate: 5 }),
      node('server', 'agent', 'Agent Runtime', 400, 140, { serviceTimeMs: 10, timeoutMs: 60000 }),
      node('llm', 'llm', 'LLM', 400, 290, { toolCallProbability: 0.6, inputTokens: 4000, outputTokens: 200, tpmLimit: 5_000_000, timeoutMs: 60000 }),
      node('server', 'search-tool', 'Web Search Tool', 150, 450, { serviceTimeMs: 400, failureRate: 0.01, timeoutMs: 5000 }),
      node('server', 'orders-tool', 'Orders API Tool', 650, 450, { serviceTimeMs: 80, timeoutMs: 5000 }),
    ],
    edges: [
      edge('users', 'agent'),
      edge('agent', 'llm'),
      edge('llm', 'search-tool'),
      edge('llm', 'orders-tool'),
      edge('search-tool', 'llm'),
      edge('orders-tool', 'llm'),
    ],
  };
}

export const PRESETS: Preset[] = [
  threeTier(),
  readHeavyCache(),
  eventDriven(),
  shardedStore(),
  microserviceMesh(),
  urlShortener(),
  ticketBooking(),
  chatMessaging(),
  socialFeed(),
  videoStreaming(),
  mediaCdn(),
  nosqlKeyValue(),
  productSearch(),
  kafkaFanout(),
  ragPipeline(),
  vectorSearch(),
  toolAgent(),
];

export function getPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
