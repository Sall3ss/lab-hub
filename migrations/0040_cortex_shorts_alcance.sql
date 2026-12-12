-- 0040_cortex_shorts_alcance.sql - Cortex: Shorts no formato que alcança (referência: canal de cortes
-- da mesma viagem com mais alcance, mostrado pelo dono em 12/12/2026).
--   texto_tela: frase curta e concreta do momento, em CAIXA ALTA, gravada fixa por cima do vídeo (faixa
--               vermelha) depois da assinatura. A assinatura passa a mostrar esta frase. Vazio = sem faixa.
--   presentes:  JSON com os nomes dos criadores (de Criadores) que aparecem no corte. Viram as hashtags
--               do título do Short e os créditos (canal de cada um) no rodapé do vídeo.
-- O título do Short passa a ser curto, de reação (até 1 emoji) + hashtags dos presentes; o padrão
-- editorial continua nos longos. Gancho, assinatura, legenda e abertura não mudam.
-- Autoria: Claude (Opus 5.5), Lab Hub, 12/12/2026.

ALTER TABLE cortex_cortes ADD COLUMN texto_tela TEXT;
ALTER TABLE cortex_cortes ADD COLUMN presentes TEXT;
