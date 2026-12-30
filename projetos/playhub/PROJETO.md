# Playhub

Projeto do Lab Hub (slug `playhub`), criado em 29/12/2026.

## Ideia

Uma biblioteca única com todos os jogos (Steam, Epic, GOG, Ubisoft, EA, Amazon e outros), usando o Playnite no PC de casa: cada jogo abre e instala pelo launcher dele, e o Sunshine transmite para a TV da sala.

## Objetivo

Achar e abrir qualquer jogo num lugar só, inclusive pela TV com controle, e comandar pela Jean (voz, Telegram e rotinas) sem que senha ou passe das plataformas saia do PC.

## Fase

Beta.

## Onde mora (e só aqui)

| O quê | Onde |
| --- | --- |
| Tela | `public/projetos/playhub/` |
| Servidor (rotas `/api/p/playhub/...`) | `projetos/playhub/api.js` |
| Tabelas | prefixo `playhub_`, migrations `migrations/NNNN_playhub_*.sql` |
| Esta ficha | `projetos/playhub/PROJETO.md` |

## Estado

- 29/12: criado (nome escolhido pelo dono) com cartão e esquema próprio no hub (TV, sinal e
  controle; `ESQUEMAS` no hub.js) e atalho `/playhub`. Página em branco. Análise de segurança
  e viabilidade feita (abaixo); construção começa na conversa `[Playhub]`.
- 29/12: integrações conferidas no Codeberg (abaixo): liberadas para instalar.
- 29/12: **etapa 1 da ponte pronta** (aprovada pelo dono; detalhes em "Etapa 1" abaixo):
  extensão do Playnite, agente do PC 1.0.0, tabelas (migration 0064), página `/playhub` e
  comandos da Jean. Testada local: lista, capas, pedidos, recusas, chave falsa, pedido vencido,
  jogo que sai do Playnite, fluxo "Jogar no PC" no navegador (PC 1280 e celular 390) e os
  comandos da Jean contra o banco. **Não testado no Windows de verdade** (extensão dentro do
  Playnite, reduzir capas com o System.Drawing, abrir o jogo pelo Playnite): é o primeiro
  teste do dono.
- **Próximo passo:** o dono instala no PC CASA (Playnite, extensão pelo agente) e confere:
  jogos aparecendo com capa, "Jogar no PC" abrindo o jogo, Jean abrindo pelo cartão. Depois,
  etapa 2 (instalar jogo com cartão, PlayNite Watcher no Moonlight, rotinas da Jean).
- 29/12: **agente 1.1.0** (pedidos do dono no primeiro teste no PC CASA):
  - Ligar e desligar pelo atalho **"Playhub - ligar e desligar"** na área de trabalho (como o
    Cortex), para nada rodar quando não está jogando. O `instalar` cria o atalho e não põe mais
    para ligar com o Windows; `iniciar-com-windows` / `parar-de-iniciar` ficaram opcionais.
    Ligado e parado, o agente é um Node de ~40 MB perguntando à nuvem a cada 8 s, sem uso de
    processador; desligado, a página e a Jean avisam que o PC está desligado.
  - O Playnite do dono está no **disco E** e o agente só procurava nos lugares padrão. Agora
    procura sozinho (registro do Windows, Playnite aberto, pastas comuns em todos os discos),
    aceita `instalar "E:\..."` e entende o Playnite portátil (extensões dentro da pasta dele,
    sem `unins000.exe`). A pasta fica no `config.json`.
  - No PC CASA o Node está em `C:\Program Files\nodejs\node.exe`, fora do caminho do
    PowerShell: os comandos vão com o caminho completo (ou com o Path do usuário corrigido).
  - O dono colou a primeira chave do PC na conversa: orientado a desconectar e gerar outra.
