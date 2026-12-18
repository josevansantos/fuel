import { describe, it, expect } from 'vitest';
import {
  designV2Schema,
  MAX_DESIGN_EDGES,
  MAX_DESIGN_GROUPS,
  MAX_DESIGN_NODES,
  MAX_NOTE_LENGTH,
  MAX_GROUP_OPACITY,
  MAX_GROUP_SIDE,
  normalizeDesignInput,
  parseDesignRaw,
  upgradeLegacyDesign,
} from '../designSchema';
import { defaultsForKind } from '../types';
import { parseDesign, serializeDesign, type SerializedNode } from '../../ui/persistence';

const minimalDesign = {
  version: '2.0' as const,
  seed: 1,
  profileType: 'constant' as const,
  chaos: [],
  nodes: [
    {
      id: 'c1',
      position: { x: 0, y: 0 },
      config: defaultsForKind('client', 'c1', 'Client'),
    },
  ],
  edges: [],
};

describe('designSchema', () => {
  it('accepts a minimal valid v2 design', () => {
    expect(designV2Schema.parse(minimalDesign).version).toBe('2.0');
  });

  // shardStrategy was a default on every shard router but the engine never
  // read it. Designs saved before its removal still carry it and must load.
  it('loads designs saved with the removed shardStrategy field', () => {
    const router = { ...defaultsForKind('shardRouter', 'r1', 'Router'), shardStrategy: 'hash' };
    const design = normalizeDesignInput({
      ...minimalDesign,
      nodes: [...minimalDesign.nodes, { id: 'r1', position: { x: 0, y: 0 }, config: router }],
    });
    const loaded = design.nodes.find((n) => n.id === 'r1')!.config;
    expect(loaded.kind).toBe('shardRouter');
    expect(loaded).not.toHaveProperty('shardStrategy');
  });

  // origin ('seed' | 'player') marked who created a node and nothing reads it
  // anymore. Designs saved before its removal still carry it and must load.
  it('loads designs saved with the removed origin field', () => {
    const server = { ...defaultsForKind('server', 's1', 'Server'), origin: 'player' };
    const design = normalizeDesignInput({
      ...minimalDesign,
      nodes: [...minimalDesign.nodes, { id: 's1', position: { x: 0, y: 0 }, config: server }],
    });
    const loaded = design.nodes.find((n) => n.id === 's1')!.config;
    expect(loaded.kind).toBe('server');
    expect(loaded).not.toHaveProperty('origin');
  });

  it('rejects designs exceeding node limits', () => {
    const tooManyNodes = {
      ...minimalDesign,
      nodes: Array.from({ length: MAX_DESIGN_NODES + 1 }, (_, i) => ({
        id: `n${i}`,
        position: { x: 0, y: 0 },
        config: defaultsForKind('server', `n${i}`, 'Server'),
      })),
    };
    expect(() => designV2Schema.parse(tooManyNodes)).toThrow();
  });

  it('rejects designs exceeding edge limits', () => {
    const tooManyEdges = {
      ...minimalDesign,
      edges: Array.from({ length: MAX_DESIGN_EDGES + 1 }, (_, i) => ({
        id: `e${i}`,
        source: 'c1',
        target: `t${i}`,
      })),
    };
    expect(() => designV2Schema.parse(tooManyEdges)).toThrow();
  });

  it('upgrades legacy v1 exports', () => {
    const legacy = {
      nodes: [
        {
          id: '1',
          type: 'client',
          position: { x: 0, y: 0 },
          data: { label: 'Client', throughput: 100 },
        },
      ],
      edges: [],
    };
    const upgraded = upgradeLegacyDesign(legacy);
    expect(upgraded.version).toBe('2.0');
    expect(upgraded.nodes[0].config.kind).toBe('client');
  });

  it('keeps the note and limits its length', () => {
    expect(normalizeDesignInput({ ...minimalDesign, note: 'Premissa: 90% de leitura' }).note).toBe('Premissa: 90% de leitura');
    expect(() => normalizeDesignInput({ ...minimalDesign, note: 'x'.repeat(MAX_NOTE_LENGTH + 1) })).toThrow();
  });

  it('parseDesignRaw rejects oversized files', () => {
    expect(() => parseDesignRaw('x'.repeat(600_000))).toThrow(/FILE_TOO_LARGE/);
  });

  it('normalizeDesignInput is stable for equivalent v2 payloads', () => {
    const a = normalizeDesignInput(minimalDesign);
    const b = normalizeDesignInput({ ...minimalDesign, seed: 1 });
    expect(a).toEqual(b);
  });

  it('restores unbounded queues after a JSON/file round trip', () => {
    const raw = serializeDesign(minimalDesign.nodes, [], 0, 'spike', [], 'gcp', 0);
    const restored = parseDesign(raw);
    expect(restored.nodes[0].config.queueCapacity).toBe(Infinity);
    expect(restored).toMatchObject({ seed: 0, profileType: 'spike', provider: 'gcp', profileMultiplier: 0 });
  });

  it('fills missing v2 parameters and canonicalizes node IDs', () => {
    const design = normalizeDesignInput({ ...minimalDesign, nodes: [{
      id: 'canonical', position: { x: 0, y: 0 }, config: { id: 'stale', kind: 'server', label: 'API' },
    }] });
    expect(design.nodes[0].config).toEqual(defaultsForKind('server', 'canonical', 'API'));
    expect(design.provider).toBe('aws');
  });

  it.each([
    { serviceTimeMs: 0 }, { concurrency: 0 }, { replicas: 1.5 },
    { concurrency: 1e12 }, { replicas: 1e12 }, { replicaCount: 1e12 },
    { failureRate: 1.1 }, { timeoutMs: -1 }, { hitRate: -0.1 },
    { queueCapacity: -1 }, { queueCapacity: 1.5 }, { baseRate: NaN },
    { baseRate: null }, { latencyCv: 'fast' }, { maxQueue: -1 },
    { weights: { db: -1 } }, { minReplicas: 5, maxReplicas: 2 },
    { retry: { maxRetries: 2.5, backoffBaseMs: 20, jitter: true } },
  ])('rejects malformed node parameters: %j', (patch) => {
    const invalid = { ...minimalDesign, nodes: [{
      id: 's', position: { x: 0, y: 0 }, config: { ...defaultsForKind('server', 's', 'API'), ...patch },
    }] };
    expect(() => normalizeDesignInput(invalid)).toThrow();
  });

  it('preserves a zero-sized buffer and zero offered load', () => {
    const restored = normalizeDesignInput({ ...minimalDesign, nodes: [{ ...minimalDesign.nodes[0],
      config: { ...minimalDesign.nodes[0].config, queueCapacity: 0, baseRate: 0 },
    }] });
    expect(restored.nodes[0].config).toMatchObject({ queueCapacity: 0, baseRate: 0 });
  });

  it('rejects ambiguous IDs and dangling edges', () => {
    expect(() => normalizeDesignInput({ ...minimalDesign, nodes: [...minimalDesign.nodes, ...minimalDesign.nodes] })).toThrow();
    expect(() => normalizeDesignInput({ ...minimalDesign, edges: [{ id: 'e', source: 'c1', target: 'missing' }] })).toThrow();
    expect(() => normalizeDesignInput({ ...minimalDesign, edges: [
      { id: 'e', source: 'c1', target: 'c1' }, { id: 'e', source: 'c1', target: 'c1' },
    ] })).toThrow();
  });

  it('enforces the upload limit in UTF-8 bytes', () => {
    expect(() => parseDesignRaw(JSON.stringify({ text: 'á'.repeat(260_000) }))).toThrow(/FILE_TOO_LARGE/);
  });
});

