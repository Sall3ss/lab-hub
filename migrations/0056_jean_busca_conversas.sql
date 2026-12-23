-- 0056_jean_busca_conversas.sql - Jean: lembrar de conversas antigas (ideia B, pedido do dono
-- em 23/12/2026, "com segurança para não bater o plano grátis à toa").
-- Autoria: Claude (Opus 5.5), Lab Hub, 23/12/2026.
--
-- Índice comum (não é tabela virtual: o export do D1 continua funcionando). Deixa a busca
-- ler só as falas do período pedido, da mais nova para a mais antiga, com teto de linhas
-- (ferramentas.js, buscar_conversas), em vez de varrer todas as mensagens a cada pergunta.
CREATE INDEX IF NOT EXISTS idx_jean_mensagens_criada ON jean_mensagens(criada_em);
