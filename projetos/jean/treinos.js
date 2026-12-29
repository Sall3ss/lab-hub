// projetos/jean/treinos.js - Treinos da Jean (pedido do dono em 29/12/2026): "uma página para
// ela me auxiliar com treinos, calistenia em casa e academia, para melhorar o condicionamento
// e perder peso; separar corretamente os treinos e me ajudar a montar o planejamento".
//
// - Perfil (nível, que dia é academia/casa/descanso, tempo, equipamento de casa, dores).
// - Gerador do PLANO DA SEMANA por regras fixas (nada de IA: igual toda vez, sem cota):
//     academia 1-3 dias = corpo inteiro A/B/C; 4+ = superior/inferior; sempre com cardio no fim
//     (perder peso = treino de força + cardio + alimentação). Casa = circuito de calistenia
//     (A força, B condicionamento). Dor no joelho/ombro/lombar/punho tira os exercícios de risco.
// - Registro do treino feito (séries, repetições, carga), sugestão de progressão, peso.
// - Ferramentas da Jean (consulta e registro) e comandos diretos sem Gemini.
// Página: public/projetos/jean/treinos/ (/treinos). Tabelas: migration 0062.
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { EXERCICIOS, POR_ID, GRUPOS, EQUIPAMENTOS, acharExercicio, semAcento } from './treinos-catalogo.js';
import { hojeBR, acharHabito, marcarHabito } from './dia-a-dia.js';

export const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
export const NOME_DIA = { seg: 'segunda', ter: 'terça', qua: 'quarta', qui: 'quinta', sex: 'sexta', sab: 'sábado', dom: 'domingo' };
const NIVEIS = ['iniciante', 'intermediario', 'avancado'];
const ALVO = { iniciante: 1, intermediario: 2, avancado: 3 };
const limpo = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const somaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export function diaDaSemana(dia = hojeBR()) { return ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][new Date(dia + 'T12:00:00Z').getUTCDay()]; }

// ------------------------------------------------------------------ perfil
function lerJSON(t, padrao) { try { const v = JSON.parse(t); return v == null ? padrao : v; } catch { return padrao; } }

export async function lerPerfil(env, u) {
  const p = await db(env).first('SELECT * FROM jean_treino_perfil WHERE usuario_id = ?', u.id);
  if (!p) return null;
  return { nivel: p.nivel, dias: lerJSON(p.dias, {}), minutos: p.minutos, equipamento: lerJSON(p.equipamento, []), limitacoes: p.limitacoes || '', atualizado_em: p.atualizado_em };
}

export function validarPerfil(c) {
  const nivel = NIVEIS.includes(c.nivel) ? c.nivel : null;
  if (!nivel) return { erro: 'Escolha o nível.' };
  const dias = {};
  for (const d of DIAS) if (['academia', 'casa'].includes((c.dias || {})[d])) dias[d] = c.dias[d];
  if (!Object.keys(dias).length) return { erro: 'Marque pelo menos um dia de treino.' };
  if (Object.keys(dias).length > 6) return { erro: 'Deixe pelo menos um dia de descanso na semana.' };
  const minutos = [30, 45, 60, 75, 90].includes(Number(c.minutos)) ? Number(c.minutos) : 60;
  const equipamento = (Array.isArray(c.equipamento) ? c.equipamento : []).filter((e) => EQUIPAMENTOS[e]);
  return { perfil: { nivel, dias, minutos, equipamento: [...new Set(equipamento)], limitacoes: limpo(c.limitacoes, 300) } };
}

/** Dores citadas no texto livre viram filtros. */
export function doresDe(texto) {
  const t = semAcento(texto);
  const d = [];
  if (/joelho/.test(t)) d.push('joelho');
  if (/ombro/.test(t)) d.push('ombro');
  if (/lombar|coluna|costas|hernia/.test(t)) d.push('lombar');
  if (/punho|pulso/.test(t)) d.push('punho');
  return d;
}

