import { CircleCheck, CircleDashed, History, PencilLine } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { ProgressEntryDto } from '../api/types';
import { CHALLENGES, TRACKS, type Track } from '../challenges';
import { flushAllPendingEvaluations } from '../persistence/pendingEvaluations';
import { DIFFICULTY_TONE } from './format';

function StatusBadge({ entry }: { entry?: ProgressEntryDto }) {
  if (entry?.status === 'passed') {
    return <span className="flex items-center gap-1 text-signal-green text-xs"><CircleCheck className="w-3.5 h-3.5" aria-hidden /> Aprovado</span>;
  }
  if (entry?.status === 'outdated') {
    return (
      <span className="flex items-center gap-1 text-signal-amber text-xs" title="O desafio mudou depois da sua aprovação. Avalie de novo para contar como aprovado.">
        <History className="w-3.5 h-3.5" aria-hidden /> Aprovado em versão anterior
      </span>
    );
  }
  if (entry) {
    return <span className="flex items-center gap-1 text-signal-amber text-xs"><PencilLine className="w-3.5 h-3.5" aria-hidden /> Em andamento</span>;
  }
  return <span className="flex items-center gap-1 text-tactical-label text-xs"><CircleDashed className="w-3.5 h-3.5" aria-hidden /> Não iniciado</span>;
}

type StatusFilter = 'all' | 'todo' | 'started' | 'passed';

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'todo', label: 'Não iniciados' },
  { id: 'started', label: 'Em andamento' },
  { id: 'passed', label: 'Aprovados' },
];

/** Which filter a challenge falls under; a pass on an older version counts as in progress. */
function statusOf(entry?: ProgressEntryDto): Exclude<StatusFilter, 'all'> {
  if (!entry) return 'todo';
  return entry.status === 'passed' ? 'passed' : 'started';
}

export default function ChallengeListPage() {
  const [track, setTrack] = useState<Track>('core');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [progress, setProgress] = useState<Record<string, ProgressEntryDto>>({});
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    // Evaluations a page left in the browser count once the API has them.
    flushAllPendingEvaluations(api.addEvaluation)
      .then(() => api.getProgress())
      .then((entries) => setProgress(Object.fromEntries(entries.map((e) => [e.challengeId, e]))))
      .catch(() => setOffline(true));
  }, []);

  const challenges = useMemo(
    () => CHALLENGES.filter((c) => c.track === track && (filter === 'all' || statusOf(progress[c.id]) === filter)),
    [track, filter, progress],
  );
  const groups = useMemo(() => {
    const byLevel = new Map<string, typeof challenges>();
    for (const c of challenges) {
      const key = c.level ?? c.difficulty;
      byLevel.set(key, [...(byLevel.get(key) ?? []), c]);
    }
    return [...byLevel.entries()];
  }, [challenges]);

  const passed = CHALLENGES.filter((c) => progress[c.id]?.status === 'passed').length;
  const current = TRACKS.find((t) => t.id === track)!;

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-tactical-text">Desafios</h1>
          <p className="text-tactical-dim text-sm mt-1">Leia o problema, desenhe a arquitetura no simulador e avalie contra as metas.</p>
        </div>
        <div className="text-sm text-tactical-dim" aria-live="polite">
          <span className="font-mono text-tactical-text">{passed}</span> de {CHALLENGES.length} aprovados
        </div>
      </div>

      {offline && (
        <div role="status" className="mb-4 rounded-lg border border-signal-amber/50 bg-signal-amber/10 p-3 text-sm text-signal-amber">
          Não foi possível carregar o progresso. Os desafios funcionam; o progresso aparece quando a API voltar.
        </div>
      )}

      <div role="tablist" aria-label="Trilhas" className="flex flex-wrap gap-2 mb-2">
        {TRACKS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={track === t.id}
            onClick={() => setTrack(t.id)}
            className={`px-3 py-1.5 rounded-md border text-sm transition-colors ${
              track === t.id ? 'border-signal-cyan text-signal-cyan bg-signal-cyan/10' : 'border-tactical-border text-tactical-dim hover:text-tactical-text'
            }`}
          >
            {t.title}{' '}
            <span className="font-mono text-xs">
              {CHALLENGES.filter((c) => c.track === t.id && progress[c.id]?.status === 'passed').length}/{CHALLENGES.filter((c) => c.track === t.id).length}
            </span>
          </button>
        ))}
      </div>
      <p className="text-xs text-tactical-label mb-4">{current.description}</p>

      <div role="radiogroup" aria-label="Filtrar por status" className="flex flex-wrap gap-1.5 mb-6">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            role="radio"
            aria-checked={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`px-2.5 py-1 rounded-full border text-xs transition-colors ${
              filter === f.id ? 'border-signal-cyan text-signal-cyan bg-signal-cyan/10' : 'border-tactical-border text-tactical-dim hover:text-tactical-text'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="space-y-8">
        {groups.length === 0 && <p className="text-sm text-tactical-dim">Nenhum desafio desta trilha com esse status.</p>}
        {groups.map(([level, items]) => (
          <section key={level} aria-label={level}>
            <h2 className="text-sm font-semibold text-tactical-label mb-3">{level}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/desafios/${c.id}`}
                    className="tactical-panel block h-full p-4 hover:border-signal-cyan/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className={`text-[11px] px-1.5 py-0.5 rounded-sm border ${DIFFICULTY_TONE[c.difficulty] ?? 'text-tactical-dim border-tactical-border'}`}>{c.difficulty}</span>
                      <StatusBadge entry={progress[c.id]} />
                    </div>
                    <h3 className="font-semibold text-tactical-text leading-snug">{c.title}</h3>
                    <p className="text-xs text-tactical-dim mt-1 line-clamp-3">{c.subtitle}</p>
                    <p className="text-[11px] text-tactical-label mt-3">{c.category}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
