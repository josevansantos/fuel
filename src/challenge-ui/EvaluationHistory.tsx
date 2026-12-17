import type { EvaluationDto } from '../api/types';
import type { DesignV2 } from '../simulator/ui/persistence';
import { formatMs, formatPercent, formatUsd } from '../pages/format';
import type { PendingEvaluation } from '../persistence/pendingEvaluations';

const SHOWN = 8;

interface Props {
  history: EvaluationDto[];
  /** Evaluations still waiting to reach the API, oldest first. */
  pending?: PendingEvaluation[];
  /** The challenge's version: rows evaluated against another one are marked. */
  currentVersion: number;
  /** Heading level: h3 inside the result panel, h2 on its own. */
  level?: 2 | 3;
  /** Put the canvas back to the design of an earlier evaluation. */
  onRestore?: (entry: HistoryEntry) => void;
  /** Overlay an earlier evaluation on the current result's charts. */
  onCompare?: (entry: HistoryEntry) => void;
}

/** An earlier evaluation whose design can be fetched: kept by the API (`evaluationId`) or still in the browser (`design`). */
export interface HistoryEntry {
  at: string;
  evaluationId?: number;
  design?: DesignV2;
}

interface Row {
  key: string;
  at: string;
  passed: boolean;
  metrics: EvaluationDto['metrics'];
  pending: boolean;
  /** Evaluated against an earlier version of the challenge (or before versions). */
  outdated: boolean;
  /** Set when the design of this evaluation was kept. */
  entry: HistoryEntry | null;
}

/** Earlier evaluations of the challenge, newest first. */
export default function EvaluationHistory({ history, pending = [], currentVersion, level = 3, onRestore, onCompare }: Props) {
  const outdated = (version: number | null | undefined) => version !== currentVersion;
  const rows: Row[] = [
    ...[...pending].reverse().map((p) => ({
      key: `pending-${p.clientId}`,
      at: p.queuedAt,
      passed: p.evaluation.passed,
      metrics: p.evaluation.metrics,
      pending: true,
      outdated: outdated(p.evaluation.challengeVersion),
      entry: p.evaluation.design ? { at: p.queuedAt, design: p.evaluation.design } : null,
    })),
    ...history.map((h) => ({
      key: `saved-${h.id}`,
      at: h.createdAt,
      passed: h.passed,
      metrics: h.metrics,
      pending: false,
      outdated: outdated(h.challengeVersion),
      entry: h.hasDesign ? { at: h.createdAt, evaluationId: h.id } : null,
    })),
  ].slice(0, SHOWN);
  if (rows.length === 0) return null;
  const hasActions = (onRestore || onCompare) && rows.some((r) => r.entry);
  const Heading = level === 2 ? 'h2' : 'h3';

  return (
    <section aria-label="Avaliações anteriores" className={level === 2 ? 'tactical-panel p-5' : 'mt-5'}>
      <Heading className="text-sm font-semibold text-tactical-text mb-2">Avaliações anteriores</Heading>
      <table className="w-full text-xs">
        <thead className="text-tactical-label text-left">
          <tr><th className="py-1 font-medium">Quando</th><th className="font-medium">Resultado</th><th className="font-medium">p95</th><th className="font-medium">Sucesso</th><th className="font-medium">Custo</th>{hasActions && <th className="font-medium"><span className="sr-only">Ações</span></th>}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-tactical-border text-tactical-dim">
              <td className="py-1">{new Date(r.at).toLocaleString('pt-BR')}</td>
              <td className={r.passed ? 'text-signal-green' : 'text-signal-red'}>
                {r.passed ? 'aprovado' : 'reprovado'}
                {r.pending && ' (aguardando envio)'}
                {r.outdated && ' (versão anterior do desafio)'}
              </td>
              <td className="font-mono">{formatMs(r.metrics.p95Ms)}</td>
              <td className="font-mono">{formatPercent(r.metrics.successRate, 2)}</td>
              <td className="font-mono">{formatUsd(r.metrics.costPerHour)}</td>
              {hasActions && (
                <td className="text-right whitespace-nowrap">
                  {r.entry && onCompare && (
                    <button
                      onClick={() => onCompare(r.entry!)}
                      aria-label={`Comparar com a avaliação de ${new Date(r.at).toLocaleString('pt-BR')}`}
                      className="px-1.5 py-0.5 text-signal-cyan hover:underline"
                    >
                      Comparar
                    </button>
                  )}
                  {r.entry && onRestore && (
                    <button
                      onClick={() => onRestore(r.entry!)}
                      aria-label={`Restaurar o desenho avaliado em ${new Date(r.at).toLocaleString('pt-BR')}`}
                      className="px-1.5 py-0.5 text-signal-cyan hover:underline"
                    >
                      Restaurar
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {pending.length > 0 && (
        <p className="text-[11px] text-signal-amber mt-2" role="status">
          {pending.length === 1
            ? 'Sem conexão com a API: uma avaliação está guardada neste navegador e será enviada assim que a API voltar.'
            : `Sem conexão com a API: ${pending.length} avaliações estão guardadas neste navegador e serão enviadas assim que a API voltar.`}
        </p>
      )}
    </section>
  );
}
