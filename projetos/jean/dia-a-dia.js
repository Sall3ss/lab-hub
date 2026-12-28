// projetos/jean/dia-a-dia.js - a Jean como agente pessoal (pedido do dono, 28/12/2026).
// Lab Hub, Claude (Opus 5.5), 28/12/2026.
//
//  6 e 9. DATAS: prazos ("IPVA vence 15/01", "trocar o filtro a cada 6 meses") e aniversários.
//     O dono diz o que é e a data e ela marca (sem cartão: ele pediu; apagar pede confirmação).
//     Avisos no Telegram às 9h: prazo 7 dias antes, 1 dia antes e no dia; aniversário 1 dia
//     antes e no dia (com uma sugestão de mensagem, que ele manda se quiser). Botões "Resolvi"
//     e "Lembrar amanhã". Prazo que repete anda para a próxima data quando ele resolve.
//  7. COBRAR o combinado: "amanhã ligo pro dentista" -> a Jean PROPÕE (cartão) perguntar depois.
//     Vira um lembrete do tipo 'cobranca' (mesma fila); no Telegram vem com "Fiz" / "Ainda não,
//     amanhã" / "Esquece".
//  8. ROTINA QUE INSISTE (remédio, água): repete o aviso no Telegram a cada N min (até 4 vezes)
//     até ele tocar em "Feito" (ou dizer "tomei"). Fica o histórico dos dias.
// 10. CARDÁPIO da semana: a Jean monta na conversa e PROPÕE salvar (cartão); ao confirmar, os
//     ingredientes vão para a lista de compras. "Acabou o café" põe na lista na hora.
// 12. HÁBITOS: meta de vezes por semana, dias marcados e "como estou essa semana?".
//
// Nada disso vai ao Gemini sem o dono estar conversando; os avisos saem do despertador.

import { db } from '../../lib/db.js';
import { adicionar as adicionarNaLista, juntar } from './listas.js';
import { calcularQuando, quandoEmTexto, criarLembrete } from './lembretes.js';

