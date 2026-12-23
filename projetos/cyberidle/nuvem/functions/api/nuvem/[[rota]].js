// Cyberidle - salvamento na nuvem (Cloudflare Pages Functions + D1 do Lab Hub).
//
// Publicado junto com o jogo no projeto Pages `cyberidle-game` (ver deploy.yml). Roda na
// Cloudflare, nunca na VPS. Cada requisição é pequena (uma consulta e um SHA-256) para caber
// no limite de CPU do plano grátis: a parte pesada da senha (PBKDF2) é feita no navegador.
//
// Rotas (todas JSON):
//   POST /api/nuvem/registrar  { usuario, chave }        -> { token, usuario }
//   POST /api/nuvem/entrar     { usuario, chave }        -> { token, usuario }
//   POST /api/nuvem/sair                                 -> { ok }
//   GET  /api/nuvem/save                                 -> { versao, atualizadoEm, dados }
//   PUT  /api/nuvem/save       { versaoBase, dados }     -> { versao } | 409 { versao }
//   GET  /api/nuvem/placar?tipo=fase|colecao|chefes      -> { lista, voce, total }  (aberto; com
//                              token, `voce` traz o lugar da conta, mesmo fora do placar)
//
// Tabelas: migrations/0002_cyberidle_nuvem.sql e 0055_cyberidle_placar.sql (prefixo cyberidle_).
// Autoria: Claude (Opus 5.5), 26/10/2026.
// 22/12/2026: saíram as rotas de ranking, mercado e entregas do jogo antigo (estilo Tibia),
// a pedido do dono; guardadas na tag arquivo/cyberidle-tibia. As tabelas 0003 ficam (vazias).
// 22/12/2026 (etapa 4): placar novo, calculado aqui a partir do save a cada PUT. Claude (Opus 5.5).
// 22/12/2026 (etapa 5): placar pela fase recorde (o renascimento zera a fase da volta).

const USUARIO = /^[a-zA-Z0-9_-]{3,20}$/;

const CHAVE = /^[0-9a-f]{64}$/;
const SESSAO_DIAS = 60;
const SAVE_MAX = 1_800_000; // D1 aceita até ~2 MB por valor

// ---- Placar (etapa 4) -------------------------------------------------------------------
// O jogo roda no navegador, então o save pode ser editado por quem quiser. A nuvem não impede
// isso (o save é do jogador), mas só põe no placar público números que fecham:
//   - com o tempo de conta (ninguém passa da fase 60 + 60 por hora de conta; folga sobre o
//     ritmo medido de um jogador ávido, ~45 fases na primeira hora);
//   - com o próprio save (cada forma da coleção existe e aparece num distrito já alcançado, e
//     formas + cópias + evoluções não somam mais hacks do que o save diz ter feito).
// Espelha dados.js do jogo (site/js/dados.js): se mudar lá distritos, formas ou cópias para
// evoluir, mude aqui também.
const CLASSES_JOGO = ['samurai', 'monk', 'gunslinger', 'netrunner', 'biohacker'];
const FORMAS_DISTRITO = [
  ['inseto', 'bolha', 'ciborgue', 'mech'],
  ['bolha', 'fera', 'esqueleto'],
  ['holograma', 'ciborgue', 'mech', 'tita'],
  ['esqueleto', 'daemon', 'holograma'],
  ['daemon', 'mech', 'tita'],
];
const COPIAS_GASTAS = [0, 0, 5, 25]; // por estágio: 5 cópias para o 2, mais 20 para o 3
const LIMITE = { fase: [60, 60], chefes: [10, 300], hacks: [40, 1000] }; // [base, por hora de conta]
const PLACAR_TAMANHO = 50;
const ORDEM = {
  fase: 'fase_max DESC, fase_em ASC',
  colecao: 'estagios DESC, colecao DESC, fase_em ASC',
  chefes: 'chefes DESC, fase_em ASC',
};
// "Quem fica na frente de mim" para achar o lugar da conta sem ler o placar inteiro.
const NA_FRENTE = {
  fase: ['fase_max > ? OR (fase_max = ? AND fase_em < ?)', (e) => [e.fase_max, e.fase_max, e.fase_em]],
  colecao: ['estagios > ? OR (estagios = ? AND (colecao > ? OR (colecao = ? AND fase_em < ?)))',
    (e) => [e.estagios, e.estagios, e.colecao, e.colecao, e.fase_em]],
  chefes: ['chefes > ? OR (chefes = ? AND fase_em < ?)', (e) => [e.chefes, e.chefes, e.fase_em]],
};

