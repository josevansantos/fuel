import { useRef, useState } from 'react';
import { formatAmount, parseAmount } from './amount';

interface Props {
  label: string;
  /** Infinity shows `maxText`. */
  value: number;
  unit: string;
  maxText?: string;
  min: number;
  max: number;
  disabled?: boolean;
  onCommit: (value: number) => void;
  className?: string;
}

/**
 * A number with its unit inside the field ("5x", "10 req/s"). What is typed is
 * applied on Enter or when the field loses focus, never halfway ("1" on the
 * way to "1000"); Escape or something that is not a number keeps the old value.
 */
export default function AmountField({ label, value, unit, maxText, min, max, disabled, onCommit, className = '' }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const shown = value === Infinity ? maxText ?? '' : `${formatAmount(value)}${unit}`;

  const commit = () => {
    const parsed = draft === null || cancelled.current ? null : parseAmount(draft);
    cancelled.current = false;
    setDraft(null);
    if (parsed === null) return;
    const next = Math.min(max, Math.max(min, parsed));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={draft ?? shown}
      disabled={disabled}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className={`rounded-md border border-tactical-border bg-tactical-bg px-2 text-right font-mono text-xs text-tactical-text disabled:opacity-40 ${className}`}
    />
  );
}
