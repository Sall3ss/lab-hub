// projetos/cortex/roteiro.js - etapa 3 do Cortex: a IA le a transcricao e propoe os cortes.
//
// GRATIS na fase beta (pedido do dono, 14/11/2026): usa o Gemini no plano gratuito, com a
// chave GEMINI_API_KEY (secret do Pages; desde 15/12 so do Cortex, a Jean usa JEAN_GEMINI_API_KEY). Trocar para o Claude depois e
// trocar so a funcao `perguntar` (o resto - trechos, validacao, gravacao - fica igual).
//
// Como anda (um PASSO por chamada do agente do PC, para cada chamada caber no tempo):
//   passos 0..n-1  um trecho de ~45 min da transcricao -> cortes CURTOS (45-90 s) + resumo
//                  dos assuntos do trecho com os tempos
//   passo n        so se o video tiver 35 min ou mais: le os resumos de todos os trechos e
//                  escolhe os cortes LONGOS (30-40 min)
// Cada passo grava uma linha em cortex_roteiro_partes; se cair no meio, recomeca de onde
// parou. Os cortes vao aparecendo na Triagem enquanto o roteiro anda.
//
// Autoria: Claude (Opus 5.5), Lab Hub, 14/11/2026.

import { db } from '../../lib/db.js';
import { registrarUso } from './uso.js';
import { pedirFotos } from './cena.js';
import { marcasDoVideo, presentesDe, tituloShort, textoTela, canalDoLink, TITULO_SHORT_MAX } from './shorts.js';
import { elencoDoVideo, textoElenco, focosDoCanal } from './elenco.js';

const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TRECHO_S = 45 * 60;          // tamanho alvo do trecho lido por chamada
const MIN_LONGOS_S = 35 * 60;      // video menor que isso nao ganha corte longo
const PRAZO_GEMINI_MS = 150000;

// 19/11/2026: padrão de títulos, descrições e tags do canal, escrito pelo dono (resumido aqui sem
// perder regra). 21/11/2026: trocado pelo "novo padrão editorial" do dono (contexto da live
// inteira, melhor gancho, nada genérico, 3 ângulos, verificação antes de entregar). Vale para o
// roteiro (cortes novos) e para "Refazer textos" de um corte. NÃO muda a escolha dos cortes.
const PADRAO = `PADRÃO EDITORIAL DO CANAL PARA TÍTULOS, DESCRIÇÕES E TAGS (siga à risca):
Objetivo: não resumir o corte, e sim achar o MOTIVO MAIS INTERESSANTE para alguém clicar, com a
qualidade de um editor humano que entendeu a live: contexto, melhor gancho, personalidade em
destaque, curiosidade sem inventar nem exagerar.

1. CONTEXTO DA LIVE: use também o que vem ANTES e DEPOIS do corte (transcrição ao redor e mapa
   de assuntos da live, quando vierem no pedido) para entender: o que estava acontecendo, quem
   participa, qual era o assunto, o que levou ao momento, a reação das pessoas, se houve surpresa,
   descoberta, brincadeira, discussão ou reviravolta, um detalhe dito antes que explica o momento
   e o desfecho. O contexto serve para ENTENDER; o título só promete o que aparece NO CORTE.

2. MELHOR GANCHO (responda para si antes de escrever): qual é o acontecimento principal? qual o
   detalhe mais curioso ou surpreendente? qual a reação mais interessante? alguma fala chama mais
   atenção que o próprio acontecimento? o que faria um fã do criador querer assistir? que
   informação desperta curiosidade sem entregar tudo? algum detalhe do contexto deixa o título
   mais específico? O título explora o melhor gancho, não adjetivos.
   Ex.: numa fuga da polícia, em vez de "FULANO FEZ UMA FUGA INSANA NO GTA 6", descubra o que
   tornou a fuga diferente (o caminho inesperado, a polícia quase pegando, a reação dele, algo
   que deu errado no meio) e use isso.

2b. SHORTS = CORTE CURTO (12/12, pedido do dono, com um canal de cortes da mesma viagem que alcança
   mais como referência). No Short a embalagem se divide em duas peças, e o item 3 abaixo vale só
   para os LONGOS:
   - "texto_tela" = O QUE ACONTECEU, escrito fixo por cima do vídeo: 3 a 8 palavras, até 45
     caracteres, concreto, entendido em 1 segundo, sem emoji (o painel põe em CAIXA ALTA). Aqui vai
     o melhor gancho e o detalhe único (item 2): quem + o quê. Ex. do formato: "ENCONTROU UM R34
     FAKE", "O CARRO QUASE BATEU NA VEZ DO FULANO", "ELE VAI COLOCAR 1500 CAVALOS NO CARRO",
     "DRIFT NAS MONTANHAS". Nada inventado (as regras de NUNCA INVENTE valem igual).
   - "titulos" = a REAÇÃO de quem está assistindo (ou uma fala marcante do próprio vídeo), como um
     comentário de fã: 10 a 40 caracteres, frase solta, minúsculas normais, pode ter UM emoji
     quando combinar (🤯 😂 ❤️ 😳 🔥), sem hashtag (o painel acrescenta as hashtags de quem aparece).
     Ex. do formato: "olha isso 🤯", "tirou onda máxima", "é outra realidade", "qual a chance disso
     acontecer de novo!", "não existe nada mais foda que isso", "que dahora, o Fulano felizão 😂",
     "KKKKKKKKKK". Não repete o texto_tela: um conta o que foi, o outro reage. As 3 opções com
     reações DIFERENTES (ex.: espanto, humor, a fala dita no vídeo). Expressões gastas do canal
     continuam proibidas e emoji só um, sem exagero.
   - "presentes" = os criadores cadastrados (PERFIL DO CRIADOR e OUTROS CRIADORES do pedido) que
     aparecem ou falam neste corte, com o nome escrito como no pedido. Na dúvida, deixe de fora.
     Viram as hashtags do título e os créditos do vídeo (cada um alcança o público dele).
   No LONGO: "texto_tela" vazio; "presentes" igual.

3. TÍTULOS DOS LONGOS ("titulos": exatamente 3 opções, cada uma com NO MÁXIMO 60 caracteres
   contando os espaços; sem hashtag). Padrão de alcance do nicho de lives (10/12, pedido do dono):
- ESCRITA: frase normal (NÃO tudo em maiúsculas), na linguagem natural da comunidade de lives. Caixa
  alta só em 1 ou 2 palavras-chave, quando reforça a emoção (ex.: "Fulano ficou SEM REAÇÃO com o
  preço do sushi").
- GÍRIA É TEMPERO, NÃO MOLDE (12/12, pedido do dono: "não tankou" saía em quase todo corte, até onde
  não fazia sentido). O que prende é o DETALHE CONCRETO deste corte (o objeto, o valor, a frase dita,
  o lugar, o que deu errado), não a gíria. Regras:
  a) no máximo UMA das 3 opções usa gíria/bordão de live ("não tankou", "deu ruim", "perdeu a linha",
     "passou vergonha", "ficou sem reação", "surtou", "olha o que ele fez", "ao vivo"...);
  b) gíria só quando descreve LITERALMENTE o que aparece: "não tankou" = alguém não aguentou algo
     concreto (riu na hora errada, desistiu, fugiu, saiu da call); sem isso no vídeo, não use;
  c) EXPRESSÕES GASTAS NO CANAL (a lista vem no pedido, calculada dos títulos recentes): PROIBIDAS
     nos 3 títulos, mesmo que "combinem". Ache outro jeito de dizer;
  d) cortes do mesmo pedido: nenhuma gíria se repete entre eles.
  Teste: troque o nome e o assunto do título por outros. Se ele ainda serve para outro corte, está
  genérico: reescreva com o detalhe que só este corte tem.
- PROIBIDO título descritivo/robótico ("Fulano reage a vídeo engraçado na live", "Fulano conversa
  com a Ciclana sobre o carro"): todo título abre uma lacuna que só o vídeo fecha.
- As 3 opções, NESTA ORDEM, com ângulos diferentes:
  1) GANCHO/CURIOSIDADE: a reviravolta ou a tensão, sem entregar o final ("...e o final foi pior",
     "olha o que ele fez quando...", o que estava em jogo, o plano contra o que aconteceu).
  2) HUMOR/REAÇÃO: a reação do criador. Clima cômico: pode usar "KKK" e caixa alta pontual em 1 ou 2
     palavras, sem exagerar. Sem clima cômico: a reação mais forte (susto, raiva, incredulidade).
  3) BUSCA DIRETA: o nome do criador do jeito que o público procura + o assunto, o jogo ou a pessoa
     envolvida, de forma clara (ex.: "Fulano e Ciclana discutem sobre o kibe no GTA RP").
  Fórmulas que funcionam sem gíria: QUEM + AÇÃO CONCRETA + DETALHE ("Fulano pagou 800 reais num
  sushi e se arrependeu"); A FALA entre aspas ("'isso não é kibe' - Ciclana não aceitou o top 3");
  PERGUNTA/LACUNA ("o que o Fulano achou no fundo do mar?"); CONTRASTE plano x resultado ("Fulano
  planejou a fuga perfeita e esqueceu o carro").
- Até 60 caracteres, o assunto principal primeiro (o Short segue o item 2b).
- NUNCA invente: conversa sobre aposta não é aposta cumprida; discussão não é briga; jogada boa não
  é vitória; "primeira vez" só se for confirmado. Exagere no TOM, nunca no FATO: se ele riu,
  "morreu de rir" vale; se não houve briga, "briga" não vale. Nada genérico ("momento insano",
  "situação inacreditável") sem o detalhe concreto que o justifica.
- Personalidade principal no começo quando fizer sentido; se o acontecimento for bem mais forte que
  a pessoa, ele pode vir primeiro (veja também PÚBLICO DO CANAL).
- "melhor" (1, 2 ou 3) = a que MAIS DÁ VONTADE DE CLICAR sem mentir, pesando clareza, força do
  acontecimento, reconhecimento da personalidade e o público. "porque_titulo" = o motivo em uma frase.
- Cortes da mesma live (a lista vem no pedido): cada título traz o diferencial DESTE corte, com
  gancho e estrutura diferentes dos outros.
- VARIEDADE NO CANAL (11/12, recomendação do YouTube Studio ao canal: os títulos recentes repetiam o
  mesmo molde, "FULANO ... NO JAPÃO", e no feed ficavam parecidos demais). Olhe os TÍTULOS
  RECENTES DO CANAL (vêm no pedido): não repita a estrutura, o começo nem o final deles. Nada de
  final genérico de lugar ou evento ("no Japão", "no desafio do Japão", "no parque mais insano"):
  troque pelo elemento ÚNICO deste corte - o nome da atração ou do lugar, o valor da conta, o
  objeto, o que a pessoa disse, a reação específica. O título também não repete o texto da
  thumbnail.
- Short: um acontecimento só (item 2b). Longo: a atividade ou
  acontecimento principal da experiência, sem virar lista de assuntos.

4. DESCRIÇÃO ("descricao"), natural e específica deste corte, SEM hashtags (elas vão em "hashtags"):
- 1º parágrafo: quem participa, o jogo/contexto da live e o assunto principal.
- 2º parágrafo: o acontecimento do corte e um convite para assistir, sem exagero e sem entregar tudo.
- Não copie o título com palavras a mais, não invente participante ou fato, nada genérico que
  serviria para qualquer corte.

5. HASHTAGS ("hashtags": de 3 a 5), agrupamento de nicho no YouTube/Shorts:
- Limpas: minúsculas, sem espaço, acento ou caractere especial (ex.: #nomedocriador, #cidadealta).
- Sempre: o núcleo do criador (as HASHTAGS FIXAS do PERFIL DO CRIADOR, quando vier no pedido; sem
  perfil, o nome do criador como o público escreve, ex.: #nomedocriador) + o formato (#cortes) + 1
  ou 2 do contexto do corte, conforme o quadro e o tema (ex.: #gtarp, #cidadealta, #react, #gta6, #irl).
- Proibido hashtag genérica vazia: #viral, #fyp, #foryou, #fy, #gaming, #trending. Não ponha
  #shorts: o painel coloca sozinho nos Shorts.

5b. TAGS DE BUSCA ("tags", campo de tags do YouTube Studio): termos SEM #, em minúsculas, sem
   repetir, somando de 350 a 480 caracteres (contando uma vírgula entre eles), em 3 camadas, NESTA
   ORDEM:
   Camada 1 IDENTIDADE: todos os NOMES DE BUSCA do PERFIL DO CRIADOR. Sem perfil: o nome do criador
   como aparece no canal e as variações óbvias ("cortes do X", "live do X", "clipes X", "X ao vivo").
   NUNCA invente nome real, apelido ou organização que não esteja no perfil ou na própria live.
   Camada 2 CONTEXTO/QUADRO (conforme o quadro da live, informado ou deduzido da fala):
   RP -> "gtarp", "gta rp", o servidor de RP do perfil (ex.: "cidade alta"), "<criador> gta rp";
   React -> "<criador> react", "<criador> reagindo", "<criador> reage"; GTA 6 -> "gta 6", "gta vi",
   "<criador> gta 6"; IRL -> "<criador> irl", "<criador> ao vivo"; outro: o jogo ou o formato.
   Camada 3 ASSUNTO: os participantes (outros streamers presentes ou citados, os PARTICIPANTES EXTRAS
   informados), jogos, memes e o tema central da cena, em termos que um espectador digitaria na busca.

6. THUMBNAIL ("thumbnail"): direção curta que COMPLEMENTA o título (o texto da imagem NUNCA repete o título): expressão
   forte e natural, rosto do criador em destaque, elementos do acontecimento, no máximo 2 ou 3
   pontos focais, texto opcional de poucas palavras.

PÚBLICO DO CANAL (23/11/2026, dados do YouTube Studio do canal; vale para os títulos e para a
   escolha dos cortes):
- O canal corta lives de VÁRIOS criadores. O pedido diz quem é o FOCO DO CANAL (marcado pelo dono:
  o público do canal vem por ele) e de quem é esta live. Os cortes que mais rendem: fugas,
  susto/medo, reações, resenha, momentos de casal, exploração de jogo novo e conflito claro.
  Ex. do formato que deu certo: "FULANO FICOU COM MEDO DO FUNDO DO MAR NO GTA 6", "CICLANA COLOCOU
  KIBE NO TOP 3 E O FULANO NÃO ACEITOU", "FULANO EXPÕE MENTIRA DO BELTRANO AO VIVO".
  O que eles têm em comum: QUEM + um conflito, reação ou situação concreta entendida em 1 segundo.
- Corte em que um criador do FOCO está no momento (confirmado pela fala ou pelo contexto): o nome
  dele vai no título, de preferência no começo; quem faz parte do momento com ele também.
- Corte sem ninguém do foco: o público do canal ainda não clica pelo nome de quem aparece. O título
  se apoia na SITUAÇÃO: conflito claro, reação cômica evidente, algo absurdo, o que estava em jogo
  ou o resultado que dá curiosidade. O nome entra como apoio, sem abrir o título se a situação for
  mais forte. Se houver ligação REAL com um criador do foco (estão juntos, falam dele, mesmo
  evento), use. Evite gameplay sem narrativa evidente (ex. fraco: "BELTRANO TENTOU BANCAR O
  JUSTICEIRO NO TRÂNSITO"): diga o conflito, a consequência ou a reação. Na escolha, sem ninguém do
  foco seja mais exigente: só momentos com conflito, reação ou absurdo claros.
- Sem criador marcado como foco: o foco é o criador desta live.
- O que mais decide a descoberta é o gancho inicial e o tema: capriche no título e no começo do
  corte. Hashtags e tags de busca seguem o padrão do nicho (itens 5 e 5b).

CATEGORIA NOS TEXTOS (21/11; orienta a abordagem, não é fórmula de título): HYPE destaca a
   tensão, o risco ou o momento decisivo; ENGRAÇADO, a situação cômica, a piada ou a reação que
   faz rir; ÉPICO, a habilidade, a dificuldade ou o feito; CURIOSIDADE, o detalhe ou a descoberta;
   REAÇÃO, a reação da personalidade (só quando ela é mesmo o atrativo); POLÊMICA, a opinião ou o
   conflito real, sem inflar; HISTÓRIA, o começo da situação sem entregar o desfecho; BASTIDORES,
   o que acontece fora da atividade principal.

7. ANTES DE ENTREGAR, confira e reescreva o que falhar: o título dá VONTADE de assistir (tem lacuna)?
   é específico ou serviria para dezenas de cortes? usou o melhor detalhe? o nome está bem
   posicionado? é natural (linguagem de live, não robótica)? promete algo que o vídeo não cumpre?
   (longo) as 3 opções seguem a ordem gancho / humor-reação / busca direta? cada título tem até 60
   caracteres? (curto) o texto_tela diz o que aconteceu em até 45 caracteres e os títulos são
   reações curtas diferentes entre si, com no máximo 1 emoji? os presentes estão certos? a descrição contextualiza sem inventar e sem hashtags? 3 a 5 hashtags limpas, com o
   núcleo do criador e sem genéricas? tags de busca nas 3 camadas, entre 350 e 480 caracteres?
   o título difere dos outros cortes da live? usou alguma EXPRESSÃO GASTA ou mais de uma gíria nas 3
   opções? existe alternativa mais interessante? Gramática
   certa não basta: título genérico se reescreve.

TOM: português do Brasil natural, com a energia de um canal de cortes: chamativo e provocador no
título (exagero de tom, nunca de fato); a descrição contextualiza sem entregar o final. NENHUM emoji em
título de longo, texto_tela, descrição, hashtags, tags ou thumbnail (só o título do Short pode ter 1).

"analise": 1 ou 2 frases: o acontecimento principal e o melhor gancho escolhido (e por quê).
"duvida": se faltar algo essencial (ex.: não dá para saber quem é o convidado), diga o que falta
em vez de inventar; se não faltar nada, deixe vazio.`;

