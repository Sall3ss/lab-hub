-- 0066_jean_financeiro_conta_do_gasto.sql - Lab Hub, Claude (Opus 5.6), 01/01/2027.
-- Pedido do dono: gasto no Pix/débito diz de qual conta saiu e desconta do saldo dela; gasto no
-- cartão aumenta a fatura. Os gastos antigos ficam com aplicado = 0 (nada muda neles).
ALTER TABLE jean_fin_gastos ADD COLUMN conta_id INTEGER;                    -- jean_fin_itens, tipo saldo
ALTER TABLE jean_fin_gastos ADD COLUMN aplicado INTEGER NOT NULL DEFAULT 0; -- centavos já descontados do saldo ou somados na fatura (apagar devolve)
