-- 0060_jean_financeiro_meta_do_mes.sql - Lab Hub, Claude (Opus 5.5), 28/12/2026.
-- Dono: "o desafio para guardar dinheiro, prefiro que seja feito no mês, guardar dinheiro ou
-- investir". O desafio semanal (fin_desafio:<id>, criado em 28/12) vira a meta de guardar do
-- mês (fin_meta:<id>). Se ele já tinha começado o semanal e não tinha meta, o valor por semana
-- vira por mês (x 52 / 12, arredondado em R$ 50). Meta que já existia não muda.

INSERT INTO jean_config (chave, valor, atualizada_em)
SELECT 'fin_meta:' || substr(chave, 13),
       json_object('valor', MAX(5000, CAST(ROUND(json_extract(valor, '$.valor') * 52.0 / 12 / 5000) AS INTEGER) * 5000), 'desde', '2027-01'),
       '2026-12-28T15:00:00.000Z'
  FROM jean_config
 WHERE chave LIKE 'fin_desafio:%' AND json_valid(valor) AND json_extract(valor, '$.valor') > 0
ON CONFLICT(chave) DO NOTHING;

DELETE FROM jean_config WHERE chave LIKE 'fin_desafio:%';
