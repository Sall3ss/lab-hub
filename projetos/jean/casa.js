// projetos/jean/casa.js - a Jean controlando a casa (pedido do dono em 19/12/2026, caminho A).
// Lab Hub, Claude (Opus 5.5), 19/12/2026.
//
// Padrão da casa: Smart Life / Tuya (nuvem oficial da Tuya, com assinatura HMAC). A fita do
// dono hoje é Magic Home, que não tem acesso oficial; ele vai trocar o controlador por um
// Smart Life. Tudo roda na Cloudflare: nada na VPS, nada ligado em casa.
//
// Segredos (o dono grava no Pages, nunca nesta máquina):
//   JEAN_TUYA_CLIENT_ID, JEAN_TUYA_CLIENT_SECRET   (projeto de nuvem na plataforma da Tuya)
//   JEAN_TUYA_REGIAO (opcional): us (padrão, conta do Brasil), eu, in, cn
//   JEAN_TUYA_API: só para teste local (uma Tuya de mentira)
//
// Segurança (decisão de Claude, a confirmar com o dono): só LUZ, TOMADA, INTERRUPTOR e
// VENTILADOR. Ligar, desligar, cor e brilho valem na hora, sem cartão (desfazível, como a
// Alexa). Fechadura, portão, câmera, alarme e o resto: a Jean enxerga, mas não comanda.

import { db } from '../../lib/db.js';

const CATEGORIAS = {
  // luzes
  dj: 'luz', dd: 'fita', xdd: 'luz', fwd: 'luz', dc: 'fita', fsd: 'luz', tgq: 'luz', tgkg: 'luz', gyd: 'luz', mbd: 'luz', sxd: 'luz', tyndj: 'luz',
  // tomadas e interruptores
  kg: 'interruptor', cz: 'tomada', pc: 'tomada', tdq: 'interruptor',
  // ventilador
  fs: 'ventilador',
};
const LUZ = new Set(['luz', 'fita']);
const CORES = {
  vermelho: 0, vermelha: 0, laranja: 30, amarelo: 55, amarela: 55, verde: 120, ciano: 180, 'azul claro': 200,
  azul: 240, roxo: 275, roxa: 275, lilas: 285, 'lilás': 285, magenta: 300, rosa: 320,
};

export class ErroCasa extends Error {
  constructor(msg, status = 502) { super(msg); this.status = status; }
}

export function casaConfigurada(env) { return !!(env.JEAN_TUYA_CLIENT_ID && env.JEAN_TUYA_CLIENT_SECRET); }

function base(env) {
  if (env.JEAN_TUYA_API) return String(env.JEAN_TUYA_API).replace(/\/+$/, '');
  const r = String(env.JEAN_TUYA_REGIAO || 'us').toLowerCase().replace(/[^a-z]/g, '') || 'us';
  return `https://openapi.tuya${r}.com`;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(texto) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))); }
async function hmac(segredo, texto) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto))).toUpperCase();
}

// Caminho com a consulta em ordem alfabética (a Tuya assina assim).
function caminhoOrdenado(caminho) {
  const [p, q] = caminho.split('?');
  if (!q) return p;
  const pares = q.split('&').filter(Boolean).map((x) => x.split('=')).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return p + '?' + pares.map(([k, v]) => `${k}=${v ?? ''}`).join('&');
}

// Token na memória do processo (vale 2 h na Tuya). Processo novo pede outro: barato.
let tokenGuardado = null;

async function pedir(env, metodo, caminho, corpo, comToken = true) {
  const id = env.JEAN_TUYA_CLIENT_ID, segredo = env.JEAN_TUYA_CLIENT_SECRET;
  const texto = corpo ? JSON.stringify(corpo) : '';
  const url = caminhoOrdenado(caminho);
  const t = String(Date.now()), nonce = crypto.randomUUID();
  const token = comToken ? await tokenDeAcesso(env) : '';
  const assinar = [metodo, await sha256(texto), '', url].join('\n');
  const sign = await hmac(segredo, id + token + t + nonce + assinar);
  const headers = { client_id: id, sign, t, nonce, sign_method: 'HMAC-SHA256', 'content-type': 'application/json' };
  if (token) headers.access_token = token;
  let resp;
  try { resp = await fetch(base(env) + url, { method: metodo, headers, body: texto || undefined }); }
  catch (e) { throw new ErroCasa('a nuvem da Tuya não respondeu (' + (e && e.message) + ')'); }
  const j = await resp.json().catch(() => null);
  if (!j) throw new ErroCasa(`a nuvem da Tuya respondeu ${resp.status} sem dados`);
  if (!j.success) {
    if (comToken && (j.code === 1010 || j.code === 1011)) { tokenGuardado = null; } // token vencido
    throw new ErroCasa(`Tuya ${j.code || resp.status}: ${traduzir(j.code, j.msg)}`);
  }
  return j.result;
}

