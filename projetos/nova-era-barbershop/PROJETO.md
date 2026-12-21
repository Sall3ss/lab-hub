# Nova Era Barbershop

Projeto do Lab Hub (slug `nova-era-barbershop`), criado em 14/12/2026.

## Ideia

Site da barbearia Nova Era Barbershop: apresenta a casa, os serviços com preços, a equipe, fotos dos cortes, endereço e horário, com um jeito fácil de chamar para agendar.

## Objetivo

Ter o site no ar, bonito no PC e no celular, para o cliente conhecer a barbearia e marcar horário; depois decidir se ganha agendamento próprio e endereço próprio.

## Fase

Beta.

## Onde mora (e só aqui)

| O quê | Onde |
| --- | --- |
| Tela | `public/projetos/nova-era-barbershop/` |
| Servidor (rotas `/api/p/nova-era-barbershop/...`) | `projetos/nova-era-barbershop/api.js` |
| Tabelas | prefixo `nova_era_barbershop_`, migrations `migrations/NNNN_nova_era_barbershop_*.sql` |
| Esta ficha | `projetos/nova-era-barbershop/PROJETO.md` |
| Material da barbearia (logo, fotos e vídeos originais, preços e contatos conferidos) | `_arquivos/Nova Era/` (fora do repo; ver `LEIA.md` lá) |

## Estado

