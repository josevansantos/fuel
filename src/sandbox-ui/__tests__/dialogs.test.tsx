// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { CHALLENGES } from '../../challenges';
import { starterDesign } from '../../challenges/graph';
import DrillsDialog from '../DrillsDialog';
import ShareDialog from '../ShareDialog';

const design = starterDesign(CHALLENGES[0].simulation);
const noop = () => {};

describe('ShareDialog', () => {
  afterEach(() => vi.restoreAllMocks());

  it('copies the link', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ShareDialog design={design} onClose={noop} />);
    const field = screen.getByRole('textbox', { name: 'Link do desenho' });
    await waitFor(() => expect(field).toHaveDisplayValue(/\/simulador#desenho=/));
    await user.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(write).toHaveBeenCalledWith((field as HTMLInputElement).value);
    expect(await screen.findByText('Link copiado.')).toBeInTheDocument();
  });

  it('leaves the link selected when the browser blocks the clipboard', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    render(<ShareDialog design={design} onClose={noop} />);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Link do desenho' });
    await waitFor(() => expect(field.value).not.toBe(''));
    await user.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(await screen.findByText(/use Ctrl\/Cmd\+C/)).toBeInTheDocument();
    expect(field.selectionEnd! - field.selectionStart!).toBe(field.value.length);
  });
});

describe('DrillsDialog', () => {
  it('links to every challenge', () => {
    render(<MemoryRouter><DrillsDialog open onClose={noop} /></MemoryRouter>);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href')).sort()).toEqual(CHALLENGES.map((c) => `/desafios/${c.id}`).sort());
  });
});