- 30/12: **visual de app de streaming** (pedido do dono: cara de Netflix/Prime/Disney+, sem
  pesar). Início com destaque grande (jogo aberto agora, senão o último jogado, senão um
  favorito) e fileiras que correm para o lado: Continuar jogando, Favoritos, Mais jogados (top
  10 numerado), Prontos para jogar, uma por loja (3+ jogos) e Para instalar. "Ver tudo" abre a
  Biblioteca (`#biblioteca`, a grade antiga com busca e filtros) já filtrada. Sem fonte de fora,
  sem biblioteca e sem destaque girando sozinho. Arte larga: extensão 1.2 (`fundo`), agente
  1.3.0 (1280 px, corta em vez de achatar), migration 0065, rotas `/maquina/fundo` e
  `/fundo/:id`. **Só os 12 últimos jogados e até 18 favoritos têm fundo** (poupa R2 e banda); os
  outros usam a capa sobre ela mesma borrada. Medido local com 60 jogos inventados: abertura de
  290 KB (celular) a 390 KB (PC); arte de jogo real pesa mais. Passou pelas skills de base;
  contraste medido com arte toda branca (mínimo 5,8). Não testado: a redução da arte no Windows
  de verdade e a página num celular físico.
- 29/12: **extensão 1.1 + agente 1.2.0** (no PC CASA a lista nunca era gravada, mesmo
  abrindo e fechando o Playnite): defeito na extensão 1.0. O PowerShell entrega a data
  "última vez" (`LastActivity`, `DateTime?`) já desembrulhada, então o `.Value` vinha vazio,
  o `.ToUniversalTime()` dava erro e o `catch` desistia da lista inteira, em qualquer
  biblioteca com jogo já jogado. Corrigido com `[datetime]`, e um jogo com problema agora só
  fica de fora. O agente 1.2.0 troca a extensão sozinho quando a versão do `extension.yaml`
  no painel muda e mostra o último erro "Playhub" do `playnite.log` no aviso (janela do
  agente, aba PC e `estado`). Lição: o primeiro teste da extensão é no Windows do dono;
  aqui não há PowerShell para rodar o script.