const inteiro = (v, max = 1e9) => Number.isInteger(v) && v >= 0 && v <= max;

/** Lê o save e devolve os números do placar, ou null se o texto nem é um save do jogo. */
function numerosDoSave(texto) {
  let s;
  try { s = JSON.parse(texto); } catch { return null; }
  if (!s || s.jogo !== 'cyberidle' || !Array.isArray(s.time) || !s.time.length) return null;
  const problemas = [];
  // Etapa 5: o Reinício de rede zera a fase da volta; o placar usa o recorde (faseRecorde).
  const chefes = s.chefes, hacks = s.hacks || 0;
  if (!inteiro(s.faseMax, 1e6) || s.faseMax < 1) return null;
  const faseMax = inteiro(s.faseRecorde, 1e6) ? Math.max(s.faseRecorde, s.faseMax) : s.faseMax;
  if (!inteiro(chefes, 1e8)) problemas.push('chefes inválidos');
  if (!inteiro(hacks, 1e8)) problemas.push('hacks inválidos');
  const classe = CLASSES_JOGO.includes(s.time[0]?.classe) ? s.time[0].classe : CLASSES_JOGO[0];
  if (inteiro(chefes) && chefes > 0 && faseMax < 10) problemas.push('chefe vencido antes da fase 10');

  const alcance = new Set(FORMAS_DISTRITO.slice(0, Math.min(5, Math.floor((faseMax - 1) / 10) + 1)).flat());
  let colecao = 0, estagios = 0, gastos = 0;
  const col = s.colecao && typeof s.colecao === 'object' ? s.colecao : {};
  for (const [forma, c] of Object.entries(col)) {
    if (!alcance.has(forma)) { problemas.push(`forma ${String(forma).slice(0, 20)} fora dos distritos alcançados`); continue; }
    if (!c || ![1, 2, 3].includes(c.estagio) || !inteiro(c.copias, 1e8)) { problemas.push('coleção inválida'); continue; }
    colecao += 1;
    estagios += c.estagio;
    gastos += 1 + c.copias + COPIAS_GASTAS[c.estagio];
  }
  if (inteiro(hacks) && gastos > hacks) problemas.push('coleção maior que os hacks feitos');
  return { classe, faseMax, chefes: inteiro(chefes) ? chefes : 0, hacks: inteiro(hacks) ? hacks : 0, colecao, estagios, problemas };
}

/** Atualiza a linha da conta no placar. Erro aqui nunca derruba o save. */
async function atualizarPlacar(env, contaId, texto, agora) {
  const n = numerosDoSave(texto);
  if (!n) return;
  const conta = await env.DB.prepare('SELECT criado_em FROM cyberidle_contas WHERE id = ?').bind(contaId).first();
  const horas = Math.max(0, (agora - (conta?.criado_em || agora)) / 3_600_000);
  const teto = (k) => Math.floor(LIMITE[k][0] + LIMITE[k][1] * horas);
  const problemas = [...n.problemas];
  if (n.faseMax > teto('fase')) problemas.push(`fase ${n.faseMax} rápida demais para ${horas.toFixed(1)} h de conta`);
  if (n.chefes > teto('chefes')) problemas.push('chefes demais para o tempo de conta');
  if (n.hacks > teto('hacks')) problemas.push('hacks demais para o tempo de conta');
  const antes = await env.DB.prepare('SELECT fase_max, fase_em FROM cyberidle_placar WHERE conta_id = ?').bind(contaId).first();
  const faseEm = antes && antes.fase_max === n.faseMax ? antes.fase_em : agora;
  await env.DB.prepare(
    `INSERT INTO cyberidle_placar (conta_id, classe, fase_max, fase_em, chefes, colecao, estagios, suspeito, motivo, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(conta_id) DO UPDATE SET classe = excluded.classe, fase_max = excluded.fase_max,
       fase_em = excluded.fase_em, chefes = excluded.chefes, colecao = excluded.colecao,
       estagios = excluded.estagios, suspeito = excluded.suspeito, motivo = excluded.motivo,
       atualizado_em = excluded.atualizado_em`,
  ).bind(contaId, n.classe, n.faseMax, faseEm, n.chefes, n.colecao, n.estagios, problemas.length ? 1 : 0,
    problemas.length ? problemas.slice(0, 3).join('; ') : null, agora).run();
}

