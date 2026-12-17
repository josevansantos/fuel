import { describe, expect, it } from 'vitest';
import { defaultsForKind } from '../../engine/types';
import type { DesignGroup, SerializedNode } from '../persistence';
import {
  GROUP_MIN_HEIGHT,
  GROUP_MIN_WIDTH,
  addGroup,
  canvasToDesignParts,
  componentNodes,
  designToCanvasNodes,
  fitGroupsToComponents,
  groupAt,
  groupNodes,
  isGroupNode,
  makeGroupNode,
  removeGroup,
  renameGroup,
  setGroupStyle,
  setNodeGroup,
  type CanvasNode,
  type SimCanvasNode,
} from '../groups';

const region: DesignGroup = { id: 'g1', label: 'Região A', position: { x: 100, y: 50 }, width: 400, height: 300 };
const subnet: DesignGroup = { id: 'g2', label: 'Subrede privada', position: { x: 200, y: 100 }, width: 200, height: 150 };

const component = (id: string, x: number, y: number, group?: string): SerializedNode => ({
  id,
  position: { x, y },
  config: defaultsForKind('server', id, id),
  ...(group ? { group } : {}),
});

const ids = (nodes: CanvasNode[]) => nodes.map((n) => n.id);
const byId = (nodes: CanvasNode[], id: string) => nodes.find((n) => n.id === id)!;

describe('designToCanvasNodes / canvasToDesignParts', () => {
  const design = { nodes: [component('api', 150, 120, 'g1'), component('db', 700, 400)], groups: [region] };

  it('puts the groups first and makes positions inside a group relative to it', () => {
    const nodes = designToCanvasNodes(design);
    expect(ids(nodes)).toEqual(['g1', 'api', 'db']);
    expect(byId(nodes, 'api')).toMatchObject({ parentId: 'g1', position: { x: 50, y: 70 } });
    expect(byId(nodes, 'db').parentId).toBeUndefined();
    expect(byId(nodes, 'g1')).toMatchObject({ width: 400, height: 300, deletable: false });
  });

  it('round-trips the design exactly', () => {
    const parts = canvasToDesignParts(designToCanvasNodes(design));
    expect(parts.groups).toEqual([region]);
    expect(parts.nodes).toEqual(design.nodes);
  });

  // @xyflow/react's NodeResizer writes the new size to the node itself.
  it('reads the size a resize left on the node', () => {
    const [group, ...rest] = designToCanvasNodes(design);
    const resized = { ...group, width: 520, height: 260 };
    expect(canvasToDesignParts([resized, ...rest]).groups[0]).toMatchObject({ width: 520, height: 260 });
  });

  it('still reads a size set only in the style', () => {
    const [group, ...rest] = designToCanvasNodes(design);
    const { width: _w, height: _h, ...unsized } = group;
    const styled = { ...unsized, style: { width: 520, height: 260 } };
    expect(canvasToDesignParts([styled, ...rest]).groups[0]).toMatchObject({ width: 520, height: 260 });
  });

  it('leaves a component loose when its group is missing', () => {
    const nodes = designToCanvasNodes({ nodes: [component('api', 150, 120, 'nope')] });
    expect(byId(nodes, 'api')).toMatchObject({ position: { x: 150, y: 120 } });
    expect(byId(nodes, 'api').parentId).toBeUndefined();
  });

  it('hands only the components to the engine', () => {
    const nodes = designToCanvasNodes(design);
    expect(ids(componentNodes(nodes))).toEqual(['api', 'db']);
    expect(groupNodes(nodes).every(isGroupNode)).toBe(true);
  });
});

describe('groupAt', () => {
  const groups = [makeGroupNode(region), makeGroupNode(subnet)];

  it('picks the topmost group that holds the component centre', () => {
    expect(groupAt({ x: 250, y: 150, width: 40, height: 40 }, groups)?.id).toBe('g2');
    expect(groupAt({ x: 110, y: 60, width: 40, height: 40 }, groups)?.id).toBe('g1');
  });

  it('ignores a group the component only grazes', () => {
    expect(groupAt({ x: 60, y: 30, width: 60, height: 40 }, groups)).toBeUndefined();
  });
});

describe('setNodeGroup', () => {
  const start = designToCanvasNodes({ nodes: [component('api', 150, 120, 'g1'), component('db', 700, 400)], groups: [region, subnet] });

  it('moves a component into a group without moving it on the canvas', () => {
    const next = setNodeGroup(start, 'db', 'g2');
    expect(byId(next, 'db')).toMatchObject({ parentId: 'g2', position: { x: 500, y: 300 } });
    expect(canvasToDesignParts(next).nodes.find((n) => n.id === 'db')).toMatchObject({ position: { x: 700, y: 400 }, group: 'g2' });
    // Parents still come before their children.
    expect(ids(next).slice(0, 2)).toEqual(['g1', 'g2']);
  });

  it('takes a component out of its group and keeps its absolute position', () => {
    const next = setNodeGroup(start, 'api', null);
    expect(byId(next, 'api').parentId).toBeUndefined();
    expect(byId(next, 'api').position).toEqual({ x: 150, y: 120 });
  });

  it('moves a component from one group to another', () => {
    const next = setNodeGroup(start, 'api', 'g2');
    expect(byId(next, 'api')).toMatchObject({ parentId: 'g2', position: { x: -50, y: 20 } });
  });

  it('does not nest groups or accept an unknown group', () => {
    expect(setNodeGroup(start, 'g2', 'g1')).toBe(start);
    expect(setNodeGroup(start, 'db', 'nope')).toBe(start);
    expect(setNodeGroup(start, 'api', 'g1')).toBe(start);
  });
});

