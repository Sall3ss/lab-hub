-- 0028_cortex_abertura_longos.sql - Cortex: abertura automática dos longos + envio deles ao YouTube.
-- Pedido do dono (04/12/2026): o longo ganha uma abertura sem passar pelo Movavi: ~8 s do gancho
-- (o melhor momento do próprio corte, com a frase do gancho embaixo) e ~3 s de cartão (título sobre
-- o vídeo desfocado, a logo DA ABERTURA, que é outra, não a dos Shorts, e uma linha de contexto).
-- O PC gera só esses segundos e emenda no longo sem recodificar (em 15/11 recodificar um longo de
-- 35 min levou horas). Os longos também passam a subir para o YouTube, com modelo de descrição
-- próprio (sem #Shorts).
-- Autoria: Claude (Opus 5.5), Lab Hub, 04/12/2026.
ALTER TABLE cortex_cortes ADD COLUMN abertura INTEGER NOT NULL DEFAULT 1;   -- só longo: 1 = o PC grava a abertura
ALTER TABLE cortex_cortes ADD COLUMN abertura_contexto TEXT;               -- linha pequena do cartão (NULL = nome do canal)

ALTER TABLE cortex_youtube ADD COLUMN modelo_descricao_longo TEXT;          -- NULL = o padrão (descrição da IA + hashtags, sem #Shorts)
ALTER TABLE cortex_youtube ADD COLUMN abertura_logo_chave TEXT;             -- logo do cartão de abertura (R2), separada da dos Shorts
ALTER TABLE cortex_youtube ADD COLUMN abertura_logo_largura INTEGER;
ALTER TABLE cortex_youtube ADD COLUMN abertura_logo_altura INTEGER;
ALTER TABLE cortex_youtube ADD COLUMN abertura_logo_em TEXT;                -- muda a cada troca: o PC baixa de novo
