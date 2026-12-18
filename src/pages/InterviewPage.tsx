import { ArrowRight, Dices } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import type { InterviewSummaryDto } from '../api/types';
import { getChallenge, TRACKS, type Track } from '../challenges';
import { drawChallenge, eligible, INTERVIEW_POOL, type DrawFilters } from '../interview/draw';
import { startClock } from '../interview/stages';
import { STAGE_NAME } from '../interview-ui/StageBar';
import { GRADE_SHORT } from '../interview-ui/InterviewResultView';

/** How many past sessions the draw avoids repeating. */
const RECENT = 5;

const select = 'bg-tactical-raised border border-tactical-border rounded-md px-2 py-1.5 text-sm text-tactical-text';

function Outcome({ s }: { s: InterviewSummaryDto }) {
  if (s.status === 'abandoned') return <span className="text-tactical-label">Encerrada antes do fim</span>;
  if (s.status === 'active') return <span className="text-signal-cyan">Em andamento: {STAGE_NAME[s.stage]}</span>;
  if (!s.result) return null;
  const mark = (ok: boolean) => (ok ? 'aprovado' : 'reprovado');
  return (
    <span className="text-tactical-dim">
      Desenho {mark(s.result.base.passed)} · aprofundamento {mark(s.result.followUp.passed)} · estimativa {GRADE_SHORT[s.result.estimate.grade]}
    </span>
  );
}

export default function InterviewPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<InterviewSummaryDto[]>([]);
  const [passedIds, setPassedIds] = useState<Set<string>>(new Set());
  const [offline, setOffline] = useState(false);
  const [track, setTrack] = useState<Track | ''>('');
  const [level, setLevel] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [includePassed, setIncludePassed] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    api.listInterviews().then(setSessions).catch(() => setOffline(true));
    api.getProgress()
      .then((entries) => setPassedIds(new Set(entries.filter((e) => e.status === 'passed').map((e) => e.challengeId))))
      .catch(() => setOffline(true));
  }, []);

  const filters: DrawFilters = useMemo(
    () => ({ track: track || undefined, level: level || undefined, difficulty: difficulty || undefined, includePassed }),
    [track, level, difficulty, includePassed],
  );
  const inTrack = INTERVIEW_POOL.filter((c) => !track || c.track === track);
  const levels = [...new Set(inTrack.map((c) => c.level).filter((l): l is string => !!l))];
  const difficulties = [...new Set(inTrack.map((c) => c.difficulty))];
  const count = eligible(INTERVIEW_POOL, filters, passedIds).length;
  const active = sessions.find((s) => s.status === 'active');

  const start = async () => {
    setMessage(null);
    const picked = drawChallenge(INTERVIEW_POOL, filters, { passedIds, recentIds: sessions.slice(0, RECENT).map((s) => s.challengeId) });
    if (!picked) {
      setMessage('Nenhum problema com esses filtros.');
      return;
    }
    setStarting(true);
    try {
      const session = await api.createInterview(picked.id, startClock(Date.now()));
      navigate(`/entrevista/${session.id}`);
    } catch {
      setMessage('Não foi possível começar a entrevista: a API não respondeu.');
      setStarting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-tactical-text">Entrevista simulada</h1>
        <p className="text-tactical-dim text-sm mt-1">
          Um problema sorteado, em etapas com tempo rígido, como numa entrevista: requisitos (5 min), estimativas (5 min), desenho (25 min) e
          aprofundamento (10 min). Só dá para avançar, e a etapa avança sozinha quando o tempo acaba. Fechar a aba não pausa o relógio. Para treinar
          sem pressão, use os desafios.
        </p>
      </div>

      {offline && (
        <div role="status" className="rounded-lg border border-signal-amber/50 bg-signal-amber/10 p-3 text-sm text-signal-amber">
          Não foi possível falar com a API. A entrevista precisa dela para guardar o relógio e as etapas.
        </div>
      )}

      {active && (
        <div className="tactical-panel p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-tactical-text">
            Entrevista em andamento: <strong>{getChallenge(active.challengeId)?.title}</strong>, etapa {STAGE_NAME[active.stage]}. O relógio continua correndo.
          </p>
          <Link to={`/entrevista/${active.id}`} className="text-sm text-signal-cyan hover:underline flex items-center gap-1">Continuar <ArrowRight className="w-4 h-4" aria-hidden /></Link>
        </div>
      )}

      <section aria-labelledby="draw-title" className="tactical-panel p-5 space-y-4">
        <h2 id="draw-title" className="font-display text-lg font-semibold text-tactical-text">Sortear um problema</h2>
        <div className="flex flex-wrap gap-4 items-end">
          <label className="text-xs text-tactical-label space-y-1">
            <span className="block">Trilha</span>
            <select className={select} value={track} onChange={(e) => { setTrack(e.target.value as Track | ''); setLevel(''); setDifficulty(''); }}>
              <option value="">Todas</option>
              {TRACKS.filter((t) => t.id !== 'fix').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </label>
          <label className="text-xs text-tactical-label space-y-1">
            <span className="block">Nível</span>
            <select className={select} value={level} onChange={(e) => setLevel(e.target.value)} disabled={levels.length === 0}>
              <option value="">Todos</option>
              {levels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label className="text-xs text-tactical-label space-y-1">
            <span className="block">Dificuldade</span>
            <select className={select} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">Todas</option>
              {difficulties.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-tactical-text">
            <input type="checkbox" checked={includePassed} onChange={(e) => setIncludePassed(e.target.checked)} />
            Incluir desafios que já aprovei
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={start}
            disabled={starting || count === 0}
            className="px-4 py-2 text-sm rounded-md border border-signal-green bg-signal-green/10 text-signal-green hover:bg-signal-green/20 flex items-center gap-2 disabled:opacity-60"
          >
            <Dices className="w-4 h-4" aria-hidden /> Sortear problema e começar
          </button>
          <span className="text-xs text-tactical-label" aria-live="polite">{count} {count === 1 ? 'problema possível' : 'problemas possíveis'}</span>
        </div>
        {message && <p role="alert" className="text-sm text-signal-red">{message}</p>}
      </section>

      {sessions.length > 0 && (
        <section aria-labelledby="history-title" className="space-y-2">
          <h2 id="history-title" className="font-display text-lg font-semibold text-tactical-text">Entrevistas anteriores</h2>
          <ul className="space-y-1.5">
            {sessions.map((s) => (
              <li key={s.id} className="tactical-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <Link to={`/entrevista/${s.id}`} className="text-tactical-text hover:text-signal-cyan">{getChallenge(s.challengeId)?.title ?? s.challengeId}</Link>
                <span className="text-xs flex flex-wrap gap-3">
                  <Outcome s={s} />
                  <time dateTime={s.createdAt} className="text-tactical-label">{new Date(s.createdAt).toLocaleString('pt-BR')}</time>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
