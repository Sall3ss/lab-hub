-- 0064_playhub_base.sql - Playhub, etapa 1 da ponte (29/12/2026).
-- O PC de casa (agente playhub-agente.mjs) manda a LISTA de jogos do Playnite e busca os
-- pedidos da nuvem. Nenhuma senha, token ou passe de plataforma chega aqui: só nome, capa,
-- plataforma, instalado, tempo jogado e o id do Playnite.
-- Autoria: Claude (Opus 5.5), Lab Hub.

-- PCs conectados. A chave nasce na tela, aparece UMA vez e o banco guarda só o hash.
CREATE TABLE IF NOT EXISTS playhub_pcs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL,
  nome        TEXT    NOT NULL,
  chave_hash  TEXT    NOT NULL UNIQUE,
  criado_em   TEXT    NOT NULL,
  visto_em    TEXT,
  versao      TEXT,
  playnite    TEXT,               -- JSON: { achado, extensao, lista_em, jogos } contado pelo PC
  jogando     TEXT,               -- id do Playnite do jogo aberto agora (ou NULL)
  revogado_em TEXT
);
CREATE INDEX IF NOT EXISTS playhub_pcs_usuario ON playhub_pcs (usuario_id, revogado_em);

-- A biblioteca, um jogo por linha. Chega inteira do PC num só comando (json_each), e só
-- linha que mudou é regravada.
CREATE TABLE IF NOT EXISTS playhub_jogos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id   INTEGER NOT NULL,
  pc_id        INTEGER NOT NULL REFERENCES playhub_pcs (id),
  playnite_id  TEXT    NOT NULL,  -- GUID do jogo no Playnite (o PC só abre o que está na lista dele)
  nome         TEXT    NOT NULL,
  plataforma   TEXT,
  instalado    INTEGER NOT NULL DEFAULT 0,
  favorito     INTEGER NOT NULL DEFAULT 0,
  tempo_s      INTEGER NOT NULL DEFAULT 0,
  ultima_vez   TEXT,
  capa_marca   TEXT,              -- marca da capa no PC (tamanho+data); mudou = o PC reenvia
  capa_chave   TEXT,              -- objeto no R2 (ARQUIVOS)
  atualizado_em TEXT NOT NULL,
  UNIQUE (pc_id, playnite_id)
);
CREATE INDEX IF NOT EXISTS playhub_jogos_usuario ON playhub_jogos (usuario_id, nome);

-- Pedidos ao PC (lista fechada). Pedido velho (mais de 2 min) não roda: ninguém quer o
-- jogo abrindo horas depois, quando o PC for ligado.
CREATE TABLE IF NOT EXISTS playhub_pedidos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  pc_id      INTEGER NOT NULL REFERENCES playhub_pcs (id),
  tipo       TEXT    NOT NULL CHECK (tipo IN ('abrir_jogo', 'tela_cheia', 'atualizar_lista')),
  jogo_id    INTEGER REFERENCES playhub_jogos (id),
  origem     TEXT    NOT NULL DEFAULT 'tela' CHECK (origem IN ('tela', 'jean')),
  estado     TEXT    NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'pego', 'feito', 'falhou', 'vencido')),
  erro       TEXT,
  criado_em  TEXT    NOT NULL,
  pego_em    TEXT,
  feito_em   TEXT
);
CREATE INDEX IF NOT EXISTS playhub_pedidos_fila ON playhub_pedidos (pc_id, estado, id);
