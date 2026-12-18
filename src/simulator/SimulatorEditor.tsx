import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  Connection,
  ConnectionMode,
  Edge,
  EdgeChangeset,
  Node,
  NodeChangeset,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useTranslation } from 'react-i18next';
import { Play, Pause, SkipForward, RotateCcw, Download, Upload, Settings2, Copy, Unplug, Zap, Trash, ArrowDownUp, ArrowLeftRight, Undo2, Redo2, Plus, SlidersHorizontal, Boxes, X, SquareDashed, Pencil, type LucideIcon } from 'lucide-react';

import {
  EdgeSpec,
  NodeConfig,
  NodeKind,
  SimulationFrame,
  canFanOut,
  defaultsForKind,
  isAsyncEdge,
  isCdcSource,
  isReplicationEdge,
  usesWriteFraction,
} from './engine/types';
import { validateDesignPayload } from './engine/designSchema';
import { SIM_DT_SECONDS, SIM_TRACE_SAMPLES } from './engine/constants';
import { Simulator } from './engine/simulator';
import { makeLoadProfile, LoadProfileType, ChaosEvent, getPreset } from './engine/scenarios';
import { fixedServiceTimeFor, withFixedServiceTime, type FixedServiceTime } from './engine/fixedServiceTimes';
import { limitedFields, withKindLimits, type KindLimitValues, type LimitField } from './engine/kindLimits';
import { CloudProvider, configuredWorkers, estimateCostFromMetrics, isTokenBilled } from './engine/costModel';

import SimNode, { SimNodeData } from './ui/SimNode';
import FlowEdge, { FLOW_EDGE_TYPE } from './ui/FlowEdge';
import GroupNode, { GroupActionsContext, type GroupActions } from './ui/GroupNode';
import {
  GROUP_DEFAULT_HEIGHT,
  GROUP_DEFAULT_WIDTH,
  GROUP_NODE_TYPE,
  absolutePosition,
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
  type GroupNodeData,
} from './ui/groups';
import { NODE_CATALOG, PALETTE_GROUPS, canConnect, getVariant, iconFor, itemDescriptionKey, itemName, paletteKey, parsePaletteKey, type PaletteCategory, type PaletteItem } from './ui/nodeCatalog';
import { MetricsContext } from './ui/MetricsContext';
import InspectorPanel from './ui/InspectorPanel';
import CostPanel from './ui/CostPanel';
import Dashboard from './ui/Dashboard';
import ScenarioBar from './ui/ScenarioBar';
import { parseDesign, serializeDesign, DesignV2 } from './ui/persistence';
import { layoutGraph, LayoutDirection } from './ui/autoLayout';
import { useIsTouchLayout } from './ui/useIsTouchLayout';
import BottomSheet from './ui/BottomSheet';
import MobilePalette from './ui/MobilePalette';
import SelectionActionBar from './ui/SelectionActionBar';

// Components and group frames share React Flow's node array.
type RFNode = CanvasNode;

const nodeTypes = {
  ...Object.fromEntries(Object.keys(NODE_CATALOG).map((k) => [k, SimNode])),
  // Region / subnet frames: layout only, the engine never sees them.
  [GROUP_NODE_TYPE]: GroupNode,
} as NodeTypes;

const edgeTypes = { [FLOW_EDGE_TYPE]: FlowEdge };

/** Async (fire-and-forget, CDC) edges are dashed on the canvas. */
const ASYNC_DASH = '6 4';

function specToRF(e: EdgeSpec): Edge {
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    type: FLOW_EDGE_TYPE,
    sourceHandle: e.sourceHandle ?? 'bottom',
    targetHandle: e.targetHandle ?? 'top',
    ...(e.async || e.writeFraction !== undefined
      ? { data: { ...(e.async ? { async: true } : {}), ...(e.writeFraction !== undefined ? { writeFraction: e.writeFraction } : {}) } }
      : {}),
    style: { strokeWidth: 2.5, ...(e.async ? { strokeDasharray: ASYNC_DASH } : {}) },
  };
}

function rfToSpec(e: Edge): EdgeSpec {
  const writeFraction = typeof e.data?.writeFraction === 'number' ? e.data.writeFraction : undefined;
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    ...(e.data?.async ? { async: true } : {}),
    ...(writeFraction !== undefined ? { writeFraction } : {}),
  };
}

function presetToRF(presetId: string): { nodes: RFNode[]; edges: Edge[]; seed: number } {
  const preset = getPreset(presetId) ?? getPreset('three-tier')!;
  const nodes: RFNode[] = preset.nodes.map((n) => ({
    id: n.config.id,
    type: n.config.kind,
    position: n.position,
    data: { config: n.config },
  }));
  const edges: Edge[] = preset.edges.map(specToRF);
  return { nodes, edges, seed: preset.seed };
}

function designToRF(design: DesignV2): { nodes: CanvasNode[]; edges: Edge[]; seed: number } {
  return { nodes: designToCanvasNodes(design), edges: design.edges.map(specToRF), seed: design.seed };
}

function ContextItem({
  icon: Icon,
  label,
  onClick,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  tone?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-3 py-1.5 font-sans text-xs text-left hover:bg-slate-100 dark:hover:bg-tactical-line ${tone ?? 'text-slate-700 dark:text-tactical-text'}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" /> {label}
    </button>
  );
}

/** A challenge fixes the traffic, the scheduled failures and the seed; the user only designs. */
export interface ChallengeMode {
  /** Starter components the user cannot delete (usually the traffic source). */
  lockedNodeIds: string[];
  seed: number;
  loadProfile: { type: LoadProfileType; multiplier?: number };
  chaos: ChaosEvent[];
  /** Outside-world limits (a provider's quota, shard skew, transient failures) forced on every component of a kind. */
  limits?: readonly KindLimitValues[];
  /** Time the outside world takes per request (a database's, a provider's), forced and locked. */
  fixedServiceTimes?: readonly FixedServiceTime[];
}

export interface SimulatorEditorProps {
  /** Canvas to start from: a saved attempt, a challenge starter or a sandbox design. */
  initialDesign?: DesignV2 | null;
  /** View-only mode: no editing, but pan/zoom and running the sim stay on. */
  readOnly?: boolean;
  /** When set, traffic, chaos and seed come from the challenge and cannot be edited. */
  challenge?: ChallengeMode;
  /** Called with the design whenever its content changes (not on every sim frame). */
  onDesignChange?: (design: DesignV2) => void;
  /** Also report the design the editor starts with (e.g. to save an untouched preset). */
  reportInitialDesign?: boolean;
  /** Extra toolbar content, e.g. the challenge's Evaluate button. */
  toolbarExtra?: ReactNode;
  /** Hide the page title and model note (the challenge page has its own header). */
  hideHeader?: boolean;
  /** Components to point out on the canvas, e.g. an evaluation's bottlenecks. */
  highlightNodeIds?: readonly string[];
}

const NO_HIGHLIGHT: readonly string[] = [];
const NO_LIMITED: readonly LimitField[] = [];

