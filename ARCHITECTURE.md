# ARCHITECTURE.md — estrutura e fluxo

Este documento descreve como o Fuel é montado: as pastas, os limites entre módulos e o caminho dos dados. Termos de domínio estão em [DOCS.md](DOCS.md); regras de trabalho, em [AGENTS.md](AGENTS.md).

## Visão geral

O Fuel roda num **container Node 26** (LTS ativo):

- o **Hono** serve o SPA (React + Vite) e a API em `/api`;
- os dados do usuário ficam num **SQLite** (`better-sqlite3`) em `/data/fuel.db`, no modo WAL;
- os desafios são **código estático**: o banco guarda só tentativas, avaliações e desenhos livres;
- nada depende de internet depois do build.

```
navegador ──► Hono (porta 3000)
               ├─ /api/*  → server/app.ts → SQLite (/data/fuel.db)
               └─ /*      → dist/ (SPA; index.html revalidado, /assets/* imutável)
```

## Diretórios

```
fuel/
├── index.html              Página única do SPA (pt-BR, tema escuro)
├── public/                 Arquivos servidos como estão (favicon)
├── src/
│   ├── main.tsx            Entrada do front: fontes, CSS, i18n, router
│   ├── i18n.ts             i18next só com pt (chaves editor.* herdadas do dinamos)
│   ├── fonts.ts            Fontes empacotadas (@fontsource), sem CDN
│   ├── index.css           Tailwind 4 (tema em @theme, sem tailwind.config) + tema escuro do React Flow
│   ├── app/                Layout (cabeçalho, navegação) e rotas
│   ├── pages/              Telas: lista de desafios, desafio, entrevista simulada (início e sessão), simulador livre, 404; formatação
│   ├── challenge-ui/       Partes da tela de desafio: enunciado e metas, resultado, histórico, referência e sua justificativa
│   ├── interview-ui/       Partes da entrevista: barra de etapas com cronômetro, formulário de estimativas, resultado
│   ├── sandbox-ui/         Partes do simulador livre: diálogos de compartilhar e de desafios
│   ├── challenges/         Catálogo de desafios
│   │   ├── content/        Enunciados, por trilha (os do dinamos gerados uma vez a partir das migrations; fix.ts, os "Conserte")
│   │   ├── simulations/    Cenário, metas e referência de cada desafio
│   │   ├── rationale/      Justificativa de cada referência: contas, decisões, prós e contras
│   │   ├── graph.ts        node/graph, starter, resolveChaos, applyLimits, toChallengeDesign, requiredKindsOf
│   │   ├── scale.ts        pico simulado e texto da escala
│   │   └── index.ts        CHALLENGES (conteúdo + simulação + justificativa), getChallenge, TRACKS
│   ├── evaluation/         Avaliação determinística de um desenho contra as metas
│   ├── interview/          Entrevista simulada: etapas com prazo (função pura do relógio), sorteio, nota da estimativa, aprofundamentos, resumo da sessão
│   ├── simulator/          Simulador (copiado do dinamos)
│   │   ├── engine/         Motor puro: fluxo, filas, latência, custo, schema, goldens
│   │   ├── ui/             Paleta, nós, grupos (região/subrede), aresta com fluxo animado, inspetor, painéis, barra de controles (execução, velocidade, carga, semente, nota), barra de cenário, layout
│   │   └── SimulatorEditor.tsx  Editor (canvas + controles), com modo desafio
│   ├── api/                Cliente HTTP e tipos de transporte
│   ├── persistence/        Autosave com rascunho, fila de avaliações pendentes no localStorage e link de compartilhamento
│   ├── a11y/               Overlay e diálogo acessíveis usados pelo editor e pelo simulador livre
│   ├── hooks/              Breakpoints (layout de toque)
│   └── locales/pt/         Textos do editor em português
├── server/
│   ├── index.ts            Produção: API + SPA na porta 3000, banco em FUEL_DB_PATH
│   ├── dev.ts              Desenvolvimento: só a API na porta 3001
│   ├── app.ts              Rotas /api, validação, erros
│   ├── db.ts               Abertura do SQLite (WAL, busy_timeout) e migrations
│   ├── migrations/         Esquema em SQL, aplicado em ordem uma vez
│   ├── backup.ts           Cópia consistente do banco com o app no ar (npm run backup)
│   └── lib/spaStatic.ts    Arquivos do SPA com Cache-Control
├── e2e/                    Testes Playwright do fluxo completo (playwright.config.ts sobe o servidor)
├── tests/                  Testes de projeto (documentação em dia)
├── docs/images/            Telas do app usadas no README
├── .github/workflows/      CI: lint, tipos, testes e build em todo PR e na main
├── .oxlintrc.json          Regras do lint (oxlint)
├── Dockerfile, compose.yaml  Container e volume
└── AGENTS.md, DOCS.md, ARCHITECTURE.md, UNO.md
```

