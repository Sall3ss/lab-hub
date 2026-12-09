-- 0031_acesso_projetos.sql - Lab Hub: cada pessoa só alcança os projetos liberados para ela.
-- Pedido do dono (09/12/2026): um amigo vai usar o Cortex com o próprio usuário e NÃO pode ver o
-- hub nem os outros projetos (a Jean conhece as fichas e as memórias do dono). O administrador
-- (o dono) continua vendo tudo; para os demais, `projetos` é a lista liberada (JSON, ex.:
-- ["cortex"]). Vazio = nenhum projeto. A trava vale no servidor (functions/api/[[path]].js).
-- Autoria: Claude (Opus 5.5), Lab Hub, 09/12/2026.
ALTER TABLE usuarios ADD COLUMN projetos TEXT;
