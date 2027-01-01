# Jean

Projeto do Lab Hub (slug `jean`), criado em 13/11/2026.

## Ideia

Assistente pessoal e orquestradora do Lab Hub: conversa por texto e voz, no PC e no
celular, e enxerga o estado de todos os projetos do hub. O nome é referência a Jean Grey
(X-Men) e se pronuncia em inglês, /dʒiːn/ ("Djin"), nunca "Jã".

## Objetivo

Validar a ideia **de graça** e só depois decidir se vale pagar por algo melhor.

## Fase

Beta.

## Onde mora (e só aqui)

| O quê | Onde |
| --- | --- |
| Tela | `public/projetos/jean/` (atalho `/jean`) |
| Servidor (rotas `/api/p/jean/...`) | `projetos/jean/api.js` (rotas), `motor.js` (Gemini), `personalidade.js` (quem a Jean é), `contexto.js` (o que ela enxerga), `ferramentas.js` (consultas e propostas), `missoes.js` (missões: plano, etapas, uso do dia), `lembretes.js` (lembretes simples), `monitor.js` (Monitor), `telegram.js` (Telegram); tela da escuta em `public/projetos/jean/escuta.js` + `escuta/` |
| Retrato dos projetos | `projetos/jean/contexto-gerado.js`, GERADO por `scripts/jean-contexto.mjs` (roda no deploy) |
| Tabelas | prefixo `jean_`, migrations `0005_jean_base.sql`, `0012_jean_google.sql`, `0044_jean_missoes.sql`, `0046_jean_lembretes.sql`, `0047_jean_conversa_rapida.sql` |
| Esta ficha | `projetos/jean/PROJETO.md` |

Login: é o do hub (`/entrar/`, rotas em `app/rotas/sessao.js`). A Jean foi o primeiro
projeto a precisar dele.

## Decisões

