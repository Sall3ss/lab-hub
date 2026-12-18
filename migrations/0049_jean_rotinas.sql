-- Jean: rotinas (o que se repete: "todo dia útil às 9h me dê o resumo do dia").
-- Lab Hub, Claude (Opus 5.5), 18/12/2026. Pedido do dono (opção A da lista do agente).
-- tipo: 'lembrete' (fala o texto, sem Gemini) | 'pedido' (a Jean prepara a resposta na hora).
-- dias: dígitos da semana ISO (1 = segunda ... 7 = domingo), ex.: '12345' = dias úteis.
-- proxima_em (UTC ISO): a próxima vez; a tela que pegar primeiro dispara (as outras não).
CREATE TABLE IF NOT EXISTS jean_rotinas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  titulo TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'lembrete' CHECK (tipo IN ('lembrete', 'pedido')),
  texto TEXT NOT NULL,
  horario TEXT NOT NULL,
  dias TEXT NOT NULL DEFAULT '1234567',
  ativa INTEGER NOT NULL DEFAULT 1,
  proxima_em TEXT,
  ultima_em TEXT,
  ultimo_resultado TEXT,
  conversa_id INTEGER,
  criada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_rotinas_usuario ON jean_rotinas (usuario_id, ativa, proxima_em);
