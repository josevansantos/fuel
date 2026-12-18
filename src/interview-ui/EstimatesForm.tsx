import { useId, useState } from 'react';
import { parseEstimate, type EstimateQuestion } from '../interview/estimate';

interface Props {
  question: EstimateQuestion;
  /** The number saved so far; null when blank. */
  value: number | null;
  onChange: (value: number | null) => void;
}

/** The estimates stage: the peak, typed as people write numbers. */
export default function EstimatesForm({ question, value, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  const parsed = parseEstimate(text);
  const invalid = text.trim() !== '' && parsed === null;

  return (
    <section aria-labelledby={`${id}-title`} className="tactical-panel p-5 space-y-3">
      <h2 id={`${id}-title`} className="font-display text-lg font-semibold text-tactical-text">Estimativas</h2>
      <p className="text-sm text-tactical-dim">
        A partir do enunciado, estime o pico de tráfego real do sistema. A nota é a distância em ordens de grandeza: até 2× é uma boa estimativa,
        até 10× está na ordem de grandeza. A resposta aparece no resultado.
      </p>
      <label htmlFor={id} className="block text-sm font-medium text-tactical-text">{question.label}</label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={invalid}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseEstimate(e.target.value));
        }}
        className="w-64 bg-tactical-raised border border-tactical-border rounded-md px-2 py-1.5 font-mono text-sm text-tactical-text"
      />
      <p id={`${id}-hint`} className={`text-xs ${invalid ? 'text-signal-red' : 'text-tactical-label'}`}>
        {invalid ? 'Não é um número positivo. Exemplos: 150000, 150 mil, 1,5 milhão, 2k.' : parsed !== null ? `Lido como ${parsed.toLocaleString('pt-BR')} ${question.unit}.` : 'Exemplos: 150000, 150 mil, 1,5 milhão, 2k.'}
      </p>
    </section>
  );
}
