// Why each "Conserte" reference repairs its starter the way it does. The
// estimates explain why the starter fails; the decisions, what changed and
// why. Terms are in DOCS.md.

import type { ReferenceRationale } from '../types';

export const FIX_RATIONALES: Record<string, ReferenceRationale> = {
  'conserte-tempestade-retries': {
    estimates: [
      '20 mil transferências/s no pico (400/s na escala do simulador). Com 3% de abortos por conflito, sem nenhuma nova tentativa ~600 transferências/s reais falhariam: o requisito pede repetir.',
      'Novas tentativas se multiplicam por camada: com 3 no gateway e 3 na API, uma transferência pode virar até 4 × 4 = 16 tentativas no banco. Com o banco fora, todas falham, e cada transferência chega ao banco 16 vezes.',
      'O banco do desenho inicial (8 conexões × 15 ms por transação) aguenta ~533 transações/s na escala, 1,3× a carga. Logo depois do failover a falha ainda é quase total, então a carga pedida é 16 × 400 = 6.400/s: o banco satura, as transações dão timeout, a falha continua alta e mantém o retry ligado. Isso é uma falha metaestável: o gatilho acabou e o sistema continua preso.',
      'Com uma tentativa extra numa camada só, o pior caso é 2 × 400 = 800/s. Com 16 conexões o banco aguenta ~1.066/s: a falha cai assim que ele volta.',
      'O failover dura 4 s dos 110 s medidos: mesmo um sistema perfeito perde ~3,6% das transferências nesse intervalo. A meta de 95% de sucesso deixa espaço para isso, e não para uma queda que não acaba.',
    ],
    decisions: [
      {
        topic: 'Onde repetir',
        components: ['api'],
        withoutItFails: ['successRate'],
        choice: 'Só a API repete, uma vez, com espera crescente e jitter, e só nos abortos por conflito.',
        why: 'Os 3% de abortos pedem uma nova tentativa: sem ela a taxa de sucesso cai para ~93,5%. A camada certa é a mais perto do banco que aborta, porque ela sabe que o erro é transitório (conflito de serialização) e repete só a transação. Uma tentativa já leva a falha residual a 0,09%.',
        pros: [
          'Cobre os abortos com uma tentativa só: 3% viram 0,09%.',
          'Uma camada só repetindo deixa o pior caso em 2× a carga, que o banco consegue absorver.',
          'Quem repete conhece o erro e não repete o que não adianta repetir (saldo insuficiente, por exemplo).',
        ],
        cons: [
          'Repetir uma transferência exige chave de idempotência: sem ela, um timeout depois do commit cobra duas vezes.',
          'Durante o failover, as transferências ainda falham: o retry não esconde uma queda, só um erro transitório.',
        ],
        alternatives: [
          { option: 'Retry em todas as camadas (o desenho inicial)', verdict: 'Cada camada multiplica as tentativas da de baixo. Basta uma queda curta para a carga pedida passar da capacidade, e aí o próprio retry mantém o banco saturado.' },
          { option: 'Orçamento de retry (retry budget)', verdict: 'Limita as novas tentativas a uma fração das chamadas (por exemplo, 10%). Protege mesmo com várias camadas repetindo; o simulador não modela esse limite, mas é a defesa usada em malhas de serviço como o Envoy.' },
        ],
      },
      {
        topic: 'Gateway sem retry',
        components: ['gw'],
        choice: 'O gateway deixa a falha passar para o app, sem repetir.',
        why: 'Um retry no gateway repete a chamada inteira para a API, que já repete a transação. Com 3 tentativas no gateway e 3 na API, a carga no banco chega a 16× quando ele falha. O gateway continua fazendo o que é dele: autenticação, limite de taxa e roteamento.',
        pros: [
          'Tira o fator que multiplicava as tentativas da API.',
          'A falha chega rápido ao app, que pode mostrar "tente de novo" em vez de esperar 3 timeouts.',
        ],
        cons: [
          'Um erro de rede entre o gateway e a API não é repetido automaticamente.',
          'O app precisa tratar a falha (e repetir com a mesma chave de idempotência, se quiser).',
        ],
        alternatives: [
          { option: 'Retry só no gateway, nenhum na API', verdict: 'Também passa no simulador, porque o pior caso continua 2×. Mas o gateway não sabe se o erro foi um conflito ou um saldo insuficiente, e repete a requisição inteira, não só a transação.' },
          { option: 'Circuit breaker entre a API e o banco', verdict: 'Corta as chamadas enquanto a falha está alta e dá ao banco tempo de voltar. Ajuda numa falha longa; aqui o problema é a multiplicação, e o breaker não tira o fator 16.' },
        ],
      },
      {
        topic: 'Folga no banco para a nova tentativa',
        components: ['db'],
        choice: 'Banco com 16 conexões: ~1.066 transações/s na escala, 2,7× a carga.',
        why: 'Repetir uma vez dobra a carga no pior caso, logo depois do failover, quando quase tudo falhou. Se 2× a carga passar da capacidade, a tempestade começa mesmo com uma camada só: o desenho inicial com uma tentativa e 8 conexões continua preso. Quem repete precisa reservar capacidade para a repetição.',
        pros: [
          'O pior caso (800/s) fica abaixo da capacidade: a falha some assim que o banco volta.',
          'Sobra espaço para picos de abortos maiores que os 3% normais.',
        ],
        cons: [
          'Paga por capacidade ociosa a maior parte do tempo.',
          'Mais conexões disputam os mesmos dados: em isolamento serializável, mais concorrência pode aumentar os conflitos.',
        ],
        alternatives: [
          { option: 'Mais réplicas do banco para leitura', verdict: 'Ajuda o extrato e o saldo, mas as transferências são escritas e vão todas ao primário. Não resolve a tempestade.' },
          { option: 'Fila de transferências', verdict: 'Aceitaria a transferência e processaria depois, absorvendo o failover sem falha nenhuma. Muda o produto: o usuário deixa de ver a confirmação na hora.' },
        ],
      },
    ],
    outOfScope: [
      'Chave de idempotência: repetir uma transferência só é seguro se o banco reconhecer a repetição. O simulador conta tentativas, não cobranças duplicadas.',
      'O simulador conta quantas tentativas cada requisição faz, não quando acontecem: espera crescente e jitter não mudam o resultado aqui. Na vida real eles espalham as tentativas no tempo e evitam picos sincronizados, mas não reduzem o total.',
      'Replicação e eleição do novo primário durante o failover: o simulador modela só os 4 s fora do ar.',
    ],
  },

  'conserte-shard-quente': {
    estimates: [
      '60 mil visualizações/s no pico (1.200/s na escala do simulador). Cada shard (8 conexões × 15 ms por consulta) aguenta ~533 consultas/s, e os quatro somam ~2.133/s: na média, 56% de uso. É o número que o painel mostra.',
      'Mas o shard do produto em promoção recebe 70% das leituras: 840/s, 1,6× o que ele aguenta. Ele satura, as consultas fazem fila e dão timeout, e todo produto que mora no mesmo shard cai junto. Os outros três ficam com 120/s cada, 22% de uso.',
      'Somar capacidade igual nos quatro shards não ataca a causa: para o shard quente aguentar 840/s com folga, cada shard precisaria de ~2× as conexões, e três quartos dessa capacidade ficariam ociosos.',
      'Com um cache que acerta 80% (o produto da promoção é uma chave só, lida milhares de vezes por segundo), o roteador recebe 240/s e o shard quente 168/s: 32% de uso.',
      '1 em cada 20 acessos é escrita: ~3 mil/s reais (60/s na escala). As escritas vão ao shard; a página aceita até 1 minuto de atraso, então o cache pode expirar a chave em segundos ou ser invalidado na escrita.',
    ],
    decisions: [
      {
        topic: 'Cache dos produtos mais vistos',
        components: ['cache'],
        withoutItFails: ['p95', 'successRate'],
        choice: 'Cache na frente do roteador, com ~80% de acerto: os produtos mais vistos, e o da promoção acima de todos, saem da memória.',
        why: 'A carga desigual vem de uma chave só, e uma chave lida milhares de vezes por segundo é o melhor caso possível para um cache. O requisito aceita até 1 minuto de atraso no preço e no estoque, então servir da memória não quebra o produto. E o cache acompanha a popularidade: a próxima promoção, em qualquer shard, também vai para ele.',
        pros: [
          'Tira o shard quente da saturação: de 840/s para 168/s.',
          'Funciona para qualquer produto que viralizar, sem saber de antemão qual.',
          'Reduz a latência de todas as páginas, não só a do produto quente.',
        ],
        cons: [
          'O preço e o estoque podem aparecer com alguns segundos de atraso; a compra precisa conferir no banco.',
          'Um cache frio (depois de um reinício) manda tudo de uma vez para os shards, e o quente satura de novo.',
          'É mais caro que dar capacidade só ao shard quente.',
        ],
        alternatives: [
          { option: 'Mais capacidade só no shard quente', verdict: 'Passa no simulador e custa menos hoje. Mas o produto quente muda: na próxima promoção ele mora em outro shard, e a capacidade extra fica no lugar errado. Vence quando o desequilíbrio é estável, como um cliente grande num sistema multi-inquilino.' },
          { option: 'Dividir a chave quente (salting)', verdict: 'Grava o produto em N cópias com sufixo (id#1 … id#N), espalhadas pelos shards, e cada leitura escolhe uma ao acaso. Espalha a leitura, mas cada escrita atualiza N cópias, e é preciso saber quais chaves estão quentes.' },
        ],
      },
      {
        topic: 'Fragmentação pelo hash do id do produto',
        components: ['router', 'shard1', 'shard2', 'shard3', 'shard4'],
        choice: 'Mantém os quatro shards e o roteador por hash do id, como no desenho inicial.',
        why: 'O hash espalha bem os produtos e o tráfego do dia a dia, e o catálogo inteiro não precisa caber num banco só. O problema não é a fragmentação, é uma chave muito mais popular que as outras: nenhuma função de hash espalha uma chave só. Refazer a fragmentação não resolve; tirar a chave quente do caminho do banco resolve.',
        pros: [
          'Distribui por igual o tráfego normal e os dados.',
          'Cada shard continua pequeno o bastante para backup e manutenção.',
        ],
        cons: [
          'Uma chave quente sempre cai num shard só.',
          'O painel com a média de uso esconde o shard que satura: é preciso olhar o pior shard, não a média.',
        ],
        alternatives: [
          { option: 'Fragmentar por faixa (range) de id', verdict: 'Pior aqui: produtos lançados juntos têm ids próximos e caem no mesmo shard, concentrando ainda mais a promoção.' },
          { option: 'Réplicas de leitura em cada shard', verdict: 'Multiplica a capacidade de leitura e resolve, mas paga réplicas nos três shards frios para salvar um. Réplicas só no shard quente custam menos e têm o mesmo problema de dar capacidade a um shard só: a próxima promoção cai em outro.' },
        ],
      },
      {
        topic: 'Entrada: balanceador e API do catálogo',
        components: ['lb', 'api'],
        choice: 'Balanceador e API sem estado (3 instâncias), como no desenho inicial.',
        why: 'A API não é o gargalo: com 3 instâncias de 16 conexões e 10 ms por requisição, ela aguenta ~4.800 requisições/s na escala, 4× a carga. O balanceador espalha as requisições e tira de rotação uma instância que cair. O que derrete está atrás dela.',
        pros: [
          'Sem estado: escala horizontalmente se a carga crescer.',
          'Folga para o pico sem mexer na entrada.',
        ],
        cons: [
          'Cada requisição ainda passa pela API, mesmo as que o cache responde.',
          'Mais instâncias aqui não mudam nada: o gargalo está no shard.',
        ],
        alternatives: [
          { option: 'CDN para a página do produto', verdict: 'Responderia a página inteira na borda. Exige separar a parte que muda (preço, estoque) da que não muda e aceitar mais atraso; vale para fotos e descrição.' },
        ],
      },
    ],
    outOfScope: [
      'O cache do simulador não separa leitura de escrita: as escritas (1 em 20) também param nele. Na vida real elas vão ao shard e invalidam a chave.',
      'O roteador manda o tráfego desigual sempre ao primeiro shard. Qual shard fica quente depende do produto; o simulador fixa um.',
      'Reservar o estoque do produto em promoção (a compra) é outro problema: aqui só a página de produto.',
    ],
  },

  'conserte-autoscaling-pico': {
    estimates: [
      '10 mil requisições/s no normal (200/s na escala do simulador). Cada instância da API (4 workers × 30 ms) atende ~133/s: com 2 instâncias, ~266/s, 75% de uso. O autoscaling, mirando 70%, acha que está tudo certo.',
      'Depois do push, 4× a carga: 800/s por 10 s. Seriam precisas 6 instâncias a 100% de uso, ou 7 com folga (~933/s, 86%). Com 2, dois terços das requisições do pico não têm quem as atenda.',
      'O autoscaling mede o uso a cada 15 s. O pico começa em 20 s; a medição anterior foi em 15 s, com o uso normal, e a próxima é em 30 s, quando o pico já passou. Nenhuma instância nova chega a tempo, e no mundo real uma instância ainda leva de 30 s a alguns minutos para subir.',
      'Manter 7 instâncias o dia inteiro custa ~3,5× a API de 2. O pico tem hora marcada (19h): com escala programada, as 7 ficam no ar só uns 20 minutos por dia.',
    ],
    decisions: [
      {
        topic: 'Capacidade antes do pico que tem hora marcada',
        components: ['api'],
        choice: 'O mínimo do grupo sobe para 7 instâncias, o que aguenta 4× a carga normal. O autoscaling continua ligado para o que não estava previsto.',
        why: 'O autoscaling reage ao uso medido: só adiciona instâncias depois que o pico já começou, e só na próxima medição. Um pico de 10 s que começa logo depois de uma medição acaba antes da próxima. Como o push sai sempre às 19h, a capacidade do pico pode estar lá antes dele. No mundo real é escala programada: o mínimo sobe às 18h55 e volta às 19h15.',
        pros: [
          'O pico encontra a capacidade já de pé: nenhum erro nos primeiros segundos.',
          'O autoscaling continua cobrindo o que ninguém previu, acima das 7.',
          'Com escala programada, o custo extra fica restrito a uns 20 minutos por dia.',
        ],
        cons: [
          'Depende de saber quando o pico vem: não protege de um pico surpresa.',
          'Se o time de marketing mudar o horário do push sem avisar, o pico chega sem a capacidade.',
        ],
        alternatives: [
          { option: 'Mirar um uso menor (target 20%)', verdict: 'Passa: com 20% de alvo, o grupo mantém ~8 instâncias, folga de sobra para o pico. Protege também de picos surpresa, mas paga essa folga 24 horas por dia, de madrugada inclusive, por um pico de 10 s.' },
          { option: 'Instâncias maiores (mais workers por instância)', verdict: 'Também passa: 2 instâncias de 14 workers aguentam o mesmo que 7 de 4. É a mesma folga, vertical em vez de horizontal; perde quando uma instância cai e leva metade da capacidade junto.' },
          { option: 'Espalhar o push em lotes', verdict: 'Mandar para 10 milhões de pessoas em 2 minutos, e não em segundos, achata o pico. É a correção mais barata, mas muda o produto (a promoção não chega para todos ao mesmo tempo) e o simulador fixa o perfil de carga.' },
          { option: 'Fila na frente da API', verdict: 'Nivelaria a carga, mas a tela inicial é síncrona: o usuário quer ver as ofertas agora, não ser atendido daqui a 20 s.' },
        ],
      },
      {
        topic: 'Banco de ofertas',
        components: ['db'],
        choice: 'Banco com 16 conexões, como no desenho inicial: ~1.066 consultas/s na escala.',
        why: 'O banco não é o gargalo: aguenta os 800/s do pico com 75% de uso. Por isso a correção é só na API. Se o banco também saturasse no pico, mais instâncias da API só levariam a fila para ele, e a capacidade programada precisaria incluir o banco ou um cache de ofertas.',
        pros: [
          'Absorve o pico sem mudança.',
          'As ofertas do momento são as mesmas para todos: um cache resolveria um pico maior.',
        ],
        cons: [
          'Com 75% de uso no pico, sobra pouco para um push maior.',
          'Bancos não sobem instâncias em segundos: a folga dele precisa estar lá sempre.',
        ],
        alternatives: [
          { option: 'Cache de ofertas na frente do banco', verdict: 'As ofertas são as mesmas para todos e mudam a cada promoção: um cache com acerto alto tiraria quase toda a leitura do banco. Vale quando o push crescer.' },
        ],
      },
      {
        topic: 'Balanceador',
        components: ['lb'],
        choice: 'Balanceador na frente do grupo, como no desenho inicial.',
        why: 'Espalha as requisições entre as instâncias que o grupo tiver naquele momento e passa a usar as novas assim que elas sobem. Sem ele, mais instâncias não receberiam tráfego. O balanceador gerenciado escala sozinho e não é o gargalo no pico.',
        pros: [
          'Distribui a carga entre as instâncias que entram e saem.',
          'Tira de rotação uma instância que falhar.',
        ],
        cons: [
          'Um componente a mais no caminho de cada requisição.',
          'Balanceadores gerenciados também têm aquecimento: um pico muito brusco pode exigir pré-aquecimento com o provedor.',
        ],
        alternatives: [
          { option: 'DNS com vários IPs', verdict: 'Sem balanceador, os clientes guardam o DNS em cache e não enxergam as instâncias novas a tempo. Não serve para escalar em segundos.' },
        ],
      },
    ],
    outOfScope: [
      'O tempo para uma instância nova subir (imagem, aquecimento, verificação de saúde): o simulador só modela o intervalo de medição do autoscaling.',
      'O simulador não tem relógio de parede: a escala programada aparece como um mínimo fixo de instâncias.',
      'O envio do push em si (10 milhões de notificações) é outro sistema.',
    ],
  },
};
