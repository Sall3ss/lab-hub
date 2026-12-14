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

## Para pensar depois (anotado a pedido do dono, 14/12)

1. **Agendamento próprio**, no lugar do WhatsApp. Ideia a amadurecer; nada decidido. Tem que
   seguir a regra do hub (Cloudflare, nada na VPS). O sistema atual da barbearia (de outra
   pessoa, no Railway) fica de fora.
2. **Manter as fotos atualizadas** (galeria e equipe) sem depender de mexer no código: criar
   um jeito para isso quando o site estiver mais adiantado.

## Decisões

- **Decisões do dono em 14/12:**
  - Agendamento fica no WhatsApp por enquanto (ver "Para pensar depois").
  - Equipe: só quem tem foto própria hoje (Gustavo Martins, Bruno Carvalho, Breno Santos,
    Vitor Ferreira). Anderson, Douglas Willian, "LF" e "Teste1", que o sistema atual ainda
    lista sem foto, ficam de fora.
  - Galeria: continua com as fotos atuais até chegarem fotos reais.
  - Números do topo: ficam "2020", "50 mil+" e "Seg a Sáb", sem nota de avaliação.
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
