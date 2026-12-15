// Simulation specs for the AI track. LLM latency is seconds (time to first
// token plus decoding), and LLM cost is per token, so targets here are larger
// than in the other tracks. Calibrated like core.ts.

import { graph, node } from '../graph';
import type { ChallengeSimulation } from '../types';

export const AI_SIMULATIONS: Record<string, ChallengeSimulation> = {
  'ia-assistente-suporte-rag': {
    scale: '1 req/s simulada = 1 pergunta/s real.',
    load: { profile: 'diurnal', baseRate: 15 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 501,
    targets: { p95Ms: 8000, minSuccessRate: 0.99, budgetPerHour: 500 },
    requiredKinds: ['llm', 'embeddingModel', 'vectorDb'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 200 }),
        node('cache', 'semcache', 'Cache semântico', 400, 260, { hitRate: 0.3 }),
        node('server', 'orch', 'Orquestrador RAG', 400, 390, { callMode: 'sequential', replicas: 2, serviceTimeMs: 15, timeoutMs: 30000 }),
        node('embeddingModel', 'embed', 'Embeddings', 100, 520),
        node('vectorDb', 'kb', 'Artigos (vetores)', 400, 520, { vectorCount: 100_000 }),
        node('llm', 'llm', 'LLM', 700, 520, { inputTokens: 2000, outputTokens: 250, tpmLimit: 5_000_000 }),
      ],
      [['users', 'gw'], ['gw', 'semcache'], ['semcache', 'orch'], ['orch', 'embed'], ['orch', 'kb'], ['orch', 'llm']],
    ),
    referenceNotes:
      'Embedding da pergunta, busca dos trechos no banco vetorial e geração com os trechos no prompt, em sequência. O cache semântico responde perguntas repetidas sem chamar o LLM.',
  },

  'ia-busca-corporativa-permissoes': {
    scale: '1 req/s simulada = 1 busca/s real.',
    load: { profile: 'diurnal', baseRate: 25 },
    chaos: [],
    durationSec: 120,
    warmupSec: 10,
    seed: 502,
    targets: { p95Ms: 6000, minSuccessRate: 0.99, budgetPerHour: 900 },
    requiredKinds: ['llm', 'embeddingModel', 'vectorDb', 'searchIndex'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130),
        node('server', 'search', 'Search API', 400, 260, { callMode: 'sequential', replicas: 3, serviceTimeMs: 10, concurrency: 16, timeoutMs: 30000 }),
        node('nosqlDb', 'acl', 'Permissões', 0, 390, { writeFraction: 0.02 }),
        node('embeddingModel', 'embed', 'Embeddings', 230, 390, { inputTokens: 30 }),
        node('vectorDb', 'vectors', 'Vetores', 460, 390, { vectorCount: 10_000_000, replicas: 3 }),
        node('searchIndex', 'keyword', 'Índice textual', 690, 390, { writeFraction: 0.05 }),
        node('llm', 'llm', 'LLM (resumo)', 920, 390, { inputTokens: 1500, outputTokens: 150, tpmLimit: 10_000_000 }),
      ],
      [['users', 'lb'], ['lb', 'search'], ['search', 'acl'], ['search', 'embed'], ['search', 'vectors'], ['search', 'keyword'], ['search', 'llm']],
    ),
    referenceNotes:
      'Primeiro as permissões do usuário, depois busca híbrida (vetores + índice textual) filtrada por elas, e só então o resumo do LLM sobre os documentos permitidos.',
  },

  'ia-avaliacao-observabilidade-rag': {
    scale: '1 req/s simulada = 10 traces/s reais.',
    load: { profile: 'constant', baseRate: 1000 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 503,
    targets: { p95Ms: 50, minSuccessRate: 0.995, budgetPerHour: 1100 },
    requiredKinds: ['eventStream', 'nosqlDb', 'llm'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { concurrency: 64 }),
        node('server', 'ingest', 'Ingestão de traces', 400, 260, { replicas: 4, serviceTimeMs: 3, concurrency: 16 }),
        node('eventStream', 'traces', 'Traces', 400, 390, { partitions: 12, perPartitionRate: 200 }),
        node('server', 'writer', 'Gravação', 200, 520, { serviceTimeMs: 5, concurrency: 16, replicas: 4 }),
        node('nosqlDb', 'store', 'Traces (NoSQL)', 200, 650, { writeFraction: 0.95 }),
        node('server', 'sampler', 'Amostragem 2%', 600, 520, { serviceTimeMs: 2, concurrency: 16, replicas: 2, weights: { judge: 1, discard: 49 } }),
        node('llm', 'judge', 'LLM avaliador', 500, 650, { inputTokens: 3000, outputTokens: 100, tpmLimit: 10_000_000 }),
        node('server', 'discard', 'Descarte', 750, 650, { serviceTimeMs: 1, concurrency: 16, replicas: 1 }),
      ],
      [['users', 'lb'], ['lb', 'ingest'], ['ingest', 'traces'], ['traces', 'writer'], ['writer', 'store'], ['traces', 'sampler'], ['sampler', 'judge'], ['sampler', 'discard']],
    ),
    referenceNotes:
      'A aplicação só publica o trace. Um grupo de consumidores grava tudo; outro amostra 2% para o LLM avaliador, que é caro demais para ver todo o tráfego.',
  },

  'ia-agente-atendimento-acoes': {
    scale: '1 req/s simulada = 1 conversa/s real.',
    load: { profile: 'diurnal', baseRate: 8 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 40, durationSec: 20, magnitude: 3, description: 'O sistema de reembolsos fica 3× mais lento entre 40 s e 60 s.' },
    ],
    durationSec: 120,
    warmupSec: 10,
    seed: 504,
    targets: { p95Ms: 20000, minSuccessRate: 0.98, budgetPerHour: 1000 },
    requiredKinds: ['llm', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 100 }),
        node('server', 'agent', 'Runtime do agente', 400, 260, { serviceTimeMs: 10, replicas: 2, concurrency: 32, timeoutMs: 60000 }),
        node('llm', 'llm', 'LLM', 400, 390, { toolCallProbability: 0.5, inputTokens: 3000, outputTokens: 200, tpmLimit: 10_000_000, timeoutMs: 60000 }),
        node('server', 'orders', 'Tool: pedidos', 150, 520, { serviceTimeMs: 40, concurrency: 16, replicas: 2, timeoutMs: 5000 }),
        node('externalDependency', 'refunds', 'Tool: reembolsos', 650, 520, { concurrency: 64, timeoutMs: 5000 }),
      ],
      [['users', 'gw'], ['gw', 'agent'], ['agent', 'llm'], ['llm', 'orders'], ['llm', 'refunds'], ['orders', 'llm'], ['refunds', 'llm']],
    ),
    referenceNotes:
      'O LLM decide a ação e chama ferramentas com escopo limitado (pedidos e reembolsos); cada resultado volta para o LLM. O gateway limita a taxa para proteger a cota de tokens.',
  },

  'ia-agente-programacao-sandbox': {
    scale: '1 req/s simulada = 1 tarefa/s real.',
    load: { profile: 'constant', baseRate: 3 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 505,
    targets: { p95Ms: 40000, minSuccessRate: 0.98, budgetPerHour: 500 },
    requiredKinds: ['llm', 'messageQueue', 'objectStorage'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130, { rateLimit: 50 }),
        node('server', 'agent', 'Runtime do agente', 400, 260, { serviceTimeMs: 10, replicas: 2, concurrency: 32, timeoutMs: 120000, callMode: 'parallel' }),
        node('objectStorage', 'repo', 'Snapshots do repositório', 150, 390),
        node('llm', 'llm', 'LLM', 650, 390, { toolCallProbability: 0.7, inputTokens: 8000, outputTokens: 400, tpmLimit: 10_000_000, timeoutMs: 120000 }),
        node('messageQueue', 'jobs', 'Fila de execução', 650, 520, { maxQueue: 10000, dequeueRate: 50 }),
        node('server', 'sandbox', 'Sandboxes', 650, 650, { variant: 'worker', serviceTimeMs: 500, concurrency: 4, replicas: 10, timeoutMs: 30000 }),
      ],
      [['users', 'gw'], ['gw', 'agent'], ['agent', 'repo'], ['agent', 'llm'], ['llm', 'jobs'], ['jobs', 'sandbox']],
    ),
    referenceNotes:
      'O código roda em sandboxes isoladas, alimentadas por uma fila que limita quantas execuções acontecem ao mesmo tempo. O estado do repositório fica em snapshots no armazenamento de objetos.',
  },

  'ia-gateway-ferramentas-agentes': {
    scale: '1 req/s simulada = 1 chamada de ferramenta/s real.',
    load: { profile: 'spike', baseRate: 300 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 50, durationSec: 15, magnitude: 5, description: 'Os sistemas internos atrás das ferramentas ficam 5× mais lentos entre 50 s e 65 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 506,
    targets: { p95Ms: 1000, minSuccessRate: 0.93, budgetPerHour: 60 },
    requiredKinds: ['apiGateway', 'circuitBreaker', 'externalDependency'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'Gateway MCP', 400, 130, { rateLimit: 5000, concurrency: 64 }),
        node('server', 'policy', 'Autorização e auditoria', 400, 260, { replicas: 6, serviceTimeMs: 5, concurrency: 16, callMode: 'parallel' }),
        node('nosqlDb', 'audit', 'Trilha de auditoria', 150, 390, { writeFraction: 0.95 }),
        node('circuitBreaker', 'cb', 'Circuit breaker', 650, 390),
        node('externalDependency', 'tools', 'Sistemas internos', 650, 520, { concurrency: 128, replicas: 4, timeoutMs: 500 }),
      ],
      [['users', 'gw'], ['gw', 'policy'], ['policy', 'audit'], ['policy', 'cb'], ['cb', 'tools']],
    ),
    referenceNotes:
      'Toda chamada passa por autorização e é auditada. O circuit breaker e o timeout curto impedem que um sistema lento segure as conexões do gateway.',
  },

  'ia-workflow-analise-sinistros': {
    scale: '1 req/s simulada = 1 sinistro/s real.',
    load: { profile: 'step', baseRate: 4 },
    chaos: [],
    durationSec: 90,
    warmupSec: 10,
    seed: 507,
    targets: { p95Ms: 200, minSuccessRate: 0.99, budgetPerHour: 1100 },
    rules: ['database_present', 'no_client_to_db'],
    requiredKinds: ['messageQueue', 'llm', 'database'],
    reference: graph(
      [
        node('apiGateway', 'gw', 'API Gateway', 400, 130),
        // Sequential: the claim and its outbox row commit first; only then the
        // CDC stream sees the step. The editor cannot draw database → stream.
        node('server', 'intake', 'Abertura do sinistro', 400, 260, { replicas: 2, serviceTimeMs: 20, concurrency: 8, callMode: 'sequential' }),
        node('database', 'claims', 'Estado do workflow + outbox', 150, 390, { writeFraction: 0.6 }),
        node('eventStream', 'outbox', 'Relay do outbox (CDC)', 400, 390, { partitions: 3, perPartitionRate: 100 }),
        node('messageQueue', 'steps', 'Fila de etapas', 650, 390, { maxQueue: 100000, dequeueRate: 100 }),
        node('server', 'workers', 'Workers do fluxo', 650, 520, { variant: 'worker', serviceTimeMs: 50, concurrency: 16, replicas: 4, timeoutMs: 60000, callMode: 'sequential' }),
        node('llm', 'extract', 'LLM (extração)', 500, 650, { inputTokens: 6000, outputTokens: 500, tpmLimit: 10_000_000, timeoutMs: 60000 }),
        node('objectStorage', 'docs', 'Documentos', 800, 650),
      ],
      [['users', 'gw'], ['gw', 'intake'], ['intake', 'claims'], ['intake', 'outbox'], ['outbox', 'steps'], ['steps', 'workers'], ['workers', 'docs'], ['workers', 'extract']],
    ),
    referenceNotes:
      'A abertura grava o sinistro e a primeira etapa pendente (outbox) na mesma transação e devolve o protocolo na hora. Um relay lê o log do banco (CDC) e publica a etapa na fila; os workers leem os documentos e chamam o LLM fora do caminho da requisição. O editor não liga o banco ao stream, por isso a abertura chama os dois em sequência: primeiro o commit, depois o stream.',
  },

  'ia-pesquisa-multi-agente': {
    scale: '1 req/s simulada = 1 pesquisa/s real.',
    load: { profile: 'constant', baseRate: 1 },
    chaos: [
      { type: 'latencyInjection', kind: 'externalDependency', pick: 'all', startSec: 40, durationSec: 20, magnitude: 3, description: 'A busca na web fica 3× mais lenta entre 40 s e 60 s.' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 508,
    targets: { p95Ms: 60000, minSuccessRate: 0.98, budgetPerHour: 500 },
    requiredKinds: ['llm', 'externalDependency'],
    reference: graph(
      [
        node('server', 'lead', 'Agente líder', 400, 130, { serviceTimeMs: 10, replicas: 2, concurrency: 16, timeoutMs: 120000, callMode: 'sequential' }),
        node('llm', 'planner', 'LLM (plano)', 150, 260, { inputTokens: 2000, outputTokens: 400, timeoutMs: 60000 }),
        node('server', 'workers', 'Subagentes em paralelo', 400, 260, { serviceTimeMs: 10, replicas: 4, concurrency: 16, timeoutMs: 60000, callMode: 'parallel' }),
        node('llm', 'writer', 'LLM (síntese)', 650, 260, { inputTokens: 12000, outputTokens: 1500, tpmLimit: 10_000_000, timeoutMs: 90000 }),
        node('externalDependency', 'web', 'Busca na web', 250, 390, { concurrency: 128, timeoutMs: 10000 }),
        node('llm', 'reader', 'LLM (leitura)', 550, 390, { inputTokens: 6000, outputTokens: 300, tpmLimit: 10_000_000, timeoutMs: 60000 }),
      ],
      [['users', 'lead'], ['lead', 'planner'], ['lead', 'workers'], ['lead', 'writer'], ['workers', 'web'], ['workers', 'reader']],
    ),
    referenceNotes:
      'O líder planeja, dispara subagentes em paralelo (busca e leitura) e sintetiza no fim. O paralelismo mantém o tempo total perto do subagente mais lento, não da soma.',
  },

  'ia-plataforma-execucao-duravel-agentes': {
    scale: '1 req/s simulada = 1 execução iniciada/s real.',
    load: { profile: 'ramp', baseRate: 20 },
    chaos: [
      { type: 'killNode', kind: 'server', pick: 'one', startSec: 50, durationSec: 15, description: 'Um dos serviços cai entre 50 s e 65 s (o primeiro em ordem de id).' },
    ],
    durationSec: 90,
    warmupSec: 10,
    seed: 509,
    targets: { p95Ms: 150, minSuccessRate: 0.98, budgetPerHour: 1800 },
    requiredKinds: ['eventStream', 'replicatedDb', 'llm'],
    reference: graph(
      [
        node('loadBalancer', 'lb', 'Load Balancer', 400, 130, { retry: { maxRetries: 4, backoffBaseMs: 10, jitter: true } }),
        node('server', 'a-api-1', 'API de execução 1', 250, 260, { replicas: 2, serviceTimeMs: 10, concurrency: 16, callMode: 'parallel' }),
        node('server', 'a-api-2', 'API de execução 2', 550, 260, { replicas: 2, serviceTimeMs: 10, concurrency: 16, callMode: 'parallel' }),
        node('replicatedDb', 'history', 'Histórico de eventos', 250, 390, { concurrency: 32, writeFraction: 0.8 }),
        node('eventStream', 'tasks', 'Tarefas', 550, 390, { partitions: 6, perPartitionRate: 100 }),
        node('server', 'b-workers', 'Workers', 550, 520, { variant: 'worker', serviceTimeMs: 20, concurrency: 32, replicas: 4, timeoutMs: 60000 }),
        node('llm', 'llm', 'LLM', 550, 650, { inputTokens: 3000, outputTokens: 300, tpmLimit: 10_000_000, timeoutMs: 60000 }),
      ],
      [['users', 'lb'], ['lb', 'a-api-1'], ['lb', 'a-api-2'], ['a-api-1', 'history'], ['a-api-2', 'history'], ['a-api-1', 'tasks'], ['a-api-2', 'tasks'], ['tasks', 'b-workers'], ['b-workers', 'llm']],
    ),
    referenceNotes:
      'Cada passo vira evento num histórico replicado e as tarefas seguem por um stream: se um serviço cai, o balanceador repete no outro e os workers retomam do histórico, sem refazer chamadas ao LLM.',
  },
};