// ------------------------------------------------------------------ gerador do plano
// Vagas: lista de candidatos por ordem de preferência. Cada dia escolhe pelo nível, tirando o
// que a dor pede para evitar e o que precisa de equipamento que ele não tem em casa.
const VAGAS = {
  agachar: ['leg-press', 'agachamento-goblet', 'agachamento-barra'],
  peito: ['supino-halteres', 'chest-press', 'supino-reto-barra'],
  peito_inc: ['supino-inclinado-halteres', 'crossover', 'peck-deck', 'chest-press'],
  puxar_v: ['puxada-frente', 'barra-graviton'],
  puxar_h: ['remada-baixa', 'remada-unilateral', 'remada-curvada'],
  quadril: ['stiff', 'hip-thrust', 'mesa-flexora'],
  quadril2: ['hip-thrust', 'stiff', 'cadeira-flexora'],
  unilateral: ['afundo-halteres', 'bulgaro-halteres', 'leg-press'],
  ombro: ['desenvolvimento-maquina', 'desenvolvimento-halteres', 'elevacao-lateral'],
  ombro_lat: ['elevacao-lateral', 'face-pull'],
  ombro_tras: ['face-pull', 'crucifixo-inverso'],
  biceps: ['rosca-alternada', 'rosca-martelo', 'rosca-direta'],
  triceps: ['triceps-corda', 'triceps-frances'],
  extensora: ['cadeira-extensora', 'leg-press'],
  flexora: ['mesa-flexora', 'cadeira-flexora'],
  abducao: ['abducao-maquina', 'hip-thrust'],
  panturrilha: ['panturrilha-pe', 'panturrilha-sentado'],
  core: ['prancha', 'pallof', 'abdominal-polia', 'elevacao-pernas-paralela', 'dead-bug'],
  cardio: ['esteira-inclinada', 'bicicleta', 'eliptico', 'remo-ergometro'],
  // casa
  agachar_c: ['agachamento', 'agachamento-sumo', 'subida-degrau', 'afundo', 'bulgaro'],
  perna_c: ['afundo', 'subida-degrau', 'bulgaro', 'cadeirinha', 'agachamento-sumo'],
  empurrar_c: ['flexao-inclinada', 'flexao-joelhos', 'flexao', 'flexao-declinada', 'flexao-diamante'],
  puxar_c: ['remada-elastico', 'remada-halter-casa', 'barra-negativa', 'barra-fixa', 'superman', 'ytw'],
  gluteo_c: ['ponte-gluteo', 'ponte-unilateral', 'stiff-unilateral'],
  ombro_c: ['pike', 'elevacao-lateral-elastico', 'ytw'],
  braco_c: ['mergulho-cadeira', 'flexao-diamante', 'rosca-elastico'],
  core_c: ['prancha', 'dead-bug', 'prancha-lateral', 'abdominal-bicicleta', 'elevacao-pernas', 'hollow'],
  cardio_c: ['polichinelo-sem-salto', 'boxe-sombra', 'polichinelo', 'escalador', 'skipping', 'burpee'],
};

const MODELOS = {
  FB_A: { titulo: 'Corpo inteiro A', vagas: [['agachar', 0], ['peito', 0], ['puxar_h', 0], ['quadril', 0], ['ombro_lat', 0], ['core', 0]] },
  FB_B: { titulo: 'Corpo inteiro B', vagas: [['quadril2', 0], ['peito_inc', 0], ['puxar_v', 0], ['unilateral', 0], ['biceps', 0], ['triceps', 0], ['core', 1]] },
  FB_C: { titulo: 'Corpo inteiro C', vagas: [['agachar', 1], ['ombro', 0], ['puxar_h', 1], ['flexora', 0], ['peito', 1], ['panturrilha', 0], ['core', 2]] },
  SUP_A: { titulo: 'Superior A (peito, costas, ombros, braços)', vagas: [['peito', 0], ['puxar_v', 0], ['ombro', 0], ['puxar_h', 0], ['ombro_lat', 0], ['biceps', 0], ['triceps', 0], ['core', 0]] },
  SUP_B: { titulo: 'Superior B (peito, costas, ombros, braços)', vagas: [['peito_inc', 0], ['puxar_h', 1], ['ombro', 1], ['puxar_v', 1], ['ombro_tras', 0], ['biceps', 1], ['triceps', 1], ['core', 1]] },
  INF_A: { titulo: 'Inferior A (pernas e glúteos)', vagas: [['agachar', 0], ['quadril', 0], ['unilateral', 0], ['extensora', 0], ['flexora', 0], ['panturrilha', 0], ['core', 2]] },
  INF_B: { titulo: 'Inferior B (pernas e glúteos)', vagas: [['agachar', 1], ['quadril2', 0], ['unilateral', 1], ['flexora', 1], ['abducao', 0], ['panturrilha', 1], ['core', 3]] },
  CASA_A: { titulo: 'Calistenia A (força)', vagas: [['agachar_c', 0], ['empurrar_c', 0], ['puxar_c', 0], ['gluteo_c', 0], ['ombro_c', 0], ['core_c', 0], ['cardio_c', 0]] },
  CASA_B: { titulo: 'Calistenia B (condicionamento)', vagas: [['perna_c', 0], ['cardio_c', 1], ['empurrar_c', 1], ['gluteo_c', 1], ['core_c', 1], ['puxar_c', 1], ['cardio_c', 2], ['core_c', 2]] },
};

