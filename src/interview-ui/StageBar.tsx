import { ArrowRight, CircleStop, Timer } from 'lucide-react';
import { formatClock, STAGES, WARNING_MS, type Stage } from '../interview/stages';

export const STAGE_NAME: Record<Stage, string> = {
  requirements: 'Requisitos',
  estimates: 'Estimativas',
  design: 'Desenho',
  deepDive: 'Aprofundamento',
  result: 'Resultado',
};

interface Props {
  stage: Stage;
  /** Milliseconds left in the stage; null at the result. */
  remaining: number | null;
  onAdvance: () => void;
  onQuit: () => void;
  /** While a stage change is being saved or the result computed. */
  busy?: boolean;
}

/**
 * The interview's progress: the stages, the time left and the only two ways
 * out of a stage, forward or quitting. The live region tells screen readers
 * when a stage starts and when one minute is left; the timer itself is not
 * announced every second.
 */
export default function StageBar({ stage, remaining, onAdvance, onQuit, busy = false }: Props) {
  const current = STAGES.indexOf(stage);
  const warning = remaining !== null && remaining <= WARNING_MS;
  const announcement = stage === 'result'
    ? 'Entrevista concluída.'
    : warning
      ? `Falta 1 minuto para o fim da etapa ${STAGE_NAME[stage]}.`
      : `Etapa: ${STAGE_NAME[stage]}.`;

  return (
    <section aria-label="Etapas da entrevista" className="tactical-panel p-3 flex flex-wrap items-center gap-3 justify-between">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs">
        {STAGES.map((s, i) => (
          <li
            key={s}
            aria-current={s === stage ? 'step' : undefined}
            className={`px-2 py-1 rounded-md border ${
              s === stage
                ? 'border-signal-cyan text-signal-cyan bg-signal-cyan/10'
                : i < current
                  ? 'border-tactical-border text-tactical-dim line-through'
                  : 'border-tactical-border text-tactical-label'
            }`}
          >
            {i + 1}. {STAGE_NAME[s]}
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">{announcement}</p>
      {stage !== 'result' && (
        <div className="flex items-center gap-2">
          <span
            role="timer"
            aria-label={`Tempo restante na etapa ${STAGE_NAME[stage]}`}
            className={`flex items-center gap-1.5 font-mono text-lg ${warning ? 'text-signal-amber' : 'text-tactical-text'}`}
          >
            <Timer className="w-4 h-4" aria-hidden /> {formatClock(remaining ?? 0)}
          </span>
          <button
            onClick={onAdvance}
            disabled={busy}
            className="px-3 py-1.5 text-sm rounded-md border border-signal-cyan text-signal-cyan bg-signal-cyan/10 hover:bg-signal-cyan/20 flex items-center gap-1.5 disabled:opacity-60"
          >
            Avançar <ArrowRight className="w-4 h-4" aria-hidden />
          </button>
          <button
            onClick={onQuit}
            disabled={busy}
            className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-signal-red flex items-center gap-1.5 disabled:opacity-60"
          >
            <CircleStop className="w-4 h-4" aria-hidden /> Encerrar entrevista
          </button>
        </div>
      )}
    </section>
  );
}
