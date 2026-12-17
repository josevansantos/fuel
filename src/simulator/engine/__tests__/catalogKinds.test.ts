import { describe, expect, it } from 'vitest';
import { solveFlow, type EngineState } from '../fluidSolver';
import { buildTopology, validateTopology } from '../topology';
import { traceLatency } from '../latencyTracer';
import { Rng } from '../rng';
import { defaultsForKind, nodeCapacity, type EdgeSpec, type NodeConfig, type NodeKind } from '../types';
import { isStrongQuorum, quorumFailProb } from '../distributedStore';
import { estimateHnsw, resolveDerived, vectorShardsPerReplica } from '../aiModels';
import { evaluateCompliance } from '../compliance';
import { estimateNodeCostPerHour } from '../costModel';
import { getPreset } from '../scenarios';
import { Simulator } from '../simulator';
import { validateDesignPayload } from '../designSchema';

// Behaviour of the kinds added for the system design catalog.

const node = (kind: NodeKind, id: string, changes: Partial<NodeConfig> = {}): NodeConfig => ({
  ...defaultsForKind(kind, id, id),
  timeoutMs: Infinity,
  ...changes,
});
const edge = (source: string, target: string): EdgeSpec => ({ id: `${source}-${target}`, source, target });
const state = (): EngineState => ({ queueLengths: new Map(), replicaOverride: new Map(), breakerShed: new Map(), dtSeconds: 1 });
const solve = (nodes: NodeConfig[], edges: EdgeSpec[]) => solveFlow(nodes, edges, buildTopology(nodes, edges), state());
const roundTripNode = (config: NodeConfig) => validateDesignPayload(JSON.parse(JSON.stringify({
  version: '2.0', seed: 1, profileType: 'constant', chaos: [],
  nodes: [{ id: config.id, position: { x: 0, y: 0 }, config }], edges: [],
}))).nodes[0].config;

describe('cdn', () => {
  it('answers hits at the edge and forwards only misses to the origin', () => {
    const nodes = [node('client', 'c', { baseRate: 1000 }), node('cdn', 'cdn', { hitRate: 0.9 }), node('server', 'origin', { replicas: 4 })];
    const result = solve(nodes, [edge('c', 'cdn'), edge('cdn', 'origin')]);
    expect(result.runtime.get('origin')!.arrival).toBeCloseTo(100, 0);
    expect(result.runtime.get('cdn')!.cacheHits).toBeCloseTo(900, 0);
  });

  it('fails its misses when there is no origin behind it', () => {
    const result = solve([node('client', 'c', { baseRate: 100 }), node('cdn', 'cdn', { hitRate: 0.8 })], [edge('c', 'cdn')]);
    expect(result.runtime.get('cdn')!.effFailProb).toBeCloseTo(0.2, 5);
  });

  it('needs a miss path to a database in challenge compliance, like a cache', () => {
    const nodes = [
      { id: 'c', kind: 'client' }, { id: 'cdn', kind: 'cdn' }, { id: 's', kind: 'server' }, { id: 'db', kind: 'database' },
    ];
    expect(evaluateCompliance(nodes, [edge('c', 'cdn'), edge('c', 's'), edge('s', 'db')]).violations).toContain('cache_miss_path');
    expect(evaluateCompliance(nodes, [edge('c', 'cdn'), edge('cdn', 's'), edge('s', 'db')]).ok).toBe(true);
  });

  it('is billed per request instead of per provisioned server', () => {
    const result = solve([node('client', 'c', { baseRate: 1000 }), node('cdn', 'cdn')], [edge('c', 'cdn')]);
    const cost = estimateNodeCostPerHour(result.runtime.get('cdn')!, 'aws');
    // 1000 req/s = 3.6M req/h at $0.75 per million.
    expect(cost).toBeCloseTo(2.7, 5);
  });
});

describe('objectStorage', () => {
  it('absorbs heavy load that would saturate a default database', () => {
    const load = 5000;
    const store = solve([node('client', 'c', { baseRate: load }), node('objectStorage', 's')], [edge('c', 's')]);
    const db = solve([node('client', 'c', { baseRate: load }), node('database', 'd')], [edge('c', 'd')]);
    expect(store.runtime.get('s')!.utilization).toBeLessThan(0.5);
    expect(db.runtime.get('d')!.utilization).toBeGreaterThan(1);
  });
});

