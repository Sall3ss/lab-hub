-- 0055_cyberidle_placar.sql - ranking do Cyberidle novo (idle lateral, etapa 4).
-- Uma linha por conta, calculada PELA NUVEM a partir do save que a conta envia (o jogador não
-- manda números à parte). Números que não fecham com o tempo de conta ou com o próprio save
-- marcam `suspeito`: a linha some do placar público, o save e o jogo seguem intactos.
-- As tabelas da 0003 (ranking/mercado/entregas do jogo antigo) ficam como estão, vazias.
-- Autoria: Claude (Opus 5.5), 22/12/2026, a pedido do dono.

CREATE TABLE IF NOT EXISTS cyberidle_placar (
  conta_id      INTEGER PRIMARY KEY REFERENCES cyberidle_contas(id) ON DELETE CASCADE,
  classe        TEXT    NOT NULL,             -- classe do primeiro membro do time (só para mostrar)
  fase_max      INTEGER NOT NULL,             -- fase mais longe liberada
  fase_em       INTEGER NOT NULL,             -- quando chegou nessa fase (desempate: quem chegou antes)
  chefes        INTEGER NOT NULL,             -- chefes vencidos, contando repetidos
  colecao       INTEGER NOT NULL,             -- formas hackeadas diferentes
  estagios      INTEGER NOT NULL,             -- soma dos estágios de evolução da coleção
  suspeito      INTEGER NOT NULL DEFAULT 0,   -- 1 = fora do placar público até os números fecharem
  motivo        TEXT,                         -- por que ficou suspeito (mostrado só ao dono da conta)
  atualizado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cyberidle_placar_fase ON cyberidle_placar(suspeito, fase_max DESC, fase_em);
CREATE INDEX IF NOT EXISTS cyberidle_placar_colecao ON cyberidle_placar(suspeito, estagios DESC, colecao DESC, fase_em);
CREATE INDEX IF NOT EXISTS cyberidle_placar_chefes ON cyberidle_placar(suspeito, chefes DESC, fase_em);
