# ESTADO - Lab Hub

**Atualizado em 01/01/2027 (Jean: Financeiro, editar contas fixas; antes, 30/12, Jean: visual estilo Jarvis e temas; antes, Playhub: visual de app de streaming; antes, 29/12: etapa 1 da ponte; antes, Jean: Treinos em sequência, pela divisão do dono; Treinos - academia e calistenia; antes, segurança - escudo, filtro, Sempre pode; voz que não troca). Antes: 23/12/2026 (Cyberidle: etapa 5, visual v2 e página inicial no ar). Antes: 22/12/2026 (Cyberidle: recomeço como idle lateral, etapa 1; antes, revisão de interface com as skills - menu do topo que sumia no celular, abas invisíveis do Mercado, caixa de conta que cobria o mapa, Helper no celular, janelas com teclado e Esc, reduzir movimento). Antes: 21/12/2026 (Cortex: revisão de interface com as skills - contraste, foco das gavetas, confirmação vermelha só no que apaga, campos e toques no celular). Antes: 17/12/2026 (Jean: Rotinas e avisos no Telegram, 18/12; Telegram; Modo escuta, chamar pelo nome; avisos falados que ficam na tela até o OK; lembretes simples estilo Alexa, migration 0046; Monitor no Pulso). Antes: 16/12/2026 (Cortex: texto das lives volta a fechar - defeito do pedaço final pelo Gemini, retomada e resposta em fluxo, agente 3.14.0, migration 0045). Antes: 15/12/2026 (Jean: chave própria do Gemini e Missões, migration 0044). Antes: 14/12/2026 (Cortex: espera da cota diária do Gemini com hora de volta; texto que travava na Groq vai em pedaços e usa o Gemini de reserva, agente 3.12.3; Gemini dividindo o texto e painel Cotas IA, agente 3.13.0; Hub: projeto novo Nova Era Barbershop). Antes: 13/12/2026 (Cortex: tags/hashtags salvas como o dono escreve; marca d'água em H.264). Antes: 12/12/2026 (títulos sem bordão repetido; enquadramento; Shorts no formato que alcança). Antes: 27/11/2026 (Cortex: sinais de volume e chat, corte colado na fala, correções de nomes; agente 3.1.0).**

## Pronto

- Página do hub (vitrine de projetos) com estado vazio, cards com título, ideia, objetivo
  e fase, filtro por fase e erro de carregamento com "tentar de novo". Conferida em print no
  PC (1280) e no celular (390).
- 13/11, pedido do dono: cartões mais modernos (cantos de 1.5rem, sombra suave, cor e
  inicial do projeto calculadas pelo slug, título maior). Ideia e objetivo saíram do cartão
  e foram para o menu de três pontos (canto superior direito) → "Sobre o projeto", que abre
  uma janela com os dois e o botão "Abrir projeto". O cartão inteiro continua sendo o link.
  Conferido em print no PC (1280, claro e escuro) e no celular (390).
- Visual "painel de engenharia" (pedido do dono, depois do item acima): tema único escuro
  (#07090e com grade técnica), ciano #00f0ff nos elementos ativos, fontes Chakra Petch
  (títulos) e JetBrains Mono (códigos, status, contador), via Google Fonts. Cartão = módulo
  chanfrado com código SEC-NN, ID/INIT, coordenadas, cantoneiras e um desenho de esquema
  original no canto inferior direito (`ESQUEMAS` no hub.js: boneco cyberpunk no Cyberidle,
  núcleo de voz na Jean, cubo genérico para os demais; projeto novo ganha desenho
  acrescentando a chave com o slug). Cartões acendem quando o mouse se aproxima. Contador
  virou visor de telemetria; filtros viraram seletores de comando. Menu de três pontos e
  "Sobre o projeto" mantidos. Conferido em print no PC (1280) e no celular (390).
- Fundo com a planta "Lab Hub System Schematic" que o dono mandou (imagem dele): recortes
  em `public/hub-fundo/` (esfera.webp colorida, chip.webp e fluxo.webp em ciano), já sem o
  papel azul. A esfera é o centro (opacidade .78, gira devagar, núcleo rosa pulsando no
  CSS); chip e fluxo bem fracos nos cantos (no celular, só esfera e chip). Cartões ficaram
  translúcidos para a esfera aparecer através deles. ~600 KB no total.
  **16/11: substituído** (dono achou "muito carregado"): o fundo agora é um HUD no estilo
  das telas do Stark, em SVG dentro do `index.html` (~3 KB, sem imagem): reator de anéis
  finos em ciano no canto direito, três camadas girando devagar, moldura nos cantos da tela
  e uma linha de varredura a cada 9 s. As imagens de `public/hub-fundo/` deixaram de ser
  carregadas, mas continuam no repositório até o dono confirmar que podem sair.
- 14/11: ícone da aba do hub = logo do dono (hexágono com a galáxia), sem o fundo: recorte
  por máscara hexagonal, em `public/hub-icone/` (32, 180 para iPhone, 192). Só a página do
  hub usa; cada projeto tem o próprio ícone.
- Estrutura de isolamento por projeto e o comando `scripts/novo-projeto.mjs`, testado numa
  cópia descartável com dois projetos: pastas separadas, registro da API gerado, slug
  repetido e slug inválido recusados, rota `/ping` respondendo.
- Porta única da API encaminha `/api/p/<slug>/...` para o módulo do projeto, depois das
  travas de sessão.
- Repositório: `github.com/Sall3ss/lab-hub` (privado, conta pessoal). Push desta máquina
  com chave própria do repo (`~/.ssh/id_ed25519_labhub`, host `github-labhub`).
- Como funciona e como migrar: `PROJETO.md`.
- 09/12: **Pessoas e acesso por projeto** (pedido do dono: um amigo vai usar só o Cortex). Tela
  `/pessoas/` (só administrador; link "// PESSOAS E ACESSOS" no hub): criar acesso (login + senha
  provisória sorteada no servidor e mostrada UMA vez para o dono entregar), liberar projetos,
  nova senha provisória, desativar/reativar (ninguém é apagado; os dados ficam). Rotas em
  `app/rotas/pessoas.js`. 3a trava na porta única (`functions/api/[[path]].js`): quem não é
  administrador só alcança `/api/p/<projeto liberado>` (migration 0031, `usuarios.projetos`);
  hub, Jean, Cyberidle, Pessoas e rotas de exemplo respondem 403. Na tela: o hub manda essa pessoa
  direto ao projeto, o login também, o Cortex troca "‹ Hub" por "Sair" e a Jean (`jean-painel.js`)
  não aparece. Só o Cortex é liberável (a Jean lê fichas e memórias do dono). Testado local com
  duas contas (servidor e telas no PC e celular).
- 24/11: cabeçalhos de segurança em todas as páginas (`public/_headers`): não abre dentro de
  outro site, nosniff, HSTS, Referrer-Policy, câmera/localização desligadas e microfone só no
  próprio site (voz da Jean). Conferido no PC (1280) e celular (390) sem erro.
- 22/12: **skills de jogo** em `.claude/skills/` (pedido do dono, conferidas antes: sem gatilhos,
  sem servidor extra, sem instrução escondida): `game-detail-bar` e `game-asset-pipeline`
  (Xyloforge, MIT; sem o `free_sfx.mjs`, que baixa sons se passando por navegador comum) e
  `game-feel` (gamedev-skills, Apache-2.0). O resto da gamedev-skills (≈80, quase todas de motores)
  ficou de fora. Lista em `.claude/skills/LEIA-ME.md`.
- 21/12: **skills de interface** em `.claude/skills/` (escolha do dono após avaliar 5 coleções
  públicas, ≈350 skills): 11 de base (acessibilidade, layout, tipografia, cores, acabamento,
  textos em pt-BR, movimento, celular, conteúdo que pula, desempenho, visual genérico), 10 só
  por pedido (revisões, varredura de larguras, testes de estado) e 2 da Nova Era (site de
  barbearia, landing page). Originais MIT sem mudança + bloco "Adaptação Lab Hub" em cada uma;
  lista, origem e uso em `.claude/skills/LEIA-ME.md`. PROJETO.md e o modelo de projeto novo
  mandam passar pela base. Playwright próprio do Lab Hub em `_treino-lab-hub/ferramentas/` (fora do Git).
  Pendente: revisar os projetos existentes, cada um na conversa dele (Nova Era e Cortex feitos em 21/12, Cyberidle em 22/12).
  Os zips trazidos pelo dono ficam em `Skills/`, fora do Git (`.gitignore`).

## O que falta

1. 🟢 **Hub no ar: https://lab-hub-9uh.pages.dev** (15/10). Cloudflare pessoal do dono, D1
   `lab-hub-d1`, projeto Pages `lab-hub` criado pelo próprio deploy. Push na main publica.
   Conferido: página e `projetos.json` (vazio) respondem 200, `/api/p/...` responde 401
   (esperado, sem login). Endereço desconhecido cai no hub (comportamento padrão do Pages).
2. 🟢 Autoria dos 4 primeiros commits (`ventures-dev`, e-mail da empresa): **mantida**, decidido
   pelo dono em 15/10 ("pode manter tudo na empresa, estou usando de testes e treino").
4. ⚠️ `lab-hub.pages.dev` (sem o `-9uh`) é de OUTRA pessoa ("Runstack Lab"). O nosso é
   `lab-hub-9uh.pages.dev`.
6. 🟢 **Cyberidle = jogo do `TB Idle.zip` em modo local, no ar em endereço próprio:
   https://cyberidle-game.pages.dev** (20/10). Roda inteiro no navegador (servidor do jogo
   dentro da página, banco sql.js no IndexedDB), nome trocado para Cyberidle. Projeto Pages
   separado (`cyberidle-game`), publicado pelo mesmo deploy, para um pedido de remoção da arte
   (sprites/UI do Tibia, da CipSoft) não derrubar o hub. Cartão do hub e `/cyberidle` apontam
   para lá. Detalhes em `projetos/cyberidle/PROJETO.md`.
   24/10: a cada wave o personagem anda 2-4 SQMs dentro de uma região contínua do mapa
   (letreiro "WAVE N", monstros novos chegam depois) e os slots de party levam outros
   personagens da conta, escolhidos na engrenagem do painel "Party" (pedidos do dono). Party com cartões
   HP/MP/XP por membro, XP igual à do líder e Helper com aba por membro. 26/10: os
   companheiros lutam de verdade (dano, cura, poções pelo Helper de cada um; Knight segura
   dano do líder). 26/10: salvamento na nuvem (Functions + D1 do hub, tabelas cyberidle_*;
   mesmo personagem no PC e no celular). 27/10: ranking e mercado gerais com travas, chat
   tirado, telas de entrada responsivas; tema cyberpunk (Edinho), visual neon, boas-vindas,
   party v2 e mapas de rua com arte própria. Arte própria etapa 2 (monstros e personagens)
   gerada por código (27/10). 28/10: personagens e monstros com arte feita em IA pelo dono
   (spritelab), ícones de itens, sala de treino e decorações com arte própria, monstros
   cercando o tank. O dono quer mexer no mapa depois.
   14/11: logo do dono como ícone do jogo no navegador e, em planta, no cartão do hub.
   22/12: revisão de interface com as skills (menu do celular voltou, Mercado legível, caixa de conta com "Depois", Helper no celular, janelas com Esc e foco, reduzir movimento).
   22/12: **recomeço** (pedido do dono): jogo novo em visão lateral, time cyberpunk de até 4, ondas e chefe por distrito, HTML/JS puro sem build em `projetos/cyberidle/site/`. Contas mantidas, personagens/ranking/mercado zerados (migration 0054). Jogo antigo na tag `arquivo/cyberidle-tibia`.
   22/12: etapa 2 - companheiros hackeados dos inimigos (aba Coleção, tipos em triângulo, evolução em 3 estágios, até 2 em campo).
   22/12: limpeza autorizada pelo dono - saiu o código do jogo antigo (`projetos/cyberidle/jogo/`) e as rotas antigas de ranking/mercado; tudo na tag `arquivo/cyberidle-tibia`.
   22/12: etapa 3 - chips com 5 raridades (2 por membro), baús (chefe, inimigos, compra) e forja 3 em 1; aba Recrutar foi para dentro da aba Time.
   22/12: etapa 4 - ranking na nuvem (mais longe, coleção, chefes), calculado pela nuvem a partir do save (migration 0055).
   22/12: etapa 5 (ideias das skills de jogo) - objetivos com baú, drone de Edinho em dobro, tremida nos grandes momentos, especiais das 5 classes, regra própria em cada distrito, chips com efeito e Reinício de rede (Núcleos); publicada em 23/12. Som fica para depois.
   23/12: visual v2 cyberpunk (cidade em camadas por distrito, personagens animados, efeitos, faixa do chefe, fontes pixeladas, painéis e botões de jogo, fundo da página); mais leve que o antigo. Publicado com a etapa 5 (bc69693).
   23/12: página inicial em `/` (cidade andando, Jogar/Continuar, classes, distritos, top 5); o jogo foi para `/jogar/`; no ar (3ba237a).
   23/12: vagas do time pedem fase + Edinho (2ª na 2-1, 3ª na 3-1, 4ª na 6-1); no ar.
   Estado e próximos passos na ficha dele.
8. Regra do dono (26/10): nenhum projeto do hub pode rodar na VPS ou pesar nela - tudo no
   navegador ou na Cloudflare.
7. Combinado em 26/10: uma conversa por projeto, com etiqueta `[Hub]` / `[Cyberidle]` no
   começo; o andamento de cada projeto fica na ficha dele (ver CLAUDE.md da pasta).
3. 🟢 **Login do hub (13/11):** `/entrar/`, rotas `/api/sessao` (`app/rotas/sessao.js`),
   administrador com senha provisória (migration `0004_acesso_inicial.sql`; a senha está em
   `_arquivos/PRIMEIRO-ACESSO.txt`, fora do repo, para o dono ler e APAGAR). Vitrine aberta;
   projeto que precisa de login manda para `/entrar/?volta=...`.
9. 🟡 **Jean (13/11): assistente do hub, em `/jean`.** Etapa 1 no ar (login, tabelas
   `jean_*`, casca da tela) e etapa 2 (conversa por texto com o Gemini grátis, lista de
   conversas com busca, fixar, renomear, excluir; confirmada pelo dono no ar) e etapa 3
   (enxerga as fichas dos projetos, memórias, propõe nota/tarefa/memória com cartão de
   confirmação, painel "Pulso do Lab Hub"). Tudo grátis na BETA. Chave `GEMINI_API_KEY`
   gravada pelo dono no Pages. O deploy agora roda `scripts/jean-contexto.mjs`.
   14/11: tarefas da Jean chegam ao Claude Code pelo botão "Copiar para o Claude" no Pulso
   (opção A). A opção B (Jean gravar tarefas no repositório, com token do GitHub) ficou
   guardada na ficha da Jean como alternativa futura, a pedido do dono.
   14/11: etapa 5 no ar antes da 4 - `public/jean-painel.js` (base) põe a Jean em qualquer
   tela do domínio (botão "J" e Ctrl+K); carregado no hub e no modelo de projeto novo.
   Botão no Cyberidle pendente (dono não quer mexer nele agora). Etapa 4 (voz) no ar e confirmada pelo dono
   em 14/11 (conversa por voz no celular, voz do Gemini): ditado e conversa por voz (navegador), áudio gravado (o Gemini ouve), Jean
   falando (TTS oficial do Gemini, reserva voz do navegador). edge-tts recusado (não
   oficial, AGPL, exige Node); motivo na ficha da Jean.
   14/11: visual novo (pedido do dono, print de referência): tema escuro com a esfera de
   fogo no centro representando a Jean, que pulsa com o volume da voz quando ela fala; a
   conversa por voz deixou de abrir outra tela.
   14/11: voz também confirmada no PC (conversa por voz ouvindo pelo Gemini, menos de
   5 s por etapa). 14/11: logo da Jean (do dono) no ícone da aba e no cartão do hub
   (`EMBLEMAS` no hub.js: projeto com logo própria troca o esquema pela logo).
   16/11: Agenda Google (só leitura) com lembretes por voz enquanto a página está aberta;
   falta o dono criar o acesso no Google Cloud e gravar 2 segredos (passo a passo na ficha).
   15/12: virando agente (estilo Muse; opções 1+3+2 escolhidas pelo dono). Chave própria do
   Gemini (`JEAN_GEMINI_API_KEY`, separada da cota do Cortex) e Missões no Pulso (plano em
   etapas, cartões dentro da missão; migration 0044). Próximo: Monitor, despertador, Telegram.
   17/12: avisos falados - agenda e missões falam na hora e o cartão fica na tela até o OK.
   17/12: lembretes simples estilo Alexa ("me lembre de pedir marmita às 11h"), migration 0046.
   17/12: ditado do tablet sem frase dobrada; conversa só de lembrete fica fora da lateral (migration 0047).
   17/12: lembrete pedido no chat/voz é reconhecido sem o Gemini (estilo Alexa) e a página se atualiza sozinha com versão nova.
   17/12: Monitor no Pulso (gasto do Gemini da Jean por tipo, erros, missões, teto e interruptor).
   17/12: Modo escuta - chamar "Jean, ..." sem tocar na tela (ouvido local Vosk no navegador + conferência pelo Gemini).
   17/12: Telegram - conversa por texto e áudio de qualquer lugar e lembretes no celular (bot do dono, código de uso único).
   18/12: Telegram responde todas as mensagens (0048); escuta aprende o jeito de chamar; avisos de missão/agenda no Telegram; Rotinas (0049).
   18/12: escuta presa em "1 de 4" no ensino: fim da frase decidido pela escuta mesmo com ruído de fundo. Segurança: segundo fator no login fica para o futuro (dono).
   19/12: diagnóstico ao vivo da escuta; C - a Jean comanda o Cortex (consulta e 3 ações com cartão, pelas rotas do próprio Cortex).
   19/12: escuta - testes do ouvido na tela; o jeito de chamar ensinado num aparelho vale em todos; microfone escolhido na própria escuta.
   19/12: despertador - Worker com cron a cada minuto: lembretes e rotinas no Telegram e missões andando com a página fechada (migration 0050).
   19/12: escuta - também atende por Sexta-Feira e Trinity (só para chamar; continua Jean), porque o "Djin" vira gim/tim/din no ouvido do aparelho.
   19/12: Casa - controla luzes, fitas, tomadas e ventiladores Smart Life/Tuya (nuvem oficial) por conversa, voz, Telegram e rotinas; fechadura/portão/câmera ficam fora. Falta o dono ter um aparelho Smart Life.
   19/12: ditado e gravar áudio voltam a captar com a escuta ligada (a escuta solta o microfone); ditado pelo Gemini com o microfone escolhido, troca sozinho se o do navegador não ouvir; gravações de teste apagáveis.
   20/12: frase repetida logo em seguida ("que horas são, que horas são") sai uma vez só, na chamada, no áudio, no Telegram e no ditado.
   20/12: visual - lateral recolhível com ícone de nova conversa, aviso da escuta só com o ícone, enquadramento que funciona no Chrome 95 do tablet e se ajusta à altura da tela.
   20/12: logo ao lado do nome e tela inicial sem saudação; ela se apresenta com as palavras dela; o motivo do nome "Jean" só com autorização do dono pelo Telegram (/nome).
   20/12: conversa por voz e chamada pelo nome nascem "não salvas"; ao encerrar a Jean pergunta se salva (sem resposta, somem em 24 h).
   20/12: chama o dono de Matheus ou Sales; modo visitante - outra pessoa no tablet só conversa (nada privado, nada alterado, sugestões só com aprovação do dono pelo Telegram).
   20/12: modo painel no tablet (tela ligada, quadro parado com hora/clima/agenda/lembretes/Cortex, instalável); "bom dia" com o resumo do dia e clima de Caraguatatuba; Jean marca na Agenda (com cartão; falta o dono reconectar); projeto com "jean": false fica fora da Jean (Nova Era).
   20/12: chamada pelo nome com resposta falada ("Oi?" quando é só o nome, "Certo, já vejo" com o pedido), frases guardadas no aparelho para tocar na hora.
   21/12: continuar a conversa sem o nome, timer e cronômetro, parar a fala, listas (Telegram com botões), resumo da semana só quando pedido, mudar/desmarcar compromissos com cartão (migrations 0051-0052).
   21/12: pesquisa na internet, foto pelo Telegram, não perturbe, avisos do Cortex só na tela (sem fala), caderno de ideias (migration 0053) e quadro noturno no tablet.
   21/12: visual novo - conversa no meio e coluna "Agora" (clima, timers, hoje, lembretes, Cortex) com a esfera de presença; cores grafite/ouro/fogo; aba Ajustes no Pulso; lista agrupada por dia.
   23/12: Jean que não desiste - Gemini sobrecarregado (503) é tentado de novo com espera; no Telegram o pedido fica guardado e o despertador responde depois (botão "Tentar agora"); cota do dia diz a hora de volta.
   23/12: lembrar de conversas antigas ("o que eu falei sobre X semana passada?") com travas do plano grátis: até 5000 falas lidas por busca, 40 buscas por dia, só conversas salvas (migration 0056, índice).
   23/12: Financeiro dentro da Jean (/financeiro): contas por dia de pagamento, cartões com prévia da fatura, guardado e meta, parcelados, combinados, chaves Pix só na página; a Jean lança com cartão (atalhos sem Gemini); migration 0057.
   23/12: Financeiro com mês aberto - dezembro fechado (tudo pago), lançamentos vão para janeiro; botão "Fechar mês" e "Reabrir" (migration 0058).
   28/12: Financeiro - assinaturas (cadastro, totais por mês/ano, quanto da fatura é assinatura, "parece assinatura"), avisos no Telegram (vencimento com "Paguei", pedido dos saldos, desafio na sexta), resumo ao fechar o mês, meta de guardar do mês (guardar ou investir, com aviso dia 25; nasceu semanal e virou mensal a pedido do dono, migration 0060) e cópia de segurança em Pulso › Ajustes (migration 0059).
   28/12: agente pessoal e da casa - cenas, TV e ar pelo controle infravermelho, chegar/sair de casa pela localização do Telegram, previsão só quando ele pergunta, datas (prazos e aniversários), cobrar o combinado, rotina que insiste (remédio), cardápio e hábitos; aba "Dia a dia" no Pulso (migration 0061). Aparelhos Smart Life e o controle IR o dono ainda vai comprar.
   29/12: avaliação do OpenJarvis e do Kokoro (Kokoro fora, decisão do dono); voz que não troca no meio; escudo contra instruções escondidas, filtro de CPF/cartão/senha antes do Gemini, "Para onde vão os seus dados", "Sempre pode" e passos ao vivo.
   29/12: Treinos (/treinos) - academia e calistenia em casa separadas, plano da semana montado por regras (sem IA) a partir do perfil, biblioteca de 79 exercícios com músculos e passo a passo, relógio do circuito, registro de séries com sugestão de carga, peso e progresso; a Jean consulta e registra (migration 0062).
   29/12: Treinos em sequência - o plano anda pelos treinos feitos, não pelo dia da semana (peito e tríceps → costas e bíceps → pernas e ombros, a divisão do dono, com antebraço encaixado); faltou um dia, o próximo continua (migration 0063).
   30/12: Treinos - desenhos livres dos exercícios (Everkinetic/wger, CC BY-SA 3.0, início e fim) em 20 dos 83, na ficha e no cartão do Hoje.
   30/12: visual estilo Jarvis - três temas, esfera de partículas que vira o assunto, painéis na resposta, "bom dia" em tela cheia, corpo holográfico, mapa dos projetos e sons; conserto do botão "J"/Ctrl+K (janela vazia desde 24/11). Guardadas: gestos pela webcam e holograma de acrílico.
   01/01/2027: Financeiro - gastos avulsos fora das contas fixas (só em "Gastos do mês") e botão "Editar contas" nas colunas do salário e do adiantamento.
   01/01/2027: Financeiro - gasto no Pix/débito pergunta a conta e desconta do saldo; no cartão, soma na fatura (tela, Jean e Telegram; migration 0066).
   01/01/2027: Financeiro - marcar conta fixa ou fatura como paga também pergunta a conta e desconta do saldo (migration 0067).
   Estado e decisões em `projetos/jean/PROJETO.md`.

10. 🟡 **Cortex (14/11): central de cortes, em `/cortex`.** Sucessor da ideia do ClipStudio, refeito:
   a nuvem (Cloudflare pessoal) guarda link, transcrição, roteiro e estado; o PC do dono só
   busca texto/áudio leve e baixa os minutos marcados (yt-dlp) para o Movavi. Etapa 1 pronta
   (cartão no hub, tabelas `cortex_*` na migration 0006, quadro de 7 colunas, linha do tempo,
   corte manual, triagem). Etapa 2 no ar: agente do PC (`cortex-agente.mjs`, Node sem
   dependências) conectado pela tela Cortex › PCs, um por máquina (casa e trabalho). A porta da
   API ganhou `/api/p/<slug>/maquina/...` (sem sessão; o projeto confere a chave). `GROQ_API_KEY`
   gravada (14/11). Etapa 3 (roteiro) com o Gemini GRÁTIS (chave da Jean), puxada pelo agente 1.3.0.
   15/11: download com % e vigia de travamento, tempo ajustável na triagem, qualidade medida,
   "aprovar sem baixar" (longos, baixados por fora), "Concluir vídeo" e tempo do gancho
   (agente 1.6.0). 16/11: analisar só um trecho ("a partir de 3 h"), agente 1.7.0. 18/11: live da Kick
   ainda rolando (link do canal) e "Puxar o resto", agente 1.8.0. 18/11: puxar aos poucos,
   pasta por PC na tela PCs, ficha .txt no "sem baixar" (1.9.0). 19/11: layouts verticais 9:16
   dos curtos (tela Layouts; o PC gera o 1080x1920 com FFmpeg), agente 2.0.0. 19/11: foto de cada curto + cena
   detectada pelo Gemini (full cam / jogo com webcam / só o jogo) escolhendo o layout, agente 2.1.0;
   depósito R2 `lab-hub-arquivos` criado pelo dono e ligado (binding `ARQUIVOS`).
   19/11: legenda automática estilo Shorts gravada no vertical (Whisper da Groq palavra a
   palavra), agente 2.2.0; 2.3.0: legenda em português e só no vertical (Shorts); 2.4.0: legenda revisada no painel antes de baixar; 2.5.0: buracos da legenda refeitos, padrão de títulos/descrições/tags do canal e contexto da live; 2.6.0: logo do canal nos curtos e hashtags na ficha; 20/11: índices da fila (a página parou por estourar o limite diário de leituras do D1) e 2.7.0: legenda sem frase inventada em gameplay; 21/11: novo padrão editorial dos títulos, usando o contexto da live inteira (2.7.2), e categoria + nota por critérios em cada corte; 22/11: fila com prioridade, PC adianta outras tarefas na espera da Groq (2.8.0) e legenda da Kick em vídeo gravado (2.9.0); 23/11: curto começa no gancho (texto em blocos de 10 s, aviso "começa frio" e botão "Começar no gancho") e títulos pelo público do canal (Coringa na frente; outro criador, a situação); 24/11: longos escolhidos pelos picos da live e envio dos Shorts ao YouTube pelo PC (agente 3.0.0, token só no PC; falta o dono conectar). 27/11: ideias de um projeto de cortes estudado: picos de volume e de chat da Kick guiando a IA, regras novas (fala de personagem do jogo, barulho sem reação), curto colado na fala e correções de nomes por canal (agente 3.1.0, migration 0025); layout "Horizontal inteiro" nos Shorts (agente 3.2.0, migration 0026); 29/11: aviso de troca de cena dentro do curto (agente 3.3.0, migration 0027); 04/12: abertura automática dos longos e envio deles ao YouTube (agente 3.4.0, migration 0028); títulos com gatilho de clique, cortes engraçados com a reação inteira e assinatura do canal nos Shorts (opção A, agente 3.5.0, migration 0029); 05/12: identidade NoClipz animada (Grafite, peças combináveis, feitas com o HyperFrames; agente 3.6.0, migration 0030); 10/12: perfis de criador e padrão de títulos/hashtags/tags de busca do nicho (migration 0032); quem fala em cada curto, separado pelo áudio (agente 3.7.0, migration 0033); 11/12: publicações agendadas e espaçadas, títulos variados no canal e retenção dos longos (agente 3.8.0, migration 0034); edição dinâmica dos longos: sons nas transições (biblioteca própria), corte do "sem sinal", marca d'água a cada 5 min e "curta e se inscreva" (agente 3.9.2, migration 0035); conferência gancho x título dos longos (pico medido, título sobre ele, história no 1º minuto; migration 0036); Elenco: ficha de cada pessoa que aparece nas lives com apelidos, erros da transcrição e amostra de voz que a IA usa para reconhecer quem fala (migration 0037); foto do rosto (só para o dono), lista de vozes sem nome e fichas do Gabe Peixe, Brabox e Allan Stag (migration 0038); Elenco unificado em Criadores: todos são criadores, um é o foco do canal (hoje o Coringa) e cada live segue o perfil do criador dela (migration 0039); 12/12: títulos sem bordão repetido ("não tankou" saía em quase todo corte): gíria só quando cabe e expressões gastas do canal proibidas e conferidas pelo código; enquadramento livre no "Horizontal inteiro" (zoom na área escolhida, agente 3.10.0); Shorts no formato que alcança: título de reação com emoji e hashtags de quem aparece, frase do momento fixa na tela e créditos dos criadores (agente 3.11.0, migration 0040); "Link live" na ficha do criador para os créditos (migration 0041); 13/12: tags e hashtags que o dono acrescenta não somem mais ao salvar, e longo com marca d'água pede H.264 (o aviso voltava a cada "Baixar de novo"), com a data do último download na gaveta (agente 3.12.0, migration 0042); a conferência da marca d'água comparava imagem com áudio e falhava sempre (agente 3.12.1). 14/12: roteiro parado no mesmo trecho com a cota DIÁRIA do Gemini esgotada: agora espera a virada (~05:02) e mostra "trecho X de N · volta ~HH:MM" (agente 3.12.2). Texto parado horas em "limite da Groq (parte 1/6)": o áudio passa a ir em pedaços de 10 min e, com a Groq sem cota, o Gemini transcreve o pedaço (agente 3.12.3). Gemini divide o texto com a Groq (assume a partir de 60% da cota dela) e painel "Cotas IA" com o uso da Groq e do Gemini e quando volta (agente 3.13.0, migration 0043). 16/12: o texto não fechava quando o último pedaço ia pelo Gemini (o banco recusava a origem "gemini"); corrigido, e o PC agora retoma de onde parou e não cai no corte de 100 s da Cloudflare (agente 3.14.0, migration 0045). 21/12: revisão de interface com as skills (12 correções de acessibilidade e celular, visual igual). Arquitetura,
   modelo de dados e próximos passos em `projetos/cortex/PROJETO.md`.

11. 🟡 **Nova Era Barbershop (14/12): site de uma barbearia, em `/nova-era`.** Criado pelo
   `novo-projeto.mjs` (slug `nova-era-barbershop`, tabelas `nova_era_barbershop_*`): cartão no
   hub com esquema próprio (poste de barbeiro, tesoura e pente; `ESQUEMAS` no hub.js). 14/12: primeira versão do site
   no ar (American barbershop, creme/preto com acento do poste; agendar pelo WhatsApp). Ideia e objetivo provisórios, escritos por Claude a partir de "site de uma
   barbearia"; o dono ajusta. Títulos com palavra de 10+ letras ganharam fonte menor no
   cartão (`titulo-longo`). 21/12: revisão com as skills de interface (8 correções de
   acessibilidade e celular, visual igual). Estado e próximos passos em `projetos/nova-era-barbershop/PROJETO.md`.

12. 🟡 **Playhub (29/12): biblioteca única de jogos, em `/playhub`.** Nome do dono. Playnite no
   PC de casa (cada jogo abre e instala pelo launcher dele), Sunshine transmitindo pelo Fire TV
   Stick (Moonlight oficial) para o projetor ou a TV e a Jean comandando por uma ponte nossa (agente no modelo do Cortex; nenhuma
   senha ou passe de plataforma sai do PC). Criado pelo `novo-projeto.mjs` com esquema próprio
   no cartão (TV, sinal e controle). Análise de segurança do Playnite, Sunshine e PlayNite
   Watcher na ficha: `projetos/playhub/PROJETO.md`.
   29/12: integrações conferidas no Codeberg (mesmo autor do Playnite, MIT; Humble não é mais
   oficial) e etapa 1 da ponte pronta: extensão do Playnite, agente do PC 1.0.0, migration 0064,
   página com grade de capas e "Jogar no PC", comandos da Jean com cartão. Falta o primeiro
   teste no Windows do dono.
   30/12: visual de app de streaming (destaque com a arte do jogo, fileiras, Biblioteca à parte), extensão 1.2, agente 1.3.0, migration 0065.

## ClipStudio: arquivado em 15/10/2026

O dono pausou o projeto e pediu o hub limpo. Tudo saiu do código (tela, motor, ficha,
cartão, atalho `/clipstudio`, máscara `url` do `campos.js`, ícone/resumo do cartão).
Nada dele rodava na VPS (conferido: sem processo, sem pacote, sem arquivo fora do repo).

Fica guardado na tag **`arquivo/clipstudio`** (tela + motor Python até a transcrição, e a
ficha com as decisões). Para recuperar:
`git checkout arquivo/clipstudio -- projetos/clipstudio public/projetos/clipstudio`.

Lição: o motor exigia uma máquina ligada (o PC do dono), e o dono quer tudo acessível pela
web sem depender de máquina de ninguém. Se voltar, decidir antes onde o motor mora
(VPS pessoal do dono era a recomendação).

## Por quê

- **Duas pastas por projeto (tela e servidor), não uma:** o que está em `public/` é
  publicado como arquivo aberto; código de servidor ali ficaria exposto. Com o slug no nome
  das duas, continua sendo um projeto, um lugar.
- **Lista em json estático, não no banco:** criar projeto é criar código (pastas), então o
  registro anda junto com o código no Git, e o hub funciona sem banco e sem login.
- **Projeto não carrega o CSS do hub:** é o que permite migrar copiando a pasta, sem
  arrastar dependência.
