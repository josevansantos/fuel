// Groups are titled frames on the canvas ("Região A", "Subrede privada") that
// hold components. They are layout only: the engine never sees them.
//
// On the canvas a group is a React Flow node of type `canvasGroup` and a component
// inside it has `parentId` set and a position relative to the group (React
// Flow sub flows). In the design (`DesignV2`) every component keeps its
// absolute position and names its group in `SerializedNode.group`, so a design
// read without groups still places every component where it was.
//
// Invariants kept by every helper here: groups come before all components in
// the node array (React Flow needs a parent before its children), and groups
// are never nested.

import type { Node, XYPosition } from '@xyflow/react';
import type { SimNodeData } from './SimNode';
import type { DesignGroup, DesignV2, SerializedNode } from './persistence';
import { MAX_GROUP_OPACITY, type GroupColor } from '../engine/designSchema';

// Not React Flow's built-in 'group' type, whose default node styles (white
// background, border, padding) would paint over the frame.
export const GROUP_NODE_TYPE = 'canvasGroup';
export const GROUP_MIN_WIDTH = 220;
export const GROUP_MIN_HEIGHT = 140;
export const GROUP_DEFAULT_WIDTH = 420;
export const GROUP_DEFAULT_HEIGHT = 280;
/** Space around the components when a group is fitted to them. */
export const GROUP_PADDING = 28;
/** Room for the title above the first row of components. */
export const GROUP_TITLE_SPACE = 24;
/** Size of a component not yet measured (same as the auto-layout's). */
const COMPONENT_W = 200;
const COMPONENT_H = 132;

// A type alias, not an interface: React Flow requires node data to be
// assignable to Record<string, unknown>.
export type GroupNodeData = {
  label: string;
  color?: GroupColor;
  opacity?: number;
};

/** Look of a group frame: its color and fill opacity. */
export type GroupStyle = Pick<GroupNodeData, 'color' | 'opacity'>;

/** Fill opacity of a colored group that never picked one. */
export const GROUP_DEFAULT_OPACITY = 0.08;

/**
 * The palette, with a value for each theme (the frame follows `dark`); the
 * pt-BR names are in `editor.groups.colors`. The border and the title use the color; the fill mixes it with
 * transparency.
 */
export const GROUP_PALETTE: Record<GroupColor, { light: string; dark: string }> = {
  slate: { light: '#64748b', dark: '#94a3b8' },
  cyan: { light: '#0e7490', dark: '#56b6c8' },
  green: { light: '#047857', dark: '#6ee7c8' },
  violet: { light: '#6d28d9', dark: '#b79cf6' },
  amber: { light: '#b45309', dark: '#d9a441' },
  rose: { light: '#be123c', dark: '#f28b9f' },
};

export function clampGroupOpacity(value: number): number {
  return Number.isFinite(value) ? Math.min(MAX_GROUP_OPACITY, Math.max(0, Math.round(value * 100) / 100)) : 0;
}

/** Only the style fields that are set, so an unstyled group saves as before. */
function styleFields(style: GroupStyle): GroupStyle {
  return {
    ...(style.color !== undefined ? { color: style.color } : {}),
    ...(style.opacity !== undefined ? { opacity: style.opacity } : {}),
  };
}

export type SimCanvasNode = Node<SimNodeData>;
export type GroupCanvasNode = Node<GroupNodeData>;
export type CanvasNode = SimCanvasNode | GroupCanvasNode;

export function isGroupNode(node: Node): node is GroupCanvasNode {
  return node.type === GROUP_NODE_TYPE;
}

/** The components (everything the engine simulates), without the groups. */
export function componentNodes(nodes: CanvasNode[]): SimCanvasNode[] {
  return nodes.filter((n): n is SimCanvasNode => !isGroupNode(n));
}

export function groupNodes(nodes: CanvasNode[]): GroupCanvasNode[] {
  return nodes.filter(isGroupNode);
}

