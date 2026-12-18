import { describe, expect, it } from 'vitest';
import { advance, catchUp, formatClock, remainingMs, startClock, STAGE_MINUTES, STAGES } from '../stages';

const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);
const min = (m: number) => m * 60_000;

describe('interview stages', () => {
  it('starts at the requirements with 5 minutes', () => {
    const clock = startClock(T0);
    expect(clock).toMatchObject({ stage: 'requirements', stageStartedAt: T0, deadline: T0 + min(5) });
    expect(remainingMs(clock, T0 + min(1))).toBe(min(4));
  });

  it('runs 45 minutes over four timed stages and ends at the result', () => {
    expect(STAGES).toEqual(['requirements', 'estimates', 'design', 'deepDive', 'result']);
    expect(Object.values(STAGE_MINUTES).reduce((a, b) => a + b, 0)).toBe(45);
  });

  it('advances by hand, recording the time spent, and only forward', () => {
    let clock = advance(startClock(T0), T0 + min(2));
    expect(clock).toMatchObject({ stage: 'estimates', stageStartedAt: T0 + min(2), deadline: T0 + min(7), spentMs: { requirements: min(2) } });
    clock = advance(advance(advance(clock, T0 + min(3)), T0 + min(10)), T0 + min(11));
    expect(clock.stage).toBe('result');
    expect(clock.deadline).toBeNull();
    expect(clock.spentMs).toEqual({ requirements: min(2), estimates: min(1), design: min(7), deepDive: min(1) });
    // There is nothing after the result, and no way back.
    expect(advance(clock, T0 + min(20))).toBe(clock);
    expect(remainingMs(clock, T0 + min(20))).toBeNull();
  });

  it('never counts more than the stage lasts when the button comes late', () => {
    const clock = advance(startClock(T0), T0 + min(9));
    expect(clock.spentMs.requirements).toBe(min(5));
    expect(clock.stageStartedAt).toBe(T0 + min(5));
  });

  it('advances by itself when the time runs out', () => {
    const { clock, ended } = catchUp(startClock(T0), T0 + min(5));
    expect(ended).toEqual(['requirements']);
    expect(clock).toMatchObject({ stage: 'estimates', stageStartedAt: T0 + min(5), deadline: T0 + min(10) });
  });

  it('keeps the clock running while the tab is closed: a reload catches up from the deadlines', () => {
    // Closed during the requirements, reopened 20 minutes later: the
    // requirements and the estimates ran out, and the design started at the
    // estimates' deadline, with 15 of its 25 minutes left.
    const { clock, ended } = catchUp(startClock(T0), T0 + min(20));
    expect(ended).toEqual(['requirements', 'estimates']);
    expect(clock).toMatchObject({ stage: 'design', stageStartedAt: T0 + min(10) });
    expect(remainingMs(clock, T0 + min(20))).toBe(min(15));
    // An hour later everything is over.
    expect(catchUp(startClock(T0), T0 + min(60)).clock.stage).toBe('result');
  });

  it('changes nothing before a deadline', () => {
    const clock = startClock(T0);
    expect(catchUp(clock, T0 + min(4))).toEqual({ clock, ended: [] });
  });

  it('formats the timer as minutes and seconds, rounding up', () => {
    expect(formatClock(min(25))).toBe('25:00');
    expect(formatClock(59_001)).toBe('01:00');
    expect(formatClock(500)).toBe('00:01');
    expect(formatClock(0)).toBe('00:00');
  });
});
