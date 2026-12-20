// projetos/jean/lembretes.js - lembretes simples da Jean (17/12/2026, pedido do dono).
// "Jean, me lembre de pedir marmita às 11h": vale uma vez, fora da Agenda Google.
// Diferente das outras gravações da Jean, NÃO passa por cartão de confirmação: o dono pediu
// com todas as letras e o lembrete é desfazível (cancelar na hora, pela conversa ou no
// Pulso). Como na Alexa, ela confirma em voz o que entendeu.
// Quem avisa é a tela (public/projetos/jean/lembretes.js): pega o lembrete aqui
// (avisar = trava no servidor) e fala.
// Autoria: Claude (Opus 5.5), Lab Hub.

import { db } from '../../lib/db.js';

const FUSO_MS = 3 * 3600e3; // Brasília, UTC-3 (sem horário de verão desde 2019)
const MAX_ATIVOS = 50;

export function horaBR(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}
function diaBR(ms) { return new Date(ms - FUSO_MS).toISOString().slice(0, 10); }

/** Quando, em texto falável: "hoje às 11:00", "amanhã às 08:30", "sexta, 19/12, às 10:00". */
export function quandoEmTexto(iso) {
  const ms = new Date(iso).getTime(), hoje = diaBR(Date.now());
  const dia = diaBR(ms), amanha = diaBR(Date.now() + 864e5);
  const prefixo = dia === hoje ? 'hoje' : dia === amanha ? 'amanhã'
    : new Date(ms).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
  return `${prefixo} às ${horaBR(iso)}`;
}

/**
 * Calcula o horário pedido. Aceita em_minutos (daqui a N min) ou horario "HH:MM" com data
 * opcional "YYYY-MM-DD" (horário de Brasília). Sem data e com o horário já passado hoje,
 * fica para amanhã (e avisa).
 */
export function calcularQuando({ em_minutos, horario, data }) {
  const agora = Date.now();
  // 17/12: o modelo pode mandar em_minutos vazio/0 junto com o horario: o horario manda.
  if (!horario && em_minutos !== undefined && em_minutos !== null && em_minutos !== '') {
    const m = Number(em_minutos);
    if (!(m >= 1 && m <= 60 * 24 * 60)) return { erro: 'em_minutos deve ser entre 1 e 86400' };
    return { iso: new Date(agora + Math.round(m) * 60000).toISOString() };
  }
  const h = String(horario || '').trim().match(/^(\d{1,2})(?::|h)?(\d{2})?$/i);
  if (!h || Number(h[1]) > 23 || Number(h[2] || 0) > 59) return { erro: 'horário inválido (use HH:MM)' };
  const dataTxt = data ? String(data).trim() : diaBR(agora);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataTxt)) return { erro: 'data inválida (use AAAA-MM-DD)' };
  let ms = Date.parse(`${dataTxt}T${h[1].padStart(2, '0')}:${(h[2] || '00')}:00Z`) + FUSO_MS;
  if (isNaN(ms)) return { erro: 'data inválida' };
  let amanha = false;
  if (ms <= agora) {
    if (data) return { erro: 'esse horário já passou' };
    ms += 864e5; amanha = true;
  }
  if (ms - agora > 60 * 864e5) return { erro: 'só aceito lembretes para os próximos 60 dias' };
  return { iso: new Date(ms).toISOString(), ficou_para_amanha: amanha };
}

export async function criarLembrete(env, u, { texto, quando, conversaId }) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) return { erro: 'lembrete sem texto' };
  const n = await db(env).first("SELECT COUNT(*) AS n FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo'", u.id);
  if (n.n >= MAX_ATIVOS) return { erro: `já há ${MAX_ATIVOS} lembretes ativos; cancele alguns antes` };
  const r = await db(env).run(
    "INSERT INTO jean_lembretes (usuario_id, texto, quando, estado, conversa_id, criado_em) VALUES (?, ?, ?, 'ativo', ?, ?)",
    u.id, t, quando, conversaId || null, new Date().toISOString(),
  );
  return { id: r.meta.last_row_id, texto: t, quando };
}

/** Ativos + os avisados/cancelados das últimas 24 h (para a lista do Pulso). */
export async function listarLembretes(env, u) {
  const desde = new Date(Date.now() - 864e5).toISOString();
  const l = await db(env).all(
    `SELECT id, texto, quando, estado, criado_em, avisado_em FROM jean_lembretes
      WHERE usuario_id = ? AND (estado = 'ativo' OR quando >= ?) ORDER BY quando LIMIT 80`, u.id, desde,
  );
  return l;
}

export async function cancelarLembrete(env, u, id) {
  const r = await db(env).run("UPDATE jean_lembretes SET estado = 'cancelado' WHERE id = ? AND usuario_id = ? AND estado = 'ativo'", Number(id), u.id);
  return r.meta.changes > 0;
}

/** A tela vai avisar: só o primeiro aparelho que pedir ganha (o outro não fala de novo). */
export async function pegarParaAvisar(env, u, id) {
  const r = await db(env).run(
    "UPDATE jean_lembretes SET estado = 'avisado', avisado_em = ? WHERE id = ? AND usuario_id = ? AND estado = 'ativo' AND quando <= ?",
    new Date().toISOString(), Number(id), u.id, new Date(Date.now() + 60000).toISOString(),
  );
  return r.meta.changes > 0;
}