function EditorInner({ initialDesign, readOnly, challenge, onDesignChange, reportInitialDesign, toolbarExtra, hideHeader, highlightNodeIds = NO_HIGHLIGHT }: SimulatorEditorProps) {
  const { t } = useTranslation();
  // In a challenge the scenario (traffic, chaos, seed) belongs to the challenge
  // and the starter components are locked; only the design is the user's.
  const challengeMode = !!challenge;
  const frozen = !!readOnly;

  useEffect(() => {
    if (frozen) {
      setMenu(null);
      setSheet(null);
    }
  }, [frozen]);
  // Start from the given design when there is one, so the canvas never flashes
  // a default preset before hydration.
  const initial = useMemo<{ nodes: CanvasNode[]; edges: Edge[]; seed: number }>(() => (initialDesign ? designToRF(initialDesign) : presetToRF('three-tier')), []);  // eslint-disable-line react-hooks/exhaustive-deps

  // Groups (region/subnet frames) live in the same array, before the
  // components; `components` is what the engine and the panels see.
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>(initial.nodes);
  const components = useMemo(() => componentNodes(nodes), [nodes]);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // One palette group at a time keeps the panel as small as the canvas allows.
  const [paletteCategory, setPaletteCategory] = useState<PaletteCategory>('traffic');

  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(2); // ticks per second
  const [seed, setSeed] = useState(initial.seed);

  const [metrics, setMetrics] = useState<Record<string, SimulationFrame['nodeMetrics'][string]>>({});
  const [edgeFlow, setEdgeFlow] = useState<SimulationFrame['edgeFlow']>({});
  const [history, setHistory] = useState<SimulationFrame[]>([]);
  const [totalCost, setTotalCost] = useState(0);
  const [successCount, setSuccessCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [profileType, setProfileType] = useState<LoadProfileType>('constant');
  // Admin-set traffic intensity (multiplier on top of the profile shape).
  const [profileMultiplier, setProfileMultiplier] = useState(1);
  const [provider, setProvider] = useState<CloudProvider>('aws');
  const [chaos, setChaos] = useState<ChaosEvent[]>([]);
  const [importError, setImportError] = useState<string | null>(null);

  const initialDesignHydratedRef = useRef(false);

  const [menu, setMenu] = useState<{ kind: 'node' | 'edge' | 'pane' | 'group'; id: string; x: number; y: number; flow: { x: number; y: number } } | null>(null);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [showBill, setShowBill] = useState(false);

  // --- Touch / mobile layout state ---
  const isTouch = useIsTouchLayout();
  type MobileSheet = 'palette' | 'scenario' | 'tools' | 'inspector' | null;
  const [sheet, setSheet] = useState<MobileSheet>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const simRef = useRef<Simulator | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const rf = useReactFlow();

  // Latest-value freeze check for use inside callbacks.
  const isFrozen = useCallback(() => !!readOnly, [readOnly]);

  const isNodeLocked = useCallback(
    (id: string | null) =>
      !!id && componentNodes(nodesRef.current).some((n) => n.id === id && n.data.config.locked),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // --- Undo / redo history (graph snapshots) ---
  // We keep stacks of {nodes, edges} snapshots. `takeSnapshot` is called at the
  // start of every mutating action to record the pre-change state; undo/redo
  // then swap the current graph with the neighbouring snapshot.
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const pastRef = useRef<{ nodes: CanvasNode[]; edges: Edge[] }[]>([]);
  const futureRef = useRef<{ nodes: CanvasNode[]; edges: Edge[] }[]>([]);
  const [, setHistoryVersion] = useState(0);
  const snapshotGuardRef = useRef(false);
  const lastPatchAtRef = useRef(0);
  const lastPatchedIdRef = useRef<string | null>(null);
  const MAX_HISTORY = 100;

  const takeSnapshot = useCallback(() => {
    // Coalesce multiple snapshots fired within the same gesture (e.g. deleting a
    // node also deletes its edges, firing two callbacks synchronously).
    if (snapshotGuardRef.current) return;
    snapshotGuardRef.current = true;
    queueMicrotask(() => {
      snapshotGuardRef.current = false;
    });
    pastRef.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
    futureRef.current = [];
    setHistoryVersion((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    if (isFrozen()) return;
    lastPatchAtRef.current = 0;
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodes(previous.nodes);
    setEdges(previous.edges);
    setSelectedId(null);
    setHistoryVersion((v) => v + 1);
  }, [setNodes, setEdges, isFrozen]);

  const redo = useCallback(() => {
    if (isFrozen()) return;
    lastPatchAtRef.current = 0;
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodes(next.nodes);
    setEdges(next.edges);
    setSelectedId(null);
    setHistoryVersion((v) => v + 1);
  }, [setNodes, setEdges, isFrozen]);

  const canUndo = pastRef.current.length > 0 && !frozen;
  const canRedo = futureRef.current.length > 0 && !frozen;

  // Keyboard shortcuts: Cmd/Ctrl+Z = undo, Cmd/Ctrl+Shift+Z or Ctrl+Y = redo.
  // Ignored while typing in form fields so native text undo keeps working.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isFrozen()) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, isFrozen]);

  // Map ReactFlow graph -> engine config.
  const buildConfig = useCallback(
    () => ({
      nodes: components.map((n) => n.data.config),
      edges: edges.map(rfToSpec),
      seed,
      dtSeconds: SIM_DT_SECONDS,
      traceSamples: SIM_TRACE_SAMPLES,
    }),
    [components, edges, seed],
  );

  // Create the simulator once.
  if (!simRef.current) {
    simRef.current = new Simulator(buildConfig());
  }

  // Keep the engine graph / profile / chaos in sync with the UI.
  useEffect(() => {
    simRef.current?.setGraph(
      components.map((n) => n.data.config),
      edges.map(rfToSpec),
    );
  }, [components, edges]);

  useEffect(() => {
    const base = makeLoadProfile(profileType);
    const mult = Number.isFinite(profileMultiplier) ? Math.max(0, profileMultiplier) : 1;
    const profile =
      mult === 1
        ? base
        : { ...base, multiplierAt: (tt: number) => base.multiplierAt(tt) * mult };
    simRef.current?.setProfile(profile);
  }, [profileType, profileMultiplier]);

  useEffect(() => {
    simRef.current?.setChaos(chaos);
  }, [chaos]);

  useEffect(() => {
    simRef.current?.setProvider(provider);
  }, [provider]);

  const applyFrame = useCallback((frame: SimulationFrame) => {
    setMetrics(frame.nodeMetrics);
    setHistory(simRef.current ? [...simRef.current.history] : []);
    setTotalCost(simRef.current?.totalCost ?? 0);
    setSuccessCount(simRef.current?.totalSuccess ?? 0);
    setFailedCount(simRef.current?.totalFailed ?? 0);
    setWarnings(frame.system.warnings);
    // Edges style and animate themselves from the frame's flow (FlowEdge).
    setEdgeFlow(frame.edgeFlow);
  }, []);

  const step = useCallback(() => {
    const frame = simRef.current?.tick();
    if (frame) applyFrame(frame);
  }, [applyFrame]);

  // Run loop.
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(step, Math.max(100, 1000 / speed));
    return () => clearInterval(interval);
  }, [running, speed, step]);

  const reset = useCallback(() => {
    setRunning(false);
    simRef.current?.reset(seed);
    setMetrics({}); setEdgeFlow({});
    setHistory([]);
    setTotalCost(0); setSuccessCount(0); setFailedCount(0);
    setWarnings([]);
  }, [seed]);

  // Changing the seed starts a fresh deterministic run immediately.
  const changeSeed = useCallback((value: string) => {
    if (isFrozen()) return;
    const next = Number(value);
    if (!Number.isSafeInteger(next) || next < 0) return;
    setSeed(next);
    setRunning(false);
    simRef.current?.reset(next);
    setMetrics({}); setEdgeFlow({}); setHistory([]); setWarnings([]);
    setTotalCost(0); setSuccessCount(0); setFailedCount(0);
  }, [isFrozen]);

  // --- Node editing ---
  const patchSelected = useCallback(
    (patch: Partial<NodeConfig>) => {
      if (!selectedId || isFrozen()) return;
      // Coalesce rapid edits (e.g. dragging a slider) into one history entry.
      const now = Date.now();
      if (lastPatchedIdRef.current !== selectedId || now - lastPatchAtRef.current > 600) takeSnapshot();
      lastPatchedIdRef.current = selectedId;
      lastPatchAtRef.current = now;
      setNodes((nds) =>
        nds.map((n) => (n.id === selectedId && !isGroupNode(n) ? { ...n, data: { config: { ...(n.data as SimNodeData).config, ...patch } } } : n)),
      );
    },
    [selectedId, setNodes, takeSnapshot, isFrozen],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId || isNodeLocked(selectedId) || isFrozen()) return;
    takeSnapshot();
    setNodes((nds) => nds.filter((n) => n.id !== selectedId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setSelectedId(null);
  }, [selectedId, setNodes, setEdges, takeSnapshot, isNodeLocked, isFrozen]);

  // --- Context-menu actions (operate on an explicit node id) ---
  const deleteNode = useCallback(
    (id: string) => {
      if (isNodeLocked(id) || isFrozen()) return;
      takeSnapshot();
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [setNodes, setEdges, takeSnapshot, isNodeLocked, isFrozen],
  );

  const duplicateNode = useCallback(
    (id: string) => {
      if (isFrozen()) return;
      const src = components.find((n) => n.id === id);
      if (!src) return;
      takeSnapshot();
      const newId = `n-${crypto.randomUUID()}`;
      const config: NodeConfig = { ...structuredClone(src.data.config), id: newId, label: `${src.data.config.label} (copy)`.slice(0, 200), locked: false };
      const newNode: RFNode = {
        id: newId,
        type: src.type,
        // The copy lands next to the original, in the same group.
        position: { x: src.position.x + 48, y: src.position.y + 48 },
        ...(src.parentId ? { parentId: src.parentId } : {}),
        data: { config },
      };
      setNodes((nds) => nds.concat(newNode));
      setSelectedId(newId);
    },
    [components, setNodes, takeSnapshot, isFrozen],
  );

  const disconnectNode = useCallback(
    (id: string) => {
      if (isFrozen()) return;
      takeSnapshot();
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    },
    [setEdges, takeSnapshot, isFrozen],
  );

  const killNode = useCallback((id: string) => {
    if (isFrozen()) return;
    setChaos((c) => [
      ...c,
      {
        id: `chaos-${crypto.randomUUID()}`,
        type: 'killNode',
        targetId: id,
        startSec: simRef.current?.currentTime ?? 0,
        durationSec: 15,
      },
    ]);
  }, [isFrozen]);

  const deleteEdge = useCallback(
    (id: string) => {
      if (isFrozen()) return;
      takeSnapshot();
      setEdges((eds) => eds.filter((e) => e.id !== id));
    },
    [setEdges, takeSnapshot, isFrozen],
  );

  // Make the call from `source` to `target` fire-and-forget, or a normal call.
  const toggleAsync = useCallback(
    (source: string, target: string, async: boolean) => {
      if (isFrozen()) return;
      takeSnapshot();
      setEdges((eds) => eds.map((e) => {
        if (e.source !== source || e.target !== target) return e;
        const { strokeDasharray: _dash, ...style } = e.style ?? {};
        return async
          ? { ...e, data: { ...e.data, async: true }, style: { ...style, strokeDasharray: ASYNC_DASH } }
          : { ...e, data: { ...e.data, async: false }, style };
      }));
    },
    [setEdges, takeSnapshot, isFrozen],
  );

  // Set the share of writes the call from `source` to the store `target` sends.
  const setEdgeWrites = useCallback(
    (source: string, target: string, writeFraction: number | undefined) => {
      if (isFrozen()) return;
      takeSnapshot();
      setEdges((eds) => eds.map((e) => {
        if (e.source !== source || e.target !== target) return e;
        const { writeFraction: _old, ...data } = (e.data ?? {}) as Record<string, unknown>;
        return { ...e, data: writeFraction === undefined ? data : { ...data, writeFraction } };
      }));
    },
    [setEdges, takeSnapshot, isFrozen],
  );

  const openMenuAt = useCallback((kind: 'node' | 'edge' | 'pane' | 'group', id: string, event: React.MouseEvent) => {
    event.preventDefault();
    if (isFrozen()) return;
    // On touch we replace context menus with the SelectionActionBar / tools sheet.
    if (isTouch) return;
    const bounds = canvasRef.current?.getBoundingClientRect();
    setMenu({
      kind,
      id,
      x: event.clientX - (bounds?.left ?? 0),
      y: event.clientY - (bounds?.top ?? 0),
      flow: rf.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
    });
  }, [isTouch, isFrozen, rf]);

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      if (isGroupNode(node)) {
        setSelectedId(null);
        openMenuAt('group', node.id, event);
        return;
      }
      setSelectedId(node.id);
      setShowBill(false);
      openMenuAt('node', node.id, event);
    },
    [openMenuAt],
  );

  const onEdgeContextMenu = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      setSelectedId(null);
      openMenuAt('edge', edge.id, event);
    },
    [openMenuAt],
  );

  const onPaneContextMenu = useCallback(
    (event: React.MouseEvent | MouseEvent) => {
      setSelectedId(null);
      setShowBill(false);
      openMenuAt('pane', '', event as React.MouseEvent);
    },
    [openMenuAt],
  );

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const onDocClick = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const onConnect = useCallback(
    (params: Connection | Edge) => {
      if (isFrozen() || !params.source || !params.target || params.source === params.target) return;
      if (edgesRef.current.some((e) => e.source === params.source && e.target === params.target)) return;
      takeSnapshot();
      const srcKind = componentNodes(nodesRef.current).find((n) => n.id === params.source)?.data.config.kind;
      const tgtKind = componentNodes(nodesRef.current).find((n) => n.id === params.target)?.data.config.kind;
      // A database → broker edge is change data capture: always async.
      const cdc = !!srcKind && !!tgtKind && isAsyncEdge({}, srcKind, tgtKind);
      setEdges((eds) => addEdge({
        ...params,
        id: `e-${crypto.randomUUID()}`,
        type: FLOW_EDGE_TYPE,
        ...(cdc ? { data: { async: true } } : {}),
        style: { strokeWidth: 2.5, ...(cdc ? { strokeDasharray: ASYNC_DASH } : {}) },
      }, eds));
    },
    [setEdges, takeSnapshot, isFrozen],
  );

  // Direction is enforced here (not by handle type) so any side of a box can be
  // wired up: a connection is only valid from a node that emits traffic into a
  // node that accepts it, and self-loops are rejected.
  const isValidConnection = useCallback(
    (conn: Connection | Edge) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return false;
      if (edgesRef.current.some((e) => e.source === conn.source && e.target === conn.target)) return false;
      const srcKind = components.find((n) => n.id === conn.source)?.data.config.kind;
      const tgtKind = components.find((n) => n.id === conn.target)?.data.config.kind;
      if (!srcKind || !tgtKind) return false;
      return canConnect(srcKind, tgtKind);
    },
    [components],
  );

  // Auto-arrange the whole graph into clean ranks and re-fit the viewport.
  const applyLayout = useCallback(
    (direction: LayoutDirection) => {
      if (isFrozen()) return;
      takeSnapshot();
      // Lay the components out on the whole canvas, then fit each group
      // around its own components.
      const absolute = components.map((n) => ({ ...n, position: absolutePosition(n, nodes) }));
      const { nodes: laidOut, edges: rewired } = layoutGraph(absolute, edges, direction);
      setNodes(fitGroupsToComponents(groupNodes(nodes), laidOut));
      setEdges(rewired);
      window.requestAnimationFrame(() => rf.fitView({ padding: 0.3, duration: 400 }));
    },
    [nodes, components, edges, setNodes, setEdges, rf, takeSnapshot, isFrozen],
  );

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      if (isFrozen()) return;
      takeSnapshot();
      setEdges((eds) => eds.filter((e) => !deleted.some((n) => n.id === e.source || n.id === e.target)));
      if (deleted.some((n) => n.id === selectedId)) setSelectedId(null);
    },
    [setEdges, selectedId, takeSnapshot, isFrozen],
  );

  // Snapshot before edges are removed (keyboard delete) and before a node drag
  // starts, so both are individually undoable.
  const onEdgesDelete = useCallback(() => takeSnapshot(), [takeSnapshot]);
  const onNodeDragStart = useCallback(() => takeSnapshot(), [takeSnapshot]);

  // A component dropped over a group joins it; dropped outside, it leaves its
  // group. The position is converted so it stays where it was dropped.
  const regroupDragged = useCallback(
    (dragged: RFNode[]) => {
      if (isFrozen()) return;
      const draggedIds = new Set(dragged.map((n) => n.id));
      const moves: { id: string; group: string | null }[] = [];
      dragged.forEach((d) => {
        if (isGroupNode(d)) return;
        const node = rf.getInternalNode(d.id);
        if (!node) return;
        // Moving together with its own group: it stays in it.
        if (node.parentId && draggedIds.has(node.parentId)) return;
        const groups = rf.getIntersectingNodes(node).filter(isGroupNode);
        const target = groupAt({ ...node.internals.positionAbsolute, width: node.measured.width ?? 0, height: node.measured.height ?? 0 }, groups);
        const group = target?.id ?? null;
        if ((node.parentId ?? null) !== group) moves.push({ id: node.id, group });
      });
      if (moves.length === 0) return;
      setNodes((nds) => moves.reduce((acc, m) => setNodeGroup(acc, m.id, m.group), nds));
    },
    [rf, setNodes, isFrozen],
  );
  const onNodeDragStop = useCallback((_event: unknown, _node: RFNode, dragged: RFNode[]) => regroupDragged(dragged), [regroupDragged]);
  const onSelectionDragStop = useCallback((_event: unknown, dragged: RFNode[]) => regroupDragged(dragged), [regroupDragged]);

  // --- Groups (region / subnet frames) ---
  const addGroupAt = useCallback(
    (position: { x: number; y: number }) => {
      if (isFrozen()) return;
      takeSnapshot();
      const id = `g-${crypto.randomUUID()}`;
      const label = t('editor.groups.default_label', { n: groupNodes(nodesRef.current).length + 1 });
      setNodes((nds) => addGroup(nds, makeGroupNode({ id, label, position, width: GROUP_DEFAULT_WIDTH, height: GROUP_DEFAULT_HEIGHT })));
      setSelectedId(null);
      // Name it right away ("Região A", "Subrede privada").
      setRenamingGroupId(id);
    },
    [setNodes, t, takeSnapshot, isFrozen],
  );

  const addGroupAtCenter = useCallback(() => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    const screen = bounds
      ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const center = rf.screenToFlowPosition(screen);
    addGroupAt({ x: center.x - GROUP_DEFAULT_WIDTH / 2, y: center.y - GROUP_DEFAULT_HEIGHT / 2 });
  }, [rf, addGroupAt]);

  // Dragging the opacity slider fires many changes: one undo step per group
  // and gesture (changes less than 600 ms apart), like the inspector's sliders.
  const lastGroupStyleRef = useRef<{ id: string; at: number } | null>(null);
  const groupActions = useMemo<GroupActions>(() => ({
    editable: !frozen,
    renamingId: renamingGroupId,
    setRenamingId: setRenamingGroupId,
    onRename: (id, label) => {
      if (isFrozen()) return;
      takeSnapshot();
      setNodes((nds) => renameGroup(nds, id, label.slice(0, 200)));
    },
    onDelete: (id) => {
      if (isFrozen()) return;
      takeSnapshot();
      setNodes((nds) => removeGroup(nds, id));
    },
    onResizeStart: takeSnapshot,
    onStyle: (id, patch) => {
      if (isFrozen()) return;
      const now = Date.now();
      const last = lastGroupStyleRef.current;
      if (!last || last.id !== id || now - last.at > 600) takeSnapshot();
      lastGroupStyleRef.current = { id, at: now };
      setNodes((nds) => setGroupStyle(nds, id, patch));
    },
  }), [frozen, renamingGroupId, isFrozen, takeSnapshot, setNodes]);

  const onDragStart = (event: React.DragEvent, item: PaletteItem) => {
    event.dataTransfer.setData('application/dinamos', paletteKey(item));
    event.dataTransfer.effectAllowed = 'move';
  };

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Shared node creation used by both desktop drag-drop and touch tap-to-add.
  const addNodeAt = useCallback(
    (item: PaletteItem, position: { x: number; y: number }) => {
      if (isFrozen()) return undefined;
      takeSnapshot();
      const { kind } = item;
      const variant = getVariant(item.variant);
      const id = `n-${crypto.randomUUID()}`;
      const count = componentNodes(nodesRef.current).filter((n) =>
        n.data.config.kind === kind && n.data.config.variant === variant?.id).length + 1;
      const name = itemName(item);
      const label = `${t(name.key, { defaultValue: name.defaultValue })} ${count}`;
      const config = variant
        ? { ...defaultsForKind(kind, id, label), ...variant.overrides, variant: variant.id, id, label }
        : defaultsForKind(kind, id, label);
      const newNode: RFNode = { id, type: kind, position, data: { config } };
      setNodes((nds) => nds.concat(newNode));
      return id;
    },
    [setNodes, t, takeSnapshot, isFrozen],
  );

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const item = parsePaletteKey(event.dataTransfer.getData('application/dinamos'));
      if (!item) return;
      addNodeAt(item, rf.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    },
    [rf, addNodeAt],
  );

  // Touch tap-to-add: drop the node at the centre of the visible canvas.
  const addNodeOfKind = useCallback(
    (item: PaletteItem) => {
      const bounds = canvasRef.current?.getBoundingClientRect();
      const screen = bounds
        ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const id = addNodeAt(item, rf.screenToFlowPosition(screen));
      if (!id) return;
      setSelectedId(id);
      setSheet(null);
    },
    [rf, addNodeAt],
  );

  // --- Presets / persistence ---
  const loadPreset = useCallback(
    (id: string) => {
      if (isFrozen()) return;
      takeSnapshot();
      const { nodes: pn, edges: pe, seed: ps } = presetToRF(id);
      setRunning(false);
      setNodes(pn);
      setEdges(pe);
      setSeed(ps);
      setSelectedId(null);
      setChaos([]);
      setWarnings([]);
      setSelectedEdgeId(null);
      simRef.current?.reset(ps);
      setMetrics({}); setEdgeFlow({});
      setHistory([]);
      setTotalCost(0); setSuccessCount(0); setFailedCount(0);
    },
    [setNodes, setEdges, takeSnapshot, isFrozen],
  );

  // Snapshot the current canvas as a DesignV2 document (shared by file export
  // and DB save).
  const buildDesign = useCallback((): DesignV2 => {
    const { nodes: sNodes, groups } = canvasToDesignParts(nodes);
    return {
      version: '2.0',
      seed,
      profileType,
      profileMultiplier,
      provider,
      chaos,
      nodes: sNodes,
      edges: edges.map((e) => ({ ...rfToSpec(e), sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
      ...(groups.length ? { groups } : {}),
    };
  }, [nodes, edges, seed, profileType, profileMultiplier, provider, chaos]);

  // Hydrate the canvas + simulation from a DesignV2 document (file import, DB
  // recover, embed). Caller decides whether to snapshot for undo first.
  const applyDesign = useCallback(
    (input: DesignV2) => {
      const design = validateDesignPayload(input);
      setRunning(false);
      setNodes(designToCanvasNodes(design));
      setEdges(design.edges.map(specToRF));
      setSeed(design.seed);
      setProfileType(design.profileType);
      setProfileMultiplier(design.profileMultiplier ?? 1);
      setProvider(design.provider ?? 'aws');
      setWarnings([]);
      setSelectedEdgeId(null);
      setChaos(design.chaos);
      setSelectedId(null);
      simRef.current?.reset(design.seed);
      setMetrics({}); setEdgeFlow({});
      setHistory([]);
      setTotalCost(0); setSuccessCount(0); setFailedCount(0);
    },
    [setNodes, setEdges],
  );

  // Hydrate once from a server-provided design (recovered share link / embed).
  useEffect(() => {
    if (!initialDesign) return;
    if (initialDesignHydratedRef.current) return;
    initialDesignHydratedRef.current = true;
    try {
      applyDesign(initialDesign);
    } catch {
      setImportError(t('editor.errors.import_error'));
    }
  }, [initialDesign, applyDesign, t]);

  // ===================== Challenge mode =====================
  // The challenge owns the scenario: seed and load profile are re-applied (and
  // the run reset) whenever they change, so a saved attempt can never carry a
  // different load. Declared after the hydration effect so it wins over it.
  const scenarioKey = challenge
    ? JSON.stringify({ locked: challenge.lockedNodeIds, seed: challenge.seed, load: challenge.loadProfile })
    : '';
  useEffect(() => {
    if (!scenarioKey) return;
    const c: { locked: string[]; seed: number; load: ChallengeMode['loadProfile'] } = JSON.parse(scenarioKey);
    const lockSet = new Set(c.locked);
    setNodes((nds) =>
      nds.map((n) => {
        if (isGroupNode(n)) return n;
        const locked = lockSet.has(n.id);
        const cfg = (n.data as SimNodeData).config;
        if (!!cfg.locked === locked && n.deletable === !locked) return n;
        return { ...n, deletable: !locked, data: { ...n.data, config: { ...cfg, locked } } };
      }),
    );
    setRunning(false);
    setSeed(c.seed);
    setProfileType(c.load.type);
    setProfileMultiplier(c.load.multiplier ?? 1);
    simRef.current?.reset(c.seed);
    setMetrics({}); setEdgeFlow({});
    setHistory([]);
    setTotalCost(0); setSuccessCount(0); setFailedCount(0);
  }, [scenarioKey, setNodes]);

  // Scheduled failures follow the design (they target components by kind), so
  // they update in place without restarting the run.
  const chaosKey = challenge ? JSON.stringify(challenge.chaos) : '';
  useEffect(() => {
    if (!chaosKey) return;
    setChaos(JSON.parse(chaosKey) as ChaosEvent[]);
  }, [chaosKey]);

  // Outside-world limits (a provider's 60 calls/min, a hot shard) are the
  // challenge's, not the user's: every component of that kind carries them,
  // new ones included.
  const limitsKey = challenge?.limits?.length ? JSON.stringify(challenge.limits) : '';
  useEffect(() => {
    if (!limitsKey) return;
    const limits: KindLimitValues[] = JSON.parse(limitsKey);
    if (!components.some((n) => withKindLimits(n.data.config, limits) !== n.data.config)) return;
    setNodes((nds) => nds.map((n) => {
      if (isGroupNode(n)) return n;
      const cfg = (n.data as SimNodeData).config;
      const limited = withKindLimits(cfg, limits);
      return limited === cfg ? n : { ...n, data: { ...n.data, config: limited } };
    }));
  }, [limitsKey, components, setNodes]);

  // How long a database or a provider takes per request is a fact about the
  // world, not a design decision: those components always carry it.
  const fixedKey = challenge?.fixedServiceTimes?.length ? JSON.stringify(challenge.fixedServiceTimes) : '';
  useEffect(() => {
    if (!fixedKey) return;
    const table: FixedServiceTime[] = JSON.parse(fixedKey);
    if (!components.some((n) => withFixedServiceTime(n.data.config, table) !== n.data.config)) return;
    setNodes((nds) => nds.map((n) => {
      if (isGroupNode(n)) return n;
      const cfg = (n.data as SimNodeData).config;
      const fixed = withFixedServiceTime(cfg, table);
      return fixed === cfg ? n : { ...n, data: { ...n.data, config: fixed } };
    }));
  }, [fixedKey, components, setNodes]);

  // Tell the page when the design's content changes. Edge styles change on
  // every simulated frame, so compare the serialized design, not references.
  const lastReportedRef = useRef<string | null>(null);
  const onDesignChangeRef = useRef(onDesignChange);
  onDesignChangeRef.current = onDesignChange;
  useEffect(() => {
    if (!onDesignChangeRef.current) return;
    const design = buildDesign();
    const key = JSON.stringify(design);
    if (lastReportedRef.current === null && !reportInitialDesign) {
      // The first value is what the page handed in; nothing changed yet.
      lastReportedRef.current = key;
      return;
    }
    if (key === lastReportedRef.current) return;
    lastReportedRef.current = key;
    onDesignChangeRef.current(design);
  }, [buildDesign, reportInitialDesign]);

  const exportDesign = useCallback(() => {
    setRunning(false);
    const design = buildDesign();
    const json = serializeDesign(design.nodes, design.edges, design.seed, design.profileType, design.chaos, design.provider, design.profileMultiplier, design.groups ?? []);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `distributed-system-${new Date().toISOString().slice(0, 10)}.din`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [buildDesign]);

  const importDesign = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (isFrozen()) return;
      const file = event.target.files?.[0];
      if (!file) return;
      setRunning(false);
      setImportError(null);
      const reader = new FileReader();
      reader.onload = (e) => {
        if (isFrozen()) return;
        try {
          const design = parseDesign(e.target?.result as string);
          takeSnapshot();
          applyDesign(design);
        } catch {
          setImportError(t('editor.errors.import_error', { defaultValue: 'Failed to import design file.' }));
        }
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      reader.onerror = () => setImportError(t('editor.errors.read_error', { defaultValue: 'Could not read file.' }));
      reader.readAsText(file);
    },
    [applyDesign, t, takeSnapshot, isFrozen],
  );

  const selectedConfig = components.find((n) => n.id === selectedId)?.data.config ?? null;
  const serviceTimeFixed = !!selectedConfig && !!fixedServiceTimeFor(selectedConfig, challenge?.fixedServiceTimes);
  const selectedLimited = selectedConfig ? limitedFields(selectedConfig.kind, challenge?.limits) : NO_LIMITED;
  const nodeOptions = components.map((n) => ({ id: n.id, label: n.data.config.label }));
  const kindOf = (id: string) => components.find((n) => n.id === id)?.data.config.kind;
  const edgeIsAsync = (e: Edge) => isAsyncEdge({ async: !!e.data?.async }, kindOf(e.source), kindOf(e.target));
  const selectedOut = selectedId ? edges.filter((e) => e.source === selectedId) : [];
  // Weights and call modes apply to the calls a node waits on, not to async ones.
  const syncTargets = nodeOptions.filter((n) => selectedOut.some((e) => e.target === n.id && !edgeIsAsync(e)));
  const selectedKind = selectedId ? kindOf(selectedId) : undefined;
  // Services publish fire-and-forget; databases show their CDC edges.
  const showsCalls = !!selectedKind && (canFanOut(selectedKind) || isCdcSource(selectedKind));
  const callTargets = !showsCalls ? [] : nodeOptions.flatMap((n) => {
    const e = selectedOut.find((edge) => edge.target === n.id);
    if (!e) return [];
    const fixed = isAsyncEdge({}, kindOf(e.source), kindOf(e.target));
    return [{ ...n, async: edgeIsAsync(e), fixed, replication: isReplicationEdge(kindOf(e.source), kindOf(e.target)) }];
  });
  const onToggleAsync = (target: string, async: boolean) => { if (selectedId) toggleAsync(selectedId, target, async); };
  // Calls to stores can carry their own share of writes.
  const writeTargets = components.flatMap((n) => {
    const e = selectedOut.find((edge) => edge.target === n.id);
    if (!e || edgeIsAsync(e) || !usesWriteFraction(n.data.config.kind)) return [];
    const writeFraction = typeof e.data?.writeFraction === 'number' ? e.data.writeFraction : undefined;
    return [{ id: n.id, label: n.data.config.label, writeFraction, storeDefault: n.data.config.writeFraction ?? 0.2 }];
  });
  const onEdgeWrites = (target: string, writeFraction: number | undefined) => { if (selectedId) setEdgeWrites(selectedId, target, writeFraction); };
  // Live cloud cost that reacts to capacity edits (service time, concurrency,
  // replicas) immediately — even when the sim is idle. Uses live metrics when a
  // run is in progress, otherwise estimates provisioned compute straight from
  // each node's config.
  const liveCostPerHour = useMemo(() => {
    return components.reduce((sum, n) => {
      const cfg = n.data.config;
      const m = metrics[n.id];
      const servers = configuredWorkers(cfg.autoScaleEnabled || cfg.kind === 'autoScaler' ? { ...cfg, replicas: m?.replicas ?? cfg.replicas } : cfg);
      // Requests rejected by a token quota are not billed.
      const arrival = Math.max(0, (m?.arrivalRate ?? 0) - (isTokenBilled(cfg.kind) ? m?.droppedRate ?? 0 : 0));
      return sum + estimateCostFromMetrics(cfg.kind, servers, arrival, cfg.replicaCount, provider, cfg.serviceTimeMs, cfg);
    }, 0);
  }, [components, metrics, provider]);

  const focusRing = 'focus:outline-hidden focus-visible:ring-2 focus-visible:ring-signal-cyan/70';
  const btn = `px-3 ${isTouch ? 'py-2.5 min-h-[44px]' : 'py-2'} font-sans text-sm rounded-md border transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${focusRing}`;
  const iconBtn = `${isTouch ? 'p-2.5 min-h-[44px] min-w-[44px]' : 'p-2'} rounded-md border transition-colors flex items-center justify-center shrink-0 ${focusRing}`;

  return (
    <MetricsContext.Provider value={{ metrics, edgeFlow, running, selectedId, highlighted: highlightNodeIds }}>
    <GroupActionsContext.Provider value={groupActions}>
      <div className="p-4 md:p-6 max-w-[1600px] mx-auto">
        {!hideHeader && (
          <>
            <div className="font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">{t('editor.engine_tagline', { defaultValue: 'Simulation engine v2' })}</div>
            <h1 className="text-2xl md:text-3xl font-sans font-bold mb-4 tracking-tight text-slate-900 dark:text-tactical-text">
              {t('editor.title', { defaultValue: 'Distributed Systems Simulator' })}
            </h1>
            <p className="mb-4 max-w-5xl font-sans text-xs leading-relaxed text-tactical-dim">{t('editor.model_note')}</p>
          </>
        )}

        {/* Toolbar */}
        <div className={`flex items-center gap-2 mb-3 ${isTouch ? 'overflow-x-auto pb-1' : 'flex-wrap'}`}>
          {toolbarExtra}
              <button
                onClick={() => setRunning((r) => !r)}
                className={`${btn} ${running ? 'border-signal-red text-signal-red hover:bg-signal-red/10' : 'border-signal-green text-signal-green hover:bg-signal-green/10'}`}
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {running ? t('editor.buttons.stop', { defaultValue: 'Pause' }) : t('editor.buttons.start', { defaultValue: 'Run' })}
              </button>
              <button onClick={step} className={`${btn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan`}>
                <SkipForward className="w-4 h-4" /> {t('editor.buttons.step', { defaultValue: 'Step' })}
              </button>
              <button onClick={reset} className={`${btn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan`}>
                <RotateCcw className="w-4 h-4" /> {t('editor.buttons.reset', { defaultValue: 'Reset' })}
              </button>

              {/* Live sim clock: lets users line chaos events (in seconds) up
                  with what they see, and makes the running state unmissable. */}
              <div
                title={t('editor.labels.sim_time', { defaultValue: 'Simulated time' })}
                className="flex items-center gap-1.5 px-2 font-mono text-xs text-tactical-dim shrink-0 tabular-nums"
              >
                <span
                  aria-hidden
                  className={`w-2 h-2 rounded-full ${running ? 'bg-signal-green animate-pulse motion-reduce:animate-none' : 'bg-tactical-line'}`}
                />
                t={Math.floor(simRef.current?.currentTime ?? 0)}s
              </div>

              <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />

          <button
            onClick={undo}
            disabled={!canUndo}
            title={t('editor.buttons.undo', { defaultValue: 'Undo' })}
            aria-label={t('editor.buttons.undo', { defaultValue: 'Undo' })}
            className={`${iconBtn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-tactical-border disabled:hover:text-tactical-dim`}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            title={t('editor.buttons.redo', { defaultValue: 'Redo' })}
            aria-label={t('editor.buttons.redo', { defaultValue: 'Redo' })}
            className={`${iconBtn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-tactical-border disabled:hover:text-tactical-dim`}
          >
            <Redo2 className="w-4 h-4" />
          </button>

          {/* Arrange: inline on desktop; folded into the Tools sheet on touch. */}
          {!isTouch && (
            <>
              <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />
              <button
                onClick={() => applyLayout('vertical')}
                disabled={frozen}
                title={t('editor.buttons.arrange_vertical', { defaultValue: 'Arrange vertically' })}
                aria-label={t('editor.buttons.arrange_vertical', { defaultValue: 'Arrange vertically' })}
                className={`${iconBtn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <ArrowDownUp className="w-4 h-4" />
              </button>
              <button
                onClick={() => applyLayout('horizontal')}
                disabled={frozen}
                title={t('editor.buttons.arrange_horizontal', { defaultValue: 'Arrange horizontally' })}
                aria-label={t('editor.buttons.arrange_horizontal', { defaultValue: 'Arrange horizontally' })}
                className={`${iconBtn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              {!readOnly && (
                <button
                  onClick={addGroupAtCenter}
                  disabled={frozen}
                  title={t('editor.buttons.add_group_hint')}
                  className={`${btn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <SquareDashed className="w-4 h-4" /> {t('editor.buttons.add_group')}
                </button>
              )}
            </>
          )}

          {/* Desktop advanced inline controls (speed / seed / export / import). */}
          {!isTouch && (
            <>
              <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />

              <label className="flex items-center gap-2 font-sans text-xs text-tactical-dim">
                {t('editor.labels.speed', { defaultValue: 'Speed' })}
                <input type="range" min={1} max={10} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="accent-signal-cyan" />
                <span className="font-mono text-tactical-text">{speed}x</span>
              </label>
              <label className="flex items-center gap-2 font-sans text-xs text-tactical-dim">
                {t('editor.labels.seed', { defaultValue: 'Seed' })}
                <input
                  type="number"
                  value={seed}
                  min={0}
                  step={1}
                  disabled={frozen || challengeMode}
                  onChange={(e) => changeSeed(e.target.value)}
                  className="w-20 bg-tactical-raised border border-tactical-border rounded-md px-2 py-1 font-mono text-xs text-tactical-text"
                />
              </label>

              <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />

              <button onClick={exportDesign} className={`${btn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan`}>
                <Download className="w-4 h-4" /> {t('editor.buttons.export', { defaultValue: 'Export' })}
              </button>
              {!readOnly && !challengeMode && (
                <button onClick={() => fileInputRef.current?.click()} className={`${btn} border-tactical-border text-tactical-dim hover:border-signal-cyan hover:text-signal-cyan`}>
                  <Upload className="w-4 h-4" /> {t('editor.buttons.import', { defaultValue: 'Import' })}
                </button>
              )}

            </>
          )}

          {/* Touch quick-access: open the components / scenario / tools sheets. */}
          {isTouch && (
            <>
              <div className="border-l border-tactical-line h-8 mx-1 shrink-0" />
              <button
                onClick={() => !frozen && setSheet('palette')}
                disabled={frozen}
                className={`${btn} border-signal-cyan text-signal-cyan hover:bg-signal-cyan/10 disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <Plus className="w-4 h-4" /> {t('editor.labels.components', { defaultValue: 'Components' })}
              </button>
              {!challengeMode && (
                <button onClick={() => setSheet('scenario')} className={`${btn} border-tactical-border text-tactical-dim`}>
                  <Boxes className="w-4 h-4" /> {t('editor.mobile.scenario', { defaultValue: 'Scenario' })}
                </button>
              )}
              <button onClick={() => setSheet('tools')} className={`${btn} border-tactical-border text-tactical-dim`}>
                <SlidersHorizontal className="w-4 h-4" /> {t('editor.mobile.tools', { defaultValue: 'Tools' })}
              </button>
            </>
          )}

          {/* Hidden file input shared by desktop toolbar and the Tools sheet. */}
          {!challengeMode && (
            <input type="file" ref={fileInputRef} accept=".din" className="hidden" disabled={frozen} onChange={importDesign} />
          )}
        </div>

        {importError && (
          <div role="alert" className="flex items-start justify-between gap-3 bg-signal-red/10 border border-signal-red rounded-lg p-3 text-signal-red font-sans text-sm mb-3">
            <span>{importError}</span>
            <button
              onClick={() => setImportError(null)}
              aria-label={t('editor.errors.dismiss', { defaultValue: 'Dismiss error' })}
              className={`shrink-0 hover:opacity-70 transition-opacity ${focusRing} rounded-sm`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Scenario controls (fixed by the challenge, so hidden there; on
            touch they live in the Scenario bottom sheet). */}
        {!challengeMode && !isTouch && (
          <fieldset disabled={frozen} className="tactical-panel p-3 mb-4 min-w-0">
            <ScenarioBar
              profileType={profileType}
              onProfileChange={setProfileType}
              onLoadPreset={loadPreset}
              nodeOptions={nodeOptions}
              chaos={chaos}
              onAddChaos={(ev) => setChaos((c) => [...c, ev])}
              onRemoveChaos={(id) => setChaos((c) => c.filter((e) => e.id !== id))}
              provider={provider}
              onProviderChange={setProvider}
              currentTime={simRef.current?.currentTime ?? 0}
            />
          </fieldset>
        )}

        {/* Canvas + inspector */}
        <div
          className="flex gap-0 tactical-panel"
          style={{ height: isTouch ? '60vh' : 560, minHeight: isTouch ? 380 : undefined }}
        >
          <div className={`flex-1 relative ${isTouch ? 'rf-touch' : ''}`} ref={canvasRef}>
            {isTouch && (
              <style>{`
                .rf-controls-touch .react-flow__controls-button{width:34px;height:34px;}
                .rf-touch .react-flow__handle{width:16px;height:16px;}
              `}</style>
            )}
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={(changes) => onNodesChange(frozen ? new NodeChangeset<RFNode>(changes.toArray().filter((change) => change.type === 'select' || change.type === 'dimensions')) : changes)}
              onEdgesChange={(changes) => onEdgesChange(frozen ? new EdgeChangeset<Edge>(changes.toArray().filter((change) => change.type === 'select')) : changes)}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              connectionMode={ConnectionMode.Loose}
              nodesDraggable={!frozen}
              nodesConnectable={!frozen}
              onNodesDelete={onNodesDelete}
              onEdgesDelete={onEdgesDelete}
              onNodeDragStart={onNodeDragStart}
              onSelectionDragStart={onNodeDragStart}
              onNodeDragStop={onNodeDragStop}
              onSelectionDragStop={onSelectionDragStop}
              elevateNodesOnSelect={false}
              onDragOver={onDragOver}
              onDrop={onDrop}
              onNodeClick={(_, node) => { setSelectedId(isGroupNode(node) ? null : node.id); setSelectedEdgeId(null); setShowBill(false); closeMenu(); }}
              onNodeContextMenu={onNodeContextMenu}
              onEdgeContextMenu={onEdgeContextMenu}
              onPaneContextMenu={onPaneContextMenu}
              onEdgeClick={(_, edge) => { closeMenu(); if (isTouch) { setSelectedId(null); setSelectedEdgeId(edge.id); } }}
              onPaneClick={() => { setSelectedId(null); setSelectedEdgeId(null); closeMenu(); }}
              onMoveStart={closeMenu}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              deleteKeyCode={frozen ? null : ['Backspace', 'Delete']}
              fitView
              fitViewOptions={{ padding: 0.4, maxZoom: 1 }}
              minZoom={0.2}
              maxZoom={1.5}
            >
              {/* Desktop drag-and-drop palette. On touch this is replaced by the
                  tap-to-add MobilePalette in a bottom sheet. Hidden in read-only
                  (share/embed) views where there is nothing to drag. */}
              {!isTouch && !readOnly && (
                <Panel position="top-left" className="bg-white/95 dark:bg-tactical-surface/95 border border-slate-200 dark:border-tactical-border rounded-lg p-3 backdrop-blur-xs max-h-[520px] overflow-y-auto">
                  <div className="font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-2">{t('editor.labels.components', { defaultValue: 'Components' })}</div>
                  <div role="tablist" aria-label={t('editor.labels.components', { defaultValue: 'Components' })} className="flex flex-wrap gap-1 mb-2 max-w-[17rem]">
                    {PALETTE_GROUPS.map((group) => {
                      const active = group.category === paletteCategory;
                      return (
                        <button
                          key={group.category}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setPaletteCategory(group.category)}
                          className={`px-2 py-0.5 rounded-full font-sans text-[10px] font-medium border transition-colors ${active ? 'border-signal-cyan text-signal-cyan bg-signal-cyan/10' : 'border-slate-200 dark:border-tactical-border text-slate-500 dark:text-tactical-dim hover:text-slate-700 dark:hover:text-tactical-text'}`}
                        >
                          {t(`editor.palette.${group.category}`)}
                        </button>
                      );
                    })}
                  </div>
                  <div role="tabpanel" className="grid grid-cols-2 gap-1.5">
                    {(PALETTE_GROUPS.find((group) => group.category === paletteCategory) ?? PALETTE_GROUPS[0]).items.map((item) => {
                      const entry = NODE_CATALOG[item.kind];
                      const Icon = iconFor(item);
                      const name = itemName(item);
                      return (
                        <div
                          key={paletteKey(item)}
                          draggable={!frozen}
                          onDragStart={(e) => { if (frozen) { e.preventDefault(); return; } onDragStart(e, item); }}
                          title={t(itemDescriptionKey(item))}
                          className={`px-2 py-1.5 rounded-md bg-slate-50 dark:bg-tactical-raised border-l-2 ${entry.accent} font-sans text-[11px] text-slate-700 dark:text-tactical-text flex items-center gap-1.5 ${frozen ? 'opacity-40 cursor-not-allowed' : 'cursor-move hover:bg-slate-100 dark:hover:bg-tactical-line'}`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          {t(name.key, { defaultValue: name.defaultValue })}
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              )}
              <Controls className={isTouch ? 'rf-controls-touch' : undefined} showInteractive={!isTouch && !frozen} />
              {!isTouch && <MiniMap nodeColor={(n) => (isGroupNode(n) ? 'rgba(100, 116, 139, 0.18)' : NODE_CATALOG[(n.type as NodeKind) ?? 'server']?.hex ?? '#64748b')} />}
              <Background variant={BackgroundVariant.Dots} gap={14} size={1} />
            </ReactFlow>

            {/* Teaching empty state: shows how to get the first node on canvas
                instead of leaving a blank dot grid. Non-interactive overlay. */}
            {components.length === 0 && (
              <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                <div className="max-w-xs text-center font-sans px-4">
                  <Boxes className="w-8 h-8 mx-auto mb-3 text-tactical-label" aria-hidden />
                  <div className="text-sm font-medium text-slate-700 dark:text-tactical-text mb-1">
                    {t('editor.canvas.empty_title', { defaultValue: 'Build your first system' })}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-tactical-dim">
                    {isTouch
                      ? t('editor.canvas.empty_hint_touch', { defaultValue: 'Tap Components to add a node, then drag between handles to connect them.' })
                      : t('editor.canvas.empty_hint', { defaultValue: 'Drag a component from the palette onto the canvas, then drag between handles to connect nodes.' })}
                  </p>
                </div>
              </div>
            )}

            {/* Touch: floating action bar replaces right-click context menus. */}
            {isTouch && selectedId && !frozen && (
              <SelectionActionBar
                mode="node"
                canDelete={!isNodeLocked(selectedId)}
                onEdit={() => { setShowBill(false); setSheet('inspector'); }}
                onDuplicate={() => duplicateNode(selectedId)}
                onDisconnect={() => disconnectNode(selectedId)}
                onKill={() => killNode(selectedId)}
                onDelete={() => { deleteNode(selectedId); setSelectedId(null); }}
                onClose={() => setSelectedId(null)}
              />
            )}
            {isTouch && selectedEdgeId && !frozen && (
              <SelectionActionBar
                mode="edge"
                onDelete={() => { deleteEdge(selectedEdgeId); setSelectedEdgeId(null); }}
                onClose={() => setSelectedEdgeId(null)}
              />
            )}

            {menu && !frozen && (
              <div
                className="absolute z-50 min-w-[180px] bg-white dark:bg-tactical-surface border border-slate-200 dark:border-tactical-border rounded-lg shadow-lg py-1"
                style={{
                  left: Math.max(0, Math.min(menu.x, (canvasRef.current?.clientWidth ?? 9999) - 190)),
                  // Keep the tallest menu variant (node: 5 items + divider) inside the canvas.
                  top: Math.max(0, Math.min(menu.y, (canvasRef.current?.clientHeight ?? 9999) - (menu.kind === 'node' ? 200 : 120))),
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {menu.kind === 'node' ? (
                  <>
                    <ContextItem icon={Settings2} label={t('editor.menu.edit')} onClick={() => { setSelectedId(menu.id); closeMenu(); }} />
                    <ContextItem icon={Copy} label={t('editor.menu.duplicate')} onClick={() => { duplicateNode(menu.id); closeMenu(); }} />
                    <ContextItem icon={Unplug} label={t('editor.menu.disconnect')} onClick={() => { disconnectNode(menu.id); closeMenu(); }} />
                    <ContextItem icon={Zap} label={t('editor.menu.kill')} tone="text-signal-amber" onClick={() => { killNode(menu.id); closeMenu(); }} />
                    {!isNodeLocked(menu.id) && (
                      <>
                        <div className="my-1 border-t border-slate-200 dark:border-tactical-border" />
                        <ContextItem icon={Trash} label={t('editor.menu.delete')} tone="text-signal-red" onClick={() => { deleteNode(menu.id); closeMenu(); }} />
                      </>
                    )}
                  </>
                ) : menu.kind === 'group' ? (
                  <>
                    <ContextItem icon={Pencil} label={t('editor.menu.rename_group')} onClick={() => { setRenamingGroupId(menu.id); closeMenu(); }} />
                    <ContextItem icon={Trash} label={t('editor.menu.delete_group')} tone="text-signal-red" onClick={() => { groupActions.onDelete(menu.id); closeMenu(); }} />
                  </>
                ) : menu.kind === 'edge' ? (
                  <ContextItem icon={Trash} label={t('editor.menu.delete_edge')} tone="text-signal-red" onClick={() => { deleteEdge(menu.id); closeMenu(); }} />
                ) : (
                  <>
                    <ContextItem icon={SquareDashed} label={t('editor.menu.add_group')} onClick={() => { addGroupAt(menu.flow); closeMenu(); }} />
                    <ContextItem icon={ArrowDownUp} label={t('editor.menu.arrange_vertical', { defaultValue: 'Arrange vertically' })} onClick={() => { applyLayout('vertical'); closeMenu(); }} />
                    <ContextItem icon={ArrowLeftRight} label={t('editor.menu.arrange_horizontal', { defaultValue: 'Arrange horizontally' })} onClick={() => { applyLayout('horizontal'); closeMenu(); }} />
                  </>
                )}
              </div>
            )}
          </div>

          {/* Desktop side panel. On touch this content moves into a bottom sheet. */}
          {!isTouch && (
            <div className="w-80 shrink-0 border-l border-slate-200 dark:border-tactical-border bg-white dark:bg-tactical-surface">
              {showBill ? (
                <CostPanel
                  nodes={components.map((n) => ({ id: n.id, config: n.data.config }))}
                  metrics={metrics}
                  provider={provider}
                  totalCost={totalCost}
                  onClose={() => setShowBill(false)}
                />
              ) : (
                <InspectorPanel
                  config={selectedConfig}
                  weightedTargets={syncTargets}
                  callTargets={callTargets}
                  onToggleAsync={onToggleAsync}
                  writeTargets={writeTargets}
                  onEdgeWrites={onEdgeWrites}
                  onChange={patchSelected}
                  onDelete={deleteSelected}
                  canDelete={!frozen && !selectedConfig?.locked}
                  readOnly={frozen || (challengeMode && selectedConfig?.kind === 'client')}
                  challengeMode={challengeMode}
                  policyEditable
                  serviceTimeFixed={serviceTimeFixed}
                  limitedFields={selectedLimited}
                />
              )}
            </div>
          )}
        </div>

        {/* Dashboard */}
        <div className="mt-4">
          <Dashboard
            history={history}
            totalCost={totalCost}
            costPerHour={liveCostPerHour}
            successCount={successCount}
            failedCount={failedCount}
            provider={provider}
            warnings={warnings}
            onCostClick={() => { setShowBill(true); if (isTouch) setSheet('inspector'); }}
          />
        </div>

        {/* ===================== Touch bottom sheets ===================== */}
        {isTouch && (
          <>
            <BottomSheet
              open={sheet === 'palette' && !frozen}
              onClose={() => setSheet(null)}
              title={t('editor.labels.components', { defaultValue: 'Components' })}
            >
              <MobilePalette onAdd={addNodeOfKind} />
            </BottomSheet>

            <BottomSheet
              open={sheet === 'inspector'}
              onClose={() => { setSheet(null); setShowBill(false); }}
              title={showBill ? t('editor.bill.title', { defaultValue: 'Cost breakdown' }) : t('editor.inspector.title', { defaultValue: 'Inspector' })}
            >
              {showBill ? (
                <CostPanel
                  nodes={components.map((n) => ({ id: n.id, config: n.data.config }))}
                  metrics={metrics}
                  provider={provider}
                  totalCost={totalCost}
                  onClose={() => { setShowBill(false); setSheet(null); }}
                />
              ) : (
                <InspectorPanel
                  config={selectedConfig}
                  weightedTargets={syncTargets}
                  callTargets={callTargets}
                  onToggleAsync={onToggleAsync}
                  writeTargets={writeTargets}
                  onEdgeWrites={onEdgeWrites}
                  onChange={patchSelected}
                  onDelete={() => { deleteSelected(); setSheet(null); }}
                  canDelete={!frozen && !selectedConfig?.locked}
                  readOnly={frozen || (challengeMode && selectedConfig?.kind === 'client')}
                  challengeMode={challengeMode}
                  policyEditable
                  serviceTimeFixed={serviceTimeFixed}
                  limitedFields={selectedLimited}
                />
              )}
            </BottomSheet>

            {!challengeMode && (
              <>
                <BottomSheet
                  open={sheet === 'scenario'}
                  onClose={() => setSheet(null)}
                  title={t('editor.mobile.scenario', { defaultValue: 'Scenario' })}
                >
                  <fieldset disabled={frozen} className="p-3 min-w-0">
                    <ScenarioBar
                      profileType={profileType}
                      onProfileChange={setProfileType}
                      onLoadPreset={loadPreset}
                      nodeOptions={nodeOptions}
                      chaos={chaos}
                      onAddChaos={(ev) => setChaos((c) => [...c, ev])}
                      onRemoveChaos={(id) => setChaos((c) => c.filter((e) => e.id !== id))}
                      provider={provider}
                      onProviderChange={setProvider}
                      currentTime={simRef.current?.currentTime ?? 0}
                    />
                  </fieldset>
                </BottomSheet>

                <BottomSheet
                  open={sheet === 'tools'}
                  onClose={() => setSheet(null)}
                  title={t('editor.mobile.tools', { defaultValue: 'Tools' })}
                  maxHeightVh={60}
                >
                  <div className="p-4 space-y-4">
                    <div>
                      <div className="font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-2">{t('editor.mobile.arrange', { defaultValue: 'Arrange' })}</div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => { if (!frozen) { applyLayout('vertical'); setSheet(null); } }}
                          disabled={frozen}
                          className={`${btn} flex-1 justify-center border-tactical-border text-tactical-dim disabled:opacity-40`}
                        >
                          <ArrowDownUp className="w-4 h-4" /> {t('editor.mobile.vertical', { defaultValue: 'Vertical' })}
                        </button>
                        <button
                          onClick={() => { if (!frozen) { applyLayout('horizontal'); setSheet(null); } }}
                          disabled={frozen}
                          className={`${btn} flex-1 justify-center border-tactical-border text-tactical-dim disabled:opacity-40`}
                        >
                          <ArrowLeftRight className="w-4 h-4" /> {t('editor.mobile.horizontal', { defaultValue: 'Horizontal' })}
                        </button>
                      </div>
                      <button
                        onClick={() => { if (!frozen) { addGroupAtCenter(); setSheet(null); } }}
                        disabled={frozen}
                        className={`${btn} w-full mt-2 justify-center border-tactical-border text-tactical-dim disabled:opacity-40`}
                      >
                        <SquareDashed className="w-4 h-4" /> {t('editor.mobile.add_group')}
                      </button>
                    </div>

                    <label className="block">
                      <div className="flex justify-between font-sans text-xs text-tactical-dim mb-1">
                        <span>{t('editor.labels.speed', { defaultValue: 'Speed' })}</span>
                        <span className="font-mono text-tactical-text">{speed}x</span>
                      </div>
                      <input type="range" min={1} max={10} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full accent-signal-cyan" />
                    </label>

                    <label className="block">
                      <div className="font-sans text-xs text-tactical-dim mb-1">{t('editor.labels.seed', { defaultValue: 'Seed' })}</div>
                      <input
                        type="number"
                        value={seed}
                        min={0}
                        step={1}
                        disabled={frozen}
                        onChange={(e) => changeSeed(e.target.value)}
                        className="w-full bg-tactical-raised border border-tactical-border rounded-md px-2 py-2 font-mono text-sm text-tactical-text"
                      />
                    </label>

                    <div className="flex gap-2">
                      <button onClick={() => { exportDesign(); setSheet(null); }} className={`${btn} flex-1 justify-center border-tactical-border text-tactical-dim`}>
                        <Download className="w-4 h-4" /> {t('editor.buttons.export', { defaultValue: 'Export' })}
                      </button>
                      <button disabled={frozen} onClick={() => fileInputRef.current?.click()} className={`${btn} flex-1 justify-center border-tactical-border text-tactical-dim`}>
                        <Upload className="w-4 h-4" /> {t('editor.buttons.import', { defaultValue: 'Import' })}
                      </button>
                    </div>
                  </div>
                </BottomSheet>
              </>
            )}
          </>
        )}
      </div>
    </GroupActionsContext.Provider>
    </MetricsContext.Provider>
  );
}

export default function SimulatorEditor(props: SimulatorEditorProps = {}) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  );
}
