# DOCS.md — linguagem do domínio

Glossário do Fuel. Cada termo traz a definição usada no código e o arquivo onde ele vive. Use estes nomes em código, testes, commits e telas. Se um termo novo surgir, ele entra aqui no mesmo commit.

## Desafios

**Desafio** (`Challenge`, `src/challenges/types.ts`)
: Um problema de System Design. Junta duas partes:
  - o **conteúdo** (`ChallengeContent`, em `src/challenges/content/`);
  - a **especificação de simulação** (`ChallengeSimulation`, em `src/challenges/simulations/`).

  São 42 desafios: 18 de fundamentos, 12 de entrevista, 9 de IA e 3 "Conserte".

**Trilha** (`Track`: `core`, `interview`, `ai`, `fix`)
: Agrupa os desafios:
  - Fundamentos (`core`): problemas clássicos;
  - Entrevista (`interview`): por senioridade;
  - Sistemas de IA (`ai`): RAG, agentes e fluxos agênticos;
  - Conserte (`fix`): sistemas em produção que falham, cada um começando de um desenho que reprova (**desafio "Conserte"**).

**Nível** (`level`)
: Subgrupo dentro da trilha: a senioridade na trilha de entrevista ("Pleno → Sênior", "Sênior", "Sênior+ / Staff") e a etapa na trilha de IA. Os desafios de fundamentos e os "Conserte" não têm nível e são agrupados pela **dificuldade** (Fácil, Médio, Difícil).

**Enunciado** (`description`)
: O texto do problema, em parágrafos separados por linha em branco.

**Requisitos** (`requirements`)
: Os requisitos funcionais e de escala. Linhas que começam com `#` abrem uma seção. Veja `parseRequirements` em `src/challenge-ui/ChallengeBrief.tsx`.

**Escala do desafio** (`scale`, `ChallengeScale`)
: Quanto tráfego real cada req/s simulada representa. Ela existe porque o editor limita a carga e o tamanho dos componentes. Tem quatro partes:
  - `realPerSimulated`: unidades reais por req/s simulada, por exemplo 100;
  - `unit`: a unidade real, por exemplo "redirecionamentos/s";
  - `realPeak`: o pico real que o enunciado dá ou implica;
  - `peakSource`: de onde vem o pico, começando por "enunciado:", "estimativa:" ou "suposição:".

  O **pico simulado** é a carga base vezes o maior multiplicador do perfil depois do aquecimento (`simulatedPeak`, `src/challenges/scale.ts`). O teste `scale.test.ts` exige que pico simulado × `realPerSimulated` fique a até 20% de `realPeak`.

**Cenário**
: O que o desafio fixa e o usuário não muda:
  - carga;
  - perfil de carga;
  - falhas programadas;
  - limites externos;
  - seed;
  - duração.

**Carga** (`load.baseRate`, req/s)
: O tráfego que o cliente travado gera, antes do perfil.

**Perfil de carga** (`load.profile`, `LoadProfileType` em `engine/scenarios.ts`)
: Como a carga muda no tempo, multiplicando a carga base. Os perfis:
  - `constant`: 1×;
  - `ramp`: de 0,2× a 2× em 60 s;
  - `spike`: 4× entre 20 s e 30 s;
  - `diurnal`: senoide entre 0,3× e 1,7×, com período de 120 s;
  - `step`: +1× a cada 30 s.

**Cliente travado** (`STARTER_CLIENT_ID = 'users'`)
: A fonte de tráfego com que todo desafio começa. Não pode ser apagada nem reconfigurada. A avaliação sempre reaplica a carga do desafio sobre ela.

**Falha programada / caos** (`ChaosSpec` → `ChaosEvent`)
: Uma falha em hora marcada. Os tipos:
  - `killNode`: o componente rejeita tudo;
  - `partition`: tem o mesmo efeito de `killNode`;
  - `latencyInjection`: o tempo de serviço é multiplicado por `magnitude`.

  O alvo é escolhido por **tipo de componente**, porque cada desenho tem ids próprios:
  - `pick: 'all'` atinge todos os componentes do tipo;
  - `pick: 'one'` atinge só o primeiro em ordem de id, e redundância consegue sobreviver a ele.

  `resolveChaos` (`src/challenges/graph.ts`) converte a especificação em eventos do motor.

