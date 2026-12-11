// projetos/cortex/elenco.js - quem aparece em cada live: os outros criadores (11/12/2026, pedido do dono).
// Desde 11/12 (migration 0039) o "Elenco" não é mais uma lista à parte: todo mundo é criador
// (cortex_criadores, ficha em criadores.js). Para uma live, o criador DELA é o perfil (casado pelo
// canal) e os demais criadores cadastrados são quem pode aparecer junto. Usos:
//   - separarVozes (vozes.js): as fichas + as amostras de voz (a do criador da live primeiro);
//   - roteiro (cabecalho): quem é cada um, nos títulos e descrições;
//   - correções (correcoes.js): os erros viram "errado -> nome" e os nomes vão para o Whisper.
// Rotas (também respondem em /elenco/..., o endereço antigo):
//   POST   /criadores/:id/amostra?s=&corte=   corpo = WAV cru (até 1 MB); guarda as 2 mais novas
//   GET    /criadores/:id/amostra/:k          ouvir a amostra k (0 = mais nova)
//   DELETE /criadores/:id/amostra/:k
//   POST/GET/DELETE /criadores/:id/foto       foto do rosto (JPEG 256x256, só para o dono; não vai à IA)
//   POST   /criadores/:id/voz                 { corte_id, voz } -> esta voz do curto é este criador
//   GET    /criadores/sem-nome                vozes sem nome nos curtos (com áudio guardado)
//   POST   /criadores/sem-nome                { corte_id, voz } -> "não sei quem é": a voz sai da lista
// Autoria: Claude (Opus 5.5), Lab Hub, 11/12/2026.
import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { arquivos, chaveDe, temDeposito } from '../../lib/arquivos.js';

export const AMOSTRAS_MAX = 2;          // por criador
const AMOSTRA_BYTES = 1024 * 1024;      // WAV 16 kHz mono de até ~30 s
const FOTO_BYTES = 400 * 1024;          // JPEG 256x256 feito no navegador
const PESSOAS_NO_AUDIO = 6;             // quantas amostras vão junto com cada curto

