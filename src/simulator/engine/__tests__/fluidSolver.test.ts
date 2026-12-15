import { describe, it, expect } from 'vitest';
import { Simulator } from '../simulator';
import { solveFlow } from '../fluidSolver';
import { buildTopology } from '../topology';
import { defaultsForKind, EdgeSpec, NodeConfig, NodeKind, SimConfig } from '../types';

function chain(kinds: NodeKind[], clientRate = 80): SimConfig {
  const nodes: NodeConfig[] = [
    { ...defaultsForKind('client', 'c', 'Client'), baseRate: clientRate },
  ];
  const edges: EdgeSpec[] = [];
  let prev = 'c';
  kinds.forEach((kind, i) => {
    const id = `n${i}`;
    nodes.push(defaultsForKind(kind, id, kind));
    edges.push({ id: `e${i}`, source: prev, target: id });
    prev = id;
  });
  return { nodes, edges, seed: 11, dtSeconds: 1, traceSamples: 300 };
}

function tickAll(cfg: SimConfig, ticks = 5) {
  const sim = new Simulator(cfg);
  let f = sim.tick();
  for (let i = 0; i < ticks; i++) f = sim.tick();
  return f;
}

describe('fluidSolver node kinds', () => {
  const kinds: NodeKind[] = [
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
  ];

  for (const kind of kinds) {
    it(`produces finite metrics for a ${kind}`, () => {
      const f = tickAll(chain([kind]));
      const m = f.nodeMetrics['n0'];
      expect(Number.isFinite(m.arrivalRate)).toBe(true);
      expect(Number.isFinite(m.utilization)).toBe(true);
      expect(m.utilization).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(f.system.p95)).toBe(true);
      expect(Number.isFinite(f.system.costPerHour)).toBe(true);
    });
  }

  it('flows traffic through a deep multi-kind chain', () => {
    const f = tickAll(chain(['loadBalancer', 'apiGateway', 'cache', 'server', 'replicatedDb']));
    expect(f.system.totalThroughput).toBeGreaterThan(0);
    expect(f.system.successRate).toBeGreaterThanOrEqual(0);
    expect(f.system.successRate).toBeLessThanOrEqual(1);
  });

  it('sheds load when a downstream node is tiny', () => {
    const cfg = chain(['server'], 600);
    cfg.nodes[1] = { ...defaultsForKind('server', 'n0', 'svc'), serviceTimeMs: 200, concurrency: 1, replicas: 1, queueCapacity: 5 };
    const f = tickAll(cfg);
    const m = f.nodeMetrics['n0'];
    expect(m.utilization).toBeGreaterThan(0);
    expect(f.system.totalThroughput).toBeLessThanOrEqual(f.system.offeredLoad + 1e-6);
  });
});

describe('external dependency quota', () => {
  // Bug: the default branch ignored rateLimit on external dependencies, so a
  // provider limited to 60 calls/min accepted any traffic.
  it('rejects the calls above the provider quota like a 429', () => {
    const cfg = chain(['externalDependency'], 50);
    cfg.nodes[1] = { ...cfg.nodes[1], rateLimit: 1 };
    const f = tickAll(cfg);
    expect(f.nodeMetrics['n0'].droppedRate).toBeGreaterThan(45);
    expect(f.system.successRate).toBeLessThan(0.1);
  });

  it('has no quota when rateLimit is unset or 0', () => {
    for (const rateLimit of [undefined, 0]) {
      const cfg = chain(['externalDependency'], 50);
      cfg.nodes[1] = { ...cfg.nodes[1], rateLimit };
      const f = tickAll(cfg);
      expect(f.nodeMetrics['n0'].droppedRate).toBe(0);
    }
  });
});