**Limite externo** (`limits`, `KindLimit`; `withKindLimits`, `src/simulator/engine/kindLimits.ts`)
: Uma restrição do mundo de fora que não é escolha do usuário. Pode fixar quatro campos:
  - `rateLimit`: a cota de um provedor, como 60 chamadas/min;
  - `skew`: quanto do tráfego de um `shardRouter` cai no shard mais quente, como o produto que viralizou;
  - `failureRate`: a fração de requisições que o mundo faz falhar, como transações que o banco aborta por conflito;
  - `serviceTimeMs`: quanto tempo leva o código de um sistema entregue como está, num desafio "Conserte" em que reescrever o código não é o conserto pedido.

  Vale para todo componente do tipo (`kind`) no desenho, inclusive os criados depois: `applyLimits` (`src/challenges/graph.ts`) impõe os campos na avaliação e o editor faz o mesmo no modo desafio, onde o inspetor mostra o campo travado, com uma nota (`limitedFields`). Um campo que o limite não cita continua do usuário. Aparece na ficha do desafio, junto das falhas programadas.

**Tempo de serviço fixo** (`FIXED_SERVICE_TIMES`, `src/challenges/fixedServiceTimes.ts`; `withFixedServiceTime`, `engine/fixedServiceTimes.ts`)
: Quanto o mundo de fora leva por requisição, em todo desafio: banco (`database`, `replicatedDb`) 15 ms, `nosqlDb` 4 ms (escrita 2 ms), `searchIndex` 15 ms (indexação 10 ms), `objectStorage` 50 ms, `embeddingModel` 40 ms e `externalDependency` 80 ms (150 ms na variante `notifications`, 300 ms na `paymentProvider`). Um banco maior roda mais consultas ao mesmo tempo, não deixa uma consulta mais rápida: para ganhar vazão, o desenho muda réplicas ou concorrência. `toChallengeDesign` aplica esses tempos na avaliação e ao abrir o desenho, e o editor os aplica e trava no inspetor (`serviceTimeFixed`). Os valores são os da paleta e os de todas as referências (`fixedServiceTimes.test.ts`). Serviço, cache, gateway, balanceador e broker continuam editáveis, porque quanto trabalho a aplicação faz é decisão do desenho; o LLM e o banco vetorial derivam a latência dos próprios parâmetros.

**Duração** (`durationSec`) e **aquecimento** (`warmupSec`)
: A avaliação roda `durationSec` segundos simulados. Os primeiros `warmupSec` ficam fora das metas, porque é quando as filas enchem e os autoscalers reagem.

**Versão do desafio** (`version` em `ChallengeSimulation`)
: Número inteiro, a partir de 1, que sobe sempre que uma mudança pode mudar um veredito: carga, meta, falha, limite, regra, referência que passa a exigir algo, ou o que a avaliação conta. Cada avaliação grava a versão em que rodou (`challenge_version`; nula nas gravadas antes das versões, que contam como versão anterior). Uma aprovação só vale para a versão atual: as outras aparecem como "versão anterior do desafio" no histórico e "Aprovado em versão anterior" na lista.

**Desafio "Conserte"** (`starter` em `ChallengeSimulation`)
: Um desafio que começa com um desenho que reprova, em vez de só o cliente. O usuário roda a simulação, descobre por que o desenho falha e conserta. Os tipos de componente do desenho inicial passam a ser exigidos com tráfego (`requiredKindsOf`): dá para mudar a configuração e acrescentar peças, mas não trocar o sistema por outro. "Recomeçar" volta ao desenho inicial. A calibração cobra que o desenho inicial reprove numa meta e que a referência passe. A ficha avisa que o desafio começa quebrado.

**Seed** (`seed`)
: Semente do gerador aleatório. Ela torna a avaliação determinística. No editor, o botão ao lado da semente repete a execução do início (mesmo desenho e mesma semente dão a mesma simulação).

## Metas e avaliação

**Meta** (`ChallengeTargets`)
: Um limite que o desenho precisa cumprir. As metas:
  - `p95Ms`: latência p95 máxima, em ms;
  - `minSuccessRate`: taxa de sucesso mínima, de 0 a 1;
  - `budgetPerHour`: custo médio máximo, em US$/h (opcional);
  - `minDeliveryRate`: fração mínima de **entrega assíncrona** depois do aquecimento, de 0 a 1 (opcional);
  - `deliveryP95Ms`: p95 máximo até a entrega, em ms (opcional).

**Entrega assíncrona** (`deliveryAttempted`, `deliveryOk`, `deliveryP95` em `SystemMetrics`; `deliveryFlows` em `fluidSolver.ts`)
: O que acontece depois que o produtor recebe a resposta, e que a taxa de sucesso não vê. Conta as mensagens que cada fila ou stream recebeu (as recusadas na entrada contam como perdidas) e quantas terminaram o trabalho dos consumidores, contando cada grupo de consumidores de um stream. Conta também as chamadas assíncronas a serviços que falham. O p95 até a entrega vai da entrada no broker ao fim do trabalho dos consumidores. Sem trabalho assíncrono, a entrega é 1 e o p95 é 0.

