import { describe, it, expect } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { layoutGraph } from '../autoLayout';
import type { SimNodeData } from '../SimNode';
import { defaultsForKind } from '../../engine/types';

function node(id: string, measured?: { width: number; height: number }): Node<SimNodeData> {
  return {
    id,
    type: 'sim',
    position: { x: 0, y: 0 },
    data: { config: defaultsForKind('server', id, id) },
    ...(measured ? { measured } : {}),
  };
}

const chain: Edge[] = [{ id: 'a-b', source: 'a', target: 'b' }];

describe('layoutGraph', () => {
  it('places each rank below the previous one in vertical flow', () => {
    const { nodes } = layoutGraph([node('a'), node('b')], chain, 'vertical');
    const [a, b] = nodes;
    expect(b.position.y).toBeGreaterThan(a.position.y);
    expect(b.position.x).toBe(a.position.x);
  });

  // React Flow 12 reports the rendered size in `measured`. Reading only
  // `width`/`height` would space every node as if it had the default size.
  it('spaces ranks by the size React Flow measured', () => {
    const small = layoutGraph([node('a', { width: 200, height: 100 }), node('b')], chain, 'vertical');
    const tall = layoutGraph([node('a', { width: 200, height: 400 }), node('b')], chain, 'vertical');
    const gap = (r: typeof small) => r.nodes[1].position.y - r.nodes[0].position.y;
    expect(gap(tall) - gap(small)).toBe(300);
  });

  it('anchors edges to the sides that match the direction', () => {
    const { edges } = layoutGraph([node('a'), node('b')], chain, 'horizontal');
    expect(edges[0]).toMatchObject({ sourceHandle: 'right', targetHandle: 'left' });
  });
});