## Limites entre módulos

| Módulo | Pode importar | Não pode importar |
| --- | --- | --- |
| `simulator/engine` | só ele mesmo | React, DOM, `fetch`, `server/` |
| `challenges`, `evaluation`, `interview` | `simulator/engine`, tipos de `simulator/ui/persistence` (`interview` também `challenges` e `evaluation`) | React, `api/`, `server/` |
| `simulator/ui`, `SimulatorEditor` | `engine`, `a11y`, `hooks`, i18n | `challenges`, `api/`, `server/` |
| `pages`, `challenge-ui`, `interview-ui`, `sandbox-ui` | tudo do front | `server/` |
| `server/` | `engine/designSchema`, `challenges` (para validar ids), `interview` (banco de problemas, aprofundamentos e etapas) | React, `pages`, `simulator/ui` |

O editor não conhece desafios. Ele recebe o modo desafio pela prop `challenge` e avisa as mudanças por `onDesignChange`. A interface não fala com o banco: tudo passa pela API.

## Fluxo de dados

### 1. Abrir um desafio (`/desafios/:id`)

1. `ChallengePage` pega o desafio em `getChallenge(id)`.
2. Busca a tentativa salva (`GET /api/attempts/:id`). Envia as avaliações pendentes deste desafio e depois busca o histórico (`GET /api/attempts/:id/evaluations`).
3. `newerDesign` escolhe entre a cópia do servidor e um rascunho local mais novo.
4. Se não há nenhuma das duas, usa `starterDesign`: só o cliente travado ou, num desafio "Conserte", o desenho quebrado (`starter`).
5. `toChallengeDesign` normaliza o desenho: carga, seed, perfil e caos sempre vêm do desafio. Os grupos do desenho salvo são mantidos.
6. `SimulatorEditor` monta com `initialDesign` e `challenge`:
   - o cliente fica travado;
   - a barra de cenário e a importação ficam escondidas;
   - a taxa de falha e a forma da latência ficam travadas.

### 2. Desenhar e salvar

1. Cada mudança de conteúdo no canvas chega a `onDesignChange`. Grupos fazem parte do desenho: no canvas são nós `canvasGroup` no começo da lista, com os componentes de dentro em posição relativa (`parentNode`); `canvasToDesignParts` e `designToCanvasNodes` (`simulator/ui/groups.ts`) convertem para o desenho, onde as posições são absolutas. O editor entrega ao motor só os componentes (`componentNodes`). A comparação é por JSON. A animação das arestas não muda o desenho: cada quadro da simulação vai para `MetricsContext` (`metrics` dos nós e `edgeFlow` das arestas), e `SimNode` e `FlowEdge` leem dali.
2. A página recalcula o caos para o novo desenho (`resolveChaos`, por tipo de componente) e o devolve ao editor sem reiniciar a simulação.
3. `useAutosave` grava o rascunho no `localStorage` e, 800 ms depois, chama `PUT /api/attempts/:id`.
4. A API valida com `validateDesignPayload` e faz upsert em `attempts`.
5. Se a chamada falhar, o status vira "sem conexão" e o envio é repetido a cada 15 s.

### 3. Avaliar

1. **Avaliar** chama `evaluateDesignAsync(sim, design)`.
2. `Evaluation` normaliza o desenho (`toChallengeDesign`) e cria um `Simulator` com a seed do desafio.
3. Roda `durationSec` ticks em blocos de 10, liberando a tela entre os blocos.
4. Depois do aquecimento, acumula oferecido, concluído, p95 por segundo, custo e gargalos.
5. Compara com as metas e calcula as verificações estruturais (`evaluateCompliance` e `requiredKinds`).
6. `EvaluationPanel` mostra meta por meta, a história da execução ("Por que aconteceu", `explainRun`) e os gráficos por segundo: p95, sucesso, custo e, quando o desafio tem meta de entrega, a entrega assíncrona. Os gatilhos do cenário (pico, falhas programadas) aparecem como faixas nos gráficos, e os gargalos são destacados no canvas.
7. O resumo (hash do desenho, resultado, métricas, versão do desafio e o desenho) entra na fila de avaliações pendentes no `localStorage` (`usePendingEvaluations`, em `src/persistence/pendingEvaluations.ts`) e vai para `POST /api/attempts/:id/evaluations`. Só sai da fila depois que a API grava. Cada item leva um `clientId`, e a API ignora o reenvio de um `clientId` já gravado: se a resposta se perde (por exemplo, a página recarrega no meio do envio), o reenvio não duplica a avaliação.
8. Se a API falhar, a avaliação aparece no histórico como "aguardando envio" e o envio é repetido a cada 15 s. Ao abrir a página do desafio ou a lista, o que ficou pendente é enviado antes de carregar o histórico e o progresso.

