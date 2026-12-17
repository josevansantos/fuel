// Simulation specs for the interview track. Calibrated like core.ts: the
// reference passes, the naive client → server → database fails.

import { graph, node } from '../graph';
import type { ChallengeSimulation } from '../types';

const RULES_DB = ['database_present', 'service_present', 'path_to_db', 'no_client_to_db'] as const;

export const INTERVIEW_SIMULATIONS: Record<string, ChallengeSimulation> = {
  'entrevista-rate-limiter-distribuido': {
    version: 1,
    scale: {
      realPerSimulated: 100,
      unit: 'requisições/s',
      realPeak: 500_000,
      peakSource: 'enunciado: pico de 500 mil requisições/s',
    },
    load: { profile: 'spike', baseRate: 1200 },
    chaos: [
      { type: 'latencyInjection', kind: 'cache', pick: 'all', startSec: 40, durationSec: 20, magnitude: 3, description: 'O armazenamento dos contadores fica 3× mais lento entre 40 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 201,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 80 },
    rules: [...RULES_DB],
    requiredKinds: ['apiGateway', 'cache'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'Gateway com rate limit', 400, 130, { rateLimit: 10000, concurrency: 64, serviceTimeMs: 2, replicas: 4 }),
        node('cache', 'counters', 'Contadores (Redis)', 400, 260, { hitRate: 0, serviceTimeMs: 1, concurrency: 128 }),
        node('server', 'api', 'API pública', 400, 390, { replicas: 10, serviceTimeMs: 5, concurrency: 16 }),
        node('nosqlDb', 'data', 'Dados da API', 400, 520, { replicas: 8, writeFraction: 0.1 }),
      ],
      [['users', 'gw'], ['gw', 'counters'], ['counters', 'api'], ['api', 'data']],
    ),
    referenceNotes:
      'O gateway consulta o contador em memória (1 ms) antes de repassar. Mesmo 3× mais lento, o contador acrescenta poucos milissegundos, e o gateway e a API absorvem o pico.',
  },

  'entrevista-notificacoes-multicanal': {
    version: 1,
    scale: {
      realPerSimulated: 8,
      unit: 'notificações/s',
      realPeak: 20_000,
      peakSource: 'enunciado: picos de 20 mil/s numa campanha',
    },
    load: { profile: 'spike', baseRate: 600 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 40, durationSec: 20, magnitude: 5, description: 'Os provedores de e-mail, SMS e push ficam 5× mais lentos entre 40 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 202,
    targets: { p95Ms: 80, minSuccessRate: 0.99, budgetPerHour: 100, minDeliveryRate: 0.99 },
    requiredKinds: ['messageQueue', 'externalDependency'],
    reference: graph(
      [
        // 1 transacional para 9 de campanha: cada classe tem API, fila, workers e cota próprios.
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 64, weights: { 'notify-tx': 1, 'notify-bulk': 9 } }),
        node('server', 'notify-tx', 'API transacional', 200, 260, { replicas: 2, serviceTimeMs: 5, concurrency: 8, callMode: 'parallel' }),
        node('server', 'notify-bulk', 'API de campanhas', 600, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 16, callMode: 'parallel' }),
        node('nosqlDb', 'prefs', 'Preferências', 400, 390, { writeFraction: 0.05 }),
        node('messageQueue', 'q-tx', 'Fila transacional', 100, 390, { maxQueue: 100000, dequeueRate: 1000 }),
        node('messageQueue', 'q-bulk', 'Fila de campanhas', 700, 390, { maxQueue: 100000, dequeueRate: 1000 }),
        node('server', 'sender-tx', 'Workers transacionais', 100, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 16, replicas: 2, timeoutMs: 10000, retry: { maxRetries: 2, backoffBaseMs: 500, jitter: true } }),
        node('server', 'sender-bulk', 'Workers de campanha', 700, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 32, replicas: 2, timeoutMs: 10000, retry: { maxRetries: 2, backoffBaseMs: 500, jitter: true } }),
        node('externalDependency', 'providers-tx', 'Provedores (cota transacional)', 100, 650, { variant: 'notifications', serviceTimeMs: 150, concurrency: 128, replicas: 5, failureRate: 0.01, timeoutMs: 3000 }),
        node('externalDependency', 'providers-bulk', 'Provedores (cota de campanhas)', 700, 650, { variant: 'notifications', serviceTimeMs: 150, concurrency: 128, replicas: 18, failureRate: 0.01, timeoutMs: 3000 }),
      ],
      [
        ['users', 'gw'], ['gw', 'notify-tx'], ['gw', 'notify-bulk'],
        ['notify-tx', 'prefs'], ['notify-tx', 'q-tx'], ['notify-bulk', 'prefs'], ['notify-bulk', 'q-bulk'],
        ['q-tx', 'sender-tx'], ['sender-tx', 'providers-tx'],
        ['q-bulk', 'sender-bulk'], ['sender-bulk', 'providers-bulk'],
      ],
    ),
    referenceNotes:
      'O gateway separa as classes: 1 em 10 notificações é transacional e segue por API, fila, workers e cota de provedor próprios. A fila de campanhas drena no máximo 1.000/s e segura o excesso do pico (por isso aparece como gargalo, de propósito); a fila transacional fica vazia o tempo todo, então um código de login não espera atrás do marketing. O p95 avaliado é o da chamada à API: o efeito das filas separadas aparece no contador de fila de cada uma.',
  },

  'entrevista-autocomplete-busca': {
    version: 1,
    scale: {
      realPerSimulated: 10,
      unit: 'requisições de autocomplete/s',
      realPeak: 40_000,
      peakSource: 'estimativa: 1,2 bilhão de requisições/dia ≈ 14 mil/s, ~3× no pico',
    },
    load: { profile: 'diurnal', baseRate: 2500 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 203,
    targets: { p95Ms: 40, minSuccessRate: 0.995, budgetPerHour: 65 },
    requiredKinds: ['cache', 'searchIndex'],
    reference: graph(
      [
        node('cdn', 'edge', 'CDN (prefixos populares)', 400, 130, { hitRate: 0.6 }),
        node('loadBalancer', 'lb', 'Load Balancer', 400, 260, { concurrency: 64 }),
        node('server', 'suggest', 'Suggest API', 400, 390, { replicas: 6, serviceTimeMs: 3, concurrency: 16 }),
        node('cache', 'prefixes', 'Cache de prefixos', 400, 520, { hitRate: 0.85, concurrency: 64 }),
        node('searchIndex', 'idx', 'Índice de sugestões', 400, 650, { replicas: 6, writeFraction: 0.01 }),
      ],
      [['users', 'edge'], ['edge', 'lb'], ['lb', 'suggest'], ['suggest', 'prefixes'], ['prefixes', 'idx']],
    ),
    referenceNotes:
      'Prefixos populares são respondidos na borda; o resto passa por um cache de prefixos e só os prefixos raros chegam ao índice.',
  },

  'entrevista-entrega-webhooks': {
    version: 1,
    scale: {
      realPerSimulated: 3.5,
      unit: 'eventos/s',
      realPeak: 2800,
      peakSource: 'estimativa: 80 milhões de eventos/dia ≈ 930/s, ~3× no pico',
    },
    load: { profile: 'ramp', baseRate: 400 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 30, durationSec: 30, magnitude: 8, description: 'Os endpoints dos parceiros ficam 8× mais lentos entre 30 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 204,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 120, minDeliveryRate: 0.99 },
    rules: ['no_dual_write'],
    requiredKinds: ['messageQueue', 'externalDependency'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'ingest', 'Ingestão de eventos', 400, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 16 }),
        node('server', 'retry-scheduler', 'Agendador de retentativas', 150, 260, { variant: 'worker', cronEnabled: true, cronRate: 20, serviceTimeMs: 5, concurrency: 8, replicas: 2 }),
        node('database', 'log', 'Registro de entregas + outbox', 400, 390, { concurrency: 32, writeFraction: 1 }),
        node('eventStream', 'cdc', 'Relay do outbox (CDC)', 650, 390, { partitions: 12, perPartitionRate: 200 }),
        node('server', 'dispatch', 'Despachante por endpoint', 650, 520, { variant: 'worker', serviceTimeMs: 2, concurrency: 16, replicas: 2 }),
        node('messageQueue', 'q', 'Fila por endpoint', 650, 650, { maxQueue: 100000, dequeueRate: 1500 }),
        node('server', 'deliver', 'Entregadores', 650, 780, { variant: 'worker', serviceTimeMs: 5, concurrency: 64, replicas: 4, timeoutMs: 15000, retry: { maxRetries: 3, backoffBaseMs: 1000, jitter: true } }),
        node('externalDependency', 'partners', 'Endpoints dos parceiros', 650, 910, { concurrency: 128, replicas: 8, timeoutMs: 10000, failureRate: 0.02 }),
      ],
      [['users', 'lb'], ['lb', 'ingest'], ['ingest', 'log'], ['retry-scheduler', 'log'], ['log', 'cdc', 'async'], ['cdc', 'dispatch'], ['dispatch', 'q'], ['q', 'deliver'], ['deliver', 'partners']],
    ),
    referenceNotes:
      'A ingestão grava o evento e a entrega pendente numa transação só (outbox); o CDC publica o que foi confirmado e o despachante põe cada entrega na fila do seu endpoint. Os entregadores fazem as retentativas curtas; as longas voltam pelo registro, onde o agendador marca de novo como pendentes as que venceram. Parceiro lento atrasa as entregas, não a ingestão.',
  },

  'entrevista-pagamentos-ledger': {
    version: 1,
    scale: {
      realPerSimulated: 1.25,
      unit: 'pagamentos/s',
      realPeak: 1500,
      peakSource: 'enunciado: pico de 1.500 pagamentos/s',
    },
    load: { profile: 'spike', baseRate: 300 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 50, durationSec: 15, magnitude: 4, description: 'O adquirente fica 4× mais lento entre 50 s e 65 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 301,
    targets: { p95Ms: 150, minSuccessRate: 0.995, budgetPerHour: 70, minDeliveryRate: 0.999 },
    rules: [...RULES_DB, 'no_dual_write'],
    requiredKinds: ['replicatedDb', 'eventStream', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 5000, concurrency: 32 }),
        node('server', 'payments', 'Payments API', 400, 260, { replicas: 6, serviceTimeMs: 10, concurrency: 16 }),
        node('replicatedDb', 'ledger', 'Ledger + outbox', 150, 390, { concurrency: 96, consistency: 'strong', writeFraction: 1 }),
        node('eventStream', 'outbox-relay', 'Relay do outbox (CDC)', 650, 390, { partitions: 12, perPartitionRate: 80 }),
        node('server', 'acquirer-worker', 'Worker do adquirente', 650, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 64, replicas: 4, timeoutMs: 15000, retry: { maxRetries: 2, backoffBaseMs: 500, jitter: true } }),
        node('externalDependency', 'acquirer', 'Adquirente', 650, 650, { variant: 'paymentProvider', serviceTimeMs: 300, concurrency: 128, replicas: 8, failureRate: 0.02, timeoutMs: 5000 }),
      ],
      [['users', 'gw'], ['gw', 'payments'], ['payments', 'ledger'], ['ledger', 'outbox-relay', 'async'], ['outbox-relay', 'acquirer-worker'], ['acquirer-worker', 'acquirer']],
    ),
    referenceNotes:
      'A API grava a chave de idempotência, os lançamentos e a linha do outbox numa só transação no ledger, com consistência forte. O relay (CDC) lê o outbox no log do banco e publica no stream; o worker chama o adquirente com a chave de idempotência dele. No pico ou com o adquirente lento, o atraso fica entre o stream e o worker, e quem chama a API não espera.',
  },

  'entrevista-venda-ingressos-pico': {
    version: 1,
    scale: {
      realPerSimulated: 7,
      unit: 'requisições/s',
      realPeak: 33_000,
      peakSource: 'estimativa: 2 milhões de pessoas no minuto da abertura ≈ 33 mil/s',
    },
    load: { profile: 'spike', baseRate: 1200 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 302,
    targets: { p95Ms: 100, minSuccessRate: 0.99, budgetPerHour: 75 },
    rules: [...RULES_DB],
    requiredKinds: ['apiGateway', 'messageQueue'],
    reference: graph(
      [
        node('cdn', 'edge', 'CDN (sala de espera)', 400, 130, { hitRate: 0.5 }),
        node('apiGateway', 'gw', 'API Gateway', 400, 260, { rateLimit: 10000, concurrency: 128 }),
        node('server', 'tickets', 'Ticket API', 400, 390, { replicas: 10, serviceTimeMs: 5, concurrency: 16 }),
        node('messageQueue', 'q', 'Fila de reservas', 400, 520, { maxQueue: 100000, dequeueRate: 2000 }),
        node('server', 'reserve', 'Reservas', 400, 650, { variant: 'worker', serviceTimeMs: 10, concurrency: 16, replicas: 8, timeoutMs: 10000 }),
        node('database', 'seats', 'Assentos', 400, 780, { concurrency: 64, writeFraction: 0.8 }),
      ],
      [['users', 'edge'], ['edge', 'gw'], ['gw', 'tickets'], ['tickets', 'q'], ['q', 'reserve'], ['reserve', 'seats']],
    ),
    referenceNotes:
      'A sala de espera na borda atende metade do tráfego; o resto entra numa fila de reservas que o banco de assentos processa no seu ritmo, sem vender o mesmo lugar duas vezes.',
  },

  'entrevista-despacho-entregas-tempo-real': {
    version: 1,
    scale: {
      realPerSimulated: 37.5,
      unit: 'posições/s',
      realPeak: 75_000,
      peakSource: 'enunciado: 300 mil entregadores enviando a posição a cada 4 s',
      note: 'Os pedidos prontos, 250/s reais no pico (6,7 req/s simuladas), vêm de uma fonte agendada (cron) de 3,33 req/s, que a rampa dobra.',
    },
    load: { profile: 'ramp', baseRate: 1000 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 303,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 100 },
    requiredKinds: ['eventStream', 'nosqlDb', 'cache'],
    reference: graph(
      [
        // Fluxo das posições: a fonte travada são os apps dos entregadores.
        node('loadBalancer', 'lb', 'Load Balancer', 300, 130, { concurrency: 64 }),
        node('autoScaler', 'pos', 'Position API', 300, 260, { serviceTimeMs: 5, concurrency: 16, replicas: 4, minReplicas: 4, maxReplicas: 40, callMode: 'parallel' }),
        node('cache', 'geo', 'Geo-índice em memória', 550, 390, { hitRate: 1, concurrency: 128 }),
        node('eventStream', 'updates', 'Stream de posições', 100, 390, { partitions: 32, perPartitionRate: 200 }),
        node('server', 'tracking', 'Acompanhamento do cliente', 0, 520, { variant: 'worker', serviceTimeMs: 5, concurrency: 16, replicas: 2 }),
        node('server', 'trail', 'Gravador de trajeto', 200, 520, { variant: 'worker', serviceTimeMs: 5, concurrency: 16, replicas: 2 }),
        node('nosqlDb', 'couriers', 'Estado e trajeto', 550, 650, { replicas: 12, writeFraction: 0.9 }),
        // Fluxo dos pedidos: o pedido pronto dispara o despacho (~1 para 250 posições).
        node('server', 'orders', 'Pedidos prontos', 800, 130, { serviceTimeMs: 5, concurrency: 4, replicas: 2, cronEnabled: true, cronRate: 3.33 }),
        node('server', 'dispatch', 'Despacho', 800, 260, { serviceTimeMs: 5, concurrency: 4, replicas: 2, callMode: 'sequential' }),
        node('cache', 'locks', 'Lock por entregador', 1050, 390, { hitRate: 1, serviceTimeMs: 1, concurrency: 8 }),
        node('server', 'offers', 'Ofertas', 800, 520, { serviceTimeMs: 5, concurrency: 4, replicas: 2 }),
      ],
      [
        ['users', 'lb'], ['lb', 'pos'], ['pos', 'geo'], ['pos', 'updates'],
        ['updates', 'tracking'], ['updates', 'trail'], ['trail', 'couriers'],
        // Em sequência, na ordem das arestas: busca, lock, oferta.
        ['orders', 'dispatch'], ['dispatch', 'geo'], ['dispatch', 'locks'], ['dispatch', 'offers'], ['offers', 'couriers'],
      ],
    ),
    referenceNotes:
      'Dois fluxos. As posições passam pela API de posições, que atualiza o geo-índice e publica num stream; o acompanhamento do cliente e o gravador de trajeto consomem o stream depois do ack. O pedido pronto (fonte agendada, ~1 para 250 posições) dispara o despacho: busca no geo-índice, lock do entregador com SET NX e oferta, registrada no banco de estado e trajeto.',
  },

  'entrevista-chat-tempo-real': {
    version: 1,
    scale: {
      realPerSimulated: 250,
      unit: 'mensagens/s',
      realPeak: 600_000,
      peakSource: 'estimativa: 20 bilhões de mensagens/dia ≈ 231 mil/s, ~2,5× no pico',
    },
    load: { profile: 'diurnal', baseRate: 1500 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 304,
    targets: { p95Ms: 50, minSuccessRate: 0.995, budgetPerHour: 95 },
    requiredKinds: ['eventStream', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { strategy: 'hashing', concurrency: 64 }),
        node('server', 'gateway', 'Gateways WebSocket', 400, 260, { replicas: 10, serviceTimeMs: 3, concurrency: 16, callMode: 'parallel' }),
        node('nosqlDb', 'messages', 'Mensagens', 150, 390, { replicas: 12, writeFraction: 0.7 }),
        node('eventStream', 'fanout', 'Fan-out por conversa', 650, 390, { partitions: 32, perPartitionRate: 200 }),
        node('server', 'delivery', 'Entrega', 650, 520, { serviceTimeMs: 3, concurrency: 16, replicas: 8 }),
      ],
      [['users', 'lb'], ['lb', 'gateway'], ['gateway', 'messages'], ['gateway', 'fanout'], ['fanout', 'delivery']],
    ),
    referenceNotes:
      'A mensagem é persistida (garantia de entrega) e publicada num stream particionado por conversa, que mantém a ordem; o serviço de entrega empurra para os gateways dos destinatários.',
  },

  'entrevista-agendador-jobs-distribuido': {
    version: 1,
    scale: {
      realPerSimulated: 170,
      unit: 'disparos de job/s',
      realPeak: 200_000,
      peakSource: 'enunciado: picos de 200 mil jobs disparando no mesmo segundo',
    },
    load: { profile: 'step', baseRate: 300 },
    chaos: [
      { type: 'killNode', kind: 'server', pick: 'one', startSec: 50, durationSec: 15, description: 'Um dos serviços cai entre 50 s e 65 s (o primeiro em ordem de id).' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 401,
    targets: { p95Ms: 80, minSuccessRate: 0.98, budgetPerHour: 50 },
    rules: [...RULES_DB],
    requiredKinds: ['messageQueue', 'replicatedDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { retry: { maxRetries: 4, backoffBaseMs: 10, jitter: true } }),
        node('server', 'a-sched-1', 'Scheduler 1', 250, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 16 }),
        node('server', 'a-sched-2', 'Scheduler 2', 550, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 16 }),
        node('messageQueue', 'q', 'Fila de execução', 400, 390, { maxQueue: 100000, dequeueRate: 2000 }),
        node('server', 'b-workers', 'Workers', 400, 520, { variant: 'worker', serviceTimeMs: 50, concurrency: 16, replicas: 10, timeoutMs: 30000 }),
        node('replicatedDb', 'jobs', 'Estado dos jobs', 400, 650, { concurrency: 64, writeFraction: 0.7 }),
      ],
      [['users', 'lb'], ['lb', 'a-sched-1'], ['lb', 'a-sched-2'], ['a-sched-1', 'q'], ['a-sched-2', 'q'], ['q', 'b-workers'], ['b-workers', 'jobs']],
    ),
    referenceNotes:
      'Dois schedulers atrás do balanceador: quando um cai, o retry manda o disparo para o outro. Os jobs vão para uma fila e o estado fica num banco replicado.',
  },

  'entrevista-feature-flags-multi-regiao': {
    version: 1,
    scale: {
      realPerSimulated: 1000,
      unit: 'avaliações de flag/s',
      realPeak: 6_800_000,
      peakSource: 'suposição: 20 mil instâncias × ~340 avaliações locais/s no pico',
    },
    load: { profile: 'diurnal', baseRate: 4000 },
    chaos: [
      { type: 'killNode', kind: 'replicatedDb', pick: 'all', startSec: 40, durationSec: 20, description: 'O banco de configuração fica fora do ar entre 40 s e 60 s.' },
    ],
    durationSec: 120,
    warmupSec: 10,
    seed: 402,
    targets: { p95Ms: 20, minSuccessRate: 0.99, budgetPerHour: 45 },
    requiredKinds: ['cache', 'replicatedDb'],
    reference: graph(
      [
        node('cdn', 'edge', 'Edge (regras em cache)', 400, 130, { hitRate: 0.995, replicas: 16, serviceTimeMs: 4 }),
        node('server', 'flags', 'Flags API', 400, 260, { replicas: 2, serviceTimeMs: 3, concurrency: 16 }),
        node('cache', 'rules', 'Cache de regras', 400, 390, { hitRate: 0.98, concurrency: 64 }),
        node('replicatedDb', 'config', 'Configuração', 400, 520, { concurrency: 16, writeFraction: 0.01 }),
      ],
      [['users', 'edge'], ['edge', 'flags'], ['flags', 'rules'], ['rules', 'config']],
    ),
    referenceNotes:
      'As regras ficam em cache na borda e na API. Quando o banco de configuração cai, só a fração ínfima de leituras que ainda depende dele falha: as flags seguem com a última versão conhecida.',
  },

  'entrevista-migracao-monolito-eventos': {
    version: 1,
    scale: {
      realPerSimulated: 1,
      unit: 'requisições/s',
      realPeak: 1000,
      peakSource: 'suposição: ~1 pedido/s em média e picos de dezenas de vezes na Black Friday (~50/s), com ~20 requisições de navegação e carrinho por pedido',
    },
    load: { profile: 'ramp', baseRate: 500 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 403,
    targets: { p95Ms: 120, minSuccessRate: 0.99, budgetPerHour: 25 },
    rules: [...RULES_DB, 'no_dual_write'],
    requiredKinds: ['eventStream', 'database'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway (strangler)', 400, 130, { rateLimit: 10000, concurrency: 64 }),
        node('server', 'orders', 'Orders (monólito)', 400, 260, { replicas: 8, serviceTimeMs: 20, concurrency: 8 }),
        // CDC reads the monolith's log: the events come from committed writes only.
        node('database', 'db', 'Banco do monólito', 150, 390, { concurrency: 64, writeFraction: 0.5 }),
        node('eventStream', 'cdc', 'Eventos de pedido (CDC)', 650, 390, { partitions: 12, perPartitionRate: 200 }),
        node('server', 'billing', 'Billing', 500, 520, { serviceTimeMs: 20, concurrency: 8, replicas: 6 }),
        node('server', 'shipping', 'Logística', 800, 520, { serviceTimeMs: 20, concurrency: 8, replicas: 6 }),
      ],
      [['users', 'gw'], ['gw', 'orders'], ['orders', 'db'], ['db', 'cdc', 'async'], ['cdc', 'billing'], ['cdc', 'shipping']],
    ),
    referenceNotes:
      'O gateway permite desviar rotas aos poucos. O monólito continua gravando no seu banco, e o CDC publica as mudanças confirmadas como eventos, sem mexer no código do monólito; billing e logística consomem cada um seu grupo, sem chamadas síncronas novas.',
  },

  'entrevista-chave-valor-multi-regiao': {
    version: 1,
    scale: {
      realPerSimulated: 470,
      unit: 'operações/s',
      realPeak: 2_400_000,
      peakSource: 'enunciado: 2 milhões de leituras e 400 mil escritas/s no pico',
    },
    load: { profile: 'diurnal', baseRate: 3000 },
    chaos: [
      { type: 'killNode', kind: 'nosqlDb', pick: 'one', startSec: 50, durationSec: 20, description: 'Uma das regiões do banco fica fora do ar entre 50 s e 70 s.' },
    ],
    durationSec: 120,
    warmupSec: 10,
    seed: 404,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 120 },
    requiredKinds: ['nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Roteamento por região', 400, 130, { concurrency: 128 }),
        node('server', 'api', 'KV API', 400, 260, { replicas: 10, serviceTimeMs: 2, concurrency: 16 }),
        node('loadBalancer', 'coord', 'Coordenador', 400, 390, { concurrency: 128, strategy: 'leastConnections', detectionDelaySec: 3, retry: { maxRetries: 2, backoffBaseMs: 5, jitter: true } }),
        // 400 mil escritas em 2,4 milhões de operações/s: 17% de escritas.
        node('nosqlDb', 'region-a', 'Região A', 150, 520, { replicas: 12, writeFraction: 0.17 }),
        node('nosqlDb', 'region-b', 'Região B', 400, 520, { replicas: 12, writeFraction: 0.17 }),
        node('nosqlDb', 'region-c', 'Região C', 650, 520, { replicas: 12, writeFraction: 0.17 }),
      ],
      [
        ['users', 'lb'], ['lb', 'api'], ['api', 'coord'], ['coord', 'region-a'], ['coord', 'region-b'], ['coord', 'region-c'],
        // Each region replicates the writes it accepted to the other two.
        ['region-a', 'region-b', 'async'], ['region-a', 'region-c', 'async'],
        ['region-b', 'region-a', 'async'], ['region-b', 'region-c', 'async'],
        ['region-c', 'region-a', 'async'], ['region-c', 'region-b', 'async'],
      ],
    ),
    referenceNotes:
      'Três regiões com o mesmo dado, cada uma um banco sem líder com quórum de leitura e escrita. O coordenador divide as operações entre elas e tira do rodízio a que falha (estratégia Menos Conexões), com até 2 retries: quando uma região cai, as outras duas recebem metade do tráfego cada.',
  },
};
