import { describe, expect, it } from 'vitest';
import { getChallenge } from '../../challenges';
import { estimateQuestions, parseEstimate, scoreEstimate } from '../estimate';

describe('estimate questions', () => {
  it('asks for the real peak in the challenge\'s own unit', () => {
    const c = getChallenge('desafio-encurtador-urls')!;
    expect(estimateQuestions(c)).toEqual([
      { id: 'peak', label: 'Pico de redirecionamentos/s', unit: 'redirecionamentos/s', answer: 150_000, source: c.simulation.scale.peakSource },
    ]);
  });
});

describe('scoreEstimate', () => {
  it('grades by orders of magnitude: within 2× is close, within 10× is the right order', () => {
    expect(scoreEstimate(150_000, 150_000)).toEqual({ grade: 'close', ordersOff: 0 });
    expect(scoreEstimate(300_000, 150_000).grade).toBe('close');
    expect(scoreEstimate(75_000, 150_000).grade).toBe('close');
    expect(scoreEstimate(400_000, 150_000).grade).toBe('order');
    expect(scoreEstimate(15_000, 150_000).grade).toBe('order');
    expect(scoreEstimate(10_000, 150_000).grade).toBe('off');
    expect(scoreEstimate(2_000_000, 150_000).grade).toBe('off');
  });

  it('is symmetric: too high and too low by the same factor score the same', () => {
    expect(scoreEstimate(1500, 150)!.ordersOff).toBeCloseTo(scoreEstimate(15, 150)!.ordersOff!);
  });

  it('marks a blank or impossible answer as missing', () => {
    for (const given of [null, undefined, 0, -5, Number.NaN]) expect(scoreEstimate(given, 100)).toEqual({ grade: 'missing', ordersOff: null });
  });
});

describe('parseEstimate', () => {
  it('reads numbers the way people type them in Portuguese', () => {
    expect(parseEstimate('150000')).toBe(150_000);
    expect(parseEstimate('150.000')).toBe(150_000);
    expect(parseEstimate(' 150 mil ')).toBe(150_000);
    expect(parseEstimate('1,5 milhão')).toBe(1_500_000);
    expect(parseEstimate('2 milhões')).toBe(2_000_000);
    expect(parseEstimate('2k')).toBe(2000);
    expect(parseEstimate('3M')).toBe(3_000_000);
    expect(parseEstimate('1 bi')).toBe(1e9);
  });

  it('rejects what is not a positive number', () => {
    for (const text of ['', 'muito', '0', '-3', '12 dúzias', '1,2,3x']) expect(parseEstimate(text), text).toBeNull();
  });
});
