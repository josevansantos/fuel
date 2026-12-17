// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Position, ReactFlowProvider, type EdgeProps } from '@xyflow/react';
import FlowEdge, { flowAnimation, formatRate, isTargetFailing } from '../FlowEdge';
import { MetricsContext, type MetricsContextValue } from '../MetricsContext';
import type { NodeMetrics } from '../../engine/types';

function nodeMetrics(over: Partial<NodeMetrics> = {}): NodeMetrics {
  return {
    arrivalRate: 100, throughput: 100, utilization: 0.5, inFlight: 1, queueLength: 0, waitMs: 0,
    responseTimeMs: 10, failedRate: 0, droppedRate: 0, retriedRate: 0, servers: 1, replicas: 1,
    p50: 10, p95: 12, p99: 15, ...over,
  };
}

const edgeProps: EdgeProps = {
  id: 'e1',
  source: 'a',
  target: 'b',
  sourceX: 0,
  sourceY: 0,
  targetX: 0,
  targetY: 300,
  sourcePosition: Position.Bottom,
  targetPosition: Position.Top,
  style: { strokeWidth: 2.5 },
};

function renderEdge(ctx: Partial<MetricsContextValue>, props: Partial<EdgeProps> = {}) {
  const value: MetricsContextValue = { metrics: {}, edgeFlow: {}, running: false, selectedId: null, highlighted: [], ...ctx };
  return render(
    <ReactFlowProvider>
      <MetricsContext.Provider value={value}>
        <svg>
          <FlowEdge {...edgeProps} {...props} />
        </svg>
      </MetricsContext.Provider>
    </ReactFlowProvider>,
  );
}

describe('flowAnimation', () => {
  it('has no dots without flow', () => {
    expect(flowAnimation(0, 300)).toBeNull();
    expect(flowAnimation(Number.NaN, 300)).toBeNull();
  });

  it('adds dots and speeds up as the flow grows', () => {
    const low = flowAnimation(2, 300)!;
    const mid = flowAnimation(200, 300)!;
    const high = flowAnimation(20_000, 300)!;
    expect(low.dots).toBeLessThan(mid.dots);
    expect(mid.dots).toBeLessThanOrEqual(high.dots);
    expect(low.durationSec).toBeGreaterThan(mid.durationSec);
    expect(mid.durationSec).toBeGreaterThan(high.durationSec);
    expect(high.dots).toBeLessThanOrEqual(6);
  });

  it('keeps the same animation for small changes of flow', () => {
    expect(flowAnimation(410, 300)).toEqual(flowAnimation(430, 300));
  });
});

describe('isTargetFailing', () => {
  it('is false for a healthy or missing target', () => {
    expect(isTargetFailing(undefined)).toBe(false);
    expect(isTargetFailing(nodeMetrics())).toBe(false);
  });

  it('ignores a negligible share of failures', () => {
    expect(isTargetFailing(nodeMetrics({ failedRate: 0.1 }))).toBe(false);
  });

  it('is true when the target drops or fails a real share of what it gets', () => {
    expect(isTargetFailing(nodeMetrics({ droppedRate: 20 }))).toBe(true);
    expect(isTargetFailing(nodeMetrics({ failedRate: 5 }))).toBe(true);
  });
});

describe('formatRate', () => {
  it('writes the rate in pt-BR', () => {
    expect(formatRate(2.5)).toBe('2,5 req/s');
    expect(formatRate(120.4)).toBe('120 req/s');
    expect(formatRate(1500)).toBe('1,5 mil req/s');
  });
});

describe('FlowEdge', () => {
  it('is a static line without a simulation', () => {
    const { container } = renderEdge({});
    expect(container.querySelectorAll('circle')).toHaveLength(0);
    expect(container.querySelector('animateMotion')).toBeNull();
    expect(container.querySelector('path.react-flow__edge-path')).not.toBeNull();
  });

  it('stays static when paused even with a frame', () => {
    const { container } = renderEdge({ edgeFlow: { e1: 300 }, running: false });
    expect(container.querySelectorAll('circle')).toHaveLength(0);
  });

  it('runs dots along the path with the real flow while running', () => {
    const low = renderEdge({ edgeFlow: { e1: 2 }, running: true, metrics: { b: nodeMetrics() } });
    const lowDots = low.container.querySelectorAll('circle').length;
    const lowDur = low.container.querySelector('animateMotion')?.getAttribute('dur');
    low.unmount();

    const high = renderEdge({ edgeFlow: { e1: 5000 }, running: true, metrics: { b: nodeMetrics() } });
    const dots = high.container.querySelectorAll('circle');
    expect(dots.length).toBeGreaterThan(lowDots);
    const motion = high.container.querySelector('animateMotion')!;
    expect(motion.getAttribute('path')).toBe(high.container.querySelector('path.react-flow__edge-path')!.getAttribute('d'));
    expect(parseFloat(motion.getAttribute('dur')!)).toBeLessThan(parseFloat(lowDur!));
    expect(high.container.querySelector('[data-testid="flow-dots-e1"]')!.getAttribute('data-failing')).toBe('false');
  });

  it('has no dots on an edge without flow', () => {
    const { container } = renderEdge({ edgeFlow: { e1: 0 }, running: true });
    expect(container.querySelectorAll('circle')).toHaveLength(0);
  });

  it('turns the dots red when the target drops requests', () => {
    const { container } = renderEdge({
      edgeFlow: { e1: 300 },
      running: true,
      metrics: { b: nodeMetrics({ arrivalRate: 300, droppedRate: 120, utilization: 1.4 }) },
    });
    expect(container.querySelector('[data-testid="flow-dots-e1"]')!.getAttribute('data-failing')).toBe('true');
    expect(container.querySelector('circle')!.getAttribute('fill')).toBe('#e5645f');
  });

  it('keeps the dashed line of an asynchronous edge', () => {
    const { container } = renderEdge(
      { edgeFlow: { e1: 50 }, running: true },
      { style: { strokeWidth: 2.5, strokeDasharray: '6 4' } },
    );
    const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement;
    expect(path.style.strokeDasharray).toBe('6 4');
    expect(container.querySelectorAll('circle').length).toBeGreaterThan(0);
  });
});
