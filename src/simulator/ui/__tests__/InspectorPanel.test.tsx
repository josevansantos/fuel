// Fuel ships Portuguese only, so these assertions use the pt labels.
// @vitest-environment jsdom
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import InspectorPanel from '../InspectorPanel';
import { defaultsForKind, type NodeConfig } from '../../engine/types';
import type { LimitField } from '../../engine/kindLimits';
import editor from '../../../locales/pt/editor.json';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'pt', fallbackLng: 'pt', resources: { pt: { translation: { editor } } }, interpolation: { escapeValue: false } });
});

function mount(config: NodeConfig, options: { readOnly?: boolean; challengeMode?: boolean; policyEditable?: boolean; serviceTimeFixed?: boolean; limitedFields?: LimitField[]; weightedTargets?: { id: string; label: string }[] } = {}) {
  const onChange = vi.fn();
  const onDelete = vi.fn();
  render(<I18nextProvider i18n={i18n}><InspectorPanel config={config} onChange={onChange} onDelete={onDelete} {...options} /></I18nextProvider>);
  return { onChange, onDelete };
}

describe('InspectorPanel configuration controls', () => {
  it('disables read-only controls through native semantics and prevents deletion', async () => {
    const { onChange, onDelete } = mount(defaultsForKind('server', 's', 'Server'), { readOnly: true });
    for (const slider of screen.getAllByRole('slider')) expect(slider).toBeDisabled();
    expect(screen.getByRole('textbox')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Excluir componente' })).toBeDisabled();
    await userEvent.click(screen.getByRole('switch', { name: 'Limitar fila de espera' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir componente' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('locks challenge reliability controls while allowing provisioned capacity edits', () => {
    mount(defaultsForKind('server', 's', 'Server'), { challengeMode: true });
    expect(screen.getByRole('slider', { name: 'Tempo de serviço' })).toBeEnabled();
    expect(screen.getByRole('slider', { name: 'Taxa de falha' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Novas tentativas após falha' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Distribuição' })).toBeDisabled();
  });

  it('locks a time the challenge fixes and says it is the outside world\'s', () => {
    mount(defaultsForKind('nosqlDb', 'kv', 'KV'), { challengeMode: true, policyEditable: true, serviceTimeFixed: true });
    expect(screen.getByRole('slider', { name: 'Tempo de leitura (por réplica)' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Tempo de escrita (por réplica)' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Nós do cluster' })).toBeEnabled();
    expect(screen.getAllByText(/Fixo no desafio: é o tempo do próprio sistema externo/)).toHaveLength(2);
  });

  it('locks what an outside-world limit fixes and points to the limits in the brief', () => {
    mount(defaultsForKind('shardRouter', 'r', 'Router'), { challengeMode: true, policyEditable: true, limitedFields: ['skew'] });
    expect(screen.getByRole('slider', { name: 'Desbalanceamento de shard' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Número de shards' })).toBeEnabled();
    expect(screen.getByText(/Fixo no desafio: é um limite do mundo de fora/)).toBeInTheDocument();
  });

  it('locks the time per request of a system a "Conserte" challenge hands over', () => {
    mount(defaultsForKind('autoScaler', 'api', 'API'), { challengeMode: true, policyEditable: true, limitedFields: ['serviceTimeMs'] });
    expect(screen.getByRole('slider', { name: 'Tempo de serviço' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Concorrência (c)' })).toBeEnabled();
    expect(screen.getByText(/limite do mundo de fora/)).toBeInTheDocument();
    expect(screen.queryByText(/tempo do próprio sistema externo/)).not.toBeInTheDocument();
  });

  it('keeps timeout and retries editable in a challenge while reality stays locked', () => {
    mount(defaultsForKind('server', 's', 'Server'), { challengeMode: true, policyEditable: true });
    expect(screen.getByRole('slider', { name: 'Taxa de falha' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Timeout local' })).toBeEnabled();
    expect(screen.getByRole('slider', { name: 'Novas tentativas após falha' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Distribuição' })).toBeDisabled();
  });

  it('lets a client stop generating traffic with an explicit zero rate', () => {
    const { onChange } = mount(defaultsForKind('client', 'c', 'Client'));
    const input = screen.getByRole('slider', { name: 'Taxa base' });
    expect(input).toHaveAttribute('min', '0');
    fireEvent.change(input, { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith({ baseRate: 0 });
  });

  it('does not expose processing-time controls for a client traffic source', () => {
    mount(defaultsForKind('client', 'c', 'Client'));
    expect(screen.queryByRole('slider', { name: 'Timeout local' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Distribuição' })).toBeNull();
  });

  it('exposes connected weighted targets and retains other target weights', () => {
    const config = { ...defaultsForKind('loadBalancer', 'lb', 'LB'), strategy: 'weighted' as const, weights: { a: 3, b: 1 } };
    const { onChange } = mount(config, { weightedTargets: [{ id: 'a', label: 'API A' }, { id: 'b', label: 'API B' }] });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Peso: API A' }), { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith({ weights: { a: 0, b: 1 } });
    expect(screen.getByRole('spinbutton', { name: 'Peso: API B' })).toHaveValue(1);
  });

  // Bug: the slider capped weights at 100, so a 1:300 split could not be drawn.
  it('accepts weights up to 1000 and clamps above it', () => {
    const config = { ...defaultsForKind('loadBalancer', 'lb', 'LB'), strategy: 'weighted' as const, weights: { a: 1, b: 1 } };
    const { onChange } = mount(config, { weightedTargets: [{ id: 'a', label: 'API A' }, { id: 'b', label: 'API B' }] });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Peso: API A' }), { target: { value: '300' } });
    expect(onChange).toHaveBeenLastCalledWith({ weights: { a: 300, b: 1 } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Peso: API A' }), { target: { value: '5000' } });
    expect(onChange).toHaveBeenLastCalledWith({ weights: { a: 1000, b: 1 } });
  });

  // Bug: the cron rate started at 1 req/s, so a job every 15 s could not be drawn.
  it('accepts a fractional cron rate', () => {
    const { onChange } = mount({ ...defaultsForKind('server', 's', 'Job'), cronEnabled: true, cronRate: 1 });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Taxa do cron' }), { target: { value: '0.07' } });
    expect(onChange).toHaveBeenLastCalledWith({ cronRate: 0.07 });
  });

  it('sets and clears a provider quota on an external dependency', () => {
    const { onChange } = mount({ ...defaultsForKind('externalDependency', 'p', 'Provedor'), rateLimit: 5 });
    expect(screen.getByRole('spinbutton', { name: 'Cota do provedor' })).toHaveValue(5);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cota do provedor' }), { target: { value: '1' } });
    expect(onChange).toHaveBeenLastCalledWith({ rateLimit: 1 });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cota do provedor' }), { target: { value: '0' } });
    expect(onChange).toHaveBeenLastCalledWith({ rateLimit: undefined });
  });

  it('supports a zero-size waiting room and restoring an unbounded queue', async () => {
    const { onChange } = mount({ ...defaultsForKind('server', 's', 'Server'), queueCapacity: 10 });
    fireEvent.change(screen.getByRole('slider', { name: 'Vagas na fila de espera' }), { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith({ queueCapacity: 0 });
    await userEvent.click(screen.getByRole('switch', { name: 'Limitar fila de espera' }));
    expect(onChange).toHaveBeenCalledWith({ queueCapacity: Infinity });
  });

  it('can enable a bounded waiting room from the default unbounded state', async () => {
    const { onChange } = mount(defaultsForKind('server', 's', 'Server'));
    expect(screen.queryByRole('slider', { name: 'Vagas na fila de espera' })).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Limitar fila de espera' }));
    expect(onChange).toHaveBeenCalledWith({ queueCapacity: 1000 });
  });

  it.each(['server', 'autoScaler'] as const)('keeps autoscale bounds and provisioned replicas coherent for %s', (kind) => {
    const { onChange } = mount({ ...defaultsForKind(kind, 's', 'Server'), autoScaleEnabled: true, minReplicas: 5, maxReplicas: 6, replicas: 5 });
    fireEvent.change(screen.getByRole('slider', { name: 'Mín. réplicas' }), { target: { value: '8' } });
    expect(onChange).toHaveBeenCalledWith({ minReplicas: 8, maxReplicas: 8, replicas: 8 });
    fireEvent.change(screen.getByRole('slider', { name: 'Máx. réplicas' }), { target: { value: '3' } });
    expect(onChange).toHaveBeenCalledWith({ minReplicas: 3, maxReplicas: 3, replicas: 3 });
  });

  it('edits retry backoff and jitter without losing the retry limit', async () => {
    const { onChange } = mount({ ...defaultsForKind('server', 's', 'Server'), retry: { maxRetries: 2, backoffBaseMs: 50, jitter: true } });
    fireEvent.change(screen.getByRole('slider', { name: 'Espera inicial entre tentativas' }), { target: { value: '400' } });
    expect(onChange).toHaveBeenCalledWith({ retry: { maxRetries: 2, backoffBaseMs: 400, jitter: true } });
    await userEvent.click(screen.getByRole('switch', { name: 'Variar espera aleatoriamente (jitter)' }));
    expect(onChange).toHaveBeenCalledWith({ retry: { maxRetries: 2, backoffBaseMs: 50, jitter: false } });
  });

  it('explains cache model limits instead of exposing an ineffective TTL control', () => {
    mount(defaultsForKind('cache', 'cache', 'Cache'));
    expect(screen.queryByRole('slider', { name: 'TTL' })).toBeNull();
    expect(screen.getByText(/Expiração por TTL, chaves e invalidação de dados não são simuladas/)).toBeVisible();
  });

  it('explains aggregate sharding instead of exposing an ineffective hash/range selector', () => {
    mount(defaultsForKind('shardRouter', 'sr', 'Router'));
    expect(screen.queryByRole('combobox', { name: 'Estratégia' })).toBeNull();
    expect(screen.getByText(/diferenças entre particionamento por hash ou intervalo não são simuladas/)).toBeVisible();
  });
});

describe('per-call writes to a store', () => {
  it('shows the store’s own mix by default and reports a new share', () => {
    const onEdgeWrites = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <InspectorPanel
          config={defaultsForKind('server', 'agg', 'Agregador')}
          onChange={vi.fn()}
          onDelete={vi.fn()}
          writeTargets={[{ id: 'db', label: 'Banco', storeDefault: 0.2 }]}
          onEdgeWrites={onEdgeWrites}
        />
      </I18nextProvider>,
    );
    const field = screen.getByRole('spinbutton', { name: 'Escritas para Banco' });
    expect(field).toHaveValue(20);
    fireEvent.change(field, { target: { value: '100' } });
    expect(onEdgeWrites).toHaveBeenCalledWith('db', 1);
  });
});
