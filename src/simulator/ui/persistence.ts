// Save/load the design as a .din file. v2 stores full node configs, the load
// profile, chaos events and the RNG seed. v1 files (legacy SimpleSystemEditor)
// are upgraded on import so old designs keep working. Groups (a region, a
// subnet) are layout only: the engine never sees them.

import { NodeConfig, EdgeSpec } from '../engine/types';
import { ChaosEvent, LoadProfileType } from '../engine/scenarios';
import { parseDesignRaw, type GroupColor } from '../engine/designSchema';
import type { CloudProvider } from '../engine/costModel';

export interface SerializedNode {
  id: string;
  /** Absolute canvas position, also for a component inside a group. */
  position: { x: number; y: number };
  config: NodeConfig;
  /** Id of the group (`DesignV2.groups`) that holds this component. */
  group?: string;
}

/** A titled frame on the canvas ("Região A", "Subrede privada"). Layout only. */
export interface DesignGroup {
  id: string;
  label: string;
  /** Absolute canvas position of the frame's top-left corner. */
  position: { x: number; y: number };
  width: number;
  height: number;
  /** Frame color from the closed palette. Without it, the neutral frame. */
  color?: GroupColor;
  /** Fill opacity, 0 to 0.6 (MAX_GROUP_OPACITY). Border and title stay opaque. */
  opacity?: number;
}

export interface DesignV2 {
  version: '2.0';
  seed: number;
  profileType: LoadProfileType;
  profileMultiplier?: number;
  provider?: CloudProvider;
  chaos: ChaosEvent[];
  nodes: SerializedNode[];
  edges: EdgeSpec[];
  /** Omitted when the design has no groups. */
  groups?: DesignGroup[];
  /** The user's free text about the design. Omitted when empty; the engine never sees it. */
  note?: string;
}

export function serializeDesign(
  nodes: SerializedNode[],
  edges: EdgeSpec[],
  seed: number,
  profileType: LoadProfileType,
  chaos: ChaosEvent[],
  provider: CloudProvider = 'aws',
  profileMultiplier = 1,
  groups: DesignGroup[] = [],
  note = '',
): string {
  const design: DesignV2 = {
    version: '2.0', seed, profileType, profileMultiplier, provider, chaos, nodes, edges,
    ...(groups.length ? { groups } : {}),
    ...(note ? { note } : {}),
  };
  return JSON.stringify(design, null, 2);
}

export function parseDesign(raw: string): DesignV2 {
  return parseDesignRaw(raw);
}
