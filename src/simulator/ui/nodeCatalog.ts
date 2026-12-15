// UI metadata for each node kind: icon, accent colour and handle layout. Keeps
// the presentational node component generic instead of duplicating one
// component per kind. Also defines the palette: kinds grouped by category,
// plus variants (a kind with preset overrides, label and icon, such as a
// "worker" server) that need no engine support of their own.

import {
  Users,
  Network,
  Shield,
  HardDrive,
  Server,
  Database as DatabaseIcon,
  Layers,
  Split,
  MessageSquare,
  Zap,
  TrendingUp,
  Globe,
  Cloud,
  Archive,
  Cog,
  Bell,
  CreditCard,
  Boxes,
  Search,
  Radio,
  Brain,
  Binary,
  DatabaseZap,
  ListFilter,
  type LucideIcon,
} from 'lucide-react';
import { isBroker, isCdcSource, type NodeConfig, type NodeKind } from '../engine/types';

export interface NodeCatalogEntry {
  kind: NodeKind;
  icon: LucideIcon;
  /** Tailwind border colour class for the node card + palette accent. */
  accent: string;
  /** Hex used for edges / charts when this node is the target. */
  hex: string;
  hasTarget: boolean;
  hasSource: boolean;
}

export const NODE_CATALOG: Record<NodeKind, NodeCatalogEntry> = {
  client: { kind: 'client', icon: Users, accent: 'border-blue-500', hex: '#3b82f6', hasTarget: false, hasSource: true },
  loadBalancer: { kind: 'loadBalancer', icon: Network, accent: 'border-green-500', hex: '#22c55e', hasTarget: true, hasSource: true },
  apiGateway: { kind: 'apiGateway', icon: Shield, accent: 'border-indigo-500', hex: '#6366f1', hasTarget: true, hasSource: true },
  cache: { kind: 'cache', icon: HardDrive, accent: 'border-pink-500', hex: '#ec4899', hasTarget: true, hasSource: true },
  server: { kind: 'server', icon: Server, accent: 'border-purple-500', hex: '#a855f7', hasTarget: true, hasSource: true },
  database: { kind: 'database', icon: DatabaseIcon, accent: 'border-yellow-500', hex: '#eab308', hasTarget: true, hasSource: false },
  replicatedDb: { kind: 'replicatedDb', icon: Layers, accent: 'border-amber-500', hex: '#f59e0b', hasTarget: true, hasSource: false },
  shardRouter: { kind: 'shardRouter', icon: Split, accent: 'border-teal-500', hex: '#14b8a6', hasTarget: true, hasSource: true },
  messageQueue: { kind: 'messageQueue', icon: MessageSquare, accent: 'border-orange-500', hex: '#f97316', hasTarget: true, hasSource: true },
  circuitBreaker: { kind: 'circuitBreaker', icon: Zap, accent: 'border-red-500', hex: '#ef4444', hasTarget: true, hasSource: true },
  autoScaler: { kind: 'autoScaler', icon: TrendingUp, accent: 'border-cyan-500', hex: '#06b6d4', hasTarget: true, hasSource: true },
  externalDependency: { kind: 'externalDependency', icon: Globe, accent: 'border-slate-400', hex: '#94a3b8', hasTarget: true, hasSource: false },
  cdn: { kind: 'cdn', icon: Cloud, accent: 'border-sky-500', hex: '#0ea5e9', hasTarget: true, hasSource: true },
  objectStorage: { kind: 'objectStorage', icon: Archive, accent: 'border-lime-500', hex: '#84cc16', hasTarget: true, hasSource: false },
  nosqlDb: { kind: 'nosqlDb', icon: Boxes, accent: 'border-emerald-500', hex: '#10b981', hasTarget: true, hasSource: false },
  searchIndex: { kind: 'searchIndex', icon: Search, accent: 'border-violet-500', hex: '#8b5cf6', hasTarget: true, hasSource: false },
  eventStream: { kind: 'eventStream', icon: Radio, accent: 'border-rose-500', hex: '#f43f5e', hasTarget: true, hasSource: true },
  llm: { kind: 'llm', icon: Brain, accent: 'border-fuchsia-500', hex: '#d946ef', hasTarget: true, hasSource: true },
  embeddingModel: { kind: 'embeddingModel', icon: Binary, accent: 'border-fuchsia-400', hex: '#e879f9', hasTarget: true, hasSource: false },
  vectorDb: { kind: 'vectorDb', icon: DatabaseZap, accent: 'border-fuchsia-600', hex: '#c026d3', hasTarget: true, hasSource: false },
};

/**
 * Whether the editor accepts an edge from one kind to another: a node that
 * emits traffic into one that accepts it, or a database's change data capture
 * into a broker (an async edge; the database itself still answers its callers).
 */
export function canConnect(source: NodeKind, target: NodeKind): boolean {
  // Change data capture to a broker, or replication to another database.
  if (isCdcSource(source) && (isBroker(target) || isCdcSource(target))) return true;
  return !!NODE_CATALOG[source]?.hasSource && !!NODE_CATALOG[target]?.hasTarget;
}

/** i18n key for a kind's display label, with a sensible English default. */
export function kindLabelKey(kind: NodeKind): string {
  return `editor.kinds.${kind}`;
}