describe('call modes (fan-out)', () => {
  const det = { latencyDistribution: 'deterministic' as const };
  const graph = (callMode: NodeConfig['callMode'], fail: [number, number] = [0, 0]) => {
    const nodes = [
      node('client', 'c', { baseRate: 10, ...det }),
      node('server', 'orch', { callMode, serviceTimeMs: 10, replicas: 4, ...det }),
      node('externalDependency', 'a', { serviceTimeMs: 30, failureRate: fail[0], concurrency: 64, ...det }),
      node('externalDependency', 'b', { serviceTimeMs: 50, failureRate: fail[1], concurrency: 64, ...det }),
    ];
    const edges = [edge('c', 'orch'), edge('orch', 'a'), edge('orch', 'b')];
    return { nodes, edges, result: solve(nodes, edges) };
  };
  const p50 = (result: ReturnType<typeof solve>) => traceLatency(result.runtime, new Rng(7), 400).system.p50;

  it('split sends each request to one downstream', () => {
    const { result } = graph('split');
    expect(result.edgeFlow.get('orch-a')).toBeCloseTo(5, 5);
    expect(result.edgeFlow.get('orch-b')).toBeCloseTo(5, 5);
  });

  it('parallel calls every downstream and waits for the slowest', () => {
    const { result } = graph('parallel');
    expect(result.edgeFlow.get('orch-a')).toBeCloseTo(10, 5);
    expect(result.edgeFlow.get('orch-b')).toBeCloseTo(10, 5);
    expect(p50(result)).toBeCloseTo(10 + 50, 5);
  });

  it('sequential adds the latencies of every call', () => {
    expect(p50(graph('sequential').result)).toBeCloseTo(10 + 30 + 50, 5);
  });

  it('fails a request when any call fails, and stops a sequence at the first failure', () => {
    const parallel = graph('parallel', [0.1, 0.2]).result;
    expect(parallel.runtime.get('orch')!.effFailProb).toBeCloseTo(1 - 0.9 * 0.8, 6);
    const sequential = graph('sequential', [0.1, 0]).result;
    expect(sequential.edgeFlow.get('orch-b')).toBeCloseTo(9, 4);
  });

  it('keeps system throughput at the offered load instead of counting every call', () => {
    const { result } = graph('parallel');
    const orch = result.runtime.get('orch')!;
    expect(orch.throughput).toBeCloseTo(10, 5);
  });

  it('falls back to split on a cycle and warns', () => {
    const nodes = [
      node('client', 'c', { baseRate: 10 }),
      node('server', 'orch', { callMode: 'parallel' }),
      node('server', 'tool'),
      node('database', 'db'),
    ];
    const edges = [edge('c', 'orch'), edge('orch', 'tool'), edge('tool', 'orch'), edge('orch', 'db')];
    const topo = buildTopology(nodes, edges);
    const result = solveFlow(nodes, edges, topo, state());
    expect(result.runtime.get('orch')!.fanOut).toBeUndefined();
    expect(validateTopology(nodes, edges, topo)).toContain('FANOUT_IN_CYCLE:orch');
  });
});

