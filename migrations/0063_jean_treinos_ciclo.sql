-- 0063 - Treinos em sequência (pedido do dono em 29/12/2026): o plano deixa de ser por dia da
-- semana e anda pelos treinos feitos ("tem segunda que é costas e tem segunda que é perna";
-- faltou um dia, o próximo continua o mesmo). Divisão do dono: peito e tríceps, costas e
-- bíceps, pernas e ombros, com antebraço e abdômen encaixados.
-- jean_treino_perfil.dias passa a guardar a meta da semana: {"academia":4,"casa":2}.
-- jean_treino_plano.dias passa a guardar {"ciclo":1,"ordem":[...],"casa":[...],"treinos":{...}}.
-- Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

ALTER TABLE jean_treino_perfil ADD COLUMN divisao TEXT;   -- 'pt-cb-po' | 'sup-inf' | 'corpo-inteiro'
ALTER TABLE jean_treino_sessoes ADD COLUMN treino TEXT;   -- chave do treino do plano (PT, CB, PO, CASA_A...)