// 21/11/2026 (pedido do dono, "evolução do painel de cortes"): o tipo do momento (categoria) e a
// qualidade (critérios A-H) passam a ser avaliados SEPARADOS. A nota de 0 a 100 deixa de ser um
// número "no olho" da IA: o código calcula a partir dos critérios (notaDosCriterios).
const CATEGORIAS = ['hype', 'engracado', 'epico', 'curiosidade', 'reacao', 'polemica', 'historia', 'bastidores', 'outro'];
const CLASSIFICACAO = `TIPO DO MOMENTO ("categoria": UMA só, a principal = o motivo pelo qual vale assistir):
- hype: intensidade, tensão ou expectativa (perseguição, troca de tiro, disputa importante,
  momento decisivo, algo que pode dar muito errado, espera por um resultado, reviravolta).
- engracado: humor (piada espontânea, brincadeira entre participantes, resposta inesperada,
  situação constrangedora, reação engraçada, erro ou acontecimento absurdo).
- epico: impressiona pela habilidade, dificuldade ou importância (jogada muito difícil, vitória
  inesperada, feito impressionante, alguém carregando a equipe, momento memorável no jogo).
- curiosidade: dá vontade de descobrir ou entender (descoberta inesperada, detalhe escondido no
  jogo, situação estranha, informação surpreendente, mistério).
- reacao: a reação da personalidade é o atrativo principal (susto, surpresa, risada espontânea,
  indignação, empolgação, incredulidade).
- polemica: conflito ou opinião forte DE VERDADE (discussão, provocação, discordância, opinião
  controversa, confronto verbal). Conversa comum não é polêmica.
- historia: narrativa com começo, desenvolvimento e desfecho (relato, situação que começa de um
  jeito e termina de outro).
- bastidores: fora da atividade principal (preparação da live, organização de evento, conversa
  antes de começar, algo que aconteceu fora do jogo).
- outro: não se encaixa com segurança em nenhuma.
Escolha pelo conteúdo real. Gameplay (GTA ou outro) NÃO é automaticamente hype ou épico: pode
ser engraçado, curiosidade, reação ou história. Empate: a que é o principal atrativo para o
público. "categoria_porque" = o motivo em 1 frase. "acontecimento" = o que acontece no corte, em
1 frase concreta (quem, o quê).

QUALIDADE ("criterios", de 0 a 10 cada; é separada da categoria: um corte engraçado pode ser fraco):
- forca: o momento chama atenção de verdade ou é conversa comum?
- contexto: quem não viu a live entende o que está acontecendo?
- desenvolvimento: a situação evolui durante o corte?
- desfecho: há conclusão, reação, surpresa ou resultado que recompensa quem assistiu até o fim?
- retencao: os 2 primeiros segundos já têm fala ou ação de impacto, e o corte segura até o final?
- compartilhamento: alguém mandaria isso para um amigo?
- autonomia: funciona sozinho ou depende de algo que ficou fora do corte?
- diferencial: tem algo que o diferencia dos outros cortes desta live?
Avalie o que ACONTECEU, não as palavras: "isso foi insano" não torna o momento interessante.
Seja exigente: 8 ou mais só para o que é forte de verdade; conversa comum fica em 3-5.
Você lê o texto da live e, quando vierem, os PICOS medidos no áudio e no chat (volume acima do
normal do streamer, chat mais rápido que o normal): eles mostram onde houve grito, risada ou o
chat explodiu, coisas que o texto não mostra. Não invente avaliação de imagem. Se algo
importante não dá para julgar (ação de jogo sem fala, expressão), diga em "limitacao"; se o
texto basta, deixe vazio.

VARIEDADE: uma live rende tipos diferentes de corte. Os melhores momentos vêm primeiro, mas
reconheça também curiosidade, história, bastidores etc. quando forem bons. NÃO crie corte fraco
para preencher categoria. NÃO escolha dois cortes do mesmo acontecimento, nem um que dependa do
mesmo momento de outro para fazer sentido (os cortes já feitos nesta live vêm no pedido, com
categoria e acontecimento).`;

const SISTEMA = `Você é editor-chefe de um canal brasileiro de CORTES de lives e vídeos de criadores
(YouTube, Shorts, TikTok, Reels). Seu trabalho: ler a transcrição com tempos, marcar os trechos
que viram cortes com alto CTR e alta retenção e escrever os textos de publicação de cada um.

Regras dos cortes:
- Use só o que está na transcrição. Os tempos que você devolve têm que existir nela.
- Um corte precisa se sustentar sozinho: quem não viu a live entende.
- Evite: silêncio, leitura de chat sem contexto, propaganda, pausas, papo arrastado.
- FALA DE PERSONAGEM DO JOGO NÃO É O STREAMER (27/11): cutscene, diálogo, rádio e NPC do jogo
  (quase sempre em inglês) aparecem na transcrição como um português estranho, formal ou sem
  sentido ("Yo! Então, o que agora? Vamos fazer o que você tem que fazer"). Ignore esses
  trechos: o que vale é a reação do streamer, que fala gíria brasileira ("mano", "velho", "caralho").
- BARULHO NÃO É MOMENTO: alerta de doação, música, efeito sonoro ou som do jogo sem reação do
  streamer não vira corte, nem quando aparece como pico de volume.
- Leitura de doação, agradecimento, "deixa o like" e recado de bastidor ficam fora, a não ser que
  a mensagem em si seja a piada ou provoque uma reação forte.
- Qualidade acima de quantidade. Se o trecho não tem nada bom, devolva lista vazia.
- Gancho: a frase falada ou situação dos primeiros 2 segundos que segura quem está rolando o feed.
  "gancho_inicio" e "gancho_fim" = onde essa frase é dita no vídeo (HH:MM:SS, dentro do corte,
  de 2 a 20 segundos), tirados da transcrição.
- CURTO COMEÇA NO GANCHO (23/11, dados do YouTube Studio do canal: no feed de Shorts a pessoa
  decide em 2 segundos se fica, e os curtos que dão certo seguram 60-75% de quem viu o começo):
  o "inicio" do curto é o tempo do gancho (no máximo 1 segundo antes). Comece já na fala mais
  absurda, no susto, na reação ou no conflito. Nada de cumprimento, "então...", silêncio,
  carregamento, explicação ou preparação no começo. Se o momento precisa de contexto, o
  contexto vem DEPOIS do gancho, dentro do corte; se não funciona assim, escolha outro momento.
  O gancho tem que ser forte sozinho: frase de impacto, susto, reação ou conflito, não uma fala
  comum que só faz sentido mais tarde.
- A GRAÇA INTEIRA (04/12, pedido do dono: os cortes engraçados vinham com a história e o contexto,
  mas sem o sentimento engraçado da live). Corte engraçado ou de reação precisa das 3 partes:
  (1) a preparação mínima para entender a piada (o gancho pode ser a fala que ABRE a situação, já
  com energia; a punchline vem depois, dentro do corte); (2) o ápice: a fala absurda, a resposta,
  o erro; (3) a REAÇÃO COMPLETA: a risada, o grito, a zoeira dos outros, a piada em cima da piada.
  NUNCA termine no meio da risada ou logo depois da punchline: o fim vem 2 a 4 s depois que a
  reação acaba. A risada não aparece escrita na transcrição; os sinais dela são falas como "kkk",
  "mano", "para", "não acredito", "eu tô chorando", a fala que fica sem sentido de tanto rir, e os
  picos de volume/chat logo depois da punchline. Prefira um corte de 70-90 s com a graça inteira a
  um de 40 s que corta a reação; mas não estique com conversa morta depois que a reação acabou.
- QUEM FALA (10/12, pedido do dono: títulos diziam "<criador> disse..." e quem falou foi um amigo):
  a transcrição NÃO diz quem fala. Nas lives há o criador e outras pessoas (amigos na call,
  convidados, gente no jogo). NUNCA atribua uma fala, uma piada ou uma reação ao criador (nem a
  ninguém) sem evidência: a fala marcada com o nome da pessoa (quando vier "QUEM FALA" no pedido),
  alguém chamando a pessoa pelo nome logo antes, ou a pessoa falando de si. Sem evidência, escreva
  sem atribuir ("a resposta que ninguém esperava", "o pedido na call") ou com "o amigo", "alguém na
  call". Quando o pedido trouxer as falas marcadas por voz, siga as marcas: fala de outra pessoa
  nunca vira "o criador disse".
- Tempos no formato HH:MM:SS, contados desde o começo do vídeo.
- Personalidade principal: o dono do canal, salvo se o contexto/transcrição mostrar outra.

${CLASSIFICACAO}

${PADRAO}`;