function traduzir(codigo, msg) {
  const m = {
    1004: 'assinatura recusada (confira JEAN_TUYA_CLIENT_SECRET)', 1005: 'client_id inválido (confira JEAN_TUYA_CLIENT_ID)',
    1010: 'acesso vencido, tente de novo', 1011: 'acesso vencido, tente de novo', 1106: 'sem permissão (ligue a conta do app Smart Life ao projeto e autorize os serviços)',
    2008: 'esse aparelho não aceita esse comando', 2017: 'aparelho fora do projeto', 28841105: 'o período grátis do projeto na Tuya venceu: renove na plataforma',
  };
  return m[codigo] || msg || 'erro';
}

async function tokenDeAcesso(env) {
  if (tokenGuardado && tokenGuardado.expira > Date.now() + 60000) return tokenGuardado.token;
  const r = await pedir(env, 'GET', '/v1.0/token?grant_type=1', null, false);
  tokenGuardado = { token: r.access_token, expira: Date.now() + (Number(r.expire_time) || 3600) * 1000 };
  return tokenGuardado.token;
}

// ------------------------------------------------------------------ aparelhos
const semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

function estadoDe(lista) {
  const s = Object.fromEntries((lista || []).map((x) => [x.code, x.value]));
  const chave = ['switch_led', 'switch', 'switch_1', 'switch_on'].find((c) => c in s);
  return { ligado: chave ? !!s[chave] : null, modo: s.work_mode || null, bruto: s };
}

