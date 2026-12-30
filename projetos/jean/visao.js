// projetos/jean/visao.js - dados dos painéis que surgem enquanto a Jean fala (dono, 30/12/2026).
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
//
// GET /api/p/jean/visao/<tipo>: só LEITURA e só dado real (nada de número de enfeite).
//   mes | agenda | clima | cortex | treino | dia | projetos
// O desenho é da tela (visoes.js, cinema.js, mapa.js). Isto NÃO passa pelo Gemini: a tela pede
// depois que ele já usou a ferramenta equivalente. Com o modo visitante ligado, só o clima
// (visitante.js, rotaLiberadaParaVisitante); o resto responde 423.

import { estadoDoMes, mesPadrao, nomeMes } from './financeiro.js';
import { estadoDosTreinos } from './treinos.js';
import { POR_ID } from './treinos-catalogo.js';
import { eventosDaAgenda, agendaConfigurada } from './agenda.js';
import { previsao, dadosDoQuadro } from './quadro.js';
import { dadosDoPainel } from './contexto.js';

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function visaoMes(env, u) {
  const e = await estadoDoMes(env, u, await mesPadrao(env, u));
  const r = e.resumo_mes;
  return {
    titulo: nomeMes(e.mes), vazio: !!e.vazio, entrou: r.entrou, saiu: r.saiu, sobra: r.sobra,
    categorias: r.categorias.slice(0, 5),
    faturas: e.faturas.map((f) => ({ nome: f.nome, dia: f.dia, valor: f.fatura !== null ? f.fatura : f.previa, previa: f.fatura === null, pago: f.pago })).filter((f) => f.valor > 0),
    guardado: { total: e.guardado.total, serie: e.guardado.serie },
    meta: e.meta.valor ? { valor: e.meta.valor, guardei: e.meta.guardei_no_mes } : null,
    alertas: e.alertas.slice(0, 3).map((a) => a.texto),
  };
}

async function visaoTreino(env, u) {
  const e = await estadoDosTreinos(env, u);
  if (!e.plano) return { sem_plano: true };
  const px = e.proximos.academia, d = e.plano.treinos[px.chave], semana = e.semanas[e.semanas.length - 1];
  return {
    proximo: d.titulo, exercicios: d.exercicios.map((p) => ({ nome: POR_ID[p.id] ? POR_ID[p.id].nome : p.id, prescricao: p.series ? `${p.series}x ${p.reps}` : '' })),
    ultimo: px.ultima ? { titulo: px.ultima.titulo, dias_atras: px.ultima.dias_atras } : null,
    feito_hoje: e.feito_hoje.map((s) => s.titulo),
    sequencia: e.plano.ordem.map((k) => ({ titulo: e.plano.treinos[k].titulo, proximo: k === px.chave })),
    semana: { feitos: semana.academia + semana.casa, meta: e.perfil && e.perfil.semana ? (e.perfil.semana.academia || 0) + (e.perfil.semana.casa || 0) : null },
    musculos: e.musculos,
  };
}

async function visaoAgenda(env, u) {
  if (!agendaConfigurada(env)) return { erro: 'A Agenda Google ainda não está ligada.' };
  try {
    const { eventos } = await eventosDaAgenda(env, u, { dias: 7 });
    return { eventos: eventos.slice(0, 12).map((e) => ({ titulo: e.titulo, inicio: e.inicio, fim: e.fim || null, dia_inteiro: !!e.dia_inteiro, local: e.local || null })) };
  } catch (e) { return { erro: e.message || 'agenda indisponível' }; }
}

async function visaoDia(env, u) {
  const [q, t] = await Promise.all([dadosDoQuadro(env, u), visaoTreino(env, u).catch(() => null)]);
  return { ...q, treino: t && !t.sem_plano ? { proximo: t.proximo, ultimo: t.ultimo, feito_hoje: t.feito_hoje } : null };
}

