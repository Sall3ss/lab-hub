-- 0057_jean_financeiro.sql - Financeiro dentro da Jean (pedido do dono em 23/12/2026: trocar a
-- planilha "Financeiro" por uma página com a Jean lançando gastos, contas e faturas).
-- Autoria: Claude (Opus 5.5), Lab Hub, 23/12/2026.
--
-- Dinheiro sempre em CENTAVOS (inteiro), para a soma nunca errar por arredondamento.
-- "Mês" sempre 'AAAA-MM' no horário de Brasília.
-- Item apagado na tela vira ativo = 0: o histórico dos meses passados continua de pé.

-- O que se repete todo mês: entradas (salário dia 10, adiantamento dia 20), contas fixas,
-- faturas dos cartões, saldos nas contas, onde está guardado/investido e o FGTS.
CREATE TABLE IF NOT EXISTS jean_fin_itens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'conta', 'cartao', 'saldo', 'guardado', 'fgts')),
  nome TEXT NOT NULL,
  dia INTEGER CHECK (dia IS NULL OR (dia BETWEEN 1 AND 31)),  -- vencimento (ou dia que entra)
  pago_por INTEGER REFERENCES jean_fin_itens(id),             -- conta/cartão: qual entrada paga
  detalhe TEXT,                                               -- ex.: "CDB 120% CDI"
  ordem INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1,
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_itens_usuario ON jean_fin_itens(usuario_id, ativo, tipo);

-- Valor de cada item em cada mês (conta do mês, fatura, salário, saldo, quanto está guardado).
CREATE TABLE IF NOT EXISTS jean_fin_valores (
  item_id INTEGER NOT NULL REFERENCES jean_fin_itens(id),
  mes TEXT NOT NULL,
  valor INTEGER NOT NULL,
  pago INTEGER NOT NULL DEFAULT 0,
  pago_em TEXT,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (item_id, mes)
);

-- Gasto avulso (foto, "gastei 45 no mercado"). No cartão: entra na PRÉVIA da fatura (não soma
-- de novo, a fatura real é lançada à parte). No Pix/débito: sai da sobra da entrada que paga.
CREATE TABLE IF NOT EXISTS jean_fin_gastos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  data TEXT NOT NULL,                 -- AAAA-MM-DD
  mes TEXT NOT NULL,                  -- mês em que conta (fatura ou ciclo)
  descricao TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Outros',
  valor INTEGER NOT NULL,
  cartao_id INTEGER REFERENCES jean_fin_itens(id),
  pago_por INTEGER REFERENCES jean_fin_itens(id),
  origem TEXT NOT NULL DEFAULT 'tela', -- 'tela' | 'jean'
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_gastos_mes ON jean_fin_gastos(usuario_id, mes);

-- Compra parcelada ("gastos extras ao mês"): lançada uma vez, aparece nos meses seguintes.
CREATE TABLE IF NOT EXISTS jean_fin_parcelados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  descricao TEXT NOT NULL,
  valor_parcela INTEGER NOT NULL,
  parcelas INTEGER NOT NULL CHECK (parcelas BETWEEN 1 AND 120),
  primeiro_mes TEXT NOT NULL,
  cartao_id INTEGER REFERENCES jean_fin_itens(id),
  pago_por INTEGER REFERENCES jean_fin_itens(id),
  ativo INTEGER NOT NULL DEFAULT 1,
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_parcelados_usuario ON jean_fin_parcelados(usuario_id, ativo);

-- Combinados e dívidas (ex.: parcela que falta pagar a alguém): quanto falta.
CREATE TABLE IF NOT EXISTS jean_fin_combinados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  pessoa TEXT NOT NULL,
  descricao TEXT,
  falta INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  quitado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_combinados_usuario ON jean_fin_combinados(usuario_id);

-- Chaves Pix, só para consulta na página (pedido do dono). NUNCA vão para o Gemini, para a
-- auditoria nem para a planilha baixada.
CREATE TABLE IF NOT EXISTS jean_fin_pix (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  banco TEXT NOT NULL,
  tipo_chave TEXT NOT NULL CHECK (tipo_chave IN ('cpf', 'cnpj', 'telefone', 'email', 'aleatoria')),
  chave TEXT NOT NULL DEFAULT '',
  ordem INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_fin_pix_usuario ON jean_fin_pix(usuario_id);
