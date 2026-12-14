-- 0043_cortex_uso_ia.sql - Cortex: cada uso da Groq e do Gemini, para o painel "Cotas IA".
-- Pedido do dono (14/12/2026): ver o quanto falta para o limite grátis de cada um e quando volta.
-- Uma linha por pedido que conta na cota (resposta ok) e uma por recusa (429) com o limite que o
-- serviço informou. Linhas com mais de 3 dias são apagadas pelo próprio registro (só servem à conta).
-- Autoria: Claude (Opus 5.5), Lab Hub, 14/12/2026.
CREATE TABLE IF NOT EXISTS cortex_uso_ia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  servico TEXT NOT NULL,            -- 'groq' | 'gemini'
  modelo TEXT,
  finalidade TEXT,                  -- 'texto' | 'legenda' | 'roteiro' | ... (o que gastou)
  audio_s REAL NOT NULL DEFAULT 0,  -- Groq: segundos de áudio cobrados (mínimo 10 s por pedido)
  ok INTEGER NOT NULL DEFAULT 1,    -- 1 = contou na cota; 0 = recusa por limite (429)
  limite_tipo TEXT,                 -- recusa: 'ASD', 'ASH', 'RPD', 'RPM', 'dia', 'minuto'...
  limite REAL,                      -- recusa: o limite que o serviço informou
  usado REAL,                       -- recusa: o uso que o serviço informou
  livre_em TEXT,                    -- recusa: quando volta (ISO)
  criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cortex_uso_ia ON cortex_uso_ia (servico, criado_em);