describe('async edges', () => {
  function withEdge(extra: EdgeSpec, targetPatch: Partial<NodeConfig> = {}): SimConfig {
    const cfg = chain(['server'], 100);
    cfg.nodes.push({ ...defaultsForKind(extra.target === 'x' ? 'externalDependency' : 'eventStream', extra.target, 'alvo'), ...targetPatch });
    cfg.edges.push(extra);
    return cfg;
  }

  // Limitation: every call was synchronous, so publishing an event put the
  // broker's latency and failures on the request path.
  it('carries one message per completed request without failing the caller', () => {
    const f = tickAll(withEdge({ id: 'ea', source: 'n0', target: 'x', async: true }, { failureRate: 1, serviceTimeMs: 400 }));
    const plain = tickAll(chain(['server'], 100));
    expect(f.edgeFlow['ea']).toBeCloseTo(f.nodeMetrics['n0'].throughput, 6);
    expect(f.system.successRate).toBeCloseTo(plain.system.successRate, 6);
    expect(f.system.p95).toBeLessThan(plain.system.p95 * 1.5 + 5);
  });

  it('the same edge as a normal call fails the caller', () => {
    const f = tickAll(withEdge({ id: 'es', source: 'n0', target: 'x' }, { failureRate: 1 }));
    expect(f.system.successRate).toBeLessThan(0.01);
  });

  // Limitation: a database could not feed a stream (CDC), so the outbox relay
  // had to be drawn as a second call from the service.
  it('treats database → broker as CDC: only committed writes, never on the path', () => {
    const cfg = chain(['database'], 100);
    cfg.nodes[1] = { ...cfg.nodes[1], writeFraction: 0.25 };
    cfg.nodes.push({ ...defaultsForKind('eventStream', 's', 'CDC'), failureRate: 1 });
    cfg.edges.push({ id: 'cdc', source: 'n0', target: 's' });
    const f = tickAll(cfg);
    expect(f.system.successRate).toBeGreaterThan(0.99);
    expect(f.edgeFlow['cdc']).toBeCloseTo(f.nodeMetrics['n0'].throughput * 0.25, 6);
  });
});

describe('forwardRatio', () => {
  // Limitation: an aggregator forwarded every click as its own write.
  it('forwards only a share of what an aggregator completes', () => {
    const cfg = chain(['server', 'database'], 100);
    cfg.nodes[1] = { ...cfg.nodes[1], forwardRatio: 0.01 };
    const f = tickAll(cfg);
    expect(f.nodeMetrics['n1'].arrivalRate).toBeCloseTo(f.nodeMetrics['n0'].throughput * 0.01, 6);
    expect(f.system.successRate).toBeGreaterThan(0.99);
  });
});

describe('retry equilibria', () => {
  function retried(load: number, retries: number): SimConfig {
    return {
      nodes: [
        { ...defaultsForKind('client', 'c', 'c'), baseRate: load, retry: { maxRetries: retries, backoffBaseMs: 10, jitter: true } },
        { ...defaultsForKind('server', 's', 's'), serviceTimeMs: 20, concurrency: 3, replicas: 1, timeoutMs: 200 },
      ],
      edges: [{ id: 'e', source: 'c', target: 's' }],
      seed: 3,
      dtSeconds: 1,
      traceSamples: 300,
    };
  }

  // Bug: every tick started from "everything fails", so a server with
  // capacity 150 req/s at 60 req/s and 2 client retries converged to 100%
  // failure, because 3 × 60 = 180 attempts would overload it.
  it('keeps a healthy design with retries on the healthy equilibrium', () => {
    const f = tickAll(retried(60, 2));
    expect(f.system.successRate).toBeGreaterThan(0.99);
    expect(f.edgeFlow['e']).toBeCloseTo(60, 0);
  });

  it('keeps a storm going after an outage while retries overload the node (metastable)', () => {
    const outage = (load: number) => {
      const sim = new Simulator(retried(load, 2));
      sim.setChaos([{ id: 'k', type: 'killNode', targetId: 's', startSec: 2, durationSec: 3 }]);
      let f = sim.tick();
      for (let i = 0; i < 12; i++) f = sim.tick();
      return f;
    };
    // 3 × 40 = 120 attempts fit in 150 req/s: the system recovers.
    expect(outage(40).system.successRate).toBeGreaterThan(0.99);
    // 3 × 60 = 180 attempts do not: the retries keep it down after the outage.
    expect(outage(60).system.successRate).toBeLessThan(0.5);
  });
});

describe('failure detection delay', () => {
  function balanced(detectionDelaySec?: number): Simulator {
    const sim = new Simulator({
      nodes: [
        { ...defaultsForKind('client', 'c', 'c'), baseRate: 100 },
        { ...defaultsForKind('loadBalancer', 'lb', 'lb'), strategy: 'leastConnections', detectionDelaySec },
        defaultsForKind('server', 'a', 'a'),
        defaultsForKind('server', 'b', 'b'),
      ],
      edges: [{ id: 'e0', source: 'c', target: 'lb' }, { id: 'ea', source: 'lb', target: 'a' }, { id: 'eb', source: 'lb', target: 'b' }],
      seed: 5,
      dtSeconds: 1,
      traceSamples: 300,
    });
    sim.setChaos([{ id: 'k', type: 'killNode', targetId: 'a', startSec: 5, durationSec: 20 }]);
    return sim;
  }
  const successAt = (sim: Simulator, ticks: number[]) => {
    const out: number[] = [];
    for (let t = 1; t <= Math.max(...ticks); t++) {
      const f = sim.tick();
      if (ticks.includes(t)) out.push(f.system.successRate);
    }
    return out;
  };

  // Limitation: least-connections dropped a dead target in the same tick,
  // so failover never cost a single request.
  it('keeps sending the dead target its share until the delay passes', () => {
    const [during, after] = successAt(balanced(5), [7, 14]);
    expect(during).toBeLessThan(0.6);
    expect(after).toBeGreaterThan(0.99);
  });

  it('detects at once without a delay, as before', () => {
    const [during] = successAt(balanced(), [7]);
    expect(during).toBeGreaterThan(0.99);
  });
});

