import { describe, expect, it } from 'vitest';
import { canConnect } from '../nodeCatalog';

describe('canConnect', () => {
  it('keeps databases as sinks except for CDC into a broker', () => {
    // Limitation: database → stream (CDC) could not be drawn at all.
    expect(canConnect('database', 'eventStream')).toBe(true);
    expect(canConnect('nosqlDb', 'messageQueue')).toBe(true);
    expect(canConnect('database', 'server')).toBe(false);
    expect(canConnect('server', 'database')).toBe(true);
    expect(canConnect('server', 'client')).toBe(false);
  });

  it('lets a database replicate to another database', () => {
    // Limitation: cross-region replication could not be drawn.
    expect(canConnect('nosqlDb', 'nosqlDb')).toBe(true);
    expect(canConnect('replicatedDb', 'database')).toBe(true);
    expect(canConnect('nosqlDb', 'searchIndex')).toBe(false);
  });
});
