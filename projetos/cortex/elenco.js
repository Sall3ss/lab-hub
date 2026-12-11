// projetos/cortex/elenco.js - Elenco: cada pessoa que aparece nas lives (11/12/2026, pedido do dono).
// Os amigos do criador (call, RP, IRL) não tinham ficha: a IA só punha nome numa voz quando alguém
// falava o nome no áudio, e cada live pedia os participantes de novo. A ficha guarda nome certo,
// apelidos, erros comuns da transcrição, quem é, personagem no RP, com quais criadores aparece e até
// 2 amostras de voz (WAV curto no R2, recortado pelo navegador na gaveta "Quem fala"). Usos:
//   - separarVozes (vozes.js): a lista + as amostras vão junto com o áudio do curto;
//   - roteiro (cabecalho): quem é cada um, nos títulos e descrições;
//   - correções (correcoes.js): os erros viram "errado -> nome" e os nomes vão para o Whisper.
//   GET    /elenco                      lista
//   POST   /elenco                      { nome, apelidos, erros, quem_e, personagem, criadores }
//   PATCH  /elenco/:id                  os mesmos campos
//   DELETE /elenco/:id                  apaga também as amostras do R2
//   POST   /elenco/:id/amostra?s=&corte=   corpo = WAV cru (até 1 MB); guarda as 2 mais novas
//   GET    /elenco/:id/amostra/:k       ouvir a amostra k (0 = mais nova)
//   DELETE /elenco/:id/amostra/:k
// Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.
import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { arquivos, chaveDe, temDeposito } from '../../lib/arquivos.js';

export const AMOSTRAS_MAX = 2;          // por pessoa
const AMOSTRA_BYTES = 1024 * 1024;      // WAV 16 kHz mono de até ~30 s
const PESSOAS_NO_AUDIO = 6;             // quantas pessoas mandam amostra junto com cada curto

const lista = (x) => { try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const limpo = (t, max) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max);
const textos = (x, max, n) => [...new Set((Array.isArray(x) ? x : String(x || '').split(','))
  .map((t) => limpo(t, max)).filter(Boolean))].slice(0, n);
const chaveNome = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

function abrir(p) {
  return { ...p, apelidos: lista(p.apelidos), erros: lista(p.erros), criadores: lista(p.criadores).map(Number), amostras: lista(p.amostras) };
}

// Pessoas que valem para a live deste perfil de criador (ficha sem criador = vale para todos).
// As citadas nos participantes da live vêm primeiro; depois as que têm amostra de voz.
export async function elencoDoVideo(env, usuarioId, perfil, participantes) {
  const todas = (await db(env).all('SELECT * FROM cortex_elenco WHERE usuario_id = ? ORDER BY nome', usuarioId)).map(abrir);
  const pid = perfil && perfil.id;
  const part = chaveNome(participantes);
  const citada = (p) => !!part && [p.nome, ...p.apelidos].some((n) => { const k = chaveNome(n); return k.length >= 3 && part.includes(k); });
  return todas.filter((p) => !p.criadores.length || (pid && p.criadores.includes(pid)))
    .map((p) => ({ ...p, citada: citada(p) }))
    .sort((a, b) => (b.citada - a.citada) || ((b.amostras.length > 0) - (a.amostras.length > 0)) || a.nome.localeCompare(b.nome));
}

// Texto para a IA (títulos, descrições, quem fala).
export function textoElenco(pessoas) {
  if (!pessoas || !pessoas.length) return '';
  return `\nELENCO (pessoas que aparecem com este criador, cadastradas pelo dono; escreva os nomes exatamente assim e use o "quem é" para explicar no título quando ajudar):\n` +
    pessoas.slice(0, 20).map((p) => `- ${p.nome}${p.apelidos.length ? ` (chamada de: ${p.apelidos.join(', ')})` : ''}` +
      `${p.quem_e ? ` - ${p.quem_e}` : ''}${p.personagem ? `; no RP: ${p.personagem}` : ''}${p.citada ? ' [nesta live]' : ''}`).join('\n');
}