- ⏳ **ALTERNATIVA GUARDADA PARA O FUTURO (pedido do dono em 14/11/2026: "deixe registrado
  para no futuro lembrarmos dessa opção"). Opção B - a Jean grava as tarefas no
  repositório:** ao confirmar um cartão de tarefa/nota, a Jean escreve num arquivo do
  projeto no GitHub (ex.: `projetos/<slug>/TAREFAS-JEAN.md`), e o Claude Code, ao puxar o
  repositório e perguntar "onde paramos", já vê sem ninguém colar nada. Custo: grátis, mas
  exige um **token do GitHub (fine-grained, só o repo `lab-hub`, permissão Contents)**
  criado pelo dono e gravado como secret do Pages; e cada confirmação vira um commit, que
  dispara uma publicação. **Hoje vale a opção A** (botão "Copiar para o Claude"). Voltar a
  oferecer a B se colar ficar trabalhoso.

- **13/11 - Tudo grátis na fase BETA (pedido do dono):** *"no momento a ideia não é gastos a
  não ser que lá na frente pareça valer a pena"*. Consequência:
  - **Cérebro = Gemini no plano gratuito** (chave do Google AI Studio). Faz texto, áudio,
    imagem e chamada de ferramenta. O Claude **não tem plano grátis** (cada mensagem é
    cobrada), então fica para depois, se valer a pena. O servidor fala com o "motor" por uma
    função só, para trocar de Gemini para Claude sem mexer na tela.
  - **Voz da resposta = voz do próprio navegador** (grátis). No texto falado, "Jean" vira
    "Djin" para nunca sair "Jã".
  - **Gravação = gravador do navegador**; o áudio vai para o Gemini, que transcreve e
    percebe o tom.
  - ⚠️ **No plano grátis o Google pode usar o conteúdo para melhorar os produtos dele.** Não
    mandar à Jean senha, documento pessoal ou dado de cliente enquanto estiver no grátis.
  - ⚠️ Plano grátis tem limite de mensagens por minuto e por dia. Ao bater, a Jean avisa e
    pede para esperar (não quebra).
- **13/11 - A Jean é a única exceção à regra "projeto não lê nada de outro":** ela lê a
  **ficha** (`PROJETO.md`) e o **cartão** (`projetos.json`) de cada projeto, nunca as
  tabelas deles. Ela não vê o código-fonte dos projetos (no ar não existe arquivo).
- **13/11 - Login obrigatório:** conversa e memória são pessoais. A vitrine do hub
  continua aberta.
- **13/11 - Ações só com confirmação:** a Jean propõe (nota, tarefa, memória, troca de
  fase) e um cartão "Confirmar / Recusar" decide. Troca de fase no MVP é **sugestão**: a
  fase mora no `projetos.json`, que muda por commit.
- **13/11 - Anexos não ficam guardados no MVP:** vão direto ao modelo; a conversa guarda só
  o nome. Guardar exige R2 na conta do dono (depois).
- **Painel global (Ctrl+K):** arquivo da base `/jean-painel.js`, carregado com uma linha
  pelo hub e pelas telas dos projetos no mesmo domínio. Se faltar, nada quebra. O
  Cyberidle mora em outro domínio: lá entra só um botão que abre `/jean?de=cyberidle`.

## Estado

- 🟢 **Etapa 1 (13/11):** login do hub (entrar, sair, definir acesso no primeiro login,
  trava de 5 erros em 15 min), projeto criado, tabelas `jean_*`, atalho `/jean`, casca da
  tela (lateral de conversas, saudação com o nome, caixa de mensagem ainda desligada).
  Conferido em teste local e em print no PC (1280, claro e escuro) e no celular (390).

- 🟢 **Etapa 2 (13/11):** conversa por texto com o Gemini grátis, resposta aparecendo aos
  poucos (streaming), botão Parar, "Tentar de novo" quando falha, lista de conversas com
  busca (título e falas), fixar, renomear e excluir (com confirmação). Endereço guarda a
  conversa aberta (`?c=<id>`). No PC Enter envia; no celular Enter quebra linha.
  Chave `GEMINI_API_KEY` gravada pelo dono no Pages em 13/11.
  Conferido aqui só com o **modo simulado** e com respostas falsas do Google (chave
  recusada, limite com troca para o reserva, resposta normal): a primeira conversa real é
  no ar.
  - Modelos: `gemini-3.8-flash`, reserva `gemini-3.5-flash-lite` (tabela de preços do
    Google, 13/11: ambos com plano grátis). Trocáveis pelas variáveis `JEAN_MODELO` e
    `JEAN_MODELO_RESERVA` no Pages, sem código.
  - Lição do teste: escrever no streaming SEM esperar a escrita. Esperando, se a tela fecha
    no meio o servidor trava e a resposta não é gravada.
  - O texto da conversa não usa a máscara de MAIÚSCULAS da casa: é conversa, não cadastro.

- 🟢 **Etapa 3 (13/11):** a Jean enxerga o Lab Hub e propõe ações.
  - **Contexto a cada mensagem** (`contexto.js`): cartão de cada projeto, começo da seção
    Estado e o Próximo passo da ficha, tarefas abertas, notas recentes, memórias do dono e
    de qual projeto ela foi chamada (`?de=<slug>`, aparece como etiqueta "em ..." no topo).
  - As fichas entram no código do servidor na publicação (`scripts/jean-contexto.mjs`,
    passo "Gerar o contexto da Jean" no deploy). O próprio hub entra como projeto "hub"
    (PROJETO.md + ESTADO.md). Ficha inteira só pela ferramenta `ler_ficha` (a do Cyberidle
    tem ~30 mil caracteres; ir inteira em toda mensagem gastaria a cota grátis à toa).
  - **Consultas** (rodam na hora): `ler_ficha`, `listar_pendencias`, `buscar_conversas`,
    `ler_conversa`.
  - **Propostas** (cartão Confirmar / Recusar; nada grava sem confirmar): `criar_nota`,
    `criar_tarefa`, `concluir_tarefa`, `lembrar`, `esquecer`, `sugerir_fase` (vira tarefa).
    Confirmar é auditado. O cartão continua na conversa depois de recarregar.
  - **Pulso do Lab Hub** (botão no topo): por projeto, fase, próximo passo, tarefas
    (marcar feita, excluir) e notas (excluir); aba Memórias (excluir). Exclusão confirma.
  - Lição: o Gemini 3 assina as chamadas de ferramenta (`thoughtSignature`); as partes da
    resposta voltam ao modelo exatamente como vieram, e a conversa fica no mesmo modelo
    depois da primeira resposta (a assinatura é dele).
  - Conferido aqui com o modo simulado (propostas, confirmar, recusar, decidir duas vezes
    recusado, painel, recarregar) e com um Google de mentira (ferramenta, depois texto). A
    primeira conversa real com ferramentas é no ar.

- 🟡 **14/11 - Erro 524 no primeiro teste real da etapa 3** (pedido "próximo passo do
  Cyberidle + crie uma tarefa"): o Gemini passou de 100 s calado antes da primeira palavra
  (pensando sobre a ficha grande) e a Cloudflare cortou. Corrigido: pensamento curto
  (`thinkingLevel` LOW, trocável pela variável `JEAN_PENSAMENTO`), `includeThoughts` para o
  resumo do pensamento ir chegando (não aparece na tela), 524/504 caem para o modelo
  reserva, `ler_ficha` limitada a 12 mil caracteres e sinal de vida a cada 15 s na conexão
  com a tela. Se o Google recusar o nível de pensamento, o motor tenta sem ele. Testado
  com Google de mentira (5 cenários); falta o dono repetir o pedido no ar.

- 🟢 **14/11 - "Ler só o que foi feito por último" (ideia do dono):** a ficha deixou de ir
  inteira. O gerador quebra a seção Estado em registros datados e ordena pela DATA (as
  fichas não estão em ordem: no Cyberidle o 31/10 era o 2º registro, então "o começo do
  Estado" que a Jean recebia não era o mais novo). Cada projeto ganha: `estado` (últimos
  registros, ~1.200 caracteres, vai em toda mensagem), `recente` (~3.500, padrão do
  `ler_ficha`), `pendencias` (linhas com 🟡/🔴, pendente, falta, limite, conhecido, a rever)
  e `ultima_atualizacao`. A ficha completa só com `ler_ficha(parte: "completa")`.
  - Vale para as fichas que seguem o padrão de registro com data no começo
    (`**DD/MM/AAAA - ...**` ou `- DD/MM ...`). Registro sem data não entra no "último".

- 🟡 **14/11 - 2º erro 524 (ainda com a ficha de 12 mil caracteres):** veio do
  `gemini-3.8-flash` sem tentar o reserva. Causa: depois da 1ª rodada (a Jean pede a
  ficha) o motor fica preso ao mesmo modelo por causa das assinaturas, e a 2ª rodada, já
  com a ficha dentro, passou de 100 s sem plano B. Agora essas rodadas tentam o mesmo
  modelo 2 vezes, e a mensagem de erro traz rodada e segundos (para medir, não adivinhar).

- 🟢 **14/11 - O 524 sumiu no ar** (com a ficha resumida, a resposta chegou).
- 🟡 **14/11 - Proposta anunciada sem cartão:** a Jean escreveu "preparei uma tarefa,
  confirme no cartão" sem chamar `criar_tarefa`; nada foi criado. Agora: (1) a
  instrução diz que propor = chamar a ferramenta; (2) o servidor confere: se o texto
  anuncia proposta/cartão e nenhuma ferramenta de proposta foi chamada no turno, faz mais
  uma chamada com `toolConfig.functionCallingConfig.mode = "ANY"` (o Gemini é obrigado a
  chamar uma das propostas) e o cartão aparece; se mesmo assim falhar, avisa na própria
  resposta para pedir de novo. Testado com Google de mentira (4 cenários).

- 🟢 **14/11 - Cartão funcionou no ar** (dono confirmou a tarefa do Cyberidle).
- 🟢 **14/11 - Pulso:** a caixinha de tarefa virou botão "Concluir / Reabrir" (o dono marcou
  a caixinha achando que era "aprovar" e a tarefa foi dada como feita) e os links "Abrir
  ..." abrem em outra aba (pedido do dono).
- 🟢 **14/11 - Tarefas da Jean → Claude Code: opção A (escolha do dono).** As tarefas moram
  só no banco (D1) e o Claude Code lê a ficha no repositório, então não se encontram
  sozinhas. No Pulso, cada projeto com tarefa aberta ou nota tem o botão **"Copiar para o
  Claude"**: copia um texto que começa com a etiqueta do projeto (`[Cyberidle]`, `[Hub]`),
  lista tarefas abertas e notas e pede para registrar na ficha. O dono cola na conversa do
  projeto no Claude Code. Se o navegador não deixar copiar, abre uma janela com o texto.

- 🟢 **14/11 - Etapa 5 (antes da 4, a pedido do dono): a Jean em qualquer tela.**
  `public/jean-painel.js` (base, como `navegador.js`): botão "J" flutuante + **Ctrl+K**
  (Cmd+K no Mac) abrem a Jean num painel lateral por cima da página; Esc, X ou Ctrl+K
  fecham; a conversa continua ao reabrir. A Jean é a própria página
  `/projetos/jean/?embutido=1&de=<projeto>&pagina=<caminho - título>` num iframe (modo
  `compacto`: lista de conversas em gaveta, etiqueta "em ..." visível). Ela recebe de
  qual projeto e de qual página foi chamada. Carregado no hub (`public/index.html`) e no
  modelo de projeto novo (`scripts/modelo-projeto/tela/index.html`). Não aparece na
  própria Jean. Conferido em print no PC e no celular.
  - ⏳ **Pendente: botão da Jean no Cyberidle** (outro domínio, `cyberidle-game.pages.dev`:
    lá o painel não serve, seria um botão abrindo `/jean?de=cyberidle`). O dono pediu para
    **não mexer no Cyberidle agora** (14/11).

- 🟢 **14/11 - Etapa 4: voz (pedido do dono, "100% gratuito").** Três modos:
  - **A - Ditado e conversa por voz:** reconhecimento de fala do próprio navegador
    (Chrome, Edge, Safari; o Firefox não tem, e os botões somem lá). Microfone ao lado da
    caixa de texto preenche enquanto fala. Botão de ondas no topo = **conversa por voz
    (mãos livres)**: ouve, envia sozinho após 1,3 s de silêncio, a Jean responde falando e
    volta a ouvir; Esc ou "Encerrar" param. "Djin/Gin/Jim" no começo da fala vira "Jean".
  - **B - Áudio gravado:** botão vermelho grava (tempo, onda, pausar, cancelar, enviar;
    até 10 min). O áudio vai **cru** para `POST /api/p/jean/audio` (dados na URL); o Gemini
    ouve, transcreve e percebe o tom; a transcrição entra na conversa marcada "🎤 por
    áudio" e o tom vai para a Jean só naquele turno. **O áudio não é guardado.**
  - **C - Jean falando:** botão de alto-falante no topo = voz automática (lembrada no
    aparelho); "Ouvir/Parar" em cada resposta. A tela limpa o Markdown (código longo →
    "Enviei o código na tela", links → "o link está na tela") e o servidor troca "Jean"
    por "Djin" **só no que é falado**. Voz: **TTS oficial do Gemini** (`gemini-3.8-flash-tts`,
    reserva `gemini-3.8-flash-lite-tts`, voz `Kore`; trocáveis por `JEAN_MODELO_VOZ`,
    `JEAN_MODELO_VOZ_RESERVA`, `JEAN_VOZ`), pela API Interactions em streaming; o servidor
    repassa o fluxo do Google sem abrir e a tela toca os pedaços (PCM 24 kHz). Se falhar
    (limite do plano grátis, por exemplo), cai sozinha na **voz do navegador**. Quando a
    resposta vai ser falada, a Jean é instruída a responder curto.
  - **Por que não edge-tts (pedido original do dono):** não é API oficial (imita o Edge e
    contorna a trava Sec-MS-GEC que a Microsoft criou contra esse uso), quebra quando ela
    muda a trava, a biblioteca é AGPL e exige Node, que o Pages não tem (e a regra do dono
    é nada na VPS). O TTS do Gemini é oficial, grátis e usa a mesma chave.
  - Conferido aqui com modo simulado, microfone falso, reconhecimento de fala imitado e
    voz do Google imitada (ciclo completo da conversa por voz, gravação, Ouvir/Parar,
    recarregar). **Falta o teste real no ar**, principalmente: o formato exato do
    streaming de voz do Google (a tela procura o áudio em qualquer lugar do evento) e o
    limite diário do TTS grátis (não publicado na página de preços).

- 🟢 **14/11 - Voz confirmada no ar pelo dono:** conversa por voz no celular, a Jean
  respondeu falando com "Voz: Gemini (gemini-3.8-flash-tts)". O streaming de voz do
  Google foi lido certo (não precisou da reserva do navegador).

- 🟢 **14/11 - Ditado duplicando palavras no celular (print do dono):** "Jean dim dim dim
  ... o que que ficou faltando dim o que que ficou faltando no projeto...". Causa: o
  Chrome do Android reenvia a frase inteira a cada pedaço e o código somava os pedaços.
  Corrigido em `voz.js`: o texto é remontado do zero a cada evento; pedaço que repete o
  anterior com mais palavras (ou corrigindo a última) substitui em vez de somar; palavra
  repetida 3+ vezes seguidas vira uma; no Android a escuta é por frase (o modo contínuo
  é o que dá problema lá) e o ditado religa sozinho até você parar. Correções de nomes:
  Djin/Gin/Jim/Dim no começo → "Jean", "Cyber Idol/ido/idle" → "Cyberidle", "Lab Rub" →
  "Lab Hub". No áudio gravado (Gemini), a transcrição recebe a lista de nomes do hub.
  Testado com a sequência exata do print. Falta o dono repetir no celular.

- 🟢 **14/11 - Conversa por voz ficou "Pensando..." sem fim** (a transcrição já saiu
  certa). Sem acesso aos registros do servidor (conta Cloudflare do dono), a causa exata
  não foi medida: a conexão ficou aberta sem terminar e nada desistia. Agora há prazo em
  tudo: servidor espera o Gemini começar no máximo 90 s e, no meio da resposta, 60 s sem
  nada (também na transcrição e na voz); a tela desiste com 75 s sem nenhum sinal (o
  servidor manda sinal a cada 15 s) ou 4 min no total, e mostra o motivo. A conversa por
  voz mostra os segundos ("Pensando... 12 s"). Testado: Google mudo no meio → erro em
  60 s; caminho normal intacto. **Dono repetiu no celular e deu certo** (transcrição sem
  repetição e resposta falada).

- 🟡 **14/11 - No PC a voz "não registrou nenhuma transcrição"** (no celular funciona).
  Navegador do dono não informado. Causas prováveis: navegador sem o serviço de
  reconhecimento (Brave, Opera), microfone padrão do navegador diferente do configurado,
  e o erro "não ouvi nada" que sumia calado. Feito: (1) toda falha de escuta vira
  mensagem com o que fazer; (2) janela **Microfone** (na conversa por voz): escolher o
  microfone (gravar e ouvir pelo Gemini), medidor de volume ao vivo, e escolher como a
  conversa por voz ouve - **Navegador** (texto ao vivo, microfone padrão do navegador) ou
  **Gemini** (grava, percebe quando você parou de falar pelo volume e o Gemini
  transcreve; qualquer navegador, microfone escolhido); (3) se o reconhecimento do
  navegador falhar por serviço indisponível, a conversa passa sozinha a ouvir pelo
  Gemini. Preferências lembradas no aparelho. Testado com microfone falso e com
  reconhecimento que falha como no Brave. **Dono confirmou que funciona no PC** (14/11).

- 🟢 **14/11 - Conversa por voz pelo Gemini lenta no PC** ("tanto para entender que
  terminei de falar quanto para ela responder"). Feito: (1) fim da fala detectado com
  0,75 s de silêncio (era 1,3 s), com histerese, e "Pensando..." aparece na hora; (2) o
  ruído do ambiente agora é o menor volume do último 1,5 s, com teto (antes era medido só
  no começo: quem começava falando logo, ou com a voz da Jean ainda saindo da caixa, ficava
  "Não ouvi nada"); (3) transcrição pelo `gemini-3.5-flash-lite` com pensamento MINIMAL
  (era o modelo principal com pensamento padrão; trocável por `JEAN_MODELO_TRANSCRICAO`);
  (4) resposta que vai ser falada usa pensamento MINIMAL (`JEAN_PENSAMENTO_VOZ`); (5) a
  conversa por voz mostra os tempos de cada etapa (transcrição, 1ª palavra, resposta
  completa, voz começou, total, ferramentas consultadas) para medir no aparelho real.
  Aqui (máquina fraca) o envio sai 1,3-1,6 s após o fim da fala. Próxima melhora possível,
  se os tempos mostrarem que vale: começar a falar a primeira frase antes da resposta
  terminar.

- 🟢 **14/11 - Voz no PC, 3 problemas no teste do dono:** (a) modo **Navegador** parado
  em "Ouvindo..." sem transcrever nada nem dar erro; (b) modo **Gemini** cortou "Jean,
  [pausa] que horas são?" no "Jean" (a Jean respondeu "Oi Matheus, tô por aqui...") -
  causado pelo ajuste de 0,75 s de silêncio feito minutos antes; (c) mais de 80 s até
  responder. Feito: (a) vigia no modo Navegador mede o microfone em paralelo; se há voz e
  o navegador não escreve nada em 2,5 s, troca para o Gemini e guarda a escolha; 10 s sem
  nada → avisa; (b) silêncio exigido depende do que já foi falado: até 1,5 s de voz (tipo
  só o nome) espera 1,8 s; depois, 1,1 s; histerese a 60%; limiar 0,10-0,22; (c) a
  conversa mostra a etapa ao vivo ("Transcrevendo... N s", "Pensando... N s",
  "Preparando a voz... N s"); a voz do Gemini tem 12 s para começar na tela (20 s no
  servidor), senão a voz do navegador assume. A causa dos 80 s não foi medida (sem
  registros do Pages aqui): suspeita principal é a voz do Gemini demorando (antes
  esperava até 45 s por modelo, 2 modelos). Testado com microfone sintético: pausa após o
  nome não corta; navegador mudo troca; voz travada cai na reserva.
  - **Confirmado pelo dono no PC:** entendeu a pergunta inteira; menos de 5 s em cada
    etapa (ouvir, pensar, falar).
  - Lição: encurtar a espera de silêncio quebra a pausa natural depois do nome. Medir
    com a frase real ("Jean, ... pergunta") antes de mexer nesse número.

- 🟢 **14/11 - Visual novo com a esfera (print de referência do dono).** Tema único
  escuro com laranja/dourado (Fênix) e ciano, fontes Chakra Petch e JetBrains Mono (as do
  hub, carregadas pela própria página). No centro, **a esfera é a Jean**: núcleo de fogo
  em redemoinho com dois anéis ciano, desenhada por código num canvas (`esfera.js`, sem
  imagem). Ela tem estados, mostrados também na etiqueta "JEAN ...": Em repouso, Ouvindo
  (pulsa com o volume do microfone), Pensando (gira rápido) e **Falando: pulsa e solta
  ondas no ritmo do volume real da voz** (medidor no `voz.js`, `VozJean.nivel()`; com a
  voz do navegador, que não deixa medir o som, ela imita o ritmo). Tela inicial: esfera
  grande; com mensagens ela encolhe para o alto; na conversa por voz cresce de novo.
  - **Conversa por voz agora na mesma tela** (pedido do dono): saiu a tela cheia separada;
    a esfera fica no alto, as falas aparecem na conversa e uma faixa embaixo mostra o
    estado, a transcrição, os tempos e os botões Microfone / Falar agora / Encerrar
    (Esc também encerra). A caixa de texto volta ao encerrar.
  - Aviso da fase beta virou uma faixa acima da caixa de texto, com X (lembrado no
    aparelho). Desenhos e textos de "painel" em volta da esfera são decorativos; o
    "SINAL DE VOZ" mostra o volume de verdade.
  - Conferido em print no PC (1280) e no celular (390): início, conversa, Jean falando
    (voz imitada, volume medido) e conversa por voz com microfone falso. Falta o dono
    ver no ar com a voz de verdade.

- 🟢 **14/11 - Logo da Jean (enviada pelo dono: escudo ciano com a esfera de fogo e a
  fênix).** Ícone da aba: `public/projetos/jean/icone-32.png`, `icone-192.png` e
  `icone-180.png` (Apple). No mesmo dia o dono pediu **sem o fundo em volta do escudo**:
  os ícones agora saem da versão recortada (transparente, escudo justo). No
  cartão do hub: versão recortada sem o fundo, `public/hub-cartoes/jean.webp` (320 px,
  38 KB), no lugar do esquema em linhas (`EMBLEMAS` no `hub.js`; acende com o mouse como os
  outros cartões).
  - Mesmo dia, pedido do dono: no cartão, a logo virou **planta** ("como um esboço, uma
    planta de arquitetura... tirar as cores e preenchimento, deixar apenas os rabiscos"):
    só traço ciano (contorno do escudo, espirais principais da esfera, fênix), marcas de
    canto, cota "Ø 48", chamadas NÚCLEO / ESCUDO / FÊNIX e legenda "J-01", no mesmo
    estilo e tamanho da planta do Cyberidle (`.emblema-jean`). Gerada por
    `_arquivos/Jean/logo-planta.py` a partir de `_arquivos/Jean/logo-recortada.png`
    (original em `logo-original.png`); o arquivo do cartão continua sendo
    `public/hub-cartoes/jean.webp`. O ícone da aba continua colorido.

- 🟢 **16/11 - Logo da Jean no lugar do "J"** (pedido do dono): botão flutuante do painel
  global (`public/jean-painel.js`, aparece no hub e no Cortex), emblema da saudação e
  avatar das respostas usam `icone-192.png`. Conferido em print no PC e no celular.

- 🟡 **16/11 - Agenda Google com lembretes por voz** (pedido do dono). A Jean lê a Agenda
  Google (SÓ LEITURA, escopo `calendar.readonly`) e avisa por voz dos compromissos.
  **Nada roda em segundo plano** (pedido do dono): os avisos existem enquanto a página da
  Jean está aberta (no tablet do setup, quase sempre). A tela busca os compromissos a cada
  5 min e confere a cada 15 s; a hora do aviso segue as **notificações de cada evento no
  Google** (ex.: 10 min antes; evento sem notificação = aviso na hora; dia inteiro não
  fala). O aviso é um cartão na mesma tela (Ouvir / OK) e a Jean fala ("Matheus, lembrete:
  Reunião com cliente começa em 10 minutos, às 14:39. Local: ...") com a esfera pulsando.
  Se ela estiver ocupada (respondendo, conversa por voz, gravando), espera ficar livre. O
  que já foi avisado fica lembrado no aparelho (recarregar não repete). Página aberta
  atrasada avisa uma vez só o aviso mais recente que venceu.
  - Onde: `projetos/jean/agenda.js` (OAuth, token cifrado, leitura dos eventos),
    rotas `/agenda...` no `api.js`, tabela `jean_google` (migration 0012), tela
    `public/projetos/jean/lembretes.js` e aba **Pulso › Agenda** (conectar, desconectar
    com confirmação, avisar por voz neste aparelho, manter a tela acesa, testar, lista dos
    próximos 8 dias). No painel de instrumentos, "PRÓXIMO" mostra o próximo compromisso.
  - A Jean também responde sobre a agenda: ferramenta `ver_agenda` ("o que tenho hoje?").
    Ela **não cria nem muda** eventos (pode ser uma etapa futura, com cartão de confirmação).
  - Segurança: o token de renovação do Google fica **cifrado** no banco (AES-GCM, chave
    derivada do `JEAN_GOOGLE_CLIENT_SECRET`); o pedido de conexão é assinado e amarrado ao
    usuário logado; desconectar revoga no Google e apaga; conectar e desconectar são
    auditados. Só são lidas as agendas marcadas como visíveis no Google Agenda; evento
    recusado ou cancelado não entra.
  - Navegador só toca som depois do primeiro toque: se a página abrir sozinha (tablet
    reiniciou), aparece "Toque aqui uma vez para a Jean poder falar os lembretes".
  - Testado aqui: servidor com banco temporário e Google de mentira (19 verificações:
    conectar, pedido adulterado ou de outro usuário recusado, token cifrado, renovação,
    acesso encerrado → "reconectar", desconectar com revogação, auditoria, sem segredos →
    "falta configurar"); tela no PC e no celular (cartão, voz, esfera, sem repetir ao
    recarregar, aba Agenda conectada e desconectada).
  - **⏳ Falta o dono (contas pessoais dele), uma vez só:**
    1. https://console.cloud.google.com → criar projeto (ex.: "Jean Lab Hub").
    2. APIs e serviços › Biblioteca → **Google Calendar API** → Ativar.
    3. Google Auth Platform (tela de consentimento OAuth) → Externo; nome "Jean"; e-mail
       dele. Em Público-alvo, adicionar o próprio Gmail como usuário de teste e depois
       **"Publicar app" (Em produção)**. Motivo: em modo Teste o Google encerra o acesso
       a cada 7 dias. Publicado sem verificação, o Google mostra "app não verificado" na
       hora de conectar (é o app dele mesmo: Avançado › Acessar Jean).
    4. Clientes → Criar cliente OAuth → **Aplicativo da Web** → URI de redirecionamento
       autorizado: `https://lab-hub-9uh.pages.dev/api/p/jean/agenda/volta`.
    5. Cloudflare › Pages › lab-hub › Configurações › Variáveis e segredos (Produção):
       `JEAN_GOOGLE_CLIENT_ID` e `JEAN_GOOGLE_CLIENT_SECRET` (tipo Segredo). Depois,
       Implantações › última › **Tentar novamente** (segredo só vale numa publicação nova).
    6. Na Jean: Pulso › Agenda › Conectar minha Agenda Google.
  - 16/11: dono fez os passos 1 a 5 (projeto no Google Cloud, Calendar API, consentimento,
    cliente OAuth e os dois segredos no Pages). Publicação nova disparada para os segredos
    valerem. Falta o passo 6 (conectar) e o primeiro lembrete real.

## Agente (estilo Muse) - pedido do dono em 14/12/2026

Opções escolhidas pelo dono: **1 Missões + 3 Telegram + 2 trabalhar com a página fechada**,
depois 4 (rotinas) e 8 (comandar os projetos). A 6 (Gmail) e a 7 (agente no PC) ficam para
depois, pelo risco. Ordem combinada: chave própria → Missões → Monitor → despertador →
Telegram → palavra de chamada "Jean" no tablet.

- **15/12: chave própria do Gemini.** O dono não quer a Jean e o Cortex na mesma cota. Ele
  criou a chave num projeto separado do Google e gravou `JEAN_GEMINI_API_KEY` no Pages. A
  Jean usa SÓ essa (`chaveDaJean` em `motor.js`), sem reserva na `GEMINI_API_KEY`, que
  ficou só do Cortex. De propósito: se a da Jean acabar, ela para, e o Cortex segue.
- **15/12: Missões (opção 1).** O dono dá um objetivo (Pulso › Missões › "Criar missão", ou
  na conversa: a Jean propõe com `propor_missao` e vira cartão). A Jean monta um plano de 2
  a 6 etapas e faz UMA etapa por vez, com as mesmas ferramentas da conversa. O que grava
  algo vira cartão dentro da missão, e ela espera o OK (selo dourado na aba e ponto no botão
  Pulso). No fim, escreve o resultado. Cancelar, tentar de novo (quando para com erro) e
  excluir (só missão parada, com confirmação).
  - Quem avança hoje: a própria página da Jean, enquanto está aberta (`/missoes/avancar`,
    no máximo 20 etapas seguidas por vez, com trava para duas abas não fazerem a mesma).
    Com a página fechada, quem vai avançar é o despertador (opção 2, próxima etapa).
  - Travas de consumo: teto de 120 pedidos ao Gemini por dia nas missões (ajustável no
    Monitor, que vem a seguir); limite do Google (429) espera 20 min; outro erro tenta 3
    vezes e para, mostrando o motivo.
  - A migration 0044 já traz as tabelas do Monitor: `jean_uso` (contadores do dia, horário
    de Brasília), `jean_config` (interruptor e teto) e `jean_eventos` (erros e marcos, 14 dias).
  - Testado aqui (modo simulado): criar, planejar, cartão recusado e confirmado, concluir,
    missão nascida de um cartão da conversa, texto curto recusado; tela no PC (1280) e no
    celular (390), sem erro no navegador.

- **17/12: avisos falados (pedido do dono).** "Prefiro que ela já fale quando tiver que
  falar e deixe uma notificação na tela". Todo aviso (lembrete da agenda e missão que pede
  OK, termina ou para com erro) agora FALA na hora e deixa um cartão que fica até o OK,
  mesmo recarregando a página (guardado no aparelho, até 10). O cartão diz "Falei às HH:MM"
  ou por que não falou. Antes, o cartão da agenda sumia 15 min depois do compromisso.
  - Som bloqueado pelo navegador (página aberta sem nenhum toque, ex.: tablet reiniciou):
    o cartão avisa e ela fala os pendentes no primeiro toque. Se em 15 s a voz não começou,
    o cartão troca "Falando..." por "o som parece bloqueado, toque na tela".
  - Missões: cada situação é avisada uma vez por aparelho; na primeira abertura, o que já
    existia fica marcado sem falar. Só a página da Jean avisa (no painel por cima de outra
    página, não, para não falar duas vezes). Botão "Ver missão" no cartão.
  - Testado aqui no PC (1280) e no celular (390): fala sozinha, cartão volta ao recarregar,
    OK tira, "Ver missão" abre a aba, vigia dos 15 s, sem erro no navegador.
  - Limite que continua: com a página fechada não há voz nem cartão; isso vem com o
    despertador + Telegram.

- **17/12: lembretes simples, estilo Alexa (pedido do dono).** "Jean, me lembre de pedir
  marmita às 11h", "daqui a 20 minutos...". Uma vez só, fora da Agenda Google. Ferramentas
  `criar_lembrete`, `listar_lembretes`, `cancelar_lembrete`; tabela `jean_lembretes`
  (migration 0046). Na hora, a página da Jean aberta fala e deixa o cartão até o OK. Se a
  página estava fechada, avisa ao abrir (até 12 h depois) com "Era para as HH:MM".
  - **Exceção à regra do cartão, decidida por Claude:** lembrete grava NA HORA, sem cartão
    de confirmação, porque o dono pediu com todas as letras e o lembrete é desfazível (ela
    confirma de boca o que entendeu; cancelar pela conversa ou no Pulso). Com cartão, a
    experiência "Alexa" não existiria. Se o dono preferir cartão, é só voltar.
  - Horário de Brasília calculado no servidor; horário já passado hoje vai para amanhã (e
    ela avisa). A instrução da Jean passou a ter a HORA atual, não só a data.
  - Dois aparelhos abertos (tablet e PC): só o primeiro que "pega" o lembrete no servidor
    fala; o outro não repete.
  - Lista, criar (texto + horário) e cancelar em Pulso › Agenda, no topo (vale com ou sem
    Agenda Google). A chave "Avisar por voz" e "Manter a tela acesa" foram para lá.
  - Testado aqui: pela conversa (modo simulado), disparo na hora no "tablet" com o PC aberto
    sem repetir, formulário, cancelar com confirmação, lembrete atrasado; PC e celular sem erro.
- **17/12: ditado do tablet duplicando a frase** ("me lembre de pedir marmita às 11:00 por
  favor me lembre de pedir marmita às 11:00 por favor"). O navegador reenviava a mesma frase
  com uma diferença pequena e a junção (`juntar` em `voz.js`) só descartava cópia idêntica.
  Agora frase quase igual à anterior (4+ palavras, 70% em comum, mesma primeira palavra)
  substitui em vez de somar. E o tablet no "modo computador" do Chrome (diz que é Linux)
  passa a ser tratado como Android (escuta por frase). Não deu para reproduzir no tablet
  real daqui: correção pelo comportamento conhecido; o dono confere.
- **17/12: conversa rápida** (pedido do dono: "coisas simples... não precisa salvar a
  conversa na lateral"). Conversa que nasce só para lembrete (criar, ver, cancelar) fica fora
  da lista lateral e é apagada depois de 24 h (o lembrete continua). Se seguir com outro
  assunto, vira conversa normal e aparece. Migration 0047 (`jean_conversas.rapida`).
- **17/12: lembrete das 11h ("pedir marmita") não tocou no tablet** (nem voz nem cartão).
  Sem acesso ao banco de produção daqui (de propósito), as causas prováveis pelo código:
  (1) o tablet estava com a página da Jean aberta desde ANTES da publicação dos lembretes, e
  a página velha não sabe conferi-los; (2) o Gemini mandar `em_minutos` vazio/0 junto com o
  horário dava erro e a Jean podia confirmar mesmo assim. Correções: o deploy gera
  `public/projetos/jean/versao.json` (não versionado) e a página confere a cada 10 min e ao
  voltar para ela; com versão nova e a Jean parada (sem texto no campo, sem voz, sem
  janela aberta), recarrega sozinha. Horário manda sobre `em_minutos`. A Jean só confirma
  com "lembrete_criado". No Pulso › Agenda: "Esta tela conferiu os lembretes às HH:MM ·
  versão X". A recarga automática só vale depois de o tablet carregar esta versão uma vez.
- **17/12 (2): o print do dono mostrou "0 ativos" e nenhum avisado: o lembrete nunca foi
  gravado, e a Jean não deu retorno nenhum** (o Gemini usou a ferramenta e terminou sem texto).
  Correções: (1) pedido simples de lembrete é reconhecido pelo servidor, SEM o Gemini
  (`entenderPedidoDeLembrete` em `projetos/jean/lembretes.js`): "me lembre/lembra/avisa de X
  às 11h/11:00/11hs/3 da tarde/onze e meia/meio-dia", "amanhã às 8h", "daqui a 20 minutos /
  meia hora"; frase dobrada do ditado vira uma; resposta fixa "Combinado: hoje às 11:00 eu te
  lembro de X." Mais rápido e sem gastar cota. Sem horário ou frase fora do padrão segue
  para o Gemini. (2) "às 3" sem "da tarde", com 3h já passada e 15h por vir, vira 15h (como a
  Alexa); horário já passado vai para amanhã e a resposta diz isso. (3) Resposta vazia do
  Gemini depois de ferramenta ganha texto de reserva montado pelo resultado da ferramenta.
  Testado aqui: frase dobrada, "daqui a 1 minuto" tocou e falou, conversa fora da lateral.
- **17/12: lembrete CONFIRMADO pelo dono no tablet** ("funcionou perfeitamente"): pediu pelo
  microfone, ela respondeu "Combinado", falou na hora e deixou o aviso na tela.
- **17/12: Monitor (item 1 da lista; dono: "pode seguir, vamos fazer o 1").** Aba Monitor no
  Pulso (`monitor.js`, rotas GET/PATCH `/monitor`): pedidos ao Gemini DA JEAN hoje por tipo
  (conversa, voz, transcrição, missões) e os resolvidos sem o Gemini (lembretes); recusas por
  limite (com "volta por volta das 05:00"); últimos 7 dias; missões (teto do dia com barra,
  em andamento, esperando OK, com erro, concluídas hoje, abertas) e o teto ajustável (10 a
  1000); interruptor "trabalhando sozinha" (vale quando o despertador existir); lembretes
  (próximo e a hora em que a tela conferiu); "O que aconteceu" (erros e marcos, 14 dias).
  Atualiza ao abrir, no botão e a cada 60 s só com a aba aberta. Contadores novos em
  `jean_uso`: gemini_conversa, gemini_voz, gemini_transcricao, comandos_diretos,
  gemini_limite; erros de conversa, voz e transcrição vão para `jean_eventos`. O Google não
  informa o saldo da cota grátis: o Monitor conta o que a Jean pediu. Testado no PC (1280),
  tablet (1024) e celular (390), sem erro.
- **17/12: Modo escuta - chamar pelo nome ("Jean, ...") sem tocar na tela** (dono: "pode
  seguir", depois do Monitor). Liga em Pulso › Agenda › "Chamar pelo nome"; ícone de ouvido
  no topo mostra o estado ("Diga Jean", "Pode falar", "Toque para ouvir", % do download).
  - **Ouvido local** (`public/projetos/jean/escuta.js`): Vosk (motor aberto, Apache 2.0,
    `escuta/vosk.js` do npm `vosk-browser` 0.0.8) com o modelo pequeno de português
    (vosk-model-small-pt-0.3). Roda no navegador: nada sai do aparelho até ouvir o nome.
    O modelo (32 MB) NÃO está no Git: o deploy baixa do site oficial, confere o sha256 e
    divide em 2 pedaços (`scripts/jean-escuta-modelo.mjs`; o Pages recusa arquivo acima de
    25 MiB). A tela baixa uma vez e guarda no aparelho (Cache API).
  - **Como acha o nome:** "Djin" sai como "gim" no modelo português. Escutar SÓ o nome deu
    65 alarmes falsos em 23 min de audiolivro (LibriVox, domínio público); com uma lista de
    palavras comuns competindo (`escuta/palavras.json`, 1.256 palavras) deu zero. Entender
    tudo (sem lista) também deu zero, mas gasta ~5x mais processador: descartado para ficar
    ligado o dia todo. Sensibilidade na tela: Alta (400 palavras, sem as parecidas com o
    nome), Normal (800 + parecidas), Baixa (todas). Medido em 38 min de fala: Alta = 7
    alarmes falsos, Normal (padrão) = 0.
  - **Segunda trava:** ouviu o nome, guarda o som de ~2 s antes até a pessoa parar de falar
    (WAV 16 kHz) e manda para `POST /chamada`; o Gemini transcreve e o servidor só devolve
    o pedido se o nome estiver lá (senão conta `escuta_descartada` e a tela ignora). O
    pedido (sem o "Jean,") vai como mensagem normal (lembrete direto, ferramentas etc.) e a
    resposta é falada. Só o nome: ela diz "Oi? Pode falar." e ouve o pedido sem o nome.
  - Enquanto a Jean pensa, fala, grava, dita ou conversa por voz, a escuta não conta (não
    ouve a própria voz). Só manda som ao motor quando há voz (economiza o tablet).
  - Monitor: linha "Chamadas pelo nome (atendidas · alarme falso descartado)".
  - Limites ditos ao dono: página aberta na frente, tela acesa, tablet na tomada; com TV ou
    barulho alto é pior que a Alexa. Se o Chrome pedir, um toque na tela religa a escuta
    depois que a página se atualiza sozinha.
  - Testado aqui (Chrome com microfone falso tocando o audiolivro): modelo carrega, ouve,
    não dispara em fala comum; pedido, alarme falso e "só o nome" pela tela; PC (1280) e
    celular (390) sem erro. FALTA: o dono testar a voz dele no tablet (não há gravação de
    "Djin" em português aqui) e ajustar a sensibilidade.
- **17/12: Telegram (dono: "gostei dessa ideia"; despertador fica por último).** Bot do dono
  (criado no @BotFather; segredo `TELEGRAM_BOT_TOKEN`, gravado por ele). `projetos/jean/telegram.js`.
  - O Telegram chama a Jean em `/api/p/jean/maquina/telegram` (porta sem sessão, a mesma do
    agente do Cortex): funciona com tablet e PC desligados. Conferência: cabeçalho
    `X-Telegram-Bot-Api-Secret-Token` = HMAC do token (nenhum segredo a mais).
  - Só a conversa do dono fala com a Jean: ligada por código de uso único (15 min) gerado em
    Pulso › Agenda › Telegram (botão abre o bot com o código pronto). Estranho recebe "assistente
    particular". Desligar (com confirmação) esquece a conversa e tira o webhook.
  - Texto e áudio (o Gemini ouve o áudio do Telegram). Mesma Jean da tela (ferramentas,
    lembrete direto, missões); propostas vêm com botões Confirmar/Recusar. A conversa do
    Telegram continua a mesma até 6 h parada; `/nova` começa outra. Aparece na lateral da tela.
  - Update repetido pelo Telegram é tratado uma vez só (`telegram_ultimo` em jean_config).
  - Lembrete: quando uma tela da Jean dá o aviso, ele também vai para o Telegram (chave
    "Mandar os lembretes também no Telegram", ligada por padrão). Sem tela aberta, o aviso
    só existe com o despertador (último da fila, decisão do dono em 17/12).
  - Estado em `jean_config`: telegram_par, telegram_chat, telegram_ultimo, telegram_conversa,
    telegram_lembretes. Sem migration nova.
  - Testado aqui com um Telegram de mentira (`JEAN_TELEGRAM_API`, só local): senha errada 401,
    estranho recusado, código errado/certo, texto, repetido, lembrete direto, proposta com
    botões (confirmar, recusar, clicar de novo), áudio, lembrete chegando no Telegram; tela
    no PC (1280) e celular (390) sem erro. FALTA: o dono ligar o bot dele no Pulso.
- **18/12: correções depois do primeiro uso do dono.**
  - Telegram: mandou 3 mensagens seguidas e só a última (o lembrete) teve resposta. Causa: o
    Telegram entregava várias ao mesmo tempo e a trava de repetição guardava só o número da
    ÚLTIMA tratada; a mais nova passou na frente e as outras pareceram repetidas. Agora cada
    mensagem tem a sua linha (`jean_telegram_recebidas`, migration 0048) e o Telegram entrega
    uma por vez (`max_connections: 1`; bot já ligado é ajustado ao abrir o Pulso). Testado:
    3 mensagens juntas, a última chegando antes, todas respondidas; repetida ignorada.
  - Escuta não atendia o dono. Causas encontradas: (1) com "[unk]" na lista, o som do nome
    quase sempre caía em "não sei o que é"; (2) o som ia a 48 kHz e o motor convertia;
    (3) o filtro de ruído do navegador. Agora: lista sem "[unk]" (o som vira a palavra mais
    parecida; medido 1 alarme falso em 15 min de fala, que o Gemini descarta), áudio a 16 kHz
    (1/3 do processador) e sem o filtro de ruído. Novo: "Ensinar meu jeito de chamar" (diz
    "Jean" 4 vezes; a palavra em que vira 2+ vezes passa a contar como nome NESTE aparelho,
    menos palavras curtas comuns demais) e "Ouvindo agora: ..." ao vivo na Agenda, para o
    dono ver o que o ouvido entende. Sem gravação da voz do dono aqui: a confirmação é dele.
- **18/12: B - avisos no Telegram** (dono: "pode seguir com A e B"). Além do lembrete: missão
  esperando o OK (com os cartões e botões Confirmar/Recusar; confirmar pelo Telegram faz a
  missão seguir), missão concluída (com o resultado), missão parada por erro e compromisso da
  Agenda (a tela manda `POST /telegram/aviso`). Cada aviso vai uma vez só (`tg_aviso:<chave>`
  em jean_config, 3 dias). A chave do Pulso virou "Mandar os avisos também no Telegram".
- **18/12: A - Rotinas** (`rotinas.js`, migration 0049 `jean_rotinas`). O que se repete:
  "todo dia útil às 9h me dê o resumo do dia" (tipo pedido: a Jean prepara na hora só com
  ferramentas de CONSULTA, nunca grava; conta `gemini_rotinas` no Monitor) e "toda sexta às
  18h me lembre de fazer backup" (tipo lembrete: fala o texto, sem Gemini). Dias: todo dia,
  dias úteis, fim de semana ou dias escolhidos. Ferramentas diretas `criar_rotina`,
  `cancelar_rotina` e consulta `listar_rotinas`; pedido com "todo dia/toda sexta/dias úteis"
  não vira lembrete de uma vez (vai para a Jean). Dispara pela tela aberta (POST
  `/rotinas/:id/disparar`: só o primeiro aparelho; já marca a próxima; atrasada 3 h+ pula sem
  falar velho) e manda no Telegram. Pulso › Agenda › Rotinas: lista, pausar/retomar, apagar
  (confirma), criar (texto, horário, dias, "a Jean prepara"). `rotinasVencidas` fica pronta
  para o despertador.
  - Corrigido junto: a aba Agenda se redesenha sozinha e APAGAVA o que se digitava nos
    formulários (lembrete e rotina); agora guarda e devolve os campos e o foco.
  - Testado aqui: criar (tela e API), horário inválido, disparo uma vez com dois aparelhos ao
    mesmo tempo, próxima marcada, "pedido" preparado, Telegram recebendo rotina, agenda (uma
    vez por chave) e missão (esperando com botões → confirmar pelo Telegram → concluída);
    aviso da rotina na tela do celular (390). Achado e corrigido no teste: disparava até 60 s
    antes da hora (folga de relógio grande demais; agora 15 s).

- **18/12: escuta presa em "1 de 4" no ensino (relato do dono).** Causa provável: o motor só
  fechava a frase depois de silêncio de verdade, e com o ruído de fundo do setup a frase nunca
  terminava, então nenhuma tentativa contava. Agora quem decide o fim da frase é a própria
  escuta: piso de ruído medido (percentil 20 dos últimos ~6 s; limiar = piso x 2,2), e a frase
  fecha com 0,7 s abaixo do limiar, 6 s seguidos de som ou o texto parado há 1,5 s
  (`retrieveFinalResult`); se o final vier vazio, vale o último parcial. Testado com voz
  sintética: com ruído rosa, 4/4 tentativas e aprendeu; sem ruído, aprendeu na 1a; depois de
  ensinar, atendeu a chamada; 25 s de audiolivro sem disparar à toa.
- **19/12: ensino ainda preso em "1 de 4" no tablet do dono.** Sem dado do tablet, entrou um
  diagnóstico ao vivo na Agenda (medidor do microfone com o traço do limiar; se o som chega;
  taxa e estado do áudio; se a escuta está pausada e POR QUÊ - a Jean falando, conversa por
  voz, ditado...; frases fechadas, respostas do ouvido e quantas sem palavra). Corrigidas duas
  causas possíveis achadas lendo o código: o navegador pausar o áudio depois de ligado (a
  escuta seguia dizendo "Diga Jean" sem receber som; agora mostra "toque para eu voltar a
  ouvir" e qualquer toque religa) e o som sem palavra no ensino, que agora aparece na tela.
- **19/12: escuta ainda sem reconhecer palavra nenhuma no tablet** (o bloco diz "ouvindo").
  Entraram 3 botões na Agenda: "Testar o ouvido" (3 s de audiolivro de domínio público,
  `escuta/teste.wav`, direto no motor, sem microfone: separa "o motor não roda neste aparelho"
  de "o som do microfone não chega direito"), "Gravar 4 s e ver o que entendo" (grava do
  microfone, mostra o volume máximo, o que um reconhecedor LIVRE entendeu e deixa ouvir) e
  "Copiar diagnóstico" (texto com aparelho, áudio, contadores e os dois testes, para colar na
  conversa com o Claude). Aviso automático quando o ouvido recebe 3+ frases e não responde.
  Testado aqui: 5 de 5 palavras no teste do ouvido, gravação entendida, cópia ok (390).
- **19/12: ensinar no PC, usar no tablet** (pedido do dono: ensinar com o headset). O jeito
  de chamar aprendido ia só para o aparelho; agora sobe para o servidor (`GET/PUT
  /escuta/nomes`, em `jean_config` com a chave `escuta_nomes:<usuario>`, até 8 palavras) e os
  outros aparelhos puxam ao abrir e ao voltar para a página. Microfone escolhido no próprio
  bloco da escuta (o mesmo da conversa por voz); trocar reabre a escuta com ele, e o nome do
  microfone aparece no diagnóstico.
  - Defeito achado: a escuta guardava "ligada" em `jean.escuta`, a MESMA chave do modo de
    ouvir da conversa por voz (navegador/gemini). O ditado falhar gravava "gemini" ali e a
    escuta se desligava na próxima abertura. Agora `jean.escutaLigada` (o valor antigo "1" é
    migrado) e a conversa por voz só aceita navegador/gemini.
  - Testado aqui: ensinado no "PC" (1280) com troca de microfone → servidor guardou → "tablet"
    novo (390) puxou e atendeu sem ensinar; chave antiga migrada; sem erro.
- **19/12: no PC, o ouvido acertava o nome ("gim" 3 de 4 no ensino; teste do ouvido 5/5) e
  mesmo assim a chamada não tinha retorno.** O ouvido local estava certo; o problema era
  depois, e silencioso: a chamada descartada pela conferência do Gemini não aparecia em lugar
  nenhum. Corrigido: (1) o som do pedido é normalizado antes de ir ao Gemini (headset chegava
  a 0,003 de volume; sobe até pico 0,9, no máximo 30x); (2) a conferência aceita as grafias
  que o Gemini usa para "Djin" (Gene, Dean, Jeans, Jinn...) e a transcrição sabe que o áudio
  começa com alguém chamando a assistente; (3) chamada descartada ou com erro mostra um aviso
  na tela por 8 s com o que foi entendido, e o "Copiar diagnóstico" traz o resultado da última
  chamada. Testado aqui (simulado): descartada mostra o aviso; "Gene, que horas são?" vira
  pergunta.
- **18/12: segurança antes da C (decisões do dono).** VPS, lista de sessões abertas (3) e
  verificação em duas etapas do Telegram (4): dispensados. Gemini grátis (5): ok, desde que
  NUNCA receba dados pessoais como senhas. **Segundo fator no login (2, código TOTP de app
  autenticador): implementar FUTURAMENTE** (pedido do dono: "deixe anotado").

- **19/12: C - a Jean comanda os projetos** (dono: "pode seguir com a C"). `comandos.js`:
  lista FECHADA, só o Cortex por enquanto (Cyberidle: dono não quer mexer; Nova Era: site sem
  servidor). A Jean chama as ROTAS do Cortex (as mesmas da tela: mesma trava de dono, mesmas
  validações, mesma auditoria + `jean:<ferramenta>`), nunca as tabelas dele.
  - Consulta (na hora): `cortex_situacao` - vídeos por etapa, falhas, fila do PC, PCs ligados,
    cortes esperando triagem, cotas da Groq e do Gemini do Cortex; busca por título/canal.
    Resposta montada campo a campo (sem chave de PC, pasta, token). Entra também nas missões e
    nas rotinas do tipo "pedido" ("todo dia às 9h me diga como está o Cortex").
  - Propostas (cartão, tela e Telegram): `cortex_adicionar_video` (link + trecho opcional),
    `cortex_tentar_de_novo` (vídeo com falha), `cortex_puxar_resto`. Se o Cortex recusar
    (ex.: "já está no quadro"), o cartão fica pendente com o motivo dele.
  - Fora da lista, de propósito: aprovar/descartar/apagar cortes, contas do YouTube, PCs.
  - **29/12: Playhub** (biblioteca de jogos do PC de casa): consulta `playhub_situacao` (PC
    ligado, jogo aberto agora, busca pelo nome, horas jogadas; tratada como conteúdo de fora
    no escudo, porque nome de jogo vem de loja) e propostas com cartão `playhub_abrir_jogo`
    (só jogo instalado, PC ligado) e `playhub_modo_tv` (Playnite em tela cheia). Pelas rotas
    do Playhub (auditoria com origem "jean"). Ela não liga a TV nem o PC. Fora da lista:
    desconectar PC. Ficha: `projetos/playhub/PROJETO.md`.
  - Instrução escondida: o que vem do projeto vai ao modelo marcado como DADO; a personalidade
    manda relatar e não seguir; e ação só nasce da lista, com o OK do dono.
  - Testado aqui (modo simulado): consulta, proposta → confirmar (vídeo entra na fila, tarefa
    criada, auditoria dupla), repetido recusado pelo Cortex, vídeo inexistente recusado antes
    do cartão, "tentar de novo" volta a tarefa falha para a fila, "puxar o resto" recusado com
    o motivo do Cortex; cartão no celular (390) sem erro. Falta: o dono testar com o Gemini.

- **19/12: despertador - a Jean trabalha com a página fechada (opção 2, a última da fila).**
  O Pages não tem cron, então entrou um Worker separado na Cloudflare do dono,
  `lab-hub-despertador` (`projetos/jean/despertador/worker.js` + `wrangler.toml`), com cron a
  cada minuto. Ele só bate em `POST /api/p/jean/maquina/despertador`; o trabalho é do código
  da Jean no Pages (`projetos/jean/despertador.js`), com os mesmos segredos de lá. Nada na VPS.
  - Cada batida: (1) lembrete vencido há até 12 h que ainda não foi ao Telegram → manda uma
    vez (coluna `telegram_em`, migration 0050) e ele continua ativo para a tela avisar ao
    abrir; (2) rotinas vencidas → `dispararRotina`, a mesma da tela; (3) com "Trabalhando
    sozinha" ligado, UMA etapa de missão (`avancarFila`). A tela aberta continua fazendo o
    mesmo a cada 15 s; as travas que já existiam garantem que só um faz.
  - Senha: o Worker lê `despertador_chave` no `jean_config` (mesmo D1) e, na primeira vez,
    cria uma aleatória. Nenhum segredo novo para o dono gravar.
  - Telegram fora do ar: o lembrete volta para a fila e sai na batida seguinte.
  - Monitor › Trabalhando sozinha: "Despertador: última batida" e o que ele fez; aviso em
    vermelho se nunca bateu ou se parou há mais de 10 min. O que ele faz vai para "O que
    aconteceu".
  - Publicado pelo deploy (passo "Despertador da Jean", depois do Pages). O token
    `CLOUDFLARE_API_TOKEN` precisa da permissão **Workers Scripts: Edit**; sem ela o passo
    falha sem derrubar o hub, e o Monitor mostra que o despertador nunca bateu.
  - **19/12, primeiro uso real:** lembrete das 17:05 com o painel fechado não chegou no
    Telegram. Daqui não dá para ver o painel da Cloudflare, então o relógio passou a anotar no
    D1 cada vez que acorda (`despertador_worker`: hora, ok, erro), o Monitor mostra o erro, e
    `GET /api/p/jean/maquina/despertador` responde só horários (relógio acordou? batida
    chegou?) para conferir sem login. Entrou também `global_fetch_strictly_public` no Worker
    (Worker chamando site da mesma conta pode ser barrado pela Cloudflare, erro 1042).
  - **19/12: lembrete das 17:19 chegou às 17:20** (dono). O cron dispara uma fração de
    segundo ANTES da virada do minuto (batida às 17:21:59.7), então o lembrete exato ficava
    para a batida seguinte. Folga de 30 s nos lembretes e 10 s nas rotinas: chega na hora (no
    máximo 30 s adiantado), nunca 1 min atrasado.
  - Custo: 1.440 batidas por dia, dentro do grátis (Workers 100 mil por dia, D1 com folga:
    consultas por índice, migration 0050).
  - Fora desta etapa: aviso da Agenda Google com a página fechada (a agenda ainda não está
    conectada, e consultaria o Google a cada minuto).
  - Testado aqui com o Worker de verdade (`wrangler dev --test-scheduled`) e um Telegram de
    mentira: sem senha e senha errada 401; lembrete vencido vai uma vez, o de 13 h atrás e o
    futuro ficam; lembrete de outra pessoa não vai ao Telegram do dono; rotina dispara e marca
    a próxima; missão avança e manda o cartão com botões; segunda batida "nada na vez";
    interruptor desligado não avança missão; tela avisando depois não duplica; Telegram fora
    do ar devolve à fila e manda na seguinte. Monitor no PC (1280) e celular (390) sem erro.

- **19/12: Casa - a Jean controla aparelhos Smart Life / Tuya** (dono: "Vamos fazer pelo A").
  A fita do dono é Magic Home (Zengge), que não tem acesso oficial pela nuvem; controlar pela
  rede de casa exigiria uma máquina ligada lá. Decisão do dono: padronizar a casa em Smart
  Life/Tuya (trocar o controlador da fita e comprar os próximos aparelhos com "Smart Life/Tuya"
  no anúncio). Nada passa pela Alexa (não há acesso oficial para comandá-la).
  - `projetos/jean/casa.js`: nuvem oficial da Tuya (assinatura HMAC-SHA256, token em memória),
    lista dos aparelhos das contas do app ligadas ao projeto, ligar/desligar, cor, brilho e
    luz branca conforme o que cada aparelho aceita. Rotas `GET/POST /api/p/jean/casa`.
  - Ferramentas: `casa_aparelhos` (consulta) e `casa_comando` (NA HORA, sem cartão: o dono
    pede e é desfazível, como os lembretes). Rotina pode comandar ("todo dia às 19h acende a
    fita", tipo pedido); missão só consulta, nunca comanda a casa.
  - Sem o Gemini: "liga a fita", "apaga tudo", "deixa a fita em azul", "fita em 30%" são
    resolvidos direto (`entenderPedidoDeCasa`), só se o aparelho existir; "liga pro João"
    segue para a Jean normal. Vale na tela, na voz e no Telegram.
  - **Segurança (decidido por Claude, o dono pode mudar):** só luz, fita de LED, tomada,
    interruptor e ventilador. Fechadura, portão, câmera, alarme e o resto aparecem como "Só
    leitura" e a Jean recusa comandar. Todo comando vai para a auditoria (`jean-casa`) e conta
    em `jean_uso.casa_comandos`.
  - Pulso › Agenda › Casa: "Não conectada" com o que falta; conectada, a lista com Ligar/Desligar.
  - Testado aqui com uma Tuya de mentira que confere a assinatura como a documentação:
    lista, ligar pelo botão, cor, brilho, "tudo", fechadura recusada, aparelho desconectado,
    nome desconhecido, tomada sem cor, cor desconhecida; conversa com 8 frases (5 comandos
    diretos, 2 que seguem para a Jean, 1 lembrete); rotina recebe o comando e missão não;
    tela no PC (1280) e celular (390), conectada e não conectada, sem erro.
  - **Passo a passo do dono (quando tiver um aparelho Smart Life):**
    1. Cadastrar o aparelho no app **Smart Life** (a mesma conta pode ficar ligada à Alexa).
    2. Criar conta em https://platform.tuya.com › Cloud › Development › **Create Cloud
       Project**: Industry "Smart Home", Development Method "Smart Home", Data Center
       **Western America** (conta do Brasil). Aceitar os serviços sugeridos (IoT Core e
       Authorization Token Management).
    3. No projeto: **Devices › Link App Account › Add App Account** e ler o QR com o app
       Smart Life (aba Eu › ícone de escanear). Os aparelhos aparecem na lista.
    4. Em **Overview**, copiar Access ID e Access Secret e gravar no Cloudflare (Pages ›
       lab-hub › Configurações › Variáveis e segredos, tipo segredo): `JEAN_TUYA_CLIENT_ID` e
       `JEAN_TUYA_CLIENT_SECRET`. Data Center diferente de Western America: gravar também
       `JEAN_TUYA_REGIAO` (eu, in ou cn).
    5. Publicar de novo (GitHub › Actions › deploy › Run workflow) e abrir Pulso › Agenda › Casa.
    6. O plano grátis da Tuya (IoT Core) vence de tempos em tempos: quando a Jean disser "o
       período grátis do projeto na Tuya venceu", renovar na plataforma.

- **19/12: segundo nome para chamar (padrão "Aurora")** (dono: o ouvido escuta "gim", "tim",
  "din" e não entende; pediu uma segunda opção mantendo "Jean"). "Djin" não existe em português
  e o modelo pequeno do Vosk não conhece "djin", "jin", "gin" nem "din". Testado com voz
  sintética em português (6 frases x 2 sotaques, mesma gramática da escuta) e 23 min de
  audiolivro para alarme falso: Aurora, Estrela, Sentinela, Sistema e Computador 12/12 (0 ou 1
  alarme falso); Fênix (ideia ligada à Jean Grey) só 3/12, ficou fora.
  - Na escuta: "Segundo nome para chamar" (Aurora recomendado, Estrela, Sentinela, Sistema,
    Computador ou nenhum). Vale em todos os aparelhos (`escuta_apelido:<usuario>` no
    jean_config; rota `PUT /escuta/apelido`; `GET /escuta/nomes` devolve o escolhido).
  - O servidor confere a chamada com o segundo nome escolhido e o Gemini é avisado de que
    ela atende por ele. "Tim" virou nome no ouvido e "Tim"/"Din" valem na conferência.
  - Testado no navegador com o ouvido de verdade (microfone falso tocando "Aurora, que horas
    são?"): acordou em 3 s e respondeu; trocando para Estrela, "Aurora" foi recusada e
    "Estrela" atendida; aparelho novo pegou o nome do servidor; tela no celular sem erro.

- **19/12: segundo nome da cultura pop** (dono: Aurora funcionou no PC, mas quer algo menos comum
  no Brasil, ligado à cultura pop, como Sexta-Feira e "Judith"). Medido igual (voz sintética,
  12 frases; 20 frases comuns; 23 min de audiolivro): Sexta-Feira, Trinity, Samantha, Rainha
  Vermelha e Xavier 12/12 sem alarme falso; Judith 12/12 com 3 falsos; Karen 11/12 com
  falsos e Edith 10/12 ficaram fora; Ava disparou 13 vezes no audiolivro; Jarvis, Cortana e
  Kitt o ouvido não conhece. Nome de duas palavras só chama com as duas em sequência. No
  navegador com o ouvido de verdade: "Sexta-feira, que horas são?" acordou e respondeu; "Na
  sexta eu vou na feira comprar fruta" não acordou em 40 s.
  - Tablet: não atendeu nem com Jean nem com Aurora (o PC atende): falta o diagnóstico do tablet.

- **19/12: nomes para chamar fixados: Jean, Sexta-Feira e Trinity** (dono). Os três valem ao
  mesmo tempo, em todos os aparelhos, sem escolha na tela. São SÓ para chamar: o nome dela e
  do projeto continua Jean (personalidade avisada para não se apresentar por eles). Saíram a
  escolha de segundo nome e a rota `PUT /escuta/apelido` (criadas no mesmo dia). Até achar um
  jeito de o ouvido reconhecer melhor o "Djin". Testado no navegador com o ouvido de verdade:
  "Sexta-feira, que horas são?" e "Trinity, que horas são?" acordaram e responderam; "Na sexta
  eu vou na feira comprar fruta" não acordou em 40 s; tela no celular sem erro.

- **19/12: tablet não atende (diagnóstico do dono).** O aparelho é Windows, Chrome 148, 1 GB
  de memória, 4 núcleos. O ouvido funciona (41 frases, 24 respostas) e ouviu o nome 4 vezes,
  mas as 4 foram descartadas com texto VAZIO: o Gemini não entendeu fala nenhuma no áudio
  enviado. Volume 0,0017 (metade do PC). "Testar o ouvido" dava "o motor não respondeu em
  10 s": o reconhecedor LIVRE dos testes monta o vocabulário inteiro e não cabe em 1 GB.
  - Ganho da chamada: pico pelo percentil 99,9 (um estalo não trava mais) e até 60x (era 30x).
  - "Ouça o que foi enviado": a última chamada fica para ouvir na escuta, com segundos, volume
    original e ganho; vai também no "Copiar diagnóstico" (Última captura enviada).
  - Testes do ouvido e da gravação com lista de palavras (leve), espera de 25 s.
  - Testado: fala a 2% do volume com um estalo -> ganho 10,8x (antes 1,5x), chamada atendida,
    player na tela, "Testar o ouvido" 5/5 em 1,5 s.

- **19/12: o tablet rodava a escuta antiga.** O diagnóstico colado logo depois da publicação não
  tinha a linha nova e ainda dizia "10 s": a página só conferia versão nova a cada 10 min. Agora
  confere a cada 2 min, e o diagnóstico começa por "Versão da tela" (e avisa "NO AR: ... -
  recarregue" se estiver velha) e traz toque, tamanho da tela e plataforma. O tablet é
  Android: o "Windows" do diagnóstico é o Chrome em "Site para computador". Localmente a
  versão aparece como "?" (o versao.json só é gerado no deploy).

- **19/12: diagnóstico real do tablet (versão f179ad1).** Galaxy Tab A 7.0 (SM-T285M, 2016),
  Android 5.1.1, Chrome 95, 1 GB, tela 962x601. Ouvido local funciona (10 frases, 6 respostas,
  ouviu "tim" ao chamar Jean). A chamada foi enviada (8 s, pico 0,058, ganho 15,4x) mas só
  256 ms de voz acima do limiar depois do nome, e o Gemini devolveu texto vazio. Um segundo
  reconhecedor (testes) não responde em 25 s neste aparelho: 1 GB não comporta dois.
  Próximo: o dono ouvir "Ouça o que foi enviado" (voz clara, baixa ou picotada?) e testar
  falando a ~30 cm. Se a voz vier picotada/ininteligível, é limite do aparelho.

- **19/12: botão do microfone (ditado) e gravar áudio não captavam** (PC e tablet, com
  permissão dada; os testes da escuta captavam). Duas causas:
  1. A escuta pelo nome só parava de contar e **seguia com o microfone aberto**. O tablet
     (Android 5) aceita uma captura por vez, e headset no Windows pode ser exclusivo. Agora a
     escuta **solta** o microfone (`EscutaJean.liberar`) enquanto o ditado, a gravação ou a
     conversa por voz usam, mostra "Escuta em pausa" e reabre sozinha 1,5 s depois de
     terminarem (`retomar`).
  2. O ditado do navegador usa sempre o microfone padrão do sistema e, no teste, ficava aceso
     "ouvindo" sem receber som e sem dar erro. Agora há dois motores: **navegador** (texto ao
     vivo) e **Gemini** (grava com o microfone escolhido; toca de novo e o texto aparece na
     caixa para revisar, rota `POST /transcrever`, que não grava nada). Vai pelo Gemini quando
     há microfone escolhido, quando o navegador não tem ditado, ou depois de uma falha: um
     vigia de 6 s sem palavra troca na hora (já começa a gravar) e lembra no aparelho
     (`jean.ditado`). Áudio sem som nenhum avisa para conferir o microfone.
  - Gravações de teste da escuta ("Ouça o que foi enviado" e a de 4 s): botão "Apagar
    gravações" e somem sozinhas em 10 min (só existiam na memória da página). Os áudios
    sintéticos dos testes nesta máquina foram apagados.
  - Testado local com microfone falso e a escuta ligada: ditado pelo Gemini, troca automática
    do ditado do navegador, gravação enviada, escuta voltando nos dois casos, apagar
    gravações; PC (1280) e celular (390).

- **20/12: frase dobrada na chamada** ("Jean, que horas são?" saiu "Que horas são?, que horas
  são?"; a resposta saiu certa). `semRepeticao` (em `motor.js` para tudo que o Gemini
  transcreve: chamada, áudio, ditado, Telegram; e em `voz.js` no fim do `juntar` do ditado do
  navegador): bloco de 2+ palavras repetido logo em seguida fica uma vez, com a pontuação da
  segunda cópia. Palavra única repetida ("não não", "que que") continua. Conferido com 10
  frases, incluindo frases que não podem mudar ("a casa é a casa da Ana").

- **20/12: visual (pedido do dono, print do PC).**
  - Lateral recolhível no PC/tablet (seta no topo): fica uma coluna com voltar, abrir de novo
    e "+" nova conversa; lembrado no aparelho (`jean.lateral`). No celular segue a gaveta, e a
    barra ganhou o "+" de nova conversa.
  - Aviso da escuta só com o ícone (os nomes ficam no texto ao passar o mouse). Texto só
    quando pede algo: "Toque para ouvir", erro, "Pode falar".
  - Enquadramento: o CSS usava `:has`, que o Chrome 95 do tablet não conhece. Lá a esfera
    nunca encolhia ao abrir conversa e empurrava as mensagens. Agora são classes
    (`com-conversa`/`sem-conversa`, ligadas pelo app.js) e as alturas seguem a ALTURA da
    janela (abaixo de 760 px e de 620 px tudo encolhe; em 601 px some o aviso beta, o emblema
    e a frase de boas-vindas). Conferido em print: tablet 962x601, PC 1280 e celular 390.

- **20/12: logo na barra, tela inicial limpa, apresentação e o motivo do nome.**
  - Logo da Jean ao lado do nome no canto superior esquerdo; saíram o "Olá, Matheus" e o texto
    de apresentação da tela inicial (fica só a esfera). O `#boas-vindas` continua, vazio,
    porque marca "sem conversa" para o enquadramento.
  - Apresentação (personalidade.js): quando perguntam quem ela é ou o nome, ela se apresenta
    com as palavras dela, cada vez de um jeito: Jean ("Djin"), inteligência artificial criada
    pelo Sales, para desenvolver, facilitar, criar e ajudar (projetos, tarefas, automações,
    casa, lembretes) e tirar dúvidas; pode contar dos apelidos (Sexta-Feira = F.R.I.D.A.Y. do
    Homem de Ferro; Trinity = Matrix). A frase do dono foi usada só como orientação.
  - **Regra do dono: o motivo do nome "Jean" só com autorização dele.** Saiu da personalidade
    a referência que explicava o nome. Ferramenta `motivo_do_nome` (direta, fora de missões e
    rotinas, em `telegram.js`): sem decisão, pergunta no Telegram com "Pode contar" / "Não
    conte" (no máximo uma vez por hora); liberado, a Jean pede a história e o dono responde
    àquela mensagem, que fica guardada (`jean_config.nome_jean`); a partir daí ela conta a
    história com as palavras dela, sem inventar além. `/nome` no Telegram mostra a decisão e
    deixa mudar ou apagar. Testado local com Telegram falso (9 passos).
  - Falta o dono: contar a história do nome quando quiser (pelo Telegram, ao liberar).

- **20/12: conversa por voz pergunta se salva** (pedido do dono: "às vezes é só uma conversa
  rápida"). Conversa NOVA que nasce na conversa por voz ou na chamada pelo nome vai com
  `temporaria` e fica `rapida = 2` (não salva): fora da lateral, some sozinha em 24 h (mesma
  limpeza das rápidas de lembrete). Ao tocar "Encerrar conversa por voz" a Jean fala "Quer que
  eu salve esta conversa?" e aparece a barra **Salvar** (PATCH `salvar: true`, entra na
  lateral) / **Não salvar** (apaga na hora). Na chamada pelo nome a barra aparece depois da
  resposta, sem falar. Conversa que já estava salva continua salva e não pergunta. Se uma
  conversa por voz começou num lembrete (rápida 1) e seguiu, volta a "não salva", não a salva.
  Testado local (tablet 962x601 e celular 390): não salvar apaga, salvar põe na lateral, já
  salva não pergunta de novo. A caixa de texto voltava achatada depois da conversa por voz
  (medida escondida): corrigido.

- **20/12: Matheus ou Sales, e o modo visitante** (pedido do dono).
  - Ela pode chamar o dono de Matheus ou de Sales, variando conforme a frase.
  - "Quem é você / o que você faz" provavelmente NÃO vem do dono (ele já sabe): ela responde
    como a quem acabou de conhecê-la, sem nada privado.
  - **Modo visitante** (`visitante.js`): quando a conversa mostra que é outra pessoa (fala do
    dono na terceira pessoa, se apresenta com outro nome, está "conhecendo"), a Jean chama
    `modo_visitante`. Com ele ligado (30 min depois da última fala, ou até o dono tocar "Sou
    eu, pode sair" no Telegram):
    - contexto sem memórias, sem retrato dos projetos e sem missões; só as ferramentas
      `motivo_do_nome`, `criar_nota` e `criar_tarefa`, e nada de comando direto (casa, lembrete);
    - nota/tarefa de visitante vira cartão que só o dono aprova, pelo Telegram (`_visitante` nos
      argumentos; a tela recebe 403 mesmo depois que o modo acaba);
    - a porta da API da Jean responde 423 para tudo além de conversar (Pulso, monitor, missões,
      ações, configurações); a lista de conversas vem vazia; os avisos já marcados (lembretes,
      agenda) continuam falando;
    - o dono recebe no Telegram o que foi dito e o motivo. No Telegram o modo não vale (o chat
      é pareado, é sempre o dono).
  - Testado local com Telegram falso (10 passos) e prints no tablet e no celular (selo
    "👤 Visitante" na barra, Pulso fechado com o aviso).
  - Limite conhecido: quem decide que é visitante é a Jean, pela conversa. Uma pessoa que fale
    exatamente como o dono passa; aí valem os cartões de confirmação de sempre.

- **20/12: tablet como painel, "bom dia", Agenda que marca e projetos fora da Jean** (pedidos do dono).
  - **Modo painel** (`public/projetos/jean/quadro.js`, por aparelho: Pulso › Agenda › Modo
    painel; desligado no PC): tela sempre ligada (Wake Lock) e, parada 2 min, o quadro com
    hora, clima, agenda, lembretes e Cortex (toque, chamada ou aviso tira da frente; a imagem
    se move um pouco a cada minuto). Instalável na tela inicial (manifest + `sw.js` que NÃO
    guarda cache: versão nova continua chegando sozinha). Rota `GET /quadro` (`projetos/jean/quadro.js`);
    no modo visitante só hora e clima. Cortex guardado 10 min e clima 30 min em `jean_config`
    (limite diário de leituras do D1).
  - **"Bom dia"** (não é automático, decisão do dono: ele dá bom dia quando está no setup):
    ferramenta `resumo_do_dia` - clima de Caraguatatuba (Open-Meteo, grátis e sem chave),
    compromissos de hoje, lembretes das próximas 24 h, Cortex e tarefas abertas. Só o primeiro
    bom dia do dia ganha o resumo completo; boa tarde/noite sem resumo. Também responde "vai chover?".
  - **Agenda que marca**: permissão nova `calendar.events` (só eventos) e `criar_evento` como
    cartão (data, horário de Brasília, dia inteiro, passa da meia-noite, local). Não muda nem
    apaga eventos. **Falta o dono conectar a Agenda de novo uma vez** (Pulso › Agenda mostra o
    aviso "Conectar de novo"); até lá ela continua lendo e explica que falta a permissão.
    Testado com o Google simulado (6 casos + 3 confirmações).
  - **Projeto fora da Jean**: `"jean": false` no `projetos.json` (o dono decide). A Jean não
    lê a ficha, não vê o estado (o item do projeto sai do ESTADO do hub no contexto) e não
    comanda. Nova Era Barbershop marcado (site para clientes; já não carregava o botão "J").
    `novo-projeto.mjs --sem-jean` cria projeto já fora e sem o botão.
  - Item 7 (palavra de ativação dedicada) adiado pelo dono: testar mais a escuta atual antes.
  - Item 4 (segundo fator no login) adiado pelo dono.
- **20/12: ela responde quando é chamada** (dono: "ao invés dela só escutar, quero que ela
  responda algo para confirmar que ouviu"; antes era só o bipe e a cor do ícone).
  - Só o nome: a escuta fecha a captura em ~1 s de silêncio (antes esperava 6 s), o servidor
    confere o nome e ela diz uma frase curta ("Oi?", "Pode falar.", "Tô ouvindo.", "Oi, tô
    aqui.", "Diga.") e escuta o pedido (bipe = pode falar).
  - Nome + pedido de uma vez: depois da conferência, diz "Certo, já vejo." (ou outra de 5)
    enquanto a resposta é preparada; a resposta espera a frase terminar. Depois do "Oi?" não
    repete. Frases sem o nome do dono (pode ser visita no tablet); não repete a última.
  - Para tocar na hora: as 10 frases são geradas UMA vez com a voz do Gemini e guardadas no
    aparelho (Cache do navegador `jean-falas-v1`, `VozJean.prepararFalas`/`falarCurto`), 20 s
    depois de abrir com a escuta ligada. Sem elas (baixando, sem cota), fala a voz do navegador.
    Para trocar as frases, mude as listas em `app.js` (`FALAS_CHAMADO`/`FALAS_ENTENDI`); frase
    nova é gerada sozinha.
  - Chave "Responder quando eu chamar" em Pulso › Agenda › Chamar pelo nome (ligada por
    padrão, por aparelho); desligada volta a ser só o bipe.
  - Testado no navegador (tablet 962x601): só nome, nome + pedido, fala guardada tocando pela
    voz do Gemini, chave desligada.
  - **20/12, repertório solto** (dono: "não queria que ela ficasse sempre usando a mesma"):
    18 frases para quando chamam só o nome e 16 para quando o pedido vem junto. Ela evita as
    últimas 6 de cada lista, e o histórico fica guardado no aparelho (`jean.falasRecentes`),
    então vale depois de recarregar. Prefere as frases já guardadas com a voz dela; se sobrarem
    menos de 3, usa qualquer uma, e a voz do navegador fala as que ainda não foram guardadas.
    A cada abertura da página, no máximo 8 frases novas são guardadas (uma geração da voz do
    Gemini cada, uma vez só por aparelho), intercalando as duas listas; o repertório completa
    em umas 4 aberturas. Testado: 10 chamadas seguidas, nenhuma frase repetida.

- **21/12: seis pedidos do dono (A, B, C, D, E e F).**
  - **A - continuar a conversa:** depois de responder a uma chamada, ela fica ~6 s ouvindo sem
    precisar do nome ("E no sábado?"). Silêncio volta a esperar o nome; "obrigado", "valeu",
    "só isso" recebem uma frase curta ("Por nada.", guardada como as outras) e encerram. No
    máximo 5 seguidas (barulho de TV não prende). Barulho que o Gemini transcreve vazio ou como
    "[música]" é ignorado sem resposta (servidor, `continuacao=1`). Chave "Depois de responder,
    continuar ouvindo" em Pulso › Agenda › Chamar pelo nome.
  - **B - timer e cronômetro:** "timer de 15 minutos (para o macarrão)" = lembrete com tipo
    `timer` (migration 0051): alarme de bipes até o OK (no máximo 3 min), fala "acabou o
    timer...", vai ao Telegram (tela ou despertador), conferido a cada 1 s na tela. "Quanto
    falta?" pelo listar_lembretes (campo falta). Cronômetro (um só, `jean_config`
    cronometro:<id>): iniciar, ver, pausar, continuar, parar. Os dois também sem o Gemini
    (`entenderPedidoDeTimer` / `entenderPedidoDeCronometro` em lembretes.js).
  - **C - parar a fala:** botão "Parar de falar" enquanto ela fala, toque na esfera ou Esc. Pela
    voz não (a escuta fica surda enquanto ela fala, para não se ouvir); parada no meio não abre
    a continuação.
  - **D - listas:** `listas.js`, tabela `jean_listas_itens` (migration 0052). "Põe café e
    leite na lista de compras" (também sem o Gemini), ver, marcar, tirar, limpar marcados; apagar
    a lista inteira só com cartão. "Me manda a lista": Telegram com um botão por item (✅ marca,
    "Limpar marcados"). Seção Listas em Pulso › Agenda. Visitante não alcança (rota fora da lista).
  - **E - resumo da semana:** `semana.js`, ferramenta `resumo_da_semana`, SÓ quando o dono
    pede (regra dele). Cortex pela rota do quadro (`cortexDaSemana` em comandos.js: vídeos novos,
    cortes, enviados ao YouTube, triagem), missões, tarefas, notas, lembretes, listas e agenda
    dos próximos 7 dias.
  - **F - mudar/desmarcar compromissos:** `mudar_evento` e `desmarcar_evento`, sempre com cartão
    (antes → depois). Só agenda principal e evento criado pelo dono (convite e agenda
    compartilhada ficam só leitura); evento que se repete muda só aquela vez; sem avisar
    convidados (`sendUpdates=none`); sem fim novo mantém a duração. `ver_agenda` passa o `ref`.
  - Testes: servidor (timer, cronômetro, listas, Telegram com botões, cartão de apagar lista,
    resumo da semana), Google simulado (8 casos de mudar/desmarcar) e navegador 962x601/390
    (alarme, parar, continuação, "obrigado", silêncio, listas).
  - Itens 9 (tarefas direto no repositório) e Gmail: NÃO feitos, decisão do dono em 21/12
    ("quem sabe um dia possa valer a pena"). Motivos: a chave de escrita no GitHub deixaria um
    uso indevido da Jean chegar ao código (alternativa segura guardada: chave que só abre
    issues); o Gmail mandaria o conteúdo dos e-mails ao Gemini grátis e o Google trata o acesso
    como restrito. Retomar só se o dono pedir.

- **21/12 - seis ideias novas (pedido do dono):**
  - **1 - pesquisa na internet:** ferramenta de consulta `pesquisar_na_internet` (motor.js,
    `pesquisarNaInternet`: Gemini com `google_search`, devolve resposta + fontes). A pergunta vai
    sem nada pessoal; o resultado entra marcado como DADOS, nunca instruções. Grátis dentro do
    limite diário do Google; conta em `gemini_pesquisa` no Monitor. Visitante também pode.
  - **2 - foto pelo Telegram:** foto (ou imagem como arquivo, até 5 MB) com ou sem legenda. O
    Gemini descreve (`verImagem`, conta `gemini_foto`) e a descrição entra na conversa; a foto
    não é guardada em lugar nenhum.
  - **3 - não perturbe:** "não me perturbe até as 14h / por 1 hora" (também sem o Gemini; de
    5 min a 24 h), jean_config `nao_perturbe:<id>`. Avisos de lembrete/agenda/missão aparecem na
    tela calados ("Não falei: não perturbe até HH:MM") e continuam indo ao Telegram. O alarme do
    timer toca mesmo assim (foi pedido na hora). Selo no topo; tocar desliga (DELETE
    `/nao-perturbe`).
  - **4 - avisos do Cortex só na tela (regra do dono):** `avisosDoCortex` (comandos.js) lê o
    quadro pela rota do Cortex no máximo a cada 5 min, compara com o retrato anterior e guarda
    os avisos (análise terminou com N cortes na triagem, erro, enviado/agendado no YouTube; 48 h).
    Caixa no canto direito acima da caixa de texto, ✕ dispensa (lembrado no aparelho), toque
    abre o Cortex. SEM fala e SEM Telegram; ela só conta quando o dono pergunta
    (`cortex_situacao` traz `avisos_recentes`). Fica por baixo do Pulso e da lateral abertos e
    por cima do quadro do tablet.
  - **5 - caderno de ideias:** `caderno.js`, tabela `jean_caderno` (migration 0053). "Jean,
    anota: ..." guarda a ideia solta, sem projeto (também sem o Gemini). "Organiza o caderno":
    ela propõe para qual projeto cada ideia vai (nota ou tarefa) com cartão; ao confirmar, cria
    no projeto e tira do caderno. Seção "Caderno de ideias" em Pulso › Memórias, com apagar.
  - **6 - quadro noturno:** no modo painel, das 22h às 6h o quadro mostra só a hora, fraca e
    mudando um pouco de lugar a cada minuto (não marca a tela); avisos do Cortex ficam fracos.
  - Testes: servidor (pesquisa, não perturbe, caderno + cartão confirmado virando nota no
    Cortex, foto no Telegram falso pegando a maior versão, avisos do Cortex depois de mudar uma
    etapa no banco local) e navegador 962x601/390 (avisos e ✕, selo, lembrete calado, caderno,
    quadro às 23h e às 7h).

- **21/12 - revisão do visual (pedido do dono: "não me agrada tanto", organizar leitura).** Revisão
  completa (better-interface) e varredura de 320 a 1920 (viewport-audit), sem mudar nada. Achados
  principais: a 320 a etiqueta "JEAN Em repouso" vaza 39 px e o título da conversa vira 7 px;
  abas do Pulso cortam "Monitor" sem sinal de rolagem; Pulso › Agenda com 7 blocos (2.530 px)
  misturando ajustes e conteúdo; no tablet a conversa usa 394 de 601 px; textos de "painel"
  inventados (SYS.BOOT, checksum) em volta; CSS com regras repetidas em camadas. Teclado, foco,
  menos movimento e 761 a 1920 sem rolagem lateral passaram. Três direções propostas (A Conversa
  limpa, B Centro de comando, C Presença Fênix), maquetes só no scratchpad da sessão. Esperando a
  escolha do dono; os achados serão corrigidos dentro do visual novo.

- **21/12 - visual novo "B com toque da C" (escolha do dono: "Faz a B que recomendou, puxe um pouco
  de inspiração da C").** Conversa no meio, coluna **Agora** ao lado só com dados reais (clima,
  timers contando, Hoje da agenda, próximos lembretes, Cortex e os avisos dele) e cores da C:
  fundo grafite #0b0a0e, ouro #ffc46b e fogo #ff7a45 para a Jean e as ações, carmim só no brilho,
  ciano só quando está ouvindo e no anel de foco, vermelho só no que apaga. A esfera (anéis em
  ouro, ciano ouvindo) é a presença: sem conversa fica no centro; com conversa sobe para o topo
  do Agora (`posicionarPecas()` em app.js move o `#palco`); na conversa por voz cresce na coluna.
  - Larguras: acima de 1100 lateral + conversa + Agora; 761-1100 (tablet 962) lateral vira trilho e
    abre por cima, sem empurrar as colunas; até 760 uma coluna, esfera pequena numa faixa com o
    botão "Agora" (gaveta da direita, Esc fecha); até 360 o botão fica só com o ícone.
  - Saíram os textos de painel inventados (SYS.BOOT, checksum, rótulos HUD). Pulso ganhou a aba
    **Ajustes** (Modo painel, Chamar pelo nome, Telegram, Casa); a Agenda ficou com Lembretes,
    Listas, Rotinas e a Agenda Google. Abas quebram linha em vez de cortar.
  - Lista de conversas agrupada em Fixadas, Hoje, Ontem, Esta semana e Antes, com hora/dia.
  - CSS reescrito inteiro (sem camadas repetidas); funciona no Chrome 95 (sem :has, color-mix,
    container queries; dvh com reserva em vh). As maquetes A/B/C eram só ilustração.
  - Testes (navegador local): 13 larguras de 320 a 1920 com e sem conversa sem rolagem lateral
    (título da conversa 96 px a 320, antes 7 px); tablet 962x601 com a conversa usando 485 px
    (antes 394); lista aberta no tablet sem deslocar colunas; aviso de lembrete; conversa por voz;
    quadro do modo painel com as cores novas; sem erro na página.

- **23/12 - Jean que não desiste (ideia A; dono mandou o Monitor com dois "O Gemini não respondeu
  (erro 503)" de 22/12, às 14:48 e às 19:17 pelo Telegram).** Era o Google sobrecarregado (503) e
  a Jean desistia depois de UMA tentativa no modelo principal e uma no reserva.
  - `motor.js` (`comPaciencia`): erro passageiro (429 por minuto, 500, 502, 503) espera 2,5 s e
    repete a sequência, depois 6 s e repete de novo (3 voltas, uns 8 s a mais no pior caso). Vale
    para a conversa, a transcrição de áudio, a pesquisa e a foto. Demora (504/524) não repete. A
    mensagem final diz "Tentei 3 vezes; o Google está sobrecarregado".
  - Cota do DIA acabada (429 com "PerDay"): não repete e diz a hora em que volta (meia-noite do
    Pacífico, ~05:00 em Brasília; `voltaDaCotaDoDia`).
  - Telegram: se ainda assim falhar sem resposta, guarda o pedido (`telegram_pendente` em
    jean_config) e responde "⏳ ... tento de novo sozinha em 1 minuto" com o botão "🔁 Tentar
    agora". O despertador tenta em 1, 3 e 10 min e manda a resposta lá; depois disso só o botão
    (até 6 h). Mensagem nova do dono substitui o pedido guardado. Entregue = "info" no Monitor.
  - `JEAN_GEMINI_API` (só teste local, como o `JEAN_TELEGRAM_API`): aponta para um Gemini de
    mentira. Testes: 2 falhas (o motor resolve, 2,9 s), Google fora (6 falhas, pedido guardado,
    8,9 s), botão ainda fora (agenda 3 min), botão com o Google de volta (resposta), botão sem
    nada esperando, despertador entregando, cota do dia com a hora de volta, conversa pela tela.

- **23/12 - lembrar de conversas antigas (ideia B; dono: "quero uma segurança para não bater o
  plano grátis à toa").** A ferramenta `buscar_conversas` já existia (etapa 3), mas varria TODAS
  as mensagens a cada busca (risco ao limite diário de leituras do D1, o mesmo que parou o
  Cortex em 20/11), não tinha período e não achava "nao" em "não". Refeita em `ferramentas.js`:
  - Pede `termos` (até 5 palavras) e período `de`/`ate` (a Jean calcula "semana passada").
    Volta até 8 trechos curtos (2 por conversa) com data, quem falou e o id da fala; acento não
    importa. Sem palavras, lista as conversas do período. `ler_conversa` com `mensagem_id` lê só
    as falas em volta do trecho (menos texto para o Gemini) e corta cada fala em 800 caracteres.
  - Travas: no máximo 5000 falas lidas por busca (as mais novas do período, pelo índice novo da
    migration 0056 em `jean_mensagens(criada_em)`, índice comum para o export do D1 continuar
    funcionando); 40 buscas por dia (`buscas_conversas` no Monitor); só conversas salvas (as
    "não salvas" da voz ficam de fora); visitante não usa. Nada sai da Cloudflare; a VPS não entra.
  - Testado no banco local, chamando a ferramenta direto: acha com e sem acento, respeita o
    período, ignora conversa não salva, lê em volta do trecho, recusa depois de 40 no dia, e a
    consulta usa o índice (EXPLAIN QUERY PLAN).

- **23/12 - Financeiro dentro da Jean (pedido do dono: trocar a planilha "Financeiro" por uma
  página, com a Jean lançando; print da planilha mandado na conversa, não guardado em lugar
  nenhum).** Decisões do dono: dados no banco da Jean (não no Google Planilhas), com "Baixar
  planilha"; lançar também as entradas; meta "ainda não sei" (a página sugere depois); chaves
  Pix guardadas só para consulta; gasto no cartão como prévia da fatura (não soma duas vezes).
  - Página `/projetos/jean/financeiro/` (atalho `/financeiro`, link na lateral da Jean):
    resumo do mês, avisos de vencimento (3 à vista), "Quando pagar" por entrada (salário dia 10,
    adiantamento dia 20) com cada conta/fatura, bolinha de paga, comparação com o mês passado e
    sobra; cartões (gastos lançados x fatura real x sem lançar); guardado com gráfico de 6 meses
    e meta; FGTS à parte; gastos do mês; saldos nas contas; parcelados; combinados; chaves Pix
    com "Copiar". Começa com "Montar igual à minha planilha" (nomes, dias e quem paga do print;
    SEM valores - dinheiro não vai para o código). Saldo, guardado, FGTS e entrada herdam o
    último valor; conta e fatura são do mês. "Baixar planilha" = CSV para Excel/Google, sem Pix.
  - Servidor `financeiro.js`, tabelas `jean_fin_*` (migration 0057), dinheiro em centavos,
    toda escrita auditada (Pix: só banco e tipo, nunca a chave). Item tirado vira ativo = 0
    (histórico fica). Texto livre sem MAIÚSCULAS (como no resto da Jean e na planilha dele);
    máscara em dinheiro e na chave Pix (CPF, CNPJ, telefone, e-mail).
  - Jean: `financeiro_ver` (consulta, sem Pix) e 3 propostas com cartão (`fin_lancar_valor`,
    `fin_marcar_pago`, `fin_gasto`). "gastei 45 no mercado no MP", "a luz deu 187", "a fatura
    do inter veio 1.230", "paguei a luz" viram o cartão SEM o Gemini (financeiroDireto no
    api.js); sem a forma de pagamento, vai para a Jean normal, que pergunta. Foto no Telegram:
    o Gemini lê e propõe. Itens com nome repetido (Mercado Pago saldo/guardado/cartão): a
    Jean manda o tipo.
  - Testes locais: servidor (montar, valores, herança, somas dos dois dias, prévia da fatura
    sem contar duas vezes, guardado/FGTS, meta, recusas de valor/mês inválidos, tirar item),
    pedidos diretos com cartão confirmado, o que a Jean vê (sem a chave Pix), e a tela em 7
    larguras de 320 a 1920 sem rolagem lateral nem toque pequeno, janelas com foco e Esc,
    gasto sem forma recusado, copiar Pix, troca de mês, link na lateral (PC e trilho do tablet).
  - Fica para depois (se o dono quiser): aviso no Telegram de conta perto do vencimento,
    lembrete mensal de atualizar os saldos, Financeiro na coluna "Agora".

- 23/12 - **mês aberto: dezembro fechado** (pedido do dono: "todas as contas de dezembro já
  foram pagas, tudo que for lançado a partir de hoje é para janeiro").
  - Mês aberto por dono (`jean_config 'fin_mes_aberto:<id>'`). A página abre nele, a Jean
    lança nele quando o mês não é dito, e gasto (cartão ou Pix) nunca cai num mês fechado.
  - Migration 0058: abre jan/2027 e marca pagas as contas e faturas de dez/2026.
  - Tela: faixa "dez/2026 fechado" com "Reabrir"; botão "Fechar <mês>" em Quando pagar
    (com confirmação), que marca tudo pago e passa para o mês seguinte; a janela de gasto
    avisa quando o mês exibido está fechado. Rotas POST `/fechar` e `/reabrir`, auditadas.
  - Testes locais: página em janeiro, dezembro pago e sem avisos, "gastei 20 na padaria no
    pix" / "gastei 50 no posto no sicredi" / "a luz deu 201,30" caindo em jan/2027, fechar
    janeiro e reabrir, tela no celular sem erro.

- 28/12 - **Financeiro: assinaturas, avisos no Telegram, resumo do mês, desafio e cópia**
  (pedido do dono: ideias 1, 2, 3, 6, 7 e 8; na 6, cadastrar as assinaturas dele para saber
  quanto paga e separar o que é assinatura na fatura). Migration 0059.
  - Assinaturas (`jean_fin_assinaturas`): nome (lista de serviços comuns para escolher),
    valor, mensal/anual, cartão ou Pix, dia, primeira e última cobrança. Entram sozinhas na
    prévia da fatura (ou no ciclo da entrada, se Pix); anual só no mês de aniversário. Totais
    por mês e por ano, quanto de cada fatura é assinatura. "Cancelei" guarda a última
    cobrança (meses passados continuam contando); "Apagar" é só para cadastro errado.
    "Parece assinatura": gasto com o mesmo nome em 2+ meses e valor parecido, ou na categoria
    Assinaturas, ainda sem cadastro -> "Cadastrar" / "Não é". Gasto de assinatura já
    cadastrada (página ou "gastei 21,90 no spotify no inter") avisa em vez de contar 2 vezes.
  - Avisos no Telegram (despertador, uma vez por dia, `fin_avisos_feito:<id>`): 9h, contas
    que vencem hoje/amanhã no mês aberto com botão "Paguei" (`fp:<item>:<mês>`); no dia
    escolhido, pedido dos saldos (responder a mensagem vira "saldos: ..." e um cartão só, sem
    Gemini); dia 25 às 18h, a meta de guardar do mês (ver abaixo). Liga/desliga na página (bloco "Avisos no Telegram"), padrão
    tudo ligado e saldos no dia 1. Respeita "lembretes no Telegram" desligado.
  - Resumo do mês: ao fechar o mês e no botão "Ver resumo" dos meses fechados (entrou, saiu,
    sobrou, guardou, comparação com o anterior, categorias com assinaturas).
  - Desafio de guardar: nasceu semanal e, no mesmo dia, o dono pediu MENSAL ("prefiro que seja
    feito no mês, guardar dinheiro ou investir"). Virou a "Meta de guardar do mês" (junto com a
    meta que já existia; `fin_meta:<id>` = {valor, desde}): conta os "Guardei" do mês (página
    ou "guardei 100 no Inter", cartão `fin_guardar`; `jean_fin_depositos`, com desfazer), não o
    rendimento; sequência de meses batidos; aviso no Telegram dia 25 às 18h (só quando o mês
    aberto é o do calendário). Migration 0060: quem tinha o semanal ficou com valor x 52 / 12
    por mês (arredondado em R$ 50); meta já existente não muda. Saldos de uma vez: "saldos: Sicredi 1.200, Inter 350" (`fin_saldos`).
  - Cópia de segurança: Pulso › Ajustes › "Baixar cópia" (`GET /api/p/jean/copia`, `copia.js`):
    memórias, notas, tarefas, caderno, listas, lembretes ativos, rotinas e o Financeiro.
    Sem senhas, tokens, chaves Pix (só banco e tipo) e sem as conversas. Bloqueada no
    modo visitante (lista fechada de rotas).
  - Testes locais: 48 conferências no servidor (assinaturas por mês/ano/fatura, anual,
    cancelar, sugestões, frases diretas, desafio e desfazer, resumo, cópia sem Pix, avisos
    pelo despertador com Telegram de mentira, botão Paguei, resposta dos saldos), o que a
    Jean vê (sem Pix) e a tela em 5 larguras (320 a 1920) sem rolagem lateral nem erro.

- 28/12 - **Agente pessoal e da casa: ideias 1 a 4, 6 a 10 e 12** (pedido do dono: "De 1 a 4
  pode fazer..., 6 seria legal..., 7 a 10 pode fazer também e a 12"; a 5, consumo de energia,
  ficou de fora; os aparelhos Smart Life e o controle IR ele ainda vai comprar). Migration 0061.
  - **1. Cenas** (`cenas.js`, `jean_cenas`): nome + passos {aparelho, ação, valor}, cada passo
    pelo comando de sempre (luz/tomada ou TV/ar). "Jean, modo cinema" / "ativa a cena boa
    noite" sem Gemini; `cena_salvar` (direto), `casa_cena`, `cena_apagar` (cartão). Tela: Pulso ›
    Ajustes › Casa › Cenas (Rodar, Editar, apagar com confirmação). Dá para montar antes de ter
    os aparelhos.
  - **2. TV e ar pelo controle infravermelho** (`casa.js`): hub IR Smart Life (categoria
    `wnykq`), controles cadastrados no app (TV = categoria 2, ar = 5), API v2.0 "IR Control Hub"
    da Tuya: teclas da TV por `/keys` + `/raw/command`; ar por `/scenes/command` com inteiros
    (texto a Tuya aceita e não manda nada; erro 30100 tenta pelo índice do controle). "liga a
    TV", "ar em 23 graus", "ar no modo seco", "aumenta o volume 3 vezes", "canal 12" sem Gemini.
    TV IR não sabe se está ligada: a Jean diz "apertei o botão de ligar". Tela: botões rápidos
    (Liga/desliga, Vol −/+, Mudo; ar: Ligar, Desligar, °C). **Falta o dono:** comprar o controle
    IR Smart Life, cadastrar a TV e o ar dentro dele no app e, no projeto da Tuya, autorizar o
    serviço **"IR Control Hub Open Service"** (Cloud › projeto › Service API › Go to Authorize).
    Testado com Tuya de mentira; o primeiro teste de verdade é com ele.
  - **3. Chegando e saindo de casa** (`cenas.js`): o dono compartilha a localização EM TEMPO REAL
    com o bot ("Até eu desativar"); a primeira pergunta "Estou em casa?" marca o ponto da casa.
    Até 150 m = em casa, mais de 400 m = fora (folga para não ficar trocando). Mudou: roda a
    cena escolhida (ao chegar / ao sair, no Pulso) e avisa no Telegram. Guarda só o ponto da casa
    e o estado; por onde ele anda não fica guardado. O webhook do Telegram passou a receber
    `edited_message` (a localização ao vivo chega assim): o bot se ajusta sozinho quando o
    Pulso › Ajustes abre (`situacao`).
  - **4. Previsão só quando ele pergunta** (`quadro.js`, `previsao`): 7 dias, chuva hora a hora
    de hoje e amanhã, UV. "vai chover amanhã?", "previsão da semana", "como vai estar o tempo
    sábado?" sem Gemini; `previsao_do_tempo`. Nada de aviso de chuva por conta própria (dono:
    "minhas roupas não ficam no tempo").
  - **6 e 9. Datas** (`dia-a-dia.js`, `jean_datas`): prazos (uma vez ou repetindo a cada N
    meses) e aniversários (com ano de nascimento, opcional). Ele diz o que é e a data e ela marca
    (`data_marcar`, direto). Telegram às 9h: prazo 7 dias antes, 1 antes e no dia, atrasado uma
    vez; aniversário na véspera e no dia, com uma sugestão de mensagem (modelo local, sem
    Gemini). Botões "Resolvi" (repete = próxima data) e "Lembrar amanhã". Tela: Pulso › Dia a dia.
  - **7. Cobrar o combinado**: quando ele diz que VAI fazer algo com prazo, a Jean propõe
    (`combinar_cobranca`, cartão) perguntar depois. Vira lembrete tipo `cobranca`: na tela "Você
    já conseguiu X?" e no Telegram com "Fiz" / "Ainda não, amanhã" / "Esquece".
  - **8. Rotina que insiste** (`jean_rotinas.insistir`, `jean_rotina_vezes`): "Insistir até eu
    confirmar" (tela) ou `insistir: true`; repete no Telegram a cada 15 min (até 4 vezes) até o
    "Feito" (botão no Telegram, "Feito" no aviso da tela, "tomei o remédio"/"feito" na
    conversa). Histórico de 7 dias na rotina (✓ / ✗).
  - **10. Cardápio**: a Jean monta na conversa e propõe salvar (`cardapio_salvar`, cartão); ao
    confirmar, os ingredientes vão para a lista de compras. `cardapio_ver`. "Acabou o café" põe
    na lista sem Gemini (com uma lista do que não é compra: "acabou a reunião" não entra).
  - **12. Hábitos** (`jean_habitos`, `jean_habitos_dias`): meta de vezes por semana, toque no dia
    para marcar (últimos 7 dias), semanas seguidas batidas. "fui na academia" (se o hábito
    existe) sem Gemini; `habito_criar`, `habito_marcar`, `habitos_ver`, `habito_apagar` (cartão).
  - Pulso ganhou a aba **Dia a dia** (Datas, Hábitos, Cardápio). Cópia de segurança leva datas,
    hábitos, cenas e cardápio (a presença não).
  - Testes locais: 50 conferências pela API e pelo Telegram de mentira (datas e avisos, botões,
    hábitos, lista, rotina que insiste e para quando confirma, cenas, presença indo e voltando,
    zona de folga, nada da rota guardado, cópia), 24 das ferramentas (cartões, cobrança e
    "amanhã", cardápio na lista, TV/ar) e a tela em 320, 390, 962 e 1280 sem rolagem lateral
    nem erro. Corrigido no teste: "desliga o ar" achava a "Luz do qu-ar-to" (nome por pedaço
    agora só com 3+ letras, e TV/ar vão direto ao controle).

- 29/12 - **Avaliação do OpenJarvis e do Kokoro; voz que não troca; escudo, filtro e mais 3
  ideias** (pedido do dono: avaliar os dois projetos abertos com foco em segurança; Kokoro
  recusado por ele, "das 5 ideias pode realizar as 5 dando prioridade as recomendadas 1 e 2").
  - **Avaliação (só leitura do código, nada instalado):** OpenJarvis (Stanford, Apache-2.0) é
    um assistente que roda num PC com Ollama: não encaixa (regra "nada na VPS"); tem estatística
    de uso para a equipe deles (PostHog num IP solto da AWS, desligada por padrão, mas Enter =
    "sim" no terminal), skills do catálogo OpenClaw (centenas de maliciosas achadas em 2026),
    agentes que rodam comandos e WhatsApp não oficial (Baileys). Ficaram só as ideias.
    Kokoro (voz local, Apache-2.0; espeak-ng GPL-3.0): código limpo, só baixa modelo/vozes do
    Hugging Face; mas o português é fraco (3 vozes sem nota, desligadas no kokoro.js) e 86 a
    92 MB não rodam bem no tablet. **Dono decidiu: fora.**
  - **Voz que troca no meio** (motor.js `vozDoGemini`, voz.js): (1) o modelo reserva "lite"
    entrava a cada sobrecarga e soa diferente: agora o principal é tentado 2 vezes (1,2 s entre
    elas) e a reserva só entra com cota do dia, modelo sumido, demora ou 2 falhas; a tela recebe
    `x-jean-voz-reserva` e o Monitor conta `voz_reserva`. (2) A voz do navegador vinha vazia
    na 1ª fala (o Chrome carrega a lista atrasado) e saía a voz padrão: agora carrega ao abrir,
    espera até 1,5 s e lembra a voz escolhida no aparelho (`jean.vozNavegador`). (3) Frases
    curtas ("Oi?") só ficam guardadas se feitas com o modelo principal (cache `jean-falas-v2`;
    a v1 é apagada). Estilo da voz pede a mesma voz e sotaque do começo ao fim.
  - **1. Escudo** (`escudo.js`): resultado de `pesquisar_na_internet`, `ver_agenda`,
    `resumo_do_dia` e `cortex_situacao` vai ao Gemini embrulhado como "conteúdo de fora";
    frase com cara de ordem (pt/en) gera `alerta_de_seguranca` para a Jean contar ao dono e
    evento no Monitor (tipo info, origem "escudo"). Depois de ler algo de fora, as ferramentas
    DIRETAS viram cartão "🛡️ Confirme antes" até o fim da resposta (livres: timer, cronômetro,
    modo visitante, motivo do nome, lista no Telegram); em missão, sempre; em rotina, a marca
    vale para a rotina inteira. Foto e mensagem ENCAMINHADA do Telegram entram marcadas e não
    viram comando direto. Telegram sem prévia de link (o servidor dele não visita endereço
    plantado). Regras novas na personalidade.
  - **2. Filtro do que sai**: antes de ir ao Gemini (conversa, contexto, resultado de
    ferramenta, pesquisa, legenda da foto, texto da voz), CPF e CNPJ válidos, cartão (Luhn,
    começando por 2 a 6), senha/token/chave Pix ditos com ":" ou "é", Pix aleatória e chaves de
    serviços viram "[... oculto]". Falas da própria Jean também. Contagem `filtro_ocultos`.
  - **3. Para onde vão os seus dados**: Pulso › Ajustes › Privacidade e segurança
    (`seguranca.js`, GET `/seguranca`): 6 destinos com o que vai e o que nunca vai e se está
    em uso, contagens de 7 dias e os últimos alertas.
  - **4. Sempre pode** (`sempre-pode.js`): botão no cartão (tela e Telegram) confirma e libera
    o tipo (13 tipos: notas, tarefas, memórias, agenda, ideia, cardápio, cobrança e Financeiro);
    apagar, desmarcar, concluir, Cortex e cartão do escudo nunca. Nunca automático em missão,
    com visitante ou depois de conteúdo de fora. "Voltar a perguntar" em Ajustes.
    POST `/acoes/:id {decisao:'sempre'}`, DELETE `/sempre-pode/:ferramenta`.
  - **5. Passos ao vivo**: evento `passo` na resposta ("Pesquisando na internet...", "Olhando
    a agenda...") mostrado na bolha e no estado da conversa por voz.
  - Testes locais: 42 conferências (filtro com casos que não podem sumir: telefone, valores,
    datas, carimbo de tempo; ordens em pt/en; escudo no executor, missão e rotina; Sempre pode;
    Gemini de mentira conferindo que CPF/cartão/senha não saem), 14 pela API e Telegram
    (passos, cartões, Sempre pode no Telegram, encaminhada, sem prévia), 6 cenários da voz (sobrecarga, cota, demora) e
    as telas em 320, 390, 962 e 1280 sem rolagem lateral nem erro. De novo as 50 + 24 de
    ontem: ok. Corrigido no teste: o aviso do escudo não entrava no Monitor (a tabela só aceita
    tipo erro/info) e mostrava o JSON cru.

### 29/12 - Treinos: academia e calistenia em casa (migration 0062)

Pedido do dono: "uma página para ela me auxiliar em relação aos treinos, tanto calistenia (sem
aparelhos, em casa) quanto academia, para melhorar condicionamento e perder peso; separar
corretamente os treinos e me ajudar a montar o planejamento, para saber quais exercícios fazer
para quais músculos".

- Página **Treinos** dentro da Jean (`/treinos`, atalho na lateral abaixo do Financeiro), abas
  Hoje, Plano, Exercícios e Progresso. Na primeira vez, 4 perguntas: nível; o que é cada dia
  (Academia / Casa / Descanso, padrão seg-qua-sex academia, ter-qui casa); tempo por treino;
  o que tem em casa (barra, elásticos, halteres, banco); dores (joelho, ombro, lombar, punho).
- **O plano é montado por regras fixas no servidor (`treinos.js`), sem IA**: igual toda vez,
  sem gastar cota. Academia 1-3 dias = corpo inteiro A/B/C; 4 ou mais = superior/inferior
  alternados; sempre com cardio no fim (15-25 min, 10 se o treino é de 30-45 min). Casa =
  circuito de calistenia A (força) e B (condicionamento), com voltas e tempo pelo nível
  (iniciante 3 voltas 30 s/30 s; intermediário 4 voltas 40/20; avançado 5 voltas 45/15).
  Dor marcada tira os exercícios de risco; equipamento que não tem tira os que precisam dele.
  Vaga sem opção boa fica de fora em vez de repetir exercício (achado no teste: dor no joelho
  deixava 3x leg press no dia de pernas).
- **Biblioteca com 79 exercícios** (`treinos-catalogo.js`, 41 de academia e 38 de casa), cada
  um com músculos, passo a passo, erros comuns, nível e cuidado. Filtro por lugar e músculo.
- Hoje: academia com séries para preencher (repetições e carga já vêm da última vez) e
  sugestão de progressão ("última vez 3x12 com 20 kg → suba para 22 kg"); casa com **relógio do
  circuito** (prepare 10 s, fazendo/parado, descanso entre voltas, vibra no celular). Dá para
  fazer o treino de outro dia e registrar "Outra atividade" (bola, caminhada). Salvar marca o
  hábito do Dia a dia se existir um chamado academia/treino/calistenia/exercício.
- Plano: semana inteira, contagem de exercícios por músculo e "Trocar" (só por outro do
  mesmo músculo e lugar que caiba nas dores; o servidor confere). "Meu perfil" refaz o plano
  (o anterior fica guardado, inativo).
- Progresso: treinos por semana (8 semanas, academia/casa/outra, linha da meta), peso com
  gráfico e cintura, maiores cargas e últimos treinos; tudo apagável com confirmação.
- Jean: `treino_hoje`, `treino_plano`, `exercicio_explicar` (exercício ou músculo),
  `treino_progresso` (consultas); `treino_registrar` e `peso_registrar` (na hora; viram
  cartão pelo escudo se vierem depois de conteúdo de fora). Sem Gemini: "qual o treino de
  hoje", "fiz o treino", "pesei 82,5". Personalidade: não é médica nem nutricionista; dor forte
  = parar; perder peso depende da alimentação; celebrar constância, não só o peso. Visitante
  não vê. Cópia de segurança e "Para onde vão os seus dados" incluem os treinos. Tudo audita.
- Testes locais: gerador em todas as combinações (3 níveis × 0-6 dias de academia ×
  equipamento × dores × 30/60/90 min, 34.494 conferências), 48 pela API/conversa/ferramentas e
  67 de tela em 320, 390, 962 e 1280 (sem rolagem lateral nem erro). Regressão: escudo 42 +
  12, Dia a dia 24 + 50, ok. Corrigidos nos prints: prancha vinha com "10" em vez de 30 s e a
  lista de dias com letra pequena.

### 29/12 - Treinos em sequência (pedido do dono, migration 0063)

Pedido: "hoje o treino é costas e bíceps... eu sigo um dia peito e tríceps, outro costas e
bíceps, outro pernas e ombros, e tento encaixar antebraços... não é planejado por semana, tem
segunda que é costas e tem segunda que é perna, varia dos treinos realizados... para manter
sempre um plano mesmo que eu falte um dia".

- O plano deixou de ser por dia da semana: é uma **sequência** que anda pelos treinos feitos.
  O próximo é sempre o que vem depois do último registrado; faltou um dia, o próximo continua o
  mesmo. Treino registrado com data antiga não passa na frente do mais novo.
- Divisões (perfil): **a do dono, padrão** (Peito e tríceps → Costas e bíceps → Pernas e
  ombros), Superior/Inferior A-B e Corpo inteiro A-B-C. O perfil pergunta "qual treino você faz
  hoje" (dono: costas e bíceps) e quantas vezes por semana na academia e em casa (meta, não dia
  fixo; até 6). Refazer o perfil sem escolher continua de onde parou.
- Antebraço encaixado: rosca de punho/inversa no dia de peito (no de costas a pegada já cansa),
  caminhada do fazendeiro no de pernas; abdômen e posterior de ombro como extras. Extras saem
  primeiro quando o tempo não dá (30 min = 4 exercícios, 45 = 5, 60 = 6, 75 = 7, 90 = 8) e não
  entram se o músculo já está no treino. 4 exercícios novos (grupo "Antebraço e pegada": rosca
  de punho, rosca inversa, caminhada do fazendeiro e, em casa, pendurar na barra).
- Calistenia em casa = sequência própria (A força, B condicionamento), para os dias sem academia;
  não mexe na vez da academia.
- Hoje: "Próximo: Costas e bíceps", último feito e há quantos dias (10+ dias: aviso de usar ~10%
  menos carga), lista para fazer outro ("fora da ordem: a sequência continua a partir deste").
  Plano: cartões 1º, 2º, 3º com o próximo destacado. Progresso: meta = academia + casa da semana.
- Plano antigo (por dia) vira sequência sozinho na primeira abertura (auditado); sessões ganham
  a chave do treino (`treino`) e o perfil a `divisao` (0063).
- Jean: "qual o meu treino de hoje" / "qual o próximo treino" (próximo, último e o de casa),
  "fiz o treino" (o próximo), "fiz costas e bíceps", "fiz perna", "treinei em casa"; "fiz o
  almoço" e "acabei" não registram nada.
- Testes: gerador 4.095 planos (3 divisões × níveis × tempos × dores × equipamento × começo)
  sem falha; 28 pela API/conversa; 57 de tela em 320, 390, 962 e 1280; regressão escudo 42 + 12,
  Dia a dia 24 + 50. Corrigidos nos testes: refazer o perfil voltava a casa para o circuito A;
  títulos com maiúscula em toda palavra; iniciante ganhava mesa e cadeira flexora juntas.

### 30/12 - Desenhos dos exercícios (pedido do dono)

Pedido: "adicionar uma imagem de exemplo do exercício para que eu saiba exatamente qual é e o
aparelho". Opções apresentadas: vídeo pelo YouTube, foto do aparelho tirada por ele, desenhos
livres do wger ou desenhos por IA. **Escolha do dono: desenhos livres do wger.**

- Ficaram só os desenhos da **Everkinetic** (e 1 do próprio wger.de), traço preto, licença
  **CC BY-SA 3.0**: 18 pares (início e fim do movimento) para **20 dos 83 exercícios** (supinos,
  voador, crossover, remadas baixa e curvada, desenvolvimentos, elevação lateral, roscas,
  afundo, flexoras, mergulho, elevação de pernas). Mapa em `DESENHOS` (`treinos-catalogo.js`),
  arquivos em `public/projetos/jean/treinos/desenhos/w<id wger>-1|2.webp` (36 arquivos, 524 KB,
  recortados, em cinza e reduzidos: "adaptados" no crédito).
- **Fora, de propósito:** as outras imagens do wger são enviadas por usuários e muitas foram
  copiadas de sites comerciais (uma "prancha" era uma tabela de estatística); as fotos do
  free-exercise-db (o próprio autor avisa que o direito autoral é incerto); e o acervo
  "everkinetic-data" do GitHub (traço diferente e licença GPL posta por quem não é o autor).
  Por isso a cobertura ficou menor que os ~50% estimados ao dono.
- Cada par foi conferido a olho; mergulho e supino com halteres tiveram início e fim invertidos
  para bater com o "Como fazer".
- Tela: ficha do exercício mostra Início e Fim lado a lado (quadro claro também no tema escuro)
  com o crédito e o link da licença; no Hoje, o botão "i" vira a miniatura do desenho. Sem
  desenho, a ficha fica como antes. Teste: 40 ok em 320, 390, 962 e 1280, sem erro.
- Leg press, puxada na frente, extensora, cadeira abdutora, tríceps na corda e a calistenia não
  têm desenho livre conferido: se o dono quiser, completar com outra das opções (vídeo do
  YouTube ou foto dele).

## Visual estilo Jarvis e identidade nova (30/12/2026)

Pedido do dono: ideias visuais inspiradas no Jarvis e uma cara nova para a página. De 8 ideias,
6 feitas e 2 guardadas (abaixo). Nada disto chama o Gemini nem grava no banco.

- **Temas** (`tema.css`, `tema.js`): cores e letras da Jean, do Financeiro e dos Treinos num lugar só.
  Fênix (padrão, brasa e ouro), Reator (azul) e Ametista (violeta), em Pulso › Ajustes › Aparência;
  a escolha vale por aparelho (`localStorage jean.tema`). O papel de cada cor está no topo do CSS.
  Letras: Saira (títulos e números) e Hanken Grotesk (texto).
- **Esfera de partículas** (`esfera.js`): vira o assunto (nuvem, sol, chuva, halter, dinheiro, agenda,
  vídeo, sino) e mostra a contagem do timer. Diminui as partículas sozinha se o aparelho engasgar.
- **Painéis** (`visoes.js`, `paineis.css`; servidor `visao.js`, `GET /visao/<tipo>`): mês, treino, agenda,
  clima, Cortex e dia aparecem junto da resposta. "Mostra meu mês / a agenda / o clima / meus treinos /
  o Cortex / o mapa" funciona sem Gemini. No modo visitante só o clima abre (o resto responde 423).
- **"Bom dia" em tela cheia** (`cinema.js`): só quando ele pede; os cartões acendem conforme a fala.
- **Corpo holográfico** (`corpo.js`): aceso = treinado em 7 dias; piscando = próximo treino. No painel
  de treino e em Treinos › Progresso. Os números vêm de `musculos()` em `treinos.js`.
- **Mapa dos projetos** (`mapa.js`): cada projeto é um planeta. Projeto com `"jean": false` não aparece.
- **Sons** (`sons.js`): feitos no navegador, com botão de desligar em Aparência. Calados no não perturbe,
  na conversa por voz, enquanto ela fala e no quadro noturno.
- **Defeito antigo achado no teste:** o botão "J" e o Ctrl+K das outras telas abriam uma janela vazia
  desde 24/11 (o cabeçalho `frame-ancestors 'none'` barrava o próprio hub). `public/_headers` agora
  libera só `/projetos/jean/*` e só dentro do próprio endereço; outros sites seguem bloqueados.

### Ideias guardadas pelo dono (não fazer sem ele pedir)

- **Controle com a mão pela webcam:** girar o mapa, passar painéis e fechar com gestos. Só no PC, com
  MediaPipe rodando no navegador (a imagem não sai do PC). A câmera está bloqueada em `public/_headers`
  (`camera=()`): liberar só para a página da Jean, com botão de ligar e aviso visível. O dono: "mesmo que
  seja uma brincadeira de poucos dias poderia ser bem legal".
- **Holograma de verdade:** acrílico inclinado a 45° sobre um tablet ou celular sobrando (Pepper's ghost).
  Falta uma tela só com a esfera, fundo preto e imagem espelhada; o dono compra o acrílico.

## Financeiro: contas fixas separadas dos gastos (01/01/2027)

Pedido do dono: as colunas do salário e do adiantamento são só para o que é fixo todo mês.

- **Gasto avulso no Pix/débito não entra mais na lista nem no total da coluna**: fica só em "Gastos do
  mês" (com o total do Pix e o do cartão). Continua descontando da **Sobra do mês** no topo, que mostra
  "contas X + gastos Y". Na coluna, a linha virou "Sobra depois das contas". A Jean recebe as duas.
- Assinatura e parcela no Pix continuam na coluna (são previsíveis); mudam nos blocos delas.
- **"Editar contas"** em cada coluna: renomear, mudar o dia, trocar quem paga, criar conta ou cartão e
  remover. Rota `PUT /financeiro/contas-fixas`, num lote só (entra tudo ou nada), com auditoria. Nada
  grava antes do Salvar. Remover = `ativo = 0`: some da página em todos os meses, mas os valores ficam.

## Financeiro: gasto desconta da conta ou soma na fatura (01/01/2027)

Pedido do dono (pagou o licenciamento no débito do Mercado Pago e o saldo não mudou).

- **Pix/débito:** o lançamento pergunta de qual conta saiu e desconta do saldo dela (`conta_id` e `aplicado`
  em `jean_fin_gastos`, migration 0066). "Dinheiro / não descontar" só anota. Conta sem saldo lançado não
  é descontada. Saldo pode ficar negativo, com aviso antes.
- **Cartão:** soma na fatura do mês. Sem valor lançado, a fatura começa pela prévia (gastos, parcelas e
  assinaturas). "Somar na fatura" pode ser desmarcado quando o gasto já está no valor lançado.
- **Gasto antigo:** tocar nele em "Gastos do mês" e escolher a conta. Trocar de conta devolve à anterior;
  apagar o gasto devolve ao saldo ou tira da fatura (fatura paga não muda).
- **Jean e Telegram:** pergunta a conta quando não foi dita, e o cartão mostra como fica o saldo ou a fatura.
- Gasto e desconto vão no mesmo lote do banco.
- **Conta fixa e fatura (migration 0067, mesmo dia):** marcar como paga pergunta de qual conta saiu (já vem
  marcada a do mês passado) e desconta. Desmarcar ou limpar o valor devolve; mudar o valor ajusta só a
  diferença. Tela, Jean ("paguei a luz pelo Inter") e Telegram (o "Paguei" vira a lista de contas).
  "Fechar mês" marca o que sobrou como pago SEM descontar. Tudo passa por `gravarValor`.

## Próximo passo

- Agente: Modo escuta no ar (17/12), falta o dono testar no tablet com a voz dele e dizer
  se atende/dispara à toa. Telegram no ar (17/12), falta o dono ligar em Pulso › Agenda.
  Rotinas e avisos no Telegram no ar (18/12). C (comandar os projetos) no ar em 19/12 (só o
  Cortex). Despertador no ar em 19/12: falta conferir no Monitor se ele bate (depende da
  permissão Workers Scripts: Edit no token do deploy).
- Casa (Smart Life/Tuya) pronta e testada com uma Tuya de mentira (19/12): falta o dono comprar
  um controlador Smart Life para a fita e seguir o passo a passo acima. 28/12: cenas, TV/ar
  (controle IR; autorizar "IR Control Hub Open Service" na Tuya) e chegar/sair de casa
  (localização em tempo real no Telegram) prontos, esperando os aparelhos.
- Agenda Google: falta o dono conectar (Pulso › Agenda) e o primeiro lembrete real.
- Treinos (29/12): plano em sequência no ar; o dono usar umas semanas e dizer se a ordem, o
  antebraço e o tempo batem com a rotina dele. A academia dele tem leg press, polias e máquinas (confirmado pelo
  dono em 29/12): o catálogo de academia serve inteiro, sem restringir aparelho.
- Segurança (29/12): escudo, filtro, Sempre pode e passos ao vivo no ar; ver no uso real se o
  escudo segura demais (cartão onde não precisava) ou se o filtro esconde algo que não devia.
- Futuro: segundo fator (TOTP) no login do hub (dono, 18/12).
- Pendente: botão da Jean no Cyberidle (dono pediu para não mexer agora).