/** Todos os aparelhos das contas do app ligadas ao projeto da Tuya. */
export async function listarAparelhos(env) {
  if (!casaConfigurada(env)) throw new ErroCasa('a casa ainda não está conectada (Pulso › Agenda › Casa)', 409);
  const todos = [];
  let chave = '';
  for (let i = 0; i < 5; i++) {
    const r = await pedir(env, 'GET', '/v1.0/iot-01/associated-users/devices?size=100' + (chave ? '&last_row_key=' + encodeURIComponent(chave) : ''));
    const lista = (r && (r.devices || r.list)) || (Array.isArray(r) ? r : []);
    todos.push(...lista);
    if (!r || !r.has_more || !r.last_row_key) break;
    chave = r.last_row_key;
  }
  return todos.map((d) => {
    const tipo = CATEGORIAS[d.category] || null;
    const e = estadoDe(d.status);
    return { id: d.id, nome: String(d.name || d.product_name || 'sem nome').slice(0, 60), tipo: tipo || 'outro', categoria: d.category || '', controla: !!tipo, online: d.online !== false, ligado: e.ligado };
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Acha pelo nome falado ("fita", "luz do quarto"). "tudo"/"todas" = todas as luzes. */
export function acharAparelhos(aparelhos, nome) {
  const controlaveis = aparelhos.filter((a) => a.controla);
  const porId = controlaveis.filter((a) => a.id === String(nome || '').trim());
  if (porId.length) return porId; // a tela manda o id
  const n = semAcento(nome).replace(/^(a|o|as|os|minha|meu)\s+/, '');
  if (/^(tudo|todas?|todos?)( as luzes| as fitas| os aparelhos)?$|^(as )?luzes$/.test(n)) return controlaveis.filter((a) => LUZ.has(a.tipo));
  const exato = controlaveis.filter((a) => semAcento(a.nome) === n);
  if (exato.length) return exato;
  // 28/12: pedaço de nome só com 3+ letras ("ar" achava "Luz do qu-ar-to")
  const contem = n.length >= 3 ? controlaveis.filter((a) => semAcento(a.nome).includes(n) || n.includes(semAcento(a.nome))) : [];
  if (contem.length) return contem;
  // "fita" / "luz" / "ventilador": pelo tipo, se só houver um daquele tipo
  const porTipo = controlaveis.filter((a) => a.tipo === n || (n === 'led' && a.tipo === 'fita') || (n === 'lampada' && a.tipo === 'luz'));
  return porTipo.length === 1 ? porTipo : [];
}

async function funcoes(env, id) {
  const r = await pedir(env, 'GET', `/v1.0/devices/${encodeURIComponent(id)}/functions`);
  const f = {};
  for (const x of (r && r.functions) || []) {
    let v = {};
    try { v = typeof x.values === 'string' ? JSON.parse(x.values) : (x.values || {}); } catch { /* nada */ }
    f[x.code] = v;
  }
  return f;
}

const escala = (pct, v, padraoMin, padraoMax) => {
  const min = Number(v && v.min) || padraoMin, max = Number(v && v.max) || padraoMax;
  return Math.round(min + (max - min) * Math.min(Math.max(pct, 0), 100) / 100);
};

/** Monta os comandos da Tuya para a ação pedida, conforme o que o aparelho aceita. */
function montar(f, acao, valor) {
  const lig = ['switch_led', 'switch', 'switch_1', 'switch_on'].find((c) => c in f);
  const cmds = [];
  if (acao === 'ligar' || acao === 'desligar') {
    if (!lig) throw new ErroCasa('esse aparelho não tem liga/desliga', 400);
    cmds.push({ code: lig, value: acao === 'ligar' });
    return cmds;
  }
  if (lig) cmds.push({ code: lig, value: true }); // mudar cor/brilho também acende
  if (acao === 'brilho') {
    const pct = Number(String(valor).replace('%', ''));
    if (!(pct >= 1 && pct <= 100)) throw new ErroCasa('brilho entre 1 e 100%', 400);
    const c = 'bright_value_v2' in f ? 'bright_value_v2' : 'bright_value' in f ? 'bright_value' : null;
    if (!c) throw new ErroCasa('esse aparelho não ajusta brilho', 400);
    cmds.push({ code: c, value: escala(pct, f[c], c.endsWith('v2') ? 10 : 25, c.endsWith('v2') ? 1000 : 255) });
    return cmds;
  }
  if (acao === 'cor') {
    const nome = semAcento(valor);
    if (nome === 'branco' || nome === 'branca') return montar(f, 'branco', null);
    const h = CORES[nome] ?? CORES[String(valor || '').toLowerCase().trim()];
    if (h === undefined) throw new ErroCasa(`não conheço a cor "${valor}" (use vermelho, laranja, amarelo, verde, ciano, azul, roxo, rosa ou branco)`, 400);
    const c = 'colour_data_v2' in f ? 'colour_data_v2' : 'colour_data' in f ? 'colour_data' : null;
    if (!c) throw new ErroCasa('esse aparelho não muda de cor', 400);
    if ('work_mode' in f) cmds.push({ code: 'work_mode', value: 'colour' });
    cmds.push({ code: c, value: c.endsWith('v2') ? { h, s: 1000, v: 1000 } : { h, s: 255, v: 255 } });
    return cmds;
  }
  if (acao === 'branco') {
    if ('work_mode' in f) cmds.push({ code: 'work_mode', value: 'white' });
    const c = 'temp_value_v2' in f ? 'temp_value_v2' : 'temp_value' in f ? 'temp_value' : null;
    const v = semAcento(valor);
    if (c && /quente|amarel/.test(v)) cmds.push({ code: c, value: escala(0, f[c], 0, 1000) });
    else if (c && /frio|azulad/.test(v)) cmds.push({ code: c, value: escala(100, f[c], 0, 1000) });
    else if (c && v) cmds.push({ code: c, value: escala(50, f[c], 0, 1000) });
    if (!('work_mode' in f) && !c) throw new ErroCasa('esse aparelho não tem luz branca ajustável', 400);
    return cmds;
  }
  throw new ErroCasa('ação desconhecida (use ligar, desligar, cor, brilho ou branco)', 400);
}

/**
 * Comanda um ou mais aparelhos pelo nome. Devolve { feitos: [nomes], falhas: [{nome, erro}] }.
 */
export async function comandar(env, { aparelho, acao, valor }) {
  const todos = await listarAparelhos(env);
  const alvo = acharAparelhos(todos, aparelho);
  if (!alvo.length) {
    const nomes = todos.filter((a) => a.controla).map((a) => a.nome);
    const naoLiberado = todos.find((a) => !a.controla && semAcento(a.nome).includes(semAcento(aparelho)));
    if (naoLiberado) throw new ErroCasa(`"${naoLiberado.nome}" não está na lista do que a Jean pode comandar (só luzes, tomadas, interruptores e ventiladores)`, 403);
    throw new ErroCasa(`não achei "${aparelho}" na casa. ${nomes.length ? 'Aparelhos: ' + nomes.join(', ') : 'Nenhum aparelho liberado ainda.'}`, 404);
  }
  const feitos = [], falhas = [];
  for (const a of alvo.slice(0, 10)) {
    try {
      if (!a.online) throw new ErroCasa('está desconectado do Wi-Fi');
      const cmds = montar(await funcoes(env, a.id), acao, valor);
      await pedir(env, 'POST', `/v1.0/devices/${encodeURIComponent(a.id)}/commands`, { commands: cmds });
      feitos.push(a.nome);
    } catch (e) {
      falhas.push({ nome: a.nome, erro: e instanceof ErroCasa ? e.message : 'falha inesperada' });
    }
  }
  await somar(env, feitos.length);
  return { feitos, falhas };
}

async function somar(env, n) {
  if (!n) return;
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  await db(env).run(
    'INSERT INTO jean_uso (dia, chave, quantidade) VALUES (?, ?, ?) ON CONFLICT(dia, chave) DO UPDATE SET quantidade = quantidade + excluded.quantidade',
    dia, 'casa_comandos', n,
  ).catch(() => {});
}

/** Frase curta do que foi feito, para falar ou mandar no Telegram. */
export function fraseDoComando({ acao, valor }, { feitos, falhas }) {
  const verbo = { ligar: 'Liguei', desligar: 'Desliguei', cor: `Deixei em ${valor}`, brilho: `Deixei com brilho ${String(valor).replace('%', '')}%`, branco: 'Deixei na luz branca' }[acao] || 'Pronto';
  const nomes = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1] : l[0];
  let f = feitos.length ? `${verbo}: ${nomes(feitos)}.` : '';
  if (falhas.length) f += (f ? " " : "") + falhas.map((x) => `Não consegui ${x.nome}: ${x.erro}.`).join(" ");
  return f || 'Nada foi feito.';
}

// ------------------------------------------------------------------ pedido direto (sem Gemini)
// "liga a fita", "apaga a luz do quarto", "deixa a fita em azul", "fita no 50%": resolvido aqui,
// como o lembrete direto. O que não bater segue para a Jean normal.
export function entenderPedidoDeCasa(original) {
  let t = semAcento(original).replace(/[.!?]+$/, '').replace(/,?\s*(por favor|pf|obrigad[oa])$/, '').trim();
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/, '').replace(/^(por favor,?\s+)/, '').trim();
  let m;
  if ((m = t.match(/^(liga|ligar|acende|acender|acenda|ligue)\s+(.{2,40})$/))) return { acao: 'ligar', aparelho: m[2] };
  if ((m = t.match(/^(desliga|desligar|apaga|apagar|apague|desligue)\s+(.{2,40})$/))) return { acao: 'desligar', aparelho: m[2] };
  if ((m = t.match(/^(?:deixa|deixe|coloca|coloque|poe|ponha|muda|mude|troca|troque)?\s*(?:a cor d[ao]s?\s+)?(.{2,40}?)\s+(?:em|no|na|pra|para)\s+(?:cor\s+)?(vermelh[oa]|laranja|amarel[oa]|verde|ciano|azul claro|azul|rox[oa]|lilas|magenta|rosa|branc[oa](?: quente| fri[oa])?)$/))) {
    const cor = m[2];
    if (/^branc/.test(cor)) return { acao: 'branco', aparelho: m[1], valor: cor.replace(/^branc[oa]\s*/, '') || '' };
    return { acao: 'cor', aparelho: m[1], valor: cor };
  }
  if ((m = t.match(/^(?:deixa|deixe|coloca|coloque|poe|muda|mude)?\s*(?:o brilho d[ao]s?\s+)?(.{2,40}?)\s+(?:em|no|na|com|pra|para)\s+(?:brilho\s+)?(\d{1,3})\s*(%|por cento)?$/))) {
    return { acao: 'brilho', aparelho: m[1], valor: m[2] };
  }
  return null;
}

// ================================================================== controle infravermelho (28/12)
// Ideia 2 do dono: com um controle universal IR do Smart Life (categoria "wnykq"), a Jean manda
// os botões da TV e do ar pela mesma nuvem da Tuya (API v2.0 "IR Control Hub"). A TV/ar
// precisa estar cadastrada como controle dentro do app Smart Life. Ainda sem aparelho: testado
// com uma Tuya de mentira; o primeiro teste de verdade é com o dono.
const HUBS_IR = new Set(['wnykq', 'hwktwkq', 'wsdcg_ir']);
const CATEGORIA_IR = { 1: 'tvbox', 2: 'tv', 3: 'tvbox', 5: 'ar', 6: 'projetor', 7: 'som', 8: 'ventilador' };
const NOME_TIPO_IR = { tv: 'TV', tvbox: 'TV box', ar: 'Ar-condicionado', projetor: 'Projetor', som: 'Som', ventilador: 'Ventilador (IR)', outro: 'Controle IR' };
const CONTROLES_MS = 10 * 60 * 1000;

async function lerConfigCasa(env, chave) {
  const l = await db(env).first('SELECT valor, atualizada_em FROM jean_config WHERE chave = ?', chave).catch(() => null);
  if (!l) return null;
  try { return { valor: JSON.parse(l.valor), em: l.atualizada_em }; } catch { return null; }
}
async function gravarConfigCasa(env, chave, valor) {
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    chave, JSON.stringify(valor), new Date().toISOString());
}

