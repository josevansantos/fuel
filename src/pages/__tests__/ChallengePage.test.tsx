// The page is tested with the editor and the simulation stubbed: these cases
// cover how evaluations are kept and shown, not the canvas or the engine.
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { EvaluationDto, NewEvaluationDto } from '../../api/types';
import { getChallenge, nextInTrack } from '../../challenges';
import { toChallengeDesign } from '../../challenges/graph';
import type { EvaluationResult } from '../../evaluation/evaluate';
import editor from '../../locales/pt/editor.json';
import type { DesignV2 } from '../../simulator/ui/persistence';

const api = vi.hoisted(() => ({
  getAttempt: vi.fn(),
  saveAttempt: vi.fn(),
  listEvaluations: vi.fn(),
  addEvaluation: vi.fn(),
  getProgress: vi.fn(),
  getEvaluationDesign: vi.fn(),
}));
vi.mock('../../api/client', () => ({ api }));
type EditorProps = { toolbarExtra?: React.ReactNode; initialDesign?: DesignV2; onDesignChange?: (d: DesignV2) => void };
const editorStub = vi.hoisted(() => ({ props: null as unknown }));
vi.mock('../../simulator/SimulatorEditor', () => ({
  default: (props: EditorProps) => {
    editorStub.props = props;
    return <div data-testid="editor">{props.toolbarExtra}</div>;
  },
}));
vi.mock('../../evaluation/evaluate', () => ({
  evaluateDesignAsync: vi.fn(
    async (): Promise<EvaluationResult> => ({
      passed: true,
      checks: [],
      metrics: { p95Ms: 120, successRate: 0.999, costPerHour: 2 },
      series: [],
      bottlenecks: [],
      bottleneckIds: [],
      story: [],
      triggers: [],
    }) as unknown as EvaluationResult,
  ),
}));

const { default: ChallengePage } = await import('../ChallengePage');
const { default: ChallengeListPage } = await import('../ChallengeListPage');
const { RETRY_DELAY_MS } = await import('../../persistence/autosave');
const { queueEvaluation, readPendingEvaluations } = await import('../../persistence/pendingEvaluations');

const CHALLENGE = 'desafio-upload-imagens';
const i18n = createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
  Element.prototype.scrollIntoView ??= () => {};
  // Recharts' ResponsiveContainer needs it; jsdom has none.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.getAttempt.mockResolvedValue(null);
  api.saveAttempt.mockResolvedValue({});
  api.listEvaluations.mockResolvedValue([]);
  api.getProgress.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

// What the API answers: the evaluation as recorded, on the challenge's current version unless it says otherwise.
const stored = (ev: NewEvaluationDto, id: number, createdAt = '2026-12-10T09:30:00Z'): EvaluationDto => ({
  id,
  challengeId: CHALLENGE,
  createdAt,
  ...ev,
  challengeVersion: ev.challengeVersion ?? getChallenge(CHALLENGE)!.simulation.version,
  hasDesign: ev.design !== undefined,
});

