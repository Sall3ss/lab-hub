-- 0037_cortex_elenco.sql - Cortex: Elenco (cada pessoa que aparece nas lives) e amostras de voz.
-- Pedido do dono (11/12/2026): reconhecer cada streamer/amigo que aparece, para os títulos e cortes
-- dizerem certo quem é quem. A ficha da pessoa vale para todas as lives dos criadores marcados:
--   - nome certo + apelidos (a IA reconhece quando a chamam assim);
--   - erros da transcrição ("tai na" -> Tainá) viram correções automáticas;
--   - quem é e personagem no RP (contexto para a IA nos títulos);
--   - até 2 amostras de voz (R2, WAV curto recortado na gaveta "Quem fala"): o Gemini ouve as
--     amostras junto com o áudio do curto e reconhece a pessoa pela voz.
-- cortex_cortes.voz_chave: o áudio leve do curto (mp3 que o PC já manda para separar as vozes),
-- guardado no R2 para o dono ouvir cada voz e tirar a amostra. Sai junto com as fotos do corte.
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.

CREATE TABLE IF NOT EXISTS cortex_elenco (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  nome TEXT NOT NULL,              -- como deve sair nos títulos e legendas (ex.: "Tainá")
  apelidos TEXT,                   -- JSON: como chamam a pessoa na live (ex.: ["tai", "tatá"])
  erros TEXT,                      -- JSON: como a transcrição escreve errado (ex.: ["tai na", "taina"])
  quem_e TEXT,                     -- quem é (ex.: "namorada do Coringa, streamer")
  personagem TEXT,                 -- personagem no RP, se tiver
  criadores TEXT,                  -- JSON: ids de cortex_criadores com quem aparece ([] = todos)
  amostras TEXT,                   -- JSON: [{chave, s, corte_id, em}] (até 2, a mais nova primeiro)
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cortex_elenco_usuario ON cortex_elenco(usuario_id);

ALTER TABLE cortex_cortes ADD COLUMN voz_chave TEXT;   -- áudio do curto no R2 (NULL = não guardado)
