-- 0034_cortex_agenda_youtube.sql - Cortex: publicações espaçadas no YouTube (agendadas).
-- Recomendação do YouTube Studio ao canal (11/12/2026): 7 longos e 3 Shorts saíram em ~24 h e a
-- atenção do público se dividiu; "dê algumas horas ou um dia de intervalo entre longos". O PC
-- continua enviando na hora, mas como PRIVADO com data marcada (status.publishAt): o YouTube publica
-- sozinho, um longo a cada X horas e um Short a cada Y horas, só dentro do horário escolhido
-- (horário de Brasília). Desligado por padrão: quem liga é o dono, na tela ▲ YouTube.
-- Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.
ALTER TABLE cortex_youtube ADD COLUMN agendar INTEGER NOT NULL DEFAULT 0;          -- 1 = os envios saem agendados e espaçados
ALTER TABLE cortex_youtube ADD COLUMN agenda_longos_h INTEGER NOT NULL DEFAULT 12;  -- intervalo entre longos (horas)
ALTER TABLE cortex_youtube ADD COLUMN agenda_shorts_h INTEGER NOT NULL DEFAULT 3;   -- intervalo entre Shorts (horas)
ALTER TABLE cortex_youtube ADD COLUMN agenda_ini INTEGER NOT NULL DEFAULT 11;       -- publica a partir desta hora (Brasília)
ALTER TABLE cortex_youtube ADD COLUMN agenda_fim INTEGER NOT NULL DEFAULT 22;       -- e antes desta hora
ALTER TABLE cortex_cortes ADD COLUMN youtube_publicar_em TEXT;                       -- quando o YouTube publica (NULL = sem agenda)
