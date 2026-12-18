# Fuel

[![CI](https://github.com/josevansantos/fuel/actions/workflows/ci.yml/badge.svg)](https://github.com/josevansantos/fuel/actions/workflows/ci.yml)

Treino de System Design em três passos: **desafio → desenho → simulação**. Você lê um desafio, desenha a arquitetura no simulador e avalia o desenho contra as metas de latência, taxa de sucesso e custo.

![Simulador com uma arquitetura em execução: cada componente mostra tráfego, latência e uso, e abaixo aparecem latência, tráfego, erros e saturação do sistema](docs/images/simulador.png)

O Fuel não tem login e funciona sem internet depois de instalado. Os dados ficam num arquivo SQLite na sua máquina.

Para usar, vá direto a [Rodar localmente](#rodar-localmente): com Docker é um comando só.

## Como funciona

### 1. Leia o desafio

Cada desafio traz o enunciado, os requisitos, o cenário de carga e as metas que o desenho precisa cumprir.

![Desafio do encurtador de URL, com enunciado e requisitos à esquerda, cenário e metas à direita](docs/images/desafio.png)

### 2. Desenhe a arquitetura

Arraste os componentes para o canvas, conecte-os e ajuste réplicas, concorrência, cache e outros parâmetros. Ao executar, o tráfego passa pelas conexões e cada componente mostra vazão, latência e uso. O desenho é salvo sozinho.

### 3. Avalie o desenho

A avaliação roda o cenário do desafio e compara o resultado com as metas. Quando o desenho reprova, ela mostra o que aconteceu, segundo a segundo.

![Avaliação reprovada: a latência e a taxa de sucesso falham durante um pico de carga, e uma linha do tempo explica a causa](docs/images/avaliacao.png)

A avaliação é numérica e determinística: o mesmo desenho dá sempre o mesmo resultado. Cada desafio também tem uma solução de referência, com as contas, as decisões, os prós e os contras.

## O que tem no Fuel

**42 desafios em quatro trilhas**

| Trilha | Desafios | O que você treina |
| --- | --- | --- |
| Fundamentos | 18 | Problemas clássicos, do encurtador de URL ao agregador de cliques. |
| Entrevista | 12 | Problemas por senioridade, de pleno a staff. |
| Sistemas de IA | 9 | RAG, agentes e fluxos agênticos. |
| Conserte | 3 | Sistemas em produção que falham: você parte de um desenho que reprova. |

![Lista de desafios, com trilhas, filtro por andamento e dificuldade](docs/images/desafios.png)

**Entrevista simulada**

O Fuel sorteia um problema e controla o tempo de cada etapa: requisitos (5 min), estimativas (5 min), desenho (25 min) e aprofundamento (10 min). O resultado sai no fim.

![Entrevista simulada na etapa de requisitos, com o cronômetro correndo](docs/images/entrevista.png)

**Simulador livre**

Para experimentar sem desafio. Você escolhe a carga, injeta falhas, vê uma estimativa didática do custo na AWS ou no Google Cloud e salva seus desenhos. Dá para compartilhar um desenho por link, com quem acessa o mesmo Fuel, ou por arquivo `.din`.

## Rodar localmente

Comece clonando o repositório:

```bash
git clone https://github.com/josevansantos/fuel.git
cd fuel
```

Depois escolha um dos caminhos:

- **Docker**, para só usar o app;
- **Node**, para mexer no código.

### Com Docker

Você precisa do Docker com o Compose.

```bash
docker compose up --build
```

Abra http://localhost:3000. Os dados ficam no volume `fuel_data`: `docker compose down` mantém o volume, e `docker compose down -v` **apaga** os dados.

### Com Node

Use o Node 26, a mesma versão do container. O projeto também aceita o 22.22.2+ (na linha 22) e o 24.15 ou mais novo. Instale as dependências:

```bash
npm install
```

O modo de desenvolvimento usa dois processos, cada um num terminal.

Terminal 1, a API (porta 3001):

```bash
npm run dev:api
```

Terminal 2, o front com Vite (porta 5173):

```bash
npm run dev
```

Abra http://localhost:5173. O Vite repassa as chamadas de `/api` para a API, e as mudanças no código aparecem sem reiniciar nada.

O banco é criado sozinho em `./data/fuel.db`. Para começar do zero, pare a API e apague `data/fuel.db`, `data/fuel.db-wal` e `data/fuel.db-shm`.

### Versão de produção sem Docker

Um processo só serve a API e o front, na porta 3000:

```bash
npm run build
FUEL_DB_PATH=./data/fuel.db npm start
```

Sem `FUEL_DB_PATH`, o servidor usa `/data/fuel.db`, o caminho do volume no container, que normalmente não existe na sua máquina. Esse servidor também aceita conexões de outros computadores da rede, e o Fuel não tem login.

## Configuração

Nenhuma variável é obrigatória no Docker nem no modo de desenvolvimento. Elas são lidas do ambiente; o projeto não carrega arquivo `.env`.

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `FUEL_DB_PATH` | `./data/fuel.db` em `dev:api`; `/data/fuel.db` em `start` e `backup` | Caminho do banco SQLite. |
| `PORT` | `3000` | Porta do `npm start`. |
| `API_PORT` | `3001` | Porta do `npm run dev:api`. |
| `API_PROXY_TARGET` | `http://127.0.0.1:3001` | Endereço da API para o Vite. Mude junto com `API_PORT`. |

Por exemplo, se a porta 3001 estiver ocupada:

```bash
API_PORT=3002 npm run dev:api
API_PROXY_TARGET=http://127.0.0.1:3002 npm run dev   # no outro terminal
```

## Testes

```bash
npm test            # unitários e de integração
npm run typecheck   # TypeScript do front e do servidor
npm run lint        # oxlint
npm run test:e2e    # build + Playwright, com banco descartável
```

O `test:e2e` precisa de um navegador. Instale o Chromium do Playwright uma vez, com `npx playwright install chromium`, ou use o Google Chrome da máquina, com `PW_CHANNEL=chrome npm run test:e2e`.

A CI roda lint, typecheck, testes e build em todo PR. Os testes e2e ficam de fora: rode-os na sua máquina quando mudar tela ou fluxo.

## Documentação

- [AGENTS.md](AGENTS.md): como trabalhar no projeto, comandos e regras antes de cada commit.
- [DOCS.md](DOCS.md): termos e regras do domínio.
- [ARCHITECTURE.md](ARCHITECTURE.md): estrutura de pastas e fluxo de dados.
- [UNO.md](UNO.md): deploy, atualização e backup num servidor com UNO.
