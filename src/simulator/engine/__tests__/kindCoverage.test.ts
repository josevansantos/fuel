import { describe, expect, it } from 'vitest';
import { defaultsForKind, NODE_KINDS, type NodeConfig } from '../types';
import { designV2Schema } from '../designSchema';
import { productName } from '../costModel';
import { solveFlow } from '../fluidSolver';
import { buildTopology } from '../topology';
import { NODE_CATALOG, KIND_DEFAULT_LABEL, NODE_VARIANTS, PALETTE_GROUPS } from '../../ui/nodeCatalog';
import ptEditor from '../../../locales/pt/editor.json';

// Every kind must be registered everywhere the editor needs it. Adding a kind
// to NODE_KINDS without its icon, labels, product name or a working default
// configuration fails here instead of breaking the editor at runtime.

// Fuel ships Portuguese only.
const locales = { pt: { editor: ptEditor } } as const;
const lookup = (dict: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], dict);

function roundTrip(config: NodeConfig): NodeConfig {
  const parsed = designV2Schema.parse({
    version: '2.0',
    seed: 1,
    profileType: 'constant',
    chaos: [],
    nodes: [{ id: config.id, position: { x: 0, y: 0 }, config: JSON.parse(JSON.stringify(config)) }],
    edges: [],
  });
  return parsed.nodes[0].config as NodeConfig;
}

describe.each(NODE_KINDS)('kind %s', (kind) => {
  it('has catalog metadata and a default label', () => {
    expect(NODE_CATALOG[kind]?.kind).toBe(kind);
    expect(KIND_DEFAULT_LABEL[kind]).toBeTruthy();
  });

  it('is in the palette exactly once as a plain kind', () => {
    const plain = PALETTE_GROUPS.flatMap((g) => g.items).filter((i) => i.kind === kind && !i.variant);
    expect(plain).toHaveLength(1);
  });

  it.each(Object.keys(locales) as (keyof typeof locales)[])('has a name and description in %s', (lng) => {
    expect(lookup(locales[lng], `editor.kinds.${kind}`)).toEqual(expect.any(String));
    expect(lookup(locales[lng], `editor.descriptions.${kind}`)).toEqual(expect.any(String));
  });

  // Clients are the users' devices, not something you provision.
  it.skipIf(kind === 'client')('maps to a cloud product on both providers', () => {
    expect(productName(kind, 'aws')).not.toBe('AWS');
    expect(productName(kind, 'gcp')).not.toBe('GCP');
  });

  it('survives a .din round trip with its defaults', () => {
    const config = defaultsForKind(kind, 'n1', 'Node');
    // JSON cannot carry Infinity; the schema restores the unbounded queue.
    expect(roundTrip(config)).toEqual(config);
  });

  it('solves behind a client without NaN', () => {
    const nodes = kind === 'client'
      ? [defaultsForKind('client', 'c', 'c')]
      : [defaultsForKind('client', 'c', 'c'), defaultsForKind(kind, 'n', 'n')];
    const edges = kind === 'client' ? [] : [{ id: 'e', source: 'c', target: 'n' }];
    const state = { queueLengths: new Map(), replicaOverride: new Map(), breakerShed: new Map(), dtSeconds: 1 };
    const { runtime } = solveFlow(nodes, edges, buildTopology(nodes, edges), state);
    for (const rt of runtime.values()) {
      for (const value of [rt.arrival, rt.throughput, rt.failed, rt.dropped, rt.effFailProb, rt.queue.responseMs]) {
        expect(Number.isNaN(value)).toBe(false);
      }
    }
  });
});

describe('palette variants', () => {
  const variants = Object.values(NODE_VARIANTS);

  it('every palette item points at a known kind or variant', () => {
    for (const item of PALETTE_GROUPS.flatMap((g) => g.items)) {
      expect(NODE_KINDS).toContain(item.kind);
      if (item.variant) expect(NODE_VARIANTS[item.variant]?.kind).toBe(item.kind);
    }
  });

  it.runIf(variants.length > 0).each(variants.map((v) => [v.id, v] as const))('variant %s is translated and valid', (_id, variant) => {
    for (const dict of Object.values(locales)) {
      expect(lookup(dict, `editor.variants.${variant.id}.name`)).toEqual(expect.any(String));
      expect(lookup(dict, `editor.variants.${variant.id}.description`)).toEqual(expect.any(String));
    }
    const config = { ...defaultsForKind(variant.kind, 'v', 'v'), ...variant.overrides, variant: variant.id };
    expect(roundTrip(config)).toEqual(config);
  });
});