async function placar(request, env, contaId) {
  const tipo = new URL(request.url).searchParams.get('tipo') || 'fase';
  if (!ORDEM[tipo]) return json({ error: 'Tipo de ranking desconhecido.' }, 400);
  const campos = 'p.conta_id, c.usuario, p.classe, p.fase_max, p.fase_em, p.chefes, p.colecao, p.estagios';
  const { results } = await env.DB.prepare(
    `SELECT ${campos} FROM cyberidle_placar p JOIN cyberidle_contas c ON c.id = p.conta_id
     WHERE p.suspeito = 0 ORDER BY ${ORDEM[tipo]} LIMIT ${PLACAR_TAMANHO}`,
  ).all();
  const linha = (r, pos) => ({ pos, usuario: r.usuario, classe: r.classe, fase: r.fase_max, chefes: r.chefes, colecao: r.colecao, estagios: r.estagios, voce: r.conta_id === contaId });
  const lista = results.map((r, i) => linha(r, i + 1));
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM cyberidle_placar WHERE suspeito = 0').first())?.n || 0;
  let voce = null;
  if (contaId !== null) {
    const eu = await env.DB.prepare(`SELECT ${campos}, p.suspeito, p.motivo FROM cyberidle_placar p JOIN cyberidle_contas c ON c.id = p.conta_id WHERE p.conta_id = ?`)
      .bind(contaId).first();
    if (eu) {
      const [onde, valores] = NA_FRENTE[tipo];
      const frente = eu.suspeito ? null : (await env.DB.prepare(`SELECT COUNT(*) AS n FROM cyberidle_placar WHERE suspeito = 0 AND (${onde})`)
        .bind(...valores(eu)).first())?.n || 0;
      voce = { ...linha(eu, eu.suspeito ? null : frente + 1), conferencia: eu.suspeito ? eu.motivo || 'números em conferência' : null };
    }
  }
  return json({ tipo, lista, voce, total });
}

function json(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(texto) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
}

function aleatorio(bytes = 32) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return hex(b);
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function corpo(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function abrirSessao(env, contaId, usuario) {
  const token = aleatorio(32);
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cyberidle_sessoes WHERE conta_id = ? AND expira_em < ?').bind(contaId, agora),
    env.DB.prepare('INSERT INTO cyberidle_sessoes (token_hash, conta_id, expira_em) VALUES (?, ?, ?)')
      .bind(await sha256(token), contaId, agora + SESSAO_DIAS * 86_400_000),
  ]);
  return json({ token, usuario });
}

