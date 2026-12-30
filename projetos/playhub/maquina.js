// projetos/playhub/maquina.js - rotas do AGENTE DO PC do Playhub (etapa 1 da ponte, 29/12/2026).
// Chega aqui /api/p/playhub/maquina/<resto>, SEM sessão de pessoa (ver a porta única,
// functions/api/[[path]].js). Quem prova identidade é a chave do PC, no cabeçalho
// "Authorization: Bearer ph_...", gerada na tela (o banco só tem o hash).
//
//   POST /oi                 { versao, playnite: { achado, extensao, lista_em, aviso }, jogando } -> config
//   POST /lista              { jogos: [{ id, nome, plataforma, instalado, favorito, tempo_s, ultima_vez, capa_marca }] }
//                            -> { capas_faltando: [id do Playnite], fundos_faltando: [...] }
//   POST /capa?id=<guid>     corpo = JPEG cru da capa reduzida (o PC reduz; até 300 KB)
//   POST /fundo?id=<guid>    corpo = JPEG cru da arte larga reduzida (1280 px; até 450 KB), só dos
//                            jogos de destaque que /lista pediu em fundos_faltando (30/12)
//   POST /proxima            { jogando } -> { pedido: { id, tipo, playnite_id } | null }
//   POST /pedidos/:id/feito
//   POST /pedidos/:id/falhou { erro }
//   POST /tchau              o agente foi desligado: aparece desligado na hora
//
// O PC nunca recebe nada que não seja dele, e nada daqui é segredo: a nuvem só manda o tipo
// do pedido e o id de um jogo que o próprio PC listou. O PC confere de novo antes de abrir.
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { db } from '../../lib/db.js';
import { arquivos, chaveDe, temDeposito } from '../../lib/arquivos.js';

export const AGENTE_VERSAO = '1.3.0';            // muda junto com public/projetos/playhub/agente/playhub-agente.mjs
export const PC_ONLINE_MS = 90 * 1000;           // o agente pergunta a cada 8 s e grava "visto" a cada 30 s
export const PEDIDO_VALE_MS = 2 * 60 * 1000;     // pedido mais velho que isso não roda (PC ligado depois)
const VISTO_A_CADA_MS = 30 * 1000;               // poupa escrita no D1
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_JOGOS = 5000;
const MAX_CAPA = 300 * 1024;
const CAPAS_POR_VEZ = 40;
const MAX_FUNDO = 450 * 1024;
const FUNDOS_POR_VEZ = 6;
// Destaque = os 12 jogados por último e os favoritos (até 30 no total). Só eles levam fundo.
const DESTAQUE_SQL = `SELECT id FROM (
    SELECT id FROM (SELECT id FROM playhub_jogos WHERE pc_id = ?1 AND ultima_vez IS NOT NULL ORDER BY ultima_vez DESC LIMIT 12)
    UNION SELECT id FROM (SELECT id FROM playhub_jogos WHERE pc_id = ?1 AND favorito = 1 ORDER BY ultima_vez DESC LIMIT 18))`;

export async function hashChave(chave) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const texto = (v, n) => (v === null || v === undefined ? null : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) || null);
const dataOk = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

