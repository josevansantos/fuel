// A titled frame that holds components ("Região A", "Subrede privada"). Layout
// only: the engine never sees it. Selected, it can be resized (NodeResizer),
// renamed (double-click the title or the pencil), recolored (palette: color
// and fill opacity) and deleted, which keeps its components on the canvas.

import { createContext, memo, useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { NodeResizer, NodeToolbar, Position, type Node, type NodeProps } from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { Palette, Pencil, Trash } from 'lucide-react';
import { GROUP_COLORS, MAX_GROUP_OPACITY, type GroupColor } from '../engine/designSchema';
import {
  GROUP_DEFAULT_OPACITY,
  GROUP_MIN_HEIGHT,
  GROUP_MIN_WIDTH,
  GROUP_PALETTE,
  type GroupNodeData,
  type GroupStyle,
} from './groups';

/**
 * CSS variables for a palette color: `--group` resolves to the light or the
 * dark value through the `groupColorClass` utilities.
 */
function colorVars(color: GroupColor): CSSProperties {
  const { light, dark } = GROUP_PALETTE[color];
  return { '--group-light': light, '--group-dark': dark } as CSSProperties;
}
const groupColorClass = '[--group:var(--group-light)] dark:[--group:var(--group-dark)]';

/**
 * Inline style of a colored frame: dashed border and title in the color, the
 * fill a mix of the color with transparency. `null` keeps the neutral frame
 * (a group with neither field set looks as it always did).
 */
export function groupFrameStyle({ color, opacity }: GroupStyle): CSSProperties | null {
  if (color === undefined && opacity === undefined) return null;
  const fill = Math.round((opacity ?? GROUP_DEFAULT_OPACITY) * 100);
  return {
    ...colorVars(color ?? 'slate'),
    borderColor: 'var(--group)',
    backgroundColor: `color-mix(in srgb, var(--group) ${fill}%, transparent)`,
    color: 'var(--group)',
  };
}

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
  /** Change the color and/or the fill opacity (`undefined` clears a field). */
  onStyle: (id: string, patch: GroupStyle) => void;
}

export const GroupActionsContext = createContext<GroupActions>({
  editable: false,
  renamingId: null,
  setRenamingId: () => {},
  onRename: () => {},
  onDelete: () => {},
  onResizeStart: () => {},
  onStyle: () => {},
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
      className="nodrag nopan w-48 bg-white dark:bg-tactical-raised border border-signal-cyan rounded-sm px-1.5 py-0.5 font-sans text-[11px] text-slate-800 dark:text-tactical-text focus:outline-hidden"
    />
  );
}

function StyleToolbar({ id, data }: { id: string; data: GroupNodeData }) {
  const { t } = useTranslation();
  const actions = useContext(GroupActionsContext);
  const percent = Math.round((data.opacity ?? GROUP_DEFAULT_OPACITY) * 100);
  const swatch = 'w-5 h-5 rounded-full border-2 transition-transform hover:scale-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-signal-cyan/70';
  return (
    <div
      role="toolbar"
      aria-label={t('editor.groups.style')}
      className="nodrag nopan flex items-center gap-3 rounded-lg border border-slate-200 dark:border-tactical-border bg-white/95 dark:bg-tactical-surface/95 px-2.5 py-1.5 shadow-lg backdrop-blur-xs font-sans text-[11px] text-slate-600 dark:text-tactical-dim"
    >
      <div role="radiogroup" aria-label={t('editor.groups.color')} className="flex items-center gap-1">
        <button
          type="button"
          role="radio"
          aria-checked={data.color === undefined}
          aria-label={t('editor.groups.no_color')}
          title={t('editor.groups.no_color')}
          onClick={() => actions.onStyle(id, { color: undefined })}
          className={`${swatch} border-dashed border-slate-400 dark:border-tactical-label ${data.color === undefined ? 'ring-2 ring-signal-cyan/80' : ''}`}
        />
        {GROUP_COLORS.map((color) => {
          const name = t(`editor.groups.colors.${color}`);
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={data.color === color}
              aria-label={name}
              title={name}
              onClick={() => actions.onStyle(id, { color })}
              style={{ ...colorVars(color), backgroundColor: 'var(--group)', borderColor: 'var(--group)' }}
              className={`${swatch} ${groupColorClass} ${data.color === color ? 'ring-2 ring-offset-1 ring-offset-white dark:ring-offset-tactical-surface ring-signal-cyan/80' : ''}`}
            />
          );
        })}
      </div>
      <label className="flex items-center gap-1.5">
        <span>{t('editor.groups.opacity')}</span>
        <input
          type="range"
          min={0}
          max={Math.round(MAX_GROUP_OPACITY * 100)}
          step={2}
          value={percent}
          aria-label={t('editor.groups.opacity_fill')}
          aria-valuetext={`${percent}%`}
          onChange={(e) => actions.onStyle(id, { opacity: Number(e.target.value) / 100 })}
          className="w-24 accent-signal-cyan"
        />
        <span className="w-8 text-right font-mono tabular-nums text-slate-700 dark:text-tactical-text">{percent}%</span>
      </label>
    </div>
  );
}

