// projetos/jean/despertador.js - a Jean trabalhando com a pagina fechada (opcao 2, ultima da
// fila; dono em 17/12: "Vamos deixar esse despertador por ultimo"). Lab Hub, Claude (Opus 5.5), 19/12/2026.
//
// Quem bate: um Worker com cron na Cloudflare do dono (projetos/jean/despertador/worker.js),
// a cada minuto, em POST /api/p/jean/maquina/despertador. Nada roda na VPS.
// Cada batida, nesta ordem (rapido primeiro):
//   1. lembrete vencido (ate 12 h) que ainda nao foi ao Telegram -> manda (uma vez);
//      continua 'ativo' para a tela avisar quando abrir.
//   2. rotinas vencidas -> dispararRotina (a mesma da tela; trava para nao disparar em dobro).
//   3. missoes na vez -> UMA etapa (avancarFila), so com "Trabalhando sozinha" ligado.
//   4. (23/12) pedido do Telegram que o Gemini sobrecarregado deixou sem resposta -> tenta de novo.
//   5. (28/12) Financeiro: contas vencendo (9h), lembrete dos saldos, meta do mês (dia 25, 18h).
//   6. (28/12) Dia a dia: datas (prazos e aniversários, 9h) e rotinas que insistem até o "Feito".
// A tela aberta continua fazendo o mesmo a cada 15 s; quem pegar primeiro faz, o outro nao.
//
// Senha: o Worker le `despertador_chave` em jean_config (ele cria na primeira vez, com
// numero aleatorio) e manda no cabecalho. Ninguem digita nem ve essa chave.

import { db } from '../../lib/db.js';
import { lembreteNoTelegram, tentarPendente, donoComAvisos, mandarComBotoes } from './telegram.js';
import { avisosDoDia, lembrarMsgSaldos } from './financeiro.js';
import { avisosDeDatas, insistentesNaVez } from './dia-a-dia.js';
import { rotinasVencidas, dispararRotina } from './rotinas.js';
import { avancarFila, lerConfig, registrarEvento } from './missoes.js';

const JANELA_LEMBRETE_MS = 12 * 3600e3;
// 19/12: o cron da Cloudflare dispara uma fracao de segundo ANTES da virada do minuto
// (batida as 17:21:59.7). Sem folga, o lembrete das 17:19:00 ficava para a batida seguinte
// e chegava as 17:20 (dono). Com 30 s: no maximo 30 s adiantado, nunca 1 min atrasado.
const FOLGA_MS = 30 * 1000;

async function senhaCerta(env, request) {
  const veio = request.headers.get('X-Despertador-Chave') || '';
  const r = await db(env).first("SELECT valor FROM jean_config WHERE chave = 'despertador_chave'");
  if (!r || !r.valor || r.valor.length < 32 || veio.length !== r.valor.length) return false;
  const a = new TextEncoder().encode(veio), b = new TextEncoder().encode(r.valor);
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
  return dif === 0;
}

export async function rotaDespertador({ request, env, json, metodo }, fala) {
  // 19/12: so HORARIOS (nenhum dado do dono), para conferir de fora se o relogio esta
  // instalado e batendo, sem login: quando o Worker acordou e quando a batida chegou aqui.
  if (metodo === 'GET') {
    const l = await db(env).all("SELECT chave, valor FROM jean_config WHERE chave IN ('despertador_worker', 'despertador_ultima')");
    const v = Object.fromEntries(l.map((x) => { try { return [x.chave, JSON.parse(x.valor)]; } catch { return [x.chave, null]; } }));
    const w = v.despertador_worker, b = v.despertador_ultima;
    return json({ relogio_acordou: w ? w.quando : null, relogio_ok: w ? !!w.ok : null, batida_chegou: b ? b.quando : null, agora: new Date().toISOString() });
  }
  if (!(await senhaCerta(env, request))) return json({ erro: 'nao autorizado' }, 401);
  return json(await acordar(env, fala));
}