**Regras de arquitetura** (`rules`, `ComplianceRuleId` em `engine/compliance.ts`)
: Exigências estruturais:
  - `client_present`: há uma fonte de tráfego;
  - `database_present`: há um banco;
  - `service_present`: há um serviço;
  - `path_to_db`: o cliente chega ao banco pela camada de serviço;
  - `cache_miss_path`: todo cache tem caminho de falha até um banco;
  - `no_client_to_db`: o cliente não fala direto com o banco.
  - `no_dual_write`: nenhum serviço grava num banco e publica num broker por conta própria, seja por uma chamada assíncrona, seja chamando os dois (`sequential` ou `parallel`). Duas escritas independentes perdem o evento ou publicam um que não foi gravado se o processo cair entre elas; o outbox publica pelo CDC do banco. Fica fora de `evaluateCompliance`: a avaliação a acrescenta com `findDualWrites` quando o desafio a pede.

**Componentes exigidos** (`requiredKinds`; `requiredKindsOf`, `src/challenges/graph.ts`)
: Tipos que o desenho precisa conter **e usar**. Num desafio "Conserte", os tipos do desenho inicial (menos o cliente) também contam. Por exemplo, um RAG exige `llm`, `embeddingModel` e `vectorDb`. Um tipo só conta se algum componente dele receber requisições depois do aquecimento, medidas pelo fluxo das arestas que chegam nele (um job com cron gera o próprio trabalho e sempre conta). Um componente solto no canvas, ou ligado onde nenhuma requisição chega, aparece como "sem tráfego" (`idle` em `CheckResult`). O limite é `IDLE_REQUESTS` (`src/evaluation/evaluate.ts`).

**Avaliação** (`Evaluation`, `evaluateDesign`, `src/evaluation/evaluate.ts`)
: Roda o desenho no cenário do desafio e compara o resultado com as metas, uma **verificação** (`CheckResult`) por meta. A avaliação:
  - é pura e determinística;
  - mede só o que vem depois do aquecimento.

**p95 avaliado**
: O percentil 95 (por posição) dos p95 de cada segundo depois do aquecimento. Os segundos em que nada foi concluído ficam de fora.

**Taxa de sucesso avaliada**
: O total de requisições concluídas dividido pelo total oferecido, depois do aquecimento.

**Custo médio**
: A média do custo/h de cada segundo depois do aquecimento.

**Aprovado** (`passed`)
: Todas as verificações passaram.

**Limite do desenho** ("Quanto aguenta?", `findLoadLimit`, `src/evaluation/limit.ts`)
: Até quantas vezes a carga do desafio um desenho aprovado continua cumprindo as metas. A busca multiplica o perfil de carga (`scaledLoad`) e mantém cenário, seed e metas: dobra a carga (2×, 4×, 8×, 16×) até uma execução reprovar e depois divide o intervalo ao meio quatro vezes (`BISECT_STEPS`). O resultado diz o maior multiplicador que passou, convertido para a escala real do desafio, e, no primeiro que reprovou, as metas perdidas e os gargalos. Para em 16× (`MAX_MULTIPLIER`). Só aparece depois de uma aprovação e não entra nas metas.

**Gargalo** (`bottlenecks`, `bottleneckIds`)
: Componente que chegou a 100% de uso depois do aquecimento. O painel lista pelo rótulo (aviso `BOTTLENECK:` do motor), e o canvas destaca pelo id (`bottleneckIds`): moldura âmbar e a etiqueta "gargalo", enquanto o resultado estiver na tela. O editor recebe os ids pela prop `highlightNodeIds` e os repassa aos nós por `MetricsContext.highlighted`, sem mudar o desenho.

**Por que aconteceu** (`story`, `explainRun`, `src/evaluation/explain.ts`)
: A história de uma avaliação em ordem de tempo, lida dos números de cada segundo depois do aquecimento. Os eventos (`StoryKind`):
  - `trigger`: o que o cenário faz de propósito, como o pico ou os degraus do perfil de carga, ou uma falha programada que atinge um componente do desenho;
  - `saturate`: um componente chega a 100% de uso (no máximo três, os primeiros);
  - `amplify`: as novas tentativas de um componente somam pelo menos 20% do que chega nele (`AMPLIFY_SHARE`);
  - `latency`: o p95 passa da meta;
  - `fail`: a taxa de sucesso cai abaixo da meta, com o componente que mais perde;
  - `recover`: a taxa volta à meta e fica nela até o fim;
  - `stuck`: a execução termina abaixo da meta. Só é chamada de falha que se sustenta sozinha quando um gatilho a começou e ela continuou depois do fim dele (falha metaestável); se já falhava antes, o desenho é pequeno para a carga.

