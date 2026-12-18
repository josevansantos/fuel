// The simulation bar: run, stop, step, speed, total load, seed and note. The
// page adds its own buttons at the end (`extra`).

import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Gauge, Pause, Play, RotateCcw, SkipForward, Square, StickyNote, type LucideIcon } from 'lucide-react';
import AmountField from './AmountField';
import { formatAmount } from './amount';
import { SPEED_MAX, SPEED_MIN, SPEED_PRESETS } from './pace';
import { LOAD_MAX, LOAD_PRESETS } from './totalLoad';

interface Props {
  running: boolean;
  onToggleRun: () => void;
  onStop: () => void;
  onStep: () => void;
  currentTime: number;
  speed: number;
  onSpeedChange: (speed: number) => void;
  /** Total load in req/s; null when no component generates traffic. Omit the pair to hide the control. */
  load?: number | null;
  onLoadChange?: (load: number) => void;
  seed: number;
  onSeedChange: (value: string) => void;
  onRestart: () => void;
  /** The scenario is not the user's to change (a challenge, a read-only view). */
  seedLocked?: boolean;
  loadLocked?: boolean;
  /** Omit `onOpenNote` to hide the button. */
  hasNote?: boolean;
  onOpenNote?: () => void;
  touch?: boolean;
  extra?: ReactNode;
}

const FOCUS = 'focus:outline-hidden focus-visible:ring-2 focus-visible:ring-signal-cyan/70';
const COMPACT: Record<number, string> = { 1_000: '1k', 10_000: '10k', 100_000: '100k', 1_000_000: '1M' };

/** Look shared with the buttons a page adds to the bar. */
export function controlButton(touch = false, tone = 'border-tactical-border text-tactical-text hover:border-signal-cyan hover:text-signal-cyan'): string {
  return `${touch ? 'min-h-[44px] px-3' : 'h-9 px-3'} inline-flex items-center gap-2 rounded-md border bg-tactical-bg font-sans text-sm whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS} ${tone}`;
}

function Divider() {
  return <div aria-hidden className="h-7 border-l border-tactical-line shrink-0 mx-1" />;
}

