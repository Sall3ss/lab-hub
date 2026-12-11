-- 0035_cortex_edicao_longos.sql - Cortex: sons da edição, marca d'água e "curta e se inscreva" nos
-- longos, e corte automático do trecho "sem sinal".
-- Pedido do dono (11/12/2026): os longos com mais "cara do canal" e edição dinâmica - efeitos sonoros
-- nas transições (biblioteca de sons: os do Cortex, gerados por código, ou os enviados pelo dono),
-- a logo como marca d'água de tempos em tempos, uma animação pedindo like e inscrição, e tirar o
-- trecho em que a live cai e entra a tela de aviso ("SEM SINAL / Voltamos já!").
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.
ALTER TABLE cortex_youtube ADD COLUMN sons INTEGER NOT NULL DEFAULT 1;               -- 1 = efeitos sonoros na abertura e na assinatura
ALTER TABLE cortex_youtube ADD COLUMN marca_longos INTEGER NOT NULL DEFAULT 1;       -- 1 = marca d'água nos longos
ALTER TABLE cortex_youtube ADD COLUMN marca_cada_min INTEGER NOT NULL DEFAULT 5;     -- a cada quantos minutos (aparece ~10 s)
ALTER TABLE cortex_youtube ADD COLUMN like_longos INTEGER NOT NULL DEFAULT 1;        -- 1 = "curta e se inscreva" aos 25% e 65% do longo
ALTER TABLE cortex_youtube ADD COLUMN cortar_sem_sinal INTEGER NOT NULL DEFAULT 1;   -- 1 = tira dos longos a tela de "sinal caiu"

-- Sons enviados pelo dono, um por lugar (sem linha = o som do Cortex). Arquivo no R2.
CREATE TABLE IF NOT EXISTS cortex_sons (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  lugar TEXT NOT NULL CHECK (lugar IN ('transicao', 'logo', 'assinatura', 'like')),
  chave TEXT NOT NULL,            -- chave no R2
  nome TEXT,                      -- nome do arquivo enviado (só para mostrar)
  tipo TEXT NOT NULL,             -- audio/ogg, audio/mpeg, audio/wav
  atualizado_em TEXT NOT NULL,    -- muda a cada troca: o PC baixa de novo
  PRIMARY KEY (usuario_id, lugar)
);
