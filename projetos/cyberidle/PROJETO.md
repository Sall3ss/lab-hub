# Cyberidle

Projeto do Lab Hub (slug `cyberidle`), criado em 15/10/2026.

## Ideia

Idle cyberpunk moderno em **visão lateral**: um time de até 4 mercenários das ruas (Street
Samurai, Cyber Monk, Gunslinger, Netrunner, Biohacker) avança sozinho pelos distritos de uma
megacidade, luta ondas de inimigos e enfrenta o chefe de cada distrito. Inspirado no jeito de
funcionar dos idles atuais (time de heróis, fases com chefe, progresso offline, coleção): só a
mecânica do gênero, nada de nomes, arte ou telas de outro jogo.

Até 22/12/2026 era um idle no estilo Tibia (base `TB Idle.zip`); o dono quis recomeçar (ver
Decisões). O jogo antigo está guardado na tag `arquivo/cyberidle-tibia`.

## Objetivo

Um idle que dá vontade de voltar: progresso visível a cada minuto, time que cresce, coleção
de companheiros (robôs e IAs "hackeados" dos inimigos, etapa 2) e o mesmo progresso no PC e
no celular pela conta na nuvem.

## Fase

Beta.

## Onde mora (e só aqui)

| O quê | Onde |
| --- | --- |
| Jogo (HTML/CSS/JS puro, sem build: o que está aqui é o que vai ao ar) | `projetos/cyberidle/site/` |
| Regras e números (classes, distritos, inimigos, custos) | `site/js/dados.js` |
| Motor da luta (passo de 100 ms, ondas, chefe, offline, compras) | `site/js/jogo.js` |
| Desenho (canvas lateral, cenário por código, efeitos) | `site/js/cena.js` |
| Conta e salvamento na nuvem (lado do navegador) | `site/js/nuvem.js` |
| Telas, laço e salvamento (liga tudo) | `site/js/principal.js`, `site/index.html`, `site/estilo.css` |
| Arte dos personagens e monstros (feita em IA pelo dono) | `site/assets/personagens/`, `site/assets/monstros/` |
| Endereço no ar (projeto Pages `cyberidle-game`, separado do hub) | https://cyberidle-game.pages.dev |
| Contas e salvamento (Pages Functions, publicadas junto com o jogo) | `projetos/cyberidle/nuvem/functions/api/nuvem/[[rota]].js` |
| Tabelas da nuvem (D1 do hub, prefixo `cyberidle_`) | `migrations/0002_cyberidle_nuvem.sql`, `0003_cyberidle_mundo.sql`, `0054_cyberidle_zerar.sql` |
| Jogo ANTIGO (estilo Tibia), código e rotas de ranking/mercado | só na tag `arquivo/cyberidle-tibia` (apagados do repositório em 22/12/2026) |
| Esta ficha | `projetos/cyberidle/PROJETO.md` |
| Rotas de servidor do hub | `projetos/cyberidle/api.js` (só `/ping`; o jogo não usa) |

## Como funciona o jogo

- Tudo roda no navegador (regra do dono: nada na VPS). O motor anda em passos fixos de 100 ms;
  a tela desenha o que o motor diz. Aba escondida ou fechada: ao voltar, até 5 min são
  simulados de verdade; mais que isso vira ganho estimado (60% da renda medida, até 8 h).
- Fase = 3 ondas; a cada 10 fases um chefe com 30 s para vencer. Perdeu: volta uma fase e
  desliga o "Avançar sozinho" (o jogador sobe o time e tenta de novo).
- Moeda: Edinho. Sobe o nível de cada membro (x1, x10, Máx) e recruta até 4 (100 / 1.000 / 8.000).
- Salvo no aparelho a cada 5 s (`cyberidle.salvo.v2`). Com conta: nuvem a cada 60 s quando
  mudou e ao sair da aba; outro aparelho salvou antes (409) = pergunta qual progresso fica.
  Ao entrar, fica o de maior progresso (o login e a senha das contas antigas continuam valendo:
  mesma conversão PBKDF2 do jogo antigo).
- Na primeira abertura, cada aparelho apaga o banco local do jogo antigo (IndexedDB `cyberidle`)
  e as chaves velhas; mantém só a conta (`cyberidle.nuvem`).

## Atualizar o que está no ar

Não há build: editar `projetos/cyberidle/site/`, conferir local
(`node <servidor estático> projetos/cyberidle/site 8795`) e fazer commit e push na main. O deploy
publica o hub e, no mesmo job, o jogo no projeto Pages `cyberidle-game`.

## Estado

**23/12/2026 - vagas do time por fase + Edinho (pedido do dono: o time enchia antes da 5-7). PUBLICADO em 23/12.**

- Cada vaga nova pede o recorde de fase E Edinho (`VAGAS_TIME` em `dados.js`): 2ª na fase 2-1
  (venceu o 1º chefe) + 1.000; 3ª na 3-1 (2º chefe) + 15.000; 4ª na 6-1 (5º chefe) + 400.000.
  Antes era só Edinho: 100, 1.000 e 8.000. Pelo recorde, o Reinício de rede não tira a vaga.
- Tela: "A 2ª vaga abre ao chegar na fase 2-1 (seu recorde: 1-8) e custa 1,00K Edinho"; botão
  "Recrutar · abre na fase 2-1" desativado. Objetivo de recrutar mostra primeiro a fase que
  falta, depois o Edinho. Objetivos reordenados para seguir as vagas.
- Quem já tem o time cheio fica com ele (nada é tirado).
- Robô de equilíbrio (jogando sem parar e guardando Edinho para a vaga): 2ª aos 6 min, 3ª aos
  36 min, 4ª aos 112 min na fase 6-4 (antes: 2, 29 e 71 min, na 5-1). Testada e recusada a 3ª
  vaga na 4-1: com 2 no time o robô ficou mais de 1 h preso no chefe da 3-10.
- Observação para depois: os Núcleos ainda disparam depois da 2ª hora (≈195 Núcleos em 2h30 no
  robô); se o jogo ficar fácil demais no fim, o ajuste é ali.

**23/12/2026 - página inicial (pedido do dono: "não abrir o site sempre direto no game"). PUBLICADA em 23/12 (commits 3ba237a e 3696c0c), conferida no ar no PC e no celular.**

- `/` agora é a página inicial e o jogo mudou para `/jogar/` (`site/jogar/index.html`, caminhos
  absolutos: `/estilo.css`, `/js/principal.js`, `/assets/...`). O logo do jogo volta para o início.
  O progresso não muda de lugar (mesmo aparelho, mesmo localStorage, mesma nuvem).
- Abertura com a cidade do jogo andando atrás (a mesma cena em modo vitrine, sem barras,
  trocando de distrito a cada 8 s; no PC o time anda à direita do texto, no celular a cena fica
  inteira em cima). Botão "Jogar agora", ou "Continuar" com fase, recorde e tamanho do time
  quando já existe progresso no aparelho; "Conectado como ..." quando há conta.