describe('nosqlDb (leaderless)', () => {
  const writeCapacity = (kind: NodeKind, size: number) =>
    nodeCapacity(kind === 'nosqlDb'
      ? node('nosqlDb', 'db', { replicas: size, writeFraction: 1 })
      : node('replicatedDb', 'db', { replicaCount: size, writeFraction: 1 }));

  it('scales write capacity with the cluster, unlike a single-primary database', () => {
    expect(writeCapacity('nosqlDb', 12)).toBeCloseTo(2 * writeCapacity('nosqlDb', 6), 5);
    expect(writeCapacity('replicatedDb', 12)).toBeCloseTo(writeCapacity('replicatedDb', 6), 5);
  });

  it('fails only when fewer than the quorum of replicas answer', () => {
    expect(quorumFailProb(3, 2, 0.1)).toBeCloseTo(0.028, 10);
    expect(quorumFailProb(3, 1, 0.1)).toBeCloseTo(0.001, 10);
    const db = node('nosqlDb', 'db', { failureRate: 0.1, writeFraction: 1, writeQuorum: 1 });
    expect(solve([node('client', 'c', { baseRate: 10 }), db], [edge('c', 'db')]).runtime.get('db')!.effFailProb).toBeCloseTo(0.001, 6);
  });

  it('answers writes faster when it waits for fewer acknowledgements', () => {
    const p99 = (writeQuorum: number) => {
      const nodes = [node('client', 'c', { baseRate: 10 }), node('nosqlDb', 'db', { writeFraction: 1, writeQuorum, latencyCv: 1 })];
      const result = solve(nodes, [edge('c', 'db')]);
      return traceLatency(result.runtime, new Rng(3), 2000).system.p99;
    };
    expect(p99(1)).toBeLessThan(p99(3));
  });

  it('reports read-your-writes only when R + W > N', () => {
    expect(isStrongQuorum(node('nosqlDb', 'db', { replicationFactor: 3, writeQuorum: 2, readQuorum: 2 }))).toBe(true);
    expect(isStrongQuorum(node('nosqlDb', 'db', { replicationFactor: 3, writeQuorum: 1, readQuorum: 1 }))).toBe(false);
  });

  it('counts as persistence in challenge compliance', () => {
    const nodes = [{ id: 'c', kind: 'client' }, { id: 's', kind: 'server' }, { id: 'kv', kind: 'nosqlDb' }];
    expect(evaluateCompliance(nodes, [edge('c', 's'), edge('s', 'kv')]).ok).toBe(true);
  });
});

describe('searchIndex (scatter-gather)', () => {
  const index = (shardCount: number) => node('searchIndex', 'idx', { shardCount, writeFraction: 0, latencyCv: 1 });

  it('pays every shard on each query, so more shards lower query capacity', () => {
    expect(nodeCapacity(index(6))).toBeCloseTo(nodeCapacity(index(3)) / 2, 5);
  });

  it('waits for the slowest shard, so more shards widen the tail', () => {
    const p99 = (shards: number) => {
      const result = solve([node('client', 'c', { baseRate: 5 }), index(shards)], [edge('c', 'idx')]);
      return traceLatency(result.runtime, new Rng(5), 2000).system.p99;
    };
    expect(p99(12)).toBeGreaterThan(p99(1));
  });
});

describe('eventStream (broadcast)', () => {
  it('delivers every event to each consumer group, unlike a queue that splits', () => {
    const consumers = (kind: NodeKind) => {
      const nodes = [
        node('client', 'c', { baseRate: 100 }),
        node(kind, 'b', kind === 'messageQueue' ? { dequeueRate: 1000 } : { partitions: 10, perPartitionRate: 100 }),
        node('server', 'g1'),
        node('server', 'g2'),
      ];
      const result = solve(nodes, [edge('c', 'b'), edge('b', 'g1'), edge('b', 'g2')]);
      return [result.edgeFlow.get('b-g1'), result.edgeFlow.get('b-g2')];
    };
    expect(consumers('eventStream')).toEqual([100, 100]);
    expect(consumers('messageQueue')).toEqual([50, 50]);
  });

  it('drains at partitions × per-partition rate and builds lag above it', () => {
    const nodes = [node('client', 'c', { baseRate: 500 }), node('eventStream', 's', { partitions: 3, perPartitionRate: 100 }), node('server', 'g')];
    const result = solve(nodes, [edge('c', 's'), edge('s', 'g')]);
    expect(result.runtime.get('s')!.throughput).toBe(300);
    expect(result.runtime.get('s')!.queue.queueLength).toBe(200);
    // Producers are acknowledged on append, so lag is not a request failure.
    expect(result.runtime.get('s')!.effFailProb).toBe(0);
  });
});

