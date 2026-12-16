import { describe, it, expect } from 'vitest';
import { stableHash } from '../stableHash';

describe('stableHash', () => {
  it('produces stable digests for equivalent object key order', () => {
    expect(stableHash({ a: 1, b: 2 })).toBe(stableHash({ b: 2, a: 1 }));
    expect(stableHash(null)).toBe(stableHash(undefined));
  });

  it('returns a 64-char SHA-256 hex digest', () => {
    const hash = stableHash({ nodes: [], edges: [] });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  // Recorded with crypto-js before it was replaced. Stored evaluations keep
  // these hashes, so any SHA-256 implementation must reproduce them exactly,
  // including UTF-8 encoding of non-ASCII labels.
  it('keeps the digests stored by earlier versions', () => {
    expect(stableHash({ nodes: [], edges: [] })).toBe(
      '57501e5c6808b3e14852a4ea21dc7873abf9409032a06f9b740c973e83f62cf7',
    );
    expect(stableHash({ label: 'Usuários ⚡ 日本' })).toBe(
      '5f10e4397b3807a0cb7351dc7804c652c75a8e8633e357bbd46a9bc43ff4159d',
    );
  });

  it('changes when architecture content changes', () => {
    expect(stableHash({ nodes: [1], edges: [] })).not.toBe(
      stableHash({ nodes: [2], edges: [] }),
    );
  });
});
