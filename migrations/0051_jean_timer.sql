-- 21/12/2026 (Jean, ideia B do dono): timer falado ("Jean, timer de 15 minutos").
-- O timer e um lembrete com tipo 'timer': mesma fila, mesmo aviso na tela e no Telegram,
-- mas com alarme (bipes ate o OK) e precisao de segundos. Autoria: Claude (Opus 5.5).
ALTER TABLE jean_lembretes ADD COLUMN tipo TEXT NOT NULL DEFAULT 'lembrete';