export const KIND_DEFAULT_LABEL: Record<NodeKind, string> = {
  client: 'Client',
  loadBalancer: 'Load Balancer',
  apiGateway: 'API Gateway',
  cache: 'Cache',
  server: 'Server',
  database: 'Database',
  replicatedDb: 'Replicated DB',
  shardRouter: 'Shard Router',
  messageQueue: 'Message Queue',
  circuitBreaker: 'Circuit Breaker',
  autoScaler: 'Auto-Scaler',
  externalDependency: 'External Dependency',
  cdn: 'CDN',
  objectStorage: 'Object Storage',
  nosqlDb: 'NoSQL DB',
  searchIndex: 'Search Index',
  eventStream: 'Event Stream',
  llm: 'LLM',
  embeddingModel: 'Embedding Model',
  vectorDb: 'Vector DB',
};

// --- Variants ---------------------------------------------------------------

/**
 * A palette entry that creates an existing kind with preset values. Its name
 * and description live under `editor.variants.<id>` in the locales.
 */
export interface NodeVariant {
  id: string;
  kind: NodeKind;
  icon: LucideIcon;
  defaultLabel: string;
  overrides: Partial<NodeConfig>;
}

export const NODE_VARIANTS: Record<string, NodeVariant> = {
  worker: {
    id: 'worker',
    kind: 'server',
    icon: Cog,
    defaultLabel: 'Worker',
    // Background jobs are heavier per item than request handlers.
    overrides: { serviceTimeMs: 200, concurrency: 4, replicas: 2, timeoutMs: 10000 },
  },
  notifications: {
    id: 'notifications',
    kind: 'externalDependency',
    icon: Bell,
    defaultLabel: 'Notifications',
    overrides: { serviceTimeMs: 150, concurrency: 32, failureRate: 0.01, timeoutMs: 3000 },
  },
  reranker: {
    id: 'reranker',
    kind: 'server',
    icon: ListFilter,
    defaultLabel: 'Reranker',
    // Cross-encoder on a GPU: scores the retrieved chunks against the query.
    overrides: { serviceTimeMs: 120, concurrency: 8, replicas: 2, timeoutMs: 2000 },
  },
  paymentProvider: {
    id: 'paymentProvider',
    kind: 'externalDependency',
    icon: CreditCard,
    defaultLabel: 'Payment Provider',
    overrides: { serviceTimeMs: 300, concurrency: 16, failureRate: 0.02, timeoutMs: 5000 },
  },
};

export function getVariant(id: string | undefined): NodeVariant | undefined {
  return id && Object.hasOwn(NODE_VARIANTS, id) ? NODE_VARIANTS[id] : undefined;
}

/** Icon for a node: its variant's icon when it has one, else its kind's. */
export function iconFor(config: Pick<NodeConfig, 'kind' | 'variant'>): LucideIcon {
  return getVariant(config.variant)?.icon ?? NODE_CATALOG[config.kind]?.icon ?? Globe;
}

// --- Palette ----------------------------------------------------------------

export type PaletteCategory = 'traffic' | 'compute' | 'data' | 'messaging' | 'ai' | 'external';

export interface PaletteItem {
  kind: NodeKind;
  variant?: string;
}

export interface PaletteGroup {
  category: PaletteCategory;
  items: PaletteItem[];
}

/** Palette layout for the components drawer, grouped by category. */
export const PALETTE_GROUPS: PaletteGroup[] = [
  {
    category: 'traffic',
    items: [{ kind: 'client' }, { kind: 'cdn' }, { kind: 'loadBalancer' }, { kind: 'apiGateway' }],
  },
  {
    category: 'compute',
    items: [{ kind: 'server' }, { kind: 'server', variant: 'worker' }, { kind: 'autoScaler' }, { kind: 'circuitBreaker' }],
  },
  {
    category: 'data',
    items: [
      { kind: 'cache' },
      { kind: 'database' },
      { kind: 'replicatedDb' },
      { kind: 'nosqlDb' },
      { kind: 'shardRouter' },
      { kind: 'searchIndex' },
      { kind: 'objectStorage' },
    ],
  },
  {
    category: 'messaging',
    items: [{ kind: 'messageQueue' }, { kind: 'eventStream' }],
  },
  {
    category: 'ai',
    items: [{ kind: 'llm' }, { kind: 'embeddingModel' }, { kind: 'vectorDb' }, { kind: 'server', variant: 'reranker' }],
  },
  {
    category: 'external',
    items: [
      { kind: 'externalDependency' },
      { kind: 'externalDependency', variant: 'notifications' },
      { kind: 'externalDependency', variant: 'paymentProvider' },
    ],
  },
];

/** Stable string for a palette item, used as React key and drag payload. */
export function paletteKey(item: PaletteItem): string {
  return item.variant ? `${item.kind}:${item.variant}` : item.kind;
}

/** Parse a drag payload back into a palette item, rejecting anything unknown. */
export function parsePaletteKey(key: string): PaletteItem | null {
  const [kind, variant] = key.split(':');
  if (!Object.hasOwn(NODE_CATALOG, kind)) return null;
  if (variant === undefined) return { kind: kind as NodeKind };
  const v = getVariant(variant);
  return v && v.kind === kind ? { kind: v.kind, variant: v.id } : null;
}

/** i18n key + English fallback for a palette item's name. */
export function itemName(item: PaletteItem): { key: string; defaultValue: string } {
  const v = getVariant(item.variant);
  return v
    ? { key: `editor.variants.${v.id}.name`, defaultValue: v.defaultLabel }
    : { key: kindLabelKey(item.kind), defaultValue: KIND_DEFAULT_LABEL[item.kind] };
}

/** i18n key for a palette item's description. */
export function itemDescriptionKey(item: PaletteItem): string {
  const v = getVariant(item.variant);
  return v ? `editor.variants.${v.id}.description` : `editor.descriptions.${item.kind}`;
}