/** Controles IR (TV, ar...) cadastrados nos hubs infravermelhos. Guardado 10 min. */
export async function listarControles(env, { forcar = false, aparelhos = null } = {}) {
  if (!casaConfigurada(env)) return [];
  const g = !forcar && await lerConfigCasa(env, 'casa_controles');
  if (g && Date.now() - new Date(g.em).getTime() < CONTROLES_MS) return g.valor;
  const todos = aparelhos || await listarAparelhos(env);
  const hubs = todos.filter((a) => HUBS_IR.has(a.categoria));
  const lista = [];
  for (const h of hubs.slice(0, 5)) {
    let r;
    try { r = await pedir(env, 'GET', `/v2.0/infrareds/${encodeURIComponent(h.id)}/remotes`); } catch { continue; }
    for (const c of (Array.isArray(r) ? r : (r && (r.remotes || r.list)) || [])) {
      const cat = Number(c.category_id);
      lista.push({
        id: `${h.id}:${c.remote_id}`, hub: h.id, remote_id: String(c.remote_id), nome: String(c.remote_name || NOME_TIPO_IR[CATEGORIA_IR[cat]] || 'Controle').slice(0, 60),
        tipo: CATEGORIA_IR[cat] || 'outro', category_id: cat, remote_index: c.remote_index != null ? Number(c.remote_index) : null, online: h.online,
      });
    }
  }
  await gravarConfigCasa(env, 'casa_controles', lista);
  return lista;
}

