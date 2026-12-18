import { describe, expect, it } from 'vitest';
import { Simulator } from '../../engine/simulator';
import { makeLoadProfile } from '../../engine/scenarios';
import { defaultsForKind } from '../../engine/types';
import { LOAD_PRESETS, baseLoad, multiplierFor, totalLoad } from '../totalLoad';

const client = { ...defaultsForKind('client', 'c', 'Clientes'), baseRate: 120 };
const cron = { ...defaultsForKind('server', 'job', 'Job'), cronEnabled: true, cronRate: 30 };
const idle = { ...defaultsForKind('server', 's', 'API'), cronEnabled: false, cronRate: 500 };

describe('total load', () => {
  it('adds up clients and the crons that are on', () => {
    expect(baseLoad([client, cron, idle])).toBe(150);
  });

  // The number on the control is the traffic the engine offers.
  it.each([...LOAD_PRESETS])('at %s req/s the engine offers that much, in the same proportion', (target) => {
    const multiplier = multiplierFor(baseLoad([client, cron, idle]), target)!;
    const sim = new Simulator({ nodes: [client, cron, idle], edges: [{ id: 'e', source: 'c', target: 's' }], seed: 1, dtSeconds: 1, traceSamples: 20 });
    sim.setProfile({ ...makeLoadProfile('constant'), multiplierAt: () => multiplier });
    const frame = sim.tick();
    expect(frame.system.offeredLoad).toBeCloseTo(target, 4);
    expect(frame.nodeMetrics.c.arrivalRate / target).toBeCloseTo(0.8, 2);
    expect(totalLoad(150, multiplier)).toBe(target);
  });

  it('has no multiplier when nothing generates traffic', () => {
    expect(multiplierFor(baseLoad([idle]), 100)).toBeNull();
  });
});
