-- Jean no Telegram: cada mensagem (update) tratada uma vez so. Lab Hub, Claude (Opus 5.5), 18/12/2026.
-- Antes guardava so o numero da ULTIMA tratada; com entregas em paralelo, uma mensagem nova
-- tratada primeiro fazia as anteriores parecerem repetidas e elas eram ignoradas (dono, 18/12:
-- mandou 3, so a ultima teve resposta). Agora cada update tem a sua linha (apagada em 3 dias).
CREATE TABLE IF NOT EXISTS jean_telegram_recebidas (
  update_id INTEGER PRIMARY KEY,
  recebida_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jean_telegram_recebidas_quando ON jean_telegram_recebidas (recebida_em);
