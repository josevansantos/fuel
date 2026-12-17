// Wire types shared by the front end and the API (server/routes.ts).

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