const lista = (x) => { try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const chaveNome = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

export function abrirCriador(p) {
  return p ? { ...p, apelidos: lista(p.apelidos), erros: lista(p.erros), amostras: lista(p.amostras) } : null;
}

// Os OUTROS criadores (menos o da live), quem pode aparecer junto. Os citados nos participantes da
// live vêm primeiro; depois os que têm amostra de voz.
export async function elencoDoVideo(env, usuarioId, perfil, participantes) {
  const pid = perfil ? perfil.id : 0;
  const todos = (await db(env).all('SELECT * FROM cortex_criadores WHERE usuario_id = ? AND id <> ? ORDER BY nome', usuarioId, pid)).map(abrirCriador);
  const part = chaveNome(participantes);
  const citado = (p) => !!part && [p.nome, ...p.apelidos].some((n) => { const k = chaveNome(n); return k.length >= 3 && part.includes(k); });
  return todos.map((p) => ({ ...p, citada: citado(p) }))
    .sort((a, b) => (b.citada - a.citada) || ((b.amostras.length > 0) - (a.amostras.length > 0)) || a.nome.localeCompare(b.nome));
}

// Criadores marcados como FOCO do canal do dono (o público do canal vem por eles).
export async function focosDoCanal(env, usuarioId) {
  return (await db(env).all('SELECT nome FROM cortex_criadores WHERE usuario_id = ? AND foco = 1 ORDER BY nome', usuarioId)).map((r) => r.nome);
}

// Texto para a IA (títulos, descrições).
export function textoElenco(pessoas) {
  if (!pessoas || !pessoas.length) return '';
  return `\nOUTROS CRIADORES que podem aparecer nesta live (cadastrados pelo dono; só cite quem a fala ou o contexto mostrar; escreva os nomes exatamente assim e use o "quem é" quando ajudar a entender):\n` +
    pessoas.slice(0, 20).map((p) => `- ${p.nome}${p.apelidos.length ? ` (chamado de: ${p.apelidos.join(', ')})` : ''}` +
      `${p.quem_e ? ` - ${p.quem_e}` : ''}${p.personagem ? `; no RP: ${p.personagem}` : ''}${p.citada ? ' [nesta live, informado pelo dono]' : ''}`).join('\n');
}

// Erros da transcrição -> nome certo (entram nas correções).
export function errosDoElenco(pessoas) {
  const out = [];
  for (const p of pessoas || []) if (p) for (const e of p.erros) if (e.toLowerCase() !== p.nome.toLowerCase()) out.push({ errado: e, certo: p.nome });
  return out;
}

// Amostras de voz para o Gemini: a mais nova de cada criador da lista, na ordem (o criador da live
// vem primeiro quando o chamador o põe primeiro). Sem R2 ou objeto sumido: segue sem aquela.
export async function amostrasDoElenco(env, pessoas) {
  if (!temDeposito(env)) return [];
  const dep = arquivos(env), out = [];
  for (const p of (pessoas || []).filter((x) => x && x.amostras.length).slice(0, PESSOAS_NO_AUDIO)) {
    const obj = await dep.ler(p.amostras[0].chave);
    if (!obj) continue;
    out.push({ nome: p.nome, s: p.amostras[0].s, tipo: 'audio/wav', bytes: new Uint8Array(await obj.arrayBuffer()) });
  }
  return out;
}

export async function rotasElenco({ request, env, data, u, id, partes, metodo, json, agora }) {
  if (id === 'sem-nome') return await semNome({ request, env, data, u, metodo, json });
  const atual = id && await db(env).first('SELECT * FROM cortex_criadores WHERE id = ? AND usuario_id = ?', Number(id), u.id);
  if (!atual) return json({ erro: 'criador não encontrado' }, 404);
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
      const chave = chaveDe(u.id, `criador${atual.id}-${Date.now()}`, 'voz.wav');
      await arquivos(env).guardar(chave, bytes, { tipo: 'audio/wav' });
      const nova = [{ chave, s, corte_id: corteId, em: agora }, ...amostras];
      for (const velha of nova.slice(AMOSTRAS_MAX)) await arquivos(env).apagar(velha.chave);   // a linha manda: o que sai da lista sai do R2
      await db(env).run('UPDATE cortex_criadores SET amostras = ?, atualizado_em = ? WHERE id = ?', JSON.stringify(nova.slice(0, AMOSTRAS_MAX)), agora, atual.id);
      await auditar(env, { quem: u.email, acao: 'amostra-de-voz', entidade: 'cortex_criadores', entidade_id: atual.id, depois: { s, corte_id: corteId, bytes: bytes.length }, ip: data.ip });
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
      await db(env).run('UPDATE cortex_criadores SET amostras = ?, atualizado_em = ? WHERE id = ?', JSON.stringify(amostras.filter((_, i) => i !== k)), agora, atual.id);
      await auditar(env, { quem: u.email, acao: 'excluir-amostra-de-voz', entidade: 'cortex_criadores', entidade_id: atual.id, antes: { s: a.s, em: a.em }, ip: data.ip });
      return json({ ok: true });
    }
    return json({ erro: 'método não permitido' }, 405);
  }

  if (partes[2] === 'foto') {
    if (!temDeposito(env)) return json({ erro: 'O depósito de arquivos (R2) não está ligado.' }, 503);
    if (metodo === 'GET') {
      const obj = atual.foto_chave && await arquivos(env).ler(atual.foto_chave);
      if (!obj) return json({ erro: 'sem foto' }, 404);
      return new Response(obj.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
    }
    if (metodo === 'POST') {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length < 500 || bytes.length > FOTO_BYTES) return json({ erro: 'Foto vazia ou grande demais.' }, 413);
      if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return json({ erro: 'A foto precisa ser JPEG.' }, 400);
      const chave = chaveDe(u.id, `criador${atual.id}`, 'rosto.jpg');
      await arquivos(env).guardar(chave, bytes, { tipo: 'image/jpeg' });
      if (atual.foto_chave && atual.foto_chave !== chave) await arquivos(env).apagar(atual.foto_chave);   // a que veio do Elenco antigo
      await db(env).run('UPDATE cortex_criadores SET foto_chave = ?, foto_em = ?, atualizado_em = ? WHERE id = ?', chave, agora, agora, atual.id);
      await auditar(env, { quem: u.email, acao: atual.foto_chave ? 'trocar-foto' : 'enviar-foto', entidade: 'cortex_criadores', entidade_id: atual.id, depois: { bytes: bytes.length }, ip: data.ip });
      return json({ ok: true, foto_em: agora });
    }
    if (metodo === 'DELETE') {
      await arquivos(env).apagar(atual.foto_chave);
      await db(env).run('UPDATE cortex_criadores SET foto_chave = NULL, foto_em = NULL, atualizado_em = ? WHERE id = ?', agora, atual.id);
      await auditar(env, { quem: u.email, acao: 'excluir-foto', entidade: 'cortex_criadores', entidade_id: atual.id, ip: data.ip });
      return json({ ok: true });
    }
    return json({ erro: 'método não permitido' }, 405);
  }

  // Esta voz do curto é este criador (lista de vozes sem nome).
  if (partes[2] === 'voz' && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const r = await mudarVoz(env, u.id, Number(corpo.corte_id), String(corpo.voz || ''), (v) => ({ ...v, nome: atual.nome, certeza: 'dono', fora: undefined }));
    if (r.erro) return json({ erro: r.erro }, r.status);
    await auditar(env, { quem: u.email, acao: 'nomear-voz', entidade: 'cortex_cortes', entidade_id: Number(corpo.corte_id), depois: { voz: corpo.voz, criador: atual.nome }, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'rota nao encontrada' }, 404);
}

