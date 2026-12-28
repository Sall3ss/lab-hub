-- 0059_jean_financeiro_assinaturas.sql - Lab Hub, Claude (Opus 5.5), 28/12/2026.
-- Financeiro da Jean, pedidos do dono em 28/12:
--  - assinaturas (streaming, Spotify...) cadastradas por ele, para saber quanto paga nelas e
--    separar o que é assinatura no cartão de crédito;
--  - "guardei 100 no Inter": cada vez que guarda dinheiro, para o desafio semanal de guardar.
-- Dinheiro em centavos. Nenhum valor nasce aqui: tudo é o dono quem lança.

CREATE TABLE IF NOT EXISTS jean_fin_assinaturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  nome TEXT NOT NULL,
  valor INTEGER NOT NULL,                      -- centavos, por cobrança
  periodo TEXT NOT NULL DEFAULT 'mensal' CHECK (periodo IN ('mensal', 'anual')),
  dia INTEGER,                                 -- dia da cobrança (opcional)
  cartao_id INTEGER,                           -- cartão em que cai (jean_fin_itens); null = Pix/débito
  pago_por INTEGER,                            -- entrada que paga, quando não é no cartão
  desde TEXT NOT NULL,                         -- AAAA-MM da primeira cobrança
  ate TEXT,                                    -- AAAA-MM da última (cancelada); null = continua
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_assinaturas ON jean_fin_assinaturas(usuario_id);

CREATE TABLE IF NOT EXISTS jean_fin_depositos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  data TEXT NOT NULL,                          -- AAAA-MM-DD (Brasília)
  item_id INTEGER NOT NULL,                    -- onde guardou (jean_fin_itens, tipo guardado)
  mes TEXT NOT NULL,                           -- mês em que o valor do guardado foi somado
  valor INTEGER NOT NULL,                      -- centavos
  origem TEXT NOT NULL DEFAULT 'tela',         -- tela | jean
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_depositos ON jean_fin_depositos(usuario_id, data);