- 29/12: o dono não entrava no painel do Sunshine (`https://localhost:47990`) por não saber
  o usuário e a senha. Caminho do próprio Sunshine (docs/troubleshooting.md, "Forgotten
  Credentials"): `sunshine.exe --creds <usuário> <senha>` na pasta dele, como administrador,
  e reiniciar o serviço. Passado ao dono; a senha é escolhida e digitada só por ele, no PC.
- Toda tela deste projeto passa pelas skills de interface da base antes de ficar pronta
  (`.claude/skills/LEIA-ME.md`); conferir no PC (1280) e no celular (390).

## Decisões

- **29/12 - Playnite como está, no PC de casa, e só a PONTE é código nosso.** Refazer um
  launcher obrigaria o nosso código a lidar com o login de 10 plataformas (mais risco, meses
  de trabalho). A ponte (extensão pequena para o Playnite + agente do PC + página + comandos
  da Jean) é lida linha a linha.
- **Nenhuma senha ou passe de plataforma sai do PC.** Para o hub vai só a lista: nome, capa,
  plataforma, instalado ou não, id do Playnite.
- **Sem complementos de terceiros no Playnite** além das integrações de plataforma: rodam com
  acesso total ao PC e o catálogo não é auditado.
- **Agente no modelo do Cortex:** o PC BUSCA os pedidos na nuvem com chave própria; nenhuma
  porta aberta para a internet. Comandos em lista fechada (abrir jogo, abrir o Playnite em
  tela cheia, listar, instalar). Instalar passa por cartão de confirmação (baixa gigas).
  Visitante não comanda.
- **Sunshine só na rede de casa:** sem abrir porta no roteador, pareamento por PIN, painel do
  Sunshine com senha própria.
- Regra do hub "nada na VPS" atendida: roda no PC de casa (onde o jogo roda de qualquer jeito)
  e na Cloudflare.

- **29/12 - TV pelo Fire TV Stick que o dono já tem** (caminho 2): Moonlight oficial da loja da
  Amazon, sem app não oficial na TV. O Stick fica no projetor, então a transmissão vai para o
  projetor; trocando o Stick de HDMI, vai para a TV. Para ficar bom: PC no cabo de rede,
  Stick no Wi-Fi de 5 GHz perto do roteador, controle pareado por Bluetooth no Stick e modo
  jogo (baixo atraso) no projetor, se ele tiver.

## Análise de 29/12 (código lido numa pasta isolada, nada instalado)

**Playnite** (github.com/JosefNemec/Playnite, MIT, 10.68 de 24/12/2026, ativo):
- Só fala com `playnite.link` (atualização, capas, catálogo de complementos e lista de
  complementos bloqueados). Sem telemetria. Pacote de diagnóstico só sobe se a pessoa mandar
  (`CrashHandlerViewModel.cs`).
- Rodar e instalar = o launcher de cada jogo (`steam://rungameid/`, `steam://install/`,
  `com.epicgames.launcher://apps/...?action=launch|install`, `uplay://launch/`, `goggalaxy://`).
- Abre um jogo de fora por `playnite://playnite/start/<id do jogo>` (útil para o agente).
- Login de plataforma acontece na página da própria plataforma; o Playnite guarda só o token.
  **Epic, Xbox, Amazon e Humble:** token cifrado com o SID do usuário do Windows como senha
  (`Encryption.EncryptToFile(..., WindowsIdentity.GetCurrent().User.Value)`): o SID não é
  segredo, então programa malicioso no PC leria. A Epic Launcher também guarda o dela no disco.
  Sem login, os jogos INSTALADOS já aparecem (arquivos locais); login só lista os não
  instalados. Steam aceita só chave de leitura (`keys.dat`), sem senha.
- **Integrações das plataformas mudaram de mãos:** o repositório PlayniteExtensions foi
  arquivado e aponta para codeberg.org/CrowIsTaken/PlayniteExtensions (pequeno, ativo em 27/12).
  Lida a versão arquivada; **conferir a que é distribuída hoje antes de o dono instalar.**
- **Conferido em 29/12 (código de 27/12, commit 97753251, lido numa pasta isolada):** quem
  publica no Codeberg é o próprio autor do Playnite (commits de "Crow", e-mail do Nemec), a
  licença continua MIT e o catálogo oficial (`JosefNemec/PlayniteAddonDatabase`) aponta para
  lá. Os pacotes continuam saindo de `playnite.link`. Os endereços no código são só as
  plataformas (Steam, Epic, GOG, Ubisoft, Amazon, Xbox, Battle.net, itch), mais IGDB e
  PCGamingWiki para os dados dos jogos. O login continua guardado do mesmo jeito (Epic e
  Amazon com o SID, como já dito acima). Versões atuais: Steam 2.57, Epic 2.35, GOG 2.27,
  Ubisoft 2.13, Battle.net 2.28, Xbox 2.17, Amazon 2.11, itch 2.8, Rockstar 2.10.
- Integrações oficiais: Steam, Epic, GOG, Ubisoft, Amazon, Xbox, Battle.net, Rockstar e itch.
  **Humble não é mais oficial** (correção de 29/12: no catálogo só há complementos de
  terceiros, que ficam de fora). **EA não tem** (saiu com o fim do Origin): jogo da EA comprado na Steam/Epic vem por
  elas; o que é só do EA app entra à mão no Playnite (caminho do jogo; abrir chama o EA app)
  ou por complemento de terceiro (só depois de lido).

**Sunshine** (github.com/SunshineStream/Sunshine, ex-LizardByte, GPL-3.0, ativo): servidor de
transmissão para o Moonlight. **A TV puxa, o PC não empurra:** quem abre a transmissão é o
Moonlight na TV; a Jean abre o jogo no PC, não "acende" a TV transmitindo. PC desligado: a
nuvem não liga; o Moonlight liga (Wake-on-LAN, na rede de casa).

**PlayNite Watcher** (github.com/Nonary/PlayNiteWatcher, scripts PowerShell; sem acesso à
internet no código): põe cada jogo do Playnite com capa no Moonlight e fecha a transmissão
quando o jogo fecha (jogo aberto por launcher fica "solto" e o Sunshine não percebe sozinho).
Exige Sunshine v2025.122+ e, no Windows 11, o Console Host como terminal padrão.

**TV Samsung (Tizen): não há Moonlight oficial.** Caminhos:
1. Porte comunitário (brightcraft/moonlight-tizen e OneLiberty/moonlight-chrome-tizen, Tizen
   5.5+ = TVs de ~2020 em diante): grátis, exige Modo Desenvolvedor na TV e instalar o pacote
   assinado para ela (Apps2Samsung ou instalador próprio). Ler o código antes.
2. Aparelho com Moonlight oficial na HDMI (Google TV Streamer/Chromecast com Google TV, Fire TV
   Stick 4K, Apple TV): mais estável e sem app não oficial na TV.

## Etapa 1 da ponte (feita em 29/12)

| Peça | Onde | O que faz |
| --- | --- | --- |
| Extensão do Playnite | `public/projetos/playhub/agente/extensao/` (`Playhub.psm1`, `extension.yaml`, versão 1.2) | PowerShell, ~100 linhas, só ASCII (o PowerShell 5.1 lê arquivo sem BOM como ANSI). Nos eventos do Playnite (abriu, biblioteca atualizou, jogo abriu/fechou/instalou) grava `%APPDATA%\Playhub\biblioteca.json` e `jogando.json`. Sem internet, sem login, não muda nada no Playnite; jogo oculto fica fora. Menu "Playhub: mandar a lista agora". |
| Agente do PC | `public/projetos/playhub/agente/playhub-agente.mjs` (1.3.0), em `C:\Playhub` | Node sem dependências, molde do Cortex: chave em DPAPI, trava de um agente por PC, laço que religa, atualiza sozinho. `conectar`, `instalar` (copia a extensão para `%APPDATA%\Playnite\Extensions\Playhub_Ponte`, liga com o Windows e já liga), `ligar`, `desligar`, `estado`, `remover`. Pergunta a cada 8 s; manda a lista só quando muda; reduz capas a 240 px com o System.Drawing do Windows (fora do Playnite). |
| Pedidos (lista fechada) | `maquina.js` + agente | `abrir_jogo` = `Playnite.DesktopApp.exe --start <GUID>` sem shell, só id que está na lista local e instalado; `tela_cheia` = `Playnite.FullscreenApp.exe`; `atualizar_lista`. Pedido com mais de 2 min vira "vencido" e não roda; pego e sem resposta em 2 min vira "falhou". Dois toques iguais não viram dois pedidos. |
| Nuvem | `migrations/0064_playhub_base.sql`, `api.js` (tela), `maquina.js` (PC) | `playhub_pcs` (só o hash da chave), `playhub_jogos`, `playhub_pedidos`. A lista inteira entra num comando só (`json_each`), regravando só a linha que mudou (limite grátis do D1). Capas no R2 (`<dono>/playhub-<guid>.jpg`), só JPEG até 300 KB e só de jogo da lista; saem com o jogo e com o PC desconectado. Auditoria em conectar, desconectar e cada pedido (com a origem: tela ou jean). |
| Página `/playhub` | `public/projetos/playhub/` | Grade de capas (espaço reservado, sem pular), busca sem acento, Todos/Instalados/Favoritos, loja, ordem (recentes, A a Z, mais jogados), "Modo TV", "Jogando agora", janela do jogo com "Jogar no PC" acompanhando o pedido, aba PC (conectar com chave uma vez só, comandos prontos, mandar a lista de novo, desconectar com confirmação). Tema escuro de sala, um destaque âmbar. Passou por better-accessibility e mobile-native. |
| Jean | `projetos/jean/comandos.js` | `playhub_situacao` (consulta: PC ligado, jogo aberto, busca, horas; marcada como conteúdo de fora no escudo, porque nome de jogo vem de loja), `playhub_abrir_jogo` e `playhub_modo_tv` (cartão). Pelas rotas do Playhub, nunca pelas tabelas. Visitante não comanda (regra geral dela). |

Decisões de 29/12 (construção):
- **A extensão só grava arquivo:** script do Playnite roda na mesma linha da tela dele
  (`PSThreadOptions.UseCurrentThread`), então trabalho pesado travaria o Playnite.
- **Abrir pelo executável, não pelo `playnite://`:** o Playnite aceita `--start <id>` e
  `--startfullscreen` (`CmdLineOptions.cs`); o agente chama o exe com argumentos separados,
  sem passar por shell nem pelo tratador de endereços do Windows.
- ~~Liga com o Windows por padrão~~ (trocado na 1.1.0 a pedido do dono): o dono liga e
  desliga pelo atalho; ligar com o Windows é opcional. Desligado, a Jean não abre jogo.
- Playnite em outro disco e portátil: suportados desde a 1.1.0 (ver Estado).

## Pendente do dono

- Instalar no PC CASA: Playnite (só integrações oficiais), depois aba PC do Playhub
  (gerar chave, conectar, `node playhub-agente.mjs instalar`, fechar e abrir o Playnite).
- Sunshine: redefinir usuário e senha do painel com `--creds` (ver Estado) e atualizar para a
  v2025.122+ antes da etapa 2 (PlayNite Watcher).
- Fire Stick: Moonlight da loja da Amazon, parear por PIN, controle por Bluetooth.

