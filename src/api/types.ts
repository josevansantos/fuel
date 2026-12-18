// Wire types shared by the front end and the API (server/routes.ts).

import type { FollowUp } from '../interview/followUps';
import type { InterviewEstimates, InterviewResult, InterviewStatus } from '../interview/session';
import type { InterviewClock } from '../interview/stages';
import type { DesignV2 } from '../simulator/ui/persistence';

export interface AttemptDto {
  challengeId: string;
  design: DesignV2;
  updatedAt: string;
}

export interface EvaluationMetricsDto {
  p95Ms: number;
  successRate: number;
  costPerHour: number;
  /** Delivered share of asynchronous messages; absent in evaluations recorded before it was kept. */
  deliveryRate?: number;
  deliveryP95Ms?: number;
}

export interface EvaluationDto {
  id: number;
  challengeId: string;
  designHash: string;
  passed: boolean;
  metrics: EvaluationMetricsDto;
  createdAt: string;
  /** Challenge version it ran against; null for evaluations recorded before versions. */
  challengeVersion: number | null;
  /** Whether the evaluated design was kept, so the history can restore or compare it. */
  hasDesign: boolean;
}

export interface NewEvaluationDto {
  designHash: string;
  passed: boolean;
  metrics: EvaluationMetricsDto;
  /** Browser-made id: a resent evaluation is recorded once. */
  clientId?: string;
  /** Challenge version the evaluation ran against. */
  challengeVersion?: number;
  /** The design that was evaluated. */
  design?: DesignV2;
}

export interface ProgressEntryDto {
  challengeId: string;
  /**
   * started: has a saved attempt or evaluations; passed: an evaluation passed
   * on the challenge's current version; outdated: passes only on older ones.
   */
  status: 'started' | 'passed' | 'outdated';
  updatedAt: string;
  evaluations: number;
}

export interface SandboxSummaryDto {
  id: number;
  title: string;
  updatedAt: string;
}

export interface SandboxDto extends SandboxSummaryDto {
  design: DesignV2;
}

/** A mock interview session, as listed. */
export interface InterviewSummaryDto {
  id: number;
  challengeId: string;
  challengeVersion: number;
  status: InterviewStatus;
  stage: InterviewClock['stage'];
  /** Set once the interview ends. */
  result: InterviewResult | null;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewDto extends InterviewSummaryDto {
  followUp: FollowUp;
  clock: InterviewClock;
  estimates: InterviewEstimates;
  /** The design stage's design; null until something is drawn. */
  design: DesignV2 | null;
  /** The deep dive's design; null until the deep dive starts. */
  deepDesign: DesignV2 | null;
}

/** A change to an active session; only the fields sent change. */
export interface InterviewPatchDto {
  status?: InterviewStatus;
  clock?: InterviewClock;
  estimates?: InterviewEstimates;
  design?: DesignV2;
  deepDesign?: DesignV2;
  result?: InterviewResult;
}
