-- 0045_cortex_texto_retomar.sql - Cortex: até onde o áudio da busca de texto já foi transcrito.
-- Pedido do dono (16/12/2026): lives ficavam dias sem terminar o texto. Qualquer falha no meio
-- (ex.: a Cloudflare cortando a resposta do Gemini depois de 100 s) fazia o PC recomeçar a live do
-- zero, apagando o texto já feito e gastando a cota de novo. Agora o PC retoma deste ponto.
-- Autoria: Claude (Opus 5.5), Lab Hub, 16/12/2026.
ALTER TABLE cortex_tarefas ADD COLUMN audio_ate_s REAL;
