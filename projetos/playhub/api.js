// projetos/playhub/api.js - rotas da TELA do Playhub (com sessão do dono).
// Chega aqui tudo que for /api/p/playhub/<resto>, já com sessão conferida pela porta única
// (functions/api/[[path]].js). As rotas do PC (sem sessão, com a chave dele) ficam em
// maquina.js e respondem em /api/p/playhub/maquina/...
//
//   GET    /resumo              PCs (ligado, Playnite, jogo aberto) e total de jogos
//   GET    /jogos               a biblioteca inteira (a tela filtra e ordena)
//   GET    /capa/:id            capa reduzida do jogo (R2)
//   GET    /fundo/:id           arte larga do jogo de destaque (R2), para o topo e a janela do jogo
//   POST   /pedidos             { tipo: abrir_jogo|tela_cheia|atualizar_lista, jogo_id?, pc_id?, origem? }
//   GET    /pedidos/:id         como está o pedido (a tela acompanha até o PC responder)
//   GET    /pcs                 PCs conectados
//   POST   /pcs                 { nome } -> chave do PC (mostrada UMA vez; o banco guarda o hash)
//   DELETE /pcs/:id             desconecta (revoga a chave; jogos e pedidos dele saem da lista)
//
// Regras da ficha (29/12): nenhuma senha ou passe de plataforma passa por aqui; o PC só
// executa a lista fechada de pedidos; pedido com mais de 2 min não roda mais.
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { arquivos, temDeposito } from '../../lib/arquivos.js';
import { hashChave, AGENTE_VERSAO, PC_ONLINE_MS, PEDIDO_VALE_MS } from './maquina.js';

export { maquina } from './maquina.js';

const TIPOS = ['abrir_jogo', 'tela_cheia', 'atualizar_lista'];

