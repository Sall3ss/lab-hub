-- Cyberidle recomeça como jogo novo (visão lateral, time cyberpunk). Pedido do dono em 22/12/2026:
-- "mantenha as contas mas pode zerar personagens e criar tudo novo" (todas eram contas de teste).
-- Apaga só os dados do jogo antigo; ficam cyberidle_contas e cyberidle_sessoes (login continua valendo).
-- Autoria: Claude (Opus 5.5), Lab Hub, 22/12/2026. Roda uma vez (migration), não apaga nada depois.
DELETE FROM cyberidle_entregas;
DELETE FROM cyberidle_mercado;
DELETE FROM cyberidle_ranking;
DELETE FROM cyberidle_saves;
