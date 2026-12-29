// projetos/jean/rotinas.js - o que se repete (pedido do dono em 18/12/2026, opção A).
// Lab Hub, Claude (Opus 5.5), 18/12/2026.
//
//   "todo dia útil às 9h me dê o resumo do dia"     -> tipo 'pedido' (a Jean prepara na hora)
//   "toda sexta às 18h me lembre de fazer o backup" -> tipo 'lembrete' (fala o texto, sem Gemini)
//
// Quem dispara: a tela da Jean aberta (o tablet do setup) confere a cada 15 s e chama
// POST /rotinas/:id/disparar. O servidor "pega" a vez com um UPDATE condicionado (so o primeiro
// aparelho dispara) e ja marca a proxima. Atrasada mais de 3 h (tela fechada): pula para a
// proxima, sem falar velho. Com o despertador (ultimo da fila), `rotinasVencidas` roda sem tela.
// Tambem vai para o Telegram do dono (se ligado).

import { db } from '../../lib/db.js';
import { responder } from './motor.js';
import { instrucaoDeSistema } from './personalidade.js';
import { contextoParaJean } from './contexto.js';
import { declaracoesDeConsulta, executar } from './ferramentas.js';
import { somarUso, registrarEvento } from './missoes.js';
import { avisoSemFalha, avisoComBotoes } from './telegram.js';
import { registrarVez, tecladoVez } from './dia-a-dia.js';

const FUSO_MS = 3 * 3600e3; // Brasilia, UTC-3
const MAX_ROTINAS = 30;
const ATRASO_MAX_MS = 3 * 3600e3;
const NOMES_DIAS = ['', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const ABREV = { seg: 1, segunda: 1, ter: 2, terca: 2, 'terça': 2, qua: 3, quarta: 3, qui: 4, quinta: 4, sex: 5, sexta: 5, sab: 6, 'sáb': 6, sabado: 6, 'sábado': 6, dom: 7, domingo: 7 };

const limpo = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

/** 'todos' | 'uteis' | 'fim_de_semana' | 'seg,qua,sex' | '135' -> '135' (ou erro). */
export function lerDias(v) {
  const t = String(v == null || v === '' ? 'todos' : v).toLowerCase().trim();
  if (/^(todos|todo dia|todos os dias|diario|diariamente|1234567)$/.test(t)) return '1234567';
  if (/^(uteis|úteis|dias uteis|dias úteis|semana|12345)$/.test(t)) return '12345';
  if (/^(fim_de_semana|fim de semana|fins de semana|67)$/.test(t)) return '67';
  if (/^[1-7]+$/.test(t)) return [...new Set(t.split(''))].sort().join('');
  const nums = t.split(/[\s,;/]+/).filter((p) => p && p !== 'e').map((p) => ABREV[p.normalize('NFD').replace(/[\u0300-\u036f]/g, '')] || ABREV[p]);
  if (!nums.length || nums.some((n) => !n)) return null;
  return [...new Set(nums)].sort().join('');
}

export function diasEmTexto(d) {
  if (d === '1234567') return 'todo dia';
  if (d === '12345') return 'dias úteis';
  if (d === '67') return 'fim de semana';
  return d.split('').map((n) => NOMES_DIAS[Number(n)]).join(', ');
}

function lerHorario(h) {
  const m = String(h || '').trim().match(/^(\d{1,2})(?::|h)?(\d{2})?$/i);
  if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return null;
  return m[1].padStart(2, '0') + ':' + (m[2] || '00');
}

/** Proxima vez (ms UTC) depois de `depois`, no horario de Brasilia, num dos dias. */
export function proximaVez(horario, dias, depois = Date.now()) {
  const [hh, mm] = horario.split(':').map(Number);
  const base = new Date(depois - FUSO_MS); // "relogio de Brasilia" nos campos UTC
  for (let k = 0; k <= 8; k++) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + k, hh, mm));
    const semana = ((d.getUTCDay() + 6) % 7) + 1; // ISO: 1 = segunda
    const ms = d.getTime() + FUSO_MS;
    if (dias.includes(String(semana)) && ms > depois) return ms;
  }
  return null;
}

