-- 0067_jean_financeiro_conta_do_pagamento.sql - Lab Hub, Claude (Opus 5.6), 01/01/2027.
-- Pedido do dono: marcar conta fixa ou fatura como paga também diz de qual conta saiu e desconta
-- do saldo. O que já estava pago fica com aplicado = 0 (nenhum saldo muda).
ALTER TABLE jean_fin_valores ADD COLUMN conta_id INTEGER;                    -- jean_fin_itens, tipo saldo
ALTER TABLE jean_fin_valores ADD COLUMN aplicado INTEGER NOT NULL DEFAULT 0; -- centavos já descontados do saldo (desmarcar devolve)