export async function maquina({ request, env, partes, metodo, json }) {
  const auth = request.headers.get('authorization') || '';
  const chave = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!/^ph_[A-Za-z0-9_-]{30,80}$/.test(chave)) return json({ erro: 'chave do PC ausente ou inválida' }, 401);
  const pc = await db(env).first(
    'SELECT id, usuario_id, nome, visto_em, jogando FROM playhub_pcs WHERE chave_hash = ? AND revogado_em IS NULL',
    await hashChave(chave));
  if (!pc) return json({ erro: 'Este PC foi desconectado ou a chave não existe. Gere uma nova na aba PC do Playhub.', revogado: true }, 401);
  if (metodo !== 'POST') return json({ erro: 'use POST' }, 405);

  const agora = new Date();
  const iso = agora.toISOString();
  const [rota, id, acao] = partes;
  const jogandoDe = (c) => (c && typeof c.jogando === 'string' && GUID.test(c.jogando) ? c.jogando.toLowerCase() : null);

  if (rota === 'oi') {
    const c = await request.json().catch(() => ({}));
    const p = c.playnite && typeof c.playnite === 'object' ? c.playnite : {};
    const playnite = { achado: !!p.achado, extensao: !!p.extensao, lista_em: dataOk(p.lista_em), aviso: texto(p.aviso, 200) };
    await db(env).run('UPDATE playhub_pcs SET visto_em = ?, versao = ?, playnite = ?, jogando = ? WHERE id = ?',
      iso, texto(c.versao, 20), JSON.stringify(playnite), jogandoDe(c), pc.id);
    return json({ ok: true, nome: pc.nome, versao_atual: AGENTE_VERSAO, intervalo_s: 8 });
  }

  if (rota === 'tchau') {
    // "visto" vai para o passado: a tela mostra desligado na hora, mas guarda quando saiu.
    await db(env).run('UPDATE playhub_pcs SET visto_em = ?, jogando = NULL WHERE id = ?', new Date(agora.getTime() - PC_ONLINE_MS).toISOString(), pc.id);
    return json({ ok: true });
  }

  if (rota === 'lista') {
    const c = await request.json().catch(() => null);
    if (!c || !Array.isArray(c.jogos)) return json({ erro: 'lista inválida' }, 400);
    if (c.jogos.length > MAX_JOGOS) return json({ erro: `mais de ${MAX_JOGOS} jogos` }, 413);
    const vistos = new Set();
    const jogos = [];
    for (const g of c.jogos) {
      if (!g || typeof g.id !== 'string' || !GUID.test(g.id)) continue;
      const pid = g.id.toLowerCase();
      if (vistos.has(pid)) continue;
      vistos.add(pid);
      const nome = texto(g.nome, 200);
      if (!nome) continue;
      jogos.push({ id: pid, nome, plataforma: texto(g.plataforma, 60), instalado: g.instalado ? 1 : 0, favorito: g.favorito ? 1 : 0,
        tempo_s: Math.max(0, Math.min(Number(g.tempo_s) || 0, 2e9)) | 0, ultima_vez: dataOk(g.ultima_vez), capa_marca: texto(g.capa_marca, 80),
        fundo_marca: texto(g.fundo_marca, 80) });
    }
    const lista = JSON.stringify(jogos);
    // Jogo que saiu do Playnite sai daqui, e a capa e o fundo dele saem do R2 junto.
    const sairam = await db(env).all(
      `SELECT id, capa_chave, fundo_chave FROM playhub_jogos WHERE pc_id = ?
         AND playnite_id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))`, pc.id, lista);
    const capasVelhas = sairam.flatMap((s) => [s.capa_chave, s.fundo_chave]).filter(Boolean);
    if (capasVelhas.length && temDeposito(env)) {
      for (let i = 0; i < capasVelhas.length; i += 1000) await env.ARQUIVOS.delete(capasVelhas.slice(i, i + 1000));
    }
    const stmts = [];
    if (sairam.length) {
      stmts.push([`UPDATE playhub_pedidos SET jogo_id = NULL WHERE pc_id = ? AND jogo_id IN (SELECT id FROM playhub_jogos WHERE pc_id = ?
                     AND playnite_id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?)))`, [pc.id, pc.id, lista]]);
      stmts.push([`DELETE FROM playhub_jogos WHERE pc_id = ? AND playnite_id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))`, [pc.id, lista]]);
    }
    // Um comando só para a lista inteira; linha igual não é regravada (poupa escrita no D1).
    // Capa com marca nova perde a chave antiga: o PC reenvia e o objeto do R2 é sobrescrito.
    stmts.push([`INSERT INTO playhub_jogos (usuario_id, pc_id, playnite_id, nome, plataforma, instalado, favorito, tempo_s, ultima_vez, capa_marca, fundo_marca, atualizado_em)
       SELECT ?, ?, json_extract(value, '$.id'), json_extract(value, '$.nome'), json_extract(value, '$.plataforma'),
              json_extract(value, '$.instalado'), json_extract(value, '$.favorito'), json_extract(value, '$.tempo_s'),
              json_extract(value, '$.ultima_vez'), json_extract(value, '$.capa_marca'), json_extract(value, '$.fundo_marca'), ?
         FROM json_each(?) WHERE true
       ON CONFLICT (pc_id, playnite_id) DO UPDATE SET
         nome = excluded.nome, plataforma = excluded.plataforma, instalado = excluded.instalado, favorito = excluded.favorito,
         tempo_s = excluded.tempo_s, ultima_vez = excluded.ultima_vez,
         capa_chave = CASE WHEN playhub_jogos.capa_marca IS excluded.capa_marca THEN playhub_jogos.capa_chave ELSE NULL END,
         capa_marca = excluded.capa_marca,
         fundo_chave = CASE WHEN playhub_jogos.fundo_marca IS excluded.fundo_marca THEN playhub_jogos.fundo_chave ELSE NULL END,
         fundo_marca = excluded.fundo_marca, atualizado_em = excluded.atualizado_em
       WHERE playhub_jogos.nome IS NOT excluded.nome OR playhub_jogos.plataforma IS NOT excluded.plataforma
          OR playhub_jogos.instalado IS NOT excluded.instalado OR playhub_jogos.favorito IS NOT excluded.favorito
          OR playhub_jogos.tempo_s IS NOT excluded.tempo_s OR playhub_jogos.ultima_vez IS NOT excluded.ultima_vez
          OR playhub_jogos.capa_marca IS NOT excluded.capa_marca OR playhub_jogos.fundo_marca IS NOT excluded.fundo_marca`, [pc.usuario_id, pc.id, iso, lista]]);
    stmts.push(['UPDATE playhub_pcs SET visto_em = ? WHERE id = ?', [iso, pc.id]]);
    await db(env).batch(stmts);
    const faltando = temDeposito(env) ? await db(env).all(
      `SELECT playnite_id FROM playhub_jogos WHERE pc_id = ? AND capa_marca IS NOT NULL AND capa_chave IS NULL
        ORDER BY ultima_vez DESC LIMIT ${CAPAS_POR_VEZ}`, pc.id) : [];
    const fundos = temDeposito(env) ? await db(env).all(
      `SELECT playnite_id FROM playhub_jogos WHERE pc_id = ?1 AND fundo_marca IS NOT NULL AND fundo_chave IS NULL
          AND id IN (${DESTAQUE_SQL}) ORDER BY ultima_vez DESC LIMIT ${FUNDOS_POR_VEZ}`, pc.id) : [];
    return json({ ok: true, jogos: jogos.length, sairam: sairam.length, capas_faltando: faltando.map((f) => f.playnite_id),
      fundos_faltando: fundos.map((f) => f.playnite_id) });
  }

  if (rota === 'capa' || rota === 'fundo') {
    // Capa (240 px) e fundo (arte larga, 1280 px): mesmo caminho, limite e chave próprios.
    const fundo = rota === 'fundo';
    const max = fundo ? MAX_FUNDO : MAX_CAPA;
    const pid = String(new URL(request.url).searchParams.get('id') || '').toLowerCase();
    if (!GUID.test(pid)) return json({ erro: 'id inválido' }, 400);
    if (!temDeposito(env)) return json({ erro: 'depósito de arquivos não ligado' }, 503);
    const tam = Number(request.headers.get('content-length') || 0);
    if (tam > max) return json({ erro: 'imagem grande demais' }, 413);
    const jogo = await db(env).first('SELECT id FROM playhub_jogos WHERE pc_id = ? AND playnite_id = ?', pc.id, pid);
    if (!jogo) return json({ erro: 'jogo não está na lista deste PC' }, 404);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > max) return json({ erro: 'imagem grande demais' }, 413);
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return json({ erro: 'a imagem precisa ser JPEG' }, 415);
    const chave = chaveDe(pc.usuario_id, 'playhub', pid + (fundo ? '-fundo.jpg' : '.jpg'));
    await arquivos(env).guardar(chave, bytes, { tipo: 'image/jpeg' });
    await db(env).run(`UPDATE playhub_jogos SET ${fundo ? 'fundo_chave' : 'capa_chave'} = ? WHERE id = ?`, chave, jogo.id);
    return json({ ok: true });
  }

  if (rota === 'proxima') {
    const c = await request.json().catch(() => ({}));
    const jogando = jogandoDe(c);
    const stmts = [];
    if (!pc.visto_em || agora.getTime() - Date.parse(pc.visto_em) > VISTO_A_CADA_MS || jogando !== (pc.jogando || null)) {
      stmts.push(['UPDATE playhub_pcs SET visto_em = ?, jogando = ? WHERE id = ?', [iso, jogando, pc.id]]);
    }
    const limite = new Date(agora.getTime() - PEDIDO_VALE_MS).toISOString();
    stmts.push(["UPDATE playhub_pedidos SET estado = 'vencido' WHERE pc_id = ? AND estado = 'pendente' AND criado_em <= ?", [pc.id, limite]]);
    // Pego e sem resposta há 2 min (o agente caiu no meio): encerra como falha.
    stmts.push(["UPDATE playhub_pedidos SET estado = 'falhou', erro = 'o PC não respondeu' WHERE pc_id = ? AND estado = 'pego' AND pego_em <= ?", [pc.id, limite]]);
    await db(env).batch(stmts);
    const p = await db(env).first(
      `SELECT d.id, d.tipo, j.playnite_id FROM playhub_pedidos d LEFT JOIN playhub_jogos j ON j.id = d.jogo_id
        WHERE d.pc_id = ? AND d.estado = 'pendente' ORDER BY d.id LIMIT 1`, pc.id);
    if (!p) return json({ pedido: null });
    if (p.tipo === 'abrir_jogo' && !p.playnite_id) {
      await db(env).run("UPDATE playhub_pedidos SET estado = 'falhou', erro = 'o jogo saiu da lista', feito_em = ? WHERE id = ?", iso, p.id);
      return json({ pedido: null });
    }
    const pego = await db(env).run("UPDATE playhub_pedidos SET estado = 'pego', pego_em = ? WHERE id = ? AND estado = 'pendente'", iso, p.id);
    if (!pego.meta.changes) return json({ pedido: null });
    return json({ pedido: { id: p.id, tipo: p.tipo, playnite_id: p.playnite_id || null } });
  }

  if (rota === 'pedidos' && id && (acao === 'feito' || acao === 'falhou')) {
    const c = await request.json().catch(() => ({}));
    const r = await db(env).run(
      "UPDATE playhub_pedidos SET estado = ?, erro = ?, feito_em = ? WHERE id = ? AND pc_id = ? AND estado = 'pego'",
      acao, acao === 'falhou' ? texto(c.erro, 300) || 'falhou no PC' : null, iso, Number(id), pc.id);
    return json({ ok: !!r.meta.changes });
  }

  return json({ erro: 'rota nao encontrada' }, 404);
}
