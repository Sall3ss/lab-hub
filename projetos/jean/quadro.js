// projetos/jean/quadro.js - clima, "bom dia" e o quadro do tablet (pedido do dono, 20/12/2026).
// Autoria: Claude (Opus 5.5), Lab Hub, 20/12/2026.
//
//  - Clima de Caraguatatuba-SP (onde o dono mora) pelo Open-Meteo: grátis, sem chave e sem
//    cadastro. Guardado 30 min em jean_config.clima para não perguntar a cada fala.
//  - resumoDoDia: o que a Jean conta quando o dono dá "bom dia" no setup (ferramenta
//    resumo_do_dia). NÃO é automático: o dono não quer que ela fale sozinha sem ele estar ali.
//  - dadosDoQuadro: o que o tablet mostra parado (hora, clima, próximos compromissos e
//    lembretes, Cortex). O Cortex é consultado pela rota dele (comandos.js) e guardado 10 min:
//    o D1 tem limite diário de leituras (visto no Cortex em 20/11).

import { db } from '../../lib/db.js';
import { agendaConfigurada, eventosDaAgenda } from './agenda.js';
import { listarLembretes } from './lembretes.js';
import { consultarProjeto } from './comandos.js';
import { treinoDeHoje } from './treinos.js';

const CIDADE = { nome: 'Caraguatatuba', lat: -23.6203, lon: -45.4131 };
const CLIMA_MS = 30 * 60 * 1000;
const CORTEX_MS = 10 * 60 * 1000;
const FUSO = 'America/Sao_Paulo';

async function lerCache(env, chave, validade) {
  const l = await db(env).first('SELECT valor, atualizada_em FROM jean_config WHERE chave = ?', chave);
  if (!l || Date.now() - new Date(l.atualizada_em).getTime() > validade) return null;
  try { return JSON.parse(l.valor); } catch { return null; }
}
async function gravarCache(env, chave, valor) {
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    chave, JSON.stringify(valor), new Date().toISOString());
}

// Códigos do tempo (WMO) em português, com um ícone simples para o quadro.
function tempo(cod) {
  if (cod === 0) return ['céu limpo', '☀️'];
  if (cod <= 2) return ['poucas nuvens', '🌤️'];
  if (cod === 3) return ['nublado', '☁️'];
  if (cod <= 48) return ['neblina', '🌫️'];
  if (cod <= 57) return ['garoa', '🌦️'];
  if (cod <= 67) return ['chuva', '🌧️'];
  if (cod <= 77) return ['neve', '🌨️'];
  if (cod <= 82) return ['pancadas de chuva', '🌦️'];
  return ['tempestade', '⛈️'];
}

