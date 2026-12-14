import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../challenges';
import { parseRequirements } from '../ChallengeBrief';

describe('parseRequirements', () => {
  it('splits "# Title" sections and strips list markers', () => {
    expect(parseRequirements('# Funcionais\n- Enviar URL\nVer cliques\n\n# Escala\n* 100M DAU')).toEqual([
      { heading: 'Funcionais', items: ['Enviar URL', 'Ver cliques'] },
      { heading: 'Escala', items: ['100M DAU'] },
    ]);
  });

  it('keeps items without a heading', () => {
    expect(parseRequirements('- a\n- b')).toEqual([{ heading: null, items: ['a', 'b'] }]);
  });

  it('gives every challenge at least one requirement', () => {
    for (const c of CHALLENGES) {
      expect(parseRequirements(c.requirements).flatMap((s) => s.items).length, c.id).toBeGreaterThan(0);
    }
  });
});
