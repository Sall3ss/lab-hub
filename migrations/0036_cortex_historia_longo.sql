-- 0036_cortex_historia_longo.sql - Cortex: onde começa, no longo, a história que o título promete.
-- Pedido do dono (11/12/2026): o gancho do longo tem que ser o momento mais épico (confirmado pelos
-- picos de volume e chat) e o título tem que falar dele. Uma conferência da IA aponta o pico, reescreve
-- o título quando não bate e marca onde começa a situação que leva ao pico. O aviso do cartão passa a
-- medir ISSO (a história do título chegando tarde derruba a retenção), não só o tempo do gancho, que a
-- abertura já mostra no começo.
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.
ALTER TABLE cortex_cortes ADD COLUMN historia_s INTEGER;   -- segundos do vídeo original; NULL = não conferido
