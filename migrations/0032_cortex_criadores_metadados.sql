-- 0032_cortex_criadores_metadados.sql - Cortex: perfis de criador, quadro da live e hashtags separadas.
-- Pedido do dono (10/12/2026): títulos, hashtags e tags de busca no padrão real de alcance/SEO do
-- nicho de cada criador (exemplo dado: LOUD Coringa) e "para outro criador, a mesma ideia dentro do
-- público dele". Cada criador ganha um perfil (identidade de busca, hashtags fixas, servidor de RP,
-- público); a live ganha o quadro (RP, react, GTA 6, IRL...) e os participantes extras; o corte
-- passa a guardar as hashtags separadas da descrição.
-- Autoria: Claude (Opus 5.5), Lab Hub, 10/12/2026.

CREATE TABLE IF NOT EXISTS cortex_criadores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  nome TEXT NOT NULL,             -- como o criador é conhecido (ex.: "LOUD Coringa")
  canais TEXT,                    -- JSON: como o canal aparece nas lives importadas (ex.: ["coringa"]); casa com cortex_videos.canal
  nomes_busca TEXT,               -- JSON: camada 1 das tags (identidade): nome, apelidos, nome real, organização, "cortes do ..."
  hashtags_base TEXT,             -- JSON: hashtags fixas do criador (ex.: ["#loudcoringa", "#loud", "#cortes"])
  servidor_rp TEXT,               -- servidor de RP que ele joga (ex.: "Cidade Alta"), para o quadro RP
  publico TEXT,                   -- o que o público dele gosta / gírias / quadros fortes (texto livre)
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cortex_criadores_usuario ON cortex_criadores(usuario_id);

ALTER TABLE cortex_videos ADD COLUMN quadro TEXT;          -- rp, react, gta6, irl, outro (NULL = a IA deduz)
ALTER TABLE cortex_videos ADD COLUMN participantes TEXT;   -- nomes extras que aparecem na live (texto livre)
ALTER TABLE cortex_cortes ADD COLUMN hashtags TEXT;        -- JSON: 3 a 5 hashtags do corte (antes iam no fim da descrição)

-- O LOUD Coringa já cadastrado para quem tem lives dele (o dono), com as camadas que o dono mandou.
INSERT INTO cortex_criadores (usuario_id, nome, canais, nomes_busca, hashtags_base, servidor_rp, publico, criado_em, atualizado_em)
  SELECT DISTINCT v.usuario_id, 'LOUD Coringa', '["coringa","loud_coringa","loudcoringa"]',
         '["loud coringa","coringa","victor augusto","loud","cortes loud coringa","cortes do coringa","live do coringa","clipes coringa"]',
         '["#loudcoringa","#loud","#cortes"]', 'Cidade Alta',
         'Público de lives: gírias como "não tankou", "deu ruim", "ao vivo", "olha o que ele fez". Quadros: GTA RP na Cidade Alta, react, GTA 6, IRL. Tainá aparece com frequência.',
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    FROM cortex_videos v
   WHERE lower(COALESCE(v.canal, '')) LIKE '%coringa%'
     AND NOT EXISTS (SELECT 1 FROM cortex_criadores c WHERE c.usuario_id = v.usuario_id AND c.nome = 'LOUD Coringa');