// Campos de texto de publicação (iguais no roteiro e no "Refazer textos").
const TEXTOS = {
  analise: { type: 'STRING', description: 'acontecimento principal e melhor gancho, 1-2 frases' },
  titulos: { type: 'ARRAY', items: { type: 'STRING' }, description: 'exatamente 3 títulos. CURTO: frase de reação de 10 a 40 caracteres, até 1 emoji, sem hashtag (o painel põe). LONGO: máximo 60 caracteres, 1) gancho/curiosidade, 2) humor/reação, 3) busca direta' },
  // 12/12: Shorts no formato que alcança (ver SHORTS no padrão)
  texto_tela: { type: 'STRING', description: 'CURTO: o acontecimento em 3 a 8 palavras, concreto (quem + o quê), até 45 caracteres, sem emoji. LONGO: vazio' },
  presentes: { type: 'ARRAY', items: { type: 'STRING' }, description: 'nomes, exatamente como no pedido, dos criadores cadastrados que aparecem ou falam neste corte' },
  melhor: { type: 'INTEGER', description: '1, 2 ou 3' },
  porque_titulo: { type: 'STRING' },
  descricao: { type: 'STRING', description: 'sem hashtags' },
  hashtags: { type: 'ARRAY', items: { type: 'STRING' }, description: '3 a 5 hashtags limpas, minúsculas, com o núcleo do criador' },
  tags: { type: 'ARRAY', items: { type: 'STRING' }, description: 'tags de busca sem #, 3 camadas (identidade, quadro, assunto), 350 a 480 caracteres no total' },
  thumbnail: { type: 'STRING' },
  duvida: { type: 'STRING' },
};
const REQ_TEXTOS = ['analise', 'titulos', 'melhor', 'porque_titulo', 'texto_tela', 'presentes', 'descricao', 'hashtags', 'tags', 'thumbnail'];
// 21/11: tipo do momento + qualidade por critério (iguais no roteiro e no "Classificar com a IA").
const NOMES_CRITERIOS = ['forca', 'contexto', 'desenvolvimento', 'desfecho', 'retencao', 'compartilhamento', 'autonomia', 'diferencial'];
// Peso de cada critério na nota de 0 a 100 (soma 1). Explicado ao dono em 21/11; mudar aqui muda
// só os cortes classificados daqui em diante.
export const PESOS = { forca: 0.20, retencao: 0.15, desfecho: 0.15, autonomia: 0.15, contexto: 0.10, desenvolvimento: 0.10, compartilhamento: 0.10, diferencial: 0.05 };
const CLASSE = {
  categoria: { type: 'STRING', enum: CATEGORIAS },
  categoria_porque: { type: 'STRING' },
  acontecimento: { type: 'STRING' },
  criterios: {
    type: 'OBJECT',
    properties: Object.fromEntries(NOMES_CRITERIOS.map((k) => [k, { type: 'INTEGER', description: '0 a 10' }])),
    required: NOMES_CRITERIOS,
  },
  limitacao: { type: 'STRING' },
};
const REQ_CLASSE = ['categoria', 'categoria_porque', 'acontecimento', 'criterios'];
const CORTE = {
  type: 'OBJECT',
  properties: {
    inicio: { type: 'STRING', description: 'HH:MM:SS' },
    fim: { type: 'STRING', description: 'HH:MM:SS' },
    gancho: { type: 'STRING' },
    gancho_inicio: { type: 'STRING', description: 'HH:MM:SS em que o gancho começa a ser dito' },
    gancho_fim: { type: 'STRING', description: 'HH:MM:SS em que o gancho termina' },
    ...CLASSE,
    ...TEXTOS,
  },
  // 17/11: gancho_inicio/gancho_fim passaram a ser obrigatorios: opcionais, o Gemini quase
  // sempre deixava de fora (cortes chegavam sem o tempo do gancho).
  required: ['inicio', 'fim', 'gancho', 'gancho_inicio', 'gancho_fim', ...REQ_CLASSE, ...REQ_TEXTOS],
};
const ESQ_TEXTOS = { type: 'OBJECT', properties: TEXTOS, required: REQ_TEXTOS };
const ESQ_CLASSE = { type: 'OBJECT', properties: CLASSE, required: REQ_CLASSE };
const ESQ_TRECHO = {
  type: 'OBJECT',
  properties: {
    assuntos: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { inicio: { type: 'STRING' }, fim: { type: 'STRING' }, assunto: { type: 'STRING' }, forca: { type: 'INTEGER' } },
        required: ['inicio', 'fim', 'assunto', 'forca'],
      },
    },
    curtos: { type: 'ARRAY', items: CORTE },
  },
  required: ['assuntos', 'curtos'],
};
const ESQ_LONGOS = { type: 'OBJECT', properties: { longos: { type: 'ARRAY', items: CORTE } }, required: ['longos'] };

export class ErroRoteiro extends Error {
  constructor(msg, { esperar_s, definitivo, aviso, diario } = {}) { super(msg); this.esperar_s = esperar_s; this.definitivo = definitivo; this.aviso = aviso; this.diario = diario; }
}

// Faz o proximo passo do roteiro deste video. Devolve { concluido, progresso }.
export async function passoRoteiro(env, tarefa) {
  if (!env.GEMINI_API_KEY) throw new ErroRoteiro('Falta a chave GEMINI_API_KEY no Cloudflare (a do Cortex; a Jean usa outra).', { definitivo: true });
  const base = db(env);
  const video = await base.first('SELECT id, usuario_id, titulo, canal, plataforma, duracao_s, analisar_de_s, roteiro_de_s, contexto, quadro, participantes FROM cortex_videos WHERE id = ?', tarefa.video_id);
  if (!video) throw new ErroRoteiro('vídeo não existe mais', { definitivo: true });
  video.perfil = await perfilDoVideo(env, video.usuario_id, video.canal);
  video.elenco = await elencoDoVideo(env, video.usuario_id, video.perfil, video.participantes);   // 11/12
  video.focos = await focosDoCanal(env, video.usuario_id);
  video.marcas = marcasDoVideo(video);   // 12/12: hashtags e créditos dos Shorts
  const ext = await base.first('SELECT MAX(fim_s) AS fim, COUNT(*) AS n FROM cortex_transcricao WHERE video_id = ?', video.id);
  if (!ext || !ext.n) throw new ErroRoteiro('o vídeo não tem transcrição; use "Tentar de novo" na etapa de texto', { definitivo: true });

  // 16/11: com "analisar de" marcado, a transcricao comeca no meio do video; os trechos da IA
  // partem dali (nada de passos lendo horas vazias). `dur` = onde o texto termina.
  // 18/11: depois de "Puxar o resto", roteiro_de_s = onde comeca a parte nova (so ela e lida).
  const base0 = Math.max(0, Number(video.roteiro_de_s ?? video.analisar_de_s) || 0);
  video.base0 = base0;
  const dur = Math.max(Number(ext.fim) || 0, base0 + 60);
  const span = dur - base0;
  const n = Math.max(1, Math.round(span / TRECHO_S));
  const passo = span / n;
  const comLongos = span >= MIN_LONGOS_S;
  // 11/12: depois de escolher os longos, um passo a mais confere gancho x título de cada um (1 por chamada)
  const totalPassos = n + (comLongos ? 2 : 0);
  const feitas = await base.all('SELECT parte, resumo, cortes FROM cortex_roteiro_partes WHERE video_id = ? ORDER BY parte', video.id);
  const proxima = feitas.length ? Math.max(...feitas.map((f) => f.parte)) + 1 : 0;
  const agora = new Date().toISOString();
  let cortesAte = feitas.reduce((s, f) => s + (f.cortes || 0), 0);

  if (comLongos && proxima === n + 1) {
    const falta = await base.all(
      `SELECT * FROM cortex_cortes WHERE video_id = ? AND tipo = 'longo' AND origem = 'ia' AND estado = 'triagem'
          AND historia_s IS NULL AND criado_em >= ? ORDER BY inicio_s`, video.id, tarefa.criada_em || '');
    if (falta.length) {
      const c = falta[0];
      let a = null;
      try { a = await alinharLongo(env, c, video); }
      catch (e) { if (e.esperar_s) throw e; }               // limite do Gemini: o PC espera e repete este passo
      await gravarAlinhamento(env, c, a, agora);
      const progresso = `IA conferindo gancho e título dos longos (${falta.length - 1} depois deste) · ${cortesAte} cortes`;
      await base.run('UPDATE cortex_tarefas SET progresso = ?, pega_ate = ?, atualizada_em = ? WHERE id = ?',
        progresso, new Date(Date.now() + 20 * 60000).toISOString(), agora, tarefa.id);
      return { concluido: false, cortes: cortesAte, progresso };
    }
    await gravar(env, video, proxima, base0, Math.ceil(dur), { assuntos: [], cortes: [], modelo: 'conferencia' }, agora);
  } else if (proxima < totalPassos) {
    let r;
    if (proxima < n) {
      const ini = Math.floor(base0 + proxima * passo), fim = proxima === n - 1 ? Math.ceil(dur) + 1 : Math.floor(base0 + (proxima + 1) * passo);
      // 30 s de folga antes do trecho: um momento que comeca na divisa nao se perde.
      const linhas = await base.all(
        'SELECT inicio_s, fim_s, texto FROM cortex_transcricao WHERE video_id = ? AND inicio_s >= ? AND inicio_s < ? ORDER BY inicio_s',
        video.id, Math.max(base0, ini - 30), fim);
      r = await lerTrecho(env, video, linhas, ini, fim, proxima, n);
      await gravar(env, video, proxima, ini, fim, r, agora);
    } else {
      const assuntos = feitas.flatMap((f) => { try { return JSON.parse(f.resumo || '[]'); } catch { return []; } });
      r = await escolherLongos(env, video, assuntos, base0, dur);
      await gravar(env, video, proxima, base0, Math.ceil(dur), r, agora);
    }
    cortesAte += r.cortes.length;
  }

  const feitos = Math.min(proxima + 1, totalPassos);
  if (feitos >= totalPassos) {
    await base.batch([
      ["UPDATE cortex_videos SET etapa = 'cortado', erro = NULL, atualizado_em = ? WHERE id = ? AND etapa = 'roteiro'", [agora, video.id]],
      ["UPDATE cortex_tarefas SET estado = 'feita', progresso = NULL, erro = NULL, atualizada_em = ? WHERE id = ?", [agora, tarefa.id]],
      // 19/11: roteiro pronto -> o PC tira a foto de cada curto (cena + previa do vertical)
      pedirFotos(video.usuario_id, video.id, agora),
    ]);
    return { concluido: true, cortes: cortesAte, progresso: `roteiro pronto: ${cortesAte} cortes` };
  }
  const prox = feitos < n ? `IA lendo trecho ${feitos + 1} de ${n}` : feitos === n ? 'IA escolhendo os cortes longos' : 'IA conferindo gancho e título dos longos';
  const progresso = `${prox} · ${cortesAte} ${cortesAte === 1 ? 'corte' : 'cortes'} até agora`;
  const prazo = new Date(Date.now() + 20 * 60000).toISOString();
  await base.run('UPDATE cortex_tarefas SET progresso = ?, pega_ate = ?, atualizada_em = ? WHERE id = ?', progresso, prazo, agora, tarefa.id);
  return { concluido: false, cortes: cortesAte, progresso };
}

