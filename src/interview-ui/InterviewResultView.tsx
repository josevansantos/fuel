import { CircleCheck, CircleX } from 'lucide-react';
import { CHECK_NAME } from '../challenge-ui/EvaluationPanel';
import type { ChallengeSimulation } from '../challenges/types';
import type { EstimateGrade } from '../interview/estimate';
import type { InterviewResult, RunSummary } from '../interview/session';
import { formatClock, type InterviewClock, type TimedStage } from '../interview/stages';
import { formatMs, formatPercent, formatUsd } from '../pages/format';
import { STAGE_NAME } from './StageBar';

/** The grade in a few words, for lists. */
export const GRADE_SHORT: Record<EstimateGrade, string> = {
  close: 'boa',
  order: 'na ordem de grandeza',
  off: 'fora da ordem de grandeza',
  missing: 'sem resposta',
};

export const GRADE_TEXT: Record<EstimateGrade, string> = {
  close: 'Boa: até 2× do pico',
  order: 'Na ordem de grandeza: até 10× do pico',
  off: 'Fora da ordem de grandeza: mais de 10× do pico',
  missing: 'Sem resposta',
};

function Run({ title, detail, run, sim }: { title: string; detail?: string; run: RunSummary; sim: ChallengeSimulation }) {
  const Icon = run.passed ? CircleCheck : CircleX;
  const m = run.metrics;
  return (
    <section aria-label={title} className={`rounded-lg border p-4 ${run.passed ? 'border-signal-green/50 bg-signal-green/5' : 'border-signal-red/50 bg-signal-red/5'}`}>
      <h3 className={`flex items-center gap-2 font-semibold ${run.passed ? 'text-signal-green' : 'text-signal-red'}`}>
        <Icon className="w-5 h-5" aria-hidden /> {title}: {run.passed ? 'aprovado' : 'reprovado'}
      </h3>
      {detail && <p className="mt-1 text-sm text-tactical-dim">{detail}</p>}
      <ul className="mt-2 grid gap-1 text-xs text-tactical-text sm:grid-cols-3">
        <li>p95 {formatMs(m.p95Ms)} (meta ≤ {formatMs(sim.targets.p95Ms)})</li>
        <li>Sucesso {formatPercent(m.successRate, 2)} (meta ≥ {formatPercent(sim.targets.minSuccessRate)})</li>
        {sim.targets.budgetPerHour !== undefined && <li>Custo {formatUsd(m.costPerHour)} (meta ≤ {formatUsd(sim.targets.budgetPerHour)})</li>}
      </ul>
      {run.failed.length > 0 && (
        <p className="mt-2 text-xs text-signal-red">Reprovou em: {run.failed.map((id) => CHECK_NAME[id as keyof typeof CHECK_NAME] ?? id).join(', ')}.</p>
      )}
    </section>
  );
}

interface Props {
  result: InterviewResult;
  sim: ChallengeSimulation;
  question: string;
  unit: string;
  source: string;
  clock: InterviewClock;
}

/** The end of the interview: the two evaluations, the estimate and the time of each stage. */
export default function InterviewResultView({ result, sim, question, unit, source, clock }: Props) {
  const stages: TimedStage[] = ['requirements', 'estimates', 'design', 'deepDive'];
  const est = result.estimate;
  return (
    <div className="space-y-3">
      <Run title="Desenho" detail="O desenho do fim da etapa de desenho, no cenário do desafio." run={result.base} sim={sim} />
      <Run title="Aprofundamento" detail={question} run={result.followUp} sim={sim} />
      <section aria-label="Estimativa" className="rounded-lg border border-tactical-border p-4 text-sm">
        <h3 className="font-semibold text-tactical-text">Estimativa do pico: {GRADE_TEXT[est.grade]}</h3>
        <p className="mt-1 text-tactical-dim">
          Você estimou {est.given === null ? 'nada' : `${est.given.toLocaleString('pt-BR')} ${unit}`}; o pico é {est.answer.toLocaleString('pt-BR')} {unit} ({source}).
        </p>
      </section>
      <section aria-label="Tempo por etapa" className="rounded-lg border border-tactical-border p-4 text-sm">
        <h3 className="font-semibold text-tactical-text">Tempo por etapa</h3>
        <ul className="mt-1 grid gap-1 text-xs text-tactical-dim sm:grid-cols-4">
          {stages.map((s) => (
            <li key={s}>{STAGE_NAME[s]}: <span className="font-mono text-tactical-text">{formatClock(clock.spentMs[s] ?? 0)}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
