// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationDto, NewEvaluationDto } from '../../api/types';
import { flushAllPendingEvaluations, flushPendingEvaluations, queueEvaluation, readPendingEvaluations } from '../pendingEvaluations';

const evaluation = (passed: boolean): NewEvaluationDto => ({ designHash: passed ? 'h-pass' : 'h-fail', passed, metrics: { p95Ms: 80, successRate: 0.999, costPerHour: 1.5 } });

const saved = (challengeId: string, ev: NewEvaluationDto, id = 1): EvaluationDto => ({ id, challengeId, ...ev, challengeVersion: ev.challengeVersion ?? null, hasDesign: ev.design !== undefined, createdAt: '2026-12-14T12:00:00Z' });

beforeEach(() => localStorage.clear());

describe('pending evaluations', () => {
  it('keeps a queued evaluation in the browser until the API records it', async () => {
    queueEvaluation('desafio-a', evaluation(true));
    expect(readPendingEvaluations('desafio-a')).toHaveLength(1);

    const send = vi.fn(async (challengeId: string, ev: NewEvaluationDto) => saved(challengeId, ev));
    const result = await flushPendingEvaluations('desafio-a', send);

    expect(send).toHaveBeenCalledWith('desafio-a', { ...evaluation(true), clientId: expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/) });
    expect(result.sent).toHaveLength(1);
    expect(result.remaining).toBe(0);
    expect(readPendingEvaluations('desafio-a')).toEqual([]);
  });

  it('sends the same clientId every time an entry is retried', async () => {
    queueEvaluation('desafio-a', evaluation(true));
    const { clientId } = readPendingEvaluations('desafio-a')[0];
    const send = vi.fn().mockRejectedValueOnce(new Error('reply lost')).mockImplementation(async (id: string, ev: NewEvaluationDto) => saved(id, ev));
    await flushPendingEvaluations('desafio-a', send);
    await flushPendingEvaluations('desafio-a', send);
    expect(send.mock.calls.map(([, ev]) => ev.clientId)).toEqual([clientId, clientId]);
  });

  it('stops at the first failure and keeps what was not sent, in order', async () => {
    queueEvaluation('desafio-a', evaluation(false));
    queueEvaluation('desafio-a', evaluation(true));

    const send = vi.fn().mockRejectedValue(new Error('offline'));
    const result = await flushPendingEvaluations('desafio-a', send);

    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ sent: [], remaining: 2 });
    expect(readPendingEvaluations('desafio-a').map((p) => p.evaluation.passed)).toEqual([false, true]);
  });

  it('does not lose an evaluation queued while a flush is running', async () => {
    queueEvaluation('desafio-a', evaluation(false));
    const send = vi.fn(async (challengeId: string, ev: NewEvaluationDto) => {
      queueEvaluation('desafio-a', evaluation(true));
      return saved(challengeId, ev);
    });
    await flushPendingEvaluations('desafio-a', send);
    expect(readPendingEvaluations('desafio-a').map((p) => p.evaluation.passed)).toEqual([true]);
  });

  it('flushes every challenge with something pending', async () => {
    queueEvaluation('desafio-a', evaluation(true));
    queueEvaluation('desafio-b', evaluation(false));
    localStorage.setItem('fuel:draft:attempt:desafio-c', '{}');

    const send = vi.fn(async (challengeId: string, ev: NewEvaluationDto) => saved(challengeId, ev));
    await flushAllPendingEvaluations(send);

    expect(send.mock.calls.map(([id]) => id).sort()).toEqual(['desafio-a', 'desafio-b']);
    expect(readPendingEvaluations('desafio-a')).toEqual([]);
    expect(readPendingEvaluations('desafio-b')).toEqual([]);
  });

  it('ignores a corrupt queue instead of throwing', () => {
    localStorage.setItem('fuel:pending-evaluations:desafio-a', 'not json');
    expect(readPendingEvaluations('desafio-a')).toEqual([]);
  });
});
