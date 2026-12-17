// The result of an evaluation, target by target.
// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { getChallenge } from '../../challenges';
import type { EvaluationResult } from '../../evaluation/evaluate';
import editor from '../../locales/pt/editor.json';
import EvaluationPanel, { axisTop } from '../EvaluationPanel';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const sim = getChallenge('ia-assistente-suporte-rag')!.simulation;

function result(overrides: Partial<EvaluationResult>): EvaluationResult {
  return {
    passed: false,
    checks: [],
    metrics: { p95Ms: 0, successRate: 1, costPerHour: 0, offered: 0, succeeded: 0, deliveryRate: 1, deliveryP95Ms: 0 },
    series: [],
    bottlenecks: [],
    bottleneckIds: [],
    story: [],
    triggers: [],
    ...overrides,
  };
}

function renderPanel(r: EvaluationResult) {
  render(<I18nextProvider i18n={i18n}><EvaluationPanel sim={sim} result={r} history={[]} /></I18nextProvider>);
  return screen.getByRole('region', { name: 'Resultado da avaliação' });
}

const item = (panel: HTMLElement, label: string) => within(panel).getByText(label, { exact: true }).closest('li')!;

describe('EvaluationPanel', () => {
  it('marks each target met or not, with the measured value against the target', () => {
    const panel = renderPanel(
      result({
        checks: [
          { id: 'p95', passed: false, value: 2400, target: 2000 },
          { id: 'successRate', passed: true, value: 0.995, target: 0.99 },
        ],
      }),
    );
    expect(within(panel).getByRole('heading', { name: /Reprovado/ })).toBeInTheDocument();
    expect(within(item(panel, 'Latência p95')).getByLabelText('não cumprida')).toBeInTheDocument();
    expect(item(panel, 'Latência p95')).toHaveTextContent(/meta ≤/);
    expect(within(item(panel, 'Taxa de sucesso')).getByLabelText('cumprida')).toBeInTheDocument();
  });

  it('names required kinds that are missing and those no request reaches', () => {
    const panel = renderPanel(result({ checks: [{ id: 'requiredKinds', passed: false, missing: ['vectorDb'], idle: ['llm'] }] }));
    expect(item(panel, 'Componentes exigidos')).toHaveTextContent('faltando: Banco Vetorial; sem tráfego: LLM');
  });

  it('tells why it happened, second by second', () => {
    const panel = renderPanel(
      result({
        story: [
          { time: 20, kind: 'trigger', text: 'A carga sobe para 4× a base até 30 s.' },
          { time: 21, kind: 'fail', text: 'A taxa de sucesso cai para 80,0% (meta 99,0%).' },
        ],
      }),
    );
    const items = within(within(panel).getByRole('list', { name: 'Por que aconteceu' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['20 sA carga sobe para 4× a base até 30 s.', '21 sA taxa de sucesso cai para 80,0% (meta 99,0%).']);
  });

  it('charts p95, success and cost every time, and delivery when the challenge sets a target for it', () => {
    const point = { time: 1, p95: 10, successRate: 1, offeredLoad: 1, costPerHour: 1, deliveryRate: null };
    const captions = (challengeId: string) => {
      document.body.innerHTML = '';
      render(<I18nextProvider i18n={i18n}><EvaluationPanel sim={getChallenge(challengeId)!.simulation} result={result({ series: [point] })} history={[]} /></I18nextProvider>);
      return screen.getAllByRole('figure').map((f) => f.querySelector('figcaption')?.textContent);
    };
    expect(captions('desafio-votacao-reality-show')).toEqual([
      'Latência p95 por segundo (ms)',
      'Taxa de sucesso por segundo (%)',
      'Custo por segundo (US$/h)',
      'Entrega assíncrona por segundo (%)',
    ]);
    expect(captions('desafio-encurtador-urls')).not.toContain('Entrega assíncrona por segundo (%)');
    // With a delivery target but no message in the run, it says so instead of an empty chart.
    captions('desafio-votacao-reality-show');
    expect(screen.getByText(/Nenhuma mensagem assíncrona nesta execução/)).toBeInTheDocument();
  });

  it('says which evaluation it compares with and stops comparing on request', async () => {
    const onStop = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <EvaluationPanel
          sim={sim}
          result={result({})}
          history={[]}
          comparison={{ label: '12/12/2026, 06:30:00', result: result({ passed: true, metrics: { ...result({}).metrics, p95Ms: 90, successRate: 0.995, costPerHour: 4 } }) }}
          onStopComparing={onStop}
        />
      </I18nextProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Comparando com a avaliação de 12/12/2026, 06:30:00 (linha cinza tracejada): aprovada, p95 90 ms');
    await userEvent.click(screen.getByRole('button', { name: 'Parar de comparar' }));
    expect(onStop).toHaveBeenCalled();
  });

  it('offers the load limit search only after a pass, and tells the limit in real units', async () => {
    const onFind = vi.fn();
    const failed = renderPanel(result({ passed: false }));
    expect(within(failed).queryByRole('button', { name: 'Quanto aguenta?' })).not.toBeInTheDocument();
    document.body.innerHTML = '';

    render(<I18nextProvider i18n={i18n}><EvaluationPanel sim={sim} result={result({ passed: true })} history={[]} onFindLimit={onFind} /></I18nextProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Quanto aguenta?' }));
    expect(onFind).toHaveBeenCalled();
    document.body.innerHTML = '';

    const limit = { holds: 2.5, breaksAt: 2.75, failedChecks: ['p95' as const], bottlenecks: ['Banco'], runs: 6 };
    render(<I18nextProvider i18n={i18n}><EvaluationPanel sim={sim} result={result({ passed: true })} history={[]} limit={{ status: 'done', limit }} /></I18nextProvider>);
    const real = Math.round(sim.scale.realPeak * 2.5).toLocaleString('pt-BR');
    expect(screen.getByRole('region', { name: 'Quanto aguenta' })).toHaveTextContent(
      `Aguenta até 2,5× a carga do desafio (≈ ${real} ${sim.scale.unit} reais). Com 2,75×, reprova em: latência p95; gargalo: Banco.`,
    );
  });

  it('rounds the top of a chart axis up, so floating-point noise never prints', () => {
    expect(axisTop(25 * 1.1)).toBe(28);
    expect(axisTop(0.412)).toBe(0.42);
  });

  it('leaves the story out when nothing happened', () => {
    const panel = renderPanel(result({ passed: true }));
    expect(within(panel).queryByRole('list', { name: 'Por que aconteceu' })).not.toBeInTheDocument();
  });

  it('says when every target is met and names the bottlenecks', () => {
    const panel = renderPanel(result({ passed: true, checks: [{ id: 'p95', passed: true, value: 100, target: 2000 }], bottlenecks: ['Orquestrador'] }));
    expect(within(panel).getByRole('heading', { name: 'Aprovado: todas as metas cumpridas' })).toBeInTheDocument();
    expect(within(panel).getByText('Gargalos (100% de uso): Orquestrador. Destacados no canvas.')).toBeInTheDocument();
  });
});
