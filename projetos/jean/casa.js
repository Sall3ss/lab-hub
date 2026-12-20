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
  const contem = controlaveis.filter((a) => semAcento(a.nome).includes(n) || n.includes(semAcento(a.nome)));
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
  t = t.replace(/^(ei,?\s+|ok,?\s+)?(jean|djin|gin|jin|tim|aurora|estrela|sentinela|sistema|computador|sexta[- ]?feira|samantha|rainha vermelha|xavier|judith|trinity)\b[,.!]?\s*/, '').replace(/^(por favor,?\s+)/, '').trim();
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
