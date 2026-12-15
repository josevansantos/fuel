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
});