**Solução de referência** (`reference`, `referenceNotes`)
: Um desenho que passa em todas as metas, mostrado só para leitura sob demanda, em três etapas de dica (`ReferenceStage`): 1) as contas a partir do enunciado; 2) também as decisões, com prós, contras e alternativas, sem dizer quais componentes as carregam; 3) também os componentes de cada decisão, as notas da referência, o que fica fora do desenho e o canvas. "Ver tudo de uma vez" pula para a etapa 3. A etapa alcançada fica no navegador por desafio (`fuel:reference-stage:<id>`) e não volta atrás.

**Justificativa da referência** (`ReferenceRationale`, `src/challenges/rationale/`)
: Por que a referência foi desenhada assim. Tem três partes:
  - **contas** (`estimates`): números tirados do enunciado (volume, vazão, armazenamento, custo), com as suposições marcadas;
  - **decisões** (`DesignDecision`): para cada escolha, os componentes da referência que ela explica, a escolha, os critérios, os prós, os contras e as alternativas com o caso em que cada uma venceria;
  - **fora do desenho** (`outOfScope`): o que a referência deixa de fora ou o simulador não modela.

  Aparece no diálogo da solução de referência. O teste `rationale.test.ts` exige que todo componente da referência esteja explicado por alguma decisão.

**Prova da justificativa** (`withoutItFails` em `DesignDecision`; `removeComponents`, `src/challenges/graph.ts`)
: As metas numéricas (`TargetCheck`: p95, sucesso, custo, entrega) que a referência reprova quando os componentes de uma decisão saem. Quem chamava um componente removido passa a chamar o que ele chamava, e a chamada religada é assíncrona se algum trecho do caminho era. O campo só existe nas decisões cujo benefício o motor mede, e o teste `rationaleProof.test.ts` confere cada uma. Quando ele quebra, ou a justificativa ou o motor mudou de ideia. Reprovar só por regra ou tipo exigido não conta como prova, porque isso mostra presença, não o benefício.

**Solução ingênua**
: Cliente → servidor → banco com os valores padrão. A calibração exige que ela reprove em todo desafio, e `commonMistakes.test.ts` exige que reprove numa meta numérica, ou seja, que o cenário a pressione. As exceções ficam listadas no teste (`NAIVE_MEETS_TARGETS`): seis desafios de IA, em que reprovar por não usar o modelo é a lição.

**Escrita dupla da referência**
: A referência de um desafio de outbox com o outbox desfeito: a captura de mudanças do banco para o broker sai, e cada serviço que grava no banco publica no broker por conta própria. `commonMistakes.test.ts` exige que ela quebre a regra `no_dual_write`.

**Ingênuo turbinado**
: A solução ingênua com servidor e banco a 1 ms e concorrência 128, mais os tipos exigidos soltos no canvas, sem conexão. É como se burla a avaliação digitando números menores em vez de desenhar. A calibração exige que ele reprove em todo desafio.

**Calibração** (`src/challenges/__tests__/calibration.test.ts`)
: Teste que garante cinco coisas para cada desafio:
  - a referência passa, com folga (p95 e custo até 90% da meta, `MARGIN`) e também em outras três seeds (`SEED_OFFSETS`);
  - a solução ingênua reprova;
  - o ingênuo turbinado reprova;
  - a referência só usa valores que os controles do editor alcançam.

## Entrevista simulada

**Entrevista simulada** (`src/interview/`)
: Um problema sorteado, resolvido em etapas com tempo rígido, como numa entrevista de System Design. Só existe o botão "Avançar": não há volta, e a etapa avança sozinha quando o tempo acaba. Não tem opção sem limite de tempo: quem quer treinar sem pressão usa o desafio normal.

**Etapa** (`Stage`, `STAGES`, `STAGE_MINUTES`, `src/interview/stages.ts`)
: Requisitos (5 min), estimativas (5 min), desenho (25 min), aprofundamento (10 min) e resultado, 45 minutos ao todo. Cada etapa termina num **horário absoluto** (`deadline`): fechar a aba não pausa o relógio. Ao reabrir, `catchUp` encerra as etapas cujo prazo passou, e cada uma começa no prazo da anterior, não na hora da volta. Falta 1 minuto (`WARNING_MS`): um aviso é anunciado. A máquina de etapas é uma função pura do relógio (`now`), para os testes controlarem o tempo.

**Banco de problemas e sorteio** (`INTERVIEW_POOL`, `drawChallenge`, `src/interview/draw.ts`)
: Todos os desafios, menos os "Conserte", porque a entrevista começa do zero. O sorteio filtra por trilha, nível, dificuldade e, se o usuário quiser, deixa de fora os desafios já aprovados. Evita os problemas das últimas sessões; quando os filtros só deixam problemas recentes, evita ao menos o da última.

