// A titled frame that holds components ("Região A", "Subrede privada"). Layout
// only: the engine never sees it. Selected, it can be resized (NodeResizer),
// renamed (double-click the title or the pencil) and deleted, which keeps its
// components on the canvas.

import { createContext, memo, useContext, useEffect, useRef, useState } from 'react';
import { NodeProps, NodeResizer } from 'reactflow';
import { useTranslation } from 'react-i18next';
import { Pencil, Trash2 } from 'lucide-react';
import { GROUP_MIN_HEIGHT, GROUP_MIN_WIDTH, type GroupNodeData } from './groups';

export interface GroupActions {
  /** False in read-only views: no resize, rename or delete. */
  editable: boolean;
  /** The group whose title is being edited, if any. */
  renamingId: string | null;
  setRenamingId: (id: string | null) => void;
  onRename: (id: string, label: string) => void;
  onDelete: (id: string) => void;
  /** Called once when a resize starts, so it can be undone. */
  onResizeStart: () => void;
}

export const GroupActionsContext = createContext<GroupActions>({
  editable: false,
  renamingId: null,
  setRenamingId: () => {},
  onRename: () => {},
  onDelete: () => {},
  onResizeStart: () => {},
});

function TitleInput({ label, onDone }: { label: string; onDone: (label: string | null) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(label);
  const ref = useRef<HTMLInputElement>(null);
  // React Flow keeps a new node hidden until it is measured, and a hidden
  // input cannot take focus: retry for a few frames.
  useEffect(() => {
    let frame = 0;
    let tries = 0;
    const focus = () => {
      const input = ref.current;
      if (!input) return;
      input.focus();
      if (document.activeElement === input) input.select();
      else if (++tries < 20) frame = requestAnimationFrame(focus);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <input
      ref={ref}
      value={value}
      maxLength={200}
      aria-label={t('editor.groups.name')}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(value);
        else if (e.key === 'Escape') onDone(null);
      }}
      className="nodrag nopan w-48 bg-white dark:bg-tactical-raised border border-signal-cyan rounded px-1.5 py-0.5 font-sans text-[11px] text-slate-800 dark:text-tactical-text focus:outline-none"
    />
  );
}

function GroupNode({ id, data, selected }: NodeProps<GroupNodeData>) {
  const { t } = useTranslation();
  const actions = useContext(GroupActionsContext);
  const editing = actions.editable && actions.renamingId === id;
  const title = data.label.trim() || t('editor.groups.untitled');
  const iconBtn = 'nodrag nopan p-1 rounded hover:bg-slate-200/70 dark:hover:bg-tactical-line text-slate-500 dark:text-tactical-dim hover:text-slate-800 dark:hover:text-tactical-text focus:outline-none focus-visible:ring-2 focus-visible:ring-signal-cyan/70';

  const finishRename = (value: string | null) => {
    actions.setRenamingId(null);
    if (value !== null && value.trim() && value.trim() !== data.label) actions.onRename(id, value.trim());
  };

  return (
    <>
      <NodeResizer
        isVisible={actions.editable && selected}
        minWidth={GROUP_MIN_WIDTH}
        minHeight={GROUP_MIN_HEIGHT}
        onResizeStart={actions.onResizeStart}
        color="#56b6c8"
      />
      <div
        role="group"
        aria-label={t('editor.groups.aria', { label: title })}
        className={`h-full w-full rounded-xl border-2 border-dashed transition-colors ${selected ? 'border-signal-cyan/80 bg-signal-cyan/[0.04]' : 'border-slate-300 dark:border-tactical-border bg-slate-400/[0.04] dark:bg-white/[0.02]'}`}
      >
        <div className="flex items-center gap-1 px-2.5 pt-1.5 h-7">
          {editing ? (
            <TitleInput label={data.label} onDone={finishRename} />
          ) : (
            <span
              onDoubleClick={() => actions.editable && actions.setRenamingId(id)}
              className="truncate font-sans text-[11px] font-semibold tracking-wide text-slate-600 dark:text-tactical-label"
            >
              {title}
            </span>
          )}
          {actions.editable && selected && !editing && (
            <>
              <button type="button" className={iconBtn} title={t('editor.groups.rename')} aria-label={t('editor.groups.rename')} onClick={() => actions.setRenamingId(id)}>
                <Pencil className="w-3 h-3" />
              </button>
              <button type="button" className={iconBtn} title={t('editor.groups.delete')} aria-label={t('editor.groups.delete')} onClick={() => actions.onDelete(id)}>
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default memo(GroupNode);
