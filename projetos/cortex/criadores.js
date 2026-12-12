// projetos/cortex/criadores.js - criadores (10/12/2026; 11/12 unificado com o Elenco, pedido do dono).
// Todo mundo que aparece nas lives é um criador (streamer): hoje os cortes são de um, amanhã de
// outro. Cada criador tem UMA ficha:
//   - identidade: nome como sai no título, apelidos, erros da transcrição, quem é, personagem no RP,
//     foto do rosto (só para o dono) e até 2 amostras de voz (a IA reconhece quem fala);
//   - perfil de busca, usado quando os cortes forem das lives DELE: canal nas lives, nomes de busca,
//     hashtags fixas, servidor de RP, público. Sem canal, a live casa com a ficha pelo nome;
//   - link da live (12/12): o perfil das lives, que aparece nos créditos dos Shorts;
//   - foco: o público do canal do dono vem por este criador (o nome dele abre os títulos).
//   GET    /criadores            lista (sem as chaves do R2)
//   POST   /criadores            a ficha (só o nome é obrigatório)
//   PATCH  /criadores/:id        a ficha
//   DELETE /criadores/:id        apaga também a foto e as amostras do R2
//   foto, amostras de voz e vozes sem nome: elenco.js (rotasElenco)
// Autoria: Claude (Opus 5.5), Lab Hub, 10/12/2026 (unificado em 11/12/2026).
import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { arquivos, temDeposito } from '../../lib/arquivos.js';
import { limparHashtags } from './roteiro.js';
import { lerLinkLive } from './shorts.js';

const minusculas = (x, max, n) => [...new Set((Array.isArray(x) ? x : String(x || '').split(','))
  .map((t) => String(t).replace(/^#/, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, max)).filter(Boolean))].slice(0, n);
const textos = (x, max, n) => [...new Set((Array.isArray(x) ? x : String(x || '').split(','))
  .map((t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max)).filter(Boolean))].slice(0, n);
const limpo = (t, max) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max);
const lista = (x) => { try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

function lerFicha(c) {
  const nome = limpo(c.nome, 80);
  if (!nome) return { erro: 'Dê o nome do criador como deve sair no título.' };
  const baixo = nome.toLowerCase();
  const link = lerLinkLive(c.link_live);   // 12/12: perfil das lives (créditos dos Shorts)
  if (link === null) return { erro: 'O link da live não parece um endereço. Ex.: https://kick.com/nome' };
  return {
    link_live: link || null,
    nome,
    canais: JSON.stringify(minusculas(c.canais, 60, 10)),
    nomes_busca: JSON.stringify(minusculas(c.nomes_busca, 60, 25)),
    hashtags_base: JSON.stringify(limparHashtags(c.hashtags_base)),
    servidor_rp: limpo(c.servidor_rp, 60) || null,
    publico: String(c.publico || '').trim().slice(0, 1000) || null,
    apelidos: JSON.stringify(textos(c.apelidos, 40, 10).filter((a) => a.toLowerCase() !== baixo)),
    erros: JSON.stringify(minusculas(c.erros, 40, 10).filter((e) => e !== baixo)),
    quem_e: limpo(c.quem_e, 160) || null,
    personagem: limpo(c.personagem, 60) || null,
    foco: c.foco ? 1 : 0,
  };
}

export async function rotasCriadores({ request, env, data, u, id, metodo, json, agora }) {
  const CAMPOS = ['nome', 'link_live', 'canais', 'nomes_busca', 'hashtags_base', 'servidor_rp', 'publico', 'apelidos', 'erros', 'quem_e', 'personagem', 'foco'];
  if (!id && metodo === 'GET') {
    const l = await db(env).all('SELECT * FROM cortex_criadores WHERE usuario_id = ? ORDER BY foco DESC, nome', u.id);
    for (const p of l) {
      for (const k of ['canais', 'nomes_busca', 'hashtags_base', 'apelidos', 'erros']) p[k] = lista(p[k]);
      p.amostras = lista(p.amostras).map((a) => ({ s: a.s, corte_id: a.corte_id, em: a.em }));   // a chave não sai do servidor
      p.tem_foto = !!p.foto_chave; delete p.foto_chave;
    }
    return json({ criadores: l, deposito: temDeposito(env) });
  }
  if (!id && metodo === 'POST') {
    const P = lerFicha(await request.json().catch(() => ({})));
    if (P.erro) return json({ erro: P.erro }, 400);
    const ja = await db(env).first('SELECT nome FROM cortex_criadores WHERE usuario_id = ? AND nome = ? COLLATE NOCASE', u.id, P.nome);
    if (ja) return json({ erro: `${ja.nome} já está em Criadores.` }, 409);
    const r = await db(env).run(`INSERT INTO cortex_criadores (usuario_id, ${CAMPOS.join(', ')}, amostras, criado_em, atualizado_em)
      VALUES (?, ${CAMPOS.map(() => '?').join(', ')}, '[]', ?, ?)`, u.id, ...CAMPOS.map((k) => P[k]), agora, agora);
    await auditar(env, { quem: u.email, acao: 'criar', entidade: 'cortex_criadores', entidade_id: r.meta.last_row_id, depois: { nome: P.nome, foco: P.foco }, ip: data.ip });
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  const atual = id && await db(env).first('SELECT * FROM cortex_criadores WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!atual) return json({ erro: 'criador não encontrado' }, 404);
  if (metodo === 'PATCH') {
    const P = lerFicha(await request.json().catch(() => ({})));
    if (P.erro) return json({ erro: P.erro }, 400);
    const ja = await db(env).first('SELECT nome FROM cortex_criadores WHERE usuario_id = ? AND nome = ? COLLATE NOCASE AND id <> ?', u.id, P.nome, atual.id);
    if (ja) return json({ erro: `${ja.nome} já está em Criadores.` }, 409);
    await db(env).run(`UPDATE cortex_criadores SET ${CAMPOS.map((k) => k + ' = ?').join(', ')}, atualizado_em = ? WHERE id = ?`,
      ...CAMPOS.map((k) => P[k]), agora, atual.id);
    await auditar(env, { quem: u.email, acao: 'editar', entidade: 'cortex_criadores', entidade_id: atual.id,
      antes: { nome: atual.nome, foco: atual.foco }, depois: { nome: P.nome, foco: P.foco }, ip: data.ip });
    return json({ ok: true });
  }
  if (metodo === 'DELETE') {
    // apagou a ficha, apaga a foto e as amostras na mesma ação (regra da base)
    if (temDeposito(env)) {
      for (const a of lista(atual.amostras)) await arquivos(env).apagar(a.chave);
      await arquivos(env).apagar(atual.foto_chave);
    }
    await db(env).run('DELETE FROM cortex_criadores WHERE id = ?', atual.id);
    await auditar(env, { quem: u.email, acao: 'excluir', entidade: 'cortex_criadores', entidade_id: atual.id,
      antes: { nome: atual.nome, amostras: lista(atual.amostras).length, foto: !!atual.foto_chave }, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'método não permitido' }, 405);
}
