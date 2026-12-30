-- 0065_playhub_fundos.sql - arte larga (fundo do Playnite) dos jogos de destaque do Playhub.
-- Visual de streaming (30/12/2026): o topo da página e a janela do jogo usam a arte larga.
-- Só os jogos de destaque (jogados por último e favoritos) mandam o fundo: poupa R2 e banda.
-- O arquivo fica no R2 (binding ARQUIVOS); aqui só a marca (tamanho-data no PC) e a chave.
-- Autoria: Claude (Opus 5.5), Lab Hub, 30/12/2026.
ALTER TABLE playhub_jogos ADD COLUMN fundo_marca TEXT;
ALTER TABLE playhub_jogos ADD COLUMN fundo_chave TEXT;
