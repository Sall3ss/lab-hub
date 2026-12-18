// projetos/jean/missoes.js - MISSOES: a Jean trabalhando em etapas (opcao 1, dono, 14/12/2026).
//
// Uma missao = um objetivo do dono. A Jean primeiro monta o PLANO (2 a 6 etapas) e depois
// executa UMA etapa por vez. Cada etapa e uma ida ao Gemini com as mesmas ferramentas da
// conversa: consultar roda na hora; propor vira cartao (jean_acoes com missao_id) e a missao
// fica "esperando" ate o dono decidir. No fim, a Jean escreve o resultado.
//
// Quem avanca: `avancarDoUsuario` (a tela da Jean aberta, aba Missoes) e, a partir da
// opcao 2, `avancarFila` (o despertador da Cloudflare, com a pagina fechada; despertador.js, 19/12).
// Uma etapa por chamada, com trava (trabalhando_ate) para duas abas nao fazerem a mesma.
//
// Travas de consumo (pedido do dono: "nao quero que consuma processos de mais"):
//   - teto diario de pedidos ao Gemini das missoes (jean_config.teto_gemini_dia, padrao 120);
//   - no maximo 6 etapas por missao e 6 rodadas de ferramenta por etapa (motor.js);
//   - limite do Gemini (429): espera 20 min; outros erros: 3 tentativas e para.
//
// Autoria: Claude (Opus 5.5), Lab Hub, 15/12/2026.

import { db } from '../../lib/db.js';
import { responder, ErroMotor } from './motor.js';
import { instrucaoDeSistema } from './personalidade.js';
import { contextoParaJean, projetoPorSlug } from './contexto.js';
import { declaracoes, executar, publica, PROPOSTAS } from './ferramentas.js';
import { avisoSemFalha } from './telegram.js';

export const MAX_ETAPAS = 6;
const TETO_PADRAO = 120;
const TRAVA_MS = 4 * 60 * 1000;     // uma etapa nunca deveria passar disso
const ESPERA_LIMITE_MS = 20 * 60 * 1000;
const ESPERA_ERRO_MS = 2 * 60 * 1000;
const MAX_TENTATIVAS = 3;
const ATIVAS = ['planejando', 'andamento', 'esperando'];

const agora = () => new Date().toISOString();
const corta = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + ' [...]' : s; };

