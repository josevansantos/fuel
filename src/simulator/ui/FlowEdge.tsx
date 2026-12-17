// Canvas edge that shows the simulated traffic: dots run along the path while
// the simulation runs, more and faster as the edge's flow (req/s) grows, and
// turn red when the target is dropping or failing requests. Without a run the
// edge is a static line (dashed when the call is asynchronous).

import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, EdgeProps, getBezierPath } from '@xyflow/react';
import { NodeMetrics } from '../engine/types';
import { useMetricsContext } from './MetricsContext';

export const FLOW_EDGE_TYPE = 'flow';

/** Dots travel at least this fast (px/s), so a trickle still visibly moves. */
const MIN_SPEED = 40;
/** Extra speed per decade of flow (px/s). */
const SPEED_PER_DECADE = 45;
const MAX_DOTS = 6;
/** Share of the target's arrivals dropped or failed that turns the dots red. */
export const FAILING_SHARE = 0.01;

const DOT_OK = '#56b6c8';
const DOT_FAILING = '#e5645f';

export interface FlowAnimation {
  dots: number;
  /** Seconds a dot takes to cross the edge. */
  durationSec: number;
}

/**
 * Dot count and travel time for a flow of `flow` req/s over a path of `length`
 * px. Both grow with the decade of the flow (log scale) and are quantized, so
 * small tick-to-tick changes do not restart the animation.
 */
export function flowAnimation(flow: number, length: number): FlowAnimation | null {
  if (!(flow > 0) || !(length > 0)) return null;
  const level = Math.max(1, Math.ceil(Math.log10(flow + 1) * 2));
  const speed = MIN_SPEED + SPEED_PER_DECADE * (level / 2);
  const durationSec = Math.max(0.8, Math.round((length / speed) * 10) / 10);
  return { dots: Math.min(MAX_DOTS, level), durationSec };
}

/** The target loses requests: some of what reaches it is dropped or fails. */
export function isTargetFailing(metrics: NodeMetrics | undefined): boolean {
  if (!metrics) return false;
  const lost = metrics.droppedRate + metrics.failedRate;
  if (!(lost > 0)) return false;
  return lost >= FAILING_SHARE * Math.max(metrics.arrivalRate, 1);
}

/** Line color by target load, as before the flow animation. */
export function strokeForUtilization(util: number): string {
  if (util >= 1) return '#ef4444';
  if (util >= 0.8) return '#eab308';
  return '#64748b';
}

/** Line width by flow (log scale), the same rule the editor used per frame. */
export function strokeWidthForFlow(flow: number): number {
  return Math.max(2.5, Math.min(12, Math.log10(flow + 1) * 3.2));
}

export function formatRate(flow: number): string {
  if (flow >= 1000) return `${(flow / 1000).toFixed(flow >= 10_000 ? 0 : 1).replace('.', ',')} mil req/s`;
  if (flow >= 10) return `${Math.round(flow)} req/s`;
  return `${flow.toFixed(1).replace('.', ',')} req/s`;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function FlowEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  interactionWidth,
}: EdgeProps) {
  const { metrics, edgeFlow, running, selectedId } = useMetricsContext();
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });

  const flow = edgeFlow[id];
  const hasFrame = flow !== undefined;
  const targetMetrics = metrics[target];
  const failing = isTargetFailing(targetMetrics);
  // A bezier is a bit longer than the straight line between its ends.
  const length = Math.hypot(targetX - sourceX, targetY - sourceY) * 1.15;
  const animation = running && hasFrame && !prefersReducedMotion() ? flowAnimation(flow, length) : null;
  const showLabel = hasFrame && flow > 0 && (selected || selectedId === source || selectedId === target);

  const lineStyle = hasFrame
    ? { ...style, strokeWidth: strokeWidthForFlow(flow), stroke: strokeForUtilization(targetMetrics?.utilization ?? 0) }
    : style;

  return (
    <>
      <BaseEdge id={id} path={path} style={lineStyle} markerEnd={markerEnd} interactionWidth={interactionWidth} />
      {animation && (
        <g data-testid={`flow-dots-${id}`} data-failing={failing ? 'true' : 'false'} pointerEvents="none">
          {Array.from({ length: animation.dots }, (_, i) => (
            <circle key={i} r={3.5} fill={failing ? DOT_FAILING : DOT_OK}>
              <animateMotion
                dur={`${animation.durationSec}s`}
                begin={`${(-i * animation.durationSec) / animation.dots}s`}
                repeatCount="indefinite"
                path={path}
              />
            </circle>
          ))}
        </g>
      )}
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className="nodrag nopan pointer-events-none px-1.5 py-0.5 rounded-sm bg-white/90 dark:bg-tactical-surface/90 border border-slate-200 dark:border-tactical-border font-mono text-[10px] text-slate-700 dark:text-tactical-text tabular-nums"
          >
            {formatRate(flow)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export default memo(FlowEdge);
