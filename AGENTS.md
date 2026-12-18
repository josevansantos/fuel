# AGENTS.md — como trabalhar no Fuel

Este arquivo vale para pessoas e para agentes de código. Ele diz **como** trabalhar aqui. O resto está em outros documentos:

- **Termos e regras do domínio:** [DOCS.md](DOCS.md). Use os nomes de lá no código, nos testes e nas mensagens.
- **Estrutura de pastas e fluxo de dados:** [ARCHITECTURE.md](ARCHITECTURE.md).
- **Deploy no UNO:** [UNO.md](UNO.md).

## O que é o projeto

Fuel é um treino de System Design em três passos: **desafio → desenho → simulação**. O usuário lê um desafio, desenha a arquitetura no simulador e avalia o desenho contra as metas do desafio.

O projeto não tem conteúdo teórico, login nem integração com LLM. Ele funciona sem internet: um container serve tudo e os dados ficam num SQLite em volume.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm install` | Instala as dependências (Node 22.22.2+ ou 24.15+, mínimo do jsdom dos testes; o container usa o 26). |
| `npm run dev` + `npm run dev:api` | Front com Vite (porta 5173) e API de desenvolvimento (porta 3001, banco em `./data/fuel.db`). |
| `npm test` | Todos os testes unitários e de integração (vitest). |
| `FC_SEED=<n> FC_RUNS=<n> npx vitest run src/simulator/engine/__tests__/properties.test.ts` | Procura mais longe por desenhos que quebrem os invariantes do motor (a suíte normal usa uma seed fixa). Um desenho encontrado vira um teste comum. |
| `npm run typecheck` | TypeScript do front e do servidor. |
| `npm run lint` | oxlint com as regras de `.oxlintrc.json`: só as que apontam prováveis defeitos, não estilo. Avisos também reprovam. |
| `npm run build` | Build de produção do front em `dist/`. |
| `npm start` | Servidor de produção (API + SPA) na porta 3000. |
| `npm run backup -- <destino.db>` | Cópia consistente do banco com o app no ar. |
| `npm run test:e2e` | Faz o build e roda os testes Playwright contra o servidor de produção, com banco descartável (`data/e2e.db`). Sem o Chromium do Playwright instalado, use `PW_CHANNEL=chrome npm run test:e2e` para usar o Google Chrome da máquina. |
| `docker compose up --build` | Sobe o container como no UNO, com o volume `fuel_data`. |

## Regras de engenharia

### Testes

1. **Nunca altere nem apague um teste existente sem necessidade.** Um teste que falha mostra que o comportamento mudou: primeiro decida se a mudança é intencional.
   - Se for, ajuste o teste e explique o motivo no commit.
   - Se não for, corrija o código.
2. **Os goldens do motor** (`src/simulator/engine/__fixtures__`) só mudam quando a mudança de comportamento do motor for intencional e estiver descrita no commit.
3. **Todo bug corrigido ganha um teste** que falhava antes da correção.
4. **A calibração dos desafios** (`src/challenges/__tests__/calibration.test.ts`) garante que cada referência passa, que o desenho ingênuo reprova e que a referência cabe nos limites do editor. Se ela quebrar, recalibre a especificação do desafio. Não afrouxe o teste.
5. Teste comportamento, não detalhe de implementação: prefira papéis e rótulos acessíveis (`getByRole`) a seletores CSS.

### Antes de cada commit

1. Rode `npm run lint`, `npm run typecheck` e `npm test`. Os três precisam passar.
2. Mudou tela ou fluxo? Rode também `npm run build` e `npm run test:e2e`.
3. Mudou estrutura de pastas, fluxo de dados ou termo de domínio? Atualize ARCHITECTURE.md ou DOCS.md **no mesmo commit**. O teste `tests/docs.test.ts` cobra parte disso.
4. Faça um commit por mudança coerente, com mensagem que diga o porquê.
5. A CI (`.github/workflows/ci.yml`) roda lint, typecheck, testes e build em todo PR e em cada push na `main`. Ela não roda os testes e2e: eles continuam por sua conta (item 2).
6. Nunca commite `data/`, `.env` ou bancos SQLite (`*.db`, `*.db-wal`, `*.db-shm`).

### Código

1. **O motor é puro.** `src/simulator/engine` não importa React, DOM nem I/O, e é determinístico por seed: o mesmo desenho com a mesma seed dá sempre o mesmo resultado.
2. **Campo novo em componente:** entra em `engine/types.ts` e também no zod de `engine/designSchema.ts`. Sem o schema, o campo é descartado ao salvar e ao importar.
3. **Tipo novo de componente (`NodeKind`):** precisa passar em `kindCoverage.test.ts` (catálogo, rótulos pt, custo, schema) e aparecer em DOCS.md.
4. **Valide na fronteira.** A API valida todo desenho com `validateDesignPayload`, o mesmo schema do front. Nada inválido chega ao banco.
5. **Sem rede em runtime:** nada de CDN, fontes remotas ou chamadas externas. Fontes e assets vão no bundle.
6. **Sem LLM:** a avaliação é numérica (metas), não textual.
7. **Desafio é conteúdo versionado.** Para mudar enunciado, metas ou referência, edite `src/challenges/` e rode a calibração. A mudança pode mudar um veredito (carga, meta, falha, limite, regra ou o que a avaliação conta)? Suba `version` na especificação do desafio, para que aprovações antigas apareçam como de versão anterior. Mudou a referência? Atualize a justificativa em `src/challenges/rationale/` no mesmo commit: `rationale.test.ts` cobra que cada componente esteja explicado.
8. Interface em português do Brasil. As chaves `editor.*` vêm do dinamos e ficam como estão, para não reescrever os `t()`.

### Banco de dados

1. Esquema só por migration nova em `server/migrations/NNNN_nome.sql`. Nunca edite uma migration já aplicada.
2. Migrations precisam funcionar com dois processos no mesmo arquivo por alguns segundos (deploy no UNO): sem `DROP` destrutivo sem cópia antes.

## Responsabilidades

| Área | Responsável por | Arquivos |
| --- | --- | --- |
| Motor de simulação | Fluxo, filas, latência, custo, determinismo | `src/simulator/engine/` |
| Editor | Canvas, paleta, inspetor, modo desafio | `src/simulator/SimulatorEditor.tsx`, `src/simulator/ui/` |
| Desafios | Enunciados, cenários, metas, referências | `src/challenges/` |
| Avaliação | Rodar o cenário e comparar com as metas | `src/evaluation/` |
| Telas | Lista, desafio, simulador livre | `src/pages/`, `src/challenge-ui/`, `src/app/` |
| Persistência no front | Autosave com rascunho local | `src/persistence/`, `src/api/` |
| API e banco | Rotas, validação, SQLite, migrations | `server/` |
| Entrega | CI, container, volume, UNO | `.github/workflows/`, `Dockerfile`, `compose.yaml`, `UNO.md` |