describe('async edges and forwardRatio survive saving', () => {
  // Without the schema fields, both would be dropped on save and import.
  it('keeps edge.async and config.forwardRatio', () => {
    const design = normalizeDesignInput({
      ...minimalDesign,
      nodes: [
        ...minimalDesign.nodes,
        { id: 'agg', position: { x: 0, y: 0 }, config: { ...defaultsForKind('server', 'agg', 'Agregador'), forwardRatio: 0.01 } },
      ],
      edges: [...minimalDesign.edges, { id: 'ea', source: minimalDesign.nodes[0].id, target: 'agg', async: true }],
    });
    expect(design.edges.find((e) => e.id === 'ea')?.async).toBe(true);
    expect(design.nodes.find((n) => n.id === 'agg')?.config.forwardRatio).toBe(0.01);
  });
});

describe('per-edge writes survive saving', () => {
  it('keeps edge.writeFraction and rejects values outside 0..1', () => {
    const withDb = (writeFraction: number) => ({
      ...minimalDesign,
      nodes: [...minimalDesign.nodes, { id: 'db', position: { x: 0, y: 0 }, config: defaultsForKind('database', 'db', 'Banco') }],
      edges: [{ id: 'ew', source: 'c1', target: 'db', writeFraction }],
    });
    expect(normalizeDesignInput(withDb(0.9)).edges[0].writeFraction).toBe(0.9);
    expect(() => normalizeDesignInput(withDb(2))).toThrow();
  });
});

