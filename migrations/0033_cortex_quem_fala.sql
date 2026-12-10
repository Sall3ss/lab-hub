-- 0033_cortex_quem_fala.sql - Cortex: quem fala em cada curto (separado pelo áudio).
-- Pedido do dono (10/12/2026): nas lives do Coringa com os amigos, muitos títulos diziam "Coringa
-- disse..." quando quem falou foi outra pessoa. A transcrição não diz quem fala; o PC manda o áudio
-- do curto (leve) e o Gemini separa as vozes (o criador e as outras, com nome quando dá para saber).
-- Os textos do curto são refeitos sabendo quem disse o quê; o dono corrige os nomes na gaveta.
-- Autoria: Claude (Opus 5.5), Lab Hub, 10/12/2026.
ALTER TABLE cortex_cortes ADD COLUMN falantes TEXT;     -- JSON {vozes:[{id,nome,criador}], linhas:[{s,voz,t}]}
ALTER TABLE cortex_cortes ADD COLUMN falantes_em TEXT;  -- quando foi separado (NULL = ainda não)
