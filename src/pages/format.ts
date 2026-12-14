// Display helpers shared by the pages.

export function formatMs(ms: number): string {
  if (ms >= 10_000) return `${(ms / 1000).toFixed(0)} s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatPercent(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

export function formatUsd(perHour: number): string {
  return `US$ ${perHour.toFixed(perHour >= 100 ? 0 : 2)}/h`;
}

export function formatRate(rps: number): string {
  return `${rps.toLocaleString('pt-BR')} req/s`;
}

export const PROFILE_LABEL: Record<string, string> = {
  constant: 'Constante',
  ramp: 'Rampa (0,2× a 2× em 60 s)',
  spike: 'Pico (4× entre 20 s e 30 s)',
  diurnal: 'Ciclo diário (0,3× a 1,7×)',
  step: 'Degraus (+1× a cada 30 s)',
};

export const DIFFICULTY_TONE: Record<string, string> = {
  Fácil: 'text-signal-green border-signal-green/40',
  Médio: 'text-signal-amber border-signal-amber/40',
  Difícil: 'text-signal-red border-signal-red/40',
};