/** O mapa: cada projeto com o estado real (tarefas, notas, alertas do Cortex). */
async function visaoProjetos(env, u) {
  const [p, q] = await Promise.all([dadosDoPainel(env, u.id), dadosDoQuadro(env, u).catch(() => ({}))]);
  const cx = q.cortex && !q.cortex.erro ? q.cortex : null;
  return {
    projetos: p.projetos.filter((x) => x.slug !== 'jean').map((x) => {
      const alertas = [];
      if (x.slug === 'cortex' && cx) {
        if (cx.com_erro) alertas.push(`${cx.com_erro} corte${cx.com_erro === 1 ? '' : 's'} com erro`);
        if (cx.triagem) alertas.push(`${cx.triagem} corte${cx.triagem === 1 ? '' : 's'} para revisar`);
      }
      return {
        slug: x.slug, titulo: x.titulo, fase: x.fase, ideia: x.ideia || '', proximo: String(x.proximo || '').replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 260),
        endereco: x.slug === 'hub' ? '/' : (x.endereco || `/projetos/${encodeURIComponent(x.slug)}/`),
        tarefas: x.tarefas.filter((t) => t.estado === 'aberta').length, notas: x.notas.length,
        alertas, com_erro: !!(x.slug === 'cortex' && cx && cx.com_erro),
      };
    }),
  };
}

const TIPOS = {
  mes: visaoMes, treino: visaoTreino, agenda: visaoAgenda, dia: visaoDia, projetos: visaoProjetos,
  clima: (env) => previsao(env), cortex: async (env, u) => (await dadosDoQuadro(env, u)).cortex || { erro: 'O Cortex não respondeu agora.' },
};

export async function rotaVisao({ env, u, tipo, json }) {
  const f = Object.prototype.hasOwnProperty.call(TIPOS, tipo) ? TIPOS[tipo] : null;
  if (!f) return json({ erro: 'painel desconhecido' }, 404);
  try { return json({ tipo, dados: await f(env, u) }); }
  catch (e) { console.error('[jean/visao]', tipo, e && e.message); return json({ erro: 'Não foi possível montar o painel agora.' }, 502); }
}

// "Mostra o meu mês", "abre o mapa dos projetos": painel na tela sem gastar o Gemini.
// Só frase inteira e simples; com qualquer detalhe a mais ("de amanhã", "de novembro") segue
// para a Jean normal. No Telegram não vale (não há tela).
const PEDIDOS = [
  ['mes', /^(o |os )?(meu |minhas |meus )?(mes|financeiro|gastos|financas|contas)( do mes)?$/, 'Aqui está o seu mês.'],
  ['agenda', /^(a |minha |a minha )?(agenda|semana)$/, 'Aqui estão os próximos 7 dias da sua agenda.'],
  ['clima', /^(o |a )?(clima|tempo|previsao)( do tempo| da semana)?$/, 'Aqui está a previsão da semana.'],
  ['treino', /^(o |os |meu |meus |o meu |os meus )?(treinos?|corpo|musculos)$/, 'Aqui está o seu corpo: aceso é o que você treinou nos últimos 7 dias, e piscando é o do próximo treino.'],
  ['cortex', /^(o )?cortex$/, 'Aqui está o Cortex agora.'],
  ['projetos', /^(o |os |meus |os meus )?(mapa|mapa (dos|de) projetos|mapa do lab hub|projetos|universo)$/, 'Aqui está o mapa dos seus projetos.'],
];
export function pedidoDeVisao(texto) {
  const t = semAcento(texto).replace(/[?!.]+$/, '').replace(/^(jean|djin)\b\s*,?\s*/, '').replace(/,?\s*por favor$/, '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(?:me )?(?:mostra|mostre|mostrar|abre|abra|exibe|exiba|quero ver|deixa eu ver)(?: (?:pra|para) mim)?(?: na tela)? (.+?)(?: na tela)?$/);
  if (!m) return null;
  const p = PEDIDOS.find(([, re]) => re.test(m[1]));
  return p ? { tipo: p[0], resposta: p[2], ferramenta: 'mostrar_' + p[0] } : null;
}
