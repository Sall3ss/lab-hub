-- 21/12/2026 (Jean, ideia D do dono): listas faladas - "Jean, põe café na lista de compras".
-- Um item por linha; a lista é só o nome ("compras", "filmes"). Marcar = feito 1 (some da
-- lista ao limpar os marcados). Autoria: Claude (Opus 5.5).
CREATE TABLE IF NOT EXISTS jean_listas_itens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  lista      TEXT NOT NULL,
  item       TEXT NOT NULL,
  feito      INTEGER NOT NULL DEFAULT 0,
  criado_em  TEXT NOT NULL,
  feito_em   TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_listas_usuario ON jean_listas_itens (usuario_id, lista, feito);
