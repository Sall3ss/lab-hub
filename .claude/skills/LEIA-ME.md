# Skills de interface do Lab Hub

Escolhidas pelo dono em 21/12/2026, de 5 coleções públicas avaliadas (≈350 skills). Valem para
todos os projetos do hub, nos existentes e nos que nascerem. Cada `SKILL.md` traz o texto
original sem mudança, com um bloco **"Adaptação Lab Hub"** no topo que diz como usar aqui
(as regras dos CLAUDE.md e a ficha do projeto ganham de qualquer regra da skill).

Cópias fixas, de propósito: não se atualizam sozinhas quando o autor muda o repositório.
Para trazer versão nova, comparar com a origem e refazer o bloco de adaptação.

## O que está aqui

### A - Base (o Claude usa sozinho quando o trabalho é de tela)

| Skill | Autor | Para quê |
| --- | --- | --- |
| better-accessibility | Jakub Krehel | Teclado, foco, rótulos, leitor de tela, contraste (WCAG 2.2) |
| better-layout | Jakub Krehel | Agrupamento, alinhamento, telas que se adaptam a qualquer largura |
| better-typography | Jakub Krehel | Escala de texto, quebra de linha, corte de texto longo |
| better-colors | Jakub Krehel | Paleta, tokens de cor, medição de contraste |
| better-ui | Jakub Krehel | Cantos, sombras, alinhamento de ícones |
| better-writing | Jakub Krehel | Textos de botão, erro, vazio e confirmação (adaptada ao pt-BR) |
| better-motion | Jakub Krehel | O que animar e com que tempo e curva |
| mobile-native | Emil Kowalski | Site que parece app no celular (toque, altura, notch, zoom no campo) |
| fix-layout-shift | Emil Kowalski | Conteúdo que pula quando fonte, imagem ou dado chegam |
| animation-performance | Emil Kowalski | Animação travando, página pesada com o tempo |
| no-ai-design-slop | Meng To | Filtro contra o visual genérico de IA |

### B - Sob demanda (só quando o dono pede pelo nome, ex.: `/viewport-audit`)

| Skill | Autor | Para quê |
| --- | --- | --- |
| better-interface | Jakub Krehel | Revisão de uma tela em todas as áreas da base, lista por gravidade |
| interface-review | Jakub Krehel | Mesma revisão, só no que mudou |
| viewport-audit | Jakub Krehel | Varre de 320px a 1920px, corrige o que quebra, prints antes/depois |
| break | Jakub Krehel | Testa um componente com dados extremos |
| state-machine | Jakub Krehel | Mostra todos os estados de um componente numa página de teste |
| variant | Jakub Krehel | Várias versões de um componente para escolher |
| audit-ai-design-slop | Meng To | Auditoria formal de visual genérico (só aponta) |
| review-animations | Emil Kowalski | Revisão rigorosa das animações |
| find-animation-opportunities | Emil Kowalski | Onde caberia animação (só propõe) |
| learn-taste | Emil Kowalski | Transforma correções do dono em regras gravadas na ficha |

### C - Projeto Nova Era Barbershop

| Skill | Autor | Para quê |
| --- | --- | --- |
| editorial-service-booking | Meng To | Sites de salão e barbearia: vitrine de serviços e agendamento |
| landing-page-design | Elaya | Estrutura e texto de landing page (só para site público de cliente) |

## Origem e licença

| Coleção | Repositório | Commit copiado |
| --- | --- | --- |
| Jakub Krehel | github.com/jakubkrehel/skills | `2c72762dbc0c` (19/12/2026) |
| Emil Kowalski | github.com/emilkowalski/skills | `82d613b20ae1` (17/12/2026) |
| Elaya | github.com/elayadesign/ai-design-skills | `456d9e0d3e2d` (02/11/2026) |
| Meng To | github.com/MengTo/Skills | `e822e1e038c9` (21/12/2026) |

Todas MIT; os textos das licenças estão em `LICENCAS/`. Fora do original: a pasta `agents/`
das skills do Jakub (configuração do Codex, não serve ao Claude), o bloco de adaptação e, no
`viewport-audit/sweep.mjs`, o jeito de achar o Playwright (abaixo).

## Playwright (prints e medições)

Playwright próprio do Lab Hub, **fora do repositório**: `/opt/ventures/_treino-lab-hub/ferramentas/`
(`playwright-core` 1.62.1, instalado em 21/12/2026 a pedido do dono). Usa o Chromium que já
estava no cache da máquina (`~/.cache/ms-playwright`, versão 1234); nada foi baixado nem mudado
lá, e nenhum projeto da empresa foi tocado. O `sweep.mjs` acha esse Playwright sozinho:

```
node .claude/skills/viewport-audit/sweep.mjs http://localhost:8794 / /projetos/<slug>/
```

Em script próprio de print: `require('/opt/ventures/_treino-lab-hub/ferramentas/node_modules/playwright-core')`.
Se a máquina for refeita: `cd ferramentas && PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install`
(o navegador vem com `npx playwright-core install chromium`, só se não existir).

Conferido em 21/12/2026: o `sweep.mjs` rodou na home do hub e no site da Nova Era. A Nova Era
passou em todas as larguras; no hub o único aviso é a gaveta da Jean (`jp-gaveta`), parada
fora da tela de propósito, sem rolagem lateral (alarme falso que a própria skill prevê).
