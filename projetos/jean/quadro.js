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
  const [c, ag, lem, cx] = await Promise.all([
    clima(env).catch((e) => ({ erro: e.message })),
    eventosDeHoje(env, u),
    lembretesProximos(env, u),
    cortexResumido(env, u).catch((e) => ({ erro: e.message })),
  ]);
  return {
    clima: c, agenda_hoje: ag, lembretes_proximas_24h: lem, cortex: cx, tarefas_abertas_recentes: tarefas,
    como_contar: 'Fale como num bom dia de verdade, curto (umas 5 frases): o tempo em Caraguatatuba, os compromissos e lembretes do dia, como o Cortex passou a noite e, se fizer sentido, UMA pendência que vale atacar. Não leia listas inteiras nem números de cota.',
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