/** "tv", "televisão", "ar", "ar condicionado", ou o nome do controle no app. */
export function acharControle(controles, nome) {
  const n = semAcento(nome).replace(/^(a|o|minha|meu)\s+/, '').replace(/-/g, ' ');
  if (!n) return null;
  const porId = controles.find((c) => c.id === String(nome).trim());
  if (porId) return porId;
  const exato = controles.find((c) => semAcento(c.nome) === n);
  if (exato) return exato;
  const contem = n.length >= 3 ? controles.filter((c) => semAcento(c.nome).includes(n) || n.includes(semAcento(c.nome))) : [];
  if (contem.length === 1) return contem[0];
  const tipo = /^(tv|televisao|televisor)( da sala| do quarto)?$/.test(n) ? 'tv' : /^(ar|ar condicionado|arcondicionado|split)( da sala| do quarto)?$/.test(n) ? 'ar' : /^(tv ?box|box|decodificador)$/.test(n) ? 'tvbox' : null;
  if (!tipo) return contem[0] || null;
  const doTipo = controles.filter((c) => c.tipo === tipo);
  if (doTipo.length === 1) return doTipo[0];
  // mais de um do tipo: o que tiver o cômodo no nome
  const comodo = n.split(' ').slice(-1)[0];
  return doTipo.find((c) => semAcento(c.nome).includes(comodo)) || doTipo[0] || null;
}

