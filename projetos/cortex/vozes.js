// projetos/cortex/vozes.js - quem fala em cada curto (10/12/2026, pedido do dono).
// Nas lives com os amigos, muitos títulos diziam "<criador> disse..." quando quem falou foi
// outra pessoa: a transcrição não diz quem fala. O PC (agente 3.7.0) manda o áudio do curto (mp3
// mono leve) na tarefa de fotos; o Gemini ouve e separa as vozes (o criador e as outras, com nome só
// quando dá para saber). As falas marcadas ficam no corte (cortex_cortes.falantes) e os textos são
// refeitos sabendo quem disse o quê - só se o dono ainda não mexeu no título.
// Autoria: Claude (Opus 5.5), Lab Hub, 10/12/2026.
import { db } from '../../lib/db.js';
import { perguntar, perfilDoVideo, refazerTextos } from './roteiro.js';
import { elencoDoVideo, amostrasDoElenco, abrirCriador } from './elenco.js';

const SISTEMA = `Você ouve o áudio de um corte de live de um streamer brasileiro e diz QUEM fala cada
trecho. Responda só com o JSON pedido.`;

const ESQUEMA = {
  type: 'OBJECT',
  properties: {
    vozes: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      id: { type: 'STRING', description: 'v1, v2, v3...' },
      nome: { type: 'STRING', description: 'nome da pessoa só se houver evidência; senão vazio' },
      certeza: { type: 'STRING', description: 'alta, media ou baixa (vazio quando não há nome)' },
      criador: { type: 'BOOLEAN', description: 'true só para a voz do criador da live' },
      como: { type: 'STRING', description: 'como você reconheceu (voz principal, chamado pelo nome, igual à amostra de voz de X, voz feminina e só uma mulher na lista...)' },
    }, required: ['id', 'nome', 'certeza', 'criador', 'como'] } },
    linhas: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
      s: { type: 'NUMBER', description: 'segundos desde o começo DESTE áudio' },
      voz: { type: 'STRING' },
      texto: { type: 'STRING' },
    }, required: ['s', 'voz', 'texto'] } },
  },
  required: ['vozes', 'linhas'],
};

