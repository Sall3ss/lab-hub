// projetos/jean/listas.js - listas faladas (21/12/2026, ideia D do dono).
// "Jean, põe café e leite na lista de compras", "o que tem na lista?", "me manda a lista no
// Telegram". Como os lembretes, acrescentar/marcar vale na hora (o dono pediu e desfaz);
// APAGAR uma lista inteira passa por cartão (ação destrutiva confirma).
// No Telegram, cada item vira um botão: tocar marca como comprado/feito.
// Autoria: Claude (Opus 5.5), Lab Hub.

import { db } from '../../lib/db.js';

const MAX_ITENS = 200, MAX_LISTAS = 30;
const agora = () => new Date().toISOString();

/** "Lista de Compras" -> "compras"; vazio -> "compras" (a mais comum). */
export function nomeDaLista(n) {
  const t = String(n || '').toLowerCase().replace(/^\s*(a\s+)?lista\s+(de\s+|do\s+|da\s+|dos\s+|das\s+)?/, '').replace(/[^\p{L}\p{N} -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return t || 'compras';
}
const limparItem = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[,;.\s-]+|[,;.\s]+$/g, '').trim().slice(0, 120);
const igual = (a, b) => a.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') === b.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export async function itensDaLista(env, u, lista) {
  return db(env).all('SELECT id, item, feito FROM jean_listas_itens WHERE usuario_id = ? AND lista = ? ORDER BY feito, id', u.id, lista);
}

export async function todasAsListas(env, u) {
  const l = await db(env).all('SELECT id, lista, item, feito FROM jean_listas_itens WHERE usuario_id = ? ORDER BY lista, feito, id', u.id);
  const por = {};
  l.forEach((x) => { (por[x.lista] = por[x.lista] || []).push({ id: x.id, item: x.item, feito: !!x.feito }); });
  return Object.keys(por).map((k) => ({ lista: k, itens: por[k] }));
}

export async function adicionar(env, u, lista, itens) {
  lista = nomeDaLista(lista);
  const atuais = await itensDaLista(env, u, lista);
  if (!atuais.length) {
    const n = await db(env).first('SELECT COUNT(DISTINCT lista) AS n FROM jean_listas_itens WHERE usuario_id = ?', u.id);
    if (n.n >= MAX_LISTAS) return { erro: `já há ${MAX_LISTAS} listas; apague alguma antes` };
  }
  const novos = [], jaTinha = [];
  for (const bruto of [].concat(itens || [])) {
    const it = limparItem(bruto);
    if (!it) continue;
    const existe = atuais.find((x) => igual(x.item, it));
    if (existe && !existe.feito) { jaTinha.push(existe.item); continue; }
    if (existe && existe.feito) { // comprado antes: volta para a lista
      await db(env).run('UPDATE jean_listas_itens SET feito = 0, feito_em = NULL WHERE id = ?', existe.id);
      existe.feito = 0; novos.push(existe.item); continue;
    }
    if (atuais.length >= MAX_ITENS) return { erro: `a lista ${lista} já tem ${MAX_ITENS} itens` };
    await db(env).run('INSERT INTO jean_listas_itens (usuario_id, lista, item, criado_em) VALUES (?, ?, ?, ?)', u.id, lista, it, agora());
    atuais.push({ item: it, feito: 0 }); novos.push(it);
  }
  return { lista, adicionados: novos, ja_estavam: jaTinha, total_pendentes: atuais.filter((x) => !x.feito).length };
}

/** Marca (ou desmarca) itens pelo nome. */
export async function marcar(env, u, lista, itens, feito = true) {
  lista = nomeDaLista(lista);
  const atuais = await itensDaLista(env, u, lista), feitos = [], naoAchou = [];
  for (const bruto of [].concat(itens || [])) {
    const it = limparItem(bruto);
    const x = atuais.find((y) => igual(y.item, it)) || atuais.find((y) => y.item.toLowerCase().includes(it.toLowerCase()) && it.length >= 3);
    if (!x) { naoAchou.push(it); continue; }
    await db(env).run('UPDATE jean_listas_itens SET feito = ?, feito_em = ? WHERE id = ?', feito ? 1 : 0, feito ? agora() : null, x.id);
    feitos.push(x.item);
  }
  return { lista, [feito ? 'marcados' : 'desmarcados']: feitos, nao_achei: naoAchou };
}

export async function remover(env, u, lista, itens) {
  lista = nomeDaLista(lista);
  const atuais = await itensDaLista(env, u, lista), saiu = [], naoAchou = [];
  for (const bruto of [].concat(itens || [])) {
    const it = limparItem(bruto);
    const x = atuais.find((y) => igual(y.item, it));
    if (!x) { naoAchou.push(it); continue; }
    await db(env).run('DELETE FROM jean_listas_itens WHERE id = ?', x.id);
    saiu.push(x.item);
  }
  return { lista, removidos: saiu, nao_achei: naoAchou };
}

export async function limparMarcados(env, u, lista) {
  lista = nomeDaLista(lista);
  const r = await db(env).run('DELETE FROM jean_listas_itens WHERE usuario_id = ? AND lista = ? AND feito = 1', u.id, lista);
  return { lista, apagados: r.meta.changes };
}

export async function apagarLista(env, u, lista) {
  const r = await db(env).run('DELETE FROM jean_listas_itens WHERE usuario_id = ? AND lista = ?', u.id, nomeDaLista(lista));
  return { lista: nomeDaLista(lista), apagados: r.meta.changes };
}

// Por id (tela e botões do Telegram)
export async function mudarItem(env, u, id, feito) {
  const r = await db(env).run('UPDATE jean_listas_itens SET feito = ?, feito_em = ? WHERE id = ? AND usuario_id = ?', feito ? 1 : 0, feito ? agora() : null, Number(id), u.id);
  return r.meta.changes > 0;
}
export async function apagarItem(env, u, id) {
  const r = await db(env).run('DELETE FROM jean_listas_itens WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  return r.meta.changes > 0;
}
export async function itemPorId(env, u, id) {
  return db(env).first('SELECT id, lista, item, feito FROM jean_listas_itens WHERE id = ? AND usuario_id = ?', Number(id), u.id);
}

/** Texto curto para falar/mostrar: "café, leite e pão". */
export function juntar(l) {
  if (!l.length) return '';
  return l.length === 1 ? l[0] : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1];
}

// Pedido direto (sem o Gemini): "põe café e leite na lista (de compras)".
export function entenderPedidoDeLista(original) {
  const t = String(original || '').replace(/\s+/g, ' ').trim()
    .replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/i, '')
    .replace(/\s*(,?\s*por favor)\s*[.!?]*\s*$/i, '').replace(/[.!?]+$/, '').trim();
  const m = t.match(/^(?:p[õo]e|coloca|coloque|adiciona|adicione|acrescenta|acrescente|bota|inclui|inclua|anota|anote)\s+(.+?)\s+na\s+(?:minha\s+)?lista(?:\s+(?:de|do|da|dos|das)\s+(.+))?$/i);
  if (!m) return null;
  const itens = m[1].split(/\s*,\s*|\s+e\s+/).map(limparItem).filter(Boolean);
  if (!itens.length || itens.some((i) => i.split(' ').length > 6)) return null;
  return { lista: nomeDaLista(m[2]), itens };
}