const DIVISOES = {
  1: ['FB_A'], 2: ['FB_A', 'FB_B'], 3: ['FB_A', 'FB_B', 'FB_C'],
  4: ['SUP_A', 'INF_A', 'SUP_B', 'INF_B'], 5: ['SUP_A', 'INF_A', 'FB_C', 'SUP_B', 'INF_B'], 6: ['SUP_A', 'INF_A', 'SUP_B', 'INF_B', 'SUP_A', 'INF_A'],
};

/** O exercício cabe para esta pessoa? (dor e equipamento de casa) */
export function permitido(e, perfil) {
  if (!e) return false;
  const dores = doresDe(perfil.limitacoes);
  if (e.evitar.some((d) => dores.includes(d))) return false;
  if (e.local === 'casa' && e.equip && !(perfil.equipamento || []).includes(e.equip) && !(e.equip === 'elastico' && (perfil.equipamento || []).includes('halteres'))) return false;
  return true;
}

function escolher(vaga, k, perfil, usados) {
  const alvo = ALVO[perfil.nivel];
  const lista = VAGAS[vaga].map((id, ordem) => ({ e: POR_ID[id], ordem })).filter((c) => permitido(c.e, perfil))
    // não passa do nível (iniciante não recebe exercício nível 3)
    .filter((c) => c.e.nivel <= alvo || c.e.tipo === 'core' && c.e.nivel <= alvo + 1)
    .sort((a, b) => Math.abs(a.e.nivel - alvo) - Math.abs(b.e.nivel - alvo) || a.ordem - b.ordem);
  // Sem opção nova, a vaga fica de fora: repetir o mesmo exercício no dia não ajuda
  // (ex.: dor no joelho deixava 3x leg press no treino de pernas).
  const livres = lista.filter((c) => !usados.has(c.e.id));
  return livres.length ? livres[k % livres.length].e : null;
}

function prescricao(e, perfil, local) {
  const n = perfil.nivel;
  if (local === 'casa') return { id: e.id, tempo: true };
  if (e.tempo || (e.tipo === 'core' && ['prancha', 'prancha-lateral', 'hollow'].includes(e.id))) {
    return { id: e.id, series: n === 'avancado' ? 4 : 3, reps: n === 'iniciante' ? '30 s' : n === 'intermediario' ? '40 s' : '45 s', descanso: '45 s' };
  }
  if (e.tipo === 'core') return { id: e.id, series: 3, reps: '12-15', descanso: '45 s' };
  return { id: e.id, series: n === 'avancado' ? 4 : 3, reps: n === 'iniciante' ? '10-12' : '8-12', descanso: n === 'iniciante' ? '60 a 90 s' : '60 a 90 s' };
}

function montarDia(modelo, perfil, local) {
  const usados = new Set();
  let exercicios = [];
  for (const [vaga, k] of MODELOS[modelo].vagas) {
    const e = escolher(vaga, k, perfil, usados);
    if (!e) continue;
    usados.add(e.id);
    exercicios.push(prescricao(e, perfil, local));
  }
  const curto = perfil.minutos <= 45;
  if (local === 'academia') {
    if (curto) exercicios = exercicios.slice(0, 5);
    const cardio = escolher('cardio', 0, perfil, new Set());
    const minutos = curto ? 10 : perfil.nivel === 'iniciante' ? 15 : perfil.minutos >= 75 ? 25 : 20;
    return {
      local, modelo, titulo: MODELOS[modelo].titulo, exercicios,
      cardio: cardio ? { id: cardio.id, minutos } : null, circuito: null,
      aquecimento: '5 min de bicicleta ou esteira leve + 1 série leve do primeiro exercício.',
      dica: 'Última repetição difícil, mas com a postura certa. Bateu o topo das repetições em todas as séries? Aumente um pouco a carga na próxima.',
    };
  }
  const voltas = { iniciante: 3, intermediario: 4, avancado: 5 }[perfil.nivel] - (perfil.minutos <= 30 ? 1 : 0);
  const [trabalho, pausa] = { iniciante: [30, 30], intermediario: [40, 20], avancado: [45, 15] }[perfil.nivel];
  return {
    local, modelo, titulo: MODELOS[modelo].titulo, exercicios, cardio: null,
    circuito: { voltas, trabalho, pausa, entre_voltas: '1 a 2 min' },
    aquecimento: '3 min: marcha no lugar, giros de braços e de quadril, 10 agachamentos leves.',
    dica: `Faça os exercícios em sequência (${trabalho} s fazendo, ${pausa} s parado); no fim da lista, descanse e comece a próxima volta. Perdeu a postura? Pare antes do tempo.`,
  };
}

