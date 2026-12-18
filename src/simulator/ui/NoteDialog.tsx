import { useTranslation } from 'react-i18next';
import Dialog from '../../a11y/Dialog';
import { MAX_NOTE_LENGTH } from '../engine/designSchema';

interface Props {
  open: boolean;
  onClose: () => void;
  note: string;
  onChange: (note: string) => void;
  readOnly?: boolean;
}

/** The design's note: assumptions, decisions, what to try next. Saved as it is typed. */
export default function NoteDialog({ open, onClose, note, onChange, readOnly }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onClose={onClose} title={t('editor.note.title')} className="max-w-xl">
      <textarea
        data-autofocus
        aria-label={t('editor.note.title')}
        value={note}
        readOnly={readOnly}
        maxLength={MAX_NOTE_LENGTH}
        rows={10}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('editor.note.placeholder')}
        className="w-full resize-y rounded-md border border-tactical-border bg-tactical-raised p-3 font-sans text-sm leading-relaxed text-tactical-text"
      />
      <div className="mt-2 flex justify-between gap-4 font-sans text-xs text-tactical-label">
        <span>{t('editor.note.hint')}</span>
        <span className="font-mono tabular-nums">{note.length}/{MAX_NOTE_LENGTH}</span>
      </div>
    </Dialog>
  );
}
