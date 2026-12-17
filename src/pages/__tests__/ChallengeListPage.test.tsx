// The challenge list: tracks, progress badges and the approved count.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ProgressEntryDto } from '../../api/types';
import { CHALLENGES } from '../../challenges';

const api = vi.hoisted(() => ({ getProgress: vi.fn(), addEvaluation: vi.fn() }));
vi.mock('../../api/client', () => ({ api }));

const { default: ChallengeListPage } = await import('../ChallengeListPage');

const entry = (challengeId: string, status: ProgressEntryDto['status']): ProgressEntryDto => ({ challengeId, status, updatedAt: '2026-12-10T09:30:00Z', evaluations: 1 });

function renderList() {
  render(<MemoryRouter><ChallengeListPage /></MemoryRouter>);
}

const card = (title: RegExp) => screen.getByRole('link', { name: title });

beforeEach(() => {
  localStorage.clear();
  api.getProgress.mockReset();
  api.addEvaluation.mockReset();
});

describe('ChallengeListPage', () => {
  it('counts only challenges approved on their current version', async () => {
    api.getProgress.mockResolvedValue([
      entry('desafio-encurtador-urls', 'passed'),
      entry('desafio-api-cotacao-moedas', 'outdated'),
      entry('desafio-upload-imagens', 'started'),
    ]);
    renderList();

    expect(await screen.findByText(`de ${CHALLENGES.length} aprovados`, { exact: false })).toHaveTextContent(`1 de ${CHALLENGES.length} aprovados`);
    expect(within(card(/Encurtador de URL/)).getByText('Aprovado')).toBeInTheDocument();
    expect(within(card(/Cotação de Moedas/)).getByText('Aprovado em versão anterior')).toBeInTheDocument();
    expect(within(card(/Hospedagem de Imagens/)).getByText('Em andamento')).toBeInTheDocument();
    expect(within(card(/Web Crawler/)).getByText('Não iniciado')).toBeInTheDocument();
  });

  it('switches tracks and shows how many challenges each one has', async () => {
    api.getProgress.mockResolvedValue([]);
    renderList();

    const ai = screen.getByRole('tab', { name: /Sistemas de IA/ });
    expect(ai).toHaveTextContent(String(CHALLENGES.filter((c) => c.track === 'ai').length));
    expect(screen.getByRole('tab', { name: /Fundamentos/ })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(ai);
    expect(ai).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: /Assistente de Suporte com RAG/ })).toHaveAttribute('href', '/desafios/ia-assistente-suporte-rag');
    expect(screen.queryByRole('link', { name: /Encurtador de URL/ })).not.toBeInTheDocument();
  });

  it('shows each track\'s approved share and filters the challenges by status', async () => {
    api.getProgress.mockResolvedValue([
      entry('desafio-encurtador-urls', 'passed'),
      entry('desafio-api-cotacao-moedas', 'outdated'),
      entry('desafio-upload-imagens', 'started'),
    ]);
    renderList();
    const core = CHALLENGES.filter((c) => c.track === 'core').length;
    expect(await screen.findByRole('tab', { name: new RegExp(`Fundamentos 1/${core}`) })).toBeInTheDocument();

    const filters = screen.getByRole('radiogroup', { name: 'Filtrar por status' });
    await userEvent.click(within(filters).getByRole('radio', { name: 'Aprovados' }));
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/desafios/desafio-encurtador-urls']);

    await userEvent.click(within(filters).getByRole('radio', { name: 'Em andamento' }));
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href')).sort()).toEqual(['/desafios/desafio-api-cotacao-moedas', '/desafios/desafio-upload-imagens']);

    await userEvent.click(screen.getByRole('tab', { name: /Sistemas de IA/ }));
    expect(screen.getByText('Nenhum desafio desta trilha com esse status.')).toBeInTheDocument();
    await userEvent.click(within(filters).getByRole('radio', { name: 'Todos' }));
    expect(screen.getAllByRole('link')).toHaveLength(CHALLENGES.filter((c) => c.track === 'ai').length);
  });

  it('keeps the challenges usable when the progress cannot load', async () => {
    api.getProgress.mockRejectedValue(new Error('offline'));
    renderList();

    expect(await screen.findByRole('status')).toHaveTextContent('Não foi possível carregar o progresso');
    expect(card(/Encurtador de URL/)).toBeInTheDocument();
  });
});
