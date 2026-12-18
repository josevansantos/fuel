// The deep dive: the interviewer's follow-up question, revealed when the
// stage starts. Here it is not text to answer but a change to the scenario
// that the design must survive: more traffic, or a dependency that slows
// down. The user has 10 minutes to adapt, and the design is evaluated
// against the changed scenario.
//
// One follow-up per problem, chosen when the table was written by running
// the reference against the generic candidates, in this order:
//   1. an external provider or the LLM 3× slower for 20 s (the classic "and
//      if the provider gets slow?"), when the challenge's own failures do
//      not already hit it;
//   2. otherwise the largest of 2×, 1.5× and 1.25× the traffic;
//   3. otherwise the database 3× slower for 20 s.
// Four problems survive none of these, so they get one of their own
// (decision D6).
// followUps.test.ts checks that each reference passes and the naive design
// fails; if the engine changes, the table is recalibrated, not the test.

import type { ChallengeSimulation, ChaosSpec } from '../challenges/types';
import type { NodeKind } from '../simulator/engine/types';

export type FollowUp =
  | { type: 'traffic'; multiplier: number }
  | { type: 'slowdown'; kind: NodeKind; magnitude: number };

/** A slowdown starts this long after the warm-up and lasts this long, in seconds. */
export const SLOWDOWN_OFFSET_SEC = 20;
export const SLOWDOWN_DURATION_SEC = 20;

const slow = (kind: NodeKind, magnitude = 3): FollowUp => ({ type: 'slowdown', kind, magnitude });
const traffic = (multiplier: number): FollowUp => ({ type: 'traffic', multiplier });

export const FOLLOW_UPS: Record<string, FollowUp> = {
  // Fundamentos
  'desafio-encurtador-urls': traffic(1.5),
  // The quote provider already slows down in the challenge itself.
  'desafio-api-cotacao-moedas': traffic(1.25),
  'desafio-upload-imagens': traffic(2),
  'desafio-feed-rede-social': traffic(2),
  'desafio-votacao-reality-show': traffic(2),
  'desafio-busca-proximidade': slow('replicatedDb'),
  'desafio-sincronizacao-arquivos': slow('externalDependency'),
  // The crawler's sites and the providers below already fail in the challenge itself.
  'desafio-web-crawler': traffic(2),
  'desafio-checkout-saga': slow('database'),
  // Its own: one consumer group's destination slows down and falls behind.
  'desafio-fila-distribuida-eventos': slow('searchIndex', 2),
  'desafio-diretorio-chaves-pix': traffic(2),
  'desafio-matching-engine-bolsa': traffic(2),
  'desafio-antifraude-tempo-real': traffic(2),
  'desafio-app-corridas': traffic(2),
  'desafio-plataforma-videos': traffic(2),
  'desafio-edicao-colaborativa': traffic(2),
  'desafio-metricas-monitoramento': traffic(2),
  'desafio-agregacao-cliques-anuncios': traffic(2),
  // Entrevista
  'entrevista-rate-limiter-distribuido': traffic(1.5),
  'entrevista-notificacoes-multicanal': traffic(2),
  'entrevista-autocomplete-busca': traffic(2),
  'entrevista-entrega-webhooks': traffic(2),
  // Its own: the ledger's database slows down (the provider already fails in the challenge).
  'entrevista-pagamentos-ledger': slow('replicatedDb', 2),
  'entrevista-venda-ingressos-pico': traffic(2),
  'entrevista-despacho-entregas-tempo-real': traffic(2),
  'entrevista-chat-tempo-real': traffic(2),
  'entrevista-agendador-jobs-distribuido': traffic(2),
  'entrevista-feature-flags-multi-regiao': traffic(2),
  'entrevista-migracao-monolito-eventos': traffic(2),
  'entrevista-chave-valor-multi-regiao': traffic(2),
  // Sistemas de IA
  'ia-assistente-suporte-rag': traffic(1.25),
  'ia-busca-corporativa-permissoes': traffic(1.25),
  'ia-avaliacao-observabilidade-rag': slow('llm'),
  // Its own: the only change its reference survives is a little more traffic.
  'ia-agente-atendimento-acoes': traffic(1.15),
  'ia-agente-programacao-sandbox': slow('llm'),
  'ia-gateway-ferramentas-agentes': traffic(2),
  'ia-workflow-analise-sinistros': traffic(1.25),
  'ia-pesquisa-multi-agente': traffic(1.25),
  // Its own: the generic 3× slowdown of the LLM breaks the reference's delivery.
  'ia-plataforma-execucao-duravel-agentes': slow('llm', 1.5),
};

/** Who slows down, as the question names it. */
const SUBJECT: Partial<Record<NodeKind, string>> = {
  externalDependency: 'O provedor externo',
  llm: 'O provedor do LLM',
  database: 'O banco de dados',
  replicatedDb: 'O banco de dados',
  nosqlDb: 'O banco NoSQL',
  searchIndex: 'O índice de busca',
};

const times = (x: number) => `${Number(x.toFixed(2)).toString().replace('.', ',')}×`;

/** The seconds a slowdown covers in this challenge's run. */
export function slowdownWindow(sim: Pick<ChallengeSimulation, 'warmupSec'>): { startSec: number; endSec: number } {
  const startSec = sim.warmupSec + SLOWDOWN_OFFSET_SEC;
  return { startSec, endSec: startSec + SLOWDOWN_DURATION_SEC };
}

/** The interviewer's question, shown when the deep dive starts. */
export function followUpQuestion(f: FollowUp, sim: Pick<ChallengeSimulation, 'warmupSec'>): string {
  if (f.type === 'traffic') {
    return `O produto cresceu: o tráfego agora é ${times(f.multiplier)} o do enunciado, do começo ao fim. Ajuste o desenho para continuar dentro das metas.`;
  }
  const { startSec, endSec } = slowdownWindow(sim);
  return `${SUBJECT[f.kind] ?? 'Uma dependência'} fica ${times(f.magnitude)} mais lento entre ${startSec} s e ${endSec} s. Ajuste o desenho para continuar dentro das metas.`;
}

/** The challenge's scenario with the follow-up applied; the targets stay. */
export function applyFollowUp(sim: ChallengeSimulation, f: FollowUp): ChallengeSimulation {
  if (f.type === 'traffic') {
    return { ...sim, load: { ...sim.load, multiplier: (sim.load.multiplier ?? 1) * f.multiplier } };
  }
  const { startSec } = slowdownWindow(sim);
  const chaos: ChaosSpec = {
    type: 'latencyInjection',
    kind: f.kind,
    pick: 'all',
    startSec,
    durationSec: SLOWDOWN_DURATION_SEC,
    magnitude: f.magnitude,
    description: `${SUBJECT[f.kind] ?? 'Uma dependência'} fica ${times(f.magnitude)} mais lento (aprofundamento).`,
  };
  return { ...sim, chaos: [...sim.chaos, chaos] };
}

/** The follow-up of a problem; undefined for one outside the interview bank. */
export function followUpFor(challengeId: string): FollowUp | undefined {
  return FOLLOW_UPS[challengeId];
}