// Erros da transcrição -> nome certo (entram nas correções do canal).
export function errosDoElenco(pessoas) {
  const out = [];
  for (const p of pessoas || []) for (const e of p.erros) if (e.toLowerCase() !== p.nome.toLowerCase()) out.push({ errado: e, certo: p.nome });
  return out;
}

// Amostras de voz para mandar ao Gemini junto com o áudio do curto: a mais nova de cada pessoa
// (até PESSOAS_NO_AUDIO pessoas). Sem R2 ou objeto sumido: segue sem aquela amostra.
export async function amostrasDoElenco(env, pessoas) {
  if (!temDeposito(env)) return [];
  const dep = arquivos(env), out = [];
  for (const p of (pessoas || []).filter((x) => x.amostras.length).slice(0, PESSOAS_NO_AUDIO)) {
    const obj = await dep.ler(p.amostras[0].chave);
    if (!obj) continue;
    out.push({ nome: p.nome, s: p.amostras[0].s, tipo: 'audio/wav', bytes: new Uint8Array(await obj.arrayBuffer()) });
  }
  return out;
}

function lerFicha(c) {
  const nome = limpo(c.nome, 40);
  if (!nome) return { erro: 'Dê o nome da pessoa como deve sair no título.' };
  return {
    nome,
    apelidos: JSON.stringify(textos(c.apelidos, 40, 10).filter((a) => chaveNome(a) !== chaveNome(nome))),
    erros: JSON.stringify(textos(c.erros, 40, 10).map((e) => e.toLowerCase()).filter((e) => e !== nome.toLowerCase())),
    quem_e: limpo(c.quem_e, 160) || null,
    personagem: limpo(c.personagem, 60) || null,
    criadores: JSON.stringify([...new Set((Array.isArray(c.criadores) ? c.criadores : []).map(Number).filter((n) => n > 0))].slice(0, 20)),
  };
}

