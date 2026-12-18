// Gerado a partir de 0032_add_core_challenges.sql do dinamos. O enunciado é conteúdo: edite aqui.
// A simulação de cada desafio (carga, metas, solução de referência) fica em
// ../simulations/.
import type { ChallengeContent } from '../types';

export const CORE_CHALLENGES: ChallengeContent[] = [
  {
    "id": "desafio-encurtador-urls",
    "title": "Projete um Encurtador de URL como o Bit.ly",
    "subtitle": "Um serviço que converte URLs longas em links curtos, redireciona rápido e conta os cliques de cada link.",
    "description": "O Bit.ly é um serviço de encurtamento de URL muito usado em campanhas, redes sociais e SMS. Ele transforma URLs longas em links curtos e fáceis de compartilhar, e mostra ao dono do link quantos cliques ele recebeu.",
    "difficulty": "Fácil",
    "category": "Web",
    "order": 10,
    "requirements": "# Requisitos Funcionais\nOs usuários devem poder enviar uma URL longa e receber uma URL curta.\nOs usuários podem, opcionalmente, escolher um apelido (alias) e uma data de expiração.\nAo acessar a URL curta, o usuário deve ser redirecionado para a URL original.\nO dono do link deve poder ver quantos cliques ele recebeu.\n\n# Escala do Sistema\n1 Bilhão (1B) de URLs encurtadas e 100 Milhões (100M) de DAU (Usuários Ativos Diários).\n100 redirecionamentos para cada URL criada.\nRedirecionamento em menos de 100 ms (p95).",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-api-cotacao-moedas",
    "title": "Projete uma API de Cotação de Moedas com Cache",
    "subtitle": "Uma API que entrega cotações de câmbio atualizadas para milhares de aplicações sem estourar o limite do provedor externo.",
    "description": "Bancos digitais, e-commerces e apps de viagem consultam a cotação do dólar, do euro e de outras moedas o tempo todo. As cotações vêm de um provedor externo que cobra por requisição e aceita poucas chamadas por minuto, então a API precisa servir quase tudo a partir de cache.",
    "difficulty": "Fácil",
    "category": "Fintech",
    "order": 20,
    "requirements": "# Requisitos Funcionais\nConsultar a cotação atual de um par de moedas (ex.: USD-BRL).\nConverter um valor entre duas moedas.\nConsultar o histórico de cotações de um par por período.\n\n# Escala do Sistema\n150 pares de moedas e 50 Mil (50K) requisições por segundo no pico.\nO provedor externo aceita no máximo 60 chamadas por minuto.\nCotação com no máximo 30 segundos de atraso em relação ao provedor.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-upload-imagens",
    "title": "Projete um Serviço de Hospedagem de Imagens como o Imgur",
    "subtitle": "Um serviço que recebe imagens dos usuários, gera versões em vários tamanhos e entrega rápido para o mundo todo.",
    "description": "O Imgur permite enviar imagens e compartilhá-las por um link público. As imagens chegam em alta resolução, saídas direto do celular, e precisam ser exibidas em vários tamanhos: miniatura em listas, tamanho médio na página e original no zoom.",
    "difficulty": "Fácil",
    "category": "Mídia",
    "order": 30,
    "requirements": "# Requisitos Funcionais\nEnviar imagens de até 20 MB pelo navegador ou pelo celular.\nGerar miniatura e tamanho médio de cada imagem, além de guardar a original.\nCompartilhar a imagem por um link público.\nExcluir uma imagem enviada.\n\n# Escala do Sistema\n5 Milhões (5M) de uploads por dia e 1 Bilhão (1B) de visualizações por dia.\nImagens guardadas por tempo indeterminado.\nImagem exibida em menos de 200 ms em qualquer lugar do mundo.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-feed-rede-social",
    "title": "Projete a Timeline de uma Rede Social como o X (Twitter)",
    "subtitle": "Uma timeline que mostra em milissegundos os posts de quem o usuário segue, inclusive de contas com milhões de seguidores.",
    "description": "No X (antigo Twitter), cada usuário vê uma timeline com os posts das contas que segue, do mais recente para o mais antigo. O desafio está em montar essa timeline rápido para centenas de milhões de pessoas, quando algumas contas são seguidas por mais de 100 milhões de usuários.",
    "difficulty": "Médio",
    "category": "Redes Sociais",
    "order": 40,
    "requirements": "# Requisitos Funcionais\nOs usuários devem poder publicar posts de até 280 caracteres, com imagens.\nOs usuários devem poder seguir e deixar de seguir outras contas.\nOs usuários devem ver a timeline com os posts de quem seguem, do mais recente ao mais antigo.\nA timeline deve ter rolagem infinita.\n\n# Escala do Sistema\n200 Milhões (200M) de DAU e 500 Milhões (500M) de posts por dia.\nUm usuário segue em média 200 contas; algumas contas têm mais de 100 Milhões de seguidores.\nTimeline carregada em menos de 300 ms (p95).",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-votacao-reality-show",
    "title": "Projete um Sistema de Votação de Reality Show",
    "subtitle": "Uma votação aberta por poucas horas que recebe bilhões de votos em picos extremos e precisa de um resultado confiável.",
    "description": "Em noite de eliminação, um reality show abre a votação pela internet e o público pode votar quantas vezes quiser. O volume é altíssimo e concentrado logo após a abertura e nos minutos finais, e o resultado anunciado ao vivo não pode ter erro.",
    "difficulty": "Médio",
    "category": "Alta Concorrência",
    "order": 50,
    "requirements": "# Requisitos Funcionais\nOs usuários devem poder votar em um dos participantes de uma votação aberta.\nO sistema deve bloquear votos automatizados (robôs).\nO sistema deve mostrar parciais em porcentagem durante a votação (opcional).\nO resultado final deve ser apurado assim que a votação fechar.\n\n# Escala do Sistema\n1,5 Bilhão (1.5B) de votos em uma votação de 48 horas.\nPicos de 1 Milhão (1M) de votos por segundo após a abertura e nos minutos finais.\nNenhum voto válido pode ser perdido.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-sincronizacao-arquivos",
    "title": "Projete um Serviço de Armazenamento de Arquivos como o Google Drive",
    "subtitle": "Arquivos sincronizados entre computador, celular e web, com compartilhamento, versões e edição offline.",
    "description": "O Google Drive guarda os arquivos do usuário na nuvem e os mantém sincronizados entre todos os seus dispositivos. Também permite compartilhar pastas e voltar a versões anteriores, inclusive quando as edições foram feitas offline.",
    "difficulty": "Médio",
    "category": "Armazenamento",
    "order": 60,
    "requirements": "# Requisitos Funcionais\nOs usuários devem poder enviar e baixar arquivos de até 50 GB.\nOs arquivos devem ser sincronizados automaticamente entre computador, celular e web.\nOs usuários devem poder compartilhar arquivos e pastas com outras pessoas.\nCada arquivo deve ter histórico de versões.\n\n# Escala do Sistema\n500 Milhões (500M) de usuários e 15 GB armazenados por usuário em média.\nEdições feitas offline devem ser sincronizadas quando a conexão voltar.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-web-crawler",
    "title": "Projete um Web Crawler",
    "subtitle": "Um robô que percorre a web, baixa páginas e alimenta o índice de um buscador sem sobrecarregar os sites.",
    "description": "Um buscador precisa de um web crawler: um sistema que parte de algumas URLs, baixa as páginas, extrai os links delas e segue navegando, alimentando o índice de busca. Ele precisa ser rápido, mas também educado com os sites que visita.",
    "difficulty": "Médio",
    "category": "Busca",
    "order": 70,
    "requirements": "# Requisitos Funcionais\nO crawler deve começar a partir de uma lista de URLs iniciais.\nO crawler deve baixar as páginas, extrair os links e seguir para as novas URLs.\nO crawler deve respeitar o robots.txt e não sobrecarregar os sites visitados.\nO crawler não deve baixar a mesma página duas vezes no mesmo ciclo.\n\n# Escala do Sistema\n10 Bilhões (10B) de páginas a cada 30 dias.\nPáginas de 2 MB em média.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-checkout-saga",
    "title": "Projete um Checkout Distribuído com Saga",
    "subtitle": "Um fluxo de compra que atravessa pedido, pagamento, estoque e entrega sem transação distribuída e sem deixar dados inconsistentes.",
    "description": "Um e-commerce quebrou o monólito em serviços de Pedido, Pagamento, Estoque e Entrega, cada um com seu próprio banco. Uma compra precisa passar por todos eles e, se algum passo falhar, os anteriores precisam ser desfeitos, sem usar transação distribuída.",
    "difficulty": "Médio",
    "category": "E-commerce",
    "order": 80,
    "requirements": "# Requisitos Funcionais\nO checkout deve criar o pedido, reservar o estoque, cobrar o pagamento e agendar a entrega.\nSe um passo falhar, os anteriores devem ser desfeitos (liberar o estoque, estornar o pagamento).\nO cliente deve poder consultar o status do pedido a qualquer momento.\n\n# Escala do Sistema\n10 Mil (10K) pedidos por minuto na Black Friday.\nCada cliente consulta o status do pedido cerca de 4 vezes até a confirmação.\nCheckout concluído em menos de 1,5 segundo (p95).\nSem transação distribuída (2PC) entre os serviços.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-diretorio-chaves-pix",
    "title": "Projete o Diretório de Chaves Pix (DICT)",
    "subtitle": "O diretório central que traduz uma chave Pix (CPF, e-mail, celular) na conta de destino para todas as instituições do país.",
    "description": "Todo pagamento Pix começa com uma consulta: a qual conta pertence esta chave? O diretório central responde a essa pergunta para centenas de instituições, registra novas chaves e cuida da portabilidade e da reivindicação de chaves entre instituições, protegendo os dados pessoais de quem tem chave cadastrada.",
    "difficulty": "Difícil",
    "category": "Fintech",
    "order": 90,
    "requirements": "# Requisitos Funcionais\nAs instituições devem poder cadastrar, alterar e excluir chaves (CPF/CNPJ, e-mail, celular, chave aleatória).\nAs instituições devem consultar a conta vinculada a uma chave antes de cada pagamento.\nUma chave deve poder ser portada entre instituições ou reivindicada por quem é o dono de fato.\nO sistema deve limitar consultas para impedir a varredura de dados pessoais.\n\n# Escala do Sistema\n800 Milhões (800M) de chaves cadastradas e 900 instituições participantes.\nPico de 20 Mil (20K) consultas por segundo.\nConsulta em menos de 100 ms e disponibilidade de 99,99%.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-matching-engine-bolsa",
    "title": "Projete o Matching Engine de uma Bolsa de Valores",
    "subtitle": "O coração de uma bolsa: casar ordens de compra e venda com justiça, na ordem certa e com latência abaixo de 1 milissegundo.",
    "description": "Investidores enviam ordens de compra e venda pelo home broker da corretora. O matching engine mantém o livro de ofertas de cada ativo e executa um negócio sempre que um preço de compra encontra um de venda, respeitando a prioridade de preço e de chegada.",
    "difficulty": "Difícil",
    "category": "Mercado Financeiro",
    "order": 100,
    "requirements": "# Requisitos Funcionais\nOs investidores devem poder enviar, alterar e cancelar ordens limitadas e a mercado.\nAs ordens devem ser casadas por prioridade de preço e, no mesmo preço, por ordem de chegada.\nO livro de ofertas e os negócios executados devem ser publicados em tempo real.\nO estado exato do livro deve ser recuperado após uma falha.\n\n# Escala do Sistema\n5 Mil (5K) ativos negociados e 100 Mil (100K) ordens por segundo no pico.\nLatência de casamento abaixo de 1 ms.\nNenhuma ordem pode ser perdida ou executada duas vezes.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-antifraude-tempo-real",
    "title": "Projete um Motor de Antifraude em Tempo Real",
    "subtitle": "Decidir em milissegundos se uma transação de cartão ou Pix deve ser aprovada, enviada para revisão ou bloqueada.",
    "description": "Um banco digital precisa avaliar cada transação de cartão e Pix antes de autorizá-la. O motor de antifraude combina regras de negócio, modelos de machine learning e o comportamento recente do cliente, e responde dentro do tempo que a autorização permite.",
    "difficulty": "Difícil",
    "category": "Fintech",
    "order": 110,
    "requirements": "# Requisitos Funcionais\nCada transação deve ser avaliada antes da autorização, com resposta aprovar, revisar ou bloquear.\nA decisão deve combinar regras de negócio com modelos de machine learning.\nO sistema deve calcular sinais em tempo real (ex.: compras do cartão nos últimos 10 minutos).\nOs analistas devem poder criar e publicar regras sem deploy.\n\n# Escala do Sistema\n50 Mil (50K) transações por segundo no pico.\nDecisão em menos de 50 ms (p99).\nSe o motor falhar, nenhuma transação pode ficar sem resposta.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-app-corridas",
    "title": "Projete um App de Corridas como o Uber",
    "subtitle": "Conectar passageiros a motoristas próximos em segundos, com localização em tempo real e sem oferecer duas corridas ao mesmo motorista.",
    "description": "No Uber, o passageiro informa origem e destino e o app encontra um motorista próximo em poucos segundos. Durante a corrida, os dois acompanham a posição um do outro no mapa, enquanto milhões de motoristas enviam a localização continuamente.",
    "difficulty": "Difícil",
    "category": "Mobilidade",
    "order": 120,
    "requirements": "# Requisitos Funcionais\nO passageiro deve poder solicitar uma corrida informando origem e destino.\nO sistema deve encontrar motoristas disponíveis próximos e oferecer a corrida.\nO motorista aceita ou recusa; em caso de recusa, a corrida é oferecida ao próximo.\nO passageiro deve acompanhar o motorista no mapa em tempo real.\n\n# Escala do Sistema\n10 Milhões (10M) de motoristas ativos enviando a localização a cada 5 segundos.\n1 Milhão (1M) de corridas por hora no pico.\nUm motorista nunca pode receber duas ofertas de corrida ao mesmo tempo.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-plataforma-videos",
    "title": "Projete uma Plataforma de Vídeos como o YouTube",
    "subtitle": "Receber vídeos enormes, convertê-los para vários formatos e entregá-los a bilhões de pessoas com qualidade adaptável.",
    "description": "No YouTube, qualquer pessoa envia vídeos e bilhões de pessoas assistem no celular, no computador e na TV. Entre o upload e o primeiro play, o vídeo precisa ser processado em várias resoluções, e a reprodução precisa se adaptar à internet de cada um.",
    "difficulty": "Difícil",
    "category": "Streaming",
    "order": 130,
    "requirements": "# Requisitos Funcionais\nOs usuários devem poder enviar vídeos de até 10 GB.\nOs usuários devem assistir aos vídeos com qualidade que se ajusta à velocidade da internet.\nOs usuários devem poder buscar vídeos e ver curtidas e visualizações.\n\n# Escala do Sistema\n1 Milhão (1M) de vídeos enviados por dia e 1 Bilhão (1B) de DAU.\nInício da reprodução em menos de 2 segundos.\nO vídeo deve ficar disponível poucos minutos após o fim do upload.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-edicao-colaborativa",
    "title": "Projete um Editor Colaborativo como o Google Docs",
    "subtitle": "Várias pessoas editando o mesmo documento ao mesmo tempo, vendo as alterações umas das outras, sem perder a digitação de ninguém.",
    "description": "No Google Docs, várias pessoas editam o mesmo documento ao mesmo tempo e veem os cursores e as alterações umas das outras quase instantaneamente. Quando duas pessoas digitam no mesmo lugar, todos precisam chegar ao mesmo texto final.",
    "difficulty": "Difícil",
    "category": "Colaboração",
    "order": 140,
    "requirements": "# Requisitos Funcionais\nVários usuários devem poder editar o mesmo documento ao mesmo tempo.\nOs usuários devem ver as alterações e os cursores dos outros em tempo real.\nOs usuários devem poder editar offline e sincronizar quando a conexão voltar.\nO documento deve ter histórico de versões com opção de restaurar.\n\n# Escala do Sistema\n100 Milhões (100M) de documentos abertos por dia.\nAté 100 editores simultâneos no mesmo documento.\nAlterações visíveis para os outros em menos de 200 ms.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-metricas-monitoramento",
    "title": "Projete um Sistema de Monitoramento como o Datadog",
    "subtitle": "Coletar métricas de milhares de servidores, montar painéis e disparar alertas em segundos.",
    "description": "O Datadog recebe métricas de servidores e aplicações (uso de CPU, latência, erros por rota), permite montar painéis e dispara alertas quando algo sai do normal. O volume é gigantesco e o alerta precisa chegar mesmo quando parte do sistema está com problema.",
    "difficulty": "Difícil",
    "category": "Observabilidade",
    "order": 150,
    "requirements": "# Requisitos Funcionais\nO sistema deve receber métricas com nome, tags, valor e horário.\nOs usuários devem consultar e agregar métricas por período e por tag em painéis.\nOs usuários devem criar alertas (ex.: taxa de erro acima de 2% por 5 minutos) e notificar o plantão.\n\n# Escala do Sistema\n10 Milhões (10M) de pontos por segundo e 100 Milhões (100M) de séries temporais.\nDados detalhados por 15 dias e resumos por hora por 2 anos.\nAlerta disparado em menos de 1 minuto.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-agregacao-cliques-anuncios",
    "title": "Projete um Agregador de Cliques de Anúncios como o do Google Ads",
    "subtitle": "Contar bilhões de cliques por dia exatamente uma vez, porque cada clique vira cobrança para o anunciante.",
    "description": "No Google Ads, o anunciante paga por clique. Cada clique gera um evento, o anunciante acompanha cliques e gastos por campanha quase em tempo real, e no fim do dia o total vira cobrança. Contar a mais é cobrar indevidamente; contar a menos é perder receita.",
    "difficulty": "Difícil",
    "category": "Dados em Tempo Real",
    "order": 160,
    "requirements": "# Requisitos Funcionais\nO sistema deve registrar o clique e redirecionar o usuário ao site do anunciante.\nO anunciante deve ver cliques e gasto por campanha, minuto a minuto.\nO sistema deve descartar cliques duplicados e fraudulentos.\nO sistema deve gerar o total diário de cliques para cobrança.\n\n# Escala do Sistema\n10 Bilhões (10B) de cliques por dia e pico de 1 Milhão (1M) por segundo.\nPainel com no máximo 1 minuto de atraso.\nNenhum clique pode ser cobrado duas vezes.",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-fila-distribuida-eventos",
    "title": "Projete uma Fila Distribuída de Eventos como o Kafka",
    "subtitle": "Um log de eventos que recebe os pedidos de uma loja e entrega cada um a vários sistemas, cada um no seu ritmo.",
    "description": "O Kafka é um log distribuído: os produtores gravam eventos em tópicos divididos em partições, e cada grupo de consumidores lê todos os eventos do tópico no próprio ritmo, guardando até onde já leu.\n\nUma loja publica um evento a cada pedido feito. Três sistemas precisam de todos os eventos: o estoque baixa os itens vendidos, a busca atualiza a disponibilidade dos produtos e o data lake guarda o histórico para análise. Nenhum deles pode perder evento, e o checkout não pode esperar por nenhum deles. Nas promoções relâmpago, os pedidos quadruplicam por alguns segundos.",
    "difficulty": "Médio",
    "category": "Infraestrutura",
    "order": 85,
    "requirements": "# Requisitos Funcionais\nPublicar um evento por pedido, com confirmação ao checkout.\nEntregar cada evento a três sistemas: estoque, busca e data lake.\nUm consumidor lento não pode atrasar a confirmação nem os outros consumidores.\nGuardar os eventos por 7 dias, para reprocessar quando um consumidor tiver um bug.\n\n# Escala do Sistema\n25 Mil (25K) eventos por segundo no normal e 100 Mil (100K) nos 10 segundos de pico da promoção.\nConfirmação ao produtor em menos de 60 ms (p95).\nCada evento processado pelos três sistemas em até 5 segundos (p95).",
    "track": null,
    "level": null
  },
  {
    "id": "desafio-busca-proximidade",
    "title": "Projete uma Busca por Proximidade como o Yelp",
    "subtitle": "Encontrar restaurantes, lojas e serviços perto do usuário, em milissegundos, entre 200 milhões de lugares.",
    "description": "No Yelp, o usuário abre o mapa e vê os estabelecimentos num raio de alguns quilômetros, filtrados por categoria e ordenados por distância e nota. Cada resultado mostra nome, nota e endereço, e um toque abre os detalhes.\n\nO cadastro muda pouco: os donos atualizam horário e fotos de vez em quando, e um lugar novo pode levar alguns minutos para aparecer na busca. As buscas, ao contrário, são muitas e se concentram nos horários de almoço e jantar.",
    "difficulty": "Médio",
    "category": "Geolocalização",
    "order": 75,
    "requirements": "# Requisitos Funcionais\nBuscar estabelecimentos num raio a partir da localização do usuário, com filtro por categoria.\nMostrar em cada resultado o nome, a nota, o endereço e o horário do estabelecimento.\nOs donos podem atualizar os dados do estabelecimento; a mudança pode levar alguns minutos para aparecer na busca.\n\n# Escala do Sistema\n200 Milhões (200M) de estabelecimentos.\n100 Mil (100K) buscas por segundo no pico do jantar.\nResultados em menos de 100 ms (p95).",
    "track": null,
    "level": null
  }
];
