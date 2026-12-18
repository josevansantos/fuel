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
};
