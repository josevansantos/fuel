// The challenge catalog: statement content joined with its simulation spec.

import { AI_CHALLENGES } from './content/ai';
import { CORE_CHALLENGES } from './content/core';
import { INTERVIEW_CHALLENGES } from './content/interview';
import { AI_SIMULATIONS } from './simulations/ai';
import { CORE_SIMULATIONS } from './simulations/core';
import { INTERVIEW_SIMULATIONS } from './simulations/interview';
import type { Challenge, ChallengeContent, ChallengeSimulation, Track } from './types';

function join(content: ChallengeContent[], sims: Record<string, ChallengeSimulation>, track: Track): Challenge[] {
  return content.map((c) => {
    const simulation = sims[c.id];
    if (!simulation) throw new Error(`Challenge ${c.id} has no simulation spec`);
    return { ...c, track, simulation };
  });
}

export const CHALLENGES: Challenge[] = [
  ...join(CORE_CHALLENGES, CORE_SIMULATIONS, 'core'),
  ...join(INTERVIEW_CHALLENGES, INTERVIEW_SIMULATIONS, 'interview'),
  ...join(AI_CHALLENGES, AI_SIMULATIONS, 'ai'),
].sort((a, b) => a.order - b.order);

const BY_ID = new Map(CHALLENGES.map((c) => [c.id, c]));

export function getChallenge(id: string): Challenge | undefined {
  return BY_ID.get(id);
}

export const TRACKS: { id: Track; title: string; description: string }[] = [
  { id: 'core', title: 'Fundamentos', description: 'Problemas clássicos de System Design, do encurtador de URL ao agregador de cliques.' },
  { id: 'interview', title: 'Entrevista', description: 'Perguntas de entrevista por senioridade, de Pleno a Staff.' },
  { id: 'ai', title: 'Sistemas de IA', description: 'RAG, agentes e fluxos agênticos, com LLM, embeddings e banco vetorial.' },
];

export type { Challenge, Track } from './types';
