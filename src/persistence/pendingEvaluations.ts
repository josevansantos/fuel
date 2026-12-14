// Evaluations waiting to reach the API. Like the design draft, an evaluation
// is written to localStorage first and removed only once the API has recorded
// it, so one run while the API is down still counts towards the progress.
// A reply can be lost after the API recorded the evaluation (a reload mid
// request), so each entry carries a clientId and the API ignores a resend.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { EvaluationDto, NewEvaluationDto } from '../api/types';
import { RETRY_DELAY_MS } from './autosave';

export interface PendingEvaluation {
  /** Browser-made id, sent as clientId: a resend after a lost reply is recorded once. */
  clientId: string;
  evaluation: NewEvaluationDto;
  /** When the evaluation ran in the browser. */
  queuedAt: string;
}

export type SendEvaluation = (challengeId: string, evaluation: NewEvaluationDto) => Promise<EvaluationDto>;

const PREFIX = 'fuel:pending-evaluations:';

function newClientId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readPendingEvaluations(challengeId: string): PendingEvaluation[] {
  try {
    const raw = localStorage.getItem(PREFIX + challengeId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as PendingEvaluation[]) : [];
  } catch {
    return [];
  }
}

function writePendingEvaluations(challengeId: string, pending: PendingEvaluation[]): void {
  try {
    if (pending.length === 0) localStorage.removeItem(PREFIX + challengeId);
    else localStorage.setItem(PREFIX + challengeId, JSON.stringify(pending));
  } catch {
    /* storage full or disabled: the evaluation is only as safe as the API call */
  }
}

export function queueEvaluation(challengeId: string, evaluation: NewEvaluationDto): PendingEvaluation {
  const entry: PendingEvaluation = { clientId: newClientId(), evaluation, queuedAt: new Date().toISOString() };
  writePendingEvaluations(challengeId, [...readPendingEvaluations(challengeId), entry]);
  return entry;
}

/**
 * Send the queued evaluations of one challenge, oldest first. Stops at the
 * first failure so the history keeps its order; what was not sent stays queued.
 */
export async function flushPendingEvaluations(challengeId: string, send: SendEvaluation): Promise<{ sent: EvaluationDto[]; remaining: number }> {
  const sent: EvaluationDto[] = [];
  for (const entry of readPendingEvaluations(challengeId)) {
    try {
      sent.push(await send(challengeId, { ...entry.evaluation, clientId: entry.clientId }));
    } catch {
      break;
    }
    // Re-read: another evaluation may have been queued while this one was in flight.
    writePendingEvaluations(challengeId, readPendingEvaluations(challengeId).filter((p) => p.clientId !== entry.clientId));
  }
  return { sent, remaining: readPendingEvaluations(challengeId).length };
}

/** Challenge ids with evaluations waiting in this browser. */
export function challengesWithPendingEvaluations(): string[] {
  const ids: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) ids.push(key.slice(PREFIX.length));
    }
  } catch {
    /* storage disabled: nothing pending */
  }
  return ids;
}

export async function flushAllPendingEvaluations(send: SendEvaluation): Promise<void> {
  for (const challengeId of challengesWithPendingEvaluations()) {
    await flushPendingEvaluations(challengeId, send);
  }
}

/**
 * Queue-and-send for the challenge page. `record` queues an evaluation and
 * tries to send it; `flush` sends what is queued. Failed sends are retried
 * every RETRY_DELAY_MS while the page is open. `onSent` receives what the
 * API recorded, newest first.
 */
export function usePendingEvaluations(challengeId: string, send: SendEvaluation, onSent: (saved: EvaluationDto[]) => void) {
  const [pending, setPending] = useState<PendingEvaluation[]>(() => readPendingEvaluations(challengeId));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const unmounted = useRef(false);
  const sendRef = useRef(send);
  sendRef.current = send;
  const onSentRef = useRef(onSent);
  onSentRef.current = onSent;

  const flush = useCallback((): Promise<void> => {
    // One flush at a time, so the same entry is never sent twice.
    if (inFlight.current) return inFlight.current.then(() => flush());
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const run = (async () => {
      const { sent, remaining } = await flushPendingEvaluations(challengeId, sendRef.current);
      if (unmounted.current) return;
      setPending(readPendingEvaluations(challengeId));
      if (sent.length > 0) onSentRef.current([...sent].reverse());
      if (remaining > 0) timer.current = setTimeout(() => void flush(), RETRY_DELAY_MS);
    })();
    inFlight.current = run.finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [challengeId]);

  const record = useCallback(
    (evaluation: NewEvaluationDto): Promise<void> => {
      queueEvaluation(challengeId, evaluation);
      setPending(readPendingEvaluations(challengeId));
      return flush();
    },
    [challengeId, flush],
  );

  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return { pending, record, flush };
}
