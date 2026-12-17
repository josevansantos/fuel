// Why each AI reference is drawn the way it is. Token prices follow the
// simulator's illustrative model (US$ 3 per million input tokens, US$ 15 per
// million output tokens). Terms are in DOCS.md.

import type { ReferenceRationale } from '../types';

export const AI_RATIONALES: Record<string, ReferenceRationale> = {
  'ia-assistente-suporte-rag': {
    estimates: [
      '2 milhões de perguntas/mês ≈ 0,8 pergunta/s em média, ~2,5/s no pico (supondo 3×): pouco tráfego, o que pesa é o custo e a latência por pergunta.',
      'Custo por pergunta com 2.000 tokens de entrada e 250 de saída: 2.000 × US$ 3/M + 250 × US$ 15/M ≈ US$ 0,0098, no limite da meta de US$ 0,01. Com 30% respondidas pelo cache semântico, a média cai para ~US$ 0,007.',
      '20 mil artigos em dois idiomas, em trechos de ~500 tokens, dão ~100 mil vetores. Com 768 dimensões em float32 (3 KB cada), o índice tem ~300 MB e cabe em memória.',
    ],
    decisions: [
      {
        topic: 'Gateway e cache semântico',
        components: ['gw', 'semcache'],
        choice: 'Gateway com limite de taxa e um cache semântico (~30% de acerto) que responde perguntas parecidas com as já respondidas, sem chamar o LLM.',
        why: 'O suporte recebe as mesmas perguntas todos os dias, e o custo por pergunta está no limite. Reaproveitar respostas de perguntas equivalentes corta custo e latência.',
        pros: [
          'Reduz o custo médio para dentro da meta com folga.',
          'Respostas do cache saem em milissegundos.',
        ],
        cons: [
          'O risco do cache semântico é responder uma pergunta parecida, mas diferente ("cancelar o plano" ≠ "cancelar a compra"); o limiar de similaridade precisa ser conservador.',
          'Quando um artigo muda, as respostas em cache baseadas nele precisam ser invalidadas (por id de artigo).',
        ],
        alternatives: [
          { option: 'Cache de prompt do provedor (prompt caching)', verdict: 'Reduz o custo da parte fixa do prompt (instruções) sem o risco de responder a pergunta errada. Complementa o cache semântico.' },
        ],
      },
      {
        topic: 'Orquestrador RAG em sequência',
        components: ['orch'],
        choice: 'Orquestrador que faz embedding da pergunta, busca os trechos e gera a resposta com eles no prompt, em sequência e com streaming.',
        why: 'Cada passo depende do anterior. Com streaming, o usuário vê o primeiro token cedo: embedding (~40 ms) + busca (~10 ms) + primeiro token do LLM (~0,4 s) ficam bem abaixo dos 2 s.',
        pros: [
          'Fluxo simples e fácil de depurar.',
          'O streaming cumpre a meta de primeiro token mesmo com respostas longas.',
        ],
        cons: [
          'A resposta completa leva segundos (250 tokens a ~80 tokens/s ≈ 3 s).',
          'O "não sei" depende de um limiar de relevância dos trechos e de instruções no prompt; precisa de avaliação contínua.',
        ],
        alternatives: [
          { option: 'Reescrever a pergunta antes da busca (query rewriting)', verdict: 'Melhora a recuperação de perguntas mal formuladas, com uma chamada a mais de LLM (custo e latência).' },
        ],
      },
      {
        topic: 'Embeddings e banco vetorial',
        components: ['embed', 'kb'],
        choice: 'Modelo de embedding multilíngue e banco vetorial com os trechos dos artigos.',
        why: 'A busca semântica encontra o artigo certo mesmo quando o cliente usa palavras diferentes das do artigo. Um modelo multilíngue atende português e inglês no mesmo índice.',
        pros: [
          'Recuperação por significado, não só por palavra.',
          'Custo de embedding desprezível (frações de centavo por mil perguntas).',
        ],
        cons: [
          'Termos exatos (códigos de erro, nomes de planos) se perdem na busca semântica; uma busca híbrida com BM25 ajuda.',
          'Trocar o modelo de embedding exige reindexar tudo.',
        ],
        alternatives: [
          { option: 'pgvector no PostgreSQL', verdict: 'Com ~100 mil vetores (~300 MB), um banco vetorial dedicado não é necessário: pgvector atende e simplifica a operação. O dedicado compensa com milhões de vetores ou filtros pesados.' },
        ],
      },
      {
        topic: 'LLM',
        components: ['llm'],
        choice: 'LLM com instruções para responder só com os trechos, citar os artigos por link e dizer que não sabe quando os trechos não bastam.',
        why: 'O requisito é responder só com conteúdo oficial e citar. O prompt restringe a resposta ao contexto, e as citações vêm dos ids dos trechos recuperados, não da memória do modelo.',
        pros: [
          'Respostas com fonte verificável.',
          'O modelo pode ser trocado sem reindexar os artigos.',
        ],
        cons: [
          'O modelo ainda pode inventar; é preciso conferir se as citações batem com os trechos e avaliar uma amostra.',
          'O custo por pergunta está no limite; um modelo menor pode ser necessário.',
        ],
        alternatives: [
          { option: 'Modelo menor e mais barato', verdict: 'Com trechos bons no contexto, modelos menores costumam responder bem a perguntas de suporte e cortam o custo várias vezes. Vale testar com um conjunto de avaliação.' },
        ],
      },
    ],
    outOfScope: [
      'A reindexação em até 1 hora (webhook da central de ajuda → re-chunk → re-embedding só do artigo alterado), o encaminhamento para atendente humano e as avaliações dos clientes não estão desenhados.',
    ],
  },

  'ia-busca-corporativa-permissoes': {
    estimates: [
      '50 milhões de documentos × ~10 trechos = ~500 milhões de vetores. Em float32 com 768 dimensões, ~1,5 TB; com quantização int8, ~380 GB.',
      '5 mil empresas: ~10 mil documentos por empresa em média, com distribuição muito desigual.',
      'Resposta em 4 s: busca (~0,3 s) + primeiro token (~0,4 s) + 150 tokens a ~80 tokens/s (~1,9 s).',
    ],
    decisions: [
      {
        topic: 'Permissões antes da busca',
        components: ['acl'],
        choice: 'Banco NoSQL com as permissões (usuário → grupos, documento → quem pode ver), consultado primeiro; a busca filtra pelos grupos do usuário.',
        why: 'O requisito mais sério é nunca mostrar um documento que a pessoa não pode ver, nem no resumo do LLM. Filtrar dentro da busca (pré-filtro) garante isso; filtrar depois arrisca resultados vazios e vazamentos no resumo.',
        pros: [
          'Nenhum documento proibido chega ao LLM.',
          'Os resultados são completos dentro do que a pessoa pode ver.',
        ],
        cons: [
          'Usuários em milhares de grupos geram filtros grandes, que deixam a busca mais lenta.',
          'Refletir uma mudança de permissão em 5 minutos exige sincronizar as ACLs de cada fonte com essa frequência.',
        ],
        alternatives: [
          { option: 'Filtrar depois da busca', verdict: 'Mais simples, mas pode descartar todos os resultados do topo e devolver uma página vazia. Arriscado demais com o LLM no meio.' },
        ],
      },
      {
        topic: 'Busca híbrida',
        components: ['lb', 'search', 'embed', 'vectors', 'keyword'],
        choice: 'Search API que gera o embedding da consulta e busca, com o mesmo filtro de permissões, no banco vetorial e no índice textual, fundindo os resultados.',
        why: 'Na empresa, muitas buscas são por termos exatos (número de ticket, nome de cliente, sigla), em que a busca semântica falha, e outras são perguntas abertas, em que a textual falha. A busca híbrida cobre as duas.',
        pros: [
          'Boa recuperação tanto para termos exatos quanto para perguntas.',
          'Os índices escalam e são particionados por empresa (isolamento entre clientes).',
        ],
        cons: [
          'Dois índices para manter sincronizados com as fontes.',
          'A fusão dos rankings (por exemplo, RRF) precisa de ajuste e avaliação.',
        ],
        alternatives: [
          { option: 'Um índice por empresa', verdict: 'Isolamento total e exclusão simples ao fim do contrato, mas milhares de índices pequenos custam caro para operar. O comum é índices compartilhados com o id da empresa como filtro obrigatório, e índices dedicados para os maiores clientes.' },
        ],
      },
      {
        topic: 'Resumo pelo LLM',
        components: ['llm'],
        choice: 'LLM que resume e responde só sobre os documentos permitidos, citando cada um.',
        why: 'A resposta com IA é o diferencial do produto, e só é segura se o contexto do modelo já estiver filtrado. Citar permite ao funcionário conferir na fonte.',
        pros: [
          'Respostas diretas com fonte.',
          'O LLM nunca vê o que a pessoa não pode ver.',
        ],
        cons: [
          'Conteúdo dos documentos é entrada não confiável: um documento pode conter instruções maliciosas (prompt injection).',
          'Custo por consulta (~US$ 0,007 com 1.500 tokens de entrada e 150 de saída) multiplicado por milhões de buscas.',
        ],
        alternatives: [
          { option: 'Resposta com IA só quando pedida', verdict: 'Mostra a lista de resultados primeiro e gera o resumo sob demanda. Corta o custo e a latência da maioria das buscas.' },
        ],
      },
    ],
    outOfScope: [
      'Os conectores (Drive, wiki, chat, tickets), a sincronização de conteúdo e de permissões em até 5 minutos e o isolamento de dados por empresa não estão desenhados.',
    ],
  },

  'ia-avaliacao-observabilidade-rag': {
    estimates: [
      '30 milhões de requisições/dia ≈ 350 traces/s em média.',
      'Com ~10 KB por trace (prompt, trechos, resposta, metadados), são ~300 GB/dia, ~9 TB/mês.',
      'Avaliar com LLM juiz custa ~US$ 0,0105 por trace (3.000 tokens de entrada, 100 de saída). 2% do tráfego custa ~US$ 6,3 mil/dia; 100% custaria ~US$ 315 mil/dia.',
    ],
    decisions: [
      {
        topic: 'Ingestão de traces',
        components: ['lb', 'ingest'],
        choice: 'As aplicações enviam os traces de forma assíncrona (SDK com buffer e lote); a ingestão valida, remove os dados pessoais e publica.',
        why: 'A observabilidade não pode deixar a aplicação mais lenta nem derrubá-la. Os dados pessoais saem antes de qualquer gravação, como pede o enunciado.',
        pros: [
          'Impacto mínimo nas aplicações.',
          'A remoção de dados pessoais acontece num lugar só.',
        ],
        cons: [
          'Traces no buffer do SDK se perdem se a aplicação cair; aceitável para observabilidade.',
          'Detectar dados pessoais em texto livre é imperfeito: falsos negativos vazam dados.',
        ],
        alternatives: [
          { option: 'OpenTelemetry como formato de traces', verdict: 'Padrão aberto, com instrumentação pronta para muitas bibliotecas; evita um SDK próprio.' },
        ],
      },
      {
        topic: 'Stream e gravação',
        components: ['traces', 'writer', 'store'],
        choice: 'Stream de traces com dois grupos de consumidores; um grava tudo num banco NoSQL de escrita barata.',
        why: 'O stream permite vários usos independentes do mesmo trace (gravar, amostrar, alertar). A gravação é quase só escrita, consultada por aplicação e período.',
        pros: [
          'Gravação e avaliação não interferem uma na outra.',
          'Escrita barata para ~300 GB/dia.',
        ],
        cons: [
          'Comparar versões lado a lado pede agregações (por versão de prompt, por modelo) que um banco chave-valor faz mal.',
          'Reter ~9 TB por mês exige política de retenção e de amostragem por aplicação.',
        ],
        alternatives: [
          { option: 'Banco colunar (ClickHouse)', verdict: 'Melhor para as análises que a plataforma precisa (custo, latência e nota por versão), com boa compressão. Para este caso, provavelmente a escolha melhor que o NoSQL.' },
        ],
      },
      {
        topic: 'Amostragem e LLM juiz',
        components: ['sampler', 'judge', 'discard'],
        choice: 'Um segundo grupo de consumidores amostra 2% dos traces para o LLM juiz e descarta o resto desse caminho.',
        why: 'Avaliar 100% custaria ~US$ 315 mil/dia; 2% dá uma amostra estatisticamente útil por US$ 6,3 mil/dia. A amostra pode favorecer casos interessantes (respostas com nota baixa dos usuários, versões novas).',
        pros: [
          'Custo de avaliação controlado.',
          'Detecta tendências de qualidade em produção.',
        ],
        cons: [
          'O juiz também erra e precisa ser calibrado contra avaliações humanas.',
          'Aplicações pequenas geram poucos casos na amostra; a taxa precisa variar por aplicação.',
        ],
        alternatives: [
          { option: 'Avaliadores baratos primeiro (regras, modelos pequenos) e LLM juiz só nos suspeitos', verdict: 'Avalia muito mais tráfego pelo mesmo custo.' },
        ],
      },
      {
        topic: 'Avaliação antes do deploy',
        components: [],
        choice: 'Cada mudança de prompt, modelo ou recuperação roda o conjunto de avaliação em paralelo e bloqueia o deploy se a nota cair.',
        why: 'O problema do enunciado foi uma mudança que piorou as respostas sem ninguém perceber. Um portão no CI com um conjunto fixo pega a regressão antes da produção. Com algumas centenas de casos em paralelo, cabe nos 15 minutos.',
        pros: [
          'As regressões são pegas antes de chegar ao cliente.',
          'Cada mudança tem uma nota comparável.',
        ],
        cons: [
          'O conjunto de avaliação envelhece e precisa ser renovado com casos reais.',
          'Rodar o conjunto custa tokens a cada mudança.',
        ],
        alternatives: [
          { option: 'Só monitorar produção', verdict: 'Pega problemas que o conjunto não cobre, mas depois de o cliente sofrer. As duas coisas são necessárias.' },
        ],
      },
    ],
    outOfScope: [
      'O pipeline de avaliação antes do deploy, a fila de avaliação humana e as telas de comparação não estão desenhados.',
    ],
  },

  'ia-agente-atendimento-acoes': {
    estimates: [
      '1 milhão de conversas/dia ≈ 12/s em média, ~35/s na Black Friday (3×).',
      'Supondo 4 chamadas ao LLM por conversa com 3.000 tokens de entrada e 200 de saída: ~US$ 0,012 por chamada, ~US$ 0,05 por conversa, ~US$ 48 mil/dia.',
      'Resposta em 5 s com ferramentas: cada ciclo de LLM + ferramenta leva ~1 a 3 s, então cabem um ou dois ciclos por resposta.',
    ],
    decisions: [
      {
        topic: 'Gateway e runtime do agente',
        components: ['gw', 'agent'],
        choice: 'Gateway com limite de taxa e um runtime que guarda o estado da conversa, sabe quem é o cliente autenticado e controla o loop do agente.',
        why: 'O runtime é quem garante as regras que não podem depender do modelo: quem é o cliente, o que exige confirmação, o que vai para um humano. O limite de taxa protege a cota de tokens.',
        pros: [
          'As regras de segurança ficam no código, não no prompt.',
          'Limite de passos e de tokens por conversa.',
        ],
        cons: [
          'O estado da conversa precisa sobreviver a quedas (num banco), ou o cliente perde o contexto.',
          'O runtime concentra a lógica de segurança e precisa de testes rigorosos, inclusive contra tentativas de injeção de prompt.',
        ],
        alternatives: [
          { option: 'Deixar o LLM controlar tudo, só com instruções no prompt', verdict: 'Mais rápido de construir, mas uma injeção de prompt ou uma alucinação pode executar uma ação errada. Inaceitável para ações com dinheiro.' },
        ],
      },
      {
        topic: 'LLM com chamadas de ferramentas',
        components: ['llm'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'LLM que decide qual ferramenta chamar; cada resultado volta para ele montar a resposta.',
        why: 'O modelo entende o pedido em linguagem natural e escolhe a ação. Ele propõe, e o runtime executa.',
        pros: [
          'Entende pedidos variados sem um fluxo rígido.',
          'Novas ferramentas são adicionadas sem reescrever o fluxo.',
        ],
        cons: [
          'Pode escolher a ferramenta errada ou inventar parâmetros; os parâmetros precisam ser validados.',
          'Cada ciclo de ferramenta soma segundos de latência e tokens.',
        ],
        alternatives: [
          { option: 'Classificar a intenção e seguir fluxos fixos', verdict: 'Mais previsível e barato para os casos comuns (status do pedido); o agente fica para o resto.' },
        ],
      },
      {
        topic: 'Ferramentas com escopo do cliente',
        components: ['orders', 'refunds'],
        choice: 'Ferramentas de pedidos e reembolsos que recebem o id do cliente da sessão, não do LLM, e verificam no servidor se o pedido é dele. Reembolsos usam chave de idempotência.',
        why: '"Nenhuma ação em pedido de outro cliente": a garantia está na ferramenta. Mesmo que o modelo seja enganado, a ferramenta recusa um pedido que não pertence ao cliente da sessão. A idempotência impede reembolso duplo num retry.',
        pros: [
          'A segurança não depende do comportamento do modelo.',
          'Os retries são seguros.',
        ],
        cons: [
          'O sistema de reembolsos fica lento (3× no teste); com timeout, o agente precisa explicar que a ação está em processamento.',
          'As confirmações e as aprovações acima de R$ 500 tornam o fluxo mais longo.',
        ],
        alternatives: [
          { option: 'Credencial de serviço com acesso amplo nas ferramentas', verdict: 'Mais simples, mas qualquer falha do agente vira acesso a qualquer pedido. Evite.' },
        ],
      },
    ],
    outOfScope: [
      'A confirmação do cliente antes de ações irreversíveis, a fila de aprovação humana acima de R$ 500 e a passagem para um atendente não estão desenhadas.',
      'A meta do simulador (p95 de 20 s) vale para a conversa inteira; a meta de 5 s do enunciado é por resposta do agente.',
    ],
  },

  'ia-agente-programacao-sandbox': {
    estimates: [
      '20 mil tarefas/dia, 2 mil simultâneas no pico. Com 2 vCPU e 4 GB por sandbox, são ~4 mil vCPU e ~8 TB de memória no pico.',
      'Supondo 50 passos por tarefa com 8.000 tokens de entrada e 400 de saída: ~US$ 0,03 por passo, ~US$ 1,50 por tarefa, ~US$ 30 mil/dia. O cache de prompt reduz bastante a entrada, que se repete a cada passo.',
      'Ambiente pronto em 30 s: clonar um repositório grande e instalar as dependências do zero leva minutos.',
    ],
    decisions: [
      {
        topic: 'Gateway e runtime do agente',
        components: ['gw', 'agent'],
        choice: 'Gateway com cota por desenvolvedor e um runtime que controla o loop (LLM ↔ ferramentas), aplica o orçamento de tokens e de tempo e salva checkpoints.',
        why: 'Tarefas de até 1 hora precisam sobreviver a falhas e respeitar orçamentos. O runtime conta tokens e tempo a cada passo e interrompe quando o limite acaba ou quando o desenvolvedor pede.',
        pros: [
          'Orçamentos aplicados de forma confiável.',
          'Os checkpoints permitem retomar e acompanhar o progresso.',
        ],
        cons: [
          'O runtime guarda o estado de 2 mil tarefas longas e precisa ser durável.',
          'Interromper uma tarefa deixa o repositório num estado intermediário que precisa ser descartado ou salvo.',
        ],
        alternatives: [
          { option: 'Plataforma de execução durável (Temporal)', verdict: 'Dá checkpoints e retomada prontos; cada passo do agente vira uma atividade registrada.' },
        ],
      },
      {
        topic: 'Snapshots do repositório',
        components: ['repo'],
        choice: 'Snapshots dos repositórios (e das dependências) em object storage, usados para montar o ambiente rápido.',
        why: 'Para ficar pronto em 30 s, o ambiente parte de um snapshot recente, já com as dependências, e aplica só a diferença até o commit pedido.',
        pros: [
          'Ambiente pronto em segundos.',
          'O estado da tarefa pode ser salvo e retomado.',
        ],
        cons: [
          'Os snapshots envelhecem e precisam ser regenerados com frequência.',
          'Guardar snapshots de muitos repositórios grandes custa armazenamento.',
        ],
        alternatives: [
          { option: 'Clonar a cada tarefa', verdict: 'Simples e sempre atualizado, mas estoura os 30 s em repositórios grandes.' },
        ],
      },
      {
        topic: 'LLM',
        components: ['llm'],
        choice: 'LLM que lê o código, decide os próximos comandos e edições e chama ferramentas na maior parte dos passos.',
        why: 'Contexto grande (8 mil tokens por passo) e muitas chamadas de ferramenta são a natureza do trabalho: ler arquivos, editar, rodar testes.',
        pros: [
          'Itera sozinho até os testes passarem.',
          'O mesmo modelo serve linguagens e repositórios diferentes, sem regras específicas por projeto.',
        ],
        cons: [
          'O custo cresce com o contexto acumulado; é preciso resumir ou podar o histórico.',
          'O modelo pode entrar em loops; o runtime precisa detectar e parar.',
        ],
        alternatives: [
          { option: 'Modelos diferentes por etapa', verdict: 'Um modelo forte para planejar e um mais barato para tarefas mecânicas reduzem o custo.' },
        ],
      },
      {
        topic: 'Fila de execução e sandboxes',
        components: ['jobs', 'sandbox'],
        choice: 'Fila que limita quantas execuções acontecem ao mesmo tempo e sandboxes isoladas (microVMs, como Firecracker ou gVisor), sem rede interna e com limites de CPU e memória.',
        why: 'O código da tarefa não é confiável. Uma microVM isola no nível do kernel, a ausência de rede impede acesso a outros repositórios e à rede interna, e a fila protege o pool de máquinas.',
        pros: [
          'Isolamento forte contra código malicioso.',
          'A capacidade é protegida pela fila, com um pool de sandboxes já aquecidas.',
        ],
        cons: [
          'Sem rede, instalar dependências exige um proxy de pacotes com lista permitida.',
          'Manter sandboxes aquecidas para o pico custa dinheiro ocioso.',
        ],
        alternatives: [
          { option: 'Containers comuns (Docker)', verdict: 'Mais baratos e rápidos, mas compartilham o kernel com o host. Insuficiente para código não confiável de várias empresas ou times.' },
        ],
      },
    ],
    outOfScope: [
      'A abertura do pull request, o acompanhamento em tempo real e o proxy de pacotes não estão desenhados.',
    ],
  },

  'ia-gateway-ferramentas-agentes': {
    estimates: [
      '50 mil chamadas/min ≈ 830 chamadas/s no pico.',
      'Orçamento de 50 ms acrescentados por chamada: autenticação, autorização e auditoria precisam acontecer em poucos ms cada.',
      'Com ~2 KB de auditoria por chamada (quem, agente, ferramenta, parâmetros, resultado), são ~1,7 MB/s, ~140 GB/dia.',
    ],
    decisions: [
      {
        topic: 'Gateway MCP',
        components: ['gw'],
        choice: 'Gateway compatível com MCP, com registro de ferramentas, descoberta e limite de taxa por agente e por ferramenta.',
        why: 'Um ponto único por onde todos os agentes passam é o que permite aplicar permissões, auditoria e limites de forma uniforme, em vez de cada time integrar do seu jeito.',
        pros: [
          'Controle e visibilidade centralizados.',
          'Os agentes descobrem as ferramentas num lugar só.',
        ],
        cons: [
          'Vira um ponto único de falha e precisa de alta disponibilidade.',
          'Mais um salto de rede em toda chamada.',
        ],
        alternatives: [
          { option: 'Biblioteca compartilhada em cada agente', verdict: 'Sem salto extra, mas cada time atualiza a seu tempo e a auditoria fica espalhada.' },
        ],
      },
      {
        topic: 'Autorização em nome do usuário',
        components: ['policy'],
        choice: 'Serviço que troca o token do usuário por um token de curta duração e escopo restrito para cada ferramenta (token exchange, RFC 8693), avaliando as políticas em memória.',
        why: '"Nunca uma credencial compartilhada com acesso amplo": cada chamada usa as permissões do usuário, com escopo mínimo. Avaliar as políticas em memória (OPA ou Cedar) mantém o custo em poucos ms.',
        pros: [
          'O agente nunca tem mais acesso que o usuário.',
          'Os tokens curtos limitam o estrago se vazarem.',
        ],
        cons: [
          'Nem todo sistema interno aceita tokens delegados; alguns exigem adaptadores.',
          'Ferramentas de alto risco exigem um fluxo de aprovação assíncrono.',
        ],
        alternatives: [
          { option: 'Conta de serviço por ferramenta', verdict: 'Simples, mas é exatamente a credencial compartilhada com acesso amplo que o enunciado proíbe.' },
        ],
      },
      {
        topic: 'Trilha de auditoria',
        components: ['audit'],
        choice: 'Gravação de toda chamada num armazenamento append-only (NoSQL de escrita barata), em paralelo com a execução.',
        why: 'Toda chamada precisa ficar registrada (quem, qual agente, ferramenta, parâmetros e resultado), e é quase só escrita. Em paralelo, a auditoria não soma latência.',
        pros: [
          'Registro completo com pouca latência.',
          'Escrita barata para alto volume.',
        ],
        cons: [
          'Em paralelo, uma falha na auditoria depois da execução deixa uma chamada sem registro; para conformidade estrita, registrar antes de executar (write-ahead).',
          'Parâmetros podem conter dados sensíveis e precisam de mascaramento.',
        ],
        alternatives: [
          { option: 'Log em stream e depois em object storage imutável', verdict: 'Mais barato para reter por anos e com garantia de imutabilidade (WORM), o que auditores costumam exigir.' },
        ],
      },
      {
        topic: 'Circuit breaker e sistemas internos',
        components: ['cb', 'tools'],
        choice: 'Circuit breaker por ferramenta e timeout curto (500 ms) nas chamadas aos sistemas internos.',
        why: 'Sistemas lentos (5× no teste) seguram as conexões do gateway e afetam todos os agentes. O breaker corta as chamadas para o sistema doente e responde rápido com erro, que o agente pode tratar.',
        pros: [
          'Um sistema lento não derruba o gateway.',
          'O agente recebe um erro rápido em vez de esperar.',
        ],
        cons: [
          'Com o breaker aberto, chamadas legítimas falham, e por isso a meta de sucesso deste desafio é 93%.',
          'Um timeout de 500 ms é curto para ferramentas legitimamente lentas (consultas analíticas); precisa ser configurável por ferramenta.',
        ],
        alternatives: [
          { option: 'Bulkhead (pool de conexões separado por ferramenta)', verdict: 'Isola as ferramentas umas das outras; complementa o breaker.' },
        ],
      },
    ],
    outOfScope: [
      'O fluxo de aprovação para ferramentas de alto risco e o registro de ferramentas com esquema e nível de risco não estão desenhados.',
    ],
  },

  'ia-workflow-analise-sinistros': {
    estimates: [
      '30 mil sinistros/dia × 5 a 15 etapas = 150 mil a 450 mil etapas/dia, 2 a 5 por segundo em média.',
      'Esperas de até 30 dias: em qualquer momento, centenas de milhares de sinistros estão parados esperando documentos ou aprovação.',
      'Supondo 5 chamadas de extração por sinistro (6.000 tokens de entrada e 500 de saída cada): ~US$ 0,13 por sinistro, ~US$ 3,8 mil/dia, ínfimo perto do valor das indenizações.',
      'Cada abertura e cada transição grava uma linha na outbox: as mesmas 2 a 5 linhas/s das etapas, carga desprezível para o banco e para o relay.',
    ],
    decisions: [
      {
        topic: 'Abertura do sinistro com outbox',
        components: ['gw', 'intake', 'outbox'],
        withoutItFails: ['delivery'],
        choice: 'Gateway e serviço que, numa única transação, grava o sinistro e a primeira etapa pendente numa tabela outbox do mesmo banco e devolve o protocolo. Um relay lê o log do banco (CDC) e publica a etapa na fila.',
        why: 'O processamento leva de minutos a dias, e o segurado precisa do protocolo na hora. "Nenhum sinistro perdido" pede que gravar o sinistro e disparar o fluxo aconteçam juntos. Gravar no banco e publicar na fila em separado é uma escrita dupla: uma falha entre as duas deixa um sinistro gravado que ninguém processa. Com a outbox só há uma escrita, o commit, e a publicação deriva dele e se repete até dar certo.',
        pros: [
          'Resposta imediata ao segurado.',
          'Nenhum sinistro fica sem etapa: o sinistro e a primeira etapa entram juntos ou não entram, e o relay retoma do log depois de uma queda.',
          'Com a fila fora do ar, a abertura continua: as etapas esperam na outbox até o relay conseguir publicar.',
        ],
        cons: [
          'A entrega é pelo menos uma vez: se o relay cai depois de publicar e antes de registrar até onde leu, a etapa sai de novo, e os workers precisam descartar a repetida por (sinistro, etapa).',
          'Mais uma peça para operar (um conector CDC, como o Debezium, com acesso ao log do banco) e um atraso, de milissegundos a segundos, entre o commit e a etapa na fila.',
          'Documentos enviados junto com o pedido deixam a requisição grande e lenta; o upload direto ao storage resolve.',
        ],
        alternatives: [
          { option: 'Poller na tabela outbox', verdict: 'Um processo lê as linhas pendentes a cada ~1 s (SELECT … FOR UPDATE SKIP LOCKED), publica e marca como enviadas. Com 2 a 5 etapas/s, é tão válido quanto o CDC e mais simples de operar; custa uma consulta periódica ao banco e até ~1 s de atraso.' },
          { option: 'Gravar o sinistro e enfileirar a etapa em separado (escrita dupla)', verdict: 'Mais simples, mas uma falha entre as duas escritas deixa um sinistro gravado e nunca processado, ou uma etapa de um sinistro que não existe. Contraria "nenhum sinistro perdido".' },
          { option: 'Upload de documentos direto para o storage por URL assinada', verdict: 'Fotos e PDFs grandes não passam pela API. Deve ser o padrão.' },
        ],
      },
      {
        topic: 'Estado do workflow',
        components: ['claims'],
        choice: 'Banco relacional com o sinistro como máquina de estados, cada etapa, cada decisão com sua justificativa e evidências, e a tabela outbox das etapas pendentes.',
        why: '"Cada decisão registrada com justificativa e evidências" e "nunca pagar duas vezes" pedem um registro transacional e auditável. O pagamento usa uma chave de idempotência (sinistro + etapa de pagamento) com restrição de unicidade.',
        pros: [
          'Trilha de auditoria completa e consultável.',
          'Pagamento único garantido pelo banco.',
        ],
        cons: [
          'Esperas de 30 dias não podem ficar numa fila. Viram temporizadores gravados no banco (acordar em data X), e um agendador próprio, quando o prazo vence, grava a transição e a próxima etapa na outbox na mesma transação. É uma peça a mais para construir e testar.',
          'A máquina de estados cresce com cada exceção do negócio e precisa de versão para os sinistros já em andamento.',
        ],
        alternatives: [
          { option: 'Motor de workflow durável (Temporal, Step Functions)', verdict: 'É o caminho alternativo ao outbox próprio. O motor guarda o histórico de eventos de cada execução e despacha as tarefas e os temporizadores a partir dele (o Temporal grava os dois na mesma transação): o histórico faz o papel do outbox. Temporizadores de 30 dias, retries e retomada após falha vêm prontos. Para fluxos longos com esperas humanas, costuma valer mais que construir outbox, relay e agendador.' },
        ],
      },
      {
        topic: 'Fila de etapas e workers',
        components: ['steps', 'workers'],
        choice: 'Fila de etapas consumida por workers que leem os documentos, chamam o LLM e gravam o resultado de cada etapa, com a próxima etapa na outbox, na mesma transação.',
        why: 'As etapas são independentes e de duração variável. A fila distribui o trabalho, absorve picos e permite repetir uma etapa que falhou.',
        pros: [
          'Etapas repetíveis em caso de falha.',
          'Os workers escalam com o volume.',
        ],
        cons: [
          'Repetir uma etapa com efeito externo (pagar, notificar) exige idempotência.',
          'Filas comuns não aceitam atrasos de 30 dias (o SQS, por exemplo, aceita até 15 minutos).',
        ],
        alternatives: [
          { option: 'Coreografia por eventos', verdict: 'Cada etapa reage à anterior; com 5 a 15 etapas e esperas humanas, o fluxo fica difícil de acompanhar.' },
        ],
      },
      {
        topic: 'Extração com LLM e documentos',
        components: ['extract', 'docs'],
        choice: 'Documentos e fotos em object storage; OCR e LLM extraem os dados estruturados para as etapas de cobertura, valor e fraude.',
        why: 'O que hoje leva 5 dias de analista é ler documentos e conferir regras. A extração estruturada com LLM faz a leitura; as regras de cobertura e de valor ficam em código, auditáveis.',
        pros: [
          'Corta o tempo de análise de dias para minutos.',
          'As decisões de regra ficam em código, não no modelo.',
        ],
        cons: [
          'Erros de extração viram decisões erradas; os valores críticos precisam de validação e, acima de R$ 20 mil, de aprovação humana.',
          'Fotos e documentos são dados pessoais e precisam de controle de acesso e retenção.',
        ],
        alternatives: [
          { option: 'Modelos especializados de OCR e de detecção de danos', verdict: 'Mais baratos e previsíveis para tarefas específicas (ler a placa, estimar o dano); o LLM fica para o que é texto livre.' },
        ],
      },
    ],
    outOfScope: [
      'A espera por documentos do segurado, a fila de aprovação dos analistas e o pagamento da indenização não estão desenhados.',
      'O CDC aparece como uma aresta assíncrona do banco ao stream (tracejada), que leva só as escritas confirmadas: a abertura responde no commit, e o relay fica fora do p95.',
      'O simulador mede latência, sucesso e custo, não sinistros perdidos. A regra de escrita dupla reprova uma abertura que publique no stream por conta própria; a garantia do outbox em si (sinistro e etapa gravados juntos) vem da transação.',
      'Só a primeira etapa está desenhada. As seguintes passam pelo mesmo caminho (o worker grava o resultado e a próxima etapa na outbox, e o relay publica), mas o simulador conta uma extração por sinistro.',
    ],
  },

  'ia-pesquisa-multi-agente': {
    estimates: [
      '100 mil pesquisas/dia ≈ 1,2 pesquisa/s. Com duração média de ~10 minutos, pela lei de Little há ~700 pesquisas em andamento e até ~7 mil subagentes ativos.',
      'Tokens por pesquisa, pela referência: plano (2,4 mil) + 10 leituras (6,3 mil cada) + síntese (13,5 mil) ≈ 79 mil tokens, ~US$ 0,30 por pesquisa, ~US$ 30 mil/dia.',
      'Em paralelo, o tempo total fica perto do subagente mais lento; em sequência, seria a soma dos 10.',
    ],
    decisions: [
      {
        topic: 'Agente líder e plano',
        components: ['lead', 'planner'],
        choice: 'Um agente líder que pede o plano ao LLM, dispara os subagentes e no fim pede a síntese.',
        why: 'Dividir a pergunta em subtarefas independentes é o que permite o paralelismo. O líder também aplica o orçamento de custo da pesquisa e decide quando parar.',
        pros: [
          'Controle central do orçamento e do progresso.',
          'O plano é visível para o usuário acompanhar e refinar.',
        ],
        cons: [
          'Uma pesquisa de 20 minutos num único processo perde tudo se ele cair; o progresso precisa de checkpoints.',
          'Um plano ruim desperdiça todos os subagentes.',
        ],
        alternatives: [
          { option: 'Agente único que pesquisa em sequência', verdict: 'Mais barato e simples, mas muito mais lento e limitado pelo contexto de um só modelo.' },
        ],
      },
      {
        topic: 'Subagentes em paralelo',
        components: ['workers', 'web', 'reader'],
        choice: 'Subagentes em paralelo que buscam na web e leem as fontes com um LLM, devolvendo resumos com as fontes.',
        why: 'As subtarefas são independentes, e a busca na web é lenta (3× no teste). Em paralelo, o tempo total é o do mais lento. Resumir cada fonte no subagente evita lotar o contexto do sintetizador.',
        pros: [
          'Tempo total próximo ao do subagente mais lento.',
          'A falha de um subagente não perde a pesquisa: o líder segue com os outros ou tenta de novo.',
        ],
        cons: [
          'Dez subagentes multiplicam o custo por dez.',
          'O conteúdo da web é entrada não confiável (prompt injection).',
        ],
        alternatives: [
          { option: 'Modelo mais barato para leitura e mais forte para síntese', verdict: 'Ler e resumir são tarefas mais simples; um modelo menor nos subagentes corta boa parte do custo.' },
        ],
      },
      {
        topic: 'Síntese com citações',
        components: ['writer'],
        choice: 'LLM com contexto grande que escreve o relatório citando a fonte de cada afirmação.',
        why: 'O relatório precisa citar a fonte de cada afirmação. O sintetizador recebe os resumos com as fontes e é instruído a não afirmar nada sem uma delas.',
        pros: [
          'O relatório é verificável.',
          'Um modelo forte só na etapa final concentra o custo onde a qualidade mais importa.',
        ],
        cons: [
          'É a chamada mais cara (12 mil tokens de entrada, 1.500 de saída).',
          'Citações podem não bater com o conteúdo; uma etapa de verificação as confere.',
        ],
        alternatives: [
          { option: 'Agente verificador depois da síntese', verdict: 'Confere cada afirmação contra a fonte citada; aumenta a confiança e o custo.' },
        ],
      },
    ],
    outOfScope: [
      'O acompanhamento em tempo real, o cancelamento e o refinamento no meio do caminho e os checkpoints da pesquisa não estão desenhados.',
    ],
  },

  'ia-plataforma-execucao-duravel-agentes': {
    estimates: [
      '1 milhão de execuções/dia ≈ 12 novas por segundo, com 50 mil ativas ao mesmo tempo (a maioria esperando um humano, um evento ou um temporizador).',
      'Supondo 50 eventos de ~2 KB por execução, o histórico cresce ~100 GB/dia.',
      'Cada chamada ao LLM (3.000 tokens de entrada, 300 de saída) custa ~US$ 0,0135. Refazer chamadas a cada retomada multiplicaria o custo, além de duplicar efeitos externos.',
    ],
    decisions: [
      {
        topic: 'APIs de execução redundantes',
        components: ['lb', 'a-api-1', 'a-api-2'],
        withoutItFails: ['delivery'],
        choice: 'Duas APIs de execução atrás de um balanceador com retry; a queda de uma não para a plataforma.',
        why: 'No teste, um dos serviços cai por 15 s. Com duas instâncias e retry no balanceador, as requisições vão para a outra, sem erro para quem chama.',
        pros: [
          'A queda de uma instância é transparente.',
          'Deploy sem parada.',
        ],
        cons: [
          'O retry do balanceador pode repetir uma requisição que já tinha sido aceita: iniciar uma execução precisa de chave de idempotência.',
          'Com duas instâncias, a que sobra precisa ter folga para absorver todo o tráfego quando a outra cai.',
        ],
        alternatives: [
          { option: 'Mais instâncias com escala automática', verdict: 'O mesmo princípio, com mais capacidade; duas é o mínimo para tolerar uma falha.' },
        ],
      },
      {
        topic: 'Histórico de eventos (event sourcing)',
        components: ['history'],
        choice: 'Banco relacional replicado com o histórico de cada execução, só com inserções: cada passo concluído, cada resultado de ferramenta ou LLM, cada sinal externo.',
        why: 'Retomar do último passo e reexecutar a partir de um checkpoint são, na prática, repetir o histórico. O estado da execução é reconstruído lendo os eventos, e os resultados já gravados não são refeitos.',
        pros: [
          'Retomada exata depois de uma queda.',
          'Trace completo e reexecução para depuração.',
        ],
        cons: [
          'Execuções de dias acumulam históricos longos; é preciso fazer snapshots periódicos.',
          'O código do agente precisa ser determinístico na repetição (sem relógio nem aleatoriedade fora dos eventos).',
        ],
        alternatives: [
          { option: 'Guardar só o estado atual (checkpoint)', verdict: 'Mais simples, mas perde o trace e a capacidade de reexecutar do meio para depurar.' },
        ],
      },
      {
        topic: 'Stream de tarefas e workers',
        components: ['tasks', 'b-workers'],
        choice: 'Stream de tarefas alimentado pelo histórico (CDC: cada evento gravado vira tarefa), consumido por workers sem estado que reconstroem a execução pelo histórico, executam o próximo passo e gravam o resultado.',
        why: 'Sem estado nos workers, qualquer worker pode continuar qualquer execução, e a queda de um worker não perde trabalho: a tarefa volta e outro a pega. A tarefa nasce do evento já gravado, e não de uma segunda escrita da API: assim não existe execução iniciada sem histórico nem histórico sem tarefa. No simulador, a aresta tracejada do histórico para o stream é esse CDC, e a meta de entrega confere que as tarefas chegam ao fim do trabalho dos workers e do LLM.',
        pros: [
          'Os workers escalam e caem sem perder execuções.',
          'Limites de concorrência por time são aplicados no consumo.',
        ],
        cons: [
          'Partições de stream limitam o paralelismo e não oferecem temporizadores por execução; plataformas como o Temporal usam filas de tarefas apoiadas no banco.',
          'Uma tarefa repetida executa o passo de novo; só a idempotência evita o efeito duplicado.',
        ],
        alternatives: [
          { option: 'Adotar o Temporal (ou similar) em vez de construir', verdict: 'Já implementa histórico, repetição, temporizadores e filas. Para 50 times, construir uma plataforma própria raramente compensa.' },
        ],
      },
      {
        topic: 'Chamadas ao LLM e efeitos externos',
        components: ['llm'],
        choice: 'Cada chamada ao LLM ou a uma ferramenta é uma atividade com resultado gravado no histórico; efeitos externos levam uma chave de idempotência (o id da atividade).',
        why: '"Nenhuma ação com efeito externo executada duas vezes por causa de uma retomada": a execução é pelo menos uma vez, e o efeito fica uma vez só porque o destino deduplica pela chave. Os resultados gravados não são pedidos de novo ao LLM. São duas implantações do modelo: uma segura ~30 chamadas/s desse tamanho, e a rampa chega a 40/s. Com uma só, o stream acumula, as tarefas passam do timeout e só ~65% são entregues, sem que a taxa de sucesso da API mostre nada.',
        pros: [
          'Retomar não refaz chamadas caras.',
          'Os efeitos externos não se duplicam.',
        ],
        cons: [
          'Sistemas externos sem suporte a idempotência continuam um risco; precisam de verificação antes de repetir.',
          'Gravar cada resultado no histórico aumenta o volume e pode guardar dados sensíveis das respostas.',
        ],
        alternatives: [
          { option: 'Exatamente uma vez distribuído (transações entre sistemas)', verdict: 'Na prática, inviável entre sistemas independentes. Pelo menos uma vez com idempotência é o padrão.' },
        ],
      },
    ],
    outOfScope: [
      'O versionamento de agentes e fluxos, os limites de custo por time, as pausas esperando humanos e o trace navegável não estão desenhados.',
    ],
  },
};