describe('removeGroup / renameGroup / addGroup', () => {
  const start = designToCanvasNodes({ nodes: [component('api', 150, 120, 'g1'), component('db', 700, 400)], groups: [region] });

  it('deleting a group keeps its components where they were', () => {
    const next = removeGroup(start, 'g1');
    expect(ids(next)).toEqual(['api', 'db']);
    expect(byId(next, 'api').parentId).toBeUndefined();
    expect(byId(next, 'api').position).toEqual({ x: 150, y: 120 });
  });

  it('renames only the group', () => {
    const next = renameGroup(start, 'g1', 'Região B');
    expect(canvasToDesignParts(next).groups[0].label).toBe('Região B');
    expect(renameGroup(start, 'api', 'x')).toEqual(start);
  });

  it('adds a new group before the components', () => {
    const next = addGroup(start, makeGroupNode(subnet));
    expect(ids(next)).toEqual(['g1', 'g2', 'api', 'db']);
  });
});

describe('fitGroupsToComponents', () => {
  it('fits a group around its laid-out components and keeps empty groups', () => {
    const groups = [makeGroupNode(region), makeGroupNode(subnet)];
    const laidOut: SimCanvasNode[] = [
      { id: 'a', type: 'server', position: { x: 0, y: 0 }, width: 200, height: 100, parentId: 'g1', data: { config: defaultsForKind('server', 'a', 'a') } },
      { id: 'b', type: 'server', position: { x: 300, y: 200 }, width: 200, height: 100, parentId: 'g1', data: { config: defaultsForKind('server', 'b', 'b') } },
      { id: 'c', type: 'server', position: { x: 900, y: 0 }, width: 200, height: 100, data: { config: defaultsForKind('server', 'c', 'c') } },
    ];
    const nodes = fitGroupsToComponents(groups, laidOut);
    const parts = canvasToDesignParts(nodes);
    const fitted = parts.groups.find((g) => g.id === 'g1')!;
    expect(fitted.position.x).toBeLessThan(0);
    expect(fitted.position.y).toBeLessThan(0);
    expect(fitted.position.x + fitted.width).toBeGreaterThan(500);
    expect(fitted.position.y + fitted.height).toBeGreaterThan(300);
    expect(parts.groups.find((g) => g.id === 'g2')).toEqual(subnet);
    // Components keep the positions the layout gave them.
    expect(parts.nodes.map((n) => [n.id, n.position, n.group])).toEqual([
      ['a', { x: 0, y: 0 }, 'g1'],
      ['b', { x: 300, y: 200 }, 'g1'],
      ['c', { x: 900, y: 0 }, undefined],
    ]);
  });

  it('never shrinks a group below its minimum size', () => {
    const laidOut: SimCanvasNode[] = [
      { id: 'a', type: 'server', position: { x: 0, y: 0 }, width: 20, height: 20, parentId: 'g1', data: { config: defaultsForKind('server', 'a', 'a') } },
    ];
    const group = canvasToDesignParts(fitGroupsToComponents([makeGroupNode(region)], laidOut)).groups[0];
    expect(group.width).toBe(GROUP_MIN_WIDTH);
    expect(group.height).toBe(GROUP_MIN_HEIGHT);
  });
});

describe('setGroupStyle', () => {
  const start = designToCanvasNodes({ nodes: [component('api', 150, 120, 'g1')], groups: [region] });

  it('sets the color and the opacity and saves them in the design', () => {
    const next = setGroupStyle(setGroupStyle(start, 'g1', { color: 'violet' }), 'g1', { opacity: 0.3 });
    expect(canvasToDesignParts(next).groups[0]).toEqual({ ...region, color: 'violet', opacity: 0.3 });
  });

  it('keeps the opacity inside 0..0.6', () => {
    expect(canvasToDesignParts(setGroupStyle(start, 'g1', { opacity: 0.9 })).groups[0].opacity).toBe(0.6);
    expect(canvasToDesignParts(setGroupStyle(start, 'g1', { opacity: -1 })).groups[0].opacity).toBe(0);
  });

  it('clears the color with undefined, back to the neutral frame', () => {
    const colored = setGroupStyle(start, 'g1', { color: 'rose' });
    expect(canvasToDesignParts(setGroupStyle(colored, 'g1', { color: undefined })).groups[0]).toEqual(region);
  });

  it('round-trips a styled group from the design', () => {
    const styled = { ...region, color: 'amber' as const, opacity: 0.2 };
    expect(canvasToDesignParts(designToCanvasNodes({ nodes: [], groups: [styled] })).groups).toEqual([styled]);
  });
});