/** Plano da semana a partir do perfil. */
export function gerarPlano(perfil) {
  const academia = DIAS.filter((d) => perfil.dias[d] === 'academia');
  const casa = DIAS.filter((d) => perfil.dias[d] === 'casa');
  const divAcad = DIVISOES[Math.min(academia.length, 6)] || [];
  const dias = {};
  academia.forEach((d, i) => { dias[d] = montarDia(divAcad[i], perfil, 'academia'); });
  casa.forEach((d, i) => { dias[d] = montarDia(i % 2 ? 'CASA_B' : 'CASA_A', perfil, 'casa'); });
  for (const d of DIAS) if (!dias[d]) dias[d] = { local: 'descanso', titulo: 'Descanso', exercicios: [], dica: 'Descanso faz parte do treino. Se quiser, caminhada leve de 20 a 30 min.' };
  const partes = [];
  if (academia.length) partes.push(academia.length <= 3 ? `academia ${academia.length}x (corpo inteiro)` : `academia ${academia.length}x (superior/inferior)`);
  if (casa.length) partes.push(`calistenia ${casa.length}x em casa`);
  return { divisao: partes.join(' + '), dias };
}

export async function planoAtivo(env, u) {
  const p = await db(env).first('SELECT id, divisao, dias, criado_em FROM jean_treino_plano WHERE usuario_id = ? AND ativo = 1 ORDER BY id DESC LIMIT 1', u.id);
  return p ? { id: p.id, divisao: p.divisao, dias: lerJSON(p.dias, {}), criado_em: p.criado_em } : null;
}

async function gravarPlano(env, u, plano) {
  await db(env).run('UPDATE jean_treino_plano SET ativo = 0 WHERE usuario_id = ? AND ativo = 1', u.id);
  const r = await db(env).run('INSERT INTO jean_treino_plano (usuario_id, ativo, divisao, dias, criado_em) VALUES (?, 1, ?, ?, ?)', u.id, plano.divisao, JSON.stringify(plano.dias), new Date().toISOString());
  return r.meta.last_row_id;
}

/** Alternativas para trocar um exercício do plano: mesmo músculo, mesmo lugar, que cabem. */
export function alternativas(id, local, perfil) {
  const e = POR_ID[id];
  if (!e) return [];
  return EXERCICIOS.filter((o) => o.id !== id && o.grupo === e.grupo && (o.local === local || (o.tipo === 'core' && e.tipo === 'core')) && permitido(o, perfil));
}

// ------------------------------------------------------------------ sessões e progressão
const topoDasReps = (reps) => { const m = String(reps || '').match(/(\d+)\s*$/); return m && !/s$/.test(String(reps).trim()) ? Number(m[1]) : null; };

async function ultimasPorExercicio(env, u) {
  const l = await db(env).all('SELECT dia, exercicios FROM jean_treino_sessoes WHERE usuario_id = ? ORDER BY dia DESC, id DESC LIMIT 60', u.id);
  const ultima = {};
  for (const s of l) for (const ex of lerJSON(s.exercicios, [])) if (ex && ex.id && !ultima[ex.id] && (ex.series || []).length) ultima[ex.id] = { dia: s.dia, series: ex.series };
  return ultima;
}

/** "Da última vez 3x12 com 20 kg: tente 22 kg" */
export function sugestao(prescr, ultima) {
  if (!ultima || !prescr || !prescr.reps) return null;
  const topo = topoDasReps(prescr.reps);
  const s = ultima.series.filter((x) => Number(x.reps) > 0);
  if (!s.length) return null;
  const kg = Math.max(...s.map((x) => Number(x.kg) || 0));
  const resumo = `${s.length}x${s.map((x) => x.reps).join('/')}${kg ? ' com ' + String(kg).replace('.', ',') + ' kg' : ''}`;
  if (!topo || s.length < prescr.series || s.some((x) => Number(x.reps) < topo)) return { ultima: resumo, proxima: kg ? 'mesma carga, buscando o topo das repetições' : 'tente mais 1 ou 2 repetições' };
  return { ultima: resumo, proxima: kg ? `suba para ${String(Math.round((kg + (kg >= 40 ? 2.5 : 2)) * 2) / 2).replace('.', ',')} kg` : 'passe para a variação mais difícil' };
}