**Nota da estimativa** (`scoreEstimate`, `src/interview/estimate.ts`)
: A etapa de estimativas pede o pico real do problema, na unidade do desafio (`scale.realPeak`, `scale.unit`). A nota é a distância em ordens de grandeza, `|log10(resposta / pico)|`: até 2× é **boa** (`close`), até 10× está **na ordem de grandeza** (`order`), além disso está **fora** (`off`); sem resposta é `missing`. O campo aceita números como as pessoas escrevem: "150.000", "150 mil", "1,5 milhão", "2k" (`parseEstimate`).

**Aprofundamento** (`FollowUp`, `FOLLOW_UPS`, `applyFollowUp`, `src/interview/followUps.ts`)
: A pergunta do entrevistador na etapa de aprofundamento. No Fuel ela não é texto para responder, e sim uma mudança no cenário que o desenho precisa aguentar, avaliada com as mesmas metas:
  - `traffic`: o tráfego vira um múltiplo do enunciado do começo ao fim (`load.multiplier`);
  - `slowdown`: um tipo de componente fica mais lento por 20 s, 20 s depois do aquecimento (uma `latencyInjection` em todos os componentes do tipo).

  Cada problema tem um aprofundamento, escolhido rodando a referência contra os candidatos genéricos nesta ordem: provedor externo ou LLM 3× mais lento (se a falha programada do próprio desafio já não o atinge); o maior tráfego entre 2×, 1,5× e 1,25×; o banco 3× mais lento. Quatro problemas não aguentam nenhum desses e têm um próprio. O teste `followUps.test.ts` cobra que, em cada um, a referência passa, o ingênuo reprova e o aprofundamento atinge um componente que a referência tem.

**Resultado da entrevista** (`InterviewResult`, `src/interview/session.ts`)
: O que a entrevista guarda ao terminar: a avaliação do desenho da etapa de desenho no cenário do desafio (`base`), a do desenho do aprofundamento no cenário alterado (`followUp`), a nota da estimativa e o tempo gasto em cada etapa. Durante a entrevista não há "Avaliar" nem solução de referência: as duas aparecem só no resultado. Uma sessão é `active`, `finished` ou `abandoned` ("Encerrar entrevista").

## Desenho e persistência

**Desenho / design** (`DesignV2`, `src/simulator/ui/persistence.ts`)
: O documento do canvas: componentes, conexões, grupos, seed, perfil, multiplicador de carga, caos, provedor e nota. É o mesmo formato do arquivo `.din` exportado. Validado por `validateDesignPayload` (`engine/designSchema.ts`).

**Grupo** (`DesignGroup`, `DesignV2.groups`, `SerializedNode.group`; `src/simulator/ui/groups.ts`)
: Uma moldura com título que reúne componentes no canvas, como "Região A" ou "Subrede privada". É só layout: o motor e a avaliação não veem grupos, então colocar ou tirar um componente de um grupo não muda nenhuma métrica. Cria-se pelo botão "Grupo" ou pelo menu do canvas ("Novo grupo aqui"). Selecionado, o grupo pode ser redimensionado, renomeado (lápis ou duplo clique no título), recolorido (paleta: cor e opacidade) e excluído; excluir o grupo mantém os componentes no lugar. Um componente solto sobre um grupo (o centro dentro da moldura) entra nele e passa a se mover com ele; arrastado para fora, sai. Grupos não se aninham. No desenho, cada componente guarda a posição absoluta e o id do grupo em `group`; o grupo guarda posição, largura e altura e, se escolhidas, a cor (`color`, uma paleta fechada: `slate`, `cyan`, `green`, `violet`, `amber`, `rose`, `GROUP_COLORS`) e a opacidade do preenchimento (`opacity`, de 0 a 0,6, `MAX_GROUP_OPACITY`). A borda tracejada e o título usam a cor sem transparência; só o preenchimento fica translúcido. Cada cor tem um valor para o tema claro e outro para o escuro (`GROUP_PALETTE`, `ui/groups.ts`). Sem `color` nem `opacity`, o grupo tem a moldura neutra de sempre. Sem grupos, o desenho não tem a chave `groups`. "Organizar" reposiciona os componentes e ajusta cada grupo em volta dos seus; grupos vazios ficam onde estão.

**Nota do desenho** (`DesignV2.note`)
: Texto livre do usuário sobre o desenho: premissas, decisões, o que testar depois. Até 4.000 caracteres (`MAX_NOTE_LENGTH`). Vai junto ao salvar, exportar e compartilhar, inclusive num desafio. O motor, a avaliação e o hash do desenho não a veem, então escrever a nota não apaga o resultado na tela. Sem texto, o desenho não tem a chave `note`.