const chaveN = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const lista = (x) => { try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

export async function separarVozes(env, corte, audio, tipo) {
  const video = await db(env).first('SELECT id, usuario_id, titulo, canal, plataforma, contexto, quadro, participantes FROM cortex_videos WHERE id = ?', corte.video_id);
  const perfil = await perfilDoVideo(env, corte.usuario_id, video && video.canal);
  const criador = perfil ? perfil.nome : (video && video.canal) || 'o streamer';
  const dono = abrirCriador(perfil);
  const apelidos = dono ? [...new Set([...dono.apelidos, ...lista(dono.nomes_busca)])].slice(0, 8).join(', ') : '';
  // 11/12: os outros criadores cadastrados (quem pode aparecer junto) e as amostras de voz: a do
  // criador desta live primeiro
  const elenco = await elencoDoVideo(env, corte.usuario_id, perfil, video && video.participantes);
  let amostras = [];
  try { amostras = await amostrasDoElenco(env, [dono, ...elenco]); } catch { amostras = []; }
  const fichas = elenco.slice(0, 20).map((p) => `- ${p.nome}${p.apelidos.length ? ` (chamado(a) de: ${p.apelidos.join(', ')})` : ''}${p.quem_e ? ` - ${p.quem_e}` : ''}` +
    `${p.personagem ? `; personagem no RP: ${p.personagem}` : ''}${p.citada ? ' [o dono disse que está nesta live]' : ''}${amostras.some((a) => a.nome === p.nome) ? ' [tem amostra de voz]' : ''}`).join('\n');
  const linhas = await db(env).all('SELECT inicio_s, texto FROM cortex_transcricao WHERE video_id = ? AND fim_s > ? AND inicio_s < ? ORDER BY inicio_s',
    corte.video_id, corte.inicio_s, corte.fim_s);
  const pedido = `Criador da live: ${criador}${apelidos ? ` (também chamado de: ${apelidos})` : ''}.
${video && video.participantes ? `Participantes informados pelo dono: ${video.participantes}.\n` : ''}${fichas ? `OUTROS CRIADORES que podem aparecer (cadastrados pelo dono):\n${fichas}\n` : ''}${amostras.length ? `Antes do áudio do curto vão ${amostras.length} AMOSTRA(S) DE VOZ, cada uma rotulada com o nome da pessoa (a do criador desta live, se houver, vem marcada): compare o timbre das vozes do curto com elas.\n` : ''}${video && video.contexto ? `Contexto da live: ${video.contexto}\n` : ''}${perfil && perfil.publico ? `Sobre o criador e quem aparece com ele: ${perfil.publico}\n` : ''}
Separe as vozes deste áudio (${Math.round(corte.fim_s - corte.inicio_s)} s):
- O CRIADOR costuma ser a voz mais alta e mais próxima do microfone, a que fala mais, e os outros o
  chamam pelo nome ou apelido. Marque criador=true SÓ para essa voz (no máximo uma).
- As outras: amigos na call (costumam soar mais baixos ou comprimidos), pessoas no mesmo lugar,
  convidados. Personagem/NPC do jogo (fala de jogo, muitas vezes em inglês) é a voz "jogo".
- NOME de uma voz só com evidência: alguém a chama pelo nome ou apelido no áudio, ela fala de si,
  a voz é a MESMA de uma AMOSTRA DE VOZ (timbre, sotaque, jeito de falar - não basta ser do mesmo
  sexo), ou ela é a única que combina com um participante informado (ex.: única voz feminina e só uma
  mulher na lista). Use o nome exatamente como na lista de criadores. "certeza": alta (chamada pelo
  nome ou amostra claramente igual), media (amostra parecida, ou única que combina), baixa (palpite:
  nesse caso deixe o nome VAZIO). Sem evidência, nome vazio. Nunca chute.
- Uma amostra parecida não basta se o áudio diz o contrário (ex.: a voz chama outra pessoa pelo
  nome daquela amostra).
- "linhas": cada fala, na ordem, com o segundo em que começa DENTRO deste áudio, a voz e o texto.
${linhas.length ? `\nTranscrição de apoio (pode ter erros e não diz quem fala; use para a grafia):\n${linhas.map((l) => `[+${Math.max(0, Math.round(l.inicio_s - corte.inicio_s))}s] ${l.texto}`).join('\n').slice(0, 8000)}` : ''}`;
  const partes = [];
  amostras.forEach((a, k) => partes.push({ texto: `AMOSTRA DE VOZ ${k + 1}: ${a.nome}${dono && a.nome === dono.nome ? ' (o CRIADOR desta live)' : ''} (só a voz de ${a.nome}, ${a.s} s; NÃO faz parte do curto)` }, { tipo: a.tipo, base64: b64(a.bytes) }));
  partes.push({ texto: amostras.length ? 'ÁUDIO DO CURTO (é este que você separa):' : 'Áudio do curto:' }, { tipo, base64: b64(audio) });
  const { dados } = await perguntar(env, pedido, ESQUEMA, { sistema: SISTEMA, partes, finalidade: 'vozes' });
  const vozes = (Array.isArray(dados.vozes) ? dados.vozes : []).slice(0, 8).map((v) => ({
    id: String(v.id || '').slice(0, 10) || 'v?', nome: String(v.nome || '').replace(/\s+/g, ' ').trim().slice(0, 40),
    criador: !!v.criador, como: String(v.como || '').slice(0, 160), certeza: ['alta', 'media', 'baixa'].includes(v.certeza) ? v.certeza : '' }));
  // palpite (certeza baixa) não vira nome: o título não pode atribuir fala por chute
  for (const v of vozes) if (v.nome && v.certeza === 'baixa' && !v.criador) v.nome = '';
  // o nome sai como está no Elenco (a IA às vezes devolve o apelido ou sem acento)
  for (const v of vozes) {
    const k = chaveN(v.nome);
    const p = k && [dono, ...elenco].filter(Boolean).find((x) => [x.nome, ...x.apelidos].some((n) => chaveN(n) === k));
    if (p) v.nome = p.nome;
  }
  // no máximo um criador; o criador leva o nome do perfil quando a IA não deu nome
  let achou = false;
  for (const v of vozes) { if (v.criador && !achou) { achou = true; if (!v.nome) v.nome = criador; } else v.criador = false; }
  const fal = (Array.isArray(dados.linhas) ? dados.linhas : []).slice(0, 200).map((l) => ({
    s: Math.round((corte.inicio_s + Math.max(0, Number(l.s) || 0)) * 10) / 10, voz: String(l.voz || '').slice(0, 10), t: String(l.texto || '').replace(/\s+/g, ' ').trim().slice(0, 300) }))
    .filter((l) => l.t);
  if (!fal.length) throw new Error('o Gemini não separou nenhuma fala');
  const json = JSON.stringify({ vozes, linhas: fal });
  const agora = new Date().toISOString();
  await db(env).run('UPDATE cortex_cortes SET falantes = ?, falantes_em = ? WHERE id = ?', json, agora, corte.id);
  // Textos refeitos com as falas marcadas, só se o título ainda é uma opção da IA (o dono não mexeu)
  let refeito = false;
  if (lista(corte.titulos).includes(corte.titulo)) {
    try {
      const tx = await refazerTextos(env, { ...corte, falantes: json }, video);
      await db(env).run(`UPDATE cortex_cortes SET titulo = COALESCE(?, titulo), titulos = ?, titulo_porque = ?, descricao = COALESCE(?, descricao),
                          hashtags = ?, tags = ?, thumb = ?, duvida = ?, motivo = COALESCE(?, motivo), atualizado_em = ? WHERE id = ? AND titulo = ?`,
        tx.titulo, tx.titulos ? JSON.stringify(tx.titulos) : null, tx.titulo_porque, tx.descricao,
        tx.hashtags && tx.hashtags.length ? JSON.stringify(tx.hashtags) : null, JSON.stringify(tx.tags || []), tx.thumb, tx.duvida, tx.motivo, agora, corte.id, corte.titulo);
      refeito = true;
    } catch { /* limite do Gemini ou outra falha: as falas ficam; o dono refaz os textos na gaveta */ }
  }
  return { vozes: vozes.map((v) => (v.criador ? '★' : '') + (v.nome || v.id)), linhas: fal.length, refeito };
}

// 11/12 (pedido do dono, exemplo: "SEM SINAL / Voltamos já!" sobre vídeos gravados): quais fotos de um
// longo mostram a tela de aviso de queda da transmissão. O chat digitando "F" não basta (também se
// digita F por outros motivos): a decisão é pela TELA. Vale para qualquer criador. Em lotes de 80.
const ESQ_AVISO = { type: 'OBJECT', properties: { quadros: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'números das imagens com a tela de aviso' } }, required: ['quadros'] };
const PEDIDO_AVISO = `As imagens são quadros de um vídeo de live, na ordem, numeradas a partir de 1.
Diga quais mostram a TELA DE AVISO DE QUEDA DA TRANSMISSÃO: texto grande na tela como "SEM SINAL",
"Voltamos já", "Já voltamos", "Volto já", "BRB", "Be right back", "live caiu", "conexão perdida",
"aguarde", "intervalo", quase sempre por cima de um vídeo gravado, de uma imagem parada ou de uma tela
escura. NÃO conte: cenas normais da live (mesmo escuras, borradas ou em movimento), chat e alertas na
tela, placas, letreiros e textos do ambiente, menus e telas de jogo. Na dúvida, não conte.`;
export async function telasDeAviso(env, fotos) {
  const marcados = [];
  for (let i = 0; i < fotos.length; i += 80) {
    const lote = fotos.slice(i, i + 80);
    const { dados } = await perguntar(env, PEDIDO_AVISO + `\n\nSão ${lote.length} imagens.`, ESQ_AVISO,
      { sistema: 'Você confere quadros de vídeo. Responda só com o JSON pedido.', imagens: lote.map((f) => ({ tipo: 'image/jpeg', base64: b64(f) })) });
    for (const q of Array.isArray(dados.quadros) ? dados.quadros : []) {
      const k = Math.round(Number(q)) - 1;
      if (k >= 0 && k < lote.length) marcados.push(i + k);
    }
  }
  return [...new Set(marcados)].sort((a, b) => a - b);
}
