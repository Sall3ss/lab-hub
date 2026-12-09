// app/rotas/pessoas.js - o dono cria e controla quem entra no Lab Hub e em quais projetos.
//
// Pedido do dono (09/12/2026): um amigo vai usar o Cortex com o próprio usuário, sem ver o hub
// nem os outros projetos. Só o ADMINISTRADOR chega aqui (trava na porta única e de novo abaixo).
//
//   GET    /api/pessoas                 lista + projetos que dá para liberar
//   POST   /api/pessoas                 { nome, login, projetos } -> cria com senha provisória
//   PATCH  /api/pessoas/:id             { projetos?, ativo? }      -> libera/tira projetos, desativa/reativa
//   POST   /api/pessoas/:id/senha                                  -> nova senha provisória (derruba as sessões)
//
// A senha provisória é sorteada AQUI (no servidor, na hora) e volta UMA vez para a tela do dono,
// que a entrega à pessoa; o banco guarda só o hash, e no primeiro acesso a pessoa é obrigada a
// definir nome, e-mail e senha própria (o mesmo fluxo do administrador inicial).
// Ninguém é apagado: "desativar" corta o acesso e mantém os dados (cortes, PCs) intactos.
//
// Autoria: Claude (Opus 5.5), Lab Hub, 09/12/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { hashSenha, administra, encerrarSessoesDe } from '../../lib/auth.js';
import { PROJETOS } from '../../projetos/registro.js';

// Projetos que podem ser liberados para quem não é administrador. A Jean fica de fora de
// propósito: ela lê as fichas de todos os projetos e as memórias do dono.
const LIBERAVEIS = { cortex: 'Cortex' };

export async function projetosDe(env, usuarioId) {
  const r = await db(env).first('SELECT projetos FROM usuarios WHERE id = ?', usuarioId);
  let l = [];
  try { l = JSON.parse((r && r.projetos) || '[]'); } catch { l = []; }
  return Array.isArray(l) ? l.filter((p) => LIBERAVEIS[p] && PROJETOS[p]) : [];
}

function lerProjetos(x) {
  return [...new Set((Array.isArray(x) ? x : []).map(String))].filter((p) => LIBERAVEIS[p]);
}

// 12 caracteres sem os que se confundem (0/O, 1/l/I), sorteados com crypto.
function senhaProvisoria() {
  const alfa = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => alfa[x % alfa.length]).join('');
}

export async function rotasPessoas({ request, env, data, u, partes, metodo, json }) {
  if (!administra(u)) return json({ erro: 'sem permissão' }, 403);
  const id = partes[1] ? Number(partes[1]) : null;
  const agora = new Date().toISOString();

  if (!id && metodo === 'GET') {
    const pessoas = await db(env).all(
      `SELECT id, nome, email AS login, perfil, ativo, senha_provisoria, projetos, criado_em, ultimo_acesso FROM usuarios ORDER BY id`);
    for (const p of pessoas) { try { p.projetos = JSON.parse(p.projetos || '[]'); } catch { p.projetos = []; } }
    return json({ pessoas, liberaveis: LIBERAVEIS, eu: u.id });
  }

  if (!id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const nome = String(corpo.nome || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 80);
    const login = String(corpo.login || '').trim().toLowerCase();
    const projetos = lerProjetos(corpo.projetos);
    if (!nome) return json({ erro: 'Informe o nome da pessoa.' }, 400);
    if (!/^[a-z0-9._@+-]{3,80}$/.test(login)) return json({ erro: 'Login: de 3 a 80 letras minúsculas, números ou . _ @ + - (pode ser o e-mail dela).' }, 400);
    if (!projetos.length) return json({ erro: 'Libere pelo menos um projeto.' }, 400);
    if (await db(env).first('SELECT id FROM usuarios WHERE email = ?', login)) return json({ erro: 'Já existe alguém com esse login.' }, 409);
    const senha = senhaProvisoria();
    const r = await db(env).run(
      `INSERT INTO usuarios (email, senha_hash, nome, perfil, ativo, senha_provisoria, projetos, criado_em, atualizado_em)
       VALUES (?, ?, ?, 'usuario', 1, 1, ?, ?, ?)`,
      login, await hashSenha(senha), nome, JSON.stringify(projetos), agora, agora);
    const novo = r.meta.last_row_id;
    await auditar(env, { quem: u.email, acao: 'criar-pessoa', entidade: 'usuarios', entidade_id: novo,
      depois: { nome, login, projetos }, ip: data.ip });
    // A senha volta só nesta resposta (o banco tem o hash): a tela mostra uma vez para o dono entregar.
    return json({ ok: true, id: novo, login, senha_provisoria: senha }, 201);
  }

  if (!id) return json({ erro: 'rota nao encontrada' }, 404);
  const alvo = await db(env).first('SELECT id, nome, email, perfil, ativo, projetos FROM usuarios WHERE id = ?', id);
  if (!alvo) return json({ erro: 'pessoa não encontrada' }, 404);
  if (alvo.id === u.id || alvo.perfil === 'administrador') return json({ erro: 'O administrador não muda por aqui.' }, 400);

  if (metodo === 'PATCH' && !partes[2]) {
    const corpo = await request.json().catch(() => ({}));
    const antes = { ativo: alvo.ativo, projetos: alvo.projetos };
    const projetos = corpo.projetos !== undefined ? lerProjetos(corpo.projetos) : null;
    const ativo = corpo.ativo !== undefined ? (corpo.ativo ? 1 : 0) : alvo.ativo;
    await db(env).run('UPDATE usuarios SET projetos = COALESCE(?, projetos), ativo = ?, atualizado_em = ? WHERE id = ?',
      projetos ? JSON.stringify(projetos) : null, ativo, agora, id);
    if (!ativo) await encerrarSessoesDe(env, id);                // desativou: sai na hora de onde estiver
    await auditar(env, { quem: u.email, acao: 'editar-pessoa', entidade: 'usuarios', entidade_id: id,
      antes, depois: { ativo, projetos: projetos || undefined }, ip: data.ip });
    return json({ ok: true });
  }

  if (metodo === 'POST' && partes[2] === 'senha') {
    const senha = senhaProvisoria();
    await db(env).run('UPDATE usuarios SET senha_hash = ?, senha_provisoria = 1, atualizado_em = ? WHERE id = ?', await hashSenha(senha), agora, id);
    await encerrarSessoesDe(env, id);
    await auditar(env, { quem: u.email, acao: 'nova-senha-provisoria', entidade: 'usuarios', entidade_id: id, ip: data.ip });
    return json({ ok: true, login: alvo.email, senha_provisoria: senha });
  }

  return json({ erro: 'rota nao encontrada' }, 404);
}
