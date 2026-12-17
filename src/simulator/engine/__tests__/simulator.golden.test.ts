import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Simulator } from '../simulator';
import { makeLoadProfile, type ChaosEvent, type LoadProfileType } from '../scenarios';
import { SIM_DT_SECONDS, SIM_TRACE_SAMPLES } from '../constants';
import type { EdgeSpec, NodeConfig, SimulationFrame } from '../types';

// Golden fixtures lock the engine's numbers: the same design with the same
// seed must reproduce them exactly. They change only with an intentional,
// documented change in engine behavior (AGENTS.md).

interface GoldenFixture {
  id: string;
  description: string;
  architecture: {
    nodes: { id: string; config: NodeConfig }[];
    edges: EdgeSpec[];
  };
  seed: number;
  loadProfile: { type: LoadProfileType };
  chaosEvents: ChaosEvent[];
  tickCount: number;
  expected: {
    finalP50: number;
    finalP95: number;
    finalP99: number;
    finalThroughput: number;
  };
}

const FIXTURE_DIR = resolve(import.meta.dirname, '../__fixtures__/golden');

function loadFixture(name: string): GoldenFixture {
  return JSON.parse(readFileSync(resolve(FIXTURE_DIR, `${name}.json`), 'utf8')) as GoldenFixture;
}

function runFixture(fx: GoldenFixture): SimulationFrame {
  const sim = new Simulator({
    // The node's outer id is the one edges use.
    nodes: fx.architecture.nodes.map((n) => ({ ...n.config, id: n.id })),
    edges: fx.architecture.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    })),
    seed: fx.seed,
    dtSeconds: SIM_DT_SECONDS,
    traceSamples: SIM_TRACE_SAMPLES,
  });
  sim.setProfile(makeLoadProfile(fx.loadProfile.type));
  sim.setChaos(fx.chaosEvents);
  let frame: SimulationFrame | undefined;
  for (let tick = 1; tick <= fx.tickCount; tick++) frame = sim.tick();
  return frame!;
}

describe('simulator golden fixtures', () => {
  it('matches the three-tier constant 30s baseline', () => {
    const fx = loadFixture('three-tier-constant-30s');
    const frame = runFixture(fx);

    expect(frame.system.p50).toBe(fx.expected.finalP50);
    expect(frame.system.p95).toBe(fx.expected.finalP95);
    expect(frame.system.p99).toBe(fx.expected.finalP99);
    expect(frame.system.totalThroughput).toBe(fx.expected.finalThroughput);

    // Independent behavioral checks justify the baseline: 120 req/s split
    // equally across the application tier, then recombine at the database.
    expect(frame.nodeMetrics.s1.arrivalRate).toBeCloseTo(60, 10);
    expect(frame.nodeMetrics.s2.arrivalRate).toBeCloseTo(60, 10);
    expect(frame.nodeMetrics.db.arrivalRate).toBeCloseTo(120, 10);
    expect(frame.system.totalThroughput).toBeCloseTo(frame.system.offeredLoad, 10);
    expect(frame.system.successRate).toBeCloseTo(1, 12);
    expect(frame.system.warnings).toEqual([]);
    expect(frame.system.p95).toBeGreaterThan(frame.system.p50);
    expect(frame.system.p99).toBeGreaterThan(frame.system.p95);
  });

  it('is deterministic across repeated runs', () => {
    const fx = loadFixture('three-tier-constant-30s');
    expect(runFixture(fx)).toEqual(runFixture(fx));
  });
});
