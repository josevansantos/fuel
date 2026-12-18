// Helpers that turn a challenge into editor designs: the starter canvas, the
// reference design and the concrete chaos events for a given design.

import { withFixedServiceTime } from '../simulator/engine/fixedServiceTimes';
import { withKindLimits, type KindLimitValues } from '../simulator/engine/kindLimits';
import type { ChaosEvent } from '../simulator/engine/scenarios';
import { defaultsForKind, type EdgeSpec, type NodeConfig, type NodeKind } from '../simulator/engine/types';
import type { DesignGroup, DesignV2 } from '../simulator/ui/persistence';
import { FIXED_SERVICE_TIMES } from './fixedServiceTimes';
import {
  STARTER_CLIENT_ID,
  type ChallengeGraph,
  type ChallengeSimulation,
  type ChaosSpec,
  type GraphNode,
} from './types';

/** A component with the kind's defaults plus overrides, at (x, y). */
export function node(
  kind: NodeKind,
  id: string,
  label: string,
  x: number,
  y: number,
  overrides: Partial<NodeConfig> = {},
): GraphNode {
  return { id, position: { x, y }, config: { ...defaultsForKind(kind, id, label), ...overrides } };
}

/**
 * A [source, target] link, [source, target, 'async'] for a fire-and-forget
 * one, or [source, target, { writeFraction }] for a call with its own share
 * of writes to a store.
 */
export type Link = [string, string] | [string, string, 'async'] | [string, string, { writeFraction: number }];

/** Build a graph from nodes and links. */
export function graph(nodes: GraphNode[], links: Link[]): ChallengeGraph {
  return {
    nodes,
    edges: links.map(([source, target, mode]) => ({
      id: `e-${source}-${target}`,
      source,
      target,
      ...(mode === 'async' ? { async: true } : {}),
      ...(typeof mode === 'object' ? { writeFraction: mode.writeFraction } : {}),
    })),
  };
}

/** The locked traffic source with the challenge's base rate. */
export function starterClient(sim: Pick<ChallengeSimulation, 'load'>): GraphNode {
  const client = node('client', STARTER_CLIENT_ID, 'Usuários', 400, 0, { baseRate: sim.load.baseRate });
  return { ...client, config: { ...client.config, locked: true } };
}

/**
 * Resolve chaos specs into engine events for this design. Components are
 * matched by kind and ordered by id, so the result is deterministic.
 */
export function resolveChaos(specs: ChaosSpec[], nodes: { id: string; config: Pick<NodeConfig, 'kind'> }[]): ChaosEvent[] {
  const events: ChaosEvent[] = [];
  specs.forEach((spec, i) => {
    const matches = nodes
      .filter((n) => n.config.kind === spec.kind)
      .map((n) => n.id)
      .sort();
    const targets = spec.pick === 'one' ? matches.slice(0, 1) : matches;
    targets.forEach((targetId) => {
      events.push({
        id: `chaos-${i}-${targetId}`,
        type: spec.type,
        targetId,
        startSec: spec.startSec,
        durationSec: spec.durationSec,
        ...(spec.magnitude !== undefined ? { magnitude: spec.magnitude } : {}),
      });
    });
  });
  return events;
}

/** Impose the challenge's outside-world limits on every component of each kind. */
export function applyLimits<T extends { config: NodeConfig }>(nodes: T[], limits: readonly KindLimitValues[] | undefined): T[] {
  if (!limits || limits.length === 0) return nodes;
  return nodes.map((n) => {
    const config = withKindLimits(n.config, limits);
    return config === n.config ? n : { ...n, config };
  });
}

/** Put back the time the outside world takes per request (`FIXED_SERVICE_TIMES`). */
export function applyFixedServiceTimes<T extends { config: NodeConfig }>(nodes: T[]): T[] {
  return nodes.map((n) => {
    const config = withFixedServiceTime(n.config, FIXED_SERVICE_TIMES);
    return config === n.config ? n : { ...n, config };
  });
}

/**
 * Put a graph into a design that carries the challenge's scenario: seed, load,
 * resolved chaos, the outside-world limits and service times, and a locked
 * client whose rate always matches the challenge.
 */