export function validarSessao(c) {
  const local = ['academia', 'casa', 'outra'].includes(c.local) ? c.local : null;
  if (!local) return { erro: 'Onde foi o treino?' };
  const titulo = limpo(c.titulo, 80) || (local === 'outra' ? 'Atividade' : 'Treino');
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(c.dia || '') ? c.dia : hojeBR();
  if (dia > hojeBR() || dia < somaDias(hojeBR(), -60)) return { erro: 'Só dá para registrar de hoje até 60 dias atrás.' };
  const exercicios = (Array.isArray(c.exercicios) ? c.exercicios : []).slice(0, 20).map((ex) => {
    const e = POR_ID[ex && ex.id];
    if (!e) return null;
    const series = (Array.isArray(ex.series) ? ex.series : []).slice(0, 10).map((s) => ({
      reps: Math.max(0, Math.min(500, Math.round(Number(s && s.reps) || 0))),
      kg: Math.max(0, Math.min(500, Math.round((Number(String(s && s.kg).replace(',', '.')) || 0) * 2) / 2)),
    })).filter((s) => s.reps > 0);
    return { id: e.id, nome: e.nome, series, voltas: ex.voltas ? Math.max(0, Math.min(20, Math.round(Number(ex.voltas) || 0))) : undefined };
  }).filter(Boolean);
  const minutos = c.minutos ? Math.max(1, Math.min(600, Math.round(Number(c.minutos) || 0))) : null;
  if (local === 'outra' && !minutos) return { erro: 'Quantos minutos durou?' };
  const esforco = c.esforco ? Math.max(1, Math.min(10, Math.round(Number(c.esforco) || 0))) : null;
  return { sessao: { local, titulo, dia, exercicios, minutos, esforco, nota: limpo(c.nota, 300) || null } };
}

