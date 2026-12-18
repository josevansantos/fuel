// The estimates stage is graded with numbers: how many orders of magnitude
// the answer is from the challenge's own peak (`scale.realPeak`). No text is
// judged, so no LLM is needed.

import type { Challenge } from '../challenges';

export interface EstimateQuestion {
  id: 'peak';
  /** What is asked, e.g. "Pico de redirecionamentos/s". */
  label: string;
  unit: string;
  answer: number;
  /** Where the answer comes from, shown with the result. */
  source: string;
}

export type EstimateGrade = 'close' | 'order' | 'off' | 'missing';

export interface EstimateScore {
  grade: EstimateGrade;
  /** |log10(given / answer)|; null when nothing was given. */
  ordersOff: number | null;
}

/** Within 2×: a good estimate. */
const CLOSE = Math.log10(2);
/** Within 10×: the right order of magnitude. */
const ORDER = 1;

/** The questions of a challenge: its real peak, from the scale every challenge has. */
export function estimateQuestions(c: Challenge): EstimateQuestion[] {
  const { scale } = c.simulation;
  return [{ id: 'peak', label: `Pico de ${scale.unit}`, unit: scale.unit, answer: scale.realPeak, source: scale.peakSource }];
}

/** How far an answer is, in orders of magnitude, and what that is worth. */
export function scoreEstimate(given: number | null | undefined, answer: number): EstimateScore {
  if (given === null || given === undefined || !Number.isFinite(given) || given <= 0) return { grade: 'missing', ordersOff: null };
  const ordersOff = Math.abs(Math.log10(given / answer));
  return { ordersOff, grade: ordersOff <= CLOSE + 1e-9 ? 'close' : ordersOff <= ORDER + 1e-9 ? 'order' : 'off' };
}

const SUFFIXES: [RegExp, number][] = [
  [/^(bi|bilh(ão|ao|ões|oes)|b)$/, 1e9],
  [/^(mi|milh(ão|ao|ões|oes)|m)$/, 1e6],
  [/^(mil|k)$/, 1e3],
];

/**
 * A number as people type it: "150000", "150.000", "150 mil", "1,5 milhão",
 * "2k", "3M". Dots group thousands and the comma is the decimal mark, as in
 * Portuguese. Null when it is not a positive number.
 */
export function parseEstimate(text: string): number | null {
  const match = text.trim().toLowerCase().match(/^([\d.,\s]+)\s*([a-zãõ]*)$/u);
  if (!match) return null;
  const digits = match[1].replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const value = Number(digits);
  if (!Number.isFinite(value) || value <= 0 || digits === '') return null;
  const suffix = match[2];
  if (!suffix) return value;
  const found = SUFFIXES.find(([re]) => re.test(suffix));
  return found ? value * found[1] : null;
}
