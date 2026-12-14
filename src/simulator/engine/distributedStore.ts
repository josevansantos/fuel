// Partitioned, replicated data stores: a leaderless NoSQL database
// (Cassandra/DynamoDB style) and a search index (Elasticsearch/OpenSearch).
//
// Both run on a cluster of `replicas` nodes with `concurrency` workers each.
// What differs from a single database is how much cluster work one logical
// operation costs and how many replica responses it waits for:
//
// - nosqlDb: a write goes to all N replicas of its partition and returns after
//   W acknowledge; a read asks R replicas and waits for all R. Any node can
//   take writes, so write capacity grows with the cluster (unlike the
//   single-primary replicatedDb). R + W > N gives read-your-writes.
// - searchIndex: a query is scattered to every primary shard and gathered, so
//   it waits for the slowest shard; a write is indexed on the primary and on
//   each replica copy of its shard.

import type { NodeConfig, NodeKind } from './types.js';

export const STORE_KINDS: ReadonlySet<NodeKind> = new Set<NodeKind>(['nosqlDb', 'searchIndex']);

export function isStoreKind(kind: NodeKind): boolean {
  return STORE_KINDS.has(kind);
}

/** One kind of operation: wait for the k-th fastest of n replica responses. */
export interface StoreOp {
  n: number;
  k: number;
  serviceMs: number;
}

export interface StoreProfile {
  writeFraction: number;
  write: StoreOp;
  read: StoreOp;
  /** Worker-milliseconds one logical operation costs across the cluster. */
  workPerOpMs: number;
  /** >= 1: how much the hottest node is overloaded relative to an even spread. */
  hotFactor: number;
  /** Probability one logical operation fails, from per-replica failures. */
  failProb: number;
}

const clampInt = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Quorum settings clamped to what the cluster can hold. */
export function quorum(cfg: NodeConfig): { n: number; w: number; r: number } {
  const nodes = Math.max(1, cfg.replicas);
  const n = clampInt(cfg.replicationFactor ?? 3, 1, nodes);
  return {
    n,
    w: clampInt(cfg.writeQuorum ?? 2, 1, n),
    r: clampInt(cfg.readQuorum ?? 2, 1, n),
  };
}

/** True when every read overlaps the latest acknowledged write (R + W > N). */
export function isStrongQuorum(cfg: NodeConfig): boolean {
  const { n, w, r } = quorum(cfg);
  return r + w > n;
}

/** P(fewer than k of n independent replicas succeed), each failing with p. */
export function quorumFailProb(n: number, k: number, p: number): number {
  const q = clamp01(p);
  if (k <= 0) return 0;
  if (k > n) return 1;
  let ok = 0;
  for (let s = k; s <= n; s++) ok += binomial(n, s) * (1 - q) ** s * q ** (n - s);
  return clamp01(1 - ok);
}

function binomial(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

export function storeProfile(cfg: NodeConfig): StoreProfile {
  const nodes = Math.max(1, cfg.replicas);
  const wf = clamp01(cfg.writeFraction ?? 0.2);
  const p = clamp01(cfg.failureRate);
  const writeMs = Math.max(0, cfg.writeServiceMs ?? cfg.serviceTimeMs);
  const readMs = Math.max(0, cfg.serviceTimeMs);

  if (cfg.kind === 'searchIndex') {
    const shards = Math.max(1, cfg.shardCount ?? 1);
    const copies = 1 + Math.max(0, cfg.replicaCount ?? 1);
    const write = { n: copies, k: copies, serviceMs: writeMs };
    const read = { n: shards, k: shards, serviceMs: readMs };
    // A shard is unreachable only when all its copies fail; a query needs all shards.
    const shardDown = p ** copies;
    const queryFail = 1 - (1 - shardDown) ** shards;
    return {
      writeFraction: wf,
      write,
      read,
      workPerOpMs: wf * copies * writeMs + (1 - wf) * shards * readMs,
      hotFactor: 1,
      failProb: clamp01(wf * p + (1 - wf) * queryFail),
    };
  }

  const { n, w, r } = quorum(cfg);
  const skew = clamp01(cfg.skew ?? 0);
  const hotShare = 1 / nodes + skew * (1 - 1 / nodes);
  return {
    writeFraction: wf,
    write: { n, k: w, serviceMs: writeMs },
    read: { n: r, k: r, serviceMs: readMs },
    // Every replica applies the write; a read touches R replicas.
    workPerOpMs: wf * n * writeMs + (1 - wf) * r * readMs,
    hotFactor: Math.max(1, hotShare * nodes),
    // The coordinator can use any live replica of the partition.
    failProb: wf * quorumFailProb(n, w, p) + (1 - wf) * quorumFailProb(n, r, p),
  };
}

/** Cluster capacity in logical operations per second. */
export function storeCapacity(cfg: NodeConfig, replicas = cfg.replicas): number {
  const profile = storeProfile({ ...cfg, replicas });
  const workers = Math.max(1, replicas) * Math.max(1, cfg.concurrency);
  if (profile.workPerOpMs <= 0) return Infinity;
  return (workers * 1000) / profile.workPerOpMs / profile.hotFactor;
}

/** Latency of one replica round: the k-th fastest of n sampled responses. */
export function kthFastest(samples: number[], k: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, k)) - 1] ?? 0;
}
