import { describe, expect, it } from 'vitest';
import { getChallenge } from '../../challenges';
import { graph, node } from '../../challenges/graph';
import { STARTER_CLIENT_ID } from '../../challenges/types';
import { evaluateDesign } from '../evaluate';
import { explainRun, type NodeSecond, type RunSecond } from '../explain';

const idle: NodeSecond = { utilization: 0.5, arrivalRate: 100, failedRate: 0, droppedRate: 0, retriedRate: 0 };

/** Seconds 1..n with a healthy system, then `change` applied to each. */
function run(n: number, change: (t: number, s: RunSecond) => RunSecond = (_t, s) => s): RunSecond[] {
  return Array.from({ length: n }, (_, i) => {
    const time = i + 1;
    return change(time, { time, p95: 50, successRate: 1, nodes: { api: { ...idle }, db: { ...idle } } });
  });
}

const base = { labels: { api: 'API', db: 'Banco' }, targets: { p95Ms: 100, minSuccessRate: 0.99 }, warmupSec: 5, triggers: [] };

describe('explainRun', () => {
  it('tells nothing about a healthy run', () => {
    expect(explainRun({ ...base, seconds: run(30) })).toEqual([]);
  });

  it('ignores the warm-up and tells saturation, latency and failure in time order', () => {
    const seconds = run(30, (t, s) =>
      t >= 3 && t < 25
        ? { ...s, p95: 400, successRate: 0.9, nodes: { api: { ...idle }, db: { ...idle, utilization: 1.2, droppedRate: 40 } } }
        : s,
    );
    const story = explainRun({ ...base, seconds });
    expect(story.map((e) => [e.time, e.kind])).toEqual([
      [6, 'saturate'],
      [6, 'latency'],
      [6, 'fail'],
      [25, 'recover'],
    ]);
    expect(story[2].text).toBe('A taxa de sucesso cai para 90,0% (meta 99,0%); quem mais perde é Banco (40 req/s).');
  });

  it('names retries only when they add a real share of the load', () => {
    const small = run(20, (t, s) => (t === 10 ? { ...s, nodes: { ...s.nodes, api: { ...idle, retriedRate: 5 } } } : s));
    expect(explainRun({ ...base, seconds: small }).some((e) => e.kind === 'amplify')).toBe(false);
    const big = run(20, (t, s) => (t === 10 ? { ...s, nodes: { ...s.nodes, api: { ...idle, retriedRate: 60 } } } : s));
    expect(explainRun({ ...base, seconds: big })).toContainEqual({
      time: 10,
      kind: 'amplify',
      text: 'As novas tentativas de API somam 60 req/s (60,0% do que chega): a carga que causou a falha cresce.',
    });
  });

  it('calls a failure self-sustaining only when a trigger started it and it outlived the trigger', () => {
    const triggers = [{ time: 10, until: 15, text: 'O banco cai.' }];
    const afterTrigger = run(30, (t, s) => (t >= 11 ? { ...s, successRate: 0.5 } : s));
    expect(explainRun({ ...base, triggers, seconds: afterTrigger }).at(-1)).toEqual({
      time: 30,
      kind: 'stuck',
      text: 'A execução termina ainda abaixo da meta mesmo depois do fim do gatilho (15 s): uma falha que se sustenta sozinha.',
    });
    const fromTheStart = run(30, (t, s) => (t >= 6 ? { ...s, successRate: 0.5 } : s));
    expect(explainRun({ ...base, triggers, seconds: fromTheStart }).at(-1)?.text).toBe('A execução termina ainda abaixo da meta.');
  });
});

describe('the story of an evaluation', () => {
  it('starts with the scenario spike and tells how the naive design breaks', () => {
    const c = getChallenge('desafio-votacao-reality-show')!;
    const naive = graph([node('server', 'api', 'API', 0, 100), node('database', 'db', 'Banco', 0, 200)], [[STARTER_CLIENT_ID, 'api'], ['api', 'db']]);
    const story = evaluateDesign(c.simulation, naive).story;
    expect(story).toContainEqual({ time: 20, kind: 'trigger', text: 'A carga sobe para 4× a base até 30 s.' });
    expect(story.map((e) => e.kind)).toContain('fail');
    expect(story.at(-1)).toMatchObject({ kind: 'stuck', text: 'A execução termina ainda abaixo da meta.' });
  });

  it('returns the triggers for the charts', () => {
    const c = getChallenge('desafio-votacao-reality-show')!;
    expect(evaluateDesign(c.simulation, c.simulation.reference).triggers).toEqual([{ time: 20, until: 30, text: 'A carga sobe para 4× a base até 30 s.' }]);
  });

  it('names a scheduled failure only when it hits a component of the design', () => {
    const c = getChallenge('desafio-api-cotacao-moedas')!;
    const withProvider = evaluateDesign(c.simulation, c.simulation.reference).story;
    expect(withProvider.filter((e) => e.kind === 'trigger').map((e) => e.text)).toEqual([c.simulation.chaos[0].description]);
    const without = graph([node('server', 'api', 'API', 0, 100)], [[STARTER_CLIENT_ID, 'api']]);
    expect(evaluateDesign(c.simulation, without).story.some((e) => e.kind === 'trigger')).toBe(false);
  });
});
