// Challenge model. A challenge is static content (statement, requirements)
// plus a simulation spec: the traffic, the scheduled failures, the targets the
// user's design must meet and one reference design that meets them.
// Terms are defined in DOCS.md.

import type { ComplianceRuleId } from '../simulator/engine/compliance';
import type { ChaosType, LoadProfileType } from '../simulator/engine/scenarios';
import type { KindLimitValues } from '../simulator/engine/kindLimits';
import type { EdgeSpec, NodeConfig, NodeKind } from '../simulator/engine/types';

export type Track = 'interview' | 'core' | 'ai' | 'fix';

/** Statement and metadata, imported once from the dinamos challenge seeds. */
export interface ChallengeContent {
  id: string;
  title: string;
  subtitle: string;
  /** Statement in plain text with blank lines between paragraphs. */
  description: string;
  difficulty: 'Fácil' | 'Médio' | 'Difícil' | string;
  category: string;
  /** Display order across all tracks. */
  order: number;
  /** Functional requirements, one per line starting with "- ". */
  requirements: string;
  track: Track | null;
  /** Seniority (interview) or stage (ai); null for core and fix challenges. */
  level: string | null;
}

/** A component in a challenge graph (starter or reference). */
export interface GraphNode {
  id: string;
  position: { x: number; y: number };
  config: NodeConfig;
}

export interface ChallengeGraph {
  nodes: GraphNode[];
  edges: EdgeSpec[];
}

/**
 * A scheduled failure. It targets components by kind, because the user's
 * design has its own ids: every component of that kind (pick 'all') or only
 * the first one in id order (pick 'one', which redundancy can survive).
 */
export interface ChaosSpec {
  type: ChaosType;
  kind: NodeKind;
  pick: 'all' | 'one';
  startSec: number;
  durationSec: number;
  /** latencyInjection only: service-time multiplier. */
  magnitude?: number;
  /** Shown to the user, e.g. "O provedor de pagamento fica 5× mais lento". */
  description: string;
}

/**
 * A limit of the outside world, such as a provider's quota, how unevenly the
 * data spreads over shards or how often a store aborts a transaction. It is
 * not the user's to choose: it applies to every component of that kind in the
 * design, the ones added later included (`withKindLimits`).
 */
export interface KindLimit extends KindLimitValues {
  /** Shown to the user, e.g. "O provedor aceita até 60 chamadas/min". */
  description: string;
}

export interface ChallengeTargets {
  /** p95 latency limit in ms, measured after warm-up. */
  p95Ms: number;
  /** Minimum share of requests that succeed after warm-up, 0..1. */
  minSuccessRate: number;
  /** Optional average cost limit in USD per hour. */
  budgetPerHour?: number;
  /**
   * Optional minimum share of asynchronous messages delivered after warm-up,
   * 0..1: what brokers accepted and their consumers finished, plus
   * fire-and-forget calls. The producer's success rate cannot see these.
   */
  minDeliveryRate?: number;
  /** Optional p95 from a broker's admission to the end of the consumers' work, in ms. */
  deliveryP95Ms?: number;
}

/**
 * How simulated traffic maps to the statement's real traffic. The scale test
 * checks that the simulated peak times `realPerSimulated` lands on `realPeak`.
 */
export interface ChallengeScale {
  /** Real units one simulated req/s stands for, e.g. 100. */
  realPerSimulated: number;
  /** The real unit, as a rate, e.g. "redirecionamentos/s". */
  unit: string;
  /** Peak real rate the statement gives or implies, in `unit`. */
  realPeak: number;
  /** Where `realPeak` comes from: "enunciado: …", "estimativa: …" or "suposição: …". */
  peakSource: string;
  /** Anything else the scale covers, e.g. a cron source on its own scale. */
  note?: string;
}

export interface ChallengeSimulation {
  /**
   * Raised whenever a change could change a verdict: the load, a target, a
   * failure, a limit, a rule or what the evaluation counts. An evaluation
   * records the version it ran against, and a pass on an older one shows as
   * such instead of as a pass of the challenge as it stands.
   */
  version: number;
  scale: ChallengeScale;
  /** Traffic produced by the locked client. */
  load: { profile: LoadProfileType; baseRate: number; multiplier?: number };
  chaos: ChaosSpec[];
  /** Limits of the outside world applied to the user's components by kind. */
  limits?: KindLimit[];
  /** Simulated seconds the evaluation runs. */
  durationSec: number;
  /** First seconds ignored by the targets (queues filling, autoscalers). */
  warmupSec: number;
  /** RNG seed; the same design always gets the same result. */
  seed: number;
  targets: ChallengeTargets;
  /** Structural rules from engine/compliance.ts the design must follow. */
  rules?: ComplianceRuleId[];
  /** Component kinds the design must contain. */
  requiredKinds?: NodeKind[];
  /**
   * A "Conserte" challenge starts from this broken design instead of the
   * client alone. It fails the targets, and every kind in it (the client
   * aside) counts as required: the fix keeps those components doing work
   * (`requiredKindsOf`). Absent for a challenge designed from scratch.
   */
  starter?: ChallengeGraph;
  /** A design that passes; includes the starter client. */
  reference: ChallengeGraph;
  /** Why the reference works, in a few lines. */
  referenceNotes: string;
}

/** Another option for a decision and when it would win. */
export interface DesignAlternative {
  option: string;
  /** When this option is the better choice, or why it lost here. */
  verdict: string;
}

/** A numeric target of the evaluation (the structural checks are left out). */
export type TargetCheck = 'p95' | 'successRate' | 'budget' | 'delivery' | 'deliveryP95';

/** One architecture decision of the reference, with its trade-offs. */
export interface DesignDecision {
  /** What is being decided, e.g. "Banco dos links". */
  topic: string;
  /**
   * Ids of the reference components this decision explains. Empty for a
   * decision the reference does not draw (e.g. how short codes are made).
   */
  components: string[];
  /**
   * Targets the reference fails when this decision's components are taken
   * out, each caller wired to what they called (`removeComponents`). Set
   * where the engine measures the benefit the decision claims; the
   * rationale proof test checks it, so the text cannot drift from the engine.
   */
  withoutItFails?: TargetCheck[];
  /** What the reference does. */
  choice: string;
  /** The criteria from the statement that drove the choice, with numbers. */
  why: string;
  pros: string[];
  cons: string[];
  alternatives: DesignAlternative[];
}

/** Why the reference is drawn the way it is. */
export interface ReferenceRationale {
  /** Back-of-the-envelope numbers derived from the statement. */
  estimates: string[];
  decisions: DesignDecision[];
  /** What the reference leaves out or the simulator does not model. */
  outOfScope: string[];
}

export interface Challenge extends ChallengeContent {
  track: Track;
  simulation: ChallengeSimulation;
  rationale: ReferenceRationale;
}

/** Id of the locked traffic source every challenge starts with. */
export const STARTER_CLIENT_ID = 'users';
