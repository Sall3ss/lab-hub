# Lab Hub - o que é e como funciona

Laboratório pessoal de projetos em fase **beta**. Cada projeto nasce aqui, é testado e,
quando a ideia estiver definida, **migra** para um repositório e endereço próprios.

## Regra principal: projeto não se mistura

Cada projeto tem título, ideia e objetivo próprios, e vive em pastas só dele:

| O quê | Onde |
| --- | --- |
| Tela | `public/projetos/<slug>/` (index.html, estilo.css, app.js) |
| Servidor | `projetos/<slug>/api.js`, respondendo em `/api/p/<slug>/...` |
| Ficha (título, ideia, objetivo, estado, decisões) | `projetos/<slug>/PROJETO.md` |
| Tabelas no banco | prefixo `<slug_com_underscore>_`, migrations `NNNN_<prefixo>_*.sql` |

- O **hub** (`public/index.html`, `hub.css`, `hub.js`) só lista e leva até o projeto.
- A tela do projeto **não carrega nada do hub** (nem o CSS). Só usa o que é da base:
  `/navegador.js`, `/campos.js`, `/jean-painel.js` (a Jean por cima da tela, opcional) e,
  no servidor, `lib/`.
- Um projeto **nunca** lê tabela ou arquivo de outro.
- Projeto pode ter **endereço próprio** ainda em beta (campo `endereco` no `projetos.json`;
  o cartão abre lá). Ex.: Cyberidle, publicado de `projetos/cyberidle/site/` no projeto
  Pages `cyberidle-game` pelo mesmo deploy, para que um problema dele não derrube o hub.

## Criar um projeto

```
node scripts/novo-projeto.mjs <slug> --titulo "..." --ideia "..." --objetivo "..."
```

Copia `scripts/modelo-projeto/` para as pastas do projeto, registra na vitrine
(`public/projetos/projetos.json`) e na API (`projetos/registro.js`, gerado). Não crie à mão:
o script é o que garante o isolamento.

## Qualidade de tela: skills de interface (21/12/2026)

`.claude/skills/` traz as skills de interface escolhidas pelo dono (lista, origem e uso em
`.claude/skills/LEIA-ME.md`). Toda tela, nova ou mexida, passa pelas da **base**
(acessibilidade, layout, tipografia, cores, acabamento, textos, movimento, celular, conteúdo
que pula, desempenho, visual genérico) antes de ser dada como pronta. As de revisão pesada
rodam só quando o dono pede pelo nome. As regras deste repositório ganham das skills.

## Fases

`beta` → `pronto` (pronto para migrar) → `migrado` (o card passa a apontar para o
`endereco` próprio). A fase é o campo `fase` em `public/projetos/projetos.json`.

## Migrar um projeto para página própria

1. Novo repositório a partir da `base-cliente` (na conta pessoal).
2. Copiar `public/projetos/<slug>/*` para `public/` do novo repo e `projetos/<slug>/api.js`
   para as rotas dele (a API passa de `/api/p/<slug>/` para `/api/`).
3. Levar as migrations `*_<prefixo>_*.sql` e exportar os dados dessas tabelas.
4. No hub: `fase: "migrado"` e `endereco: "https://..."` no json. As pastas antigas só saem
   depois de conferido o novo no ar (regra de remoção do CLAUDE.md).

## Pendente de infraestrutura (do dono, nas contas pessoais)

- Repositório privado no GitHub pessoal, conta Cloudflare pessoal, D1 e Pages.
- Nome do projeto Pages (sugestão: `lab-hub`) antes de criar: a Cloudflare não renomeia.
- `CLIENTE-SLUG` já trocado por `lab-hub` em `wrangler.toml` e no deploy (15/10): o wrangler
  recusa rodar até no PC com o nome provisório. Se o Pages for criado com outro nome, troque
  nos dois.
- Login: feito em 13/11/2026 (nasceu com a Jean). Tela `/entrar/?volta=<caminho>`, rotas
  `/api/sessao` em `app/rotas/sessao.js`. O administrador nasce com senha provisória
  (`scripts/admin-inicial.mjs`, migration `0004_acesso_inicial.sql`) e define nome, e-mail
  e senha no primeiro login. A vitrine continua aberta; só o que é de projeto exige login.

## Exceção: a Jean

A Jean (`projetos/jean/`) é a assistente do hub e a **única** exceção à regra acima: ela lê
a ficha e o cartão de cada projeto para saber onde cada um está. Nunca lê tabela de outro
projeto. Desde 19/12 ela também **comanda** projetos (decisão do dono), mas só por uma lista
fechada em `projetos/jean/comandos.js` que chama as ROTAS do próprio projeto (as mesmas da
tela, com as validações e a auditoria dele), nunca as tabelas; o que muda algo passa pelo
cartão de confirmação. Detalhes na ficha dela.

Projeto que o dono quer longe da Jean leva `"jean": false` no `projetos.json` (20/12; ex.: o
site da Nova Era, feito para clientes): ela não lê a ficha nem comanda, e a tela não carrega o
botão "J". Projeto novo assim: `node scripts/novo-projeto.mjs <slug> --sem-jean ...`.
