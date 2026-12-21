// projetos/jean/monitor.js - MONITOR da Jean (pedido do dono, 15/12/2026: "consegue criar um
// gerenciador para eu verificar como ela esta rodando?"). Construido em 17/12/2026.
//
// Mostra no Pulso: pedidos ao Gemini da chave DA JEAN por tipo (conversa, voz, transcricao,
// missoes), recusas por limite, erros recentes, missoes e lembretes, o despertador (quando
// existir) e os ajustes: "trabalhar sozinha" (liga/desliga o despertador) e o teto diario
// das missoes. O Google nao informa o saldo da cota gratis: aqui se conta o que a Jean pediu.
// Tudo sai de tabelas com indice (jean_uso, jean_eventos, jean_missoes, jean_lembretes).
// Autoria: Claude (Opus 5.5), Lab Hub.

import { db } from '../../lib/db.js';
import { diaBR, lerConfig } from './missoes.js';

const FUSO_MS = 3 * 3600e3;
export const CHAVES_GEMINI = ['gemini_conversa', 'gemini_voz', 'gemini_transcricao', 'gemini_missoes', 'gemini_rotinas', 'gemini_pesquisa', 'gemini_foto'];

function inicioDoDiaBR() {
  const d = new Date(Date.now() - FUSO_MS);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + FUSO_MS).toISOString();
}

export async function dadosDoMonitor(env, u) {
  const dias = [];
  for (let i = 0; i < 7; i++) dias.push(diaBR(new Date(Date.now() - i * 864e5)));
  const hoje = dias[0];
  const linhas = await db(env).all('SELECT dia, chave, quantidade FROM jean_uso WHERE dia >= ?', dias[6]);
  const porDia = {};
  for (const l of linhas) (porDia[l.dia] = porDia[l.dia] || {})[l.chave] = l.quantidade;
  const config = await lerConfig(env);
  const estados = await db(env).all('SELECT estado, COUNT(*) AS n FROM jean_missoes WHERE usuario_id = ? GROUP BY estado', u.id);
  const ativas = await db(env).all(
    "SELECT id, titulo, estado, erro, proxima_em, chamadas FROM jean_missoes WHERE usuario_id = ? AND estado IN ('planejando', 'andamento', 'esperando', 'erro') ORDER BY atualizada_em DESC LIMIT 10", u.id,
  );
  const concluidasHoje = await db(env).first(
    "SELECT COUNT(*) AS n FROM jean_missoes WHERE usuario_id = ? AND estado = 'concluida' AND concluida_em >= ?", u.id, inicioDoDiaBR(),
  );
  const lembretes = await db(env).first("SELECT COUNT(*) AS n FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo'", u.id);
  const proximo = await db(env).first("SELECT texto, quando FROM jean_lembretes WHERE usuario_id = ? AND estado = 'ativo' ORDER BY quando LIMIT 1", u.id);
  const eventos = await db(env).all('SELECT quando, tipo, origem, texto, missao_id FROM jean_eventos ORDER BY quando DESC LIMIT 30');
  const desp = await db(env).first("SELECT valor FROM jean_config WHERE chave = 'despertador_ultima'");
  let despertador = null, relogio = null;
  try { despertador = desp ? JSON.parse(desp.valor) : null; } catch { /* nada */ }
  const rel = await db(env).first("SELECT valor FROM jean_config WHERE chave = 'despertador_worker'");
  try { relogio = rel ? JSON.parse(rel.valor) : null; } catch { /* nada */ }
  return {
    agora: new Date().toISOString(),
    hoje, uso_hoje: porDia[hoje] || {},
    semana: dias.map((d) => ({ dia: d, gemini: CHAVES_GEMINI.reduce((s, k) => s + ((porDia[d] || {})[k] || 0), 0), erros: (porDia[d] || {}).erros || 0 })),
    config,
    missoes: { por_estado: Object.fromEntries(estados.map((e) => [e.estado, e.n])), ativas, concluidas_hoje: concluidasHoje.n },
    lembretes: { ativos: lembretes.n, proximo },
    eventos,
    despertador, // { quando, fez } - a batida que chegou (despertador.js)
    relogio,     // { quando, ok, erro } - o Worker anotando que acordou (19/12)
  };
}

export async function salvarConfig(env, corpo) {
  const t = new Date().toISOString(), mudou = {};
  if (typeof corpo.trabalhar_sozinha === 'boolean') {
    await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
      'trabalhar_sozinha', corpo.trabalhar_sozinha ? '1' : '0', t);
    mudou.trabalhar_sozinha = corpo.trabalhar_sozinha;
  }
  if (corpo.teto_gemini_dia !== undefined) {
    const n = Math.round(Number(corpo.teto_gemini_dia));
    if (!(n >= 10 && n <= 1000)) return { erro: 'O teto diário deve ficar entre 10 e 1000 pedidos.' };
    await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
      'teto_gemini_dia', String(n), t);
    mudou.teto_gemini_dia = n;
  }
  return { mudou };
}
