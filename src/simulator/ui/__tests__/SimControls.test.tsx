// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import '../../../i18n';
import SimControls from '../SimControls';

function setup(props: Partial<ComponentProps<typeof SimControls>> = {}) {
  const on = {
    onToggleRun: vi.fn(), onStop: vi.fn(), onStep: vi.fn(), onSpeedChange: vi.fn(),
    onLoadChange: vi.fn(), onSeedChange: vi.fn(), onRestart: vi.fn(), onOpenNote: vi.fn(),
  };
  render(<SimControls running={false} currentTime={0} speed={5} load={10} seed={1} {...on} {...props} />);
  return on;
}
const speed = () => within(screen.getByRole('group', { name: 'Velocidade' }));
const load = () => within(screen.getByRole('group', { name: 'Carga' }));

describe('SimControls', () => {
  it('runs, stops and repeats the run', async () => {
    const on = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Executar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Parar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Repetir do início com esta semente' }));
    expect(on.onToggleRun).toHaveBeenCalledOnce();
    expect(on.onStop).toHaveBeenCalledOnce();
    expect(on.onRestart).toHaveBeenCalledOnce();
  });

  it('offers to pause while running', () => {
    setup({ running: true });
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Executar' })).toBeNull();
  });

  it('marks the current speed and changes it', async () => {
    const on = setup();
    expect(speed().getByRole('button', { name: '5x' })).toHaveAttribute('aria-pressed', 'true');
    expect(speed().getByRole('button', { name: '1x' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(speed().getByRole('button', { name: '0,25x' }));
    await userEvent.click(speed().getByRole('button', { name: 'máx' }));
    expect(on.onSpeedChange.mock.calls).toEqual([[0.25], [Infinity]]);
  });

  it('shows "máx" at the top speed', () => {
    setup({ speed: Infinity });
    expect(speed().getByRole('textbox')).toHaveValue('máx');
    expect(speed().getByRole('button', { name: 'máx' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('applies a typed value only on Enter, within the limits', async () => {
    const on = setup();
    const field = speed().getByRole('textbox', { name: 'Outra velocidade' });
    await userEvent.clear(field);
    await userEvent.type(field, '9999');
    expect(on.onSpeedChange).not.toHaveBeenCalled();
    await userEvent.type(field, '{Enter}');
    expect(on.onSpeedChange).toHaveBeenCalledExactlyOnceWith(1000);
  });

  it('keeps the old value on Escape and on text that is not a number', async () => {
    const on = setup();
    const field = load().getByRole('textbox', { name: 'Outra carga' });
    for (const typed of ['500{Escape}', 'muito{Enter}']) {
      await userEvent.clear(field);
      await userEvent.type(field, typed);
      expect(field).toHaveValue('10 req/s');
    }
    expect(on.onLoadChange).not.toHaveBeenCalled();
  });

  it('changes the load by button or by hand', async () => {
    const on = setup();
    expect(load().getByRole('button', { name: '10 req/s' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(load().getByRole('button', { name: '1M req/s' }));
    const field = load().getByRole('textbox');
    await userEvent.clear(field);
    await userEvent.type(field, '2,5k{Enter}');
    expect(on.onLoadChange.mock.calls).toEqual([[1_000_000], [2500]]);
  });

  it('turns the load off when nothing generates traffic', () => {
    setup({ load: null });
    for (const button of load().getAllByRole('button')) expect(button).toBeDisabled();
    expect(load().getByRole('textbox')).toBeDisabled();
  });

  it('in a challenge, hides the load and locks the seed, but still repeats the run', () => {
    setup({ load: undefined, onLoadChange: undefined, seedLocked: true });
    expect(screen.queryByRole('group', { name: 'Carga' })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Semente' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Repetir do início com esta semente' })).toBeEnabled();
  });

  // Bug: "1k" was named "1.000 req/s" and "máx" was "Velocidade máxima", so
  // saying what is on the button did not reach it (WCAG 2.5.3).
  it('names every preset with the text it shows', () => {
    setup();
    for (const button of [...speed().getAllByRole('button'), ...load().getAllByRole('button')]) {
      expect(button).toHaveAccessibleName(expect.stringContaining(button.textContent!));
    }
  });

  it('says when the design has a note', () => {
    setup({ hasNote: true });
    expect(screen.getByRole('button', { name: /^Nota.*preenchida/ })).toBeInTheDocument();
  });
});
