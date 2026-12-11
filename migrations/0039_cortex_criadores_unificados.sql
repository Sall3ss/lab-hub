-- 0039_cortex_criadores_unificados.sql - Cortex: Elenco e Criadores viram uma coisa só.
-- Pedido do dono (11/12/2026): "as pessoas que estão em elenco também são criadores... todos são
-- streamers e todos terão momentos que os cortes serão deles"; o painel não pode parecer feito só
-- para o Coringa. Cada criador tem UMA ficha: identidade (nome, apelidos, erros da transcrição, quem
-- é, personagem, foto, amostras de voz) e, quando os cortes forem das lives dele, o perfil de busca
-- (canal, nomes de busca, hashtags, servidor de RP, público), que já existia.
--   foco = o público do CANAL do dono vem por este criador (o nome dele abre os títulos). Hoje é o
--   LOUD Coringa; o dono troca na tela quando o foco do canal mudar.
-- As fichas do Elenco (0037/0038) são copiadas para cá (mesmo nome = junta na ficha existente). A
-- tabela cortex_elenco fica PARADA (ninguém mais lê nem grava); removê-la só com o "pode remover"
-- do dono. As chaves do R2 (fotos/amostras) passam a ser da ficha de criador.
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.

ALTER TABLE cortex_criadores ADD COLUMN apelidos TEXT;      -- JSON: como chamam na live
ALTER TABLE cortex_criadores ADD COLUMN erros TEXT;         -- JSON: como a transcrição erra o nome
ALTER TABLE cortex_criadores ADD COLUMN quem_e TEXT;
ALTER TABLE cortex_criadores ADD COLUMN personagem TEXT;    -- personagem no RP
ALTER TABLE cortex_criadores ADD COLUMN amostras TEXT;      -- JSON [{chave, s, corte_id, em}] (até 2)
ALTER TABLE cortex_criadores ADD COLUMN foto_chave TEXT;    -- JPEG 256 no R2 (só para o dono)
ALTER TABLE cortex_criadores ADD COLUMN foto_em TEXT;
ALTER TABLE cortex_criadores ADD COLUMN foco INTEGER NOT NULL DEFAULT 0;

UPDATE cortex_criadores SET foco = 1 WHERE nome = 'LOUD Coringa';

-- Mesmo nome nas duas: a ficha do Elenco completa a do criador
UPDATE cortex_criadores SET
  apelidos   = (SELECT e.apelidos   FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  erros      = (SELECT e.erros      FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  quem_e     = (SELECT e.quem_e     FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  personagem = (SELECT e.personagem FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  amostras   = (SELECT e.amostras   FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  foto_chave = (SELECT e.foto_chave FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE),
  foto_em    = (SELECT e.foto_em    FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE)
 WHERE EXISTS (SELECT 1 FROM cortex_elenco e WHERE e.usuario_id = cortex_criadores.usuario_id AND e.nome = cortex_criadores.nome COLLATE NOCASE);

-- Os demais viram criadores sem canal ainda (o dono completa quando cortar as lives deles)
INSERT INTO cortex_criadores (usuario_id, nome, canais, nomes_busca, hashtags_base, apelidos, erros, quem_e, personagem, amostras, foto_chave, foto_em, criado_em, atualizado_em)
  SELECT e.usuario_id, e.nome, '[]', '[]', '[]', e.apelidos, e.erros, e.quem_e, e.personagem, e.amostras, e.foto_chave, e.foto_em, e.criado_em, e.atualizado_em
    FROM cortex_elenco e
   WHERE NOT EXISTS (SELECT 1 FROM cortex_criadores c WHERE c.usuario_id = e.usuario_id AND c.nome = e.nome COLLATE NOCASE);
