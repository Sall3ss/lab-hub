-- 0061_jean_casa_e_dia_a_dia.sql - Jean como agente pessoal e da casa (pedido do dono, 28/12/2026:
-- ideias 1 a 4, 6 a 10 e 12). Autoria: Claude (Opus 5.5), Lab Hub, 28/12/2026.
--
-- 1. Cenas da casa: um nome ("cinema", "boa noite") e uma lista de passos [{aparelho, acao, valor}].
CREATE TABLE IF NOT EXISTS jean_cenas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  nome TEXT NOT NULL,
  passos TEXT NOT NULL,               -- JSON
  criada_em TEXT NOT NULL,
  usada_em TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_jean_cenas_nome ON jean_cenas(usuario_id, nome);

-- 6 e 9. Datas: prazos ("IPVA vence 15/01", "trocar o filtro a cada 6 meses") e aniversários.
-- tipo: 'prazo' | 'aniversario'. repete_meses: 0 = uma vez; 12 = todo ano; 6 = a cada 6 meses.
-- avisos_feitos: JSON com as chaves dos avisos já mandados para a data atual ("7", "1", "0").
CREATE TABLE IF NOT EXISTS jean_datas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'prazo' CHECK (tipo IN ('prazo', 'aniversario')),
  titulo TEXT NOT NULL,
  data TEXT NOT NULL,                 -- AAAA-MM-DD (próxima ocorrência)
  ano_nascimento INTEGER,             -- só aniversário, opcional
  repete_meses INTEGER NOT NULL DEFAULT 0,
  avisar_dias TEXT NOT NULL DEFAULT '7,1,0',
  estado TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'feita')),
  avisos_feitos TEXT NOT NULL DEFAULT '[]',
  criada_em TEXT NOT NULL,
  feita_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_datas_usuario ON jean_datas(usuario_id, estado, data);

-- 8. Rotina que insiste até o dono confirmar (remédio, água): minutos entre as repetições
-- (0 = não insiste) e o registro de cada vez (confirmou ou não), para o histórico.
ALTER TABLE jean_rotinas ADD COLUMN insistir INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS jean_rotina_vezes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rotina_id INTEGER NOT NULL,
  usuario_id INTEGER NOT NULL,
  dia TEXT NOT NULL,                  -- AAAA-MM-DD (Brasília)
  avisada_em TEXT NOT NULL,           -- último aviso (UTC)
  repeticoes INTEGER NOT NULL DEFAULT 0,
  confirmada_em TEXT,
  UNIQUE (rotina_id, dia)
);
CREATE INDEX IF NOT EXISTS idx_jean_rotina_vezes_abertas ON jean_rotina_vezes(confirmada_em, avisada_em);

-- 12. Hábitos: meta de vezes por semana e um dia marcado por linha.
CREATE TABLE IF NOT EXISTS jean_habitos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  nome TEXT NOT NULL,
  vezes_semana INTEGER NOT NULL DEFAULT 7 CHECK (vezes_semana BETWEEN 1 AND 7),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_jean_habitos_nome ON jean_habitos(usuario_id, nome);
CREATE TABLE IF NOT EXISTS jean_habitos_dias (
  habito_id INTEGER NOT NULL,
  dia TEXT NOT NULL,                  -- AAAA-MM-DD (Brasília)
  marcado_em TEXT NOT NULL,
  PRIMARY KEY (habito_id, dia)
);

-- 3 (presença), 10 (cardápio) e 2 (controles de TV/ar) moram em jean_config (um valor por
-- dono): presenca:<id> = {casa:{lat,lon}, estado, desde, cena_chegar, cena_sair} (só o ponto
-- da casa; por onde o dono andou não fica guardado), cardapio:<id> = {semana_de, dias, ...}.
