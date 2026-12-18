import { ArrowLeft, BookOpenCheck, LoaderCircle, MessageSquareWarning } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import type { InterviewDto, InterviewPatchDto } from '../api/types';
import ChallengeBrief from '../challenge-ui/ChallengeBrief';
import ReferenceDialog from '../challenge-ui/ReferenceDialog';
import { getChallenge } from '../challenges';
import { FIXED_SERVICE_TIMES } from '../challenges/fixedServiceTimes';
import { resolveChaos, starterDesign, toChallengeDesign } from '../challenges/graph';
import { STARTER_CLIENT_ID, type ChallengeSimulation } from '../challenges/types';
import { evaluateDesignAsync } from '../evaluation/evaluate';
import { estimateQuestions, scoreEstimate } from '../interview/estimate';
import { applyFollowUp, followUpQuestion } from '../interview/followUps';
import { summarizeRun, type InterviewResult, type InterviewStatus } from '../interview/session';
import { advance, catchUp, remainingMs, type InterviewClock } from '../interview/stages';
import EstimatesForm from '../interview-ui/EstimatesForm';
import InterviewResultView from '../interview-ui/InterviewResultView';
import StageBar from '../interview-ui/StageBar';
import { clearDraft, newerDesign, readDraft, useAutosave } from '../persistence/autosave';
import SimulatorEditor from '../simulator/SimulatorEditor';
import type { DesignV2 } from '../simulator/ui/persistence';
import NotFoundPage from './NotFoundPage';

/** How often the timer reads the clock; deadlines are absolute, so this only sets the display rate. */
const TICK_MS = 250;

export default function InterviewSessionPage() {
  const { id = '' } = useParams();
  const [session, setSession] = useState<InterviewDto | null | 'missing'>(null);
  useEffect(() => {
    setSession(null);
    api.getInterview(Number(id)).then(setSession).catch(() => setSession('missing'));
  }, [id]);
  if (session === 'missing' || (session && !getChallenge(session.challengeId))) return <NotFoundPage />;
  if (!session) return <div className="max-w-4xl mx-auto p-6 text-sm text-tactical-dim">Carregando entrevista…</div>;
  return <Session key={session.id} initial={session} />;
}

function challengeMode(sim: ChallengeSimulation, design: DesignV2) {
  return {
    lockedNodeIds: [STARTER_CLIENT_ID],
    seed: sim.seed,
    loadProfile: { type: sim.load.profile, multiplier: sim.load.multiplier },
    chaos: resolveChaos(sim.chaos, design.nodes),
    limits: sim.limits,
    fixedServiceTimes: FIXED_SERVICE_TIMES,
  };
}