export async function clima(env) {
  const guardado = await lerCache(env, 'clima', CLIMA_MS);
  if (guardado) return guardado;
  const q = new URLSearchParams({
    latitude: CIDADE.lat, longitude: CIDADE.lon, timezone: FUSO, forecast_days: '2',
    current: 'temperature_2m,apparent_temperature,weather_code,precipitation',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
  });
  const r = await fetch((env.JEAN_CLIMA_API || 'https://api.open-meteo.com/v1/forecast') + '?' + q, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('o serviço do clima respondeu ' + r.status);
  const d = await r.json();
  const [agoraDesc, agoraIcone] = tempo(d.current?.weather_code);
  const dia = (i) => ({
    max: Math.round(d.daily.temperature_2m_max[i]), min: Math.round(d.daily.temperature_2m_min[i]),
    chuva: d.daily.precipitation_probability_max?.[i] ?? null, tempo: tempo(d.daily.weather_code[i])[0], icone: tempo(d.daily.weather_code[i])[1],
  });
  const c = {
    cidade: CIDADE.nome,
    agora: { temperatura: Math.round(d.current.temperature_2m), sensacao: Math.round(d.current.apparent_temperature), tempo: agoraDesc, icone: agoraIcone },
    hoje: dia(0), amanha: dia(1),
  };
  await gravarCache(env, 'clima', c);
  return c;
}

// 28/12 (ideia 4 do dono): previsão SÓ quando ele pergunta ("vai chover amanhã?", "previsão
// da semana"). Nada de aviso sozinho. Mesmo Open-Meteo, 7 dias + chuva hora a hora de hoje e
// amanhã, guardado 30 min. A resposta comum sai sem o Gemini (entenderPerguntaDoTempo).
const DIAS_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export async function previsao(env) {
  const guardado = await lerCache(env, 'previsao', CLIMA_MS);
  if (guardado) return guardado;
  const q = new URLSearchParams({
    latitude: CIDADE.lat, longitude: CIDADE.lon, timezone: FUSO, forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,weather_code',
    hourly: 'precipitation_probability,temperature_2m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,weather_code,uv_index_max',
  });
  const r = await fetch((env.JEAN_CLIMA_API || 'https://api.open-meteo.com/v1/forecast') + '?' + q, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('o serviço do clima respondeu ' + r.status);
  const d = await r.json();
  const dias = d.daily.time.map((data, i) => {
    const horas = (d.hourly.time || []).map((t, k) => ({ t, p: d.hourly.precipitation_probability?.[k] ?? 0, temp: d.hourly.temperature_2m?.[k] }))
      .filter((h) => h.t.startsWith(data));
    // Janelas de chuva: horas seguidas com 50% ou mais
    const janelas = [];
    for (const h of horas) {
      const hh = Number(h.t.slice(11, 13));
      if (h.p >= 50) {
        const ult = janelas[janelas.length - 1];
        if (ult && ult.ate === hh) { ult.ate = hh + 1; ult.max = Math.max(ult.max, h.p); } else janelas.push({ de: hh, ate: hh + 1, max: h.p });
      }
    }
    const dt = new Date(data + 'T12:00:00Z');
    return {
      data, dia_semana: DIAS_NOME[dt.getUTCDay()],
      max: Math.round(d.daily.temperature_2m_max[i]), min: Math.round(d.daily.temperature_2m_min[i]),
      chuva_chance: d.daily.precipitation_probability_max?.[i] ?? null, chuva_mm: Math.round((d.daily.precipitation_sum?.[i] || 0) * 10) / 10,
      uv: d.daily.uv_index_max?.[i] != null ? Math.round(d.daily.uv_index_max[i]) : null,
      tempo: tempo(d.daily.weather_code[i])[0], icone: tempo(d.daily.weather_code[i])[1],
      chuva_horas: i < 2 ? janelas.map((j) => `${String(j.de).padStart(2, '0')}h-${String(j.ate).padStart(2, '0')}h (${j.max}%)`) : undefined,
    };
  });
  const p = {
    cidade: CIDADE.nome,
    agora: d.current ? { temperatura: Math.round(d.current.temperature_2m), sensacao: Math.round(d.current.apparent_temperature), tempo: tempo(d.current.weather_code)[0] } : null,
    dias,
  };
  await gravarCache(env, 'previsao', p);
  return p;
}

const semAcentoQ = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** "vai chover hoje?", "previsão de amanhã", "como vai estar o tempo no sábado?", "previsão da semana". */
export function entenderPerguntaDoTempo(original) {
  let t = semAcentoQ(original).replace(/[?!.]+$/, '').trim();
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/, '').replace(/,?\s*por favor$/, '').trim();
  if (t.length > 70) return null;
  if (/\b(cortex|timer|cronometro|falta|demora)\b/.test(t)) return null;
  if (/\b(em|no|na|de)\s+(sao paulo|rio|santos|ubatuba|sp|outra cidade)\b/.test(t)) return null; // outra cidade: pesquisa na internet
  const chuva = /\b(chover|chuva|chove|garoa|guarda-?chuva)\b/.test(t);
  const tempoQ = /\b(previsao|tempo|clima|calor|frio|temperatura|sol)\b/.test(t);
  if (!chuva && !tempoQ) return null;
  if (!/^(vai|vai ter|tem|como|qual|quais|e a|e o|me (diz|fala|da)|previsao|o tempo|clima|chove|esta|ta|amanha|hoje|faz|fara)\b/.test(t) && !/^(vai chover|previsao)/.test(t)) return null;
  if (/\b(semana|proximos dias|7 dias|sete dias|fim de semana|final de semana)\b/.test(t)) return { quando: /fim de semana|final de semana/.test(t) ? 'fds' : 'semana', chuva };
  const dias = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
  const ds = dias.findIndex((d) => new RegExp('\\b' + d + '\\b').test(t));
  if (/depois de amanha/.test(t)) return { quando: 2, chuva };
  if (/\bamanha\b/.test(t)) return { quando: 1, chuva };
  if (ds >= 0) return { quando: 'dia', dia_semana: ds, chuva };
  return { quando: 0, chuva };
}

/** Frase falada da previsão (sem o Gemini). */
export function fraseDoTempo(p, pedido) {
  const d = p.dias;
  const umDia = (x, nome) => {
    let f = `${nome}: ${x.tempo}, de ${x.min} a ${x.max} graus`;
    if (x.chuva_chance != null) f += x.chuva_chance >= 50 ? `, ${x.chuva_chance}% de chance de chuva` : x.chuva_chance >= 20 ? `, pouca chance de chuva (${x.chuva_chance}%)` : ', sem chuva prevista';
    if (x.chuva_horas && x.chuva_horas.length) f += ', mais provável ' + x.chuva_horas.slice(0, 2).join(' e ');
    return f + '.';
  };
  if (pedido.quando === 'semana' || pedido.quando === 'fds') {
    const lista = pedido.quando === 'fds' ? d.filter((x) => x.dia_semana === 'sábado' || x.dia_semana === 'domingo').slice(0, 2) : d;
    return `Em ${p.cidade}: ` + lista.map((x, i) => `${pedido.quando === 'semana' && i === 0 ? 'hoje' : x.dia_semana} ${x.icone} ${x.min}-${x.max}°${x.chuva_chance >= 50 ? ', chuva ' + x.chuva_chance + '%' : ''}`).join('; ') + '.';
  }
  let i = typeof pedido.quando === 'number' ? pedido.quando : d.findIndex((x, k) => k > 0 && DIAS_NOME.indexOf(x.dia_semana) === pedido.dia_semana);
  if (i < 0) i = 0;
  const x = d[i];
  const nome = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : i === 2 && pedido.quando === 2 ? 'Depois de amanhã' : x.dia_semana.charAt(0).toUpperCase() + x.dia_semana.slice(1);
  if (pedido.chuva) {
    const sim = x.chuva_chance >= 50, talvez = x.chuva_chance >= 20;
    const abre = sim ? `Sim, ${nome.toLowerCase()} deve chover em ${p.cidade} (${x.chuva_chance}%)` : talvez ? `Pode ser que chova ${nome.toLowerCase()}, mas é pouco provável (${x.chuva_chance}%)` : `Não, ${nome.toLowerCase()} não tem chuva prevista em ${p.cidade}`;
    return abre + (sim && x.chuva_horas && x.chuva_horas.length ? ', mais provável ' + x.chuva_horas.slice(0, 2).join(' e ') : '') + `. Temperatura de ${x.min} a ${x.max} graus.`;
  }
  let f = umDia(x, nome + ' em ' + p.cidade);
  if (i === 0 && p.agora) f = `Agora faz ${p.agora.temperatura} graus (sensação de ${p.agora.sensacao}). ` + f;
  if (x.uv != null && x.uv >= 8) f += ` Índice UV ${x.uv}, bem alto.`;
  return f;
}

const hojeEmBrasilia = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO });

async function cortexResumido(env, u) {
  const guardado = await lerCache(env, 'quadro_cortex', CORTEX_MS);
  if (guardado) return guardado;
  const s = await consultarProjeto(env, u, 'cortex_situacao', {});
  if (s.erro) return { erro: s.erro };
  const fila = Object.values(s.fila_do_pc || {}).reduce((a, b) => a + b, 0);
  const c = {
    pc_ligado: (s.pcs?.ligados || 0) > 0, pcs: s.pcs?.nomes_ligados || [],
    fila, triagem: s.cortes_esperando_triagem || 0, com_erro: s.cortes_com_erro || 0,
    por_etapa: s.videos_por_etapa || {},
  };
  await gravarCache(env, 'quadro_cortex', c);
  return c;
}

async function eventosDeHoje(env, u, quantos = 20) {
  if (!agendaConfigurada(env)) return { erro: 'agenda não configurada' };
  try {
    const { eventos } = await eventosDaAgenda(env, u, { dias: 1 });
    const hoje = hojeEmBrasilia(), agora = Date.now();
    return {
      eventos: eventos
        .filter((e) => (e.dia_inteiro ? e.inicio === hoje : new Date(e.fim || e.inicio).getTime() >= agora && new Date(e.inicio).toISOString() < new Date(Date.now() + 864e5).toISOString()))
        .slice(0, quantos)
        .map((e) => ({ titulo: e.titulo, quando: e.dia_inteiro ? 'dia inteiro' : hora(e.inicio), local: e.local || undefined })),
    };
  } catch (e) { return { erro: e.message || 'agenda indisponível' }; }
}