// Botões da TV: sinônimos para achar a tecla que o controle cadastrado tem.
const TECLAS = {
  energia: ['power', 'power_on', 'poweron', 'power on', 'liga/desliga', 'on/off'],
  volume_mais: ['volume_up', 'vol+', 'volume+', 'volumeup', 'vol_up', 'volume up', 'v+'],
  volume_menos: ['volume_down', 'vol-', 'volume-', 'volumedown', 'vol_down', 'volume down', 'v-'],
  mudo: ['mute', 'mudo', 'silence'],
  canal_mais: ['channel_up', 'ch+', 'channel+', 'channelup', 'ch_up', 'channel up', 'p+'],
  canal_menos: ['channel_down', 'ch-', 'channel-', 'channeldown', 'ch_down', 'channel down', 'p-'],
  ok: ['ok', 'enter', 'confirm', 'select'],
  voltar: ['back', 'return', 'voltar', 'exit'],
  inicio: ['home', 'menu'],
  entrada: ['input', 'source', 'av/tv', 'tv/av', 'fonte'],
};
async function teclasDo(env, c) {
  const chave = 'casa_teclas:' + c.id;
  const g = await lerConfigCasa(env, chave);
  if (g && Date.now() - new Date(g.em).getTime() < 7 * 864e5) return g.valor;
  const r = await pedir(env, 'GET', `/v2.0/infrareds/${encodeURIComponent(c.hub)}/remotes/${encodeURIComponent(c.remote_id)}/keys`);
  const l = ((r && (r.key_list || r.keys)) || (Array.isArray(r) ? r : [])).map((k) => ({ key: String(k.key || ''), key_id: k.key_id != null ? Number(k.key_id) : null, nome: String(k.key_name || k.key || '') }));
  await gravarConfigCasa(env, chave, l);
  return l;
}
function acharTecla(teclas, botao) {
  const quer = (TECLAS[botao] || [botao]).map((x) => semAcento(x));
  return teclas.find((t) => quer.includes(semAcento(t.key)) || quer.includes(semAcento(t.nome))) || null;
}
async function apertar(env, c, botao) {
  const teclas = await teclasDo(env, c).catch(() => []);
  const t = acharTecla(teclas, botao);
  const caminho = `/v2.0/infrareds/${encodeURIComponent(c.hub)}/remotes/${encodeURIComponent(c.remote_id)}`;
  if (t) return pedir(env, 'POST', caminho + '/raw/command', { category_id: c.category_id, key: t.key, ...(t.key_id != null ? { key_id: t.key_id } : {}) });
  // sem a lista de teclas: tenta o comando padrão da Tuya pelo nome
  const padrao = { energia: 'Power', volume_mais: 'Volume+', volume_menos: 'Volume-', mudo: 'Mute', canal_mais: 'Channel+', canal_menos: 'Channel-', ok: 'OK', voltar: 'Back', inicio: 'Home', entrada: 'Input' }[botao] || botao;
  return pedir(env, 'POST', caminho + '/command', { category_id: c.category_id, ...(c.remote_index != null ? { remote_index: c.remote_index } : {}), key: padrao });
}

const MODOS_AR = { frio: 0, gelar: 0, resfriar: 0, quente: 1, aquecer: 1, esquentar: 1, auto: 2, automatico: 2, ventilar: 3, ventilacao: 3, ventilador: 3, seco: 4, desumidificar: 4 };
const NOME_MODO_AR = ['frio', 'quente', 'automático', 'ventilar', 'seco'];
const VENTO_AR = { auto: 0, automatico: 0, baixo: 1, fraco: 1, minimo: 1, medio: 2, alto: 3, forte: 3, maximo: 3 };
const NOME_VENTO_AR = ['automático', 'baixo', 'médio', 'alto'];

async function comandarAr(env, c, acao, valor) {
  const caminho = `/v2.0/infrareds/${encodeURIComponent(c.hub)}`;
  let st = { power: 0, mode: 0, temp: 24, wind: 0 };
  try {
    const s = await pedir(env, 'GET', `${caminho}/remotes/${encodeURIComponent(c.remote_id)}/ac/status`);
    if (s) st = { power: Number(s.power) || 0, mode: Number(s.mode) || 0, temp: Number(s.temp) || 24, wind: Number(s.wind) || 0 };
  } catch { /* sem estado: usa o padrão */ }
  const v = semAcento(valor);
  let frase;
  if (acao === 'desligar') { st.power = 0; frase = `Desliguei ${c.nome}.`; }
  else {
    st.power = 1;
    if (acao === 'ligar') frase = `Liguei ${c.nome} (${NOME_MODO_AR[st.mode] || 'frio'}, ${st.temp} graus).`;
    else if (acao === 'temperatura') {
      const n = Math.round(Number(String(valor).replace(/[^\d.]/g, '')));
      if (!(n >= 16 && n <= 30)) throw new ErroCasa('temperatura do ar entre 16 e 30 graus', 400);
      st.temp = n; frase = `${c.nome} em ${n} graus.`;
    } else if (acao === 'modo') {
      if (!(v in MODOS_AR)) throw new ErroCasa('modo do ar: frio, quente, automático, ventilar ou seco', 400);
      st.mode = MODOS_AR[v]; frase = `${c.nome} no modo ${NOME_MODO_AR[st.mode]}.`;
    } else if (acao === 'ventilacao') {
      if (!(v in VENTO_AR)) throw new ErroCasa('ventilação do ar: automática, baixa, média ou alta', 400);
      st.wind = VENTO_AR[v]; frase = `${c.nome} com ventilação ${NOME_VENTO_AR[st.wind]}.`;
    } else throw new ErroCasa('para o ar: ligar, desligar, temperatura, modo ou ventilação', 400);
  }
  const corpo = { power: st.power, mode: st.mode, temp: st.temp, wind: st.wind }; // inteiros: texto a Tuya aceita e não manda nada
  try { await pedir(env, 'POST', `${caminho}/air-conditioners/${encodeURIComponent(c.remote_id)}/scenes/command`, corpo); }
  catch (e) {
    // 30100 (biblioteca de teclas não achada em alguns controles): vai pelo índice do controle
    if (!/30100/.test(e.message) || c.remote_index == null) throw e;
    await pedir(env, 'POST', `${caminho}/air-conditioners/testing/scenes/command`, { ...corpo, category_id: c.category_id, remote_index: c.remote_index });
  }
  return frase;
}

