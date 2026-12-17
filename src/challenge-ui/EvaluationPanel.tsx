import { CircleCheck, CircleX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { EvaluationDto } from '../api/types';
import type { ChallengeSimulation } from '../challenges/types';
import type { CheckResult, EvaluationResult } from '../evaluation/evaluate';
import type { StoryKind } from '../evaluation/explain';
import { formatMs, formatPercent, formatUsd } from '../pages/format';
import type { PendingEvaluation } from '../persistence/pendingEvaluations';
import EvaluationHistory from './EvaluationHistory';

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
      case 'delivery':
        return { label: 'Entrega assíncrona', detail: `${formatPercent(check.value ?? 0, 2)} (meta ≥ ${formatPercent(check.target ?? 0)})` };
      case 'deliveryP95':
        return { label: 'p95 até a entrega', detail: `${formatMs(check.value ?? 0)} (meta ≤ ${formatMs(check.target ?? 0)})` };
      case 'rules':
        return {
          label: 'Regras de arquitetura',
          detail: check.missing && check.missing.length > 0 ? check.missing.map((r) => t(`editor.rules.${r}`)).join('; ') : 'todas cumpridas',
        };
      case 'requiredKinds': {
        const kinds = (list: string[]) => list.map((k) => t(`editor.kinds.${k}`)).join(', ');
        const parts = [
          ...(check.missing && check.missing.length > 0 ? [`faltando: ${kinds(check.missing)}`] : []),
          ...(check.idle && check.idle.length > 0 ? [`sem tráfego: ${kinds(check.idle)}`] : []),
        ];
        return { label: 'Componentes exigidos', detail: parts.length > 0 ? parts.join('; ') : 'todos presentes e recebendo tráfego' };
      }
    }
  };
}

const STORY_TONE: Record<StoryKind, string> = {
  trigger: 'text-signal-cyan',
  saturate: 'text-signal-amber',
  amplify: 'text-signal-amber',
  latency: 'text-signal-red',
  fail: 'text-signal-red',
  recover: 'text-signal-green',
  stuck: 'text-signal-red',
};

interface Props {
  sim: ChallengeSimulation;
  result: EvaluationResult;
  history: EvaluationDto[];
  pending?: PendingEvaluation[];
}

/** Target-by-target result of an evaluation, with the run's time series. */
export default function EvaluationPanel({ sim, result, history, pending }: Props) {
  const checkLabel = useCheckLabel();
  const series = result.series.map((p) => ({ ...p, success: p.successRate * 100 }));

  return (
    <section aria-label="Resultado da avaliação" className="tactical-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className={`flex items-center gap-2 text-lg font-bold ${result.passed ? 'text-signal-green' : 'text-signal-red'}`}>
          {result.passed ? <CircleCheck className="w-5 h-5" aria-hidden /> : <CircleX className="w-5 h-5" aria-hidden />}
          {result.passed ? 'Aprovado: todas as metas cumpridas' : 'Reprovado: ajuste o desenho e avalie de novo'}
        </h2>
        {result.bottlenecks.length > 0 && (
          <p className="text-xs text-signal-amber">Gargalos (100% de uso): {result.bottlenecks.join(', ')}. Destacados no canvas.</p>
        )}
      </div>

      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mb-5">
        {result.checks.map((check) => {
          const { label, detail } = checkLabel(check);
          return (
            <li key={check.id} className={`rounded-lg border p-3 ${check.passed ? 'border-signal-green/40 bg-signal-green/5' : 'border-signal-red/50 bg-signal-red/10'}`}>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-tactical-text">
                {check.passed ? <CircleCheck className="w-4 h-4 text-signal-green" aria-label="cumprida" /> : <CircleX className="w-4 h-4 text-signal-red" aria-label="não cumprida" />}
                {label}
              </div>
              <div className="text-xs text-tactical-dim mt-1">{detail}</div>
            </li>
          );
        })}
      </ul>

      {result.story.length > 0 && (
        <section aria-labelledby="story-title" className="mb-5">
          <h3 id="story-title" className="text-sm font-semibold text-tactical-text mb-2">Por que aconteceu</h3>
          <ol className="space-y-1.5 text-xs" aria-label="Por que aconteceu">
            {result.story.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className={`font-mono shrink-0 w-12 text-right ${STORY_TONE[e.kind]}`}>{e.time} s</span>
                <span className="text-tactical-dim">{e.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <figure>
          <figcaption className="text-xs text-tactical-label mb-1">Latência p95 por segundo (ms)</figcaption>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#323b4f" strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#a6b0c3" fontSize={11} unit="s" />
                <YAxis stroke="#a6b0c3" fontSize={11} width={48} />
                <Tooltip contentStyle={{ background: '#151821', border: '1px solid #323b4f', fontSize: 12 }} formatter={(v) => formatMs(Number(v))} labelFormatter={(l) => `t = ${l} s`} />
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
                <Tooltip contentStyle={{ background: '#151821', border: '1px solid #323b4f', fontSize: 12 }} formatter={(v) => `${Number(v).toFixed(2)}%`} labelFormatter={(l) => `t = ${l} s`} />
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

      <EvaluationHistory history={history} pending={pending} currentVersion={sim.version} />
    </section>
  );
}
