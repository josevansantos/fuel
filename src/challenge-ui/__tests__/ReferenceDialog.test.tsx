// The reference solution: a modal with the reasons and a read-only canvas.
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getChallenge } from '../../challenges';

const editorProps = vi.hoisted(() => [] as { readOnly?: boolean; initialDesign?: unknown }[]);
vi.mock('../../simulator/SimulatorEditor', () => ({
  default: (props: { readOnly?: boolean; initialDesign?: unknown }) => {
    editorProps.push(props);
    return <div data-testid="editor" />;
  },
}));

const { default: ReferenceDialog } = await import('../ReferenceDialog');
const challenge = getChallenge('desafio-encurtador-urls')!;

describe('ReferenceDialog', () => {
  it('explains every decision and shows the reference read-only', () => {
    render(<ReferenceDialog challenge={challenge} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Solução de referência' });
    for (const d of challenge.rationale.decisions) {
      const decision = within(dialog).getByRole('article', { name: d.topic });
      expect(within(decision).getByText('Prós')).toBeInTheDocument();
      expect(within(decision).getByText('Contras')).toBeInTheDocument();
    }
    expect(editorProps.at(-1)?.readOnly).toBe(true);
  });

  it('closes from its button and from Escape, and the close button takes the focus', async () => {
    const onClose = vi.fn();
    render(<ReferenceDialog challenge={challenge} onClose={onClose} />);
    const close = screen.getByRole('button', { name: 'Fechar solução de referência' });
    expect(close).toHaveFocus();
    await userEvent.click(close);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
