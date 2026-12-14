# Fuel no UNO

Como publicar o Fuel num servidor gerenciado pelo [UNO](https://github.com/josevansantos/uno) e como atualizá-lo depois. A estrutura do container está em [ARCHITECTURE.md](ARCHITECTURE.md#empacotamento).

**Pré-requisitos:**

- UNO instalado no servidor (`uno server set user@host` e depois `uno install`);
- um registro DNS `A` apontando o domínio para o servidor.

## Primeiro deploy

Na raiz deste repositório:

```bash
uno deploy --build . --name fuel --project fuel \
  --host fuel.seudominio.com --port 3000 \
  --volume fuel_data:/data \
  --stop-first \
  --basic-auth admin
```

O que cada flag garante:

- **`--volume fuel_data:/data`:** o banco SQLite (`/data/fuel.db`) fica no volume e sobrevive a deploys e reinícios.
- **`--stop-first`:** o UNO para o container antigo antes de subir o novo. Sem isso, os dois processos usam o mesmo arquivo SQLite durante a troca. O modo WAL e o `busy_timeout` toleram alguns segundos assim, mas o recomendado para SQLite é `--stop-first`. O custo são alguns segundos fora do ar a cada deploy.
- **`--basic-auth admin`:** o Fuel não tem login. O UNO pede uma senha e protege o site inteiro com ela.

Sem domínio, numa rede local, troque o `--host` por `--host <ip-do-servidor> --no-tls`.

Depois de subir, acompanhe os logs:

```bash
uno logs fuel -f
```

O log deve mostrar `Fuel em http://localhost:3000 (banco: /data/fuel.db)`. O container tem `HEALTHCHECK` em `/api/health`.

## Atualizar depois de uma mudança

Na raiz do repositório, com os testes passando (veja [AGENTS.md](AGENTS.md)):

```bash
uno deploy --build . --name fuel --stop-first
```

- Variáveis, domínio, volume, porta e Basic Auth continuam como estavam. Repita uma flag só para mudar o valor.
- As migrations novas (`server/migrations/`) rodam sozinhas na subida. Os dados continuam no volume `fuel_data`.

## Backup e restauração

Antes de um deploy que mude o esquema, faça um backup:

```bash
uno backup run fuel
uno backup list fuel
```

O UNO pausa o container enquanto copia o volume, então a cópia do SQLite é consistente. Para restaurar, use `uno restore <arquivo>` (o UNO pede confirmação antes de sobrescrever o volume).

Para uma cópia avulsa do banco com o app no ar, rode dentro do container:

```bash
npm run backup -- /data/fuel-copia.db
```

## Voltar uma versão

```bash
uno history fuel
uno rollback fuel
```

**Cuidado:** o rollback volta a imagem e a configuração, **não o volume**. Se a versão nova aplicou uma migration, o banco continua no esquema novo e a versão antiga pode não entendê-lo. Para voltar também os dados, restaure o backup feito antes do deploy.

## Rodar localmente igual ao UNO

```bash
docker compose up --build
```

Abra http://localhost:3000. Os dados ficam no volume `fuel_data` (`docker compose down` mantém o volume; `docker compose down -v` apaga).