**Link de compartilhamento** (`src/persistence/shareLink.ts`)
: Um desenho inteiro dentro de um link do simulador livre: o JSON comprimido (deflate) no fragmento da URL (`/simulador#desenho=…`), que o navegador não envia ao servidor. Só abre para quem tem acesso ao mesmo Fuel; para outra pessoa, há o arquivo `.din`. Ao abrir, o desenho passa pela mesma validação de um arquivo importado e entra como não salvo. Se já houver um desenho não salvo, o simulador pergunta antes de substituir.

**Tentativa** (`attempts`)
: O desenho atual do usuário num desafio. Há uma por desafio, salva automaticamente.

**Histórico de avaliações** (`evaluations`, `EvaluationHistory`)
: Cada avaliação rodada, com o hash do desenho, se passou, as métricas (inclusive as de entrega assíncrona), a versão do desafio e o próprio desenho. A lista (`GET /api/attempts/:id/evaluations`) não traz os desenhos, só `hasDesign`; o desenho de uma avaliação vem de `GET /api/attempts/:id/evaluations/:evaluationId/design`. Cada linha com desenho pode:
  - **Restaurar**: o canvas volta ao desenho daquela avaliação, que passa a ser a tentativa;
  - **Comparar**: com um resultado na tela, o desenho daquela avaliação roda de novo no cenário do desafio (o motor é determinístico, então as curvas voltam iguais) e aparece como linha cinza tracejada em cada gráfico.

  Avaliações gravadas antes da migration `0004` não guardaram o desenho e não têm essas ações. Uma avaliação pendente usa o desenho guardado no navegador. Aparece ao reabrir o desafio, mesmo antes de uma nova avaliação.

**Avaliação pendente** (`PendingEvaluation`, `src/persistence/pendingEvaluations.ts`)
: Uma avaliação que rodou no navegador mas a API ainda não gravou. Fica no `localStorage` e aparece no histórico como "aguardando envio". O envio é repetido a cada 15 s com a página aberta e de novo ao abrir o desafio ou a lista. A data gravada no servidor é a do envio. Cada uma leva um `clientId`, para que um reenvio depois de uma resposta perdida seja gravado uma vez só.

**Hash do desenho** (`designHash`, `src/evaluation/designHash.ts`)
: `stableHash` (SHA-256 de JSON com chaves ordenadas, em `engine/stableHash.ts`) só do que a simulação lê: o id e a configuração de cada componente, sem o rótulo, e as conexões, os dois em ordem de id. Posição, rótulo, grupo e a ordem no canvas ficam de fora, então mover ou renomear uma caixa não cria um desenho novo no histórico. Avaliações gravadas antes desta regra têm o hash antigo, que incluía posição e rótulo.

**Progresso**
: O status de cada desafio na lista:
  - não iniciado;
  - em andamento: tem tentativa ou avaliação;
  - aprovado: alguma avaliação passou na versão atual do desafio;
  - aprovado em versão anterior (`outdated`): só passou em versões anteriores; avaliar de novo resolve.

  Cada aba de trilha mostra quantos dos seus desafios estão aprovados (por exemplo, "Fundamentos 1/16"), e a lista filtra por status: todos, não iniciados, em andamento (inclui os aprovados em versão anterior) e aprovados. Depois de uma aprovação, a página do desafio aponta o próximo da trilha na ordem do catálogo (`nextInTrack`).

**Autosave e rascunho local** (`src/persistence/autosave.ts`)
: Cada mudança é gravada primeiro no `localStorage` e enviada à API depois de 800 ms. Se a API falhar, o rascunho fica no navegador e o envio é repetido a cada 15 s. Ao abrir a página, um rascunho mais novo que a cópia do servidor tem prioridade.

**Simulador livre / sandbox** (`/simulador`, `sandbox_designs`)
: Editor sem metas, com o cenário editável. Os desenhos podem ser salvos por nome.

**Barra de controles** (`SimControls`, `src/simulator/ui/SimControls.tsx`)
: Os controles da simulação ao vivo:
  - **Executar / Pausar** e **Parar**: pausar mantém o relógio; parar zera o relógio e as métricas;
  - **Passo**: avança 1 segundo simulado;
  - **Velocidade**: segundos simulados por segundo real, de 0,25x a 100x, ou "máx". A tela é redesenhada a cada 100 ms e roda os ticks devidos (`ui/pace.ts`); um desenho pesado roda abaixo do pedido em vez de travar a página. Não faz parte do desenho e não muda nenhum resultado;
  - **Carga**: a **carga total** (abaixo); só fora do modo desafio;
  - **Semente** e **Nota**;
  - no simulador livre, **Desafios** (a lista de problemas) e **Compartilhar**.

**Carga total** (`ui/totalLoad.ts`)
: A soma do que os clientes (`baseRate`) e os crons ligados (`cronRate`) geram, vezes `profileMultiplier`, antes do perfil de carga. O controle "Carga" muda só o multiplicador: a proporção entre as fontes se mantém e as taxas base do inspetor ficam como estão.

