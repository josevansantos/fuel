// The scale ties the simulated load to the statement's numbers. The simulated
// peak is the locked client's base rate times the highest multiplier of the
// load profile inside the evaluation window.

import { makeLoadProfile } from '../simulator/engine/scenarios';
import type { ChallengeScale, ChallengeSimulation } from './types';

/** Highest load multiplier the evaluation sees after warm-up (1 s steps). */
export function peakMultiplier(sim: Pick<ChallengeSimulation, 'load' | 'durationSec' | 'warmupSec'>): number {
  const profile = makeLoadProfile(sim.load.profile);
  const mult = sim.load.multiplier ?? 1;
  let peak = 0;
  for (let t = sim.warmupSec + 1; t <= sim.durationSec; t++) peak = Math.max(peak, profile.multiplierAt(t) * mult);
  return peak;
}

/** Simulated peak in req/s. */
export function simulatedPeak(sim: Pick<ChallengeSimulation, 'load' | 'durationSec' | 'warmupSec'>): number {
  return sim.load.baseRate * peakMultiplier(sim);
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** "1 req/s simulada = 100 redirecionamentos/s reais." */
export function scaleRatio(scale: ChallengeScale): string {
  return `1 req/s simulada = ${fmt(scale.realPerSimulated)} ${scale.unit} reais.`;
}

/** "Pico de 150.000 redirecionamentos/s (estimativa: …)." */
export function scalePeak(scale: ChallengeScale): string {
  return `Pico de ${fmt(scale.realPeak)} ${scale.unit} (${scale.peakSource}).`;
}