async function gravar(env, video, parte, ini, fim, r, agora) {
  // 27/11: o pico mais forte dentro de cada corte (a reação pode vir até 3 s depois do fim)
  const sinais = r.cortes.length ? await db(env).all(
    'SELECT segundo, volume_db, chat_x, forca FROM cortex_sinais WHERE video_id = ? AND segundo >= ? AND segundo <= ?',
    video.id, Math.min(...r.cortes.map((c) => c.inicio_s)), Math.max(...r.cortes.map((c) => c.fim_s)) + REACAO_DEPOIS_S) : [];
  for (const c of r.cortes) esticarAteReacao(c, sinais);
  const sinalDe = (c) => {
    const p = sinais.filter((x) => x.segundo >= c.inicio_s && x.segundo <= c.fim_s + 3).sort((a, b) => b.forca - a.forca)[0];
    return p ? JSON.stringify({ s: p.segundo, volume_db: p.volume_db, chat_x: p.chat_x }) : null;
  };
  const lotes = [[
    `INSERT INTO cortex_roteiro_partes (video_id, parte, inicio_s, fim_s, resumo, cortes, modelo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (video_id, parte) DO NOTHING`,
    [video.id, parte, ini, fim, JSON.stringify(r.assuntos || []), r.cortes.length, r.modelo, agora]]];
  for (const c of r.cortes) {
    lotes.push([
      `INSERT INTO cortex_cortes (video_id, usuario_id, tipo, origem, inicio_s, fim_s, titulo, descricao, tags, gancho, gancho_inicio_s, gancho_fim_s, motivo, nota,
                                  titulos, titulo_porque, thumb, duvida, categoria, categoria_porque, acontecimento, criterios, limitacao,
                                  sinal, hashtags, texto_tela, presentes, estado, criado_em, atualizado_em)
       VALUES (?, ?, ?, 'ia', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'triagem', ?, ?)`,
      [video.id, video.usuario_id, c.tipo, c.inicio_s, c.fim_s, c.titulo, c.descricao, JSON.stringify(c.tags), c.gancho,
       c.gancho_inicio_s, c.gancho_fim_s, c.motivo, c.nota, JSON.stringify(c.titulos), c.titulo_porque, c.thumb, c.duvida,
       c.categoria, c.categoria_porque, c.acontecimento, c.criterios, c.limitacao, sinalDe(c),
       c.hashtags && c.hashtags.length ? JSON.stringify(c.hashtags) : null,
       c.texto_tela || null, c.presentes ? JSON.stringify(c.presentes) : null, agora, agora]]);   // 12/12
  }
  await db(env).batch(lotes);
}

// 27/11: picos que o PC mediu (volume acima do normal do streamer, chat acima do normal da live),
// em texto para a IA. Os mais fortes primeiro; o tempo é o do pico (a reação), não o do gancho.
export function textoPicos(picos) {
  return picos.map((p) => `- ${hms(p.segundo)}: ` + [
    p.volume_db != null && p.volume_db >= 3 ? `volume +${Math.round(p.volume_db)} dB acima do normal` : null,
    p.chat_x != null && p.chat_x >= 1.5 ? `chat ${String(Math.round(p.chat_x * 10) / 10).replace('.', ',')}x mais rápido` : null,
  ].filter(Boolean).join(' · ')).filter((l) => !l.endsWith(': ')).join('\n');
}
async function picosDe(env, videoId, ini, fim, max) {
  return (await db(env).all(
    'SELECT segundo, volume_db, chat_x, forca FROM cortex_sinais WHERE video_id = ? AND segundo >= ? AND segundo < ? ORDER BY forca DESC LIMIT ?',
    videoId, ini, fim, max)).sort((a, b) => a.segundo - b.segundo);
}
const COMO_LER_PICOS = `Esses picos foram MEDIDOS no áudio e no chat (não são opinião). Um pico costuma ser o
desfecho ou a reação: o gancho e o começo do corte vêm ANTES dele (de alguns segundos a ~50 s).
Leia a fala em volta de cada pico: com reação do streamer (grito, risada, xingamento, susto,
"não acredito") é forte candidato; pico sem reação na fala (música, alerta, efeito, som do jogo)
NÃO conta. Um momento bom sem pico continua valendo.`;

async function lerTrecho(env, video, linhas, ini, fim, i, n) {
  const texto = linhas.map((l) => `[${hms(l.inicio_s)}] ${l.texto}`).join('\n');
  const picos = await picosDe(env, video.id, Math.max(0, ini - 30), fim, 15);
  const usados = await titulosDaLive(env, video);
  const antes = i > 0 ? await mapaDaLive(env, video.id, ini) : '';
  const pedido = `${cabecalho(video)}${antes}${usados}
Trecho ${i + 1} de ${n}: de ${hms(ini)} a ${hms(fim)}.

Tarefa:
1. "assuntos": divida o trecho em assuntos/momentos de 2 a 10 minutos (inicio, fim, assunto em
   até 15 palavras, forca de 0 a 100 = quanto aquilo prende quem assiste). Cubra o trecho todo.
2. "curtos": de 0 a 4 cortes CURTOS de 45 a 90 segundos (vertical, Shorts/TikTok/Reels), só os
   que valem de verdade. O corte começa já no gancho, sem introdução: "inicio" = o tempo do
   gancho (no máximo 1 s antes), nunca o começo do assunto. Os 45 a 90 s contam A PARTIR do
   gancho: depois dele vêm o desenvolvimento e o desfecho ou a reação (engraçado e reação: até a
   reação acabar, ver "A GRAÇA INTEIRA"; 60-90 s é normal). Se o momento forte é o
   final de uma conversa longa, o gancho é uma fala forte do meio, não o desfecho (senão o
   corte fica curto demais).
   Para os textos de cada corte, use o resto do trecho (antes e depois dele) e o mapa da live
   como contexto, seguindo o padrão editorial.

${picos.length ? `
Picos de reação neste trecho (medidos pelo PC):
${textoPicos(picos)}
${COMO_LER_PICOS}
` : ''}
Transcrição (cada linha começa com o tempo em que a fala começa):
${texto || '(trecho sem fala)'}`;
  const { dados, modelo } = await perguntar(env, pedido, ESQ_TRECHO);
  const assuntos = (Array.isArray(dados.assuntos) ? dados.assuntos : []).map((a) => ({
    i: seg(a.inicio), f: seg(a.fim), a: String(a.assunto || '').slice(0, 160), forca: limitar(a.forca),
  })).filter((a) => a.i !== null && a.f !== null && a.f > a.i && a.a).slice(0, 40);
  const cortes = limpar(dados.curtos, 'curto', Math.max(video.base0 || 0, ini - 30), fim + 90, video.gastas, video.marcas)
    .filter((c, k, todos) => !todos.slice(0, k).some((o) => sobrepoe(o, c)));
  // Nao repetir um curto que ja saiu no trecho anterior (folga de 30 s na divisa).
  const ja = await db(env).all("SELECT inicio_s, fim_s FROM cortex_cortes WHERE video_id = ? AND tipo = 'curto' AND origem = 'ia'", video.id);
  return { assuntos, cortes: cortes.filter((c) => !ja.some((o) => sobrepoe(o, c))), modelo };
}

async function escolherLongos(env, video, assuntos, ini, dur) {
  if (!assuntos.length) return { assuntos: [], cortes: [], modelo: null };
  const max = Math.max(1, Math.min(6, Math.floor((dur - ini) / (40 * 60))));
  // 24/11 (dono: "qualidade acima de quantidade, retenção e views"): antes o longo recebia a lista
  // dos curtos com "não repita o acontecimento" e por isso fugia justo dos melhores momentos. Agora
  // os curtos entram como PICOS que o longo deve conter; só não pode repetir outro LONGO.
  const outros = await db(env).all(
    "SELECT tipo, inicio_s, fim_s, titulo, nota, acontecimento FROM cortex_cortes WHERE video_id = ? AND estado <> 'descartado' ORDER BY inicio_s LIMIT 80", video.id);
  const picos = outros.filter((c) => c.tipo === 'curto');
  const longosJa = outros.filter((c) => c.tipo === 'longo');
  const linhas = assuntos.map((a) => `[${hms(a.i)} - ${hms(a.f)}] (força ${a.forca}) ${a.a}`).join('\n');
  const picosSom = await picosDe(env, video.id, ini, Math.ceil(dur) + 1, 25);
  // 11/12: títulos recentes do canal (outras lives), para o longo não repetir o molde
  const recentes = (await titulosDaLive(env, video, -1)).split('TÍTULOS RECENTES DO CANAL')[1];
  const pedido = `${cabecalho(video)}${recentes ? '\nTÍTULOS RECENTES DO CANAL' + recentes : ''}
${ini > 0 ? `Parte analisada: de ${hms(ini)} a ${hms(dur)} (o começo do vídeo ficou de fora, de propósito).` : `Duração total: ${hms(dur)}.`}

Abaixo está o mapa de assuntos ${ini > 0 ? 'dessa parte' : 'do vídeo inteiro'} (já resumido por trechos).
Tarefa: "longos" = de 1 a ${max} cortes LONGOS de 30 a 40 minutos (vídeo horizontal no YouTube),
sem se sobrepor, cada um com um fio condutor (um tema, uma sequência, uma história). Comece e
termine em divisas de assunto. Qualidade acima de quantidade: entregue menos longos se só houver
material forte para menos.

RETENÇÃO NO LONGO (o que faz o YouTube recomendar um vídeo horizontal):
- O primeiro minuto decide se a pessoa fica. O longo COMEÇA num assunto forte (força alta), de
  preferência já no meio da ação ou num conflito; nunca em começo de live, cumprimento, leitura
  de chat, espera, carregamento, fila ou organização.
- OS PRIMEIROS 30 SEGUNDOS (11/12, YouTube Studio do canal: um longo com boa taxa de clique teve
  média de só 14 s assistidos - quem clicou saiu logo no começo): depois da abertura, o longo já
  entra no momento de tensão ou curiosidade que o título promete, ou a poucos segundos dele. Se o
  começo do assunto é morno, comece mais tarde, no primeiro momento forte (o contexto vem da fala).
- GANCHO DO LONGO ("gancho_inicio"/"gancho_fim", 5 a 8 s): é o trecho exato que o TÍTULO promete
  (a reação, a revelação, o susto). Ele abre o vídeo antes do cartão: tem que bater com o título,
  senão quem clicou sente que não era aquilo e sai.
- O ASSUNTO DO TÍTULO CHEGA EM ATÉ 60 s (11/12, Studio: título sobre o jantar, mas o 1º minuto era uma
  fala solta, agradecimentos e lojas). O momento do título fica a no máximo 60 s do início do longo.
  Se o melhor momento está no meio do bloco, comece o longo pouco antes dele, ou dê ao longo o título
  do que abre o vídeo. Nunca comece no meio de outra conversa sem relação, em agradecimentos,
  despedidas, "obrigado/por favor/que legal" ou num assunto diferente do título.
- O meio não pode ter "barriga": evite longo com vários minutos seguidos de assuntos fracos
  (força abaixo de 40). Prefira o bloco com mais picos (momentos fortes listados abaixo) e com a
  força média mais alta.
- Termina logo depois de um desfecho, clímax ou reação forte, nunca no meio de um papo morno.
- O título e a thumbnail prometem o fio condutor e o pico principal do longo, que precisa estar
  DENTRO dele.
${picos.length ? `
Momentos fortes já marcados como curtos nesta live (são os picos; um bom longo CONTÉM vários
deles, e pode repetir os acontecimentos dos curtos à vontade):
${picos.map((c) => `- [${hms(c.inicio_s)} - ${hms(c.fim_s)}]${c.nota != null ? ` nota ${c.nota}` : ''} · ${c.acontecimento || c.titulo}`.slice(0, 220)).join('\n')}
` : ''}${picosSom.length ? `
Picos de reação medidos no áudio e no chat (grito, risada, chat explodindo; um bloco com vários
deles e com fala forte em volta é bom candidato a longo; pico sem reação na fala não conta):
${textoPicos(picosSom)}
` : ''}${longosJa.length ? `
Longos que já existem desta live (não repita o trecho nem a estrutura do título):
${longosJa.map((c) => `- [${hms(c.inicio_s)} - ${hms(c.fim_s)}] ${c.titulo}`).join('\n')}
` : ''}
Mapa de assuntos:
${linhas}`;
  const { dados, modelo } = await perguntar(env, pedido, ESQ_LONGOS);
  const cortes = limpar(dados.longos, 'longo', ini, Math.ceil(dur) + 1, video.gastas, video.marcas)
    .map((c) => aparar(c, assuntos))
    .filter((c, k, todos) => !todos.slice(0, k).some((o) => sobrepoe(o, c)) && !longosJa.some((o) => sobrepoe(o, c)))
    .slice(0, max);
  return { assuntos: [], cortes, modelo };
}