export async function registrarSessao(env, u, s, ip = null) {
  const r = await db(env).run(
    'INSERT INTO jean_treino_sessoes (usuario_id, dia, local, titulo, exercicios, minutos, esforco, nota, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    u.id, s.dia, s.local, s.titulo, JSON.stringify(s.exercicios), s.minutos, s.esforco, s.nota, new Date().toISOString());
  await auditar(env, { quem: u.email, acao: 'jean-treino-registrar', entidade: 'jean_treino_sessoes', entidade_id: r.meta.last_row_id, depois: { dia: s.dia, local: s.local, titulo: s.titulo }, ip });
  // Hábito ligado ao treino (Dia a dia): "academia", "treino", "calistenia"... marca o dia.
  let habito = null;
  for (const nome of s.local === 'casa' ? ['calistenia', 'treino', 'treinar', 'exercicio'] : s.local === 'academia' ? ['academia', 'treino', 'treinar', 'exercicio'] : ['exercicio', 'treino', 'atividade']) {
    const h = await acharHabito(env, u, nome).catch(() => null);
    if (h) { await marcarHabito(env, u, { habito: h.id, dia: s.dia }).catch(() => null); habito = h.nome; break; }
  }
  return { id: r.meta.last_row_id, habito };
}

export function validarPeso(c) {
  const kg = Number(String(c.kg).replace(',', '.'));
  if (!(kg >= 30 && kg <= 300)) return { erro: 'Peso entre 30 e 300 kg.' };
  const cint = c.cintura_cm ? Number(String(c.cintura_cm).replace(',', '.')) : null;
  if (cint !== null && !(cint >= 40 && cint <= 250)) return { erro: 'Cintura entre 40 e 250 cm.' };
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(c.dia || '') ? c.dia : hojeBR();
  if (dia > hojeBR()) return { erro: 'Data no futuro.' };
  return { peso: { dia, kg: Math.round(kg * 10) / 10, cintura_cm: cint === null ? null : Math.round(cint * 10) / 10 } };
}

export async function registrarPeso(env, u, p, ip = null) {
  await db(env).run('INSERT INTO jean_treino_peso (usuario_id, dia, kg, cintura_cm) VALUES (?, ?, ?, ?) ON CONFLICT(usuario_id, dia) DO UPDATE SET kg = excluded.kg, cintura_cm = COALESCE(excluded.cintura_cm, jean_treino_peso.cintura_cm)',
    u.id, p.dia, p.kg, p.cintura_cm);
  await auditar(env, { quem: u.email, acao: 'jean-treino-peso', entidade: 'jean_treino_peso', depois: { dia: p.dia }, ip });
}

// ------------------------------------------------------------------ dados para a tela
function inicioSemana(dia) { const n = (new Date(dia + 'T12:00:00Z').getUTCDay() + 6) % 7; return somaDias(dia, -n); }

export async function estadoDosTreinos(env, u) {
  const perfil = await lerPerfil(env, u);
  const plano = await planoAtivo(env, u);
  const hoje = hojeBR();
  const sessoes = await db(env).all('SELECT id, dia, local, titulo, exercicios, minutos, esforco, nota FROM jean_treino_sessoes WHERE usuario_id = ? AND dia >= ? ORDER BY dia DESC, id DESC', u.id, somaDias(hoje, -84));
  const lista = sessoes.map((s) => ({ ...s, exercicios: lerJSON(s.exercicios, []) }));
  // Semanas (seg a dom), as últimas 8
  const semanas = [];
  for (let i = 7; i >= 0; i--) {
    const ini = somaDias(inicioSemana(hoje), -7 * i), fim = somaDias(ini, 6);
    const da = lista.filter((s) => s.dia >= ini && s.dia <= fim);
    semanas.push({ inicio: ini, academia: da.filter((s) => s.local === 'academia').length, casa: da.filter((s) => s.local === 'casa').length, outra: da.filter((s) => s.local === 'outra').length });
  }
  const ultimas = await ultimasPorExercicio(env, u);
  const ds = diaDaSemana(hoje);
  const doDia = plano ? plano.dias[ds] : null;
  const sugestoes = {};
  if (doDia) for (const p of doDia.exercicios || []) { const s = sugestao(p, ultimas[p.id]); if (s) sugestoes[p.id] = s; }
  // Recordes: maior carga por exercício
  const recordes = {};
  for (const s of lista) for (const ex of s.exercicios) for (const se of ex.series || []) {
    if (se.kg > 0 && (!recordes[ex.id] || se.kg > recordes[ex.id].kg)) recordes[ex.id] = { kg: se.kg, reps: se.reps, dia: s.dia };
  }
  const peso = await db(env).all('SELECT dia, kg, cintura_cm FROM jean_treino_peso WHERE usuario_id = ? ORDER BY dia DESC LIMIT 120', u.id);
  return {
    hoje, dia_semana: ds,
    catalogo: { grupos: GRUPOS, equipamentos: EQUIPAMENTOS, exercicios: EXERCICIOS },
    perfil, plano, sugestoes,
    feito_hoje: lista.filter((s) => s.dia === hoje),
    sessoes: lista.slice(0, 40), semanas, recordes,
    peso: peso.reverse(),
    ultimas,
  };
}

// ------------------------------------------------------------------ rotas
export async function rotasTreinos({ request, env, u, partes, metodo, json }) {
  const [, recurso, idTxt] = partes; // treinos/<recurso>/<id>
  const ip = request.headers.get('cf-connecting-ip') || null;
  const corpo = metodo === 'GET' || metodo === 'DELETE' ? {} : await request.json().catch(() => ({}));

  if (!recurso && metodo === 'GET') return json(await estadoDosTreinos(env, u));

  // Perfil salvo = plano novo (o anterior fica guardado, inativo)
  if (recurso === 'perfil' && metodo === 'PUT') {
    const v = validarPerfil(corpo);
    if (v.erro) return json({ erro: v.erro }, 400);
    const p = v.perfil;
    await db(env).run(
      `INSERT INTO jean_treino_perfil (usuario_id, nivel, dias, minutos, equipamento, limitacoes, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(usuario_id) DO UPDATE SET nivel = excluded.nivel, dias = excluded.dias, minutos = excluded.minutos, equipamento = excluded.equipamento, limitacoes = excluded.limitacoes, atualizado_em = excluded.atualizado_em`,
      u.id, p.nivel, JSON.stringify(p.dias), p.minutos, JSON.stringify(p.equipamento), p.limitacoes || null, new Date().toISOString());
    const id = await gravarPlano(env, u, gerarPlano(p));
    await auditar(env, { quem: u.email, acao: 'jean-treino-plano', entidade: 'jean_treino_plano', entidade_id: id, depois: { nivel: p.nivel, dias: p.dias, minutos: p.minutos }, ip });
    return json(await estadoDosTreinos(env, u));
  }

  // Trocar um exercício do plano: { dia: 'seg', indice, novo }
  if (recurso === 'troca' && metodo === 'POST') {
    const plano = await planoAtivo(env, u), perfil = await lerPerfil(env, u);
    if (!plano || !perfil) return json({ erro: 'Monte o plano primeiro.' }, 409);
    const d = plano.dias[corpo.dia];
    const i = Number(corpo.indice);
    if (!d || !d.exercicios || !d.exercicios[i]) return json({ erro: 'Exercício não encontrado no plano.' }, 404);
    const antigo = d.exercicios[i];
    const novo = POR_ID[corpo.novo];
    if (!novo || !alternativas(antigo.id, d.local, perfil).some((a) => a.id === novo.id)) return json({ erro: 'Esse exercício não substitui o outro (músculo ou lugar diferente).' }, 400);
    d.exercicios[i] = { ...prescricao(novo, perfil, d.local) };
    await db(env).run('UPDATE jean_treino_plano SET dias = ? WHERE id = ?', JSON.stringify(plano.dias), plano.id);
    await auditar(env, { quem: u.email, acao: 'jean-treino-troca', entidade: 'jean_treino_plano', entidade_id: plano.id, depois: { dia: corpo.dia, de: antigo.id, para: novo.id }, ip });
    return json(await estadoDosTreinos(env, u));
  }

  if (recurso === 'sessoes' && metodo === 'POST') {
    const v = validarSessao(corpo);
    if (v.erro) return json({ erro: v.erro }, 400);
    const r = await registrarSessao(env, u, v.sessao, ip);
    return json({ ...(await estadoDosTreinos(env, u)), registrado: r });
  }
  if (recurso === 'sessoes' && idTxt && metodo === 'DELETE') {
    const s = await db(env).first('SELECT id, dia, titulo FROM jean_treino_sessoes WHERE id = ? AND usuario_id = ?', Number(idTxt), u.id);
    if (!s) return json({ erro: 'Treino não encontrado.' }, 404);
    await db(env).run('DELETE FROM jean_treino_sessoes WHERE id = ?', s.id);
    await auditar(env, { quem: u.email, acao: 'jean-treino-apagar', entidade: 'jean_treino_sessoes', entidade_id: s.id, depois: { dia: s.dia, titulo: s.titulo }, ip });
    return json(await estadoDosTreinos(env, u));
  }

  if (recurso === 'peso' && metodo === 'PUT') {
    const v = validarPeso(corpo);
    if (v.erro) return json({ erro: v.erro }, 400);
    await registrarPeso(env, u, v.peso, ip);
    return json(await estadoDosTreinos(env, u));
  }
  if (recurso === 'peso' && idTxt && metodo === 'DELETE') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(idTxt)) return json({ erro: 'Data inválida.' }, 400);
    await db(env).run('DELETE FROM jean_treino_peso WHERE usuario_id = ? AND dia = ?', u.id, idTxt);
    await auditar(env, { quem: u.email, acao: 'jean-treino-peso-apagar', entidade: 'jean_treino_peso', depois: { dia: idTxt }, ip });
    return json(await estadoDosTreinos(env, u));
  }
  return json({ erro: 'rota não encontrada' }, 404);
}

