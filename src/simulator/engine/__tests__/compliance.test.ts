import { describe, it, expect } from 'vitest';
import { evaluateCompliance, findDualWrites, ComplianceNode, ComplianceEdge } from '../compliance';
import { PRESETS } from '../scenarios';

function n(id: string, kind: string): ComplianceNode {
  return { id, kind };
}
function e(source: string, target: string): ComplianceEdge {
  return { source, target };
}

/** client → lb → server → db: the canonical compliant shape. */
const GOOD_NODES = [n('c', 'client'), n('lb', 'loadBalancer'), n('s', 'server'), n('db', 'database')];
const GOOD_EDGES = [e('c', 'lb'), e('lb', 's'), e('s', 'db')];

describe('evaluateCompliance', () => {
  it('accepts a classic three-tier system', () => {
    const r = evaluateCompliance(GOOD_NODES, GOOD_EDGES);
    expect(r.ok).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it('flags a missing traffic source', () => {
    const r = evaluateCompliance(
      [n('s', 'server'), n('db', 'database')],
      [e('s', 'db')]
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('client_present');
  });

  it('flags the database-only cheat', () => {
    const r = evaluateCompliance([n('c', 'client'), n('db', 'database')], [e('c', 'db')]);
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('service_present');
    expect(r.violations).toContain('no_client_to_db');
  });

  it('flags the cache-only cheat (stateless system)', () => {
    const r = evaluateCompliance(
      [n('c', 'client'), n('cache', 'cache')],
      [e('c', 'cache')]
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('database_present');
    expect(r.violations).toContain('service_present');
  });

  it('flags a client that cannot reach a database through the service tier', () => {
    // The server exists but is disconnected; the client dead-ends in a cache.
    const r = evaluateCompliance(
      [n('c', 'client'), n('cache', 'cache'), n('s', 'server'), n('db', 'database')],
      [e('c', 'cache'), e('s', 'db')]
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('path_to_db');
  });

  it('rejects a path that skips the service tier (client → cache → db)', () => {
    const r = evaluateCompliance(
      [n('c', 'client'), n('cache', 'cache'), n('s', 'server'), n('db', 'database')],
      [e('c', 'cache'), e('cache', 'db'), e('s', 'db')]
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('path_to_db');
  });

  it('does not follow dangling edges through a missing component', () => {
    const r = evaluateCompliance(GOOD_NODES, [
      e('c', 'missing'), e('missing', 's'), e('s', 'db'),
    ]);
    expect(r.ok).toBe(false);
    expect(r.violations).toContain('path_to_db');
  });

  it('flags a cache with no miss path to a database', () => {
    const r = evaluateCompliance(
      [...GOOD_NODES, n('cache', 'cache')],
      [...GOOD_EDGES, e('s', 'cache')]
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toEqual(['cache_miss_path']);
  });

  it('accepts a cache that forwards misses to the database', () => {
    const r = evaluateCompliance(
      [n('c', 'client'), n('s', 'server'), n('cache', 'cache'), n('db', 'database')],
      [e('c', 's'), e('s', 'cache'), e('cache', 'db')]
    );
    expect(r.ok).toBe(true);
  });

  it('flags a direct client → database edge even when a valid path exists', () => {
    const r = evaluateCompliance(GOOD_NODES, [...GOOD_EDGES, e('c', 'db')]);
    expect(r.ok).toBe(false);
    expect(r.violations).toEqual(['no_client_to_db']);
  });

  it('accepts replicated databases as persistence', () => {
    const r = evaluateCompliance(
      [n('c', 'client'), n('s', 'server'), n('db', 'replicatedDb')],
      [e('c', 's'), e('s', 'db')]
    );
    expect(r.ok).toBe(true);
  });

  it('skips path rules while entity prerequisites are failing (no cascade)', () => {
    const r = evaluateCompliance([n('c', 'client')], []);
    expect(r.violations).toEqual(['database_present', 'service_present']);
  });

  it('flags an empty canvas', () => {
    const r = evaluateCompliance([], []);
    expect(r.ok).toBe(false);
  });

  // The rules must not flag realistic architectures: challenge evaluation
  // runs them on every design. Not every sandbox preset complies (some have
  // no relational database on purpose), so this keeps an explicit list of
  // complete client -> service -> data architectures.
  it.each(['read-heavy-cache', 'social-feed', 'microservice-mesh', 'video-streaming', 'ticket-booking'])(
    'accepts the %s preset',
    (presetId) => {
      const preset = PRESETS.find((p) => p.id === presetId);
      expect(preset, `preset ${presetId} exists`).toBeDefined();
      const r = evaluateCompliance(
        preset!.nodes.map((pn) => ({ id: pn.config.id, kind: pn.config.kind })),
        preset!.edges.map((ed) => ({ source: ed.source, target: ed.target }))
      );
      expect(r.violations, `${presetId} should be compliant`).toEqual([]);
    },
  );
});

describe('findDualWrites', () => {
  const nodes = [
    { id: 'c', kind: 'client' },
    { id: 'api', kind: 'server', callMode: 'sequential' },
    { id: 'db', kind: 'database' },
    { id: 's', kind: 'eventStream' },
  ];

  it('flags a service that writes the database and publishes itself', () => {
    expect(findDualWrites(nodes, [{ source: 'api', target: 'db' }, { source: 'api', target: 's' }])).toEqual(['api']);
    const split = nodes.map((n) => (n.id === 'api' ? { ...n, callMode: 'split' } : n));
    expect(findDualWrites(split, [{ source: 'api', target: 'db' }, { source: 'api', target: 's', async: true }])).toEqual(['api']);
  });

  it('accepts the outbox (CDC from the database) and a split', () => {
    expect(findDualWrites(nodes, [{ source: 'api', target: 'db' }, { source: 'db', target: 's', async: true }])).toEqual([]);
    const split = nodes.map((n) => (n.id === 'api' ? { ...n, callMode: 'split' } : n));
    expect(findDualWrites(split, [{ source: 'api', target: 'db' }, { source: 'api', target: 's' }])).toEqual([]);
  });

  it('is reported by findDualWrites, not by evaluateCompliance', () => {
    expect(evaluateCompliance(nodes, [{ source: 'c', target: 'api' }, { source: 'api', target: 'db' }, { source: 'api', target: 's' }]).violations).not.toContain('no_dual_write');
  });
});
