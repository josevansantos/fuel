import { TriangleExclamationPoint, Gauge, Target, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Challenge } from '../challenges';
import { requiredKindsOf } from '../challenges/graph';
import { scalePeak, scaleRatio } from '../challenges/scale';
import { DIFFICULTY_TONE, PROFILE_LABEL, formatMs, formatPercent, formatRate, formatUsd } from '../pages/format';

interface RequirementSection {
  heading: string | null;
  items: string[];
}

/** Requirements are lines; "# Title" lines start a new section, "- " is optional. */
export function parseRequirements(text: string): RequirementSection[] {
  const sections: RequirementSection[] = [];
  let current: RequirementSection = { heading: null, items: [] };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (current.heading || current.items.length) sections.push(current);
      current = { heading: line.replace(/^#+\s*/, ''), items: [] };
    } else {
      current.items.push(line.replace(/^[-*]\s*/, ''));
    }
  }
  if (current.heading || current.items.length) sections.push(current);
  return sections;
}

/**
 * Statement, requirements, scenario and targets of a challenge. The mock
 * interview hides the scale (`hideScale`): it states the real peak, which is
 * what the estimates stage asks for.
 */
export default function ChallengeBrief({ challenge, hideScale = false }: { challenge: Challenge; hideScale?: boolean }) {
  const { t } = useTranslation();
  const sim = challenge.simulation;
  const requirements = parseRequirements(challenge.requirements);
  const paragraphs = challenge.description.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const required = requiredKindsOf(sim);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <article className="tactical-panel p-5">
        <div className="flex flex-wrap items-center gap-2 mb-2 text-[11px]">
          <span className={`px-1.5 py-0.5 rounded-sm border ${DIFFICULTY_TONE[challenge.difficulty] ?? 'text-tactical-dim border-tactical-border'}`}>{challenge.difficulty}</span>
          <span className="text-tactical-label">{challenge.category}</span>
          {challenge.level && <span className="text-tactical-label">· {challenge.level}</span>}
        </div>
        <h1 className="font-display text-2xl font-bold text-tactical-text mb-1">{challenge.title}</h1>
        <p className="text-sm text-tactical-dim mb-4">{challenge.subtitle}</p>
        {sim.starter && (
          <p role="note" className="flex gap-2 mb-4 rounded-md border border-signal-amber/50 bg-signal-amber/10 p-3 text-sm text-signal-amber">
            <Wrench className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>
              O desafio começa com um desenho que reprova. Rode a simulação, descubra por que ele falha e conserte. Os componentes do desenho inicial
              continuam no desenho, recebendo requisições: dá para mudar a configuração e acrescentar peças, não trocar o sistema por outro.
            </span>
          </p>
        )}
        <details className="group" open>
          <summary className="cursor-pointer text-sm font-semibold text-tactical-text mb-2 select-none">Enunciado</summary>
          <div className="space-y-3 text-sm leading-relaxed text-slate-300 max-h-72 overflow-y-auto pr-2">
            {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          </div>
        </details>
        {requirements.length > 0 && (
          <details className="mt-4" open>
            <summary className="cursor-pointer text-sm font-semibold text-tactical-text mb-2 select-none">Requisitos</summary>
            <div className="space-y-3">
              {requirements.map((section, i) => (
                <div key={i}>
                  {section.heading && <h3 className="text-xs font-semibold text-tactical-label mb-1">{section.heading}</h3>}
                  <ul className="list-disc pl-5 space-y-1 text-sm text-slate-300">
                    {section.items.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}
      </article>

      <aside className="space-y-4" aria-label="Cenário e metas">
        <section className="tactical-panel p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-tactical-text mb-3"><Gauge className="w-4 h-4 text-signal-cyan" aria-hidden /> Cenário</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
            <dt className="text-tactical-label">Carga base</dt>
            <dd className="font-mono text-tactical-text">{formatRate(sim.load.baseRate)}</dd>
            <dt className="text-tactical-label">Perfil</dt>
            <dd className="text-tactical-text">{PROFILE_LABEL[sim.load.profile] ?? sim.load.profile}</dd>
            <dt className="text-tactical-label">Duração</dt>
            <dd className="text-tactical-text">{sim.durationSec} s simulados ({sim.warmupSec} s de aquecimento)</dd>
            {!hideScale && (
              <>
                <dt className="text-tactical-label">Escala</dt>
                <dd className="text-tactical-text space-y-1">
                  <p>{scaleRatio(sim.scale)}</p>
                  <p className="text-tactical-dim">{scalePeak(sim.scale)}</p>
                  {sim.scale.note && <p className="text-tactical-dim">{sim.scale.note}</p>}
                </dd>
              </>
            )}
          </dl>
          {(sim.limits?.length ?? 0) > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="Limites externos">
              {sim.limits!.map((l) => (
                <li key={l.description} className="flex gap-2 text-xs text-signal-cyan">
                  <Gauge className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden /> {l.description}
                </li>
              ))}
            </ul>
          )}
          {sim.chaos.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {sim.chaos.map((c) => (
                <li key={c.description} className="flex gap-2 text-xs text-signal-amber">
                  <TriangleExclamationPoint className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden /> {c.description}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tactical-panel p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-tactical-text mb-3"><Target className="w-4 h-4 text-signal-green" aria-hidden /> Metas</h2>
          <ul className="space-y-1.5 text-xs text-tactical-text">
            <li>Latência p95 até <span className="font-mono">{formatMs(sim.targets.p95Ms)}</span></li>
            <li>Sucesso de pelo menos <span className="font-mono">{formatPercent(sim.targets.minSuccessRate)}</span></li>
            {sim.targets.budgetPerHour !== undefined && (
              <li>Custo médio até <span className="font-mono">{formatUsd(sim.targets.budgetPerHour)}</span></li>
            )}
            {sim.targets.minDeliveryRate !== undefined && (
              <li>Entrega assíncrona de pelo menos <span className="font-mono">{formatPercent(sim.targets.minDeliveryRate)}</span> (depois das filas e streams)</li>
            )}
            {sim.targets.deliveryP95Ms !== undefined && (
              <li>p95 até a entrega até <span className="font-mono">{formatMs(sim.targets.deliveryP95Ms)}</span></li>
            )}
            {required.length > 0 && (
              <li>Usar: {required.map((k) => t(`editor.kinds.${k}`)).join(', ')}</li>
            )}
            {sim.rules && sim.rules.length > 0 && (
              <li>Regras: {sim.rules.map((r) => t(`editor.rules.${r}`)).join('; ')}</li>
            )}
          </ul>
        </section>
      </aside>
    </div>
  );
}
