// Why each interview reference is drawn the way it is. Numbers come from the
// statement; assumptions are labeled as such. Terms are in DOCS.md.

import type { ReferenceRationale } from '../types';

export const INTERVIEW_RATIONALES: Record<string, ReferenceRationale> = {
  'entrevista-rate-limiter-distribuido': {
    estimates: [
      '500 mil requisições/s em 40 instâncias de gateway ≈ 12,5 mil/s por instância. Cada requisição consulta pelo menos um contador.',
      '2 milhões de chaves × ~3 regras × ~64 bytes por balde (fichas, último horário, chave) ≈ 400 MB: o estado inteiro cabe em memória com folga.',
      'Orçamento de 5 ms no p99: uma ida ao Redis na mesma zona leva 0,3 a 1 ms. Uma ida a outra região (30 a 80 ms) está fora de questão no caminho da requisição.',
    ],
    decisions: [
      {
        topic: 'Onde o limite é aplicado',
        components: ['gw'],
        choice: 'No API Gateway, antes de qualquer serviço, com as regras carregadas em memória e atualizadas sem deploy.',
        why: 'O objetivo é proteger todos os serviços atrás do gateway, e o pedido abusivo precisa morrer antes de consumir qualquer recurso. As regras (por chave, usuário e rota) vêm de um serviço de configuração e são recarregadas a quente.',
        pros: [
          'Um ponto único de aplicação para todos os serviços.',
          'O 429 sai antes de qualquer trabalho caro.',
          'As regras mudam sem deploy do gateway.',
        ],
        cons: [
          'O gateway passa a depender do armazenamento dos contadores; é preciso decidir o que fazer quando ele falha.',
          'Limites por recurso interno (por exemplo, por tabela do banco) não cabem no gateway.',
        ],
        alternatives: [
          { option: 'Limite em cada serviço', verdict: 'Mais preciso para recursos internos, mas cada time reimplementa a lógica e o abuso chega até o serviço antes de ser barrado. Bom como segunda camada.' },
        ],
      },
      {
        topic: 'Algoritmo e armazenamento dos contadores',
        components: ['counters'],
        choice: 'Token bucket por chave/regra num Redis em cluster, atualizado de forma atômica por um script Lua. No simulador, aparece como um cache com acerto 0, porque toda requisição passa por ele.',
        why: 'O token bucket permite rajadas curtas até o tamanho do balde e mantém a média, exatamente o requisito "rajadas acima da média, dentro de um teto". O Redis compartilhado faz as 40 instâncias aplicarem o mesmo limite, e o script Lua faz "ler, calcular e gravar" de forma atômica numa só ida.',
        pros: [
          'Limites globais corretos entre as 40 instâncias.',
          'Rajadas permitidas, média controlada.',
          'Uma ida de ~1 ms por verificação.',
        ],
        cons: [
          '500 mil operações/s exigem um cluster Redis com vários shards (supondo ~100 mil op/s por shard com Lua, ~5 a 10 shards).',
          'Uma chave muito usada concentra a carga num shard.',
        ],
        alternatives: [
          { option: 'Janela deslizante aproximada (contador da janela atual + parte da anterior)', verdict: 'Mais simples de explicar e de expor no X-RateLimit-Remaining, com precisão boa; não modela rajadas tão bem quanto o balde.' },
          { option: 'Contadores locais em cada instância, sincronizados de tempos em tempos', verdict: 'Sem ida à rede no caminho, mas o limite fica aproximado (pode passar até 40× do limite por instante). Bom para limites altos e não críticos.' },
        ],
      },
      {
        topic: 'Quando os contadores ficam lentos ou caem',
        components: [],
        choice: 'Timeout curto (~2 ms) na consulta ao Redis. Ao estourar: deixar passar (fail-open) para a maioria das rotas e bloquear (fail-closed) para as sensíveis, como o login.',
        why: 'Esta é a pergunta central do enunciado. Bloquear tudo quando o Redis falha transforma uma falha do rate limiter numa queda total da API. Liberar tudo deixa o login aberto a força bruta. A decisão por rota equilibra as duas coisas.',
        pros: [
          'Uma falha do Redis não derruba a API.',
          'As rotas de segurança continuam protegidas.',
        ],
        cons: [
          'Durante a falha, os limites ficam frouxos nas rotas fail-open.',
          'A política precisa ser testada periodicamente (injeção de falhas), ou só se descobre que está errada no incidente.',
        ],
        alternatives: [
          { option: 'Fallback para limite local por instância durante a falha', verdict: 'Melhor que fail-open puro: cada instância aplica 1/40 do limite até o Redis voltar.' },
        ],
      },
      {
        topic: 'Serviços protegidos',
        components: ['api', 'data'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'A API pública e seus dados ficam atrás do limite, dimensionados para o tráfego permitido, e não para o abusivo.',
        why: 'O valor do rate limiter é permitir dimensionar os serviços pelo tráfego legítimo. O incidente do enunciado (um cliente em loop derrubando o banco) não se repete se o limite cortar antes.',
        pros: [
          'Capacidade e custo dimensionados pelo uso legítimo.',
          'O banco fica protegido de loops de clientes.',
        ],
        cons: [
          'Se os limites forem mais altos que a capacidade real, o banco ainda pode cair: limites e capacidade precisam ser revistos juntos.',
          'Limites conservadores demais recusam clientes legítimos que poderiam ser atendidos.',
        ],
        alternatives: [
          { option: 'Controle de carga adaptativo (load shedding pela latência)', verdict: 'Complementa o rate limit: recusa tráfego quando o serviço está saturado, independente de cota.' },
        ],
      },
      {
        topic: 'Duas regiões',
        components: [],
        choice: 'Contadores independentes por região, com o limite dividido entre elas (ou sincronizado de forma assíncrona).',
        why: 'Consultar um contador global em outra região estouraria os 5 ms. Como a maior parte do tráfego de uma chave costuma vir de uma região, dividir o limite (ou sincronizar a cada segundo) dá uma aproximação boa.',
        pros: [
          'A latência fica dentro do orçamento.',
          'Uma região não depende da outra.',
        ],
        cons: [
          'Um cliente que usa as duas regiões pode passar um pouco do limite total.',
          'Se o tráfego de uma chave muda de região (num failover), o limite dividido fica errado até ser rebalanceado.',
        ],
        alternatives: [
          { option: 'Contador global com replicação síncrona', verdict: 'Exato, mas a latência entre regiões no caminho de toda requisição é inaceitável aqui.' },
        ],
      },
    ],
    outOfScope: [
      'O serviço de regras, os cabeçalhos de resposta e as métricas de quem está sendo limitado não estão desenhados.',
      'O simulador modela os contadores como um cache com 0% de acerto: toda requisição passa por eles.',
    ],
  },

  'entrevista-notificacoes-multicanal': {
    estimates: [
      '300 milhões de notificações/dia ≈ 3,5 mil/s em média; uma campanha leva a 20 mil/s. No simulador, 1 req/s ≈ 8 notificações/s: a base de 600/s ≈ 4,8 mil/s e o pico de 2.400/s ≈ 19 mil/s.',
      'Supondo que 10% sejam transacionais (código de login, pagamento aprovado): ~480/s reais na base. O prazo de 5 s vale só para elas; uma campanha pode levar minutos sem quebrar nenhum requisito.',
      'Com uma fila só, o código de login espera tudo o que entrou antes dele. Supondo uma campanha de 2 milhões de mensagens drenada a 8 mil/s, um código que chega logo depois dela espera ~250 s: 50 vezes o prazo de 5 s.',
      'Cota de campanhas pela Lei de Little: 1.000 envios/s simulados × 0,75 s (o provedor 5× mais lento) × até 3 tentativas ≈ 2.250 chamadas simultâneas; a referência reserva 18 × 128 = 2.304. A transacional precisa de 240/s × 0,75 s × 3 ≈ 540 no pior caso (pico e lentidão juntos) e tem 5 × 128 = 640.',
      'Cada canal tem provedores com limites e preços próprios: SMS custa centavos por mensagem, e push e e-mail custam muito menos.',
    ],
    decisions: [
      {
        topic: 'API de notificações por classe',
        components: ['gw', 'notify-tx', 'notify-bulk'],
        choice: 'Gateway com cota por time que separa as rotas: o envio a um usuário de um tipo transacional vai para a API transacional; o envio a um segmento e os tipos de marketing vão para a API de campanhas. As duas validam, consultam as preferências, registram a intenção com uma chave de idempotência e enfileiram na fila da sua classe. No simulador, o gateway divide o tráfego por peso, 1 para 9.',
        why: 'A prioridade é decidida na entrada pelo tipo da notificação (um catálogo diz que "código de login" é transacional e "promoção" é campanha), não pela palavra de quem chama. Separar as APIs faz o isolamento começar ali: um disparo de 20 mil/s ocupa as threads da API de campanhas, não as da transacional. A chave de idempotência fornecida pelo time (por exemplo, "pedido-123-pago") é o que impede a mesma notificação de sair duas vezes quando o time repete a chamada.',
        pros: [
          'Uma campanha não disputa threads da API com o código de login.',
          'Os times recebem a resposta em ms, sem esperar o provedor.',
          'A idempotência na entrada barra os duplicados vindos de retries dos times.',
        ],
        cons: [
          'A classe precisa de governança: se cada time escolher a própria prioridade, tudo vira transacional. O catálogo de tipos e uma cota por time na rota transacional evitam isso.',
          'A chave de idempotência precisa ficar guardada por um prazo (por exemplo, 24 h), num armazenamento com escrita condicional, e a API precisa exigi-la.',
          'São dois pools de API para operar e dimensionar.',
        ],
        alternatives: [
          { option: 'Uma API só, que classifica e escolhe a fila', verdict: 'Mais simples e comum. Funciona enquanto a API tiver folga no pico das campanhas; o que não pode ser compartilhado é a fila, os workers e a cota do provedor.' },
          { option: 'Cada time continua enviando direto aos provedores', verdict: 'É a situação atual do enunciado: duplicados, atrasos e nenhuma visibilidade. A plataforma central existe para acabar com isso.' },
        ],
      },
      {
        topic: 'Preferências',
        components: ['prefs'],
        choice: 'NoSQL por usuário (canais, tipos permitidos, idioma, horário de silêncio), lido pelas duas APIs em toda notificação.',
        why: 'A consulta é sempre por usuário, sem joins, e muito mais leitura que escrita (~5% de escritas). Um banco chave-valor atende os 20 mil/s do pico.',
        pros: [
          'Leitura por chave rápida e escalável.',
          'Esquema flexível para novos tipos de preferência.',
        ],
        cons: [
          'É o único recurso que as duas classes compartilham: numa campanha muito maior, as leituras do marketing disputam com as do login. Um cache de preferências na API de campanhas, ou uma réplica só para ela, fecha essa brecha.',
          'O horário de silêncio exige adiar a entrega, não descartar: é preciso um agendamento.',
        ],
        alternatives: [
          { option: 'Relacional', verdict: 'Funciona bem com 50 milhões de usuários e facilita os relatórios de consentimento; o NoSQL vence pela escala de leitura nas campanhas.' },
        ],
      },
      {
        topic: 'Filas de envio por prioridade',
        components: ['q-tx', 'q-bulk'],
        withoutItFails: ['p95'],
        choice: 'Duas filas duráveis, cada uma com os seus workers. A transacional drena até 1.000/s simulados, mais de 4× o pico das transacionais (240/s), e não acumula. A de campanhas tem vazão limitada a 1.000/s (≈ 8 mil/s reais), menos da metade dos 2.160/s que chegam no pico: o excesso espera na fila.',
        why: 'É a resposta à pergunta central. O código de login só entra numa fila com outras transacionais, então a sua espera depende do volume transacional, não do tamanho da campanha. A campanha vira backlog, não erro nem excesso no provedor. No simulador, a fila de campanhas chega a ~11,6 mil mensagens no fim do pico (~11 s de espera) e esvazia uns 25 s depois, enquanto a transacional fica em zero o tempo todo. O simulador não mede o tempo até a entrega por classe: a evidência está no contador de cada fila, não na meta de p95.',
        pros: [
          'A espera do código de login não depende do tamanho da campanha.',
          'O pico de campanha vira fila, não erro, e a vazão para o provedor nunca passa da cota.',
          'Cada classe tem a sua política: um código de login com 10 minutos de atraso deve ser descartado, uma promoção pode esperar.',
        ],
        cons: [
          'Uma campanha grande leva minutos para sair; o marketing precisa ver o progresso e a previsão de término.',
          'Uma tempestade dentro da própria classe (um bug que dispara códigos de login em loop) ainda congestiona a fila transacional: a cota por time na rota transacional continua necessária.',
          'Com entrega pelo menos uma vez, o worker precisa checar se a notificação já foi enviada antes de reenviar.',
        ],
        alternatives: [
          { option: 'Uma fila só, com prioridade por mensagem', verdict: 'Parece mais simples, mas costuma ser pior. Muitos brokers não têm prioridade (SQS, Kafka), e os que têm só reordenam o que ainda não foi entregue ao consumidor. Os workers e a cota do provedor continuam compartilhados: um lote de campanha lento ocupa o worker de que o login precisava. E a prioridade estrita deixa as campanhas sem vazão quando há muitas transacionais. Filas separadas isolam capacidade, não só a ordem.' },
          { option: 'Filas por prioridade e por canal (push, e-mail, SMS)', verdict: 'O próximo passo: cada canal tem provedor, cota e latência próprios, e um SMS lento não deve segurar o push. Multiplica filas e workers (2 classes × 3 canais = 6); a referência desenha só o eixo da pergunta central, a prioridade.' },
          { option: 'Uma fila só, com mais workers', verdict: 'Não resolve: a ordem continua sendo a de chegada, e o provedor limita a vazão de qualquer jeito. Mais workers só fazem a campanha bater na cota mais cedo.' },
        ],
      },
      {
        topic: 'Workers e cotas dos provedores',
        components: ['sender-tx', 'sender-bulk', 'providers-tx', 'providers-bulk'],
        choice: 'Workers dedicados por classe, com até 2 retries, backoff exponencial e jitter. Nos provedores, uma cota para cada classe (contas, subcontas ou IPs de envio diferentes): 5 × 128 chamadas simultâneas para as transacionais e 18 × 128 para as campanhas.',
        why: 'O isolamento precisa chegar ao provedor: se a campanha usa a mesma conta, ela consome o limite de envio (mensagens por segundo no SMS, taxa por IP no e-mail) e o código de login volta com erro 429. No e-mail, separar IPs e domínios também protege a reputação: uma reclamação de spam no marketing não manda o código para a caixa de spam. Os provedores falham (1%) e ficam 5× mais lentos no teste, e a cota de campanhas tem folga para os retries nessa lentidão (a conta está nas estimativas). No teste, a lentidão fica abaixo desse pior caso, e 8 × 128 daria os mesmos números; a folga de 18 × 128 é para quando as 3 tentativas coincidem com a lentidão no pico, a conta das estimativas.',
        pros: [
          'O código de login nunca disputa a cota do provedor com as campanhas.',
          'As falhas transitórias não viram notificação perdida.',
          'A reputação do e-mail transacional fica protegida do marketing.',
        ],
        cons: [
          'Timeout não significa "não entregue": o retry pode duplicar a mensagem se o provedor não aceitar chave de idempotência.',
          'A folga é fixa: se a lentidão passar de 5×, os retries voltam a passar da cota. Em produção, a vazão das campanhas deve cair sozinha quando o provedor fica lento (limite adaptativo), com circuit breaker.',
          'A cota transacional fica ociosa quase o tempo todo, e são dois contratos ou subcontas para gerir.',
        ],
        alternatives: [
          { option: 'Uma cota só, com a vazão das campanhas limitada abaixo dela', verdict: 'Funciona enquanto o provedor está saudável. Quando ele fica lento, os retries das campanhas ocupam a cota de que o login precisa; cotas separadas tornam a reserva explícita.' },
          { option: 'Vários provedores por canal com troca automática', verdict: 'Aumenta a disponibilidade e a entrega; custa conciliar os status de entrega de cada provedor.' },
        ],
      },
    ],
    outOfScope: [
      'Templates, a expansão de um segmento em mensagens, o agendamento por horário de silêncio, o armazenamento das chaves de idempotência e o status de entrega (os webhooks dos provedores) não estão desenhados.',
      'O p95 avaliado é o da chamada à API, até a fila confirmar o recebimento. O simulador não mede o tempo até a entrega por classe, nem conta como falha uma notificação que a fila aceitou e o provedor não entregou. O efeito das filas separadas aparece no contador de cada fila e nas métricas de cada provedor; a cota foi dimensionada pela conta das estimativas, não pela meta.',
      'O gateway divide por uma fração fixa (1 transacional para 9 de campanha). No pico do simulador, as transacionais crescem 4× junto com as campanhas; na vida real, o pico é quase todo de campanha.',
      'A vazão das campanhas é fixa (1.000/s). O simulador não modela limite adaptativo nem a volta para a fila de uma mensagem que falhou; por isso a cota de campanhas tem folga para os retries.',
    ],
  },

  'entrevista-autocomplete-busca': {
    estimates: [
      '20 milhões de usuários × 10 buscas × 6 requisições = 1,2 bilhão de requisições/dia ≈ 14 mil/s em média, ~40 mil/s no pico (supondo 3×).',
      'Orçamento de 100 ms no p99 com a rede móvel: a rede leva 50 a 80 ms, então o servidor tem uns 20 ms.',
      'Supondo 10 milhões de buscas distintas relevantes e ~10 prefixos úteis por busca, com o top 10 pré-calculado por prefixo, o índice tem ~100 milhões de entradas: alguns GB, cabe em memória.',
    ],
    decisions: [
      {
        topic: 'Borda para prefixos populares',
        components: ['edge'],
        choice: 'CDN com cache dos prefixos curtos e populares (~60% de acerto), com TTL de minutos.',
        why: 'Os prefixos de 1 a 3 letras são poucos e respondem pela maior parte das requisições. Servi-los na borda economiza a parte mais cara do orçamento: a rede até a região.',
        pros: [
          'A latência fica perto da rede do usuário.',
          'Tira mais da metade do tráfego da origem.',
        ],
        cons: [
          'A personalização impede o cache compartilhado: a parte personalizada precisa ser mesclada no cliente ou num segundo pedido.',
          'O TTL atrasa as tendências em alguns minutos (dentro da meta de 1 h).',
        ],
        alternatives: [
          { option: 'Cache no próprio app (prefixos já buscados)', verdict: 'Grátis e instantâneo para o usuário que apaga e redigita; complementa a CDN.' },
        ],
      },
      {
        topic: 'API de sugestões',
        components: ['lb', 'suggest'],
        choice: 'Balanceador e API sem estado que normaliza o prefixo (minúsculas, sem acento) e consulta o cache e o índice.',
        why: 'A normalização resolve "cafe encontra café". A API é leve (3 ms) e escala com o tráfego diurno.',
        pros: [
          'A normalização num lugar só serve para a consulta e para a indexação.',
          'Escala horizontal.',
        ],
        cons: [
          'Normalizar remove distinções legítimas (por exemplo, marcas com acento); exibir a forma original exige guardá-la.',
          'Com uma requisição por tecla, a API recebe muitas chamadas cujo resultado o usuário nem chega a ver.',
        ],
        alternatives: [
          { option: 'Debounce no cliente (esperar ~100 ms sem digitar)', verdict: 'Reduz muito o número de requisições sem piorar a experiência. Deveria existir de qualquer forma.' },
        ],
      },
      {
        topic: 'Cache de prefixos',
        components: ['prefixes'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Cache com ~85% de acerto guardando a lista pronta do top 10 por prefixo.',
        why: 'A distribuição de prefixos é muito concentrada. Guardar a resposta pronta evita recalcular o top 10 a cada tecla.',
        pros: [
          'Resposta em ~1 ms para a maioria dos prefixos.',
          'Protege o índice dos picos.',
        ],
        cons: [
          'Precisa ser invalidado ou expirar a cada nova versão do índice (por hora).',
          'Os termos bloqueados precisam sair também do cache, não só do índice.',
        ],
        alternatives: [
          { option: 'Índice inteiro em memória em cada instância', verdict: 'Com alguns GB, cabe; elimina o cache e o índice remoto, ao custo de distribuir um arquivo novo a cada hora para todas as instâncias.' },
        ],
      },
      {
        topic: 'Índice de sugestões',
        components: ['idx'],
        withoutItFails: ['successRate'],
        choice: 'Índice de busca (com completion suggester ou edge n-grams) reconstruído a cada hora a partir dos logs de busca, já sem os termos bloqueados.',
        why: 'O índice responde prefixos raros que não estão em cache e é a fonte do ranking por popularidade. Reconstruir por hora a partir dos logs cumpre "tendências em até 1 hora" sem atualizar o índice a cada busca.',
        pros: [
          'Suporte pronto a prefixos, acentos e ranking.',
          'A reconstrução periódica é simples e fácil de reverter (trocar o alias para a versão anterior).',
        ],
        cons: [
          'O pipeline de logs → contagens → índice precisa rodar em menos de 1 h, de forma confiável.',
          'Termos que viralizam entre duas reconstruções aparecem com atraso.',
        ],
        alternatives: [
          { option: 'Trie em memória com o top-k em cada nó', verdict: 'A estrutura clássica: a busca custa o tamanho do prefixo. Muito rápida e compacta; exige construir e distribuir a estrutura por conta própria.' },
          { option: 'Contagem em tempo real por stream para tendências', verdict: 'Pega a viralização em minutos; vale como complemento quando 1 hora não basta.' },
        ],
      },
    ],
    outOfScope: [
      'O pipeline que conta as buscas nos logs e gera o índice por hora, a lista de termos bloqueados e a personalização não estão desenhados.',
    ],
  },

  'entrevista-entrega-webhooks': {
    estimates: [
      '80 milhões de eventos/dia ≈ 930/s em média, ~2,8 mil/s no pico (supondo 3×).',
      'Cada evento vira uma transação com o evento e uma entrega por endpoint assinante: supondo 1,5 endpoint por evento, ~2,5 linhas por transação e ~7 mil linhas/s no pico.',
      'Com endpoints que levam até 30 s, cada entrega lenta ocupa uma conexão por 30 s: 1% dos eventos indo para endpoints lentos já prende ~280 conexões no pico.',
      'Supondo que ~5% das entregas falhem nas tentativas curtas (endpoint lento ou fora do ar), ~47/s em média passam a ter uma próxima tentativa agendada no registro; cada uma pode voltar várias vezes ao longo dos 3 dias.',
      'Guardando ~2 KB por evento e por 30 dias para histórico e reenvio: ~160 GB/dia, ~5 TB no total.',
    ],
    decisions: [
      {
        topic: 'Ingestão de eventos',
        components: ['lb', 'ingest'],
        choice: 'Serviço que recebe o evento do serviço de pagamentos e, numa única transação no registro, grava o evento e uma entrega pendente para cada endpoint assinante (outbox). Responde depois do commit; quem publica é o relay.',
        why: 'O problema do enunciado é o pagamento esperar o lojista: receber, gravar e responder em milissegundos separa os dois. A transação única é o que cumpre "entregue ou registrado como não entregue": se o commit aconteceu, a entrega pendente existe e o relay vai publicá-la; se não aconteceu, o serviço de pagamentos recebe erro e reenvia. Não existe o estado "registrado e nunca enviado".',
        pros: [
          'O processamento de pagamentos nunca espera um lojista.',
          'Uma escrita durável só: não há janela entre registrar e enfileirar.',
          'Todo evento aceito tem uma entrega pendente no registro antes de qualquer tentativa.',
        ],
        cons: [
          'O serviço de pagamentos reenvia depois de um timeout, então o mesmo evento pode chegar duas vezes: a ingestão deduplica pelo id do evento (restrição de unicidade no registro).',
          'Resolver os endpoints assinantes dentro da transação a deixa mais longa para lojistas com muitos endpoints.',
          'É mais um serviço no caminho do evento: se ele cair, o serviço de pagamentos precisa guardar o evento e reenviar.',
        ],
        alternatives: [
          { option: 'Gravar no registro e publicar na fila em paralelo (escrita dupla)', verdict: 'Dispensa o relay, mas uma queda entre as duas escritas deixa um evento registrado e nunca enviado, ou enviado sem registro. Não cumpre o requisito.' },
          { option: 'Outbox transacional no próprio serviço de pagamentos', verdict: 'O evento nasce na mesma transação do pagamento, então nem a chamada à ingestão pode se perder. Vale quando o time de pagamentos aceita a tabela de outbox e o CDC no seu banco; o serviço dedicado deixa essa peça fora do caminho de pagamento.' },
        ],
      },
      {
        topic: 'Registro de entregas e outbox',
        components: ['log'],
        choice: 'Banco relacional com cada evento, cada entrega (que é também a linha do outbox), cada tentativa, o status e a próxima tentativa agendada.',
        why: 'O lojista precisa ver o histórico e reenviar, e o requisito é "entregue ou registrado como não entregue". Com o outbox no mesmo banco, o registro é a fonte da verdade e também a origem de tudo o que vai para a fila: uma entrega só chega à fila se está no registro.',
        pros: [
          'Histórico consultável e reenvio sob demanda.',
          'O status e a próxima tentativa de cada entrega ficam auditáveis.',
          'A transação da ingestão cobre o evento e as entregas de uma vez.',
        ],
        cons: [
          'O volume (milhões de tentativas por dia) pede particionamento por data e limpeza periódica.',
          'O banco recebe a ingestão, o resultado de cada tentativa, o agendador e a leitura do CDC; consultas de histórico no pico competem com tudo isso, e réplicas de leitura ajudam.',
        ],
        alternatives: [
          { option: 'NoSQL particionado por lojista', verdict: 'Escala sem sharding manual, e alguns oferecem um stream de mudanças que serve de relay (como o DynamoDB Streams). O relacional ganha pelas consultas de suporte e pelos relatórios.' },
        ],
      },
      {
        topic: 'Relay do outbox por CDC',
        components: ['cdc'],
        choice: 'Change Data Capture (por exemplo, Debezium lendo o log do banco) publicando cada entrega pendente num stream particionado pelo id do endpoint.',
        why: 'O relay transforma a linha confirmada em mensagem sem que a ingestão publique nada. Lendo o log de transações, ele só vê o que foi confirmado e não pula linhas: se cair, retoma da última posição lida. Particionar pelo endpoint mantém, no stream, a ordem dos eventos de cada endpoint.',
        pros: [
          'Nenhuma entrega confirmada fica sem publicar: se está no registro, chega ao stream.',
          'Publicar não está no caminho da resposta da ingestão.',
          'O stream guarda as mensagens por dias e permite reprocessar a partir de uma posição.',
        ],
        cons: [
          'Pelo menos uma vez: depois de uma queda, o relay republica algumas entregas, e o despachante e o lojista deduplicam pelo id da entrega.',
          'Mais uma peça para operar (conector de CDC e stream), e o atraso do relay entra no tempo até a primeira tentativa.',
        ],
        alternatives: [
          { option: 'Poller do outbox (consulta das pendentes a cada poucos segundos)', verdict: 'Mais simples, sem CDC, mas soma o intervalo do polling a cada entrega e põe mais consultas no banco. Bom para começar ou com volume menor.' },
        ],
      },
      {
        topic: 'Isolamento entre lojistas',
        components: ['dispatch', 'q'],
        choice: 'Um despachante consome o stream e põe cada entrega na fila do seu endpoint, que tem limite de concorrência próprio; entregas para endpoints desativados não entram.',
        why: 'É a pergunta central: um lojista lento não pode ocupar todos os entregadores. Se os entregadores lessem direto do stream, um endpoint de 30 s seguraria a partição inteira, com os outros endpoints que caíram nela. Com uma fila e um limite de concorrência por endpoint, um endpoint de 30 s ocupa só as suas vagas e os demais seguem.',
        pros: [
          'Um lojista lento ou fora do ar só afeta a si mesmo.',
          'A fila de cada endpoint mantém a ordem dos seus eventos.',
        ],
        cons: [
          'Ordem estrita com retries gera bloqueio: um evento falhando segura todos os seguintes daquele endpoint.',
          'Uma fila por endpoint são 200 mil filas ou mais: pede um broker que aguente muitas filas pequenas, ou filas lógicas sobre poucas filas físicas.',
        ],
        alternatives: [
          { option: 'Número de sequência no payload, sem ordem estrita na entrega', verdict: 'Deixa o lojista reordenar (ou ignorar os eventos antigos). Evita o bloqueio e é o que a maioria das plataformas de pagamento faz.' },
          { option: 'Entregadores lendo direto do stream', verdict: 'Uma peça a menos, mas a ordem por partição faz um endpoint lento atrasar todos os que caem na mesma partição.' },
        ],
      },
      {
        topic: 'Entregadores e retentativas curtas',
        components: ['deliver', 'partners'],
        choice: 'Workers com timeout de 10 a 15 s, assinatura HMAC, até 3 retries com backoff exponencial e jitter (segundos) e desativação automática de endpoints que falham sem parar. O resultado de cada tentativa é gravado no registro.',
        why: 'A maioria das falhas é passageira e passa em segundos; repetir ali mesmo evita a volta pelo registro. A assinatura HMAC permite ao lojista verificar a origem, e desativar endpoints mortos impede gastar capacidade com eles.',
        pros: [
          'Falhas passageiras se resolvem em segundos, sem passar pelo agendador.',
          'O lojista verifica a autenticidade de cada requisição.',
        ],
        cons: [
          'Pelo menos uma vez significa duplicados: o lojista precisa deduplicar pelo id do evento.',
          'Gravar o resultado de cada tentativa soma uma escrita por tentativa ao registro.',
        ],
        alternatives: [
          { option: 'Circuit breaker por endpoint', verdict: 'Para de tentar um endpoint caído por um tempo, em vez de gastar uma tentativa por evento. Complementa a desativação.' },
        ],
      },
      {
        topic: 'Retentativas longas a partir do registro',
        components: ['retry-scheduler'],
        choice: 'Quando as retentativas curtas se esgotam, a entrega fica no registro com a próxima tentativa agendada (minutos, depois horas). Um agendador busca as que venceram e as marca como pendentes de novo, e o CDC as republica pelo mesmo caminho. Depois de 3 dias sem sucesso, a entrega fica registrada como não entregue e o lojista é avisado.',
        why: 'Pelo menos uma vez por 3 dias pede tentativas espaçadas em horas, que não cabem num backoff em memória: um worker reiniciado perderia a espera, e a fila ficaria cheia de mensagens paradas. Com a próxima tentativa no registro, a espera sobrevive a quedas, o reenvio manual do lojista usa o mesmo caminho e o status final fica junto do histórico.',
        pros: [
          'As esperas de horas sobrevivem a deploys e quedas dos workers.',
          'Primeira tentativa, retentativa agendada e reenvio manual passam pelo mesmo caminho.',
          'O lojista vê no histórico quando será a próxima tentativa.',
        ],
        cons: [
          'A busca pelas vencidas consulta o registro o tempo todo e precisa de índice pela próxima tentativa; com mais de uma instância, cada uma pega um lote diferente (por exemplo, com FOR UPDATE SKIP LOCKED no PostgreSQL).',
          'Um endpoint que volta depois de horas fora recebe de uma vez tudo o que venceu; o jitter no agendamento e o limite por endpoint evitam a rajada.',
        ],
        alternatives: [
          { option: 'Fila com entrega atrasada ou filas por tempo de espera (1 min, 10 min, 1 h)', verdict: 'Tira a consulta do banco, mas a espera fica num lugar e o status em outro, e muitos brokers limitam o atraso a minutos (no SQS, 15).' },
        ],
      },
    ],
    outOfScope: [
      'O cadastro de endpoints e assinaturas e o painel do lojista não estão desenhados.',
      'O CDC aparece como uma aresta assíncrona do registro ao relay (tracejada), que leva só as escritas confirmadas: a ingestão e o agendador respondem no commit, e o relay fica fora do p95. O simulador não mede mensagens perdidas; a regra de escrita dupla reprova uma ingestão que publique no stream por conta própria.',
      'A gravação de cada tentativa no registro pelos entregadores não está desenhada: a seta de volta (entregadores → registro) fecharia um ciclo com o relay, e o motor dividiria as entregas entre os parceiros e o registro. O agendador gera só a carga das retentativas longas (5% do tráfego, suposição); a espera de horas entre as tentativas não é simulada.',
      'Todos os parceiros são um componente só e o caos deixa todos lentos ao mesmo tempo, então o isolamento entre endpoints não é medido: o teste mostra que a lentidão dos parceiros não chega à ingestão. O motor também não prende um entregador enquanto o parceiro demora.',
    ],
  },

  'entrevista-pagamentos-ledger': {
    estimates: [
      '5 milhões de pedidos/dia, pico de 1.500 pagamentos/s no jantar de sexta.',
      'Cada pagamento gera ~6 lançamentos (cliente, restaurante, entregador, taxa da plataforma, adquirente): ~30 milhões de linhas/dia, ~11 bilhões por ano no ledger.',
      'Uma cobrança passa por pelo menos 3 sistemas (API, ledger, adquirente), e qualquer um pode cair no meio: o problema é garantir o efeito exatamente uma vez, não a chamada.',
      'Cada pagamento gera uma linha no outbox: até 1.500 linhas/s a publicar no pico. Guardando as linhas publicadas por 3 dias para reprocessamento (suposição), a tabela fica em ~15 milhões de linhas, não em bilhões como o ledger.',
    ],
    decisions: [
      {
        topic: 'API de pagamentos idempotente',
        components: ['gw', 'payments'],
        choice: 'O checkout envia uma chave de idempotência por tentativa de compra. A API a grava primeiro (estado pendente, com restrição de unicidade) e devolve o mesmo resultado para chamadas repetidas.',
        why: 'O caso do enunciado (rede oscilando, cliente cobrado duas vezes) é um retry do app. Com a chave gravada antes de qualquer efeito, a segunda chamada encontra o registro e devolve o resultado da primeira, em vez de cobrar de novo.',
        pros: [
          'Retries do cliente, do checkout e da própria API ficam seguros.',
          'O estado pendente mostra onde uma operação interrompida parou.',
        ],
        cons: [
          'Duas chamadas simultâneas com a mesma chave exigem um lock ou uma escrita condicional, ou ambas avançam.',
          'As chaves precisam ficar guardadas pelo tempo dos retries possíveis (dias).',
        ],
        alternatives: [
          { option: 'Deduplicar por (pedido, valor) sem chave explícita', verdict: 'Funciona para o primeiro pagamento, mas não distingue um retry de uma segunda tentativa legítima depois de uma recusa.' },
        ],
      },
      {
        topic: 'Ledger de partidas dobradas',
        components: ['ledger'],
        choice: 'Banco relacional replicado com consistência forte; lançamentos imutáveis (só inserção) em partidas dobradas, numa transação por movimento. A mesma transação grava a chave de idempotência e a linha do outbox.',
        why: '"Nenhum centavo pode sumir" é o invariante das partidas dobradas: a soma dos débitos é igual à dos créditos em cada transação. Transações ACID garantem que um movimento entra inteiro ou não entra, e lançamentos imutáveis (estornos são novos lançamentos) dão a trilha de auditoria.',
        pros: [
          'O invariante contábil é garantido pela transação.',
          'Os saldos de restaurantes e entregadores são somas auditáveis.',
          'A consistência forte evita ler saldo desatualizado de uma réplica.',
        ],
        cons: [
          'A replicação síncrona aumenta a latência de escrita.',
          'Contas muito movimentadas (a conta da plataforma) viram ponto de disputa; uma saída é dividir a conta em subcontas.',
          '11 bilhões de linhas por ano exigem particionar por período.',
        ],
        alternatives: [
          { option: 'NoSQL', verdict: 'Sem transações entre linhas, o invariante das partidas dobradas fica na aplicação e vira fonte de bugs. Não é recomendado para o ledger.' },
          { option: 'Banco de ledger especializado (como o TigerBeetle)', verdict: 'Feito para contas e transferências em alta vazão, com garantias fortes. Vale considerar quando o volume passa do que um relacional bem particionado aguenta.' },
        ],
      },
      {
        topic: 'Outbox transacional publicado por CDC',
        components: ['ledger', 'outbox-relay'],
        choice: 'A intenção de cobrança é uma linha numa tabela outbox no mesmo banco do ledger, gravada na mesma transação que a chave de idempotência e os lançamentos. Um relay de CDC (por exemplo, Debezium lendo o log do banco) publica cada linha num stream particionado pelo id do pagamento, e o worker do adquirente consome dali.',
        why: 'Gravar no banco e publicar numa fila são duas escritas em sistemas diferentes: uma queda entre elas deixa um lançamento sem cobrança (a mensagem se perdeu) ou uma cobrança sem lançamento (a mensagem saiu e a transação voltou). Com a outbox na mesma transação, tudo entra ou nada entra, e o relay publica depois do commit, mesmo que a API caia logo em seguida. Ler o log do banco evita varrer a tabela e publica na ordem do commit.',
        pros: [
          'Nenhuma cobrança sem lançamento e nenhum lançamento sem intenção de cobrança: os dois entram na mesma transação.',
          'A lentidão do adquirente não segura a API: a resposta sai no commit, e o atraso fica entre o stream e o worker.',
          'O stream entrega no ritmo que o adquirente aguenta: no pico de 4× da simulação, o excedente espera cerca de 2,5 s no stream em vez de chegar de uma vez ao adquirente.',
        ],
        cons: [
          'Entrega pelo menos uma vez: depois de uma falha, o relay pode publicar a mesma linha de novo, e o worker precisa deduplicar pela chave de idempotência.',
          'Mais peças para operar (conector de CDC, stream) e uma tabela que precisa de limpeza das linhas já publicadas.',
          'O cliente recebe "processando" e precisa acompanhar o status.',
        ],
        alternatives: [
          { option: 'Gravar no ledger e publicar numa fila em paralelo (escrita dupla)', verdict: 'Mais simples, mas uma queda entre as duas escritas deixa uma cobrança sem lançamento ou um lançamento sem cobrança. É o problema que o outbox resolve.' },
          { option: 'Poller em vez de CDC', verdict: 'Um processo consulta a tabela outbox em intervalos curtos e publica o que estiver pendente. Não exige acesso ao log do banco, mas soma consultas ao ledger e o atraso do intervalo. Bom começo quando o CDC não está disponível.' },
          { option: 'Chamada síncrona ao adquirente dentro da requisição', verdict: 'O cliente recebe "aprovado" na hora, mas uma queda no meio deixa o estado indefinido. Muitos sistemas fazem a chamada síncrona e usam o outbox só para recuperação.' },
        ],
      },
      {
        topic: 'Worker do adquirente',
        components: ['acquirer-worker', 'acquirer'],
        choice: 'Worker que consome o stream e chama o adquirente com a chave de idempotência dele, faz até 2 retries com backoff e, num timeout, consulta o status antes de tentar de novo. O resultado volta ao ledger numa nova transação: confirmação, ou lançamentos inversos se o adquirente recusar.',
        why: 'Timeout do adquirente não diz se a cobrança aconteceu. Repetir às cegas é exatamente o que cobra o cliente duas vezes. A chave de idempotência do adquirente e a consulta de status fecham essa brecha.',
        pros: [
          'Retries seguros mesmo com o adquirente instável.',
          'Os estados ambíguos são resolvidos por consulta, não por suposição.',
        ],
        cons: [
          'Nem todo adquirente oferece idempotência ou consulta confiável; aí a conciliação diária é a última defesa.',
          'Consultar o status antes de repetir soma latência e chamadas ao adquirente, que pode cobrar por elas.',
        ],
        alternatives: [
          { option: 'Conciliação diária com os relatórios do adquirente', verdict: 'Não substitui a idempotência, mas pega o que escapou. O enunciado pede as duas coisas.' },
        ],
      },
    ],
    outOfScope: [
      'A conciliação diária, os estornos parciais e o cálculo de repasse para restaurantes e entregadores não estão desenhados.',
      'O CDC aparece como uma aresta assíncrona do ledger ao relay (tracejada), que leva só as escritas confirmadas: a API responde no commit, e o relay fica fora do p95.',
      'O simulador mede vazão, latência e custo, não atomicidade nem mensagens perdidas. Quem cobra a outbox é a regra de escrita dupla: uma API que grava no ledger e publica no stream por conta própria reprova.',
      'A volta do resultado ao ledger (confirmação ou estorno gravados pelo worker numa nova transação) não está desenhada.',
    ],
  },

  'entrevista-venda-ingressos-pico': {
    estimates: [
      '2 milhões de pessoas no minuto da abertura ≈ 33 mil requisições/s em média nesse minuto, com rajadas muito maiores no primeiro segundo.',
      '60 mil lugares: mesmo que todos vendam em poucos minutos, isso são centenas de reservas por segundo. O banco aguenta; quem não aguenta é a página, se 2 milhões de pessoas chegarem nela ao mesmo tempo.',
      'Se cada comprador leva de 2 a 4 ingressos, são ~20 mil compras, e mais de 95% das pessoas que chegam não vão comprar.',
    ],
    decisions: [
      {
        topic: 'Sala de espera na borda',
        components: ['edge'],
        choice: 'Fila virtual servida pela CDN: a página de espera é estática, e a entrada no site é liberada por tokens assinados, numa taxa que a venda aguenta.',
        why: 'O pico é 30× a capacidade de venda. A única forma de "continuar respondendo, mesmo que com fila" é não deixar o pico chegar ao sistema de venda: a borda absorve as pessoas e libera em ritmo controlado e justo (por ordem de chegada ou por sorteio).',
        pros: [
          'O site não cai: a página de espera é estática e servida pela CDN.',
          'A justiça é controlável (ordem de chegada, sorteio, prioridade para fãs cadastrados).',
          'Os bots ficam presos na mesma fila que os humanos.',
        ],
        cons: [
          'Os tokens de saída precisam ser assinados e vinculados à conta, ou são compartilhados e revendidos.',
          'A espera longa frustra; é preciso mostrar a posição e uma estimativa.',
        ],
        alternatives: [
          { option: 'Escalar o sistema para o pico', verdict: 'Caro e frágil: o gargalo final são 60 mil lugares, e escalar a venda não aumenta o número de lugares.' },
        ],
      },
      {
        topic: 'Gateway e API de ingressos',
        components: ['gw', 'tickets'],
        choice: 'Gateway com rate limit por conta e por CPF, verificando o token da sala de espera, e uma API que recebe a escolha do lugar.',
        why: 'Só quem passou pela fila entra, e cada conta tem um limite. O limite por CPF (requisito) é aplicado no gateway e confirmado no banco.',
        pros: [
          'Barra bots e acessos que não passaram pela fila.',
          'Aplica o limite por CPF antes do trabalho caro.',
        ],
        cons: [
          'O limite por CPF no gateway é só uma barreira: a garantia final precisa estar numa restrição no banco.',
          'Um CPF pode ter várias contas: o limite precisa usar o CPF verificado, não a conta.',
        ],
        alternatives: [
          { option: 'Desafio anti-bot (CAPTCHA, prova de dispositivo) na entrada da fila', verdict: 'Complementa: tira os bots antes mesmo da fila.' },
        ],
      },
      {
        topic: 'Fila de reservas e workers',
        components: ['q', 'reserve'],
        choice: 'As tentativas de reserva entram numa fila e são processadas por workers no ritmo do banco.',
        why: 'Mesmo depois da sala de espera, a disputa pelos melhores lugares concentra pedidos nos mesmos assentos. A fila transforma o pico em fluxo constante para o banco, e o cliente acompanha o resultado.',
        pros: [
          'O banco nunca recebe mais do que aguenta.',
          'Os workers podem agrupar pedidos do mesmo setor.',
        ],
        cons: [
          'A reserva é assíncrona: o comprador espera a confirmação em vez de recebê-la na hora.',
          'Muitos pedidos para o mesmo lugar resultam em muitas recusas; mostrar a disponibilidade atualizada reduz isso.',
        ],
        alternatives: [
          { option: 'Reserva síncrona com UPDATE condicional', verdict: 'Uma atualização condicional numa linha leva ~1 ms; com a sala de espera controlando o ritmo, a reserva síncrona é viável e dá resposta imediata.' },
        ],
      },
      {
        topic: 'Banco de assentos',
        components: ['seats'],
        choice: 'Banco relacional com uma linha por assento e reserva por atualização condicional: o status muda de "disponível" para "reservado até agora + 10 min" só se ainda estiver disponível.',
        why: 'É a resposta ao overbooking: a atualização condicional é atômica, e se dois compradores tentam o mesmo lugar, só um muda a linha. A expiração fica no próprio dado (reservado até), sem depender de um temporizador externo.',
        pros: [
          'Overbooking impossível por construção.',
          'A expiração é verificada na leitura e limpa por um job.',
          'O limite por CPF vira uma restrição no banco.',
        ],
        cons: [
          'Os assentos mais disputados viram linhas quentes, com muita disputa de lock.',
          'O mapa de disponibilidade lido do banco a cada visualização não aguenta o pico; precisa de um snapshot em cache a cada poucos segundos.',
        ],
        alternatives: [
          { option: 'Redis com SET NX e expiração por assento', verdict: 'Muito rápido e a expiração é nativa, mas a confirmação final da venda ainda precisa estar num banco durável.' },
          { option: 'NoSQL com escrita condicional', verdict: 'Funciona para a reserva, mas as restrições por CPF e os relatórios ficam mais difíceis. Com 60 mil linhas, não há necessidade de escala horizontal.' },
        ],
      },
    ],
    outOfScope: [
      'O mapa de disponibilidade em cache, o pagamento e a emissão do ingresso, e o job que libera as reservas expiradas não estão desenhados.',
    ],
  },

  'entrevista-despacho-entregas-tempo-real': {
    estimates: [
      '300 mil entregadores a cada 4 s = 75 mil atualizações de posição/s.',
      '15 mil pedidos/min ≈ 250 pedidos/s, cada um com uma busca de "quem está perto e livre".',
      'As posições são 300 vezes os pedidos: são dois fluxos, cada um dimensionado pelo próprio volume. Despachar a cada posição faria 300 vezes o trabalho necessário.',
      'Com 500 cidades, a cidade é a partição natural do geo-índice e do despacho: os entregadores de uma cidade nunca atendem outra.',
    ],
    decisions: [
      {
        topic: 'Entrada de posições com autoscaling',
        components: ['lb', 'pos'],
        choice: 'Balanceador e API de posições num grupo com escala automática. Cada posição atualiza o geo-índice e é publicada no stream, em paralelo.',
        why: 'São 75 mil escritas pequenas por segundo, crescendo em rampa até o almoço, e a API só guarda a posição e repassa. Atualizar o índice em memória e publicar no stream em paralelo mantém a resposta ao app do entregador em poucos milissegundos.',
        pros: [
          'Custo acompanha a rampa do almoço.',
          'O índice fica atualizado em milissegundos, sem esperar os consumidores do stream.',
        ],
        cons: [
          'O autoscaling reage com atraso a uma rampa brusca.',
          'Gravar em dois destinos em paralelo (índice e stream) deixa os dois divergentes se um deles falhar.',
        ],
        alternatives: [
          { option: 'WebSocket persistente com os entregadores', verdict: 'Economiza conexões e permite mandar ofertas pelo mesmo canal. É o comum em produção.' },
          { option: 'Geo-índice como mais um consumidor do stream', verdict: 'Um só caminho de escrita, sem divergência; em troca, o índice fica atrás do stream pelo atraso do consumidor.' },
        ],
      },
      {
        topic: 'Geo-índice em memória',
        components: ['geo'],
        choice: 'Índice geográfico em memória (Redis GEO ou células H3) com a última posição e o status (livre ou ocupado) que o app envia a cada 4 s, particionado por cidade. A API de posições escreve; o despacho lê.',
        why: '"Quem está a menos de 3 km e livre?" em milissegundos, com posições mudando a cada 4 s: só uma estrutura em memória responde. São 75 mil escritas/s para ~250 buscas/s; a célula do restaurante e as vizinhas dão os candidatos.',
        pros: [
          'Busca por raio em milissegundos.',
          'Particionar por cidade dá isolamento e escala natural.',
        ],
        cons: [
          'O estado se perde numa queda e precisa ser reconstruído pelas próximas atualizações (4 s) ou pelo stream.',
          'Cidades grandes concentram carga em uma partição.',
          'A posição tem até 4 s de idade: o candidato mais próximo no índice pode já ter se afastado.',
        ],
        alternatives: [
          { option: 'Banco com índice espacial (PostGIS)', verdict: 'Ótimo para consultas ricas, mas 75 mil atualizações/s num índice espacial em disco custam caro.' },
        ],
      },
      {
        topic: 'Stream de posições: acompanhamento e trajeto',
        components: ['updates', 'tracking', 'trail'],
        choice: 'Stream de posições particionado por entregador, com dois grupos de consumidores: o acompanhamento do cliente, que empurra a posição para o mapa de quem espera o pedido, e o gravador de trajeto, que guarda os pontos de cada entrega.',
        why: 'O despacho não precisa do stream: ele lê a posição mais recente no geo-índice. Quem precisa de cada ponto, em ordem, é o mapa do cliente e o trajeto da entrega. Particionar por entregador mantém a ordem dos pontos de cada um, e a API de posições responde assim que o stream confirma, sem esperar os consumidores.',
        pros: [
          'Cada uso lê no seu ritmo; um novo uso (ETA, antifraude) entra como outro grupo de consumidores.',
          'O trajeto pode ser reprocessado para suporte e auditoria.',
        ],
        cons: [
          'Cada grupo lê as 75 mil posições/s, embora só os entregadores em entrega tenham cliente olhando: o acompanhamento descarta a maior parte.',
          'O mapa do cliente recebe a posição com o atraso do stream, somado aos 4 s entre envios.',
        ],
        alternatives: [
          { option: 'Despacho consumindo o stream de posições', verdict: 'Reagiria a 75 mil eventos/s para atender 250 pedidos/s e ainda precisaria de um índice para achar o mais próximo. O gatilho do despacho é o pedido pronto, não a posição.' },
          { option: 'API de posições empurrando direto para o cliente', verdict: 'Menos um salto, mas a API passa a conhecer cada consumidor e o trajeto não pode ser reprocessado.' },
        ],
      },
      {
        topic: 'Despacho disparado pelo pedido pronto',
        components: ['orders', 'dispatch', 'offers'],
        choice: 'O evento "pedido pronto" chama o despacho, que faz três passos em sequência: busca candidatos livres a menos de 3 km no geo-índice, trava o melhor com o lock por entregador e envia a oferta. O serviço de ofertas registra a oferta pendente, com prazo de aceite, no banco de estado.',
        why: 'A pergunta "quem está perto e livre?" só existe quando há um pedido pronto: são ~250 despachos/s, não 75 mil. Busca e lock são chamadas de 1 a 2 ms a estruturas em memória, então a oferta sai em dezenas de milissegundos (estimativa), e o despacho escala pelo volume de pedidos, independente do de posições.',
        pros: [
          'Trabalho proporcional aos pedidos (250/s), não às posições (75 mil/s).',
          'Busca, lock e oferta ficam num só serviço, fácil de seguir quando um pedido demora.',
        ],
        cons: [
          'Na recusa ou sem resposta no prazo, o despacho precisa liberar o lock e tentar o próximo candidato; com muitas recusas, o pedido espera.',
          'Despachar um pedido por vez escolhe o melhor para aquele pedido, não para a cidade: dois pedidos vizinhos disputam o mesmo entregador, e quem perde o lock fica com o segundo melhor.',
        ],
        alternatives: [
          { option: 'Fila entre pedidos prontos e despacho', verdict: 'Guarda o pedido se o despacho cair e permite reprocessar; é o comum em produção. Na referência a chamada é direta para que a latência do despacho entre na medição.' },
          { option: 'Despacho em lote por cidade (a cada 1 a 2 s)', verdict: 'Casa vários pedidos com vários entregadores de uma vez e evita a disputa por um mesmo entregador; troca alguns segundos de espera por atribuições melhores.' },
        ],
      },
      {
        topic: 'Lock por entregador',
        components: ['locks'],
        choice: 'Antes de oferecer, o despacho faz SET lock:entregador:{id} {pedido} NX PX 20000 num Redis à parte. Só oferece quem obteve o lock; aceite e recusa liberam, e o prazo libera sozinho (supondo 15 s para aceitar, mais folga).',
        why: 'Vários despachos da mesma cidade buscam ao mesmo tempo, e o índice só fica sabendo que um entregador recebeu oferta na próxima posição dele, até 4 s depois. Sem exclusão mútua, dois pedidos podem ser oferecidos à mesma pessoa. O SET NX é atômico: só um despacho grava a chave; o outro passa ao próximo candidato.',
        pros: [
          'Atômico e em ~1 ms, no caminho de ~250 pedidos/s.',
          'O prazo libera o entregador se a oferta ficar sem resposta ou se o despacho cair no meio.',
        ],
        cons: [
          'Se o Redis trocar de primário antes de replicar a chave, dois despachos podem travar o mesmo entregador; o aceite precisa ser confirmado no banco de estado.',
          'Prazo curto demais libera o entregador enquanto ele ainda decide; longo demais segura quem recusou em silêncio.',
        ],
        alternatives: [
          { option: 'Lock no mesmo Redis do geo-índice', verdict: 'Um script Lua tira o entregador dos livres e trava numa só operação. Separado, o lock não disputa capacidade com as 75 mil escritas/s de posição.' },
          { option: 'Escrita condicional no banco (status livre → ofertado)', verdict: 'Durável e sem componente novo, mas mais lenta; serve como confirmação no aceite.' },
        ],
      },
      {
        topic: 'Estado e trajeto dos entregadores',
        components: ['couriers'],
        choice: 'NoSQL de escrita barata (12 nós, ~90% de escritas) com o estado de cada entregador (oferta pendente, em entrega) e o trajeto de cada entrega. Recebe os pontos do gravador de trajeto e as ofertas do serviço de ofertas.',
        why: 'O trajeto precisa ser guardado para suporte e auditoria, e o volume é quase só escrita: ~75 mil pontos/s contra ~250 ofertas/s. Um banco LSM particionado por entregador e entrega escala somando nós, e o estado durável confirma o aceite que o lock em memória não garante sozinho.',
        pros: [
          'Escrita barata em alto volume.',
          'O trajeto fica consultável por entrega.',
        ],
        cons: [
          'Guardar todos os pontos a cada 4 s é mais do que o suporte precisa; reduzir a frequência dos pontos economiza.',
          'Consultas por região e período exigem outro índice.',
        ],
        alternatives: [
          { option: 'Object storage em lotes (Parquet) para os trajetos', verdict: 'Bem mais barato para guardar histórico e analisar; a consulta de uma entrega específica fica mais lenta.' },
        ],
      },
    ],
    outOfScope: [
      'O simulador tem uma só fonte travada (Usuários), que aqui são os apps dos entregadores enviando posições. Os pedidos prontos vêm de uma fonte agendada (cron) no componente Pedidos prontos: 3,33 req/s na base e 6,67 no pico da rampa, os 250 pedidos/s reais do enunciado. Em produção, são eventos do serviço de pedidos.',
      'As metas somam os dois fluxos. Os pedidos são cerca de 1 em 250 requisições, então o p95 e a taxa de sucesso refletem quase só as posições: um despacho lento quase não move as metas.',
      'O simulador não verifica exclusão mútua: o lock aparece como uma chamada de ~1 ms a um cache. Quem impede a oferta dupla é o SET NX, não a simulação.',
      'O prazo de aceite, a recusa e a nova tentativa com o próximo candidato não estão desenhados: seriam uma volta ao despacho guiada por temporizador, que o simulador não modela.',
      'O stream entrega toda posição aos dois grupos. O filtro do acompanhamento (só entregadores em entrega) e o envio ao cliente por WebSocket não estão modelados.',
    ],
  },

  'entrevista-chat-tempo-real': {
    estimates: [
      '20 bilhões de mensagens/dia ≈ 231 mil/s em média, ~600 mil/s no pico (supondo 2,5×).',
      '40 milhões de conexões simultâneas: com ~100 mil conexões por servidor, são ~400 servidores de gateway só para manter as conexões.',
      'Com ~200 bytes por mensagem, são ~4 TB/dia de histórico (antes da replicação).',
    ],
    decisions: [
      {
        topic: 'Gateways WebSocket',
        components: ['lb', 'gateway'],
        choice: 'Balanceador que mantém a conexão do usuário no mesmo gateway (hashing) e gateways que guardam as conexões abertas.',
        why: 'Entregar em 500 ms exige empurrar a mensagem por uma conexão já aberta. Cada gateway sabe quais usuários estão conectados nele, e um registro (usuário → gateway) diz para onde rotear.',
        pros: [
          'Entrega imediata para quem está online.',
          'Os gateways escalam somando máquinas.',
        ],
        cons: [
          'A queda de um gateway derruba ~100 mil conexões, que reconectam juntas e geram um pico.',
          'O registro de presença (usuário → gateway) é muito escrito e precisa ficar em memória.',
        ],
        alternatives: [
          { option: 'Long polling', verdict: 'Funciona onde WebSocket é bloqueado, mas gasta mais recursos por usuário. Fica como fallback.' },
        ],
      },
      {
        topic: 'Armazenamento das mensagens',
        components: ['messages'],
        choice: 'NoSQL de colunas largas (estilo Cassandra/ScyllaDB) particionado por conversa e ordenado por um id de mensagem crescente no tempo.',
        why: 'O acesso é sempre "mensagens desta conversa, a partir do id X", tanto para o histórico quanto para a sincronização entre dispositivos. É escrita pesada e append-only, o caso clássico de LSM com partição por conversa.',
        pros: [
          'Escrita barata e leitura por intervalo dentro da conversa.',
          'Escala somando nós; replicação sem líder único.',
        ],
        cons: [
          'Conversas enormes viram partições grandes; é preciso dividir por período (conversa + mês).',
          'Apagar mensagens em LSM gera tombstones que pesam nas leituras.',
        ],
        alternatives: [
          { option: 'Relacional particionado por conversa', verdict: 'Viável em escala menor; com 4 TB/dia e 600 mil escritas/s, o sharding manual e a operação pesam muito.' },
        ],
      },
      {
        topic: 'Fan-out por conversa',
        components: ['fanout', 'delivery'],
        choice: 'Stream particionado por conversa (garante a ordem) e um serviço de entrega que consulta onde cada destinatário está conectado e empurra a mensagem, ou envia um push se ele estiver offline.',
        why: 'A partição por conversa mantém a ordem das mensagens daquela conversa. Num grupo de 1.000 pessoas, a mensagem é gravada uma vez e entregue até 1.000 vezes, só para quem está online; os outros a buscam ao reconectar.',
        pros: [
          'Ordem garantida dentro da conversa.',
          'Grupos grandes gravam uma vez e só a entrega se multiplica.',
        ],
        cons: [
          'Uma conversa muito ativa concentra uma partição.',
          'Pelo menos uma vez gera duplicados: o cliente deduplica pelo id da mensagem.',
        ],
        alternatives: [
          { option: 'Uma caixa de entrada por usuário (fan-out na escrita)', verdict: 'Simplifica a sincronização por usuário, mas multiplica as escritas por 1.000 em grupos grandes. Bom para conversas 1:1, ruim para grupos.' },
        ],
      },
      {
        topic: 'Garantias de entrega',
        components: [],
        choice: 'O cliente gera um id por mensagem; o servidor confirma depois de persistir; entregue e lido são mensagens pequenas de confirmação.',
        why: '"Não se perde nem chega duplicada": persistir antes de confirmar garante que não se perde, e o id gerado pelo cliente torna o reenvio idempotente.',
        pros: [
          'Reenvio seguro quando a rede oscila.',
          'Os estados enviado, entregue e lido ficam consistentes.',
        ],
        cons: [
          'As confirmações de entregue e lido multiplicam o tráfego (sobretudo em grupos).',
          'O app precisa guardar as mensagens sem confirmação e reenviá-las ao reconectar.',
        ],
        alternatives: [
          { option: 'Recibos de leitura agregados em grupos', verdict: 'Em grupos de 1.000, enviar só "lido por N" economiza muito tráfego.' },
        ],
      },
    ],
    outOfScope: [
      'O registro de presença (usuário → gateway), o status online e o push para apps fechados não estão desenhados.',
    ],
  },

  'entrevista-agendador-jobs-distribuido': {
    estimates: [
      '50 milhões de execuções/dia ≈ 580/s em média; o pico de 200 mil no mesmo segundo é ~345× a média.',
      'Jobs de milissegundos a horas: o tempo de execução não pode ficar no mesmo processo que decide quando disparar.',
      '60 times compartilhando: um time que agenda 1 milhão de jobs por engano equivale a 5 vezes o pico de meia-noite.',
    ],
    decisions: [
      {
        topic: 'Schedulers redundantes',
        components: ['lb', 'a-sched-1', 'a-sched-2'],
        choice: 'Dois (ou mais) schedulers ativos, cada um responsável por uma parte dos jobs, com retry do balanceador quando um cai.',
        why: 'O problema de hoje é a máquina que morre e leva os jobs junto. Com vários schedulers e posse dos jobs por lease (um prazo renovado no banco), a queda de um faz o outro assumir.',
        pros: [
          'A queda de um scheduler não para os disparos.',
          'Dividir por partição de jobs espalha a carga.',
        ],
        cons: [
          'Com dois schedulers, o risco vira o oposto: disparar duas vezes. Isso é resolvido no banco (veja a decisão sobre exatamente uma vez).',
          'Leases exigem relógios razoavelmente sincronizados e tokens de fencing para que o processo antigo não dispare depois de perder a posse.',
        ],
        alternatives: [
          { option: 'Um líder eleito (Raft, ZooKeeper) que dispara tudo', verdict: 'Mais simples de raciocinar, mas o líder único precisa aguentar o pico de 200 mil/s sozinho.' },
        ],
      },
      {
        topic: 'Disparar exatamente uma vez',
        components: ['jobs'],
        choice: 'Banco relacional replicado com os jobs e o próximo horário. Os schedulers pegam os jobs vencidos com SELECT … FOR UPDATE SKIP LOCKED e gravam a execução com id único (job + horário previsto).',
        why: 'O SKIP LOCKED deixa vários schedulers pegarem jobs vencidos diferentes sem se bloquearem, e o id único da execução torna um segundo disparo impossível no banco, mesmo com falhas.',
        pros: [
          'Exatamente um registro de execução por disparo, garantido por restrição de unicidade.',
          'Histórico e estado consultáveis em SQL para o painel.',
        ],
        cons: [
          'Disparar uma vez não é executar uma vez: se o worker cair no meio, o job é repetido. Os jobs precisam ser idempotentes.',
          'O pico de meia-noite concentra muitas linhas no mesmo índice de horário.',
        ],
        alternatives: [
          { option: 'Roda de tempo (timing wheel) em memória com os jobs dos próximos minutos', verdict: 'Pré-carregar do banco os jobs do próximo minuto e disparar da memória cumpre "na hora certa" no pico. Complementa o banco.' },
        ],
      },
      {
        topic: 'Fila de execução e workers',
        components: ['q', 'b-workers'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Os disparos entram numa fila durável, consumida por workers separados dos schedulers, com retry configurável por job.',
        why: 'Separar quando disparar de executar permite que jobs de horas não segurem o scheduler e que o pico de 200 mil disparos vire fila para os workers.',
        pros: [
          'O pico vira fila, e os workers escalam com ela.',
          'Jobs longos não afetam o disparo dos outros.',
        ],
        cons: [
          'Uma fila compartilhada deixa um time barulhento atrasar todos; precisa de cotas e de filas por time ou por prioridade.',
          'Entre disparar e executar há o tempo de fila: no pico de meia-noite, "na hora certa" vira "alguns segundos depois".',
        ],
        alternatives: [
          { option: 'Filas por time com escalonamento justo ponderado', verdict: 'É como isolar o time que agenda 1 milhão de jobs por engano: ele só consome a sua parte.' },
        ],
      },
      {
        topic: 'Migração dos 60 times',
        components: [],
        choice: 'Migrar por ondas: primeiro os jobs simples e idempotentes em modo sombra (a plataforma registra o que dispararia e compara com o cron antigo), depois a troca, time a time.',
        why: 'A migração é parte da pergunta. O modo sombra mostra as diferenças de horário e de dependências sem risco, e migrar time a time limita o impacto de um erro.',
        pros: [
          'Risco baixo e progresso mensurável.',
          'Os times ganham confiança antes de desligar o cron antigo.',
        ],
        cons: [
          'Por um tempo, as duas soluções convivem e é fácil disparar duas vezes durante a troca.',
          'Leva meses e exige que cada time reserve tempo para migrar.',
        ],
        alternatives: [
          { option: 'Migrar todos de uma vez', verdict: 'Mais rápido no papel, mas transforma qualquer erro num incidente para 60 times ao mesmo tempo.' },
        ],
      },
    ],
    outOfScope: [
      'As dependências entre jobs, as cotas por time e o painel de atrasos não estão desenhados.',
    ],
  },

  'entrevista-feature-flags-multi-regiao': {
    estimates: [
      '20 mil instâncias buscando a configuração a cada 10 s = só 2 mil requisições/s: a distribuição não é o problema, o problema é o incidente global.',
      'Supondo 5 mil flags de ~1 KB, o conjunto completo tem ~5 MB: cabe na memória de cada instância e pode ser enviado como diferenças.',
      'Os apps móveis com 30 milhões de usuários, abrindo ~5 vezes por dia, geram ~1,7 mil requisições/s de configuração: tráfego de CDN.',
    ],
    decisions: [
      {
        topic: 'Avaliação local no SDK',
        components: ['edge'],
        choice: 'Cada instância avalia as flags localmente, a partir de uma cópia das regras em memória (no simulador, a borda com 99,5% de acerto).',
        why: 'O requisito duro é "nenhuma chamada de rede por avaliação" e "se a plataforma cair, os serviços continuam". Com a cópia local, a avaliação custa microssegundos e funciona com a plataforma fora do ar, usando a última versão conhecida, guardada também em disco.',
        pros: [
          'Avaliação em microssegundos.',
          'A plataforma pode cair sem afetar nenhum serviço.',
        ],
        cons: [
          'As instâncias ficam com versões diferentes por alguns segundos durante a propagação.',
          'Nos apps móveis, mandar as regras para o cliente expõe a lógica de segmentação; muitas vezes se avalia no servidor e se envia só o resultado.',
        ],
        alternatives: [
          { option: 'Avaliação remota a cada requisição', verdict: 'Mais simples e sempre atualizada, mas viola os dois requisitos duros: chamada de rede no caminho e dependência total da plataforma.' },
        ],
      },
      {
        topic: 'Distribuição das mudanças',
        components: ['flags', 'rules'],
        choice: 'API de flags e cache de regras distribuindo um snapshot versionado, com envio contínuo (SSE ou gRPC) a partir de relays em cada região.',
        why: 'Uma conexão de streaming entrega a mudança em segundos (dentro dos 10 s) sem que 20 mil instâncias fiquem perguntando. Os relays por região evitam que todas se conectem à origem.',
        pros: [
          'Propagação em segundos.',
          'Os relays e o cache isolam a origem de 20 mil conexões.',
        ],
        cons: [
          'Uma configuração ruim também se propaga em segundos para todo lado: é preciso validar o esquema e propagar em etapas.',
          'Conexões longas exigem reconexão e retomada pela versão.',
        ],
        alternatives: [
          { option: 'Polling a cada poucos segundos', verdict: 'Mais simples e robusto (2 mil requisições/s é pouco), com atraso igual ao intervalo. Para a meta de 10 s, polling a cada 5 s funciona.' },
        ],
      },
      {
        topic: 'Banco de configuração',
        components: ['config'],
        choice: 'Banco relacional replicado como fonte da verdade, com histórico de mudanças, autor e aprovação; quase só leitura (~1% de escritas).',
        why: 'As mudanças são raras e precisam de auditoria e aprovação para as flags críticas. Um banco transacional dá o histórico e o controle; a disponibilidade de leitura vem dos caches, não do banco.',
        pros: [
          'Histórico, autor e aprovação com integridade.',
          'Se o banco cair (no teste, por 20 s), as flags seguem servidas pelos caches.',
        ],
        cons: [
          'Com o banco fora do ar, ninguém altera flags, nem o kill switch, a menos que haja um caminho de emergência.',
          'A aprovação das flags críticas atrasa mudanças urgentes; o caminho de emergência precisa ser auditado.',
        ],
        alternatives: [
          { option: 'Configuração como código (Git e pipeline)', verdict: 'Dá revisão e histórico de graça, mas propaga em minutos, não em segundos. Serve para parâmetros; não serve para o kill switch.' },
        ],
      },
      {
        topic: 'Não causar um incidente global',
        components: [],
        choice: 'Validar o esquema e simular a regra antes de publicar, propagar região por região, reverter com um clique, e o kill switch como caminho prioritário.',
        why: 'A pergunta central é como a própria plataforma não causa um incidente global. Toda mudança é um deploy de configuração e merece as mesmas proteções de um deploy de código.',
        pros: [
          'Uma mudança errada atinge uma região antes de atingir todas.',
          'A reversão é rápida e previsível.',
        ],
        cons: [
          'A propagação em etapas atrasa o efeito, o que conflita com o kill switch, que precisa ser imediato.',
          'Validação e simulação não pegam erros de negócio, como uma flag ligada para o público errado.',
        ],
        alternatives: [
          { option: 'Aprovação obrigatória para todas as mudanças', verdict: 'Seguro, mas lento. Exigir só para as flags marcadas como críticas equilibra o controle e a agilidade.' },
        ],
      },
    ],
    outOfScope: [
      'Os SDKs, a governança de flags antigas (limpeza) e a segmentação por usuário não estão desenhados.',
    ],
  },

  'entrevista-migracao-monolito-eventos': {
    estimates: [
      'R$ 8 bilhões/ano com ticket médio hipotético de R$ 250 ≈ 32 milhões de pedidos/ano, ~1 pedido/s em média, com picos dezenas de vezes maiores na Black Friday.',
      'Supondo ~50 pedidos/s no pico da Black Friday e ~20 requisições de navegação e carrinho por pedido, o e-commerce recebe ~1 mil requisições/s: é a carga simulada, na escala de 1:1.',
      'Banco de 9 TB: copiar tudo leva horas mesmo a 1 GB/s. A migração de dados precisa ser contínua (CDC), não uma cópia com o sistema parado.',
      '18 meses com a Black Friday no meio: a arquitetura precisa funcionar em cada etapa intermediária, não só no fim.',
    ],
    decisions: [
      {
        topic: 'Gateway como fachada estranguladora',
        components: ['gw'],
        choice: 'API Gateway na frente do monólito, desviando rota a rota (ou por porcentagem) para os serviços novos.',
        why: 'O padrão Strangler Fig permite migrar sem big bang: cada rota muda de destino quando o serviço novo está pronto, e volta ao monólito com uma mudança de configuração. É o requisito "voltar o tráfego para o monólito".',
        pros: [
          'Migração incremental e reversível.',
          'Permite comparar as respostas do monólito e do serviço novo (tráfego espelhado).',
        ],
        cons: [
          'O gateway vira peça crítica e precisa de alta disponibilidade.',
          'Por meses, duas implementações da mesma regra precisam dar o mesmo resultado.',
        ],
        alternatives: [
          { option: 'Reescrever tudo e trocar de uma vez', verdict: 'O caminho com maior risco de fracasso: 18 meses sem entregar valor e uma troca que não pode dar errado na Black Friday.' },
        ],
      },
      {
        topic: 'Monólito e seu banco',
        components: ['orders', 'db'],
        choice: 'O monólito continua dono dos pedidos e do seu banco durante a migração.',
        why: 'Zero downtime e nenhum pedido perdido pedem não mexer na fonte da verdade no começo. Primeiro se extraem os domínios que consomem pedidos (faturamento, logística); só depois os que os escrevem.',
        pros: [
          'O caminho crítico de venda não muda no início.',
          'Os riscos ficam nos domínios periféricos.',
        ],
        cons: [
          'O banco de 9 TB continua sendo um gargalo e um ponto único por mais tempo.',
          'Os times ainda disputam o código do monólito enquanto ele é dono dos pedidos.',
        ],
        alternatives: [
          { option: 'Extrair primeiro os pedidos', verdict: 'Maior ganho, maior risco: mexe no coração da venda antes de o time ter experiência com a nova arquitetura.' },
        ],
      },
      {
        topic: 'Eventos por CDC',
        components: ['cdc'],
        choice: 'Change Data Capture (por exemplo, Debezium lendo o log do banco) publicando eventos de pedido num stream, de preferência a partir de uma tabela outbox.',
        why: 'O CDC tira os eventos do log do banco, sem escrita dupla no código do monólito. Com uma tabela outbox gravada na mesma transação, os eventos são de domínio ("pedido pago"), não mudanças de tabela.',
        pros: [
          'Nenhum evento perdido: se está no banco, está no stream.',
          'Mudanças pequenas no monólito.',
        ],
        cons: [
          'Sem outbox, o CDC expõe o esquema interno do monólito aos consumidores.',
          'Pelo menos uma vez: os consumidores precisam ser idempotentes.',
        ],
        alternatives: [
          { option: 'Publicar eventos no código do monólito (escrita dupla)', verdict: 'Mais direto, mas uma falha entre gravar e publicar perde o evento. Só com outbox.' },
        ],
      },
      {
        topic: 'Serviços extraídos',
        components: ['billing', 'shipping'],
        choice: 'Faturamento e logística como serviços com banco próprio, consumindo os eventos de pedido, cada um com seu grupo de consumidores.',
        why: 'Domínios que reagem a pedidos são os candidatos mais seguros para sair primeiro: consomem eventos, não precisam de chamada síncrona ao monólito e podem ser religados ao monólito se algo der errado.',
        pros: [
          'Os times ganham deploy independente.',
          'Nenhuma chamada síncrona nova entre os serviços e o monólito.',
        ],
        cons: [
          'Consistência eventual: a logística vê o pedido com segundos de atraso.',
          'Dados duplicados entre o monólito e os serviços precisam de reconciliação.',
        ],
        alternatives: [
          { option: 'Chamadas síncronas do monólito para os serviços novos', verdict: 'Acopla a disponibilidade do monólito à dos serviços novos: a queda de um derruba o checkout.' },
        ],
      },
    ],
    outOfScope: [
      'A reconciliação entre o monólito e os serviços, as métricas de progresso e o plano de congelamento da Black Friday não estão desenhados.',
      'O CDC aparece como uma aresta assíncrona do banco ao stream (tracejada), que leva só as escritas confirmadas (50% das requisições, suposição). A regra de escrita dupla reprova um monólito que publique os eventos por conta própria.',
    ],
  },

  'entrevista-chave-valor-multi-regiao': {
    estimates: [
      '2 milhões de leituras/s e 400 mil escritas/s no pico.',
      '300 TB lógicos × fator de replicação 3 × 3 regiões ≈ 2,7 PB brutos.',
      'Supondo valores de 2 KB em média, replicar 400 mil escritas/s para as 2 outras regiões são ~1,6 GB/s entre regiões no pico. A US$ 0,02/GB, se o pico durasse o mês inteiro (um teto), ~US$ 80 mil/mês, perto de US$ 1 milhão/ano só de tráfego: um custo que pesa na decisão de construir ou comprar.',
      'Supondo o tráfego dividido igualmente, cada região atende ~800 mil operações/s e aplica as ~270 mil escritas/s que vêm das outras duas: ~1,07 milhão/s. Com uma região fora, cada uma das duas restantes atende ~1,2 milhão/s e aplica ~200 mil escritas/s da outra: ~1,4 milhão/s, ~30% a mais. Com 2 regiões, a que sobra iria de ~1,4 milhão/s para 2,4 milhões/s, ~70% a mais.',
    ],
    decisions: [
      {
        topic: 'Roteamento por região e API',
        components: ['lb', 'api'],
        choice: 'Roteamento por latência para a região mais próxima e uma API sem estado que aplica o nível de consistência pedido por operação.',
        why: 'Leitura e escrita em qualquer região, com latência baixa, pedem que cada cliente fale com a sua região. A API oferece forte ou eventual por operação, como pede o enunciado.',
        pros: [
          'Latência local na maioria das operações.',
          'A consistência certa para cada caso (preferências versus carrinho).',
        ],
        cons: [
          'A consistência forte entre regiões custa a ida e volta entre elas (50 a 100 ms) em cada escrita.',
          'Um cliente que muda de região (viagem, failover do roteamento) pode ler uma cópia que ainda não recebeu a própria escrita.',
        ],
        alternatives: [
          { option: 'Uma região "casa" por chave (dono da escrita)', verdict: 'Consistência forte sem consenso global: as escritas de uma chave vão à região dona. Bom para o carrinho, que pertence a um usuário.' },
        ],
      },
      {
        topic: 'Coordenador com failover',
        components: ['coord'],
        withoutItFails: ['successRate'],
        choice: 'Coordenador que divide as operações entre as 3 regiões, tira do rodízio a região que está falhando e repete a operação em outra, com até 2 retries.',
        why: '"Continuar operando com uma região inteira fora": o coordenador detecta a falha e manda as operações às outras duas. 2 retries bastam para tentar as 3 regiões uma vez cada; mais que isso só repete numa região que já falhou e multiplica a carga sobre as que sobraram. No simulador, o desvio é a estratégia Menos Conexões, que tira peso do destino que falha depois de 3 s de detecção (suposição: health checks a cada segundo e 3 falhas seguidas). No teste, uma das regiões cai por 20 s: nos 3 s antes da detecção, as tentativas que caem na região fora são refeitas nas outras, e o sucesso fica em ~99,9%, com p95 de ~17 ms.',
        pros: [
          'A queda de uma região não vira erro: as outras duas recebem metade do tráfego cada (no teste, ~16% de uso).',
          'Os clientes não precisam conhecer a topologia das regiões.',
          'Com no máximo 3 tentativas por operação, a carga extra dos retries tem um teto conhecido.',
        ],
        cons: [
          'Escrever em outra região durante a queda cria versões concorrentes que precisam ser resolvidas quando ela volta.',
          'Até o detector de falhas marcar a região como fora (alguns segundos, suposição), as operações que caem nela pagam um timeout e um retry.',
        ],
        alternatives: [
          { option: 'Failover no DNS', verdict: 'Mais simples, mas o TTL do DNS atrasa a troca por minutos.' },
          { option: 'Rodízio simples (round-robin) com 4 retries', verdict: 'Sem saber que a região caiu, cada nova tentativa ainda pode cair nela. No simulador, ~0,1% das operações do teste falham (as 5 tentativas caem na região fora) e o p95 sobe para ~22 ms. Mais tentativas também multiplicam a carga: se uma região ficar lenta em vez de cair, até 5× cada operação vai para as outras duas.' },
        ],
      },
      {
        topic: 'Armazenamento sem líder por região',
        components: ['region-a', 'region-b', 'region-c'],
        choice: 'Em cada uma das 3 regiões, uma cópia completa dos dados num banco sem líder no estilo Dynamo: hashing consistente, fator de replicação 3, quóruns configuráveis e replicação assíncrona entre regiões.',
        why: 'Sem líder, qualquer nó aceita escrita, e adicionar nós move só uma fração das chaves (hashing consistente): é o requisito "adicionar e remover nós sem downtime". Com 3 regiões, a queda de uma acrescenta ~30% de carga a cada sobrevivente; com 2, seriam ~70%. O tamanho de cada região vem do volume (uma cópia completa, ~900 TB brutos), não do tráfego, por isso não diminui com a terceira região. No simulador, as arestas tracejadas entre as regiões são a replicação: cada região aplica as escritas que as outras duas aceitaram (17% das operações delas), e as 1.000 operações/s simuladas de cada região viram ~1.340. No teste, com uma região fora, as duas restantes ficam em ~16% de uso; mesmo que toda operação gastasse as 3 tentativas, ficariam abaixo de 50%.',
        pros: [
          'Disponibilidade alta e crescimento sem parar.',
          'Quórum por operação: R + W > N dá leitura consistente dentro da região.',
          'Com uma região fora, ainda restam duas cópias completas: mesmo uma segunda queda deixa uma região com tudo o que já tinha sido replicado.',
        ],
        cons: [
          'Escritas concorrentes em regiões diferentes geram conflito. "A última escrita vence" (LWW) perde dados, o que é inaceitável para o carrinho.',
          'Reparo, compactação e rebalanceamento são operações pesadas que o time precisará dominar.',
          'Cada região a mais é mais uma cópia completa (~900 TB brutos) e mais um destino para cada escrita replicada.',
        ],
        alternatives: [
          { option: 'CRDTs para os tipos que aceitam junção (carrinho como OR-Set, contadores)', verdict: 'Resolve os conflitos sem perder escrita, ao custo de restringir os tipos de dado.' },
          { option: 'Consenso entre regiões (Spanner, CockroachDB)', verdict: 'Consistência forte global sem conflitos, com escrita mais lenta. Indicado para os casos que exigem consistência forte.' },
        ],
      },
      {
        topic: 'Construir ou comprar',
        components: [],
        choice: 'Não construir um banco do zero: operar uma solução open source madura (Cassandra/ScyllaDB multi-DC) ou negociar um serviço gerenciado multi-região.',
        why: 'US$ 4 milhões/ano parecem justificar a construção, mas um banco distribuído próprio exige um time dedicado de vários engenheiros por anos, mais ~US$ 1 milhão/ano de tráfego entre regiões, e o risco de bugs de consistência em produção. O ganho real vem de fugir do preço e da região única, não de escrever um banco.',
        pros: [
          'Tecnologia testada em produção por muitas empresas.',
          'O time foca em operar e em resolver os casos de uso, não em implementar o consenso.',
        ],
        cons: [
          'Operar Cassandra/Scylla em 3 regiões continua exigindo um time especializado.',
          'Um serviço gerenciado mantém parte da dependência de fornecedor.',
        ],
        alternatives: [
          { option: 'Construir do zero', verdict: 'Só faz sentido se o armazenamento for o diferencial do produto ou se nenhuma opção atender um requisito essencial. Não é o caso aqui.' },
        ],
      },
    ],
    outOfScope: [
      'Backup para um ponto no tempo, TTL por chave e reparo anti-entropia não estão desenhados.',
      'No simulador, as escritas replicadas para a região fora do ar se perdem. Na prática, ficam guardadas (hinted handoff) e o reparo anti-entropia completa a cópia quando ela volta.',
    ],
  },
};
