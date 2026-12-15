import { describe, it, expect } from 'vitest';
import { Simulator } from '../simulator';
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
