// Every reference comes with the reasons behind it. The rationale names the
// reference components it explains, so when a reference changes and its text
// does not, this fails.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { AI_RATIONALES } from '../rationale/ai';
import { CORE_RATIONALES } from '../rationale/core';
import { FIX_RATIONALES } from '../rationale/fix';
import { INTERVIEW_RATIONALES } from '../rationale/interview';
import { STARTER_CLIENT_ID } from '../types';

describe('reference rationale catalog', () => {
  it('has no rationale for a challenge that does not exist', () => {
    const ids = new Set(CHALLENGES.map((c) => c.id));
    const all = [...Object.keys(CORE_RATIONALES), ...Object.keys(INTERVIEW_RATIONALES), ...Object.keys(AI_RATIONALES), ...Object.keys(FIX_RATIONALES)];
    expect(all.filter((id) => !ids.has(id))).toEqual([]);
    expect(all).toHaveLength(CHALLENGES.length);
  });
});

describe.each(CHALLENGES.map((c) => [c.id, c] as const))('%s rationale', (_id, c) => {
  const { rationale } = c;
  const referenceIds = new Set(c.simulation.reference.nodes.map((n) => n.id));

  it('derives numbers from the statement and says what is left out', () => {
    expect(rationale.estimates.length).toBeGreaterThanOrEqual(2);
    expect(rationale.outOfScope.length).toBeGreaterThanOrEqual(1);
  });

  it('weighs every decision: criteria, pros, cons and alternatives', () => {
    expect(rationale.decisions.length).toBeGreaterThanOrEqual(3);
    for (const d of rationale.decisions) {
      expect(d.why.length, d.topic).toBeGreaterThan(80);
      expect(d.pros.length, d.topic).toBeGreaterThanOrEqual(2);
      expect(d.cons.length, d.topic).toBeGreaterThanOrEqual(2);
      expect(d.alternatives.length, d.topic).toBeGreaterThanOrEqual(1);
    }
  });

  it('only names components that exist in the reference', () => {
    const named = rationale.decisions.flatMap((d) => d.components);
    expect(named.filter((id) => !referenceIds.has(id) || id === STARTER_CLIENT_ID)).toEqual([]);
  });

  it('explains every component of the reference', () => {
    const named = new Set(rationale.decisions.flatMap((d) => d.components));
    const unexplained = [...referenceIds].filter((id) => id !== STARTER_CLIENT_ID && !named.has(id));
    expect(unexplained).toEqual([]);
  });
});
