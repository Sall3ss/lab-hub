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

export async function criarLembrete(env, u, { texto, quando, conversaId, tipo = 'lembrete' }) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) return { erro: 'lembrete sem texto' };
  const n = await db(env).first("SELECT COUNT(*) AS n FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo'", u.id);
  if (n.n >= MAX_ATIVOS) return { erro: `já há ${MAX_ATIVOS} lembretes ativos; cancele alguns antes` };
  const r = await db(env).run(
    "INSERT INTO jean_lembretes (usuario_id, texto, quando, estado, conversa_id, criado_em, tipo) VALUES (?, ?, ?, 'ativo', ?, ?, ?)",
    u.id, t, quando, conversaId || null, new Date().toISOString(), ['timer', 'cobranca'].includes(tipo) ? tipo : 'lembrete', // 28/12: cobrança do combinado
  );
  return { id: r.meta.last_row_id, texto: t, quando, tipo };
}

/** Ativos + os avisados/cancelados das últimas 24 h (para a lista do Pulso). */
export async function listarLembretes(env, u) {
  const desde = new Date(Date.now() - 864e5).toISOString();
  const l = await db(env).all(
    `SELECT id, texto, quando, estado, criado_em, avisado_em, tipo FROM jean_lembretes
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
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/i, '');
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

// ------------------------------------------------------------------ timer e cronômetro (21/12)
// Dono (ideia B): "Jean, timer de 15 minutos", "quanto falta?", "inicia o cronômetro".
// Timer = lembrete com tipo 'timer' (mesma fila, tela e Telegram). Cronômetro = um só, guardado
// em jean_config (começou em / pausado). Como os lembretes, vale na hora, sem cartão.

/** "15 minutos", "1 hora e 10 minutos", "45 segundos". */
export function duracaoEmTexto(seg) {
  seg = Math.max(0, Math.round(seg));
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const p = [];
  if (h) p.push(h === 1 ? '1 hora' : `${h} horas`);
  if (m) p.push(m === 1 ? '1 minuto' : `${m} minutos`);
  if (s && h === 0 && m < 10) p.push(s === 1 ? '1 segundo' : `${s} segundos`); // segundos só em timer curto
  return p.length ? p.join(' e ') : (seg ? `${seg} segundos` : '0 segundos');
}
export function faltaEmTexto(iso) { return duracaoEmTexto((new Date(iso).getTime() - Date.now()) / 1000); }

export async function criarTimer(env, u, { segundos, nome, conversaId }) {
  const seg = Math.round(Number(segundos));
  if (!(seg >= 5 && seg <= 24 * 3600)) return { erro: 'o timer vai de 5 segundos a 24 horas' };
  const n = String(nome || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const texto = n ? `timer ${/^(d[oa]s?|de)\s/i.test(n) ? n : 'de ' + n} (${duracaoEmTexto(seg)})` : `timer de ${duracaoEmTexto(seg)}`;
  const r = await criarLembrete(env, u, { texto, quando: new Date(Date.now() + seg * 1000).toISOString(), conversaId, tipo: 'timer' });
  if (r.erro) return r;
  return { ...r, duracao: duracaoEmTexto(seg), acaba: horaBR(r.quando) };
}

export async function timersAtivos(env, u) {
  return db(env).all("SELECT id, texto, quando FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo' AND tipo = 'timer' ORDER BY quando", u.id);
}

const CHAVE_CRONO = (u) => 'cronometro:' + u.id;
async function lerCrono(env, u) {
  const r = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', CHAVE_CRONO(u));
  try { return r ? JSON.parse(r.valor) : null; } catch { return null; }
}
async function gravarCrono(env, u, v) {
  if (!v) { await db(env).run('DELETE FROM jean_config WHERE chave = ?', CHAVE_CRONO(u)); return; }
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    CHAVE_CRONO(u), JSON.stringify(v), new Date().toISOString());
}
const decorrido = (c) => (c.acumulado || 0) + (c.desde ? (Date.now() - new Date(c.desde).getTime()) / 1000 : 0);

/** acao: iniciar | ver | pausar | continuar | parar (zera). */
export async function cronometro(env, u, acao) {
  const c = await lerCrono(env, u);
  if (acao === 'iniciar') {
    await gravarCrono(env, u, { desde: new Date().toISOString(), acumulado: 0 });
    return { situacao: c ? 'recomecou_do_zero' : 'iniciado', frase: c ? 'Cronômetro zerado e começando de novo.' : 'Cronômetro iniciado.' };
  }
  if (!c) return { situacao: 'sem_cronometro', frase: 'Não tem cronômetro rodando. Quer que eu inicie um?' };
  const t = duracaoEmTexto(decorrido(c));
  if (acao === 'pausar') {
    if (!c.desde) return { situacao: 'ja_pausado', tempo: t, frase: `O cronômetro já está pausado em ${t}.` };
    await gravarCrono(env, u, { desde: null, acumulado: decorrido(c) });
    return { situacao: 'pausado', tempo: t, frase: `Pausei em ${t}.` };
  }
  if (acao === 'continuar') {
    if (c.desde) return { situacao: 'ja_rodando', tempo: t, frase: `Ele já está rodando: ${t}.` };
    await gravarCrono(env, u, { desde: new Date().toISOString(), acumulado: c.acumulado || 0 });
    return { situacao: 'continuando', tempo: t, frase: `Continuando de ${t}.` };
  }
  if (acao === 'parar') {
    await gravarCrono(env, u, null);
    return { situacao: 'parado', tempo: t, frase: `Parei o cronômetro: deu ${t}.` };
  }
  return { situacao: c.desde ? 'rodando' : 'pausado', tempo: t, frase: c.desde ? `Até agora, ${t}.` : `Está pausado em ${t}.` };
}

// Pedido direto (sem o Gemini), como os lembretes: só os formatos claros.
const UNI = '(horas?|h|minutos?|min|segundos?|seg|s)';
const DUR = new RegExp('(meia hora|' + PALAVRA_NUM + '\\s*' + UNI + '(?:\\s+e\\s+(meia|meio|' + PALAVRA_NUM + ')(?:\\s*' + UNI + ')?)?)(?![\\p{L}])', 'iu');
// Grupos do DUR: 1 tudo | 2 número | 3 unidade | 4 "e ..." | 5 número dentro do 4 | 6 unidade do 4
function segundosDe(m) {
  if (/^meia hora$/i.test(m[1])) return 1800;
  const mult = (u) => (/^h/i.test(u) ? 3600 : /^m/i.test(u) ? 60 : 1);
  const a = num(m[2].toLowerCase()), ua = mult(m[3]);
  if (a === undefined) return null;
  let s = a * ua;
  if (m[4]) {
    if (/^mei[ao]$/i.test(m[4])) s += ua / 2;
    else {
      const b = num(m[4].toLowerCase());
      if (b === undefined) return null;
      s += b * (m[6] ? mult(m[6]) : ua === 3600 ? 60 : 1); // "1 hora e 10" = 10 minutos
    }
  }
  return s;
}
function semNome(t) { return t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/i, '').replace(/\s*(,?\s*por favor)\s*[.!?]*\s*$/i, '').replace(/[.!?]+$/, '').trim(); }

/** "timer de 15 minutos (para o macarrão)" -> { segundos, nome } ou null. */
export function entenderPedidoDeTimer(original) {
  const t = semNome(semRepeticao(String(original || '').replace(/\s+/g, ' ').trim()));
  const m = t.match(/^(?:(?:p[õo]e|coloca|bota|liga|inicia|come[çc]a|marca|faz|cria|programa)\s+(?:um\s+|o\s+)?)?(?:timer|temporizador)\s+(?:de\s+|para\s+|pra\s+|com\s+)?(.+)$/i);
  if (!m) return null;
  const d = m[1].match(DUR);
  if (!d || d.index !== 0) return null;
  const segundos = segundosDe(d);
  if (!segundos) return null;
  // "para o macarrão" / "pro bolo" -> "do macarrão" / "do bolo"; "pra pizza" -> "da pizza"
  let nome = m[1].slice(d[0].length).replace(/^\s*,?\s*/, '').trim();
  const prep = nome.match(/^(para\s+(o|a|os|as)|pr[oa]s?|para|pra|d[oa]s?|de)\s+/i);
  if (prep) {
    const art = (prep[2] || (/^pr([oa]s?)$/i.test(prep[1]) ? prep[1].slice(2) : /^d[oa]s?$/i.test(prep[1]) ? prep[1].slice(1) : '')).toLowerCase();
    nome = (art ? 'd' + art : 'de') + ' ' + nome.slice(prep[0].length).trim();
  } else if (nome) return null; // sobrou algo que não é "para ...": deixa com a Jean
  if (nome && nome.split(' ').length > 6) return null;
  return { segundos, nome };
}

/** "inicia o cronômetro", "quanto deu no cronômetro?" -> acao ou null. */
export function entenderPedidoDeCronometro(original) {
  const t = semNome(String(original || '').replace(/\s+/g, ' ').trim()).toLowerCase();
  if (!/cron[ôo]metro/.test(t)) return null;
  if (t.split(' ').length > 8) return null;
  if (/^(inicia|inicie|come[çc]a|comece|liga|ligue|dispara|solta|zera e (inicia|come[çc]a)|marca|cronometra)/.test(t)) return 'iniciar';
  if (/^(pausa|pause)/.test(t)) return 'pausar';
  if (/^(continua|continue|retoma|retome|volta)/.test(t)) return 'continuar';
  if (/^(para|pare|desliga|desligue|encerra|encerre|zera|zere|termina|finaliza)/.test(t)) return 'parar';
  if (/^(quanto|qual|como|t[aá]|est[aá]|e o)/.test(t)) return 'ver';
  return null;
}

// ------------------------------------------------------------------ não perturbe (21/12)
// Dono: "Jean, não me perturbe até as 14h". Enquanto vale, a tela NÃO fala os avisos
// (lembrete, agenda, rotina, missão): o cartão aparece calado e o aviso vai ao Telegram como
// sempre. Responder quando ele chama continua (foi ele que chamou). Volta sozinho no horário.
// Um só, para todos os aparelhos (jean_config nao_perturbe:<id>).
const CHAVE_NP = (u) => 'nao_perturbe:' + u.id;
export async function naoPerturbe(env, u) {
  const r = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', CHAVE_NP(u));
  let v = null; try { v = r ? JSON.parse(r.valor) : null; } catch { v = null; }
  return v && v.ate && new Date(v.ate).getTime() > Date.now() ? { ate: v.ate, ate_texto: quandoEmTexto(v.ate) } : null;
}
export async function ligarNaoPerturbe(env, u, { minutos, horario }) {
  let ms;
  if (horario) {
    const q = calcularQuando({ horario });
    if (q.erro) return { erro: q.erro };
    ms = new Date(q.iso).getTime();
  } else {
    const m = Math.round(Number(minutos) || 60);
    if (!(m >= 5 && m <= 24 * 60)) return { erro: 'o não perturbe vai de 5 minutos a 24 horas' };
    ms = Date.now() + m * 60000;
  }
  if (ms - Date.now() > 24 * 3600e3) return { erro: 'o não perturbe vai até 24 horas' };
  const ate = new Date(ms).toISOString();
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    CHAVE_NP(u), JSON.stringify({ ate }), new Date().toISOString());
  return { ate, ate_texto: quandoEmTexto(ate) };
}
export async function desligarNaoPerturbe(env, u) {
  const r = await db(env).run('DELETE FROM jean_config WHERE chave = ?', CHAVE_NP(u));
  return r.meta.changes > 0;
}

/** "não me perturbe até as 14h", "não perturbe por 1 hora", "pode voltar a falar". */
export function entenderPedidoDeNaoPerturbe(original) {
  const t = semNome(String(original || '').replace(/\s+/g, ' ').trim()).toLowerCase();
  if (/^(desliga|desligue|desativa|desative|tira|tire|cancela|cancele|encerra|encerre)\s+(o\s+)?(modo\s+)?n[ãa]o\s+perturbe$|^pode\s+(voltar\s+a\s+)?falar(\s+de\s+novo)?$|^(pode\s+)?voltar\s+a\s+(me\s+)?avisar$/.test(t)) return { acao: 'desligar' };
  if (!/n[ãa]o\s+(me\s+)?perturbe/.test(t) || t.split(' ').length > 12) return null;
  if (/(est[aá]|t[aá])\s+(ligado|ativo)$|^at[eé] que horas|^quando (acaba|termina)/.test(t)) return { acao: 'ver' };
  let m = t.match(/(?:at[eé]|até)\s+(?:as|às|a|ao)?\s*(meio[\s-]dia|meia[\s-]noite|\d{1,2})(?:\s*(?::|h)\s*(\d{2}))?\s*(?:h|hs|horas?)?(?:\s+da\s+(manh[ãa]|tarde|noite))?/);
  if (m) {
    let h = /meio/.test(m[1]) ? 12 : /meia/.test(m[1]) ? 0 : Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (m[3] && /tarde|noite/.test(m[3]) && h < 12) h += 12;
    if (h > 23 || min > 59) return null;
    if (!m[3] && h >= 1 && h <= 11) { // "até as 3" à tarde = 15h (como os lembretes)
      const agoraBR = new Date(Date.now() - FUSO_MS), ja = agoraBR.getUTCHours() * 60 + agoraBR.getUTCMinutes();
      if (h * 60 + min <= ja && (h + 12) * 60 + min > ja) h += 12;
    }
    return { acao: 'ligar', horario: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
  }
  const d = t.match(DUR);
  if (d) { const s = segundosDe(d); if (s) return { acao: 'ligar', minutos: Math.round(s / 60) }; }
  if (/^(ativa|ative|liga|ligue|modo|entra|entre|fica|fique|n[ãa]o)/.test(t)) return { acao: 'ligar', minutos: 60 };
  return null;
}
