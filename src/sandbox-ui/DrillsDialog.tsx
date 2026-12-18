import { Link } from 'react-router';
import Dialog from '../a11y/Dialog';
import { CHALLENGES, TRACKS } from '../challenges';

/** Every challenge, one click away from the free simulator. */
export default function DrillsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Desafios" className="max-w-3xl">
      <p className="text-sm text-tactical-dim">Treine com um problema: a carga e as metas vêm do desafio. Seu desenho livre continua guardado.</p>
      {TRACKS.map((track) => (
        <section key={track.id} aria-labelledby={`drills-${track.id}`} className="mt-4">
          <h3 id={`drills-${track.id}`} className="text-sm font-semibold text-tactical-text">{track.title}</h3>
          <ul className="mt-1 grid gap-1 sm:grid-cols-2">
            {CHALLENGES.filter((c) => c.track === track.id).map((c) => (
              <li key={c.id}>
                <Link to={`/desafios/${c.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm text-tactical-text hover:bg-tactical-raised">
                  <span className="truncate">{c.title}</span>
                  <span className="shrink-0 text-xs text-tactical-label">{c.difficulty}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialog>
  );
}
