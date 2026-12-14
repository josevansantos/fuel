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
}

export interface EvaluationDto {
  id: number;
  challengeId: string;
  designHash: string;
  passed: boolean;
  metrics: EvaluationMetricsDto;
  createdAt: string;
}

export interface NewEvaluationDto {
  designHash: string;
  passed: boolean;
  metrics: EvaluationMetricsDto;
  /** Browser-made id: a resent evaluation is recorded once. */
  clientId?: string;
}

export interface ProgressEntryDto {
  challengeId: string;
  /** started: has a saved attempt; passed: some evaluation passed. */
  status: 'started' | 'passed';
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
