// The interview's start: filters, the draw and the sessions so far.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { InterviewSummaryDto } from '../../api/types';
import { eligible, INTERVIEW_POOL } from '../../interview/draw';

const api = vi.hoisted(() => ({ listInterviews: vi.fn(), getProgress: vi.fn(), createInterview: vi.fn() }));
vi.mock('../../api/client', () => ({ api }));

const { default: InterviewPage } = await import('../InterviewPage');

const summary = (over: Partial<InterviewSummaryDto>): InterviewSummaryDto => ({
  id: 1, challengeId: 'desafio-encurtador-urls', challengeVersion: 1, status: 'finished', stage: 'result', result: null,
  createdAt: '2026-12-10T19:00:00Z', updatedAt: '2026-12-10T19:45:00Z', ...over,
});

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/entrevista']}>
      <Routes>
        <Route path="/entrevista" element={<InterviewPage />} />
        <Route path="/entrevista/:id" element={<p>sessão aberta</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  api.listInterviews.mockReset().mockResolvedValue([]);
  api.getProgress.mockReset().mockResolvedValue([]);
  api.createInterview.mockReset();
});

describe('InterviewPage', () => {
  it('draws a problem within the filters and opens the session', async () => {
    api.createInterview.mockResolvedValue({ id: 7 });
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Trilha' }), 'interview');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Nível' }), 'Sênior');
    const allowed = eligible(INTERVIEW_POOL, { track: 'interview', level: 'Sênior', includePassed: true }, new Set()).map((c) => c.id);
    expect(screen.getByText(`${allowed.length} problemas possíveis`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sortear problema e começar' }));
    expect(await screen.findByText('sessão aberta')).toBeInTheDocument();
    const [challengeId, clock] = api.createInterview.mock.calls[0];
    expect(allowed).toContain(challengeId);
    expect(clock).toMatchObject({ stage: 'requirements' });
    expect(clock.deadline - clock.stageStartedAt).toBe(5 * 60_000);
  });

  it('leaves out passed challenges when asked, down to none', async () => {
    const easyCore = eligible(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, new Set());
    api.getProgress.mockResolvedValue(easyCore.map((c) => ({ challengeId: c.id, status: 'passed', updatedAt: '', evaluations: 1 })));
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Trilha' }), 'core');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dificuldade' }), 'Fácil');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir desafios que já aprovei' }));
    expect(await screen.findByText('0 problemas possíveis')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sortear problema e começar' })).toBeDisabled();
  });

  it('offers the "Conserte" track nowhere: an interview starts from scratch', () => {
    renderPage();
    const tracks = [...(screen.getByRole('combobox', { name: 'Trilha' }) as HTMLSelectElement).options].map((o) => o.textContent);
    expect(tracks).toEqual(['Todas', 'Fundamentos', 'Entrevista', 'Sistemas de IA']);
  });

  it('points to the interview in progress and lists the earlier ones with their outcome', async () => {
    api.listInterviews.mockResolvedValue([
      summary({ id: 3, status: 'active', stage: 'design', result: null }),
      summary({
        id: 2,
        result: {
          base: { passed: true, metrics: { p95Ms: 40, successRate: 1, costPerHour: 10 }, failed: [] },
          followUp: { passed: false, metrics: { p95Ms: 400, successRate: 0.9, costPerHour: 10 }, failed: ['p95'] },
          estimate: { given: 100_000, answer: 150_000, grade: 'close' },
        },
      }),
      summary({ id: 1, status: 'abandoned', stage: 'estimates' }),
    ]);
    renderPage();
    expect(await screen.findByRole('link', { name: /Continuar/ })).toHaveAttribute('href', '/entrevista/3');
    expect(screen.getByText('Desenho aprovado · aprofundamento reprovado · estimativa boa')).toBeInTheDocument();
    expect(screen.getByText('Encerrada antes do fim')).toBeInTheDocument();
  });
});
