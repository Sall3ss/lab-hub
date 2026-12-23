-- 0058_jean_financeiro_dezembro_fechado.sql - Financeiro da Jean: fecha dezembro/2026.
-- Pedido do dono em 23/12/2026: "Considere que todas as contas desse mês de Dezembro já foram
-- pagas, tudo que será lançado a partir de hoje será para Janeiro."
-- Autoria: Claude (Opus 5.5), Lab Hub, 23/12/2026.
--
-- 1) Mês aberto do Financeiro do administrador = janeiro/2027 (jean_config 'fin_mes_aberto:<id>'):
--    a página abre em janeiro e gasto, conta e fatura lançados vão para janeiro.
-- 2) O que já tiver sido lançado de conta/fatura em dezembro fica como pago.
-- Depois disso, os meses seguintes se fecham pelo botão "Fechar mês" da página.
INSERT INTO jean_config (chave, valor, atualizada_em)
SELECT 'fin_mes_aberto:' || id, '2027-01', '2026-12-23T22:00:00.000Z' FROM usuarios WHERE perfil = 'administrador'
ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em;

UPDATE jean_fin_valores SET pago = 1, pago_em = COALESCE(pago_em, '2026-12-23T22:00:00.000Z')
 WHERE mes = '2026-12' AND pago = 0
   AND item_id IN (SELECT id FROM jean_fin_itens WHERE tipo IN ('conta', 'cartao'));