describe('delivery of asynchronous work', () => {
  it('counts fire-and-forget calls to a failing service as undelivered, outside the success rate', () => {
    const f = tickAll({
      nodes: [
        { ...defaultsForKind('client', 'c', 'c'), baseRate: 50 },
        defaultsForKind('server', 'api', 'api'),
        { ...defaultsForKind('server', 'side', 'side'), failureRate: 0.5 },
      ],
      edges: [{ id: 'e1', source: 'c', target: 'api' }, { id: 'e2', source: 'api', target: 'side', async: true }],
      seed: 9,
      dtSeconds: 1,
      traceSamples: 300,
    });
    expect(f.system.successRate).toBeGreaterThan(0.99);
    expect(f.system.deliveryAttempted).toBeCloseTo(50, 0);
    expect(f.system.deliveryOk / f.system.deliveryAttempted).toBeCloseTo(0.5, 1);
  });
});

describe('replication between databases and per-edge writes', () => {
  // Limitation: an operation reached one region only; the writes it
  // replicated to the others never showed up as load there.
  it('applies each region’s own writes at the other region, without echoing them back', () => {
    const f = tickAll({
      nodes: [
        { ...defaultsForKind('client', 'ca', 'ca'), baseRate: 100 },
        { ...defaultsForKind('client', 'cb', 'cb'), baseRate: 100 },
        { ...defaultsForKind('nosqlDb', 'a', 'a'), writeFraction: 0.2 },
        { ...defaultsForKind('nosqlDb', 'b', 'b'), writeFraction: 0.2 },
      ],
      edges: [
        { id: 'ea', source: 'ca', target: 'a' },
        { id: 'eb', source: 'cb', target: 'b' },
        { id: 'ab', source: 'a', target: 'b' },
        { id: 'ba', source: 'b', target: 'a' },
      ],
      seed: 4,
      dtSeconds: 1,
      traceSamples: 300,
    });
    expect(f.edgeFlow['ab']).toBeCloseTo(20, 1);
    expect(f.edgeFlow['ba']).toBeCloseTo(20, 1);
    expect(f.nodeMetrics['a'].arrivalRate).toBeCloseTo(120, 1);
    expect(f.system.successRate).toBeGreaterThan(0.99);
  });

  // Limitation: a store had one write share for every caller, so a
  // write-only aggregator and a read-only API could not share a database.
  it('mixes the callers’ write shares at a store and keeps each caller’s latency', () => {
    const db = { ...defaultsForKind('replicatedDb', 'db', 'db'), replicaCount: 3, consistency: 'strong' as const, replicationLagMs: 40, writeFraction: 0.5 };
    const design = (readerWrites?: number): SimConfig => ({
      nodes: [
        { ...defaultsForKind('client', 'r', 'r'), baseRate: 50 },
        { ...defaultsForKind('client', 'w', 'w'), baseRate: 50 },
        db,
      ],
      edges: [
        { id: 'er', source: 'r', target: 'db', ...(readerWrites !== undefined ? { writeFraction: readerWrites } : {}) },
        { id: 'ew', source: 'w', target: 'db', ...(readerWrites !== undefined ? { writeFraction: 1 } : {}) },
      ],
      seed: 4,
      dtSeconds: 1,
      traceSamples: 2000,
    });
    // Same overall mix (50% writes) either way: the store's load is unchanged.
    const split = tickAll(design(0));
    const mixed = tickAll(design());
    expect(split.nodeMetrics['db'].utilization).toBeCloseTo(mixed.nodeMetrics['db'].utilization, 6);
    // The latency trace samples each caller's own mix: the readers never
    // wait for the 40 ms synchronous replication, the writers always do.
    const cfg = design(0);
    const result = solveFlow(cfg.nodes, cfg.edges, buildTopology(cfg.nodes, cfg.edges), {
      queueLengths: new Map(), breakerShed: new Map(), replicaOverride: new Map(), dtSeconds: 1,
    });
    expect(result.runtime.get('r')!.branches[0].writeFraction).toBe(0);
    expect(result.runtime.get('w')!.branches[0].writeFraction).toBe(1);
    expect(result.runtime.get('db')!.cfg.writeFraction).toBeCloseTo(0.5, 6);
  });
});
