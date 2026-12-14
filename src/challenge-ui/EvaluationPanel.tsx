import { CheckCircle2, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { EvaluationDto } from '../api/types';
import type { ChallengeSimulation } from '../challenges/types';
import type { CheckResult, EvaluationResult } from '../evaluation/evaluate';
import { formatMs, formatPercent, formatUsd } from '../pages/format';

function useCheckLabel() {
  const { t } = useTranslation();
  return (check: CheckResult): { label: string; detail: string } => {
    switch (check.id) {
      case 'p95':
        return { label: 'Latência p95', detail: `${formatMs(check.value ?? 0)} (meta ≤ ${formatMs(check.target ?? 0)})` };
      case 'successRate':
        return { label: 'Taxa de sucesso', detail: `${formatPercent(check.value ?? 0, 2)} (meta ≥ ${formatPercent(check.target ?? 0)})` };
      case 'budget':
        return { label: 'Custo médio', detail: `${formatUsd(check.value ?? 0)} (meta ≤ ${formatUsd(check.target ?? 0)})` };
      case 'rules':
        return {
          label: 'Regras de arquitetura',
          detail: check.missing && check.missing.length > 0 ? check.missing.map((r) => t(`editor.game.rules.${r}`)).join('; ') : 'todas cumpridas',
        };
      case 'requiredKinds':
        return {
          label: 'Componentes exigidos',
          detail: check.missing && check.missing.length > 0 ? `faltando: ${check.missing.map((k) => t(`editor.kinds.${k}`)).join(', ')}` : 'todos presentes',
        };
    }
  };
}

interface Props {
  sim: ChallengeSimulation;
  result: EvaluationResult;
  history: EvaluationDto[];
}

/** Target-by-target result of an evaluation, with the run's time series. */
export default function EvaluationPanel({ sim, result, history }: Props) {
  const checkLabel = useCheckLabel();
  const series = result.series.map((p) => ({ ...p, success: p.successRate * 100 }));

  return (
    <section aria-label="Resultado da avaliação" className="tactical-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className={`flex items-center gap-2 text-lg font-bold ${result.passed ? 'text-signal-green' : 'text-signal-red'}`}>
          {result.passed ? <CheckCircle2 className="w-5 h-5" aria-hidden /> : <XCircle className="w-5 h-5" aria-hidden />}
          {result.passed ? 'Aprovado: todas as metas cumpridas' : 'Reprovado: ajuste o desenho e avalie de novo'}
        </h2>
        {result.bottlenecks.length > 0 && (
          <p className="text-xs text-signal-amber">Gargalos (100% de uso): {result.bottlenecks.join(', ')}</p>
        )}
      </div>

      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mb-5">
        {result.checks.map((check) => {
          const { label, detail } = checkLabel(check);
          return (
            <li key={check.id} className={`rounded-lg border p-3 ${check.passed ? 'border-signal-green/40 bg-signal-green/5' : 'border-signal-red/50 bg-signal-red/10'}`}>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-tactical-text">
                {check.passed ? <CheckCircle2 className="w-4 h-4 text-signal-green" aria-label="cumprida" /> : <XCircle className="w-4 h-4 text-signal-red" aria-label="não cumprida" />}
                {label}
              </div>
              <div className="text-xs text-tactical-dim mt-1">{detail}</div>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-4 lg:grid-cols-2">
        <figure>
          <figcaption className="text-xs text-tactical-label mb-1">Latência p95 por segundo (ms)</figcaption>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#323b4f" strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#a6b0c3" fontSize={11} unit="s" />
                <YAxis stroke="#a6b0c3" fontSize={11} width={48} />
                <Tooltip contentStyle={{ background: '#151821', border: '1px solid #323b4f', fontSize: 12 }} formatter={(v: number) => formatMs(v)} labelFormatter={(l) => `t = ${l} s`} />
                <ReferenceArea x1={0} x2={sim.warmupSec} fill="#a6b0c3" fillOpacity={0.08} />
                <ReferenceLine y={sim.targets.p95Ms} stroke="#6ee7c8" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="p95" name="p95" stroke="#56b6c8" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
        <figure>
          <figcaption className="text-xs text-tactical-label mb-1">Taxa de sucesso por segundo (%)</figcaption>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#323b4f" strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#a6b0c3" fontSize={11} unit="s" />
                <YAxis stroke="#a6b0c3" fontSize={11} width={48} domain={[0, 100]} />
                <Tooltip contentStyle={{ background: '#151821', border: '1px solid #323b4f', fontSize: 12 }} formatter={(v: number) => `${v.toFixed(2)}%`} labelFormatter={(l) => `t = ${l} s`} />
                <ReferenceArea x1={0} x2={sim.warmupSec} fill="#a6b0c3" fillOpacity={0.08} />
                <ReferenceLine y={sim.targets.minSuccessRate * 100} stroke="#6ee7c8" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="success" name="sucesso" stroke="#d9a441" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
      </div>
      <p className="text-[11px] text-tactical-label mt-2">
        A área cinza é o aquecimento, fora das metas. A linha tracejada é a meta. O p95 avaliado é o percentil 95 dos p95 de cada segundo após o aquecimento.
      </p>

      {history.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-tactical-text mb-2">Avaliações anteriores</h3>
          <table className="w-full text-xs">
            <thead className="text-tactical-label text-left">
              <tr><th className="py-1 font-medium">Quando</th><th className="font-medium">Resultado</th><th className="font-medium">p95</th><th className="font-medium">Sucesso</th><th className="font-medium">Custo</th></tr>
            </thead>
            <tbody>
              {history.slice(0, 8).map((h) => (
                <tr key={h.id} className="border-t border-tactical-border text-tactical-dim">
                  <td className="py-1">{new Date(h.createdAt).toLocaleString('pt-BR')}</td>
                  <td className={h.passed ? 'text-signal-green' : 'text-signal-red'}>{h.passed ? 'aprovado' : 'reprovado'}</td>
                  <td className="font-mono">{formatMs(h.metrics.p95Ms)}</td>
                  <td className="font-mono">{formatPercent(h.metrics.successRate, 2)}</td>
                  <td className="font-mono">{formatUsd(h.metrics.costPerHour)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
