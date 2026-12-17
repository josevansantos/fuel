// The hash an evaluation records for a design. It covers only what the
// simulation reads, so two designs with the same hash get the same verdict:
// moving a box, renaming it, framing it in a group or reordering the canvas
// does not make a "new" design in the history.

import type { EdgeSpec, NodeConfig } from '../simulator/engine/types';
import { stableHash } from '../simulator/engine/stableHash';

export function designHash(design: { nodes: { id: string; config: NodeConfig }[]; edges: EdgeSpec[] }): string {
  const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const nodes = design.nodes
    .map(({ id, config }) => {
      const { label: _label, ...simulated } = config;
      return { id, config: simulated };
    })
    .sort(byId);
  const edges = [...design.edges].sort(byId);
  return stableHash({ nodes, edges });
}