describe('AI components', () => {
  const ai = (kind: NodeKind, id: string, changes: Partial<NodeConfig> = {}) => resolveDerived(node(kind, id, changes));

  it('derives LLM latency from time to first token plus decoding', () => {
    const llm = ai('llm', 'llm', { ttftMs: 500, outputTokens: 200, tokensPerSec: 100 });
    expect(llm.serviceTimeMs).toBe(2500);
  });

  it('rejects requests above the tokens-per-minute quota as 429s', () => {
    // 600k TPM / 60 s / 1000 tokens per request = 10 req/s.
    const llm = ai('llm', 'llm', { tpmLimit: 600_000, inputTokens: 900, outputTokens: 100, concurrency: 128 });
    const result = solve([node('client', 'c', { baseRate: 25 }), llm], [edge('c', 'llm')]);
    const rt = result.runtime.get('llm')!;
    expect(rt.dropped).toBeCloseTo(15, 5);
    expect(rt.effFailProb).toBeCloseTo(0.6, 2);
  });

  it('loops through tools 1 / (1 - p) times on average', () => {
    const nodes = [
      node('client', 'c', { baseRate: 4 }),
      ai('llm', 'llm', { toolCallProbability: 0.6, tpmLimit: 0, concurrency: 128 }),
      node('server', 'tool', { replicas: 4 }),
    ];
    const result = solve(nodes, [edge('c', 'llm'), edge('llm', 'tool'), edge('tool', 'llm')]);
    expect(result.converged).toBe(true);
    expect(result.runtime.get('llm')!.arrival).toBeCloseTo(4 / (1 - 0.6), 0);
  });

  it('bills model APIs per admitted token', () => {
    const llm = ai('llm', 'llm', { inputTokens: 1000, outputTokens: 100, inputPricePerM: 3, outputPricePerM: 15, tpmLimit: 0 });
    const result = solve([node('client', 'c', { baseRate: 1 }), llm], [edge('c', 'llm')]);
    // (1000 × 3 + 100 × 15) / 1M = $0.0045 per request, 3600 requests per hour.
    expect(estimateNodeCostPerHour(result.runtime.get('llm')!, 'aws')).toBeCloseTo(16.2, 6);
  });

  it('sizes the vector index by memory and trades recall for latency with efSearch', () => {
    const small = ai('vectorDb', 'v', { efSearch: 16 });
    const large = ai('vectorDb', 'v', { efSearch: 256 });
    expect(large.serviceTimeMs).toBeGreaterThan(small.serviceTimeMs);
    expect(estimateHnsw({ vectors: 1e6, efSearch: 256, m: 16 }).recall)
      .toBeGreaterThan(estimateHnsw({ vectors: 1e6, efSearch: 16, m: 16 }).recall);
    // 100M × 768 dims × 4 bytes = 307 GB of vectors + 16 GB of graph links
    // (M = 16) = 323 GB → 11 machines of 32 GB per replica.
    expect(vectorShardsPerReplica(node('vectorDb', 'v', { vectorCount: 100_000_000 }))).toBe(11);
  });

  it('leaves every other kind untouched', () => {
    const server = node('server', 's');
    expect(resolveDerived(server)).toBe(server);
  });
});

describe('catalog presets', () => {
  const NEW_PRESETS = ['media-cdn', 'nosql-kv', 'product-search', 'kafka-fanout', 'rag-pipeline', 'vector-search', 'tool-agent'];

  it.each(NEW_PRESETS)('%s runs healthy at its default load', (id) => {
    const preset = getPreset(id)!;
    const sim = new Simulator({
      nodes: preset.nodes.map((n) => n.config),
      edges: preset.edges,
      seed: preset.seed,
      dtSeconds: 1,
      traceSamples: 500,
    });
    let frame = sim.tick();
    for (let i = 0; i < 20; i++) frame = sim.tick();
    const { system } = frame;
    for (const value of [system.p50, system.p99, system.successRate, system.costPerHour]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(system.successRate).toBeGreaterThan(0.95);
    expect(system.costPerHour).toBeGreaterThan(0);
    expect(system.warnings.filter((w) => w.startsWith('BOTTLENECK') || w === 'NOT_CONVERGED')).toEqual([]);
    // Every preset node is the kind and variant the palette would create.
    for (const { config } of preset.nodes) expect(roundTripNode(config)).toEqual(config);
  });
});
