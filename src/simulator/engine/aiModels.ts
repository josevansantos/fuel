// Models for AI components: an LLM API, an embedding model and a vector
// database (HNSW index). Their user-facing parameters (tokens, provider
// limits, index settings) are turned into the plain capacity fields the
// engine already simulates by `resolveDerived`, so the solver and tracer need
// no LLM-specific paths besides throttling and tool-call loops.
//
// The HNSW estimate is shared with the Vector Search lesson simulator
// (src/components/AISystems/VectorSearchSimulator.tsx) so both tell the same
// story about recall, latency and memory.

import type { NodeConfig } from './types.js';

// --- HNSW vector index ---------------------------------------------------

export interface HnswParams {
  vectors: number;
  efSearch: number;
  m: number;
}

export interface HnswEstimate {
  /** Share of true nearest neighbours found, in percent. */
  recall: number;
  /** Approximate search latency, ms. */
  latencyMs: number;
  /** Brute-force scan latency for the same dataset, ms. */
  exactLatencyMs: number;
  comparisons: number;
  /** Memory of the graph links, MB. */
  graphMemoryMB: number;
  speedup: number;
}

export function estimateHnsw({ vectors, efSearch, m }: HnswParams): HnswEstimate {
  const n = Math.max(2, vectors);
  const log2n = Math.log2(n);
  const recall = Math.max(40, Math.min(99.8, 52 + (efSearch / 200) * 38 + (m / 48) * 12 - (Math.log10(n) - 4) * 2.5));
  const comparisons = Math.round(efSearch * log2n * (1 + m / 32));
  const latencyMs = Math.max(1, Math.round(comparisons / 600));
  const exactLatencyMs = Math.round(n / 8000);
  return {
    recall: Number(recall.toFixed(1)),
    latencyMs,
    exactLatencyMs,
    comparisons,
    graphMemoryMB: Math.round((n * m * 10) / 1_000_000),
    speedup: Math.max(1, Math.round(exactLatencyMs / latencyMs)),
  };
}

/** Memory one replica of the index needs: raw float32 vectors plus graph links. */
export function vectorIndexMemoryGB(cfg: NodeConfig): number {
  const vectors = Math.max(0, cfg.vectorCount ?? 0);
  const dims = Math.max(1, cfg.dimensions ?? 768);
  const est = estimateHnsw({ vectors, efSearch: cfg.efSearch ?? 64, m: cfg.hnswM ?? 16 });
  return (vectors * dims * 4) / 1e9 + est.graphMemoryMB / 1000;
}

/** RAM per vector-database machine used to size (and bill) the cluster. */
export const VECTOR_NODE_MEMORY_GB = 32;

/** Machines one replica of the index spans to hold it in memory. */
export function vectorShardsPerReplica(cfg: NodeConfig): number {
  return Math.max(1, Math.ceil(vectorIndexMemoryGB(cfg) / VECTOR_NODE_MEMORY_GB));
}

// --- LLM -------------------------------------------------------------------

/** Tokens per request (prompt + completion). */
export function tokensPerRequest(cfg: NodeConfig): number {
  return Math.max(0, cfg.inputTokens ?? 0) + Math.max(0, cfg.outputTokens ?? 0);
}

/** Time to first token plus decoding the completion, ms. */
export function llmLatencyMs(cfg: NodeConfig): number {
  const decodeMs = cfg.tokensPerSec && cfg.tokensPerSec > 0 ? (Math.max(0, cfg.outputTokens ?? 0) / cfg.tokensPerSec) * 1000 : 0;
  return Math.max(1, (cfg.ttftMs ?? 0) + decodeMs);
}

/** Requests/s allowed by a tokens-per-minute quota, or Infinity without one. */
export function tpmRequestLimit(cfg: NodeConfig): number {
  const tokens = tokensPerRequest(cfg);
  if (!cfg.tpmLimit || cfg.tpmLimit <= 0 || tokens <= 0) return Infinity;
  return cfg.tpmLimit / 60 / tokens;
}

/** USD per request from per-million-token prices. */
export function tokenCostPerRequest(cfg: NodeConfig): number {
  const input = Math.max(0, cfg.inputTokens ?? 0) * Math.max(0, cfg.inputPricePerM ?? 0);
  const output = Math.max(0, cfg.outputTokens ?? 0) * Math.max(0, cfg.outputPricePerM ?? 0);
  return (input + output) / 1_000_000;
}

// --- Derived configuration ---------------------------------------------------

/**
 * Fill the engine-facing fields from the AI parameters. Other kinds are
 * returned untouched (same object), so existing designs simulate exactly as
 * before.
 */
export function resolveDerived(cfg: NodeConfig): NodeConfig {
  switch (cfg.kind) {
    case 'llm':
      return { ...cfg, serviceTimeMs: llmLatencyMs(cfg), rateLimit: tpmRequestLimit(cfg) };
    case 'embeddingModel':
      return { ...cfg, rateLimit: tpmRequestLimit(cfg) };
    case 'vectorDb':
      return {
        ...cfg,
        serviceTimeMs: estimateHnsw({ vectors: cfg.vectorCount ?? 0, efSearch: cfg.efSearch ?? 64, m: cfg.hnswM ?? 16 }).latencyMs,
      };
    default:
      return cfg;
  }
}
