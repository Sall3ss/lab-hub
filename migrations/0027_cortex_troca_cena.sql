-- 0027_cortex_troca_cena.sql - Cortex: aviso de troca de cena dentro do curto (item 7, etapa 1).
-- Pedido do dono (29/11/2026): o layout do vertical sai da foto do MEIO do curto; se a live troca
-- de tela no começo ou no fim (jogo com webcam -> full cam), parte do Short sai com o recorte errado.
-- Etapa 1: o PC tira mais 2 fotos (perto do começo e do fim), o Gemini diz a cena de cada uma e o
-- painel avisa no cartão, sugerindo o "Horizontal inteiro". Nada troca sozinho. As 2 fotos extras
-- não são guardadas (só a cena delas).
-- Autoria: Claude (Opus 5.5), Lab Hub, 29/11/2026.
ALTER TABLE cortex_cortes ADD COLUMN cenas TEXT;          -- JSON [{s, cena, conf}] começo, meio, fim
ALTER TABLE cortex_cortes ADD COLUMN troca_cena INTEGER;  -- NULL = não conferido; 0 = mesma cena; 1 = a cena muda dentro do corte
