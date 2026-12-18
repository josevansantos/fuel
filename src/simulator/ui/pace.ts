// How the editor turns wall-clock time into simulation ticks. The engine
// advances one simulated second per tick, so a speed of N means N ticks per
// real second. The screen redraws on a fixed cadence and each redraw runs as
// many ticks as are due: 100x cannot come from a shorter interval, because
// every frame repaints the whole canvas.

import { SIM_DT_SECONDS } from '../engine/constants';

/** Speeds offered as buttons; Infinity is "máx". */
export const SPEED_PRESETS = [0.25, 1, 2, 5, 100, Infinity] as const;
export const DEFAULT_SPEED = 2;
export const SPEED_MIN = 0.1;
export const SPEED_MAX = 1000;

/** Time between redraws while the simulation runs. */
export const FRAME_MS = 100;
/** Time a redraw may spend on ticks; the rest is left for painting and input. */
export const TICK_BUDGET_MS = 60;
/** A paused tab or a long stall counts as at most this much elapsed time. */
const MAX_ELAPSED_MS = 1000;

/**
 * Ticks due after `elapsedMs` at `speed`, given the fraction of a tick left
 * over from before (`credit`).
 */
export function ticksDue(credit: number, elapsedMs: number, speed: number): { ticks: number; credit: number } {
  if (speed === Infinity) return { ticks: Infinity, credit: 0 };
  const due = credit + (Math.min(elapsedMs, MAX_ELAPSED_MS) / 1000) * (speed / SIM_DT_SECONDS);
  // Ten steps of 0.1 add up to a hair under 1.
  const ticks = Math.floor(due + 1e-9);
  return { ticks, credit: Math.max(0, due - ticks) };
}

/**
 * Run up to `count` ticks, stopping when the time budget is spent, and return
 * the last one. Ticks that did not fit are dropped, not owed: a heavy design
 * runs slower than asked instead of freezing the page.
 */
export function runTicks<T>(tick: () => T, count: number, budgetMs = TICK_BUDGET_MS, now: () => number = () => performance.now()): T | undefined {
  const start = now();
  let last: T | undefined;
  for (let i = 0; i < count; i++) {
    last = tick();
    if (now() - start >= budgetMs) break;
  }
  return last;
}
