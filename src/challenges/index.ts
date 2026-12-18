// The challenge catalog: statement content joined with its simulation spec.

import { AI_CHALLENGES } from './content/ai';
import { CORE_CHALLENGES } from './content/core';
import { FIX_CHALLENGES } from './content/fix';
import { INTERVIEW_CHALLENGES } from './content/interview';
import { AI_RATIONALES } from './rationale/ai';
import { CORE_RATIONALES } from './rationale/core';
import { FIX_RATIONALES } from './rationale/fix';
import { INTERVIEW_RATIONALES } from './rationale/interview';
import { AI_SIMULATIONS } from './simulations/ai';
import { CORE_SIMULATIONS } from './simulations/core';
import { FIX_SIMULATIONS } from './simulations/fix';
import { INTERVIEW_SIMULATIONS } from './simulations/interview';
import type { Challenge, ChallengeContent, ChallengeSimulation, ReferenceRationale, Track } from './types';

function join(
  content: ChallengeContent[],
  sims: Record<string, ChallengeSimulation>,
  rationales: Record<string, ReferenceRationale>,
  track: Track,
): Challenge[] {
  return content.map((c) => {
    const simulation = sims[c.id];
    if (!simulation) throw new Error(`Challenge ${c.id} has no simulation spec`);
    const rationale = rationales[c.id];
    if (!rationale) throw new Error(`Challenge ${c.id} has no reference rationale`);
    return { ...c, track, simulation, rationale };
  });
}

export const CHALLENGES: Challenge[] = [
  ...join(CORE_CHALLENGES, CORE_SIMULATIONS, CORE_RATIONALES, 'core'),
  ...join(INTERVIEW_CHALLENGES, INTERVIEW_SIMULATIONS, INTERVIEW_RATIONALES, 'interview'),
  ...join(AI_CHALLENGES, AI_SIMULATIONS, AI_RATIONALES, 'ai'),
  ...join(FIX_CHALLENGES, FIX_SIMULATIONS, FIX_RATIONALES, 'fix'),
].sort((a, b) => a.order - b.order);

const BY_ID = new Map(CHALLENGES.map((c) => [c.id, c]));

export function getChallenge(id: string): Challenge | undefined {
  return BY_ID.get(id);
}

/** The challenge after this one in its track, in catalog order; undefined for the last. */
export function nextInTrack(id: string): Challenge | undefined {
  const current = BY_ID.get(id);
  if (!current) return undefined;
  const track = CHALLENGES.filter((c) => c.track === current.track);
  return track[track.findIndex((c) => c.id === id) + 1];
}

export const TRACKS: { id: Track; title: string; description: string }[] = [
  { id: 'core', title: 'Fundamentos', description: 'Problemas clássicos de System Design, do encurtador de URL ao agregador de cliques.' },
  { id: 'interview', title: 'Entrevista', description: 'Perguntas de entrevista por senioridade, de Pleno a Staff.' },
  { id: 'ai', title: 'Sistemas de IA', description: 'RAG, agentes e fluxos agênticos, com LLM, embeddings e banco vetorial.' },
  { id: 'fix', title: 'Conserte', description: 'Sistemas em produção que falham: rode a simulação, descubra a causa e conserte o desenho.' },
];

export type { Challenge, DesignDecision, ReferenceRationale, Track } from './types';