- 14/12/2026: **primeira versão do site** (pedido do dono: "American barbershop", moderno e
  clean, a partir do site atual https://nova-era-opal.vercel.app). Página única com abertura,
  faixa corrida, sobre, tabela de preços, barbeiros, galeria, avaliações e "Visite" (endereço,
  horário com o dia de hoje marcado, mapa). Conferida em print no PC (1280) e no celular (390),
  incluindo o menu de tela cheia do celular. Sem servidor e sem banco por enquanto.
- Conteúdo tirado do site atual (textos, logo, fotos) e da API pública dele
  (`nova-era-production.up.railway.app/api/servicos` e `/api/barbeiros`) em 14/12: preços
  e tempos de 18 serviços, 4 barbeiros com foto. Está **copiado** nas páginas, não lido ao
  vivo: se a barbearia mudar preço no sistema dela, aqui não muda sozinho.
- Imagens convertidas para webp em `public/projetos/nova-era-barbershop/img/` (~500 KB no
  total; o site atual carrega ~13 MB, quase tudo no vídeo da abertura).

- 14/12 (2a rodada): endereço no formato do dono ("Av. Frei Pacífico Wagner, 1035 - Sala 3 -
  Centro, Caraguatatuba - SP, 11660-280"), também no link "Como chegar". Revisado o site mais
  novo da barbearia (https://nova-era.up.railway.app): entraram as **fotos reais** dele
  (equipe na abertura, fachada no "Sobre", galeria com fade, vapor, barba e o salão), o texto
  novo do "Sobre" (cinco barbeiros) e a **nota do Google: 4,8 com 159 avaliações** (lida em
  14/12 na API do site deles; é cópia, não atualiza sozinha), com link para as avaliações.
  `toalha.webp` e `cadeira.webp` (fotos de banco antigas) removidas com autorização do dono
  (14/12). Conferido em print no PC (1280) e no celular (390).

- 14/12 (3a rodada): seção **Dia do Noivo** (link no menu), entre a galeria e as avaliações:
  texto e lista do pacote do site novo da barbearia, foto e vídeo reais (vídeo de 11 s, sem
  som, em loop; só baixa e toca quando aparece na tela). "Solicitar orçamento" abre o WhatsApp
  **da barbearia** (12) 98287-8997, decisão do dono (o site deles usava outro número,
  (12) 98259-3721). Conferido em print no PC (1280), tablet (820) e celular (390).

- 14/12 (4a rodada), pedido do dono: **abertura só da marca**. Fundo escuro na cor exata do
  fundo do logo (#1a1a1a) com brilho vermelho e azul de letreiro aceso; logo grande no centro
  (mix-blend-mode lighten: o fundo dele some), anel de texto girando, "NOVA ERA" gigante vazado
  ao fundo, "American Barbershop" em neon que acende ao abrir, botões e números (2020, 50 mil+,
  4,8 no Google). O topo fica escuro enquanto está por cima da abertura. A foto da equipe foi
  para o "Sobre nós" (com o selo girando) e a fachada para o "Visite".
- **Aviso de fim de ano** (confirmado pelo dono: 14 a 31/12/2026 só por ordem de chegada):
  faixa vermelha no topo e linha no horário. Aparece e some sozinho pelas datas
  (`data-de`/`data-ate` no HTML, conferido no `app.js`); para outro ano, trocar as datas.
- Conferido em print no PC (1280) e no celular (390).
- 21/12: **revisão com as skills de interface** (pedido do dono, que aprovou os 8 itens).
  Visual igual; mudou o que estava errado por baixo:
  1. Menu do celular fechado não recebe mais o foco do teclado; aberto pelo teclado, o Tab
     fica dentro dele e o Esc devolve o foco ao botão.
  2. Botão de pausar as animações (na faixa; a escolha fica guardada no aparelho) e botão de
     pausar/tocar no vídeo do Dia do Noivo. Animações fora da tela ficam paradas.
  3. Imagem de compartilhamento com endereço completo (`og:image`/`og:url` apontam para o
     lab-hub-9uh; **trocar ao migrar para domínio próprio**).
  4. Contraste: "Tabela de preços" e estrelas da avaliação grande em vermelho claro; domingo
     menos apagado. Estrelas anunciadas como "5 de 5 estrelas".
  5. Serviços da tabela viraram links de verdade (`<a data-whats>`, sem JS caem em #visite).
  6. Efeitos de mouse só onde há mouse: no celular as fotos da equipe ficam coloridas.
  7. Links pequenos com área de toque de pelo menos 24 px.
  8. "Agendar com o Gustavo/Bruno/Breno/Vitor" no lugar de "Agendar com ele".
  Mais Cidade/UF ("Caraguatatuba/SP"). Medido depois: contraste e alvos sem falha, layout shift
  0,015 (PC) e 0,042 (celular), sem erro na página.
  Também (opcional aprovado): todo link que abre em outra aba avisa isso ao leitor de tela
  (texto escondido `.so-leitor`, posto pelo `app.js`). A dúvida "cinco
  barbeiros" no texto x 4 na equipe é decisão do dono (só 4 têm foto).

## Para pensar depois (anotado a pedido do dono, 14/12)

1. **Agendamento próprio**, no lugar do WhatsApp. Ideia a amadurecer; nada decidido. Tem que
   seguir a regra do hub (Cloudflare, nada na VPS). O sistema atual da barbearia (de outra
   pessoa, no Railway) fica de fora.
2. **Manter as fotos atualizadas** (galeria e equipe) sem depender de mexer no código: criar
   um jeito para isso quando o site estiver mais adiantado.
3. **Ideias do sistema da barbearia** (visto em https://nova-era.up.railway.app, 14/12) para
   quando pensar no agendamento próprio: fila presencial do sábado entrando pelo celular (eles
   conferem pelo GPS que o cliente está na barbearia), "plano fixo" (mesmo horário toda
   semana, 4 semanas reservadas), "adicionar à tela de início" (site como app) e cliente
   lembrado no aparelho para não digitar nome e telefone de novo.

## Decisões

- **Decisões do dono em 14/12:**
  - Agendamento fica no WhatsApp por enquanto (ver "Para pensar depois").
  - Equipe: só quem tem foto própria hoje (Gustavo Martins, Bruno Carvalho, Breno Santos,
    Vitor Ferreira). Anderson, Douglas Willian, "LF" e "Teste1", que o sistema atual ainda
    lista sem foto, ficam de fora.
  - Galeria: fotos reais (as do site mais novo da barbearia, desde a 2a rodada de 14/12).
  - Números do topo: "2020", "50 mil+" e a nota real do Google (4,8, 159 avaliações).
  - **A Jean não aparece neste projeto.**
  - **Fora do Google (`noindex`) até o site ficar pronto e subir com domínio próprio.** Só
    nesse momento tirar o `noindex` e cuidar do Google.

- **Visual (14/12):** papel creme + tinta preta, com o vermelho e o azul do poste de barbeiro
  só de acento (faixa do topo, selo girando, cartão "Visite"). Títulos em Big Shoulders
  Display (letreiro americano condensado), texto em DM Sans, assinatura em Yellowtail
  (script, conversa com o logo). Saiu do "tudo preto com vermelho" do site atual para ficar
  mais limpo e com cara de barbearia clássica americana.
- **Sem a Jean nesta página:** é site público para clientes, e o `jean-painel.js` mostra o
  botão para qualquer visitante sem login.
- **Sem `navegador.js`:** o site não tem login; mandar o cliente que chega pelo Instagram
  para outro navegador só atrapalharia.
- **Tabela de preços no HTML, não no JS:** o Google lê os preços.
