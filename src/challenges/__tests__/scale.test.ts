// The scale must agree with the load: the simulated peak times the scale
// factor lands on the peak the statement gives or implies. Five challenges
// contradicted their statements (e.g. 170 thousand transactions/s against
// the statement's 50 thousand) while the scale was free text.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { peakMultiplier, scalePeak, scaleRatio, simulatedPeak } from '../scale';

/** Rounding the factor to a readable number may move the peak this much. */
const TOLERANCE = 0.2;

describe.each(CHALLENGES.map((c) => [c.id, c] as const))('%s scale', (_id, c) => {
  const { scale } = c.simulation;

  it('maps the simulated peak onto the real peak', () => {
    const realFromSim = simulatedPeak(c.simulation) * scale.realPerSimulated;
    expect(Math.abs(realFromSim / scale.realPeak - 1), `${realFromSim} vs ${scale.realPeak}`).toBeLessThanOrEqual(TOLERANCE);
  });

  it('says where the peak comes from', () => {
    expect(scale.peakSource).toMatch(/^(enunciado|estimativa|suposição): /);
    expect(scale.realPerSimulated).toBeGreaterThan(0);
  });
});

describe('scale helpers', () => {
  it('reads the peak of each profile inside the evaluation window', () => {
    const base = { durationSec: 90, warmupSec: 10 };
    expect(peakMultiplier({ ...base, load: { profile: 'constant', baseRate: 1 } })).toBe(1);
    expect(peakMultiplier({ ...base, load: { profile: 'spike', baseRate: 1 } })).toBe(4);
    expect(peakMultiplier({ ...base, load: { profile: 'step', baseRate: 1 } })).toBe(4);
    expect(peakMultiplier({ ...base, load: { profile: 'ramp', baseRate: 1, multiplier: 0.5 } })).toBeCloseTo(1);
  });

  it('formats the ratio and the peak in Portuguese', () => {
    const scale = { realPerSimulated: 1.25, unit: 'pagamentos/s', realPeak: 1500, peakSource: 'enunciado: pico de 1.500 pagamentos/s' };
    expect(scaleRatio(scale)).toBe('1 req/s simulada = 1,25 pagamentos/s reais.');
    expect(scalePeak(scale)).toBe('Pico de 1.500 pagamentos/s (enunciado: pico de 1.500 pagamentos/s).');
  });
});