const ACOES_TV = { ligar: 'energia', desligar: 'energia', volume_mais: 'volume_mais', volume_menos: 'volume_menos', mudo: 'mudo', canal_mais: 'canal_mais', canal_menos: 'canal_menos', ok: 'ok', voltar: 'voltar', inicio: 'inicio', entrada: 'entrada' };
export const ACOES_CONTROLE = ['ligar', 'desligar', 'volume_mais', 'volume_menos', 'mudo', 'canal', 'canal_mais', 'canal_menos', 'ok', 'voltar', 'inicio', 'entrada', 'temperatura', 'modo', 'ventilacao'];

/** Um botão (ou o estado do ar) num controle IR. Devolve a frase do que foi feito. */
export async function comandarControle(env, c, acao, valor) {
  if (!c.online) throw new ErroCasa(`o controle infravermelho de ${c.nome} está desconectado do Wi-Fi`);
  if (c.tipo === 'ar') return comandarAr(env, c, acao, valor);
  if (acao === 'canal') {
    const n = String(valor || '').replace(/\D/g, '').slice(0, 4);
    if (!n) throw new ErroCasa('qual canal? (número)', 400);
    for (const dig of n) await apertar(env, c, dig);
    return `Coloquei ${c.nome} no canal ${n}.`;
  }
  const botao = ACOES_TV[acao];
  if (!botao) throw new ErroCasa(`não sei fazer "${acao}" n${c.tipo === 'tv' ? 'a' : 'o'} ${c.nome}`, 400);
  let vezes = 1;
  if ((acao === 'volume_mais' || acao === 'volume_menos') && valor) vezes = Math.min(Math.max(parseInt(valor, 10) || 1, 1), 10);
  for (let i = 0; i < vezes; i++) await apertar(env, c, botao);
  // IR não sabe se a TV está ligada: o botão é o mesmo para ligar e desligar
  const frases = {
    energia: `Apertei o botão de ligar/desligar d${c.tipo === 'tv' ? 'a' : 'o'} ${c.nome}.`, volume_mais: `Aumentei o volume${vezes > 1 ? ' ' + vezes + ' vezes' : ''}.`, volume_menos: `Abaixei o volume${vezes > 1 ? ' ' + vezes + ' vezes' : ''}.`,
    mudo: 'Apertei o mudo.', canal_mais: 'Próximo canal.', canal_menos: 'Canal anterior.', ok: 'Apertei OK.', voltar: 'Apertei voltar.', inicio: 'Apertei o início.', entrada: 'Troquei a entrada.',
  };
  return frases[botao];
}

/**
 * Comanda por nome o que for: aparelho Smart Life (luz, tomada...) ou controle IR (TV, ar).
 * Devolve { frase, feitos, falhas }. Usado pela ferramenta, pelo pedido direto e pelas cenas.
 */
