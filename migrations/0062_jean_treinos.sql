-- 0062 - Treinos da Jean (pedido do dono em 29/12/2026): página /treinos com academia e
-- calistenia separadas, plano da semana, registro do treino feito e peso.
-- Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

-- Perfil de treino (um por usuário): o que o gerador do plano usa.
CREATE TABLE IF NOT EXISTS jean_treino_perfil (
  usuario_id     INTEGER PRIMARY KEY,
  nivel          TEXT NOT NULL DEFAULT 'iniciante' CHECK (nivel IN ('iniciante', 'intermediario', 'avancado')),
  dias           TEXT NOT NULL DEFAULT '{}',   -- JSON {"seg":"academia","ter":"casa",...}; dia ausente = descanso
  minutos        INTEGER NOT NULL DEFAULT 60,  -- tempo por treino
  equipamento    TEXT NOT NULL DEFAULT '[]',   -- JSON: barra, elastico, halteres, banco, colchonete
  limitacoes     TEXT,                         -- texto livre (joelho, ombro, lombar, punho viram filtros)
  atualizado_em  TEXT NOT NULL
);

-- Plano da semana. Só um ativo por usuário; os antigos ficam para histórico.
CREATE TABLE IF NOT EXISTS jean_treino_plano (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL,
  ativo       INTEGER NOT NULL DEFAULT 1,
  divisao     TEXT NOT NULL,                  -- ex.: "Corpo inteiro A/B/C + calistenia"
  dias        TEXT NOT NULL,                  -- JSON por dia da semana (ver treinos.js)
  criado_em   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_treino_plano ON jean_treino_plano (usuario_id, ativo);

-- Treino feito (academia, casa ou outra atividade).
CREATE TABLE IF NOT EXISTS jean_treino_sessoes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL,
  dia         TEXT NOT NULL,                  -- AAAA-MM-DD (Brasília)
  local       TEXT NOT NULL CHECK (local IN ('academia', 'casa', 'outra')),
  titulo      TEXT NOT NULL,
  exercicios  TEXT NOT NULL DEFAULT '[]',     -- JSON [{id, nome, series:[{reps, kg}]}]
  minutos     INTEGER,
  esforco     INTEGER,                        -- 1 a 10 (como foi)
  nota        TEXT,
  criada_em   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_treino_sessoes ON jean_treino_sessoes (usuario_id, dia);

-- Peso (e cintura, opcional), um por dia.
CREATE TABLE IF NOT EXISTS jean_treino_peso (
  usuario_id  INTEGER NOT NULL,
  dia         TEXT NOT NULL,
  kg          REAL NOT NULL,
  cintura_cm  REAL,
  PRIMARY KEY (usuario_id, dia)
);
