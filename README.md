# Fuel

Treino de System Design em três passos: **desafio → desenho → simulação**. Você lê um desafio, desenha a arquitetura no simulador e avalia o desenho contra as metas de latência, taxa de sucesso e custo.

O Fuel não tem login e funciona sem internet depois de instalado. Os dados ficam num arquivo SQLite na sua máquina.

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
