import { CircleCheck, CircleX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { EvaluationDto } from '../api/types';
import type { ChallengeSimulation } from '../challenges/types';
import type { CheckResult, EvaluationPoint, EvaluationResult } from '../evaluation/evaluate';
import type { StoryKind, Trigger } from '../evaluation/explain';
import { MAX_MULTIPLIER, type LoadLimit } from '../evaluation/limit';
import { formatMs, formatPercent, formatUsd } from '../pages/format';
import type { PendingEvaluation } from '../persistence/pendingEvaluations';
import EvaluationHistory, { type HistoryEntry } from './EvaluationHistory';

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
  comparison?: Comparison | null;
  onRestore?: (entry: HistoryEntry) => void;
  onCompare?: (entry: HistoryEntry) => void;
  onStopComparing?: () => void;
  limit?: LimitState | null;
  onFindLimit?: () => void;
}

type ChartPoint = EvaluationPoint & {
  success: number;
  delivery: number | null;
  /** The compared evaluation, at the same second. */
  cmp_p95?: number;
  cmp_success?: number;
  cmp_costPerHour?: number;
  cmp_delivery?: number | null;
};

/** Where the "Quanto aguenta?" search is. */
export type LimitState = { status: 'running'; runs: number } | { status: 'done'; limit: LoadLimit };

/** How each check is named in sentences. */
export const CHECK_NAME: Record<CheckResult['id'], string> = {
  p95: 'latência p95',
  successRate: 'taxa de sucesso',
  budget: 'custo',
  delivery: 'entrega assíncrona',
  deliveryP95: 'p95 até a entrega',
  rules: 'regras de arquitetura',
  requiredKinds: 'componentes exigidos',
};

const times = (m: number) => `${m.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}×`;

function LimitSummary({ sim, state, onFindLimit }: { sim: ChallengeSimulation; state?: LimitState | null; onFindLimit?: () => void }) {
  if (!state) {
    return onFindLimit ? (
      <button onClick={onFindLimit} className="px-3 py-1.5 text-sm rounded-md border border-signal-cyan text-signal-cyan hover:bg-signal-cyan/10">
        Quanto aguenta?
      </button>
    ) : null;
  }
  if (state.status === 'running') {
    return <p role="status" className="text-xs text-tactical-dim">Procurando o limite: {state.runs} avaliações com mais carga…</p>;
  }
  const { limit } = state;
  const real = (m: number) => `${Math.round(sim.scale.realPeak * m).toLocaleString('pt-BR')} ${sim.scale.unit}`;
  return (
    <p role="status" className="text-sm text-tactical-text">
      {limit.breaksAt === null ? (
        <>Aguenta pelo menos <strong>{times(MAX_MULTIPLIER)}</strong> a carga do desafio (≈ {real(MAX_MULTIPLIER)} reais). A busca para aí.</>
      ) : (
        <>
          Aguenta até <strong>{times(limit.holds)}</strong> a carga do desafio (≈ {real(limit.holds)} reais). Com {times(limit.breaksAt)}, reprova em:{' '}
          {limit.failedChecks.map((c) => CHECK_NAME[c]).join(', ')}
          {limit.bottlenecks.length > 0 && <>; gargalo: {limit.bottlenecks.join(', ')}</>}.
        </>
      )}
    </p>
  );
}

/** An earlier evaluation overlaid on the charts. */
export interface Comparison {
  label: string;
  result: EvaluationResult;
}

/** A round top for the y axis: 27.500000000000004 would print as such. */
export function axisTop(v: number): number {
  return v >= 1 ? Math.ceil(v) : Math.ceil(v * 100) / 100;
}

