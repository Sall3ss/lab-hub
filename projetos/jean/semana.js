// projetos/jean/semana.js - resumo da semana (21/12/2026, ideia E do dono).
// Dono: "quero que ela passe esse resumo SOMENTE quando pedir um resumo". Por isso não há
// rotina nem aviso automático: é só a ferramenta resumo_da_semana, chamada quando ele pede
// ("como foi a semana?", "me dá um resumo da semana"). Pelo Telegram, a resposta já vai lá.
// Junta: Cortex (pela rota dele), missões, tarefas e notas, lembretes/timers, listas e a
// agenda dos próximos 7 dias. Autoria: Claude (Opus 5.5), Lab Hub.

import { db } from '../../lib/db.js';
import { cortexDaSemana } from './comandos.js';
import { agendaParaJean } from './agenda.js';
import { projetoPorSlug } from './contexto.js';

const nomeDo = (slug) => { const p = projetoPorSlug(slug); return p ? p.titulo : slug; };
const dia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

export async function resumoDaSemana(env, u, dias = 7) {
  dias = Math.min(Math.max(Number(dias) || 7, 1), 31);
  const desde = new Date(Date.now() - dias * 864e5).toISOString();
  const B = db(env);
  const [missoes, feitas, criadas, abertas, notas, lembretes, listas] = await Promise.all([
    B.all(`SELECT titulo, estado, concluida_em, atualizada_em FROM jean_missoes WHERE usuario_id = ? AND (atualizada_em >= ? OR estado IN ('andamento', 'esperando', 'planejando')) ORDER BY atualizada_em DESC LIMIT 15`, u.id, desde),
    B.all(`SELECT titulo, projeto_slug, concluida_em FROM jean_tarefas WHERE usuario_id = ? AND estado = 'feita' AND concluida_em >= ? ORDER BY concluida_em DESC LIMIT 20`, u.id, desde),
    B.first(`SELECT COUNT(*) AS n FROM jean_tarefas WHERE usuario_id = ? AND criada_em >= ?`, u.id, desde),
    B.all(`SELECT titulo, projeto_slug, criada_em FROM jean_tarefas WHERE usuario_id = ? AND estado = 'aberta' ORDER BY criada_em LIMIT 15`, u.id),
    B.all(`SELECT projeto_slug, texto FROM jean_notas WHERE usuario_id = ? AND criada_em >= ? ORDER BY criada_em DESC LIMIT 10`, u.id, desde),
    B.first(`SELECT SUM(CASE WHEN estado = 'avisado' THEN 1 ELSE 0 END) AS avisados, SUM(CASE WHEN estado = 'ativo' THEN 1 ELSE 0 END) AS ativos FROM jean_lembretes WHERE usuario_id = ? AND (quando >= ? OR estado = 'ativo')`, u.id, desde),
    B.all(`SELECT lista, SUM(CASE WHEN feito = 0 THEN 1 ELSE 0 END) AS pendentes FROM jean_listas_itens WHERE usuario_id = ? GROUP BY lista`, u.id),
  ]);
  const cortex = await cortexDaSemana(env, u, dias).catch((e) => ({ erro: (e && e.message) || 'Cortex indisponível' }));
  const agenda = await agendaParaJean(env, u, 7).catch(() => null);
  return {
    periodo: `últimos ${dias} dias`,
    cortex,
    missoes: missoes.map((m) => ({ titulo: m.titulo, estado: m.estado, ...(m.concluida_em ? { concluida: dia(m.concluida_em) } : {}) })),
    tarefas_concluidas: feitas.map((t) => ({ titulo: t.titulo, projeto: nomeDo(t.projeto_slug), quando: dia(t.concluida_em) })),
    tarefas_criadas_no_periodo: criadas ? criadas.n : 0,
    tarefas_abertas: abertas.map((t) => ({ titulo: t.titulo, projeto: nomeDo(t.projeto_slug), desde: dia(t.criada_em) })),
    notas_do_periodo: notas.map((n) => ({ projeto: nomeDo(n.projeto_slug), texto: String(n.texto).slice(0, 200) })),
    lembretes: { avisados_no_periodo: (lembretes && lembretes.avisados) || 0, ativos_agora: (lembretes && lembretes.ativos) || 0 },
    listas: listas.filter((l) => l.pendentes > 0).map((l) => ({ lista: l.lista, pendentes: l.pendentes })),
    proximos_7_dias_na_agenda: agenda,
    como_contar: 'Conte como uma pessoa contaria, em poucas frases: o que andou (Cortex, missões, tarefas), o que ficou parado e o que vem pela frente na agenda. Destaque no máximo 1 ou 2 pendências que valem atacar. Nada de lista longa se for falado.',
  };
}
