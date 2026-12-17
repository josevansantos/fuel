import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Challenge } from '../challenges';
import { toChallengeDesign } from '../challenges/graph';
import SimulatorEditor from '../simulator/SimulatorEditor';
import ReferenceRationale, { type ReferenceStage } from './ReferenceRationale';

const STAGE_KEY = 'fuel:reference-stage:';

/** How far the reference was opened for a challenge; it never closes again. */
export function readReferenceStage(challengeId: string): ReferenceStage {
  try {
    const n = Number(localStorage.getItem(STAGE_KEY + challengeId));
    return n === 2 || n === 3 ? n : 1;
  } catch {
    return 1;
  }
}

function writeReferenceStage(challengeId: string, stage: ReferenceStage) {
  try {
    localStorage.setItem(STAGE_KEY + challengeId, String(stage));
  } catch {
    /* storage disabled: the stage lasts as long as the dialog */
  }
}

const NEXT: Record<1 | 2, string> = { 1: 'Ver as decisões', 2: 'Ver o desenho de referência' };
const STAGE_NAME: Record<ReferenceStage, string> = { 1: 'as contas', 2: 'as decisões', 3: 'o desenho' };

/**
 * The reference, revealed as hints: the numbers from the statement first,
 * then the decisions, then the read-only design. The user's design is untouched.
 */
export default function ReferenceDialog({ challenge, onClose }: { challenge: Challenge; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const sim = challenge.simulation;
  const [stage, setStage] = useState<ReferenceStage>(() => readReferenceStage(challenge.id));

  const reveal = (next: ReferenceStage) => {
    setStage(next);
    writeReferenceStage(challenge.id, next);
  };

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center overflow-y-auto p-2 md:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reference-title"
        className="bg-canvas-dark border border-tactical-border rounded-xl w-full max-w-[1600px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-4 md:px-6 border-b border-tactical-border">
          <div>
            <h2 id="reference-title" className="text-lg font-bold text-tactical-text">Solução de referência</h2>
            <p className="text-xs text-tactical-label mt-1" aria-live="polite">
              Etapa {stage} de 3: {STAGE_NAME[stage]}.{' '}
              {stage < 3 ? 'Revele só o que precisar para seguir sozinho.' : 'Só leitura. Rode a simulação para ver os números; seu desenho continua como estava.'}
            </p>
            {stage === 3 && <p className="text-sm text-tactical-dim mt-1 max-w-3xl">{sim.referenceNotes}</p>}
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Fechar solução de referência" className="p-2 rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text">
            <X className="w-4 h-4" />
          </button>
        </div>
        <ReferenceRationale challenge={challenge} stage={stage} />
        {stage < 3 ? (
          <div className="flex flex-wrap gap-2 p-4 md:px-6">
            <button
              onClick={() => reveal((stage + 1) as ReferenceStage)}
              className="px-3 py-1.5 text-sm rounded-md border border-signal-cyan text-signal-cyan hover:bg-signal-cyan/10"
            >
              {NEXT[stage as 1 | 2]}
            </button>
            <button onClick={() => reveal(3)} className="px-3 py-1.5 text-sm rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text">
              Ver tudo de uma vez
            </button>
          </div>
        ) : (
          <SimulatorEditor
            initialDesign={toChallengeDesign(sim, sim.reference)}
            readOnly
            hideHeader
            challenge={{ lockedNodeIds: ['users'], seed: sim.seed, loadProfile: { type: sim.load.profile, multiplier: sim.load.multiplier }, chaos: toChallengeDesign(sim, sim.reference).chaos, limits: sim.limits }}
          />
        )}
      </div>
    </div>
  );
}
