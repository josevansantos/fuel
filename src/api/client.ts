// Thin fetch wrapper for the Fuel API (same origin, /api).

import type { DesignV2 } from '../simulator/ui/persistence';
import type { InterviewClock } from '../interview/stages';
import type {
  AttemptDto,
  EvaluationDto,
  InterviewDto,
  InterviewPatchDto,
  InterviewSummaryDto,
  NewEvaluationDto,
  ProgressEntryDto,
  SandboxDto,
  SandboxSummaryDto,
} from './types';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (body as { error?: string }).error ?? res.statusText);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  async getAttempt(challengeId: string): Promise<AttemptDto | null> {
    try {
      return await request<AttemptDto>(`/api/attempts/${encodeURIComponent(challengeId)}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  },
  saveAttempt(challengeId: string, design: DesignV2): Promise<AttemptDto> {
    return request(`/api/attempts/${encodeURIComponent(challengeId)}`, { method: 'PUT', body: JSON.stringify({ design }) });
  },
  listEvaluations(challengeId: string): Promise<EvaluationDto[]> {
    return request(`/api/attempts/${encodeURIComponent(challengeId)}/evaluations`);
  },
  addEvaluation(challengeId: string, evaluation: NewEvaluationDto): Promise<EvaluationDto> {
    return request(`/api/attempts/${encodeURIComponent(challengeId)}/evaluations`, { method: 'POST', body: JSON.stringify(evaluation) });
  },
  async getEvaluationDesign(challengeId: string, evaluationId: number): Promise<DesignV2> {
    const res = await request<{ design: DesignV2 }>(`/api/attempts/${encodeURIComponent(challengeId)}/evaluations/${evaluationId}/design`);
    return res.design;
  },
  getProgress(): Promise<ProgressEntryDto[]> {
    return request('/api/progress');
  },
  listSandbox(): Promise<SandboxSummaryDto[]> {
    return request('/api/sandbox');
  },
  getSandbox(id: number): Promise<SandboxDto> {
    return request(`/api/sandbox/${id}`);
  },
  createSandbox(title: string, design: DesignV2): Promise<SandboxDto> {
    return request('/api/sandbox', { method: 'POST', body: JSON.stringify({ title, design }) });
  },
  updateSandbox(id: number, patch: { title?: string; design?: DesignV2 }): Promise<SandboxDto> {
    return request(`/api/sandbox/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
  },
  deleteSandbox(id: number): Promise<void> {
    return request(`/api/sandbox/${id}`, { method: 'DELETE' });
  },
  listInterviews(): Promise<InterviewSummaryDto[]> {
    return request('/api/interviews');
  },
  getInterview(id: number): Promise<InterviewDto> {
    return request(`/api/interviews/${id}`);
  },
  createInterview(challengeId: string, clock: InterviewClock): Promise<InterviewDto> {
    return request('/api/interviews', { method: 'POST', body: JSON.stringify({ challengeId, clock }) });
  },
  updateInterview(id: number, patch: InterviewPatchDto): Promise<InterviewDto> {
    return request(`/api/interviews/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
  },
};
