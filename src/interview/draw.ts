// Picking the interview's problem: any challenge that starts from scratch
// (the "Conserte" ones start from a broken design, which an interview does
// not), narrowed by the user's filters, avoiding the last sessions' problems.

import { CHALLENGES, type Challenge, type Track } from '../challenges';

/** The problem bank: every challenge but the "Conserte" track. */
export const INTERVIEW_POOL: readonly Challenge[] = CHALLENGES.filter((c) => c.track !== 'fix');

export interface DrawFilters {
  track?: Track;
  /** Seniority (interview track) or stage (AI track). */
  level?: string;
  difficulty?: string;
  /** Also draw problems the user already passed as a challenge. */
  includePassed: boolean;
}

/** The problems the filters allow. */
export function eligible(pool: readonly Challenge[], filters: DrawFilters, passedIds: ReadonlySet<string>): Challenge[] {
  return pool.filter((c) =>
    (filters.track === undefined || c.track === filters.track)
    && (filters.level === undefined || c.level === filters.level)
    && (filters.difficulty === undefined || c.difficulty === filters.difficulty)
    && (filters.includePassed || !passedIds.has(c.id)));
}

/**
 * One problem at random among the eligible ones, leaving out those of the
 * recent sessions (`recentIds`, newest first). When the filters leave only
 * recent ones, it still avoids the last one, so two sessions in a row never
 * get the same problem while there is another. Null when nothing is eligible.
 */
export function drawChallenge(
  pool: readonly Challenge[],
  filters: DrawFilters,
  history: { passedIds: ReadonlySet<string>; recentIds: readonly string[] },
  random: () => number = Math.random,
): Challenge | null {
  const candidates = eligible(pool, filters, history.passedIds);
  if (candidates.length === 0) return null;
  const recent = new Set(history.recentIds);
  const fresh = candidates.filter((c) => !recent.has(c.id));
  const notLast = candidates.filter((c) => c.id !== history.recentIds[0]);
  const from = fresh.length > 0 ? fresh : notLast.length > 0 ? notLast : candidates;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}
