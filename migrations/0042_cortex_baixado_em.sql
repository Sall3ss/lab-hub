-- 0042_cortex_baixado_em.sql - Cortex: quando o PC terminou o último download do corte.
-- Pedido do dono (13/12/2026): o aviso de falha (marca d'água etc.) voltava igual depois de "Baixar
-- de novo" e não dava para saber se o PC tentou de novo ou nem tentou. A gaveta passa a mostrar a
-- data/hora do último download junto da qualidade.
-- Autoria: Claude (Opus 5.5), Lab Hub, 13/12/2026.

ALTER TABLE cortex_cortes ADD COLUMN baixado_em TEXT;
