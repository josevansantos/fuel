// Gerado a partir de 0031_add_interview_challenges.sql do dinamos. O enunciado é conteúdo: edite aqui.
// A simulação de cada desafio (carga, metas, solução de referência) fica em
// ../simulations/.
import type { ChallengeContent } from '../types';

export const INTERVIEW_CHALLENGES: ChallengeContent[] = [
  {
    "id": "entrevista-rate-limiter-distribuido",
    "title": "Rate limiter distribuído para uma API pública",
    "subtitle": "Pleno → Sênior · Limite de requisições por cliente, consistente entre dezenas de instâncias do gateway",
    "description": "Sua empresa expõe uma API pública usada por milhares de integradores. Um cliente com bug em loop derrubou o banco na semana passada, e o time de plataforma quer um rate limiter que proteja todos os serviços atrás do API gateway.\n\nProjete o rate limiter. Ele roda em 40 instâncias do gateway, em 2 regiões, e precisa aplicar limites por chave de API, por usuário e por rota (ex.: 1.000 req/min por chave, 10 req/s no endpoint de login).\n\nEscala: pico de 500 mil requisições por segundo no total, cerca de 2 milhões de chaves de API ativas. O rate limiter não pode acrescentar mais que 5 ms ao p99 da requisição.\n\nPergunta central: qual algoritmo você usa, onde guarda os contadores, e o que acontece quando o armazenamento dos contadores fica lento ou cai?",
    "difficulty": "Médio",
    "category": "Infraestrutura de APIs",
    "order": 200,
    "requirements": "- Aplicar limites por chave de API, por usuário e por rota, com regras configuráveis\n- Responder HTTP 429 com cabeçalhos Retry-After e X-RateLimit-Remaining\n- Permitir rajadas curtas acima da média, dentro de um teto\n- Alterar regras sem fazer deploy do gateway\n- Expor métricas de quem está sendo limitado e por qual regra",
    "track": "interview",
    "level": "Pleno → Sênior"
  },
  {
    "id": "entrevista-notificacoes-multicanal",
    "title": "Plataforma de notificações multicanal",
    "subtitle": "Pleno → Sênior · Push, e-mail e SMS com preferências do usuário, deduplicação e retentativas",
    "description": "Vários times do produto (pedidos, marketing, segurança, financeiro) enviam notificações cada um do seu jeito. Usuários recebem a mesma mensagem duas vezes, códigos de login chegam atrasados durante campanhas de marketing, e ninguém sabe se uma mensagem foi entregue.\n\nProjete uma plataforma central de notificações que os times chamam por API. Ela entrega por push (iOS/Android), e-mail e SMS usando provedores externos, respeitando as preferências e o horário de silêncio de cada usuário.\n\nEscala: 50 milhões de usuários, 300 milhões de notificações por dia, picos de 20 mil por segundo quando o marketing dispara uma campanha. Notificações transacionais (código de login, pagamento aprovado) precisam chegar em menos de 5 segundos mesmo durante uma campanha.\n\nPergunta central: como você evita que uma campanha atrase um código de login, e como garante que o usuário não recebe a mesma notificação duas vezes?",
    "difficulty": "Médio",
    "category": "Mensageria",
    "order": 210,
    "requirements": "- API para os times enviarem notificações a um usuário ou a um segmento\n- Entregar por push, e-mail e SMS usando provedores externos\n- Respeitar preferências por canal e por tipo de notificação, e o horário de silêncio\n- Usar templates com variáveis e idioma do usuário\n- Não enviar a mesma notificação duas vezes\n- Consultar o status de entrega de cada notificação",
    "track": "interview",
    "level": "Pleno → Sênior"
  },
  {
    "id": "entrevista-autocomplete-busca",
    "title": "Autocomplete da busca de um marketplace",
    "subtitle": "Pleno → Sênior · Sugestões em menos de 100 ms enquanto o usuário digita, ordenadas por popularidade",
    "description": "Um marketplace com 30 milhões de produtos quer sugestões na caixa de busca: a cada letra digitada, mostrar as 10 buscas mais relevantes que começam com o que o usuário escreveu.\n\nEscala: 20 milhões de usuários ativos por dia, cerca de 10 buscas por usuário e 6 requisições de autocomplete por busca. A resposta precisa chegar em menos de 100 ms no p99, incluindo a rede de usuários em celular.\n\nAs sugestões devem refletir tendências: se um produto viraliza, ele deve aparecer nas sugestões em até 1 hora.\n\nPergunta central: qual estrutura de dados responde por prefixo nessa latência, como você a mantém atualizada com a popularidade, e onde ela fica?",
    "difficulty": "Médio",
    "category": "Busca",
    "order": 220,
    "requirements": "- Retornar as 10 sugestões mais relevantes para um prefixo digitado\n- Ordenar por popularidade das buscas, com tendências refletidas em até 1 hora\n- Suportar português com e sem acento (\"cafe\" encontra \"café\")\n- Remover termos ofensivos ou bloqueados das sugestões\n- Personalizar levemente pelo histórico do usuário (opcional)",
    "track": "interview",
    "level": "Pleno → Sênior"
  },
  {
    "id": "entrevista-entrega-webhooks",
    "title": "Serviço de entrega de webhooks para parceiros",
    "subtitle": "Pleno → Sênior · Entregar eventos a milhares de endpoints externos sem que um parceiro lento afete os outros",
    "description": "Uma plataforma de pagamentos avisa os lojistas por webhook quando algo acontece: pagamento aprovado, estorno, chargeback. Hoje o envio é feito de dentro do serviço de pagamentos, e quando o servidor de um lojista grande fica lento, o processamento de pagamentos de todo mundo atrasa.\n\nProjete um serviço dedicado de entrega de webhooks. São 200 mil lojistas, cada um com um ou mais endpoints, e 80 milhões de eventos por dia. Os endpoints dos lojistas são servidores externos: alguns respondem em 50 ms, outros levam 30 segundos, outros ficam fora do ar por horas.\n\nPergunta central: como você garante que todo evento é entregue (ou fica registrado como não entregue), na ordem certa quando ela importa, sem que um lojista problemático prejudique os demais?",
    "difficulty": "Médio",
    "category": "Integrações",
    "order": 230,
    "requirements": "- Lojistas cadastram endpoints e escolhem quais tipos de evento querem receber\n- Entregar cada evento pelo menos uma vez, com retentativas por até 3 dias\n- Assinar cada requisição (HMAC) para o lojista verificar a origem\n- Mostrar ao lojista o histórico de entregas e permitir reenviar um evento\n- Desativar automaticamente endpoints que falham continuamente e avisar o lojista",
    "track": "interview",
    "level": "Pleno → Sênior"
  },
  {
    "id": "entrevista-pagamentos-ledger",
    "title": "Sistema de pagamentos com ledger e idempotência",
    "subtitle": "Sênior · Cobranças sem duplicidade, saldo correto e conciliação com adquirentes",
    "description": "Você entrou no time de pagamentos de um app de delivery. O checkout chama um adquirente externo para cobrar o cartão ou gerar um Pix. Há relatos de clientes cobrados duas vezes quando a rede do celular oscila, e o financeiro passa dias conciliando o que o adquirente diz que recebeu com o que o sistema registrou.\n\nProjete o sistema de pagamentos: a API de cobrança usada pelo checkout, a integração com os adquirentes e um ledger (livro-razão) que registra o dinheiro devido a cada restaurante e entregador.\n\nEscala: 5 milhões de pedidos por dia, pico de 1.500 pagamentos por segundo no jantar de sexta. Nenhuma cobrança pode ser duplicada e nenhum centavo pode sumir do ledger.\n\nPergunta central: como você garante que uma cobrança acontece exatamente uma vez do ponto de vista do cliente, mesmo com retentativas, timeouts do adquirente e quedas do seu próprio serviço no meio da operação?",
    "difficulty": "Difícil",
    "category": "Fintech",
    "order": 300,
    "requirements": "- Cobrar um pedido por cartão ou Pix por meio de adquirentes externos\n- Estornar total ou parcialmente uma cobrança\n- Registrar cada movimentação em um ledger de partidas dobradas\n- Calcular quanto cada restaurante e entregador tem a receber\n- Conciliar diariamente os registros internos com os relatórios dos adquirentes\n- Consultar o status de um pagamento a qualquer momento",
    "track": "interview",
    "level": "Sênior"
  },
  {
    "id": "entrevista-venda-ingressos-pico",
    "title": "Venda de ingressos para shows com pico extremo",
    "subtitle": "Sênior · 2 milhões de pessoas disputando 60 mil lugares sem overbooking e sem derrubar o site",
    "description": "Uma bilheteria online vai abrir as vendas da turnê de um artista internacional: 60 mil lugares numerados em um estádio, e a expectativa é de 2 milhões de pessoas acessando no minuto da abertura. Na última venda grande o site caiu, ingressos foram vendidos em dobro e cambistas com bots compraram boa parte dos lugares.\n\nProjete o sistema de venda: a escolha do lugar no mapa, a reserva temporária enquanto a pessoa paga, e o pagamento.\n\nRequisitos duros: nenhum lugar vendido duas vezes, a reserva expira em 10 minutos se o pagamento não for concluído, e o site deve continuar respondendo (mesmo que com fila) durante o pico.\n\nPergunta central: como você impede o overbooking sob essa concorrência, e como protege o sistema de um pico 30 vezes maior que a capacidade de venda?",
    "difficulty": "Difícil",
    "category": "E-commerce",
    "order": 310,
    "requirements": "- Mostrar o mapa do estádio com a disponibilidade de cada lugar\n- Reservar lugares por 10 minutos enquanto o comprador paga\n- Liberar automaticamente reservas expiradas\n- Limitar a quantidade de ingressos por CPF\n- Colocar os compradores em uma fila virtual justa na abertura\n- Emitir o ingresso após o pagamento confirmado",
    "track": "interview",
    "level": "Sênior"
  },
  {
    "id": "entrevista-despacho-entregas-tempo-real",
    "title": "Despacho de entregadores em tempo real",
    "subtitle": "Sênior · Localização de 300 mil entregadores e atribuição de pedidos em segundos",
    "description": "Um app de delivery precisa atribuir cada pedido pronto ao entregador mais adequado. São 300 mil entregadores online no pico, cada um enviando a localização a cada 4 segundos, e 15 mil pedidos por minuto no horário do almoço em mais de 500 cidades.\n\nProjete o sistema que recebe as localizações, encontra os entregadores próximos de um restaurante, oferece o pedido e lida com recusas. O cliente também acompanha o entregador no mapa em tempo real.\n\nPergunta central: como você indexa posições que mudam o tempo todo para responder \"quem está a menos de 3 km daqui e livre?\" em milissegundos, e como evita que dois pedidos sejam oferecidos ao mesmo entregador ao mesmo tempo?",
    "difficulty": "Difícil",
    "category": "Logística",
    "order": 320,
    "requirements": "- Receber a localização de cada entregador online a cada 4 segundos\n- Encontrar entregadores disponíveis próximos de um restaurante\n- Oferecer o pedido a um entregador por vez, com prazo para aceitar\n- Passar para o próximo entregador em caso de recusa ou sem resposta\n- Mostrar ao cliente a posição do entregador em tempo real\n- Guardar o trajeto de cada entrega para suporte e auditoria",
    "track": "interview",
    "level": "Sênior"
  },
  {
    "id": "entrevista-chat-tempo-real",
    "title": "Chat em tempo real com entrega garantida",
    "subtitle": "Sênior · Mensagens 1:1 e em grupo, recibos de leitura, presença e usuários offline",
    "description": "Projete o backend de um aplicativo de mensagens: conversas 1:1 e grupos de até 1.000 pessoas, com indicação de entregue e lido, status online e histórico sincronizado entre celular e computador.\n\nEscala: 100 milhões de usuários ativos por dia, 40 milhões conectados ao mesmo tempo no pico, 20 bilhões de mensagens por dia. Uma mensagem para alguém online deve chegar em menos de 500 ms; para alguém offline, assim que a pessoa voltar.\n\nPergunta central: como você roteia uma mensagem até a conexão certa entre milhares de servidores, garante que ela não se perde nem chega duplicada ou fora de ordem, e o que muda quando a conversa é um grupo de 1.000 pessoas?",
    "difficulty": "Difícil",
    "category": "Mensageria",
    "order": 330,
    "requirements": "- Enviar mensagens de texto em conversas 1:1 e em grupos de até 1.000 membros\n- Mostrar os estados enviado, entregue e lido\n- Entregar mensagens recebidas enquanto o usuário estava offline\n- Sincronizar o histórico entre vários dispositivos do mesmo usuário\n- Mostrar se um contato está online ou quando foi visto pela última vez\n- Enviar notificação push quando o app está fechado",
    "track": "interview",
    "level": "Sênior"
  },
  {
    "id": "entrevista-agendador-jobs-distribuido",
    "title": "Agendador de jobs distribuído para toda a empresa",
    "subtitle": "Sênior+ / Staff · Milhões de jobs agendados por dia, executados uma vez, com isolamento entre times",
    "description": "Cada time da empresa mantém seus próprios cron jobs em máquinas espalhadas: fechamento financeiro, envio de faturas, expiração de assinaturas, limpeza de dados. Quando uma máquina morre, jobs deixam de rodar sem ninguém perceber; quando duas sobem, faturas são enviadas em dobro.\n\nVocê é a pessoa técnica responsável por propor uma plataforma de agendamento de jobs compartilhada por 60 times. Ela precisa suportar jobs recorrentes (cron), jobs agendados para um momento futuro (ex.: \"expirar esta assinatura em 30 dias\", criados aos milhões pela aplicação) e dependências simples entre jobs.\n\nEscala: 50 milhões de execuções por dia, com picos de 200 mil jobs disparando no mesmo segundo (meia-noite, virada do mês). Jobs duram de milissegundos a horas.\n\nPergunta central: como você garante que cada execução acontece uma vez e na hora certa, isola um time que agenda um milhão de jobs por engano dos demais, e como migra os 60 times para a plataforma?",
    "difficulty": "Difícil",
    "category": "Plataforma",
    "order": 400,
    "requirements": "- Agendar jobs recorrentes (expressão cron) e jobs únicos em um horário futuro\n- Executar cada disparo uma única vez, mesmo com falhas de nós\n- Retentar com política configurável e registrar o resultado de cada execução\n- Cancelar e reagendar jobs pela API\n- Definir dependências simples entre jobs (B roda depois de A)\n- Isolar times com cotas e prioridades\n- Painel com atrasos, falhas e histórico por time",
    "track": "interview",
    "level": "Sênior+ / Staff"
  },
  {
    "id": "entrevista-feature-flags-multi-regiao",
    "title": "Plataforma de feature flags e configuração global",
    "subtitle": "Sênior+ / Staff · Mudanças propagadas em segundos para milhares de serviços, sem virar ponto único de falha",
    "description": "A empresa tem 1.500 microsserviços rodando em 3 regiões e 20 mil instâncias, além de apps móveis com 30 milhões de usuários. Hoje cada time liga e desliga funcionalidades com variáveis de ambiente e deploy, o que leva 40 minutos. No último incidente, desligar uma funcionalidade defeituosa levou mais tempo do que o próprio incidente.\n\nVocê é a pessoa técnica que vai desenhar a plataforma de feature flags e configuração dinâmica: ligar e desligar funcionalidades, liberar gradualmente por porcentagem, por país ou por grupo de usuários, e mudar parâmetros (timeouts, limites) sem deploy.\n\nRequisitos duros: uma mudança chega a todas as instâncias em menos de 10 segundos; avaliar uma flag não pode fazer chamada de rede no caminho da requisição; se a plataforma cair, os serviços continuam funcionando.\n\nPergunta central: como você distribui a configuração para 20 mil instâncias e apps móveis, como evita que a própria plataforma cause um incidente global, e como governa milhares de flags criadas por centenas de engenheiros?",
    "difficulty": "Difícil",
    "category": "Plataforma",
    "order": 410,
    "requirements": "- Criar flags booleanas e de múltiplos valores, e parâmetros de configuração\n- Regras de segmentação: porcentagem, país, versão do app, grupo de usuários\n- Propagar mudanças para todas as instâncias em menos de 10 segundos\n- Avaliar flags localmente, sem chamada de rede por requisição\n- Kill switch para desligar uma funcionalidade imediatamente\n- Histórico de mudanças com autor e aprovação para flags críticas\n- SDKs para backend, web e apps móveis",
    "track": "interview",
    "level": "Sênior+ / Staff"
  },
  {
    "id": "entrevista-migracao-monolito-eventos",
    "title": "Migrar o monólito de pedidos para eventos sem downtime",
    "subtitle": "Sênior+ / Staff · Extrair domínios de um monólito crítico enquanto ele continua vendendo",
    "description": "Um e-commerce fatura R$ 8 bilhões por ano em um monólito de 12 anos com um único banco relacional de 9 TB. Ele concentra catálogo, carrinho, pedidos, estoque, pagamentos e frete. Deploys levam 3 horas, 14 times disputam o mesmo código, e a Black Friday exige congelar mudanças por 6 semanas.\n\nA diretoria aprovou uma iniciativa de 18 meses para sair desse cenário. Você é a pessoa técnica que vai liderar o desenho: quais domínios extrair primeiro, como os serviços novos se comunicam (eventos, chamadas síncronas), e como migrar dados e tráfego sem parar as vendas.\n\nRestrições: zero downtime planejado, nenhum pedido perdido ou duplicado durante a migração, e a Black Friday acontece no meio do caminho.\n\nPergunta central: qual é a arquitetura alvo, qual é a sequência de migração, e como você garante consistência entre o monólito e os serviços novos enquanto os dois convivem?",
    "difficulty": "Difícil",
    "category": "Arquitetura",
    "order": 420,
    "requirements": "- Continuar aceitando pedidos durante toda a migração\n- Extrair domínios do monólito para serviços com bancos próprios\n- Publicar eventos de domínio (pedido criado, pago, enviado) para outros consumidores\n- Manter estoque e pedidos consistentes entre o monólito e os serviços novos\n- Permitir voltar o tráfego para o monólito em caso de problema\n- Medir o progresso e o impacto da migração",
    "track": "interview",
    "level": "Sênior+ / Staff"
  },
  {
    "id": "entrevista-chave-valor-multi-regiao",
    "title": "Armazenamento chave-valor distribuído multi-região",
    "subtitle": "Sênior+ / Staff · Disponível durante a perda de uma região, com consistência ajustável por caso de uso",
    "description": "A empresa usa um banco gerenciado de terceiros para sessões, carrinhos, preferências e contadores, e a conta chegou a US$ 4 milhões por ano. Além disso, quando a região principal do provedor de nuvem caiu por 3 horas, o produto inteiro parou.\n\nVocê é a pessoa técnica encarregada de avaliar e desenhar um armazenamento chave-valor interno, ativo em 3 regiões, que continue aceitando leituras e escritas mesmo com uma região inteira fora do ar.\n\nEscala: 2 milhões de leituras e 400 mil escritas por segundo no pico, 300 TB de dados, valores de até 400 KB. Alguns casos aceitam leitura levemente desatualizada (preferências); outros não aceitam perder escrita (carrinho).\n\nPergunta central: como você particiona e replica os dados, que garantias de consistência oferece a cada caso de uso, como resolve conflitos de escrita concorrente entre regiões — e você construiria isso ou não?",
    "difficulty": "Difícil",
    "category": "Bancos de Dados",
    "order": 430,
    "requirements": "- Operações get, put e delete por chave, com TTL opcional\n- Replicação em 3 regiões, com leitura e escrita em qualquer uma\n- Continuar operando com uma região inteira fora do ar\n- Consistência configurável por operação (forte ou eventual)\n- Adicionar e remover nós sem downtime\n- Backup e restauração para um ponto no tempo",
    "track": "interview",
    "level": "Sênior+ / Staff"
  }
];