**Modo desafio** (prop `challenge` do `SimulatorEditor`)
: O editor com o cenário fixo e o cliente travado. Na prática:
  - a taxa de falha e a forma da latência ficam travadas, porque representam a realidade;
  - o tempo de serviço do mundo de fora (bancos, armazenamento, provedores) fica fixo (**tempo de serviço fixo**);
  - os campos que um **limite externo** fixa (cota, desbalanceamento de shard, tempo do código entregue) ficam travados;
  - o timeout e o retry continuam editáveis, porque são decisões de design (`policyEditable` no Inspector).

## Componentes do simulador

**Componente / nó** (`NodeConfig`, `engine/types.ts`)
: Uma caixa do canvas. O **tipo** (`NodeKind`) define o comportamento. A **variante** (`variant`) é um tipo com valores prontos, por exemplo `worker`, `reranker`, `notifications` ou `paymentProvider`.

**Tipos (`NODE_KINDS`)**
:
  - `client`: fonte de tráfego;
  - `loadBalancer`: distribui entre destinos (round-robin, menos conexões, ponderado, hashing);
  - `apiGateway`: entrada com limite de taxa (`rateLimit`);
  - `cache`: responde uma fração (`hitRate`) e repassa as falhas;
  - `server`: serviço de aplicação;
  - `database`: banco relacional;
  - `replicatedDb`: banco com réplicas e consistência configurável;
  - `shardRouter`: roteia para shards, com desbalanceamento (`skew`);
  - `messageQueue`: fila durável; confirma ao produtor e entrega no ritmo de `dequeueRate`;
  - `circuitBreaker`: abre ao passar de `errorThreshold` e corta o tráfego;
  - `autoScaler`: grupo de servidores que escala por utilização. Mede o uso a cada 15 s (`AUTOSCALER_INTERVAL_SECONDS`) e ajusta as instâncias para o uso alvo (`targetUtilization`), entre `minReplicas` e `maxReplicas`; só reduz para a maior recomendação dos últimos 300 s. Um pico mais curto que o intervalo acaba antes de a capacidade chegar;
  - `externalDependency`: sistema de terceiros; com `rateLimit` maior que 0, recusa o excedente com 429 (cota do provedor);
  - `cdn`: borda que responde `hitRate` perto do usuário;
  - `objectStorage`: armazenamento de objetos;
  - `nosqlDb`: banco sem líder, com quórum N/W/R;
  - `searchIndex`: índice de busca com shards;
  - `eventStream`: log particionado; entrega cada evento a todos os grupos de consumidores;
  - `llm`: modelo de linguagem, com latência por tokens e cota por minuto;
  - `embeddingModel`: gera embeddings;
  - `vectorDb`: busca vetorial HNSW.

**Conexão / aresta** (`EdgeSpec`)
: Uma chamada de um componente a outro.

**Fluxo na aresta** (`edgeFlow` em `SimulationFrame`; `FlowEdge`, `src/simulator/ui/FlowEdge.tsx`)
: As requisições/s que passam por uma aresta no tick. Com a simulação rodando, pontos correm pela aresta: mais pontos e mais rápidos quanto maior o fluxo (escala logarítmica, em degraus). Os pontos ficam vermelhos quando o destino descarta ou falha pelo menos 1% do que recebe (`isTargetFailing`). A cor da linha segue a utilização do destino e a espessura segue o fluxo. Pausada ou sem simulação, a aresta fica parada. Selecionar a aresta ou uma das pontas mostra o fluxo em req/s.

**Chamada assíncrona** (`EdgeSpec.async`, `isAsyncEdge`)
: Uma aresta disparada sem esperar resposta, tracejada no canvas. O destino recebe uma mensagem por requisição que a origem conclui, mas a demora e as falhas dele ficam fora da latência e da taxa de sucesso de quem chamou, e não há retry. Liga-se no inspetor da origem ("Chamadas sem esperar resposta"). Usada para publicar um evento depois de responder.

**CDC** (captura de mudanças)
: Uma aresta de um banco (`database`, `replicatedDb`, `nosqlDb`) para um broker. É sempre assíncrona e leva só as escritas que o banco confirmou para quem o chama (não as que recebeu por replicação). Com ela, o outbox é desenhado como no sistema real: o serviço grava o dado e a linha do outbox no banco, e o banco publica. CDC e replicação são as únicas saídas que o editor aceita de um banco (`canConnect`, `ui/nodeCatalog.ts`).