export async function comandarQualquer(env, { aparelho, acao, valor }) {
  const todos = await listarAparelhos(env);
  const ehAcaoDeControle = !['ligar', 'desligar', 'cor', 'brilho', 'branco'].includes(acao);
  // "tv", "ar", "ar condicionado" ou o id de um controle: vai direto ao controle IR
  const pedeControle = /^(a |o )?(tv|televisao|televisor|ar|ar condicionado|ar-condicionado|split|tv ?box)( d[ao] \w+)?$/.test(semAcento(aparelho)) || /:/.test(String(aparelho));
  if (!ehAcaoDeControle && !pedeControle && acharAparelhos(todos, aparelho).length) {
    const r = await comandar(env, { aparelho, acao, valor });
    return { ...r, frase: fraseDoComando({ acao, valor }, r) };
  }
  const controles = await listarControles(env, { aparelhos: todos });
  const c = acharControle(controles, aparelho);
  if (c) {
    const frase = await comandarControle(env, c, acao, valor);
    await somar(env, 1);
    return { feitos: [c.nome], falhas: [], frase };
  }
  if (ehAcaoDeControle) throw new ErroCasa(`não achei "${aparelho}" entre os controles infravermelhos${controles.length ? ' (' + controles.map((x) => x.nome).join(', ') + ')' : ' (nenhum cadastrado no app Smart Life ainda)'}`, 404);
  const r = await comandar(env, { aparelho, acao, valor }); // dá o erro de "não achei" com a lista
  return { ...r, frase: fraseDoComando({ acao, valor }, r) };
}

/** "aumenta o volume", "ar em 23 graus", "canal 5", "liga a TV", "ar no modo seco" (sem Gemini). */
export function entenderPedidoDeControle(original) {
  let t = semAcento(original).replace(/[.!?]+$/, '').replace(/,?\s*(por favor|pf|obrigad[oa])$/, '').trim();
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|sexta[- ]?feira|trinity)\b[,.!]?\s*/, '').trim();
  const alvo = '(a tv|a televisao|tv|televisao|o ar|ar|o ar condicionado|ar condicionado|ar-condicionado|o ar-condicionado)';
  let m;
  if ((m = t.match(new RegExp('^(liga|ligar|ligue|desliga|desligar|desligue)\\s+' + alvo + '(\\s+d[ao]\\s+\\w+)?$')))) return { aparelho: (m[2] + (m[3] || '')).replace(/^(a|o)\s+/, ''), acao: /^desl/.test(m[1]) ? 'desligar' : 'ligar' };
  if ((m = t.match(/^(?:(?:deixa|deixe|coloca|coloque|poe|muda|mude|ajusta|ajuste|bota|bote)\s+)?(?:o\s+)?(ar(?: condicionado|-condicionado)?)\s+(?:em|no|na|pra|para)\s+(\d{2})\s*(?:graus?|°)?$/))) return { aparelho: 'ar', acao: 'temperatura', valor: m[2] };
  if ((m = t.match(/^(?:(?:deixa|deixe|coloca|coloque|poe|muda|mude|bota)\s+)?(?:o\s+)?(ar(?: condicionado|-condicionado)?)\s+(?:no|em|pra|para)\s+(?:o\s+)?modo\s+(frio|quente|auto|automatico|ventilar|ventilacao|seco|desumidificar)$/))) return { aparelho: 'ar', acao: 'modo', valor: m[2] };
  if ((m = t.match(/^(aumenta|aumentar|aumente|sobe|subir|suba|abaixa|abaixar|abaixe|diminui|diminuir|diminua|baixa)\s+(?:o\s+)?volume(?:\s+d[ao]\s+(tv|televisao))?(?:\s+(?:em\s+)?(\d{1,2})(?:\s+vezes)?)?$/))) return { aparelho: 'tv', acao: /^(aument|sob|sub)/.test(m[1]) ? 'volume_mais' : 'volume_menos', valor: m[3] || '' };
  if (/^(muta|mutar|mute|tira o som|silencia|silenciar)( a tv| da tv)?$/.test(t)) return { aparelho: 'tv', acao: 'mudo' };
  if ((m = t.match(/^(?:muda|mude|coloca|coloque|poe|bota|vai|vai pro|vai para)?\s*(?:a tv\s+)?(?:pro|para o|no|pra)?\s*canal\s+(\d{1,4})$/))) return { aparelho: 'tv', acao: 'canal', valor: m[1] };
  if (/^(proximo canal|passa o canal|canal acima|sobe o canal)$/.test(t)) return { aparelho: 'tv', acao: 'canal_mais' };
  if (/^(canal anterior|volta o canal|canal abaixo|desce o canal)$/.test(t)) return { aparelho: 'tv', acao: 'canal_menos' };
  return null;
}
