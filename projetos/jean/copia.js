// projetos/jean/copia.js - cópia de segurança da Jean (pedido do dono em 28/12/2026: ter os
// dados guardados fora da nuvem). Lab Hub, Claude (Opus 5.5), 28/12/2026.
//
// GET /api/p/jean/copia -> um arquivo .json com memórias, notas, tarefas, caderno, listas,
// lembretes ativos, rotinas, datas, hábitos, cenas, cardápio e o Financeiro inteiro. Só leitura; nada muda no banco.
// Fica de fora: senhas, tokens (Google, Telegram, Casa), chaves Pix (só banco e tipo) e as
// conversas (muitas linhas; leitura cara no plano grátis do D1).

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { hojeBR } from './financeiro.js';

const LIMITE = 20000; // linhas por tabela: só para não estourar a leitura num banco gigante

export async function rotaCopia({ request, env, u, json }) {
  const q = (sql, ...a) => db(env).all(sql + ' LIMIT ' + LIMITE, ...a);
  const cfg = async (chave) => {
    const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chave);
    if (!l) return null;
    try { return JSON.parse(l.valor); } catch { return l.valor; }
  };
  const dados = {
    sobre: 'Cópia de segurança da Jean (Lab Hub). Sem senhas, tokens nem chaves Pix. Dinheiro em centavos.',
    gerada_em: new Date().toISOString(),
    memorias: await q('SELECT * FROM jean_memorias WHERE usuario_id = ? ORDER BY id', u.id),
    notas: await q('SELECT * FROM jean_notas WHERE usuario_id = ? ORDER BY id', u.id),
    tarefas: await q('SELECT * FROM jean_tarefas WHERE usuario_id = ? ORDER BY id', u.id),
    caderno: await q('SELECT * FROM jean_caderno WHERE usuario_id = ? ORDER BY id', u.id),
    listas: await q('SELECT * FROM jean_listas_itens WHERE usuario_id = ? ORDER BY lista, id', u.id),
    lembretes_ativos: await q("SELECT * FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo' ORDER BY quando", u.id),
    rotinas: await q('SELECT * FROM jean_rotinas WHERE usuario_id = ? ORDER BY id', u.id),
    // 28/12: dia a dia e cenas (o ponto da casa da presença NÃO entra)
    datas: await q('SELECT * FROM jean_datas WHERE usuario_id = ? ORDER BY data', u.id),
    habitos: await q('SELECT * FROM jean_habitos WHERE usuario_id = ? ORDER BY id', u.id),
    habitos_dias: await q('SELECT d.* FROM jean_habitos_dias d JOIN jean_habitos h ON h.id = d.habito_id WHERE h.usuario_id = ? ORDER BY d.habito_id, d.dia', u.id),
    rotinas_feitas: await q('SELECT * FROM jean_rotina_vezes WHERE usuario_id = ? ORDER BY dia', u.id),
    cenas: await q('SELECT id, nome, passos, criada_em FROM jean_cenas WHERE usuario_id = ? ORDER BY nome', u.id),
    cardapio: await cfg('cardapio:' + u.id),
    // 29/12: treinos
    treinos: {
      perfil: await q('SELECT * FROM jean_treino_perfil WHERE usuario_id = ?', u.id),
      planos: await q('SELECT * FROM jean_treino_plano WHERE usuario_id = ? ORDER BY id', u.id),
      sessoes: await q('SELECT * FROM jean_treino_sessoes WHERE usuario_id = ? ORDER BY dia, id', u.id),
      peso: await q('SELECT * FROM jean_treino_peso WHERE usuario_id = ? ORDER BY dia', u.id),
    },
    financeiro: {
      itens: await q('SELECT * FROM jean_fin_itens WHERE usuario_id = ? ORDER BY ordem, id', u.id),
      valores: await q('SELECT v.* FROM jean_fin_valores v JOIN jean_fin_itens i ON i.id = v.item_id WHERE i.usuario_id = ? ORDER BY v.item_id, v.mes', u.id),
      gastos: await q('SELECT * FROM jean_fin_gastos WHERE usuario_id = ? ORDER BY data, id', u.id),
      parcelados: await q('SELECT * FROM jean_fin_parcelados WHERE usuario_id = ? ORDER BY id', u.id),
      combinados: await q('SELECT * FROM jean_fin_combinados WHERE usuario_id = ? ORDER BY id', u.id),
      assinaturas: await q('SELECT * FROM jean_fin_assinaturas WHERE usuario_id = ? ORDER BY id', u.id),
      guardei: await q('SELECT * FROM jean_fin_depositos WHERE usuario_id = ? ORDER BY data, id', u.id),
      chaves_pix: await q('SELECT banco, tipo_chave FROM jean_fin_pix WHERE usuario_id = ? ORDER BY ordem, id', u.id),
      ajustes: {
        mes_aberto: await cfg('fin_mes_aberto:' + u.id), meta: await cfg('fin_meta:' + u.id),
        avisos: await cfg('fin_avisos:' + u.id),
      },
    },
  };
  const linhas = Object.values(dados).concat(Object.values(dados.financeiro), Object.values(dados.treinos)).filter(Array.isArray).reduce((s, l) => s + l.length, 0);
  await auditar(env, { quem: u.email, acao: 'jean-copia', entidade: 'jean', entidade_id: null, depois: { linhas }, ip: request.headers.get('cf-connecting-ip') || null });
  return new Response(JSON.stringify(dados, null, 1), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="jean-copia-${hojeBR()}.json"`,
      'cache-control': 'no-store',
    },
  });
}