export async function rotasElenco({ request, env, data, u, id, partes, metodo, json, agora }) {
  const CAMPOS = ['nome', 'apelidos', 'erros', 'quem_e', 'personagem', 'criadores'];
  if (!id && metodo === 'GET') {
    const l = (await db(env).all('SELECT * FROM cortex_elenco WHERE usuario_id = ? ORDER BY nome', u.id)).map(abrir);
    for (const p of l) p.amostras = p.amostras.map((a) => ({ s: a.s, corte_id: a.corte_id, em: a.em }));   // a chave não sai do servidor
    return json({ elenco: l, deposito: temDeposito(env) });
  }
  if (!id && metodo === 'POST') {
    const F = lerFicha(await request.json().catch(() => ({})));
    if (F.erro) return json({ erro: F.erro }, 400);
    if (await db(env).first('SELECT id FROM cortex_elenco WHERE usuario_id = ? AND nome = ? COLLATE NOCASE', u.id, F.nome)) return json({ erro: `${F.nome} já está no Elenco.` }, 409);
    const r = await db(env).run(`INSERT INTO cortex_elenco (usuario_id, ${CAMPOS.join(', ')}, amostras, criado_em, atualizado_em)
      VALUES (?, ${CAMPOS.map(() => '?').join(', ')}, '[]', ?, ?)`, u.id, ...CAMPOS.map((k) => F[k]), agora, agora);
    await auditar(env, { quem: u.email, acao: 'criar', entidade: 'cortex_elenco', entidade_id: r.meta.last_row_id, depois: { nome: F.nome }, ip: data.ip });
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  const atual = id && await db(env).first('SELECT * FROM cortex_elenco WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!atual) return json({ erro: 'pessoa não encontrada no Elenco' }, 404);
  const amostras = lista(atual.amostras);

  if (partes[2] === 'amostra') {
    if (!temDeposito(env)) return json({ erro: 'O depósito de arquivos (R2) não está ligado.' }, 503);
    const k = partes[3] !== undefined ? Number(partes[3]) : null;
    if (metodo === 'POST' && k === null) {
      const url = new URL(request.url);
      const s = Math.round(Number(url.searchParams.get('s')) * 10) / 10;
      const corteId = Number(url.searchParams.get('corte')) || null;
      if (!(s >= 2 && s <= 30)) return json({ erro: 'A amostra precisa ter de 2 a 30 segundos.' }, 400);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length < 1000 || bytes.length > AMOSTRA_BYTES) return json({ erro: 'Amostra vazia ou grande demais.' }, 413);
      const riff = String.fromCharCode(...bytes.subarray(0, 4)), wave = String.fromCharCode(...bytes.subarray(8, 12));
      if (riff !== 'RIFF' || wave !== 'WAVE') return json({ erro: 'A amostra precisa ser WAV.' }, 400);
      if (corteId && !(await db(env).first('SELECT id FROM cortex_cortes WHERE id = ? AND usuario_id = ?', corteId, u.id))) return json({ erro: 'corte não encontrado' }, 404);
      const chave = chaveDe(u.id, `elenco${atual.id}-${Date.now()}`, 'voz.wav');
      await arquivos(env).guardar(chave, bytes, { tipo: 'audio/wav' });
      const nova = [{ chave, s, corte_id: corteId, em: agora }, ...amostras];
      for (const velha of nova.slice(AMOSTRAS_MAX)) await arquivos(env).apagar(velha.chave);   // a linha manda: o que sai da lista sai do R2
      await db(env).run('UPDATE cortex_elenco SET amostras = ?, atualizado_em = ? WHERE id = ?', JSON.stringify(nova.slice(0, AMOSTRAS_MAX)), agora, atual.id);
      await auditar(env, { quem: u.email, acao: 'amostra-de-voz', entidade: 'cortex_elenco', entidade_id: atual.id, depois: { s, corte_id: corteId, bytes: bytes.length }, ip: data.ip });
      return json({ ok: true, amostras: nova.slice(0, AMOSTRAS_MAX).length });
    }
    const a = k !== null && amostras[k];
    if (!a) return json({ erro: 'amostra não encontrada' }, 404);
    if (metodo === 'GET') {
      const obj = await arquivos(env).ler(a.chave);
      if (!obj) return json({ erro: 'amostra não encontrada' }, 404);
      return new Response(obj.body, { headers: { 'content-type': 'audio/wav', 'cache-control': 'private, max-age=86400' } });
    }
    if (metodo === 'DELETE') {
      await arquivos(env).apagar(a.chave);
      await db(env).run('UPDATE cortex_elenco SET amostras = ?, atualizado_em = ? WHERE id = ?', JSON.stringify(amostras.filter((_, i) => i !== k)), agora, atual.id);
      await auditar(env, { quem: u.email, acao: 'excluir-amostra-de-voz', entidade: 'cortex_elenco', entidade_id: atual.id, antes: { s: a.s, em: a.em }, ip: data.ip });
      return json({ ok: true });
    }
    return json({ erro: 'método não permitido' }, 405);
  }

  if (metodo === 'PATCH') {
    const F = lerFicha(await request.json().catch(() => ({})));
    if (F.erro) return json({ erro: F.erro }, 400);
    if (await db(env).first('SELECT id FROM cortex_elenco WHERE usuario_id = ? AND nome = ? COLLATE NOCASE AND id <> ?', u.id, F.nome, atual.id)) return json({ erro: `${F.nome} já está no Elenco.` }, 409);
    await db(env).run(`UPDATE cortex_elenco SET ${CAMPOS.map((c) => c + ' = ?').join(', ')}, atualizado_em = ? WHERE id = ?`, ...CAMPOS.map((c) => F[c]), agora, atual.id);
    await auditar(env, { quem: u.email, acao: 'editar', entidade: 'cortex_elenco', entidade_id: atual.id, antes: { nome: atual.nome }, depois: { nome: F.nome }, ip: data.ip });
    return json({ ok: true });
  }
  if (metodo === 'DELETE') {
    if (temDeposito(env)) for (const a of amostras) await arquivos(env).apagar(a.chave);
    await db(env).run('DELETE FROM cortex_elenco WHERE id = ?', atual.id);
    await auditar(env, { quem: u.email, acao: 'excluir', entidade: 'cortex_elenco', entidade_id: atual.id, antes: { nome: atual.nome, amostras: amostras.length }, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'método não permitido' }, 405);
}
