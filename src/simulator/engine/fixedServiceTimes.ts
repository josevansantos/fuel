// Service times that are a fact about the work rather than a design choice.
// A bigger database runs more queries at once; it does not make one query
// faster. The editor and the evaluation both apply a table of these, so
// typing a smaller number can never be what passes a challenge.

import type { NodeConfig, NodeKind } from './types';

/** The time a kind (or one palette variant of it) takes per request. */
export interface FixedServiceTime {
  kind: NodeKind;
  /** Palette variant this entry is for; absent for the kind's plain component. */
  variant?: string;
  serviceTimeMs: number;
  /** Time per write, for the stores that model reads and writes apart. */
  writeServiceMs?: number;
}

/**
 * The entry for a component: the one for its variant, else the one for its
 * plain kind. A component of a variant the table does not list falls back to
 * the plain kind's entry.
 */
export function fixedServiceTimeFor(
  config: Pick<NodeConfig, 'kind' | 'variant'>,
  table: readonly FixedServiceTime[] | undefined,
): FixedServiceTime | undefined {
  if (!table) return undefined;
  const ofKind = table.filter((f) => f.kind === config.kind);
  return ofKind.find((f) => f.variant !== undefined && f.variant === config.variant) ?? ofKind.find((f) => f.variant === undefined);
}

/** The config with its fixed times put back, or the same object when nothing changes. */
export function withFixedServiceTime<C extends NodeConfig>(config: C, table: readonly FixedServiceTime[] | undefined): C {
  const fixed = fixedServiceTimeFor(config, table);
  if (!fixed) return config;
  const writeOff = fixed.writeServiceMs !== undefined && config.writeServiceMs !== fixed.writeServiceMs;
  if (config.serviceTimeMs === fixed.serviceTimeMs && !writeOff) return config;
  return {
    ...config,
    serviceTimeMs: fixed.serviceTimeMs,
    ...(fixed.writeServiceMs !== undefined ? { writeServiceMs: fixed.writeServiceMs } : {}),
  };
}
