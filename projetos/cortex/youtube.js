// projetos/cortex/youtube.js - envio dos Shorts ao canal do dono (24/11/2026).
//
// Divisão (pedido do dono): o painel guarda a fila, os textos e o ID do vídeo enviado; o ARQUIVO e
// o TOKEN do YouTube ficam só no PC (o agente faz o envio pela YouTube Data API v3). Nenhum
// segredo passa por aqui. Só curto (Short); longo nunca entra nesta fila.
//
//   GET  /youtube                 configuração (privacidade padrão, modelo da descrição) + PCs conectados ao YouTube
//   PUT  /youtube                 { privacidade, modelo_descricao } (null = volta ao modelo padrão)
//   POST /youtube/previa          { corte_id?, modelo? } o texto exato que vai para o YouTube
//   POST /youtube/enviar          { ids, privacidade? } põe curtos na fila de envio do PC que tem o arquivo
//   POST /youtube/cancelar        { id } tira da fila (antes de o PC começar)
//   POST /youtube/desvincular     { id } esquece o ID enviado (o vídeo no YouTube fica); só assim envia de novo
//
// Autoria: Claude (Opus 5.5), Lab Hub, 24/11/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { arquivos, chaveDe, temDeposito } from '../../lib/arquivos.js';

export const MARCADORES = ['descricao', 'hashtags', 'titulo', 'criador', 'link_live'];
export const MODELO_PADRAO = '{{descricao}}\n\n{{hashtags}}';
const PRIVACIDADES = ['private', 'unlisted', 'public'];
const MAX_HASHTAGS = 15;   // 13/12: as que o dono deixou no corte (a IA sugere 3 a 5); o YouTube mostra as 3 primeiras acima do título

// "GTA 6" -> #GTA6 (sem espaço nem pontuação; acento fica). Igual à do agente e à da tela.
function hashtag(t) { return '#' + String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}_]+/gu, ''); }

