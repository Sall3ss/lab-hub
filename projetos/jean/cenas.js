// projetos/jean/cenas.js - cenas da casa e "chegando / saindo de casa" (ideias 1 e 3 do dono,
// 28/12/2026). Lab Hub, Claude (Opus 5.5), 28/12/2026.
//
// Cena: um nome ("cinema", "boa noite", "saindo") e passos [{aparelho, acao, valor}], cada um
// pelo mesmo caminho do comando de sempre (casa.js comandarQualquer: luz/tomada ou TV/ar).
// "Jean, modo cinema" / "ativa a cena boa noite" roda sem o Gemini.
//
// Presença (ideia 3): o dono compartilha a LOCALIZAÇÃO EM TEMPO REAL com o bot do Telegram. A
// cada atualização, só se calcula "em casa" (até 150 m do ponto da casa) ou "fora" (mais de
// 400 m: a folga evita ficar trocando na porta). Guardado: o ponto da casa e o estado; por
// onde ele andou NÃO fica guardado (combinado com o dono). Mudou o estado: roda a cena que
// ele escolheu para chegar/sair e avisa no Telegram.

import { db } from '../../lib/db.js';
import { comandarQualquer, casaConfigurada, ErroCasa } from './casa.js';

const MAX_CENAS = 20, MAX_PASSOS = 15;
const PERTO_M = 150, LONGE_M = 400;
const semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const ACOES = ['ligar', 'desligar', 'cor', 'brilho', 'branco', 'volume_mais', 'volume_menos', 'mudo', 'canal', 'canal_mais', 'canal_menos', 'temperatura', 'modo', 'ventilacao'];

function nomeLimpo(n) {
  return semAcento(n).replace(/^(a |o )?(cena|modo)\s+(d[eoa]\s+)?/, '').replace(/[^a-z0-9 ]/g, '').trim().slice(0, 40);
}

export function validarPassos(passos) {
  if (!Array.isArray(passos) || !passos.length) return { erro: 'a cena precisa de pelo menos um passo' };
  if (passos.length > MAX_PASSOS) return { erro: `no máximo ${MAX_PASSOS} passos por cena` };
  const ok = [];
  for (const p of passos) {
    const aparelho = String((p && p.aparelho) || '').trim().slice(0, 60), acao = String((p && p.acao) || '').trim();
    if (!aparelho) return { erro: 'passo sem aparelho' };
    if (!ACOES.includes(acao)) return { erro: `ação "${acao}" desconhecida (use ${ACOES.join(', ')})` };
    ok.push({ aparelho, acao, valor: p.valor == null ? '' : String(p.valor).trim().slice(0, 30) });
  }
  return { passos: ok };
}

export async function listarCenas(env, u) {
  const l = await db(env).all('SELECT id, nome, passos, usada_em FROM jean_cenas WHERE usuario_id = ? ORDER BY nome', u.id);
  return l.map((c) => ({ ...c, passos: JSON.parse(c.passos) }));
}

export async function salvarCena(env, u, { id, nome, passos }) {
  const n = nomeLimpo(nome);
  if (n.length < 2) return { erro: 'dê um nome à cena (ex.: cinema, boa noite)' };
  const v = validarPassos(passos);
  if (v.erro) return v;
  const mesmo = await db(env).first('SELECT id FROM jean_cenas WHERE usuario_id = ? AND nome = ?', u.id, n);
  if (id) {
    if (mesmo && mesmo.id !== Number(id)) return { erro: `já existe a cena "${n}"` };
    const r = await db(env).run('UPDATE jean_cenas SET nome = ?, passos = ? WHERE id = ? AND usuario_id = ?', n, JSON.stringify(v.passos), Number(id), u.id);
    return r.meta.changes ? { id: Number(id), nome: n, passos: v.passos } : { erro: 'cena não encontrada' };
  }
  if (mesmo) {
    await db(env).run('UPDATE jean_cenas SET passos = ? WHERE id = ?', JSON.stringify(v.passos), mesmo.id);
    return { id: mesmo.id, nome: n, passos: v.passos, trocou: true };
  }
  const q = await db(env).first('SELECT COUNT(*) AS n FROM jean_cenas WHERE usuario_id = ?', u.id);
  if (q.n >= MAX_CENAS) return { erro: `já há ${MAX_CENAS} cenas; apague alguma antes` };
  const r = await db(env).run('INSERT INTO jean_cenas (usuario_id, nome, passos, criada_em) VALUES (?, ?, ?, ?)', u.id, n, JSON.stringify(v.passos), new Date().toISOString());
  return { id: r.meta.last_row_id, nome: n, passos: v.passos };
}