// ------------------------------------------------------------------ uso, config e eventos
/** Dia no horario de Brasilia (YYYY-MM-DD): o "dia" das cotas que o dono enxerga. */
export function diaBR(d = new Date()) {
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

export async function somarUso(env, chave, n = 1) {
  if (!n) return;
  await db(env).run(
    'INSERT INTO jean_uso (dia, chave, quantidade) VALUES (?, ?, ?) ON CONFLICT(dia, chave) DO UPDATE SET quantidade = quantidade + excluded.quantidade',
    diaBR(), chave, n,
  );
}

export async function usoDoDia(env, chave) {
  const r = await db(env).first('SELECT quantidade FROM jean_uso WHERE dia = ? AND chave = ?', diaBR(), chave);
  return r ? r.quantidade : 0;
}

export async function lerConfig(env) {
  const linhas = await db(env).all('SELECT chave, valor FROM jean_config');
  const c = Object.fromEntries(linhas.map((l) => [l.chave, l.valor]));
  return {
    trabalhar_sozinha: c.trabalhar_sozinha !== '0',
    teto_gemini_dia: Number(c.teto_gemini_dia) > 0 ? Number(c.teto_gemini_dia) : TETO_PADRAO,
  };
}

export async function registrarEvento(env, tipo, origem, texto, missaoId = null) {
  await db(env).run('INSERT INTO jean_eventos (quando, tipo, origem, texto, missao_id) VALUES (?, ?, ?, ?, ?)', agora(), tipo, origem, corta(texto, 500), missaoId);
  if (tipo === 'erro') await somarUso(env, 'erros');
  // So o recente interessa ao Monitor.
  await db(env).run('DELETE FROM jean_eventos WHERE quando < ?', new Date(Date.now() - 14 * 864e5).toISOString());
}

// ------------------------------------------------------------------ criar, listar, mexer
export async function criarMissao(env, u, { objetivo, titulo, projeto, conversaId }) {
  const t = agora();
  const r = await db(env).run(
    `INSERT INTO jean_missoes (usuario_id, objetivo, titulo, projeto_slug, estado, conversa_id, proxima_em, criada_em, atualizada_em)
     VALUES (?, ?, ?, ?, 'planejando', ?, ?, ?, ?)`,
    u.id, objetivo, titulo, projeto && projetoPorSlug(projeto) ? projeto : null, conversaId || null, t, t, t,
  );
  await registrarEvento(env, 'info', 'missao', `Missão criada: ${titulo}`, r.meta.last_row_id);
  return { id: r.meta.last_row_id };
}

export async function listarMissoes(env, u) {
  const missoes = await db(env).all(
    `SELECT id, objetivo, titulo, projeto_slug, estado, resultado, erro, tentativas, chamadas, proxima_em, criada_em, atualizada_em, concluida_em
       FROM jean_missoes WHERE usuario_id = ? ORDER BY atualizada_em DESC LIMIT 30`, u.id,
  );
  if (!missoes.length) return { missoes: [] };
  const ids = missoes.map((m) => m.id);
  const marcas = ids.map(() => '?').join(',');
  const etapas = await db(env).all(`SELECT id, missao_id, ordem, descricao, estado, resultado, feita_em FROM jean_missao_etapas WHERE missao_id IN (${marcas}) ORDER BY missao_id, ordem`, ...ids);
  const acoes = await db(env).all(`SELECT * FROM jean_acoes WHERE missao_id IN (${marcas}) ORDER BY id`, ...ids);
  return {
    missoes: missoes.map((m) => ({
      ...m,
      etapas: etapas.filter((e) => e.missao_id === m.id),
      acoes: acoes.filter((a) => a.missao_id === m.id).map(publica),
    })),
  };
}

async function missaoDo(env, u, id) {
  return db(env).first('SELECT * FROM jean_missoes WHERE id = ? AND usuario_id = ?', Number(id), u.id);
}

/** Cancelar: para onde esta; cartoes ainda abertos sao recusados. Nada e apagado. */
export async function cancelarMissao(env, u, id) {
  const m = await missaoDo(env, u, id);
  if (!m) return { status: 404, corpo: { erro: 'missão não encontrada' } };
  if (!ATIVAS.includes(m.estado) && m.estado !== 'erro') return { status: 409, corpo: { erro: 'essa missão já terminou' } };
  const t = agora();
  await db(env).run("UPDATE jean_acoes SET estado = 'recusada', decidida_em = ? WHERE missao_id = ? AND estado = 'pendente'", t, m.id);
  await db(env).run("UPDATE jean_missoes SET estado = 'cancelada', trabalhando_ate = NULL, atualizada_em = ?, concluida_em = ? WHERE id = ?", t, t, m.id);
  await registrarEvento(env, 'info', 'missao', `Missão cancelada pelo dono: ${m.titulo}`, m.id);
  return { status: 200, corpo: { ok: true } };
}

/** Retomar uma missao que parou por erro: zera as tentativas e volta para a fila. */
export async function retomarMissao(env, u, id) {
  const m = await missaoDo(env, u, id);
  if (!m) return { status: 404, corpo: { erro: 'missão não encontrada' } };
  if (m.estado !== 'erro') return { status: 409, corpo: { erro: 'só dá para retomar uma missão que parou com erro' } };
  const tinhaPlano = await db(env).first('SELECT 1 AS ok FROM jean_missao_etapas WHERE missao_id = ? LIMIT 1', m.id);
  await db(env).run(
    'UPDATE jean_missoes SET estado = ?, tentativas = 0, erro = NULL, proxima_em = ?, trabalhando_ate = NULL, atualizada_em = ? WHERE id = ?',
    tinhaPlano ? 'andamento' : 'planejando', agora(), agora(), m.id,
  );
  return { status: 200, corpo: { ok: true } };
}

/** Excluir: so missao parada (concluida, cancelada ou com erro). Leva etapas junto; os
 *  cartoes ficam no historico de acoes, sem a ligacao. */
export async function excluirMissao(env, u, id) {
  const m = await missaoDo(env, u, id);
  if (!m) return { status: 404, corpo: { erro: 'missão não encontrada' } };
  if (ATIVAS.includes(m.estado)) return { status: 409, corpo: { erro: 'Cancele a missão antes de excluir.' } };
  await db(env).run('DELETE FROM jean_missao_etapas WHERE missao_id = ?', m.id);
  await db(env).run('UPDATE jean_acoes SET missao_id = NULL WHERE missao_id = ?', m.id);
  await db(env).run('DELETE FROM jean_missoes WHERE id = ?', m.id);
  return { status: 200, corpo: { ok: true, antes: m } };
}

/** O dono decidiu um cartao da missao. Sem cartao pendente, a etapa conta como feita e a
 *  missao volta para a fila. */
export async function aoDecidirAcaoDaMissao(env, missaoId) {
  const pend = await db(env).first("SELECT COUNT(*) AS n FROM jean_acoes WHERE missao_id = ? AND estado = 'pendente'", missaoId);
  if (pend.n) return;
  const etapa = await db(env).first("SELECT id, resultado, acoes FROM jean_missao_etapas WHERE missao_id = ? AND estado = 'esperando' ORDER BY ordem LIMIT 1", missaoId);
  if (etapa) {
    let ids = [];
    try { ids = JSON.parse(etapa.acoes || '[]'); } catch { /* nada */ }
    const decididas = ids.length
      ? await db(env).all(`SELECT * FROM jean_acoes WHERE missao_id = ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, missaoId, ...ids)
      : [];
    const linhas = decididas.map((a) => `- ${publica(a).resumo}: ${a.estado === 'confirmada' ? 'CONFIRMADO pelo dono' : 'RECUSADO pelo dono'}`);
    await db(env).run(
      "UPDATE jean_missao_etapas SET estado = 'feita', resultado = ?, feita_em = ? WHERE id = ?",
      corta((etapa.resultado || '') + '\n\nDecisões do dono:\n' + linhas.join('\n'), 6000), agora(), etapa.id,
    );
  }
  await db(env).run(
    "UPDATE jean_missoes SET estado = 'andamento', proxima_em = ?, atualizada_em = ? WHERE id = ? AND estado = 'esperando'",
    agora(), agora(), missaoId,
  );
}

// ------------------------------------------------------------------ avancar
/** Tela aberta: avanca UMA etapa de uma missao deste usuario que esteja na vez. */
export async function avancarDoUsuario(env, u, missaoId = null) {
  const m = await db(env).first(
    `SELECT * FROM jean_missoes WHERE usuario_id = ? AND estado IN ('planejando', 'andamento') AND (proxima_em IS NULL OR proxima_em <= ?)
       ${missaoId ? 'AND id = ?' : ''} ORDER BY atualizada_em LIMIT 1`,
    ...(missaoId ? [u.id, agora(), Number(missaoId)] : [u.id, agora()]),
  );
  if (!m) return { trabalhou: false, motivo: 'nada na vez' };
  return await avancarMissao(env, u, m, 'tela');
}

/** Despertador (opcao 2): ate `limite` etapas de missoes na vez, de qualquer usuario. */
export async function avancarFila(env, { limite = 1 } = {}) {
  const feitas = [];
  for (let i = 0; i < limite; i++) {
    const m = await db(env).first(
      "SELECT * FROM jean_missoes WHERE estado IN ('planejando', 'andamento') AND (proxima_em IS NULL OR proxima_em <= ?) ORDER BY proxima_em LIMIT 1", agora(),
    );
    if (!m) break;
    const u = await db(env).first('SELECT id, email, nome FROM usuarios WHERE id = ? AND ativo = 1', m.usuario_id);
    if (!u) break;
    const r = await avancarMissao(env, u, m, 'despertador');
    feitas.push({ missao: m.id, ...r });
    if (!r.trabalhou) break;
  }
  return feitas;
}

async function avancarMissao(env, u, m, origem) {
  // Trava: so um avanca esta missao por vez (duas abas, tela + despertador).
  const t = agora();
  const pegou = await db(env).run(
    'UPDATE jean_missoes SET trabalhando_ate = ? WHERE id = ? AND (trabalhando_ate IS NULL OR trabalhando_ate < ?)',
    new Date(Date.now() + TRAVA_MS).toISOString(), m.id, t,
  );
  if (!pegou.meta.changes) return { trabalhou: false, motivo: 'outra tela já está trabalhando nesta missão' };

  try {
    const cfg = await lerConfig(env);
    const usado = await usoDoDia(env, 'gemini_missoes');
    if (usado >= cfg.teto_gemini_dia) {
      const volta = proximaMeiaNoiteBR();
      await db(env).run('UPDATE jean_missoes SET proxima_em = ?, erro = ?, atualizada_em = ? WHERE id = ?',
        volta, `Teto do dia atingido (${usado} de ${cfg.teto_gemini_dia} pedidos ao Gemini). Continua amanhã.`, agora(), m.id);
      await registrarEvento(env, 'info', 'missao', `Teto diário de ${cfg.teto_gemini_dia} pedidos atingido; "${m.titulo}" continua amanhã.`, m.id);
      return { trabalhou: false, motivo: 'teto do dia' };
    }

    const sistema = await sistemaDaMissao(env, u, m);
    let gastos;
    if (m.estado === 'planejando') gastos = await planejar(env, u, m, sistema);
    else gastos = await executarEtapa(env, u, m, sistema);
    await somarUso(env, 'gemini_missoes', gastos);
    await db(env).run('UPDATE jean_missoes SET chamadas = chamadas + ?, tentativas = 0, erro = NULL WHERE id = ?', gastos, m.id);
    await somarUso(env, 'etapas_' + origem);
    return { trabalhou: true };
  } catch (e) {
    const msg = e instanceof ErroMotor ? e.message : 'Falha inesperada: ' + (e && e.message);
    if (!(e instanceof ErroMotor)) console.error('[jean/missoes]', m.id, e && e.stack);
    const limite = e instanceof ErroMotor && e.status === 429;
    if (limite) await somarUso(env, 'gemini_limite');
    const tentativas = m.tentativas + 1;
    const desiste = !limite && tentativas >= MAX_TENTATIVAS;
    const espera = limite ? ESPERA_LIMITE_MS : ESPERA_ERRO_MS;
    await db(env).run(
      'UPDATE jean_missoes SET estado = ?, tentativas = ?, erro = ?, proxima_em = ?, atualizada_em = ? WHERE id = ?',
      desiste ? 'erro' : m.estado, tentativas, limite ? `Limite do Gemini da Jean. Tento de novo às ${horaBR(Date.now() + espera)}.` : msg,
      new Date(Date.now() + espera).toISOString(), agora(), m.id,
    );
    await registrarEvento(env, 'erro', 'missao', `"${m.titulo}": ${msg}${desiste ? ' (parou depois de 3 tentativas)' : ''}`, m.id);
    if (desiste) await avisoSemFalha(env, m.usuario_id, `missao:${m.id}:erro:${tentativas}`, `⚠️ **Missão "${m.titulo}" parou:** ${msg}\n\nDá para retomar no Pulso › Missões.`);
    return { trabalhou: false, motivo: msg };
  } finally {
    await db(env).run('UPDATE jean_missoes SET trabalhando_ate = NULL WHERE id = ?', m.id);
  }
}

async function sistemaDaMissao(env, u, m) {
  const base = instrucaoDeSistema({
    nomeDono: String(u.nome || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).trim(),
    hoje: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }),
  });
  return base + '\n\n' + await contextoParaJean(env, u.id, m.projeto_slug, null) + `

## Você está executando uma MISSÃO, sozinha e em segundo plano
- O dono NÃO está na conversa agora: não faça perguntas a ele e não espere resposta. Se faltar informação, siga com a hipótese mais razoável e registre a dúvida no resultado.
- Use as ferramentas de consulta à vontade (são de graça para o dono). Tudo que grava algo é PROPOSTA (cartão): chame a ferramenta; o dono decide depois, e a missão espera.
- Não proponha a mesma coisa duas vezes: olhe os resultados das etapas anteriores.
- Não invente fato, número nem estado de projeto. O que não conseguiu descobrir, diga que não conseguiu.
- Escreva o resultado de cada etapa curto e concreto (até umas 8 linhas), em Markdown simples, sem tabela.`;
}

async function rodar(env, u, m, sistema, texto, { ferramentas }) {
  let resposta = '', fim = null;
  const acoes = [];
  const exec = ferramentas ? (nome, args) => executar(env, u, m.conversa_id, nome, args, m.id) : null;
  for await (const p of responder(env, {
    sistema, historico: [{ papel: 'usuario', conteudo: texto }],
    ferramentas: ferramentas ? declaracoes({ emMissao: true }) : [],
    executar: exec, propostas: ferramentas ? PROPOSTAS : [],
  })) {
    if (p.fim) { fim = p; break; }
    if (p.acao) { acoes.push(p.acao); continue; }
    resposta += p.texto;
  }
  return { resposta: resposta.trim(), acoes, gastos: (fim && fim.rodadas) || 1 };
}

async function planejar(env, u, m, sistema) {
  const pedido = `Objetivo da missão (dado pelo dono): ${m.objetivo}

Monte o PLANO desta missão: de 2 a ${MAX_ETAPAS} etapas, em ordem, cada uma uma ação concreta que você consegue fazer com as suas ferramentas (ler fichas, pendências, conversas e agenda; propor notas, tarefas, memórias). A última etapa pode ser propor o que for preciso gravar. Não inclua "apresentar o resultado": isso é automático.

Responda SÓ com JSON, sem texto em volta: {"etapas": ["etapa 1", "etapa 2", ...]}`;
  const r = await rodar(env, u, m, sistema, pedido, { ferramentas: false });
  const etapas = lerPlano(r.resposta);
  if (!etapas.length) throw new ErroMotor('O Gemini não devolveu um plano válido. Tento de novo.', 502);
  const t = agora();
  for (let i = 0; i < etapas.length; i++) {
    await db(env).run("INSERT INTO jean_missao_etapas (missao_id, ordem, descricao, estado) VALUES (?, ?, ?, 'pendente')", m.id, i + 1, etapas[i]);
  }
  await db(env).run("UPDATE jean_missoes SET estado = 'andamento', proxima_em = ?, atualizada_em = ? WHERE id = ?", t, t, m.id);
  return r.gastos;
}

export function lerPlano(texto) {
  const bruto = String(texto || '').replace(/```(json)?/gi, '');
  const ini = bruto.indexOf('{'), fim = bruto.lastIndexOf('}');
  if (ini < 0 || fim < ini) return [];
  try {
    const j = JSON.parse(bruto.slice(ini, fim + 1));
    return (Array.isArray(j.etapas) ? j.etapas : [])
      .map((e) => String(typeof e === 'string' ? e : (e && (e.descricao || e.etapa)) || '').replace(/\s+/g, ' ').trim().slice(0, 300))
      .filter(Boolean).slice(0, MAX_ETAPAS);
  } catch { return []; }
}

async function executarEtapa(env, u, m, sistema) {
  const etapas = await db(env).all('SELECT * FROM jean_missao_etapas WHERE missao_id = ? ORDER BY ordem', m.id);
  const proxima = etapas.find((e) => e.estado === 'pendente');
  const resumoPlano = etapas.map((e) => `${e.ordem}. [${e.estado}] ${e.descricao}` +
    (e.resultado ? `\n   Resultado: ${corta(e.resultado, 1500).replace(/\n/g, '\n   ')}` : '')).join('\n');

  if (!proxima) return await concluir(env, u, m, sistema, resumoPlano);

  const pedido = `Objetivo da missão: ${m.objetivo}

Plano e o que já foi feito:
${resumoPlano}

Faça AGORA só a etapa ${proxima.ordem}: ${proxima.descricao}
Depois escreva o resultado desta etapa (o que fez e o que descobriu).`;
  const r = await rodar(env, u, m, sistema, pedido, { ferramentas: true });
  const t = agora();
  const resultado = corta(r.resposta || (r.acoes.length ? 'Propostas feitas (cartões abaixo).' : 'Sem resultado escrito.'), 6000);
  if (r.acoes.length) {
    await db(env).run("UPDATE jean_missao_etapas SET estado = 'esperando', resultado = ?, acoes = ? WHERE id = ?", resultado, JSON.stringify(r.acoes.map((a) => a.id)), proxima.id);
    await db(env).run("UPDATE jean_missoes SET estado = 'esperando', atualizada_em = ? WHERE id = ?", t, m.id);
    await registrarEvento(env, 'info', 'missao', `"${m.titulo}" espera o seu OK em ${r.acoes.length} cartão(ões).`, m.id);
    // 18/12: tambem no Telegram, com os botoes (o dono confirma de onde estiver).
    await avisoSemFalha(env, m.usuario_id, `missao:${m.id}:etapa:${proxima.id}`, `⏸ **Missão "${m.titulo}"** espera o seu OK:\n\n${corta(resultado, 1500)}`, r.acoes);
  } else {
    await db(env).run("UPDATE jean_missao_etapas SET estado = 'feita', resultado = ?, feita_em = ? WHERE id = ?", resultado, t, proxima.id);
    await db(env).run('UPDATE jean_missoes SET proxima_em = ?, atualizada_em = ? WHERE id = ?', t, t, m.id);
  }
  return r.gastos;
}

async function concluir(env, u, m, sistema, resumoPlano) {
  const pedido = `A missão "${m.titulo}" terminou todas as etapas.
Objetivo: ${m.objetivo}

Plano e resultados:
${resumoPlano}

Escreva o RESULTADO FINAL para o dono: comece pela resposta ao objetivo; depois o que foi feito (inclusive o que ele confirmou ou recusou), o que ficou pendente e o próximo passo recomendado. Curto, em Markdown simples, sem tabela.`;
  const r = await rodar(env, u, m, sistema, pedido, { ferramentas: false });
  const t = agora();
  await db(env).run("UPDATE jean_missoes SET estado = 'concluida', resultado = ?, concluida_em = ?, atualizada_em = ? WHERE id = ?",
    corta(r.resposta || 'Missão concluída.', 8000), t, t, m.id);
  await registrarEvento(env, 'info', 'missao', `Missão concluída: ${m.titulo}`, m.id);
  await avisoSemFalha(env, m.usuario_id, `missao:${m.id}:concluida`, `✅ **Missão concluída: ${m.titulo}**\n\n${corta(r.resposta || '', 3000)}`);
  return r.gastos;
}

// ------------------------------------------------------------------ horas
function horaBR(ms) {
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}
// Proxima 00:05 de Brasilia (UTC-3, sem horario de verao desde 2019).
function proximaMeiaNoiteBR() {
  const d = new Date(Date.now() - 3 * 3600e3);
  d.setUTCHours(24, 5, 0, 0);
  return new Date(d.getTime() + 3 * 3600e3).toISOString();
}

/** Linha curta para o contexto da conversa: o que esta em andamento. */
export async function missoesParaContexto(env, usuarioId) {
  const ms = await db(env).all(
    "SELECT id, titulo, estado FROM jean_missoes WHERE usuario_id = ? AND estado IN ('planejando', 'andamento', 'esperando', 'erro') ORDER BY atualizada_em DESC LIMIT 5", usuarioId,
  );
  if (!ms.length) return '';
  const nome = { planejando: 'planejando', andamento: 'em andamento', esperando: 'esperando o OK do dono nos cartões', erro: 'parada com erro' };
  return '## Missões abertas (aba Missões do Pulso)\n' + ms.map((m) => `- Missão ${m.id}: ${m.titulo} (${nome[m.estado]})`).join('\n');
}
