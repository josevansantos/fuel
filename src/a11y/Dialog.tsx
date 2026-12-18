// A centered dialog with a visible title and close button, on AccessibleOverlay
// (focus trap, Escape, scroll lock).

import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import AccessibleOverlay from './AccessibleOverlay';

interface Props {
  open: boolean;
  /** Must keep its identity between renders: a new one restarts the focus handling. */
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}

export default function Dialog({ open, onClose, title, children, className = 'max-w-lg' }: Props) {
  return (
    <AccessibleOverlay open={open} onClose={onClose} title={title} closeLabel="Fechar" panelClassName={`tactical-panel shadow-2xl ${className}`}>
      <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-tactical-border">
        <h2 className="font-sans text-base font-bold text-tactical-text">{title}</h2>
        <button type="button" onClick={onClose} aria-label={`Fechar: ${title}`} className="p-1.5 rounded-md text-tactical-dim hover:text-tactical-text">
          <X className="w-4 h-4" aria-hidden />
        </button>
      </div>
      <div className="p-4">{children}</div>
    </AccessibleOverlay>
  );
}
