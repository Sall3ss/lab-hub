-- 0030_cortex_animacao_abertura.sql - Cortex: animação da logo, da transição e do título.
-- Pedido do dono (05/12/2026): animar a entrada da logo e do título depois do gancho (longos) e na
-- assinatura dos Shorts. Três estilos feitos UMA vez com o HyperFrames (Recorte, Grafite, Neon), em
-- WebM transparente, guardados em public/projetos/cortex/animacoes/ (o PC baixa uma vez e só
-- sobrepõe com o FFmpeg). O dono escolheu a GRAFITE e pediu para guardar as outras para combinar
-- depois: por isso as três peças são escolhidas separadamente. 'nenhuma' = como era (logo parada).
-- Autoria: Claude (Opus 5.5), Lab Hub, 05/12/2026.
ALTER TABLE cortex_youtube ADD COLUMN anim_logo TEXT NOT NULL DEFAULT 'grafite';     -- entrada da logo: grafite, recorte, neon, nenhuma
ALTER TABLE cortex_youtube ADD COLUMN anim_trans TEXT NOT NULL DEFAULT 'grafite';    -- transição do gancho para o cartão (longos)
ALTER TABLE cortex_youtube ADD COLUMN anim_titulo TEXT NOT NULL DEFAULT 'grafite';   -- entrada do título (cor da faixa e efeito)