// ------------------------------------------------------------------ pedido direto (estilo Alexa)
// 17/12 no ar: "me lembre de pedir marmita às 11:00" pelo ditado nao virou lembrete (o
// Gemini respondeu vazio). Pedido simples assim e reconhecido AQUI, sem o Gemini: mais
// rapido, sem gastar cota e sem depender da interpretacao do modelo. So os formatos claros;
// o que nao bater (sem horario, frase estranha) segue para a Jean normal.
const NUMEROS = { um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50 };
const num = (t) => (/^\d+$/.test(t) ? Number(t) : NUMEROS[t]);
const PALAVRA_NUM = '(\\d{1,3}|' + Object.keys(NUMEROS).join('|') + ')';

function semRepeticao(t) {
  // Ditado que dobrou a frase ("X por favor X por favor"): fica uma.
  const p = t.split(/\s+/);
  if (p.length >= 6 && p.length % 2 === 0) {
    const a = p.slice(0, p.length / 2).join(' '), b = p.slice(p.length / 2).join(' ');
    if (a.toLowerCase() === b.toLowerCase()) return a;
  }
  return t;
}

/** Devolve { texto, horario?, data?, em_minutos?, tarde? } ou null (nao e pedido simples). */
const REPETE = /(^|[^\p{L}])(tod[oa]s?\s+(os\s+|as\s+|o\s+|a\s+)?(dias?|semanas?|manhãs?|manhas?|noites?|tardes?|segundas?|terças?|tercas?|quartas?|quintas?|sextas?|sábados?|sabados?|domingos?)|diariamente|semanalmente|dias? úte?is|dias? uteis|fins? de semana|sempre\s+(às|as|que)|de segunda a sexta)(?![\p{L}])/iu;

export function entenderPedidoDeLembrete(original) {
  // 18/12: o que se REPETE ("todo dia às 9h me lembre...") e rotina: fica com a Jean (criar_rotina).
  if (REPETE.test(String(original || ''))) return null;
  let t = semRepeticao(String(original || '').replace(/\s+/g, ' ').trim());
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|aurora|estrela|sentinela|sistema|computador|sexta[- ]?feira|samantha|rainha vermelha|xavier|judith|trinity)\b[,.!]?\s*/i, '');
  const gatilho = t.match(/^(por favor,?\s+)?(me\s+)?(lembr(?:e|a|ar)|avis(?:e|a|ar))(\s*-?\s*me)?\b\s*/i);
  if (!gatilho) return null;
  let resto = t.slice(gatilho[0].length).replace(/\s*(,?\s*por favor|,?\s*obrigad[oa])\s*[.!?]*\s*$/i, '').replace(/[.!?]+$/, '').trim();
  let pedido = {};
  let m;
  // "daqui a 20 minutos" / "daqui a uma hora" / "daqui a meia hora"
  if ((m = resto.match(new RegExp('(?:^|\\s)(?:daqui|dentro de)\\s+(?:a\\s+)?(meia hora|' + PALAVRA_NUM + '\\s+(minutos?|min|horas?|h))(?![\\p{L}])', 'iu')))) {
    const min = /meia hora/i.test(m[1]) ? 30 : num(m[2].toLowerCase()) * (/^h/i.test(m[3]) ? 60 : 1);
    if (!min) return null;
    pedido.em_minutos = min;
  } else if ((m = resto.match(/(?:^|\s)(?:ao|à|as|às|ás|a)\s+(meio[\s-]dia|meia[\s-]noite)(?![\p{L}])/iu))) {
    pedido.horario = /dia/i.test(m[1]) ? '12:00' : '00:00';
  } else if ((m = resto.match(new RegExp('(?:^|\\s)(?:as|às|ás)\\s+' + PALAVRA_NUM + '(?:\\s*(?::|h)\\s*(\\d{2}))?\\s*(?:h|hs|hrs|horas?)?(?:\\s+e\\s+(\\d{1,2}|meia)(?:\\s+minutos?)?)?(\\s+da\\s+(manhã|manha|tarde|noite))?(?![\\p{L}\\d])', 'iu')))) {
    let h = num(m[1].toLowerCase());
    let min = m[2] ? Number(m[2]) : m[3] ? (m[3] === 'meia' ? 30 : Number(m[3])) : 0;
    if (h === undefined || h > 23 || min > 59) return null;
    if (m[5] && /tarde|noite/i.test(m[5]) && h < 12) h += 12;
    // "as 3" sem "da tarde": se 3h ja passou hoje e 15h ainda vem, e 15h (como a Alexa).
    if (!m[5] && h >= 1 && h <= 11) {
      const agoraBR = new Date(Date.now() - FUSO_MS), jaMin = agoraBR.getUTCHours() * 60 + agoraBR.getUTCMinutes();
      if (h * 60 + min <= jaMin && (h + 12) * 60 + min > jaMin) h += 12;
    }
    pedido.horario = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  } else return null;
  const amanha = /(?:^|\s)amanh[ãa](?![\p{L}])/iu.test(resto);
  if (amanha && pedido.horario) {
    const d = new Date(Date.now() - FUSO_MS + 864e5);
    pedido.data = d.toISOString().slice(0, 10);
  }
  // O que lembrar = o resto sem o horario e sem "amanha"
  let tarefa = resto.replace(m[0], ' ').replace(/(?:^|\s)amanh[ãa](?![\p{L}])/iu, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(de|que|pra|para|da|do)\s+/i, '').replace(/\s+(de|que|pra|para)$/i, '').replace(/^[,\s]+|[,\s]+$/g, '').trim();
  if (tarefa.length < 2) return null;
  pedido.texto = tarefa.charAt(0).toLowerCase() + tarefa.slice(1);
  return pedido;
}