// Muda uma voz do "Quem fala" de um curto do dono. `troca` recebe a voz e devolve a nova.
async function mudarVoz(env, usuarioId, corteId, voz, troca) {
  const c = corteId && await db(env).first("SELECT id, falantes FROM cortex_cortes WHERE id = ? AND usuario_id = ? AND tipo = 'curto'", corteId, usuarioId);
  if (!c) return { erro: 'corte não encontrado', status: 404 };
  let f = null; try { f = JSON.parse(c.falantes || 'null'); } catch { f = null; }
  if (!f || !Array.isArray(f.vozes) || !f.vozes.some((v) => v.id === voz)) return { erro: 'Esta voz não existe mais no corte (separado de novo?).', status: 409 };
  f.vozes = f.vozes.map((v) => (v.id === voz ? troca(v) : v));
  await db(env).run('UPDATE cortex_cortes SET falantes = ? WHERE id = ?', JSON.stringify(f), c.id);
  return { ok: true };
}

// Vozes sem nome nos curtos ainda em uso (com o áudio guardado, para ouvir): o que falta o dono
// dizer quem é. "Não sei quem é" marca a voz (fora) e ela sai da lista, sem nome.
async function semNome({ request, env, data, u, metodo, json }) {
  if (metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const r = await mudarVoz(env, u.id, Number(corpo.corte_id), String(corpo.voz || ''), (v) => ({ ...v, fora: true }));
    if (r.erro) return json({ erro: r.erro }, r.status);
    await auditar(env, { quem: u.email, acao: 'voz-desconhecida', entidade: 'cortex_cortes', entidade_id: Number(corpo.corte_id), depois: { voz: corpo.voz }, ip: data.ip });
    return json({ ok: true });
  }
  if (metodo !== 'GET') return json({ erro: 'método não permitido' }, 405);
  const cortes = await db(env).all(
    `SELECT c.id, c.video_id, c.titulo, c.inicio_s, c.fim_s, c.falantes, c.estado, v.titulo AS video_titulo, v.canal
       FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
      WHERE c.usuario_id = ? AND c.tipo = 'curto' AND c.estado <> 'descartado' AND c.voz_chave IS NOT NULL AND v.arquivado = 0
        AND c.falantes LIKE '%"nome":""%'
      ORDER BY c.id DESC LIMIT 60`, u.id);
  const vozes = [];
  for (const c of cortes) {
    let f = null; try { f = JSON.parse(c.falantes || 'null'); } catch { f = null; }
    if (!f || !Array.isArray(f.vozes)) continue;
    for (const v of f.vozes) {
      if (v.nome || v.criador || v.fora || v.id === 'jogo') continue;
      const ls = (f.linhas || []).filter((l) => l.voz === v.id);
      if (!ls.length) continue;
      vozes.push({ corte: { id: c.id, video_id: c.video_id, titulo: c.titulo, inicio_s: c.inicio_s, fim_s: c.fim_s, falantes: c.falantes, estado: c.estado, video_titulo: c.video_titulo, canal: c.canal },
        voz: v.id, como: v.como || '', falas: ls.length, exemplo: ls.slice(0, 3).map((l) => l.t) });
    }
  }
  return json({ vozes });
}