`EvaluationHistory` mostra as avaliações anteriores, inclusive as pendentes. Ela aparece dentro do resultado depois de uma avaliação e sozinha ao reabrir o desafio.

### 4. Lista e progresso (`/`)

Antes de buscar o progresso, a lista envia as avaliações pendentes de todos os desafios. `GET /api/progress` junta `attempts` e `evaluations` por desafio. Um desafio aparece como aprovado se alguma avaliação passou, ou como em andamento se tem tentativa ou avaliação.

### 5. Simulador livre (`/simulador`)

O editor abre sem `challenge`, com todos os controles. O desenho não salvo fica no `localStorage`. **Salvar** cria um registro em `sandbox_designs` (`POST /api/sandbox`). Daí em diante, o autosave usa `PUT /api/sandbox/:id`.

**Compartilhar** gera um link com o desenho comprimido no fragmento da URL (`shareUrl`), sem passar pela API. Ao carregar `/simulador#desenho=…` ou colar o link na mesma aba, `SandboxPage` tira o fragmento do endereço, descomprime com limite de tamanho, valida (`designFromHash`) e abre o desenho como não salvo. Se há um desenho não salvo, pergunta antes de substituir.

### 6. Entrevista simulada (`/entrevista`, `/entrevista/:id`)

1. `InterviewPage` lista as entrevistas (`GET /api/interviews`) e o progresso, sorteia um problema com `drawChallenge` (evitando os das últimas 5 sessões) e cria a sessão com `startClock(Date.now())` (`POST /api/interviews`). O servidor escolhe o aprofundamento.
2. `InterviewSessionPage` lê o relógio do navegador a cada 250 ms. A cada leitura, `catchUp` encerra as etapas cujo prazo passou; "Avançar" chama `advance`. Cada troca de etapa grava o relógio com tudo o que foi digitado até ali (`PUT /api/interviews/:id`), sem esperar o autosave.
3. Requisitos e estimativas mostram a ficha sem a escala (`hideScale`), que entregaria a resposta. O desenho usa o editor em modo desafio, sem "Avaliar", e o autosave (`useAutosave`, chave `interview:<id>:design`) grava o desenho da etapa.
4. Ao entrar no aprofundamento, o desenho da etapa de desenho fica congelado e o editor passa a editar uma cópia no cenário do aprofundamento (`applyFollowUp`), que a simulação ao vivo já roda.
5. No resultado, o navegador avalia o desenho no cenário do desafio e a cópia no do aprofundamento, calcula a nota da estimativa e grava tudo com `status: 'finished'`. A solução de referência só aparece aqui.
6. "Encerrar entrevista" grava `status: 'abandoned'`. Uma entrevista encerrada não muda mais (409).

## Ciclo de um tick do motor

`Simulator.tick()` em `src/simulator/engine/simulator.ts`:

1. **`applyChaosAndLoad`:** aplica o multiplicador do perfil de carga aos clientes e o caos ativo aos componentes:
   - `killNode` e `partition` levam a taxa de falha a 1;
   - `latencyInjection` multiplica o tempo de serviço.
2. **`resolveDerived`** (`aiModels.ts`): converte os parâmetros de IA (tokens, TPM, HNSW) em campos de capacidade.
3. **`buildTopology` + `solveFlow`** (`topology.ts`, `fluidSolver.ts`): calcula o fluxo médio em regime (M/M/c) com chegada, utilização, filas, descartes, retries, modos de chamada e brokers. Cada tick parte do estado de falhas do anterior (`lastEffFail`). Arestas assíncronas (chamada sem espera, CDC, replicação) levam fluxo, mas ficam fora da falha de quem chama. `deliveryFlows` mede o que o trabalho assíncrono entrega.
4. **Breakers e autoscalers:** são atualizados com o resultado.
5. **`traceLatency`** (`latencyTracer.ts`): Monte Carlo com 2.000 amostras por tick dá o p50, p95 e p99 por componente e do sistema, e o p95 da entrada nos brokers até o fim do trabalho dos consumidores.
6. **Métricas e custo:** `systemMetrics` mais `costModel.ts` dão o custo/h. Os avisos incluem `BOTTLENECK:` e `NOT_CONVERGED`.

