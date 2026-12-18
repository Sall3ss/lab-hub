-- Jean: despertador (19/12/2026). Lab Hub, Claude (Opus 5.5).
-- O despertador (Worker com cron, a cada minuto) manda ao Telegram o lembrete que venceu com
-- a pagina fechada. `telegram_em` marca que ja foi, para nao mandar de novo no minuto seguinte.
-- O lembrete continua 'ativo' ate uma tela avisar (ao abrir: "Era para as HH:MM").
ALTER TABLE jean_lembretes ADD COLUMN telegram_em TEXT;
CREATE INDEX IF NOT EXISTS idx_jean_lembretes_vencidos ON jean_lembretes(estado, quando);
CREATE INDEX IF NOT EXISTS idx_jean_rotinas_fila ON jean_rotinas(ativa, proxima_em);
