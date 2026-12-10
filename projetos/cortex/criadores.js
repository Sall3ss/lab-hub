// projetos/cortex/criadores.js - perfis de criador (10/12/2026, pedido do dono).
// Cada live é de um criador (LOUD Coringa e outros); o perfil dá à IA a identidade de busca, as
// hashtags fixas, o servidor de RP e o que o público dele gosta, para títulos/hashtags/tags no
// padrão do nicho DAQUELE criador. Casa com a live pelo canal (cortex_videos.canal). Por dono.
//   GET    /criadores            lista
//   POST   /criadores            { nome, canais, nomes_busca, hashtags_base, servidor_rp, publico }
//   PATCH  /criadores/:id        os mesmos campos
//   DELETE /criadores/:id
// Autoria: Claude (Opus 5.5), Lab Hub, 10/12/2026.
import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { limparHashtags } from './roteiro.js';

const listaTexto = (x, max, n) => [...new Set((Array.isArray(x) ? x : String(x || '').split(','))
  .map((t) => String(t).replace(/^#/, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, max)).filter(Boolean))].slice(0, n);

function lerPerfil(c) {
  const nome = String(c.nome || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!nome) return { erro: 'Dê o nome do criador.' };
  const canais = listaTexto(c.canais, 60, 10);
  if (!canais.length) return { erro: 'Informe como o canal aparece nas lives (ex.: coringa).' };
  return {
    nome, canais: JSON.stringify(canais),
    nomes_busca: JSON.stringify(listaTexto(c.nomes_busca, 60, 25)),
    hashtags_base: JSON.stringify(limparHashtags(c.hashtags_base)),
    servidor_rp: String(c.servidor_rp || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null,
    publico: String(c.publico || '').trim().slice(0, 1000) || null,
  };
}

export async function rotasCriadores({ request, env, data, u, id, metodo, json, agora }) {
  const CAMPOS = ['nome', 'canais', 'nomes_busca', 'hashtags_base', 'servidor_rp', 'publico'];
  if (!id && metodo === 'GET') {
    const lista = await db(env).all('SELECT * FROM cortex_criadores WHERE usuario_id = ? ORDER BY nome', u.id);
    for (const p of lista) for (const k of ['canais', 'nomes_busca', 'hashtags_base']) { try { p[k] = JSON.parse(p[k] || '[]'); } catch { p[k] = []; } }
    return json({ criadores: lista });
  }
  if (!id && metodo === 'POST') {
    const P = lerPerfil(await request.json().catch(() => ({})));
    if (P.erro) return json({ erro: P.erro }, 400);
    const r = await db(env).run(`INSERT INTO cortex_criadores (usuario_id, ${CAMPOS.join(', ')}, criado_em, atualizado_em)
      VALUES (?, ${CAMPOS.map(() => '?').join(', ')}, ?, ?)`, u.id, ...CAMPOS.map((k) => P[k]), agora, agora);
    await auditar(env, { quem: u.email, acao: 'criar', entidade: 'cortex_criadores', entidade_id: r.meta.last_row_id, depois: { nome: P.nome }, ip: data.ip });
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  const atual = id && await db(env).first('SELECT * FROM cortex_criadores WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!atual) return json({ erro: 'perfil não encontrado' }, 404);
  if (metodo === 'PATCH') {
    const P = lerPerfil(await request.json().catch(() => ({})));
    if (P.erro) return json({ erro: P.erro }, 400);
    await db(env).run(`UPDATE cortex_criadores SET ${CAMPOS.map((k) => k + ' = ?').join(', ')}, atualizado_em = ? WHERE id = ?`,
      ...CAMPOS.map((k) => P[k]), agora, atual.id);
    await auditar(env, { quem: u.email, acao: 'editar', entidade: 'cortex_criadores', entidade_id: atual.id, antes: { nome: atual.nome }, depois: { nome: P.nome }, ip: data.ip });
    return json({ ok: true });
  }
  if (metodo === 'DELETE') {
    await db(env).run('DELETE FROM cortex_criadores WHERE id = ?', atual.id);
    await auditar(env, { quem: u.email, acao: 'excluir', entidade: 'cortex_criadores', entidade_id: atual.id, antes: { nome: atual.nome }, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'método não permitido' }, 405);
}