**Replicação assíncrona** (`isReplicationEdge`)
: Uma aresta de um banco para outro banco, por exemplo entre regiões. É sempre assíncrona: leva as escritas que a origem confirmou para os próprios chamadores, e cada uma é uma escrita no destino. As escritas recebidas por replicação não são replicadas de novo, então duas regiões que replicam uma para a outra não multiplicam a carga. Escritas replicadas para um banco fora do ar contam como não entregues (o motor não modela hinted handoff nem reparo).

**Escritas por chamada** (`EdgeSpec.writeFraction`)
: A parte das operações de uma aresta que são escritas, para um banco ou índice. Sem ela, vale o `writeFraction` do próprio banco. A carga do banco usa a mistura de todas as arestas que chegam, ponderada pela vazão (replicação conta como 100% escrita); a latência de cada chamador usa a mistura da própria aresta. Edita-se no inspetor de quem chama ("Escritas por chamada").

**Modo de chamada** (`callMode`, `CallMode`/`FanOutMode`)
: Como um serviço usa as saídas:
  - `split` (padrão): cada requisição segue uma saída;
  - `sequential`: chama todas, uma depois da outra;
  - `parallel`: chama todas ao mesmo tempo;
  - `broadcast`: um stream entrega a todos os consumidores.

**Repasse adiante** (`forwardRatio`)
: Fração do que um `server` ou `autoScaler` conclui que ele repassa às saídas, de 0 a 1. Um agregador que soma 100 cliques numa escrita em lote usa 0,01; o resto termina nele com sucesso. Sem o campo, repassa tudo.

**Pesos** (`weights`)
: Divisão relativa do tráfego entre as saídas de um componente em modo `split`. O editor aceita de 0 a 1000 (`WEIGHT_MAX`), o que permite proporções como 1:300.

**Cron** (`cronEnabled`, `cronRate`)
: Um serviço que gera o próprio trabalho, sem conexão de entrada. A taxa aceita frações a partir de 0,01 req/s (`CRON_RATE_MIN`): 0,02 req/s é uma execução a cada 50 s. O perfil de carga multiplica a taxa do cron como a do cliente.

**Réplicas** (`replicas`)
: Cópias do componente. A capacidade ≈ réplicas × concorrência ÷ tempo de serviço.

**Concorrência** (`concurrency`)
: Requisições atendidas ao mesmo tempo por réplica. O editor limita a 128.

**Tempo de serviço** (`serviceTimeMs`)
: Tempo médio de processamento de uma requisição.

**Fila** (`queueCapacity`)
: Vagas de espera. Infinita por padrão; quando limitada, descarta o excesso.

**Timeout** (`timeoutMs`)
: Tempo máximo de espera de uma chamada. Ao estourar, a chamada falha.

**Retry** (`retry`: `maxRetries`, `backoffBaseMs`, `jitter`)
: Novas tentativas após falha, com espera crescente. Retry em várias camadas multiplica a carga (tempestade de retries). Cada tick do motor parte do estado de falhas em que o anterior terminou (`lastEffFail`), e o primeiro parte de um sistema saudável. Por isso uma tempestade só começa com uma sobrecarga de verdade e, depois de começar, dura enquanto (1 + retries) × carga passar da capacidade: é uma falha metaestável. Componentes em ciclo continuam partindo de "tudo falha", para que um ciclo fechado nunca pareça responder.

**Detecção de falha** (`detectionDelaySec`)
: Segundos até um balanceador `leastConnections` perceber que um destino falha. Até lá, ele continua mandando a parte daquele destino (o motor usa o estado de N ticks atrás, guardado em `failHistory`). Sem o campo, percebe na hora.

**Taxa de acerto** (`hitRate`)
: Fração respondida por um cache ou CDN sem ir adiante. É um número fixo do modelo: expiração por TTL, chaves e invalidação não são simuladas. O campo antigo `ttlSeconds` só é aceito para importar desenhos velhos; o motor não o lê.

**Quórum N/W/R** (`replicationFactor`, `writeQuorum`, `readQuorum`)
: Réplicas por dado e quantas confirmam uma escrita ou leitura num `nosqlDb`.

**Partição** (`partitions`, `perPartitionRate`)
: Fatias de um `eventStream`. A vazão máxima é partições × taxa por partição.

**TPM** (`tpmLimit`)
: Cota de tokens por minuto de um LLM ou modelo de embedding. Acima dela, as requisições recebem 429.

**Recall** (`efSearch`, `hnswM`)
: Fração dos vizinhos verdadeiros que a busca vetorial encontra. Estimado por `estimateHnsw` (`engine/aiModels.ts`).

**Custo/h** (`costPerHour`, `engine/costModel.ts`)
: Custo estimado na nuvem (AWS ou GCP):
  - por máquina provisionada;
  - por token, no caso de LLM e embeddings.

**Golden** (`engine/__fixtures__`)
: Resultado gravado de uma simulação de referência. O teste exige que o motor reproduza exatamente esse resultado.
