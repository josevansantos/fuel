import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount } from '../amount';

describe('parseAmount', () => {
  it.each([
    ['10', 10], ['2,5', 2.5], ['2.5', 2.5], ['0.250', 0.25], [',5', 0.5],
    ['5x', 5], ['10 req/s', 10], ['10 rps', 10],
    ['10k', 10_000], ['1,5k', 1500], ['2 mil', 2000], ['1M', 1_000_000], ['1.000', 1000], ['1.000.000 req/s', 1_000_000],
  ])('reads %s as %s', (text, value) => {
    expect(parseAmount(text)).toBe(value);
  });

  it.each(['', 'abc', '-5', '1e9', '5 bananas', 'máx'])('does not read %j', (text) => {
    expect(parseAmount(text)).toBeNull();
  });

  it('reads back what the fields show', () => {
    for (const value of [0.25, 1, 100, 1000, 12_345.5, 1_000_000]) expect(parseAmount(formatAmount(value))).toBe(value);
  });
});