function renderAt(path: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<ChallengeListPage />} />
          <Route path="/desafios/:id" element={<ChallengePage />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

describe('ChallengePage evaluation history', () => {
  it('shows the saved history when a challenge is reopened, before any new evaluation', async () => {
    api.listEvaluations.mockResolvedValue([
      stored({ designHash: 'a', passed: false, metrics: { p95Ms: 900, successRate: 0.8, costPerHour: 1 } }, 1),
    ]);
    renderAt(`/desafios/${CHALLENGE}`);

    const history = await screen.findByRole('region', { name: 'Avaliações anteriores' });
    expect(within(history).getByRole('cell', { name: 'reprovado' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Resultado da avaliação' })).not.toBeInTheDocument();
  });

  it('marks an evaluation that ran against an earlier version of the challenge', async () => {
    api.listEvaluations.mockResolvedValue([
      { ...stored({ designHash: 'a', passed: true, metrics: { p95Ms: 90, successRate: 1, costPerHour: 1 } }, 1), challengeVersion: null },
    ]);
    renderAt(`/desafios/${CHALLENGE}`);

    const history = await screen.findByRole('region', { name: 'Avaliações anteriores' });
    expect(within(history).getByRole('cell', { name: 'aprovado (versão anterior do desafio)' })).toBeInTheDocument();
  });

  it('shows no history section when the challenge was never evaluated', async () => {
    renderAt(`/desafios/${CHALLENGE}`);
    await screen.findByRole('button', { name: 'Avaliar' });
    expect(api.listEvaluations).toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Avaliações anteriores' })).not.toBeInTheDocument();
  });
});

describe('ChallengePage when the design changes', () => {
  it('keeps the result while the note is written, and drops it when the design changes', async () => {
    api.addEvaluation.mockImplementation(async (_id: string, ev: NewEvaluationDto) => stored(ev, 9));
    renderAt(`/desafios/${CHALLENGE}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Avaliar' }));
    const result = () => screen.queryByRole('region', { name: 'Resultado da avaliação' });
    await screen.findByRole('region', { name: 'Resultado da avaliação' });

    const { initialDesign, onDesignChange } = editorStub.props as Required<EditorProps>;
    const noted = { ...initialDesign, note: 'O banco é o gargalo' };
    act(() => onDesignChange(noted));
    expect(result()).toBeInTheDocument();
    act(() => onDesignChange({ ...noted, nodes: noted.nodes.map((n) => ({ ...n, position: { x: 1, y: 1 } })) }));
    expect(result()).toBeNull();
  });
});

describe('ChallengePage after a pass', () => {
  it('points to the next challenge of the track', async () => {
    api.addEvaluation.mockImplementation(async (_id: string, ev: NewEvaluationDto) => stored(ev, 9));
    renderAt(`/desafios/${CHALLENGE}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Avaliar' }));
    const next = nextInTrack(CHALLENGE)!;
    expect(await screen.findByRole('link', { name: `Próximo desafio da trilha: ${next.title}` })).toHaveAttribute('href', `/desafios/${next.id}`);
  });
});

describe('ChallengePage restoring an earlier design', () => {
  it('puts the evaluated design back and saves it as the attempt', async () => {
    const earlier = toChallengeDesign(getChallenge(CHALLENGE)!.simulation, getChallenge(CHALLENGE)!.simulation.reference);
    api.listEvaluations.mockResolvedValue([stored({ designHash: 'a', passed: true, metrics: { p95Ms: 90, successRate: 1, costPerHour: 1 }, design: earlier }, 4)]);
    api.getEvaluationDesign.mockResolvedValue(earlier);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt(`/desafios/${CHALLENGE}`);

    await userEvent.click(await screen.findByRole('button', { name: /^Restaurar o desenho avaliado em/ }));

    expect(api.getEvaluationDesign).toHaveBeenCalledWith(CHALLENGE, 4);
    await vi.waitFor(() => expect(api.saveAttempt).toHaveBeenCalled(), { timeout: 3000 });
    const savedDesign = api.saveAttempt.mock.calls.at(-1)![1];
    expect(savedDesign.nodes.map((n: { id: string }) => n.id)).toEqual(earlier.nodes.map((n) => n.id));
  });
});

describe('ChallengePage evaluations the API could not record', () => {
  it('keeps the evaluation in the browser and sends it again later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.addEvaluation.mockRejectedValueOnce(new Error('offline')).mockImplementation(async (_id: string, ev: NewEvaluationDto) => stored(ev, 7, new Date().toISOString()));
    renderAt(`/desafios/${CHALLENGE}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Avaliar' }));
    const pendingRow = await screen.findByRole('cell', { name: 'aprovado (aguardando envio)' });
    expect(pendingRow).toBeInTheDocument();
    expect(readPendingEvaluations(CHALLENGE)).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    });

    expect(api.addEvaluation).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('cell', { name: 'aprovado' })).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: 'aprovado (aguardando envio)' })).not.toBeInTheDocument();
    expect(readPendingEvaluations(CHALLENGE)).toEqual([]);
  });

  it('sends what an earlier visit left pending before loading the history', async () => {
    const ev: NewEvaluationDto = { designHash: 'b', passed: true, metrics: { p95Ms: 100, successRate: 1, costPerHour: 1 } };
    queueEvaluation(CHALLENGE, ev);
    let recorded: EvaluationDto[] = [];
    api.addEvaluation.mockImplementation(async (_id: string, e: NewEvaluationDto) => {
      recorded = [stored(e, 3)];
      return recorded[0];
    });
    api.listEvaluations.mockImplementation(async () => recorded);

    renderAt(`/desafios/${CHALLENGE}`);

    const history = await screen.findByRole('region', { name: 'Avaliações anteriores' });
    expect(within(history).getAllByRole('cell', { name: 'aprovado' })).toHaveLength(1);
    expect(readPendingEvaluations(CHALLENGE)).toEqual([]);
  });
});

describe('ChallengeListPage with evaluations left pending', () => {
  it('sends them before loading the progress', async () => {
    queueEvaluation(CHALLENGE, { designHash: 'c', passed: true, metrics: { p95Ms: 100, successRate: 1, costPerHour: 1 } });
    let passed = false;
    api.addEvaluation.mockImplementation(async (_id: string, e: NewEvaluationDto) => {
      passed = true;
      return stored(e, 4);
    });
    api.getProgress.mockImplementation(async () =>
      passed ? [{ challengeId: CHALLENGE, status: 'passed', updatedAt: '2026-12-14T12:00:00Z', evaluations: 1 }] : [],
    );

    renderAt('/');

    expect(await screen.findByText('Aprovado')).toBeInTheDocument();
    expect(api.addEvaluation).toHaveBeenCalledTimes(1);
    expect(readPendingEvaluations(CHALLENGE)).toEqual([]);
  });
});
