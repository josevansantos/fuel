import { CircleCheck, CircleMinus } from 'lucide-react';
import type { Challenge } from '../challenges';

/**
 * How much of the reference is shown, as hints: 1 the numbers from the
 * statement, 2 also the decisions and their trade-offs, 3 also which
 * components carry each decision and what the design leaves out.
 */
export type ReferenceStage = 1 | 2 | 3;

/** Why the reference is drawn this way: numbers, decisions and trade-offs. */
export default function ReferenceRationale({ challenge, stage = 3 }: { challenge: Challenge; stage?: ReferenceStage }) {
  const { rationale } = challenge;
  const labels = new Map(challenge.simulation.reference.nodes.map((n) => [n.id, n.config.label]));

  return (
    <section aria-labelledby="rationale-title" className="p-4 md:px-6 border-b border-tactical-border space-y-5">
      <h3 id="rationale-title" className="text-base font-bold text-tactical-text">Por que este desenho</h3>

      <div>
        <h4 className="text-sm font-semibold text-tactical-text mb-1">Contas a partir do enunciado</h4>
        <ul className="list-disc pl-5 space-y-1 text-sm text-tactical-dim max-w-5xl">
          {rationale.estimates.map((e) => <li key={e}>{e}</li>)}
        </ul>
      </div>

      {stage >= 2 && (
      <div className="grid gap-4 xl:grid-cols-2">
        {rationale.decisions.map((d) => (
          <article key={d.topic} aria-label={d.topic} className="rounded-lg border border-tactical-border bg-tactical-surface/60 p-4 space-y-3">
            <header>
              <h4 className="text-sm font-bold text-tactical-text">{d.topic}</h4>
              {stage < 3 ? null : d.components.length > 0 ? (
                <p className="text-[11px] text-tactical-label mt-0.5">No desenho: {d.components.map((id) => labels.get(id) ?? id).join(', ')}</p>
              ) : (
                <p className="text-[11px] text-tactical-label mt-0.5">Não aparece no desenho do simulador.</p>
              )}
            </header>
            <p className="text-sm text-tactical-text"><span className="font-semibold">Escolha:</span> {d.choice}</p>
            <p className="text-sm text-tactical-dim"><span className="font-semibold text-tactical-text">Critérios:</span> {d.why}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <h5 className="text-xs font-semibold text-signal-green mb-1">Prós</h5>
                <ul className="space-y-1">
                  {d.pros.map((p) => (
                    <li key={p} className="flex gap-1.5 text-xs text-tactical-dim"><CircleCheck className="w-3.5 h-3.5 mt-0.5 shrink-0 text-signal-green" aria-hidden />{p}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h5 className="text-xs font-semibold text-signal-red mb-1">Contras</h5>
                <ul className="space-y-1">
                  {d.cons.map((c) => (
                    <li key={c} className="flex gap-1.5 text-xs text-tactical-dim"><CircleMinus className="w-3.5 h-3.5 mt-0.5 shrink-0 text-signal-red" aria-hidden />{c}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div>
              <h5 className="text-xs font-semibold text-tactical-text mb-1">Alternativas</h5>
              <dl className="space-y-1.5">
                {d.alternatives.map((a) => (
                  <div key={a.option} className="text-xs">
                    <dt className="font-semibold text-tactical-text">{a.option}</dt>
                    <dd className="text-tactical-dim">{a.verdict}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </article>
        ))}
      </div>
      )}

      {stage >= 3 && (
        <div>
          <h4 className="text-sm font-semibold text-tactical-text mb-1">Fora do desenho</h4>
          <ul className="list-disc pl-5 space-y-1 text-sm text-tactical-dim max-w-5xl">
            {rationale.outOfScope.map((o) => <li key={o}>{o}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