// 24/11: longo que começa ou termina em assunto fraco (força < 40, pelo mapa) perde essa ponta,
// desde que continue com pelo menos 25 min: o começo morno derruba a retenção do vídeo inteiro.
// O gancho fora do novo intervalo é descartado.
// 11/12 (YouTube Studio, longo "comida bizarra": título sobre o jantar, mas o 1º minuto era uma fala
// solta, agradecimentos e lojas; média de 14 s assistidos): o momento que o título promete (gancho)
// tem que chegar logo. Gancho a mais de 2 min do começo = o longo passa a começar 20 s antes dele,
// desde que continue com pelo menos 25 min (senão fica como está e o cartão avisa).
export function perto(c) {
  if (c.gancho_inicio_s == null || c.gancho_inicio_s - c.inicio_s <= 120) return c;
  const novo = Math.max(c.inicio_s, Math.floor(c.gancho_inicio_s - 20));
  return c.fim_s - novo >= 25 * 60 ? { ...c, inicio_s: novo } : c;
}
// ---------------------------------------------------------------- gancho x título do longo (11/12)
// Pedido do dono (11/12): "se o gancho é o ponto mais épico do vídeo, o título tem que ter a ver com
// ele". Antes, a escolha do longo devolvia título e gancho juntos e nada conferia: o gancho podia ser
// uma frase qualquer e o título falar de outro momento. Esta conferência lê a fala do longo inteiro com
// os picos MEDIDOS (volume e chat) e os curtos já marcados dentro dele, aponta o momento mais épico
// (com reação na fala), diz se o título atual promete esse momento, reescreve os títulos quando não
// promete e marca onde começa a HISTÓRIA que leva ao pico (a situação que o título anuncia).
// Retenção (YouTube Studio do canal, 11/12): quem clicou pelo título precisa ver essa história começar
// no primeiro minuto. O pico pode vir aos 12 min (a abertura já mostra 6-8 s dele no começo), desde
// que o vídeo esteja contando a história dele até lá.
const ESQ_ALINHAR = {
  type: 'OBJECT',
  properties: {
    pico: { type: 'STRING', description: 'o momento mais épico do longo, em 1 frase (o que acontece)' },
    pico_porque: { type: 'STRING', description: 'por que é o mais forte: reação na fala, pico medido, desfecho' },
    gancho: { type: 'STRING', description: 'a frase (ou reação) dita no pico, como está na fala' },
    gancho_inicio: { type: 'STRING', description: 'HH:MM:SS em que o pico começa' },
    gancho_fim: { type: 'STRING', description: 'HH:MM:SS em que termina (5 a 8 s depois)' },
    historia_inicio: { type: 'STRING', description: 'HH:MM:SS em que começa, dentro do longo, a situação que leva ao pico' },
    titulo_atual: { type: 'STRING', enum: ['bate', 'parcial', 'nao_bate'] },
    titulo_atual_porque: { type: 'STRING' },
    titulos: TEXTOS.titulos,
    melhor: TEXTOS.melhor,
    porque_titulo: TEXTOS.porque_titulo,
  },
  required: ['pico', 'pico_porque', 'gancho', 'gancho_inicio', 'gancho_fim', 'historia_inicio', 'titulo_atual', 'titulo_atual_porque', 'titulos', 'melhor', 'porque_titulo'],
};
// Começo do longo pela história: se ela só começa depois de 60 s, o longo passa a começar 10 s antes
// dela, desde que sobrem 20 min (abaixo disso o longo perde o fio; o cartão avisa e o dono decide).
export const HISTORIA_MAX_S = 60;
export const LONGO_MIN_S = 20 * 60;
export function comecoPelaHistoria(c) {
  if (c.historia_s == null || c.historia_s - c.inicio_s <= HISTORIA_MAX_S) return null;
  const novo = Math.max(c.inicio_s, Math.floor(c.historia_s - 10));
  return c.fim_s - novo >= LONGO_MIN_S ? novo : null;
}
export async function alinharLongo(env, corte, video) {
  const ctx = await contextoDoCorte(env, corte, video);
  const sinais = await picosDe(env, video.id, corte.inicio_s, corte.fim_s + REACAO_DEPOIS_S, 15);
  const curtos = await db(env).all(
    `SELECT inicio_s, fim_s, titulo, acontecimento, nota FROM cortex_cortes
      WHERE video_id = ? AND tipo = 'curto' AND estado <> 'descartado' AND inicio_s >= ? AND fim_s <= ? ORDER BY nota DESC LIMIT 12`,
    video.id, corte.inicio_s, corte.fim_s);
  const pedido = `${ctx.topo}
Título atual: ${corte.titulo || '(sem título)'}
Gancho atual: ${corte.gancho || '(nenhum)'}${corte.gancho_inicio_s != null ? ' (em ' + hms(corte.gancho_inicio_s) + ')' : ''}

Este longo JÁ foi escolhido (o trecho não muda). Tarefa: conferir GANCHO x TÍTULO, que decidem o clique
e a retenção.
1. PICO: o momento mais épico DO LONGO (a maior reação: grito, risada, susto, revelação, desfecho).
   ${sinais.length ? 'Use os picos MEDIDOS abaixo como prova, mas só valem com reação na fala em volta.' : 'Não há picos medidos: decida pela fala.'}
   "gancho_inicio"/"gancho_fim" = os 5 a 8 s desse pico (a reação, não a preparação). Esse trecho abre o
   vídeo antes do cartão: sozinho, tem que dar vontade de ver o resto.
2. TÍTULO: o título promete EXATAMENTE esse pico (o que acontece nele), sem entregar o desfecho.
   "titulo_atual": "bate" se o título atual já promete o pico; "parcial" se fala do mesmo assunto mas
   não do momento; "nao_bate" se promete outra coisa. Escreva 3 títulos novos sobre o pico, mesmo que o
   atual bata (seguindo o padrão do canal, até 60 caracteres, frase normal).
3. HISTÓRIA: "historia_inicio" = o primeiro momento DENTRO do longo em que a situação que leva ao pico
   começa a aparecer para quem assiste (ex.: o plano do assalto, a chegada ao restaurante). Não é o
   pico; é o começo do fio que o título anuncia. Quem clicou pelo título precisa ver isso no 1º minuto.
${sinais.length ? `
Picos medidos dentro deste longo (volume e chat; o tempo é o da reação):
${textoPicos(sinais)}
${COMO_LER_PICOS}
` : ''}${curtos.length ? `
Curtos já marcados dentro deste longo (os momentos fortes, com a nota):
${curtos.map((x) => `- [${hms(x.inicio_s)} - ${hms(x.fim_s)}]${x.nota != null ? ' nota ' + x.nota : ''} · ${x.acontecimento || x.titulo}`.slice(0, 220)).join('\n')}
` : ''}
${ctx.falas}`;
  const { dados: d } = await perguntar(env, pedido, ESQ_ALINHAR);
  const { gi, gf } = tempoGancho(d, 'longo', corte.inicio_s, corte.fim_s);
  if (gi == null) throw new ErroRoteiro('A IA não apontou o tempo do pico dentro do longo. Tente de novo.');
  let h = seg(d.historia_inicio);
  h = h == null ? gi : Math.min(gi, Math.max(corte.inicio_s, Math.round(h)));
  const tx = lerTextos(d, 'longo', video.gastas);
  const rel = ['bate', 'parcial', 'nao_bate'].includes(d.titulo_atual) ? d.titulo_atual : 'parcial';
  const novoIni = comecoPelaHistoria({ inicio_s: corte.inicio_s, fim_s: corte.fim_s, historia_s: h });
  return {
    pico: semEmoji(d.pico).slice(0, 300), pico_porque: semEmoji(d.pico_porque).slice(0, 400),
    gancho: semEmoji(d.gancho).slice(0, 300) || null, gancho_inicio_s: gi, gancho_fim_s: gf, historia_s: h,
    titulo_atual: rel, titulo_atual_porque: semEmoji(d.titulo_atual_porque).slice(0, 400),
    titulo: tx.titulo, titulos: tx.titulos, titulo_porque: tx.titulo_porque,
    inicio_sugerido_s: novoIni, fim_s: corte.fim_s, inicio_s: corte.inicio_s,
  };
}
// Longo novo (roteiro): aplica a conferência. Título só muda se o atual não promete o pico. Sem
// conferência (a IA falhou), fica a regra antiga (perto do gancho) e a história = o gancho.
async function gravarAlinhamento(env, c, a, agora) {
  let up;
  if (a) {
    const trocaTitulo = a.titulo_atual !== 'bate' && a.titulo;
    up = {
      inicio_s: a.inicio_sugerido_s ?? c.inicio_s, gancho: a.gancho || c.gancho, gancho_inicio_s: a.gancho_inicio_s, gancho_fim_s: a.gancho_fim_s,
      historia_s: a.historia_s, titulo: trocaTitulo ? a.titulo : c.titulo,
      titulos: a.titulos ? JSON.stringify(a.titulos) : c.titulos,
      titulo_porque: trocaTitulo ? `Conferência gancho x título: o anterior ("${c.titulo}") ${a.titulo_atual === 'nao_bate' ? 'prometia outra coisa' : 'não falava do momento'}. ${a.titulo_porque || ''}`.slice(0, 400) : c.titulo_porque,
    };
  } else {
    const p = perto(c);
    up = { inicio_s: p.inicio_s, gancho: c.gancho, gancho_inicio_s: c.gancho_inicio_s, gancho_fim_s: c.gancho_fim_s,
      historia_s: c.gancho_inicio_s ?? c.inicio_s, titulo: c.titulo, titulos: c.titulos, titulo_porque: c.titulo_porque };
  }
  await db(env).run(
    `UPDATE cortex_cortes SET inicio_s = ?, gancho = ?, gancho_inicio_s = ?, gancho_fim_s = ?, historia_s = ?, titulo = ?, titulos = ?, titulo_porque = ?, atualizado_em = ?
      WHERE id = ? AND estado = 'triagem'`,
    up.inicio_s, up.gancho, up.gancho_inicio_s, up.gancho_fim_s, up.historia_s, up.titulo, up.titulos, up.titulo_porque, agora, c.id);
}
export function aparar(c, assuntos) {
  const MIN = 25 * 60;
  const dentro = assuntos.filter((a) => a.i >= c.inicio_s - 5 && a.f <= c.fim_s + 5).sort((x, y) => x.i - y.i);
  let i = c.inicio_s, f = c.fim_s;
  for (const a of dentro) {
    if (a.forca == null || a.forca >= 40 || f - a.f < MIN) break;
    i = Math.max(i, a.f);
  }
  for (const a of [...dentro].reverse()) {
    if (a.forca == null || a.forca >= 40 || a.i - i < MIN) break;
    f = Math.min(f, a.i);
  }
  if (i === c.inicio_s && f === c.fim_s) return c;
  const fora = c.gancho_inicio_s != null && (c.gancho_inicio_s < i || c.gancho_inicio_s >= f);
  return { ...c, inicio_s: i, fim_s: f, ...(fora ? { gancho_inicio_s: null, gancho_fim_s: null } : {}) };
}

