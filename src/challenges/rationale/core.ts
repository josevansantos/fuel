// Why each core reference is drawn the way it is. Numbers come from the
// statement; assumptions are labeled as such. Terms are in DOCS.md.

import type { ReferenceRationale } from '../types';

export const CORE_RATIONALES: Record<string, ReferenceRationale> = {
  'desafio-encurtador-urls': {
    estimates: [
      'Pico de 150 mil redirecionamentos/s. Com 100 redirecionamentos por URL criada, são cerca de 1,5 mil criações/s: o sistema lê 100 vezes mais do que escreve.',
      '1 bilhão de links × ~500 bytes (URL longa, código, alias, dono, datas) ≈ 500 GB de dados, perto de 1 TB com índices. Cabe num servidor de banco grande, mas cresce sem parar, porque links sem expiração nunca saem.',
      'Código em base62 com 7 caracteres: 62⁷ ≈ 3,5 trilhões de combinações. 1 bilhão de links ocupa 0,03% do espaço.',
      'Com 95% de acerto no cache, o banco recebe ~7,5 mil leituras/s, além das ~1,5 mil criações/s, que vão direto ao primário. Se o cache cair, recebe as 150 mil leituras/s de uma vez.',
      'Contar cliques é uma escrita por redirecionamento: até 150 mil incrementos/s, 100× mais que a criação de links. É a escrita mais pesada do sistema.',
      'Supondo ~200 bytes por evento de clique (código, horário, país, origem), o stream recebe ~30 MB/s no pico; um dia de retenção a esse ritmo ocuparia ~2,6 TB.',
    ],
    decisions: [
      {
        topic: 'Entrada e API de redirecionamento',
        components: ['lb', 'redirect'],
        choice: 'Balanceador na frente de várias instâncias iguais e sem estado da API de redirecionamento, respondendo HTTP 302.',
        why: 'O redirecionamento é só uma busca por chave, então qualquer instância atende qualquer pedido. Sem estado na instância, a capacidade cresce somando máquinas até os 150 mil/s. O 302 (e não o 301) faz cada clique passar pelo serviço, o que é necessário para contar cliques, expirar e apagar links.',
        pros: [
          'Escala horizontal simples: mais tráfego, mais instâncias.',
          'A queda de uma instância só tira capacidade; o balanceador deixa de mandar tráfego para ela.',
          'Com 302, o serviço vê todo clique e pode recusar um link expirado ou removido.',
        ],
        cons: [
          'O balanceador acrescenta um salto de rede (~1 ms) e precisa ser redundante (em nuvem, um balanceador gerenciado).',
          'Com 302, o navegador não guarda o destino, e todo acesso repetido volta ao serviço: mais tráfego do que com 301.',
          'Cada instância mantém conexões com o cache, o banco e o stream; com muitas instâncias, os pools de conexão precisam de limite.',
        ],
        alternatives: [
          { option: 'HTTP 301 (permanente)', verdict: 'Reduz o tráfego, porque o navegador guarda o destino, mas os cliques repetidos deixam de ser contados e o link não pode mais expirar nem mudar para quem já o abriu. Só serve se contagem e expiração não forem requisitos.' },
          { option: 'Redirecionar na borda (função na CDN com um KV distribuído)', verdict: 'Menor latência para o mundo todo. Vale quando os usuários estão espalhados por vários continentes, mas a contagem de cliques e a remoção de links ficam mais difíceis de fazer na borda.' },
        ],
      },
      {
        topic: 'Cache de links',
        components: ['cache'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Cache em memória (Redis, por exemplo) com ~95% de acerto, consultado antes do banco.',
        why: 'Três características do problema favorecem o cache. A leitura domina (100:1). Um link não muda depois de criado (só expira ou é apagado), então quase nunca é preciso invalidar. E a popularidade é concentrada: poucos links recebem a maior parte dos cliques. Supondo que os 10 milhões de links mais quentes concentram o tráfego, o conjunto quente tem ~5 GB e cabe na memória de um nó, com réplica.',
        pros: [
          'O p95 passa a ser o do cache (1 a 2 ms), não o do banco.',
          'O banco vê só ~5% das leituras (~7,5 mil/s em vez de 150 mil/s).',
          'É barato: alguns GB de memória cobrem quase todo o tráfego.',
        ],
        cons: [
          'Com o PostgreSQL, o cache faz parte da capacidade: o banco aguenta uma queda parcial do acerto, não a perda total. Cache frio (reinício, troca de nó) exige aquecer antes, juntar pedidos repetidos pela mesma chave e ter uma réplica pronta.',
          'Apagar ou expirar um link exige invalidar a entrada; o TTL no cache não pode passar da data de expiração do link.',
          'Mais um componente para operar e monitorar.',
        ],
        alternatives: [
          { option: 'Cache local em cada instância da API (LRU em memória)', verdict: 'Elimina o salto de rede para os links mais quentes, mas cada instância tem sua cópia e a invalidação fica inconsistente. Funciona bem como primeira camada antes do Redis, com TTL curto.' },
          { option: 'Sem cache, com o banco dimensionado para 150 mil leituras/s', verdict: 'Possível com um NoSQL grande ou com muitas réplicas do PostgreSQL (cada uma com a base inteira), mas custa bem mais e deixa o p95 mais alto. Só compensa se o acesso não for concentrado em poucos links.' },
        ],
      },
      {
        topic: 'Banco dos links',
        components: ['links'],
        withoutItFails: ['successRate'],
        choice: 'PostgreSQL com um primário e 2 réplicas de leitura, em zonas diferentes. As leituras que erram o cache se espalham pelos 3 nós; as criações vão para o primário, e o commit espera uma réplica confirmar.',
        why: 'O acesso principal é buscar uma linha pela chave exata (código → URL), e o volume cabe num PostgreSQL: ~1 TB com índices, ~1,5 mil criações/s e ~7,5 mil leituras/s que erram o cache. O relacional resolve com recursos comuns o que o resto do enunciado pede: UNIQUE garante o alias único e um índice em owner_id lista os links do dono. A data de expiração opcional não decide nada aqui: relacional e NoSQL guardam o dado de forma durável e permanente da mesma forma, e "opcional" só significa que o campo pode ficar vazio. O que muda com a expiração é o jeito de apagar os links vencidos: no PostgreSQL, um job apaga em lotes usando um índice em expires_at; DynamoDB e Cassandra têm TTL nativo. Nos dois casos, a API checa a data de expiração em toda leitura, porque a remoção pode atrasar. As réplicas não mudam o p95 com o cache a 95% (19 ms com e sem elas no simulador). Elas existem pela margem e pelo failover: com o cache a 50%, o banco único satura no simulador (p95 acima de 1 s e 50% de sucesso), enquanto o primário com 2 réplicas mantém p95 de 36 ms e 100% de sucesso, por US$ 0,37/h a mais.',
        pros: [
          'UNIQUE no código resolve o alias com uma inserção comum (INSERT ... ON CONFLICT DO NOTHING), sem escrita condicional cara.',
          'As consultas da gestão saem de índices comuns: "meus links" por owner_id, vencidos por expires_at.',
          'As réplicas seguram uma queda parcial do cache: no simulador, o desenho passa com o acerto do cache até 20% (p95 de 41 ms).',
          'Se o primário cair, uma réplica pode ser promovida e as leituras seguem nas outras. O cenário deste desafio não derruba o banco, então o simulador não mede esse failover.',
        ],
        cons: [
          'Não aguenta a perda total do cache: com o acerto a 5% ou menos, o banco satura no simulador e os redirecionamentos falham.',
          'Todas as escritas passam pelo primário. Crescer além de alguns TB ou de um nó de escrita exige particionar por hash do código (com Citus, por exemplo), um trabalho que o NoSQL faz somando nós.',
          'Uma leitura logo após a criação pode cair numa réplica que ainda não aplicou a escrita. A API de criação grava o link novo no cache, e um código não achado na réplica é buscado no primário antes do 404.',
        ],
        alternatives: [
          { option: 'Chave-valor sem líder (DynamoDB ou Cassandra)', verdict: 'Ganha em resiliência e crescimento. Escala leitura e escrita somando nós, sem particionar à mão, e aguenta a falha do cache: no simulador, com o cache a 0%, um NoSQL de 6 nós mantém p95 de 22 ms, onde o PostgreSQL com 2 réplicas satura. Também tem TTL nativo. Em troca, o alias único exige escrita condicional (condition expression no DynamoDB, lightweight transaction no Cassandra), "meus links" exige índice secundário ou outra tabela, e a leitura com quórum baixo pode ver dado desatualizado. Vale quando o volume passa de alguns TB ou quando a capacidade do banco não pode depender do cache.' },
          { option: 'PostgreSQL sem réplicas, só o primário', verdict: 'Passa com o cache a 95% (no simulador, p95 de 19 ms e US$ 0,37/h a menos), mas não tem failover e satura com o cache a 50% (p95 acima de 1 s e 50% de sucesso).' },
          { option: 'Relacional para os dados do dono e chave-valor só para o redirecionamento', verdict: 'Separa o caminho quente (código → URL) da parte de gestão (conta, listas, relatórios). Faz sentido quando o redirecionamento precisa da escala do NoSQL; antes disso, dois bancos de links são custo operacional sem retorno.' },
        ],
      },
      {
        topic: 'Geração do código curto',
        components: [],
        choice: '7 caracteres aleatórios em base62, gravados com inserção condicional (INSERT ... ON CONFLICT DO NOTHING no índice UNIQUE); o alias do usuário usa o mesmo caminho.',
        why: 'Com 1 bilhão de links em 3,5 trilhões de combinações, a chance de colisão por tentativa é ~0,03%, e uma nova tentativa resolve. Códigos aleatórios não são adivinháveis, então ninguém varre links privados contando de 1 em 1. A inserção condicional serve tanto para o código gerado quanto para o alias escolhido.',
        pros: [
          'Não exige coordenação entre instâncias.',
          'Os códigos não são sequenciais nem enumeráveis.',
          'O mesmo mecanismo garante a unicidade do alias.',
        ],
        cons: [
          'Uma colisão rara custa uma ida extra ao banco.',
          'A unicidade depende do índice UNIQUE de um único primário; se o banco for particionado, a partição precisa sair do próprio código para a checagem continuar local.',
        ],
        alternatives: [
          { option: 'Contador global convertido em base62, com blocos por instância', verdict: 'Sem colisão e com códigos mais curtos no começo, mas sequenciais: os links ficam enumeráveis, a menos que o número seja embaralhado com uma permutação. Exige um serviço de contador altamente disponível.' },
          { option: 'Hash da URL longa (MD5 truncado)', verdict: 'A mesma URL gera o mesmo código, mas colisões continuam possíveis, e donos diferentes da mesma URL precisam de códigos diferentes (cada um com seus cliques e sua expiração). Costuma ser pior que o aleatório.' },
        ],
      },
      {
        topic: 'Contagem de cliques',
        components: ['clicks', 'aggregator', 'counts'],
        choice: 'A API de redirecionamento publica cada clique num stream (Kafka ou Kinesis) sem esperar a contagem. Um agregador lê o stream, soma os cliques em memória por link e por minuto e grava os totais em lote num banco de contagens NoSQL (contador por link e por dia).',
        why: 'São até 150 mil incrementos/s, concentrados nos links virais, e o dono só precisa ver quantos cliques o link recebeu: atraso de segundos na contagem é aceitável, atraso no redirecionamento não. Um UPDATE por clique na linha do link criaria disputa de lock nos links mais acessados e poria escritas no primário do PostgreSQL, que já recebe todas as criações. O banco de contagens só recebe somas e leituras por chave (link, dia), o acesso que contadores NoSQL fazem bem. No simulador, a publicação é uma chamada assíncrona (aresta tracejada): fica fora do p95 (~19 ms com e sem o caminho dos cliques) e uma falha do stream não derruba redirecionamentos. O caminho custa US$ 7,80/h, US$ 5,40 deles no stream, cobrado por mensagem.',
        pros: [
          'O redirecionamento não espera a contagem.',
          'O stream absorve picos e guarda os eventos por alguns dias: se a agregação tiver um bug, dá para reprocessar.',
          'Somar em lote troca milhares de incrementos de um link viral por uma escrita por minuto e acaba com a disputa pela mesma linha.',
          'As contagens ficam fora do PostgreSQL, que continua só com os links.',
        ],
        cons: [
          'O dono vê os cliques com segundos ou minutos de atraso.',
          'Entrega pelo menos uma vez: sem deduplicar pelo id do evento, um clique pode ser contado duas vezes depois de uma falha do agregador.',
          'Publicar sem esperar perde os cliques ainda no buffer se a instância da API cair: aceitável para uma contagem informativa, não para cobrança.',
          'Mais infraestrutura: stream, agregador e mais um banco para operar.',
        ],
        alternatives: [
          { option: 'INCR no Redis e gravação periódica no banco', verdict: 'Simples e rápido. Pode perder os incrementos do último intervalo se o Redis cair; aceitável quando a contagem é informativa, não cobrança.' },
          { option: 'UPDATE do contador na linha do link a cada clique', verdict: 'Só funciona com tráfego baixo. Com links virais, vira o gargalo do sistema.' },
          { option: 'Totais no próprio PostgreSQL, gravados pelo agregador', verdict: 'Evita um banco a mais e serve bem com menos tráfego. No pico, a cauda longa de links com poucos cliques ainda gera muitas escritas por minuto no primário, o único nó que escreve.' },
        ],
      },
    ],
    outOfScope: [
      'A publicação assíncrona do simulador não perde nada: os cliques ainda no buffer de uma instância da API que cai, que o sistema real perderia, não aparecem nos números.',
      'O agregador repassa 1% do que lê (repasse adiante de 1%), a suposição de ~100 cliques somados por escrita em lote. O banco de contagens fica abaixo de 1% de uso: os 3 nós existem pelo fator de replicação 3, não pela carga.',
      'A criação de links é representada só como ~1% de escritas no banco; a API de criação, a autenticação do dono, a leitura das contagens pelo dono e a verificação de URLs maliciosas (phishing) não aparecem.',
      'Multi-região: com usuários no mundo todo, a API e o cache seriam replicados por região, e a escrita iria para uma região principal ou para um banco com replicação global.',
    ],
  },

  'desafio-api-cotacao-moedas': {
    estimates: [
      '50 mil requisições/s no pico para só 150 pares de moedas: o conjunto de dados é minúsculo (poucos KB) e cada par é lido, em média, mais de 300 vezes por segundo.',
      'O provedor aceita 60 chamadas/min, ou seja, 1 por segundo, para o sistema inteiro. Se as requisições dos usuários chegassem a ele, mesmo 1% de falhas de cache seriam 500 chamadas/s, 500× o limite. Nenhuma requisição de usuário pode chamar o provedor.',
      'Atualizar os 150 pares a cada 30 s, um par por chamada, exigiria 5 chamadas/s (300/min): 5× o limite. Supondo um endpoint em lote de 50 pares, uma rodada são 3 chamadas; a cada 15 s, são 12 chamadas/min, 20% do limite. Se o provedor devolver todas as moedas de uma base numa chamada, basta 1 chamada por rodada (4/min).',
      'Com lotes de 10 pares, uma rodada são 15 chamadas: a cada 15 s, dá 60/min, exatamente o limite e sem folga para retentativas; a cada 30 s, cabe (30/min), mas qualquer atraso na rodada passa dos 30 s permitidos. A partir de 25 pares por chamada (6 por rodada, 24/min), o job usa menos da metade do limite.',
      'Histórico: 150 pares × um ponto a cada 15 s = 864 mil pontos por dia, ~315 milhões por ano. A ~50 bytes por ponto, são ~16 GB/ano.',
      'Supondo que 5% das requisições sejam de histórico (2,5 mil/s) e que o cache responda 80% delas (períodos comuns, como "últimos 7 dias"), o banco recebe ~500 leituras/s, 1% do total: é a taxa de falhas do cache na referência.',
    ],
    decisions: [
      {
        topic: 'Entrada com limite de taxa',
        components: ['gw'],
        choice: 'API Gateway com rate limit por cliente na frente da API.',
        why: 'Milhares de aplicações consomem a API, e uma delas com bug pode gerar tráfego suficiente para afetar as outras. O gateway também é o lugar natural para autenticar o cliente e medir o uso, caso a API seja cobrada.',
        pros: [
          'Isola um cliente abusivo dos demais.',
          'Centraliza autenticação, cotas e métricas por cliente.',
        ],
        cons: [
          'Mais um salto de rede e mais um componente para configurar.',
          'Limites mal calibrados recusam clientes legítimos em horários de pico.',
        ],
        alternatives: [
          { option: 'Limite dentro da própria API', verdict: 'Funciona com poucas instâncias, mas sem um contador compartilhado cada instância limita só a sua parte.' },
        ],
      },
      {
        topic: 'API de cotação e conversão',
        components: ['api'],
        choice: 'Serviço sem estado que lê a cotação do cache (ou do banco, numa falha de cache), faz a conversão em memória e devolve o horário da cotação. Ele nunca chama o provedor.',
        why: 'Converter um valor é uma multiplicação. Com a cotação em memória, a requisição custa microssegundos de CPU, e duas instâncias leves dão conta do pico com folga. Tirar o provedor do caminho da requisição é o que deixa o consumo da cota de 60 chamadas/min independente do tráfego.',
        pros: [
          'Barata e rápida: a conversão não toca no banco.',
          'Instâncias idênticas permitem escalar e fazer deploy sem parar.',
          'Com o horário da cotação na resposta, o cliente decide se um valor com 20 s de idade serve para ele.',
        ],
        cons: [
          'Taxas cruzadas (EUR-BRL a partir de USD-EUR e USD-BRL) somam arredondamentos e precisam de regra clara de precisão.',
          'A API só serve os pares que o job atualiza: incluir um par novo exige mudar a lista do job.',
        ],
        alternatives: [
          { option: 'Cópia das 150 cotações na memória de cada instância', verdict: 'Elimina até o salto ao cache; com tão poucos dados, é uma boa camada adicional, atualizada por push ou a cada poucos segundos. Em troca, instâncias diferentes podem responder valores diferentes por alguns segundos.' },
        ],
      },
      {
        topic: 'Atualização ativa das cotações (refresh-ahead)',
        components: ['job'],
        choice: 'Um job agendado busca as cotações em lote no provedor a cada 15 s e grava o resultado no cache e no banco. Ele roda em duas instâncias, mas só a líder, eleita por um lease curto, chama o provedor.',
        why: 'O limite de 60 chamadas/min vale para o sistema inteiro, então só um processo pode gastá-lo, num ritmo que não depende do tráfego. Supondo lotes de 50 pares, cada rodada são 3 chamadas: a cada 15 s, 12 chamadas/min (20% do limite). A cotação fica no máximo ~15 s atrás do provedor, metade dos 30 s permitidos.',
        pros: [
          'O consumo do provedor é fixo (12 chamadas/min), seja o tráfego de 5 mil ou de 50 mil req/s.',
          'A lentidão do provedor só atrasa o job. No caos do simulador, a chamada passa de ~80 ms para ~480 ms, e o p95 dos usuários não muda.',
          'Sobra cota para retentativas e para completar o histórico depois de uma falha.',
        ],
        cons: [
          'Se o job parar (um bug, ou a líder cair sem sucessora), as cotações envelhecem sem que nenhuma requisição falhe: é preciso monitorar a idade da cotação e alertar acima de 30 s.',
          'Uma rodada perdida já leva o atraso a ~30 s, no limite do enunciado. Rodadas de 10 s dão mais folga (18 chamadas/min com lotes de 50), ao custo de mais cota.',
          'A eleição de líder é mais uma peça: sem ela, as duas instâncias chamariam o provedor em dobro.',
        ],
        alternatives: [
          { option: 'TTL simples: a falha de cache chama o provedor (cache-aside), com proteção contra estouro de chamadas', verdict: 'É o padrão mais comum, mas aqui o número de chamadas segue o tráfego e as expirações. Sem lote, 150 pares com TTL de 30 s já são 5 chamadas/s, 5× o limite. E, quando um par popular vence, centenas de requisições falham no cache no mesmo instante e chamam o provedor juntas (cache stampede). Só funciona com coalescimento (uma chamada por par, com lock ou single-flight), expiração com variação aleatória e um limitador global de 60/min na frente do provedor; mesmo assim, quem encontra o par vencido espera o provedor.' },
          { option: 'Servir o valor vencido enquanto renova (stale-while-revalidate)', verdict: 'A requisição que encontra a cotação vencida recebe o valor antigo na hora, e a renovação roda em segundo plano. Tira o provedor da latência do usuário, mas a renovação ainda nasce do tráfego, par a par: continua precisando de coalescimento e do limitador global, e não junta pares num lote. É um bom complemento do job: se uma rodada falhar, a API serve a última cotação, marcada com o horário.' },
          { option: 'Assinar um fluxo do provedor (streaming ou webhook)', verdict: 'Se o contrato oferecer, as cotações chegam sem gastar a cota de chamadas e com menos atraso. Exige tratar reconexão e lacunas, e o histórico precisa ser completado por chamadas quando o fluxo cair.' },
        ],
      },
      {
        topic: 'Chamada ao provedor',
        components: ['provider'],
        choice: 'Dependência externa chamada só pelo job, em lote, com timeout de 5 s e até 2 retentativas com espera exponencial (1 s, 2 s) e variação aleatória.',
        why: 'Fora do caminho da requisição, a chamada pode esperar mais do que um usuário esperaria: o que importa é a cotação chegar antes de completar 30 s de atraso. Uma rodada em que tudo falha gasta no máximo 9 chamadas (3 lotes × 3 tentativas), 36/min se isso se repetir a cada rodada: ainda abaixo do limite.',
        pros: [
          'Uma falha do provedor não vira erro para o usuário: o cache continua com o último valor.',
          'O consumo da cota fica num único ponto, previsível e fácil de medir.',
        ],
        cons: [
          'Se o provedor ficar fora por mais de uma rodada, o atraso passa dos 30 s: o sistema serve o último valor com o horário e alerta, mas não cumpre o requisito até ele voltar.',
          'Depender de um único provedor é um ponto único de falha do negócio.',
        ],
        alternatives: [
          { option: 'Dois provedores, com troca automática', verdict: 'Aumenta a disponibilidade e permite validar um provedor contra o outro; custa dois contratos e regras para quando eles divergem.' },
          { option: 'Limitador de taxa local (60/min) no cliente do provedor', verdict: 'Mesmo com um só job, é uma rede de segurança barata contra bugs que multipliquem as chamadas, como duas instâncias que se acham líderes ao mesmo tempo.' },
        ],
      },
      {
        topic: 'Cache de cotações',
        components: ['cache'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Cache em memória com a última cotação dos 150 pares, gravada pelo job a cada rodada, e os períodos de histórico mais pedidos. ~99% das leituras terminam nele.',
        why: 'O enunciado aceita 30 s de atraso, então a mesma cotação serve a todos os clientes até a próxima rodada. O job regrava cada par a cada 15 s, antes de ele vencer (com um TTL de 60 s, por exemplo), e por isso a cotação atual sempre está no cache. As falhas de cache são consultas de histórico fora dos períodos comuns, que vão ao banco, nunca ao provedor.',
        pros: [
          'O p95 fica no tempo do cache e não depende do provedor.',
          'Os 150 pares cabem numa única estrutura de poucos KB: a API lê um par, ou todos, numa ida.',
        ],
        cons: [
          'Se o cache cair, as 50 mil leituras/s vão ao banco, que foi dimensionado para ~500/s: o cache precisa de réplica com failover automático.',
          'O histórico em cache depende de chaves normalizadas (par e período arredondado). Sem isso, cada consulta vira uma chave nova e o acerto cai.',
        ],
        alternatives: [
          { option: 'Cache HTTP na borda (CDN) com validade de alguns segundos', verdict: 'A cotação é igual para todos e poderia sair da borda, tirando até o tráfego da API. Em troca, a autenticação, as cotas e a medição por cliente, que hoje ficam no gateway, teriam de ir para a borda.' },
        ],
      },
      {
        topic: 'Banco de cotações e histórico',
        components: ['store'],
        choice: 'Banco relacional com a última cotação de cada par e o histórico, particionado por mês e indexado por (par, horário). O job grava os dois a cada rodada.',
        why: 'O histórico é requisito e cresce ~864 mil pontos por dia (~16 GB/ano): pouco para um banco relacional. A tabela de última cotação é o armazenamento local da API: se o cache perder os dados, a API lê dali, nunca do provedor, até o job regravar o cache na rodada seguinte.',
        pros: [
          'A consulta por período vira uma varredura de intervalo no índice: rápida mesmo com anos de dados.',
          'A partição por mês facilita arquivar ou apagar dados antigos.',
          'Reiniciar ou perder o cache não perde nenhuma cotação.',
        ],
        cons: [
          'Recebe ~500 leituras/s de histórico (suposição) e precisa de réplica de leitura se essa fração crescer.',
          'Períodos longos com granularidade fina (um ano a cada 15 s ≈ 2,1 milhões de pontos por par) exigem agregados prontos por minuto, hora e dia.',
        ],
        alternatives: [
          { option: 'Banco de séries temporais (TimescaleDB, InfluxDB)', verdict: 'Traz compressão e agregados contínuos prontos; vale com mais pares ou granularidade mais fina. Com ~16 GB/ano, um PostgreSQL particionado basta.' },
          { option: 'Buscar o histórico no provedor a cada consulta', verdict: 'Cada consulta de histórico gastaria a cota de 60 chamadas/min: inviável com milhares de clientes.' },
        ],
      },
    ],
    outOfScope: [
      'O simulador impõe a cota do provedor (60 chamadas/min, 0,1 req/s na escala de 1:10) a qualquer dependência externa do desenho: as falhas de cache que chegam ao provedor recebem erro 429. Mas o acerto do cache é um número fixo do modelo: com 99% ou mais, as poucas recusas cabem na meta de 99% de sucesso, e o simulador não vê que, no sistema real, renovar os 150 pares a cada 30 s já pede 5 chamadas/s. Essa conta, e a idade das cotações, ficam nesta justificativa.',
      'O cron do job a 0,02 execução/s representa, na mesma escala, as 3 chamadas em lote a cada 15 s (12/min). O simulador trata as gravações do job no cache e no banco como requisições comuns.',
      'No caos, o simulador mostra só a chamada ao provedor ficando mais lenta. No sistema real, o efeito seria a cotação chegar alguns décimos de segundo mais velha, o que o simulador não mede.',
      'A eleição de líder do job, os agregados do histórico (por minuto, hora e dia) e a réplica do cache não estão desenhados.',
    ],
  },

  'desafio-upload-imagens': {
    estimates: [
      '5 milhões de uploads/dia ≈ 58/s em média. 1 bilhão de visualizações/dia ≈ 11,6 mil/s em média, perto de 35 mil/s no pico (supondo 3× a média): 200 leituras por escrita.',
      'Supondo original de ~3 MB, média de 300 KB e miniatura de 30 KB, cada upload guarda ~3,3 MB: ~16 TB/dia, perto de 6 PB/ano, guardados "por tempo indeterminado".',
      'Servindo sobretudo o tamanho médio (300 KB), a média é de ~3,5 GB/s, quase 30 Gbps de saída. Nenhuma origem única deveria entregar isso sozinha.',
    ],
    decisions: [
      {
        topic: 'Entrega pela CDN',
        components: ['cdn'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'CDN na frente de tudo, respondendo ~95% das visualizações perto do usuário.',
        why: 'O requisito de 200 ms em qualquer lugar do mundo não se cumpre com a imagem saindo de uma única região: só a ida e volta entre continentes leva 150 a 300 ms. Imagens são imutáveis, e com o hash do conteúdo no nome do arquivo podem ficar em cache para sempre, sem invalidação.',
        pros: [
          'Latência baixa no mundo todo.',
          'Tira ~95% da banda da origem e do armazenamento.',
          'URLs imutáveis permitem cache longo também no navegador.',
        ],
        cons: [
          'Excluir uma imagem exige purgar a CDN, e a purga leva segundos ou minutos para chegar a todas as bordas.',
          'A saída de banda da CDN vira o maior custo do sistema.',
          'Imagens pouco acessadas (cauda longa) quase sempre falham no cache e vão até a origem.',
        ],
        alternatives: [
          { option: 'Redimensionar na CDN (serviço de imagens na borda)', verdict: 'Gera os tamanhos sob demanda e guarda só a original. Simplifica o pipeline e permite novos tamanhos sem reprocessar o acervo; custa processamento por variante e torna o primeiro acesso mais lento.' },
        ],
      },
      {
        topic: 'Origem: balanceador e API de imagens',
        components: ['lb', 'img'],
        choice: 'Balanceador e API sem estado que atendem as falhas da CDN e coordenam os uploads.',
        why: 'A origem só vê o que a CDN não tem e os uploads (~58/s). Para não passar 20 MB por requisição pela API, o upload deve ir direto para o armazenamento por URL assinada, e a API só registra os metadados.',
        pros: [
          'Poucas instâncias bastam, porque a CDN absorve o volume.',
          'URLs assinadas tiram o tráfego pesado de upload da API.',
        ],
        cons: [
          'Um cache frio na CDN (por exemplo, após uma purga grande) leva um pico à origem.',
          'Uploads diretos exigem validar o arquivo depois (tipo, tamanho, conteúdo proibido) antes de publicar.',
        ],
        alternatives: [
          { option: 'Upload passando pela API', verdict: 'Mais simples de validar, mas prende conexões por segundos com arquivos de até 20 MB e multiplica o custo de computação. Só compensa em volume baixo.' },
        ],
      },
      {
        topic: 'Armazenamento de objetos',
        components: ['blobs'],
        choice: 'Object storage (S3 ou GCS) guardando a original e as variantes.',
        why: 'Petabytes que crescem sem limite, arquivos imutáveis e acesso por chave: é exatamente o caso do armazenamento de objetos. Ele tem durabilidade altíssima e custo por GB muito menor que disco de banco ou sistema de arquivos.',
        pros: [
          'Durabilidade e replicação gerenciadas pelo provedor.',
          'Custo por GB baixo, com camadas mais baratas para originais pouco acessadas (regras de ciclo de vida).',
          'Escala de volume praticamente ilimitada.',
        ],
        cons: [
          'Latência por objeto (dezenas de ms) alta demais para servir direto ao usuário: precisa da CDN na frente.',
          'Cobrança por requisição e por saída de dados; sem CDN, a conta explode.',
        ],
        alternatives: [
          { option: 'Imagens em banco de dados (BLOB)', verdict: 'Infla o banco, encarece backup e réplicas e não escala para petabytes. Não compensa.' },
          { option: 'Sistema de arquivos distribuído próprio (como o Haystack do Facebook)', verdict: 'Faz sentido em escala de dezenas de bilhões de arquivos pequenos, quando o custo por objeto domina. Antes disso, operar isso não compensa.' },
        ],
      },
      {
        topic: 'Geração das miniaturas',
        components: [],
        choice: 'Processamento assíncrono: o upload publica um evento, e workers geram miniatura e tamanho médio.',
        why: 'Redimensionar uma imagem de 20 MB leva centenas de ms de CPU. Fazer isso dentro do upload deixaria a resposta lenta e acoplaria o pico de uploads ao custo de CPU.',
        pros: [
          'O upload responde rápido, e os workers escalam de forma independente.',
          'Uma falha no processamento pode ser repetida sem pedir o upload de novo.',
        ],
        cons: [
          'Por alguns segundos, a imagem existe sem as variantes: a interface precisa mostrar a original ou um aviso de "processando".',
          'Mais infraestrutura: fila, workers e reprocessamento.',
        ],
        alternatives: [
          { option: 'Gerar as variantes sob demanda na borda', verdict: 'Veja a alternativa da CDN: troca armazenamento por computação no primeiro acesso.' },
        ],
      },
    ],
    outOfScope: [
      'A fila e os workers de redimensionamento, e o banco de metadados (dono, data, estado de exclusão), não estão desenhados.',
      'Moderação de conteúdo e detecção de imagens proibidas ficam fora do desenho.',
    ],
  },

  'desafio-feed-rede-social': {
    estimates: [
      '500 milhões de posts/dia ≈ 5,8 mil posts/s em média.',
      'Com 200 seguidores por conta em média, distribuir cada post nas timelines dos seguidores (fan-out na escrita) dá ~100 bilhões de inserções/dia, ~1,2 milhão/s.',
      'Uma conta com 100 milhões de seguidores gera 100 milhões de inserções num só post: mesmo a 1 milhão/s, a última timeline seria atualizada ~100 s depois.',
      'Guardando os últimos 800 ids por timeline (8 bytes cada), são ~6,4 KB por usuário: ~1,3 TB de memória para 200 milhões de usuários, num cluster de cache.',
      'Supondo 20 aberturas de timeline por usuário por dia, são ~4 bilhões de leituras/dia (~46 mil/s em média), lidas muito mais vezes do que escritas.',
    ],
    decisions: [
      {
        topic: 'Timelines prontas em cache',
        components: ['timelines'],
        choice: 'Fan-out na escrita: cada post é inserido na lista de timeline de cada seguidor (até ~800 ids por usuário), guardada em memória.',
        why: 'A meta de 300 ms e o volume de leitura não permitem montar a timeline na hora, juntando posts de 200 contas e ordenando. Com a lista pronta, a leitura vira uma busca por chave.',
        pros: [
          'Leitura muito rápida e previsível: uma chave, uma lista.',
          'O trabalho pesado sai do caminho do usuário e vai para a escrita, que é assíncrona.',
        ],
        cons: [
          'Contas com milhões de seguidores tornam o fan-out caro e lento (o "problema da celebridade").',
          'Gasta muita memória, inclusive com timelines de usuários que nem abrem o app.',
          'Deixar de seguir alguém exige remover os posts dessa pessoa da timeline.',
        ],
        alternatives: [
          { option: 'Fan-out na leitura (montar a timeline na hora)', verdict: 'Bom para poucos seguidos ou pouco tráfego de leitura. Com 200 seguidos em média e dezenas de milhares de leituras/s, fica caro demais e lento no p95.' },
          { option: 'Híbrido: fan-out na escrita para contas comuns e na leitura para celebridades', verdict: 'É o desenho usado na prática. Os posts de contas com mais de ~1 milhão de seguidores são buscados e mesclados na hora da leitura. A referência não diferencia os dois casos.' },
        ],
      },
      {
        topic: 'Banco de posts',
        components: ['posts'],
        withoutItFails: ['successRate'],
        choice: 'NoSQL de colunas largas (estilo Cassandra) com 8 nós, chave por autor e post ordenada por tempo.',
        why: 'Os posts são imutáveis e lidos por id em lote (a timeline guarda só ids) ou por autor em ordem de tempo. São ~5,8 mil escritas/s, crescendo sem fim, e não há joins: um banco particionado por autor atende bem e escala somando nós.',
        pros: [
          'Escrita barata (LSM) e volume que cresce somando nós.',
          'A leitura "posts de um autor por tempo" é natural com a chave de clustering.',
          'Replicação entre nós e regiões sem um líder único.',
        ],
        cons: [
          'Autores muito ativos criam partições grandes; é preciso dividir a chave por período (por exemplo, autor + mês).',
          'Contagens (curtidas, respostas) precisam de outra solução; contadores distribuídos são caros.',
          'Consistência eventual: um post pode demorar alguns ms para aparecer em outra réplica.',
        ],
        alternatives: [
          { option: 'MySQL/PostgreSQL particionado por autor', verdict: 'É o que o próprio Twitter usou por anos, com sharding próprio. Funciona e dá transações locais; custa operar o sharding e o rebalanceamento à mão.' },
        ],
      },
      {
        topic: 'Entrada e API de timeline',
        components: ['lb', 'feed'],
        choice: 'Balanceador e API sem estado que lê os ids da timeline, busca os posts em lote e (no modelo híbrido) mescla os das celebridades.',
        why: 'A API é o ponto em que a timeline é montada para o cliente: paginação por cursor (rolagem infinita), busca dos posts e das mídias. Sem estado, escala com o tráfego diurno.',
        pros: [
          'Escala horizontal e deploy sem parar.',
          'A paginação por cursor (o último id visto) evita repetir ou pular posts durante a rolagem.',
        ],
        cons: [
          'Uma timeline mescla dados de várias fontes; sem cache de posts, cada página gera dezenas de leituras.',
          'A mescla das celebridades na leitura acrescenta latência e complexidade.',
        ],
        alternatives: [
          { option: 'Paginação por número de página (offset)', verdict: 'Mais simples, mas repete ou pula posts quando novos chegam durante a rolagem. Não serve para rolagem infinita.' },
        ],
      },
      {
        topic: 'Distribuição dos posts (fan-out)',
        components: [],
        choice: 'Fila ou stream com workers que inserem o id do novo post nas timelines dos seguidores.',
        why: 'O autor não pode esperar 200 (ou 100 milhões de) inserções para receber a confirmação do post. Workers assíncronos fazem o fan-out no ritmo que o cache aguenta.',
        pros: [
          'Publicar um post responde rápido.',
          'Os picos de publicação são absorvidos pela fila.',
        ],
        cons: [
          'O post aparece para os seguidores com atraso (segundos, ou mais para contas grandes).',
          'Reprocessar após uma falha pode inserir o mesmo id duas vezes; a lista precisa ignorar duplicatas.',
        ],
        alternatives: [
          { option: 'Fan-out só para seguidores ativos', verdict: 'Economiza memória e escrita: quem não abre o app há semanas tem a timeline montada na hora, quando voltar.' },
        ],
      },
    ],
    outOfScope: [
      'Os workers de fan-out, o grafo de quem segue quem e o armazenamento de imagens (object storage com CDN) não estão desenhados.',
      'Na referência, as falhas do cache de timelines vão direto ao banco de posts. No sistema real, a timeline ausente é reconstruída a partir dos posts dos seguidos e gravada de volta no cache.',
    ],
  },

  'desafio-votacao-reality-show': {
    estimates: [
      '1,5 bilhão de votos em 48 h ≈ 8,7 mil votos/s em média. O pico de 1 milhão/s é ~115× a média: o sistema é dimensionado pelo pico, não pela média.',
      'Com ~100 bytes por voto (id, participante, usuário, horário, sinais antifraude), o log completo tem ~150 GB. Pouco volume, mas muita vazão.',
      'Com poucos participantes, 1 milhão de votos/s cai em 3 ou 4 contadores: é o caso extremo de chave quente.',
    ],
    decisions: [
      {
        topic: 'Gateway com limite de taxa e barreira contra robôs',
        components: ['gw'],
        choice: 'API Gateway com rate limit por usuário, dispositivo e IP, validando um token anti-robô (desafio de CAPTCHA ou prova de dispositivo).',
        why: 'Votar quantas vezes quiser convida automação. O filtro mais barato fica na borda, antes de o voto custar fila e processamento.',
        pros: [
          'Descarta votos automatizados antes de consumirem capacidade.',
          'Protege o restante do sistema de rajadas abusivas.',
        ],
        cons: [
          'Limites agressivos barram humanos atrás do mesmo IP (redes móveis, NAT).',
          'Bots sofisticados passam por limites simples; é preciso também uma análise depois, sobre o log de votos.',
        ],
        alternatives: [
          { option: 'Só detecção posterior (análise do log)', verdict: 'Não bloqueia na hora e permite descartar votos antes da apuração, mas deixa o tráfego de robôs consumir toda a capacidade durante o pico.' },
        ],
      },
      {
        topic: 'API de votos que só enfileira',
        components: ['vote'],
        choice: 'Serviço sem estado que valida o voto e o publica numa fila durável, respondendo "voto recebido".',
        why: 'No pico, nenhum banco atualiza contadores 1 milhão de vezes por segundo de forma síncrona. Aceitar o voto e persistir na fila separa a velocidade de entrada da velocidade de apuração.',
        pros: [
          'Resposta rápida mesmo no pico de 4×.',
          'O voto fica durável assim que a fila confirma, e a apuração pode acontecer depois.',
        ],
        cons: [
          'O usuário recebe "recebido", não "contado"; a apuração é assíncrona.',
          'A confirmação só é segura se a fila replicar antes de responder (por exemplo, acks=all no Kafka), o que custa latência.',
        ],
        alternatives: [
          { option: 'Gravar cada voto direto num banco', verdict: 'Funciona com um NoSQL grande e particionado, mas custa muito para um evento de 48 h e ainda sofre com as chaves quentes dos participantes.' },
        ],
      },
      {
        topic: 'Fila de votos',
        components: ['q'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Fila/log durável e replicado com capacidade para todo o atraso do pico (100 mil mensagens no simulador).',
        why: '"Nenhum voto válido pode ser perdido": a fila precisa ser durável e replicada. Ela também absorve a diferença entre os 1 milhão/s de entrada e o ritmo de apuração.',
        pros: [
          'Absorve picos sem recusar votos.',
          'Guarda o log de votos para auditoria e recontagem.',
        ],
        cons: [
          'Se a apuração for mais lenta que a entrada por muito tempo, a fila cresce e o resultado final atrasa.',
          'Uma fila durável e replicada nessa vazão (Kafka com muitas partições) exige operação cuidadosa.',
        ],
        alternatives: [
          { option: 'Redis com INCR direto', verdict: 'Muito rápido, mas com persistência a cada segundo (AOF) pode perder o último segundo de votos numa queda, o que viola o requisito, a menos que os votos também fiquem num log.' },
        ],
      },
      {
        topic: 'Contadores e banco de totais',
        components: ['counter', 'db'],
        choice: 'Workers somam os votos em memória e gravam incrementos agregados (por participante, a cada lote) num banco relacional pequeno.',
        why: 'Agregar antes de gravar transforma milhões de votos por segundo em poucas escritas por segundo, uma por participante e por lote. Com tão poucas escritas, um banco relacional com transações é suficiente e dá consistência exata para a apuração.',
        pros: [
          'Acaba com o problema das chaves quentes: o banco vê poucas escritas.',
          'Gravar o total e a posição da fila na mesma transação permite reprocessar sem contar duas vezes (exatamente uma vez).',
          'As parciais saem de uma consulta simples aos totais.',
        ],
        cons: [
          'Se um worker cair antes de gravar, o lote volta para a fila; sem a posição salva junto do total, os votos seriam contados duas vezes.',
          'As parciais têm alguns segundos de atraso.',
        ],
        alternatives: [
          { option: 'Contadores fragmentados (sharded counters)', verdict: 'Dividem cada participante em N linhas somadas na leitura. Funciona quando não há etapa de agregação, ao custo de leituras mais caras.' },
          { option: 'Processamento de stream com estado (Flink, Kafka Streams)', verdict: 'Faz a agregação com garantia de exatamente uma vez já pronta; vale quando o time já opera essas ferramentas.' },
        ],
      },
    ],
    outOfScope: [
      'A detecção de fraude posterior sobre o log de votos e a apuração final auditável (recontagem a partir do log) não estão desenhadas.',
      'As parciais seriam publicadas a partir dos totais por um cache ou por push, não lidas do banco a cada visualização.',
    ],
  },

  'desafio-sincronizacao-arquivos': {
    estimates: [
      '500 milhões de usuários × 15 GB = ~7,5 EB lógicos, antes da deduplicação. É o maior volume entre todos os desafios.',
      'Um arquivo de 50 GB em blocos de 4 MB vira 12.800 blocos: o upload pode ser retomado do bloco em que parou, e só os blocos alterados sobem de novo.',
      'Supondo 1.000 arquivos por usuário, são ~500 bilhões de registros de metadados (nome, pasta, versão, blocos, permissões).',
    ],
    decisions: [
      {
        topic: 'Blocos no armazenamento de objetos',
        components: ['blocks'],
        choice: 'Arquivos divididos em blocos (~4 MB) identificados pelo hash do conteúdo, guardados em object storage.',
        why: 'Endereçar pelo conteúdo dá três coisas: deduplicação (o mesmo bloco é guardado uma vez), sincronização só do que mudou e retomada de uploads grandes. O object storage é o único jeito economicamente viável de guardar exabytes.',
        pros: [
          'A deduplicação reduz muito o volume real.',
          'Edições pequenas em arquivos grandes sobem só alguns blocos.',
          'Os uploads de 50 GB podem ser retomados.',
        ],
        cons: [
          'Apagar exige contar referências: um bloco só pode sair quando nenhuma versão de nenhum arquivo o usa.',
          'Deduplicar entre usuários permite, em tese, descobrir se alguém tem um arquivo específico; em geral se deduplica só dentro da conta.',
        ],
        alternatives: [
          { option: 'Arquivo inteiro como um objeto', verdict: 'Mais simples, mas qualquer edição sobe o arquivo todo e um upload interrompido recomeça do zero. Não serve para 50 GB.' },
        ],
      },
      {
        topic: 'Banco de metadados',
        components: ['meta'],
        choice: 'Banco relacional replicado (com consistência forte no líder) para a árvore de pastas, as versões e as permissões, particionado por usuário ou espaço de trabalho.',
        why: 'Mover uma pasta, renomear, criar uma versão e mudar o compartilhamento precisam ser atômicos: um estado intermediário mostraria arquivos duplicados ou sumidos. Transações e restrições do relacional resolvem isso. O volume se divide por usuário, que é a fronteira natural das transações.',
        pros: [
          'Operações de árvore atômicas (mover, renomear, restaurar versão).',
          'Restrições garantem a integridade (sem dois arquivos com o mesmo nome na mesma pasta).',
          'Réplicas de leitura aliviam a listagem de pastas.',
        ],
        cons: [
          'Pastas compartilhadas entre usuários atravessam partições e complicam o sharding.',
          'O sharding de centenas de bilhões de linhas exige ferramenta própria ou um banco distribuído (Vitess, Spanner, CockroachDB).',
        ],
        alternatives: [
          { option: 'NoSQL para metadados', verdict: 'Escala com facilidade, mas sem transações entre itens as operações de árvore ficam frágeis. Só compensa com um modelo que evite operações multi-item.' },
          { option: 'Banco relacional distribuído (Spanner, CockroachDB)', verdict: 'Transações entre partições sem sharding manual, ao custo de latência de escrita maior e mais dinheiro.' },
        ],
      },
      {
        topic: 'API de sincronização',
        components: ['lb', 'sync'],
        choice: 'Balanceador e API sem estado que confirmam os metadados e consultam/gravam em paralelo os metadados, os blocos e o evento de mudança.',
        why: 'O cliente pergunta "o que mudou desde o cursor X" e envia commits de versão. Na prática, os blocos sobem direto para o storage por URL assinada, e a API só confirma o commit dos metadados depois que os blocos existem.',
        pros: [
          'Escala horizontal; as chamadas em paralelo mantêm o p95 próximo da mais lenta, não da soma.',
          'Sincronizar por cursor permite ao cliente offline voltar e pedir tudo o que mudou.',
        ],
        cons: [
          'Na referência, a API grava metadados e evento em paralelo; sem um outbox, uma falha entre os dois deixa outros dispositivos sem aviso.',
          'Conflitos de edições offline precisam de regra (a de muitos produtos é gerar uma "cópia em conflito").',
        ],
        alternatives: [
          { option: 'Upload de blocos passando pela API', verdict: 'Simplifica a autorização, mas toda a banda de upload passa pelos servidores. Em exabytes, é inviável.' },
        ],
      },
      {
        topic: 'Aviso aos outros dispositivos',
        components: ['events', 'push'],
        choice: 'Fila de eventos de mudança consumida por um serviço que avisa os dispositivos (push, ou conexão longa aberta).',
        why: 'Os outros dispositivos precisam saber que algo mudou sem perguntar a cada segundo. O aviso sai do caminho da requisição de quem editou, e um provedor lento de push não atrasa o salvamento.',
        pros: [
          'Salvar não espera a notificação.',
          'Um provedor de push lento só atrasa o aviso.',
        ],
        cons: [
          'O aviso pode chegar antes de a réplica de leitura ter a mudança; o cliente deve ler do líder ou esperar a versão.',
          'Push não é garantido: o cliente ainda precisa sincronizar por cursor ao abrir.',
        ],
        alternatives: [
          { option: 'Polling periódico pelos clientes', verdict: 'Simples e robusto, mas com centenas de milhões de dispositivos perguntando a cada minuto o custo é alto e o atraso, grande.' },
        ],
      },
    ],
    outOfScope: [
      'O controle de cotas, o compartilhamento por link e a coleta de blocos sem uso (garbage collection) não estão desenhados.',
      'A resolução de conflitos de edições offline fica no cliente e no protocolo de commit, não no simulador.',
    ],
  },

  'desafio-web-crawler': {
    estimates: [
      '10 bilhões de páginas em 30 dias ≈ 3,9 mil páginas/s.',
      '× 2 MB por página ≈ 7,7 GB/s, ~62 Gbps de download, e ~20 PB brutos por ciclo (bem menos comprimido, porque HTML comprime ~5×).',
      'Só para saber "já vi esta URL?", 10 bilhões de URLs × ~100 bytes = ~1 TB. Um filtro de Bloom com 1% de falso positivo precisa de ~12 GB.',
    ],
    decisions: [
      {
        topic: 'Frontier e fila de URLs',
        components: ['frontier', 'q'],
        withoutItFails: ['p95'],
        choice: 'O frontier decide o que baixar e quando, e publica numa fila que os fetchers consomem.',
        why: 'Descobrir URLs e baixar páginas têm ritmos diferentes. A fila desacopla os dois, e o frontier é o lugar da prioridade (páginas importantes primeiro) e da educação (um intervalo mínimo entre pedidos ao mesmo site).',
        pros: [
          'Os fetchers lentos acumulam trabalho na fila em vez de falhar.',
          'A prioridade e a educação ficam centralizadas e configuráveis.',
        ],
        cons: [
          'Uma fila única mistura sites; sem filas por host, um site lento ou grande ocupa todos os fetchers.',
          'A fila cresce sem limite se o frontier descobrir links mais rápido do que se baixa.',
        ],
        alternatives: [
          { option: 'Filas por host (modelo Mercator)', verdict: 'É o desenho clássico: filas de prioridade na entrada e uma fila por host na saída, com um temporizador por host. Implementa a educação por construção.' },
        ],
      },
      {
        topic: 'Fetchers',
        components: ['fetcher'],
        choice: 'Workers com muita concorrência (I/O assíncrono), timeout de 10 s, que baixam a página e depois a gravam.',
        why: 'Baixar página é esperar a rede: a CPU fica ociosa. Muitas conexões simultâneas por worker aproveitam a máquina, e o timeout impede que sites lentos prendam conexões para sempre.',
        pros: [
          'Alta vazão com poucas máquinas.',
          'Os sites lentos (4× no teste) só ocupam conexões até o timeout.',
        ],
        cons: [
          'Respeitar o robots.txt exige baixá-lo e guardá-lo em cache por host.',
          'O DNS vira gargalo: são milhares de resoluções por segundo, e é preciso um resolvedor com cache próprio.',
        ],
        alternatives: [
          { option: 'Navegador sem interface (headless) para páginas com JavaScript', verdict: 'Necessário para sites que só renderizam no cliente, mas custa 10 a 100× mais CPU. Use só nos hosts que precisam.' },
        ],
      },
      {
        topic: 'Os sites visitados',
        components: ['web'],
        choice: 'Dependência externa com concorrência limitada e timeout de 5 s.',
        why: 'Os sites não são nossos: alguns são rápidos, outros lentos ou fora do ar. Limitar a concorrência por site é o que o enunciado chama de "não sobrecarregar".',
        pros: [
          'Protege os sites e a reputação do crawler (evita bloqueio de IP).',
          'O timeout transforma um site travado em falha rápida.',
        ],
        cons: [
          'Sites grandes demoram mais a ser cobertos por causa do limite.',
          'Um timeout curto descarta páginas legítimas de servidores lentos.',
        ],
        alternatives: [
          { option: 'Ajustar o ritmo pelo tempo de resposta do site', verdict: 'Diminuir o ritmo quando o site fica lento é mais educado e eficiente do que um limite fixo.' },
        ],
      },
      {
        topic: 'Armazenamento das páginas',
        components: ['pages'],
        choice: 'Object storage, agrupando muitas páginas por arquivo (formato WARC).',
        why: 'São petabytes de conteúdo imutável lidos em lote pela indexação. Agrupar páginas evita bilhões de objetos pequenos, que custam por requisição e sobrecarregam os metadados do storage.',
        pros: [
          'Custo baixo por GB e durabilidade alta.',
          'A leitura sequencial em lote combina com o pipeline de indexação.',
        ],
        cons: [
          'Ler uma página isolada exige um índice de (arquivo, posição).',
          'Reprocessar um ciclo inteiro custa banda e tempo.',
        ],
        alternatives: [
          { option: 'Banco de colunas largas (como o Bigtable original)', verdict: 'Permite buscar a versão mais recente de cada URL e atualizar no lugar. Vale quando a indexação é incremental, página a página.' },
        ],
      },
      {
        topic: 'Não baixar a mesma página duas vezes',
        components: [],
        choice: 'Conjunto de URLs vistas com um filtro de Bloom na frente e deduplicação de conteúdo por SimHash.',
        why: 'O requisito pede que a mesma página não seja baixada duas vezes no ciclo. URLs diferentes podem ter o mesmo conteúdo (parâmetros de rastreamento, espelhos), então a deduplicação também acontece pelo conteúdo.',
        pros: [
          'O filtro de Bloom responde "nunca vi" em memória, sem acessar disco.',
          'O SimHash pega páginas quase idênticas.',
        ],
        cons: [
          'O filtro de Bloom tem falsos positivos: ~1% das URLs novas seriam puladas sem verificação no conjunto completo.',
          'Normalizar URLs (ordem dos parâmetros, barras, maiúsculas) é cheio de casos especiais.',
        ],
        alternatives: [
          { option: 'Tabela chave-valor de URLs (RocksDB, Cassandra)', verdict: 'Exata, mas cada verificação vai ao disco. Combinada com o Bloom, só as URLs "talvez vistas" chegam a ela.' },
        ],
      },
    ],
    outOfScope: [
      'A extração de links, o cache de robots.txt e de DNS e o conjunto de URLs vistas não estão desenhados.',
      'A escala do simulador (400 páginas/s) é menor que a do enunciado (~3,9 mil/s); o desenho é o mesmo, com mais réplicas.',
    ],
  },

  'desafio-checkout-saga': {
    estimates: [
      '10 mil pedidos/min na Black Friday ≈ 167 pedidos/s. Cada pedido passa por 4 serviços: ~670 operações/s, mais as compensações.',
      'Com ~4 consultas de status por pedido, são ~835 requisições/s no pico: 1 escrita para cada 4 leituras. A API (4 instâncias × 8 workers, 20 ms) aguenta 1.600/s, e o banco (32 conexões × 15 ms) ~2.130/s. Uma API com 2 instâncias de 4 workers e 30 ms aguenta só ~266/s.',
      'A meta de 1,5 s (p95) contém a chamada ao provedor de pagamento, que sozinha pode levar de 300 ms a mais de 1 s: sobra pouco para fazer os outros passos em sequência.',
      'Com a outbox, cada pedido é uma transação local com duas linhas (o pedido e o evento): ~167 transações/s no pico. Supondo um evento por mudança de estado (4 por pedido), o relay publica ~670 eventos/s, volume baixo para um stream particionado.',
    ],
    decisions: [
      {
        topic: 'Gateway e API de checkout',
        components: ['gw', 'checkout'],
        choice: 'Gateway na frente de uma API que grava o pedido e o evento de outbox numa transação local e responde ao cliente sem esperar a saga nem o pagamento.',
        why: 'O provedor de pagamento é o passo mais lento e instável: esperar por ele dentro da requisição leva o p95 a mais de 3 s quando ele fica 4× mais lento. Responder "pedido recebido, processando" e deixar o cliente acompanhar o status separa a experiência do cliente da lentidão do provedor.',
        pros: [
          'O p95 do checkout não depende do provedor.',
          'Os picos da Black Friday entram e são processados no ritmo do sistema.',
        ],
        cons: [
          'A interface precisa lidar com um pedido "em processamento" (polling ou push de status).',
          'O cliente pode fechar a página antes do resultado: o aviso final vai por e-mail ou push.',
        ],
        alternatives: [
          { option: 'Checkout síncrono até a cobrança', verdict: 'Mais simples para o cliente ("pago" ou "recusado" na hora), mas o p95 passa a depender do provedor, e um provedor lento derruba o checkout.' },
        ],
      },
      {
        topic: 'Banco de pedidos',
        components: ['orders'],
        choice: 'Banco relacional com o pedido como máquina de estados (criado, estoque reservado, pago, agendado, cancelado) e, no mesmo banco, a tabela outbox.',
        why: 'O pedido é a fonte da verdade da saga, e o cliente consulta o status a qualquer momento. Transações locais garantem que cada mudança de estado é atômica, e restrições evitam transições inválidas. Ter a outbox no mesmo banco é o que permite gravar o pedido e o evento num único commit.',
        pros: [
          'Status consultável e auditável a qualquer momento: as ~670 consultas/s do pico cabem com folga nas 32 conexões.',
          'Transações locais por serviço, sem 2PC.',
        ],
        cons: [
          'A máquina de estados precisa prever todos os caminhos de falha e compensação.',
          'O banco é o ponto único do checkout: se ele cair, nenhum pedido entra. Precisa de réplica com failover.',
        ],
        alternatives: [
          { option: 'Cache ou réplica de leitura para o status', verdict: 'Tira 4 em cada 5 acessos do primário. Vale quando as consultas crescerem; neste volume acrescenta uma peça e o risco de mostrar um status atrasado logo depois da compra.' },
          { option: 'Event sourcing do pedido', verdict: 'Os eventos passam a ser a fonte da verdade, e o próprio log é publicado, sem outbox separada. Dá o histórico completo, mas a consulta de status exige projeções, e o time precisa dominar o modelo.' },
        ],
      },
      {
        topic: 'Outbox transacional com relay por CDC',
        components: ['outbox'],
        choice: 'Na mesma transação do pedido, o checkout grava o evento PedidoCriado na tabela outbox. Um relay por CDC (Debezium, por exemplo) lê o log do banco e publica cada evento num stream particionado pelo id do pedido.',
        why: 'Gravar o pedido no banco e publicar na fila em duas operações é uma escrita dupla: se o checkout cair entre as duas, ou se uma delas falhar, fica um pedido sem saga (parado para sempre) ou uma saga sem pedido. Com a outbox, o pedido e o evento entram no mesmo commit, e o relay só publica o que já foi gravado. Como o relay lê o log do banco, ele não faz consultas à tabela de pedidos.',
        pros: [
          'Atômico: ou o pedido e o evento existem juntos, ou nenhum dos dois. Nenhum pedido gravado fica sem saga.',
          'O checkout não depende do broker para aceitar o pedido: se o stream ficar fora, os eventos esperam na outbox e saem quando ele voltar.',
          'Particionar pelo id do pedido mantém a ordem dos eventos de um mesmo pedido.',
        ],
        cons: [
          'Atraso do relay: o evento sai depois do commit, com o atraso do CDC (suposição: de dezenas a centenas de milissegundos, ou segundos se o relay ficar para trás). A saga começa depois da resposta ao cliente, e esse atraso precisa de alerta.',
          'Entrega pelo menos uma vez: depois de uma falha, o relay pode publicar o mesmo evento de novo. O orquestrador e os participantes precisam ser idempotentes (deduplicar pelo id do evento).',
          'Mais uma peça para operar: o conector de CDC e a limpeza da tabela outbox depois da publicação.',
        ],
        alternatives: [
          { option: 'Escrita dupla com reconciliação', verdict: 'O serviço grava no banco e publica na fila em operações separadas, e um job periódico procura pedidos parados e reenvia o evento. É simples de começar, mas um pedido sem saga fica parado até o próximo ciclo do job, e a reconciliação precisa entender cada estado da saga.' },
          { option: 'Publicação pelo próprio serviço depois do commit', verdict: 'O checkout faz commit e só então publica. Funciona quase sempre, mas se o processo cair entre o commit e a publicação, o evento se perde e o pedido fica sem saga. Só serve quando perder um evento raro é aceitável, o que não vale para um checkout.' },
          { option: 'Relay por polling da tabela outbox', verdict: 'Um processo consulta a outbox a cada poucos milissegundos e publica o que encontrar. Dispensa a ferramenta de CDC, mas acrescenta consultas ao banco de pedidos e um atraso de até um intervalo de polling. É uma boa primeira versão.' },
        ],
      },
      {
        topic: 'Orquestrador e fila de comandos da saga',
        components: ['orchestrator', 'saga'],
        choice: 'Saga orquestrada: o orquestrador consome o PedidoCriado do stream da outbox e envia os comandos de cada passo (estoque, pagamento, entrega) e as compensações por uma fila durável.',
        why: 'Sem transação distribuída, a consistência vem de passos locais com compensação (liberar o estoque, estornar o pagamento). O orquestrador concentra a lógica do fluxo num lugar só, e a fila guarda os comandos mesmo se um participante estiver fora do ar.',
        pros: [
          'Um serviço fora do ar atrasa o pedido, mas não o perde.',
          'O fluxo e as compensações ficam visíveis e testáveis num lugar só.',
        ],
        cons: [
          'Consistência eventual: por um tempo, o estoque está reservado e o pagamento ainda não foi feito.',
          'As compensações também podem falhar e precisam de retry e de alerta.',
        ],
        alternatives: [
          { option: 'Coreografia (cada serviço consome os eventos dos outros direto do stream)', verdict: 'Desacopla mais e dispensa o orquestrador, mas o fluxo fica espalhado e difícil de acompanhar com 4 ou mais passos. Funciona bem com 2 ou 3 passos.' },
          { option: 'Motor de workflow durável (Temporal, Step Functions)', verdict: 'Dá a orquestração, os retries e os timers prontos. Vale a dependência quando há muitos fluxos parecidos.' },
        ],
      },
      {
        topic: 'Worker de pagamento e provedor',
        components: ['payments', 'psp'],
        choice: 'Worker que cobra no provedor com timeout de 5 s e até 2 retries com backoff exponencial e jitter, usando uma chave de idempotência por pedido.',
        why: 'O provedor falha (2%) e fica lento (4× no teste). O retry recupera as falhas transitórias; a chave de idempotência garante que uma cobrança repetida após um timeout não cobre o cliente duas vezes.',
        pros: [
          'As falhas transitórias não viram pedido cancelado.',
          'O jitter evita que todos os retries cheguem ao provedor no mesmo instante.',
        ],
        cons: [
          'Timeout não é falha: a cobrança pode ter acontecido. Antes de repetir sem a chave de idempotência, é preciso consultar o provedor.',
          'Os retries aumentam a carga justo quando o provedor está mal; precisam de limite e de circuit breaker.',
        ],
        alternatives: [
          { option: 'Dois provedores com roteamento', verdict: 'Aumenta a taxa de aprovação e a disponibilidade, ao custo de conciliar dois provedores.' },
        ],
      },
    ],
    outOfScope: [
      'Os serviços de estoque e entrega e suas compensações aparecem só como passos da saga; a referência desenha apenas o pagamento.',
      'As respostas dos participantes ao orquestrador e a atualização do estado do pedido não estão desenhadas.',
      'O CDC aparece como uma aresta assíncrona do banco ao stream (tracejada), que leva só as escritas confirmadas: o checkout responde no commit, e o relay fica fora do p95. O atraso de leitura do log, em geral de centenas de ms, não é simulado.',
      'O simulador não mede mensagens perdidas. Quem cobra a outbox é a regra de escrita dupla: um checkout que grava no banco e publica no stream por conta própria reprova, mesmo com os mesmos números.',
    ],
  },

  'desafio-diretorio-chaves-pix': {
    estimates: [
      '800 milhões de chaves × ~300 bytes (chave, instituição, agência, conta, titular, datas) ≈ 240 GB: o diretório inteiro cabe na memória de poucos nós.',
      '20 mil consultas/s no pico. Com 90% de acerto no cache, o banco recebe ~2 mil/s.',
      '99,99% de disponibilidade = no máximo ~52 minutos fora do ar por ano: nenhuma manutenção pode exigir parada, e a queda de um banco não pode parar as consultas.',
    ],
    decisions: [
      {
        topic: 'Gateway com limite contra varredura',
        components: ['gw'],
        choice: 'API Gateway com autenticação por instituição (mTLS) e rate limit por instituição e por pagador.',
        why: 'O diretório expõe dados pessoais: quem consulta muitas chaves aleatórias está varrendo a base. O limite por instituição e por usuário final é o requisito "impedir a varredura".',
        pros: [
          'Barra a varredura antes que ela chegue aos dados.',
          'Cada instituição tem a sua cota; um participante com bug não afeta os outros.',
        ],
        cons: [
          'Limites mal calibrados bloqueiam pagamentos legítimos em pico (datas de pagamento de salário, Black Friday).',
          'A varredura distribuída (muitos usuários falsos) exige também análise de padrão, não só contagem.',
        ],
        alternatives: [
          { option: 'Contagem de consultas sem pagamento', verdict: 'Penalizar quem consulta e não paga é um sinal forte de varredura. Complementa o rate limit.' },
        ],
      },
      {
        topic: 'API do diretório',
        components: ['dict'],
        choice: 'Serviço sem estado com 8 instâncias; consulta lê do cache, e escrita (cadastro, portabilidade, reivindicação) vai ao banco.',
        why: 'As consultas são 98% do tráfego e precisam de 100 ms; as escritas são raras, mas exigem consistência forte. Separar os dois caminhos na mesma API mantém a consulta leve.',
        pros: [
          'Escala horizontal para os picos.',
          'O caminho de consulta não espera nenhuma escrita.',
        ],
        cons: [
          'A portabilidade e a reivindicação são fluxos longos (dias, com confirmação das duas instituições) que exigem uma máquina de estados própria.',
          'Consulta e gestão de chaves no mesmo serviço compartilham deploy e capacidade: um bug na gestão pode afetar a consulta.',
        ],
        alternatives: [
          { option: 'Serviços separados para consulta e para gestão de chaves', verdict: 'Isola o caminho crítico do pagamento das mudanças e dos deploys da gestão. Faz sentido conforme o time e o domínio crescem.' },
        ],
      },
      {
        topic: 'Cache de chaves',
        components: ['cache'],
        withoutItFails: ['successRate'],
        choice: 'Cache com ~90% de acerto na frente dos bancos.',
        why: 'Muitas chaves são consultadas várias vezes (as mesmas lojas e pessoas recebem muitos Pix), e o cache tira a maior parte das 20 mil leituras/s do banco, mantendo o p95 baixo.',
        pros: [
          'p95 baixo e o banco protegido dos picos.',
          'Uma queda curta do banco afeta só as falhas de cache.',
        ],
        cons: [
          'É o risco mais sério do desenho: depois de uma portabilidade, um cache desatualizado mandaria o pagamento para a conta antiga. A escrita precisa invalidar a entrada (e versionar a chave), e o TTL precisa ser curto.',
          'O cache guarda dados pessoais e precisa da mesma proteção do banco (criptografia, acesso restrito).',
        ],
        alternatives: [
          { option: 'Sem cache, com réplicas de leitura dimensionadas para 20 mil/s', verdict: 'Elimina o risco de dado velho no cache, mas réplicas também têm atraso de replicação. O problema de consistência continua, só muda de lugar.' },
        ],
      },
      {
        topic: 'Bancos replicados em duas regiões',
        components: ['dblb', 'db1', 'db2'],
        withoutItFails: ['successRate'],
        choice: 'Banco relacional replicado com um líder para as escritas, cópias em duas regiões e um roteador de leitura que repete a consulta na outra região quando uma falha.',
        why: '99,99% não admite depender de um único banco. As escritas de chave precisam de um único dono (duas instituições não podem ter a mesma chave ao mesmo tempo), por isso há um só líder; as leituras podem sair de qualquer cópia.',
        pros: [
          'A queda de uma região (no teste, por 15 s) não para as consultas: o roteador repete na outra.',
          'Um líder único evita conflitos de escrita na portabilidade.',
        ],
        cons: [
          'Replicar de forma síncrona entre regiões aumenta a latência de escrita; com replicação assíncrona, a troca de líder pode perder as últimas escritas.',
          'A troca de líder (failover) precisa ser automática e testada, ou a escrita para durante a queda.',
        ],
        alternatives: [
          { option: 'NoSQL multi-região ativo-ativo', verdict: 'Leitura e escrita em qualquer região, mas escritas concorrentes na mesma chave (portabilidade) geram conflitos que não podem ser resolvidos com "a última escrita vence". Arriscado para este domínio.' },
          { option: 'Banco distribuído com consenso (Spanner, CockroachDB)', verdict: 'Consistência forte entre regiões sem failover manual, com escrita mais lenta. Cabe bem aqui, porque as escritas são raras.' },
        ],
      },
    ],
    outOfScope: [
      'Os fluxos de portabilidade e reivindicação (com prazos e confirmação das instituições) e a auditoria das consultas não estão desenhados.',
      'A invalidação do cache na escrita não é modelada pelo simulador.',
    ],
  },

  'desafio-matching-engine-bolsa': {
    estimates: [
      '100 mil ordens/s no pico, para 5 mil ativos, com distribuição muito desigual: poucos ativos concentram boa parte das ordens.',
      'Com ~100 bytes por ordem, são ~10 MB/s de log no pico: pouco volume, mas cada ordem precisa estar durável antes da confirmação.',
      'Casar em menos de 1 ms não deixa espaço para banco de dados nem para disco no caminho: o livro precisa estar em memória, e a durabilidade vem de um log replicado.',
    ],
    decisions: [
      {
        topic: 'Gateway de ordens e risco pré-negociação',
        components: ['gw', 'risk'],
        choice: 'Gateway que valida e roteia, seguido de checagem de risco (limites, margem) em serviços sem estado particionados por conta.',
        why: 'Toda ordem precisa passar pelo risco antes de entrar no livro, e essa checagem depende da conta, não do ativo. Particionar por conta permite escalar o risco separado do matching.',
        pros: [
          'O risco escala horizontalmente e não disputa CPU com o matching.',
          'Ordens inválidas morrem antes de entrar no log.',
        ],
        cons: [
          'A posição da conta muda a cada negócio: o risco precisa de atualização rápida a partir dos negócios executados.',
          'Cada etapa antes do log soma latência ao caminho da ordem.',
        ],
        alternatives: [
          { option: 'Risco dentro do matching engine', verdict: 'Menor latência, mas acopla o estado de contas ao de ativos e limita a escala.' },
        ],
      },
      {
        topic: 'Log de ordens (sequenciador)',
        components: ['log'],
        choice: 'Log replicado e particionado por ativo: a ordem é confirmada ao cliente quando está no log.',
        why: '"Nenhuma ordem perdida ou executada duas vezes" e "recuperar o estado exato do livro" pedem event sourcing. A sequência de ordens é a verdade, e o livro é uma função determinística dela. Repetir o log reconstrói o livro exato.',
        pros: [
          'Recuperação exata: repetir o log a partir do último snapshot.',
          'A ordem de chegada fica definida pelo log, o que dá prioridade justa.',
          'O mesmo log alimenta o market data, a liquidação e a auditoria.',
        ],
        cons: [
          'Kafka puro não atinge 1 ms de ponta a ponta no p99. Bolsas reais usam um sequenciador em memória com replicação síncrona entre poucas máquinas na mesma rede (o padrão LMAX).',
          'Um ativo muito negociado concentra a carga numa partição só, e ele não pode ser dividido sem perder a ordem.',
        ],
        alternatives: [
          { option: 'Banco transacional com o livro em tabelas', verdict: 'Fácil de consultar, mas cada ordem vira uma transação com lock: impossível em 1 ms com 100 mil ordens/s.' },
        ],
      },
      {
        topic: 'Matching engine',
        components: ['match'],
        choice: 'Processos com uma única thread por partição de ativos, com o livro em memória, que consomem o log na ordem.',
        why: 'Uma thread por livro elimina locks e garante determinismo: a mesma sequência de ordens produz os mesmos negócios. O casamento em memória leva microssegundos.',
        pros: [
          'Latência de microssegundos e resultado determinístico.',
          'Uma réplica pode seguir o mesmo log e assumir na hora em caso de falha (hot standby).',
        ],
        cons: [
          'Um ativo não escala além de um núcleo de CPU.',
          'Qualquer não determinismo (relógio, aleatoriedade) quebra a recuperação por replay.',
        ],
        alternatives: [
          { option: 'Livro concorrente com locks finos', verdict: 'Usa mais núcleos por ativo, mas perde o determinismo e complica a recuperação. Raramente compensa.' },
        ],
      },
      {
        topic: 'Armazenamento dos negócios',
        components: ['trades'],
        choice: 'NoSQL de escrita barata (append-only), gravado depois do casamento.',
        why: 'Os negócios executados são imutáveis e numerosos, consultados depois por ativo e por conta. Gravar fora do caminho do casamento mantém a latência; o log já garante a durabilidade.',
        pros: [
          'Não atrasa o matching.',
          'Escrita barata para alto volume.',
        ],
        cons: [
          'A consulta de negócios fica alguns ms atrás do matching.',
          'A liquidação e a conciliação precisam de consistência exata com o log, e não com o banco.',
        ],
        alternatives: [
          { option: 'Banco de séries temporais ou colunar (kdb+, ClickHouse)', verdict: 'Melhor para análises e consultas por período; muito usado em mercado financeiro para histórico.' },
        ],
      },
    ],
    outOfScope: [
      'A publicação do livro e dos negócios em tempo real (market data, normalmente por multicast) e os snapshots do livro não estão desenhados.',
      'O simulador mede em milissegundos; a meta real de 1 ms depende de hardware e de rede que ele não modela.',
    ],
  },

  'desafio-antifraude-tempo-real': {
    estimates: [
      '50 mil transações/s no pico, com decisão em 50 ms (p99): sobram ~5 ms para rede, ~5 ms para buscar sinais e ~10 a 20 ms para regras e modelo.',
      'Supondo 100 milhões de cartões com ~1 KB de features cada (perfil e janelas), a feature store tem ~100 GB. O perfil dos cartões ativos no dia cabe em cache; as janelas mudam a cada compra e são lidas direto da store.',
      'Supondo uma escrita por transação (a linha do cartão com as janelas de 10 min, 1 h e 24 h), o agregador grava 50 mil vezes/s. O score lê outras 50 mil janelas/s, mais as faltas do cache de perfil (~5 mil/s): a store atende ~105 mil operações/s, quase metade escritas.',
      'O enunciado pede sinais "em tempo real" numa janela de 10 minutos, sem dar um prazo. Suposição: a compra precisa entrar na contagem em até 1 s, menos de 0,2% da janela.',
      'Atraso da transação até a feature: publicar no stream (~5 ms), esperar na partição (quase nada enquanto o agregador acompanha o ritmo), juntar as escritas num lote (suposição: até 100 ms) e gravar com quórum (~5 ms). São ~0,1 s em operação normal; quando o agregador atrasa, viram segundos ou minutos.',
    ],
    decisions: [
      {
        topic: 'Gateway e serviço de scoring',
        components: ['gw', 'score'],
        choice: 'Gateway na frente de um serviço de scoring que, em paralelo, busca o perfil no cache e lê as janelas na feature store, e publica a transação no stream sem esperar (chamada assíncrona); depois roda regras e modelo em memória e responde aprovar/revisar/bloquear.',
        why: 'Toda a decisão cabe em 50 ms só se nada lento estiver no caminho. As regras publicadas pelos analistas e o modelo ficam carregados na memória do serviço, atualizados sem deploy.',
        pros: [
          'Decisão em poucos ms, sem depender de serviços externos lentos.',
          'Regras versionadas e recarregadas a quente atendem "publicar sem deploy".',
        ],
        cons: [
          'Modelos grandes não cabem nesse orçamento; o modelo de produção precisa ser leve (árvores de gradiente, por exemplo).',
          'Recarregar regras a quente exige validação e reversão rápida: uma regra errada bloqueia transações em massa.',
        ],
        alternatives: [
          { option: 'Modelo servido por um serviço separado (servidor de inferência)', verdict: 'Permite GPUs e modelos maiores, ao custo de um salto de rede. Vale se o modelo não couber no processo.' },
        ],
      },
      {
        topic: 'Cache das features de perfil',
        components: ['features'],
        choice: 'Cache com ~90% de acerto só para as features de perfil (ticket e país habituais, dispositivos conhecidos, idade da conta), que mudam no máximo uma vez por dia.',
        why: 'O perfil é lido a cada transação e quase não muda: servi-lo do cache tira ~90% dessas leituras da store e mantém a busca em 1 a 2 ms. As janelas ficam fora do cache de propósito: com TTL, o score leria uma contagem velha por até um TTL inteiro, e o frescor suposto é de 1 s.',
        pros: [
          'Leitura em 1 a 2 ms para a maioria das transações.',
          'Alivia a feature store, que já divide a capacidade entre as leituras do score e as escritas do agregador.',
        ],
        cons: [
          'Um perfil recalculado só aparece quando a entrada do cache expira: o TTL precisa casar com a frequência do job que recalcula o perfil.',
          'O cache e a store precisam usar as mesmas definições de features do treinamento, ou o modelo vê dados diferentes em produção.',
        ],
        alternatives: [
          { option: 'Cachear também as janelas, com o agregador atualizando o cache a cada escrita (write-through)', verdict: 'Leitura mais rápida, mas são duas cópias para manter iguais a cada uma das 50 mil escritas/s, e uma falha entre as duas gravações deixa o cache com a contagem errada até expirar. Só vale se a store não der conta das leituras.' },
        ],
      },
      {
        topic: 'Feature store: o score lê o que o agregador grava',
        components: ['store'],
        withoutItFails: ['successRate'],
        choice: 'Feature store NoSQL particionada por cartão, com o perfil e as contagens de janela. O score lê as janelas direto dela, e o agregador grava as janelas nela: ~48% das operações são escritas.',
        why: 'Frescor: a próxima compra do cartão precisa ver a anterior em até 1 s (suposição), então o score lê exatamente o que o agregador gravou, sem cache no meio. Janela deslizante: o agregador conta as compras em baldes de 1 minuto (suposição) e o score soma os últimos 10, o que aproxima "últimos 10 minutos" sem guardar cada transação. A busca é sempre por chave (id do cartão), e num NoSQL sem líder qualquer nó aceita escrita, então a capacidade de escrita cresce somando nós.',
        pros: [
          'O ciclo fecha: a compra de agora entra na contagem que a próxima compra do cartão vai ler.',
          'Leitura por chave em poucos ms e escrita barata (armazenamento LSM), as duas escalando com o número de nós.',
        ],
        cons: [
          'A store recebe ao mesmo tempo as escritas do agregador e as leituras do score: um pico de escrita (o agregador recuperando atraso ou reprocessando) aumenta a fila das leituras e o p95 da decisão. Por isso a referência deixa folga: no simulador, os 8 nós ficam em ~40% no pico.',
          'A compra atual ainda não está na janela que o score lê (o score soma 1 por conta própria), e duas compras do mesmo cartão com menos de ~0,1 s de intervalo não veem uma à outra. Contadores de velocidade críticos (teste de cartão em rajada) podem usar um INCR síncrono, com TTL, no caminho da decisão.',
          'Os baldes aproximam a janela: a contagem de "últimos 10 minutos" erra em até um balde (um minuto de compras) na borda da janela.',
        ],
        alternatives: [
          { option: 'Calcular as features na hora da requisição, a partir do histórico de transações', verdict: 'Sempre exato e sem atraso, mas contar as compras de 10 min, 1 h e 24 h a cada transação são consultas por intervalo no histórico, caras demais para 50 mil/s dentro de 50 ms. Serve para um ou dois sinais de janela curta, com índice por cartão e horário.' },
        ],
      },
      {
        topic: 'Stream de transações e agregador de janelas',
        components: ['events', 'agg'],
        choice: 'Cada transação é publicada num stream particionado por cartão. Um agregador com estado (um job de Flink ou Kafka Streams, por exemplo) mantém as janelas de 10 min, 1 h e 24 h e grava as contagens de volta na feature store.',
        why: 'Frescor: com cada cartão sempre na mesma partição, o agregador vê as compras do cartão em ordem e grava em lotes curtos (suposição: até 100 ms), e a feature fica pronta ~0,1 s depois da transação, dentro do 1 s suposto. Janela deslizante: o agregador soma cada compra no balde do seu minuto e descarta os baldes que saíram da janela de 24 h. Nada disso precisa estar no caminho da decisão.',
        pros: [
          'A decisão não espera a atualização dos sinais.',
          'O stream guarda as transações: dá para reprocessar e recalcular uma feature, treinar modelos ou auditar.',
        ],
        cons: [
          'Reprocessar não pode somar duas vezes. Se o agregador gravasse incrementos (+1), reler o stream depois de uma falha contaria a mesma compra de novo. Por isso ele guarda as contagens no próprio estado, salvo junto com o offset do stream, e grava na store o valor absoluto de cada balde: reler as mesmas transações regrava o mesmo valor.',
          'Quando o agregador atrasa (pico, falha, reprocessamento), as janelas ficam segundos ou minutos velhas, e o score decide com contagens baixas sem perceber. O atraso do consumidor precisa de alarme, e a store pode guardar o horário do último evento contado para o score tratar uma janela velha como sinal de risco.',
        ],
        alternatives: [
          { option: 'Stream processor com estado (Flink) servindo as features direto do estado, sem feature store', verdict: 'Tira uma cópia e uma escrita por transação, mas a decisão passa a depender do job de stream: um restart ou um rebalanceamento deixa o score sem features no meio da autorização. O próprio Flink descontinuou a consulta direta ao estado (Queryable State); na prática ele calcula as janelas e grava numa store de baixa latência, como aqui.' },
          { option: 'Micro-lotes a cada poucos segundos (Spark Structured Streaming, por exemplo)', verdict: 'Mais simples de operar e de reprocessar, mas cada lote soma segundos de atraso: com lotes de 5 s, um teste de cartão em rajada faz dezenas de tentativas antes de a janela subir.' },
        ],
      },
      {
        topic: 'Decisão quando o motor falha',
        components: [],
        choice: 'Quem chama o antifraude (o autorizador) tem timeout curto e uma decisão padrão: aprovar abaixo de um valor, ou só com as regras básicas.',
        why: '"Nenhuma transação pode ficar sem resposta". Bloquear tudo quando o antifraude cai pararia o banco, e aprovar tudo abriria espaço para fraude. Uma política de fallback por faixa de risco equilibra as duas coisas.',
        pros: [
          'O banco continua operando com o motor fora do ar.',
          'O risco do fallback é limitado e conhecido.',
        ],
        cons: [
          'Durante a falha, a fraude aumenta nas faixas aprovadas por padrão.',
          'A política de fallback precisa de testes de verdade, porque só é usada em emergência.',
        ],
        alternatives: [
          { option: 'Bloquear tudo na falha (fail-closed)', verdict: 'Seguro contra fraude, mas derruba as vendas e a confiança do cliente. Só para operações de altíssimo risco.' },
        ],
      },
    ],
    outOfScope: [
      'A fila de revisão manual, a gestão de regras pelos analistas e o treinamento dos modelos não estão desenhados.',
      'O job em lote que calcula as features de perfil e as grava na feature store não está desenhado.',
      'O simulador não mede o atraso entre a transação e a feature: a publicação é uma chamada assíncrona, e o caminho depois do stream não entra no p95 nem na taxa de sucesso. Uma janela velha também não muda o resultado, porque a simulação não avalia a qualidade da decisão.',
      'Na simulação, a feature store sorteia leitura ou escrita pela writeFraction (0,5) em toda operação, sem saber que o score só lê e o agregador só escreve. A capacidade e a fila refletem a mistura, mas a latência que o score vê na store também mistura leituras e escritas.',
    ],
  },

  'desafio-app-corridas': {
    estimates: [
      '10 milhões de motoristas enviando a posição a cada 5 s = 2 milhões de atualizações/s: a escrita domina o sistema.',
      '1 milhão de corridas/h ≈ 280 pedidos/s: pouco perto das atualizações de posição.',
      'Com ~100 bytes por atualização, são ~200 MB/s de posições. Guardar todas não é necessário: o matching só precisa da última posição.',
    ],
    decisions: [
      {
        topic: 'Entrada e API de localização com autoscaling',
        components: ['lb', 'loc'],
        choice: 'Balanceador e API de localização num grupo que escala por utilização (de 4 a 40 instâncias).',
        why: 'O tráfego sobe em rampa (horários de pico) e é feito só de escritas pequenas. Escalar automaticamente acompanha a rampa sem pagar o pico o dia inteiro.',
        pros: [
          'Custo acompanha a demanda.',
          'Instâncias sem estado entram e saem sem afetar os motoristas.',
        ],
        cons: [
          'O autoscaling reage com atraso; uma rampa muito rápida enche as filas antes de as novas instâncias ficarem prontas.',
          'Um mínimo de instâncias sempre ligadas custa dinheiro na madrugada.',
        ],
        alternatives: [
          { option: 'Conexão persistente (WebSocket) com os motoristas', verdict: 'Economiza o custo de abrir uma conexão a cada 5 s e permite mandar ofertas pelo mesmo canal. É o comum em produção, ao custo de gerenciar milhões de conexões.' },
        ],
      },
      {
        topic: 'Stream de posições',
        components: ['pos'],
        choice: 'Stream particionado por região geográfica (célula H3 ou geohash).',
        why: 'Particionar por região mantém juntas as posições que o matching consulta juntas e permite que cada consumidor cuide de uma área. O stream absorve a rampa de 2 milhões/s.',
        pros: [
          'Desacopla quem recebe as posições de quem as indexa.',
          'O mesmo stream alimenta o mapa do passageiro, a análise e a detecção de fraude.',
        ],
        cons: [
          'Regiões densas (centro de São Paulo no fim da tarde) viram partições quentes.',
          'Um motorista que cruza a fronteira entre células muda de partição.',
        ],
        alternatives: [
          { option: 'Gravar a posição direto no índice geográfico', verdict: 'Menos componentes e menor atraso, mas o índice passa a absorver os picos sozinho e não há reprocessamento.' },
        ],
      },
      {
        topic: 'Índice geográfico',
        components: ['index'],
        choice: 'Serviço que mantém em memória, por célula geográfica, os motoristas disponíveis, consumindo o stream.',
        why: '"Quem está livre perto daqui?" precisa ser respondido em milissegundos e muda a cada 5 s. Uma estrutura em memória por célula (H3, quadtree ou Redis GEO) responde buscando a célula e suas vizinhas.',
        pros: [
          'Busca por proximidade em milissegundos.',
          'Cada instância cuida de um conjunto de regiões.',
        ],
        cons: [
          'O estado em memória se perde numa queda e precisa ser reconstruído a partir do stream ou da store.',
          'Escolher o tamanho da célula é um compromisso: células grandes geram buscas caras, células pequenas exigem olhar muitas vizinhas.',
        ],
        alternatives: [
          { option: 'Banco com índice espacial (PostGIS)', verdict: 'Consultas geográficas ricas, mas 2 milhões de atualizações/s em índice espacial em disco não se sustentam.' },
        ],
      },
      {
        topic: 'Estado dos motoristas',
        components: ['drivers'],
        choice: 'NoSQL de escrita barata (12 nós, ~90% de escritas) com a última posição e o estado de cada motorista.',
        why: 'O estado do motorista (disponível, em oferta, em corrida) precisa ser durável e consultável por id. As escritas dominam, e um banco LSM sem líder escala somando nós.',
        pros: [
          'Escrita barata em alto volume.',
          'A durabilidade permite reconstruir o índice em memória após uma queda.',
        ],
        cons: [
          'Gravar toda atualização de posição é desperdício; basta gravar a cada N segundos ou só as mudanças de estado.',
          'Sem um lock, dois matchings podem oferecer duas corridas ao mesmo motorista.',
        ],
        alternatives: [
          { option: 'Lock com prazo por motorista (SET NX com expiração no Redis, ou escrita condicional)', verdict: 'É como garantir "nunca duas ofertas ao mesmo tempo": a oferta só sai se o lock for obtido, e o prazo o libera se não houver resposta.' },
        ],
      },
    ],
    outOfScope: [
      'O serviço de matching que oferece a corrida (com o lock por motorista), o acompanhamento no mapa por push e os preços dinâmicos não estão desenhados.',
    ],
  },

  'desafio-plataforma-videos': {
    estimates: [
      '1 milhão de vídeos/dia ≈ 12 uploads/s. Supondo 10 minutos por vídeo e 5 resoluções somando ~11 Mbps, cada vídeo processado ocupa ~0,8 GB: ~0,8 PB/dia.',
      'Supondo 30 minutos por usuário por dia a 2 Mbps, 1 bilhão de DAU geram ~42 Tbps de saída em média. Sem CDN, e sem caches dentro dos provedores de internet, isso é inviável.',
      'Com segmentos de 4 s, são ~5 milhões de requisições de segmento por segundo em média.',
    ],
    decisions: [
      {
        topic: 'CDN para os segmentos',
        components: ['cdn'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'CDN com ~97% de acerto, servindo segmentos HLS/DASH de poucos segundos em várias resoluções.',
        why: 'Vídeo é o caso ideal de CDN: arquivos imutáveis, enorme volume e popularidade concentrada. Segmentos curtos em várias resoluções permitem ao player trocar de qualidade conforme a internet (bitrate adaptativo) e começar a tocar em menos de 2 s.',
        pros: [
          'A latência e a banda ficam perto do usuário.',
          'O início rápido vem de baixar só o primeiro segmento, na resolução menor.',
        ],
        cons: [
          'A cauda longa (vídeos pouco vistos) quase sempre falha no cache.',
          'O custo de banda da CDN é o maior custo da plataforma.',
        ],
        alternatives: [
          { option: 'Caches dentro dos provedores de internet (Google Global Cache, Netflix Open Connect)', verdict: 'Nessa escala, colocar servidores de cache dentro das operadoras reduz custo e latência; exige acordos com as operadoras.' },
        ],
      },
      {
        topic: 'Origem (balanceador e servidor de origem)',
        components: ['lb', 'origin'],
        choice: 'Balanceador e servidores de origem, que atendem só as falhas da CDN.',
        why: 'A origem protege o storage: as falhas de muitas bordas pelo mesmo segmento viram uma leitura só (origin shield), e a origem pode montar manifestos e controlar o acesso.',
        pros: [
          'Poucas instâncias bastam com 97% de acerto.',
          'Junta as falhas repetidas antes do storage.',
        ],
        cons: [
          'O lançamento de um vídeo muito popular manda muitas falhas ao mesmo tempo para a origem.',
          'É mais uma camada para operar entre a CDN e o storage.',
        ],
        alternatives: [
          { option: 'CDN lendo direto do object storage', verdict: 'Menos componentes, mas sem a camada que junta as falhas o storage recebe a carga dos picos.' },
        ],
      },
      {
        topic: 'Armazenamento dos segmentos',
        components: ['segments'],
        choice: 'Object storage com os segmentos e manifestos de cada resolução.',
        why: 'Petabytes de arquivos imutáveis lidos por chave: object storage pelo custo e pela durabilidade. Os originais pouco acessados podem ir para camadas mais baratas.',
        pros: [
          'Durável, barato por GB e sem limite prático de volume.',
          'As regras de ciclo de vida movem vídeos antigos para camadas mais frias.',
        ],
        cons: [
          'Latência alta por objeto, compensada pela CDN.',
          'Muitos segmentos pequenos aumentam o custo por requisição.',
        ],
        alternatives: [
          { option: 'Guardar só as resoluções populares e gerar as outras sob demanda', verdict: 'Economiza armazenamento na cauda longa, ao custo de processar no primeiro acesso.' },
        ],
      },
      {
        topic: 'Transcodificação',
        components: [],
        choice: 'Pipeline assíncrono: o upload vai para o storage, o vídeo é dividido em pedaços e workers transcodificam os pedaços em paralelo.',
        why: '"Disponível poucos minutos após o upload": transcodificar um vídeo longo em sequência levaria mais que isso. Dividir em pedaços e processar em paralelo reduz o tempo ao do pedaço mais lento.',
        pros: [
          'O tempo de disponibilidade não cresce com a duração do vídeo.',
          'Os workers escalam com o volume de uploads.',
        ],
        cons: [
          'Juntar os pedaços exige cuidado com os quadros de referência (keyframes) nas fronteiras.',
          'Processar em várias resoluções custa muita CPU/GPU.',
        ],
        alternatives: [
          { option: 'Codificar primeiro só a resolução mais baixa, e as outras depois', verdict: 'Libera o vídeo mais cedo, com qualidade melhorando depois.' },
        ],
      },
    ],
    outOfScope: [
      'O upload retomável de até 10 GB, a transcodificação, a busca e os contadores de curtidas e visualizações não estão desenhados.',
    ],
  },

  'desafio-edicao-colaborativa': {
    estimates: [
      'Até 100 editores no mesmo documento digitando ~5 caracteres/s cada = ~500 operações/s num único documento, todas ordenadas por uma única autoridade.',
      'Alterações visíveis em 200 ms: com 50 a 100 ms de ida e volta na rede, sobram poucas dezenas de ms para o servidor.',
      '100 milhões de documentos abertos por dia, a maioria com um ou dois editores: muitos documentos pequenos e alguns muito disputados.',
    ],
    decisions: [
      {
        topic: 'Balanceador por documento',
        components: ['lb'],
        choice: 'Balanceador com hashing consistente pelo id do documento, levando todos os editores de um documento ao mesmo servidor.',
        why: 'As operações de um documento precisam de uma ordem única. Com todos os editores no mesmo servidor, a ordenação e a transformação das operações (OT) acontecem em memória, sem coordenação distribuída.',
        pros: [
          'Ordenação simples e rápida por documento.',
          'O hashing consistente move poucos documentos quando servidores entram ou saem.',
        ],
        cons: [
          'Um documento muito disputado concentra a carga num único servidor.',
          'Na queda de um servidor, seus documentos precisam ser reabertos em outro (a partir do snapshot e do log).',
        ],
        alternatives: [
          { option: 'Registro de sessões (documento → servidor) num serviço de coordenação', verdict: 'Mais controle do que o hash (dá para mover documentos quentes), ao custo de um serviço a mais.' },
        ],
      },
      {
        topic: 'Servidores de sessão',
        components: ['collab'],
        choice: 'Servidores que mantêm o estado do documento em memória, aplicam OT, distribuem as operações e os cursores aos editores conectados por WebSocket.',
        why: 'Para mostrar a mudança aos outros em 200 ms, o servidor precisa aplicar e retransmitir em memória. Os cursores são estado efêmero: não precisam ser persistidos.',
        pros: [
          'Latência de servidor de poucos ms.',
          'Os cursores e a presença não pesam no armazenamento.',
        ],
        cons: [
          'O estado em memória precisa ser recuperável.',
          'Milhões de conexões WebSocket exigem gerenciar conexões e reconexão.',
        ],
        alternatives: [
          { option: 'CRDT (Yjs, Automerge) em vez de OT', verdict: 'Junta as edições sem uma autoridade central e facilita o modo offline; custa metadados maiores por caractere. É a escolha moderna para edição offline e ponto a ponto.' },
        ],
      },
      {
        topic: 'Log de operações',
        components: ['ops'],
        choice: 'Log particionado por documento: cada operação aceita é gravada em ordem.',
        why: 'O log é a fonte da verdade do documento: dá a durabilidade de cada operação, o histórico de versões e a recuperação de um servidor que caiu.',
        pros: [
          'Durabilidade por operação, sem gravar o documento inteiro a cada tecla.',
          'O histórico de versões sai direto do log.',
        ],
        cons: [
          'O log cresce sem parar e precisa de compactação com snapshots.',
          'Um servidor que cai entre aplicar e gravar perde a operação; o cliente precisa reenviar as operações sem confirmação.',
        ],
        alternatives: [
          { option: 'Gravar o documento inteiro periodicamente', verdict: 'Mais simples, mas perde as operações entre gravações e não dá histórico fino.' },
        ],
      },
      {
        topic: 'Snapshots dos documentos',
        components: ['snap', 'docs'],
        choice: 'Um consumidor do log grava snapshots periódicos num NoSQL; o histórico é snapshot + operações.',
        why: 'Abrir um documento a partir de milhões de operações seria lento. O snapshot com as operações recentes reconstrói o estado rápido. A gravação acontece fora do caminho da edição.',
        pros: [
          'Abertura rápida de documentos.',
          'Restaurar versões é aplicar o log a partir de um snapshot.',
        ],
        cons: [
          'Snapshots frequentes custam escrita; espaçados demais, a reabertura fica lenta.',
          'Restaurar uma versão antiga exige guardar snapshots antigos ou repetir um log longo.',
        ],
        alternatives: [
          { option: 'Banco relacional para os snapshots', verdict: 'Funciona com o volume de 100 milhões de documentos particionados por id; o NoSQL é escolhido pela escrita barata e pela escala sem sharding manual.' },
        ],
      },
    ],
    outOfScope: [
      'A sincronização offline (operações guardadas no cliente e transformadas ao voltar), as permissões e os comentários não estão desenhados.',
    ],
  },

  'desafio-metricas-monitoramento': {
    estimates: [
      '10 milhões de pontos/s × 86.400 s × 15 dias ≈ 1,3 × 10¹³ pontos. Com compressão de séries temporais (~1,4 byte/ponto, técnica Gorilla), são ~18 TB; sem compressão (16 bytes/ponto), ~200 TB.',
      'Resumos por hora por 2 anos: 100 milhões de séries × 24 × 730 ≈ 1,75 × 10¹² pontos; com 4 valores (mín., máx., soma, contagem), ~56 TB.',
      'Alerta em menos de 1 minuto: a avaliação não pode depender de consultar o banco depois da gravação.',
    ],
    decisions: [
      {
        topic: 'Ingestão',
        components: ['lb', 'ingest'],
        choice: 'Balanceador e ingestão sem estado que só validam, aplicam limites de cardinalidade por cliente e publicam no stream.',
        why: 'A ingestão precisa aguentar 10 milhões de pontos/s sem depender da velocidade de gravação. Validar e publicar custa poucos ms e deixa o resto para consumidores independentes.',
        pros: [
          'A ingestão não para quando o banco fica lento.',
          'Os limites de cardinalidade protegem contra tags que explodem o número de séries.',
        ],
        cons: [
          'Rejeitar pontos por limite de cardinalidade frustra o cliente; é preciso informar claramente.',
          'A ingestão confirma o recebimento antes da gravação; um ponto confirmado pode demorar a aparecer nos painéis.',
        ],
        alternatives: [
          { option: 'Agentes nos hosts pré-agregando antes de enviar', verdict: 'Reduz o volume na origem (o padrão do StatsD e do agente do Datadog). Complementa a ingestão, não a substitui.' },
        ],
      },
      {
        topic: 'Stream de pontos',
        components: ['points'],
        choice: 'Stream particionado por hash da série, com retenção de horas.',
        why: 'O stream desacopla a ingestão dos consumidores (gravação, rollups, alertas) e permite reprocessar. Particionar por série mantém a ordem dos pontos de cada série.',
        pros: [
          'Vários consumidores independentes leem o mesmo dado.',
          'Absorve picos e quedas temporárias do banco.',
        ],
        cons: [
          'Mais uma infraestrutura pesada para operar (dezenas de partições).',
          'Séries muito quentes concentram uma partição.',
        ],
        alternatives: [
          { option: 'Gravar direto no banco de séries', verdict: 'Mais simples, mas qualquer lentidão do banco volta para os clientes, e os alertas dependem do banco.' },
        ],
      },
      {
        topic: 'Rollups e banco de séries temporais',
        components: ['rollup', 'tsdb'],
        choice: 'Consumidores agregam por janela e gravam num banco LSM de escrita barata, particionado por série e por tempo, com retenções diferentes para pontos brutos e resumos.',
        why: 'A carga é quase só escrita (95%), com consultas por série e intervalo de tempo. Um banco LSM com compressão por série e particionamento por tempo atende, e apagar dados antigos é descartar partições inteiras.',
        pros: [
          'Escrita barata e compressão alta.',
          'Retenção por partição de tempo: expirar 15 dias é apagar arquivos, não linhas.',
        ],
        cons: [
          'Consultas que agregam milhares de séries por tag são caras; precisam de índice invertido de tags.',
          'Os rollups precisam lidar com pontos atrasados (janelas e watermarks).',
        ],
        alternatives: [
          { option: 'Banco colunar (ClickHouse) para as consultas', verdict: 'Ótimo para agregações ad hoc por tag. Muitos sistemas combinam um banco de séries para as consultas recentes com um colunar para as análises.' },
          { option: 'Prometheus com armazenamento de longo prazo (Thanos, Mimir)', verdict: 'Pronto e conhecido; nessa escala, exige operar a camada distribuída com cuidado.' },
        ],
      },
      {
        topic: 'Avaliação de alertas',
        components: [],
        choice: 'Os alertas são avaliados sobre o stream (janelas em memória), independentes do banco.',
        why: '"O alerta precisa chegar mesmo quando parte do sistema está com problema": se o alerta dependesse do banco de consultas, uma lentidão nele atrasaria todos os alertas.',
        pros: [
          'Alertas em segundos, sem depender do banco.',
          'Falhas no armazenamento não silenciam os alertas.',
        ],
        cons: [
          'São duas implementações de agregação (alerta e consulta) que precisam dar o mesmo resultado.',
          'Alertas sobre janelas longas (por exemplo, 24 h) exigem muito estado em memória no avaliador.',
        ],
        alternatives: [
          { option: 'Consultas periódicas ao banco', verdict: 'Mais simples e com uma lógica só, mas o atraso e a dependência do banco ficam no caminho do alerta.' },
        ],
      },
    ],
    outOfScope: [
      'Os painéis, o índice de tags, a avaliação de alertas e o envio ao plantão não estão desenhados.',
    ],
  },

  'desafio-agregacao-cliques-anuncios': {
    estimates: [
      '10 bilhões de cliques/dia ≈ 116 mil/s em média; o pico de 1 milhão/s é ~9× a média.',
      'Com ~200 bytes por evento, são ~2 TB/dia de cliques brutos, guardados para auditoria e reprocessamento.',
      'Os agregados por campanha e por minuto ocupam ordens de grandeza menos que os eventos.',
    ],
    decisions: [
      {
        topic: 'API de clique e redirecionamento',
        components: ['lb', 'click'],
        choice: 'Balanceador e API sem estado que registram o clique com um id único, publicam no stream e redirecionam na hora.',
        why: 'O usuário não pode esperar a contabilidade para chegar ao site do anunciante. O id único do clique, gerado na entrada, é o que permite deduplicar depois.',
        pros: [
          'Redirecionamento rápido mesmo no pico.',
          'O id único torna toda a cadeia idempotente.',
        ],
        cons: [
          'Se a publicação no stream falhar, o clique se perde ou o redirecionamento atrasa; é preciso um buffer local com retry.',
          'Um id repetido por engano descartaria um clique legítimo na deduplicação; a geração do id precisa ser à prova de colisão.',
        ],
        alternatives: [
          { option: 'Registrar no navegador e enviar em lote (beacon)', verdict: 'Tira a API do caminho do redirecionamento, mas perde cliques quando a página fecha rápido.' },
        ],
      },
      {
        topic: 'Stream de cliques',
        components: ['clicks'],
        choice: 'Stream durável particionado por anúncio, absorvendo o pico de 4×.',
        why: 'O stream é o log de verdade dos cliques: absorve picos, permite reprocessar a cobrança e alimenta tanto o painel quanto o fechamento diário.',
        pros: [
          'Absorve o pico sem perder eventos.',
          'O reprocessamento corrige bugs de agregação depois.',
        ],
        cons: [
          'Anúncios virais concentram uma partição: a chave precisa de um sufixo (sal) para se espalhar, somando depois.',
          'Reter dias de eventos a 1 milhão/s exige muito disco no cluster do stream.',
        ],
        alternatives: [
          { option: 'Fila sem retenção', verdict: 'Perde a capacidade de reprocessar, que é essencial quando a contagem vira cobrança.' },
        ],
      },
      {
        topic: 'Agregação por minuto com deduplicação',
        components: ['agg'],
        choice: 'Processamento de stream com estado: janelas de 1 minuto por campanha, deduplicação pelo id do clique e checkpoint junto da gravação.',
        why: '"Nenhum clique cobrado duas vezes" exige deduplicação e garantia de exatamente uma vez ponta a ponta. O painel aceita 1 minuto de atraso, então janelas de 1 minuto são o tamanho natural.',
        pros: [
          'O painel fica com até ~1 minuto de atraso.',
          'Exatamente uma vez com checkpoint e escrita idempotente.',
        ],
        cons: [
          'Cliques atrasados chegam depois de a janela fechar; é preciso tolerância (watermark) ou correção posterior.',
          'O filtro de fraude em tempo real é aproximado; o fechamento diário refaz com regras mais completas.',
        ],
        alternatives: [
          { option: 'Arquitetura Lambda: tempo real para o painel e lote diário para a cobrança', verdict: 'O lote sobre os eventos brutos dá o número final, conferido e auditável, e o stream dá o número rápido. É o comum quando dinheiro está envolvido.' },
        ],
      },
      {
        topic: 'Armazenamento das contagens',
        components: ['counts'],
        choice: 'NoSQL particionado por campanha e minuto, com escrita idempotente (a mesma janela grava o mesmo valor).',
        why: 'São muitas escritas pequenas, consultadas por campanha e período. Gravar o valor da janela (e não um incremento) torna o retry seguro.',
        pros: [
          'Escrita barata e consulta por campanha e período.',
          'Repetir a gravação não duplica a contagem.',
        ],
        cons: [
          'Relatórios ad hoc (por país, por dispositivo) pedem um banco colunar além deste.',
          'Um minuto reprocessado precisa sobrescrever o valor anterior, não somar a ele.',
        ],
        alternatives: [
          { option: 'Banco colunar (ClickHouse, Druid, Pinot)', verdict: 'Melhor para painéis com filtros livres; muitos sistemas de anúncios usam Druid ou Pinot exatamente para isso.' },
        ],
      },
    ],
    outOfScope: [
      'Os eventos brutos guardados em object storage, o lote diário de cobrança e a detecção de fraude completa não estão desenhados.',
    ],
  },

  'desafio-fila-distribuida-eventos': {
    estimates: [
      '25 mil eventos/s no normal (500/s na escala do simulador) e 100 mil/s nos 10 s de pico (2.000/s). Cada evento vai a três sistemas: 75 mil entregas/s no normal e 300 mil/s no pico.',
      'Num grupo de consumidores, cada partição é lida por um consumidor só, que processa ~150 eventos/s (supondo ~7 ms por evento, com a escrita no destino). A vazão de um grupo é partições × 150/s. Para o pico sem atraso nenhum seriam 14 partições; com 12, cada grupo drena 1.800/s: o pico acumula ~2 mil eventos em 10 s, que somem ~2 s depois. Com 6 partições (900/s), o atraso no pico passa de 30 s.',
      'Retenção de 7 dias: 25 mil eventos/s × ~1 KB × 86.400 s ≈ 2,2 TB por dia, ~15 TB em 7 dias e ~45 TB no cluster com 3 réplicas. Cabe em poucos brokers com disco grande; é o que permite reprocessar depois de um bug.',
      'O estoque recebe uma escrita por evento: até 1.800/s na escala enquanto o atraso é drenado. Com 32 conexões o banco aguenta ~2.133/s. Com 16 (~1.066/s), satura justamente quando o grupo tenta alcançar o tópico.',
    ],
    decisions: [
      {
        topic: 'Tópico particionado (o log)',
        components: ['orders'],
        choice: 'Um tópico de pedidos com 12 partições, com o id do pedido como chave.',
        why: 'O checkout precisa de uma confirmação rápida e não pode esperar três sistemas: o produtor grava no log e recebe a confirmação. O log guarda os eventos por 7 dias, e cada grupo de consumidores lê todos eles no próprio ritmo. As partições são a unidade de paralelismo: 12 partições deixam cada grupo drenar 1.800 eventos/s, perto do pico de 2.000/s, e o atraso do pico some em ~2 s. A chave pelo id do pedido mantém os eventos de um mesmo pedido em ordem.',
        pros: [
          'O checkout espera só a gravação no log, não os consumidores.',
          'Cada sistema lê todos os eventos, no próprio ritmo, sem afetar os outros.',
          'A retenção permite reprocessar: corrige o bug do consumidor e relê desde ontem.',
        ],
        cons: [
          'O número de partições limita o paralelismo de cada grupo: mais consumidores que partições ficam parados.',
          'Aumentar partições depois muda o destino das chaves e quebra a ordem por pedido durante a troca.',
          'A ordem só existe dentro da partição, não no tópico inteiro.',
        ],
        alternatives: [
          { option: 'Uma fila por sistema (SNS + SQS, RabbitMQ com exchange fanout)', verdict: 'Também entrega cada evento a três sistemas, e cada fila escala sozinha. Mas a mensagem some da fila depois de consumida: não dá para reprocessar a semana nem acrescentar um quarto sistema lendo o passado. Vence em volume baixo, quando a fila gerenciada custa menos que um cluster.' },
          { option: 'Menos partições (6)', verdict: 'Cada grupo drena só 900/s: o pico de 2.000/s deixa mais de 30 s de atraso, e a entrega passa dos 5 s pedidos.' },
        ],
      },
      {
        topic: 'Um grupo de consumidores por sistema',
        components: ['stock', 'indexer', 'archiver'],
        choice: 'Estoque, indexador e gravador do data lake são grupos separados, cada um com o próprio offset; o gravador junta ~100 eventos por arquivo.',
        why: 'Cada sistema precisa de todos os eventos e tem o próprio ritmo e as próprias falhas. Em grupos separados, um indexador lento acumula atraso só para ele, e o estoque continua em dia. O data lake não precisa de um arquivo por evento: gravar em lote reduz as escritas no armazenamento de objetos em 100×.',
        pros: [
          'Um consumidor com problema não atrasa os outros.',
          'Cada grupo escala até o número de partições, de forma independente.',
          'O lote no data lake corta o custo por requisição do armazenamento.',
        ],
        cons: [
          'Três serviços para operar, cada um com o próprio atraso para monitorar.',
          'Cada consumidor precisa ser idempotente: depois de uma falha, o grupo relê do último offset confirmado e reprocessa alguns eventos.',
        ],
        alternatives: [
          { option: 'Um serviço só que faz as três coisas', verdict: 'Menos peças, mas a falha de um destino trava os outros dois, e o ritmo do mais lento vira o de todos.' },
        ],
      },
      {
        topic: 'Destinos dimensionados para a vazão de entrega',
        components: ['stockdb', 'search', 'lake'],
        choice: 'Banco do estoque com 32 conexões, índice de busca com 6 nós e o data lake em armazenamento de objetos.',
        why: 'Depois do pico, cada grupo drena o atraso a 1.800 eventos/s, quase 4× o normal. O destino precisa aguentar essa vazão, não só a média, ou o consumidor satura justamente quando tenta alcançar o tópico. O estoque escreve um registro por evento; a busca indexa a disponibilidade; o data lake recebe arquivos em lote.',
        pros: [
          'O atraso do pico some em segundos.',
          'Cada destino tem folga para o grupo se recuperar depois de uma parada.',
        ],
        cons: [
          'Capacidade dimensionada para a recuperação, não para a média: ociosa a maior parte do tempo.',
          'Se o atraso crescer muito (um consumidor parado por horas), a recuperação ainda leva tempo.',
        ],
        alternatives: [
          { option: 'Limitar a vazão do consumidor', verdict: 'Ler do tópico mais devagar protege o destino, e o log segura o atraso. Vale quando o destino não pode crescer; aqui a meta de 5 s pede que o atraso suma rápido.' },
        ],
      },
      {
        topic: 'Entrada: balanceador e API de publicação',
        components: ['lb', 'api'],
        choice: 'API sem estado (3 instâncias) que valida o evento e grava no tópico, atrás de um balanceador.',
        why: 'A API centraliza a validação do formato do evento e a confirmação ao checkout, que só volta depois que as réplicas do tópico gravaram. Com 3 instâncias de 16 conexões e 5 ms por evento, ela aguenta ~9.600 eventos/s na escala, quase 5× o pico.',
        pros: [
          'Um só lugar valida o esquema do evento.',
          'Escala horizontalmente e esconde do checkout os detalhes do cluster.',
        ],
        cons: [
          'Um salto a mais entre o checkout e o log.',
          'Precisa repetir a gravação no tópico com idempotência, para não duplicar evento num timeout.',
        ],
        alternatives: [
          { option: 'O checkout grava direto no tópico (biblioteca cliente)', verdict: 'Tira um salto e uma peça para operar. Vale quando poucos serviços produzem e o time controla todos; com muitos produtores, a API protege o esquema.' },
        ],
      },
    ],
    outOfScope: [
      'Replicação entre brokers, réplicas sincronizadas e eleição de líder da partição: o simulador trata o tópico como uma peça só.',
      'No Kafka, um consumidor lento acumula atraso e não perde eventos, que ficam no log até a retenção. No simulador, o tópico entrega na mesma vazão a todos os grupos, e o que um consumidor saturado não processa conta como entrega perdida.',
      'A retenção de 7 dias e o reprocessamento: o simulador modela o atraso do pico, não a semana guardada.',
      'Entrega exatamente uma vez (transações do Kafka, consumidores idempotentes).',
    ],
  },

  'desafio-busca-proximidade': {
    estimates: [
      '100 mil buscas/s no pico do jantar (3.400/s na escala do simulador). A carga varia ao longo do dia, de ~30% a 170% da média de ~60 mil/s.',
      '200 milhões de lugares × ~40 bytes no índice (id, latitude e longitude, geohash, categoria e nota) ≈ 8 GB; com a estrutura do índice, algumas dezenas de GB. Cabe na memória de um nó: não há motivo de tamanho para dividir o índice.',
      'Cada consulta a um shard ocupa um worker por ~15 ms. Com o índice inteiro num shard, uma busca custa 15 ms de trabalho: um nó de 8 workers atende ~533 buscas/s, e 8 nós ~4.266/s, 25% acima do pico. Com 3 shards, toda busca vai aos 3 e custa 45 ms de trabalho: seriam ~20 nós para a mesma vazão, e a resposta espera o shard mais lento.',
      'Detalhes: os ~20 resultados de uma busca são lidos numa chamada só ao cache. Com 90% de acerto, o banco recebe ~340 leituras/s no pico, mais as atualizações dos donos (~1% dos acessos).',
    ],
    decisions: [
      {
        topic: 'Índice geográfico replicado, sem shards',
        components: ['geo'],
        choice: 'Um índice de busca com um shard só e 8 réplicas completas; os lugares são indexados por geohash.',
        why: 'O geohash transforma "perto de mim" numa busca por prefixo: lugares próximos compartilham o começo do código, e o raio vira a célula do usuário mais as 8 vizinhas. Como o índice cabe na memória de um nó, cada nó guarda tudo e cada busca vai a um nó só. Dividir em shards não economiza memória que falte e multiplica o trabalho de cada busca pelo número de shards, porque a consulta precisa ir a todos e esperar o mais lento.',
        pros: [
          'Cada busca custa o trabalho de um shard: a vazão cresce linear com as réplicas.',
          'Sem espera pelo shard mais lento: p95 menor que o de um índice dividido.',
          'Um nó que cai leva 1/8 da capacidade, não um pedaço do mapa.',
        ],
        cons: [
          'Cada réplica guarda o índice inteiro: se os dados passarem da memória de um nó, é preciso dividir.',
          'Toda atualização é aplicada em todas as réplicas.',
        ],
        alternatives: [
          { option: 'Shards espalhados (scatter-gather)', verdict: 'Passa com réplicas suficientes (3 shards × 20 nós), mas cada busca vai aos 3 shards: ~2,5× os nós e um p95 maior, por esperar o mais lento. Vence quando o índice não cabe num nó.' },
          { option: 'Shards por região (prefixo do geohash)', verdict: 'Cada busca vai ao shard da região. Mas as buscas se concentram nas capitais: o shard de São Paulo fica quente enquanto o do interior sobra. Vence quando os dados não cabem num nó e o tráfego por região é conhecido.' },
          { option: 'Geohash numa coluna do PostgreSQL (PostGIS) com réplicas de leitura', verdict: 'A resposta clássica, e funciona nessa escala. O desafio pede o índice de busca porque o filtro combina distância, categoria e nota, e a busca por texto ("pizza") vem logo depois.' },
        ],
      },
      {
        topic: 'Cache dos detalhes',
        components: ['details'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Cache na frente do banco de estabelecimentos, com ~90% de acerto.',
        why: 'Toda busca mostra nome, nota, endereço e horário de cada resultado. Sem cache, as 3.400 buscas/s do pico vão ao banco, que satura. Os mesmos lugares aparecem em muitas buscas (os da região, os mais bem avaliados), e a mudança pode levar minutos para aparecer: o caso ideal para um cache.',
        pros: [
          'Tira ~90% das leituras do banco.',
          'Os detalhes saem da memória, em ~2 ms.',
        ],
        cons: [
          'A atualização de um dono pode levar até a expiração da chave para aparecer.',
          'Um cache frio, depois de um reinício, manda o pico inteiro ao banco.',
        ],
        alternatives: [
          { option: 'Guardar os detalhes dentro do índice', verdict: 'A busca já devolve tudo, sem segunda chamada. Mas o índice cresce, e cada mudança de horário ou foto reindexa o documento em todas as réplicas.' },
        ],
      },
      {
        topic: 'Banco de estabelecimentos',
        components: ['places'],
        choice: 'Banco relacional com primário e 2 réplicas de leitura, fonte da verdade do cadastro.',
        why: 'Os donos atualizam pouco e o cadastro precisa de consistência (um lugar, um dono, um endereço): um banco relacional resolve. As réplicas atendem as falhas do cache, e o índice geográfico é reconstruído a partir dele, com alguns minutos de atraso, que o requisito aceita.',
        pros: [
          'Transações e restrições para o cadastro.',
          'As réplicas absorvem as falhas do cache sem tocar no primário.',
        ],
        cons: [
          'Duas cópias dos dados (banco e índice) para manter em sincronia.',
          'As réplicas atrasam um pouco em relação ao primário.',
        ],
        alternatives: [
          { option: 'NoSQL chave-valor para os detalhes', verdict: 'Leitura por id escala muito bem, mas o cadastro perde transações e consultas por dono. Vence se os detalhes crescerem muito além do cadastro (avaliações, fotos).' },
        ],
      },
      {
        topic: 'Entrada: balanceador e API de busca',
        components: ['lb', 'api'],
        choice: 'API sem estado (2 instâncias) que consulta o índice e depois o cache de detalhes, atrás de um balanceador.',
        why: 'A API calcula a célula do geohash e as vizinhas, consulta o índice, ordena por distância e nota e busca os detalhes dos resultados. Com 2 instâncias de 16 conexões e 5 ms por requisição, ela aguenta ~6.400 buscas/s na escala, quase 2× o pico.',
        pros: [
          'Sem estado: escala horizontalmente.',
          'Um lugar só para regras de ordenação e filtros.',
        ],
        cons: [
          'Duas chamadas em sequência por busca (índice e detalhes) somam as latências.',
          'Cada instância nova precisa conhecer as réplicas do índice.',
        ],
        alternatives: [
          { option: 'Cache de buscas por célula', verdict: 'Guardar o resultado por célula de geohash e categoria pouparia o índice nas regiões mais buscadas. Com ordenação por distância exata, o acerto cai, porque cada usuário está num ponto diferente da célula.' },
        ],
      },
    ],
    outOfScope: [
      'O simulador não modela o tamanho dos dados: um índice de um shard nunca fica sem memória lá. A conta das estimativas é que mostra que ele cabe.',
      'O pipeline que reindexa as mudanças do banco no índice (CDC, com minutos de atraso) não está desenhado.',
      'Ranking por relevância, mapa e busca por texto.',
    ],
  },
};
