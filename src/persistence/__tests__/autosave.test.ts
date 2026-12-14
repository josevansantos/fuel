import { describe, expect, it } from 'vitest';
import type { DesignV2 } from '../../simulator/ui/persistence';
import { newerDesign } from '../autosave';

const design = (seed: number): DesignV2 => ({ version: '2.0', seed, profileType: 'constant', chaos: [], nodes: [], edges: [] });

describe('newerDesign', () => {
  it('prefers a local draft saved after the server copy', () => {
    const picked = newerDesign({ design: design(1), updatedAt: '2026-01-01T10:00:00Z' }, { design: design(2), savedAt: '2026-01-01T10:05:00Z' });
    expect(picked).toEqual({ design: design(2), fromDraft: true });
  });

  it('keeps the server copy when it is newer', () => {
    const picked = newerDesign({ design: design(1), updatedAt: '2026-01-01T10:05:00Z' }, { design: design(2), savedAt: '2026-01-01T10:00:00Z' });
    expect(picked).toEqual({ design: design(1), fromDraft: false });
  });

  it('falls back to whichever exists, or nothing', () => {
    expect(newerDesign(null, { design: design(2), savedAt: '2026-01-01T10:00:00Z' })?.fromDraft).toBe(true);
    expect(newerDesign({ design: design(1), updatedAt: '2026-01-01T10:00:00Z' }, null)?.fromDraft).toBe(false);
    expect(newerDesign(null, null)).toBeNull();
  });
});
