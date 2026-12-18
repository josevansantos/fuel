// Limits of the outside world that a challenge puts on every component of a
// kind: a provider's quota, how unevenly the data spreads over shards, how
// often a store aborts a transaction, how long the given code takes. They are
// facts, not design choices, so the editor and the evaluation both impose
// them and typing another number can never be what passes a challenge.

import type { NodeConfig, NodeKind } from './types';

/** The values a challenge fixes for one kind; an absent field stays the user's. */
export interface KindLimitValues {
  kind: NodeKind;
  /** Requests per second the component admits; the excess fails (429). */
  rateLimit?: number;
  /** shardRouter: share of the traffic that piles on the hottest shard [0..1]. */
  skew?: number;
  /** Per-request failure probability the outside world causes [0..1]. */
  failureRate?: number;
  /**
   * Time per request of a system the challenge hands over as it is: in a
   * "Conserte" challenge, rewriting the code is not the fix being asked for.
   */
  serviceTimeMs?: number;
}

const FIELDS = ['rateLimit', 'skew', 'failureRate', 'serviceTimeMs'] as const;

/** A field a challenge's limit can fix. */
export type LimitField = (typeof FIELDS)[number];

/** The fields the challenge's limits fix on a component of this kind. */
export function limitedFields(kind: NodeKind, limits: readonly KindLimitValues[] | undefined): LimitField[] {
  const limit = limits?.find((l) => l.kind === kind);
  return limit ? FIELDS.filter((f) => limit[f] !== undefined) : [];
}

/** The config with its kind's limits put back, or the same object when nothing changes. */
export function withKindLimits<C extends NodeConfig>(config: C, limits: readonly KindLimitValues[] | undefined): C {
  const limit = limits?.find((l) => l.kind === config.kind);
  if (!limit) return config;
  const changes: Partial<NodeConfig> = {};
  for (const field of FIELDS) {
    const value = limit[field];
    if (value !== undefined && config[field] !== value) changes[field] = value;
  }
  return Object.keys(changes).length === 0 ? config : { ...config, ...changes };
}
