// Shares per-tick metrics with the presentational node and edge components
// without mutating ReactFlow node or edge data. Node components subscribe via
// useNodeMetrics; the flow edge reads `edgeFlow` (req/s per edge id), which is
// empty until the first simulated frame.

import { createContext, useContext } from 'react';
import { NodeMetrics } from '../engine/types';

export interface MetricsContextValue {
  metrics: Record<string, NodeMetrics>;
  edgeFlow: Record<string, number>;
  running: boolean;
  selectedId: string | null;
  /** Components the page wants pointed out, e.g. an evaluation's bottlenecks. */
  highlighted: readonly string[];
}

export const MetricsContext = createContext<MetricsContextValue>({
  metrics: {},
  edgeFlow: {},
  running: false,
  selectedId: null,
  highlighted: [],
});

export function useNodeMetrics(id: string): NodeMetrics | undefined {
  return useContext(MetricsContext).metrics[id];
}

export function useMetricsContext(): MetricsContextValue {
  return useContext(MetricsContext);
}