export function rotinaEmTexto(r) {
  return `${diasEmTexto(r.dias)} às ${r.horario}`;
}

export async function criarRotina(env, u, { titulo, tipo, texto, horario, dias, conversaId, insistir }) {
  const h = lerHorario(horario);
  if (!h) return { erro: 'horário inválido (use HH:MM)' };
  const d = lerDias(dias);
  if (!d) return { erro: 'dias inválidos (use todos, uteis, fim_de_semana ou dias como "seg,qua,sex")' };
  const tp = tipo === 'pedido' ? 'pedido' : 'lembrete';
  const tx = limpo(texto, 600);
  if (!tx) return { erro: 'falta o que a rotina faz (texto)' };
  const tt = limpo(titulo, 80) || limpo(tx, 60);
  const n = await db(env).first('SELECT COUNT(*) AS n FROM jean_rotinas WHERE usuario_id = ?', u.id);
  if (n.n >= MAX_ROTINAS) return { erro: `já há ${MAX_ROTINAS} rotinas; apague alguma antes` };
  const prox = new Date(proximaVez(h, d)).toISOString();
  // 28/12 (ideia 8): insistir = minutos entre os avisos até o dono confirmar (só tipo lembrete)
  const ins = tp === 'lembrete' && insistir ? Math.min(Math.max(insistir === true ? 15 : parseInt(insistir, 10) || 15, 5), 120) : 0;
  const r = await db(env).run(
    `INSERT INTO jean_rotinas (usuario_id, titulo, tipo, texto, horario, dias, ativa, proxima_em, conversa_id, criada_em, insistir)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`, u.id, tt, tp, tx, h, d, prox, conversaId || null, new Date().toISOString(), ins,
  );
  return { id: r.meta.last_row_id, titulo: tt, tipo: tp, texto: tx, horario: h, dias: d, proxima_em: prox, insistir: ins };
}

export async function listarRotinas(env, u) {
  return db(env).all(
    'SELECT id, titulo, tipo, texto, horario, dias, ativa, proxima_em, ultima_em, ultimo_resultado, insistir FROM jean_rotinas WHERE usuario_id = ? ORDER BY ativa DESC, horario LIMIT 60', u.id,
  );
}

