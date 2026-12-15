// Simulation specs for the interview track. Calibrated like core.ts: the
// reference passes, the naive client → server → database fails.

import { graph, node } from '../graph';
import type { ChallengeSimulation } from '../types';

const RULES_DB = ['database_present', 'service_present', 'path_to_db', 'no_client_to_db'] as const;

export const INTERVIEW_SIMULATIONS: Record<string, ChallengeSimulation> = {
  'entrevista-rate-limiter-distribuido': {
    scale: '1 req/s simulada = 100 req/s reais (pico de 500 mil req/s).',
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
    scale: '1 req/s simulada = 100 notificações/s reais.',
    load: { profile: 'spike', baseRate: 600 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 40, durationSec: 20, magnitude: 5, description: 'Os provedores de e-mail, SMS e push ficam 5× mais lentos entre 40 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 202,
    targets: { p95Ms: 80, minSuccessRate: 0.99, budgetPerHour: 100 },
    requiredKinds: ['messageQueue', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 10000, concurrency: 64 }),
        node('server', 'notify', 'Notification API', 400, 260, { replicas: 6, serviceTimeMs: 5, concurrency: 16, callMode: 'parallel' }),
        node('nosqlDb', 'prefs', 'Preferências', 150, 390, { writeFraction: 0.05 }),
        node('messageQueue', 'q', 'Fila de envio', 650, 390, { maxQueue: 100000, dequeueRate: 2500 }),
        node('server', 'sender', 'Workers de envio', 650, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 32, replicas: 6, timeoutMs: 10000, retry: { maxRetries: 2, backoffBaseMs: 500, jitter: true } }),
        node('externalDependency', 'providers', 'Provedores', 650, 650, { variant: 'notifications', serviceTimeMs: 150, concurrency: 128, replicas: 8, failureRate: 0.01, timeoutMs: 3000 }),
      ],
      [['users', 'gw'], ['gw', 'notify'], ['notify', 'prefs'], ['notify', 'q'], ['q', 'sender'], ['sender', 'providers']],
    ),
    referenceNotes:
      'A API grava a intenção e enfileira. Os workers falam com os provedores, com retry e backoff; quando os provedores ficam lentos, a fila cresce mas quem chama a API não espera.',
  },

  'entrevista-autocomplete-busca': {
    scale: '1 req/s simulada = 100 buscas/s reais.',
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
    scale: '1 req/s simulada = 100 eventos/s reais.',
    load: { profile: 'ramp', baseRate: 400 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 30, durationSec: 30, magnitude: 8, description: 'Os endpoints dos parceiros ficam 8× mais lentos entre 30 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 204,
    targets: { p95Ms: 60, minSuccessRate: 0.99, budgetPerHour: 120 },
    requiredKinds: ['messageQueue', 'externalDependency'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'ingest', 'Ingestão de eventos', 400, 260, { replicas: 4, serviceTimeMs: 5, concurrency: 16, callMode: 'parallel' }),
        node('database', 'log', 'Registro de entregas', 150, 390, { concurrency: 32 }),
        node('messageQueue', 'q', 'Fila por parceiro', 650, 390, { maxQueue: 100000, dequeueRate: 1500 }),
        node('server', 'deliver', 'Entregadores', 650, 520, { variant: 'worker', serviceTimeMs: 5, concurrency: 64, replicas: 4, timeoutMs: 15000, retry: { maxRetries: 3, backoffBaseMs: 1000, jitter: true } }),
        node('externalDependency', 'partners', 'Endpoints dos parceiros', 650, 650, { concurrency: 128, replicas: 8, timeoutMs: 10000, failureRate: 0.02 }),
      ],
      [['users', 'lb'], ['lb', 'ingest'], ['ingest', 'log'], ['ingest', 'q'], ['q', 'deliver'], ['deliver', 'partners']],
    ),
    referenceNotes:
      'O evento é gravado e enfileirado; a entrega acontece fora do caminho, com retry e backoff exponencial. Parceiro lento acumula fila, não derruba a ingestão.',
  },

  'entrevista-pagamentos-ledger': {
    scale: '1 req/s simulada = 10 pagamentos/s reais.',
    load: { profile: 'spike', baseRate: 300 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 50, durationSec: 15, magnitude: 4, description: 'O adquirente fica 4× mais lento entre 50 s e 65 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 301,
    targets: { p95Ms: 150, minSuccessRate: 0.995, budgetPerHour: 70 },
    rules: [...RULES_DB],
    requiredKinds: ['replicatedDb', 'messageQueue', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 5000, concurrency: 32 }),
        node('server', 'payments', 'Payments API', 400, 260, { replicas: 6, serviceTimeMs: 10, concurrency: 16, callMode: 'parallel' }),
        node('replicatedDb', 'ledger', 'Ledger', 150, 390, { concurrency: 64, consistency: 'strong', writeFraction: 0.6 }),
        node('messageQueue', 'outbox', 'Outbox', 650, 390, { maxQueue: 100000, dequeueRate: 1000 }),
        node('server', 'acquirer-worker', 'Worker do adquirente', 650, 520, { variant: 'worker', serviceTimeMs: 10, concurrency: 64, replicas: 4, timeoutMs: 15000, retry: { maxRetries: 2, backoffBaseMs: 500, jitter: true } }),
        node('externalDependency', 'acquirer', 'Adquirente', 650, 650, { variant: 'paymentProvider', serviceTimeMs: 300, concurrency: 128, replicas: 8, failureRate: 0.02, timeoutMs: 5000 }),
      ],
      [['users', 'gw'], ['gw', 'payments'], ['payments', 'ledger'], ['payments', 'outbox'], ['outbox', 'acquirer-worker'], ['acquirer-worker', 'acquirer']],
    ),
    referenceNotes:
      'A chave de idempotência e o lançamento vão para o ledger com consistência forte; a chamada ao adquirente sai pelo outbox, com retry seguro porque a operação é idempotente.',
  },

  'entrevista-venda-ingressos-pico': {
    scale: '1 req/s simulada = 1.000 req/s reais; o pico é 4× a base.',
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
    scale: 'A fonte travada são as posições: o pico de 2.000 req/s simuladas equivale às 75 mil posições/s reais (1 req/s ≈ 37,5 posições/s). Os pedidos prontos, ~250/s reais, dão ~7 req/s simuladas no pico; para simulá-los, use uma fonte agendada (cron).',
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
        node('server', 'orders', 'Pedidos prontos', 800, 130, { serviceTimeMs: 5, concurrency: 4, replicas: 2, cronEnabled: true, cronRate: 4 }),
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
    scale: '1 req/s simulada = 1.000 mensagens/s reais.',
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
    scale: '1 req/s simulada = 100 jobs disparados/s reais.',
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
    scale: '1 req/s simulada = 1.000 avaliações de flag/s reais.',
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
    scale: '1 req/s simulada = 10 pedidos/s reais.',
    load: { profile: 'ramp', baseRate: 500 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 403,
    targets: { p95Ms: 120, minSuccessRate: 0.99, budgetPerHour: 25 },
    rules: [...RULES_DB],
    requiredKinds: ['eventStream', 'database'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway (strangler)', 400, 130, { rateLimit: 10000, concurrency: 64 }),
        node('server', 'orders', 'Orders (monólito)', 400, 260, { replicas: 8, serviceTimeMs: 20, concurrency: 8, callMode: 'parallel' }),
        node('database', 'db', 'Banco do monólito', 150, 390, { concurrency: 64, writeFraction: 0.5 }),
        node('eventStream', 'cdc', 'Eventos de pedido (CDC)', 650, 390, { partitions: 12, perPartitionRate: 200 }),
        node('server', 'billing', 'Billing', 500, 520, { serviceTimeMs: 20, concurrency: 8, replicas: 6 }),
        node('server', 'shipping', 'Logística', 800, 520, { serviceTimeMs: 20, concurrency: 8, replicas: 6 }),
      ],
      [['users', 'gw'], ['gw', 'orders'], ['orders', 'db'], ['orders', 'cdc'], ['cdc', 'billing'], ['cdc', 'shipping']],
    ),
    referenceNotes:
      'O gateway permite desviar rotas aos poucos. O monólito continua gravando no seu banco e publica eventos; billing e logística consomem cada um seu grupo, sem chamadas síncronas novas.',
  },

  'entrevista-chave-valor-multi-regiao': {
    scale: '1 req/s simulada = 1.000 operações/s reais.',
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
        node('loadBalancer', 'coord', 'Coordenador', 400, 390, { concurrency: 128, retry: { maxRetries: 4, backoffBaseMs: 5, jitter: true } }),
        node('nosqlDb', 'region-a', 'Região A', 250, 520, { replicas: 12, writeFraction: 0.3 }),
        node('nosqlDb', 'region-b', 'Região B', 550, 520, { replicas: 12, writeFraction: 0.3 }),
      ],
      [['users', 'lb'], ['lb', 'api'], ['api', 'coord'], ['coord', 'region-a'], ['coord', 'region-b']],
    ),
    referenceNotes:
      'Duas regiões com o mesmo dado; quando uma cai, o coordenador repete a operação na outra. Cada região é um banco sem líder, com quórum de leitura e escrita.',
  },
};