// ------------------------------------------------------------------ para a Jean
function textoDoExercicio(p) {
  const e = POR_ID[p.id];
  if (!e) return p.id;
  return e.nome + (p.series ? ` - ${p.series}x ${p.reps}` : '');
}

/** O treino de um dia, em texto curto (Jean, Telegram e comando direto). */
export function treinoEmTexto(d, ds) {
  if (!d) return null;
  if (d.local === 'descanso') return `${NOME_DIA[ds] ? 'Na ' + NOME_DIA[ds] : 'Hoje'} é descanso. ${d.dica}`;
  const linhas = d.exercicios.map((p) => '• ' + textoDoExercicio(p));
  if (d.cardio) linhas.push(`• Cardio: ${POR_ID[d.cardio.id] ? POR_ID[d.cardio.id].nome : d.cardio.id} - ${d.cardio.minutos} min`);
  const cab = d.local === 'casa'
    ? `${d.titulo} (em casa): circuito de ${d.circuito.voltas} voltas, ${d.circuito.trabalho} s fazendo e ${d.circuito.pausa} s parado.`
    : `${d.titulo} (academia):`;
  return `${cab}\n${linhas.join('\n')}`;
}

export async function treinoDeHoje(env, u, ds = diaDaSemana()) {
  const plano = await planoAtivo(env, u);
  if (!plano) return { sem_plano: true, aviso: 'Ainda não há plano: o dono monta em /treinos (Jean › Treinos).' };
  const d = plano.dias[ds];
  const feito = await db(env).all('SELECT titulo, local FROM jean_treino_sessoes WHERE usuario_id = ? AND dia = ?', u.id, hojeBR());
  const ultimas = await ultimasPorExercicio(env, u);
  return {
    dia: NOME_DIA[ds], local: d.local, titulo: d.titulo, texto: treinoEmTexto(d, ds),
    aquecimento: d.aquecimento || null,
    sugestoes: (d.exercicios || []).map((p) => ({ exercicio: POR_ID[p.id] ? POR_ID[p.id].nome : p.id, ...sugestao(p, ultimas[p.id]) })).filter((x) => x.ultima),
    ja_registrado_hoje: feito.map((f) => f.titulo),
  };
}

