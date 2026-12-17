-- 0047_jean_conversa_rapida.sql - conversa "rapida" (pedido do dono, 17/12/2026): "coisas
-- simples assim nao precisa salvar a conversa na lateral, eu so pedi um lembrete".
-- Conversa que nasceu so para criar/ver/cancelar lembrete fica fora da lista lateral e e
-- apagada depois de 24 h (o lembrete continua: mora em jean_lembretes). Se o dono seguir
-- falando de outra coisa nela, vira conversa normal (rapida = 0).
-- Autoria: Claude (Opus 5.5), Lab Hub, 17/12/2026.
ALTER TABLE jean_conversas ADD COLUMN rapida INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_jean_conversas_rapida ON jean_conversas(rapida, atualizada_em);
