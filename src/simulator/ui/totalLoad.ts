// The "Carga" control: one number for all the traffic entering the design.
// It sets the design's `profileMultiplier`, so every source (clients and cron
// services) keeps its share and the rates typed in the inspector stay as they are.

import type { NodeConfig } from '../engine/types';

/** Loads offered as buttons, in req/s. */
export const LOAD_PRESETS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000] as const;
export const LOAD_MAX = 10_000_000;

/** Traffic the design's sources generate at multiplier 1, before the load profile. */
export function baseLoad(configs: readonly NodeConfig[]): number {
  return configs.reduce((sum, c) => {
    if (c.kind === 'client') return sum + (c.baseRate ?? 0);
    return c.cronEnabled ? sum + (c.cronRate ?? 0) : sum;
  }, 0);
}

/** Total load for a multiplier, without floating-point noise (1000, not 1000.0000000001). */
export function totalLoad(base: number, multiplier: number): number {
  return Number((base * multiplier).toPrecision(10));
}

/** Multiplier that makes the sources add up to `target`; null when nothing generates traffic. */
export function multiplierFor(base: number, target: number): number | null {
  return base > 0 ? target / base : null;
}
