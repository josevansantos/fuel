import { ArrowLeft, ArrowRight, BookOpenCheck, LoaderCircle, CirclePlay, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import type { EvaluationDto } from '../api/types';
import ChallengeBrief from '../challenge-ui/ChallengeBrief';
import EvaluationHistory from '../challenge-ui/EvaluationHistory';
import type { HistoryEntry } from '../challenge-ui/EvaluationHistory';
import EvaluationPanel, { type Comparison, type LimitState } from '../challenge-ui/EvaluationPanel';
import { findLoadLimit } from '../evaluation/limit';
import ReferenceDialog from '../challenge-ui/ReferenceDialog';
import { getChallenge, nextInTrack } from '../challenges';
import { FIXED_SERVICE_TIMES } from '../challenges/fixedServiceTimes';
import { resolveChaos, starterDesign, toChallengeDesign } from '../challenges/graph';
import { STARTER_CLIENT_ID } from '../challenges/types';
import { designHash } from '../evaluation/designHash';
import { evaluateDesignAsync, type EvaluationResult } from '../evaluation/evaluate';
import { clearDraft, newerDesign, readDraft, useAutosave, type SaveStatus } from '../persistence/autosave';
import { usePendingEvaluations } from '../persistence/pendingEvaluations';
import SimulatorEditor from '../simulator/SimulatorEditor';
import type { DesignV2 } from '../simulator/ui/persistence';
import NotFoundPage from './NotFoundPage';

const SAVE_LABEL: Record<SaveStatus, string> = {
  idle: '',
  pending: 'Alterações não salvas…',
  saving: 'Salvando…',
  saved: 'Salvo',
  offline: 'Sem conexão com a API: salvo neste navegador, tentando de novo',
};

export default function ChallengePage() {
  const { id = '' } = useParams();
  const challenge = getChallenge(id);
  if (!challenge) return <NotFoundPage />;
  // Remount per challenge so the editor hydrates from the right design.
  return <ChallengeWorkspace key={challenge.id} challengeId={challenge.id} />;
}

function ChallengeWorkspace({ challengeId }: { challengeId: string }) {
  const challenge = getChallenge(challengeId)!;
  const sim = challenge.simulation;
  const next = nextInTrack(challengeId);
  const [initial, setInitial] = useState<DesignV2 | null>(null);
  const [design, setDesign] = useState<DesignV2 | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [evaluating, setEvaluating] = useState<number | null>(null);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [history, setHistory] = useState<EvaluationDto[]>([]);
  const [showReference, setShowReference] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [limit, setLimit] = useState<LimitState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const { status, schedule, resumeDraft } = useAutosave(`attempt:${challengeId}`, (d) => api.saveAttempt(challengeId, d));
  // An evaluation is kept in the browser until the API records it.
  const addToHistory = useCallback((saved: EvaluationDto[]) => setHistory((h) => [...saved, ...h]), []);
  const { pending, record, flush } = usePendingEvaluations(challengeId, api.addEvaluation, addToHistory);

  // Load the saved attempt (or a newer offline draft, or the starter).
  useEffect(() => {
    let cancelled = false;
    const draft = readDraft(`attempt:${challengeId}`);
    // Send what an earlier visit left pending first, so the history includes it.
    const evaluations = flush().then(() => api.listEvaluations(challengeId).catch((): EvaluationDto[] => []));
    Promise.all([api.getAttempt(challengeId).catch(() => null), evaluations]).then(([attempt, evals]) => {
      if (cancelled) return;
      const picked = newerDesign(attempt, draft);
      const start = picked ? toChallengeDesign(sim, picked.design) : starterDesign(sim);
      setInitial(start);
      setDesign(start);
      setHistory(evals);
      if (picked?.fromDraft) resumeDraft(start);
    });
    return () => {
      cancelled = true;
    };
  }, [challengeId, sim, resumeDraft, flush]);

  const noteRef = useRef<string | undefined>(undefined);
  noteRef.current = design?.note;
  const onDesignChange = useCallback(
    (next: DesignV2) => {
      setDesign(next);
      schedule(next);
      // Writing the note changes nothing else, so the result on screen still holds.
      if (next.note !== noteRef.current) return;
      setResult(null);
      setComparison(null);
      setLimit(null);
    },
    [schedule],
  );

  // Failures target components by kind, so they follow the design.
  const chaos = useMemo(() => (design ? resolveChaos(sim.chaos, design.nodes) : []), [design, sim.chaos]);
  const challengeMode = useMemo(
    () => ({ lockedNodeIds: [STARTER_CLIENT_ID], seed: sim.seed, loadProfile: { type: sim.load.profile, multiplier: sim.load.multiplier }, chaos, limits: sim.limits, fixedServiceTimes: FIXED_SERVICE_TIMES }),
    [sim, chaos],
  );

  const evaluate = useCallback(async () => {
    if (!design || evaluating !== null) return;
    setEvaluating(0);
    setLimit(null);
    try {
      const r = await evaluateDesignAsync(sim, design, (f) => setEvaluating(f));
      setResult(r);
      await record({
        designHash: designHash(design),
        passed: r.passed,
        metrics: {
          p95Ms: r.metrics.p95Ms,
          successRate: r.metrics.successRate,
          costPerHour: r.metrics.costPerHour,
          deliveryRate: r.metrics.deliveryRate,
          deliveryP95Ms: r.metrics.deliveryP95Ms,
        },
        challengeVersion: sim.version,
        design,
      });
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } finally {
      setEvaluating(null);
    }
  }, [design, evaluating, sim, record]);

  const findLimit = useCallback(async () => {
    if (!design) return;
    setLimit({ status: 'running', runs: 0 });
    const found = await findLoadLimit(sim, design, (runs) => setLimit({ status: 'running', runs }));
    setLimit({ status: 'done', limit: found });
  }, [design, sim]);

  // The design an earlier evaluation ran: kept in the browser while pending, else on the API.
  const designOf = useCallback(
    async (entry: HistoryEntry): Promise<DesignV2 | null> => {
      if (entry.design) return entry.design;
      if (entry.evaluationId === undefined) return null;
      return api.getEvaluationDesign(challengeId, entry.evaluationId).catch(() => null);
    },
    [challengeId],
  );

  const restore = useCallback(
    async (entry: HistoryEntry) => {
      const earlier = await designOf(entry);
      if (!earlier) {
        setNotice('Não foi possível carregar o desenho dessa avaliação.');
        return;
      }
      if (!window.confirm('Trocar o desenho atual pelo dessa avaliação? O desenho atual será substituído.')) return;
      const next = toChallengeDesign(sim, earlier);
      setNotice(null);
      setInitial(next);
      setDesign(next);
      setResult(null);
      setComparison(null);
      setEditorKey((k) => k + 1);
      schedule(next);
    },
    [designOf, sim, schedule],
  );

  // The engine is deterministic: running the earlier design again gives its curves back.
  const compare = useCallback(
    async (entry: HistoryEntry) => {
      const earlier = await designOf(entry);
      if (!earlier) {
        setNotice('Não foi possível carregar o desenho dessa avaliação.');
        return;
      }
      setNotice(null);
      const r = await evaluateDesignAsync(sim, earlier);
      setComparison({ label: new Date(entry.at).toLocaleString('pt-BR'), result: r });
    },
    [designOf, sim],
  );

  const restart = useCallback(() => {
    if (!window.confirm('Apagar seu desenho e começar de novo só com o cliente?')) return;
    const fresh = starterDesign(sim);
    clearDraft(`attempt:${challengeId}`);
    setInitial(fresh);
    setDesign(fresh);
    setResult(null);
    setComparison(null);
    setEditorKey((k) => k + 1);
    schedule(fresh);
  }, [sim, challengeId, schedule]);

  const toolbarExtra = (
    <>
      <button
        onClick={evaluate}
        disabled={evaluating !== null || !design}
        className="px-3 py-2 font-sans text-sm rounded-md border border-signal-green bg-signal-green/10 text-signal-green hover:bg-signal-green/20 flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
      >
        {evaluating !== null ? <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden /> : <CirclePlay className="w-4 h-4" aria-hidden />}
        {evaluating !== null ? `Avaliando ${Math.round(evaluating * 100)}%` : 'Avaliar'}
      </button>
      <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />
    </>
  );

  return (
    <div>
      <div className="max-w-[1600px] mx-auto px-4 md:px-6 pt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-1 text-sm text-tactical-dim hover:text-tactical-text"><ArrowLeft className="w-4 h-4" aria-hidden /> Desafios</Link>
          <div className="flex items-center gap-2">
            <span className="text-xs text-tactical-label" role="status" aria-live="polite">{SAVE_LABEL[status]}</span>
            <button onClick={restart} className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4" aria-hidden /> Recomeçar
            </button>
            <button onClick={() => setShowReference(true)} className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text flex items-center gap-1.5">
              <BookOpenCheck className="w-4 h-4" aria-hidden /> Ver solução de referência
            </button>
          </div>
        </div>
        <ChallengeBrief challenge={challenge} />
        <div ref={resultRef} className="scroll-mt-20">
          {result ? (
            <EvaluationPanel
              sim={sim}
              result={result}
              history={history}
              pending={pending}
              comparison={comparison}
              onRestore={restore}
              onCompare={compare}
              onStopComparing={() => setComparison(null)}
              limit={limit}
              onFindLimit={findLimit}
            />
          ) : (
            <EvaluationHistory history={history} pending={pending} currentVersion={sim.version} level={2} onRestore={restore} />
          )}
          {notice && <p role="alert" className="mt-2 text-xs text-signal-red">{notice}</p>}
          {result?.passed && next && (
            <Link to={`/desafios/${next.id}`} className="mt-3 inline-flex items-center gap-1.5 text-sm text-signal-cyan hover:underline">
              Próximo desafio da trilha: {next.title} <ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
          )}
        </div>
      </div>

      {initial ? (
        <SimulatorEditor
          key={editorKey}
          initialDesign={initial}
          hideHeader
          challenge={challengeMode}
          onDesignChange={onDesignChange}
          toolbarExtra={toolbarExtra}
          highlightNodeIds={result?.bottleneckIds}
        />
      ) : (
        <div className="max-w-[1600px] mx-auto p-6 text-sm text-tactical-dim">Carregando desenho…</div>
      )}

      {!result && history.length > 0 && (
        <div className="max-w-[1600px] mx-auto px-4 md:px-6 pb-8 text-xs text-tactical-label">
          Última avaliação: {history[0].passed ? 'aprovado' : 'reprovado'} em {new Date(history[0].createdAt).toLocaleString('pt-BR')}.
        </div>
      )}

      {showReference && <ReferenceDialog challenge={challenge} onClose={() => setShowReference(false)} />}
    </div>
  );
}
