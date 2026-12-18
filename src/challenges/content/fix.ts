// Desafios "Conserte": cada um começa com um desenho que reprova (o `starter`
// da simulação, em ../simulations/fix.ts). O enunciado conta o incidente; o
// usuário descobre a causa na simulação e conserta o desenho.
import type { ChallengeContent } from '../types';

export const FIX_CHALLENGES: ChallengeContent[] = [
  {
    id: 'conserte-tempestade-retries',
    title: 'Conserte a Carteira Digital que Não Volta Depois do Failover',
    subtitle: 'O banco fica 4 segundos fora do ar e a carteira não se recupera sozinha.',
    description:
      'Uma carteira digital processa transferências entre contas. O banco usa isolamento serializável, e 3% das transações abortam por conflito e precisam ser repetidas. Depois de um incidente com esses abortos, o time pôs novas tentativas em todas as camadas: o gateway repete 3 vezes e a API também.\n\n'
      + 'Na madrugada passada, o banco principal fez failover e ficou 4 segundos fora do ar. O banco voltou, mas a carteira não: as transferências continuaram falhando até alguém reiniciar tudo, 40 minutos depois.\n\n'
      + 'O desenho abaixo é o que está em produção. Rode a simulação, descubra por que o sistema não volta sozinho e conserte.',
    difficulty: 'Médio',
    category: 'Confiabilidade',
    order: 600,
    requirements:
      '# Requisitos Funcionais\nTransferir saldo entre contas da carteira.\nConsultar o saldo e o extrato.\nUma transação abortada por conflito deve ser repetida, sem cobrar o usuário duas vezes.\n\n'
      + '# Escala do Sistema\n20 Mil (20K) transferências por segundo no pico.\n3% das transações abortam por conflito de serialização.\nO banco principal faz failover em até 4 segundos.\nResposta em menos de 100 ms (p95), e o sistema de volta logo depois do failover.',
    track: 'fix',
    level: null,
  },
  {
    id: 'conserte-shard-quente',
    title: 'Conserte o Catálogo que Derrete na Black Friday',
    subtitle: 'O uso médio dos bancos está em 56%, mas as páginas de produto não abrem.',
    description:
      'Uma loja online guarda o catálogo em quatro bancos, fragmentado pelo id do produto: cada produto mora em um shard, escolhido pelo hash do id. No dia a dia, o tráfego se espalha por igual e cada shard fica com um quarto das leituras.\n\n'
      + 'Na Black Friday, um celular entrou em promoção relâmpago e foi parar na página inicial de todo mundo. O painel mostra os bancos com 56% de uso em média, mas as páginas de produto dão erro e demoram segundos para abrir, inclusive as de outros produtos.\n\n'
      + 'O desenho abaixo é o que está em produção. Rode a simulação, descubra o que derrete e conserte.',
    difficulty: 'Médio',
    category: 'E-commerce',
    order: 610,
    requirements:
      '# Requisitos Funcionais\nExibir a página de um produto: nome, preço, fotos e estoque.\nO preço e o estoque mudam algumas vezes por hora; a página pode mostrar um valor de até 1 minuto atrás.\n\n'
      + '# Escala do Sistema\n60 Mil (60K) visualizações de produto por segundo no pico.\n1 em cada 20 acessos é uma escrita (preço, estoque).\nO shard do produto em promoção recebe 70% das visualizações.\nPágina aberta em menos de 80 ms (p95).',
    track: 'fix',
    level: null,
  },
  {
    id: 'conserte-autoscaling-pico',
    title: 'Conserte o App de Delivery que Cai Quando o Push Sai',
    subtitle: 'O autoscaling está ligado, mas os primeiros segundos de cada promoção dão erro.',
    description:
      'Um app de delivery manda, todo dia às 19h, um push de "frete grátis por 10 minutos" para 10 milhões de pessoas. Em segundos, quem recebeu abre o app, e a API da tela inicial recebe 4× o tráfego normal.\n\n'
      + 'A API roda num grupo com autoscaling: mira 70% de uso, começa com 2 instâncias e pode chegar a 20. Mesmo assim, toda noite os primeiros segundos depois do push dão erro, e quando as instâncias novas chegam o pico já passou.\n\n'
      + 'O desenho abaixo é o que está em produção. Rode a simulação, descubra por que o autoscaling não segura o pico e conserte.',
    difficulty: 'Fácil',
    category: 'Delivery',
    order: 620,
    requirements:
      '# Requisitos Funcionais\nAbrir a tela inicial do app com as ofertas do momento.\nO push da promoção sai todo dia no mesmo horário, marcado com antecedência.\n\n'
      + '# Escala do Sistema\n10 Mil (10K) requisições por segundo no normal.\n40 Mil (40K) requisições por segundo nos 10 segundos depois do push.\nO autoscaling avalia o uso a cada 15 segundos.\nTela inicial em menos de 200 ms (p95), inclusive no pico.',
    track: 'fix',
    level: null,
  },
];
