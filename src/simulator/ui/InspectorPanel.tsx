// Right-hand inspector: edit the full configuration of the selected node.
// Renders common fields plus kind-specific controls.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Trash, Info } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { canFanOut, CallMode, isBroker, NodeConfig, NodeKind, nodeCapacity } from '../engine/types';
import { CRON_RATE_MAX, CRON_RATE_MIN, WEIGHT_MAX } from '../engine/constants';
import { isStoreKind, isStrongQuorum, quorum } from '../engine/distributedStore';
import type { LimitField } from '../engine/kindLimits';
import { estimateHnsw, llmLatencyMs, tokenCostPerRequest, tpmRequestLimit, vectorIndexMemoryGB, vectorShardsPerReplica } from '../engine/aiModels';
import { iconFor, itemDescriptionKey, itemName } from './nodeCatalog';

type TFunc = TFunction;

function HintIcon({ hint }: { hint?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  if (!hint) return null;

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        title={hint}
        aria-label={hint}
        aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className={`cursor-pointer transition-colors ${open ? 'text-signal-cyan' : 'text-tactical-label/60 hover:text-signal-cyan'}`}
      >
        <Info className="w-3 h-3" />
      </button>
      {open && (
        <div
          className="absolute z-50 left-4 top-0 w-56 normal-case tracking-normal bg-white dark:bg-tactical-surface border border-slate-200 dark:border-tactical-border rounded-lg shadow-lg p-2 font-sans text-[11px] leading-relaxed text-slate-700 dark:text-tactical-text"
          onClick={(e) => e.stopPropagation()}
        >
          {hint}
        </div>
      )}
    </span>
  );
}

interface Props {
  config: NodeConfig | null;
  onChange: (patch: Partial<NodeConfig>) => void;
  onDelete: () => void;
  /** When false (the locked client of a challenge) the delete button is hidden. */
  canDelete?: boolean;
  /** When true the config is shown but not editable (admin-controlled node). */
  readOnly?: boolean;
  /**
   * In a challenge, reliability and latency-shape are fixed by the scenario and
   * cannot be tuned by the user — these sections render locked.
   */
  challengeMode?: boolean;
  /**
   * With challengeMode: keep timeout and retry policy editable. They are design
   * decisions; failure rate and latency shape model reality and stay locked.
   */
  policyEditable?: boolean;
  /**
   * With challengeMode: this component's time per request (and per write) is
   * how long the outside world takes, fixed by the challenge.
   */
  serviceTimeFixed?: boolean;
  /**
   * With challengeMode: fields an outside-world limit of the challenge fixes on
   * this kind (a quota, a hot shard, the time of the code handed over). They
   * render locked, with a note, instead of snapping back after an edit.
   */
  limitedFields?: readonly LimitField[];
  /** Connected load-balancer targets whose relative weights can be tuned. */
  weightedTargets?: { id: string; label: string }[];
  /**
   * Every downstream of this node and whether the call is fire-and-forget.
   * `fixed` marks a database's CDC edge, which is always async.
   */
  callTargets?: { id: string; label: string; async: boolean; fixed?: boolean; replication?: boolean }[];
  /** Turn a downstream call into a fire-and-forget one, or back. */
  onToggleAsync?: (targetId: string, async: boolean) => void;
  /**
   * Stores this node calls, with the share of writes the call sends
   * (`writeFraction` on the edge) and the store's own mix as the default.
   */
  writeTargets?: { id: string; label: string; writeFraction?: number; storeDefault: number }[];
  /** Set (or clear, with undefined) the share of writes of a call to a store. */
  onEdgeWrites?: (targetId: string, writeFraction: number | undefined) => void;
}

/** Exact numeric entry, for values a slider cannot pick (0.07 req/s, 1:300 weights). */
function NumField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block mb-3">
      <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">
        {label}<HintIcon hint={hint} />
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
          }}
          className="w-28 bg-tactical-raised border border-tactical-border rounded-md px-2 py-1 font-mono text-xs text-tactical-text"
        />
        {unit && <span className="font-sans text-[11px] text-tactical-dim">{unit}</span>}
      </div>
    </label>
  );
}

function Num({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block mb-3">
      <div className="flex justify-between font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">
        <span className="flex items-center gap-1">{label}<HintIcon hint={hint} /></span>
        <span className="text-tactical-text">
          {value}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-signal-cyan"
      />
    </label>
  );
}