function PresetGroup({
  icon: Icon, label, hint, presets, value, disabled, touch, onSelect, children,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  /** `name`, when the text needs a unit to be understood, must contain the text: voice control matches what is on screen. */
  presets: { value: number; text: string; name?: string }[];
  value: number | null;
  disabled?: boolean;
  touch?: boolean;
  onSelect: (value: number) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`} className="flex items-center gap-1.5 shrink-0">
      <span title={hint} className="flex items-center gap-1.5 mr-0.5 cursor-help font-sans text-xs text-tactical-dim">
        <Icon className="w-4 h-4" aria-hidden />
        <span id={`${id}-label`} className="underline decoration-dotted underline-offset-4">{label}</span>
      </span>
      <span id={`${id}-hint`} className="sr-only">{hint}</span>
      {presets.map((preset) => {
        const active = value === preset.value;
        return (
          <button
            key={preset.text}
            type="button"
            aria-label={preset.name}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onSelect(preset.value)}
            className={`${touch ? 'min-h-[44px] min-w-[44px]' : 'h-8'} px-2 rounded-md border font-mono text-xs shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS} ${
              active
                ? 'border-signal-cyan bg-signal-cyan text-tactical-bg font-semibold'
                : 'border-tactical-border bg-tactical-bg text-tactical-text hover:border-signal-cyan hover:text-signal-cyan'
            }`}
          >
            {preset.text}
          </button>
        );
      })}
      {children}
    </div>
  );
}

export default function SimControls({
  running, onToggleRun, onStop, onStep, currentTime, speed, onSpeedChange, load, onLoadChange, seed, onSeedChange, onRestart,
  seedLocked, loadLocked, hasNote, onOpenNote, touch, extra,
}: Props) {
  const { t } = useTranslation();
  const max = t('editor.controls.max');
  const fieldHeight = touch ? 'min-h-[44px]' : 'h-8';

  // `relative` keeps the visually hidden texts inside the bar: without it they
  // escape the horizontal scroll and make the whole page scroll on a phone.
  return (
    <div
      role="toolbar"
      aria-label={t('editor.controls.title')}
      className={`relative tactical-panel mb-3 p-2 flex items-center gap-2 ${touch ? 'overflow-x-auto' : 'flex-wrap'}`}
    >
      <button
        type="button"
        onClick={onToggleRun}
        className={controlButton(touch, running ? 'border-signal-amber text-signal-amber hover:bg-signal-amber/10' : 'border-signal-green text-signal-green hover:bg-signal-green/10')}
      >
        {running ? <Pause className="w-4 h-4" aria-hidden /> : <Play className="w-4 h-4" aria-hidden />}
        {running ? t('editor.buttons.stop') : t('editor.buttons.start')}
      </button>
      <button type="button" onClick={onStop} title={t('editor.controls.stop_hint')} className={controlButton(touch)}>
        <Square className="w-4 h-4" aria-hidden /> {t('editor.controls.stop')}
      </button>
      <button type="button" onClick={onStep} title={t('editor.controls.step_hint')} className={controlButton(touch)}>
        <SkipForward className="w-4 h-4" aria-hidden /> {t('editor.buttons.step')}
      </button>

      {/* Live sim clock: lets users line chaos events (in seconds) up with
          what they see, and makes the running state unmissable. */}
      <div title={t('editor.labels.sim_time')} className="flex items-center gap-1.5 px-1 font-mono text-xs text-tactical-dim shrink-0 tabular-nums">
        <span aria-hidden className={`w-2 h-2 rounded-full ${running ? 'bg-signal-green animate-pulse motion-reduce:animate-none' : 'bg-tactical-line'}`} />
        t={Math.floor(currentTime)}s
      </div>

      <Divider />
      <PresetGroup
        icon={Gauge}
        label={t('editor.labels.speed')}
        hint={t('editor.controls.speed_hint')}
        presets={SPEED_PRESETS.map((v) => ({ value: v, text: v === Infinity ? max : `${formatAmount(v)}x` }))}
        value={speed}
        touch={touch}
        onSelect={onSpeedChange}
      >
        <AmountField
          label={t('editor.controls.custom_speed')}
          value={speed}
          unit="x"
          maxText={max}
          min={SPEED_MIN}
          max={SPEED_MAX}
          onCommit={onSpeedChange}
          className={`w-16 ${fieldHeight}`}
        />
      </PresetGroup>

      {onLoadChange && (
        <>
          <Divider />
          <PresetGroup
            icon={Activity}
            label={t('editor.controls.load')}
            hint={t(load === null ? 'editor.controls.load_empty' : 'editor.controls.load_hint')}
            presets={LOAD_PRESETS.map((v) => {
              const text = COMPACT[v] ?? String(v);
              return { value: v, text, name: `${text} req/s` };
            })}
            value={load ?? null}
            disabled={loadLocked || load === null}
            touch={touch}
            onSelect={onLoadChange}
          >
            <AmountField
              label={t('editor.controls.custom_load')}
              value={load ?? 0}
              unit=" req/s"
              min={0}
              max={LOAD_MAX}
              disabled={loadLocked || load === null}
              onCommit={onLoadChange}
              className={`w-32 ${fieldHeight}`}
            />
          </PresetGroup>
        </>
      )}

      <Divider />
      <div className={`${touch ? 'min-h-[44px]' : 'h-9'} inline-flex items-center rounded-md border border-tactical-border bg-tactical-bg shrink-0`}>
        <button
          type="button"
          onClick={onRestart}
          aria-label={t('editor.controls.restart')}
          title={t('editor.controls.restart')}
          className={`self-stretch px-2 rounded-l-md text-tactical-dim hover:text-signal-cyan ${FOCUS}`}
        >
          <RotateCcw className="w-4 h-4" aria-hidden />
        </button>
        <label className="flex items-center gap-1 pr-1 font-sans text-sm text-tactical-text">
          {t('editor.labels.seed')}
          <input
            type="number"
            value={seed}
            min={0}
            step={1}
            disabled={seedLocked}
            onChange={(e) => onSeedChange(e.target.value)}
            className={`w-16 bg-transparent px-1 py-1 text-right font-mono text-xs text-tactical-text rounded-sm disabled:opacity-60 ${FOCUS}`}
          />
        </label>
      </div>

      {onOpenNote && (
        <button type="button" onClick={onOpenNote} title={t('editor.controls.note_hint')} className={controlButton(touch)}>
          <StickyNote className="w-4 h-4" aria-hidden /> {t('editor.controls.note')}
          {hasNote && (
            <>
              <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-signal-amber" />
              <span className="sr-only">{t('editor.controls.has_note')}</span>
            </>
          )}
        </button>
      )}
      {extra}
    </div>
  );
}
