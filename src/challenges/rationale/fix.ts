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
};
