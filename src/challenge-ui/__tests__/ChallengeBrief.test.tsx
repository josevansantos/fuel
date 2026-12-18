// The brief shows what the challenge fixes: scenario, limits, failures, targets.
// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { getChallenge } from '../../challenges';
import editor from '../../locales/pt/editor.json';
import ChallengeBrief from '../ChallengeBrief';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
});

function renderBrief(id: string) {
  const challenge = getChallenge(id)!;
  render(<I18nextProvider i18n={i18n}><ChallengeBrief challenge={challenge} /></I18nextProvider>);
  return challenge;
}

describe('ChallengeBrief', () => {
  it('shows the statement, the outside-world limits and the scheduled failures', () => {
    const c = renderBrief('desafio-api-cotacao-moedas');
    expect(screen.getByRole('heading', { name: c.title, level: 1 })).toBeInTheDocument();
    const scenario = screen.getByRole('complementary', { name: 'Cenário e metas' });
    expect(within(scenario).getByRole('list', { name: 'Limites externos' })).toHaveTextContent(c.simulation.limits![0].description);
    for (const chaos of c.simulation.chaos) expect(within(scenario).getByText(chaos.description)).toBeInTheDocument();
  });

  it('lists every target the evaluation checks, with the kinds and rules it requires', () => {
    const c = renderBrief('ia-assistente-suporte-rag');
    const scenario = screen.getByRole('complementary', { name: 'Cenário e metas' });
    expect(within(scenario).getByText(/Latência p95 até/)).toBeInTheDocument();
    expect(within(scenario).getByText(/Sucesso de pelo menos/)).toBeInTheDocument();
    if (c.simulation.targets.budgetPerHour !== undefined) expect(within(scenario).getByText(/Custo médio até/)).toBeInTheDocument();
    expect(within(scenario).getByText('Usar: LLM, Modelo de Embedding, Banco Vetorial')).toBeInTheDocument();
  });

  it('warns that a "Conserte" challenge starts broken and requires the kinds of its design', () => {
    const c = renderBrief('conserte-tempestade-retries');
    expect(screen.getByRole('note')).toHaveTextContent('começa com um desenho que reprova');
    const scenario = screen.getByRole('complementary', { name: 'Cenário e metas' });
    expect(within(scenario).getByText('Usar: API Gateway, Servidor, Banco de Dados')).toBeInTheDocument();
    expect(within(scenario).getByRole('list', { name: 'Limites externos' })).toHaveTextContent(c.simulation.limits![0].description);
  });

  it('leaves out limits and failures a challenge does not have', () => {
    const c = renderBrief('desafio-encurtador-urls');
    expect(c.simulation.limits ?? []).toEqual([]);
    expect(screen.queryByRole('list', { name: 'Limites externos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});