// O texto da IA traz as hashtags na última linha: separa o corpo das hashtags.
export function separarHashtags(desc) {
  const linhas = String(desc || '').replace(/\r/g, '').split('\n');
  const tags = [];
  while (linhas.length && (!linhas[linhas.length - 1].trim() || /^(#[\p{L}\p{N}_]+[\s,]*)+$/u.test(linhas[linhas.length - 1].trim()))) {
    const l = linhas.pop().trim(); if (l) tags.unshift(...l.split(/[\s,]+/).filter(Boolean));
  }
  return { corpo: linhas.join('\n').trim(), tags };
}

// Hashtags do Short: as da descrição da IA (ou, sem elas, as tags), sem repetir, até 5, e o
// #Shorts sempre presente (é Short; ajuda o YouTube a classificar).
// 04/12: longo não leva #Shorts (curto = true mantém o comportamento dos Shorts).
export function hashtagsDoCorte(desc, tags, curto = true, proprias) {
  // 10/12: as hashtags do próprio corte (campo separado, padrão do nicho) mandam
  const daDesc = separarHashtags(desc).tags;
  const fonte = proprias && proprias.length ? proprias : daDesc.length ? daDesc : (tags || []).map(hashtag);
  const vistas = new Set(), out = [];
  for (const h of fonte) {
    const k = h.toLowerCase();
    if (!curto && k === '#shorts') continue;
    if (h.length > 1 && !vistas.has(k) && out.length < MAX_HASHTAGS) { vistas.add(k); out.push(h); }
  }
  if (curto && !vistas.has('#shorts')) { if (out.length >= MAX_HASHTAGS) out.pop(); out.push('#Shorts'); }
  return out.join(' ');
}

// Tags do YouTube: até 500 caracteres no total (tag com espaço conta 2 a mais, pelas aspas).
export function tagsYoutube(tags) {
  const out = []; let n = 0;
  for (const t0 of tags || []) {
    const t = String(t0).replace(/[<>,]/g, '').trim().slice(0, 100);
    if (!t) continue;
    const custo = t.length + (/\s/.test(t) ? 2 : 0) + (out.length ? 1 : 0);
    if (n + custo > 500) break;
    out.push(t); n += custo;
  }
  return out;
}

// O YouTube recusa < e > no título e na descrição.
const limpo = (s) => String(s || '').replace(/[<>]/g, '');

function cortarBytes(s, max) {
  const enc = new TextEncoder();
  if (enc.encode(s).length <= max) return s;
  let fim = s.length;
  while (fim > 0 && enc.encode(s.slice(0, fim)).length > max) fim -= 50;
  return s.slice(0, fim).trimEnd();
}

// Título, descrição (pelo modelo do dono) e tags exatamente como vão para o YouTube.
function listaJson(x) { if (Array.isArray(x)) return x; try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
export function textosYoutube(corte, video, modelo) {
  let tags = corte.tags;
  if (typeof tags === 'string') { try { tags = JSON.parse(tags); } catch { tags = []; } }
  if (!Array.isArray(tags)) tags = [];
  let titulo = limpo(corte.titulo).replace(/\s+/g, ' ').trim();
  if (titulo.length > 100) titulo = titulo.slice(0, 100).replace(/\s+\S*$/, '').trim();
  const valores = {
    descricao: separarHashtags(corte.descricao).corpo,
    hashtags: hashtagsDoCorte(corte.descricao, tags, corte.tipo !== 'longo', listaJson(corte.hashtags)),
    titulo,
    criador: (video && video.canal) || '',
    link_live: (video && video.url) || '',
  };
  const desc = String(modelo || MODELO_PADRAO).replace(/\r/g, '')
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (k in valores ? valores[k] : m))
    .replace(/\n{3,}/g, '\n\n').trim();
  return { titulo: titulo || (corte.tipo === 'longo' ? 'Vídeo' : 'Short'), descricao: cortarBytes(limpo(desc), 4900), tags: tagsYoutube(tags) };
}

export async function configYoutube(env, usuarioId) {
  const c = await db(env).first(`SELECT privacidade, modelo_descricao, modelo_descricao_longo, abertura_logo_chave, abertura_logo_largura,
                                        abertura_logo_altura, abertura_logo_em, assinatura_shorts, anim_logo, anim_trans, anim_titulo,
                                        agendar, agenda_longos_h, agenda_shorts_h, agenda_ini, agenda_fim,
                                        sons, marca_longos, marca_cada_min, like_longos, cortar_sem_sinal, atualizado_em FROM cortex_youtube WHERE usuario_id = ?`, usuarioId);
  const meus = await db(env).all('SELECT lugar, nome, atualizado_em FROM cortex_sons WHERE usuario_id = ?', usuarioId);
  return { privacidade: (c && c.privacidade) || 'private', modelo_descricao: (c && c.modelo_descricao) || null,
    modelo_descricao_longo: (c && c.modelo_descricao_longo) || null,
    assinatura_shorts: c ? (c.assinatura_shorts === 0 ? 0 : 1) : 1,     // 04/12: assinatura do canal nos Shorts
    // 11/12: edição dos longos (sons, marca d'água, "curta e se inscreva", corte do "sem sinal");
    // sem linha = o padrão (tudo ligado, marca a cada 5 min)
    edicao: { sons: c ? c.sons !== 0 : true, marca: c ? c.marca_longos !== 0 : true, marca_cada_min: (c && c.marca_cada_min) || 5,
      like: c ? c.like_longos !== 0 : true, sem_sinal: c ? c.cortar_sem_sinal !== 0 : true },
    sons_meus: Object.fromEntries(meus.map((m) => [m.lugar, { nome: m.nome, em: m.atualizado_em }])),
    // 11/12: publicações espaçadas (agendadas pelo YouTube)
    agenda: { ligada: !!(c && c.agendar), longos_h: (c && c.agenda_longos_h) || 12, shorts_h: (c && c.agenda_shorts_h) || 3,
      ini: c && c.agenda_ini != null ? c.agenda_ini : 11, fim: c && c.agenda_fim != null ? c.agenda_fim : 22 },
    // 05/12: animação (peças escolhidas separadamente)
    // 09/12: sem linha (usuário novo, ex.: um amigo) = sem animação: as peças têm a logo NoClipz dentro
    animacao: c ? { logo: c.anim_logo || 'nenhuma', trans: c.anim_trans || 'nenhuma', titulo: c.anim_titulo || 'nenhuma' }
      : { logo: 'nenhuma', trans: 'nenhuma', titulo: 'nenhuma' },
    // 04/12: logo do cartão de abertura dos longos (outra, não a dos Shorts)
    logo_abertura: c && c.abertura_logo_chave ? { largura: c.abertura_logo_largura, altura: c.abertura_logo_altura, em: c.abertura_logo_em } : null,
    atualizado_em: c ? c.atualizado_em : null };
}
// 11/12: próximo horário dentro da janela de publicação (horas de Brasília, UTC-3, sem horário de verão).
export function proximoHorario(ms, ini, fim) {
  const BR = 3 * 3600000, d = new Date(ms - BR), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (h < ini) d.setUTCHours(ini, 0, 0, 0);
  else if (h >= fim) { d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(ini, 0, 0, 0); }
  return d.getTime() + BR;
}
// 05/12 (pedido do dono): o PC anota no corte tudo que deu errado ("abertura FALHOU", "animação
// FALHOU", "legenda FALHOU"...). Vídeo com falha NÃO sobe sozinho: o dono vê o alerta antes de ir ao ar.
export function problemasDoVideo(qualidade) {
  return String(qualidade || '').split(' · ').filter((p) => /FALHOU/.test(p)).map((p) => p.replace(/\s+/g, ' ').trim().slice(0, 120));
}
// 11/12: lugares dos efeitos sonoros e o som do Cortex de cada um (public/projetos/cortex/sons/)
export const LUGARES_SOM = ['transicao', 'logo', 'assinatura', 'like'];
export const SOM_PADRAO = { transicao: 'whoosh', logo: 'impacto', assinatura: 'pop', like: 'ding' };
function tipoDoAudio(b) {
  const s = String.fromCharCode(...b.subarray(0, 4));
  if (s === 'OggS') return 'audio/ogg';
  if (s === 'RIFF') return 'audio/wav';
  if (s.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}
// O que o PC precisa para tocar os sons: o do dono (baixa pelo painel) ou o do Cortex (arquivo público).
export function sonsParaPc(cfg) {
  if (!cfg.edicao.sons) return null;
  return Object.fromEntries(LUGARES_SOM.map((l) => [l, cfg.sons_meus[l] ? { meu: true, em: cfg.sons_meus[l].em } : { padrao: SOM_PADRAO[l] }]));
}
// 05/12: estilos de animação (peças em public/projetos/cortex/animacoes/<estilo>-logo|trans.webm)
export const ANIMACOES = ['grafite', 'recorte', 'neon', 'nenhuma'];
// Modelo da descrição pelo tipo do corte (04/12: longo tem o dele).
export function modeloDoTipo(cfg, tipo) { return tipo === 'longo' ? cfg.modelo_descricao_longo : cfg.modelo_descricao; }
function validarModelo(bruto) {
  let modelo = bruto == null ? null : String(bruto).replace(/\r/g, '').trim();
  if (modelo === '' || modelo === MODELO_PADRAO) modelo = null;
  if (modelo && modelo.length > 4000) return { erro: 'O modelo passou de 4.000 caracteres (o YouTube aceita 5.000 com o texto da IA).' };
  const desconhecidos = modelo ? [...modelo.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((m) => m[1]).filter((k) => !MARCADORES.includes(k)) : [];
  if (desconhecidos.length) return { erro: `Marcador desconhecido: {{${desconhecidos[0]}}}. Use ${MARCADORES.map((k) => '{{' + k + '}}').join(', ')}.` };
  return { modelo };
}

// Nome do PC que baixou o corte: o agente grava "NOME: caminho" em arquivo_local.
export function pcDoArquivo(arquivoLocal) {
  const m = String(arquivoLocal || '').match(/^([^:]{1,40}): (.+)$/);
  return m ? { nome: m[1], caminho: m[2] } : null;
}

export async function rotasYoutube({ request, env, data, u, id, metodo, json, agora }) {
  if (!id && metodo === 'GET') {
    const [cfg, pcs] = await Promise.all([
      configYoutube(env, u.id),
      db(env).all(`SELECT id, nome, versao, visto_em, youtube_canal, youtube_aviso FROM cortex_agentes
                    WHERE usuario_id = ? AND revogado_em IS NULL ORDER BY id`, u.id),
    ]);
    for (const p of pcs) p.online = !!p.visto_em && Date.now() - Date.parse(p.visto_em) < 2 * 60000;
    return json({ ...cfg, modelo_padrao: MODELO_PADRAO, marcadores: MARCADORES, pcs });
  }

  // 11/12: sons da edição enviados pelo dono (um por lugar; sem envio = o som do Cortex). Áudio cru
  // no corpo (ogg, mp3 ou wav, até 1,5 MB), guardado no R2.
  if (id === 'som') {
    const lugar = String(new URL(request.url).searchParams.get('lugar') || '');
    if (!LUGARES_SOM.includes(lugar)) return json({ erro: 'lugar do som inválido' }, 400);
    const atual = await db(env).first('SELECT chave, tipo FROM cortex_sons WHERE usuario_id = ? AND lugar = ?', u.id, lugar);
    if (metodo === 'GET') {
      if (!atual || !temDeposito(env)) return json({ erro: 'sem som enviado' }, 404);
      const obj = await arquivos(env).ler(atual.chave);
      if (!obj) return json({ erro: 'sem som enviado' }, 404);
      return new Response(obj.body, { headers: { 'content-type': atual.tipo, 'cache-control': 'private, max-age=600' } });
    }
    if (metodo === 'PUT') {
      if (!temDeposito(env)) return json({ erro: 'O depósito de arquivos (R2) não está ligado.' }, 503);
      const b = new Uint8Array(await request.arrayBuffer());
      if (b.length < 200 || b.length > 1.5 * 1024 * 1024) return json({ erro: 'O som precisa ter até 1,5 MB (efeito curto).' }, 413);
      const tipo = tipoDoAudio(b);
      if (!tipo) return json({ erro: 'Mande o som em OGG, MP3 ou WAV.' }, 400);
      const nome = String(new URL(request.url).searchParams.get('nome') || '').replace(/[^\w .()-]/g, '').slice(0, 60) || lugar;
      const chave = chaveDe(u.id, 0, 'cortex-som-' + lugar + '.' + tipo.split('/')[1]);
      if (atual && atual.chave !== chave) await arquivos(env).apagar(atual.chave);
      await arquivos(env).guardar(chave, b, { tipo });
      await db(env).run(`INSERT INTO cortex_sons (usuario_id, lugar, chave, nome, tipo, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (usuario_id, lugar) DO UPDATE SET chave = excluded.chave, nome = excluded.nome, tipo = excluded.tipo, atualizado_em = excluded.atualizado_em`,
        u.id, lugar, chave, nome, tipo, agora);
      await auditar(env, { quem: u.email, acao: atual ? 'trocar-som' : 'enviar-som', entidade: 'cortex_sons', entidade_id: u.id, depois: { lugar, nome, bytes: b.length }, ip: data.ip });
      return json({ ok: true, som: { nome, em: agora } });
    }
    if (metodo === 'DELETE') {
      if (!atual) return json({ ok: true });
      if (temDeposito(env)) await arquivos(env).apagar(atual.chave);
      await db(env).run('DELETE FROM cortex_sons WHERE usuario_id = ? AND lugar = ?', u.id, lugar);
      await auditar(env, { quem: u.email, acao: 'excluir-som', entidade: 'cortex_sons', entidade_id: u.id, antes: { lugar }, ip: data.ip });
      return json({ ok: true });
    }
    return json({ erro: 'método não permitido' }, 405);
  }

  // 04/12: logo do cartão de abertura dos longos (PNG cru no corpo, como a logo dos Shorts).
  if (id === 'logo-abertura') {
    const cfg = await configYoutube(env, u.id);
    const atual = await db(env).first('SELECT abertura_logo_chave FROM cortex_youtube WHERE usuario_id = ?', u.id);
    if (metodo === 'GET') {
      if (!atual || !atual.abertura_logo_chave || !temDeposito(env)) return json({ erro: 'sem logo' }, 404);
      const obj = await arquivos(env).ler(atual.abertura_logo_chave);
      if (!obj) return json({ erro: 'sem logo' }, 404);
      return new Response(obj.body, { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=600' } });
    }
    if (metodo === 'PUT') {
      if (!temDeposito(env)) return json({ erro: 'O depósito de arquivos (R2) não está ligado.' }, 503);
      const url = new URL(request.url);
      const largura = Math.round(Number(url.searchParams.get('largura'))), altura = Math.round(Number(url.searchParams.get('altura')));
      if (!(largura >= 16 && largura <= 2000 && altura >= 16 && altura <= 2000)) return json({ erro: 'Tamanho da imagem inválido.' }, 400);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.length || bytes.length > 2 * 1024 * 1024) return json({ erro: 'A logo precisa ter até 2 MB.' }, 413);
      if (!(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) return json({ erro: 'Mande a logo em PNG.' }, 400);
      const chave = chaveDe(u.id, 0, 'cortex-logo-abertura.png');
      await arquivos(env).guardar(chave, bytes, { tipo: 'image/png' });
      await db(env).run(
        `INSERT INTO cortex_youtube (usuario_id, privacidade, abertura_logo_chave, abertura_logo_largura, abertura_logo_altura, abertura_logo_em, anim_logo, anim_trans, anim_titulo, atualizado_em)
         VALUES (?, 'private', ?, ?, ?, ?, 'nenhuma', 'nenhuma', 'nenhuma', ?)
         ON CONFLICT (usuario_id) DO UPDATE SET abertura_logo_chave = excluded.abertura_logo_chave, abertura_logo_largura = excluded.abertura_logo_largura,
           abertura_logo_altura = excluded.abertura_logo_altura, abertura_logo_em = excluded.abertura_logo_em`,
        u.id, chave, largura, altura, agora, agora);
      await auditar(env, { quem: u.email, acao: cfg.logo_abertura ? 'trocar-logo-abertura' : 'enviar-logo-abertura', entidade: 'cortex_youtube',
        entidade_id: u.id, depois: { largura, altura, bytes: bytes.length }, ip: data.ip });
      return json({ ok: true, logo_abertura: { largura, altura, em: agora } });
    }
    if (metodo === 'DELETE') {
      if (!atual || !atual.abertura_logo_chave) return json({ ok: true });
      // apagou a referência, apaga o objeto na mesma ação (regra da base)
      if (temDeposito(env)) await arquivos(env).apagar(atual.abertura_logo_chave);
      await db(env).run(`UPDATE cortex_youtube SET abertura_logo_chave = NULL, abertura_logo_largura = NULL, abertura_logo_altura = NULL,
                          abertura_logo_em = NULL WHERE usuario_id = ?`, u.id);
      await auditar(env, { quem: u.email, acao: 'excluir-logo-abertura', entidade: 'cortex_youtube', entidade_id: u.id, ip: data.ip });
      return json({ ok: true });
    }
    return json({ erro: 'método não permitido' }, 405);
  }

  if (!id && metodo === 'PUT') {
    const corpo = await request.json().catch(() => ({}));
    const priv = String(corpo.privacidade || 'private');
    if (!PRIVACIDADES.includes(priv)) return json({ erro: 'Privacidade inválida.' }, 400);
    const m1 = validarModelo(corpo.modelo_descricao);
    if (m1.erro) return json({ erro: m1.erro }, 400);
    // 04/12: modelo dos longos (sem mandar = fica o que estava)
    const antes = await configYoutube(env, u.id);
    let modeloLongo = antes.modelo_descricao_longo;
    if (corpo.modelo_descricao_longo !== undefined) {
      const m2 = validarModelo(corpo.modelo_descricao_longo);
      if (m2.erro) return json({ erro: m2.erro.replace('O modelo', 'O modelo dos longos') }, 400);
      modeloLongo = m2.modelo;
    }
    const modelo = m1.modelo;
    const assin = corpo.assinatura_shorts === undefined ? antes.assinatura_shorts : (corpo.assinatura_shorts ? 1 : 0);
    const an = { ...antes.animacao };
    for (const k of ['logo', 'trans', 'titulo']) {
      const v = corpo.animacao && corpo.animacao[k];
      if (v === undefined) continue;
      if (!ANIMACOES.includes(v)) return json({ erro: 'Animação inválida.' }, 400);
      an[k] = v;
    }
    // 11/12: agenda (horas inteiras; janela em horário de Brasília)
    const ag = { ...antes.agenda };
    if (corpo.agenda) {
      const h = (x, a, b, pad) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : pad; };
      ag.ligada = !!corpo.agenda.ligada;
      ag.longos_h = h(corpo.agenda.longos_h, 1, 72, ag.longos_h); ag.shorts_h = h(corpo.agenda.shorts_h, 1, 48, ag.shorts_h);
      ag.ini = h(corpo.agenda.ini, 0, 23, ag.ini); ag.fim = h(corpo.agenda.fim, 1, 24, ag.fim);
      if (ag.fim <= ag.ini) return json({ erro: 'O horário de publicação precisa terminar depois de começar.' }, 400);
    }
    // 11/12: edição dos longos
    const edc = { ...antes.edicao };
    if (corpo.edicao) {
      for (const k of ['sons', 'marca', 'like', 'sem_sinal']) if (corpo.edicao[k] !== undefined) edc[k] = !!corpo.edicao[k];
      const m = Math.round(Number(corpo.edicao.marca_cada_min));
      if (Number.isFinite(m)) edc.marca_cada_min = Math.min(30, Math.max(2, m));
    }
    await db(env).run(`INSERT INTO cortex_youtube (usuario_id, privacidade, atualizado_em) VALUES (?, ?, ?) ON CONFLICT (usuario_id) DO NOTHING`, u.id, priv, agora);
    await db(env).run('UPDATE cortex_youtube SET sons = ?, marca_longos = ?, marca_cada_min = ?, like_longos = ?, cortar_sem_sinal = ? WHERE usuario_id = ?',
      edc.sons ? 1 : 0, edc.marca ? 1 : 0, edc.marca_cada_min, edc.like ? 1 : 0, edc.sem_sinal ? 1 : 0, u.id);
    await db(env).run(
      `INSERT INTO cortex_youtube (usuario_id, privacidade, modelo_descricao, modelo_descricao_longo, assinatura_shorts, anim_logo, anim_trans, anim_titulo,
                                   agendar, agenda_longos_h, agenda_shorts_h, agenda_ini, agenda_fim, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (usuario_id) DO UPDATE SET privacidade = excluded.privacidade, modelo_descricao = excluded.modelo_descricao,
         modelo_descricao_longo = excluded.modelo_descricao_longo, assinatura_shorts = excluded.assinatura_shorts,
         anim_logo = excluded.anim_logo, anim_trans = excluded.anim_trans, anim_titulo = excluded.anim_titulo,
         agendar = excluded.agendar, agenda_longos_h = excluded.agenda_longos_h, agenda_shorts_h = excluded.agenda_shorts_h,
         agenda_ini = excluded.agenda_ini, agenda_fim = excluded.agenda_fim, atualizado_em = excluded.atualizado_em`,
      u.id, priv, modelo, modeloLongo, assin, an.logo, an.trans, an.titulo, ag.ligada ? 1 : 0, ag.longos_h, ag.shorts_h, ag.ini, ag.fim, agora);
    await auditar(env, { quem: u.email, acao: 'config-youtube', entidade: 'cortex_youtube', entidade_id: u.id,
      antes: { privacidade: antes.privacidade, modelo_descricao: antes.modelo_descricao, modelo_descricao_longo: antes.modelo_descricao_longo },
      depois: { privacidade: priv, modelo_descricao: modelo, modelo_descricao_longo: modeloLongo, assinatura_shorts: assin, animacao: an, agenda: ag, edicao: edc }, ip: data.ip });
    return json({ ok: true });
  }

  if (metodo !== 'POST') return json({ erro: 'rota nao encontrada' }, 404);
  const corpo = await request.json().catch(() => ({}));

  if (id === 'previa') {
    const cid = Number(corpo.corte_id) || 0;
    const corte = await db(env).first(
      `SELECT c.id, c.tipo, c.titulo, c.descricao, c.tags, c.hashtags, c.video_id FROM cortex_cortes c
        WHERE c.usuario_id = ? AND (? <> 0 OR c.tipo = ?) AND (? = 0 OR c.id = ?)
        ORDER BY (c.estado = 'edicao') DESC, c.atualizado_em DESC LIMIT 1`, u.id, cid, corpo.tipo === 'longo' ? 'longo' : 'curto', cid, cid);
    if (!corte) return json({ erro: corpo.tipo === 'longo' ? 'Nenhum longo para mostrar a prévia ainda.' : 'Nenhum curto para mostrar a prévia ainda.' }, 404);
    const video = await db(env).first('SELECT canal, url FROM cortex_videos WHERE id = ?', corte.video_id);
    const modelo = corpo.modelo !== undefined ? String(corpo.modelo || '') || null : modeloDoTipo(await configYoutube(env, u.id), corte.tipo);
    return json({ corte_id: corte.id, ...textosYoutube(corte, video, modelo) });
  }

  if (id === 'enviar') {
    const ids = [...new Set((Array.isArray(corpo.ids) ? corpo.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length || ids.length > 100) return json({ erro: 'Escolha de 1 a 100 vídeos.' }, 400);
    const cfg = await configYoutube(env, u.id);
    const priv = corpo.privacidade == null ? cfg.privacidade : String(corpo.privacidade);
    // 05/12: "Enviar mesmo assim" (só um vídeo por vez, da gaveta, depois de o dono conferir o arquivo)
    const forcar = corpo.forcar === true && ids.length === 1;
    if (!PRIVACIDADES.includes(priv)) return json({ erro: 'Privacidade inválida.' }, 400);
    const marcas = ids.map(() => '?').join(',');
    const [cortes, pcs] = await Promise.all([
      db(env).all(
        `SELECT c.id, c.video_id, c.tipo, c.estado, c.baixar_fora, c.arquivo_local, c.youtube_id, c.qualidade,
                (SELECT t.estado FROM cortex_tarefas t WHERE t.corte_id = c.id AND t.tipo = 'enviar_youtube' AND t.estado IN ('pendente', 'pega') LIMIT 1) AS na_fila
           FROM cortex_cortes c WHERE c.usuario_id = ? AND c.id IN (${marcas})`, u.id, ...ids),
      db(env).all('SELECT id, nome FROM cortex_agentes WHERE usuario_id = ? AND revogado_em IS NULL', u.id),
    ]);
    const ok = [], ficaram = [];
    for (const c of cortes) {
      const pc = pcDoArquivo(c.arquivo_local);
      const ag = pc && pcs.find((a) => a.nome === pc.nome);
      const motivo = c.tipo !== 'curto' && c.tipo !== 'longo' ? 'tipo de corte desconhecido'
        : c.youtube_id ? 'já foi enviado (ID ' + c.youtube_id + ')'
        : c.na_fila ? 'já está na fila de envio'
        : c.estado !== 'edicao' ? 'só cortes da coluna Edição (já baixados)'
        : c.baixar_fora || !pc ? 'o PC não tem o arquivo deste corte (baixado fora)'
        : c.tipo === 'curto' && /vertical FALHOU/.test(c.qualidade || '') ? 'o vertical falhou: só existe o horizontal'
        : problemasDoVideo(c.qualidade).length && !forcar ? 'o vídeo saiu com problema (' + problemasDoVideo(c.qualidade).join('; ') + '): confira o arquivo ou use "Baixar de novo"'
        : !ag ? `o PC "${pc.nome}", que tem o arquivo, não está mais conectado`
        : null;
      if (motivo) ficaram.push({ id: c.id, motivo }); else ok.push({ c, ag });
    }
    for (const n of ids) if (!cortes.some((c) => c.id === n)) ficaram.push({ id: n, motivo: 'corte não encontrado' });
    // 11/12 (YouTube Studio: vídeos demais no mesmo dia dividem a atenção): agendado = sobe já, como
    // privado com data marcada, espaçado por tipo e só dentro do horário escolhido.
    const agendar = corpo.agendar === undefined ? cfg.agenda.ligada : !!corpo.agendar;
    const quando = {};
    if (agendar && ok.length) {
      const ultimo = {};
      for (const tipo of ['curto', 'longo']) {
        const r = await db(env).first(`SELECT MAX(COALESCE(youtube_publicar_em, youtube_em)) AS m FROM cortex_cortes
          WHERE usuario_id = ? AND tipo = ? AND youtube_estado IN ('fila', 'enviando', 'enviado')`, u.id, tipo);
        ultimo[tipo] = r && r.m ? Date.parse(r.m) : 0;
      }
      for (const { c } of ok.slice().sort((a, b) => a.c.id - b.c.id)) {
        const passo = (c.tipo === 'longo' ? cfg.agenda.longos_h : cfg.agenda.shorts_h) * 3600000;
        const t = proximoHorario(Math.max(Date.now() + 30 * 60000, ultimo[c.tipo] ? ultimo[c.tipo] + passo : 0), cfg.agenda.ini, cfg.agenda.fim);
        quando[c.id] = new Date(t).toISOString(); ultimo[c.tipo] = t;
      }
    }
    if (ok.length) {
      await db(env).batch(ok.flatMap(({ c, ag }) => [
        [`DELETE FROM cortex_tarefas WHERE corte_id = ? AND tipo = 'enviar_youtube' AND estado IN ('falhou', 'feita')`, [c.id]],
        [`INSERT INTO cortex_tarefas (usuario_id, tipo, video_id, corte_id, agente_alvo, criada_em, atualizada_em)
          VALUES (?, 'enviar_youtube', ?, ?, ?, ?, ?)`, [u.id, c.video_id, c.id, ag.id, agora, agora]],
        // agendado vai como privado (exigência do YouTube para publishAt) e vira público na hora marcada
        [`UPDATE cortex_cortes SET youtube_estado = 'fila', youtube_privacidade = ?, youtube_publicar_em = ?, youtube_erro = NULL WHERE id = ?`,
          [quando[c.id] ? 'private' : priv, quando[c.id] || null, c.id]],
      ]));
      await auditar(env, { quem: u.email, acao: 'enviar-youtube', entidade: 'cortex_cortes', entidade_id: ok.map((x) => x.c.id).join(',').slice(0, 200),
        depois: { privacidade: priv, pcs: [...new Set(ok.map((x) => x.ag.nome))],
          ...(forcar && problemasDoVideo(ok[0].c.qualidade).length ? { enviado_com_problema: problemasDoVideo(ok[0].c.qualidade) } : {}) }, ip: data.ip });
    }
    return json({ ok: true, na_fila: ok.length, ficaram, agendados: Object.keys(quando).map((k) => ({ id: Number(k), quando: quando[k] })) });
  }

  if (id === 'cancelar' || id === 'desvincular') {
    const c = await db(env).first('SELECT id, youtube_id, youtube_estado FROM cortex_cortes WHERE id = ? AND usuario_id = ?', Number(corpo.id), u.id);
    if (!c) return json({ erro: 'corte não encontrado' }, 404);
    if (id === 'cancelar') {
      const pega = await db(env).first("SELECT id FROM cortex_tarefas WHERE corte_id = ? AND tipo = 'enviar_youtube' AND estado = 'pega' AND pega_ate >= ?", c.id, agora);
      if (pega) return json({ erro: 'O PC já está enviando este Short. Espere terminar (depois, se quiser, apague no YouTube Studio).' }, 409);
      await db(env).batch([
        ["DELETE FROM cortex_tarefas WHERE corte_id = ? AND tipo = 'enviar_youtube' AND estado IN ('pendente', 'pega', 'falhou')", [c.id]],
        ['UPDATE cortex_cortes SET youtube_estado = CASE WHEN youtube_id IS NULL THEN NULL ELSE \'enviado\' END, youtube_publicar_em = CASE WHEN youtube_id IS NULL THEN NULL ELSE youtube_publicar_em END, youtube_erro = NULL WHERE id = ?', [c.id]],
      ]);
      await auditar(env, { quem: u.email, acao: 'cancelar-youtube', entidade: 'cortex_cortes', entidade_id: c.id, antes: { youtube_estado: c.youtube_estado }, ip: data.ip });
      return json({ ok: true });
    }
    if (!c.youtube_id) return json({ erro: 'Este corte não tem envio registrado.' }, 400);
    // O ID antigo vai para youtube_antigos: o registro local do PC ainda o tem, e sem isso o PC
    // responderia "já enviado" em vez de enviar de novo.
    const antigos = await db(env).first('SELECT youtube_antigos FROM cortex_cortes WHERE id = ?', c.id);
    let lista = []; try { lista = JSON.parse(antigos.youtube_antigos || '[]'); } catch { lista = []; }
    lista = [...new Set([...lista, c.youtube_id])].slice(-20);
    // 25/11: desvincular é para enviar de novo, então o corte volta de Publicado para a Edição.
    const est = await db(env).first('SELECT estado FROM cortex_cortes WHERE id = ?', c.id);
    await db(env).run(`UPDATE cortex_cortes SET youtube_id = NULL, youtube_estado = NULL, youtube_erro = NULL, youtube_em = NULL, youtube_publicar_em = NULL, youtube_antigos = ?,
                        estado = CASE WHEN estado = 'publicado' THEN 'edicao' ELSE estado END, atualizado_em = ? WHERE id = ?`,
      JSON.stringify(lista), new Date().toISOString(), c.id);
    await auditar(env, { quem: u.email, acao: 'desvincular-youtube', entidade: 'cortex_cortes', entidade_id: c.id,
      antes: { youtube_id: c.youtube_id, estado: est && est.estado }, depois: { estado: est && est.estado === 'publicado' ? 'edicao' : est && est.estado }, ip: data.ip });
    return json({ ok: true });
  }

  return json({ erro: 'rota nao encontrada' }, 404);
}
