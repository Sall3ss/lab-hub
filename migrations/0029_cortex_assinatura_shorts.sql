-- 0029_cortex_assinatura_shorts.sql - Cortex: assinatura do canal nos primeiros ~2,5 s dos Shorts.
-- Pedido do dono (04/12/2026), opção A de três: por cima do curto já rodando (sem atrasar o gancho),
-- a logo da abertura + o título numa faixa na cor do canal, entrando e saindo rápido. B (mini
-- abertura separada de ~1 s, atrasa o gancho) e C (não fazer) ficaram registradas na ficha.
-- Liga/desliga geral aqui; por Short, a mesma coluna cortex_cortes.abertura dos longos.
-- Autoria: Claude (Opus 5.5), Lab Hub, 04/12/2026.
ALTER TABLE cortex_youtube ADD COLUMN assinatura_shorts INTEGER NOT NULL DEFAULT 1;   -- 1 = os Shorts novos saem com a assinatura
