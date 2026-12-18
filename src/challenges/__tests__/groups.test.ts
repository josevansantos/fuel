// Groups (region/subnet frames) are layout only: a challenge attempt keeps
// them, and they never change what the evaluation measures.

import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '..';
import { toChallengeDesign } from '../graph';
import { evaluateDesign } from '../../evaluation/evaluate';
import { validateDesignPayload } from '../../simulator/engine/designSchema';

const challenge = CHALLENGES[0];
const sim = challenge.simulation;
const region = { id: 'regiao-a', label: 'Região A', position: { x: -100, y: -100 }, width: 2000, height: 1500 };
const grouped = {
  ...sim.reference,
  nodes: sim.reference.nodes.map((n, i) => (i % 2 === 0 ? { ...n, group: region.id } : n)),
  groups: [region],
};

describe('groups in a challenge', () => {
  // Bug: reopening a saved attempt dropped its groups but kept each
  // component's group, so the design no longer passed the schema.
  it('a saved attempt reopens with its groups', () => {
    const reopened = toChallengeDesign(sim, grouped);
    expect(reopened.groups).toEqual([region]);
    expect(() => validateDesignPayload(reopened)).not.toThrow();
  });

  it('a saved attempt reopens with its note', () => {
    expect(toChallengeDesign(sim, { ...sim.reference, note: 'Cache antes do banco' }).note).toBe('Cache antes do banco');
    expect(toChallengeDesign(sim, sim.reference)).not.toHaveProperty('note');
  });

  it('the evaluation does not depend on the groups', () => {
    const plain = evaluateDesign(sim, sim.reference);
    const withGroups = evaluateDesign(sim, grouped);
    expect(withGroups.passed).toBe(plain.passed);
    expect(withGroups.metrics).toEqual(plain.metrics);
  });
});
