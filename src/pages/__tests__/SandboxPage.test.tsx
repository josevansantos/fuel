// The free simulator: an unsaved design stays in the browser until "Salvar",
// and saved designs open from the list. The editor is stubbed.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { getChallenge } from '../../challenges';
import { starterDesign } from '../../challenges/graph';
import { writeDraft, readDraft } from '../../persistence/autosave';
import { shareUrl } from '../../persistence/shareLink';
import type { DesignV2 } from '../../simulator/ui/persistence';

const design: DesignV2 = starterDesign(getChallenge('desafio-encurtador-urls')!.simulation);
const other: DesignV2 = { ...design, seed: 99 };

const api = vi.hoisted(() => ({ listSandbox: vi.fn(), createSandbox: vi.fn(), updateSandbox: vi.fn(), getSandbox: vi.fn(), deleteSandbox: vi.fn() }));
vi.mock('../../api/client', () => ({ api }));
vi.mock('../../simulator/SimulatorEditor', () => ({
  default: ({ initialDesign, onDesignChange }: { initialDesign?: DesignV2 | null; onDesignChange?: (d: DesignV2) => void }) => {
    useEffect(() => onDesignChange?.(initialDesign ?? design), []);
    return <div data-testid="editor" data-seed={(initialDesign ?? design).seed} />;
  },
}));

const { default: SandboxPage } = await import('../SandboxPage');

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.listSandbox.mockResolvedValue([]);
});

describe('SandboxPage', () => {
  it('saves a new design under its title and then reports it saved', async () => {
    api.createSandbox.mockImplementation(async (title: string, d: DesignV2) => ({ id: 1, title, design: d, updatedAt: '2026-12-10T09:30:00Z' }));
    render(<SandboxPage />);
    expect(screen.getByRole('status')).toHaveTextContent('Não salvo (guardado neste navegador)');

    const title = screen.getByRole('textbox', { name: 'Título do desenho' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Meu encurtador');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(api.createSandbox).toHaveBeenCalledWith('Meu encurtador', design);
    expect(await screen.findByText('Salvo')).toBeInTheDocument();
  });

  it('keeps the design in the browser when saving fails', async () => {
    api.createSandbox.mockRejectedValue(new Error('offline'));
    render(<SandboxPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar. O desenho continua guardado neste navegador.');
    expect(screen.getByRole('status')).toHaveTextContent('Não salvo');
  });

  it('opens a saved design from the list', async () => {
    api.listSandbox.mockResolvedValue([{ id: 7, title: 'Fila de votos', updatedAt: '2026-12-10T09:30:00Z' }]);
    api.getSandbox.mockResolvedValue({ id: 7, title: 'Fila de votos', design: other, updatedAt: '2026-12-10T09:30:00Z' });
    render(<SandboxPage />);

    await userEvent.click(await screen.findByText('Meus desenhos (1)'));
    await userEvent.click(screen.getByRole('button', { name: /^Fila de votos/ }));

    expect(api.getSandbox).toHaveBeenCalledWith(7);
    expect(await screen.findByDisplayValue('Fila de votos')).toBeInTheDocument();
    expect(screen.getByTestId('editor')).toHaveAttribute('data-seed', '99');
  });
});

describe('SandboxPage share link', () => {
  const openLink = async (d: DesignV2) => window.history.replaceState(null, '', new URL(await shareUrl(d, window.location.origin)).hash);
  const seed = () => screen.getByTestId('editor').getAttribute('data-seed');

  it('opens the design of the link and cleans the address', async () => {
    await openLink(other);
    render(<SandboxPage />);
    expect(await screen.findByDisplayValue('Desenho compartilhado')).toBeInTheDocument();
    expect(seed()).toBe('99');
    expect(window.location.hash).toBe('');
  });

  it('asks before replacing an unsaved design, and keeps it on refusal', async () => {
    writeDraft('sandbox:unsaved', design);
    await openLink(other);
    render(<SandboxPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ficar com o meu' }));
    expect(seed()).toBe(String(design.seed));
    expect(readDraft('sandbox:unsaved')?.design.seed).toBe(design.seed);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('replaces the unsaved design when asked to', async () => {
    writeDraft('sandbox:unsaved', design);
    await openLink(other);
    render(<SandboxPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir o do link' }));
    expect(seed()).toBe('99');
  });

  it('reports a damaged link and keeps the current design', async () => {
    window.history.replaceState(null, '', '#desenho=quebrado');
    render(<SandboxPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Este link de desenho está incompleto ou corrompido.');
    expect(seed()).toBe(String(design.seed));
  });
});
