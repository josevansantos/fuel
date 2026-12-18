import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../challenges';
import { drawChallenge, eligible, INTERVIEW_POOL } from '../draw';

const none = { passedIds: new Set<string>(), recentIds: [] as string[] };

describe('interview problem bank', () => {
  it('has every challenge but the "Conserte" ones, which do not start from scratch', () => {
    expect(INTERVIEW_POOL).toHaveLength(CHALLENGES.filter((c) => c.track !== 'fix').length);
    expect(INTERVIEW_POOL.some((c) => c.simulation.starter)).toBe(false);
  });

  it('filters by track, level, difficulty and whether the challenge was passed', () => {
    const seniors = eligible(INTERVIEW_POOL, { track: 'interview', level: 'Sênior', includePassed: true }, new Set());
    expect(seniors.length).toBeGreaterThan(0);
    expect(seniors.every((c) => c.track === 'interview' && c.level === 'Sênior')).toBe(true);
    const easyCore = eligible(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, new Set());
    expect(easyCore.every((c) => c.difficulty === 'Fácil')).toBe(true);
    const passed = new Set([easyCore[0].id]);
    expect(eligible(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: false }, passed).map((c) => c.id)).not.toContain(easyCore[0].id);
  });

  it('draws with the random source it is given', () => {
    const all = eligible(INTERVIEW_POOL, { includePassed: true }, new Set());
    expect(drawChallenge(INTERVIEW_POOL, { includePassed: true }, none, () => 0)?.id).toBe(all[0].id);
    expect(drawChallenge(INTERVIEW_POOL, { includePassed: true }, none, () => 0.999999)?.id).toBe(all[all.length - 1].id);
  });

  it('leaves out the recent sessions\' problems', () => {
    const easyCore = eligible(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, new Set());
    const recentIds = easyCore.slice(0, -1).map((c) => c.id);
    for (const r of [0, 0.5, 0.99]) {
      expect(drawChallenge(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, { passedIds: new Set(), recentIds }, () => r)?.id).toBe(easyCore[easyCore.length - 1].id);
    }
  });

  it('when only recent problems are left, still avoids the last one', () => {
    const easyCore = eligible(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, new Set());
    const recentIds = easyCore.map((c) => c.id);
    for (const r of [0, 0.5, 0.99]) {
      expect(drawChallenge(INTERVIEW_POOL, { track: 'core', difficulty: 'Fácil', includePassed: true }, { passedIds: new Set(), recentIds }, () => r)?.id).not.toBe(recentIds[0]);
    }
  });

  it('returns null when the filters leave nothing', () => {
    expect(drawChallenge(INTERVIEW_POOL, { track: 'fix', includePassed: true }, none)).toBeNull();
  });
});
