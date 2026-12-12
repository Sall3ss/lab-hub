-- 0041_cortex_criadores_link_live.sql - Cortex: "Link live" na ficha do criador.
-- Pedido do dono (12/12/2026): um campo com o perfil das lives de cada criador (ex.:
-- https://kick.com/nome) para aparecer nos créditos dos Shorts, junto com o resto da ficha.
-- Os créditos usam este link (KICK.COM/NOME); sem ele, o canal da ficha + a plataforma da live, como
-- antes. O nome no fim do link também ajuda a casar a live com o criador.
-- Autoria: Claude (Opus 5.5), Lab Hub, 12/12/2026.

ALTER TABLE cortex_criadores ADD COLUMN link_live TEXT;