export async function pausarRotina(env, u, id, ativa) {
  const r = await db(env).first('SELECT * FROM jean_rotinas WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!r) return null;
  const prox = ativa ? new Date(proximaVez(r.horario, r.dias)).toISOString() : r.proxima_em;
  await db(env).run('UPDATE jean_rotinas SET ativa = ?, proxima_em = ? WHERE id = ?', ativa ? 1 : 0, prox, r.id);
  return { ...r, ativa: ativa ? 1 : 0, proxima_em: prox };
}

export async function excluirRotina(env, u, id) {
  const r = await db(env).first('SELECT id, titulo FROM jean_rotinas WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!r) return null;
  await db(env).run('DELETE FROM jean_rotinas WHERE id = ?', r.id);
  return r;
}

/**
 * A tela (ou o despertador) chama na hora. Devolve:
 *   { disparou: false }                       outro aparelho ja pegou / nao era a hora
 *   { disparou: false, pulada: true }         atrasada demais: so marcou a proxima
 *   { disparou: true, titulo, fala, texto }   a tela fala `fala` e mostra `texto`
 */
export async function dispararRotina(env, u, id, nomeDono) {
  const r = await db(env).first('SELECT * FROM jean_rotinas WHERE id = ? AND usuario_id = ? AND ativa = 1', Number(id), u.id);
  if (!r || !r.proxima_em) return { disparou: false };
  const agora = Date.now(), quando = new Date(r.proxima_em).getTime();
  if (quando > agora + 15000) return { disparou: false }; // folga so para relogio adiantado do aparelho
  const prox = new Date(proximaVez(r.horario, r.dias, Math.max(agora, quando))).toISOString();
  const pegou = await db(env).run(
    'UPDATE jean_rotinas SET proxima_em = ?, ultima_em = ? WHERE id = ? AND proxima_em = ? AND ativa = 1',
    prox, new Date(agora).toISOString(), r.id, r.proxima_em,
  );
  if (!pegou.meta.changes) return { disparou: false };
  if (agora - quando > ATRASO_MAX_MS) return { disparou: false, pulada: true, proxima_em: prox };

  let texto = r.texto, fala;
  if (r.tipo === 'pedido') {
    try { texto = await prepararPedido(env, u, r, nomeDono); }
    catch (e) {
      texto = `Não consegui preparar a rotina "${r.titulo}" agora (${(e && e.message) || 'erro'}).`;
      await registrarEvento(env, 'erro', 'rotina', `Rotina "${r.titulo}": ${(e && e.message) || 'erro'}`).catch(() => {});
    }
    fala = texto;
  } else {
    fala = (nomeDono ? String(nomeDono).split(' ')[0] + ', ' : '') + 'lembrete: ' + r.texto + '.';
  }
  await db(env).run('UPDATE jean_rotinas SET ultimo_resultado = ? WHERE id = ?', texto.slice(0, 4000), r.id);
  await somarUso(env, 'rotinas_disparadas').catch(() => {});
  let vezId = null;
  if (r.insistir > 0 && r.tipo === 'lembrete') {
    vezId = await registrarVez(env, r);
    await avisoComBotoes(env, u.id, `rotina:${r.id}:${r.proxima_em}`, `🔁 Rotina: ${texto}`, tecladoVez(vezId)).catch((e) => console.error('[jean/rotina] telegram', e && e.message));
  } else await avisoSemFalha(env, u.id, `rotina:${r.id}:${r.proxima_em}`, (r.tipo === 'pedido' ? `🔁 **${r.titulo}**\n\n` : '🔁 **Rotina:** ') + texto);
  return { disparou: true, titulo: r.titulo, tipo: r.tipo, texto, fala, proxima_em: prox, vez_id: vezId };
}

// A Jean prepara a resposta (so ferramentas de CONSULTA: rotina nao grava nada sozinha).
async function prepararPedido(env, u, r, nomeDono) {
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }) +
    ', ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const sistema = instrucaoDeSistema({ nomeDono, hoje }) + '\n\n' + await contextoParaJean(env, u.id, null, 'Rotina agendada') +
    `\n\n## Esta é uma ROTINA agendada pelo dono ("${r.titulo}", ${rotinaEmTexto(r)})\nO dono não está digitando agora: a resposta vai ser FALADA no tablet e enviada no Telegram. Faça o que a rotina pede usando as ferramentas de consulta, e responda curto (até umas 6 frases), direto, sem tabela e sem código. Não pergunte nada de volta.`;
  let resposta = '', fim = null;
  const turno = { deFora: false }; // 29/12 (escudo.js): vale para a rotina inteira
  for await (const p of responder(env, {
    sistema, historico: [{ papel: 'usuario', conteudo: r.texto }],
    ferramentas: declaracoesDeConsulta(), executar: (nome, args) => executar(env, u, null, nome, args, null, { turno }),
  })) {
    if (p.fim) { fim = p; break; }
    if (p.texto) resposta += p.texto;
  }
  await somarUso(env, 'gemini_rotinas', (fim && fim.rodadas) || 1).catch(() => {});
  return resposta.trim() || 'A rotina rodou, mas o Gemini não escreveu nada.';
}

// Para o despertador (despertador.js, 19/12): rotinas vencidas de todos, para disparar sem tela.
export async function rotinasVencidas(env) {
  // Folga de 10 s: o cron dispara um pouco antes da virada do minuto (dispararRotina aceita 15 s).
  return db(env).all('SELECT id, usuario_id FROM jean_rotinas WHERE ativa = 1 AND proxima_em <= ? ORDER BY proxima_em LIMIT 10', new Date(Date.now() + 10000).toISOString());
}