function GroupNode({ id, data, selected }: NodeProps<Node<GroupNodeData>>) {
  const { t } = useTranslation();
  const actions = useContext(GroupActionsContext);
  const editing = actions.editable && actions.renamingId === id;
  const title = data.label.trim() || t('editor.groups.untitled');
  const [styling, setStyling] = useState(false);
  // The palette closes with the selection.
  useEffect(() => {
    if (!selected) setStyling(false);
  }, [selected]);
  const frameStyle = groupFrameStyle(data);
  const iconBtn = 'nodrag nopan p-1 rounded-sm hover:bg-slate-200/70 dark:hover:bg-tactical-line text-slate-500 dark:text-tactical-dim hover:text-slate-800 dark:hover:text-tactical-text focus:outline-hidden focus-visible:ring-2 focus-visible:ring-signal-cyan/70';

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
      {/* React Flow puts the toolbar one z-level above its node; the group sits at
          -1 (under the edges), so lift the bar above the components. */}
      <NodeToolbar isVisible={actions.editable && selected && styling} position={Position.Top} align="start" style={{ zIndex: 1000 }}>
        <StyleToolbar id={id} data={data} />
      </NodeToolbar>
      <div
        role="group"
        aria-label={t('editor.groups.aria', { label: title })}
        data-color={data.color ?? ''}
        data-opacity={data.opacity ?? ''}
        style={frameStyle ?? undefined}
        className={`h-full w-full rounded-xl border-2 border-dashed transition-colors ${
          frameStyle
            ? `${groupColorClass} ${selected ? 'ring-2 ring-signal-cyan/60' : ''}`
            : selected ? 'border-signal-cyan/80 bg-signal-cyan/[0.04]' : 'border-slate-300 dark:border-tactical-border bg-slate-400/[0.04] dark:bg-white/[0.02]'
        }`}
      >
        <div className="flex items-center gap-1 px-2.5 pt-1.5 h-7">
          {editing ? (
            <TitleInput label={data.label} onDone={finishRename} />
          ) : (
            <span
              onDoubleClick={() => actions.editable && actions.setRenamingId(id)}
              className={`truncate font-sans text-[11px] font-semibold tracking-wide ${frameStyle ? '' : 'text-slate-600 dark:text-tactical-label'}`}
            >
              {title}
            </span>
          )}
          {actions.editable && selected && !editing && (
            <>
              <button
                type="button"
                className={`${iconBtn} ${styling ? 'text-signal-cyan dark:text-signal-cyan' : ''}`}
                title={t('editor.groups.style')}
                aria-label={t('editor.groups.style')}
                aria-expanded={styling}
                onClick={() => setStyling((open) => !open)}
              >
                <Palette className="w-3 h-3" />
              </button>
              <button type="button" className={iconBtn} title={t('editor.groups.rename')} aria-label={t('editor.groups.rename')} onClick={() => actions.setRenamingId(id)}>
                <Pencil className="w-3 h-3" />
              </button>
              <button type="button" className={iconBtn} title={t('editor.groups.delete')} aria-label={t('editor.groups.delete')} onClick={() => actions.onDelete(id)}>
                <Trash className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default memo(GroupNode);
