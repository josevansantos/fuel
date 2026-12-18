// Simulation specs for the core track (classic System Design problems).
// Each reference was calibrated with src/challenges/__tests__/calibration.test.ts:
// it passes every target, and the naive client → server → database fails.

import { graph, node } from '../graph';
import type { ChallengeSimulation } from '../types';

const RULES_DB = ['database_present', 'service_present', 'path_to_db', 'no_client_to_db'] as const;

export const CORE_SIMULATIONS: Record<string, ChallengeSimulation> = {
  'desafio-encurtador-urls': {
    version: 1,
    scale: {
      realPerSimulated: 100,
      unit: 'redirecionamentos/s',
      realPeak: 150_000,
      peakSource: 'estimativa: pico de 150 mil redirecionamentos/s, 100 por URL criada',
    },
    load: { profile: 'constant', baseRate: 1500 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 101,
    targets: { p95Ms: 60, minSuccessRate: 0.995, budgetPerHour: 25 },
    rules: [...RULES_DB],
    requiredKinds: ['cache'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        // The click goes to the stream fire-and-forget (async edge): it adds
        // nothing to the redirect's latency and cannot fail it.
        node('server', 'redirect', 'Redirect API', 400, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 8 }),
        node('cache', 'cache', 'Cache de links', 150, 390, { hitRate: 0.95 }),
        // Primary + 2 read replicas: survives the cache dropping to 50% hits,
        // where a single instance saturates.
        node('replicatedDb', 'links', 'Links (PostgreSQL)', 150, 520, { replicaCount: 3, writeFraction: 0.01 }),
        node('eventStream', 'clicks', 'Stream de cliques', 650, 390, { partitions: 6, perPartitionRate: 500 }),
        // Sums clicks per link and minute: ~1 batched write per 100 clicks.
        node('server', 'aggregator', 'Agregador de cliques', 650, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 8, replicas: 3, forwardRatio: 0.01 }),
        node('nosqlDb', 'counts', 'Contagens (NoSQL)', 650, 650, { replicas: 3, writeFraction: 1 }),
      ],
      [
        ['users', 'lb'], ['lb', 'redirect'], ['redirect', 'cache'], ['cache', 'links'],
        ['redirect', 'clicks', 'async'], ['clicks', 'aggregator'], ['aggregator', 'counts'],
      ],
    ),
    referenceNotes:
      'Leitura domina: 95% dos redirecionamentos saem do cache, e só as falhas de cache chegam ao PostgreSQL, cujas 2 réplicas de leitura dão margem se o acerto do cache cair. Cada redirecionamento publica o clique num stream sem esperar (chamada assíncrona); um agregador soma os cliques em lote e grava os totais num banco de contagens, fora do caminho do usuário.',
  },

  'desafio-api-cotacao-moedas': {
    version: 1,
    scale: {
      realPerSimulated: 10,
      unit: 'requisições/s',
      realPeak: 50_000,
      peakSource: 'enunciado: 50 mil requisições/s no pico',
      note: 'O job e o provedor seguem a mesma escala: a cota de 60 chamadas/min vira 0,1 req/s, e as 12 chamadas/min do job (3 lotes a cada 15 s), 0,02 execução/s.',
    },
    load: { profile: 'constant', baseRate: 5000 },
    limits: [
      { kind: 'externalDependency', rateLimit: 0.1, description: 'O provedor aceita no máximo 60 chamadas/min para o sistema inteiro (0,1 req/s na escala); o excedente volta como erro 429.' },
    ],
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 30, durationSec: 30, magnitude: 6, description: 'O provedor de cotações fica 6× mais lento entre 30 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 102,
    targets: { p95Ms: 80, minSuccessRate: 0.99, budgetPerHour: 45 },
    // The quote history needs a store, and cache misses must land on it, not on the provider.
    rules: [...RULES_DB, 'cache_miss_path'],
    requiredKinds: ['cache', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 32 }),
        node('server', 'api', 'Cotação API', 400, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 8 }),
        node('cache', 'cache', 'Cache de cotações', 400, 390, { hitRate: 0.99 }),
        node('database', 'store', 'Cotações e histórico', 400, 520, { writeFraction: 0.1 }),
        node('server', 'job', 'Job de atualização', 700, 390, {
          variant: 'worker', cronEnabled: true, cronRate: 0.02, callMode: 'sequential',
          replicas: 2, concurrency: 1, serviceTimeMs: 20, timeoutMs: 10000,
          retry: { maxRetries: 2, backoffBaseMs: 1000, jitter: true },
        }),
        node('externalDependency', 'provider', 'Provedor de cotações', 700, 520, { concurrency: 4, timeoutMs: 5000, rateLimit: 0.1 }),
      ],
      // The job calls in edge order: fetch from the provider, then write the cache and the store.
      [['users', 'gw'], ['gw', 'api'], ['api', 'cache'], ['cache', 'store'], ['job', 'provider'], ['job', 'cache'], ['job', 'store']],
    ),
    referenceNotes:
      'Nenhuma requisição de usuário chama o provedor. Um job agendado busca as cotações em lote a cada 15 s (12 chamadas/min, abaixo do limite de 60) e grava no cache e no banco. A API lê do cache, e as falhas de cache (sobretudo consultas de histórico) vão ao banco local. Quando o provedor fica 6× mais lento, só o job espera mais: o p95 dos usuários não muda.',
  },

  'desafio-upload-imagens': {
    version: 1,
    scale: {
      realPerSimulated: 10,
      unit: 'visualizações/s',
      realPeak: 35_000,
      peakSource: 'estimativa: 1 bilhão de visualizações/dia ≈ 11,6 mil/s, ~3× no pico',
    },
    load: { profile: 'diurnal', baseRate: 2000 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 103,
    targets: { p95Ms: 120, minSuccessRate: 0.99, budgetPerHour: 16 },
    requiredKinds: ['cdn', 'objectStorage'],
    reference: graph(
      [
        node('cdn', 'cdn', 'CDN', 400, 130, { hitRate: 0.95 }),
        node('loadBalancer', 'lb', 'Load Balancer', 400, 260),
        node('server', 'img', 'Image API', 400, 390, { replicas: 2, serviceTimeMs: 10, concurrency: 8 }),
        node('objectStorage', 'blobs', 'Object Storage', 400, 520),
      ],
      [['users', 'cdn'], ['cdn', 'lb'], ['lb', 'img'], ['img', 'blobs']],
    ),
    referenceNotes:
      'Imagens são imutáveis: a CDN responde 95% das visualizações perto do usuário. O armazenamento de objetos guarda os arquivos e só vê as falhas de cache.',
  },

  'desafio-feed-rede-social': {
    version: 1,
    scale: {
      realPerSimulated: 50,
      unit: 'leituras de timeline/s',
      realPeak: 140_000,
      peakSource: 'estimativa: 20 aberturas de timeline por usuário/dia ≈ 46 mil/s, ~3× no pico',
    },
    load: { profile: 'diurnal', baseRate: 1500 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 104,
    targets: { p95Ms: 100, minSuccessRate: 0.99, budgetPerHour: 25 },
    rules: [...RULES_DB],
    requiredKinds: ['cache', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'feed', 'Timeline API', 400, 260, { replicas: 6, serviceTimeMs: 8, concurrency: 8 }),
        node('cache', 'timelines', 'Timelines prontas', 400, 390, { hitRate: 0.9 }),
        node('nosqlDb', 'posts', 'Posts (NoSQL)', 400, 520, { replicas: 8, writeFraction: 0.05 }),
      ],
      [['users', 'lb'], ['lb', 'feed'], ['feed', 'timelines'], ['timelines', 'posts']],
    ),
    referenceNotes:
      'Fan-out na escrita: a timeline de cada usuário já fica montada no cache, então a leitura é uma busca só. As falhas de cache vão para o banco NoSQL, que escala horizontalmente.',
  },

  'desafio-votacao-reality-show': {
    version: 1,
    scale: {
      realPerSimulated: 300,
      unit: 'votos/s',
      realPeak: 1_000_000,
      peakSource: 'enunciado: picos de 1 milhão de votos/s',
    },
    load: { profile: 'spike', baseRate: 800 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 105,
    targets: { p95Ms: 100, minSuccessRate: 0.99, budgetPerHour: 40, minDeliveryRate: 0.999 },
    rules: [...RULES_DB],
    requiredKinds: ['messageQueue'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 64 }),
        node('server', 'vote', 'Vote API', 400, 260, { replicas: 6, serviceTimeMs: 5, concurrency: 16 }),
        node('messageQueue', 'q', 'Fila de votos', 400, 390, { maxQueue: 100000, dequeueRate: 1500 }),
        node('server', 'counter', 'Contador', 400, 520, { variant: 'worker', serviceTimeMs: 20, concurrency: 8, replicas: 6, timeoutMs: 10000 }),
        node('database', 'db', 'Totais', 400, 650, { concurrency: 32 }),
      ],
      [['users', 'gw'], ['gw', 'vote'], ['vote', 'q'], ['q', 'counter'], ['counter', 'db']],
    ),
    referenceNotes:
      'O voto é aceito e enfileirado: a API responde rápido mesmo no pico de 4×, e os contadores esvaziam a fila no ritmo que o banco aguenta.',
  },

  'desafio-sincronizacao-arquivos': {
    version: 1,
    scale: {
      realPerSimulated: 100,
      unit: 'operações de sincronização/s',
      realPeak: 100_000,
      peakSource: 'suposição: 100 milhões de usuários ativos/dia × ~50 operações ≈ 58 mil/s em média, ~1,7× no pico',
    },
    load: { profile: 'diurnal', baseRate: 600 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 106,
    targets: { p95Ms: 250, minSuccessRate: 0.99, budgetPerHour: 40 },
    rules: [...RULES_DB],
    requiredKinds: ['objectStorage', 'messageQueue'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'sync', 'Sync API', 400, 260, { replicas: 4, serviceTimeMs: 15, concurrency: 8, callMode: 'parallel' }),
        node('replicatedDb', 'meta', 'Metadados', 150, 390, { concurrency: 64 }),
        node('objectStorage', 'blocks', 'Blocos (Object Storage)', 400, 390),
        node('messageQueue', 'events', 'Eventos de mudança', 650, 390, { maxQueue: 100000, dequeueRate: 2000 }),
        node('externalDependency', 'push', 'Notificações', 650, 520, { variant: 'notifications', serviceTimeMs: 150, concurrency: 128, replicas: 4, failureRate: 0.01, timeoutMs: 3000 }),
      ],
      [['users', 'lb'], ['lb', 'sync'], ['sync', 'meta'], ['sync', 'blocks'], ['sync', 'events'], ['events', 'push']],
    ),
    referenceNotes:
      'Metadados e blocos são gravados em paralelo; o aviso aos outros dispositivos sai por uma fila, fora do caminho da requisição.',
  },

  'desafio-web-crawler': {
    version: 1,
    scale: {
      realPerSimulated: 10,
      unit: 'páginas/s',
      realPeak: 3900,
      peakSource: 'estimativa: 10 bilhões de páginas em 30 dias ≈ 3,9 mil/s',
    },
    load: { profile: 'constant', baseRate: 400 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 40, durationSec: 20, magnitude: 4, description: 'Os sites visitados ficam 4× mais lentos entre 40 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 107,
    targets: { p95Ms: 100, minSuccessRate: 0.98, budgetPerHour: 40 },
    requiredKinds: ['messageQueue', 'externalDependency', 'objectStorage'],
    reference: graph(
      [
        node('server', 'frontier', 'Frontier', 400, 130, { replicas: 2, serviceTimeMs: 5, concurrency: 16 }),
        node('messageQueue', 'q', 'Fila de URLs', 400, 260, { maxQueue: 100000, dequeueRate: 800 }),
        node('server', 'fetcher', 'Fetchers', 400, 390, { variant: 'worker', serviceTimeMs: 20, concurrency: 32, replicas: 8, timeoutMs: 10000, callMode: 'sequential' }),
        node('externalDependency', 'web', 'Sites', 200, 520, { concurrency: 128, replicas: 4, timeoutMs: 5000 }),
        node('objectStorage', 'pages', 'Páginas', 600, 520),
      ],
      [['users', 'frontier'], ['frontier', 'q'], ['q', 'fetcher'], ['fetcher', 'web'], ['fetcher', 'pages']],
    ),
    referenceNotes:
      'A fila separa quem descobre URLs de quem baixa as páginas. Quando os sites ficam lentos, os fetchers acumulam trabalho na fila em vez de falhar.',
  },

  'desafio-checkout-saga': {
    version: 2,
    scale: {
      realPerSimulated: 1,
      unit: 'requisições/s',
      realPeak: 835,
      peakSource: 'enunciado: 10 mil pedidos/min na Black Friday ≈ 167/s, cada um com ~4 consultas de status',
      note: '1 em cada 5 requisições cria um pedido e as outras 4 consultam o status: no banco de pedidos, 20% de escritas.',
    },
    load: { profile: 'ramp', baseRate: 420 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 45, durationSec: 15, magnitude: 4, description: 'O provedor de pagamento fica 4× mais lento entre 45 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 108,
    targets: { p95Ms: 300, minSuccessRate: 0.99, budgetPerHour: 14, minDeliveryRate: 0.999 },
    rules: [...RULES_DB, 'no_dual_write'],
    requiredKinds: ['messageQueue', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130),
        node('server', 'checkout', 'Checkout API', 400, 260, { replicas: 4, serviceTimeMs: 20, concurrency: 8 }),
        // One request in five creates an order; the rest read its status.
        // The order and its outbox row commit in one transaction; CDC publishes the row.
        node('database', 'orders', 'Pedidos + outbox', 200, 390, { concurrency: 32, writeFraction: 0.2 }),
        node('eventStream', 'outbox', 'Relay do outbox (CDC)', 600, 390, { partitions: 6, perPartitionRate: 100 }),
        node('server', 'orchestrator', 'Orquestrador da saga', 600, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 8, replicas: 2 }),
        node('messageQueue', 'saga', 'Comandos da saga (fila)', 600, 650, { maxQueue: 100000, dequeueRate: 600 }),
        node('server', 'payments', 'Worker de pagamento', 600, 780, { variant: 'worker', serviceTimeMs: 20, concurrency: 16, replicas: 4, timeoutMs: 10000, retry: { maxRetries: 2, backoffBaseMs: 200, jitter: true } }),
        node('externalDependency', 'psp', 'Provedor de pagamento', 600, 910, { variant: 'paymentProvider', serviceTimeMs: 300, concurrency: 128, replicas: 2, failureRate: 0.02, timeoutMs: 5000 }),
      ],
      [['users', 'gw'], ['gw', 'checkout'], ['checkout', 'orders'], ['orders', 'outbox', 'async'], ['outbox', 'orchestrator'], ['orchestrator', 'saga'], ['saga', 'payments'], ['payments', 'psp']],
    ),
    referenceNotes:
      'O checkout grava o pedido e o evento na mesma transação (outbox), e um relay por CDC publica o evento num stream: nenhum pedido gravado fica sem saga. O orquestrador consome o stream e manda os comandos por fila, e o cliente não espera o provedor de pagamento. As consultas de status, 4 por pedido, leem o banco de pedidos e não passam pela saga.',
  },

  'desafio-diretorio-chaves-pix': {
    version: 1,
    scale: {
      realPerSimulated: 4,
      unit: 'consultas/s',
      realPeak: 20_000,
      peakSource: 'enunciado: pico de 20 mil consultas/s',
    },
    load: { profile: 'spike', baseRate: 1200 },
    chaos: [
      { type: 'killNode', kind: 'replicatedDb', pick: 'one', startSec: 50, durationSec: 15, description: 'Um dos bancos replicados cai entre 50 s e 65 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 109,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 70 },
    rules: [...RULES_DB],
    requiredKinds: ['cache', 'replicatedDb'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 64 }),
        node('server', 'dict', 'DICT API', 400, 260, { replicas: 8, serviceTimeMs: 4, concurrency: 16 }),
        node('cache', 'cache', 'Cache de chaves', 400, 390, { hitRate: 0.9, concurrency: 64 }),
        node('loadBalancer', 'dblb', 'Roteador de leitura', 400, 520, { retry: { maxRetries: 2, backoffBaseMs: 5, jitter: true } }),
        node('replicatedDb', 'db1', 'Banco região A', 250, 650, { concurrency: 32, writeFraction: 0.02 }),
        node('replicatedDb', 'db2', 'Banco região B', 550, 650, { concurrency: 32, writeFraction: 0.02 }),
      ],
      [['users', 'gw'], ['gw', 'dict'], ['dict', 'cache'], ['cache', 'dblb'], ['dblb', 'db1'], ['dblb', 'db2']],
    ),
    referenceNotes:
      'Quase toda consulta sai do cache. As falhas de cache vão para dois bancos replicados; quando um cai, o roteador repete a leitura no outro.',
  },

  'desafio-matching-engine-bolsa': {
    version: 1,
    scale: {
      realPerSimulated: 25,
      unit: 'ordens/s',
      realPeak: 100_000,
      peakSource: 'enunciado: 100 mil ordens/s no pico',
    },
    load: { profile: 'spike', baseRate: 1000 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 110,
    targets: { p95Ms: 30, minSuccessRate: 0.995, budgetPerHour: 65 },
    requiredKinds: ['eventStream'],
    reference: graph(
      [
        node('loadBalancer', 'gw', 'Gateway de ordens', 400, 130, { concurrency: 64, serviceTimeMs: 1 }),
        node('server', 'risk', 'Pré-trade risk', 400, 260, { replicas: 8, serviceTimeMs: 2, concurrency: 16 }),
        node('eventStream', 'log', 'Log de ordens', 400, 390, { partitions: 32, perPartitionRate: 200 }),
        node('server', 'match', 'Matching engine', 400, 520, { serviceTimeMs: 1, concurrency: 8, replicas: 4 }),
        node('nosqlDb', 'trades', 'Negócios', 400, 650, { writeFraction: 0.95 }),
      ],
      [['users', 'gw'], ['gw', 'risk'], ['risk', 'log'], ['log', 'match'], ['match', 'trades']],
    ),
    referenceNotes:
      'A ordem passa pela checagem de risco e entra num log particionado por ativo. O matching consome o log na ordem de chegada, e o cliente recebe a confirmação assim que a ordem está no log.',
  },

  'desafio-antifraude-tempo-real': {
    version: 1,
    scale: {
      realPerSimulated: 30,
      unit: 'transações/s',
      realPeak: 50_000,
      peakSource: 'enunciado: 50 mil transações/s no pico',
    },
    load: { profile: 'diurnal', baseRate: 1000 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 111,
    targets: { p95Ms: 100, minSuccessRate: 0.995, budgetPerHour: 40 },
    requiredKinds: ['cache', 'nosqlDb', 'eventStream'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 32 }),
        node('server', 'score', 'Scoring', 400, 260, { replicas: 8, serviceTimeMs: 15, concurrency: 8, callMode: 'parallel' }),
        node('cache', 'features', 'Cache de perfil', 150, 390, { hitRate: 0.9, concurrency: 64 }),
        // Reads: every transaction's windows plus the profile cache misses;
        // writes: one window update per transaction from the aggregator (~48%).
        node('nosqlDb', 'store', 'Feature store', 400, 520, { replicas: 8, writeFraction: 0.5 }),
        node('eventStream', 'events', 'Eventos de transação', 650, 390, { partitions: 12, perPartitionRate: 200 }),
        node('server', 'agg', 'Agregador de janelas', 650, 520, { serviceTimeMs: 10, concurrency: 8, replicas: 4 }),
      ],
      [
        ['users', 'gw'], ['gw', 'score'],
        ['score', 'features'], ['features', 'store'], ['score', 'store'], ['score', 'events', 'async'],
        ['events', 'agg'], ['agg', 'store'],
      ],
    ),
    referenceNotes:
      'O score busca em paralelo o perfil do cartão (cache na frente da feature store) e as contagens de janela, lidas direto da feature store, e publica a transação num stream. O agregador consome o stream e grava as contagens de volta na feature store, fechando o ciclo: a próxima compra do cartão já lê a janela atualizada.',
  },

  'desafio-app-corridas': {
    version: 1,
    scale: {
      realPerSimulated: 850,
      unit: 'atualizações de localização/s',
      realPeak: 2_000_000,
      peakSource: 'estimativa: 10 milhões de motoristas a cada 5 s = 2 milhões/s',
    },
    load: { profile: 'ramp', baseRate: 1200 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 112,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 80 },
    requiredKinds: ['eventStream', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { concurrency: 64 }),
        node('autoScaler', 'loc', 'Location API', 400, 260, { serviceTimeMs: 5, concurrency: 16, replicas: 4, minReplicas: 4, maxReplicas: 40 }),
        node('eventStream', 'pos', 'Posições', 400, 390, { partitions: 32, perPartitionRate: 200 }),
        node('server', 'index', 'Índice geográfico', 400, 520, { serviceTimeMs: 5, concurrency: 16, replicas: 8 }),
        node('nosqlDb', 'drivers', 'Motoristas (NoSQL)', 400, 650, { replicas: 12, writeFraction: 0.9 }),
      ],
      [['users', 'lb'], ['lb', 'loc'], ['loc', 'pos'], ['pos', 'index'], ['index', 'drivers']],
    ),
    referenceNotes:
      'As atualizações de posição entram num stream particionado por região; o índice geográfico consome no seu ritmo. A API de entrada escala com a rampa de carga.',
  },

  'desafio-plataforma-videos': {
    version: 1,
    scale: {
      realPerSimulated: 1000,
      unit: 'requisições de segmento/s',
      realPeak: 5_000_000,
      peakSource: 'estimativa: segmentos de 4 s para 1 bilhão de DAU ≈ 5 milhões/s',
    },
    load: { profile: 'diurnal', baseRate: 3000 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 113,
    targets: { p95Ms: 120, minSuccessRate: 0.99, budgetPerHour: 25 },
    requiredKinds: ['cdn', 'objectStorage'],
    reference: graph(
      [
        node('cdn', 'cdn', 'CDN', 400, 130, { hitRate: 0.97, replicas: 16 }),
        node('loadBalancer', 'lb', 'Load Balancer', 400, 260),
        node('server', 'origin', 'Origin', 400, 390, { replicas: 2, serviceTimeMs: 10, concurrency: 16 }),
        node('objectStorage', 'segments', 'Segmentos', 400, 520),
      ],
      [['users', 'cdn'], ['cdn', 'lb'], ['lb', 'origin'], ['origin', 'segments']],
    ),
    referenceNotes:
      'Vídeo é servido em segmentos imutáveis pela CDN; a origem só atende os 3% que faltam no cache de borda.',
  },

  'desafio-edicao-colaborativa': {
    version: 1,
    scale: {
      realPerSimulated: 100,
      unit: 'operações de edição/s',
      realPeak: 150_000,
      peakSource: 'suposição: ~1,5 milhão de documentos abertos ao mesmo tempo no pico, com ~0,1 operação/s cada',
    },
    load: { profile: 'constant', baseRate: 1500 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 114,
    targets: { p95Ms: 50, minSuccessRate: 0.995, budgetPerHour: 75 },
    requiredKinds: ['eventStream', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { strategy: 'hashing', concurrency: 64 }),
        node('server', 'collab', 'Sessões de documento', 400, 260, { replicas: 8, serviceTimeMs: 3, concurrency: 16 }),
        node('eventStream', 'ops', 'Log de operações', 400, 390, { partitions: 24, perPartitionRate: 200 }),
        node('server', 'snap', 'Snapshotter', 400, 520, { serviceTimeMs: 5, concurrency: 16, replicas: 4 }),
        node('nosqlDb', 'docs', 'Documentos', 400, 650, { writeFraction: 0.9 }),
      ],
      [['users', 'lb'], ['lb', 'collab'], ['collab', 'ops'], ['ops', 'snap'], ['snap', 'docs']],
    ),
    referenceNotes:
      'Cada documento fica num servidor de sessão (hash consistente). As operações vão para um log ordenado e os snapshots são gravados depois, fora do caminho da edição.',
  },

  'desafio-metricas-monitoramento': {
    version: 1,
    scale: {
      realPerSimulated: 3000,
      unit: 'pontos de métrica/s',
      realPeak: 10_000_000,
      peakSource: 'enunciado: 10 milhões de pontos/s',
    },
    load: { profile: 'constant', baseRate: 3000 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 115,
    targets: { p95Ms: 40, minSuccessRate: 0.995, budgetPerHour: 100 },
    requiredKinds: ['eventStream', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { concurrency: 64 }),
        node('server', 'ingest', 'Ingestão', 400, 260, { replicas: 8, serviceTimeMs: 3, concurrency: 16 }),
        node('eventStream', 'points', 'Pontos', 400, 390, { partitions: 48, perPartitionRate: 200 }),
        node('server', 'rollup', 'Rollups', 400, 520, { serviceTimeMs: 5, concurrency: 16, replicas: 8 }),
        node('nosqlDb', 'tsdb', 'Séries temporais', 400, 650, { replicas: 12, writeFraction: 0.95 }),
      ],
      [['users', 'lb'], ['lb', 'ingest'], ['ingest', 'points'], ['points', 'rollup'], ['rollup', 'tsdb']],
    ),
    referenceNotes:
      'A ingestão só valida e publica no stream. Os rollups agregam por janela e gravam num banco de escrita barata (LSM), particionado por série.',
  },

  'desafio-agregacao-cliques-anuncios': {
    version: 1,
    scale: {
      realPerSimulated: 250,
      unit: 'cliques/s',
      realPeak: 1_000_000,
      peakSource: 'enunciado: pico de 1 milhão de cliques/s',
    },
    load: { profile: 'spike', baseRate: 1000 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 116,
    targets: { p95Ms: 40, minSuccessRate: 0.995, budgetPerHour: 110 },
    requiredKinds: ['eventStream', 'nosqlDb'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { concurrency: 128 }),
        node('server', 'click', 'Click API', 400, 260, { replicas: 10, serviceTimeMs: 3, concurrency: 16 }),
        node('eventStream', 'clicks', 'Cliques', 400, 390, { partitions: 48, perPartitionRate: 200 }),
        node('server', 'agg', 'Agregador por minuto', 400, 520, { serviceTimeMs: 5, concurrency: 16, replicas: 8 }),
        node('nosqlDb', 'counts', 'Contagens', 400, 650, { replicas: 12, writeFraction: 0.95 }),
      ],
      [['users', 'lb'], ['lb', 'click'], ['click', 'clicks'], ['clicks', 'agg'], ['agg', 'counts']],
    ),
    referenceNotes:
      'O clique é aceito e publicado; o stream absorve o pico de 4× e os agregadores processam em janelas de um minuto, gravando contagens já somadas.',
  },

  'desafio-fila-distribuida-eventos': {
    version: 1,
    scale: {
      realPerSimulated: 50,
      unit: 'eventos/s',
      realPeak: 100_000,
      peakSource: 'enunciado: 100 mil eventos/s nos 10 s de pico da promoção, 4× o normal',
    },
    // The spike profile is the flash sale: 4× between 20 s and 30 s.
    load: { profile: 'spike', baseRate: 500 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 117,
    targets: { p95Ms: 60, minSuccessRate: 0.999, minDeliveryRate: 0.999, deliveryP95Ms: 5000, budgetPerHour: 26 },
    rules: ['database_present', 'service_present', 'no_client_to_db'],
    requiredKinds: ['eventStream', 'searchIndex', 'objectStorage'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'api', 'API de publicação', 400, 260, { replicas: 3, serviceTimeMs: 5, concurrency: 16 }),
        // 12 partitions × 150 events/s: 1,800/s to each consumer group.
        node('eventStream', 'orders', 'Tópico de pedidos', 400, 390, { partitions: 12, perPartitionRate: 150 }),
        node('server', 'stock', 'Consumidor do estoque', 150, 520, { variant: 'worker', replicas: 2, serviceTimeMs: 5, concurrency: 8 }),
        node('database', 'stockdb', 'Estoque', 150, 650, { concurrency: 32, writeFraction: 1 }),
        node('server', 'indexer', 'Indexador da busca', 400, 520, { variant: 'worker', replicas: 2, serviceTimeMs: 5, concurrency: 8 }),
        node('searchIndex', 'search', 'Índice de produtos', 400, 650, { replicas: 6, writeFraction: 1 }),
        // Writes a file per batch of ~100 events.
        node('server', 'archiver', 'Gravador do data lake', 650, 520, { variant: 'worker', replicas: 2, serviceTimeMs: 5, concurrency: 8, forwardRatio: 0.01 }),
        node('objectStorage', 'lake', 'Data lake', 650, 650),
      ],
      [
        ['users', 'lb'], ['lb', 'api'], ['api', 'orders'],
        ['orders', 'stock'], ['stock', 'stockdb'],
        ['orders', 'indexer'], ['indexer', 'search'],
        ['orders', 'archiver'], ['archiver', 'lake'],
      ],
    ),
    referenceNotes:
      'A API grava o evento no tópico e confirma: o checkout espera só pelo log. Cada sistema é um grupo de consumidores que lê todos os eventos no próprio ritmo. As 12 partições definem o paralelismo: cada grupo drena até 1.800 eventos/s, então o pico de 2.000/s deixa um atraso de poucos segundos, que some logo depois. Cada consumidor aguenta a vazão de entrega, para não perder o que o tópico entrega.',
  },

  'desafio-busca-proximidade': {
    version: 1,
    scale: {
      realPerSimulated: 30,
      unit: 'buscas/s',
      realPeak: 100_000,
      peakSource: 'enunciado: 100 mil buscas/s no pico do jantar',
    },
    load: { profile: 'diurnal', baseRate: 2000 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 118,
    targets: { p95Ms: 100, minSuccessRate: 0.995, budgetPerHour: 17 },
    rules: [...RULES_DB, 'cache_miss_path'],
    requiredKinds: ['searchIndex'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        // Finds the ids nearby, then reads their details.
        node('server', 'api', 'Busca API', 400, 260, { replicas: 2, serviceTimeMs: 5, concurrency: 16, callMode: 'sequential' }),
        // The geo index fits in one node's memory: one shard, many full copies.
        node('searchIndex', 'geo', 'Índice geográfico (geohash)', 250, 390, { shardCount: 1, replicas: 8, writeFraction: 0.001 }),
        node('cache', 'details', 'Cache de detalhes', 550, 390, { hitRate: 0.9 }),
        node('replicatedDb', 'places', 'Estabelecimentos', 550, 520, { replicaCount: 3, writeFraction: 0.01 }),
      ],
      // Sequential calls run in edge order: the index first, then the details.
      [['users', 'lb'], ['lb', 'api'], ['api', 'geo'], ['api', 'details'], ['details', 'places']],
    ),
    referenceNotes:
      'O índice geográfico de 200 milhões de lugares ocupa algumas dezenas de GB e cabe na memória de um nó: em vez de dividir em shards, cada nó guarda o índice inteiro, e cada busca vai a um nó só. Mais buscas, mais réplicas. A API acha os ids próximos no índice e busca os detalhes num cache na frente do banco de estabelecimentos, que recebe as poucas atualizações dos donos.',
  },
};