/** One metric per simulated second, with the warm-up, the triggers and the target marked. */
function SeriesChart({ title, data, dataKey, color, target, sim, triggers, format, domain, compared = false }: {
  title: string;
  data: ChartPoint[];
  dataKey: 'p95' | 'success' | 'costPerHour' | 'delivery';
  color: string;
  target?: number;
  sim: ChallengeSimulation;
  triggers: Trigger[];
  format: (v: number) => string;
  domain?: [number, number];
  compared?: boolean;
}) {
  if (data.every((p) => p[dataKey] === null) && !(compared && data.some((p) => p[`cmp_${dataKey}`] != null))) {
    return (
      <figure>
        <figcaption className="text-xs text-tactical-label mb-1">{title}</figcaption>
        <p className="h-48 flex items-center justify-center text-xs text-tactical-dim border border-dashed border-tactical-border rounded-md">
          Nenhuma mensagem assíncrona nesta execução: o desenho não usa filas, streams nem chamadas sem esperar resposta.
        </p>
      </figure>
    );
  }
  return (
    <figure>
      <figcaption className="text-xs text-tactical-label mb-1">{title}</figcaption>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#323b4f" strokeDasharray="3 3" />
            <XAxis dataKey="time" stroke="#a6b0c3" fontSize={11} unit="s" />
            <YAxis stroke="#a6b0c3" fontSize={11} width={48} domain={domain ?? [0, (max: number) => axisTop(Math.max(max, (target ?? 0) * 1.1))]} />
            <Tooltip contentStyle={{ background: '#151821', border: '1px solid #323b4f', fontSize: 12 }} formatter={(v) => format(Number(v))} labelFormatter={(l) => `t = ${l} s`} />
            <ReferenceArea x1={0} x2={sim.warmupSec} fill="#a6b0c3" fillOpacity={0.08} />
            {triggers.map((t) => (
              <ReferenceArea key={`${t.time}-${t.text}`} x1={t.time} x2={t.until ?? t.time + 1} fill="#d9a441" fillOpacity={0.12} />
            ))}
            {target !== undefined && <ReferenceLine y={target} stroke="#6ee7c8" strokeDasharray="4 4" />}
            <Line type="monotone" dataKey={dataKey} name="atual" stroke={color} dot={false} isAnimationActive={false} connectNulls={false} />
            {compared && (
              <Line type="monotone" dataKey={`cmp_${dataKey}`} name="comparada" stroke="#a6b0c3" strokeDasharray="3 3" dot={false} isAnimationActive={false} connectNulls={false} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Target-by-target result of an evaluation, with the run's time series. */
export default function EvaluationPanel({ sim, result, history, pending, comparison, onRestore, onCompare, onStopComparing, limit, onFindLimit }: Props) {
  const checkLabel = useCheckLabel();
  const before = comparison?.result.series;
  const series: ChartPoint[] = result.series.map((p, i) => {
    const b = before?.[i];
    return {
      ...p,
      success: p.successRate * 100,
      delivery: p.deliveryRate === null ? null : p.deliveryRate * 100,
      ...(b ? { cmp_p95: b.p95, cmp_success: b.successRate * 100, cmp_costPerHour: b.costPerHour, cmp_delivery: b.deliveryRate === null ? null : b.deliveryRate * 100 } : {}),
    };
  });
  const compared = !!comparison;
  const showDelivery = sim.targets.minDeliveryRate !== undefined || result.series.some((p) => p.deliveryRate !== null);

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

      {result.passed && (limit || onFindLimit) && (
        <section aria-label="Quanto aguenta" className="mb-5 rounded-md border border-tactical-border p-3">
          <LimitSummary sim={sim} state={limit} onFindLimit={onFindLimit} />
        </section>
      )}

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

      {comparison && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-tactical-border bg-tactical-raised px-3 py-2 text-xs text-tactical-dim">
          <span>
            Comparando com a avaliação de {comparison.label} (linha cinza tracejada):{' '}
            {comparison.result.passed ? 'aprovada' : 'reprovada'}, p95 {formatMs(comparison.result.metrics.p95Ms)}, sucesso{' '}
            {formatPercent(comparison.result.metrics.successRate, 2)}, custo {formatUsd(comparison.result.metrics.costPerHour)}.
          </span>
          {onStopComparing && (
            <button onClick={onStopComparing} className="text-signal-cyan hover:underline">Parar de comparar</button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <SeriesChart title="Latência p95 por segundo (ms)" data={series} dataKey="p95" color="#56b6c8" target={sim.targets.p95Ms} sim={sim} triggers={result.triggers} compared={compared} format={(v) => formatMs(v)} />
        <SeriesChart title="Taxa de sucesso por segundo (%)" data={series} dataKey="success" color="#d9a441" target={sim.targets.minSuccessRate * 100} sim={sim} triggers={result.triggers} compared={compared} format={(v) => `${v.toFixed(2)}%`} domain={[0, 100]} />
        <SeriesChart title="Custo por segundo (US$/h)" data={series} dataKey="costPerHour" color="#a78bfa" target={sim.targets.budgetPerHour} sim={sim} triggers={result.triggers} compared={compared} format={(v) => formatUsd(v)} />
        {showDelivery && (
          <SeriesChart title="Entrega assíncrona por segundo (%)" data={series} dataKey="delivery" color="#6ee7c8" target={sim.targets.minDeliveryRate !== undefined ? sim.targets.minDeliveryRate * 100 : undefined} sim={sim} triggers={result.triggers} compared={compared} format={(v) => `${v.toFixed(2)}%`} domain={[0, 100]} />
        )}
      </div>
      <p className="text-[11px] text-tactical-label mt-2">
        A área cinza é o aquecimento, fora das metas. As faixas âmbar marcam o que o cenário faz de propósito (pico de carga, falhas programadas). A linha tracejada é a meta. O p95 avaliado é o percentil 95 dos p95 de cada segundo após o aquecimento.
      </p>

      <EvaluationHistory history={history} pending={pending} currentVersion={sim.version} onRestore={onRestore} onCompare={onCompare} />
    </section>
  );
}