export function toChallengeDesign(sim: ChallengeSimulation, g: ChallengeGraph & { groups?: DesignGroup[]; note?: string }): DesignV2 {
  const starter = starterClient(sim);
  const hasClient = g.nodes.some((n) => n.id === STARTER_CLIENT_ID);
  const nodes = applyFixedServiceTimes(applyLimits(
    (hasClient ? g.nodes : [starter, ...g.nodes]).map((n) =>
      n.id === STARTER_CLIENT_ID
        ? { ...n, config: { ...n.config, kind: 'client' as const, baseRate: sim.load.baseRate, locked: true } }
        : n,
    ),
    sim.limits,
  ));
  return {
    version: '2.0',
    seed: sim.seed,
    profileType: sim.load.profile,
    profileMultiplier: sim.load.multiplier ?? 1,
    provider: 'aws',
    chaos: resolveChaos(sim.chaos, nodes),
    nodes,
    edges: g.edges,
    // Groups and the note change no result, but a saved attempt keeps them.
    ...(g.groups?.length ? { groups: g.groups } : {}),
    ...(g.note ? { note: g.note } : {}),
  };
}

/**
 * The graph without some components, with each remaining caller wired to
 * whatever the removed ones called: take the cache out of api → cache → db
 * and api calls db. A bridged call is asynchronous when any call along the
 * removed path was, and keeps the first call's share of writes. The locked
 * client is never removed. Used to check that a component a rationale calls
 * necessary is necessary.
 */
export function removeComponents(g: ChallengeGraph, ids: readonly string[]): ChallengeGraph {
  const removed = new Set(ids.filter((id) => id !== STARTER_CLIENT_ID));
  const out = new Map<string, EdgeSpec[]>();
  for (const e of g.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  const edges: EdgeSpec[] = g.edges.filter((e) => !removed.has(e.source) && !removed.has(e.target));
  const has = new Set(edges.map((e) => `${e.source}->${e.target}`));
  for (const first of g.edges) {
    if (removed.has(first.source) || !removed.has(first.target)) continue;
    // Walk through removed components to the first kept ones.
    const seen = new Set<string>();
    const stack: { at: string; async: boolean }[] = [{ at: first.target, async: !!first.async }];
    while (stack.length > 0) {
      const { at, async } = stack.pop()!;
      if (seen.has(at)) continue;
      seen.add(at);
      for (const next of out.get(at) ?? []) {
        const viaAsync = async || !!next.async;
        if (removed.has(next.target)) {
          stack.push({ at: next.target, async: viaAsync });
          continue;
        }
        const key = `${first.source}->${next.target}`;
        if (next.target === first.source || has.has(key)) continue;
        has.add(key);
        edges.push({
          id: `e-${first.source}-${next.target}`,
          source: first.source,
          target: next.target,
          ...(viaAsync ? { async: true } : {}),
          ...(first.writeFraction !== undefined ? { writeFraction: first.writeFraction } : {}),
        });
      }
    }
  }
  return { nodes: g.nodes.filter((n) => !removed.has(n.id)), edges };
}

/**
 * The canvas a challenge starts with: only the locked client, or the broken
 * design of a "Conserte" challenge.
 */
export function starterDesign(sim: ChallengeSimulation): DesignV2 {
  return toChallengeDesign(sim, sim.starter ?? { nodes: [starterClient(sim)], edges: [] });
}

/**
 * The kinds a design must contain and keep doing work: the challenge's own
 * `requiredKinds` plus, in a "Conserte" challenge, every kind of the starter
 * design but the client. Fixing the starter means repairing it, not drawing
 * another system next to it.
 */
export function requiredKindsOf(sim: Pick<ChallengeSimulation, 'requiredKinds' | 'starter'>): NodeKind[] {
  const kinds = new Set<NodeKind>(sim.requiredKinds ?? []);
  for (const n of sim.starter?.nodes ?? []) {
    if (n.id !== STARTER_CLIENT_ID) kinds.add(n.config.kind);
  }
  return [...kinds];
}
