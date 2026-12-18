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
];