describe('groups survive saving and import', () => {
  const region = { id: 'g1', label: 'Região A', position: { x: -40, y: -60 }, width: 480, height: 320 };
  const grouped = {
    ...minimalDesign,
    nodes: [
      { ...minimalDesign.nodes[0], group: 'g1' },
      { id: 'api', position: { x: 300, y: 200 }, config: defaultsForKind('server', 'api', 'API') },
    ] as SerializedNode[],
    groups: [region],
  };

  it('keeps the groups and each component group through a .din round trip', () => {
    const raw = serializeDesign(grouped.nodes, [], 1, 'constant', [], 'aws', 1, grouped.groups);
    const restored = parseDesign(raw);
    expect(restored.groups).toEqual([region]);
    expect(restored.nodes.map((n) => [n.id, n.group])).toEqual([['c1', 'g1'], ['api', undefined]]);
    expect(restored.nodes[0].position).toEqual({ x: 0, y: 0 });
  });

  it('keeps the groups through the API validation', () => {
    const design = normalizeDesignInput(JSON.parse(JSON.stringify(grouped)));
    expect(design.groups).toEqual([region]);
    expect(design.nodes[0].group).toBe('g1');
  });

  it('writes no groups key for a design without groups', () => {
    const raw = serializeDesign(minimalDesign.nodes, [], 1, 'constant', []);
    expect(JSON.parse(raw)).not.toHaveProperty('groups');
    expect(parseDesign(raw).groups).toBeUndefined();
  });

  it('leaves the components the engine sees unchanged', () => {
    const plain = normalizeDesignInput({ ...grouped, nodes: grouped.nodes.map(({ group: _g, ...n }) => n), groups: undefined });
    expect(normalizeDesignInput(grouped).nodes.map((n) => n.config)).toEqual(plain.nodes.map((n) => n.config));
  });

  it.each([
    ['a component in a missing group', { ...grouped, groups: [] }],
    ['a group id taken by a component', { ...grouped, groups: [region, { ...region, id: 'api' }] }],
    ['two groups with one id', { ...grouped, groups: [region, region] }],
    ['a group without size', { ...grouped, groups: [{ ...region, width: 0 }] }],
    ['a group larger than the canvas allows', { ...grouped, groups: [{ ...region, height: MAX_GROUP_SIDE + 1 }] }],
    ['too many groups', { ...minimalDesign, groups: Array.from({ length: MAX_DESIGN_GROUPS + 1 }, (_, i) => ({ ...region, id: `g${i}` })) }],
    ['a color outside the palette', { ...grouped, groups: [{ ...region, color: 'blue' }] }],
    ['a fill more opaque than allowed', { ...grouped, groups: [{ ...region, opacity: MAX_GROUP_OPACITY + 0.01 }] }],
    ['a negative fill opacity', { ...grouped, groups: [{ ...region, opacity: -0.1 }] }],
  ])('rejects %s', (_name, design) => {
    expect(() => normalizeDesignInput(design)).toThrow();
  });

  it('keeps the color and the fill opacity through a .din round trip and the API', () => {
    const styled = { ...region, color: 'green' as const, opacity: 0.35 };
    const raw = serializeDesign(grouped.nodes, [], 1, 'constant', [], 'aws', 1, [styled]);
    expect(parseDesign(raw).groups).toEqual([styled]);
    expect(normalizeDesignInput(JSON.parse(raw)).groups).toEqual([styled]);
  });

  it('adds no color or opacity to a group saved without them', () => {
    const raw = serializeDesign(grouped.nodes, [], 1, 'constant', [], 'aws', 1, [region]);
    expect(parseDesign(raw).groups![0]).not.toHaveProperty('color');
    expect(parseDesign(raw).groups![0]).not.toHaveProperty('opacity');
  });
});
