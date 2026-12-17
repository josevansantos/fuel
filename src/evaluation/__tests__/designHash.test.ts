import { describe, expect, it } from 'vitest';
import { graph, node } from '../../challenges/graph';
import { STARTER_CLIENT_ID } from '../../challenges/types';
import { designHash } from '../designHash';

const base = () =>
  graph(
    [node('client', STARTER_CLIENT_ID, 'Usuários', 0, 0), node('server', 'api', 'API', 100, 100), node('database', 'db', 'Banco', 100, 200)],
    [[STARTER_CLIENT_ID, 'api'], ['api', 'db']],
  );

describe('designHash', () => {
  it('ignores where a component sits, its name, its group and the canvas order', () => {
    const moved = base();
    moved.nodes[1] = { ...moved.nodes[1], position: { x: 900, y: 40 }, config: { ...moved.nodes[1].config, label: 'Outro nome' } };
    const grouped = { ...moved, nodes: [...moved.nodes].reverse().map((n) => ({ ...n, group: 'g1' })), edges: [...moved.edges].reverse() };
    expect(designHash(grouped)).toBe(designHash(base()));
  });

  it('changes with anything the simulation reads', () => {
    const faster = base();
    faster.nodes[1] = { ...faster.nodes[1], config: { ...faster.nodes[1].config, replicas: 9 } };
    const async = base();
    async.edges[1] = { ...async.edges[1], async: true };
    expect(designHash(faster)).not.toBe(designHash(base()));
    expect(designHash(async)).not.toBe(designHash(base()));
  });
});