- Seções: Como funciona (4 cartões), Escolha sua classe (as 5, com especial), Os distritos (as
  5, com regra e chefe), Quem chegou mais longe (top 5 da nuvem, com vazio, erro e "Tentar de
  novo") e chamada final. Classes e distritos saem de `dados.js`: nunca ficam desatualizados.
- Arquivos: `site/index.html`, `site/home.css`, `site/js/home.js`; `cena.js` ganhou o modo
  vitrine (`opcoes.vitrine`, `frenteTime`).
- Correção (23/12, dono viu no ar): retratos do Time, Recrutar, Coleção e escolha de classe
  sumiram com a mudança para `/jogar/` (caminho `assets/` relativo). Agora `/assets/`; teste novo
  de imagem quebrada em todas as abas.
- Conferido: PC 1280, tablet 768, celular 390 e 320 (com reduzir movimento), link "Pular para o
  conteúdo", ranking cheio/vazio/erro, "Continuar" levando ao jogo; varredura de larguras ok nas
  duas páginas; testes do jogo em `/jogar/` ok.

**23/12/2026 - visual v2 "cyberpunk de jogo" (pedido do dono: "mais bonito tipo o Valor Idle, só que cyberpunk"). PUBLICADO em 23/12 junto com a etapa 5 (commit bc69693), conferido no ar.**

Do Valor Idle (valoridle.com.br) só foram tomadas as qualidades: fundo vivo, fonte pixelada,
painéis emoldurados, botões grossos. Nada de nome, arte ou tela dele. Tudo desenhado por código.

- **Cena (`site/js/cena.js`):** cidade em camadas: céu com lua e estrelas, prédios ao longe
  com antenas piscando, holo-painéis flutuando (com falha de imagem), carros voadores, prédios
  perto com letreiros de escrita inventada (alguns com mau contato), fios, névoa da cor do
  distrito, rua molhada refletindo a cidade e um primeiro plano escuro embaixo. Cada distrito
  tem peça própria: Neon Baixo (placas verticais), Doca Ácida (guindastes, contêineres, chuva
  verde), Torre Cromo (megatorre e holofotes), Mercado Fantasma (varais de lanternas, toldos),
  Núcleo (anel gigante pulsando, pilares de dados). Chuva fina em todos.
- **Personagens:** respiração (estica e encolhe a partir dos pés), passo com balanço, golpe com
  preparo antes do avanço, recuo ao apanhar, clarão branco com separação de cor (ciano/magenta),
  inimigo chegando "digitalizado" e morte em fatias que escorregam. Luz colorida no chão.
- **Efeitos:** faíscas no acerto, meia-lua nos golpes de perto, tiro com brilho e clarão do cano,
  anéis hexagonais, cruzes de cura, pedaços de dados e Edinho voando para o canto do saldo,
  números que estouram e assentam, faixa amarela e preta "ALERTA: CHEFE DO DISTRITO".
- **Site (`estilo.css`, bloco "Visual v2"):** fontes Silkscreen (logo e títulos) e Tiny5
  (abas, botões, nomes); a Pixelify Sans foi testada e recusada (o 5 parecia S). Logo em
  degradê com uma "falha" rápida a cada 7 s. Painéis de vidro escuro com cantoneiras
  ciano/magenta, botões com relevo que afundam no toque (ciano = ação principal, magenta =
  baú de chefe e reinício, amarelo = evoluir), abas com brilho, títulos de seção com losango,
  janelas com moldura e entrada suave, tela do jogo como monitor (vinheta e varredura no CSS).
  Fundo da página: cidade em silhueta (SVG de 2 KB) e chão em grade em perspectiva. Cartão do
  time com o botão de subir embaixo, largo (o nome não quebra mais); painel com 420 px em telas
  de 1200 px ou mais.
- **Reduzir movimento:** sem tremida, sem chuva, sem carros andando, sem esticar, sem fatias,
  faixa do chefe parada; só o essencial pisca.
- **Desempenho (skill game-detail-bar, celular simulado 4x mais lento e sem placa de vídeo):**
  a primeira versão fazia 83 ms por quadro (o jogo antigo, 50 ms). Medido camada por camada:
  pesavam girar os personagens, os brilhos grandes embaixo deles e camadas de tela cheia. Agora
  a cidade fica pronta em 2 camadas e só é refeita quando o time anda; sem giro; luz do chão
  em elipses; vinheta no CSS. Resultado: **33 ms, mais leve que o jogo antigo**.
- Conferido: 5 distritos e chefe em print, PC 1280, celular 390 e 320, reduzir movimento,
  janelas, abas; varredura de larguras ok; testes da etapa 5, chips, ranking e jogo novo ok,
  sem erro e sem rolagem lateral.
- Skill nova: `game-visuals` (gamedev-skills, Apache-2.0). `game-ui-ux` ficou de fora (feita
  para Godot/Roblox e repete as skills de interface).
- Próximo, se o dono quiser: arte pintada (prompts para gerar fundos e personagens na IA).

**22/12/2026 - etapa 5: ideias tiradas das skills de jogo (pedido do dono). PUBLICADA em 23/12 (commit bc69693).**
Som ficou para depois (dono). Tudo conferido local no PC, 390 e 320, com "reduzir movimento", sem erro:
- **Objetivo à vista** (linha "Objetivo" embaixo da luta, com barra): 9 objetivos em ordem (fase 1-5,
  recrutar, chefe 1-10, chip, ..., fase 4-1); cada um cumprido dá 1 baú comum. Depois deles: o próximo
  chefe, ou "reinicie a rede" quando render pelo menos o que já tem de Núcleos. Salvo antigo pula os
  já cumpridos sem dar baú.
- **Drone de dados**: passa pela cena a cada 3-5 min (o 1º com 90 s; `?qa=1` traz em 3 s para teste);
  tocar ou Enter dá Edinho em dobro por 60 s ("2x por N s" ao lado da renda). Ignorar não custa nada.
  Para quando o mouse está em cima ou com foco; com reduzir movimento fica parado no canto.
  O dobro não entra na renda da aba fechada.
- **Peso nos grandes momentos**: tremida e zoom curto na cena (nunca nos painéis) ao vencer chefe,
  especial, evolução e hack novo; clarão no chefe e no renascimento. Nada com reduzir movimento.
- **Especiais das classes** (barra amarela fina sob a vida, % no cartão do Time): Corte em linha
  (Samurai, 2,5x em todos), Rajada de punhos (Monk, 5 socos, último crítico), Ricochete (Gunslinger, 3
  tiros 2x pulando), Curto-circuito (Netrunner, trava todos 3 s e triplica a chance de hack de quem cair
  travado), Reinício vital (Biohacker, levanta caídos com 50% ou cura 40% de todos).
- **Regras dos distritos** (nome no topo, texto na Coleção e aviso ao chegar): Doca Ácida - chuva ácida
  (4% da vida a cada 5 s, nunca derruba; chuva verde na cena); Torre Cromo - escudos (40% da vida, leva
  metade do dano, vantagem de tipo quebra 3x mais rápido; barra azul); Mercado Fantasma - camuflagem (3 s
  invisíveis, só área acerta; Netrunner revela); Núcleo - sobrecarga (+15% de ataque dos inimigos a cada 8 s).
- **Chips com efeito** (só Raro para cima; 40% dos chips Raro+ dos baús): Vampiro (cura parte do dano),
  Ricochete (chance de o golpe pular para outro inimigo), Sobrecarga (especial carrega mais rápido). Forja vale.
- **Reinício de rede** (seção no fim da aba Time, com janela de confirmação): abre na fase 4-1; zera
  fase, Edinho e níveis (time e companheiros); ficam time, coleção (estágios e cópias), chips, baús e o
  **recorde** (`faseRecorde`, usado pelo ranking, pela 2ª vaga de companheiro e pelos objetivos). Rende
  Núcleos = ((fase - 21) / 5)^1,6 (4-1: 3, 5-1: 9, 6-1: 17); cada Núcleo +10% de ataque e Edinho.
  Escolha medida em simulação de 6 h (robô ganancioso): com Núcleos exponenciais e +25% o jogo
  disparava (fase 200 em 4 h); assim o 1º renascimento vem ~45 min, fase ~110 em 2 h e o ritmo freia
  (171 em 5h30), abaixo do limite do ranking. A escolha entre nuvem e aparelho agora compara recorde,
  depois Núcleos.
- A nuvem (placar) passou a usar `faseRecorde`; testado com banco de teste.

**22/12/2026 - etapa 4: ranking na nuvem (pedido do dono).** Aba **Ranking**
(entre Chips e Conta) com 3 placares: **Mais longe** (fase mais longe; empate, quem chegou antes),
**Coleção** (estrelas de evolução; empate, mais formas) e **Chefes** (vencidos, contando
repetidos). Top 50, com a linha de quem está jogando marcada e, se estiver fora do top, "Seu
lugar" embaixo. Aberto para quem não tem conta (com convite "Criar conta"). A nuvem calcula tudo
**a partir do save** que já recebe a cada salvamento (tabela `cyberidle_placar`, migration 0055):
o jogador não manda números à parte. Número que não fecha (fase alta demais para o tempo de
conta, forma de distrito não alcançado, coleção maior que os hacks) tira a conta do placar
público e mostra o motivo só para ela; o save nunca é recusado. Regras em
`nuvem/functions/api/nuvem/[[rota]].js` (espelham `dados.js`: mudou distrito/forma/cópias lá, mudar
lá também). Limite honesto: o jogo roda no navegador, então isso barra número absurdo, não um
trapaceiro paciente. Junto: o nome de usuário longo no topo empurrava a página para fora da tela
do celular (defeito desde a etapa 1); agora é cortado com "…". Conferido local no PC, 390 e 320
(nome de 20 letras), com a função da nuvem num banco de teste: visitante, criar conta pelo
ranking, os 3 placares, erro da nuvem com "Tentar de novo", teclado, sem rolagem lateral, sem erro.
As tabelas antigas da 0003 (ranking/mercado/entregas do jogo Tibia) seguem vazias; apagar só com
a regra de remoção.

**22/12/2026 - etapa 3: chips, baús e forja (pedido do dono).** Aba **Chips** (a aba Recrutar
foi para dentro da aba Time, para caber no celular). Chip de Ataque, de Blindagem (vida) e de
Reflexo (velocidade), em 5 raridades (Comum, Incomum, Raro, Épico, Lendário; bônus de +6% a +60%
no ataque, por exemplo). Cada membro do time leva 2 chips; tocar no chip encaixado devolve ao
estoque. **Baús**: o chefe dá um baú de chefe na primeira vitória (Incomum ou melhor); inimigos
comuns deixam baú comum (0,4%) e o chefe repetido 15%; dá para comprar baú comum com Edinho (60x a
recompensa de um inimigo da fase mais longe). Chances mostradas na tela. **Forja**: 3 chips
iguais viram 1 da raridade acima. Com a aba fechada também acha baús (até 10 por volta). Salvos
das etapas 1 e 2 continuam valendo. Conferido local no PC e no celular, 320 a 1920 px, sem erro.

**22/12/2026 - etapa 2: companheiros hackeados (pedido do dono).** Cada inimigo comum derrotado
tem 1% de chance de ser hackeado (1,5% com Netrunner no time); o chefe entrega uma cópia garantida
na primeira vitória da fase (repetindo, chance x5). A primeira vez libera o companheiro na aba
**Coleção** (9 formas, as que faltam aparecem em silhueta com o tipo e os distritos onde surgem);
as repetidas viram cópias para **evoluir** (5 cópias para o estágio 2, 20 para o 3, cada estágio com
nome próprio, ex.: Drone-inseto, Enxame-vespa, Rainha-colmeia). Até 2 em campo (a 2ª vaga abre na
fase 3-1), lutando atrás do time, com nível comprado com Edinho. **Tipos**: Digital vence
Mecânico, Mecânico vence Biológico, Biológico vence Digital (1,5x de dano e 0,7x recebido; número
laranja com "!" na tela). Com a aba fechada também hackeia (pelo ritmo de abates, até 30 por
volta). Salvos da etapa 1 continuam valendo (campos novos completados ao abrir). Conferido local
no PC e no celular, 320 a 1920 px, teclado e reduzir movimento, sem erro.

**22/12/2026 - recomeço: Cyberidle novo, etapa 1 (pedido do dono).** Jogo refeito do zero em
visão lateral (decisão abaixo, em Decisões). No ar no mesmo endereço; contas mantidas,
personagens, ranking, mercado e entregas zerados (migration 0054). Etapa 1 pronta: escolha da
classe inicial, luta automática por ondas com chefe a cada 10 fases, 5 distritos com cenário
próprio, subir nível (x1/x10/Máx, com "faltam X Edinho"), recrutar até 4, avançar sozinho ou
escolher a fase, ganho com a aba fechada (até 8 h), conta e salvamento na nuvem. Conferido local
no PC (1280) e no celular (390), de 320 a 1920 px sem nada para fora, abas pelo teclado,
janelas com Esc, "reduzir movimento" sem animação e sem erro no console.
Próximas etapas: (2) companheiros hackeados, feita no mesmo dia (acima); (3) chips com
raridade e forja, baús; (4) ranking novo na nuvem; depois masmorras e PvP assíncrono. Limpeza
(22/12, "pode remover" do dono): saíram `projetos/cyberidle/jogo/`, `nuvem/lib/itens.js` e as
rotas de ranking, mercado e entregas da nuvem (login, conta e salvamento intactos, testados
contra um banco local). As tabelas `cyberidle_ranking/mercado/entregas` ficam, vazias, até a
etapa 4 decidir o ranking novo.

**22/12/2026 - revisão de interface com as skills (base + revisão completa + varredura de
larguras, pedido do dono).** Conferido em cópia local no PC (1280) e no celular (390) e de 320 a
1920 px. Corrigido:
- **Menu do topo sumia no celular e no tablet** (Helper, Mercado, Rank, Loja...: `.nav-icons` com
  `flex: 1` preso em 0 px pela regra `.topnav > * { flex-shrink: 0 }`). Até 1100 px a barra agora
  quebra em linhas (a linha do `.shell` deixou de ter 56 px fixos) e o menu ocupa uma linha
  inteira em grade; os 10 botões clicáveis de 320 a 1920.
- **Abas "Loja (NPC)" e "Jogadores" do Mercado invisíveis** (texto branco no fundo branco do
  navegador): passaram a usar `.tabs`, as mesmas do Rank.
- **Caixa "Crie sua conta" cobria o mapa e não fechava** (até 56% no celular): uma caixa só (era
  repetida), com rótulos e botão "Depois", que esconde por 3 dias (`cyberidle.conta.adiada`); a
  conta continua podendo ser salva na tela de personagens.
- **Helper no celular** (até 640 px): uma coluna, seções em botões que quebram linha e "< %" na
  segunda linha; nada cortado. Controles do Helper ganharam nome para leitor de tela.
- **Janelas** (as 13 `.modal`): `ui/janelas.ts` dá a todas role="dialog", título, foco dentro ao
  abrir, Tab preso, Esc fecha e o foco volta ao botão que abriu. Sem mexer em cada janela.
- **Reduzir movimento**: CSS sem animação/transição; no mapa a câmera vai direto ao destino e o
  letreiro "WAVE" só aparece, sem crescer (`menosMovimento()` em `render/combat.ts`).
- Foco do teclado visível (anel ciano de 2 px); contraste de "inativo", "ou" e "+"; campos com
  16 px no toque (sem zoom do iPhone); "Entrar" do cartão sempre visível no toque; nomes inteiros
  no Mercado até 640 px; Party, Set e bolsas antes das análises no celular; alvos de 24 px.
- Mercado entre jogadores: visitante vê "precisa de conta" (antes "Nenhuma oferta"), erro de carga
  com orientação, comprar de outro jogador pede confirmação, quantidade e preço com rótulo.
  Rank com abas em português (Nível, Edinho, Bestiário, Skill) e aviso quando vazio.
- Textos: sem travessão longo nas frases, "Configurações" e "Sair", "crie um ao lado" (errado no
  celular) virou "Crie o primeiro em Novo personagem", bandeiras com nome.
Botão **"Ds" (Discord) removido** da barra do topo a pedido do dono (22/12): abria as
Configurações, igual à engrenagem, e não há link do Discord. Se um dia houver, volta em `TopNav.tsx`.
Não verificado: fluidez do mapa (a VPS não tem placa de vídeo: 9-10 quadros/s aqui, 94% no
desenho em software; efeitos neon não pesam), aparelho de verdade, mercado com conta logada.

**14/11/2026 - logo do Cyberidle (enviada pelo dono).** Robô blindado de olho-mira sobre
piso isométrico. Virou o ícone do jogo no navegador, **sem o fundo** (pedido do dono;
recortado por `../_arquivos/Cyberidle/logo-sem-fundo.py <logo> <pasta>`) (`site/favicon.ico` e
`site/assets/icone/`: 32, 64, 192 e apple-touch 180; `<link>` em `jogo/apps/web/index.html`
e no `site/index.html` já compilado; o `publicar` não apaga, `emptyOutDir: false`). No hub,
o cartão mostra **a própria logo convertida em planta** (traço ciano, fundo transparente,
cotas OPT-EYE/CORE/ARMOR/2.10 m, marcas de canto): `public/hub-cartoes/cyberidle.webp`,
via `EMBLEMAS` no `public/hub.js` (o desenho à mão `ESQUEMAS.cyberidle` saiu, a pedido do
dono: "igual uma planta, mas sendo essa logo"). Gerada por
`../_arquivos/Cyberidle/logo-planta.py <logo> <saida.webp>` (Pillow). Original em
`../_arquivos/Cyberidle/logo-original.png`. Conferido em print no PC (1280) e no celular (390).

**28/10/2026 - personagens com arte feita em IA pelo dono (spritelab.dev, plano grátis).**
Padrão combinado: **uma imagem por classe, de frente/3/4, corpo inteiro, fundo transparente,
PNG** - não precisa de 4 direções nem de quadros de caminhada: o jogo espelha para os lados e
anima respirar/andar por código (`quadrosDaImagem` em `neonAtores.ts`), e mostra cada um com
46 px de altura (`ALTURA_PERSONAGEM`). Originais ficam em `../_arquivos/Cyberidle/arte-ia/`;
as usadas vão para `site/assets/personagens/<classe>.png` (samurai, gunslinger, netrunner,
biohacker, monk). Classe sem imagem usa o desenho gerado por código. No ar: as 5 classes
(gunslinger entrou em 28/10, refeito em imagem única 59x64; a primeira geração veio em 4
direções miúdas e não serviu). Arte da IA ignora as cores do Outfit.

**31/10/2026 - janela Visual no lugar do Outfit, Loja sem roupas e montarias (pedido do
dono, opção 2).** `components/OutfitModal.tsx` virou "Visual": prévia grande da arte da
classe e a escolha de uma cor neon (`PALETA_NEON` em `render/neonAtores.ts`: Original + 12
cores), mais os 3 presets. A cor pinta só as partes coloridas da arte (preto, cinza e cromado
ficam) e vale na caçada, na party, na sala de treino, no Build e na barra de ações
(`retratoJogador`). Gravada em `appearance.corNeon` (0 = original; servidor aceita 0..12 na ação
`appearance`); sai junto no save da nuvem. Roupas, addons, montarias e a paleta de cores do
Tibia saíram da janela; a Loja não mostra mais as abas Outfits e Montarias (abre em Premium).
Corrigido no caminho: `live/predict.ts` copiava a aparência campo a campo e perdia a cor do
líder durante a caçada. Conferido no jogo: líder Magenta e tank Verde na cena.

**28/10/2026 - monstros cercam o tank (passo C).** Na tela, os monstros agora andam até o
tank da party (Street Samurai, a mesma regra do `tanque` em `server/src/game.ts`) e ficam em
volta dele, olhando para ele - combina com o combate, em que o tank segura o dano
(TANQUE_PARTE). O tank fica colado no líder, na diagonal da frente (`LUGAR_TANQUE` 5,6), para
as magias em área do líder continuarem pegando a turma. Sem tank na party (ou com o próprio
líder Samurai), tudo como antes: cercam o personagem. Só visual (`render/combat.ts`:
`alvoDosMonstros`, `anelDeLuta`); o combate no sim não mudou. A decisão de o tank segurar
100% do dano continua para revisão futura com o dono.

**28/10/2026 - sala de treino e decorações da casa com arte própria (passo B).**
`render/neonCasa.ts` (só canvas) desenha piso de dojo com grade neon, paredes com faixa de
luz e telas, robôs de treino (um visual por boneco: ciano, encapuzado roxo, daemon com
chifres, monge com faixa, verde, faraó dourado, hydromancer com aletas), alvos holográficos,
saco de pancada, poste neon, rack de servidor, tapete de LED, letreiro holográfico com o logo
◢◤, fonte holográfica e estátua cromada. `scenes.ts` (`paintTrainingScene`,
`paintDecorations`) e `training.ts` usam esses desenhos; o personagem na sala é o mesmo da
caçada (arte da IA), não o outfit original. O ícone do boneco na lista de salas também é o
novo. Decorações renomeadas em `packages/sim/src/progression.ts` (Poste neon, Letreiro
holográfico, Tapete de LED, Fonte holográfica, Estátua cromada). Corrigido: a sala era
cortada embaixo (`.training-viewport` sem altura). Conferido no jogo (Salão de Treino).
⚠️ Achado: o jogo original não tem botão para comprar decoração - a rota `decorate` existe no
servidor, mas nenhuma tela chama. A arte está pronta e aparece assim que houver compra.
Decisão do dono (28/10): por enquanto fica SEM botão de comprar decoração.
Tiros e efeito de acerto no treino continuam os originais (como os efeitos de magia).

**28/10/2026 - ícones de itens com arte própria (passo A).** `render/neonIcones.ts` desenha
o ícone 32x32 de cada item por código, no lugar do sprite do cliente original, para toda a
interface (Set, Loot Pouch, Depot, Loja, Mercado, drops da caçada): todos passam por
`itemIconUrl` (`render/itemIcon.ts`). Como são 14 mil itens, o desenho sai da categoria
(slot/tipo de arma/tipo do item e palavras do nome original: espada, machado, martelo, maça,
arco, besta, lança, estrela, dardo, bala, varinha, cajado, datapad, escudo, armadura,
capacete, calça, bota, anel, colar, mochila, poção, chip de runa, comida, gema, pérola,
moeda/ficha, núcleo, pergaminho, luz, ferramenta; loot de criatura vira cápsula, engrenagem ou
placa; o resto, fragmento de dados). Cor pelo elemento no nome (fogo laranja, gelo ciano,
energia amarela, veneno verde, sagrado dourado, morte vermelho, sombra roxo, mana azul) ou
pelo id; brilho mais forte em item mais forte. Poções: vida rosa, mana azul, spirit roxa.
Moedas do jogo são o chip "E" do Edinho; fichas e medalhas levam estrela. Primitivas de pixel
art foram para `render/pixelArte.ts` (compartilhadas com `neonAtores.ts`). Os bonecos da sala
de treino e móveis da casa continuam com a arte original (`itemSceneTexture`) - é o passo B.
Efeitos de magia também seguem os originais.

**28/10/2026 - monstros prontos para receber arte em IA (dono tem 14 créditos no spritelab,
1 por imagem).** Uma imagem por forma, não por monstro (são 700+): `site/assets/monstros/<forma>.png`
com forma = inseto, mech, daemon, esqueleto, ciborgue, holograma, fera, bolha, tita (mapa
classe do bestiário -> forma em `FORMA_DA_CLASSE`; monstro sem classe usa mech). Cada monstro
gira o matiz da imagem pelo próprio id (cinza/preto/cromado não mudam), altura 42 px (chefes
e tita 58). Forma sem imagem segue com o desenho por código. Conferido com imagem provisória.
Prompts entregues ao dono com o final `cyberpunk neon city enemy, pixel art, 64x64, single
sprite, one pose only, full body, front 3/4 view, transparent background, no text, no frame`.
Ordem: ciborgue, fera, holograma, esqueleto, bolha, mech, inseto, daemon, tita.
No ar em 28/10 as 9 formas (9 créditos gastos, todas certas de primeira). As imagens entram
recortadas no conteúdo (sem margem vazia) e as largas (inseto, fera) encolhem para caber no
quadro. Originais em `../_arquivos/Cyberidle/arte-ia/`.

**27/10/2026 - sprites v2, mais detalhados (pedido do dono: "não só blocos, dá pra
identificar o personagem").** `neonAtores.ts` agora desenha em 48 px (chefes 64) com formas
arredondadas e acabamento automático de pixel art: pixels cheios (sem borrão), luz em cima e
sombra embaixo/direita de cada parte, contorno escuro de 1 px e os brilhos neon por cima.
Classes com silhueta própria: Samurai (ombreiras cromadas, coque, katana com fio neon),
Gunslinger (chapéu, gola, braço cromado, pistola), Netrunner (capuz, casaco longo, luva holo),
Biohacker (casaco longo, pistola de seringa, brilho verde), Monk (careca, quimono, punhos de
luz). Monstros: inseto com pernas e antenas, mech com punhos e reator, daemon com asas,
chifres e cauda, esqueleto com costelas e bacia cromada, ciborgue armado, holograma com
scanlines e glitch, fera com orelhas/focinho e cauda, bolha com tentáculos. Na cena: escala
0,92 (`ESCALA_GERADO`). Conferido em folha com todas as formas e no jogo, sem erros.

**27/10/2026 - arte própria, etapa 2: monstros e personagens gerados por código.**
`render/neonAtores.ts`: cada monstro tem formato pela classe do bestiário (Vermin = inseto-
drone, Construct = mech, Demon = daemon com chifres, Undead = esqueleto cromado, Human/Humanoid
= ciborgue, Magical/Elemental/Extra Dimensional/Inkborn = holograma com glitch, Dragon/Reptile/
Mammal/Lycanthrope/Bird = mecha-fera, Aquatic/Slime/Plant/Amphibic = bolha tóxica, Giant = titã;
chefes em 48 px) e cor fixa por espécie (hash do id). Personagens = ciborgue por classe (Street
Samurai com katana, Gunslinger com pistola, Netrunner com capuz e luva holo, Biohacker com casaco
e frasco, Cyber Monk com punhos) nas cores de cabeça/corpo/pernas do Outfit. Quadros parado
(2) e andando (4), frente e lado; na cena aparecem 35% maiores. Ícones das telas (caçadas,
bestiário, barra de ações, Outfit) também gerados. Conferido: folha com todas as formas sem
erro, party lutando na rua, lista de caçadas com ícones novos.
Efeitos: o modelo escolhido no Outfit não muda mais o corpo (só as cores); montarias não
aparecem (ainda são arte original). Projéteis/efeitos de magia e itens ainda são do original.

**27/10/2026 - mapas viraram ruas de verdade (pedido do dono: "estética de ruas").**
`render/neonMapa.ts` v2: cada caçada é um bairro em grade (avenidas de 2 faixas a cada 8
linhas e 9 colunas): asfalto com faixa amarela tracejada, rachaduras, bueiros e poças;
faixas de pedestre nas saídas dos cruzamentos; calçadas de lajota com meio-fio, postes,
lixeiras, bancos e hidrantes; fachadas de loja (letreiro neon, toldo, vitrine ou porta)
voltadas para a calçada; telhados com ar-condicionado, antenas, claraboias e painéis solares;
carros estacionados e cones. A cor neon do distrito vai nos telhados e fachadas. A câmera
entre waves agora anda **pela avenida** (só o deslocamento horizontal das paradas,
`paradasDaHunt` em `scenes.ts`), então a luta é sempre na rua. O formato do mapa original não
é mais usado (só o tamanho da região e a semente da caçada).

**27/10/2026 - arte própria, etapa 1: mapas neon (passo 7).** `render/neonMapa.ts` desenha o
cenário POR CÓDIGO (nada do cliente original): placas de metal com emendas e rebites, grades,
poças com reflexo, faixas de luz, prédios com janelas acesas e linha neon, e objetos de rua
(caixa, barril tóxico, terminal, poste, cabos, holograma). Do mapa original só se usa o
formato: onde não havia chão ou havia algo em cima (parede de caverna, rocha, árvore) vira
prédio; perto dos centros de câmera a rua fica sempre livre para a luta. Cada distrito tem a
sua cor (tema da caçada). Texturas 32x32 feitas uma vez em canvas e reaproveitadas.
Conferido em Neon Underbelly Rustworm Sewers e The Tainted Ghosts Sewers, com a party
lutando, sem erros. **Ainda são do original:** monstros, personagens e itens (etapas 2 e 3),
o treino online e as decorações da casa (ainda usam o atlas de tiles).

**27/10/2026 - party v2: animação por classe e foco no tank (passo 6).**
- Cada companheiro tem ataque com a cara da classe, saindo DELE no mapa (evento com `aliado`):
  Street Samurai = golpe de espada, Cyber Monk = soco, Gunslinger = flecha (com magia: holy),
  Biohacker = gelo pequeno (com magia: gelo), Netrunner = energia (com magia: bola de energia).
  Palavras da magia e da cura aparecem em ciano sobre quem lançou.
- **Monstros focam só no tank** (decisão do dono, PARA REVER depois): se o líder não for
  Knight e houver Knight de pé na party, ele leva 100% dos golpes, e os golpes/números vão
  para ele na cena. Para dividir de novo: `TANQUE_PARTE` em `packages/sim/src/combat.ts`.
- Conferido com party Netrunner + Biohacker + Street Samurai em 30 s de caçada: 19 tiros de
  gelo do Biohacker, 18 golpes de espada do Samurai, 8 de energia do líder; 20 de 20 golpes
  de monstro no tank; sem erros. Testes do servidor 74/74.
- Limite: os monstros ainda andam até o líder (só o dano vai no tank).

**27/10/2026 - itens e monstros restantes no tema (passo 5).** Itens: troca por palavra em
`ITENS` (`tema/cyberpunk.ts`): sword -> monoblade, health potion -> health stim, rope ->
grapple cable, steel helmet -> titanium visor helmet, meat -> vat meat, ring -> ring chip...;
também nas tabelas de poção do Helper. Monstros sem palavra no dicionário (103 nomes próprios)
ganham prefixo pela classe do bestiário (Kongra -> Cyber-Kongra, Bonebeast -> Necro-Bonebeast);
nenhum monstro de caçada ficou com o nome original.
**Bug corrigido junto:** o motor reconhecia moeda, arco, varinha, cogumelo etc. PELO NOME; com
as moedas renomeadas no passo 2 ("edinho"), a moeda que caía deixava de ser tratada como
dinheiro. Agora toda regra por nome usa `nomeBase()` (`packages/sim/src/nome.ts`, nome
original). Conferido: "Saqueou 8 edinho" cai como dinheiro; testes 74/74 no servidor e
244/246 no motor (as 2 falhas de sempre, do original).

**27/10/2026 - boas-vindas para quem chega pelo link (passo 4).** `components/BoasVindas.tsx`:
4 telas curtas no tema (o que é o jogo; caçadas, waves e loot; Helper, equipamento e party;
conta, nuvem, ranking e mercado), uma vez por navegador (`cyberidle.boasvindas.v1`), com
"Rever boas-vindas" na aba Help. O tutorial antigo do jogo original (dicas sobre o mapa)
saiu; ao fechar as boas-vindas o passo do tutorial vai para 99. O convite para reivindicar a
conta ficou: "Crie sua conta para salvar na nuvem, jogar no celular e entrar no ranking."
Conferido como visitante novo no PC (1366x700) e no celular (390): aparece ao criar o
personagem, a caçada já começa, não reaparece ao recarregar, sem erros.

**27/10/2026 - zoom maior (pedido do dono: "pequeno demais, um pouco maior, sem exagero").**
Referência do zoom passou de 1440x860 para 1366x700 de área útil (limites 0,8 a 1,5). No
monitor do dono (~1320x660 úteis com a barra do navegador) foi de 0,77 para 0,94 (~22% maior);
em 1900x950, 1,36. Ajuste fino: os dois números em `ajustarZoom` (`main.tsx`).

**27/10/2026 - visual neon da interface (passo 3 do dono).** Paleta dourada trocada por
ciano/magenta em `styles.css` (troca direta das cores) e camada própria `tema/neon.css`:
fundo azul-noite com grade e linhas de varredura, brilho neon em caixas, janelas, barras
(HP verde, mana azul, XP magenta) e botões, títulos em Orbitron/Rajdhani, chip "E" para o
Edinho. **Ícones do topo próprios** (SVG neon) no lugar das imagens do cliente original
(`ui/chrome.ts` sem ícones de imagem) - primeira arte da CipSoft fora da interface. O mapa,
monstros e itens continuam com os sprites originais (passo 6, arte própria).
Conferido em 1440x860 e 390x844, sem erros.

**27/10/2026 - cyberpunk nos textos (passo 2 do dono).** Só nomes; mecânica igual. Tudo em
`apps/web/src/tema/cyberpunk.ts` (tabelas fáceis de editar):
- Ouro = **"Edinho"** (pedido do dono; moedas viram edinho / edinho de platina / de cristal;
  "gold", "gp", "ouro" e "500g" na interface viram Edinho; Tibia Coins "TC" -> "CC").
- Vocações: Street Samurai (Knight), Gunslinger (Paladin), Netrunner (Sorcerer), Biohacker
  (Druid), Cyber Monk (Monk) e as promovidas (Chrome Samurai, Elite Gunslinger, Master
  Netrunner, Elder Biohacker, Ascended Cyber Monk). Siglas no Helper: SS, GS, NR, BH, CM...
- Monstros e caçadas: troca por palavra (Rotworm -> Rustworm, Dragon -> Mecha-Dragon,
  Cave -> Sewers, Lair -> Nest...), em inglês como o original. Locais viram distritos
  (Venore -> Neon Underbelly, Edron -> Core Mainframe...) e regiões em português (Megacidade,
  Deserto Radioativo, Selva Tóxica, Ilhas Offshore, Zona Final).
- Como: `aplicarTema()` troca os nomes nos dados uma vez ao abrir (guardando `nomeOriginal`);
  um observador troca só o texto exibido para o resto (nunca classes ou campos), sem reagir
  à própria troca. Lógica que dependia de nome passou a usar o id (papel TANK/SUP, tank da
  party, tema visual do mapa).
- Conferido no navegador: nenhuma ocorrência de gold/gp/Rotworm/Knight na tela de jogo,
  lista de caçadas com distritos e monstros novos, tela de personagens com as vocações novas.

**27/10/2026 - tela se adapta à resolução (pedido do dono).** A interface inteira tem zoom
automático pelo tamanho da janela (`main.tsx`): desenhada para ~1440x860, encolhe até 0,72 em
telas menores (nada corta) e cresce até 1,6 em maiores (nada fica miúdo); o `#root` recebe
largura/altura da janela divididas pelo zoom. O mapa ocupa todo o espaço livre do centro
(`object-fit: contain`); em telas baixas o log encolhe. Até 1100 px de largura: uma coluna,
zoom 1, **mapa primeiro** e barra do topo rolando para o lado. Conferido em 1280x720 (mapa de
~430x364 para ~520x440 na tela), 1024x768, 1366x768, 1920x1080, 2560x1440 e 390x844.

**27/10/2026 - ranking e mercado gerais; chat tirado; telas de entrada responsivas.**
- Ranking geral: cada aparelho com conta envia nível, XP, skill, gold e bestiário junto com
  o save; a nuvem recusa números impossíveis (XP que não bate com o nível, XP demais para o
  tempo, valores fora do jogo) e tira o personagem do placar (`suspeito`, permanente). O
  painel "Rank" mostra o placar de todos (público).
- Mercado geral (Mercado → aba "Jogadores"), só em gold. Travas: só itens do jogo (lista
  gerada em `nuvem/lib/itens.js` por `jogo/tools/gerar-itens-nuvem.mjs`, sem moedas); preço
  até 100x o valor de NPC do lote (mínimo 5.000); até 100 unidades; 10 anúncios abertos e
  30 por dia por conta; 50 compras por dia; taxa 2%; anúncio vence em 14 dias. O item sai do
  armazém ao anunciar e fica guardado na nuvem; a compra fecha o anúncio só se ainda estiver
  aberto (duas compras juntas não levam o mesmo item); item, gold da venda e devoluções
  chegam como "entregas" aplicadas uma única vez. Pode anunciar caçando.
- 27/10 (pedido do dono): **mercado só aceita item de drop.** A nuvem só aceita itens que
  algum monstro deixa cair (2.235, `nuvem/lib/itens.js`); e o jogo anota em `dropados`
  quantas unidades de cada item o personagem ganhou de drop (ou comprou de outro jogador no
  mercado). Item comprado de NPC ou que já estava no armazém antes desta versão não pode ser
  anunciado. Conferido: espada posta no armazém à mão foi recusada; espada caída em caçada e
  espada comprada no mercado foram aceitas.
- Chat entre jogadores tirado (ficam Log de combate, Loot e Help).
- Conferido: rotas com D1 de teste (moeda recusada, teto de preço, comprar o próprio,
  compra dupla, cancelar alheio, devolução, limite de 10) e ponta a ponta com dois
  navegadores (A anuncia 2 espadas, B compra, A recebe o gold, os dois no Rank).
- Tela de personagens/entrada: a página rola sozinha e fica compacta em monitor baixo;
  conferida em 1366x640, 1280x600 e 390x740 (botão "Criar personagem" alcançável, sem
  rolagem lateral).
- Risco aceito pelo dono: o combate roda no navegador, então quem mexer nos próprios dados
  ainda pode gerar itens; as travas limitam o estrago, não zeram.

**26/10/2026 - salvamento na nuvem (pedido do dono, item "B").** Conta do jogo = conta na
nuvem: "Criar conta" e "Reivindicar conta" criam também a conta na nuvem e enviam o save;
"Entrar" em outro aparelho baixa o progresso e entra direto nos personagens. O navegador envia
o banco do jogo (comprimido, ~7 KB) a cada 90 s quando algo mudou e ao sair da aba. Se outro
aparelho gravou depois, não sobrescreve: avisa e oferece carregar o mais novo. Convidado
continua só no aparelho até reivindicar. Conta criada antes da nuvem (só no aparelho): ao
"Entrar" com a senha certa, a conta é criada na nuvem e o save enviado (se o nome estiver
livre lá; conferido em teste com uma conta antiga aberta depois em outro navegador). A senha não sai do navegador (PBKDF2 local; o servidor
guarda SHA-256 com sal). Tudo na Cloudflare (Functions + D1 grátis), **nada na VPS**.
Conferido: rotas testadas com D1 de teste (registrar, repetido, senha errada, conflito de
versão, sair) e ponta a ponta com dois navegadores (A cria e reivindica; B entra e vê o
personagem caçando; com os dois jogando, o segundo a gravar recebe o aviso).
Decisão do dono: chat, ranking e mercado ficam (o jogo vai ser aberto para mais pessoas).
Hoje cada jogador ainda tem o mundo dele; juntar todos num mundo só é um passo à parte.

Antes disso: **pausado em 26/10/2026** pelo dono (voltar ao hub). No ar e estável em
https://cyberidle-game.pages.dev. Ideias anotadas para quando voltar: monstros batendo também
nos companheiros (não só no líder/tank), animação própria das magias dos companheiros, tirar a
dica "reivindicar conta", e começar a troca da arte para cyberpunk.


- 20/10/2026: jogo original rodando em modo local, servido como arquivo estático. Conferido
  com navegador de teste no PC (1366) e no celular (390): convidado, criação de personagem,
  hunt animada (Venore Rotworm Cave), XP, loot, skills, task, analyzer; personagem continua
  ao recarregar; reentrada funciona.
- 24/10/2026: **troca de wave refeita como caminhada curta.** O dono viu, na versão de
  23/10 (telas vizinhas inteiras), o personagem "flutuando por fora do mapa". Agora cada hunt
  tem uma **região contínua** de 21×19 SQMs (a tela + 4 de margem, campo `regiao` em
  `hunt-maps.json`) e até 4 **paradas** da câmera com chão no meio e na janela toda. Na troca
  a câmera anda 2-4 SQMs no passo do personagem (~320 ms por SQM), sem pular de tela; os
  monstros novos entram depois. Atlas `tiles` regerado (4.599 desenhos) cobrindo 100% das
  regiões. Conferido capturando os quadros no navegador de teste.
- 24/10/2026: **slots de party levam outros personagens da conta.** No original os slots só
  dividiam XP com outros jogadores online na mesma cave, o que não existe no modo local; o
  dono comprou os slots e nada apareceu. Agora, no "Party Config", cada slot liberado tem um
  seletor com os outros personagens da conta (ação `party-member`; `partyIds` no personagem).
  Eles aparecem na cena caçando junto e entram no bônus de XP da party (+30% com 3).
  Conferido montando 2 companheiros num banco de teste e abrindo no navegador.
- 24/10/2026: **painel da party no estilo BaiakIdle.** Um cartão por membro: papel (TANK
  para Knight, SUP para Druid, DPS para os outros), nome, vocação e nível, barras de HP, MP
  e XP, e atalho para o Helper do membro (Outfit só no próprio). Os companheiros **ganham a
  mesma XP que o líder** enquanto ele caça, inclusive offline (`partyXpVisto` guarda o que já
  foi repassado; quem estiver caçando sozinho em outro lugar não recebe). Conferido em teste
  exato: líder +1.008 / +8.196 / +37.950 XP, companheiro igual.
- 24/10/2026: **Helper por membro da party.** Abas no topo do Helper (sigla da vocação +
  nome), como no BaiakIdle; cada aba edita e salva as magias, poções e táticas daquele
  personagem. Conferido: mudança no companheiro ficou nele e não mexeu no líder.
- 24/10/2026: **companheiros com as mesmas opções do principal no painel da party.** A
  party aparece sempre (não só caçando). Cada companheiro tem ⚙ Helper, 👕 Outfit (janela de
  aparência dele, com presets) e 🛡 Equipamento (set dele e "Organizar equipamento", que usa
  o ouro dele). O principal tem ⚙ e 👕 no cartão e o painel Set logo abaixo. Conferido no
  navegador de teste com a party fora de caça.
- 26/10/2026: painel renomeado para **"Party"** e só com os cartões dos membros. A escolha
  dos slots 2 e 3 (e o desbloqueio deles) foi para a **engrenagem ⚙** no topo do painel,
  que abre a janela "Configurar party". Conferido: esvaziar e voltar o slot 3 pela janela
  atualiza os cartões na hora.
- 26/10/2026: **companheiros lutam de verdade** (`turnoDosAliados` em `packages/sim/src/
  combat.ts`; `session.aliados` montado pelo servidor em `montarAliados`, `game.ts`). Cada
  um ataca o alvo 1x/s com o dano dele (nível, skills, equipamento e magia de ataque do
  Helper dele, gastando a mana dele; sem mana, só arma), cura o membro mais ferido com a
  magia de cura do Helper dele (quem cura guarda mana para 3 curas), toma as próprias poções
  nos limites do Helper dele (descontadas do estoque dele) e, se for Knight e o líder não,
  segura 70% do dano que iria no líder. Caído volta em 30 s com 30% de vida (cartão mostra
  "caído"). Abates contam para o líder; a XP vai para todos. Números fixos calculados no
  servidor e guardados na sessão: cliente e servidor simulam igual.
  Medido (30 min simulados): rotworms, Knight 8 sozinho 509 abates x com Druid+Knight 716;
  dragões, Sorcerer 60 sozinho caiu/fugiu cedo (2-17 abates) x com party 52-57 abates e o
  Knight segurando o dano. Testes: servidor 74/74; `packages/sim` 244/246 - as 2 falhas
  (calibration "never exceeds a zone official rate" e determinism "ticks are chunked") já
  falhavam no código original, sem a party.
- Limite da party: monstros só batem no líder (ou no tank, quando há); os outros
  companheiros não tomam dano. Ataque dos companheiros aparece como dano nos monstros, sem
  animação própria de magia saindo deles.
- Conhecido: a dica "Reivindicar conta para não perder o personagem" aparece, mas no modo
  local o convidado já fica salvo no navegador. Um erro de console de efeito de ataque
  ("weapon attack fx club") aparece às vezes e não trava nada.

## Decisões

- 22/12/2026 - **Cyberidle vai recomeçar como um idle cyberpunk moderno, sem base no Tibia**
  (escolha do dono). O dono não gosta mais da ideia de "idle do Tibia" e quer algo no funcionamento
  dos idles atuais (citou o Valor Idle, idle brasileiro de time de heróis lançado em 18/12/2026, e os
  idles de coleção estilo Pokémon). Escolhas: **recomeçar do zero** (não adaptar o motor do Tibia);
  **coleção mista** (time com as 5 classes + companheiros robôs/IAs "hackeados" dos inimigos, com
  tipos e evolução); **visão lateral** (time andando por rua neon, inimigos vindo da direita).
  Reaproveitar: nome, logo, arte do spritelab, nuvem (D1) e ranking, endereço próprio. Limite:
  mecânicas de gênero sim; nomes, arte, telas e personagens de jogos existentes não. O jogo atual
  fica guardado numa etiqueta do Git quando o novo o substituir.

- 26/10/2026 - **Nuvem no D1 do hub, não num banco próprio:** é a regra do hub (tabelas com
  prefixo por projeto) e não exigiu nada do dono. O projeto Pages `cyberidle-game` recebe o
  binding `DB` por um `wrangler.toml` gerado no deploy (fora da pasta publicada).
- 26/10/2026 - **Jogo continua rodando no navegador; a nuvem só guarda o save.** Simular o
  combate no servidor (o certo para um mundo compartilhado e contra trapaça) não cabe no
  limite de CPU do plano grátis da Cloudflare (10 ms por requisição; liquidar horas offline
  passa muito disso). Fica para quando houver plano pago (Workers Paid, ~US$ 5/mês) ou outra
  decisão do dono. Regra do dono: nenhum projeto pode depender ou pesar na VPS.

- 20/10/2026 - **Jogo em endereço próprio, aberto: https://cyberidle-game.pages.dev**
  (opção A do dono, no lugar do Cloudflare Access). Projeto Pages separado na mesma conta:
  um pedido de remoção da arte derruba só o jogo, não o hub; e o testador recebe só o
  endereço do jogo, que não tem link para o hub. O cartão do hub aponta para lá (campo
  `endereco` no `projetos.json`; o `hub.js` agora abre `endereco` mesmo em beta) e
  `/cyberidle` no hub redireciona para lá. `cyberidle.pages.dev` já era de outra pessoa.

- 20/10/2026 - **Nome trocado para Cyberidle** em tudo que aparece na tela: logo, título da
  aba, tela de entrada, rodapé, moeda ("Cyber Coins"). Ficaram os nomes de conteúdo herdados
  (itens como "flag of Tibia", NPC "King Tibianus") e nomes internos de código
  (`@tibia-idle/*`, `tibiaColor`), que não aparecem como marca. O dono pediu para pular o
  Cloudflare Access; avisado que o risco maior é a ARTE (sprites/UI da CipSoft), não o nome.

- 20/10/2026 - **Substitui a Fase 1 própria (combate neon com sprites OTSP).** O dono pediu
  para usar o TB Idle como base. A versão anterior fica no histórico do Git (commit
  `f37b8af`).
- 20/10/2026 - **Modo local (opção A), não servidor próprio.** Sem máquina ligada, sem custo,
  sem pesar a VPS. Perde só o multijogador.
- 20/10/2026 - **Arte e nome são da CipSoft (Tibia).** Sprites e UI foram extraídos do
  cliente oficial; numa página aberta arriscam pedido de remoção que derruba o Pages inteiro.
  Por isso o jogo só vai ao ar **atrás do Cloudflare Access**: hub inteiro só para o dono;
  `/projetos/cyberidle/` para o dono + e-mails de testadores. Quando virar cyberpunk com arte
  própria, a proteção do jogo pode sair.
- 20/10/2026 - Ficaram FORA do Git: `servidor/` (Canary, 8 mil arquivos), `cliente pc/`
  (cliente oficial), o banco local `data/tibia-idle.db` (contas de teste com senha) e o
  histórico de conversa `.specstory/`. Continuam só no zip, em `../_arquivos/`.
- 15/10/2026 - Servidor do jogo, quando precisar, é a Cloudflare (Functions + D1), não a VPS.