function Session({ initial }: { initial: InterviewDto }) {
  const navigate = useNavigate();
  const id = initial.id;
  const challenge = getChallenge(initial.challengeId)!;
  const sim = challenge.simulation;
  const followSim = useMemo(() => applyFollowUp(sim, initial.followUp), [sim, initial.followUp]);
  const question = followUpQuestion(initial.followUp, sim);
  const [estimateQuestion] = estimateQuestions(challenge);
  const designKey = `interview:${id}:design`;
  const deepKey = `interview:${id}:deep`;

  const [clock, setClock] = useState<InterviewClock>(initial.clock);
  const [status, setStatus] = useState<InterviewStatus>(initial.status);
  const [result, setResult] = useState<InterviewResult | null>(initial.result);
  const [now, setNow] = useState(() => Date.now());
  const [finishing, setFinishing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showReference, setShowReference] = useState(false);

  // Where each editor starts: the saved design (or a newer local draft), else
  // the starter; the deep dive starts from the design stage's design. Stable
  // per mount, as the editor's initialDesign must be.
  const [start] = useState(() => {
    const saved = newerDesign(initial.design ? { design: initial.design, updatedAt: initial.updatedAt } : null, readDraft(designKey));
    const first = toChallengeDesign(sim, saved?.design ?? starterDesign(sim));
    const savedDeep = newerDesign(initial.deepDesign ? { design: initial.deepDesign, updatedAt: initial.updatedAt } : null, readDraft(deepKey));
    const pastDesign = initial.clock.stage === 'deepDive' || initial.clock.stage === 'result';
    return { design: first, deep: savedDeep ? toChallengeDesign(followSim, savedDeep.design) : pastDesign ? toChallengeDesign(followSim, first) : null };
  });
  const [deepStart, setDeepStart] = useState<DesignV2 | null>(start.deep);
  // The latest values, read when a stage ends (the autosave may still be waiting).
  const [design, setDesign] = useState<DesignV2>(start.design);
  const [deepDesign, setDeepDesign] = useState<DesignV2 | null>(start.deep);
  const [estimate, setEstimate] = useState<number | null>(initial.estimates.peak);
  const latest = useRef({ design, deepDesign, estimate, status });
  latest.current = { design, deepDesign, estimate, status };

  // Saving stops once the interview is over: it is a record from then on.
  const saveIfActive = useCallback(
    (patch: InterviewPatchDto) => (latest.current.status === 'active' ? api.updateInterview(id, patch) : Promise.resolve()),
    [id],
  );
  const designSave = useAutosave(designKey, (d) => saveIfActive({ design: d }));
  const deepSave = useAutosave(deepKey, (d) => saveIfActive({ deepDesign: d }));

  useEffect(() => {
    if (status !== 'active') return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [status]);

  /** Go to another stage and save it with everything typed so far. */
  const moveTo = useCallback(
    (next: InterviewClock) => {
      const { design: d, estimate: e } = latest.current;
      let deep = latest.current.deepDesign;
      // The deep dive starts from the design as the design stage left it.
      if ((next.stage === 'deepDive' || next.stage === 'result') && !deep) {
        deep = toChallengeDesign(followSim, d);
        latest.current.deepDesign = deep;
        setDeepDesign(deep);
        setDeepStart(deep);
      }
      setClock(next);
      const patch: InterviewPatchDto = { clock: next, estimates: { peak: e }, design: d, ...(deep ? { deepDesign: deep } : {}) };
      saveIfActive(patch).catch(() => setNotice('Não foi possível salvar a etapa: a API não respondeu. O relógio continua correndo.'));
    },
    [followSim, saveIfActive],
  );

  // Stages whose deadline passed end by themselves, also after a reload.
  useEffect(() => {
    if (status !== 'active') return;
    const { clock: next, ended } = catchUp(clock, now);
    if (ended.length > 0) moveTo(next);
  }, [now, clock, status, moveTo]);

  // At the result, the browser evaluates both designs and the API keeps the summary.
  const finishStarted = useRef(false);
  useEffect(() => {
    if (status !== 'active' || clock.stage !== 'result' || finishStarted.current) return;
    finishStarted.current = true;
    setFinishing(true);
    void (async () => {
      const { design: d, deepDesign: deep, estimate: e } = latest.current;
      const base = await evaluateDesignAsync(sim, d);
      const follow = await evaluateDesignAsync(followSim, deep ?? toChallengeDesign(followSim, d));
      const r: InterviewResult = {
        base: summarizeRun(base),
        followUp: summarizeRun(follow),
        estimate: { given: e, answer: estimateQuestion.answer, grade: scoreEstimate(e, estimateQuestion.answer).grade },
      };
      try {
        await api.updateInterview(id, { status: 'finished', clock, result: r });
        clearDraft(designKey);
        clearDraft(deepKey);
      } catch {
        setNotice('Não foi possível guardar o resultado: a API não respondeu.');
      }
      setResult(r);
      setStatus('finished');
      setFinishing(false);
    })();
  }, [status, clock, sim, followSim, estimateQuestion.answer, id, designKey, deepKey]);

  const onAdvance = () => moveTo(advance(clock, Date.now()));

  const onQuit = async () => {
    if (!window.confirm('Encerrar a entrevista agora? Ela fica registrada como encerrada antes do fim, sem resultado.')) return;
    try {
      await api.updateInterview(id, { status: 'abandoned', clock });
    } catch {
      setNotice('Não foi possível encerrar: a API não respondeu.');
      return;
    }
    setStatus('abandoned');
    navigate('/entrevista');
  };

  const onDesign = useCallback((d: DesignV2) => { setDesign(d); designSave.schedule(d); }, [designSave]);
  const onDeepDesign = useCallback((d: DesignV2) => { setDeepDesign(d); deepSave.schedule(d); }, [deepSave]);
  const designMode = useMemo(() => challengeMode(sim, design), [sim, design]);
  const deepMode = useMemo(() => challengeMode(followSim, deepDesign ?? design), [followSim, deepDesign, design]);

  const stage = status === 'active' ? clock.stage : 'result';

  return (
    <div>
      <div className="max-w-[1600px] mx-auto px-4 md:px-6 pt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/entrevista" className="flex items-center gap-1 text-sm text-tactical-dim hover:text-tactical-text"><ArrowLeft className="w-4 h-4" aria-hidden /> Entrevista simulada</Link>
          {status === 'finished' && (
            <button onClick={() => setShowReference(true)} className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text flex items-center gap-1.5">
              <BookOpenCheck className="w-4 h-4" aria-hidden /> Ver solução de referência
            </button>
          )}
        </div>

        {status === 'abandoned' ? (
          <p role="status" className="tactical-panel p-4 text-sm text-tactical-dim">
            Esta entrevista ({challenge.title}) foi encerrada antes do fim, sem resultado. <Link to="/entrevista" className="text-signal-cyan hover:underline">Começar outra</Link>.
          </p>
        ) : (
          <StageBar stage={stage} remaining={status === 'active' ? remainingMs(clock, now) : null} onAdvance={onAdvance} onQuit={onQuit} busy={finishing} />
        )}
        {notice && <p role="alert" className="text-sm text-signal-red">{notice}</p>}

        {status !== 'abandoned' && stage === 'requirements' && <ChallengeBrief challenge={challenge} hideScale />}
        {status !== 'abandoned' && stage === 'estimates' && (
          <>
            <EstimatesForm question={estimateQuestion} value={estimate} onChange={setEstimate} />
            <ChallengeBrief challenge={challenge} hideScale />
          </>
        )}
        {(stage === 'design' || stage === 'deepDive') && (
          <details className="tactical-panel p-3">
            <summary className="cursor-pointer text-sm font-semibold text-tactical-text">Enunciado, requisitos e metas</summary>
            <div className="mt-3"><ChallengeBrief challenge={challenge} hideScale /></div>
          </details>
        )}
        {stage === 'deepDive' && (
          <section aria-labelledby="follow-up-title" className="rounded-lg border border-signal-amber/60 bg-signal-amber/10 p-4">
            <h2 id="follow-up-title" className="flex items-center gap-2 font-semibold text-signal-amber"><MessageSquareWarning className="w-5 h-5" aria-hidden /> Pergunta do entrevistador</h2>
            <p className="mt-1 text-sm text-tactical-text">{question}</p>
            <p className="mt-1 text-xs text-tactical-dim">A simulação ao vivo já roda o cenário novo. O desenho será avaliado nele ao fim da etapa.</p>
          </section>
        )}
        {stage === 'result' && status !== 'abandoned' && (
          finishing || !result ? (
            <p role="status" className="tactical-panel p-4 text-sm text-tactical-dim flex items-center gap-2"><LoaderCircle className="w-4 h-4 animate-spin" aria-hidden /> Avaliando o desenho e o aprofundamento…</p>
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold text-tactical-text">{challenge.title}</h1>
              <InterviewResultView result={result} sim={sim} question={question} unit={estimateQuestion.unit} source={estimateQuestion.source} clock={clock} />
              <Link to="/entrevista" className="inline-block text-sm text-signal-cyan hover:underline">Fazer outra entrevista</Link>
            </>
          )
        )}
      </div>

      {status === 'active' && stage === 'design' && (
        <SimulatorEditor key="design" initialDesign={start.design} hideHeader challenge={designMode} onDesignChange={onDesign} />
      )}
      {status === 'active' && stage === 'deepDive' && deepStart && (
        <SimulatorEditor key="deep" initialDesign={deepStart} hideHeader challenge={deepMode} onDesignChange={onDeepDesign} />
      )}

      {showReference && <ReferenceDialog challenge={challenge} onClose={() => setShowReference(false)} />}
    </div>
  );
}
