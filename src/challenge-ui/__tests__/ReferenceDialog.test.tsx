// The reference solution: hints in three stages, then a read-only canvas.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
const firstDecision = challenge.rationale.decisions[0];

beforeEach(() => {
  localStorage.clear();
  editorProps.length = 0;
});

describe('ReferenceDialog', () => {
  it('reveals the numbers, then the decisions, then the read-only design', async () => {
    render(<ReferenceDialog challenge={challenge} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Solução de referência' });
    expect(within(dialog).getByText(challenge.rationale.estimates[0])).toBeInTheDocument();
    expect(within(dialog).queryByRole('article')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(challenge.simulation.referenceNotes)).not.toBeInTheDocument();
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver as decisões' }));
    const decision = within(dialog).getByRole('article', { name: firstDecision.topic });
    expect(within(decision).getByText('Prós')).toBeInTheDocument();
    expect(within(decision).queryByText(/^No desenho:/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver o desenho de referência' }));
    expect(within(dialog).getByText(challenge.simulation.referenceNotes)).toBeInTheDocument();
    expect(within(within(dialog).getByRole('article', { name: firstDecision.topic })).getByText(/^No desenho:/)).toBeInTheDocument();
    expect(screen.getByTestId('editor')).toBeInTheDocument();
    expect(editorProps.at(-1)?.readOnly).toBe(true);
  });

  it('jumps to the whole reference on request and reopens where it was left', async () => {
    const { unmount } = render(<ReferenceDialog challenge={challenge} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ver tudo de uma vez' }));
    expect(screen.getByTestId('editor')).toBeInTheDocument();
    unmount();
    render(<ReferenceDialog challenge={challenge} onClose={() => {}} />);
    expect(screen.getByText(/Etapa 3 de 3/)).toBeInTheDocument();
    expect(screen.getByTestId('editor')).toBeInTheDocument();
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