// 10/12: quadro da live e perfil do criador (identidade de busca, hashtags fixas, servidor de RP,
// público) entram no pedido: títulos, hashtags e tags no padrão do nicho DE CADA criador.
export const QUADROS = { rp: 'GTA RP / RP', react: 'React', gta6: 'GTA 6', irl: 'IRL / Conversa', outro: 'Outro' };
const lista = (x) => { try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const chaveCanal = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
export async function perfilDoVideo(env, usuarioId, canal) {
  const k = chaveCanal(canal);
  if (!k) return null;
  const perfis = await db(env).all('SELECT * FROM cortex_criadores WHERE usuario_id = ? ORDER BY id', usuarioId);
  // 11/12: todo mundo é criador (muitos sem canal, casam pelo nome): primeiro o igual; "contém" só
  // com 5+ letras, para um nome curto não roubar a live de outro canal
  const nomes = (p) => [...lista(p.canais), canalDoLink(p.link_live), p.nome].map(chaveCanal).filter(Boolean);   // 12/12: + o nome do "Link live"
  return perfis.find((p) => nomes(p).some((x) => x === k))
    || perfis.find((p) => nomes(p).some((x) => Math.min(x.length, k.length) >= 5 && (k.includes(x) || x.includes(k)))) || null;
}
function cabecalho(v) {
  const p = v.perfil;
  return `Vídeo: ${v.titulo || '(sem título)'}
Canal: ${v.canal || '(desconhecido)'} · Plataforma: ${v.plataforma}` +
    (v.contexto ? `\nContexto da live (escrito pelo dono do canal, confie nele para nomes e situação): ${v.contexto}` : '') +
    `\nQuadro da live: ${v.quadro && QUADROS[v.quadro] ? QUADROS[v.quadro] + ' (informado pelo dono)' : 'não informado (deduza pela fala: RP, react, GTA 6, IRL...)'}` +
    (v.participantes ? `\nParticipantes extras (informados pelo dono): ${v.participantes}` : '') +
    (p ? `\nPERFIL DO CRIADOR (cadastrado pelo dono; use nas hashtags e nas tags de busca):
- Nome: ${p.nome}${lista(p.apelidos).length ? ` (chamado de: ${lista(p.apelidos).join(', ')})` : ''}${p.quem_e ? `\n- Quem é: ${p.quem_e}` : ''}${p.personagem ? `\n- Personagem no RP: ${p.personagem}` : ''}
- Nomes de busca (camada 1 das tags, use todos): ${lista(p.nomes_busca).join(', ') || '(nenhum)'}
- Hashtags fixas: ${lista(p.hashtags_base).join(' ') || '(nenhuma)'}` +
      (p.servidor_rp ? `\n- Servidor de RP: ${p.servidor_rp}` : '') + (p.publico ? `\n- Público: ${p.publico}` : '')
      : `\nCriador SEM perfil no painel: a identidade é o nome do canal ("${v.canal || '?'}") como o público escreve; não invente nome real, apelido nem organização.`) +
    textoFoco(v) +
    textoElenco(v.elenco);   // 11/12: quem aparece com o criador (nome certo, apelidos, quem é)
}
// 11/12: o FOCO do canal (marcado pelo dono em Criadores) e se esta live é de quem está no foco.
function textoFoco(v) {
  const f = v.focos || [], dono = v.perfil ? v.perfil.nome : null;
  if (!f.length) return `\nFOCO DO CANAL: nenhum criador marcado pelo dono; o foco é o criador desta live${dono ? ` (${dono})` : ''}.`;
  return `\nFOCO DO CANAL (o público do canal vem por): ${f.join(', ')}.` +
    (dono && f.includes(dono) ? ` Esta live é de ${dono}, que está no foco.` : ` Esta live é de ${dono || 'outro criador'}, que NÃO está no foco: veja PÚBLICO DO CANAL.`);
}
// 19/11: títulos já usados nesta live, para a IA não repetir a mesma estrutura (padrão do dono).
// 21/11: vai junto o gancho que cada um usou (motivo), para este corte buscar outro ângulo.
// 12/12: recebe o vídeo e deixa em video.gastas as EXPRESSÕES GASTAS do canal (ver gastasDe).
async function titulosDaLive(env, video, menos) {
  const videoId = video.id;
  // 21/11: com a categoria e o acontecimento, para a IA variar o tipo e não repetir o mesmo momento.
  const l = await db(env).all("SELECT inicio_s, fim_s, titulo, motivo, categoria, acontecimento FROM cortex_cortes WHERE video_id = ? AND estado <> 'descartado' AND id <> ? ORDER BY inicio_s LIMIT 40", videoId, menos || 0);
  // 11/12 (YouTube Studio): títulos recentes do canal em outras lives (ex.: a viagem ao Japão
  // inteira), para não repetir o molde entre vídeos que aparecem juntos no feed.
  // 12/12: o canal do dono é UM só (todos os criadores saem nele): vale de todas as lives dele.
  const r = await db(env).all(
    `SELECT c.titulo FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
      WHERE c.video_id <> ? AND c.estado IN ('edicao', 'publicado') AND v.usuario_id = (SELECT usuario_id FROM cortex_videos WHERE id = ?)
      ORDER BY c.atualizado_em DESC LIMIT 25`, videoId, videoId);
  // 12/12: expressões gastas = o que se repete nos títulos recentes de QUALQUER estado (menos
  // descartado), desta live e das outras; os nomes dos criadores não contam (repetir nome é normal).
  const amostra = await db(env).all(
    `SELECT c.titulo FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
      WHERE v.usuario_id = (SELECT usuario_id FROM cortex_videos WHERE id = ?) AND c.estado <> 'descartado' AND c.id <> ? AND c.titulo IS NOT NULL
      ORDER BY c.criado_em DESC LIMIT 80`, videoId, menos || 0);
  const nomes = await db(env).all('SELECT nome, apelidos FROM cortex_criadores WHERE usuario_id = (SELECT usuario_id FROM cortex_videos WHERE id = ?)', videoId);
  video.gastas = gastasDe(amostra.map((x) => x.titulo), [video.canal, ...nomes.flatMap((n) => [n.nome, ...lista(n.apelidos)])]);
  return (l.length ? '\nOutros cortes desta live (não repita o acontecimento, o gancho nem a estrutura do título):\n' +
    l.map((x) => `- [${hms(x.inicio_s)} - ${hms(x.fim_s)}]${x.categoria ? ' ' + x.categoria.toUpperCase() : ''} · ${x.titulo}` +
      (x.acontecimento ? ' · acontecimento: ' + String(x.acontecimento).slice(0, 160) : '') +
      (x.motivo ? ' · gancho: ' + String(x.motivo).slice(0, 140) : '')).join('\n') : '') +
    (r.length ? '\nTÍTULOS RECENTES DO CANAL, de outras lives (NÃO repita a estrutura, o começo nem o final deles):\n' + r.map((x) => '- ' + x.titulo).join('\n') : '') +
    textoGastas(video.gastas);
}

// 12/12 (dono: "'CORINGA NÃO TANKOU' tá se repetindo quase o tempo todo, e muitas vezes nem faz
// sentido no corte"). Expressões gastas, calculadas dos títulos recentes:
//   - gíria/bordão conhecido usado em 2 ou mais títulos;
//   - qualquer sequência de 2 a 4 palavras repetida em 3 ou mais títulos (e em ao menos 6% deles),
//     sem contar nomes de criadores e palavras vazias ("de", "o", "que"...).
// Vão no pedido como PROIBIDAS e o código confere a resposta (escolherTitulo).
export const BORDOES = ['tankou', 'deu ruim', 'perdeu a linha', 'passou vergonha', 'ficou sem reacao',
  'olha o que', 'ao vivo', 'revelou', 'surtou', 'morreu de rir', 'nao acreditou', 'humilhou', 'destruiu', 'expos',
  'e o final foi pior', 'ficou chocado', 'nao aguentou', 'insano', 'inacreditavel', 'em choque', 'chorou de rir', 'pistolou'];
const VAZIAS = new Set(('a o as os um uma uns umas de da do das dos e em no na nos nas ao aos com por pra pro para que se ' +
  'ele ela eles elas isso esse essa foi e ja mais muito so sua seu the of').split(' '));
const FRACAS = new Set(['nao', 'sim', 'vs', 'ate', 'tudo', 'nada', 'bem', 'mal']);
const palavras = (t) => semAcento(t).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const temTrecho = (t, chave) => (' ' + palavras(t).join(' ') + ' ').includes(' ' + chave + ' ');
export function gastasDe(titulos, nomes) {
  const ts = (titulos || []).filter(Boolean).map((t) => String(t).replace(/(^|\s)#\S+/g, ' '));   // 12/12: as hashtags do Short não contam
  const nomeTok = new Set((nomes || []).flatMap((n) => palavras(n)));
  const out = new Map();
  for (const b of BORDOES) {
    const n = ts.filter((t) => temTrecho(t, b)).length;
    if (n >= 2) out.set(b, n);
  }
  const conta = new Map();
  for (const t of ts) {
    const p = palavras(t), vistos = new Set();
    for (let k = 2; k <= 4; k++) for (let i = 0; i + k <= p.length; i++) {
      const g = p.slice(i, i + k);
      // nome de criador fora (repetir o nome é normal); precisa de ao menos uma palavra com conteúdo
      if (g.some((w) => nomeTok.has(w)) || !g.some((w) => !VAZIAS.has(w) && !FRACAS.has(w) && !/^k+$/.test(w) && w.length > 2)) continue;
      if (VAZIAS.has(g[0]) || VAZIAS.has(g[g.length - 1])) continue;
      vistos.add(g.join(' '));
    }
    for (const g of vistos) conta.set(g, (conta.get(g) || 0) + 1);
  }
  const min = Math.max(3, Math.ceil(ts.length * 0.06));
  const reps = [...conta].filter(([, n]) => n >= min).sort((x, y) => y[0].split(' ').length - x[0].split(' ').length || y[1] - x[1]);
  for (const [g, n] of reps) {
    // fica só a maior: "nao tankou a" não precisa aparecer se "nao tankou" já está
    if ([...out.keys()].some((o) => (' ' + o + ' ').includes(' ' + g + ' ') || (' ' + g + ' ').includes(' ' + o + ' '))) continue;
    out.set(g, n);
  }
  return [...out].sort((x, y) => y[1] - x[1]).slice(0, 15).map(([g]) => g);
}
function textoGastas(g) {
  return g && g.length ? `\nEXPRESSÕES GASTAS NO CANAL (repetidas nos títulos recentes; PROIBIDAS nos 3 títulos, ache outro jeito de dizer): ${g.map((x) => '"' + x + '"').join(', ')}.` : '';
}
// Qual das opções vale: a "melhor" da IA, se não usa expressão gasta; senão a mais bem colocada
// que não usa (a ordem da IA é gancho / humor / busca). Devolve o índice e o motivo da troca.
export function escolherTitulo(titulos, k, gastas) {
  const usa = (t) => (gastas || []).find((g) => temTrecho(t, g));
  const g = titulos[k] && usa(titulos[k]);
  if (!g) return { k };
  const livre = titulos.findIndex((t) => !usa(t));
  return livre >= 0 ? { k: livre, porque: `Usei a opção ${livre + 1}: a ${k + 1}, que a IA preferia, repetia "${g}", expressão gasta no canal.` } : { k };
}

// 21/11 (novo padrão editorial): mapa de assuntos da live INTEIRA, que o roteiro já resumiu por
// trechos (cortex_roteiro_partes). Dá o contexto de antes e depois sem reler a transcrição toda.
async function mapaDaLive(env, videoId, antesDe) {
  const partes = await db(env).all('SELECT resumo FROM cortex_roteiro_partes WHERE video_id = ? ORDER BY parte', videoId);
  const lista = partes.flatMap((p) => { try { return JSON.parse(p.resumo || '[]'); } catch { return []; } })
    .filter((a) => a && a.a && (antesDe == null || a.i < antesDe)).sort((x, y) => x.i - y.i).slice(-120);
  if (!lista.length) return '';
  return `\nMapa de assuntos da live${antesDe != null ? ' até aqui' : ''} (só contexto; não é para cortar daqui):\n` +
    lista.map((a) => `[${hms(a.i)} - ${hms(a.f)}] ${a.a}`).join('\n');
}

// 21/11: categoria e critérios vindos da IA -> campos do corte. A nota (0-100) é a média
// ponderada dos critérios (PESOS) x 10; sem critérios válidos, fica null (quem chama decide).
export function notaDosCriterios(cr) {
  if (!cr) return null;
  let soma = 0;
  for (const [k, p] of Object.entries(PESOS)) { const v = Number(cr[k]); if (!Number.isFinite(v)) return null; soma += p * Math.min(10, Math.max(0, v)); }
  return Math.round(soma * 10);
}
function semAcento(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
export function lerClasse(c) {
  const cat = semAcento(c.categoria).replace(/[^a-z]/g, '');
  const cr = c.criterios && typeof c.criterios === 'object'
    ? Object.fromEntries(NOMES_CRITERIOS.map((k) => [k, Math.min(10, Math.max(0, Math.round(Number(c.criterios[k]))))]))
    : null;
  const crOk = cr && NOMES_CRITERIOS.every((k) => Number.isFinite(cr[k])) ? cr : null;
  return {
    categoria: CATEGORIAS.includes(cat) ? cat : (cat ? 'outro' : null),
    categoria_porque: semEmoji(c.categoria_porque).slice(0, 300) || null,
    acontecimento: semEmoji(c.acontecimento).slice(0, 300) || null,
    criterios: crOk ? JSON.stringify(crOk) : null,
    limitacao: semEmoji(c.limitacao).slice(0, 300) || null,
    nota: notaDosCriterios(crOk),
  };
}

// Textos de publicação vindos da IA -> campos do corte (sem emoji, título da opção "melhor").
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
function semEmoji(t) { return String(t || '').replace(EMOJI, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim(); }
// 27/11: no Short, se a "melhor" passou de 50 caracteres (o celular corta perto de 40), vale a
// opção mais bem colocada que cabe; se nenhuma cabe, fica a "melhor" (o dono vê o contador).
export const TITULO_MAX = 60;   // 10/12: padrão do nicho (antes 50 só no Short)
// 12/12: `marcas` = criadores do vídeo (shorts.js). No CURTO o título é a reação curta (até 1 emoji)
// + as hashtags dos presentes; o texto_tela (o que aconteceu) vai fixo no vídeo.
export function lerTextos(c, tipo, gastas, marcas) {
  const curto = tipo === 'curto';
  const presentes = presentesDe(c.presentes, marcas);
  // 10/12: títulos em frase normal (caixa alta só pontual, decidida pela IA), até 60 caracteres
  const frases = (Array.isArray(c.titulos) ? c.titulos : [])
    .map((t) => (curto ? tituloShort(t, []) : semEmoji(t)).replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean).slice(0, 3);
  const max = curto ? TITULO_SHORT_MAX : TITULO_MAX;
  let k = Math.min(frases.length, Math.max(1, Math.round(Number(c.melhor)) || 1)) - 1;
  if (frases[k] && frases[k].length > max) {
    const cabe = frases.findIndex((t) => t.length <= max);
    if (cabe >= 0) { c = { ...c, porque_titulo: `Usei a opção ${cabe + 1}: a ${k + 1}, que a IA preferia, passava de ${max} caracteres. ${semEmoji(c.porque_titulo)}`.trim() }; k = cabe; }
  }
  // 12/12: a escolhida não pode repetir expressão gasta do canal (se outra opção não repete)
  const e = escolherTitulo(frases, k, gastas);
  if (e.porque) { c = { ...c, porque_titulo: `${e.porque} ${semEmoji(c.porque_titulo)}`.trim() }; k = e.k; }
  const titulos = curto ? frases.map((t) => tituloShort(t, presentes)) : frases;
  return {
    titulo: titulos[k] || semEmoji(c.titulo).slice(0, 100) || null,
    titulos: titulos.length ? titulos : null,
    titulo_porque: semEmoji(c.porque_titulo).slice(0, 400) || null,
    texto_tela: curto ? textoTela(c.texto_tela) : null,
    presentes: presentes.length ? presentes.map((m) => m.nome) : null,
    // hashtags que a IA ainda deixe no fim da descrição saem dela (agora têm campo próprio)
    descricao: semEmoji(String(c.descricao || '').replace(/(\n|^)\s*(#[^\s#]+\s*){1,}\s*$/u, '')).slice(0, 3000) || null,
    hashtags: limparHashtags(c.hashtags),
    tags: limparTagsBusca(c.tags),
    thumb: semEmoji(c.thumbnail).slice(0, 800) || null,
    duvida: semEmoji(c.duvida).slice(0, 300) || null,
    motivo: semEmoji(c.analise || c.motivo).slice(0, 400) || null,
  };
}
// 10/12: hashtags limpas do nicho - minúsculas, sem acento/espaço/caractere especial, sem as
// genéricas vazias, sem #shorts (o envio põe nos Shorts), de 3 a 5.
const HASHTAGS_VAZIAS = new Set(['viral', 'fyp', 'foryou', 'foryoupage', 'fy', 'gaming', 'trending', 'shorts', 'short', 'youtube']);
// 13/12 (dono: "adiciono mais hashtags, salvo e a alteração sumiu"): o padrão de 3 a 5 vale para a IA;
// o que o DONO digita fica (só o formato é limpo; #shorts sai porque o envio põe sozinho), até 15.
export const MAX_HASHTAGS_DONO = 15;
export function limparHashtags(lista, dono = false) {
  const out = [];
  for (const h of Array.isArray(lista) ? lista : String(lista || '').split(/[\s,]+/)) {
    const k = String(h || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    if (k.length < 2 || out.includes('#' + k) || (dono ? k === 'shorts' || k === 'short' : HASHTAGS_VAZIAS.has(k))) continue;
    out.push('#' + k);
    if (out.length >= (dono ? MAX_HASHTAGS_DONO : 5)) break;
  }
  return out;
}
// Tags de busca: sem #, minúsculas, sem repetir, até 480 caracteres contando as vírgulas (o YouTube
// aceita 500; tag com espaço conta as aspas que ele põe).
export function limparTagsBusca(lista) {
  const out = []; let tam = 0;
  for (const t of Array.isArray(lista) ? lista : String(lista || '').split(',')) {
    const x = semEmoji(t).replace(/^#/, '').replace(/[<>,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);
    if (!x || out.includes(x)) continue;
    const custo = x.length + (/\s/.test(x) ? 2 : 0) + (out.length ? 1 : 0);
    if (tam + custo > 480) continue;
    out.push(x); tam += custo;
  }
  return out;
}

// 19/11: "Refazer textos" de UM corte (botão na gaveta): lê a fala do trecho e devolve título(s),
// descrição, tags e thumbnail no padrão do canal. NÃO grava: o dono revisa e aperta Salvar.
export async function refazerTextos(env, corte, video) {
  const ctx = await contextoDoCorte(env, corte, video);
  const classe = corte.categoria
    ? `Categoria deste corte: ${corte.categoria.toUpperCase()}${corte.categoria_porque ? ' (' + corte.categoria_porque + ')' : ''}. Use-a para orientar a abordagem.\n` +
      (corte.acontecimento ? `Acontecimento principal: ${corte.acontecimento}\n` : '')
    : '';
  const pedido = `${ctx.topo}
Título atual (sugestão inicial; não troque à toa um título que já é bom): ${corte.titulo}
${corte.gancho ? 'Gancho: ' + corte.gancho + '\n' : ''}${classe}
Escreva os textos de publicação deste corte seguindo o padrão do canal.

${ctx.falas}`;
  const { dados } = await perguntar(env, pedido, ESQ_TEXTOS);
  return lerTextos(dados, corte.tipo, video.gastas, video.marcas);
}

// 21/11: "Classificar com a IA" de UM corte (cortes de antes da categoria existir): devolve
// categoria, motivo, acontecimento, critérios, limitação e a nota calculada. Não mexe em título,
// tempo, legenda nem arquivo; quem grava é a rota (o dono apertou o botão).
export async function classificarCorte(env, corte, video) {
  const ctx = await contextoDoCorte(env, corte, video);
  const pedido = `${ctx.topo}
Título: ${corte.titulo}
${corte.gancho ? 'Gancho: ' + corte.gancho + '\n' : ''}
Este corte JÁ foi escolhido e não vai mudar. Tarefa: classificar o tipo do momento ("categoria",
"categoria_porque", "acontecimento"), dar os "criterios" de qualidade e, se for o caso, a
"limitacao", seguindo as regras de TIPO DO MOMENTO e QUALIDADE. Julgue SÓ a fala do corte; o
antes e o depois servem para entender o contexto.

${ctx.falas}`;
  const { dados } = await perguntar(env, pedido, ESQ_CLASSE);
  const cl = lerClasse(dados);
  if (!cl.categoria || cl.nota === null) throw new ErroRoteiro('A IA respondeu sem categoria ou sem critérios. Tente de novo.');
  return cl;
}

// Fala do corte (a legenda revisada, se houver; senão a transcrição) + 6 min antes e 3 min
// depois + mapa da live + outros cortes. Tudo da transcrição que o painel já tem.
async function contextoDoCorte(env, corte, video) {
  if (!env.GEMINI_API_KEY) throw new ErroRoteiro('Falta a chave GEMINI_API_KEY no Cloudflare (a do Cortex; a Jean usa outra).', { definitivo: true });
  let fala = '', quem = '';
  // 10/12: falas separadas por voz (quem fala), quando o PC já mandou o áudio do curto
  try {
    const f = corte.falantes ? JSON.parse(corte.falantes) : null;
    if (f && Array.isArray(f.linhas) && f.linhas.length) {
      const nome = {}; (f.vozes || []).forEach((v) => { nome[v.id] = v.id === 'jogo' ? 'JOGO/NPC' : v.nome ? v.nome.toUpperCase() + (v.criador ? ' (criador)' : '') : 'OUTRA PESSOA ' + v.id.toUpperCase(); });
      fala = f.linhas.map((l) => `[${hms(l.s)}] ${nome[l.voz] || (l.voz === 'jogo' ? 'JOGO/NPC' : 'OUTRA PESSOA')}: ${l.t}`).join('\n');
      quem = `\nQUEM FALA (separado pelo áudio; siga estas marcas): ${(f.vozes || []).map((v) => v.id + ' = ' + (nome[v.id] || v.id)).join('; ')}. ` +
        'Fala marcada como de outra pessoa NUNCA é atribuída ao criador; "OUTRA PESSOA" sem nome = "o amigo", "alguém na call".';
    }
  } catch { fala = ''; }
  try {
    const ps = corte.legenda ? JSON.parse(corte.legenda) : null;
    if (!fala && Array.isArray(ps) && ps.length) {
      // legenda do corte (palavra a palavra): frases com o tempo do vídeo original
      let linha = [], ini = null; const out = [];
      for (const w of ps) {
        if (ini === null) ini = w.i;
        linha.push(w.p);
        if (linha.length >= 14 || /[.!?…]$/.test(w.p)) { out.push(`[${hms(corte.inicio_s + ini)}] ${linha.join(' ')}`); linha = []; ini = null; }
      }
      if (linha.length) out.push(`[${hms(corte.inicio_s + ini)}] ${linha.join(' ')}`);
      fala = out.join('\n');
    }
  } catch { fala = ''; }
  if (!fala) {
    const linhas = await db(env).all(
      'SELECT inicio_s, texto FROM cortex_transcricao WHERE video_id = ? AND fim_s > ? AND inicio_s < ? ORDER BY inicio_s',
      video.id, corte.inicio_s, corte.fim_s);
    fala = linhas.map((l) => `[${hms(l.inicio_s)}] ${l.texto}`).join('\n');
  }
  if (!fala) throw new ErroRoteiro('Não há texto deste trecho para a IA ler (use "Transcrever para revisar" na legenda).');
  if (video.perfil === undefined) video.perfil = await perfilDoVideo(env, corte.usuario_id, video.canal);
  if (video.elenco === undefined) video.elenco = await elencoDoVideo(env, corte.usuario_id, video.perfil, video.participantes);   // 11/12
  if (video.focos === undefined) video.focos = await focosDoCanal(env, corte.usuario_id);
  if (video.marcas === undefined) video.marcas = marcasDoVideo(video);   // 12/12
  const usados = await titulosDaLive(env, video, corte.id);
  const mapa = await mapaDaLive(env, video.id);
  // 21/11: a fala de ANTES (6 min) e DEPOIS (3 min) do corte, da transcrição que o painel já tem
  // (nada é transcrito de novo), para entender o que levou ao momento e o desfecho.
  const ao = await db(env).all(
    'SELECT inicio_s, fim_s, texto FROM cortex_transcricao WHERE video_id = ? AND ((fim_s > ? AND inicio_s < ?) OR (fim_s > ? AND inicio_s < ?)) ORDER BY inicio_s',
    video.id, corte.inicio_s - 360, corte.inicio_s, corte.fim_s, corte.fim_s + 180);
  const ln = (l) => `[${hms(l.inicio_s)}] ${l.texto}`;
  const antesTx = ao.filter((l) => l.fim_s <= corte.inicio_s).map(ln).join('\n').slice(-12000);
  const depoisTx = ao.filter((l) => l.inicio_s >= corte.fim_s).map(ln).join('\n').slice(0, 6000);
  return {
    topo: `${cabecalho(video)}${quem}${mapa}${usados}

Corte ${corte.tipo === 'longo' ? 'LONGO (vídeo horizontal no YouTube)' : 'CURTO (Short vertical)'} de ${hms(corte.inicio_s)} a ${hms(corte.fim_s)}.`,
    falas: `${antesTx ? `Contexto: fala ANTES do corte (não está no vídeo publicado):\n${antesTx}\n\n` : ''}Fala DO CORTE (é isto que o público vai ver; cada linha começa com o tempo):
${fala.slice(0, 60000)}${depoisTx ? `\n\nContexto: fala DEPOIS do corte (não está no vídeo publicado; o título não pode prometer isto):\n${depoisTx}` : ''}`,
  };
}

// Valida o que veio da IA: tempo dentro do trecho, duracao dentro da faixa, campos aparados.
// 12/12: gastas = expressões gastas do canal; a gíria usada por um corte vira gasta para os
// seguintes do mesmo pedido (dois cortes da mesma leva não saem com o mesmo bordão).
function limpar(lista, tipo, min, max, gastas, marcas) {
  const [dMin, dMax] = tipo === 'curto' ? [15, 180] : [5 * 60, 90 * 60];
  const usadas = [...(gastas || [])];
  return (Array.isArray(lista) ? lista : []).map((c) => {
    let i = seg(c.inicio), f = seg(c.fim);
    if (i === null || f === null) return null;
    i = Math.max(min, Math.round(i)); f = Math.min(max, Math.round(f));
    if (f - i < dMin || f - i > dMax) return null;
    const tx = lerTextos(c, tipo, usadas, marcas);
    if (!tx.titulo) return null;
    for (const b of BORDOES) if (!usadas.includes(b) && temTrecho(tx.titulo, b)) usadas.push(b);
    const { gi, gf } = tempoGancho(c, tipo, i, f);
    // 23/11 (dados do Studio: o Short se decide nos 2 primeiros segundos): curto cujo gancho cai
    // mais de 3 s depois do começo passa a começar 1 s antes do gancho ("entrada fria" cortada),
    // desde que sobrem ao menos 40 s de corte (dono: com 20 s, um corte de 1 min virava 22 s).
    // Sobrando menos, o gancho é o clímax: o corte fica como a IA escolheu (o cartão avisa).
    if (tipo === 'curto' && gi != null && gi - i > 3 && f - (gi - 1) >= 40) i = gi - 1;
    const cl = lerClasse(c);
    return {
      gancho_inicio_s: gi, gancho_fim_s: gf,
      tipo, inicio_s: i, fim_s: f, ...tx, ...cl,
      gancho: semEmoji(c.gancho).slice(0, 300) || null,
      nota: cl.nota ?? limitar(c.nota),
    };
  }).filter(Boolean);
}

// Tempo do gancho. 15/11 descartava qualquer tempo fora do corte, e quase todos caiam fora:
// a transcricao vem em blocos de ~30 s, entao a IA aponta o comeco do BLOCO (alguns segundos
// antes do corte). 17/11: tempo perto do corte (ate 30 s fora) e trazido para dentro; sem
// tempo nenhum, o CURTO usa o proprio comeco (a regra do roteiro e "o corte comeca no gancho")
// e a duracao estimada pela frase (~2,5 palavras/s). Longo sem tempo continua vazio.
export function tempoGancho(c, tipo, i, f) {
  const fala = Math.min(15, Math.max(2, Math.round(String(c.gancho || '').split(/\s+/).filter(Boolean).length / 2.5)));
  let gi = seg(c.gancho_inicio), gf = seg(c.gancho_fim);
  if (gi !== null && (gi < i - 30 || gi >= f)) gi = null;
  if (gi === null) {
    if (tipo !== 'curto') return { gi: null, gf: null };
    gi = i; gf = null;
  }
  gi = Math.max(i, Math.round(gi));
  if (gf === null || gf <= gi || gf - gi > 60) gf = gi + fala;
  gf = Math.min(f, Math.round(gf));
  if (gf - gi < 1) return { gi: null, gf: null };
  return { gi, gf };
}

function sobrepoe(a, b) {
  const ai = a.inicio_s, af = a.fim_s, bi = b.inicio_s, bf = b.fim_s;
  const comum = Math.min(af, bf) - Math.max(ai, bi);
  return comum > 0.5 * Math.min(af - ai, bf - bi);
}
function limitar(n) { const v = Math.round(Number(n)); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null; }
export function hms(s) {
  s = Math.max(0, Math.floor(Number(s) || 0));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
export function seg(t) {
  if (typeof t === 'number' && Number.isFinite(t)) return t;
  const m = String(t || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,]\d+)?$/);
  if (!m) return null;
  return (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

// ---------------------------------------------------------------- Gemini (plano gratis)
// Modelos trocaveis sem codigo: CORTEX_MODELO e CORTEX_MODELO_RESERVA no Pages.
// CORTEX_GEMINI_URL so existe para o teste local com um Google de mentira.
// Configuracoes da mais completa para a mais simples: se o Google recusar uma (400), cai
// para a seguinte em vez de falhar.
// 19/11: `opc.sistema` troca o papel da IA e `opc.imagem` ({ tipo, base64 }) manda uma foto
// junto (cena.js: qual e a cena do corte). Sem `opc`, e o roteiro de sempre.
export async function perguntar(env, pedido, esquema, opc = {}) {
  const modelos = [env.CORTEX_MODELO || 'gemini-3.8-flash', env.CORTEX_MODELO_RESERVA || 'gemini-3.5-flash-lite'];
  // 22/11: 8192 -> 16384. Desde 21/11 cada corte volta com categoria, motivo e 8 critérios além dos
  // textos; com o "pensamento" contando no mesmo limite, um trecho com 4 curtos podia vir cortado
  // ("fora do formato") e cair nas tentativas seguintes (até 6, de até 2,5 min cada).
  const configs = [
    { responseMimeType: 'application/json', responseSchema: esquema, maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: 'LOW' } },
    { responseMimeType: 'application/json', responseSchema: esquema, maxOutputTokens: 16384 },
    { responseMimeType: 'application/json', maxOutputTokens: 16384 },
  ];
  // 18/11: "ocupado" = falha passageira do Google (503 alta demanda, 500/502/504, rede, demora).
  // Antes contava como falha e, depois de 3, o video parava com erro; agora o PC espera e repete.
  // 14/12: 429 de cota DIÁRIA (o Google manda "tente em 40 s" mesmo assim) espera até a virada
  // da cota; o PC repetia a cada minuto por horas e o roteiro parava no mesmo trecho.
  let esperar = 0, ultimoErro = '', ocupado = false, soDiario = true;
  for (const modelo of modelos) {
    for (let c = 0; c < configs.length; c++) {
      const corpo = {
        systemInstruction: { parts: [{ text: opc.sistema || SISTEMA }] },
        contents: [{ role: 'user', parts: [
          ...(opc.imagem ? [{ inlineData: { mimeType: opc.imagem.tipo, data: opc.imagem.base64 } }] : []),
          // 29/11: várias imagens numa pergunta só (fotos do começo e do fim do curto)
          ...(opc.imagens || []).map((im) => ({ inlineData: { mimeType: im.tipo, data: im.base64 } })),
          // 11/12: partes rotuladas (texto + mídia intercalados), ex.: amostras de voz do Elenco
          ...(opc.partes || []).map((x) => (x.base64 ? { inlineData: { mimeType: x.tipo, data: x.base64 } } : { text: String(x.texto || '') })),
          { text: pedido + (c === 2 ? '\n\nResponda SÓ com o JSON, no formato: ' + JSON.stringify(esquema) : '') }] }],
        generationConfig: configs[c],
      };
      let r;
      try {
        r = await fetch((env.CORTEX_GEMINI_URL || URL_BASE) + encodeURIComponent(modelo) + ':generateContent', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify(corpo),
          signal: AbortSignal.timeout(PRAZO_GEMINI_MS),
        });
      } catch (e) {
        ultimoErro = `${modelo}: ${e.name === 'TimeoutError' ? 'demorou demais' : 'falha de rede'}`;
        ocupado = true;
        break;   // proximo modelo
      }
      const j = await r.json().catch(() => ({}));
      // 14/12: painel "Cotas IA" - cada pedido que conta e cada recusa com o limite informado
      if (r.ok) await registrarUso(env, { servico: 'gemini', modelo, finalidade: opc.finalidade || 'roteiro' });
      else if (r.status === 429) await registrarUso(env, { servico: 'gemini', modelo, finalidade: opc.finalidade || 'roteiro', ok: false, ...recusaGemini(j) });
      if (r.ok) {
        const cand = (j.candidates || [])[0] || {};
        const texto = ((cand.content || {}).parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('');
        const dados = lerJson(texto);
        if (dados) return { dados, modelo };
        ultimoErro = `${modelo}: resposta fora do formato (${cand.finishReason || 'sem motivo'})`;
        break;
      }
      const msg = String((j.error && j.error.message) || r.status).slice(0, 160);
      if (r.status === 400 && c < configs.length - 1) continue;          // tenta a config mais simples
      if (r.status === 401 || r.status === 403) throw new ErroRoteiro('O Google recusou a chave GEMINI_API_KEY. Confira no Cloudflare.', { definitivo: true });
      if (r.status === 429) {
        const dia = cotaDiaria(j);
        if (!dia) soDiario = false;
        esperar = Math.max(esperar, atrasoPedido(j) || 60);
        ultimoErro = `${modelo}: ${dia ? 'cota diária' : 'limite'} do plano grátis`;
        break;
      }
      if ([500, 502, 503, 504].includes(r.status)) ocupado = true;
      ultimoErro = `${modelo}: ${r.status} ${msg}`;
      break;
    }
  }
  if (esperar && soDiario) {
    const s = segAteViradaGemini();
    throw new ErroRoteiro(`A cota diária do Gemini grátis acabou nos dois modelos; volta por volta das ${horaBrasilia(s)}.`,
      { esperar_s: s, aviso: `cota diária do Gemini acabou, volta ~${horaBrasilia(s)}`, diario: true });
  }
  if (esperar) throw new ErroRoteiro('Limite do plano grátis do Gemini; o PC espera e tenta de novo.', { esperar_s: esperar, aviso: 'limite do Gemini grátis' });
  if (ocupado) throw new ErroRoteiro('Gemini sobrecarregado agora (' + ultimoErro.slice(0, 120) + '); o PC espera e tenta de novo.', { esperar_s: 90, aviso: 'Gemini sobrecarregado' });
  throw new ErroRoteiro('Gemini não respondeu: ' + ultimoErro);
}

// 14/12: o 429 diz qual cota estourou (QuotaFailure.violations[].quotaId), ex.:
// "GenerateRequestsPerDayPerProjectPerModel-FreeTier". Só é diária se TODAS as violações forem.
export function cotaDiaria(j) {
  const v = ((j.error || {}).details || []).filter((d) => String(d['@type'] || '').includes('QuotaFailure'))
    .flatMap((d) => d.violations || []).map((x) => String(x.quotaId || x.quotaMetric || ''));
  return v.length > 0 && v.every((q) => /PerDay/i.test(q));
}
// A cota diária do Gemini vira à meia-noite do Pacífico (05:00 de Brasília no horário de inverno
// de lá). Segundos até a virada + 2 min de folga.
export function segAteViradaGemini(agora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false,
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(agora).map((x) => [x.type, x.value]));
  const passou = (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second);
  return 86400 - passou + 120;
}
export function horaBrasilia(s, agora = new Date()) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
    .format(new Date(agora.getTime() + s * 1000));
}

// 14/12: de uma recusa 429 do Gemini: diária ou por minuto, o limite (quotaValue) e quando volta.
function recusaGemini(j) {
  const v = ((j.error || {}).details || []).filter((d) => String(d['@type'] || '').includes('QuotaFailure')).flatMap((d) => d.violations || []);
  const dia = cotaDiaria(j);
  const alvo = v.find((x) => /PerDay/i.test(String(x.quotaId || ''))) || v[0] || {};
  const livre = dia ? Date.now() + segAteViradaGemini() * 1000 : Date.now() + (atrasoPedido(j) || 60) * 1000;
  return { limite_tipo: dia ? 'dia' : 'minuto', limite: Number(alvo.quotaValue) || null, livre_em: new Date(livre).toISOString() };
}

function atrasoPedido(j) {
  const det = ((j.error || {}).details || []).find((d) => String(d['@type'] || '').includes('RetryInfo'));
  const m = det && String(det.retryDelay || '').match(/([\d.]+)s/);
  return m ? Math.ceil(Number(m[1])) + 2 : 0;
}

function lerJson(t) {
  try { return JSON.parse(t); } catch { /* tenta recortar */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* */ } }
  return null;
}

// 04/12 (pedido do dono: a graça da live sumia no fim do curto). Pico de reação MEDIDO (risada,
// grito, chat) nos últimos 8 s do curto ou até 8 s depois do fim = a reação ainda está rolando:
// o fim vai até 4 s depois do pico mais tardio, sem passar de 95 s de curto. Só estica.
export const REACAO_DEPOIS_S = 8;
export function esticarAteReacao(c, sinais) {
  if (c.tipo !== 'curto') return c;
  const perto = sinais.filter((x) => x.segundo > c.fim_s - 8 && x.segundo <= c.fim_s + REACAO_DEPOIS_S);
  if (!perto.length) return c;
  const ultimo = Math.max(...perto.map((x) => x.segundo));
  const novo = Math.min(c.inicio_s + 95, ultimo + 4);
  if (novo > c.fim_s) c.fim_s = novo;
  return c;
}