async function contaDaSessao(request, env) {
  const h = request.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) return null;
  const linha = await env.DB.prepare('SELECT conta_id, expira_em FROM cyberidle_sessoes WHERE token_hash = ?')
    .bind(await sha256(h.slice(7).trim())).first();
  if (!linha || linha.expira_em < Date.now()) return null;
  return linha.conta_id;
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const rota = (params.rota || []).join('/');
  const metodo = request.method;
  if (!env.DB) return json({ error: 'Banco da nuvem não configurado.' }, 503);

  try {
    if (rota === 'registrar' && metodo === 'POST') {
      const { usuario, chave } = await corpo(request);
      if (typeof usuario !== 'string' || !USUARIO.test(usuario) || /^guest_/i.test(usuario)) {
        return json({ error: 'Usuário: 3 a 20 letras, números, hífen ou sublinhado.' }, 400);
      }
      if (typeof chave !== 'string' || !CHAVE.test(chave)) return json({ error: 'Chave inválida.' }, 400);
      const existe = await env.DB.prepare('SELECT id FROM cyberidle_contas WHERE usuario = ?').bind(usuario).first();
      if (existe) return json({ error: 'Esse usuário já existe.' }, 409);
      const sal = aleatorio(16);
      const r = await env.DB.prepare('INSERT INTO cyberidle_contas (usuario, chave_hash, sal, criado_em) VALUES (?, ?, ?, ?)')
        .bind(usuario, await sha256(chave + sal), sal, Date.now()).run();
      return abrirSessao(env, r.meta.last_row_id, usuario);
    }

    if (rota === 'entrar' && metodo === 'POST') {
      const { usuario, chave } = await corpo(request);
      if (typeof usuario !== 'string' || typeof chave !== 'string' || !CHAVE.test(chave)) {
        return json({ error: 'Usuário ou senha incorretos.' }, 401);
      }
      const conta = await env.DB.prepare('SELECT id, usuario, chave_hash, sal FROM cyberidle_contas WHERE usuario = ?')
        .bind(usuario).first();
      // Mesmo custo com ou sem conta, para não revelar quem existe.
      const esperado = conta ? conta.chave_hash : await sha256('x' + chave);
      const calculado = await sha256(chave + (conta ? conta.sal : 'x'));
      if (!conta || !iguais(esperado, calculado)) return json({ error: 'Usuário ou senha incorretos.' }, 401);
      return abrirSessao(env, conta.id, conta.usuario);
    }

    // Placar: aberto a quem não tem conta; com conta, mostra também o lugar dela.
    if (rota === 'placar' && metodo === 'GET') return placar(request, env, await contaDaSessao(request, env));

    const contaId = await contaDaSessao(request, env);
    if (contaId === null) return json({ error: 'Entre na sua conta de novo.' }, 401);

    if (rota === 'sair' && metodo === 'POST') {
      const h = request.headers.get('authorization') || '';
      await env.DB.prepare('DELETE FROM cyberidle_sessoes WHERE token_hash = ?').bind(await sha256(h.slice(7).trim())).run();
      return json({ ok: true });
    }

    if (rota === 'save' && metodo === 'GET') {
      const s = await env.DB.prepare('SELECT versao, dados, atualizado_em FROM cyberidle_saves WHERE conta_id = ?')
        .bind(contaId).first();
      return json(s ? { versao: s.versao, atualizadoEm: s.atualizado_em, dados: s.dados } : { versao: 0, atualizadoEm: 0, dados: null });
    }

    if (rota === 'save' && metodo === 'PUT') {
      const { versaoBase, dados } = await corpo(request);
      if (typeof dados !== 'string' || !dados.length) return json({ error: 'Save vazio.' }, 400);
      if (dados.length > SAVE_MAX) return json({ error: 'Save grande demais.' }, 413);
      const base = Number(versaoBase) || 0;
      const atual = await env.DB.prepare('SELECT versao FROM cyberidle_saves WHERE conta_id = ?').bind(contaId).first();
      const versaoAtual = atual ? atual.versao : 0;
      // Outro aparelho gravou depois: não sobrescreve sem querer.
      if (versaoAtual !== base) return json({ error: 'Há um progresso mais novo em outro aparelho.', versao: versaoAtual }, 409);
      const nova = versaoAtual + 1;
      const agora = Date.now();
      const r = await env.DB.prepare(
        `INSERT INTO cyberidle_saves (conta_id, versao, dados, tamanho, atualizado_em) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(conta_id) DO UPDATE SET versao = excluded.versao, dados = excluded.dados,
           tamanho = excluded.tamanho, atualizado_em = excluded.atualizado_em
         WHERE cyberidle_saves.versao = ?`,
      ).bind(contaId, nova, dados, dados.length, agora, versaoAtual).run();
      if (!r.meta.changes) return json({ error: 'Há um progresso mais novo em outro aparelho.', versao: versaoAtual + 1 }, 409);
      try { await atualizarPlacar(env, contaId, dados, agora); } catch (erro) { console.error('cyberidle placar', erro); }
      return json({ versao: nova, atualizadoEm: agora });
    }

    return json({ error: 'Rota não encontrada.' }, 404);
  } catch (erro) {
    console.error('cyberidle nuvem', erro);
    return json({ error: 'Falha na nuvem. Tente de novo.' }, 500);
  }
}