function Toggle({
  label,
  value,
  hint,
  onChange,
}: {
  label: string;
  value: boolean;
  hint?: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between mb-3 cursor-pointer">
      <span className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label">{label}<HintIcon hint={hint} /></span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={`relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition-colors ${value ? 'bg-signal-cyan' : 'bg-tactical-line'}`}
      >
        <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${value ? 'translate-x-4' : 'translate-x-0.5'}`} />
      </button>
    </label>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  hint?: string;
  onChange: (v: T) => void;
}) {
  return (
    <label className="block mb-3">
      <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">{label}<HintIcon hint={hint} /></div>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full bg-tactical-raised border border-tactical-border rounded-md px-2 py-1 font-sans text-sm text-tactical-text"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function InspectorPanel({ config, onChange, onDelete, canDelete = true, readOnly = false, challengeMode = false, policyEditable = false, serviceTimeFixed = false, limitedFields = [], weightedTargets = [], callTargets = [], onToggleAsync, writeTargets = [], onEdgeWrites }: Props) {
  const { t } = useTranslation();
  // Swallow edits when the node is admin-controlled (e.g. the Users traffic
  // source); the panel still shows the values for context.
  const handleChange = readOnly ? () => {} : onChange;
  // Reliability + latency-shape are never user-editable in a challenge.
  const tuningLocked = readOnly || challengeMode;
  const tuningChange = tuningLocked ? () => {} : onChange;
  const policyLocked = readOnly || (challengeMode && !policyEditable);
  const policyChange = policyLocked ? () => {} : onChange;
  if (!config) {
    return (
      <div className="p-4 font-sans text-xs text-tactical-label">
        <div className="font-sans text-[11px] font-medium text-slate-600 dark:text-signal-amber mb-2">{t('editor.inspector.title', { defaultValue: 'Inspector' })}</div>
        {t('editor.inspector.empty', { defaultValue: 'Select a node to edit its configuration.' })}
      </div>
    );
  }

  const Icon = iconFor(config);
  const name = itemName(config);
  const capacity = nodeCapacity(config);

  return (
    <div className="p-4 overflow-y-auto h-full">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 font-sans text-sm font-bold text-tactical-text">
          <Icon className="w-4 h-4" />
          {t(name.key, { defaultValue: name.defaultValue })}
        </div>
        {canDelete && (
          <button
            onClick={onDelete}
            disabled={readOnly}
            className="text-tactical-label hover:text-signal-red transition-colors"
            aria-label={t('editor.inspector.delete_node')}
          >
            <Trash className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="mb-4 border-l-2 border-signal-cyan/60 bg-signal-cyan/5 rounded-r-md px-3 py-2">
        <div className="font-sans text-[11px] font-medium text-signal-cyan mb-1">{t('editor.how_to_use')}</div>
        <p className="font-sans text-[11px] leading-relaxed text-tactical-dim">
          {t(itemDescriptionKey(config))}
        </p>
      </div>

      {readOnly && (
        <div className="mb-4 border-l-2 border-signal-amber/60 bg-signal-amber/5 rounded-r-md px-3 py-2">
          <p className="font-sans text-[11px] leading-relaxed text-signal-amber">
            {t('editor.inspector.admin_controlled', { defaultValue: 'This component is read-only.' })}
          </p>
        </div>
      )}

      <fieldset disabled={readOnly} className={`min-w-0 ${readOnly ? 'opacity-60' : ''}`}>
        <label className="block mb-3">
          <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">{t('editor.inspector.label')}<HintIcon hint={t('editor.hints.label')} /></div>
          <input
            aria-label={t('editor.inspector.label')}
            value={config.label}
            readOnly={readOnly}
            onChange={(e) => handleChange({ label: e.target.value })}
            className="w-full bg-tactical-raised border border-tactical-border rounded-md px-2 py-1 font-sans text-sm text-tactical-text"
          />
        </label>

        {config.kind === 'client' && (
          <Num label={t('editor.inspector.base_rate')} hint={t('editor.hints.base_rate')} value={config.baseRate ?? 50} min={0} max={5000} step={10} unit="req/s" onChange={(v) => handleChange({ baseRate: v })} />
        )}

        {config.kind !== 'client' && (
          <>
            {/* LLM and vector DB latency is derived from their own parameters. */}
            {config.kind !== 'llm' && config.kind !== 'vectorDb' && (
              <Fixed
                fixed={(serviceTimeFixed || limitedFields.includes('serviceTimeMs')) && !readOnly}
                note={t(limitedFields.includes('serviceTimeMs') ? 'editor.inspector.limit_fixed' : 'editor.inspector.service_time_fixed')}
              >
                <Num label={t(serviceTimeLabel(config))} hint={t(serviceTimeHint(config))} value={config.serviceTimeMs} min={1} max={500} unit="ms" onChange={(v) => handleChange({ serviceTimeMs: v })} />
              </Fixed>
            )}
            <Num label={t('editor.inspector.concurrency')} hint={t('editor.hints.concurrency')} value={config.concurrency} min={1} max={128} unit="srv" onChange={(v) => handleChange({ concurrency: v })} />
            {config.kind !== 'autoScaler' && config.kind !== 'replicatedDb' && config.kind !== 'llm' && config.kind !== 'embeddingModel' && !config.autoScaleEnabled && (
              <Num
                label={t(isStoreKind(config.kind) ? 'editor.inspector.cluster_nodes' : 'editor.inspector.replicas')}
                hint={t(isStoreKind(config.kind) ? 'editor.hints.cluster_nodes' : 'editor.hints.replicas')}
                value={config.replicas}
                min={1}
                max={50}
                onChange={(v) => handleChange(isStoreKind(config.kind) ? clusterNodesPatch(config, v) : { replicas: v })}
              />
            )}
            <div className="font-sans text-[10px] text-slate-500 dark:text-tactical-label mb-3">
              {t('editor.inspector.capacity_approx', { value: isFinite(capacity) ? `${Math.round(capacity)} req/s` : '∞' })}
            </div>
            {!isBroker(config.kind) && (
              <>
                <Toggle
                  label={t('editor.inspector.bounded_queue')}
                  hint={t('editor.hints.bounded_queue')}
                  value={Number.isFinite(config.queueCapacity)}
                  onChange={(enabled) => handleChange({ queueCapacity: enabled ? 1000 : Infinity })}
                />
                {Number.isFinite(config.queueCapacity) && (
                  <Num label={t('editor.inspector.waiting_capacity')} hint={t('editor.hints.waiting_capacity')} value={config.queueCapacity} min={0} max={100000} unit="reqs" onChange={(v) => handleChange({ queueCapacity: v })} />
                )}
              </>
            )}
          </>
        )}

        {/* Scheduled (cron) source: lets a service self-trigger with no input. */}
        {config.kind === 'server' && (
          <div className="mb-2 border-l-2 border-signal-cyan/40 pl-2">
            <Toggle
              label={t('editor.inspector.cron')}
              hint={t('editor.hints.cron')}
              value={config.cronEnabled ?? false}
              onChange={(v) => handleChange({ cronEnabled: v })}
            />
            {config.cronEnabled && (
              <NumField label={t('editor.inspector.cron_rate')} hint={t('editor.hints.cron_rate')} value={config.cronRate ?? 10} min={CRON_RATE_MIN} max={CRON_RATE_MAX} step={CRON_RATE_MIN} unit="req/s" onChange={(v) => handleChange({ cronRate: v })} />
            )}
          </div>
        )}

        {/* Built-in autoscaling: the service scales its own replicas at runtime. */}
        {config.kind === 'server' && (
          <div className="mb-2 border-l-2 border-signal-cyan/40 pl-2">
            <Toggle
              label={t('editor.inspector.auto_scalable')}
              hint={t('editor.hints.auto_scalable')}
              value={config.autoScaleEnabled ?? false}
              onChange={(v) => handleChange({ autoScaleEnabled: v })}
            />
            {config.autoScaleEnabled && (
              <>
                <Num label={t('editor.inspector.target_utilization')} hint={t('editor.hints.target_utilization')} value={Math.round((config.targetUtilization ?? 0.7) * 100)} min={10} max={95} unit="%" onChange={(v) => handleChange({ targetUtilization: v / 100 })} />
                <Num label={t('editor.inspector.min_replicas')} hint={t('editor.hints.min_replicas')} value={config.minReplicas ?? 1} min={1} max={100} onChange={(v) => handleChange(minReplicaPatch(config, v))} />
                <Num label={t('editor.inspector.max_replicas')} hint={t('editor.hints.max_replicas')} value={config.maxReplicas ?? 20} min={1} max={100} onChange={(v) => handleChange(maxReplicaPatch(config, v))} />
              </>
            )}
          </div>
        )}

        {/* Kind-specific controls */}
        {renderKindControls(config, handleChange, t, weightedTargets, serviceTimeFixed && !readOnly, readOnly ? [] : limitedFields)}

        {/* Orchestrating services choose how several downstreams are used. */}
        {canFanOut(config.kind) && weightedTargets.length > 1 && (
          <Select<CallMode>
            label={t('editor.inspector.call_mode')}
            hint={t('editor.hints.call_mode')}
            value={config.callMode ?? 'split'}
            options={[
              { value: 'split', label: t('editor.inspector.call.split') },
              { value: 'sequential', label: t('editor.inspector.call.sequential') },
              { value: 'parallel', label: t('editor.inspector.call.parallel') },
            ]}
            onChange={(v) => handleChange({ callMode: v })}
          />
        )}

        {/* Weighted split: any node that sends each request to one of several
            downstreams (the load balancer and shard router route on their own). */}
        {splitsTraffic(config) && weightedTargets.length > 1 && (
          <div className="mb-3 border-l-2 border-signal-cyan/40 pl-2">
            <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">
              {t('editor.inspector.split_title')}<HintIcon hint={t('editor.hints.split_weights')} />
            </div>
            {weightedTargets.map((target) => (
              <NumField key={target.id} label={t('editor.inspector.target_weight', { name: target.label })} value={config.weights?.[target.id] ?? 1} min={0} max={WEIGHT_MAX} onChange={(v) => handleChange({ weights: { ...config.weights, [target.id]: v } })} />
            ))}
          </div>
        )}

        {/* Fire-and-forget calls: out of this node's latency and success rate. */}
        {callTargets.length > 0 && (
          <div className="mb-3 border-l-2 border-signal-cyan/40 pl-2">
            <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">
              {t('editor.inspector.async_title')}<HintIcon hint={t('editor.hints.async_calls')} />
            </div>
            {callTargets.map((target) => target.fixed ? (
              <p key={target.id} className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-2">{t(target.replication ? 'editor.inspector.replication_target' : 'editor.inspector.cdc_target', { name: target.label })}</p>
            ) : (
              <Toggle
                key={target.id}
                label={t('editor.inspector.async_target', { name: target.label })}
                value={target.async}
                onChange={(v) => { if (!readOnly) onToggleAsync?.(target.id, v); }}
              />
            ))}
          </div>
        )}

        {/* Each caller can send its own mix of reads and writes to a store. */}
        {writeTargets.length > 0 && (
          <div className="mb-3 border-l-2 border-signal-amber/40 pl-2">
            <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-500 dark:text-tactical-label mb-1">
              {t('editor.inspector.edge_writes_title')}<HintIcon hint={t('editor.hints.edge_writes')} />
            </div>
            {writeTargets.map((target) => (
              <NumField
                key={target.id}
                label={t('editor.inspector.edge_writes', { name: target.label })}
                value={Math.round((target.writeFraction ?? target.storeDefault) * 10000) / 100}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => { if (!readOnly) onEdgeWrites?.(target.id, v / 100); }}
              />
            ))}
          </div>
        )}

        {/* Aggregators forward a batch instead of every request. */}
        {(config.kind === 'server' || config.kind === 'autoScaler') && weightedTargets.length > 0 && (
          <NumField
            label={t('editor.inspector.forward_ratio')}
            hint={t('editor.hints.forward_ratio')}
            value={Math.round((config.forwardRatio ?? 1) * 10000) / 100}
            min={0}
            max={100}
            step={0.01}
            unit="%"
            onChange={(v) => handleChange({ forwardRatio: v >= 100 ? undefined : v / 100 })}
          />
        )}

        {/* Reliability + latency-shape: fixed by the challenge, never user-tunable */}
        <fieldset disabled={tuningLocked} className={`min-w-0 ${challengeMode && !readOnly ? 'opacity-60' : ''}`}>
          {/* Reliability */}
          <div className="flex items-center gap-1 font-sans text-[11px] font-medium text-slate-600 dark:text-signal-amber mt-2 mb-2">
            {t('editor.inspector.reliability')}
            {tuningLocked && <span className="font-normal text-tactical-label normal-case">· {t('editor.inspector.match_fixed', { defaultValue: 'fixed by the challenge' })}</span>}
          </div>
          <Num label={t('editor.inspector.failure_rate')} hint={t('editor.hints.failure_rate')} value={Math.round(config.failureRate * 100)} min={0} max={100} unit="%" onChange={(v) => tuningChange({ failureRate: v / 100 })} />
        </fieldset>
        <fieldset disabled={policyLocked} className={`min-w-0 ${challengeMode && policyLocked && !readOnly ? 'opacity-60' : ''}`}>
          {config.kind !== 'client' && <Num label={t('editor.inspector.timeout')} hint={t('editor.hints.timeout')} value={config.timeoutMs} min={50} max={LONG_TIMEOUT_KINDS.has(config.kind) ? 120000 : 10000} step={50} unit="ms" onChange={(v) => policyChange({ timeoutMs: v })} />}
          <Num label={t('editor.inspector.max_retries')} hint={t('editor.hints.max_retries')} value={config.retry?.maxRetries ?? 0} min={0} max={6} onChange={(v) => policyChange({ retry: { maxRetries: v, backoffBaseMs: config.retry?.backoffBaseMs ?? 50, jitter: config.retry?.jitter ?? true } })} />
          {(config.retry?.maxRetries ?? 0) > 0 && (
            <>
              <Num label={t('editor.inspector.retry_backoff')} hint={t('editor.hints.retry_backoff')} value={config.retry?.backoffBaseMs ?? 50} min={0} max={5000} step={10} unit="ms" onChange={(v) => policyChange({ retry: { maxRetries: config.retry?.maxRetries ?? 0, backoffBaseMs: v, jitter: config.retry?.jitter ?? true } })} />
              <Toggle label={t('editor.inspector.retry_jitter')} hint={t('editor.hints.retry_jitter')} value={config.retry?.jitter ?? true} onChange={(v) => policyChange({ retry: { maxRetries: config.retry?.maxRetries ?? 0, backoffBaseMs: config.retry?.backoffBaseMs ?? 50, jitter: v } })} />
            </>
          )}

        </fieldset>
        <fieldset disabled={tuningLocked} className={`min-w-0 ${challengeMode && !readOnly ? 'opacity-60' : ''}`}>
          {/* Latency shape */}
          {config.kind !== 'client' && (
            <>
              <div className="font-sans text-[11px] font-medium text-slate-600 dark:text-signal-amber mt-2 mb-2">{t('editor.inspector.latency_shape')}</div>
              <Select
                label={t('editor.inspector.distribution')}
                hint={t('editor.hints.distribution')}
                value={config.latencyDistribution}
                options={[
                  { value: 'lognormal', label: t('editor.inspector.dist.lognormal') },
                  { value: 'exponential', label: t('editor.inspector.dist.exponential') },
                  { value: 'deterministic', label: t('editor.inspector.dist.deterministic') },
                ]}
                onChange={(v) => tuningChange({ latencyDistribution: v })}
              />
              {config.latencyDistribution === 'lognormal' && (
                <Num label={t('editor.inspector.variability')} hint={t('editor.hints.variability')} value={config.latencyCv} min={0.1} max={2} step={0.1} onChange={(v) => tuningChange({ latencyCv: v })} />
              )}
            </>
          )}
        </fieldset>
      </fieldset>
    </div>
  );
}

/** Kinds whose calls can legitimately take minutes (LLM generations, agent runs, jobs). */
const LONG_TIMEOUT_KINDS = new Set<NodeConfig['kind']>(['llm', 'server', 'externalDependency']);

const VECTOR_COUNTS = [10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000];
const DIMENSIONS = [384, 768, 1024, 1536, 3072];

function compactCount(n: number): string {
  if (n >= 1_000_000_000) return `${n / 1_000_000_000}B`;
  if (n >= 1_000_000) return `${n / 1_000_000}M`;
  return `${n / 1_000}K`;
}

function serviceTimeLabel(config: NodeConfig): string {
  if (config.kind === 'nosqlDb') return 'editor.inspector.read_time';
  if (config.kind === 'searchIndex') return 'editor.inspector.query_time_per_shard';
  return 'editor.inspector.service_time';
}

function serviceTimeHint(config: NodeConfig): string {
  if (config.kind === 'nosqlDb') return 'editor.hints.read_time';
  if (config.kind === 'searchIndex') return 'editor.hints.query_time_per_shard';
  return 'editor.hints.service_time';
}

/** Shrinking the cluster also shrinks a replication factor it can no longer hold. */
function clusterNodesPatch(config: NodeConfig, nodes: number): Partial<NodeConfig> {
  if (config.kind !== 'nosqlDb') return { replicas: nodes };
  const n = Math.min(config.replicationFactor ?? 3, nodes);
  return { replicas: nodes, ...quorumPatch(config, { replicationFactor: n }) };
}

/** Keep W and R within the replication factor N. */
function quorumPatch(config: NodeConfig, patch: Partial<NodeConfig>): Partial<NodeConfig> {
  const n = patch.replicationFactor ?? config.replicationFactor ?? 3;
  return {
    ...patch,
    replicationFactor: n,
    writeQuorum: Math.min(patch.writeQuorum ?? config.writeQuorum ?? 2, n),
    readQuorum: Math.min(patch.readQuorum ?? config.readQuorum ?? 2, n),
  };
}

/** Nodes whose downstream routing is a (weightable) split of their traffic. */
function splitsTraffic(config: NodeConfig): boolean {
  if (config.kind === 'loadBalancer' || config.kind === 'shardRouter') return false;
  return !canFanOut(config.kind) || (config.callMode ?? 'split') === 'split';
}

function minReplicaPatch(config: NodeConfig, value: number): Partial<NodeConfig> {
  const maxReplicas = Math.max(value, config.maxReplicas ?? 20);
  return { minReplicas: value, maxReplicas, replicas: Math.min(maxReplicas, Math.max(value, config.replicas)) };
}

function maxReplicaPatch(config: NodeConfig, value: number): Partial<NodeConfig> {
  const minReplicas = Math.min(value, config.minReplicas ?? 1);
  return { maxReplicas: value, minReplicas, replicas: Math.max(minReplicas, Math.min(value, config.replicas)) };
}

/** A time the challenge fixes: shown, locked, and said to be the world's. */
/** A control the challenge fixes: shown, locked, with why. */
function Fixed({ fixed, note, children }: { fixed: boolean; note: string; children: ReactNode }) {
  if (!fixed) return <>{children}</>;
  return (
    <fieldset disabled className="min-w-0 opacity-60">
      {children}
      <p className="-mt-2 mb-3 font-sans text-[10px] text-tactical-label">{note}</p>
    </fieldset>
  );
}

function renderKindControls(config: NodeConfig, onChange: (patch: Partial<NodeConfig>) => void, t: TFunc, weightedTargets: { id: string; label: string }[], timeFixed = false, limited: readonly LimitField[] = []) {
  const timeNote = t('editor.inspector.service_time_fixed');
  const limitNote = t('editor.inspector.limit_fixed');
  switch (config.kind) {
    case 'loadBalancer':
      return (
        <>
          <Select
            label={t('editor.inspector.strategy')}
            hint={t('editor.hints.strategy')}
            value={config.strategy ?? 'roundRobin'}
            options={[
              { value: 'roundRobin', label: t('editor.inspector.strat.roundRobin') },
              { value: 'leastConnections', label: t('editor.inspector.strat.leastConnections') },
              { value: 'weighted', label: t('editor.inspector.strat.weighted') },
              { value: 'hashing', label: t('editor.inspector.strat.hashing') },
            ]}
            onChange={(v) => onChange({ strategy: v })}
          />
          {config.strategy === 'leastConnections' && (
            <Num label={t('editor.inspector.detection_delay')} hint={t('editor.hints.detection_delay')} value={config.detectionDelaySec ?? 0} min={0} max={60} unit="s" onChange={(v) => onChange({ detectionDelaySec: v > 0 ? v : undefined })} />
          )}
          {config.strategy === 'hashing' && <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">{t('editor.inspector.hashing_model_note')}</p>}
          {config.strategy === 'weighted' && (
            <div className="mb-3">
              <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-2">{t('editor.inspector.weights_note')}</p>
              {weightedTargets.length === 0 && <p className="font-sans text-[11px] text-tactical-dim">{t('editor.inspector.weights_empty')}</p>}
              {weightedTargets.map((target) => (
                <NumField key={target.id} label={t('editor.inspector.target_weight', { name: target.label })} value={config.weights?.[target.id] ?? 1} min={0} max={WEIGHT_MAX} onChange={(v) => onChange({ weights: { ...config.weights, [target.id]: v } })} />
              ))}
            </div>
          )}
        </>
      );
    case 'apiGateway':
      return (
        <Fixed fixed={limited.includes('rateLimit')} note={limitNote}>
          <Num label={t('editor.inspector.rate_limit')} hint={t('editor.hints.rate_limit')} value={config.rateLimit ?? 1000} min={10} max={10000} step={10} unit="req/s" onChange={(v) => onChange({ rateLimit: v })} />
        </Fixed>
      );
    case 'externalDependency':
      return (
        <Fixed fixed={limited.includes('rateLimit')} note={limitNote}>
          <NumField
            label={t('editor.inspector.provider_rate_limit')}
            hint={t('editor.hints.provider_rate_limit')}
            value={config.rateLimit ?? 0}
            min={0}
            max={10000}
            step={0.01}
            unit="req/s"
            onChange={(v) => onChange({ rateLimit: v > 0 ? v : undefined })}
          />
        </Fixed>
      );
    case 'cache':
    case 'cdn':
      return (
        <>
          <Num label={t('editor.inspector.hit_rate')} hint={t('editor.hints.hit_rate')} value={Math.round((config.hitRate ?? 0.8) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ hitRate: v / 100 })} />
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">{t('editor.inspector.cache_model_note')}</p>
        </>
      );
    case 'messageQueue':
      return (
        <>
          <Num label={t('editor.inspector.queue_capacity')} hint={t('editor.hints.queue_capacity')} value={config.maxQueue ?? 1000} min={10} max={100000} step={10} unit="msgs" onChange={(v) => onChange({ maxQueue: v })} />
          <Num label={t('editor.inspector.drain_rate')} hint={t('editor.hints.drain_rate')} value={config.dequeueRate ?? 100} min={1} max={5000} step={10} unit="msgs/s" onChange={(v) => onChange({ dequeueRate: v })} />
        </>
      );
    case 'replicatedDb':
      return (
        <>
          <Num label={t('editor.inspector.replicas')} hint={t('editor.hints.replicas')} value={config.replicaCount ?? 3} min={1} max={15} onChange={(v) => onChange({ replicaCount: v })} />
          <Num label={t('editor.inspector.write_fraction')} hint={t('editor.hints.write_fraction')} value={Math.round((config.writeFraction ?? 0.2) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ writeFraction: v / 100 })} />
          <Num label={t('editor.inspector.replication_lag')} hint={t('editor.hints.replication_lag')} value={config.replicationLagMs ?? 50} min={0} max={1000} step={5} unit="ms" onChange={(v) => onChange({ replicationLagMs: v })} />
          <Select
            label={t('editor.inspector.consistency')}
            hint={t('editor.hints.consistency')}
            value={config.consistency ?? 'quorum'}
            options={[
              { value: 'strong', label: t('editor.inspector.cons.strong') },
              { value: 'quorum', label: t('editor.inspector.cons.quorum') },
              { value: 'eventual', label: t('editor.inspector.cons.eventual') },
            ]}
            onChange={(v) => onChange({ consistency: v })}
          />
        </>
      );
    case 'llm': {
      const latency = llmLatencyMs(config);
      const limit = tpmRequestLimit(config);
      const tools = config.toolCallProbability ?? 0;
      return (
        <>
          <Num label={t('editor.inspector.input_tokens')} hint={t('editor.hints.input_tokens')} value={config.inputTokens ?? 2000} min={0} max={200000} step={100} unit="tok" onChange={(v) => onChange({ inputTokens: v })} />
          <Num label={t('editor.inspector.output_tokens')} hint={t('editor.hints.output_tokens')} value={config.outputTokens ?? 300} min={1} max={8000} step={10} unit="tok" onChange={(v) => onChange({ outputTokens: v })} />
          <Num label={t('editor.inspector.ttft')} hint={t('editor.hints.ttft')} value={config.ttftMs ?? 400} min={50} max={5000} step={50} unit="ms" onChange={(v) => onChange({ ttftMs: v })} />
          <Num label={t('editor.inspector.tokens_per_sec')} hint={t('editor.hints.tokens_per_sec')} value={config.tokensPerSec ?? 80} min={5} max={500} step={5} unit="tok/s" onChange={(v) => onChange({ tokensPerSec: v })} />
          <Num label={t('editor.inspector.tpm_limit')} hint={t('editor.hints.tpm_limit')} value={config.tpmLimit ?? 0} min={0} max={10_000_000} step={10_000} unit="TPM" onChange={(v) => onChange({ tpmLimit: v })} />
          <Num label={t('editor.inspector.input_price')} hint={t('editor.hints.input_price')} value={config.inputPricePerM ?? 0} min={0} max={75} step={0.05} unit="$/M" onChange={(v) => onChange({ inputPricePerM: v })} />
          <Num label={t('editor.inspector.output_price')} hint={t('editor.hints.output_price')} value={config.outputPricePerM ?? 0} min={0} max={150} step={0.1} unit="$/M" onChange={(v) => onChange({ outputPricePerM: v })} />
          <Num label={t('editor.inspector.tool_call_probability')} hint={t('editor.hints.tool_call_probability')} value={Math.round(tools * 100)} min={0} max={95} unit="%" onChange={(v) => onChange({ toolCallProbability: v / 100 })} />
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">
            {t('editor.inspector.llm_summary', {
              latency: (latency / 1000).toFixed(1),
              limit: Number.isFinite(limit) ? limit.toFixed(1) : '∞',
              cost: (tokenCostPerRequest(config) * 1000).toFixed(2),
            })}
            {tools > 0 && ` ${t('editor.inspector.llm_tool_loop', { calls: (1 / (1 - tools)).toFixed(1) })}`}
          </p>
        </>
      );
    }
    case 'embeddingModel': {
      const limit = tpmRequestLimit(config);
      return (
        <>
          <Num label={t('editor.inspector.input_tokens')} hint={t('editor.hints.embedding_tokens')} value={config.inputTokens ?? 50} min={1} max={8000} step={1} unit="tok" onChange={(v) => onChange({ inputTokens: v })} />
          <Num label={t('editor.inspector.tpm_limit')} hint={t('editor.hints.tpm_limit')} value={config.tpmLimit ?? 0} min={0} max={10_000_000} step={10_000} unit="TPM" onChange={(v) => onChange({ tpmLimit: v })} />
          <Num label={t('editor.inspector.input_price')} hint={t('editor.hints.input_price')} value={config.inputPricePerM ?? 0} min={0} max={1} step={0.01} unit="$/M" onChange={(v) => onChange({ inputPricePerM: v })} />
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">
            {t('editor.inspector.embedding_summary', { limit: Number.isFinite(limit) ? Math.round(limit) : '∞' })}
          </p>
        </>
      );
    }
    case 'vectorDb': {
      const est = estimateHnsw({ vectors: config.vectorCount ?? 0, efSearch: config.efSearch ?? 64, m: config.hnswM ?? 16 });
      return (
        <>
          <Select
            label={t('editor.inspector.vector_count')}
            hint={t('editor.hints.vector_count')}
            value={String(config.vectorCount ?? 1_000_000)}
            options={VECTOR_COUNTS.map((n) => ({ value: String(n), label: compactCount(n) }))}
            onChange={(v) => onChange({ vectorCount: Number(v) })}
          />
          <Select
            label={t('editor.inspector.dimensions')}
            hint={t('editor.hints.dimensions')}
            value={String(config.dimensions ?? 768)}
            options={DIMENSIONS.map((d) => ({ value: String(d), label: String(d) }))}
            onChange={(v) => onChange({ dimensions: Number(v) })}
          />
          <Num label={t('editor.inspector.ef_search')} hint={t('editor.hints.ef_search')} value={config.efSearch ?? 64} min={8} max={512} step={8} onChange={(v) => onChange({ efSearch: v })} />
          <Num label={t('editor.inspector.hnsw_m')} hint={t('editor.hints.hnsw_m')} value={config.hnswM ?? 16} min={4} max={64} step={2} onChange={(v) => onChange({ hnswM: v })} />
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">
            {t('editor.inspector.vector_summary', {
              latency: est.latencyMs,
              recall: est.recall,
              memory: vectorIndexMemoryGB(config).toFixed(1),
              machines: vectorShardsPerReplica(config),
            })}
          </p>
        </>
      );
    }
    case 'eventStream':
      return (
        <>
          <Num label={t('editor.inspector.partitions')} hint={t('editor.hints.partitions')} value={config.partitions ?? 6} min={1} max={200} onChange={(v) => onChange({ partitions: v })} />
          <Num label={t('editor.inspector.per_partition_rate')} hint={t('editor.hints.per_partition_rate')} value={config.perPartitionRate ?? 100} min={1} max={5000} step={10} unit="msgs/s" onChange={(v) => onChange({ perPartitionRate: v })} />
          <Num label={t('editor.inspector.retention')} hint={t('editor.hints.retention')} value={config.maxQueue ?? 1_000_000} min={1000} max={10_000_000} step={1000} unit="msgs" onChange={(v) => onChange({ maxQueue: v })} />
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">{t('editor.inspector.stream_model_note')}</p>
        </>
      );
    case 'nosqlDb': {
      const { n, w, r } = quorum(config);
      const strong = isStrongQuorum(config);
      return (
        <>
          <Fixed fixed={timeFixed} note={timeNote}>
            <Num label={t('editor.inspector.write_time')} hint={t('editor.hints.write_time')} value={config.writeServiceMs ?? 2} min={1} max={200} unit="ms" onChange={(v) => onChange({ writeServiceMs: v })} />
          </Fixed>
          <Num label={t('editor.inspector.write_fraction')} hint={t('editor.hints.write_fraction')} value={Math.round((config.writeFraction ?? 0.5) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ writeFraction: v / 100 })} />
          <Num label={t('editor.inspector.replication_factor')} hint={t('editor.hints.replication_factor')} value={n} min={1} max={Math.min(15, Math.max(1, config.replicas))} onChange={(v) => onChange(quorumPatch(config, { replicationFactor: v }))} />
          <Num label={t('editor.inspector.write_quorum')} hint={t('editor.hints.write_quorum')} value={w} min={1} max={n} onChange={(v) => onChange(quorumPatch(config, { writeQuorum: v }))} />
          <Num label={t('editor.inspector.read_quorum')} hint={t('editor.hints.read_quorum')} value={r} min={1} max={n} onChange={(v) => onChange(quorumPatch(config, { readQuorum: v }))} />
          <p className={`font-sans text-[11px] leading-relaxed mb-3 ${strong ? 'text-signal-green' : 'text-signal-amber'}`}>
            {t(strong ? 'editor.inspector.quorum_strong' : 'editor.inspector.quorum_eventual', { n, w, r })}
          </p>
          <Fixed fixed={limited.includes('skew')} note={limitNote}>
            <Num label={t('editor.inspector.skew')} hint={t('editor.hints.partition_skew')} value={Math.round((config.skew ?? 0) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ skew: v / 100 })} />
          </Fixed>
        </>
      );
    }
    case 'searchIndex':
      return (
        <>
          <Num label={t('editor.inspector.shard_count')} hint={t('editor.hints.search_shards')} value={config.shardCount ?? 3} min={1} max={64} onChange={(v) => onChange({ shardCount: v })} />
          <Num label={t('editor.inspector.shard_replicas')} hint={t('editor.hints.shard_replicas')} value={config.replicaCount ?? 1} min={0} max={5} onChange={(v) => onChange({ replicaCount: v })} />
          <Fixed fixed={timeFixed} note={timeNote}>
            <Num label={t('editor.inspector.index_time')} hint={t('editor.hints.index_time')} value={config.writeServiceMs ?? 10} min={1} max={500} unit="ms" onChange={(v) => onChange({ writeServiceMs: v })} />
          </Fixed>
          <Num label={t('editor.inspector.write_fraction')} hint={t('editor.hints.write_fraction')} value={Math.round((config.writeFraction ?? 0.1) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ writeFraction: v / 100 })} />
        </>
      );
    case 'shardRouter':
      return (
        <>
          <Num label={t('editor.inspector.shard_count')} hint={t('editor.hints.shard_count')} value={config.shardCount ?? 4} min={1} max={64} onChange={(v) => onChange({ shardCount: v })} />
          <Fixed fixed={limited.includes('skew')} note={limitNote}>
            <Num label={t('editor.inspector.skew')} hint={t('editor.hints.skew')} value={Math.round((config.skew ?? 0) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ skew: v / 100 })} />
          </Fixed>
          <p className="font-sans text-[11px] leading-relaxed text-tactical-dim mb-3">{t('editor.inspector.shard_model_note')}</p>
        </>
      );
    case 'circuitBreaker':
      return (
        <>
          <Num label={t('editor.inspector.error_threshold')} hint={t('editor.hints.error_threshold')} value={Math.round((config.errorThreshold ?? 0.5) * 100)} min={1} max={100} unit="%" onChange={(v) => onChange({ errorThreshold: v / 100 })} />
          <Num label={t('editor.inspector.reset_timeout')} hint={t('editor.hints.reset_timeout')} value={config.resetTimeoutMs ?? 5000} min={500} max={60000} step={500} unit="ms" onChange={(v) => onChange({ resetTimeoutMs: v })} />
        </>
      );
    case 'autoScaler':
      return (
        <>
          <Num label={t('editor.inspector.target_utilization')} hint={t('editor.hints.target_utilization')} value={Math.round((config.targetUtilization ?? 0.7) * 100)} min={10} max={95} unit="%" onChange={(v) => onChange({ targetUtilization: v / 100 })} />
          <Num label={t('editor.inspector.min_replicas')} hint={t('editor.hints.min_replicas')} value={config.minReplicas ?? 1} min={1} max={100} onChange={(v) => onChange(minReplicaPatch(config, v))} />
          <Num label={t('editor.inspector.max_replicas')} hint={t('editor.hints.max_replicas')} value={config.maxReplicas ?? 20} min={1} max={100} onChange={(v) => onChange(maxReplicaPatch(config, v))} />
        </>
      );
    default:
      return null;
  }
}

export type { NodeKind };
