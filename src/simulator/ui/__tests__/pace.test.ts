import { describe, expect, it } from 'vitest';
import { runTicks, ticksDue } from '../pace';

/** Ticks run over `seconds` of redraws every 100 ms. */
function ticksIn(seconds: number, speed: number): number {
  let credit = 0;
  let total = 0;
  for (let i = 0; i < seconds * 10; i++) {
    const due = ticksDue(credit, 100, speed);
    credit = due.credit;
    total += due.ticks;
  }
  return total;
}

describe('ticksDue', () => {
  it.each([[0.25, 5], [1, 20], [2, 40], [5, 100], [100, 2000]])('at %sx, 20 real seconds are %s simulated seconds', (speed, simulated) => {
    expect(ticksIn(20, speed)).toBe(simulated);
  });

  it('asks for as many ticks as fit at the top speed', () => {
    expect(ticksDue(0.5, 100, Infinity)).toEqual({ ticks: Infinity, credit: 0 });
  });

  it('does not replay the hours a suspended tab spent asleep', () => {
    expect(ticksDue(0, 3_600_000, 5).ticks).toBe(5);
  });
});

describe('runTicks', () => {
  it('returns the last tick', () => {
    let n = 0;
    expect(runTicks(() => ++n, 3, 1000, () => 0)).toBe(3);
  });

  it('stops when the time budget is spent', () => {
    let clock = 0;
    let n = 0;
    runTicks(() => { clock += 25; return ++n; }, Infinity, 60, () => clock);
    expect(n).toBe(3);
  });

  it('runs nothing when no tick is due', () => {
    expect(runTicks(() => 1, 0)).toBeUndefined();
  });
});
