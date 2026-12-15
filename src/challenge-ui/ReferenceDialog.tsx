import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Challenge } from '../challenges';
import { toChallengeDesign } from '../challenges/graph';
import SimulatorEditor from '../simulator/SimulatorEditor';
import ReferenceRationale from './ReferenceRationale';

/** Read-only view of the reference design; the user's design is untouched. */
export default function ReferenceDialog({ challenge, onClose }: { challenge: Challenge; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const sim = challenge.simulation;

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
            <p className="text-sm text-tactical-dim mt-1 max-w-3xl">{sim.referenceNotes}</p>
            <p className="text-xs text-tactical-label mt-1">Só leitura. Rode a simulação para ver os números; seu desenho continua como estava.</p>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Fechar solução de referência" className="p-2 rounded-md border border-tactical-border text-tactical-dim hover:text-tactical-text">
            <X className="w-4 h-4" />
          </button>
        </div>
        <ReferenceRationale challenge={challenge} />
        <SimulatorEditor
          initialDesign={toChallengeDesign(sim, sim.reference)}
          readOnly
          hideHeader
          challenge={{ lockedNodeIds: ['users'], seed: sim.seed, loadProfile: { type: sim.load.profile, multiplier: sim.load.multiplier }, chaos: toChallengeDesign(sim, sim.reference).chaos, limits: sim.limits }}
        />
      </div>
    </div>
  );
}
