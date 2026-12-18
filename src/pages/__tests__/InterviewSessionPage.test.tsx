// The session's clock: stages end by themselves at their deadline, also
// after a reload, and only go forward.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { InterviewDto } from '../../api/types';
import { FOLLOW_UPS } from '../../interview/followUps';
import { startClock } from '../../interview/stages';

const api = vi.hoisted(() => ({ getInterview: vi.fn(), updateInterview: vi.fn() }));
vi.mock('../../api/client', () => ({ api }));
// The clock is what is under test; the canvas has its own tests.
vi.mock('../../simulator/SimulatorEditor', () => ({ default: () => <div>editor</div> }));

const { default: InterviewSessionPage } = await import('../InterviewSessionPage');

const T0 = Date.UTC(2026, 11, 18, 19, 0, 0);
const problem = 'desafio-encurtador-urls';

function session(over: Partial<InterviewDto> = {}): InterviewDto {
  const clock = startClock(T0);
  return {
    id: 5, challengeId: problem, challengeVersion: 1, status: 'active', stage: clock.stage, result: null,
    createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(),
    followUp: FOLLOW_UPS[problem], clock, estimates: { peak: null }, design: null, deepDesign: null, ...over,
  };
}

async function open(s: InterviewDto) {
  api.getInterview.mockResolvedValue(s);
  render(
    <MemoryRouter initialEntries={[`/entrevista/${s.id}`]}>
      <Routes><Route path="/entrevista/:id" element={<InterviewSessionPage />} /></Routes>
    </MemoryRouter>,
  );
  // Let the session load.
  await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  api.getInterview.mockReset();
  api.updateInterview.mockReset().mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

const currentStage = () => document.querySelector('[aria-current="step"]')?.textContent;

describe('InterviewSessionPage', () => {
  it('shows the requirements without the scale, which would give the estimate away', async () => {
    vi.setSystemTime(T0 + 1000);
    await open(session());
    expect(currentStage()).toBe('1. Requisitos');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Encurtador de URL');
    expect(screen.queryByText('Escala')).not.toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('04:59');
  });

  it('moves to the next stage by itself when the time runs out, and saves it', async () => {
    vi.setSystemTime(T0 + 4 * 60_000 + 58_000);
    await open(session());
    expect(currentStage()).toBe('1. Requisitos');
    expect(screen.getByText('Falta 1 minuto para o fim da etapa Requisitos.')).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(currentStage()).toBe('2. Estimativas');
    expect(screen.getByRole('textbox', { name: /Pico de/ })).toBeInTheDocument();
    const patch = api.updateInterview.mock.calls.at(-1)![1];
    expect(patch.clock).toMatchObject({ stage: 'estimates', stageStartedAt: T0 + 5 * 60_000, spentMs: { requirements: 5 * 60_000 } });
  });

  it('opened after the tab was closed for a while, picks up at the stage the clock is in', async () => {
    // Seven minutes after the start: the requirements ended at 5, the estimates run until 10.
    vi.setSystemTime(T0 + 7 * 60_000);
    await open(session());
    expect(currentStage()).toBe('2. Estimativas');
    expect(screen.getByRole('timer')).toHaveTextContent('03:00');
  });

  it('keeps the estimate typed when the stage ends', async () => {
    const clock = { ...startClock(T0), stage: 'estimates' as const, stageStartedAt: T0 + 5 * 60_000, deadline: T0 + 10 * 60_000, spentMs: { requirements: 5 * 60_000 } };
    vi.setSystemTime(T0 + 9 * 60_000);
    await open(session({ clock, stage: 'estimates', estimates: { peak: 120_000 } }));
    expect(screen.getByRole('textbox', { name: /Pico de/ })).toHaveValue('120000');
    await act(async () => { vi.advanceTimersByTime(60_000); });
    const patch = api.updateInterview.mock.calls.at(-1)![1];
    expect(patch).toMatchObject({ clock: { stage: 'design' }, estimates: { peak: 120_000 } });
    expect(patch.design.nodes.map((n: { id: string }) => n.id)).toEqual(['users']);
    expect(currentStage()).toBe('3. Desenho');
    expect(screen.getByText('editor')).toBeInTheDocument();
    // No way to evaluate during the design: the result comes at the end.
    expect(screen.queryByRole('button', { name: 'Avaliar' })).not.toBeInTheDocument();
  });
});