function sizeFromStyle(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * The frame's size. The NodeResizer writes it to `width`/`height`; `style` is
 * read for frames built before that, and `measured` before either is set.
 */
export function groupSize(group: GroupCanvasNode): { width: number; height: number } {
  return {
    width: group.width ?? sizeFromStyle(group.style?.width) ?? group.measured?.width ?? GROUP_DEFAULT_WIDTH,
    height: group.height ?? sizeFromStyle(group.style?.height) ?? group.measured?.height ?? GROUP_DEFAULT_HEIGHT,
  };
}

export function makeGroupNode(group: DesignGroup): GroupCanvasNode {
  return {
    id: group.id,
    type: GROUP_NODE_TYPE,
    position: { ...group.position },
    data: { label: group.label, ...styleFields(group) },
    width: group.width,
    height: group.height,
    // Below the edges, so lines between its components stay visible.
    zIndex: -1,
    // The Delete key would take the components with it; the group's own
    // delete action releases them instead.
    deletable: false,
  };
}

/** Where a node sits on the canvas, adding its group's position. */
export function absolutePosition(node: CanvasNode, nodes: CanvasNode[]): XYPosition {
  const parent = node.parentId ? nodes.find((n) => n.id === node.parentId) : undefined;
  return parent
    ? { x: parent.position.x + node.position.x, y: parent.position.y + node.position.y }
    : { x: node.position.x, y: node.position.y };
}

function withoutParent<T extends CanvasNode>(node: T): T {
  const { parentId: _parent, extent: _extent, ...rest } = node;
  return rest as T;
}

/** Groups first, then components, each in their current order. */
export function orderGroupsFirst(nodes: CanvasNode[]): CanvasNode[] {
  return [...groupNodes(nodes), ...componentNodes(nodes)];
}

/**
 * Canvas nodes for a design: the groups, then the components, with the
 * position of a component inside a group made relative to it. A component
 * that names an unknown group stays loose.
 */
export function designToCanvasNodes(design: Pick<DesignV2, 'nodes' | 'groups'>): CanvasNode[] {
  const groups = (design.groups ?? []).map(makeGroupNode);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const components: SimCanvasNode[] = design.nodes.map((n) => {
    const group = n.group ? byId.get(n.group) : undefined;
    return {
      id: n.id,
      type: n.config.kind,
      position: group ? { x: n.position.x - group.position.x, y: n.position.y - group.position.y } : n.position,
      deletable: !n.config.locked,
      data: { config: n.config },
      ...(group ? { parentId: group.id } : {}),
    };
  });
  return [...groups, ...components];
}

/** The design's components (absolute positions) and groups from the canvas. */
export function canvasToDesignParts(nodes: CanvasNode[]): { nodes: SerializedNode[]; groups: DesignGroup[] } {
  const groupList = groupNodes(nodes);
  const byId = new Map(groupList.map((g) => [g.id, g]));
  const groups: DesignGroup[] = groupList.map((g) => ({
    id: g.id,
    label: g.data.label,
    position: g.position,
    ...groupSize(g),
    ...styleFields(g.data),
  }));
  const components: SerializedNode[] = componentNodes(nodes).map((n) => {
    const group = n.parentId ? byId.get(n.parentId) : undefined;
    return group
      ? { id: n.id, position: { x: group.position.x + n.position.x, y: group.position.y + n.position.y }, config: n.data.config, group: group.id }
      : { id: n.id, position: n.position, config: n.data.config };
  });
  return { nodes: components, groups };
}

/**
 * The group a component dropped over `rect` (absolute) joins: the topmost of
 * `groups` that holds the component's centre, if any.
 */
export function groupAt(
  rect: { x: number; y: number; width: number; height: number },
  groups: GroupCanvasNode[],
): GroupCanvasNode | undefined {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const holding = groups.filter((g) => {
    const { width, height } = groupSize(g);
    return cx >= g.position.x && cx <= g.position.x + width && cy >= g.position.y && cy <= g.position.y + height;
  });
  return holding[holding.length - 1];
}

/**
 * Put a component in `groupId`, or take it out of its group with `null`. It
 * stays where it is on the canvas: only its position's reference changes.
 */
export function setNodeGroup(nodes: CanvasNode[], nodeId: string, groupId: string | null): CanvasNode[] {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node || isGroupNode(node) || (node.parentId ?? null) === groupId) return nodes;
  const group = groupId ? nodes.find((n) => n.id === groupId && isGroupNode(n)) : undefined;
  if (groupId && !group) return nodes;
  const abs = absolutePosition(node, nodes);
  const moved: CanvasNode = group
    ? { ...withoutParent(node), parentId: group.id, position: { x: abs.x - group.position.x, y: abs.y - group.position.y } }
    : { ...withoutParent(node), position: abs };
  return orderGroupsFirst(nodes.map((n) => (n.id === nodeId ? moved : n)));
}

