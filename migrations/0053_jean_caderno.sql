-- 21/12/2026 (Jean, ideia 5 do dono): caderno de ideias - "Jean, anota: ...". Caixa de
-- entrada sem projeto; ao organizar, a Jean propõe (cartão) em qual projeto cada ideia entra
-- e, confirmada, vira nota ou tarefa do projeto e sai do caderno. Autoria: Claude (Opus 5.5).
CREATE TABLE IF NOT EXISTS jean_caderno (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  texto      TEXT NOT NULL,
  estado     TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'organizada')),
  destino    TEXT,                 -- ex.: "nota em cortex" depois de organizada
  criada_em  TEXT NOT NULL,
  organizada_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_caderno_usuario ON jean_caderno (usuario_id, estado);
