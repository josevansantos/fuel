// Simulation specs for the "Conserte" track. Each challenge starts from a
// broken design (`starter`) that fails the targets; the reference is that
// design repaired, keeping its components. Calibrated with
// src/challenges/__tests__/calibration.test.ts.

import { graph, node } from '../graph';
import type { ChallengeSimulation } from '../types';

const RULES_DB = ['database_present', 'service_present', 'path_to_db', 'no_client_to_db'] as const;

const retry = (maxRetries: number) => ({ retry: { maxRetries, backoffBaseMs: 100, jitter: true } });

export const FIX_SIMULATIONS: Record<string, ChallengeSimulation> = {
  'conserte-tempestade-retries': {
    version: 1,
    scale: {
      realPerSimulated: 50,
      unit: 'transferências/s',
      realPeak: 20_000,
      peakSource: 'enunciado: 20 mil transferências/s no pico',
    },
    load: { profile: 'constant', baseRate: 400 },
    limits: [
      { kind: 'database', failureRate: 0.03, description: '3% das transações abortam por conflito de serialização e falham; repetir a transação resolve.' },
    ],
    chaos: [
      { type: 'killNode', kind: 'database', pick: 'all', startSec: 30, durationSec: 4, description: 'O banco principal faz failover e fica fora do ar entre 30 s e 34 s.' },
    ],
    durationSec: 120,
    warmupSec: 10,
    seed: 601,
    // The 4 s failover alone costs ~3.6% of the measured window: the target
    // leaves room for it, not for an outage that never ends.
    targets: { p95Ms: 100, minSuccessRate: 0.95, budgetPerHour: 5.2 },
    rules: [...RULES_DB],
    starter: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { timeoutMs: 3000, ...retry(3) }),
        node('server', 'api', 'Transferências API', 400, 260, { replicas: 2, serviceTimeMs: 10, concurrency: 16, timeoutMs: 1000, ...retry(3) }),
        node('database', 'db', 'Contas (PostgreSQL)', 400, 390, { concurrency: 8, timeoutMs: 300, writeFraction: 0.8 }),
      ],
      [['users', 'gw'], ['gw', 'api'], ['api', 'db']],
    ),
    reference: graph(
      [
        // The gateway passes failures through: a retry here multiplies the API's.
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { timeoutMs: 3000 }),
        // One retry, next to the database that aborts: covers the 3% of conflicts.
        node('server', 'api', 'Transferências API', 400, 260, { replicas: 2, serviceTimeMs: 10, concurrency: 16, timeoutMs: 1000, ...retry(1) }),
        // Room for every request to try twice when the database comes back.
        node('database', 'db', 'Contas (PostgreSQL)', 400, 390, { concurrency: 16, timeoutMs: 300, writeFraction: 0.8 }),
      ],
      [['users', 'gw'], ['gw', 'api'], ['api', 'db']],
    ),
    referenceNotes:
      'Só a API repete, e uma vez só, perto do banco que aborta: isso cobre os 3% de conflitos. O gateway deixa a falha passar, porque um retry ali multiplica os da API (3 × 3 viravam 16 tentativas por transferência). E o banco tem conexões para as duas tentativas de cada transferência no pior caso, logo depois do failover: com a carga de volta abaixo da capacidade, as falhas param assim que o banco volta.',
  },

  'conserte-shard-quente': {
    version: 1,
    scale: {
      realPerSimulated: 50,
      unit: 'visualizações/s',
      realPeak: 60_000,
      peakSource: 'enunciado: 60 mil visualizações de produto/s no pico',
    },
    load: { profile: 'constant', baseRate: 1200 },
    limits: [
      // 1/4 + 0.6 × 3/4 = 70% of the router's traffic lands on the first shard.
      { kind: 'shardRouter', skew: 0.6, description: 'O produto em promoção concentra o tráfego: o shard dele recebe 70% das leituras, e os outros três dividem o resto.' },
    ],
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 611,
    targets: { p95Ms: 80, minSuccessRate: 0.99, budgetPerHour: 17.5 },
    rules: [...RULES_DB],
    starter: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'api', 'Catálogo API', 400, 260, { replicas: 3, serviceTimeMs: 10, concurrency: 16 }),
        node('shardRouter', 'router', 'Roteador (hash do id)', 400, 390, { shardCount: 4 }),
        ...[1, 2, 3, 4].map((i) => node('database', `shard${i}`, `Shard ${i}`, 100 + 200 * (i - 1), 520, { writeFraction: 0.05 })),
      ],
      [['users', 'lb'], ['lb', 'api'], ['api', 'router'], ['router', 'shard1'], ['router', 'shard2'], ['router', 'shard3'], ['router', 'shard4']],
    ),
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'api', 'Catálogo API', 400, 260, { replicas: 3, serviceTimeMs: 10, concurrency: 16 }),
        // Reads of hot products stop at the cache; the promotion's product is one key.
        node('cache', 'cache', 'Cache de produtos', 400, 390, { hitRate: 0.8 }),
        node('shardRouter', 'router', 'Roteador (hash do id)', 400, 520, { shardCount: 4 }),
        ...[1, 2, 3, 4].map((i) => node('database', `shard${i}`, `Shard ${i}`, 100 + 200 * (i - 1), 650, { writeFraction: 0.05 })),
      ],
      [['users', 'lb'], ['lb', 'api'], ['api', 'cache'], ['cache', 'router'], ['router', 'shard1'], ['router', 'shard2'], ['router', 'shard3'], ['router', 'shard4']],
    ),
    referenceNotes:
      'A média de uso dos shards engana: o shard do produto em promoção recebe 70% das leituras e satura, e quem mais mora nele cai junto. Um cache na frente do roteador guarda os produtos mais vistos; o da promoção é uma chave só, lida milhares de vezes por segundo, e quase nunca chega ao banco. Com 80% de acerto, o shard quente fica bem abaixo da capacidade, e o cache acompanha a próxima promoção, em qualquer shard.',
  },
};
