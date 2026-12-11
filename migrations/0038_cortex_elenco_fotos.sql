-- 0038_cortex_elenco_fotos.sql - Cortex: foto do rosto na ficha do Elenco + primeiras fichas.
-- Pedido do dono (11/12/2026): "um campo com uma foto do rosto de todos para que eu consiga dizer
-- quem é quem" e separar quem já tem ficha das vozes que aparecem sem nome. A foto é SÓ para o
-- dono reconhecer a pessoa na tela (nas vozes sem nome e no "Quem fala"); ela não vai para a IA
-- (reconhecimento de rosto fica de fora: dado biométrico, e o reconhecimento é pela voz).
-- Fichas iniciais dos que o dono citou nos cortes recentes do Coringa (só nome e apelidos que ele
-- deu; "quem é" fica para ele preencher), para quem tem o perfil do LOUD Coringa.
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.

ALTER TABLE cortex_elenco ADD COLUMN foto_chave TEXT;   -- JPEG 256x256 no R2 (NULL = sem foto)
ALTER TABLE cortex_elenco ADD COLUMN foto_em TEXT;      -- quando a foto mudou (a tela usa para não mostrar a velha)

INSERT INTO cortex_elenco (usuario_id, nome, apelidos, erros, criadores, amostras, criado_em, atualizado_em)
  SELECT c.usuario_id, p.nome, p.apelidos, '[]', '[' || c.id || ']', '[]',
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    FROM cortex_criadores c
    JOIN (SELECT 'Gabe Peixe' AS nome, '["Gabe"]' AS apelidos
          UNION ALL SELECT 'Brabox', '[]'
          UNION ALL SELECT 'Allan Stag', '["Allan","Stag"]') p
   WHERE c.nome = 'LOUD Coringa'
     AND NOT EXISTS (SELECT 1 FROM cortex_elenco e WHERE e.usuario_id = c.usuario_id AND e.nome = p.nome COLLATE NOCASE);