/** Delete a group and keep its components where they are. */
export function removeGroup(nodes: CanvasNode[], groupId: string): CanvasNode[] {
  return nodes
    .filter((n) => n.id !== groupId)
    .map((n) => (n.parentId === groupId ? { ...withoutParent(n), position: absolutePosition(n, nodes) } : n));
}

/** Change a group's color and/or fill opacity; `undefined` clears a field. */
export function setGroupStyle(nodes: CanvasNode[], groupId: string, patch: GroupStyle): CanvasNode[] {
  return nodes.map((n) => {
    if (n.id !== groupId || !isGroupNode(n)) return n;
    const next = { ...n.data, ...patch };
    if (next.opacity !== undefined) next.opacity = clampGroupOpacity(next.opacity);
    const { color: _c, opacity: _o, ...rest } = next;
    return { ...n, data: { ...rest, ...styleFields(next) } };
  });
}

export function renameGroup(nodes: CanvasNode[], groupId: string, label: string): CanvasNode[] {
  return nodes.map((n) => (n.id === groupId && isGroupNode(n) ? { ...n, data: { ...n.data, label } } : n));
}

/** Add a group in front of the components, keeping the parent-first order. */
export function addGroup(nodes: CanvasNode[], group: GroupCanvasNode): CanvasNode[] {
  return [...groupNodes(nodes), group, ...componentNodes(nodes)];
}

/**
 * After an auto-layout has placed every component at an absolute position
 * (`laidOut`, still carrying `parentId` as membership), fit each group with
 * components around them and make their positions relative again. Empty
 * groups stay where they were.
 */
export function fitGroupsToComponents(groups: GroupCanvasNode[], laidOut: SimCanvasNode[]): CanvasNode[] {
  const fitted = groups.map((g) => {
    const members = laidOut.filter((n) => n.parentId === g.id);
    if (members.length === 0) return g;
    const minX = Math.min(...members.map((n) => n.position.x));
    const minY = Math.min(...members.map((n) => n.position.y));
    const maxX = Math.max(...members.map((n) => n.position.x + (n.measured?.width ?? n.width ?? COMPONENT_W)));
    const maxY = Math.max(...members.map((n) => n.position.y + (n.measured?.height ?? n.height ?? COMPONENT_H)));
    const position = { x: minX - GROUP_PADDING, y: minY - GROUP_PADDING - GROUP_TITLE_SPACE };
    const width = Math.max(GROUP_MIN_WIDTH, maxX - minX + 2 * GROUP_PADDING);
    const height = Math.max(GROUP_MIN_HEIGHT, maxY - minY + 2 * GROUP_PADDING + GROUP_TITLE_SPACE);
    return { ...g, position, width, height };
  });
  const byId = new Map(fitted.map((g) => [g.id, g]));
  const components = laidOut.map((n) => {
    const group = n.parentId ? byId.get(n.parentId) : undefined;
    return group ? { ...n, position: { x: n.position.x - group.position.x, y: n.position.y - group.position.y } } : n;
  });
  return [...fitted, ...components];
}
