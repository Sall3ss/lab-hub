-- 0046_jean_lembretes.sql - Lembretes simples da Jean, fora da Agenda Google (pedido do dono,
-- 17/12/2026): "Jean, me lembre de pedir marmita às 11h". Uma vez só, sem repetir.
-- Quem avisa é a página da Jean aberta (fala + cartão). Um aparelho "pega" o lembrete no
-- servidor (avisado_em), para o tablet e o PC não falarem os dois.
-- Autoria: Claude (Opus 5.5), Lab Hub, 17/12/2026.
CREATE TABLE IF NOT EXISTS jean_lembretes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  texto TEXT NOT NULL,
  quando TEXT NOT NULL,               -- ISO em UTC
  estado TEXT NOT NULL DEFAULT 'ativo' CHECK (estado IN ('ativo', 'avisado', 'cancelado')),
  conversa_id INTEGER,                -- conversa onde foi pedido (se foi pela conversa)
  criado_em TEXT NOT NULL,
  avisado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_jean_lembretes_usuario ON jean_lembretes(usuario_id, estado, quando);