export async function acordar(env, fala) {
  const agora = new Date(), fez = [];
  const erro = async (origem, e) => {
    console.error('[jean/despertador]', origem, e && e.stack);
    await registrarEvento(env, 'erro', 'despertador', `${origem}: ${(e && e.message) || e}`).catch(() => {});
  };

  // 1. Lembretes que venceram com a pagina fechada
  try {
    const vencidos = await db(env).all(
      `SELECT id, usuario_id, texto, tipo FROM jean_lembretes WHERE estado = 'ativo' AND telegram_em IS NULL
         AND quando <= ? AND quando >= ? ORDER BY quando LIMIT 10`,
      new Date(agora.getTime() + FOLGA_MS).toISOString(), new Date(agora.getTime() - JANELA_LEMBRETE_MS).toISOString(),
    );
    let n = 0;
    for (const l of vencidos) {
      const pegou = await db(env).run('UPDATE jean_lembretes SET telegram_em = ? WHERE id = ? AND telegram_em IS NULL', agora.toISOString(), l.id);
      if (!pegou.meta.changes) continue;
      // Mesma chave da tela ('lembrete:<id>'): se a tela ja mandou, nao vai de novo.
      try {
        if (await lembreteNoTelegram(env, l.usuario_id, l.texto, l.id, l.tipo)) n++;
      } catch (e) {
        // Telegram fora do ar: devolve para a fila e tenta na proxima batida. A chave
        // 'lembrete:<id>' ja gravada impediria o reenvio; sai junto.
        await db(env).run('UPDATE jean_lembretes SET telegram_em = NULL WHERE id = ?', l.id);
        await db(env).run('DELETE FROM jean_config WHERE chave = ?', 'tg_aviso:lembrete:' + l.id);
        await erro('lembrete no Telegram', e);
      }
    }
    if (n) fez.push(`${n} lembrete${n > 1 ? 's' : ''} no Telegram`);
  } catch (e) { await erro('lembretes', e); }

  // 2. Rotinas
  try {
    let n = 0, puladas = 0;
    for (const r of await rotinasVencidas(env)) {
      const u = await db(env).first('SELECT id, email, nome FROM usuarios WHERE id = ? AND ativo = 1', r.usuario_id);
      if (!u) continue;
      const res = await dispararRotina(env, u, r.id, u.nome);
      if (res.disparou) n++;
      else if (res.pulada) puladas++;
    }
    if (n) fez.push(`${n} rotina${n > 1 ? 's' : ''}`);
    if (puladas) fez.push(`${puladas} rotina${puladas > 1 ? 's' : ''} atrasada${puladas > 1 ? 's' : ''} pulada${puladas > 1 ? 's' : ''}`);
  } catch (e) { await erro('rotinas', e); }

  // 3. Missoes (uma etapa por batida)
  try {
    const cfg = await lerConfig(env);
    if (cfg.trabalhar_sozinha) {
      const feitas = await avancarFila(env, { limite: 1 });
      const ok = feitas.filter((f) => f.trabalhou).length;
      if (ok) fez.push(`${ok} etapa de missão`);
    }
  } catch (e) { await erro('missões', e); }

  // 4. Pedido do Telegram esperando o Gemini voltar (23/12)
  try {
    if (fala) {
      const t = await tentarPendente(env, fala, { pelo: 'relogio' });
      if (t) fez.push(t);
    }
  } catch (e) { await erro('Telegram pendente', e); }

  // 5. Avisos do Financeiro (uma vez por dia; financeiro.js decide o que vai)
  try {
    const chat = await donoComAvisos(env);
    const u = chat ? await db(env).first('SELECT id, email, nome FROM usuarios WHERE id = ? AND ativo = 1', chat.usuario_id) : null;
    if (u) {
      const msgs = await avisosDoDia(env, u);
      for (const m of msgs) {
        const id = await mandarComBotoes(env, chat.chat_id, m.texto, m.teclado);
        if (m.saldos && id) await lembrarMsgSaldos(env, u, id);
      }
      if (msgs.length) fez.push(`${msgs.length} aviso${msgs.length > 1 ? 's' : ''} do Financeiro`);
    }
  } catch (e) { await erro('Financeiro', e); }

  // 6. Dia a dia (28/12)
  try {
    const chat = await donoComAvisos(env);
    const u = chat ? await db(env).first('SELECT id, email, nome FROM usuarios WHERE id = ? AND ativo = 1', chat.usuario_id) : null;
    if (u) {
      const msgs = [...await avisosDeDatas(env, u), ...(await insistentesNaVez(env)).filter((m) => m.usuario_id === u.id)];
      for (const m of msgs) await mandarComBotoes(env, chat.chat_id, m.texto, m.teclado);
      if (msgs.length) fez.push(`${msgs.length} aviso${msgs.length > 1 ? 's' : ''} do dia a dia`);
    }
  } catch (e) { await erro('Dia a dia', e); }

  const resumo = fez.length ? fez.join(', ') : 'nada na vez';
  await db(env).run(
    "INSERT INTO jean_config (chave, valor, atualizada_em) VALUES ('despertador_ultima', ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em",
    JSON.stringify({ quando: agora.toISOString(), fez: resumo }), agora.toISOString(),
  );
  if (fez.length) await registrarEvento(env, 'info', 'despertador', 'Com a página fechada: ' + resumo).catch(() => {});
  return { ok: true, fez: resumo };
}
