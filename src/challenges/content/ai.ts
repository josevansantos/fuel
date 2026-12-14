// Gerado a partir de 0033_add_ai_challenges.sql do dinamos. O enunciado é conteúdo: edite aqui.
// A simulação de cada desafio (carga, metas, solução de referência) fica em
// ../simulations/.
import type { ChallengeContent } from '../types';

export const AI_CHALLENGES: ChallengeContent[] = [
  {
    "id": "ia-assistente-suporte-rag",
    "title": "Projete um Assistente de Suporte com RAG sobre a Central de Ajuda",
    "subtitle": "Um assistente que responde dúvidas dos clientes com base nos artigos da central de ajuda, cita as fontes e admite quando não sabe.",
    "description": "Uma empresa de software tem 20 mil artigos na central de ajuda, e o time de suporte responde as mesmas perguntas todos os dias. O assistente deve responder usando só o conteúdo oficial, mostrar de onde tirou a resposta e encaminhar para um atendente humano quando não encontrar nada confiável.",
    "difficulty": "Fácil",
    "category": "Knowledge & Retrieval",
    "order": 500,
    "requirements": "# Requisitos Funcionais\nO cliente deve fazer uma pergunta em linguagem natural e receber uma resposta baseada nos artigos da central de ajuda.\nCada resposta deve citar os artigos usados, com link.\nQuando não houver informação suficiente, o assistente deve dizer que não sabe e oferecer um atendente humano.\nArtigos novos ou alterados devem ser refletidos nas respostas em até 1 hora.\nO cliente deve poder avaliar a resposta (útil ou não útil).\n\n# Escala do Sistema\n20 Mil (20K) artigos em português e inglês e 2 Milhões (2M) de perguntas por mês.\nPrimeiro token da resposta em menos de 2 segundos (p95).\nCusto médio abaixo de US$ 0,01 por pergunta.",
    "track": "ai",
    "level": "Knowledge & Retrieval Systems"
  },
  {
    "id": "ia-busca-corporativa-permissoes",
    "title": "Projete uma Busca Corporativa com IA como o Glean",
    "subtitle": "Uma busca com respostas geradas sobre Drive, wiki, chat e tickets da empresa, que nunca mostra a alguém um documento que ele não pode ver.",
    "description": "Funcionários perdem horas procurando informação espalhada em Google Drive, Confluence, Slack e Jira. A busca corporativa conecta essas fontes, responde perguntas com IA e cita os documentos, respeitando exatamente as permissões que cada pessoa tem em cada ferramenta.",
    "difficulty": "Médio",
    "category": "Knowledge & Retrieval",
    "order": 510,
    "requirements": "# Requisitos Funcionais\nO sistema deve indexar documentos de várias fontes (Drive, wiki, chat, tickets) por conectores.\nO funcionário deve buscar e fazer perguntas em linguagem natural, recebendo respostas com citações.\nOs resultados e as respostas devem respeitar as permissões de cada pessoa em cada fonte.\nMudanças de conteúdo e de permissão devem ser refletidas rapidamente.\n\n# Escala do Sistema\n5 Mil (5K) empresas clientes e 50 Milhões (50M) de documentos no total.\nMudança de permissão refletida em até 5 minutos.\nResposta gerada em menos de 4 segundos (p95).",
    "track": "ai",
    "level": "Knowledge & Retrieval Systems"
  },
  {
    "id": "ia-avaliacao-observabilidade-rag",
    "title": "Projete uma Plataforma de Avaliação e Observabilidade para LLMs",
    "subtitle": "Medir a qualidade de um sistema com LLM antes e depois do deploy, para que nenhuma troca de prompt ou modelo piore as respostas sem ninguém perceber.",
    "description": "Um time mudou o tamanho dos chunks do RAG e trocou o modelo para economizar. Duas semanas depois, as reclamações de respostas erradas dobraram e ninguém sabia qual mudança causou o problema. A empresa quer uma plataforma que avalie cada mudança antes do deploy e acompanhe a qualidade em produção.",
    "difficulty": "Médio",
    "category": "Knowledge & Retrieval",
    "order": 520,
    "requirements": "# Requisitos Funcionais\nOs times devem manter conjuntos de avaliação (perguntas com respostas ou critérios de referência).\nCada mudança de prompt, modelo, chunking ou recuperação deve ser avaliada antes do deploy, bloqueando regressões.\nCada requisição em produção deve gerar um trace com recuperação, prompt, resposta, tokens, custo e latência.\nUma amostra das respostas de produção deve ser avaliada automaticamente (LLM como juiz) e por humanos.\nOs times devem comparar versões lado a lado.\n\n# Escala do Sistema\n40 aplicações com LLM e 30 Milhões (30M) de requisições por dia.\nAvaliação de uma mudança concluída em menos de 15 minutos.\nDados pessoais removidos dos traces antes de armazenar.",
    "track": "ai",
    "level": "Knowledge & Retrieval Systems"
  },
  {
    "id": "ia-agente-atendimento-acoes",
    "title": "Projete um Agente de Atendimento que Executa Ações em um E-commerce",
    "subtitle": "Um agente que não só responde, mas consulta pedidos, cancela compras e faz reembolsos, sempre dentro dos limites que o cliente e a empresa permitem.",
    "description": "O chat de um e-commerce já responde dúvidas com RAG. O próximo passo é deixar o agente resolver o problema: consultar o status do pedido, trocar o endereço, cancelar uma compra e fazer reembolsos pequenos sem precisar de um atendente. Uma ação errada custa dinheiro e confiança do cliente.",
    "difficulty": "Médio",
    "category": "AI Agents",
    "order": 530,
    "requirements": "# Requisitos Funcionais\nO agente deve consultar pedidos, alterar endereço de entrega, cancelar compras e fazer reembolsos.\nO agente só pode agir sobre os pedidos do cliente autenticado na conversa.\nAções irreversíveis (cancelar, reembolsar) devem ser confirmadas pelo cliente antes de executar.\nReembolsos acima de R$ 500 devem ir para aprovação de um atendente humano.\nO cliente deve poder pedir um atendente humano a qualquer momento.\n\n# Escala do Sistema\n1 Milhão (1M) de conversas por dia, com pico de 3 vezes na Black Friday.\nResposta do agente em menos de 5 segundos (p95), incluindo chamadas de ferramentas.\nNenhuma ação executada em pedido de outro cliente.",
    "track": "ai",
    "level": "Building AI Agents"
  },
  {
    "id": "ia-agente-programacao-sandbox",
    "title": "Projete um Agente de Programação que Executa Código em Sandbox",
    "subtitle": "Um agente que lê o repositório, edita arquivos, roda os testes em um ambiente isolado e abre um pull request, sem colocar em risco os sistemas da empresa.",
    "description": "Desenvolvedores descrevem uma tarefa (\"corrija este bug\", \"adicione este endpoint\") e o agente trabalha sozinho: explora o código, faz mudanças, roda o build e os testes, corrige o que quebrou e abre um pull request para revisão. Cada tarefa roda código não confiável e pode levar de minutos a uma hora.",
    "difficulty": "Difícil",
    "category": "AI Agents",
    "order": 540,
    "requirements": "# Requisitos Funcionais\nO desenvolvedor deve criar uma tarefa a partir de um repositório e de uma descrição.\nO agente deve ler e editar arquivos, executar comandos (build, testes) e iterar até concluir.\nCada tarefa deve rodar em um ambiente isolado, sem acesso a outros repositórios ou à rede interna.\nO agente deve abrir um pull request com as mudanças e um resumo do que fez.\nO desenvolvedor deve acompanhar o progresso e poder interromper a tarefa.\n\n# Escala do Sistema\n20 Mil (20K) tarefas por dia e 2 Mil (2K) tarefas simultâneas no pico.\nAmbiente da tarefa pronto em menos de 30 segundos.\nOrçamento máximo de tokens e de tempo por tarefa.",
    "track": "ai",
    "level": "Building AI Agents"
  },
  {
    "id": "ia-gateway-ferramentas-agentes",
    "title": "Projete um Gateway de Ferramentas para Agentes Corporativos (MCP)",
    "subtitle": "Uma camada central que expõe as ferramentas da empresa aos agentes com identidade, permissões, aprovação e auditoria.",
    "description": "Vários times estão criando agentes que precisam acessar CRM, e-mail, calendário, banco de dados analítico e sistemas internos. Cada time integra do seu jeito, com tokens compartilhados e sem saber quem fez o quê. A empresa quer um gateway único, compatível com o protocolo MCP, que todos os agentes usem para chamar ferramentas.",
    "difficulty": "Difícil",
    "category": "AI Agents",
    "order": 550,
    "requirements": "# Requisitos Funcionais\nOs times devem registrar ferramentas com descrição, esquema de entrada e nível de risco.\nOs agentes devem descobrir e chamar ferramentas pelo gateway, agindo em nome de um usuário.\nCada chamada deve usar as permissões do usuário, nunca uma credencial compartilhada com acesso amplo.\nFerramentas de alto risco (enviar e-mail externo, apagar dados) devem exigir aprovação do usuário.\nToda chamada deve ser auditada (quem, qual agente, qual ferramenta, quais parâmetros, resultado).\n\n# Escala do Sistema\n300 ferramentas registradas e 200 agentes em produção.\n50 Mil (50K) chamadas de ferramentas por minuto no pico.\nO gateway deve adicionar menos de 50 ms de latência a cada chamada.",
    "track": "ai",
    "level": "Building AI Agents"
  },
  {
    "id": "ia-workflow-analise-sinistros",
    "title": "Projete um Fluxo Agêntico de Análise de Sinistros de Seguro",
    "subtitle": "Um processo de várias etapas que lê documentos, verifica a apólice, avalia fraude, pede aprovação humana e paga a indenização, sobrevivendo a falhas e esperas de dias.",
    "description": "Uma seguradora de automóveis recebe pedidos de indenização com fotos, boletim de ocorrência e orçamentos de oficina. Hoje um analista leva 5 dias por sinistro. A empresa quer um fluxo em que agentes de IA façam a maior parte do trabalho e humanos aprovem os casos de maior valor, sem nunca pagar duas vezes ou perder um pedido no meio do caminho.",
    "difficulty": "Difícil",
    "category": "Agentic Workflows",
    "order": 560,
    "requirements": "# Requisitos Funcionais\nO fluxo deve receber o sinistro com documentos e fotos e extrair as informações (OCR e LLM).\nO fluxo deve verificar a cobertura na apólice, estimar o valor e avaliar o risco de fraude.\nSinistros acima de R$ 20 mil ou com suspeita de fraude devem esperar aprovação de um analista.\nO fluxo deve pedir documentos faltantes ao segurado e esperar a resposta, que pode levar dias.\nApós a aprovação, a indenização deve ser paga e o segurado avisado.\nCada decisão deve ficar registrada com a justificativa e as evidências usadas.\n\n# Escala do Sistema\n30 Mil (30K) sinistros por dia, cada um com 5 a 15 etapas.\nEsperas de até 30 dias por documentos ou aprovação.\nNenhum pagamento duplicado e nenhum sinistro perdido após falhas.",
    "track": "ai",
    "level": "Agentic Workflows & Orchestration"
  },
  {
    "id": "ia-pesquisa-multi-agente",
    "title": "Projete um Sistema Multi-Agente de Pesquisa como o Deep Research",
    "subtitle": "Um planejador divide a pergunta, vários subagentes pesquisam em paralelo e o sistema entrega um relatório com fontes, dentro de um orçamento de tempo e custo.",
    "description": "O usuário faz uma pergunta complexa (\"compare as regulamentações de IA da União Europeia, dos EUA e do Brasil para fintechs\") e recebe, alguns minutos depois, um relatório organizado com fontes. Por trás, um agente planejador quebra o problema, subagentes pesquisam em paralelo e um agente final sintetiza e verifica o resultado.",
    "difficulty": "Difícil",
    "category": "Agentic Workflows",
    "order": 570,
    "requirements": "# Requisitos Funcionais\nO usuário deve enviar uma pergunta e acompanhar o progresso da pesquisa em tempo real.\nUm planejador deve dividir a pergunta em subtarefas executadas por subagentes em paralelo.\nOs subagentes devem buscar na web e em documentos enviados pelo usuário, guardando as fontes.\nO relatório final deve citar as fontes de cada afirmação.\nO usuário deve poder cancelar ou refinar a pesquisa no meio do caminho.\n\n# Escala do Sistema\n100 Mil (100K) pesquisas por dia, com duração de 3 a 20 minutos cada.\nAté 10 subagentes por pesquisa.\nOrçamento máximo de custo por pesquisa e falha de um subagente sem perder a pesquisa inteira.",
    "track": "ai",
    "level": "Agentic Workflows & Orchestration"
  },
  {
    "id": "ia-plataforma-execucao-duravel-agentes",
    "title": "Projete uma Plataforma de Execução Durável para Agentes",
    "subtitle": "A infraestrutura que roda milhares de agentes de longa duração para vários times, com checkpoints, retentativas, aprovações humanas e controle de custo.",
    "description": "Cada time da empresa está construindo agentes com seu próprio loop, seu próprio jeito de guardar estado e nenhuma forma de retomar quando o processo cai. Você foi chamado para desenhar a plataforma compartilhada em que todos os agentes e fluxos agênticos rodam, para que confiabilidade, segurança e custo sejam resolvidos uma vez só.",
    "difficulty": "Difícil",
    "category": "Agentic Workflows",
    "order": 580,
    "requirements": "# Requisitos Funcionais\nOs times devem definir agentes e fluxos (ferramentas, modelo, prompts, etapas) e publicá-los com versão.\nCada execução deve salvar checkpoints e retomar do último passo concluído após uma falha.\nAs execuções devem poder pausar esperando um humano ou um evento externo e retomar depois.\nA plataforma deve aplicar limites de custo, tempo e concorrência por time e por execução.\nCada execução deve ter trace completo e poder ser reexecutada a partir de um checkpoint para depuração.\n\n# Escala do Sistema\n50 times e 1 Milhão (1M) de execuções por dia, de segundos a vários dias de duração.\n50 Mil (50K) execuções ativas ao mesmo tempo.\nNenhuma ação com efeito externo executada duas vezes por causa de uma retomada.",
    "track": "ai",
    "level": "Agentic Workflows & Orchestration"
  }
];
