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