async function lembretesProximos(env, u, quantos = 10) {
  const l = await listarLembretes(env, u);
  const agora = Date.now(), fimDoDia = agora + 24 * 3600e3;
  return l.filter((x) => x.estado === 'ativo' && new Date(x.quando).getTime() >= agora - 60000 && new Date(x.quando).getTime() <= fimDoDia)
    .slice(0, quantos).map((x) => ({ texto: x.texto, quando: hora(x.quando) }));
}

/** "Bom dia": tudo que a Jean usa para o resumo falado. */
export async function resumoDoDia(env, u) {
  const tarefas = await db(env).all("SELECT projeto_slug, titulo FROM jean_tarefas WHERE usuario_id = ? AND estado = 'aberta' ORDER BY id DESC LIMIT 5", u.id);
  const [c, ag, tr, lem, cx] = await Promise.all([
    clima(env).catch((e) => ({ erro: e.message })),
    eventosDeHoje(env, u),
    treinoDeHoje(env, u).catch(() => null), // 30/12: o "bom dia" também conta o treino
    lembretesProximos(env, u),
    cortexResumido(env, u).catch((e) => ({ erro: e.message })),
  ]);
  return {
    clima: c, agenda_hoje: ag,
    treino: tr && !tr.sem_plano ? { proximo_na_academia: tr.proximo_na_academia, ultimo: tr.ultimo_na_academia, ja_feito_hoje: tr.ja_registrado_hoje } : undefined,
    lembretes_proximas_24h: lem, cortex: cx, tarefas_abertas_recentes: tarefas,
    como_contar: 'Fale como num bom dia de verdade, curto (umas 5 frases): o tempo em Caraguatatuba, os compromissos e lembretes do dia, qual é o próximo treino, como o Cortex passou a noite e, se fizer sentido, UMA pendência que vale atacar. Não leia listas inteiras nem números de cota.',
  };
}

/** O quadro do tablet parado. Com o modo visitante ligado, só hora e clima. */
export async function dadosDoQuadro(env, u, { visitante = false } = {}) {
  const c = await clima(env).catch(() => null);
  if (visitante) return { clima: c, visitante: true };
  const [ag, lem, cx] = await Promise.all([
    eventosDeHoje(env, u, 4), lembretesProximos(env, u, 3), cortexResumido(env, u).catch(() => null),
  ]);
  return { clima: c, agenda: ag, lembretes: lem, cortex: cx };
}