O gerador aleatório (`rng.ts`) é semeado pela seed, então o resultado é determinístico.

## Banco de dados

`server/db.ts` abre o arquivo e configura:

- `journal_mode = WAL`;
- `busy_timeout = 5000`;
- `foreign_keys = ON`.

Depois aplica cada arquivo de `server/migrations/` em ordem de nome e registra em `schema_migrations`.

| Tabela | Conteúdo |
| --- | --- |
| `attempts` | `challenge_id` (PK), `design` (JSON do DesignV2), `updated_at` |
| `evaluations` | `id`, `challenge_id`, `design_hash`, `passed`, `metrics` (JSON), `created_at`, `client_id` (único por desafio quando presente) |
| `sandbox_designs` | `id`, `title`, `design` (JSON), `updated_at` |
| `interview_sessions` | `id`, `challenge_id`, `challenge_version`, `follow_up` (JSON, escolhido pelo servidor), `status` (`active`, `finished`, `abandoned`), `clock` (JSON com os prazos absolutos do navegador), `estimates` (JSON), `design` e `deep_design` (JSON validado), `result` (JSON), `created_at`, `updated_at` |
| `schema_migrations` | `name`, `applied_at` |

## API

| Método e rota | O que faz |
| --- | --- |
| `GET /api/health` | Checagem de saúde (usada pelo HEALTHCHECK do container). |
| `GET /api/attempts/:id` | Tentativa salva; 404 se ainda não existe. |
| `PUT /api/attempts/:id` | Salva a tentativa (`{ design }`, validado). |
| `GET /api/attempts/:id/evaluations` | Últimas 50 avaliações, das mais novas para as mais antigas. |
| `POST /api/attempts/:id/evaluations` | Registra uma avaliação (`{ designHash, passed, metrics, clientId? }`). Com um `clientId` já gravado, devolve a avaliação existente com 200 em vez de duplicar. |
| `GET /api/progress` | Status de cada desafio com tentativa ou avaliação. |
| `GET /api/sandbox`, `POST /api/sandbox` | Lista e cria desenhos livres. |
| `GET`/`PUT`/`DELETE /api/sandbox/:id` | Abre, atualiza ou apaga um desenho livre. |
| `GET /api/interviews`, `POST /api/interviews` | Lista as últimas 50 entrevistas e começa uma (`{ challengeId, clock }`). Só aceita problemas do banco da entrevista (sem os "Conserte"); o aprofundamento vem da tabela do servidor, não do cliente. |
| `GET`/`PUT /api/interviews/:id` | Abre ou atualiza uma entrevista: só os campos enviados mudam, e os desenhos são validados. Uma entrevista encerrada ou abandonada recebe 409. |

Corpos acima de 600 KB recebem 413. Um desafio desconhecido recebe 404. Desenhos inválidos recebem 400 e nunca são gravados.

## Servidor e cache do SPA

`server/lib/spaStatic.ts` serve `dist/`:

- `/assets/*` (com hash no nome) recebe `Cache-Control: public, max-age=31536000, immutable`;
- o `index.html` e os outros arquivos são revalidados a cada visita, para que um redeploy não deixe o navegador preso a bundles antigos;
- um bundle inexistente em `/assets/` recebe 404, e não o `index.html`;
- qualquer outra rota recebe o `index.html` (rotas do cliente).

## Empacotamento

O `Dockerfile` tem dois estágios:

1. **build:** `npm ci`, que compila o `better-sqlite3`, e depois `vite build`;
2. **runtime:** `node:26-bookworm-slim` com `node_modules` de produção, `dist/`, `server/` e `src/` (o servidor importa o schema e o catálogo de desafios). O `tsx` executa o TypeScript.

O container:

- declara `VOLUME /data` e usa `FUEL_DB_PATH=/data/fuel.db`;
- escuta em `PORT=3000`;
- tem `HEALTHCHECK` em `/api/health`;
- só usa rede no build.

O `compose.yaml` monta o volume `fuel_data` e publica a porta em `127.0.0.1:3000`. O deploy no UNO está em [UNO.md](UNO.md).