const FUSO_MS = 3 * 3600e3;
const limpo = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
export const hojeBR = (ms = Date.now()) => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
const horaBR = (ms = Date.now()) => new Date(ms - FUSO_MS).getUTCHours();
const somaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
const dataCurta = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function somaMeses(d, n) {
  const [a, m, dia] = d.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(dia, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/** "2027-01-15", "15/01", "15/01/2027", "15-1". Sem ano: a próxima vez que essa data chega. */
export function lerData(v, { futura = true } = {}) {
  const t = String(v || '').trim();
  let a, m, d;
  let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (x) [a, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/))) {
    d = Number(x[1]); m = Number(x[2]); a = x[3] ? Number(x[3].length === 2 ? '20' + x[3] : x[3]) : null;
  } else return null;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const hoje = hojeBR();
  const monta = (ano) => `${ano}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let r = monta(a || Number(hoje.slice(0, 4)));
  if (new Date(r + 'T12:00:00Z').toISOString().slice(0, 10) !== r) return null; // 31/02
  if (!a && futura && r < hoje) r = monta(Number(hoje.slice(0, 4)) + 1);
  return r;
}

// ================================================================== datas
const MAX_DATAS = 200;

function avisarPadrao(tipo) { return tipo === 'aniversario' ? '1,0' : '7,1,0'; }

export async function marcarData(env, u, a) {
  const tipo = a.tipo === 'aniversario' ? 'aniversario' : 'prazo';
  const titulo = limpo(a.titulo, 120);
  if (!titulo) return { erro: tipo === 'aniversario' ? 'de quem é o aniversário?' : 'o que vence (ou o que é)?' };
  const data = lerData(a.data, { futura: true });
  if (!data) return { erro: 'data inválida (use DD/MM ou DD/MM/AAAA)' };
  let ano = null;
  if (tipo === 'aniversario') {
    const x = String(a.data || '').match(/(\d{4})/) || String(a.ano_nascimento || '').match(/^(\d{4})$/);
    if (x && Number(x[1]) < Number(hojeBR().slice(0, 4))) ano = Number(x[1]);
  }
  let dataFinal = data;
  if (tipo === 'aniversario') { // aniversário é sempre a próxima vez
    const mmdd = data.slice(5);
    const esteAno = hojeBR().slice(0, 4) + '-' + mmdd;
    dataFinal = esteAno >= hojeBR() ? esteAno : (Number(hojeBR().slice(0, 4)) + 1) + '-' + mmdd;
  } else if (data < hojeBR()) return { erro: 'essa data já passou' };
  const repete = tipo === 'aniversario' ? 12 : Math.min(Math.max(parseInt(a.repete_meses, 10) || 0, 0), 120);
  let avisar = String(a.avisar_dias || '').split(/[\s,;]+/).filter((x) => /^\d+$/.test(x)).map(Number).filter((n) => n <= 60);
  avisar = avisar.length ? [...new Set(avisar)].sort((x, y) => y - x).join(',') : avisarPadrao(tipo);
  const n = await db(env).first("SELECT COUNT(*) AS n FROM jean_datas WHERE usuario_id = ? AND estado = 'aberta'", u.id);
  if (n.n >= MAX_DATAS) return { erro: 'muitas datas abertas; resolva ou apague algumas' };
  const igual = await db(env).first("SELECT id FROM jean_datas WHERE usuario_id = ? AND estado = 'aberta' AND tipo = ? AND lower(titulo) = lower(?)", u.id, tipo, titulo);
  if (igual) {
    await db(env).run("UPDATE jean_datas SET data = ?, repete_meses = ?, avisar_dias = ?, ano_nascimento = COALESCE(?, ano_nascimento), avisos_feitos = '[]' WHERE id = ?", dataFinal, repete, avisar, ano, igual.id);
    return { id: igual.id, tipo, titulo, data: dataFinal, repete_meses: repete, avisar_dias: avisar, atualizada: true };
  }
  const r = await db(env).run(
    'INSERT INTO jean_datas (usuario_id, tipo, titulo, data, ano_nascimento, repete_meses, avisar_dias, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    u.id, tipo, titulo, dataFinal, ano, repete, avisar, new Date().toISOString(),
  );
  return { id: r.meta.last_row_id, tipo, titulo, data: dataFinal, repete_meses: repete, avisar_dias: avisar };
}

function idadeEm(d) { return d.ano_nascimento ? Number(d.data.slice(0, 4)) - d.ano_nascimento : null; }
function emTexto(d) {
  const falta = diasEntre(hojeBR(), d.data);
  const quando = falta === 0 ? 'hoje' : falta === 1 ? 'amanhã' : falta < 0 ? `venceu há ${-falta} dia${falta === -1 ? '' : 's'}` : `em ${falta} dias`;
  return { ...d, dia_semana: DIAS_SEMANA[new Date(d.data + 'T12:00:00Z').getUTCDay()], faltam_dias: falta, quando, idade: d.tipo === 'aniversario' ? idadeEm(d) : undefined };
}

export async function listarDatas(env, u, { feitas = false } = {}) {
  const l = await db(env).all(
    `SELECT id, tipo, titulo, data, ano_nascimento, repete_meses, avisar_dias, estado, feita_em FROM jean_datas WHERE usuario_id = ? AND estado = ? ORDER BY data LIMIT 200`,
    u.id, feitas ? 'feita' : 'aberta',
  );
  return l.map(emTexto);
}

export async function dataPorId(env, u, id) {
  return db(env).first('SELECT * FROM jean_datas WHERE id = ? AND usuario_id = ?', Number(id), u.id);
}

/** Resolvido: repete = próxima data; uma vez só = feita. */
export async function resolverData(env, u, id) {
  const d = await dataPorId(env, u, id);
  if (!d || d.estado !== 'aberta') return null;
  if (d.repete_meses > 0) {
    let prox = somaMeses(d.data, d.repete_meses);
    while (prox < hojeBR()) prox = somaMeses(prox, d.repete_meses);
    await db(env).run("UPDATE jean_datas SET data = ?, avisos_feitos = '[]' WHERE id = ?", prox, d.id);
    return { ...d, proxima: prox };
  }
  await db(env).run("UPDATE jean_datas SET estado = 'feita', feita_em = ? WHERE id = ?", new Date().toISOString(), d.id);
  return { ...d, estado: 'feita' };
}

export async function reabrirData(env, u, id) {
  const r = await db(env).run("UPDATE jean_datas SET estado = 'aberta', feita_em = NULL, avisos_feitos = '[]' WHERE id = ? AND usuario_id = ? AND estado = 'feita'", Number(id), u.id);
  return r.meta.changes > 0;
}

export async function apagarData(env, u, id) {
  const d = await dataPorId(env, u, id);
  if (!d) return null;
  await db(env).run('DELETE FROM jean_datas WHERE id = ?', d.id);
  return d;
}

const SUGESTOES = [
  'Feliz aniversário, {n}! Que esse novo ano venha com muita saúde, paz e conquistas. Um abraço!',
  'Parabéns, {n}! Tudo de bom pra você hoje e sempre. Aproveita o seu dia!',
  '{n}, feliz aniversário! Muita alegria, saúde e sucesso nesse novo ciclo. 🎉',
];
function sugestao(nome, id) { return SUGESTOES[id % SUGESTOES.length].replace('{n}', nome.split(' ')[0]); }

// Aniversário passou: vai para o ano que vem. Prazo atrasado: avisa uma vez ("v").
async function arrumarPassadas(env, u) {
  const hoje = hojeBR();
  const velhas = await db(env).all("SELECT * FROM jean_datas WHERE usuario_id = ? AND estado = 'aberta' AND tipo = 'aniversario' AND data < ?", u.id, hoje);
  for (const d of velhas) await db(env).run("UPDATE jean_datas SET data = ?, avisos_feitos = '[]' WHERE id = ?", somaMeses(d.data, 12), d.id);
}

/** Para o despertador: mensagens das datas de hoje (uma vez por dia, a partir das 9h). */
export async function avisosDeDatas(env, u, { forcar = false } = {}) {
  if (!forcar && horaBR() < 9) return [];
  const hoje = hojeBR(), marca = 'dd_feito:' + u.id;
  const feito = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', marca);
  if (!forcar && feito && feito.valor === hoje) return [];
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em', marca, hoje, new Date().toISOString());
  await arrumarPassadas(env, u);
  const l = await db(env).all("SELECT * FROM jean_datas WHERE usuario_id = ? AND estado = 'aberta' AND data <= ? ORDER BY data", u.id, somaDias(hoje, 60));
  const msgs = [];
  for (const d of l) {
    const falta = diasEntre(hoje, d.data);
    const feitos = JSON.parse(d.avisos_feitos || '[]');
    const quer = d.avisar_dias.split(',').map(Number);
    let chave = null;
    if (falta < 0) chave = feitos.includes('v') ? null : 'v';
    else if (quer.includes(falta) && !feitos.includes(String(falta))) chave = String(falta);
    // passou um aviso sem mandar (despertador parado): o mais próximo que ainda vale
    else if (falta >= 0 && !feitos.length && quer.some((q) => q > falta) && falta <= Math.max(...quer)) chave = String(falta);
    if (!chave) continue;
    await db(env).run('UPDATE jean_datas SET avisos_feitos = ? WHERE id = ?', JSON.stringify([...feitos, chave]), d.id);
    const quando = falta === 0 ? 'hoje' : falta === 1 ? 'amanhã' : falta < 0 ? `venceu dia ${dataCurta(d.data)}` : `em ${falta} dias (${DIAS_SEMANA[new Date(d.data + 'T12:00:00Z').getUTCDay()]}, ${dataCurta(d.data)})`;
    if (d.tipo === 'aniversario') {
      const idade = idadeEm(d);
      const texto = falta === 0
        ? `🎂 Hoje é aniversário de ${d.titulo}${idade ? ` (${idade} anos)` : ''}.\n\nSugestão de mensagem:\n${sugestao(d.titulo, d.id)}`
        : `🎂 ${falta === 1 ? 'Amanhã' : quando.charAt(0).toUpperCase() + quando.slice(1)} é aniversário de ${d.titulo}${idade ? ` (${idade} anos)` : ''}.`;
      msgs.push({ texto, teclado: null });
    } else {
      const texto = (falta < 0 ? '⚠️ ' : '📅 ') + `${d.titulo}: ${falta < 0 ? quando + ' e ainda está aberto' : 'vence ' + quando}.` + (d.repete_meses ? ` (repete a cada ${d.repete_meses} ${d.repete_meses === 1 ? 'mês' : 'meses'})` : '');
      msgs.push({ texto, teclado: { inline_keyboard: [[{ text: '✅ Resolvi', callback_data: `dt:${d.id}:f` }, { text: 'Lembrar amanhã', callback_data: `dt:${d.id}:a` }]] } });
    }
  }
  return msgs;
}

// ================================================================== cobrança (7)
export async function validarCobranca(env, u, a) {
  const texto = limpo(a.texto, 200).replace(/[.?!]+$/, '');
  if (!texto) return { erro: 'o que perguntar depois?' };
  const q = calcularQuando({ horario: limpo(a.horario, 5) || '18:00', data: limpo(a.data, 10) || null });
  if (q.erro) return { erro: q.erro };
  return { args: { texto, quando: q.iso }, resumo: `Te perguntar ${quandoEmTexto(q.iso)} se você já conseguiu ${texto}` };
}
export async function aplicarCobranca(env, u, args, conversaId) {
  const r = await criarLembrete(env, u, { texto: args.texto, quando: args.quando, conversaId, tipo: 'cobranca' });
  if (r.erro) throw new Error(r.erro);
  return { lembrete_id: r.id };
}
export const tecladoCobranca = (id) => ({ inline_keyboard: [[{ text: '✅ Fiz', callback_data: `cb:${id}:s` }, { text: 'Ainda não, amanhã', callback_data: `cb:${id}:a` }, { text: 'Esquece', callback_data: `cb:${id}:x` }]] });

// ================================================================== rotina que insiste (8)
export const MAX_REPETICOES = 4;
export async function registrarVez(env, r) {
  const dia = hojeBR(), agora = new Date().toISOString();
  await db(env).run(
    `INSERT INTO jean_rotina_vezes (rotina_id, usuario_id, dia, avisada_em, repeticoes) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT(rotina_id, dia) DO UPDATE SET avisada_em = excluded.avisada_em`, r.id, r.usuario_id, dia, agora,
  );
  return (await db(env).first('SELECT id FROM jean_rotina_vezes WHERE rotina_id = ? AND dia = ?', r.id, dia)).id;
}
export const tecladoVez = (id) => ({ inline_keyboard: [[{ text: '✅ Feito', callback_data: `ri:${id}` }]] });

export async function confirmarVez(env, u, id) {
  const v = await db(env).first('SELECT v.*, r.titulo FROM jean_rotina_vezes v JOIN jean_rotinas r ON r.id = v.rotina_id WHERE v.id = ? AND v.usuario_id = ?', Number(id), u.id);
  if (!v) return null;
  if (!v.confirmada_em) await db(env).run('UPDATE jean_rotina_vezes SET confirmada_em = ? WHERE id = ?', new Date().toISOString(), v.id);
  return v;
}

/** "tomei o remédio", "já bebi água", "feito": a vez aberta de hoje (a mais recente). */
export async function confirmarUltimaVez(env, u, palavra) {
  const abertas = await db(env).all(
    'SELECT v.id, r.titulo, r.texto FROM jean_rotina_vezes v JOIN jean_rotinas r ON r.id = v.rotina_id WHERE v.usuario_id = ? AND v.dia = ? AND v.confirmada_em IS NULL ORDER BY v.avisada_em DESC',
    u.id, hojeBR(),
  );
  if (!abertas.length) return null;
  const p = semAcento(palavra || '');
  // com palavra ("tomei o remédio"): só a rotina que tem essa palavra; sem ("feito"): a mais recente
  const alvo = p ? abertas.find((x) => semAcento(x.titulo + ' ' + x.texto).split(/\W+/).some((w) => w.length > 3 && p.split(/\W+/).includes(w))) : abertas[0];
  if (!alvo) return null;
  await db(env).run('UPDATE jean_rotina_vezes SET confirmada_em = ? WHERE id = ?', new Date().toISOString(), alvo.id);
  return alvo;
}

/** Para o despertador: avisos que ainda não foram confirmados e já passaram do intervalo. */
export async function insistentesNaVez(env) {
  const l = await db(env).all(
    `SELECT v.id, v.usuario_id, v.avisada_em, v.repeticoes, r.titulo, r.texto, r.insistir FROM jean_rotina_vezes v JOIN jean_rotinas r ON r.id = v.rotina_id
     WHERE v.confirmada_em IS NULL AND v.dia = ? AND r.insistir > 0 AND v.repeticoes < ? LIMIT 20`, hojeBR(), MAX_REPETICOES,
  );
  const agora = Date.now(), vez = [];
  for (const v of l) {
    if (agora - new Date(v.avisada_em).getTime() < v.insistir * 60000 - 30000) continue;
    const r = await db(env).run('UPDATE jean_rotina_vezes SET avisada_em = ?, repeticoes = repeticoes + 1 WHERE id = ? AND avisada_em = ?', new Date(agora).toISOString(), v.id, v.avisada_em);
    if (!r.meta.changes) continue;
    const ultima = v.repeticoes + 1 >= MAX_REPETICOES;
    vez.push({ usuario_id: v.usuario_id, texto: `🔁 Ainda não vi o OK: ${v.texto}.${ultima ? ' (último aviso de hoje)' : ''}`, teclado: tecladoVez(v.id) });
  }
  return vez;
}

/** Histórico dos últimos 7 dias das rotinas que insistem (para o Pulso). */
export async function historicoDasVezes(env, u) {
  const l = await db(env).all('SELECT id, rotina_id, dia, confirmada_em, repeticoes FROM jean_rotina_vezes WHERE usuario_id = ? AND dia >= ? ORDER BY dia', u.id, somaDias(hojeBR(), -6));
  const por = {};
  for (const v of l) (por[v.rotina_id] = por[v.rotina_id] || []).push({ id: v.id, dia: v.dia, feito: !!v.confirmada_em, hora: v.confirmada_em ? new Date(new Date(v.confirmada_em).getTime() - FUSO_MS).toISOString().slice(11, 16) : null });
  return por;
}

// ================================================================== hábitos (12)
const MAX_HABITOS = 20;
const segundaDa = (d) => { const x = new Date(d + 'T12:00:00Z'); return somaDias(d, -((x.getUTCDay() + 6) % 7)); };

export async function criarHabito(env, u, { nome, vezes_semana }) {
  const n = limpo(nome, 40).toLowerCase();
  if (n.length < 2) return { erro: 'qual hábito?' };
  const v = Math.min(Math.max(parseInt(vezes_semana, 10) || 7, 1), 7);
  const ja = await db(env).first('SELECT id, ativo FROM jean_habitos WHERE usuario_id = ? AND nome = ?', u.id, n);
  if (ja) { await db(env).run('UPDATE jean_habitos SET vezes_semana = ?, ativo = 1 WHERE id = ?', v, ja.id); return { id: ja.id, nome: n, vezes_semana: v, atualizado: true }; }
  const q = await db(env).first('SELECT COUNT(*) AS n FROM jean_habitos WHERE usuario_id = ? AND ativo = 1', u.id);
  if (q.n >= MAX_HABITOS) return { erro: `já há ${MAX_HABITOS} hábitos` };
  const r = await db(env).run('INSERT INTO jean_habitos (usuario_id, nome, vezes_semana, criado_em) VALUES (?, ?, ?, ?)', u.id, n, v, new Date().toISOString());
  return { id: r.meta.last_row_id, nome: n, vezes_semana: v };
}

export async function acharHabito(env, u, nome) {
  const l = await db(env).all('SELECT id, nome, vezes_semana FROM jean_habitos WHERE usuario_id = ? AND ativo = 1', u.id);
  if (/^\d+$/.test(String(nome))) return l.find((h) => h.id === Number(nome)) || null;
  const n = semAcento(nome).replace(/^(a|o|na|no|de|da|do)\s+/, '');
  if (!n) return null;
  return l.find((h) => semAcento(h.nome) === n) || l.find((h) => n.includes(semAcento(h.nome)) || semAcento(h.nome).includes(n)) || null;
}

export async function marcarHabito(env, u, { habito, dia, marcado = true }) {
  const h = await acharHabito(env, u, habito);
  if (!h) return { erro: `não achei o hábito "${habito}"` };
  const d = !dia || dia === 'hoje' ? hojeBR() : dia === 'ontem' ? somaDias(hojeBR(), -1) : lerData(dia, { futura: false });
  if (!d || d > hojeBR() || d < somaDias(hojeBR(), -30)) return { erro: 'só dá para marcar de hoje até 30 dias atrás' };
  if (marcado) await db(env).run('INSERT OR IGNORE INTO jean_habitos_dias (habito_id, dia, marcado_em) VALUES (?, ?, ?)', h.id, d, new Date().toISOString());
  else await db(env).run('DELETE FROM jean_habitos_dias WHERE habito_id = ? AND dia = ?', h.id, d);
  const st = (await estadoHabitos(env, u)).find((x) => x.id === h.id);
  return { habito: h.nome, dia: d, marcado, semana: st };
}

export async function apagarHabito(env, u, id) {
  const h = await db(env).first('SELECT id, nome FROM jean_habitos WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!h) return null;
  await db(env).run('DELETE FROM jean_habitos_dias WHERE habito_id = ?', h.id);
  await db(env).run('DELETE FROM jean_habitos WHERE id = ?', h.id);
  return h;
}

/** Cada hábito: últimos 7 dias, vezes nesta semana (seg-dom), meta e semanas seguidas batidas. */
export async function estadoHabitos(env, u) {
  const hs = await db(env).all('SELECT id, nome, vezes_semana FROM jean_habitos WHERE usuario_id = ? AND ativo = 1 ORDER BY id', u.id);
  if (!hs.length) return [];
  const hoje = hojeBR(), desde = somaDias(segundaDa(hoje), -7 * 12);
  const marcas = await db(env).all(`SELECT habito_id, dia FROM jean_habitos_dias WHERE habito_id IN (${hs.map(() => '?').join(',')}) AND dia >= ?`, ...hs.map((h) => h.id), desde);
  const seg = segundaDa(hoje);
  return hs.map((h) => {
    const dias = new Set(marcas.filter((m) => m.habito_id === h.id).map((m) => m.dia));
    const ultimos7 = [...Array(7)].map((_, i) => { const d = somaDias(hoje, i - 6); return { dia: d, feito: dias.has(d), semana: DIAS_SEMANA[new Date(d + 'T12:00:00Z').getUTCDay()].slice(0, 3) }; });
    const naSemana = [...dias].filter((d) => d >= seg).length;
    let seguidas = 0;
    for (let k = 1; k <= 12; k++) {
      const ini = somaDias(seg, -7 * k), fim = somaDias(ini, 6);
      if ([...dias].filter((d) => d >= ini && d <= fim).length >= h.vezes_semana) seguidas++; else break;
    }
    if (naSemana >= h.vezes_semana) seguidas++;
    let diasSeguidos = 0;
    for (let d = dias.has(hoje) ? hoje : somaDias(hoje, -1); dias.has(d); d = somaDias(d, -1)) diasSeguidos++;
    return { id: h.id, nome: h.nome, meta_semana: h.vezes_semana, nesta_semana: naSemana, falta_na_semana: Math.max(0, h.vezes_semana - naSemana), semanas_seguidas_batidas: seguidas, dias_seguidos: diasSeguidos, ultimos_7_dias: ultimos7, hoje: dias.has(hoje) };
  });
}

// ================================================================== cardápio (10)
const chaveCardapio = (u) => 'cardapio:' + u.id;
export async function lerCardapio(env, u) {
  const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chaveCardapio(u));
  try { return l ? JSON.parse(l.valor) : null; } catch { return null; }
}
export function validarCardapio(a) {
  const dias = (Array.isArray(a.dias) ? a.dias : []).slice(0, 7).map((d) => ({ dia: limpo(d.dia, 20), almoco: limpo(d.almoco, 120), jantar: limpo(d.jantar, 120) })).filter((d) => d.dia && (d.almoco || d.jantar));
  if (!dias.length) return { erro: 'o cardápio precisa de pelo menos um dia com almoço ou jantar' };
  const ingredientes = [...new Set((Array.isArray(a.ingredientes) ? a.ingredientes : []).map((x) => limpo(x, 60).toLowerCase()).filter(Boolean))].slice(0, 40);
  const resumo = `Salvar o cardápio (${dias.map((d) => d.dia).join(', ')})` + (ingredientes.length ? ` e pôr ${ingredientes.length} ingrediente${ingredientes.length > 1 ? 's' : ''} na lista de compras: ${ingredientes.slice(0, 10).join(', ')}${ingredientes.length > 10 ? '...' : ''}` : '');
  return { args: { dias, ingredientes }, resumo };
}
export async function salvarCardapio(env, u, { dias, ingredientes }) {
  const c = { semana_de: segundaDa(hojeBR()), salvo_em: new Date().toISOString(), dias, ingredientes };
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em', chaveCardapio(u), JSON.stringify(c), c.salvo_em);
  let lista = null;
  if (ingredientes.length) lista = await adicionarNaLista(env, u, 'compras', ingredientes);
  return { salvo: true, na_lista: lista ? lista.adicionados : [], ja_estavam: lista ? lista.ja_estavam : [] };
}
export async function apagarCardapio(env, u) { await db(env).run('DELETE FROM jean_config WHERE chave = ?', chaveCardapio(u)); }

// ================================================================== tudo junto (tela e Jean)
export async function dadosDoDiaADia(env, u) {
  const [datas, feitas, habitos, cardapio] = await Promise.all([listarDatas(env, u), listarDatas(env, u, { feitas: true }), estadoHabitos(env, u), lerCardapio(env, u)]);
  return { hoje: hojeBR(), datas, datas_feitas: feitas.slice(-20).reverse(), habitos, cardapio };
}

// ================================================================== pedido direto (sem Gemini)
function semNome(t) {
  return semAcento(t).replace(/[.!?]+$/, '').replace(/,?\s*(por favor|pf)$/, '').replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/, '').trim();
}

/** "acabou o café", "tomei o remédio", "fui na academia", "marca leitura hoje". */
export async function diaADiaDireto(env, u, original) {
  const t = semNome(original);
  if (t.length > 80) return null;
  let m;
  if ((m = t.match(/^(?:acabou|acabaram|ta acabando|esta acabando|estao acabando)\s+(?:o |a |os |as )(.{2,40})$/))) {
    // o item vai para a lista como o dono falou (com acento): mesmo trecho no texto original
    const original2 = String(original).trim().replace(/[.!?]+$/, '').replace(/,?\s*(por favor|pf)$/i, '');
    const doFim = original2.slice(original2.length - m[1].length);
    const item = (semAcento(doFim) === m[1] ? doFim.toLowerCase() : m[1]).replace(/\s+(aqui|em casa|de novo)$/, '');
    // "acabou a reunião" não é compra: na dúvida, a Jean normal decide
    if (/\b(tempo|bateria|paciencia|internet|luz|agua|energia|reuniao|jogo|filme|aula|episodio|serie|live|video|trabalho|expediente|prazo|timer|show|corrida|partida|festa|ferias|semana|mes|dia|ano|novela|missao|conversa|gas do carro|gasolina|credito|dinheiro|sinal)\b/.test(semAcento(item))) return null;
    const r = await adicionarNaLista(env, u, 'compras', [item]);
    if (r.erro) return null;
    return { resposta: r.adicionados.length ? `Pus ${juntar(r.adicionados)} na lista de compras.` : `${juntar(r.ja_estavam)} já está na lista de compras.`, ferramenta: 'lista_adicionar' };
  }
  if ((m = t.match(/^(?:ja\s+)?(?:tomei|bebi|fiz|feito|pronto, tomei|ja tomei|ja bebi)(?:\s+(?:o |a |os |as )?(.{2,40}))?$/)) && !/\b(academia|leitura|caminhada|corrida)\b/.test(t)) {
    const v = await confirmarUltimaVez(env, u, m[1] || '');
    if (v) return { resposta: `Anotado: ${v.titulo} feito hoje. ✅`, ferramenta: 'rotina_feito' };
    if (!m[1]) return null;
  }
  if ((m = t.match(/^(?:marca|marcar|marque|fiz|fui na|fui no|fui pra|fui para a?|treinei na|treinei no)\s+(?:o |a )?(.{2,30}?)(?:\s+(hoje|ontem))?$/))) {
    const h = await acharHabito(env, u, m[1]);
    if (!h) return null;
    const r = await marcarHabito(env, u, { habito: h.id, dia: m[2] || 'hoje' });
    if (r.erro) return null;
    const s = r.semana;
    return { resposta: `Marquei ${h.nome} ${m[2] === 'ontem' ? 'ontem' : 'hoje'}. Nesta semana: ${s.nesta_semana} de ${s.meta_semana}${s.falta_na_semana ? `, falta${s.falta_na_semana > 1 ? 'm' : ''} ${s.falta_na_semana}` : ', meta batida 🎉'}.`, ferramenta: 'habito_marcar' };
  }
  return null;
}

// ================================================================== botões do Telegram
export async function botaoDoDiaADia(env, u, dados) {
  let m;
  if ((m = dados.match(/^dt:(\d+):([fa])$/))) {
    const d = await dataPorId(env, u, m[1]);
    if (!d) return { aviso: 'Não achei essa data' };
    if (m[2] === 'f') {
      const r = await resolverData(env, u, d.id);
      if (!r) return { aviso: 'Já estava resolvida', marca: '✅ Resolvido.' };
      return { aviso: 'Resolvido', marca: r.proxima ? `✅ Resolvido. Próxima vez: ${dataCurta(r.proxima)}/${r.proxima.slice(0, 4)}.` : '✅ Resolvido.' };
    }
    const q = calcularQuando({ horario: '09:00', data: somaDias(hojeBR(), 1) });
    await criarLembrete(env, u, { texto: `${d.titulo} (vence ${dataCurta(d.data)})`, quando: q.iso });
    return { aviso: 'Lembro amanhã às 9h', marca: '⏰ Lembro de novo amanhã às 9h.' };
  }
  if ((m = dados.match(/^cb:(\d+):([sax])$/))) {
    const l = await db(env).first("SELECT id, texto, quando, tipo, estado FROM jean_lembretes WHERE id = ? AND usuario_id = ? AND tipo = 'cobranca'", Number(m[1]), u.id);
    if (!l) return { aviso: 'Não achei' };
    if (l.estado === 'ativo') await db(env).run("UPDATE jean_lembretes SET estado = 'avisado', avisado_em = ? WHERE id = ?", new Date().toISOString(), l.id);
    if (m[2] === 's') return { aviso: 'Boa!', marca: '✅ Feito. Boa!' };
    if (m[2] === 'x') return { aviso: 'Esquecido', marca: '✖️ Tudo bem, não pergunto mais.' };
    const hora = new Date(new Date(l.quando).getTime() - FUSO_MS).toISOString().slice(11, 16);
    const q = calcularQuando({ horario: hora, data: somaDias(hojeBR(), 1) });
    await criarLembrete(env, u, { texto: l.texto, quando: q.iso, tipo: 'cobranca' });
    return { aviso: 'Pergunto amanhã', marca: `⏰ Combinado, pergunto de novo ${quandoEmTexto(q.iso)}.` };
  }
  if ((m = dados.match(/^ri:(\d+)$/))) {
    const v = await confirmarVez(env, u, m[1]);
    return v ? { aviso: 'Anotado', marca: '✅ Feito.' } : { aviso: 'Não achei' };
  }
  return { aviso: 'Não reconheci este botão' };
}