export async function rotas({ request, env, data, u, partes, metodo, json }) {
  const [rota, id] = partes;
  const agora = new Date();
  const iso = agora.toISOString();

  if (rota === 'ping' && metodo === 'GET') return json({ ok: true, projeto: 'playhub' });

  if (rota === 'resumo' && metodo === 'GET') {
    const pcs = await listarPcs(env, u.id);
    const t = await db(env).first(
      'SELECT COUNT(*) AS total, SUM(instalado) AS instalados FROM playhub_jogos WHERE usuario_id = ?', u.id);
    return json({ pcs, jogos: { total: t.total || 0, instalados: t.instalados || 0 }, versao_atual: AGENTE_VERSAO });
  }

  if (rota === 'jogos' && metodo === 'GET' && !id) {
    const jogos = await db(env).all(
      `SELECT j.id, j.pc_id, j.nome, j.plataforma, j.instalado, j.favorito, j.tempo_s, j.ultima_vez,
              j.capa_chave IS NOT NULL AS tem_capa, j.fundo_chave IS NOT NULL AS tem_fundo
         FROM playhub_jogos j JOIN playhub_pcs p ON p.id = j.pc_id AND p.revogado_em IS NULL
        WHERE j.usuario_id = ? ORDER BY j.nome COLLATE NOCASE LIMIT 5000`, u.id);
    return json({ jogos });
  }

  if ((rota === 'capa' || rota === 'fundo') && metodo === 'GET') {
    const col = rota === 'fundo' ? 'fundo_chave' : 'capa_chave';
    const j = await db(env).first(`SELECT ${col} AS chave FROM playhub_jogos WHERE id = ? AND usuario_id = ?`, Number(id), u.id);
    if (!j || !j.chave || !temDeposito(env)) return json({ erro: 'sem imagem' }, 404);
    const obj = await arquivos(env).ler(j.chave);
    if (!obj) return json({ erro: 'sem imagem' }, 404);
    return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
  }

  if (rota === 'pedidos' && metodo === 'POST' && !id) {
    const corpo = await request.json().catch(() => ({}));
    const tipo = String(corpo.tipo || '');
    if (!TIPOS.includes(tipo)) return json({ erro: 'pedido desconhecido' }, 400);
    const origem = corpo.origem === 'jean' ? 'jean' : 'tela';
    let jogo = null, pcId = Number(corpo.pc_id) || null;
    if (tipo === 'abrir_jogo') {
      jogo = await db(env).first(
        'SELECT id, pc_id, nome, instalado FROM playhub_jogos WHERE id = ? AND usuario_id = ?', Number(corpo.jogo_id), u.id);
      if (!jogo) return json({ erro: 'Jogo não encontrado na biblioteca.' }, 404);
      if (!jogo.instalado) return json({ erro: `${jogo.nome} não está instalado no PC. Instalar pelo Playhub chega na etapa 2; por enquanto, instale pelo Playnite.` }, 409);
      pcId = jogo.pc_id;
    }
    const pcs = await listarPcs(env, u.id);
    const pc = pcId ? pcs.find((p) => p.id === pcId) : pcs.find((p) => p.online);
    if (!pc) return json({ erro: pcs.length ? 'O PC está desligado (ou o agente do Playhub não está rodando).' : 'Nenhum PC conectado. Conecte o PC de casa na aba PC.' }, 409);
    if (!pc.online) return json({ erro: `O PC ${pc.nome} está desligado (ou o agente do Playhub não está rodando).` }, 409);
    // Um pedido igual ainda esperando (dois toques, ou a Jean e a tela juntas) não vira dois.
    const igual = await db(env).first(
      `SELECT id FROM playhub_pedidos WHERE pc_id = ? AND tipo = ? AND COALESCE(jogo_id, 0) = ? AND estado IN ('pendente', 'pego') AND criado_em > ?`,
      pc.id, tipo, jogo ? jogo.id : 0, new Date(agora.getTime() - PEDIDO_VALE_MS).toISOString());
    if (igual) return json({ ok: true, id: igual.id, repetido: true, pc: pc.nome, jogo: jogo && jogo.nome });
    const r = await db(env).run(
      'INSERT INTO playhub_pedidos (usuario_id, pc_id, tipo, jogo_id, origem, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
      u.id, pc.id, tipo, jogo ? jogo.id : null, origem, iso);
    await auditar(env, { quem: u.email, acao: 'pedido-' + tipo, entidade: 'playhub_pedidos', entidade_id: r.meta.last_row_id,
      depois: { pc: pc.nome, jogo: jogo && jogo.nome, origem }, ip: data.ip });
    return json({ ok: true, id: r.meta.last_row_id, pc: pc.nome, jogo: jogo && jogo.nome }, 201);
  }

  if (rota === 'pedidos' && metodo === 'GET' && id) {
    const p = await db(env).first(
      `SELECT d.id, d.tipo, d.estado, d.erro, d.criado_em, d.feito_em, j.nome AS jogo
         FROM playhub_pedidos d LEFT JOIN playhub_jogos j ON j.id = d.jogo_id
        WHERE d.id = ? AND d.usuario_id = ?`, Number(id), u.id);
    if (!p) return json({ erro: 'pedido não encontrado' }, 404);
    // Ninguém pegou a tempo: o PC não vai mais rodar este (ver maquina.js /proxima).
    if (p.estado === 'pendente' && agora.getTime() - Date.parse(p.criado_em) > PEDIDO_VALE_MS) p.estado = 'vencido';
    return json({ pedido: p });
  }

  if (rota === 'pcs') return await rotasPcs({ request, env, data, u, id, metodo, json, iso });

  return json({ erro: 'rota nao encontrada', projeto: 'playhub' }, 404);
}