export async function apagarCena(env, u, id) {
  const c = await db(env).first('SELECT id, nome FROM jean_cenas WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!c) return null;
  await db(env).run('DELETE FROM jean_cenas WHERE id = ?', c.id);
  // a cena saiu: tira também de "chegar/sair de casa"
  const p = await lerPresenca(env, u);
  if (p.cena_chegar === c.id || p.cena_sair === c.id) await gravarPresenca(env, u, { ...p, cena_chegar: p.cena_chegar === c.id ? null : p.cena_chegar, cena_sair: p.cena_sair === c.id ? null : p.cena_sair });
  return c;
}

export async function acharCena(env, u, nome) {
  const n = nomeLimpo(nome);
  if (!n) return null;
  const l = await listarCenas(env, u);
  return l.find((c) => c.nome === n) || l.find((c) => c.id === Number(nome)) || (n.length >= 4 ? l.find((c) => c.nome.includes(n) || n.includes(c.nome)) : null) || null;
}

/** Roda os passos em ordem; um que falhar não para os outros. */
export async function rodarCena(env, u, cena) {
  if (!casaConfigurada(env)) return { erro: 'a casa ainda não está conectada (Smart Life)' };
  const feitos = [], falhas = [];
  for (const p of cena.passos) {
    try {
      const r = await comandarQualquer(env, p);
      feitos.push(...r.feitos);
      falhas.push(...r.falhas);
    } catch (e) {
      falhas.push({ nome: p.aparelho, erro: e instanceof ErroCasa ? e.message : 'falha inesperada' });
    }
  }
  await db(env).run('UPDATE jean_cenas SET usada_em = ? WHERE id = ?', new Date().toISOString(), cena.id).catch(() => {});
  let frase = `Cena ${cena.nome}: ` + (feitos.length ? `pronto (${[...new Set(feitos)].join(', ')}).` : 'nada foi feito.');
  if (falhas.length) frase += ' ' + falhas.map((f) => `Não consegui ${f.nome}: ${f.erro}.`).join(' ');
  return { feitos, falhas, frase };
}

/** "modo cinema", "ativa a cena boa noite", "cena saindo" (o nome tem que existir). */
export function entenderPedidoDeCena(original) {
  let t = semAcento(original).replace(/[.!?]+$/, '').replace(/,?\s*(por favor|pf)$/, '').trim();
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/, '').trim();
  const m = t.match(/^(?:(?:ativa|ativar|ative|liga|ligar|roda|rodar|coloca|poe|aciona|acionar)\s+)?(?:a\s+|o\s+)?(?:cena|modo)\s+(.{2,40})$/);
  return m ? m[1] : null;
}

// ------------------------------------------------------------------ presença
const chavePresenca = (u) => 'presenca:' + u.id;
export async function lerPresenca(env, u) {
  const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chavePresenca(u));
  try { return l ? JSON.parse(l.valor) : {}; } catch { return {}; }
}
export async function gravarPresenca(env, u, v) {
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    chavePresenca(u), JSON.stringify(v), new Date().toISOString());
}

function distanciaM(a, b) {
  const R = 6371000, rad = (x) => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** O que a tela e a Jean mostram (sem o ponto da casa). */
export async function situacaoPresenca(env, u) {
  const p = await lerPresenca(env, u);
  const cenas = await listarCenas(env, u);
  const nome = (id) => (cenas.find((c) => c.id === id) || {}).nome || null;
  return {
    casa_marcada: !!p.casa, estado: p.estado || null, desde: p.desde || null, ultima: p.ultima || null,
    cena_chegar: p.cena_chegar || null, cena_sair: p.cena_sair || null, cena_chegar_nome: nome(p.cena_chegar), cena_sair_nome: nome(p.cena_sair),
    avisar: p.avisar !== false,
  };
}

export async function ajustarPresenca(env, u, { cena_chegar, cena_sair, avisar, esquecer_casa }) {
  const p = await lerPresenca(env, u);
  const cenas = await listarCenas(env, u);
  const valida = (id) => (id == null || id === '' ? null : cenas.some((c) => c.id === Number(id)) ? Number(id) : undefined);
  if (cena_chegar !== undefined) { const v = valida(cena_chegar); if (v === undefined) return { erro: 'cena não encontrada' }; p.cena_chegar = v; }
  if (cena_sair !== undefined) { const v = valida(cena_sair); if (v === undefined) return { erro: 'cena não encontrada' }; p.cena_sair = v; }
  if (avisar !== undefined) p.avisar = !!avisar;
  if (esquecer_casa) { delete p.casa; delete p.estado; delete p.desde; delete p.ultima; }
  await gravarPresenca(env, u, p);
  return situacaoPresenca(env, u);
}

/** Marca o ponto da casa (o dono confirmou no Telegram que está em casa). */
export async function marcarCasa(env, u, lat, lon) {
  const p = await lerPresenca(env, u);
  p.casa = { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
  p.estado = 'casa'; p.desde = new Date().toISOString(); p.ultima = p.desde;
  await gravarPresenca(env, u, p);
}

/**
 * Chegou uma localização do Telegram. Devolve:
 *   { precisa_casa: true }                    ainda não há casa marcada (o bot pergunta)
 *   { mudou: 'casa'|'fora', frase }           trocou de estado (cena rodada, se houver)
 *   {}                                        nada mudou
 */
export async function localizacaoRecebida(env, u, lat, lon, { aoVivo } = {}) {
  const p = await lerPresenca(env, u);
  if (!p.casa) return { precisa_casa: true };
  const d = distanciaM(p.casa, { lat, lon });
  const agora = new Date().toISOString();
  let novo = null;
  if (d <= PERTO_M && p.estado !== 'casa') novo = 'casa';
  else if (d >= LONGE_M && p.estado !== 'fora') novo = 'fora';
  p.ultima = agora;
  if (!novo) { await gravarPresenca(env, u, p); return { ao_vivo: !!aoVivo }; }
  const antes = p.estado;
  p.estado = novo; p.desde = agora;
  await gravarPresenca(env, u, p);
  if (!antes) return { mudou: novo, frase: null }; // primeira leitura: só marca, sem cena
  const idCena = novo === 'casa' ? p.cena_chegar : p.cena_sair;
  let frase = novo === 'casa' ? '🏠 Bem-vindo de volta.' : '🚪 Você saiu de casa.';
  if (idCena) {
    const cena = (await listarCenas(env, u)).find((c) => c.id === idCena);
    if (cena) frase += ' ' + (await rodarCena(env, u, cena)).frase;
  }
  return { mudou: novo, frase: p.avisar === false && !idCena ? null : frase };
}