export async function progressoParaJean(env, u) {
  const e = await estadoDosTreinos(env, u);
  const pesos = e.peso;
  return {
    semanas: e.semanas.map((s) => ({ semana_de: s.inicio, academia: s.academia, casa: s.casa, outras: s.outra })),
    dias_planejados_por_semana: e.plano ? Object.values(e.plano.dias).filter((d) => d.local !== 'descanso').length : 0,
    peso: pesos.length ? { primeiro: pesos[0], ultimo: pesos[pesos.length - 1], registros: pesos.length } : null,
    recordes: Object.entries(e.recordes).slice(0, 12).map(([id, r]) => ({ exercicio: POR_ID[id] ? POR_ID[id].nome : id, ...r })),
  };
}

export function explicarExercicio(nome, perfil) {
  const e = acharExercicio(nome);
  if (!e) return { erro: `não achei "${limpo(nome, 40)}" na biblioteca`, grupos: Object.values(GRUPOS) };
  return {
    nome: e.nome, onde: e.local === 'casa' ? 'em casa (calistenia)' : 'academia', musculo_principal: GRUPOS[e.grupo], musculos: e.musculos,
    como_fazer: e.como, erros_comuns: e.erros, cuidado_com: e.evitar,
    alternativas: alternativas(e.id, e.local, perfil || { nivel: 'avancado', limitacoes: '', equipamento: Object.keys(EQUIPAMENTOS) }).slice(0, 4).map((a) => a.nome),
  };
}

/** "fiz o treino de hoje": registra o plano do dia como feito. */
export async function registrarTreinoDoPlano(env, u, extra = {}) {
  const plano = await planoAtivo(env, u);
  const ds = diaDaSemana();
  const d = plano && plano.dias[ds];
  if (!d || d.local === 'descanso') return { erro: 'hoje não tem treino no plano; registre como outra atividade' };
  const exercicios = d.exercicios.map((p) => ({ id: p.id, series: p.series ? Array.from({ length: p.series }, () => ({ reps: Number((String(p.reps).match(/\d+/g) || [1]).pop()), kg: 0 })) : [], ...(d.circuito ? { voltas: d.circuito.voltas } : {}) }));
  const v = validarSessao({ local: d.local, titulo: d.titulo, exercicios, minutos: extra.minutos, esforco: extra.esforco, nota: extra.nota });
  if (v.erro) return { erro: v.erro };
  const r = await registrarSessao(env, u, v.sessao);
  return { situacao: 'registrado', treino: d.titulo, habito_marcado: r.habito, aviso: 'Séries anotadas como planejadas; cargas e ajustes o dono corrige na página Treinos.' };
}

// Comandos diretos (sem Gemini).
export async function treinoDireto(env, u, texto) {
  // normalização própria: a do catálogo tira a vírgula e "84,7" virava "847"
  const t = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
    .replace(/^(jean|djin)\s*,?\s*/, '').replace(/[?!.]+$/, '').trim();
  if (/^(qual (e )?o |o que e o |me (diz|fala) o )?treino (de|pra|para) hoje$|^o que (eu )?treino hoje$/.test(t)) {
    const h = await treinoDeHoje(env, u);
    if (h.sem_plano) return { resposta: 'Você ainda não montou o plano. É rapidinho: Jean › **Treinos** (ou /treinos), responda 4 perguntas e eu monto a semana.', ferramenta: 'treino_hoje' };
    return { resposta: h.texto + (h.ja_registrado_hoje.length ? `\n\n✅ Já registrado hoje: ${h.ja_registrado_hoje.join(', ')}.` : '\n\nQuando terminar, diga "fiz o treino" ou registre as cargas em **Treinos**.'), ferramenta: 'treino_hoje' };
  }
  const peso = t.match(/^(?:(?:meu )?peso(?: de)? hoje(?: e| foi)?|pesei|estou com|to com|estou pesando|to pesando)\s+(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:kg|quilos?|kilos?)?$/);
  if (peso) {
    const v = validarPeso({ kg: peso[1] });
    if (v.erro) return null;
    await registrarPeso(env, u, v.peso);
    return { resposta: `Anotei ${String(v.peso.kg).replace('.', ',')} kg hoje. A evolução fica em **Treinos › Progresso**.`, ferramenta: 'peso_registrar' };
  }
  if (/^(fiz|terminei|acabei|concluí|conclui) o treino( de hoje)?$|^treino (de hoje )?(feito|concluido)$/.test(t)) {
    const r = await registrarTreinoDoPlano(env, u);
    if (r.erro) return { resposta: 'Hoje é descanso no seu plano. Se treinou mesmo assim, registre em **Treinos** como outra atividade.', ferramenta: 'treino_registrar' };
    return { resposta: `Boa! Registrei o ${r.treino}${r.habito_marcado ? ` e marquei o hábito "${r.habito_marcado}"` : ''}. Se quiser anotar as cargas, é em **Treinos**.`, ferramenta: 'treino_registrar' };
  }
  return null;
}
