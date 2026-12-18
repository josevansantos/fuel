// Numbers typed by hand in the simulation controls: "2,5", "10k", "1M",
// "1.000 req/s", "5x".

const SUFFIX: Record<string, number> = { '': 1, k: 1e3, mil: 1e3, m: 1e6, mi: 1e6 };

/** The number in `text`, or null when it is not one. */
export function parseAmount(text: string): number | null {
  const clean = text.trim().toLowerCase().replace(/\s+/g, '').replace(/(x|rps|req\/s|\/s)$/, '');
  const match = /^(\d+(?:[.,]\d+)*|[.,]\d+)(k|mil|mi|m)?$/.exec(clean);
  if (!match) return null;
  let digits = match[1];
  // In Portuguese "1.000" is a thousand; "0.25" and "2.5" are still decimals.
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(digits)) digits = digits.replaceAll('.', '');
  const value = Number(digits.replace(',', '.')) * SUFFIX[match[2] ?? ''];
  return Number.isFinite(value) ? value : null;
}

export function formatAmount(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}
