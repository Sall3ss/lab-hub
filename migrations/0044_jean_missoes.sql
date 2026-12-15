-- 0044_jean_missoes.sql - Jean como agente: MISSOES (opcao 1 escolhida pelo dono em 14/12/2026).
-- O dono da um objetivo, a Jean monta um plano em etapas e executa uma etapa por vez. O que
-- grava algo vira cartao (jean_acoes) ligado a missao, e a missao espera o OK do dono.
-- Ja nascem aqui as tabelas do Monitor (uso do dia, configuracao e eventos), para o
-- despertador (opcao 2) nao precisar de outra migration.
-- Toda consulta frequente tem indice (licao de 20/11: o Cortex estourou a cota de leituras do D1).
-- Autoria: Claude (Opus 5.5), Lab Hub, 15/12/2026.

CREATE TABLE IF NOT EXISTS jean_missoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  objetivo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  projeto_slug TEXT,
  estado TEXT NOT NULL DEFAULT 'planejando'
    CHECK (estado IN ('planejando', 'andamento', 'esperando', 'concluida', 'cancelada', 'erro')),
  conversa_id INTEGER,                -- conversa de onde nasceu (se nasceu de uma)
  resultado TEXT,                     -- resumo final, em Markdown
  erro TEXT,                          -- ultimo erro, em portugues
  tentativas INTEGER NOT NULL DEFAULT 0,
  chamadas INTEGER NOT NULL DEFAULT 0, -- pedidos ao Gemini gastos por esta missao
  proxima_em TEXT,                    -- so avanca a partir daqui (espera de cota/erro)
  trabalhando_ate TEXT,               -- trava: alguem esta avancando esta missao ate esta hora
  criada_em TEXT NOT NULL,
  atualizada_em TEXT NOT NULL,
  concluida_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_missoes_fila ON jean_missoes(estado, proxima_em);
CREATE INDEX IF NOT EXISTS idx_jean_missoes_usuario ON jean_missoes(usuario_id, atualizada_em);

CREATE TABLE IF NOT EXISTS jean_missao_etapas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  missao_id INTEGER NOT NULL REFERENCES jean_missoes(id),
  ordem INTEGER NOT NULL,
  descricao TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendente'
    CHECK (estado IN ('pendente', 'esperando', 'feita', 'pulada')),
  resultado TEXT,
  acoes TEXT,                         -- JSON: ids dos cartoes propostos nesta etapa
  feita_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_missao_etapas ON jean_missao_etapas(missao_id, ordem);

-- Proposta feita dentro de uma missao: a missao so segue depois que o dono decide.
ALTER TABLE jean_acoes ADD COLUMN missao_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_jean_acoes_missao ON jean_acoes(missao_id, estado);

-- Contadores do dia (horario de Brasilia), para o Monitor e para o teto diario.
-- chave: 'gemini_missoes', 'despertador', 'telegram', 'erros' ...
CREATE TABLE IF NOT EXISTS jean_uso (
  dia TEXT NOT NULL,
  chave TEXT NOT NULL,
  quantidade INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, chave)
);

-- Ajustes do Monitor: 'trabalhar_sozinha' ('1'|'0'), 'teto_gemini_dia' (numero) ...
CREATE TABLE IF NOT EXISTS jean_config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL,
  atualizada_em TEXT NOT NULL
);

-- O que aconteceu (erros e marcos), mostrado no Monitor. Fica so o recente: o proprio
-- registro apaga o que passa de 14 dias.
CREATE TABLE IF NOT EXISTS jean_eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quando TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('erro', 'info')),
  origem TEXT NOT NULL,               -- 'missao' | 'despertador' | 'telegram' ...
  texto TEXT NOT NULL,
  missao_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_jean_eventos_quando ON jean_eventos(quando);
