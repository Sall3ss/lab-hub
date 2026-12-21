// projetos/jean/caderno.js - caderno de ideias (21/12/2026, ideia 5 do dono).
// "Jean, anota: ideia de um layout novo para o Cortex" cai aqui sem precisar escolher projeto
// (na hora, sem cartão: é só anotar). Quando o dono pede para organizar, a Jean PROPÕE
// (cartão `mover_ideia`) para qual projeto cada ideia vai, como nota ou tarefa; confirmada,
// a ideia sai do caderno (fica marcada 'organizada'). Apagar: na tela, com confirmação.
// Autoria: Claude (Opus 5.5), Lab Hub.

import { db } from '../../lib/db.js';

const MAX_ABERTAS = 300;

export async function anotar(env, u, texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!t) return { erro: 'ideia vazia' };
  const n = await db(env).first("SELECT COUNT(*) AS n FROM jean_caderno WHERE usuario_id = ? AND estado = 'aberta'", u.id);
  if (n.n >= MAX_ABERTAS) return { erro: `o caderno já tem ${MAX_ABERTAS} ideias abertas; organize algumas antes` };
  const r = await db(env).run("INSERT INTO jean_caderno (usuario_id, texto, criada_em) VALUES (?, ?, ?)", u.id, t, new Date().toISOString());
  return { id: r.meta.last_row_id, texto: t, abertas: n.n + 1 };
}

export async function ideiasAbertas(env, u) {
  return db(env).all("SELECT id, texto, criada_em FROM jean_caderno WHERE usuario_id = ? AND estado = 'aberta' ORDER BY id DESC LIMIT 100", u.id);
}
export async function ideiaPorId(env, u, id) {
  return db(env).first('SELECT id, texto, estado FROM jean_caderno WHERE id = ? AND usuario_id = ?', Number(id), u.id);
}
export async function marcarOrganizada(env, u, id, destino) {
  await db(env).run("UPDATE jean_caderno SET estado = 'organizada', destino = ?, organizada_em = ? WHERE id = ? AND usuario_id = ?", destino, new Date().toISOString(), Number(id), u.id);
}
export async function apagarIdeia(env, u, id) {
  const r = await db(env).run('DELETE FROM jean_caderno WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  return r.meta.changes > 0;
}

/** "anota: X", "anota que X", "anota no caderno X", "anota aí X", "ideia: X". */
export function entenderPedidoDeCaderno(original) {
  const t = String(original || '').replace(/\s+/g, ' ').trim()
    .replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/i, '');
  const m = t.match(/^(?:anota(?:r)?|anote|guarda|guarde)(?:\s+a[ií])?(?:\s+(?:no|em\s+meu|no\s+meu)\s+caderno)?(?:\s*:\s*|\s+que\s+|\s+essa\s+ideia\s*:?\s*|\s+(?=\S))(.+)$/i)
    || t.match(/^(?:ideia|nova ideia)\s*:\s*(.+)$/i);
  if (!m) return null;
  // "anota café na lista" é lista; "anota no Cortex: ..." é nota de projeto (com cartão)
  if (/\bna\s+(minha\s+)?lista\b/i.test(t)) return null;
  if (/^(anota(r)?|anote|guarda|guarde)(\s+a[ií])?\s+(no|na|em)\s+(?!(meu\s+)?caderno)/i.test(t)) return null;
  if (!/caderno|:|\sque\s|^ideia|a[ií]\s/i.test(t.slice(0, 40))) return null;
  const texto = m[1].replace(/^[:\s]+/, '').trim();
  return texto.length >= 3 ? texto : null;
}