export async function listarPcs(env, usuarioId) {
  const lista = await db(env).all(
    `SELECT p.id, p.nome, p.visto_em, p.versao, p.playnite, p.criado_em,
            (SELECT j.nome FROM playhub_jogos j WHERE j.pc_id = p.id AND j.playnite_id = p.jogando) AS jogando,
            (SELECT COUNT(*) FROM playhub_jogos j WHERE j.pc_id = p.id) AS jogos
       FROM playhub_pcs p WHERE p.usuario_id = ? AND p.revogado_em IS NULL ORDER BY p.id`, usuarioId);
  const agora = Date.now();
  return lista.map((p) => {
    let playnite = {};
    try { playnite = JSON.parse(p.playnite || '{}') || {}; } catch { /* */ }
    const online = !!p.visto_em && agora - Date.parse(p.visto_em) < PC_ONLINE_MS;
    return { id: p.id, nome: p.nome, online, visto_em: p.visto_em, versao: p.versao, desatualizado: !!p.versao && p.versao !== AGENTE_VERSAO,
      playnite: { achado: !!playnite.achado, extensao: !!playnite.extensao, lista_em: playnite.lista_em || null, aviso: playnite.aviso || null },
      jogando: online ? p.jogando : null, jogos: p.jogos, criado_em: p.criado_em };
  });
}

async function rotasPcs({ request, env, data, u, id, metodo, json, iso }) {
  if (!id && metodo === 'GET') return json({ pcs: await listarPcs(env, u.id), versao_atual: AGENTE_VERSAO });

  if (!id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const nome = String(corpo.nome || '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 40);
    if (!nome) return json({ erro: 'Dê um nome ao PC (ex.: CASA).' }, 400);
    const repetido = await db(env).first(
      'SELECT id FROM playhub_pcs WHERE usuario_id = ? AND nome = ? AND revogado_em IS NULL', u.id, nome);
    if (repetido) return json({ erro: 'Já existe um PC com esse nome. Desconecte o antigo ou use outro nome.' }, 409);
    // A chave nasce aqui, vai UMA vez para a tela do dono e o banco guarda só o hash.
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const chave = 'ph_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const r = await db(env).run('INSERT INTO playhub_pcs (usuario_id, nome, chave_hash, criado_em) VALUES (?, ?, ?, ?)',
      u.id, nome, await hashChave(chave), iso);
    await auditar(env, { quem: u.email, acao: 'conectar-pc', entidade: 'playhub_pcs', entidade_id: r.meta.last_row_id, depois: { nome }, ip: data.ip });
    return json({ ok: true, id: r.meta.last_row_id, nome, chave }, 201);
  }

  const pc = id && await db(env).first(
    'SELECT id, nome FROM playhub_pcs WHERE id = ? AND usuario_id = ? AND revogado_em IS NULL', Number(id), u.id);
  if (!pc) return json({ erro: 'PC não encontrado' }, 404);

  if (metodo === 'DELETE') {
    // Revoga a chave (a linha fica, para o histórico). A lista de jogos desse PC sai, com as
    // capas: o banco manda no ciclo de vida, então o objeto do R2 sai junto.
    const imgs = await db(env).all('SELECT capa_chave, fundo_chave FROM playhub_jogos WHERE pc_id = ? AND (capa_chave IS NOT NULL OR fundo_chave IS NOT NULL)', pc.id);
    const capas = imgs.flatMap((c) => [c.capa_chave, c.fundo_chave]).filter(Boolean);
    if (capas.length && temDeposito(env)) {
      const dep = env.ARQUIVOS;
      for (let i = 0; i < capas.length; i += 1000) await dep.delete(capas.slice(i, i + 1000));
    }
    await db(env).batch([
      ['UPDATE playhub_pcs SET revogado_em = ?, jogando = NULL WHERE id = ?', [iso, pc.id]],
      ["UPDATE playhub_pedidos SET estado = 'vencido' WHERE pc_id = ? AND estado IN ('pendente', 'pego')", [pc.id]],
      ['UPDATE playhub_pedidos SET jogo_id = NULL WHERE pc_id = ?', [pc.id]],
      ['DELETE FROM playhub_jogos WHERE pc_id = ?', [pc.id]],
    ]);
    await auditar(env, { quem: u.email, acao: 'desconectar-pc', entidade: 'playhub_pcs', entidade_id: pc.id, antes: { nome: pc.nome, capas: capas.length }, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'rota nao encontrada' }, 404);
}
