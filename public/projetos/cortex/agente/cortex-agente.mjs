#!/usr/bin/env node
// cortex-agente.mjs - o "braço" do Cortex no PC do dono (Windows; funciona em Linux/Mac).
//
// O painel (na nuvem) decide; este programa só executa o que é pesado e precisa de IP de casa:
//   - "texto": busca título/duração, a legenda nativa do vídeo e, se não houver, o áudio
//     comprimido em partes de 30 min, que o painel manda para o Whisper (Groq). 1.7.0: se o
//     vídeo tem trecho marcado ("analisar de/até"), busca só esse pedaço. 1.8.0: link de live
//     da Kick (acha o vídeo da live, legenda da Kick, download pelo m3u8, "Puxar o resto").
//   - "baixar_corte": baixa SÓ os minutos do corte (yt-dlp --download-sections) para a pasta
//     de edição, com um .txt ao lado (título, gancho, descrição, tags) para publicar.
//     2.0.0: curto com layout escolhido no painel ganha também o VERTICAL 1080x1920 pronto
//     (FFmpeg: recorte da webcam e da gameplay + escala + empilhamento) na pasta "Shorts".
//     2.2.0: LEGENDA - o áudio do corte vai para o Whisper (Groq, grátis) palavra a palavra; o
//     vertical sai legendado no estilo dos Shorts (até 3 palavras, a falada em amarelo) e o
//     vertical sem legenda fica em "Shorts\sem legenda".
//     2.3.0: curto com layout vai SÓ para "Shorts" (o horizontal é baixado numa pasta de
//     trabalho e apagado); legenda só nele, em português, com o tempo acertado pelo início
//     real do áudio. Sem layout ("Nenhum") e longos: só o horizontal + .txt, sem legenda.
//   - "legenda" (2.4.0): só o ÁUDIO do trecho de um curto (não baixa o vídeo) -> Whisper, para o
//     dono revisar o texto no painel antes de aprovar. No download, o texto revisado é usado.
//     2.5.0: buraco na legenda (o Whisper às vezes pula um pedaço com áudio ruim/música) é
//     transcrito de novo sozinho; a ficha .txt leva as 3 opções de título e a thumbnail.
//     2.6.0: a LOGO do canal (enviada no painel) entra no vertical, no lugar marcado no layout;
//     a ficha .txt ganha a linha HASHTAGS (as tags com #).
//     2.6.1: a ficha abre com o bloco PARA PUBLICAR: título, descrição pronta (hashtags juntas,
//     sem repetir, no máximo 8) e as tags do YouTube Studio, cada um pronto para copiar e colar.
//     2.7.0: legenda de GAMEPLAY - o áudio vai filtrado (só a faixa da voz) e o buraco refeito
//     passa pela régua rígida do painel (em gameplay, buraco é quase sempre barulho do jogo).
//     2.7.1: na legenda gravada, cada palavra só aparece quando é dita (as próximas ficam
//     invisíveis no lugar delas) e o bloco sai 0,35 s depois da última palavra.
//   - "enviar_youtube" (3.0.0, 24/11): envia o vertical pronto de um curto (Short) ao canal do dono
//     pela YouTube Data API v3. O acesso ao canal fica SÓ neste PC (youtube-token.dat, protegido
//     pelo Windows); o painel manda só os textos e a privacidade. Ver a seção YouTube abaixo.
//   - "quadros" (2.1.0): UMA foto pequena do meio de cada curto da Triagem, tirada direto do
//     endereço do vídeo (não baixa o vídeo). O painel guarda e a IA diz a cena (full cam, jogo
//     com webcam, só o jogo), para o corte já chegar com o layout vertical certo.
//
// Uso (o painel mostra os comandos prontos na tela "PCs"):
//   node cortex-agente.mjs conectar <endereço do painel> <chave>   grava config.json
//   node cortex-agente.mjs                                         roda (deixe a janela aberta)
//   node cortex-agente.mjs criar-atalho                            cria "Cortex - ligar e desligar" na área de trabalho
//   node cortex-agente.mjs alternar                                liga se estiver desligado, desliga se estiver ligado
//   node cortex-agente.mjs iniciar-com-windows | parar-de-iniciar  (opcional) ligar sozinho ao entrar no Windows
//   node cortex-agente.mjs youtube                                 conecta este PC ao canal do YouTube (uma vez)
//   node cortex-agente.mjs youtube-sair                            desconecta (revoga o acesso no Google)
//
// Desligado, o agente não roda nem consome nada do PC; as tarefas esperam na fila do painel.
// Ao desligar no meio de um trabalho, ele interrompe, devolve a tarefa para a fila (sem
// contar como falha) e avisa o painel que saiu.
//
// Precisa de: Node.js 20+, yt-dlp e ffmpeg no PATH. Nenhuma biblioteca extra.
// Resiliência: falha de rede espera e tenta de novo (até 5 min entre tentativas); tarefa
// tem prazo no painel e volta para a fila se este PC sumir; 3 tentativas antes de desistir.
// Autoria: Claude (Opus 5.5), Lab Hub, 14/11/2026.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, statSync, readdirSync, appendFileSync, unlinkSync, renameSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const VERSAO = '3.14.0';
const AQUI = dirname(fileURLToPath(import.meta.url));
const ARQ_CONFIG = join(AQUI, 'config.json');
const ARQ_LOG = join(AQUI, 'agente.log');
const ARQ_TRAVA = join(AQUI, 'agente.trava');
const ARQ_PARAR = join(AQUI, 'agente.parar');      // existe = pedido para desligar
const PARTE_AUDIO_S = 30 * 60;
const WIN = process.platform === 'win32';

// ---------------------------------------------------------------- utilitários
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const dois = (n) => String(n).padStart(2, '0');
const tc = (s) => `${dois(Math.floor(s / 3600))}:${dois(Math.floor((s % 3600) / 60))}:${dois(Math.floor(s % 60))}`;

function log(...partes) {
  const linha = `[${new Date().toLocaleString('pt-BR')}] ${partes.join(' ')}`;
  console.log(linha);
  try { appendFileSync(ARQ_LOG, linha + '\n'); } catch { /* log em arquivo é extra */ }
}

// Nome de arquivo aceito pelo Windows: sem <>:"/\|?*, sem ponto/espaço no fim, curto.
function nomeSeguro(s, max = 80) {
  return String(s || 'sem titulo').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
    .slice(0, max).replace(/[. ]+$/, '') || 'sem titulo';
}

// 3.0.1 (24/11): a chave do agente fica no config.json PROTEGIDA pelo Windows (DPAPI do usuário,
// como o acesso ao YouTube): copiar o arquivo para outro PC ou usuário não serve para nada.
// Chave antiga em texto aberto é protegida sozinha na primeira leitura. Fora do Windows, fica como está.
let cfgCache = null, cfgMtime = 0;
function lerConfig() {
  if (!existsSync(ARQ_CONFIG)) return null;
  try {
    const m = statSync(ARQ_CONFIG).mtimeMs;
    if (cfgCache && m === cfgMtime) return { ...cfgCache };
    const c = JSON.parse(readFileSync(ARQ_CONFIG, 'utf8'));
    if (typeof c.chave === 'string' && c.chave.startsWith('dpapi:')) c.chave = abrirTexto(c.chave).trim();
    else if (WIN && typeof c.chave === 'string' && c.chave.startsWith('cx_')) {
      try { gravarConfig(c); log('Chave do agente protegida pelo Windows no config.json.'); } catch (e) { log('Não consegui proteger a chave (segue em texto):', e.message); }
    }
    cfgCache = c; cfgMtime = statSync(ARQ_CONFIG).mtimeMs;
    return { ...c };
  } catch (e) { if (typeof log === 'function') log('config.json:', e.message); return null; }
}
function gravarConfig(c) {
  const salvo = { ...c };
  if (WIN && typeof salvo.chave === 'string' && salvo.chave.startsWith('cx_')) {
    try { salvo.chave = protegerTexto(salvo.chave); } catch { /* sem PowerShell: fica em texto, como antes */ }
  }
  writeFileSync(ARQ_CONFIG, JSON.stringify(salvo, null, 2));
  cfgCache = null;
}

const filhos = new Set();   // yt-dlp/ffmpeg rodando agora (para interromper ao desligar)
let atual = null;           // { cfg, tarefa, pasta } em execução
let parando = false;

// 3.1.1 (27/11): vídeo do YouTube com restrição de idade (ou "confirme que não é um robô"): o
// yt-dlp só baixa com o login de uma conta. Ele lê o login do NAVEGADOR deste PC
// (--cookies-from-browser); nada sai do PC nem vai para o painel. O Firefox é o que funciona com o
// navegador aberto; o Chrome e o Edge novos no Windows costumam recusar (criptografia própria).
// Descoberto o navegador que serve, ele é lembrado até o agente reiniciar.
const PEDE_LOGIN = /Sign in to confirm|age-restricted|inappropriate for some users|--cookies-from-browser or --cookies|not a bot/i;
const NAVEGADORES = ['firefox', 'edge', 'chrome', 'brave', 'opera', 'vivaldi'];
let navegadorLogin = null;
async function rodarYt(args, opc) {
  const comLogin = (nav) => ['--cookies-from-browser', nav, ...args];
  if (navegadorLogin) return rodar('yt-dlp', comLogin(navegadorLogin), opc);
  try { return await rodar('yt-dlp', args, opc); } catch (e) {
    if (parando || !PEDE_LOGIN.test(e.message)) throw e;
    const tentados = [];
    for (const nav of NAVEGADORES) {
      try {
        const r = await rodar('yt-dlp', comLogin(nav), opc);
        navegadorLogin = nav;
        log(`O YouTube pediu login (restrição de idade); usei o login do ${nav} deste PC.`);
        return r;
      } catch (e2) {
        if (parando) throw e2;
        tentados.push(nav + (PEDE_LOGIN.test(e2.message) ? ' (sem login válido)' : ''));
      }
    }
    throw Object.assign(new Error('o YouTube pede login para este vídeo (restrição de idade). Neste PC, abra o Firefox, ' +
      'entre no YouTube com uma conta maior de 18 anos e clique "Tentar de novo" no painel (o login fica só no PC). Tentei: ' + tentados.join(', ')), { definitivo: true });
  }
}

// Roda um programa e devolve a saída. `aoLer` recebe cada linha (para mostrar progresso).
function rodar(prog, args, { aoLer, cwd } = {}) {
  return new Promise((ok, falha) => {
    let saida = '', erro = '';
    let p;
    try { p = spawn(prog, args, { cwd, windowsHide: true }); } catch (e) { falha(e); return; }
    filhos.add(p);
    p.on('close', () => filhos.delete(p));
    const ler = (buf, ehErro) => {
      const txt = buf.toString();
      if (ehErro) erro = (erro + txt).slice(-4000); else saida += txt;
      if (aoLer) txt.split(/\r?\n|\r/).filter(Boolean).forEach((l) => aoLer(l));
    };
    p.stdout.on('data', (b) => ler(b, false));
    p.stderr.on('data', (b) => ler(b, true));
    p.on('error', (e) => falha(e.code === 'ENOENT' ? new Error(`${prog} não encontrado. Instale e abra um terminal novo.`) : e));
    p.on('close', (cod) => (cod === 0 ? ok(saida) : falha(new Error(`${prog} saiu com erro ${cod}: ${ultimaLinha(erro) || ultimaLinha(saida)}`))));
  });
}
function ultimaLinha(t) { return String(t || '').trim().split(/\r?\n/).filter((l) => !/^WARNING/.test(l)).pop() || ''; }

// ---------------------------------------------------------------- conversa com o painel
class ErroPainel extends Error {
  constructor(msg, status, dados) { super(msg); this.status = status; this.dados = dados || {}; }
}

async function painel(cfg, caminho, { corpo, bruto, tipo, prazo } = {}) {
  const headers = { authorization: 'Bearer ' + cfg.chave, 'user-agent': 'cortex-agente/' + VERSAO };
  let body;
  if (bruto) { body = bruto; headers['content-type'] = tipo || 'application/octet-stream'; }
  else { body = JSON.stringify(corpo || {}); headers['content-type'] = 'application/json'; }
  const r = await fetch(cfg.painel.replace(/\/$/, '') + '/api/p/cortex/maquina' + caminho, {
    method: 'POST', headers, body, signal: AbortSignal.timeout(prazo || (bruto ? 5 * 60000 : 60000)),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroPainel(j.erro || `painel respondeu ${r.status}`, r.status, j);
  // 3.14.0: resposta em fluxo (fluxo=1) chega com 200 e o status de verdade em _status
  if (j && Number(j._status) >= 400) throw new ErroPainel(j.erro || `painel respondeu ${j._status}`, Number(j._status), j);
  return j;
}

// ---------------------------------------------------------------- tarefa "texto"
async function tarefaTexto(cfg, t, pasta) {
  const v = t.video;
  // 1.8.0 (18/11): vídeo de live da Kick. Enquanto a live roda, o yt-dlp não abre o link do vídeo
  // (a Kick responde NOT_FOUND), mas abre o endereço HLS (m3u8), que devolve até o minuto atual.
  let alvo = v.fonte_m3u8 || v.url, idioma = null, aoVivo = null, kick = null;
  if (v.ao_vivo_canal) {
    const lv = await liveKick(v);
    kick = lv;
    await painel(cfg, `/tarefas/${t.id}/live`, { corpo: { uuid: lv.uuid, fonte: lv.fonte, titulo: lv.titulo, ao_vivo: lv.aoVivo } });
    alvo = lv.fonte; idioma = lv.idioma; aoVivo = lv.aoVivo;
    log(`Live da Kick: ${lv.titulo || v.ao_vivo_canal} (${lv.aoVivo ? 'AO VIVO' : 'já terminou'}).`);
  }
  const m3u8 = /\.m3u8(\?|$)/.test(alvo);
  log(`Buscando informações de ${m3u8 ? 'kick.com/' + (v.ao_vivo_canal || '') + ' (HLS)' : v.url}`);
  const info = JSON.parse(await rodarYt(['-J', '--no-warnings', '--no-playlist', alvo]));
  const durTotal = Number(info.duration) || 0;

  // 1.7.0 (16/11): trecho escolhido no painel. Só o pedaço entre "de" e "até" é buscado e
  // transcrito; os tempos continuam contados desde o começo do vídeo original.
  // 1.8.0: "Puxar o resto" (continuar_de_s) começa de onde a captura anterior parou.
  const continuar = v.continuar_de_s != null;
  const de = Math.max(0, Number(continuar ? v.continuar_de_s : v.analisar_de_s) || 0);
  // 1.8.2: o "Puxar o resto" também respeita o "até" (puxar mais 2 h, depois mais 2 h...).
  let ate = Number(v.analisar_ate_s) || 0;
  if (continuar && durTotal && durTotal - de < 90) {
    throw Object.assign(new Error(`ainda não tem parte nova: a live andou só ${minutos(Math.max(0, durTotal - de - 30))} desde a última captura. Tente de novo daqui a pouco`), { definitivo: true });
  }
  if (durTotal && de >= durTotal) {
    throw Object.assign(new Error(`o início escolhido (${tc(de)}) passa da duração do vídeo (${tc(durTotal)}); ajuste o trecho no painel`), { definitivo: true });
  }
  if (durTotal && ate > durTotal) ate = 0;      // "até" depois do fim = até o fim
  // Até onde esta captura vai. Na live, a "foto" de agora: o que vier depois fica para o "Puxar o resto".
  const ateEf = ate || durTotal || 0;
  await painel(cfg, `/tarefas/${t.id}/meta`, { corpo: {
    ...(m3u8 ? {} : { titulo: info.title, canal: info.channel || info.uploader || info.uploader_id }),
    duracao_s: durTotal, capturado_ate_s: ateEf || undefined, ...(aoVivo === null ? {} : { ao_vivo: aoVivo }),
  } });
  const comTrecho = de > 0 || ate > 0 || m3u8;
  if (de > 0 || ate > 0) log(`Só o trecho ${tc(de)} → ${ateEf ? tc(ateEf) : 'fim'}.`);

  // 3.1.0 (27/11): vídeo gravado da Kick - a lista do canal dá a legenda, o chat e o HLS leve.
  let kGravado = null;
  if (!m3u8 && v.plataforma === 'kick') {
    try { kGravado = await kickGravado(v); } catch (e) { if (parando) throw e; log(`Kick: lista do canal falhou (${e.message}).`); }
    const uuid = (String(v.url).match(/videos\/([0-9a-f-]{36})/i) || [])[1];
    kick = kGravado || (uuid ? { uuid: uuid.toLowerCase() } : null);
  }
  // 3.1.0: sinais (volume + chat) em paralelo com o texto; chegam ao painel antes da última parte.
  let sinaisP = null;
  const iniciarSinais = (arquivo, fim) => {
    if (!sinaisP) sinaisP = medirSinais(cfg, t, { de, ate: fim || ateEf, alvo, m3u8, comTrecho, kick, arquivo, pasta }).then(() => null, (e) => e);
    return sinaisP;
  };
  const esperarSinais = async () => { if (sinaisP) { const e = await sinaisP; if (e) throw e; } };

  // Texto pronto (legenda): em lotes de 400 frases para cada pedido ficar leve para o painel.
  const enviarLegenda = async (segs) => {
    await esperarSinais();
    const lotes = [];
    for (let i = 0; i < segs.length; i += 400) lotes.push(segs.slice(i, i + 400));
    for (let i = 0; i < lotes.length; i++) {
      await painel(cfg, `/tarefas/${t.id}/texto?parte=${i}&total=${lotes.length}&fonte=legenda`, { corpo: { segmentos: lotes[i] } });
    }
    log(`Texto enviado (${segs.length} frases). O vídeo segue para o roteiro.`);
  };

  if (m3u8) {
    // Legenda da própria Kick, na língua do canal (as outras são tradução automática).
    // Baixada em paralelo: pelo yt-dlp, uma live de 9 h levava muitos minutos (um arquivo por vez).
    // 2.9.0: língua desconhecida (ex.: "Puxar o resto" de live que já saiu da lista) tenta português.
    const lg = idioma || 'pt';
    try {
      log(`Buscando a legenda da Kick (${lg}${idioma ? '' : ', língua do canal desconhecida'})…`);
      iniciarSinais();
      const segs = await legendaHls(cfg, t, alvo, lg, de, ateEf);
      if (segs.length >= minimoFrases(de, ateEf)) { await enviarLegenda(segs); return; }
      log('Esta live da Kick não tem legenda (ou veio curta demais); vou pelo áudio.');
    } catch (e) { log(`Legenda da Kick falhou (${e.message}); vou pelo áudio.`); }
  } else {
    if (v.plataforma === 'kick') {
      try {
        const k = kGravado;
        if (!k) log('Vídeo não achado na lista do canal na Kick; sem legenda da Kick.');
        else {
          const lg = k.idioma || 'pt';
          log(`Vídeo gravado da Kick: buscando a legenda da Kick (${lg})…`);
          iniciarSinais();
          const segs = await legendaHls(cfg, t, k.fonte, lg, de, ateEf);
          if (segs.length >= minimoFrases(de, ateEf)) { await enviarLegenda(segs); return; }
          log('Este vídeo da Kick não tem legenda (ou veio curta demais).');
        }
      } catch (e) { if (parando) throw e; log(`Legenda da Kick falhou (${e.message}).`); }
    }
    const lingua = escolherLegenda(info);
    if (lingua) {
      log(`Legenda nativa encontrada (${lingua.codigo}${lingua.auto ? ', automática' : ''}). Baixando o texto…`);
      iniciarSinais();
      try {
        const segs = (await baixarLegenda(v.url, lingua, pasta)).filter((s) => s.f > de && (!ate || s.i < ate));
        if (segs.length > 20) { await enviarLegenda(segs); return; }
        log('Legenda vazia ou curta demais; vou pelo áudio.');
      } catch (e) { if (parando) throw e; log(`Legenda falhou (${e.message}); vou pelo áudio.`); }
    } else log('Sem legenda nativa; vou pelo áudio comprimido.');
  }

  // Áudio: baixa a menor faixa de áudio e corta em partes de 30 min, mono 16 kHz 24 kbps.
  // Com trecho (ou live), o yt-dlp baixa só aquele pedaço (--download-sections): o arquivo
  // começa em 0, e cada parte vai ao painel com o tempo somado ao início do trecho.
  const bruto = join(pasta, 'audio');
  const durTrecho = comTrecho && ateEf ? ateEf - de : 0;
  await rodarYt(['-f', 'ba/w', '--no-playlist', '--no-warnings', '--newline',
    ...(comTrecho ? ['--download-sections', `*${tc(de)}-${ateEf ? tc(ateEf) : 'inf'}`] : []),
    '-o', bruto + '.%(ext)s', alvo],
  { aoLer: progresso(cfg, t, 'baixando áudio', durTrecho).aoLer });
  const arq = readdirSync(pasta).find((n) => n.startsWith('audio.') && !n.endsWith('.part'));
  if (!arq) throw new Error('o yt-dlp não gerou o arquivo de áudio');
  // Com trecho, mede o arquivo (o corte do yt-dlp cai no quadro-chave, alguns segundos de folga).
  let dur = comTrecho ? await duracaoDe(join(pasta, arq), durTrecho) : durTotal || await duracaoDe(join(pasta, arq));
  if (durTrecho) dur = Math.min(dur, durTrecho + 15);
  iniciarSinais(join(pasta, arq), ateEf || de + dur);   // 3.1.0: o volume sai do próprio áudio (sem baixar de novo)
  // (- 5 s: um resto de meio segundo no fim não vira uma parte quase vazia para a Groq)
  const total = Math.max(1, Math.ceil((dur - 5) / PARTE_AUDIO_S));
  // 3.12.3 (14/12): depois do 1º "limite da Groq", o resto vai em pedaços de 10 min. Uma parte de 30 min
  // só passava quando sobravam 30 min livres na cota da Groq (as legendas gastavam antes) e ficava
  // horas na mesma parte. Pedaço pequeno cabe na sobra, e com espera longa o painel usa o Gemini.
  // 3.13.0: pedaços de 10 min desde o começo - assim o painel pode dividir o texto entre a Groq e o
  // Gemini (pedido do dono) e um limite nunca prende 30 min de áudio de uma vez.
  let pedaco = 600;
  // 3.14.0 (16/12): retoma do ponto que o painel já tem (antes, qualquer falha recomeçava a live do
  // zero, apagava o texto feito e gastava a cota de novo).
  const retomar = Number(t.retomar_s) || 0;
  if (retomar > de + 1) log(`Retomando o texto de ${tc(retomar)} (o que vem antes já está no painel).`);
  for (let i = 0; i < total; i++) {
    const local = i * PARTE_AUDIO_S;
    const durParte = i === total - 1 ? Math.max(1, dur - local) : PARTE_AUDIO_S;
    if (i === total - 1) await esperarSinais();   // os picos chegam antes do texto terminar
    let pos = 0, sub = 0, esperado = 0, falhas = 0;
    while (pos < durParte - 1) {
      const len = Math.min(pedaco, durParte - pos);
      const ultimoPedaco = i === total - 1 && pos + len >= durParte - 1;
      if (!ultimoPedaco && de + local + pos + len <= retomar + 1) { pos += len; sub++; continue; }   // já transcrito
      const parte = join(pasta, `parte_${i}_${sub}.ogg`);
      await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(local + pos), '-t', String(len),
        '-i', join(pasta, arq), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '24k', parte]);
      const dados = readFileSync(parte);
      const mais = pos + len < durParte - 1;
      log(`Transcrevendo parte ${i + 1}/${total}${len < PARTE_AUDIO_S || sub ? `, pedaço ${sub + 1} (${tc(pos)}-${tc(pos + len)})` : ''} (${(dados.length / 1048576).toFixed(1)} MB)…`);
      try {
        await painel(cfg, `/tarefas/${t.id}/audio?parte=${i}&total=${total}&inicio=${de + local + pos}&sub=${sub}&mais=${mais ? 1 : 0}&dur=${Math.round(len)}${len <= 760 ? '&reserva=1' : ''}&fluxo=1`,
          { bruto: dados, tipo: 'audio/ogg', prazo: 10 * 60000, fluxo: true });
      } catch (e) {
        // 3.14.0: falha passageira (rede, painel 5xx, conexão cortada) repete o MESMO pedaço
        if (!parando && !(e instanceof ErroPainel && (e.dados.perdida || e.dados.definitivo)) && (!e.status || e.status >= 500) && falhas < 5) {
          falhas++;
          try { unlinkSync(parte); } catch { /* */ }
          log(`Pedaço ${sub + 1} da parte ${i + 1}/${total} falhou (${e.message}); tento o mesmo pedaço de novo em 1 min (${falhas}/5).`);
          await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `parte ${i + 1}/${total}: falha passageira, repetindo (${falhas}/5)` } }).catch(() => {});
          await dorme(60000);
          continue;
        }
        // Limite (horas de áudio por hora/dia): espera o que a Groq pede e manda de novo o MESMO
        // pedaço, sem recomeçar a live. Desiste só depois de 8 h na mesma parte.
        if (e.status !== 429 || esperado > 8 * 3600) throw e;
        try { unlinkSync(parte); } catch { /* */ }
        if (pedaco > 600) { pedaco = 600; log('Groq no limite: sigo em pedaços de 10 min.'); continue; }   // tenta já, menor
        const s = Math.min(Math.max(Number(e.dados.esperar_s) || 120, 30), 1800);
        esperado += s;
        const aviso = `${e.dados.motivo || 'limite da Groq'}: retoma em ${Math.ceil(s / 60)} min (parte ${i + 1}/${total})`;
        log(aviso[0].toUpperCase() + aviso.slice(1) + '.');
        await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: aviso } }).catch(() => {});
        await aproveitarEspera(cfg, s * 1000);
        continue;
      }
      try { unlinkSync(parte); } catch { /* */ }
      pos += len; sub++; esperado = 0; falhas = 0;
    }
  }
  log('Áudio transcrito. O vídeo segue para o roteiro.');
}

// 2.8.0 (22/11, dono: "travando bastante no groq"): com a fila por prioridade, o texto de um vídeo
// novo vem antes dos downloads; quando a Groq grátis pede para esperar (até 30 min por vez), o PC
// ficava dormindo e nada mais andava. Agora, nessa espera, ele adianta fotos, legendas e downloads
// (o roteiro não, que pode esperar o Gemini por horas). O texto continua "pego" por este PC (o
// sinal de vida de 1 min segue renovando o prazo) e volta de onde parou, na mesma parte.
async function aproveitarEspera(cfg, ms) {
  const fim = Date.now() + ms;
  while (!parando && fim - Date.now() > 90000) {
    let tarefa = null;
    try { ({ tarefa } = await painel(cfg, '/proxima', { corpo: { sem: ['texto', 'roteiro'], youtube: ytPronto() } })); } catch { tarefa = null; }
    if (parando) break;
    if (!tarefa) { await dorme(Math.min(20000, fim - Date.now())); continue; }   // fila vazia: olha de novo em 20 s
    const espera = atual;
    log(`Enquanto a Groq libera, adianto outra tarefa (${NOME_TAREFA[tarefa.tipo] || tarefa.tipo}).`);
    atual = null;
    try { await executar(cfg, tarefa, espera); } finally { atual = espera; }
    if (!parando) log('Volto a esperar a Groq para o texto.');
  }
  const resto = fim - Date.now();
  if (resto > 0 && !parando) await dorme(resto);
}
const NOME_TAREFA = { baixar_corte: 'download de corte', legenda: 'legenda para revisar', quadros: 'fotos dos cortes', enviar_youtube: 'envio ao YouTube' };

// 1.8.0 (18/11): a live do canal na Kick, pela API pública do site (a mesma que a página usa).
// Quem pergunta é o PC (IP de casa); servidor de nuvem a Kick pode bloquear.
const IDIOMAS = { english: 'en', portuguese: 'pt', spanish: 'es', french: 'fr', german: 'de', arabic: 'ar', turkish: 'tr',
  italian: 'it', russian: 'ru', japanese: 'ja', korean: 'ko', polish: 'pl', dutch: 'nl', chinese: 'zh' };
// Nome honesto do programa: fingir ser o Chrome faz a proteção da Kick responder 403 (testado
// em 18/11: "Mozilla/5.0 ... Chrome/131" = 403; "cortex-agente/1.8.0" = 200).
const NAVEGADOR = 'cortex-agente/' + VERSAO;
const KICK_API = process.env.CORTEX_KICK_API || 'https://kick.com/api/v2';   // trocável só para teste
async function liveKick(v) {
  const canal = v.ao_vivo_canal;
  let r;
  try {
    r = await fetch(`${KICK_API}/channels/${encodeURIComponent(canal)}/videos`, {
      headers: { 'user-agent': NAVEGADOR, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  } catch { throw new Error('sem resposta da Kick ao procurar a live'); }
  if (r.status === 404) throw Object.assign(new Error(`canal "${canal}" não existe na Kick`), { definitivo: true });
  if (!r.ok) throw new Error(`a Kick respondeu ${r.status} ao procurar a live`);
  const lista = await r.json().catch(() => []);
  const uuidAtual = (String(v.url).match(/videos\/([0-9a-f-]{36})/i) || [])[1];
  // Já achado antes ("Puxar o resto"): o mesmo vídeo. Senão, a live que está no ar agora.
  const item = (Array.isArray(lista) ? lista : []).find((x) => x && x.video && (uuidAtual ? x.video.uuid === uuidAtual : x.is_live));
  if (!item) {
    if (uuidAtual && v.fonte_m3u8) return { uuid: uuidAtual, fonte: v.fonte_m3u8, aoVivo: false, titulo: null, idioma: null };
    throw Object.assign(new Error(`o canal ${canal} não está ao vivo agora. Para uma live que já acabou, cole o link do vídeo gravado (kick.com/${canal}/videos/...)`), { definitivo: true });
  }
  return { uuid: item.video.uuid, fonte: item.source, aoVivo: !!item.is_live, titulo: item.session_title || null,
    idioma: IDIOMAS[String(item.language || '').toLowerCase()] || null,
    canalId: item.channel_id || null, inicioMs: horaKick(item.start_time) };   // 3.1.0: para o chat
}

// 2.9.0 (22/11, dono: "ta pegando uma live da kick e usando a Groq"): vídeo GRAVADO da Kick
// (kick.com/<canal>/videos/<uuid>) nunca tentava a legenda da Kick, só a da live pelo link do
// canal. A mesma lista do canal traz o endereço HLS (com a legenda, quando existe) e a língua.
// Devolve null se o vídeo não está na lista (o caminho normal segue).
async function kickGravado(v) {
  const m = String(v.url).match(/kick\.com\/([^/?#]+)\/videos\/([0-9a-f-]{36})/i);
  if (!m) return null;
  const r = await fetch(`${KICK_API}/channels/${encodeURIComponent(m[1])}/videos`, {
    headers: { 'user-agent': NAVEGADOR, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`a Kick respondeu ${r.status}`);
  const lista = await r.json().catch(() => []);
  const item = (Array.isArray(lista) ? lista : []).find((x) => x && x.video && String(x.video.uuid).toLowerCase() === m[2].toLowerCase());
  if (!item || !item.source) return null;
  return { fonte: item.source, idioma: IDIOMAS[String(item.language || '').toLowerCase()] || null,
    uuid: m[2].toLowerCase(), canalId: item.channel_id || null, inicioMs: horaKick(item.start_time) };
}
// Mínimo de frases para aceitar a legenda (proporcional: no "Puxar o resto" curto, 20 é demais).
const minimoFrases = (de, ateEf) => ateEf ? Math.min(20, Math.max(3, Math.floor((ateEf - de) / 20))) : 20;

// Legenda HLS (WebVTT em pedaços de 10 s) na língua pedida, só os pedaços entre "de" e "até".
// Os tempos dentro dos arquivos já são do vídeo inteiro (conferido numa live real em 18/11).
async function legendaHls(cfg, t, master, idioma, de, ate) {
  const pegar = async (url) => {
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(url, { headers: { 'user-agent': NAVEGADOR }, signal: AbortSignal.timeout(30000) });
        if (r.ok) return await r.text();
        if (r.status === 404 || k >= 3) throw new Error(`${r.status} em ${url.split('/').slice(-2).join('/')}`);
      } catch (e) { if (k >= 3 || /^404/.test(e.message)) throw e; }
      await dorme(1500 * (k + 1));
    }
  };
  const mestre = await pegar(master);
  const linha = mestre.split(/\r?\n/).find((l) => l.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES') && new RegExp(`LANGUAGE="${idioma}(-[^"]*)?"`, 'i').test(l));
  if (!linha) return [];
  const lista = new URL(linha.match(/URI="([^"]+)"/)[1], master).href;
  const pl = await pegar(lista);
  const pedacos = [];
  let t0 = 0, d = null;
  for (const bruta of pl.split(/\r?\n/)) {
    const x = bruta.trim();
    if (x.startsWith('#EXTINF:')) d = parseFloat(x.slice(8));
    else if (x && !x.startsWith('#') && d !== null) {
      if (t0 + d > de && (!ate || t0 < ate)) pedacos.push(new URL(x, lista).href);
      t0 += d; d = null;
    }
  }
  const textos = new Array(pedacos.length);
  let prox = 0, feitos = 0, aviso = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (prox < pedacos.length && !parando) {
      const k = prox++;
      textos[k] = await pegar(pedacos[k]);
      feitos++;
      if (Date.now() - aviso > 15000) {
        aviso = Date.now();
        painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `legenda da Kick ${Math.floor(feitos / pedacos.length * 100)}%` } }).catch(() => {});
      }
    }
  }));
  if (parando) throw new Error('desligando');
  return lerVtt(textos.join('\n\n')).filter((s) => s.f > de && (!ate || s.i < ate));
}

// ---------------------------------------------------------------- sinais da live (3.1.0, 27/11/2026)
// Pedido do dono, depois de estudar um projeto de cortes de um amigo: reação (grito, risada, chat
// explodindo) não aparece no texto. O PC mede e manda ao painel SÓ os picos:
//   - volume de cada segundo comparado com o normal do próprio streamer naquele trecho (mediana
//     móvel de ~5 min): grito e risada alta sobem; música de fundo constante, não;
//   - chat da Kick (o VOD guarda o chat): uma amostra de 5 s a cada 20-30 s, com calma (~1 pedido
//     por segundo; testado em 27/11: 200 seguidos sem bloqueio, 6 por segundo = bloqueio 429).
// Força = dB acima do normal + 4 x log2(chat x vezes o normal). Os mais fortes, a 90 s um do outro.
// Falhar aqui nunca impede o texto: o roteiro segue só pelo texto, como antes.
const PISO_DB = -50;

// dB (RMS) de cada segundo de um áudio/vídeo, lido pelo ffmpeg a 8 kHz mono (leve). `inicio` =
// segundo do vídeo em que o arquivo começa; o resultado vai para vol[segundo - de].
function volumePcm(args, aoSegundo) {
  return new Promise((ok, falha) => {
    let p;
    try { p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], { windowsHide: true }); } catch (e) { falha(e); return; }
    filhos.add(p);
    let soma = 0, n = 0, k = 0, sobra = null, erro = '';
    p.stdout.on('data', (b) => {
      if (sobra) { b = Buffer.concat([sobra, b]); sobra = null; }
      const pares = b.length >> 1;
      if (b.length & 1) sobra = b.subarray(b.length - 1);
      for (let i = 0; i < pares; i++) {
        const x = b.readInt16LE(i * 2) / 32768;
        soma += x * x;
        if (++n === 8000) { aoSegundo(k++, 20 * Math.log10(Math.sqrt(soma / n) + 1e-9)); soma = 0; n = 0; }
      }
    });
    p.stderr.on('data', (b) => { erro = (erro + b).slice(-800); });
    p.on('error', falha);
    p.on('close', (cod) => {
      filhos.delete(p);
      if (n > 4000) aoSegundo(k++, 20 * Math.log10(Math.sqrt(soma / n) + 1e-9));
      cod === 0 ? ok(k) : falha(new Error(`ffmpeg ${cod}: ${ultimaLinha(erro)}`));
    });
  });
}

// Volume de um arquivo que já está no PC (o áudio baixado para a Groq): começa em `de`.
async function volumeDeArquivo(arq, de, ate) {
  const vol = new Float32Array(Math.max(1, Math.ceil(ate - de))).fill(NaN);
  await volumePcm(['-i', arq], (k, db) => { if (k < vol.length) vol[k] = db; });
  return vol;
}

// Kick: não há faixa só de áudio; o mais leve é o 160p (~140 MB por hora de live). Pedaços de
// 12,5 s baixados 6 por vez; cada um é medido e apagado na hora.
async function volumeKick(cfg, t, master, de, ate, pasta, aviso) {
  const pegar = async (url, bin) => {
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(url, { headers: { 'user-agent': NAVEGADOR }, signal: AbortSignal.timeout(60000) });
        if (r.ok) return bin ? Buffer.from(await r.arrayBuffer()) : await r.text();
        if (r.status === 404 || k >= 3) throw new Error(`${r.status}`);
      } catch (e) { if (k >= 3 || e.message === '404') throw e; }
      await dorme(1500 * (k + 1));
    }
  };
  const mestre = await pegar(master);
  const variantes = mestre.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  const leve = variantes.find((l) => /160p/.test(l)) || variantes[variantes.length - 1];
  if (!leve) throw new Error('sem variante de vídeo no HLS');
  const lista = new URL(leve, master).href;
  const pl = await pegar(lista);
  const pedacos = [];
  let t0 = 0, d = null;
  for (const bruta of pl.split(/\r?\n/)) {
    const x = bruta.trim();
    if (x.startsWith('#EXTINF:')) d = parseFloat(x.slice(8));
    else if (x && !x.startsWith('#') && d !== null) {
      if (t0 + d > de && t0 < ate) pedacos.push({ url: new URL(x, lista).href, t0 });
      t0 += d; d = null;
    }
  }
  const vol = new Float32Array(Math.max(1, Math.ceil(ate - de))).fill(NaN);
  let prox = 0, feitos = 0;
  await Promise.all(Array.from({ length: 6 }, async (_, w) => {
    const arq = join(pasta, `vol-${w}.ts`);
    while (prox < pedacos.length && !parando) {
      const p = pedacos[prox++];
      try {
        writeFileSync(arq, await pegar(p.url, true));
        await volumePcm(['-i', arq], (k, db) => { const s = Math.floor(p.t0 + k) - de; if (s >= 0 && s < vol.length) vol[s] = Number.isNaN(vol[s]) ? db : Math.max(vol[s], db); });
      } catch { /* um pedaço perdido não estraga a medida */ }
      feitos++;
      aviso(`volume ${Math.floor(feitos / pedacos.length * 100)}%`);
    }
    try { unlinkSync(arq); } catch { /* */ }
  }));
  if (parando) throw new Error('desligando');
  return vol;
}

// YouTube/Twitch/outros: o áudio mais leve (só o trecho analisado), medido e apagado.
async function volumeOutro(alvo, de, ate, pasta, comTrecho, aviso) {
  const bruto = join(pasta, 'vol');
  aviso('volume: baixando o áudio leve');
  await rodarYt(['-f', 'wa/ba/w', '--no-playlist', '--no-warnings', '--newline', '-N', '4',
    ...(comTrecho ? ['--download-sections', `*${tc(de)}-${ate ? tc(ate) : 'inf'}`] : []),
    '-o', bruto + '.%(ext)s', alvo]);
  const arq = readdirSync(pasta).find((n) => n.startsWith('vol.') && !n.endsWith('.part'));
  if (!arq) throw new Error('o yt-dlp não gerou o áudio');
  aviso('volume: medindo');
  try { return await volumeDeArquivo(join(pasta, arq), de, ate); } finally { try { unlinkSync(join(pasta, arq)); } catch { /* */ } }
}

// Dados do vídeo gravado na Kick (canal e hora em que a live começou), para alinhar o chat.
async function kickVideo(uuid) {
  const v1 = KICK_API.replace(/\/v2\/?$/, '/v1');
  const r = await fetch(`${v1}/video/${uuid}`, { headers: { 'user-agent': NAVEGADOR, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`a Kick respondeu ${r.status}`);
  const j = await r.json();
  const ls = j.livestream || {};
  return { canalId: ls.channel_id, inicioMs: horaKick(ls.start_time || ls.created_at) };
}
// "2026-11-23 21:21:39" (UTC; conferido em 27/11: bate com a pasta do HLS e com o chat).
const horaKick = (s) => { const t = Date.parse(String(s || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(s || '')) ? '' : 'Z')); return Number.isFinite(t) ? t : null; };

// Chat da Kick: uma janela de 5 s (até 25 mensagens) a cada `passo` segundos. Com 25 (o teto), a
// taxa sai do espalhamento dos horários (25 mensagens em 2 s = 62 a cada 5 s).
async function chatKick(canalId, inicioMs, de, ate, aviso) {
  const passo = ate - de > 4 * 3600 ? 30 : 20;
  const alvos = [];
  for (let s = Math.floor(de); s < ate; s += passo) alvos.push(s);
  const amostras = [];
  let prox = 0, feitos = 0, espaco = 500, pausaAte = 0, perdidas = 0;
  await Promise.all([0, 1].map(async () => {
    while (prox < alvos.length && !parando) {
      const s = alvos[prox++];
      for (let tent = 0; tent < 4 && !parando; tent++) {
        const espera = pausaAte - Date.now();
        if (espera > 0) await dorme(espera);
        let r;
        try {
          r = await fetch(`${KICK_API}/channels/${canalId}/messages?start_time=${new Date(inicioMs + s * 1000).toISOString()}`,
            { headers: { 'user-agent': NAVEGADOR, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
        } catch { await dorme(3000); continue; }
        if (r.status === 429) { pausaAte = Date.now() + 30000; espaco = Math.min(3000, espaco + 400); continue; }
        if (!r.ok) { await dorme(2000); continue; }
        const j = await r.json().catch(() => ({}));
        const msgs = ((j.data || {}).messages || []).map((m) => Date.parse(m.created_at)).filter(Number.isFinite);
        let taxa = msgs.length;
        if (msgs.length >= 25) taxa = msgs.length * 5 / Math.max(1, (Math.max(...msgs) - Math.min(...msgs)) / 1000 + 1);
        amostras.push({ s, taxa });
        break;
      }
      feitos++;
      perdidas = feitos - amostras.length;
      if (perdidas > 20 && perdidas > feitos / 2) throw new Error('a Kick não devolveu o chat');
      aviso(`chat ${Math.floor(feitos / alvos.length * 100)}%`);
      await dorme(espaco);
    }
  }));
  if (parando) throw new Error('desligando');
  return amostras.sort((a, b) => a.s - b.s);
}

const mediana = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
// Os picos (cálculo puro; exportado para teste). vol[k] = dB do segundo de+k (NaN = sem medida).
function calcularPicos(vol, amostras, de, ate) {
  const n = Math.max(1, Math.ceil(ate - de));
  const forca = new Float64Array(n), exc = new Float64Array(n);
  let temVol = false;
  if (vol && vol.length) {
    const v = Array.from({ length: n }, (_, k) => { const x = vol[k]; return Number.isFinite(x) ? Math.max(x, PISO_DB) : PISO_DB; });
    const sons = v.filter((x) => x > PISO_DB + 1);
    if (sons.length > 60) {
      temVol = true;
      const med = mediana(sons);
      const ref = v.map((x) => (x > PISO_DB + 1 ? x : med));
      // linha de base: mediana de blocos de 30 s, suavizada (mediana de ~5 min em volta)
      const nb = Math.ceil(n / 30), blocos = [];
      for (let b = 0; b < nb; b++) blocos.push(mediana(ref.slice(b * 30, (b + 1) * 30)));
      const suave = blocos.map((_, b) => mediana(blocos.slice(Math.max(0, b - 5), b + 6)));
      for (let k = 0; k < n; k++) exc[k] = v[k] > PISO_DB + 1 ? v[k] - suave[Math.floor(k / 30)] : 0;
      for (let k = 0; k < n; k++) {
        const viz = Math.max(exc[k], k > 0 ? exc[k - 1] : 0, k < n - 1 ? exc[k + 1] : 0);
        forca[k] = (exc[k] + viz) / 2;   // grito curto conta; o segundo do pico vence os vizinhos
      }
    }
  }
  // chat: a reação aparece no chat alguns segundos DEPOIS do momento (atraso da live + digitar)
  const chat = new Float64Array(n).fill(NaN);
  const comChat = amostras && amostras.length >= 10 && amostras.some((a) => a.taxa > 0);
  if (comChat) {
    const base = Math.max(1, mediana(amostras.map((a) => a.taxa).filter((x) => x > 0)));
    let j = 0;
    for (let k = 0; k < n; k++) {
      const s = de + k;
      while (j < amostras.length && amostras[j].s < s) j++;
      let m = NaN;
      for (let q = j; q < amostras.length && amostras[q].s <= s + 25; q++) m = Number.isNaN(m) ? amostras[q].taxa / base : Math.max(m, amostras[q].taxa / base);
      chat[k] = m;
      if (Number.isFinite(m)) forca[k] += 4 * Math.log2(Math.max(m, 1));
    }
  }
  const max = Math.min(60, Math.max(8, Math.round(n / 3600 * 5)));
  const ordem = Array.from({ length: n }, (_, k) => k).sort((a, b) => forca[b] - forca[a]);
  const escolhidos = [];
  for (const k of ordem) {
    if (forca[k] < 4 || escolhidos.length >= max) break;
    if (de + k < 10) continue;
    if (escolhidos.every((e) => Math.abs(e - k) >= 90)) escolhidos.push(k);
  }
  return {
    fontes: { volume: temVol, chat: !!comChat },
    picos: escolhidos.sort((a, b) => a - b).map((k) => ({
      s: de + k, forca: Math.round(forca[k] * 10) / 10,
      volume_db: temVol ? Math.round(exc[k] * 10) / 10 : null,
      chat_x: Number.isFinite(chat[k]) ? Math.round(chat[k] * 10) / 10 : null,
    })),
  };
}

// Mede tudo o que der (volume e chat em paralelo) e manda os picos ao painel. Nunca lança erro
// (só o "desligando"): sem sinais, o roteiro segue pelo texto.
async function medirSinais(cfg, t, { de, ate, alvo, m3u8, comTrecho, kick, arquivo, pasta }) {
  if (!ate || ate - de < 120) return;
  let ultimo = 0; const partes = {};
  const aviso = (txt) => {
    partes[txt.split(' ')[0]] = txt;
    if (Date.now() - ultimo < 15000) return;
    ultimo = Date.now();
    painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: 'sinais: ' + Object.values(partes).join(' · ') } }).catch(() => {});
  };
  const pastaVol = join(pasta, 'sinais'); mkdirSync(pastaVol, { recursive: true });
  const tVol = (async () => {
    try {
      if (arquivo) return await volumeDeArquivo(arquivo, de, ate);
      if (m3u8 || (kick && kick.fonte)) return await volumeKick(cfg, t, m3u8 ? alvo : kick.fonte, de, ate, pastaVol, aviso);
      return await volumeOutro(alvo, de, ate, pastaVol, comTrecho, aviso);
    } catch (e) { if (parando) throw e; log(`Sinais: volume não deu (${e.message}).`); return null; }
  })();
  const tChat = (async () => {
    if (!kick || !kick.uuid) return null;
    try {
      let info = { canalId: kick.canalId, inicioMs: kick.inicioMs };
      if (!info.canalId || !info.inicioMs) info = await kickVideo(kick.uuid);
      if (!info.canalId || !info.inicioMs) throw new Error('a Kick não informou o canal ou a hora da live');
      return await chatKick(info.canalId, info.inicioMs, de, ate, aviso);
    } catch (e) { if (parando) throw e; log(`Sinais: chat não deu (${e.message}).`); return null; }
  })();
  const [vol, amostras] = await Promise.all([tVol, tChat]);
  try { rmSync(pastaVol, { recursive: true, force: true }); } catch { /* */ }
  const r = calcularPicos(vol, amostras, de, ate);
  try {
    await painel(cfg, `/tarefas/${t.id}/sinais`, { corpo: { de, ate, fontes: r.fontes, picos: r.picos } });
    log(`Sinais: ${r.picos.length} picos (${[r.fontes.volume && 'volume', r.fontes.chat && 'chat'].filter(Boolean).join(' + ') || 'nada medido'}).`);
  } catch (e) { if (e instanceof ErroPainel && e.dados.perdida) throw e; log('Sinais: o painel não recebeu:', e.message); }
}

function escolherLegenda(info) {
  const base = String(info.language || 'pt').split('-')[0];
  const preferidas = [base, 'pt', 'pt-BR', 'en'];
  const manuais = info.subtitles || {};
  const autos = info.automatic_captions || {};
  for (const l of preferidas) {
    const achou = Object.keys(manuais).find((k) => k === l || k.startsWith(l + '-'));
    if (achou && achou !== 'live_chat') return { codigo: achou, auto: false };
  }
  // Na legenda automática do YouTube, "<língua>-orig" é a original (as outras são traduções).
  for (const l of preferidas) {
    for (const k of [l + '-orig', l]) if (autos[k]) return { codigo: k, auto: true };
  }
  return null;
}

async function baixarLegenda(url, lingua, pasta) {
  await rodarYt(['--skip-download', '--no-playlist', '--no-warnings', lingua.auto ? '--write-auto-subs' : '--write-subs',
    '--sub-langs', lingua.codigo, '--sub-format', 'vtt', '-o', join(pasta, 'leg.%(ext)s'), url]);
  const arq = readdirSync(pasta).find((n) => n.startsWith('leg.') && n.endsWith('.vtt'));
  if (!arq) return [];
  return lerVtt(readFileSync(join(pasta, arq), 'utf8'));
}

// VTT -> [{ i, f, t }]. A legenda automática do YouTube repete a linha anterior em cada
// bloco (efeito "rolando"); aqui cada linha entra uma vez só.
function lerVtt(txt) {
  const segs = [];
  let ultima = '';
  const blocos = txt.replace(/\r/g, '').split(/\n\n+/);
  for (const b of blocos) {
    const linhas = b.split('\n');
    const iTempo = linhas.findIndex((l) => l.includes('-->'));
    if (iTempo < 0) continue;
    const [a, z] = linhas[iTempo].split('-->').map((x) => segundos(x.trim().split(' ')[0]));
    for (const bruta of linhas.slice(iTempo + 1)) {
      const l = bruta.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (!l || l === ultima) continue;
      segs.push({ i: a, f: z, t: l });
      ultima = l;
    }
  }
  return segs;
}
function segundos(h) {
  const p = h.split(':').map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}

async function duracaoDe(arq, reserva) {
  const s = await rodar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq]).catch(() => '');
  return Number(s.trim()) || reserva || PARTE_AUDIO_S;
}

// ---------------------------------------------------------------- tarefa "baixar_corte"
// Mede o arquivo pronto (ffprobe vem junto com o ffmpeg): "1080p60 · H.264 · 1920x1080 · 412 MB".
// Se o ffprobe faltar ou falhar, segue sem a medida (não derruba o download).
const CODECS = { h264: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1' };
async function medirQualidade(arq) {
  const mb = `${(statSync(arq).size / 1048576).toFixed(0)} MB`;
  try {
    const j = JSON.parse(await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,r_frame_rate,codec_name', '-of', 'json', arq]));
    const v = (j.streams || [])[0];
    if (!v) return mb;
    const [a, b] = String(v.r_frame_rate || '0/1').split('/').map(Number);
    const fps = b ? Math.round(a / b) : 0;
    return [`${v.height}p${fps > 30 ? fps : ''}`, CODECS[v.codec_name] || v.codec_name, `${v.width}x${v.height}`, mb].join(' · ');
  } catch { return mb; }
}

const PARADO_MS = (Number(process.env.CORTEX_PARADO_S) || 600) * 1000;   // variável só para teste
function tamanhoDe(pasta, nome) {
  let soma = 0;
  try { for (const n of readdirSync(pasta)) if (n.startsWith(nome + '.') && !n.endsWith('.txt')) { try { soma += statSync(join(pasta, n)).size; } catch { /* sumiu */ } } } catch { /* */ }
  return soma;
}

// 1.8.3 (18/11): a pasta dos cortes pode ser escolhida no painel (tela PCs). Vale mais que a do
// config.json; fica gravada nele para o PC lembrar mesmo sem painel. Devolve true se mudou.
function adotarPasta(cfg, nova) {
  if (!nova || nova === cfg.pasta) return false;
  cfg.pasta = nova;
  try {
    const salvo = lerConfig() || {};
    salvo.pasta = nova;
    gravarConfig(salvo);
  } catch (e) { log('Não consegui gravar a pasta no config.json:', e.message); }
  log(`Pasta dos cortes trocada pelo painel: ${nova}`);
  return true;
}

function tempoExato(s) { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return ((h ? h + ' h ' : '') + (m ? m + ' min ' : '') + (x || (!h && !m) ? x + ' s' : '')).trim(); }
// 2.0.0: o vertical. Coordenadas do layout em fração do quadro (valem para qualquer resolução).
// Webcam em cima (cam_altura da tela), gameplay embaixo; 'sem_webcam' = só a gameplay.
const enquadramento = (L) => Number(L.jogo_w) < 0.999 || Number(L.jogo_h) < 0.999;
// formato (largura/altura) do que entra no "Horizontal inteiro": o quadro todo ou o enquadramento
const propInteiro = (L) => (Number(L.proporcao) || 16 / 9) * (enquadramento(L) ? Number(L.jogo_w) / Number(L.jogo_h) : 1);
function filtroVertical(L) {
  const f = (x) => Math.min(1, Math.max(0, Number(x))).toFixed(5);
  const corte = (x, y, w, h) => `crop=trunc(iw*${f(w)}/2)*2:trunc(ih*${f(h)}/2)*2:trunc(iw*${f(x)}):trunc(ih*${f(y)})`;
  // 3.2.0 (27/11, pedido do dono): "Horizontal inteiro" - o quadro todo, sem cortar nada, na
  // largura do vertical e no meio; em cima e embaixo, o próprio vídeo desfocado (ou preto).
  // O fundo é desfocado em tamanho pequeno (270x480) e ampliado: fica leve para o PC.
  // 3.10.0 (12/12, pedido do dono): com ENQUADRAMENTO (jogo_* menor que o quadro), só essa área entra,
  // na largura toda (caixa menor = vídeo maior); o fundo desfocado sai dela também.
  if (L.encaixe === 'inteiro') {
    const frente = 'scale=1080:1920:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1';
    const enq = enquadramento(L) ? corte(L.jogo_x, L.jogo_y, L.jogo_w, L.jogo_h) + ',' : '';
    if (L.fundo === 'preto') return `[0:v]${enq}${frente},pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p[v]`;
    return `[0:v]${enq}split=2[a][b];[b]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=12:2,eq=brightness=-0.12,` +
      `scale=1080:1920,setsar=1[fd];[a]${frente}[fr];[fd][fr]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]`;
  }
  const jogo = corte(L.jogo_x, L.jogo_y, L.jogo_w, L.jogo_h);
  if (L.tipo === 'sem_webcam') return `[0:v]${jogo},scale=1080:1920:flags=lanczos,setsar=1,format=yuv420p[v]`;
  const hc = Math.round((1920 * Number(L.cam_altura)) / 2) * 2, hj = 1920 - hc;
  return `[0:v]split=2[a][b];[b]${corte(L.cam_x, L.cam_y, L.cam_w, L.cam_h)},scale=1080:${hc}:flags=lanczos,setsar=1[cam];` +
    `[a]${jogo},scale=1080:${hj}:flags=lanczos,setsar=1[jogo];[cam][jogo]vstack=inputs=2,format=yuv420p[v]`;
}
// 2.2.0: com `leg` ({ pasta, saidaSem }), a legenda (pasta\legenda.ass) é gravada no vertical e a
// mesma passada salva também o vertical sem legenda (saidaSem). O ffmpeg roda DENTRO da pasta
// da legenda: assim o filtro usa só "legenda.ass" (caminho do Windows com "C:" quebra o filtro).
// 2.6.0: `logo` = caminho do PNG da logo; vai por cima do vertical (e por baixo da legenda), no
// lugar e tamanho do layout (fração da tela 1080x1920), com a transparência escolhida.
// 3.5.0: `assin` ({ pasta, logo }) = assinatura do canal nos primeiros ~2,5 s (assinatura.ass já
// gravado na pasta; logo = PNG da abertura ou null). Fica por cima do vídeo e por baixo da legenda.
// 3.11.0: `tela` ({ pasta, ass }) = frase do momento fixa e créditos (tela.ass já gravado na pasta);
// fica por cima de tudo, menos da legenda.
async function gerarVertical(cfg, t, entrada, saida, L, durS, leg, logo, assin, tela) {
  log(`Gerando o vertical 1080x1920 (${L.nome})${logo ? ' com logo' : ''}${assin ? ' com assinatura' : ''}${leg ? ' com legenda' : ''}…`);
  const prog = progresso(cfg, t, 'vertical', durS);
  const cod = ['-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'];
  let filtro = filtroVertical(L), saidaV = 'v';
  if (logo) {
    const w = Math.max(2, Math.round((1080 * Number(L.logo_w)) / 2) * 2);
    const x = Math.round(1080 * Number(L.logo_x)), y = Math.round(1920 * Number(L.logo_y));
    const op = Math.min(1, Math.max(0.2, Number(L.logo_opac) || 1)).toFixed(2);
    filtro += `;[1:v]scale=${w}:-2:flags=lanczos,format=rgba,colorchannelmixer=aa=${op}[lg];[v][lg]overlay=${x}:${y}:format=auto,format=yuv420p[vlg]`;
    saidaV = 'vlg';
  }
  const entradas = ['-i', entrada, ...(logo ? ['-i', logo] : [])];
  if (assin) {
    const pos = posAssinatura(L);
    if (assin.anim) {
      // 3.6.0: logo animada (WebM com transparência; o decodificador libvpx-vp9 lê o canal alfa)
      const n = logo ? 2 : 1, gA = geoLogoAnim(L);
      entradas.push('-c:v', 'libvpx-vp9', '-i', assin.anim);
      filtro += `;[${n}:v]scale=${gA.w}:${gA.h},format=rgba[asl];[${saidaV}][asl]overlay=(W-w)/2:${gA.y}:eof_action=pass:format=auto,format=yuv420p[vasl]`;
      saidaV = 'vasl';
    } else if (assin.logo) {
      const n = logo ? 2 : 1;
      entradas.push('-loop', '1', '-t', String(ASSIN_S), '-i', assin.logo);
      filtro += `;[${n}:v]scale=-2:${ASSIN_LOGO_H}:flags=lanczos,format=rgba,fade=t=in:st=0:d=0.2:alpha=1,fade=t=out:st=${ASSIN_S - 0.3}:d=0.3:alpha=1[asl];` +
        `[${saidaV}][asl]overlay=(W-w)/2:${pos.logoY}:eof_action=pass:format=auto,format=yuv420p[vasl]`;
      saidaV = 'vasl';
    }
    filtro += `;[${saidaV}]ass=${assin.ass || 'assinatura.ass'}[vas]`;
    saidaV = 'vas';
  }
  if (tela) { filtro += `;[${saidaV}]ass=${tela.ass}[vtl]`; saidaV = 'vtl'; }
  // 3.9.0 (11/12): efeito sonoro da assinatura (pop quando a logo cai) misturado ao áudio do corte
  let audio = [['-map', '0:a?'], ['-map', '0:a?']];
  if (assin && assin.som && assin.audio) {
    const n = entradas.filter((x) => x === '-i').length;
    entradas.push('-i', assin.som);
    const ms = Math.round((assin.anim ? 0.25 : 0.05) * 1000);
    filtro += `;[${n}:a]aformat=sample_rates=${assin.audio.sample_rate}:channel_layouts=${assin.audio.channel_layout || 'stereo'},adelay=delays=${ms}:all=1,volume=0.9[sx];` +
      `[0:a]aformat=sample_rates=${assin.audio.sample_rate}:channel_layouts=${assin.audio.channel_layout || 'stereo'}[a0];[a0][sx]amix=inputs=2:normalize=0:duration=first,asplit=2[am1][am2]`;
    audio = [['-map', '[am1]'], ['-map', '[am2]']];
  }
  const codV = cod.slice(2);   // cod sem o '-map 0:a?' (o áudio vem de `audio`)
  const args = leg
    ? ['-hide_banner', '-y', ...entradas, '-filter_complex', filtro + `;[${saidaV}]split=2[vsem][vcom];[vcom]ass=legenda.ass[vleg]`,
      '-map', '[vleg]', ...audio[0], ...codV, saida, '-map', '[vsem]', ...audio[1], ...codV, leg.saidaSem]
    : ['-hide_banner', '-y', ...entradas, '-filter_complex', filtro + (audio[0][1] === '[am1]' ? ';[am2]anullsink' : ''), '-map', `[${saidaV}]`, ...audio[0], ...codV, saida];
  await rodar('ffmpeg', args, { aoLer: prog.aoLer, cwd: leg ? leg.pasta : assin ? assin.pasta : tela ? tela.pasta : undefined });
  if (!existsSync(saida)) throw new Error('o ffmpeg terminou mas o vertical não apareceu');
}
// 3.5.0 (04/12, opção A do dono): onde a assinatura fica em cada layout, longe da legenda e do rosto:
// com webcam, na parte de cima da gameplay (a legenda fica na emenda); "Horizontal inteiro", na
// faixa desfocada de cima; sem webcam, no terço de cima (a legenda fica em 1340).
const ASSIN_S = 2.5, ASSIN_LOGO_H = 170, ASSIN_COR = '&H002E43E8';   // #E8432E (BGR no ASS)
// 3.6.0 (05/12): identidade NoClipz animada. Logo e transição são WebM transparentes feitos uma vez
// com o HyperFrames (public/projetos/cortex/animacoes/<estilo>-logo|trans.webm); o PC baixa uma vez
// e só sobrepõe. O título (que muda em cada corte) é ASS, com a entrada do estilo escolhido.
const ANIM_VER = 1;                                                // muda = o PC baixa as peças de novo
const ESTILO_TIT = {
  grafite: { caixa: '#0A0A0A', texto: '#F2EEDB', ctx: '#D800F0', efeito: 'gota' },
  recorte: { caixa: '#A100F2', texto: '#FFFFFF', ctx: '#F2EEDB', efeito: 'varre' },
  neon: { caixa: null, texto: '#FFFFFF', ctx: '#19E6FF', efeito: 'neon' },
};
const corAss = (h) => '&H00' + h.slice(5, 7) + h.slice(3, 5) + h.slice(1, 3);
function estilosTitulo(est, W, fs) {
  const e = ESTILO_TIT[est], m = Math.round(W * 0.08);
  return [
    `Style: Titulo,Arial Black,${fs},${corAss(e.texto)},${corAss(e.texto)},${corAss(e.caixa || '#000000')},${corAss(e.caixa || '#000000')},-1,0,0,0,100,100,0,0,${e.caixa ? 3 : 1},${e.caixa ? Math.round(fs * 0.28) : Math.round(fs * 0.07)},0,5,${m},${m},0,1`,
    `Style: Brilho,Arial Black,${fs},&H00FFFFFF,&H00FFFFFF,${corAss('#D800F0')},&H00000000,-1,0,0,0,100,100,0,0,1,${Math.round(fs * 0.2)},0,5,${m},${m},0,1`,
  ];
}
// A entrada do título: "gota" (de cima para baixo), "varre" (da esquerda) ou "neon" (pisca e acende).
function eventosTitulo(est, W, H, y, ini, fim, texto) {
  const e = ESTILO_TIT[est].efeito, x = Math.round(W / 2), sai = '\\fad(0,250)';
  const tag = e === 'gota' ? `{\\pos(${x},${y})\\clip(0,0,${W},${Math.round(y - H * 0.12)})\\t(0,350,\\clip(0,0,${W},${H}))${sai}}`
    : e === 'varre' ? `{\\pos(${x},${y})\\clip(0,0,0,${H})\\t(0,280,\\clip(0,0,${W},${H}))${sai}}`
    : `{\\pos(${x},${y})\\alpha&HFF&\\t(0,20,\\alpha&H00&)\\t(60,80,\\alpha&HC0&)\\t(130,150,\\alpha&H00&)\\t(200,220,\\alpha&H80&)\\t(260,280,\\alpha&H00&)${sai}}`;
  const l = [`Dialogue: 1,${hAss(ini)},${hAss(fim)},Titulo,,0,0,0,,${tag}${texto}`];
  if (e === 'neon') l.unshift(`Dialogue: 0,${hAss(ini)},${hAss(fim)},Brilho,,0,0,0,,{\\pos(${x},${y})\\1a&HFF&\\blur14\\alpha&HFF&\\t(0,300,\\alpha&H40&)${sai}}${texto}`);
  return l;
}
// 3.9.0 (11/12): efeito sonoro de um lugar da edição - o enviado pelo dono (pelo painel) ou o do
// Cortex (arquivo público). Guardado em sons/ ao lado do agente; baixa de novo quando o dono troca.
async function obterSom(cfg, lugar, info) {
  if (!info) return null;
  const dir = join(AQUI, 'sons');
  const nome = info.meu ? `${lugar}-${String(info.em || '').replace(/[^0-9]/g, '').slice(0, 17)}` : `padrao-${info.padrao}`;
  const ja = existsSync(dir) ? readdirSync(dir).find((n) => n.startsWith(nome + '.')) : null;
  if (ja) return join(dir, ja);
  mkdirSync(dir, { recursive: true });
  const base = cfg.painel.replace(/\/$/, '');
  const r = info.meu
    ? await fetch(base + '/api/p/cortex/maquina/som?lugar=' + lugar, { method: 'POST', headers: { authorization: 'Bearer ' + cfg.chave }, signal: AbortSignal.timeout(60000) })
    : await fetch(base + `/projetos/cortex/sons/${encodeURIComponent(info.padrao)}.ogg`, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`o painel não mandou o som de ${lugar} (${r.status})`);
  const tipo = r.headers.get('content-type') || '';
  const ext = /mpeg/.test(tipo) ? 'mp3' : /wav/.test(tipo) ? 'wav' : 'ogg';
  const arq = join(dir, nome + '.' + ext);
  writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
  for (const n of readdirSync(dir)) if (info.meu && n.startsWith(lugar + '-') && join(dir, n) !== arq) { try { unlinkSync(join(dir, n)); } catch { /* */ } }
  return arq;
}
async function obterAnimacao(cfg, nome) {
  const dir = join(AQUI, 'animacoes'), arq = join(dir, `${nome}-v${ANIM_VER}.webm`);
  if (existsSync(arq)) return arq;
  mkdirSync(dir, { recursive: true });
  const r = await fetch(cfg.painel.replace(/\/$/, '') + `/projetos/cortex/animacoes/${encodeURIComponent(nome)}.webm?v=${ANIM_VER}`, { signal: AbortSignal.timeout(60000) });
  const b = Buffer.from(await r.arrayBuffer());
  if (!r.ok || b.length < 1000 || b.readUInt32BE(0) !== 0x1A45DFA3) throw new Error(`o painel não mandou a animação ${nome} (${r.status})`);
  writeFileSync(arq, b);
  log(`Animação ${nome} baixada do painel.`);
  return arq;
}
// Logo animada na assinatura: cabe entre o topo e o título (o WebM tem 1200x800, a logo ocupa ~75% da altura).
function geoLogoAnim(L) {
  const ty = posAssinatura(L).tituloY;
  const conteudo = Math.max(160, Math.min(390, ty - 90 - 40));
  const h = Math.round(conteudo / 0.75 / 2) * 2, w = Math.round(h * 1.5 / 2) * 2;
  return { w, h, y: Math.round(ty - 90 - h * 0.875) };
}
function posAssinatura(L) {
  let y;
  if (L.tipo === 'webcam') y = Math.round((1920 * Number(L.cam_altura)) / 2) * 2 + 330;
  else if (L.encaixe === 'inteiro') y = Math.max(300, Math.round(Math.max(0, 1920 - 1080 / propInteiro(L)) / 4) + 60);   // 3.10.0: com o enquadramento
  else y = 640;
  return { tituloY: y, logoY: Math.max(110, y - ASSIN_LOGO_H - 70) };
}
function assAssinatura(titulo, L, comLogo, est, animado) {
  const p = posAssinatura(L);
  const y = comLogo ? p.tituloY : p.tituloY - 60;
  // 3.6.0: com estilo escolhido, o título entra com o efeito dele (depois da logo, se ela é animada)
  if (ESTILO_TIT[est]) {
    return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      ...estilosTitulo(est, 1080, 62), '',
      '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      ...eventosTitulo(est, 1080, 1920, y, animado ? 0.4 : 0, ASSIN_S, assTexto(titulo)), ''].join('\n');
  }
  return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Assinatura,Arial Black,62,&H00FFFFFF,&H00FFFFFF,${ASSIN_COR},${ASSIN_COR},-1,0,0,0,100,100,0,0,3,16,0,5,90,90,0,1`, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,${hAss(0)},${hAss(ASSIN_S)},Assinatura,,0,0,0,,{\\pos(540,${y})\\fad(150,300)\\fscx85\\fscy85\\t(0,180,\\fscx100\\fscy100)}${assTexto(titulo)}`, ''].join('\n');
}

// 3.11.0 (12/12, pedido do dono, com um canal de cortes que alcança mais como referência): a frase do
// momento numa faixa vermelha fixa, em CAIXA ALTA, colada no topo do vídeo, e os créditos (canal de
// cada criador presente) em verde no rodapé dele. A faixa entra quando a assinatura sai (a assinatura
// já mostra a mesma frase no começo); sem assinatura, desde o primeiro quadro.
// Posições longe da legenda (emenda webcam/jogo; sem webcam, 1340) e das faixas do app.
function posTela(L) {
  if (L.encaixe === 'inteiro') {
    const h = Math.min(1920, Math.round(1080 / propInteiro(L))), topo = Math.round((1920 - h) / 2);
    return { texto: Math.max(170, topo), cred: Math.min(1560, topo + h - 24) };
  }
  if (L.tipo === 'webcam') return { texto: Math.max(170, Math.round((1920 * Number(L.cam_altura)) / 2) * 2 - 120), cred: 1560 };
  return { texto: 300, cred: 1560 };
}
function assTela(tela, L, iniS, durS) {
  const p = posTela(L), ev = [];
  if (tela.texto) ev.push(`Dialogue: 1,${hAss(iniS)},${hAss(durS + 1)},Tela,,0,0,0,,{\\an5\\pos(540,${p.texto})${iniS > 0 ? '\\fad(200,0)' : ''}}${assTexto(tela.texto)}`);
  if (tela.creditos && tela.creditos.length) ev.push(`Dialogue: 0,${hAss(0)},${hAss(durS + 1)},Creditos,,0,0,0,,{\\an2\\pos(540,${p.cred})}${tela.creditos.map(assTexto).join('\\N')}`);
  return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Tela,Arial Black,50,&H00FFFFFF,&H00FFFFFF,&H002A1DD9,&H002A1DD9,-1,0,0,0,100,100,0,0,3,12,0,5,120,120,0,1',
    'Style: Creditos,Arial Black,30,&H0014FF39,&H0014FF39,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,3,0,2,60,60,0,1', '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...ev, ''].join('\n');
}

// 2.6.0: a logo do canal fica guardada ao lado do programa (logo-<data>.png); só baixa de novo
// quando o dono troca a logo no painel.
async function obterLogo(cfg, info) {
  const arq = join(AQUI, 'logo-' + String(info.em || '').replace(/[^0-9]/g, '').slice(0, 17) + '.png');
  if (existsSync(arq)) return arq;
  const r = await fetch(cfg.painel.replace(/\/$/, '') + '/api/p/cortex/maquina/logo', {
    method: 'POST', headers: { authorization: 'Bearer ' + cfg.chave }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`o painel não mandou a logo (${r.status})`);
  writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
  for (const n of readdirSync(AQUI)) if (/^logo-\d*\.png$/.test(n) && join(AQUI, n) !== arq) { try { unlinkSync(join(AQUI, n)); } catch { /* */ } }
  log('Logo do canal baixada do painel.');
  return arq;
}

// ---------------------------------------------------------------- legenda (2.2.0)
// Áudio do corte (mono, 16 kHz, opus 24k: ~180 KB por minuto) -> painel -> Whisper da Groq.
// Volta cada palavra com o tempo contado do início do corte.
async function palavrasDoCorte(cfg, t, arquivo, pasta) {
  const audio = join(pasta, 'legenda.ogg');
  const atraso = await atrasoDoAudio(arquivo);
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', arquivo, '-vn', '-af', FILTRO_VOZ, '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '24k', audio]);
  const palavras = await transcreverCompleto(cfg, t, audio, pasta);
  if (atraso) log(`Legenda: áudio começa ${atraso.toFixed(2)} s depois do vídeo; tempos ajustados.`);
  return palavras.map((w) => ({ ...w, i: w.i + atraso, f: w.f + atraso }));
}
// 2.5.0: transcreve o áudio inteiro e, onde ficou um BURACO de 3,5 s ou mais sem palavra (o
// Whisper às vezes pula um pedaço inteiro quando o áudio fica ruim ou entra música), manda só
// aquele pedaço de novo. Silêncio de verdade volta vazio e o buraco fica. No fim, o painel guarda
// a versão juntada (para revisar).
async function transcreverCompleto(cfg, t, audio, pasta) {
  // 2.7.0: o painel devolve os pedaços descartados (fala inventada pelo Whisper): não se refaz
  // buraco que ele mesmo já julgou sem fala de verdade - em gameplay, refazer = inventar de novo.
  const descartados = [];
  let palavras = await enviarAudioLegenda(cfg, t, audio, true, false, descartados);
  const dur = await duracaoDe(audio, palavras.length ? palavras[palavras.length - 1].f : 1);
  let achadas = 0, chamadas = 0, refeitos = 0;
  // Até 3 rodadas (no máximo 10 pedidos): um buraco refeito pode ainda deixar um pedaço sem texto.
  for (let rodada = 0; rodada < 3 && chamadas < 10; rodada++) {
  const buracos = [];
  let ant = 0, novasRodada = 0;
  for (const w of [...palavras, { i: dur || ant, f: dur || ant }]) {
    if (w.i - ant >= 3.5) {
      const a = Math.max(0, ant - 0.2), b = w.i + 0.2;
      const coberto = descartados.reduce((n, [x, y]) => n + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
      if (coberto < (b - a) * 0.5) buracos.push([a, b]);
    }
    ant = Math.max(ant, w.f);
  }
  for (const [a, b] of buracos.slice(0, 10 - chamadas)) {
    chamadas++; refeitos++;
    if (parando) break;
    const parte = join(pasta, 'buraco.ogg');
    try {
      await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', a.toFixed(2), '-i', audio, '-t', (b - a).toFixed(2), '-c:a', 'libopus', '-b:a', '24k', parte]);
      const desc = [];
      const novas = (await enviarAudioLegenda(cfg, t, parte, true, true, desc))
        .map((w) => ({ p: w.p, i: +(w.i + a).toFixed(2), f: +(w.f + a).toFixed(2) }))
        .filter((w) => w.i >= a + 0.1 && w.f <= b + 0.3);
      for (const [x, y] of desc) descartados.push([x + a, y + a]);
      descartados.push([a, b]);   // pedido uma vez já basta: não volta a este pedaço
      if (novas.length) { achadas += novas.length; novasRodada += novas.length; palavras = palavras.concat(novas).sort((x, y) => x.i - y.i); }
    } catch (e) {
      if (parando || (e instanceof ErroPainel && e.dados.perdida)) throw e;
      log(`Legenda: o buraco ${tc(a)}-${tc(b)} não deu para refazer (${e.message}).`);
    }
  }
  if (!novasRodada) break;
  }
  if (refeitos) log(`Legenda: ${refeitos} trecho(s) sem texto refeito(s); ${achadas ? achadas + ' palavras recuperadas' : 'sem fala neles'}.`);
  await painel(cfg, `/tarefas/${t.id}/legenda_final`, { corpo: { palavras } }).catch((e) => log('Legenda: não consegui guardar no painel:', e.message));
  return palavras;
}
// 2.7.0: só a faixa da voz (corta o grave e o agudo do jogo/música), para o Whisper ouvir a fala.
const FILTRO_VOZ = 'highpass=f=90,lowpass=f=7500';
// Manda o áudio (ogg) para o painel -> Whisper. Volta [{ p, i, f }] contado do início do áudio.
// `buraco` = pedaço refeito: o painel usa a régua rígida (só fala clara entra) e nenhum prompt.
async function enviarAudioLegenda(cfg, t, audio, parcial, buraco, descartados) {
  const bytes = readFileSync(audio);
  if (bytes.length > 24 * 1024 * 1024) throw new Error('áudio do corte grande demais para a legenda');
  for (let tent = 0; ; tent++) {
    try {
      const r = await painel(cfg, `/tarefas/${t.id}/palavras?idioma=pt${parcial ? '&parcial=1' : ''}${buraco ? '&buraco=1' : ''}`, { bruto: bytes, tipo: 'audio/ogg', prazo: 5 * 60000 });
      if (descartados && Array.isArray(r.descartados)) descartados.push(...r.descartados);
      return r.palavras || [];
    } catch (e) {
      const esp = e instanceof ErroPainel && Number(e.dados.esperar_s);
      if (esp && esp <= 600 && tent < 3) { log(`Limite da Groq: legenda tenta de novo em ${minutos(esp)}.`); await dorme(esp * 1000); continue; }
      throw e;
    }
  }
}
// 2.3.0: o áudio do corte pode começar alguns centésimos depois do vídeo (corte no quadro-chave).
// O Whisper conta do 1º som; a legenda conta do 1º quadro. A diferença entra em cada palavra.
async function atrasoDoAudio(arq) {
  try {
    const j = JSON.parse(await rodar('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,start_time', '-of', 'json', arq]));
    const ini = (tp) => Number(((j.streams || []).find((x) => x.codec_type === tp) || {}).start_time);
    const a = ini('audio'), v = ini('video');
    if (!Number.isFinite(a) || !Number.isFinite(v)) return 0;
    const d = a - Math.min(a, v);
    return d > 0.01 && d < 5 ? d : 0;
  } catch { return 0; }
}
const limparPalavra = (p) => String(p || '').replace(/[{}\\]/g, '').replace(/^[\s"'“”«»(]+|[\s"'“”«»),.;:…]+$/g, '').trim();
// Junta palavras em blocos: no máximo `max` palavras / `chars` letras, e quebra em pausa ou fim de frase.
function blocos(palavras, max, chars, pausa) {
  const out = []; let atual = [];
  palavras.forEach((w, k) => {
    const txt = limparPalavra(w.p); if (!txt) return;
    const ant = atual[atual.length - 1];
    const tam = atual.reduce((n, x) => n + x.txt.length + 1, 0) + txt.length;
    if (atual.length && (atual.length >= max || tam > chars || w.i - ant.f > pausa || /[.!?…]$/.test(ant.bruto))) { out.push(atual); atual = []; }
    atual.push({ txt, bruto: String(w.p).trim(), i: w.i, f: Math.max(w.f, w.i + 0.05) });
  });
  if (atual.length) out.push(atual);
  return out;
}
const hAss = (s) => { s = Math.max(0, s); const cs = Math.round(s * 100); return `${Math.floor(cs / 360000)}:${dois(Math.floor(cs / 6000) % 60)}:${dois(Math.floor(cs / 100) % 60)}.${dois(cs % 100)}`; };
// Estilo A (escolhido pelo dono em 19/11): até 3 palavras, letra grande branca com contorno
// preto, a palavra falada em amarelo. Fica na emenda webcam/jogo; sem webcam, abaixo do meio.
function legendaAss(palavras, L) {
  const y = L.tipo === 'webcam' ? Math.round((1920 * Number(L.cam_altura)) / 2) * 2 : 1340;
  const linhas = [];
  const grupos = blocos(palavras, 3, 18, 0.5);
  // 2.7.1 (pedido do dono): cada palavra só APARECE quando é dita. As que ainda vão ser ditas
  // ficam invisíveis ({\alpha&HFF&}), mas ocupam o lugar - o texto não "pula" quando elas entram.
  // A palavra falada fica amarela; as já ditas, brancas. O bloco sai logo depois da última
  // palavra (0,35 s), a não ser que o próximo venha colado (aí fica até ele, sem piscar vazio).
  const ANTES = 0.05;                                             // o olho lê um tiquinho antes de ouvir
  const SOBRA = 0.35;                                             // quanto a última palavra fica depois de dita
  const entra = (n) => Math.max(0, grupos[n][0].i - ANTES);
  const up = (t) => t.toLocaleUpperCase('pt-BR');
  grupos.forEach((g, n) => {
    const prox = grupos[n + 1], ultimo = g[g.length - 1];
    const fimGrupo = !prox ? ultimo.f + SOBRA : entra(n + 1) - ultimo.f <= SOBRA ? entra(n + 1) : ultimo.f + SOBRA;
    g.forEach((w, k) => {
      const ini = k === 0 ? entra(n) : Math.max(0, w.i - 0.02);
      const fim = Math.max(k < g.length - 1 ? Math.max(0, g[k + 1].i - 0.02) : fimGrupo, ini + 0.05);
      const texto = g.map((x, m) => m < k ? up(x.txt)
        : m === k ? '{\\c&H00FFFF&}' + up(x.txt) + '{\\c&HFFFFFF&}'
        : '{\\alpha&HFF&}' + up(x.txt) + '{\\alpha&H00&}').join(' ');
      linhas.push(`Dialogue: 0,${hAss(ini)},${hAss(fim)},Cortex,,0,0,0,,{\\pos(540,${y})}${texto}`);
    });
  });
  return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Cortex,Arial Black,92,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,7,3,5,40,40,0,1', '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...linhas, ''].join('\n');
}
// ---------------------------------------------------------------- abertura do longo (3.4.0)
// Pedido do dono (04/12): ~8 s do gancho (o melhor momento do próprio corte, com a frase do gancho
// embaixo) + ~3 s de cartão (título sobre o vídeo desfocado, a logo DA ABERTURA e uma linha de
// contexto) e então o longo. Recodificar o longo inteiro levou horas no PC (15/11), então só a
// abertura é gerada, no MESMO formato do arquivo (codec, tamanho, quadros, áudio), e emendada na
// frente sem recodificar (concat). Formato que não dá para casar = erro claro; o longo fica sem ela.
const PERFIS_X264 = { High: 'high', Main: 'main', Baseline: 'baseline', 'Constrained Baseline': 'baseline' };
async function formatoDe(arq) {
  const j = JSON.parse(await rodar('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,time_base,sample_rate,channels,channel_layout:format=duration', '-of', 'json', arq]));
  const v = (j.streams || []).find((x) => x.codec_type === 'video'), a = (j.streams || []).find((x) => x.codec_type === 'audio');
  return { v, a, dur: Number((j.format || {}).duration) || 0 };
}
function assTexto(t) { return String(t || '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR'); }
function assAbertura(W, H, eventos, est, extras) {
  const fs = (k) => Math.round(H * k);
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...(ESTILO_TIT[est] ? [] : [
      `Style: Titulo,Arial Black,${fs(0.082)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${fs(0.006)},${fs(0.004)},5,${Math.round(W * 0.08)},${Math.round(W * 0.08)},0,1`,
      `Style: Contexto,Arial,${fs(0.036)},&H0000D7FF,&H0000D7FF,&H00000000,&H80000000,-1,0,0,0,100,100,${fs(0.004)},0,1,${fs(0.003)},0,5,${Math.round(W * 0.1)},${Math.round(W * 0.1)},0,1`]),
    `Style: Gancho,Arial Black,${fs(0.056)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,-1,0,0,0,100,100,0,0,1,${fs(0.005)},${fs(0.003)},5,${Math.round(W * 0.07)},${Math.round(W * 0.07)},0,1`,
    // 3.6.0: com estilo, o título usa a faixa/cores dele e o contexto a cor dele
    ...(ESTILO_TIT[est] ? [...estilosTitulo(est, W, fs(0.076)),
      `Style: Contexto,Arial,${fs(0.036)},${corAss(ESTILO_TIT[est].ctx)},${corAss(ESTILO_TIT[est].ctx)},&H00000000,&H80000000,-1,0,0,0,100,100,${fs(0.004)},0,1,${fs(0.003)},0,5,${Math.round(W * 0.1)},${Math.round(W * 0.1)},0,1`] : []),
    '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...eventos.map((e) => `Dialogue: 0,${hAss(e.ini)},${hAss(e.fim)},${e.estilo},,0,0,0,,{\\pos(${Math.round(W / 2)},${Math.round(H * e.y)})\\fad(200,200)}${e.texto}`),
    ...(extras || []), ''].join('\n');
}
async function obterLogoAbertura(cfg, info) {
  const arq = join(AQUI, 'logo-abertura-' + String(info.em || '').replace(/[^0-9]/g, '').slice(0, 17) + '.png');
  if (existsSync(arq)) return arq;
  const r = await fetch(cfg.painel.replace(/\/$/, '') + '/api/p/cortex/maquina/logo-abertura', {
    method: 'POST', headers: { authorization: 'Bearer ' + cfg.chave }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`o painel não mandou a logo da abertura (${r.status})`);
  writeFileSync(arq, Buffer.from(await r.arrayBuffer()));
  for (const n of readdirSync(AQUI)) if (/^logo-abertura-\d*\.png$/.test(n) && join(AQUI, n) !== arq) { try { unlinkSync(join(AQUI, n)); } catch { /* */ } }
  log('Logo da abertura baixada do painel.');
  return arq;
}
// 3.6.0: tenta com a animação escolhida; falhou, faz a abertura parada de antes (3.4.0).
async function gerarAbertura(cfg, t, caminho, c, pasta) {
  const an = (c.abertura && c.abertura.animacao) || {};
  const temAnim = ['logo', 'trans', 'titulo'].some((k) => an[k] && an[k] !== 'nenhuma');
  if (!temAnim) return await gerarAberturaCom(cfg, t, caminho, c, pasta, {});
  try { return await gerarAberturaCom(cfg, t, caminho, c, pasta, an); }
  catch (e) {
    if (parando) throw e;
    log(`Abertura animada falhou (${e.message}); fazendo a parada.`);
    await gerarAberturaCom(cfg, t, caminho, c, pasta, {});
    return 'animação FALHOU';
  }
}
async function gerarAberturaCom(cfg, t, caminho, c, pasta, an) {
  // 3.8.0 (11/12, YouTube Studio: média de 14 s num longo): cartão mais curto, o corte começa antes
  const A = c.abertura, CARTAO = 2.5;
  const f = await formatoDe(caminho);
  if (!f.v) throw new Error('o arquivo não tem vídeo');
  if (f.v.codec_name !== 'h264') throw new Error(`o vídeo veio em ${CODECS[f.v.codec_name] || f.v.codec_name}; a abertura só emenda em H.264`);
  if (f.a && f.a.codec_name !== 'aac') throw new Error(`o áudio veio em ${f.a.codec_name}; a abertura só emenda em AAC`);
  const W = f.v.width, H = f.v.height, fps = f.v.r_frame_rate || '30/1';
  const escala = (f.v.time_base || '').split('/')[1] || '90000';
  // O longo é baixado sem recodificar: ele começa no quadro-chave ANTES do início pedido. A sobra
  // (até ~15 s) desloca o gancho dentro do arquivo.
  const sobra = A.sobraFixa != null ? A.sobraFixa : Math.min(15, Math.max(0, f.dur - (c.fim_s - c.inicio_s)));
  const g = A.gancho;
  const sG = g ? sobra + g.ini : null, durG = g ? g.dur : 0;
  const sFundo = g ? sG + Math.min(1, durG / 2) : sobra + Math.min(60, Math.max(0, (c.fim_s - c.inicio_s) / 3));
  // 3.6.0: peças animadas (baixadas uma vez); erro aqui = gerarAbertura refaz sem animação
  const animLogo = an.logo && an.logo !== 'nenhuma' ? await obterAnimacao(cfg, an.logo + '-logo') : null;
  const animTrans = g && an.trans && an.trans !== 'nenhuma' ? await obterAnimacao(cfg, an.trans + '-trans') : null;
  const est = ESTILO_TIT[an.titulo] ? an.titulo : null;
  let logo = null;
  if (!animLogo && A.logo) { try { logo = await obterLogoAbertura(cfg, A.logo); } catch (e) { log(`Abertura: ${e.message}; o cartão sai sem logo.`); } }
  const temLogo = !!(logo || animLogo);
  // textos (ASS): frase do gancho embaixo do trecho; título + contexto no cartão
  if (g && A.texto_gancho) writeFileSync(join(pasta, 'abertura-gancho.ass'), assAbertura(W, H, [{ ini: 0, fim: durG, estilo: 'Gancho', y: 0.86, texto: assTexto(A.texto_gancho) }]), 'utf8');
  const yT = temLogo ? (animLogo ? 0.64 : 0.6) : 0.46;
  writeFileSync(join(pasta, 'abertura-cartao.ass'), assAbertura(W, H, [
    ...(est ? [] : [{ ini: 0, fim: CARTAO, estilo: 'Titulo', y: yT, texto: assTexto(A.titulo) }]),
    ...(A.contexto ? [{ ini: animLogo ? 0.7 : 0, fim: CARTAO, estilo: 'Contexto', y: temLogo ? (animLogo ? 0.86 : 0.82) : 0.7, texto: assTexto(A.contexto) }] : []),
  ], est, est ? eventosTitulo(est, W, H, Math.round(H * yT), animLogo ? 0.45 : 0.1, CARTAO, assTexto(A.titulo)) : null), 'utf8');
  const entradas = [];
  if (g) entradas.push('-ss', String(sG), '-t', String(durG), '-i', caminho);
  entradas.push('-ss', String(sFundo), '-t', String(CARTAO), '-i', caminho);
  if (animLogo) entradas.push('-c:v', 'libvpx-vp9', '-i', animLogo);
  else if (logo) entradas.push('-loop', '1', '-t', String(CARTAO), '-i', logo);
  const iC = g ? 1 : 0, iL = iC + 1, iT = iC + (temLogo ? 2 : 1), partes = [];
  if (animTrans) entradas.push('-c:v', 'libvpx-vp9', '-i', animTrans);
  // 3.9.0 (11/12): efeitos sonoros - whoosh na troca gancho -> cartão, impacto quando a logo cai
  const sfx = [];
  if (A.sons && f.a) {
    const quer = [];
    if (g && A.sons.transicao) quer.push(['transicao', Math.max(0, durG - 0.45)]);
    if (temLogo && A.sons.logo) quer.push(['logo', (g ? durG : 0) + (animLogo ? 0.39 : 0.1)]);
    for (const [lugar, t] of quer) {
      try { sfx.push({ arq: await obterSom(cfg, lugar, A.sons[lugar]), t }); } catch (e) { log(`Abertura: sem o som de ${lugar} (${e.message}).`); }
    }
    for (const x of sfx) { x.i = entradas.filter((y) => y === '-i').length; entradas.push('-i', x.arq); }
  }
  let filtro = '';
  if (g) {
    filtro += `[0:v]scale=${W}:${H},setsar=1,fps=${fps}${A.texto_gancho ? ',ass=abertura-gancho.ass' : ''}${animTrans ? '' : `,fade=t=out:st=${(durG - 0.25).toFixed(2)}:d=0.25`},format=yuv420p[gv];`;
    if (f.a) filtro += `[0:a]aformat=sample_rates=${f.a.sample_rate}:channel_layouts=${f.a.channel_layout || 'stereo'},afade=t=out:st=${(durG - 0.3).toFixed(2)}:d=0.3[ga];`;
    partes.push(f.a ? '[gv][ga]' : '[gv]');
  }
  filtro += `[${iC}:v]scale=${W}:${H},setsar=1,fps=${fps},boxblur=${Math.max(8, Math.round(H / 54))}:2,eq=brightness=-0.22[fb];`;
  if (animLogo) {
    filtro += `[${iL}:v]scale=-2:${Math.round(H * 0.44 / 2) * 2},format=rgba,setpts=PTS+0.15/TB[lg];[fb][lg]overlay=(W-w)/2:${Math.round(H * 0.03)}:eof_action=pass:format=auto[fl];`;
  } else if (logo) {
    filtro += `[${iL}:v]scale=-2:${Math.round(H * 0.3 / 2) * 2},format=rgba[lg];[fb][lg]overlay=(W-w)/2:${Math.round(H * 0.13)}:shortest=1[fl];`;
  }
  filtro += `[${temLogo ? 'fl' : 'fb'}]ass=abertura-cartao.ass${animTrans ? '' : ',fade=t=in:st=0:d=0.25'},fade=t=out:st=${CARTAO - 0.25}:d=0.25,format=yuv420p[cv];`;
  if (f.a) filtro += `[${iC}:a]aformat=sample_rates=${f.a.sample_rate}:channel_layouts=${f.a.channel_layout || 'stereo'},volume=0[ca];`;
  partes.push(f.a ? '[cv][ca]' : '[cv]');
  filtro += `${partes.join('')}concat=n=${partes.length}:v=1:a=${f.a ? 1 : 0}[${animTrans ? 'vc' : 'v'}]${f.a ? (sfx.length ? '[ac]' : '[a]') : ''}`;
  if (sfx.length) {
    const fmt = `aformat=sample_rates=${f.a.sample_rate}:channel_layouts=${f.a.channel_layout || 'stereo'}`;
    filtro += ';' + sfx.map((x, k) => `[${x.i}:a]${fmt},adelay=delays=${Math.round(x.t * 1000)}:all=1,volume=0.9[sx${k}]`).join(';') +
      `;[ac]${sfx.map((_, k) => `[sx${k}]`).join('')}amix=inputs=${sfx.length + 1}:normalize=0:duration=first[a]`;
  }
  // 3.6.0: transição por cima da troca gancho -> cartão (cobre a tela 0,3 s antes e abre depois)
  if (animTrans) filtro += `;[${iT}:v]scale=${W}:${H},format=rgba,setpts=PTS+${(durG - 0.35).toFixed(2)}/TB[tr];[vc][tr]overlay=0:0:eof_action=pass:format=auto,format=yuv420p[v]`;
  const intro = join(pasta, 'abertura.mp4');
  log(`Gerando a abertura (${g ? durG + ' s de gancho + ' : ''}${CARTAO} s de cartão${animLogo ? ' com logo animada' : logo ? ' com logo' : ''}${animTrans ? ', com transição' : ''}${est ? ', título ' + est : ''}${sfx.length ? ', com som' : ''})…`);
  await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: 'gerando a abertura' } }).catch(() => {});
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...entradas, '-filter_complex', filtro,
    '-map', '[v]', ...(f.a ? ['-map', '[a]'] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...(PERFIS_X264[f.v.profile] ? ['-profile:v', PERFIS_X264[f.v.profile]] : []),
    '-pix_fmt', 'yuv420p', '-r', fps, '-video_track_timescale', escala,
    ...(f.a ? ['-c:a', 'aac', '-b:a', '160k', '-ar', String(f.a.sample_rate), '-ac', String(f.a.channels || 2)] : []), intro], { cwd: pasta });
  if (!existsSync(intro)) throw new Error('o ffmpeg não gerou a abertura');
  // Emenda sem recodificar: abertura + longo -> arquivo novo; deu certo, ele vira o longo.
  const q = (x) => "file '" + x.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
  const lista = join(pasta, 'abertura-lista.txt');
  writeFileSync(lista, [q(intro), q(caminho)].join('\n') + '\n', 'utf8');
  const junto = caminho.replace(/\.mp4$/i, '') + '.com-abertura.mp4';
  await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: 'emendando a abertura' } }).catch(() => {});
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista,
    '-map', '0', '-c', 'copy', '-movflags', '+faststart', junto]);
  const fj = await formatoDe(junto).catch(() => ({ dur: 0 }));
  const esperado = f.dur + durG + CARTAO;
  if (!existsSync(junto) || Math.abs(fj.dur - esperado) > 3) {
    try { unlinkSync(junto); } catch { /* */ }
    throw new Error(`a emenda não conferiu (duração ${Math.round(fj.dur)} s, esperado ${Math.round(esperado)} s)`);
  }
  unlinkSync(caminho);
  renameSync(junto, caminho);
  for (const n of ['abertura.mp4', 'abertura-lista.txt', 'abertura-gancho.ass', 'abertura-cartao.ass']) { try { unlinkSync(join(pasta, n)); } catch { /* */ } }
}

// ---------------------------------------------------------------- "sem sinal" no longo (3.9.1)
// Pedido do dono (11/12): quando a live cai, entra uma tela de aviso ("SEM SINAL / Voltamos já!")
// sobre vídeos gravados; esse trecho sai do longo. Uma foto pequena a cada ~10 s (só quadros-chave:
// rápido), o Gemini aponta as fotos com a tela de aviso, as bordas de cada trecho são conferidas
// segundo a segundo e o trecho sai por emenda SEM recodificar (concat com inpoint/outpoint; o corte cai
// no quadro-chave, ~2 s de folga). Erro aqui = o longo segue inteiro, com o aviso na qualidade.
async function perguntarAviso(cfg, t, arquivos) {
  const out = [];
  for (let i = 0; i < arquivos.length; i += 300) {
    const lote = arquivos.slice(i, i + 300).map((a) => readFileSync(a));
    for (let tent = 0; ; tent++) {
      try {
        const r = await painel(cfg, `/tarefas/${t.id}/sem-sinal?n=${lote.map((b) => b.length).join(',')}`, { bruto: Buffer.concat(lote), tipo: 'application/octet-stream', prazo: 300000 });
        for (const k of r.marcados || []) out.push(i + k);
        break;
      } catch (e) {
        if (e instanceof ErroPainel && e.dados.esperar_s && tent < 5) {
          const sEsp = Math.min(Math.max(Number(e.dados.esperar_s) || 60, 20), 900);
          log(`Limite do Gemini grátis: o "sem sinal" tenta de novo em ${sEsp} s.`);
          await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `conferindo "sem sinal" · limite do Gemini, retoma em ${minutos(sEsp)}` } }).catch(() => {});
          await dorme(sEsp * 1000); continue;
        }
        throw e;
      }
    }
  }
  return out;
}
async function quadroChaveDepois(arq, t) {
  try {
    const out = await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-read_intervals', `${Math.max(0, t - 0.5)}%+6`,
      '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', arq]);
    const k = out.split(/\s+/).map(Number).filter((x) => Number.isFinite(x) && x >= t - 0.05).sort((a, b) => a - b)[0];
    return k != null ? k : t;
  } catch { return t; }
}
async function semSinalLongo(cfg, t, caminho, pasta) {
  const f = await formatoDe(caminho);
  if (!f.v || f.dur < 60) return null;
  const dir = join(pasta, 'semsinal'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: 'conferindo se a live caiu ("sem sinal")' } }).catch(() => {});
  // os tempos vêm do ffprobe (lista dos quadros-chave) com a MESMA regra do select do ffmpeg:
  // o primeiro quadro-chave de cada faixa de 10 s (ler o registro do ffmpeg perdia linhas)
  const kfs = (await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', caminho]))
    .split(/\s+/).map(Number).filter(Number.isFinite);
  const tempos = kfs.filter((x, k) => k === 0 || Math.floor(x / 10) > Math.floor(kfs[k - 1] / 10));
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-skip_frame', 'nokey', '-i', caminho,
    '-vf', "select='eq(n\\,0)+gt(floor(t/10)\\,floor(prev_t/10))',scale=256:-2", '-fps_mode', 'vfr', '-q:v', '7', join(dir, 'a-%04d.jpg')]);
  const fotos = readdirSync(dir).filter((n) => /^a-\d+\.jpg$/.test(n)).sort().map((n) => join(dir, n));
  if (!fotos.length || fotos.length !== tempos.length) throw new Error(`as fotos não bateram com os tempos (${fotos.length}/${tempos.length})`);
  const marc = new Set(await perguntarAviso(cfg, t, fotos));
  if (!marc.size) { log('Sem sinal: nenhuma tela de aviso no longo.'); return { trechos: [], total: 0 }; }
  // grupos de fotos seguidas (aceita 1 foto sem marca no meio)
  const idx = [...marc].sort((a, b) => a - b), grupos = [];
  for (const k of idx) { const g = grupos[grupos.length - 1]; if (g && k - g[1] <= 2) g[1] = k; else grupos.push([k, k]); }
  const trechos = [];
  for (const [i0, i1] of grupos) {
    let a = Math.max(0, tempos[i0] - 5), b = Math.min(f.dur, (tempos[i1 + 1] ?? f.dur));
    try {   // bordas segundo a segundo (11 fotos antes do 1º quadro marcado e 11 depois do último)
      const ja = Math.max(0, tempos[i0] - 11), jb = tempos[i1];
      const pegar = async (ss, pre) => {
        await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(ss), '-t', '11', '-i', caminho, '-vf', 'fps=1,scale=256:-2', '-q:v', '7', join(dir, pre + '-%02d.jpg')]);
        return readdirSync(dir).filter((n) => n.startsWith(pre + '-')).sort().map((n) => join(dir, n));
      };
      const fa = await pegar(ja, `b${i0}`), fb = await pegar(jb, `c${i0}`);
      const m2 = await perguntarAviso(cfg, t, [...fa, ...fb]);
      const ma = m2.filter((k) => k < fa.length), mb = m2.filter((k) => k >= fa.length).map((k) => k - fa.length);
      // o aviso começou em algum ponto do segundo anterior: recua 1 s (perder 1 s de live é melhor que mostrar o aviso)
      a = ma.length ? Math.max(0, ja + Math.min(...ma) - 1) : Math.max(0, tempos[i0] - 10);
      b = mb.length ? Math.min(f.dur, jb + Math.max(...mb) + 1) : Math.min(f.dur, jb + 1);
    } catch (e) { if (parando) throw e; log(`Sem sinal: bordas aproximadas (${e.message}).`); }
    if (b - a >= 5) trechos.push([Math.round(a * 10) / 10, Math.round(b * 10) / 10]);
  }
  const total = trechos.reduce((s2, [a, b]) => s2 + (b - a), 0);
  if (!trechos.length) return { trechos: [], total: 0 };
  if (total > f.dur * 0.5) throw new Error(`a tela de aviso pegou mais da metade do longo (${tempoExato(total)}); conferir à mão`);
  // emenda sem recodificar: as partes que ficam. A retomada só pode começar num quadro-chave: usa o
  // PRIMEIRO depois do fim do aviso (senão volta um pedacinho da tela de aviso).
  const partes = []; let ini = 0;
  for (const [a, b] of trechos) { if (a - ini > 1) partes.push([ini, a]); ini = await quadroChaveDepois(caminho, b); }
  if (f.dur - ini > 1) partes.push([ini, f.dur]);
  const q = (x) => "file '" + x.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
  const lista = join(dir, 'lista.txt');
  writeFileSync(lista, partes.map(([a, b]) => `${q(caminho)}\ninpoint ${a.toFixed(2)}\noutpoint ${b.toFixed(2)}`).join('\n') + '\n', 'utf8');
  const limpo = caminho.replace(/\.mp4$/i, '') + '.sem-aviso.mp4';
  log(`Sem sinal: tirando ${trechos.length} trecho(s) (${trechos.map(([a, b]) => tc(a) + '-' + tc(b)).join(', ')}).`);
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-map', '0', '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', limpo]);
  const fl = await formatoDe(limpo).catch(() => ({ dur: 0 }));
  const esperado = partes.reduce((s2, [a, b]) => s2 + (b - a), 0);
  if (!existsSync(limpo) || Math.abs(fl.dur - esperado) > 3 + 3 * trechos.length) {
    try { unlinkSync(limpo); } catch { /* */ }
    throw new Error(`a emenda não conferiu (${Math.round(fl.dur)} s, esperado ${Math.round(esperado)} s)`);
  }
  unlinkSync(caminho); renameSync(limpo, caminho);
  rmSync(dir, { recursive: true, force: true });
  log(`Sem sinal: ${tempoExato(total)} removidos.`);
  return { trechos, total };
}

// ---------------------------------------------------------------- marca d'água e like (3.9.2)
// Pedido do dono (11/12): a logo do canal como marca d'água no canto esquerdo, centralizada na
// altura, ~10 s a cada X min (entra com a animação Grafite e fica parada), e a animação "curte o vídeo
// e se inscreve" no canto de baixo à direita aos 25% e 65% do longo, com o "ding". Recodificar o longo
// inteiro levou horas no PC (15/11): aqui só os pedaços entre quadros-chave que têm algo por cima são
// refeitos (no mesmo formato do arquivo) e o resto é emendado sem recodificar.
async function logoParada(anim) {
  const arq = anim.replace(/\.webm$/, '-parada.png');
  if (!existsSync(arq)) await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-c:v', 'libvpx-vp9', '-ss', '1.6', '-i', anim, '-frames:v', '1', arq]);
  return arq;
}
async function marcasLongo(cfg, t, original, ed, pasta) {
  let caminho = original, f = await formatoDe(caminho);
  if (!f.v || f.dur < 90) return null;
  if (f.v.codec_name !== 'h264') throw new Error(`o vídeo veio em ${CODECS[f.v.codec_name] || f.v.codec_name} (o site não ofereceu H.264); a marca d'água só emenda em H.264`);
  if (f.a && f.a.codec_name !== 'aac') throw new Error(`o áudio veio em ${f.a.codec_name} (o site não ofereceu AAC); a marca d'água só emenda em AAC`);
  const W = f.v.width, H = f.v.height, fps = f.v.r_frame_rate || '30/1', escala = (f.v.time_base || '').split('/')[1] || '90000';
  // peças: logo animada (ou a logo parada da abertura), animação de like e o "ding"
  let anim = null, parada = null;
  if (ed.marca) {
    if (ed.animacao && ed.animacao.logo && ed.animacao.logo !== 'nenhuma') { anim = await obterAnimacao(cfg, ed.animacao.logo + '-logo'); parada = await logoParada(anim); }
    else if (ed.logo) parada = await obterLogoAbertura(cfg, ed.logo);
  }
  const like = ed.like ? await obterAnimacao(cfg, 'like-grafite') : null;
  let ding = null;
  if (like && f.a && ed.sons && ed.sons.like) { try { ding = await obterSom(cfg, 'like', ed.sons.like); } catch (e) { log(`Like: sem o som (${e.message}).`); } }
  // quando: marca a cada X min (~10 s, longe do começo e do fim); like aos 25% e 65% (4 s), sem encostar na marca
  const ev = [];
  const passo = Math.max(2, Number(ed.marca_cada_min) || 5) * 60;
  if (parada) for (let x = passo; x + 10 < f.dur - 20; x += passo) ev.push({ tipo: 'marca', t: x, d: 10 });
  if (like) for (const p of [0.25, 0.65]) {
    let x = Math.round(f.dur * p);
    while (ev.some((e) => e.tipo === 'marca' && x < e.t + e.d + 2 && x + 4 > e.t - 2)) x += 14;
    if (x + 4 < f.dur - 10) ev.push({ tipo: 'like', t: x, d: 4 });
  }
  if (!ev.length) return null;
  ev.sort((a, b) => a.t - b.t);
  await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `marca d'água e like (${ev.length})` } }).catch(() => {});
  const dir = join(pasta, 'marcas'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const q = (x) => "file '" + x.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
  // O recorte baixado costuma começar antes do quadro-chave, com uma "lista de edição" no MP4 que
  // esconde esse pedaço. A emenda só do vídeo ignora essa lista e a imagem atrasava ~0,5 s da voz:
  // antes de tudo, o arquivo é reescrito (sem recodificar, áudio e vídeo juntos) com tempos limpos.
  writeFileSync(join(dir, 'orig.txt'), q(original) + '\n', 'utf8');
  caminho = join(dir, 'norm.mp4');
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'orig.txt'), '-map', '0', '-c', 'copy', '-avoid_negative_ts', 'make_zero', caminho]);
  f = await formatoDe(caminho);
  const iniV = Number((await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', caminho])).trim()) || 0;
  // janelas entre quadros-chave
  const kfs = (await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', caminho]))
    .split(/\s+/).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const antes = (x) => kfs.filter((k) => k <= x).pop() ?? 0, depois = (x) => kfs.find((k) => k >= x) ?? f.dur;
  const jan = [];
  for (const e of ev) {
    const a = antes(e.t - 0.2), b = depois(e.t + e.d + 0.2), j = jan[jan.length - 1];
    if (j && a <= j.b + 3) { j.b = Math.max(j.b, b); j.ev.push(e); } else jan.push({ a, b, ev: [e] });
  }
  const lw = Math.round(W * 0.17 / 2) * 2, lx = Math.round(W * 0.025);
  const kw = Math.round(W * 0.30 / 2) * 2;
  // Só o VÍDEO é refeito nos pedaços e emendado; o áudio original segue inteiro (emendar áudio em
  // pedaços atrasava a imagem alguns centésimos a cada pedaço: em 40 min, boca e voz descolavam).
  const dings = [];
  for (const [n, j] of jan.entries()) {
    const ent = ['-ss', String(j.a), '-to', String(j.b), '-i', caminho];
    const ni = () => ent.filter((x) => x === '-i').length;
    let fil = `[0:v]setsar=1[b0]`, ult = 'b0', k = 0;
    for (const e of j.ev) {
      const t0 = (e.t - j.a).toFixed(2);
      if (e.tipo === 'marca') {
        if (anim) {   // entrada animada (1,6 s) e depois a logo parada até o fim, sumindo
          const i1 = ni(); ent.push('-c:v', 'libvpx-vp9', '-t', '1.6', '-i', anim);
          fil += `;[${i1}:v]scale=${lw}:-2,format=rgba,colorchannelmixer=aa=0.9,setpts=PTS+${t0}/TB[m${k}];[${ult}][m${k}]overlay=${lx}:(H-h)/2:eof_action=pass:format=auto[b${++k}]`; ult = 'b' + k;
        }
        const i2 = ni(), ini2 = anim ? 1.6 : 0, d2 = e.d - ini2;
        ent.push('-loop', '1', '-t', String(d2), '-i', parada);
        fil += `;[${i2}:v]scale=${lw}:-2,format=rgba,${anim ? '' : 'fade=t=in:st=0:d=0.4:alpha=1,'}fade=t=out:st=${(d2 - 0.5).toFixed(2)}:d=0.5:alpha=1,colorchannelmixer=aa=0.9,setpts=PTS+${(e.t - j.a + ini2).toFixed(2)}/TB[p${k}];` +
          `[${ult}][p${k}]overlay=${lx}:(H-h)/2:eof_action=pass:format=auto[b${++k}]`; ult = 'b' + k;
      } else {
        const i3 = ni(); ent.push('-c:v', 'libvpx-vp9', '-i', like);
        fil += `;[${i3}:v]scale=${kw}:-2,format=rgba,setpts=PTS+${t0}/TB[l${k}];[${ult}][l${k}]overlay=W-w-${Math.round(W * 0.03)}:H-h-${Math.round(H * 0.08)}:eof_action=pass:format=auto[b${++k}]`; ult = 'b' + k;
        if (ding) dings.push(e.t + 1.35);   // o "ding" vai no áudio inteiro, no tempo absoluto
      }
    }
    // o fps depois da sobreposição perdia o último quadro de cada pedaço (a imagem adiantava 1 quadro
    // por pedaço em relação à voz): completa repetindo o último e corta na contagem exata
    const [fn1, fd1] = String(fps).split('/').map(Number), quadros = Math.round((j.b - j.a) * fn1 / (fd1 || 1));
    fil += `;[${ult}]fps=${fps},format=yuv420p,tpad=stop_mode=clone:stop=3[v]`;
    await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...ent, '-filter_complex', fil, '-map', '[v]', '-an', '-frames:v', String(quadros),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...(PERFIS_X264[f.v.profile] ? ['-profile:v', PERFIS_X264[f.v.profile]] : []),
      '-pix_fmt', 'yuv420p', '-r', fps, '-video_track_timescale', escala, join(dir, `seg-${n}.mp4`)]);
  }
  // emenda: partes originais (sem recodificar) + os pedaços refeitos
  const linhas = []; let ini = 0;
  for (const [n, j] of jan.entries()) {
    if (j.a - ini > 0.05) linhas.push(`${q(caminho)}\ninpoint ${ini.toFixed(3)}\noutpoint ${j.a.toFixed(3)}`);
    linhas.push(q(join(dir, `seg-${n}.mp4`)));
    ini = j.b;
  }
  if (f.dur - ini > 0.05) linhas.push(`${q(caminho)}\ninpoint ${ini.toFixed(3)}`);
  writeFileSync(join(dir, 'lista.txt'), linhas.join('\n') + '\n', 'utf8');
  const novo = original.replace(/\.mp4$/i, '') + '.com-marca.mp4', soVideo = join(dir, 'video.mp4');
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'lista.txt'), '-map', '0:v', '-c', 'copy', soVideo]);
  const fv = await formatoDe(soVideo).catch(() => ({ dur: 0 }));
  // 3.12.1 (13/12, erro no corte do dono: "1845,2 s, esperado 1846,1 s"): a emenda é SÓ da imagem e
  // era comparada com a duração do arquivo, que conta o áudio - e o áudio do recorte baixado costuma
  // passar ~1 s da imagem. Agora compara imagem com imagem (a duração da faixa de vídeo do original).
  const durImagem = Number((await rodar('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', caminho])).trim()) || f.dur;
  if (Math.abs(fv.dur - durImagem) > 0.5) throw new Error(`o vídeo emendado não conferiu (${fv.dur.toFixed(1)} s de imagem, esperado ${durImagem.toFixed(1)} s)`);
  // áudio: o original inteiro (cópia) ou, com "ding", o original + os dings (recodifica só o áudio, rápido)
  let audioArgs = [];
  if (f.a && dings.length) {
    const aud = join(dir, 'audio.m4a'), fmt = `aformat=sample_rates=${f.a.sample_rate}:channel_layouts=${f.a.channel_layout || 'stereo'}`;
    const ent = ['-i', caminho]; dings.forEach(() => ent.push('-i', ding));
    const fil = `[0:a]${fmt}[a0];` + dings.map((x, q) => `[${q + 1}:a]${fmt},adelay=delays=${Math.round(x * 1000)}:all=1,volume=0.8[d${q}]`).join(';') +
      `;[a0]${dings.map((_, q) => `[d${q}]`).join('')}amix=inputs=${dings.length + 1}:normalize=0:duration=first[a]`;
    await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...ent, '-filter_complex', fil, '-map', '[a]', '-c:a', 'aac', '-b:a', '160k', '-ar', String(f.a.sample_rate), '-ac', String(f.a.channels || 2), aud]);
    audioArgs = ['-i', aud, '-map', '1:a'];
  } else if (f.a) audioArgs = ['-i', caminho, '-map', '1:a'];
  await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...(iniV > 0.001 ? ['-itsoffset', iniV.toFixed(4)] : []), '-i', soVideo, ...audioArgs.slice(0, 2), '-map', '0:v', ...audioArgs.slice(2), '-c', 'copy', '-movflags', '+faststart', novo]);
  const fn = await formatoDe(novo).catch(() => ({ dur: 0 }));
  if (!existsSync(novo) || Math.abs(fn.dur - f.dur) > 1) {
    try { unlinkSync(novo); } catch { /* */ }
    throw new Error(`a emenda não conferiu (${Math.round(fn.dur)} s, esperado ${Math.round(f.dur)} s)`);
  }
  unlinkSync(original); renameSync(novo, original);
  rmSync(dir, { recursive: true, force: true });
  const nm = ev.filter((e) => e.tipo === 'marca').length, nl = ev.filter((e) => e.tipo === 'like').length;
  log(`Marca d'água: ${nm} vez(es)${nl ? `, curta e se inscreva: ${nl}` : ''} (${jan.length} pedaço(s) refeito(s)).`);
  return (nm ? ` · marca d'água (${nm})` : '') + (nl ? ` · like (${nl})` : '');
}

// "GTA 6" -> #GTA6, "Loud Coringa" -> #LoudCoringa (sem espaço nem pontuação; acento fica)
function hashtags(tags) {
  const vistas = new Set();
  return tags.map((t) => '#' + String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}_]+/gu, ''))
    .filter((h) => h.length > 1 && !vistas.has(h.toLowerCase()) && vistas.add(h.toLowerCase())).join(' ');
}

// 2.6.1 (pedido do dono): descrição PRONTA para colar - o texto da IA sem a linha de hashtags do
// fim, e uma linha só de hashtags juntando as da descrição (primeiro) e as das tags, sem repetir e
// no máximo 8 (mais de 15 o YouTube ignora todas; ele mostra as 3 primeiras acima do título).
function descricaoPronta(desc, tags) {
  const linhas = String(desc || '').replace(/\r/g, '').split('\n');
  const daDesc = [];
  while (linhas.length && (!linhas[linhas.length - 1].trim() || /^(#[\p{L}\p{N}_]+[\s,]*)+$/u.test(linhas[linhas.length - 1].trim()))) {
    const l = linhas.pop().trim(); if (l) daDesc.unshift(...l.split(/[\s,]+/).filter(Boolean));
  }
  const vistas = new Set(), hs = [];
  // 21/11 (padrão editorial): poucas hashtags; as da descrição mandam, sem elas entram 4 das tags.
  const max = daDesc.length ? 5 : 4;
  for (const h of daDesc.length ? daDesc : hashtags(tags || []).split(' ')) {
    const k = h.toLowerCase();
    if (h.length > 1 && !vistas.has(k) && hs.length < max) { vistas.add(k); hs.push(h); }
  }
  const corpo = linhas.join('\n').trim();
  return (corpo + (hs.length ? (corpo ? '\n\n' : '') + hs.join(' ') : '')).trim();
}
// Tags para o campo do YouTube Studio: separadas por vírgula, até 500 caracteres (limite dele;
// tag com espaço conta 2 a mais pelas aspas).
function tagsStudio(tags) {
  const out = []; let n = 0;
  for (const t of tags || []) {
    const custo = t.length + (/\s/.test(t) ? 2 : 0) + (out.length ? 1 : 0);
    if (n + custo > 500) break;
    out.push(t); n += custo;
  }
  return out.join(', ');
}

// Ficha .txt ao lado do corte. 2.6.1: em cima, o bloco PARA PUBLICAR (cada parte pronta para
// copiar e colar); embaixo, o que serve na edição.
function escreverFicha(arquivo, v, c, qualidade) {
  const barra = (t) => `==================== ${t} ====================`;
  const gancho = c.gancho_inicio_s != null && c.gancho_fim_s != null
    ? `GANCHO NO CORTE: ${tc(c.gancho_inicio_s - c.inicio_s)} → ${tc(c.gancho_fim_s - c.inicio_s)}` +
      ` (no vídeo original: ${tc(c.gancho_inicio_s)} → ${tc(c.gancho_fim_s)})` : '';
  const partes = [
    // 1.9.0: corte aprovado sem baixar - os tempos para baixar por fora vêm primeiro
    c.baixar_fora ? `BAIXAR POR FORA: ${tc(c.inicio_s)} → ${tc(c.fim_s)} (${tempoExato(c.fim_s - c.inicio_s)})\nLINK: ${v.url}\n` : null,
    barra('PARA PUBLICAR (copie e cole)'), '',
    'TÍTULO', c.titulo, '',
    'DESCRIÇÃO', descricaoPronta(c.descricao, c.tags) || '(sem descrição)', '',
    'TAGS (campo "Tags" do YouTube Studio)', tagsStudio(c.tags) || '(sem tags)', '',
    barra('PARA EDITAR'), '',
    qualidade ? `QUALIDADE: ${qualidade}` : null,
    // 2.5.0: as 3 opções da IA (padrão do canal) e o porquê
    Array.isArray(c.titulos) && c.titulos.length ? 'OPÇÕES DE TÍTULO:\n' + c.titulos.map((x, k) => `  ${k + 1}. ${x}`).join('\n') +
      (c.titulo_porque ? `\n  Por quê: ${c.titulo_porque}` : '') : null,
    c.gancho ? `GANCHO: ${c.gancho}` : null,
    // 1.6.0: onde o gancho está DENTRO deste arquivo (o tempo que o Movavi mostra) e no original.
    gancho || null,
    c.thumb ? `THUMBNAIL: ${c.thumb}` : null,
    `ORIGEM: ${v.url} (${tc(c.inicio_s)} → ${tc(c.fim_s)})`,
  ];
  writeFileSync(arquivo, partes.filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n') + '\n', 'utf8');
}

async function tarefaCorte(cfg, t, pasta) {
  const v = t.video, c = t.corte;
  adotarPasta(cfg, t.pasta);
  if (!c) throw Object.assign(new Error('o corte foi apagado no painel'), { definitivo: true });
  const dia = (v.criado_em || new Date().toISOString()).slice(0, 10);
  const raiz = join(cfg.pasta, nomeSeguro(`${dia} ${v.canal ? v.canal + ' - ' : ''}${v.titulo || v.plataforma}`, 100));
  const pastaFinal = join(raiz, c.tipo === 'longo' ? 'Longos' : 'Curtos');
  const nome = `${dois(c.numero || 1)} - ${nomeSeguro(c.titulo, 70)}`;

  // 1.9.0 (18/11): corte aprovado SEM baixar (o dono baixa por fora): só a ficha .txt, com os
  // tempos para baixar e o resto (título, gancho, descrição, tags). Nada de vídeo.
  if (c.baixar_fora) {
    mkdirSync(pastaFinal, { recursive: true });
    const destino = join(pastaFinal, nome);
    // Título mudou: a ficha antiga (outro nome) sai, para não ficarem duas.
    const antiga = (String(c.arquivo_local || '').match(/^[^:]+: (.+)$/) || [])[1];
    if (antiga && antiga.endsWith('.txt') && antiga !== destino + '.txt' && existsSync(antiga)) { try { unlinkSync(antiga); } catch { /* */ } }
    escreverFicha(destino + '.txt', v, c, null);
    log(`Ficha do corte (sem baixar) gravada: ${destino}.txt`);
    return { caminho: destino + '.txt', qualidade: null, soFicha: true };
  }

  // 2.3.0 (pedido do dono): curto COM layout sai só em "Shorts" (vertical legendado + ficha). O
  // horizontal é baixado numa pasta de trabalho do mesmo disco e apagado no fim. Sem layout
  // ("Nenhum") e longo: horizontal + ficha em Curtos/Longos, sem legenda.
  const comVertical = c.tipo === 'curto' && !!c.layout;
  const pastaShorts = join(raiz, 'Shorts');
  const pastaVideo = comVertical ? join(raiz, '_baixando') : pastaFinal;
  mkdirSync(pastaVideo, { recursive: true });
  const destino = join(pastaVideo, nome);
  // Arquivo de um corte anterior com o mesmo nome (ex.: "baixar de novo") sai antes.
  const limparNome = (dir, tudo) => {
    if (!existsSync(dir)) return;
    for (const n of readdirSync(dir)) if (n.startsWith(nome + '.') && (tudo || !n.endsWith('.txt'))) rmSync(join(dir, n), { force: true });
  };
  limparNome(pastaVideo, false);

  log(`Baixando corte ${c.tipo} "${c.titulo}" (${tc(c.inicio_s)} → ${tc(c.fim_s)})`);
  const prog = progresso(cfg, t, 'baixando', c.fim_s - c.inicio_s);
  // Vigia: o tamanho do arquivo crescendo também conta como "andando" (se o formato da linha
  // de progresso mudar, o download não é derrubado à toa). Parado 10 min = derruba e a tarefa
  // volta a tentar (até 3 vezes).
  let tamanho = 0, travou = false, ultimoLog = 0;
  const vigia = setInterval(() => {
    const agora = tamanhoDe(pastaVideo, nome);
    if (agora > tamanho) { tamanho = agora; prog.avancou = Math.max(prog.avancou, Date.now()); }
    if (prog.pct === null && tamanho > 0) {
      painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `baixando · ${(tamanho / 1048576).toFixed(0)} MB` } }).catch(() => {});
    }
    if (Date.now() - ultimoLog > 60000) { ultimoLog = Date.now(); log(prog.info || `baixando · ${(tamanho / 1048576).toFixed(0)} MB`); }
    if (Date.now() - prog.avancou > PARADO_MS) { travou = true; matarFilhos(); }
  }, 20000);
  try {
    await rodarYt([
      '--no-playlist', '--no-warnings', '--newline',
      '--download-sections', `*${tc(c.inicio_s)}-${tc(c.fim_s)}`,
      // Curto: corte no quadro exato (recodifica). Longo: SEM recodificar - 15/11 o longo de
      // 35 min ficou horas recodificando no PC. Sem isso o início pode cair alguns segundos
      // antes (no quadro-chave), o que no longo não faz diferença e se acerta no Movavi.
      ...(c.tipo === 'curto' ? ['--force-keyframes-at-cuts'] : []),
      // 3.4.0: longo com abertura prefere H.264 + AAC (a abertura é emendada sem recodificar o
      // longo, e para isso ela sai no mesmo formato dele; o VP9/AV1 do YouTube não serve).
      // 3.12.0 (13/12): vale também para a marca d'água, o like e o corte do "sem sinal" (todos emendam
      // sem recodificar); antes só a abertura pedia H.264 e a marca d'água falhava igual a cada
      // "Baixar de novo" quando o site mandava VP9/AV1.
      '-f', c.tipo === 'longo' && (c.abertura || (c.edicao && (c.edicao.marca || c.edicao.like || c.edicao.sem_sinal)))
        ? 'bv*[height<=1080][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=1080][vcodec^=avc1]+ba/bv*[height<=1080]+ba/b[height<=1080]/b'
        : 'bv*[height<=1080]+ba/b[height<=1080]/b',
      '--merge-output-format', 'mp4',
      // 1.8.0: vídeo de live da Kick baixa pelo m3u8 (o link normal falha enquanto a live roda).
      '-o', destino + '.%(ext)s', v.fonte_m3u8 || v.url,
    ], { aoLer: prog.aoLer });
  } catch (e) {
    if (travou && !parando) throw new Error(`download parado há ${PARADO_MS / 60000} min sem avançar (internet ou site lento); vai tentar de novo`);
    throw e;
  } finally {
    clearInterval(vigia);
  }

  const arq = readdirSync(pastaVideo).find((n) => n.startsWith(nome + '.') && !n.endsWith('.txt') && !n.endsWith('.part'));
  if (!arq) throw new Error('o yt-dlp terminou mas o arquivo não apareceu');
  const caminho = join(pastaVideo, arq);
  const qualidade = await medirQualidade(caminho);

  if (!comVertical) {
    // 3.4.0 (04/12): longo com abertura automática (gancho + cartão), emendada sem recodificar.
    let extra = '';
    // 3.9.1 (11/12): tira do longo a tela de "sem sinal" (antes da abertura; o gancho é ajustado)
    if (c.tipo === 'longo' && c.edicao && c.edicao.sem_sinal) {
      try {
        const sobra0 = Math.min(15, Math.max(0, (await formatoDe(caminho)).dur - (c.fim_s - c.inicio_s)));
        const r = await semSinalLongo(cfg, t, caminho, pasta);
        if (r && r.trechos.length) {
          extra += ` · sem sinal removido (${r.trechos.length} trecho${r.trechos.length > 1 ? 's' : ''}, ${tempoExato(r.total)})`;
          if (c.abertura && c.abertura.gancho) {
            const gF = sobra0 + c.abertura.gancho.ini;
            if (r.trechos.some(([a, b]) => gF + c.abertura.gancho.dur > a && gF < b)) c.abertura.gancho = null;
            else c.abertura.gancho.ini -= r.trechos.filter(([, b]) => b <= gF).reduce((s2, [a, b]) => s2 + (b - a), 0);
          }
          if (c.abertura) c.abertura.sobraFixa = sobra0;
        }
      } catch (e) { if (parando) throw e; extra += ' · sem sinal: não conferido (' + String(e.message).slice(0, 110) + ')'; log(`Sem sinal: ${e.message}; o longo segue inteiro.`); }
    }
    // 3.9.2 (11/12): marca d'água de tempos em tempos e "curta e se inscreva" (só os trechos são refeitos)
    if (c.tipo === 'longo' && c.edicao && (c.edicao.marca || c.edicao.like)) {
      try { const r = await marcasLongo(cfg, t, caminho, c.edicao, pasta); if (r) extra += r; }
      catch (e) { if (parando) throw e; extra += ' · marca d\'água FALHOU: ' + String(e.message).slice(0, 130); log(`Marca d'água: ${e.message}; o longo segue sem ela.`); }
    }
    if (c.tipo === 'longo' && c.abertura) {
      try { const r = await gerarAbertura(cfg, t, caminho, c, pasta); extra += ' · com abertura' + (r ? ' (' + r + ')' : ''); log('Abertura gravada no começo do longo.'); }
      catch (e) { if (parando) throw e; extra += ' · abertura FALHOU: ' + String(e.message).slice(0, 130); log(`Abertura falhou (${e.message}); o longo fica sem ela.`); }
    }
    escreverFicha(destino + '.txt', v, c, qualidade);
    log(`Pronto: ${caminho}${qualidade ? ' · ' + qualidade : ''}${extra}`);
    return { caminho, qualidade: (qualidade || '') + extra };
  }

  // Curto com layout: legenda (Whisper, português) gravada no vertical; falhou = vertical sem ela.
  let palavras = null, avisoLeg = null;
  try {
    // 2.4.0: legenda já revisada no painel (palavras contadas do início do corte): usa essa.
    if (Array.isArray(c.legenda) && c.legenda.length) {
      const atraso = await atrasoDoAudio(caminho);
      palavras = c.legenda.map((w) => ({ p: w.p, i: Number(w.i) + atraso, f: Number(w.f) + atraso }));
      log(`Legenda do painel (${palavras.length} palavras${c.legenda_editada ? ', corrigida' : ''}).`);
    } else palavras = await palavrasDoCorte(cfg, t, caminho, pasta);
    if (!palavras.length) avisoLeg = 'sem fala para legendar';
    else log(`Legenda: ${palavras.length} palavras.`);
  } catch (e) {
    if (parando) throw e;
    avisoLeg = 'legenda FALHOU (refaça com "Baixar de novo"): ' + String(e.message).replace(/ ?O PC tenta de novo\.?/, '').slice(0, 80);
    log(`Legenda falhou (${e.message}); o vertical segue sem ela.`);
  }
  const comLeg = palavras && palavras.length ? palavras : null;

  mkdirSync(pastaShorts, { recursive: true });
  const vertical = join(pastaShorts, nome + '.mp4');
  const pastaSem = join(pastaShorts, 'sem legenda');
  const base = (qualidade ? qualidade + ' · ' : '') + 'vertical 1080x1920 (' + c.layout.nome + ')';
  // Sobras de versões antigas deste corte: .srt no Shorts (2.2.0) e a cópia "sem legenda".
  for (const velho of [join(pastaShorts, nome + '.srt'), join(pastaSem, nome + '.mp4')]) {
    if (existsSync(velho)) { try { unlinkSync(velho); } catch { /* */ } }
  }
  let logo = null, avisoLogo = '';
  if (c.layout.logo_on && c.logo) {
    try { logo = await obterLogo(cfg, c.logo); } catch (e) { avisoLogo = ' · logo FALHOU: ' + String(e.message).slice(0, 50); log(`Logo: ${e.message}; o vertical sai sem ela.`); }
  }
  let leg = null;
  if (comLeg) {
    mkdirSync(pastaSem, { recursive: true });
    writeFileSync(join(pasta, 'legenda.ass'), legendaAss(comLeg, c.layout), 'utf8');
    leg = { pasta, saidaSem: join(pastaSem, nome + '.mp4') };
  }
  const terminar = (resultado) => {
    // Vertical pronto: a ficha vai para Shorts; o horizontal (e o de versões antigas em Curtos) sai.
    escreverFicha(join(pastaShorts, nome + '.txt'), v, c, resultado.qualidade);
    limparNome(pastaVideo, true);
    limparNome(pastaFinal, true);
    try { if (!readdirSync(pastaVideo).length) rmSync(pastaVideo, { recursive: true, force: true }); } catch { /* */ }
    try { if (existsSync(pastaFinal) && !readdirSync(pastaFinal).length) rmSync(pastaFinal, { recursive: true, force: true }); } catch { /* */ }
    return resultado;
  };
  // 3.5.0: assinatura do canal (logo da abertura + título) nos primeiros ~2,5 s
  let assin = null, assinParada = null, avisoTela = '';
  if (c.assinatura && c.assinatura.titulo) {
    let lgA = null;
    if (c.assinatura.logo) { try { lgA = await obterLogoAbertura(cfg, c.assinatura.logo); } catch (e) { log(`Assinatura: ${e.message}; sai só o título.`); } }
    // a versão parada (3.5.0) fica pronta como reserva
    writeFileSync(join(pasta, 'assinatura-parada.ass'), assAssinatura(c.assinatura.titulo, c.layout, !!lgA), 'utf8');
    assinParada = { pasta, logo: lgA, ass: 'assinatura-parada.ass' };
    assin = assinParada;
    // 3.6.0: animação escolhida no painel (logo animada e/ou título com efeito)
    const an = c.assinatura.animacao || {};
    let anim = null;
    if (an.logo && an.logo !== 'nenhuma') { try { anim = await obterAnimacao(cfg, an.logo + '-logo'); } catch (e) { log(`Assinatura: ${e.message}; a logo sai parada.`); } }
    if (anim || ESTILO_TIT[an.titulo]) {
      writeFileSync(join(pasta, 'assinatura.ass'), assAssinatura(c.assinatura.titulo, c.layout, !!(anim || lgA), an.titulo, !!anim), 'utf8');
      assin = { pasta, logo: lgA, anim, ass: 'assinatura.ass' };
    }
    // 3.9.0: o pop da assinatura (só se o corte tem áudio)
    if (c.assinatura.sons && c.assinatura.sons.assinatura) {
      try {
        const fa = await formatoDe(caminho);
        if (fa.a) { const som = await obterSom(cfg, 'assinatura', c.assinatura.sons.assinatura); assin = { ...assin, som, audio: fa.a }; }
      } catch (e) { log(`Assinatura: sem o som (${e.message}).`); }
    }
  }
  // 3.11.0: frase do momento + créditos (o painel manda em c.tela)
  let tela = null;
  if (c.tela && (c.tela.texto || (c.tela.creditos || []).length)) {
    writeFileSync(join(pasta, 'tela.ass'), assTela(c.tela, c.layout, assin ? ASSIN_S : 0, c.fim_s - c.inicio_s), 'utf8');
    tela = { pasta, ass: 'tela.ass' };
  }
  try {
    try {
      await gerarVertical(cfg, t, caminho, vertical, c.layout, c.fim_s - c.inicio_s, leg, logo, assin, tela);
    } catch (e) {
      if (parando || !tela) throw e;
      // a faixa não pode custar o resto: sem ela, segue o caminho de sempre (e o aviso na qualidade)
      log(`Vertical com a frase na tela falhou (${e.message}); gerando sem ela.`);
      tela = null; avisoTela = ' · frase na tela FALHOU';
      await gerarVertical(cfg, t, caminho, vertical, c.layout, c.fim_s - c.inicio_s, leg, logo, assin);
    }
    log(`Vertical pronto (${c.layout.nome})${logo ? ', com logo' : ''}${assin ? ', com assinatura' : ''}${tela ? ', com a frase na tela' : ''}${leg ? ', legendado' : ''}: ${vertical}`);
    return terminar({ caminho: vertical, qualidade: base + (tela ? ' · frase na tela' : avisoTela) + (logo ? ' · logo' : avisoLogo) + (assin ? (assin.anim ? ' · assinatura animada' : ' · assinatura') : '') + (leg ? ' · legendado' : avisoLeg ? ' · ' + avisoLeg : '') });
  } catch (e) {
    if (parando) throw e;
    // 3.6.0: a animação não pode custar a assinatura: tenta a versão parada primeiro
    if (assin && assin !== assinParada) {
      log(`Vertical com a assinatura animada falhou (${e.message}); tentando com a logo parada.`);
      try {
        await gerarVertical(cfg, t, caminho, vertical, c.layout, c.fim_s - c.inicio_s, leg, logo, assinParada);
        return terminar({ caminho: vertical, qualidade: base + (logo ? ' · logo' : avisoLogo) + ' · assinatura (animação FALHOU)' + (leg ? ' · legendado' : avisoLeg ? ' · ' + avisoLeg : '') });
      } catch (e2) { if (parando) throw e2; e = e2; }
    }
    // 3.5.0: a assinatura não pode custar a legenda: tenta de novo sem ela primeiro
    if (assin) {
      log(`Vertical com assinatura falhou (${e.message}); gerando sem a assinatura.`);
      try {
        await gerarVertical(cfg, t, caminho, vertical, c.layout, c.fim_s - c.inicio_s, leg, logo, null);
        return terminar({ caminho: vertical, qualidade: base + (logo ? ' · logo' : avisoLogo) + ' · assinatura FALHOU' + (leg ? ' · legendado' : avisoLeg ? ' · ' + avisoLeg : '') });
      } catch (e2) { if (parando) throw e2; e = e2; }
    }
    if (leg) {
      // a legenda pode ser o problema (ffmpeg sem libass, fonte...): tenta o vertical sem ela
      log(`Vertical com legenda falhou (${e.message}); gerando sem legenda.`);
      try {
        await gerarVertical(cfg, t, caminho, vertical, c.layout, c.fim_s - c.inicio_s, null, logo);
        return terminar({ caminho: vertical, qualidade: base + ' · legenda FALHOU no vídeo: ' + String(e.message).slice(0, 60) });
      } catch (e2) { if (parando) throw e2; e = e2; }
    }
    try { unlinkSync(vertical); } catch { /* */ }
    // Vertical falhou: o horizontal não se perde - vai para Curtos, com a ficha.
    mkdirSync(pastaFinal, { recursive: true });
    const salvo = join(pastaFinal, arq);
    limparNome(pastaFinal, true);
    renameSync(caminho, salvo);
    const q = (qualidade ? qualidade + ' · ' : '') + 'vertical FALHOU: ' + String(e.message).slice(0, 80);
    escreverFicha(join(pastaFinal, nome + '.txt'), v, c, q);
    log(`Vertical falhou (${e.message}); o horizontal ficou em ${salvo}.`);
    return { caminho: salvo, qualidade: q };
  }
}

// Lê o andamento e avisa o painel a cada 15 s (isso também renova o prazo da tarefa).
// Duas fontes: "[download]  42.3% ... ETA 01:23" do yt-dlp, e - no download de TRECHO
// (--download-sections), que quem faz é o ffmpeg - o "time=00:12:34 ... speed=2.1x" dele,
// comparado com a duração do corte (durS). 15/11: o corte longo ficava horas sem % na tela,
// porque só a primeira fonte era lida.
// Devolve { aoLer, avancou, info }: `avancou` = última vez que andou (para o vigia de travado).
function progresso(cfg, t, rotulo, durS) {
  const est = { avancou: Date.now(), pct: null, info: '' };
  let ultimoEnvio = 0;
  est.aoLer = (linha) => {
    let p = null, extra = '';
    const m = linha.match(/\[download\]\s+([\d.]+)%/);
    if (m) {
      p = Number(m[1]);
      const e = linha.match(/ETA\s+([\d:]+)/);
      if (e) extra = ` · faltam ${e[1]}`;
    } else if (durS) {
      const tm = linha.match(/time=\s*(\d+):(\d\d):(\d\d)/);
      if (tm) {
        const s = Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3]);
        p = Math.min(99.9, (s / durS) * 100);
        const sp = linha.match(/speed=\s*([\d.]+)x/);
        if (sp && Number(sp[1]) > 0) extra = ` · ${sp[1]}x · faltam ~${minutos((durS - s) / Number(sp[1]))}`;
      }
    }
    if (p == null) return;
    if (est.pct === null || p > est.pct) est.avancou = Date.now();
    est.pct = p;
    est.info = `${rotulo} ${Math.floor(p)}%${extra}`;
    if (Date.now() - ultimoEnvio < 15000) return;
    ultimoEnvio = Date.now();
    painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: est.info } }).catch(() => {});
  };
  return est;
}
function minutos(s) { s = Math.max(0, Math.round(s)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.ceil(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`; }

// Interrompe o que estiver rodando (yt-dlp/ffmpeg e filhos).
function matarFilhos() {
  for (const p of filhos) {
    if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
    else { try { p.kill('SIGTERM'); } catch { /* */ } }
  }
}

// ---------------------------------------------------------------- tarefa "roteiro"
// A IA (Gemini, na nuvem) lê a transcrição e marca os cortes. O PC só pede "próximo passo"
// até acabar; cada passo é um trecho de ~45 min. Nada pesado roda aqui.
async function tarefaRoteiro(cfg, t) {
  log(`Roteiro com a IA: ${t.video.titulo || t.video.url}`);
  let esperado = 0, falhasSeguidas = 0;
  while (!parando) {
    let r;
    try {
      r = await painel(cfg, `/tarefas/${t.id}/roteiro`, { corpo: {}, prazo: 5 * 60000 });
    } catch (e) {
      if (e instanceof ErroPainel && (e.dados.perdida || e.status < 500)) throw e;
      if (++falhasSeguidas > 3) throw e;    // rede caiu: tenta mais 3 vezes antes de contar falha
      log('Painel não respondeu, tento de novo em 30 s:', e.message);
      await dorme(30000); continue;
    }
    falhasSeguidas = 0;
    if (r.erro) {
      // 3.12.2: cota DIÁRIA do Gemini (r.diario) espera a virada (até ~1 dia, conferindo a cada
      // 30 min) sem contar nas 8 h; o aviso já traz a hora em que volta.
      if (r.esperar_s && (r.diario || esperado < 8 * 3600)) {
        const s = Math.min(Math.max(Number(r.esperar_s) || 60, 20), 1800);
        if (!r.diario) esperado += s;
        // 1.8.1: o painel diz o motivo (limite do plano grátis ou Google sobrecarregado, 503).
        const aviso = r.diario ? (r.aviso || 'cota diária do Gemini acabou')
          : `${r.aviso || 'limite do Gemini grátis'}: retoma em ${s < 120 ? s + ' s' : Math.ceil(s / 60) + ' min'}`;
        log(aviso[0].toUpperCase() + aviso.slice(1) + '.');
        await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: aviso } }).catch(() => {});
        await dorme(s * 1000);
        continue;
      }
      const e = new Error(r.erro); e.definitivo = !!r.definitivo; throw e;
    }
    log(r.concluido ? `Roteiro pronto: ${r.cortes} cortes na Triagem.` : r.progresso);
    if (r.concluido) return;
  }
}

// ---------------------------------------------------------------- tarefa "quadros" (2.1.0)
// Uma foto (640 px, JPEG ~30 KB) do meio de cada curto. O yt-dlp só descobre o endereço do
// vídeo (até 720p: a foto é pequena); o ffmpeg pula direto para o segundo e tira 1 quadro.
async function tarefaQuadros(cfg, t, pasta) {
  const v = t.video, lista = t.cortes || [];
  if (t.falas && t.falas.length) await colarCortes(cfg, t, pasta);   // 3.1.0: antes da foto
  if (t.vozes && t.vozes.length) await vozesCortes(cfg, t, pasta);    // 3.7.0: quem fala (depois de colar)
  if (!lista.length) { log('Fotos: nenhum curto esperando foto.'); return; }
  log(`Fotos dos curtos (${lista.length}): ${v.titulo || v.url}`);
  const alvo = v.fonte_m3u8 || v.url;
  const endereco = ultimaLinha(await rodarYt(['-g', '--no-playlist', '--no-warnings',
    '-f', 'bv*[height<=720]/b[height<=720]/bv*/b', alvo])).trim();
  if (!/^https?:\/\//.test(endereco)) throw new Error('o yt-dlp não devolveu o endereço do vídeo para a foto');
  let feitas = 0, falhas = 0;
  for (let i = 0; i < lista.length && !parando; i++) {
    const c = lista[i], arq = join(pasta, `quadro-${c.id}.jpg`);
    try {
      // -ss ANTES do -i: pula direto (só lê o pedaço daquele segundo). Prazo de 2 min por foto.
      const relogio = setTimeout(() => matarFilhos(), 120000);
      try {
        await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(c.s), '-i', endereco,
          '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', arq]);
      } finally { clearTimeout(relogio); }
      if (!existsSync(arq)) throw new Error('o ffmpeg não gerou a foto');
      const bytes = readFileSync(arq);
      for (let tent = 0; ; tent++) {
        try {
          const r = await painel(cfg, `/tarefas/${t.id}/quadro?corte=${c.id}&s=${c.s}&progresso=${encodeURIComponent(`fotos ${i + 1}/${lista.length}`)}`,
            { bruto: bytes, tipo: 'image/jpeg', prazo: 120000 });
          feitas++;
          log(`Foto ${i + 1}/${lista.length} (${tc(c.s)}): ${r.cena ? NOMES_CENA[r.cena] + ' ' + r.confianca + '%' : 'sem cena' + (r.aviso ? ' (' + r.aviso + ')' : '')}${r.layout_trocado ? ' · layout trocado' : ''}`);
          if (c.extras && c.extras.length === 2) await fotosExtras(cfg, t, pasta, endereco, c, i, lista.length);
          break;
        } catch (e) {
          if (e instanceof ErroPainel && e.dados.perdida) throw e;
          if (e instanceof ErroPainel && e.dados.pular) { log(`Foto ${i + 1}: ${e.message} (pulando)`); break; }
          if (e instanceof ErroPainel && e.dados.esperar_s && tent < 6) {
            const sEsp = Math.min(Math.max(Number(e.dados.esperar_s) || 60, 20), 900);
            log(`Limite do Gemini grátis: tento a foto ${i + 1} de novo em ${sEsp} s.`);
            await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `fotos ${i + 1}/${lista.length} · limite do Gemini, retoma em ${minutos(sEsp)}` } }).catch(() => {});
            await dorme(sEsp * 1000); continue;
          }
          throw e;
        }
      }
    } catch (e) {
      if (parando || (e instanceof ErroPainel && e.dados.perdida)) throw e;
      falhas++;
      log(`Foto ${i + 1}/${lista.length} falhou: ${e.message}`);
    }
  }
  if (!feitas && falhas) throw new Error(`nenhuma foto saiu (${falhas} falhas); vai tentar de novo`);
  log(`Fotos prontas: ${feitas} de ${lista.length}${falhas ? ` (${falhas} falharam)` : ''}.`);
}
// 3.3.0 (29/11): mais 2 fotos (perto do começo e do fim do curto) para o painel ver se a cena
// troca dentro do corte (aviso no cartão). Coladas num envio só; falhar aqui não atrapalha a foto
// principal nem as próximas (só fica sem o aviso).
async function fotosExtras(cfg, t, pasta, endereco, c, i, total) {
  try {
    const bytes = [];
    for (const [k, s] of c.extras.entries()) {
      const arq = join(pasta, `quadro-${c.id}-${k}.jpg`);
      const relogio = setTimeout(() => matarFilhos(), 120000);
      try {
        await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(s), '-i', endereco,
          '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', arq]);
      } finally { clearTimeout(relogio); }
      if (!existsSync(arq)) throw new Error('o ffmpeg não gerou a foto extra');
      bytes.push(readFileSync(arq));
    }
    const corpo = Buffer.concat(bytes);
    for (let tent = 0; ; tent++) {
      try {
        const r = await painel(cfg, `/tarefas/${t.id}/quadro-extra?corte=${c.id}&s1=${c.extras[0]}&s2=${c.extras[1]}&n1=${bytes[0].length}`,
          { bruto: corpo, tipo: 'application/octet-stream', prazo: 120000 });
        if (r.conferido) log(`Foto ${i + 1}/${total}: começo e fim ${r.troca ? '· ⚠ A CENA MUDA dentro do corte (' + r.cenas.filter(Boolean).map((x) => NOMES_CENA[x]).join(' / ') + ')' : 'com a mesma cena'}`);
        return;
      } catch (e) {
        if (e instanceof ErroPainel && (e.dados.perdida || e.dados.pular)) throw e;
        if (e instanceof ErroPainel && e.dados.esperar_s && tent < 6) {
          const sEsp = Math.min(Math.max(Number(e.dados.esperar_s) || 60, 20), 900);
          log(`Limite do Gemini grátis: confiro o começo e o fim da foto ${i + 1} de novo em ${sEsp} s.`);
          await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `fotos ${i + 1}/${total} · limite do Gemini, retoma em ${minutos(sEsp)}` } }).catch(() => {});
          await dorme(sEsp * 1000); continue;
        }
        throw e;
      }
    }
  } catch (e) {
    if (parando || (e instanceof ErroPainel && e.dados.perdida)) throw e;
    log(`Foto ${i + 1}/${total}: sem a conferência de troca de cena (${e.message}).`);
  }
}

// 3.1.0 (27/11): corte colado na fala. A IA marca pelos blocos de ~10 s do texto e o curto pode
// começar ou terminar no meio de uma frase. Para cada curto novo, ~8 s de áudio em volta do começo
// e ~9 s em volta do fim, juntos num arquivo só (1 s de silêncio no meio) -> painel -> Whisper. O
// painel decide o ajuste (só estica até o início/fim da frase; nunca encurta).
async function colarCortes(cfg, t, pasta) {
  const v = t.video, lista = t.falas;
  log(`Colando ${lista.length} curto(s) na fala (começo e fim no limite da frase)…`);
  let endereco;
  try {
    endereco = ultimaLinha(await rodarYt(['-g', '--no-playlist', '--no-warnings', '-f', 'ba/b[height<=480]/b', v.fonte_m3u8 || v.url])).trim();
  } catch (e) { if (parando) throw e; log(`Fala: sem o endereço do áudio (${e.message}); os curtos ficam como a IA marcou.`); return; }
  if (!/^https?:\/\//.test(endereco)) return;
  let ajustados = 0;
  for (let i = 0; i < lista.length && !parando; i++) {
    const c = lista[i];
    const a0 = Math.max(0, c.inicio_s - 6), la = c.inicio_s + 2 - a0, b0 = Math.max(c.fim_s - 2, c.inicio_s + 2), lb = 9;
    const arq = join(pasta, `fala-${c.id}.ogg`);
    const faixa = (n, d) => `[${n}:a]aresample=16000,aformat=channel_layouts=mono,${FILTRO_VOZ},apad=whole_dur=${d},atrim=0:${d}`;
    const relogio = setTimeout(() => matarFilhos(), 120000);
    try {
      await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
        '-ss', String(a0), '-t', String(la), '-i', endereco, '-ss', String(b0), '-t', String(lb), '-i', endereco,
        '-f', 'lavfi', '-t', '1', '-i', 'anullsrc=r=16000:cl=mono',
        '-filter_complex', `${faixa(0, la)}[x];[2:a]anull[s];${faixa(1, lb)}[y];[x][s][y]concat=n=3:v=0:a=1[o]`,
        '-map', '[o]', '-c:a', 'libopus', '-b:a', '24k', arq]);
    } catch (e) {
      if (parando) throw e;
      log(`Fala ${i + 1}/${lista.length}: o áudio não saiu (${e.message}).`); continue;
    } finally { clearTimeout(relogio); }
    for (let tent = 0; tent < 4; tent++) {
      try {
        const r = await painel(cfg, `/tarefas/${t.id}/fala?corte=${c.id}&ini=${c.inicio_s}&fim=${c.fim_s}&a=${a0}&la=${la}&b=${b0}`,
          { bruto: readFileSync(arq), tipo: 'audio/ogg', prazo: 120000 });
        if (r.mudou) {
          ajustados++; log(`Fala ${i + 1}/${lista.length}: ${tc(c.inicio_s)}-${tc(c.fim_s)} -> ${tc(r.inicio_s)}-${tc(r.fim_s)}.`);
          // 3.7.0: o "quem fala" usa o tempo novo
          for (const x of t.vozes || []) if (x.id === c.id) { x.inicio_s = r.inicio_s; x.fim_s = r.fim_s; }
        }
        break;
      } catch (e) {
        if (e instanceof ErroPainel && e.dados.perdida) throw e;
        const esp = e instanceof ErroPainel && Number(e.dados.esperar_s);
        if (esp && esp <= 600 && tent < 3) { log(`Limite da Groq: ajuste da fala tenta de novo em ${minutos(esp)}.`); await dorme(esp * 1000); continue; }
        log(`Fala ${i + 1}/${lista.length}: ${e.message} (fica como a IA marcou).`); break;
      }
    }
    try { unlinkSync(arq); } catch { /* */ }
  }
  log(`Fala: ${ajustados} de ${lista.length} curto(s) ajustado(s) para não cortar no meio da frase.`);
}
// 3.7.0 (10/12): quem fala. Para cada curto novo, o áudio do trecho inteiro (mp3 mono 32k, ~0,25 MB
// por minuto) vai ao painel, que pede ao Gemini para separar as vozes (o criador e os outros) e refaz
// os textos sabendo quem disse o quê. Falhar aqui não atrapalha as fotos nem o resto.
async function vozesCortes(cfg, t, pasta) {
  const v = t.video, lista = t.vozes;
  log(`Quem fala: separando as vozes de ${lista.length} curto(s)…`);
  let endereco;
  try {
    endereco = ultimaLinha(await rodarYt(['-g', '--no-playlist', '--no-warnings', '-f', 'ba/b[height<=480]/b', v.fonte_m3u8 || v.url])).trim();
  } catch (e) { if (parando) throw e; log(`Quem fala: sem o endereço do áudio (${e.message}).`); return; }
  if (!/^https?:\/\//.test(endereco)) return;
  let feitos = 0;
  for (let i = 0; i < lista.length && !parando; i++) {
    const c = lista[i], arq = join(pasta, `vozes-${c.id}.mp3`);
    const relogio = setTimeout(() => matarFilhos(), 180000);
    try {
      await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(c.inicio_s), '-t', String(c.fim_s - c.inicio_s), '-i', endereco,
        '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k', arq]);
    } catch (e) {
      if (parando) throw e;
      log(`Quem fala ${i + 1}/${lista.length}: o áudio não saiu (${e.message}).`); continue;
    } finally { clearTimeout(relogio); }
    for (let tent = 0; tent < 6; tent++) {
      try {
        const r = await painel(cfg, `/tarefas/${t.id}/vozes?corte=${c.id}&ini=${c.inicio_s}&fim=${c.fim_s}`, { bruto: readFileSync(arq), tipo: 'audio/mpeg', prazo: 180000 });
        if (r.vozes) { feitos++; log(`Quem fala ${i + 1}/${lista.length}: ${r.vozes.join(', ')}${r.refeito ? ' · textos refeitos' : ''}.`); }
        break;
      } catch (e) {
        if (e instanceof ErroPainel && e.dados.perdida) throw e;
        if (e instanceof ErroPainel && e.dados.esperar_s && tent < 5) {
          const sEsp = Math.min(Math.max(Number(e.dados.esperar_s) || 60, 20), 900);
          log(`Limite do Gemini grátis: quem fala ${i + 1} tenta de novo em ${sEsp} s.`);
          await painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `quem fala ${i + 1}/${lista.length} · limite do Gemini, retoma em ${minutos(sEsp)}` } }).catch(() => {});
          await dorme(sEsp * 1000); continue;
        }
        log(`Quem fala ${i + 1}/${lista.length}: ${e.message}.`); break;
      }
    }
    try { unlinkSync(arq); } catch { /* */ }
  }
  log(`Quem fala: ${feitos} de ${lista.length} curto(s) separados.`);
}
const NOMES_CENA = { fullcam: 'Full cam', jogo_webcam: 'Jogo com webcam', jogo: 'Só o jogo' };

// ---------------------------------------------------------------- tarefa "legenda" (2.4.0)
// O dono quer ler e corrigir a legenda ANTES de aprovar. Só o áudio do trecho do curto: o
// yt-dlp acha o endereço (áudio, ou o vídeo mais leve se não houver áudio separado) e o ffmpeg
// pula direto para o início e grava só aquele pedaço, leve (~180 KB por minuto).
async function tarefaLegenda(cfg, t, pasta) {
  const v = t.video, c = t.corte;
  if (!c) throw Object.assign(new Error('o corte foi apagado no painel'), { definitivo: true });
  log(`Legenda para revisar: "${c.titulo}" (${tc(c.inicio_s)} → ${tc(c.fim_s)})`);
  const alvo = v.fonte_m3u8 || v.url;
  const endereco = ultimaLinha(await rodarYt(['-g', '--no-playlist', '--no-warnings',
    '-f', 'ba/b[height<=480]/b', alvo])).trim();
  if (!/^https?:\/\//.test(endereco)) throw new Error('o yt-dlp não devolveu o endereço do áudio');
  const audio = join(pasta, 'legenda.ogg');
  const relogio = setTimeout(() => matarFilhos(), 5 * 60000);
  try {
    await rodar('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(c.inicio_s), '-i', endereco,
      '-t', String(c.fim_s - c.inicio_s), '-vn', '-af', FILTRO_VOZ, '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '24k', audio]);
  } finally { clearTimeout(relogio); }
  if (!existsSync(audio)) throw new Error('o ffmpeg não gerou o áudio do trecho');
  const palavras = await transcreverCompleto(cfg, t, audio, pasta);
  log(`Legenda pronta para revisar: ${palavras.length} palavras.`);
}

// ---------------------------------------------------------------- YouTube (3.0.0, 24/11/2026)
// Envio dos Shorts direto para o canal do dono (YouTube Data API v3, grátis). Tudo aqui no PC:
//   - youtube-cliente.json: o "ID do cliente OAuth" (tipo App para computador) que o dono baixou
//     do Google Cloud DIRETO neste PC. Nunca vai para o painel.
//   - youtube-token.dat: o acesso ao canal, guardado protegido pelo Windows (DPAPI: só o usuário
//     do Windows que conectou consegue ler). Nunca vai para o painel.
//   - youtube-envios.json: registro local de cada envio (ID do vídeo, sessão de retomada). É ele
//     que impede subir o mesmo Short duas vezes se o painel não receber a resposta.
// Falha de rede retoma de onde parou; cota esgotada ou acesso vencido pausam SÓ os envios.
const ARQ_YT_CLIENTE = join(AQUI, 'youtube-cliente.json');
const ARQ_YT_TOKEN = join(AQUI, 'youtube-token.dat');
const ARQ_YT_ENVIOS = join(AQUI, 'youtube-envios.json');
const YT_ESCOPOS = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';
const YT_API = process.env.CORTEX_YT_API || 'https://www.googleapis.com';            // trocável só para teste
const YT_TOKEN_URL = process.env.CORTEX_YT_TOKEN || 'https://oauth2.googleapis.com/token';
const YT_PEDACO = 8 * 1024 * 1024;     // múltiplo de 256 KB (exigência do envio em partes)
let ytToken = null;                    // { acesso, expira } em memória
let ytConta = null;                    // o que está no youtube-token.dat (lido uma vez)
let ytPausaAte = 0, ytAviso = null, ytTokenMtime = 0;
let pedirOi = false;                   // conta ao painel já na próxima volta (pausa, reconexão)

class ErroYT extends Error {
  constructor(tipo, msg) { super(msg); this.tipo = tipo; this.definitivo = tipo === 'definitivo'; }
}

function protegerTexto(txt) {
  if (!WIN) return Buffer.from(txt, 'utf8').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -AssemblyName System.Security; $b = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); " +
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b, $null, 'CurrentUser'))"],
  { input: txt, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('não consegui proteger o acesso com o Windows: ' + (r.stderr || '').trim().slice(0, 200));
  return 'dpapi:' + r.stdout.trim();
}
function abrirTexto(dado) {
  if (!dado.startsWith('dpapi:')) return Buffer.from(dado, 'base64').toString('utf8');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -AssemblyName System.Security; $b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b, $null, 'CurrentUser'))"],
  { input: dado.slice(6), encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('não consegui abrir o acesso guardado (foi conectado por outro usuário do Windows?)');
  return r.stdout;
}

function lerContaYT() {
  if (!existsSync(ARQ_YT_TOKEN)) { ytConta = null; return null; }
  const m = statSync(ARQ_YT_TOKEN).mtimeMs;
  if (ytConta && m === ytTokenMtime) return ytConta;
  try { ytConta = JSON.parse(abrirTexto(readFileSync(ARQ_YT_TOKEN, 'utf8').trim())); } catch (e) { log('YouTube:', e.message); ytConta = null; }
  // Arquivo novo (reconectou): sai da pausa por acesso vencido.
  if (ytTokenMtime && m !== ytTokenMtime && ytPausaAte === Infinity) { ytPausaAte = 0; ytAviso = null; pedirOi = true; }
  ytTokenMtime = m; ytToken = null;
  return ytConta;
}
function ytPronto() { return !!lerContaYT() && Date.now() >= ytPausaAte; }
function estadoYT() {
  const c = lerContaYT();
  if (ytPausaAte && Date.now() >= ytPausaAte && ytPausaAte !== Infinity) { ytPausaAte = 0; ytAviso = null; }
  return { canal: c ? c.canal : null, aviso: c ? ytAviso : null };
}

function lerCliente() {
  let arq = existsSync(ARQ_YT_CLIENTE) ? ARQ_YT_CLIENTE : null;
  if (!arq) {   // o Google baixa como client_secret_....json: aceito com esse nome também
    const n = readdirSync(AQUI).find((x) => /^client_secret.*\.json$/i.test(x));
    if (n) arq = join(AQUI, n);
  }
  if (!arq) return null;
  try {
    const j = JSON.parse(readFileSync(arq, 'utf8'));
    const c = j.installed || j.web || j;
    return c.client_id && c.client_secret ? { id: c.client_id, segredo: c.client_secret } : null;
  } catch { return null; }
}

async function pedirToken(campos) {
  const r = await fetch(YT_TOKEN_URL, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(campos).toString(), signal: AbortSignal.timeout(60000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === 'invalid_grant' || j.error === 'invalid_client' || j.error === 'unauthorized_client') {
      throw new ErroYT('auth', 'O acesso ao YouTube venceu ou foi revogado. No PC, rode: node cortex-agente.mjs youtube');
    }
    throw new ErroYT('rede', `o Google recusou o acesso (${j.error || r.status})`);
  }
  return j;
}

async function acessoYT(forcar) {
  const conta = lerContaYT();
  if (!conta) throw new ErroYT('auth', 'Este PC não está conectado ao YouTube. Rode: node cortex-agente.mjs youtube');
  if (!forcar && ytToken && ytToken.expira - Date.now() > 120000) return ytToken.acesso;
  const cli = lerCliente();
  if (!cli) throw new ErroYT('auth', 'Falta o youtube-cliente.json na pasta do agente (baixe do Google Cloud de novo).');
  const j = await pedirToken({ client_id: cli.id, client_secret: cli.segredo, refresh_token: conta.refresh, grant_type: 'refresh_token' });
  ytToken = { acesso: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return ytToken.acesso;
}

// Meia-noite no horário do Pacífico: quando a cota diária do YouTube renova.
function renovaCotaYT() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const passou = (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second);
  return Date.now() + (24 * 3600 - passou) * 1000 + 5 * 60000;
}

// Conectar (uma vez): login no navegador, a resposta volta para este próprio PC (127.0.0.1),
// com PKCE. Sem servidor externo e sem copiar código à mão.
async function conectarYoutube() {
  const cli = lerCliente();
  if (!cli) {
    console.log('Falta o arquivo do Google nesta pasta:', AQUI);
    console.log('No Google Cloud: Credenciais > ID do cliente OAuth (tipo "App para computador") > baixar JSON.');
    console.log('Salve aqui com o nome youtube-cliente.json e rode de novo.');
    process.exit(1);
  }
  const { createServer } = await import('node:http');
  const { randomBytes, createHash } = await import('node:crypto');
  const b64 = (b) => b.toString('base64url');
  const verificador = b64(randomBytes(48)), estadoOk = b64(randomBytes(16));
  const servidor = createServer();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const retorno = `http://127.0.0.1:${servidor.address().port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: cli.id, redirect_uri: retorno, response_type: 'code', scope: YT_ESCOPOS, access_type: 'offline', prompt: 'consent',
    code_challenge: b64(createHash('sha256').update(verificador).digest()), code_challenge_method: 'S256', state: estadoOk,
  });
  const codigo = new Promise((ok, falha) => {
    const prazo = setTimeout(() => falha(new Error('passaram 5 min sem o login; rode de novo')), 5 * 60000);
    servidor.on('request', (req, res) => {
      const q = new URL(req.url, retorno).searchParams;
      if (!q.get('code') && !q.get('error')) { res.writeHead(404); res.end(); return; }
      const certo = q.get('state') === estadoOk && q.get('code');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<meta charset="utf-8"><body style="font:16px system-ui;padding:2rem;background:#0d0e11;color:#eee">` +
        (certo ? '<h2>Pronto: YouTube conectado ao Cortex.</h2><p>Pode fechar esta aba e voltar à janela do agente.</p>'
               : '<h2>Não deu certo.</h2><p>Volte à janela do agente para ver o motivo.</p>') + '</body>');
      clearTimeout(prazo);
      if (certo) ok(q.get('code')); else falha(new Error(q.get('error') === 'access_denied' ? 'você recusou o acesso na tela do Google' : 'resposta do Google não confere'));
    });
  });
  console.log('Abrindo o navegador para entrar na conta do Google do canal…');
  console.log('Se não abrir, copie este endereço no navegador:\n' + url + '\n');
  if (WIN) spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  try {
    const code = await codigo;
    const tk = await pedirToken({ code, client_id: cli.id, client_secret: cli.segredo, redirect_uri: retorno, grant_type: 'authorization_code', code_verifier: verificador });
    if (!tk.refresh_token) throw new Error('o Google não devolveu o acesso permanente; em myaccount.google.com > Segurança > Apps com acesso, remova o Cortex e rode de novo');
    const r = await fetch(YT_API + '/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: 'Bearer ' + tk.access_token }, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    const canal = j.items && j.items[0];
    if (!canal) throw new Error('essa conta do Google não tem canal no YouTube (escolha o canal certo na tela do Google)');
    writeFileSync(ARQ_YT_TOKEN, protegerTexto(JSON.stringify({ refresh: tk.refresh_token, canal: canal.snippet.title, canal_id: canal.id, em: new Date().toISOString() })), { mode: 0o600 });
    console.log(`\nConectado ao canal "${canal.snippet.title}".`);
    console.log('O acesso ficou guardado só neste PC (protegido pelo Windows). O painel só fica sabendo o nome do canal.');
    const cfg = lerConfig();
    if (cfg) await painel(cfg, '/oi', { corpo: { versao: VERSAO, youtube: { canal: canal.snippet.title, aviso: null } } }).catch(() => {});
  } finally { servidor.close(); }
}

async function desconectarYoutube() {
  const conta = lerContaYT();
  if (!conta) { console.log('Este PC não está conectado ao YouTube.'); return; }
  // Revoga no Google também (o acesso deixa de valer em qualquer lugar).
  await fetch('https://oauth2.googleapis.com/revoke?' + new URLSearchParams({ token: conta.refresh }), { method: 'POST', signal: AbortSignal.timeout(30000) }).catch(() => {});
  unlinkSync(ARQ_YT_TOKEN);
  const cfg = lerConfig();
  if (cfg) await painel(cfg, '/oi', { corpo: { versao: VERSAO, youtube: { canal: null, aviso: null } } }).catch(() => {});
  console.log(`Desconectado do canal "${conta.canal}". O registro dos envios (youtube-envios.json) continua aqui.`);
}

function lerEnvios() { try { return JSON.parse(readFileSync(ARQ_YT_ENVIOS, 'utf8')); } catch { return {}; } }
function gravarEnvio(corteId, dados) {
  const todos = lerEnvios();
  todos[corteId] = { ...(todos[corteId] || {}), ...dados };
  writeFileSync(ARQ_YT_ENVIOS + '.novo', JSON.stringify(todos, null, 1));
  renameSync(ARQ_YT_ENVIOS + '.novo', ARQ_YT_ENVIOS);
}

// Envios que subiram mas o painel não ficou sabendo (tarefa venceu, painel fora): avisa agora.
async function sincronizarEnvios(cfg) {
  const todos = lerEnvios();
  for (const [corteId, e] of Object.entries(todos)) {
    if (!e.video || e.avisado) continue;
    try {
      await painel(cfg, '/youtube/registrar', { corpo: { corte_id: Number(corteId), youtube_id: e.video } });
      gravarEnvio(corteId, { avisado: true });
      log(`YouTube: o painel ficou sabendo do envio do corte ${corteId} (${e.video}).`);
    } catch (err) { if (!(err instanceof ErroPainel) || err.status >= 500) return; gravarEnvio(corteId, { avisado: true }); }
  }
}

// Erro da API do YouTube -> o que fazer (cota: pausa; acesso: pausa até reconectar; texto: definitivo).
async function erroDaApi(r) {
  const j = await r.json().catch(() => ({}));
  const motivo = (j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || (j.error && j.error.status) || '';
  const msg = (j.error && j.error.message) || `YouTube respondeu ${r.status}`;
  if (/quotaExceeded|uploadLimitExceeded|dailyLimitExceeded/i.test(motivo)) return new ErroYT('cota', 'cota diária de envios do YouTube esgotada');
  if (r.status === 401) return new ErroYT('auth', 'o YouTube recusou o acesso deste PC: rode node cortex-agente.mjs youtube');
  if (r.status === 429 || r.status >= 500 || /rateLimitExceeded|backendError/i.test(motivo)) return new ErroYT('rede', `YouTube ocupado (${motivo || r.status})`);
  if (/youtubeSignupRequired|forbidden|insufficientPermissions/i.test(motivo)) return new ErroYT('auth', `o YouTube recusou o envio para este canal (${motivo}): rode node cortex-agente.mjs youtube`);
  return new ErroYT('definitivo', `o YouTube recusou o vídeo: ${msg} (${motivo || r.status})`);
}

async function ytFetch(url, init, tentouAcesso) {
  let r;
  try {
    r = await fetch(url, { ...init, headers: { ...init.headers, authorization: 'Bearer ' + await acessoYT() }, signal: AbortSignal.timeout(5 * 60000) });
  } catch (e) {
    if (e instanceof ErroYT) throw e;
    throw new ErroYT('rede', 'sem conexão com o YouTube (' + (e.cause && e.cause.code || e.message) + ')');
  }
  if (r.status === 401 && !tentouAcesso) { await acessoYT(true); return ytFetch(url, init, true); }
  return r;
}

async function enviarYoutube(cfg, t) {
  const e = t.envio, c = t.corte;
  if (!e || !c) throw new ErroYT('definitivo', 'tarefa de envio sem os dados do Short');
  const chave = String(c.id);
  const concluir = async (video) => {
    gravarEnvio(chave, { video, em: new Date().toISOString(), sessao: null });
    await painel(cfg, `/tarefas/${t.id}/concluir`, { corpo: { youtube_id: video } });
    gravarEnvio(chave, { avisado: true });
    log(`YouTube: ${t.corte && t.corte.tipo === 'longo' ? 'longo' : 'Short'} enviado (${e.privacidade}): https://youtu.be/${video}`);
  };
  if (e.ja_enviado) return concluir(e.ja_enviado);
  const reg = lerEnvios()[chave] || {};
  if (reg.video && !(e.ignorar || []).includes(reg.video)) {
    log(`YouTube: este Short já tinha subido (${reg.video}); só aviso o painel.`);
    return concluir(reg.video);
  }
  if (!e.arquivo || !existsSync(e.arquivo)) throw new ErroYT('definitivo', `o arquivo do Short não está mais em ${e.arquivo || '(sem caminho)'}: foi movido ou apagado. Use "Baixar de novo"`);
  const st = statSync(e.arquivo), tamanho = st.size;
  if (tamanho < 1000) throw new ErroYT('definitivo', 'o arquivo do Short está vazio');

  // Sessão de envio (vale ~1 semana): reaproveita se o arquivo é o mesmo; senão abre outra.
  let sessao = reg.sessao && reg.tamanho === tamanho && reg.mtime === st.mtimeMs && Date.now() - Date.parse(reg.sessao_em || 0) < 5 * 86400000 ? reg.sessao : null;
  const abrirSessao = async () => {
    const r = await ytFetch(YT_API + '/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(tamanho), 'x-upload-content-type': 'video/mp4' },
      body: JSON.stringify({
        snippet: { title: e.titulo, description: e.descricao, tags: e.tags, categoryId: '20', defaultLanguage: 'pt-BR', defaultAudioLanguage: 'pt-BR' },
        // 3.8.0 (11/12): agendado = privado com publishAt (o YouTube publica sozinho na hora marcada);
        // se o envio atrasou e a hora já passou, publica 15 min depois de subir
        status: e.publicar_em
          ? { privacyStatus: 'private', publishAt: new Date(Math.max(Date.parse(e.publicar_em), Date.now() + 15 * 60000)).toISOString(), selfDeclaredMadeForKids: false, embeddable: true }
          : { privacyStatus: e.privacidade || 'private', selfDeclaredMadeForKids: false, embeddable: true },
      }),
    });
    if (!r.ok) throw await erroDaApi(r);
    const loc = r.headers.get('location');
    if (!loc) throw new ErroYT('rede', 'o YouTube não abriu a sessão de envio');
    gravarEnvio(chave, { sessao: loc, sessao_em: new Date().toISOString(), tamanho, mtime: st.mtimeMs });
    return loc;
  };
  // Onde o envio parou: 308 + Range = continuar daí; 200/201 = já terminou.
  const conferir = async () => {
    const r = await ytFetch(sessao, { method: 'PUT', headers: { 'content-range': `bytes */${tamanho}` }, body: Buffer.alloc(0) });
    if (r.status === 200 || r.status === 201) return { video: (await r.json()).id };
    if (r.status === 308) { const m = (r.headers.get('range') || '').match(/bytes=0-(\d+)/); return { de: m ? Number(m[1]) + 1 : 0 }; }
    if (r.status === 404 || r.status === 410) return { velha: true };
    throw await erroDaApi(r);
  };

  const { openSync, readSync, closeSync } = await import('node:fs');
  const fd = openSync(e.arquivo, 'r');
  let falhas = 0, de = 0, ultimoAviso = 0;
  try {
    for (;;) {
      if (parando) throw new Error('desligando');
      try {
        if (!sessao) { sessao = await abrirSessao(); de = 0; }
        else {
          const s = await conferir();
          if (s.video) return await concluir(s.video);
          if (s.velha) { sessao = null; continue; }
          de = s.de;
        }
        while (de < tamanho) {
          if (parando) throw new Error('desligando');
          const n = Math.min(YT_PEDACO, tamanho - de), buf = Buffer.alloc(n);
          readSync(fd, buf, 0, n, de);
          const r = await ytFetch(sessao, { method: 'PUT', headers: { 'content-range': `bytes ${de}-${de + n - 1}/${tamanho}` }, body: buf });
          if (r.status === 200 || r.status === 201) {
            const j = await r.json().catch(() => ({}));
            if (!j.id) throw new ErroYT('rede', 'o YouTube terminou o envio mas não mandou o ID');
            return await concluir(j.id);
          }
          if (r.status !== 308) throw await erroDaApi(r);
          const m = (r.headers.get('range') || '').match(/bytes=0-(\d+)/);
          de = m ? Number(m[1]) + 1 : 0;
          falhas = 0;
          if (Date.now() - ultimoAviso > 10000) {
            ultimoAviso = Date.now();
            painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: { progresso: `enviando ao YouTube ${Math.floor(de / tamanho * 100)}%` } }).catch(() => {});
          }
        }
        // Mandou tudo sem resposta final: confere na volta.
      } catch (err) {
        if (!(err instanceof ErroYT) || err.tipo !== 'rede' || ++falhas > 6) throw err;
        const espera = Math.min(60, 2 ** falhas) * 1000;
        log(`YouTube: ${err.message}; retomo de onde parou em ${espera / 1000}s (tentativa ${falhas} de 6).`);
        await dorme(espera);
      }
    }
  } finally { closeSync(fd); }
}

// ---------------------------------------------------------------- laço principal
async function executar(cfg, t, emEspera) {
  const pasta = join(tmpdir(), 'cortex-' + t.id + '-' + Date.now());
  mkdirSync(pasta, { recursive: true });
  atual = { cfg, tarefa: t, pasta, emEspera };
  // Sinal de vida a cada 1 min enquanto a tarefa roda: renova o prazo e mantém o PC "online"
  // na tela (15/11: com 5 min, a tela mostrava "offline" no meio de um download longo).
  const vivo = setInterval(() => painel(cfg, `/tarefas/${t.id}/prorrogar`, { corpo: {} }).catch(() => {}), 60000);
  try {
    if (t.tipo === 'texto') await tarefaTexto(cfg, t, pasta);
    else if (t.tipo === 'roteiro') await tarefaRoteiro(cfg, t);
    else if (t.tipo === 'enviar_youtube') await enviarYoutube(cfg, t);    // conclui lá dentro (registro local primeiro)
    else if (t.tipo === 'legenda') {
      await tarefaLegenda(cfg, t, pasta);
      await painel(cfg, `/tarefas/${t.id}/concluir`, { corpo: {} });
    } else if (t.tipo === 'quadros') {
      await tarefaQuadros(cfg, t, pasta);
      await painel(cfg, `/tarefas/${t.id}/concluir`, { corpo: {} });
    } else {
      const { caminho, qualidade, soFicha } = await tarefaCorte(cfg, t, pasta);
      await painel(cfg, `/tarefas/${t.id}/concluir`, { corpo: { arquivo_local: caminho, qualidade, so_ficha: !!soFicha } });
    }
  } catch (e) {
    if (parando) return;    // interrompida pelo "desligar": quem devolve a tarefa é parar()
    if (e instanceof ErroPainel && e.dados.perdida) { log('A tarefa saiu deste PC (cancelada ou venceu o prazo).'); return; }
    // 3.0.0: cota esgotada ou acesso vencido pausam SÓ os envios ao YouTube; o Short volta para a
    // fila (sem contar falha) e o resto do trabalho do PC segue normal.
    if (e instanceof ErroYT && (e.tipo === 'cota' || e.tipo === 'auth')) {
      if (e.tipo === 'cota') {
        ytPausaAte = renovaCotaYT();
        const h = new Date(ytPausaAte);
        ytAviso = `cota do YouTube esgotada: os envios voltam às ${dois(h.getHours())}:${dois(h.getMinutes())}`;
      } else { ytPausaAte = Infinity; ytAviso = 'YouTube desconectado: no PC, rode node cortex-agente.mjs youtube'; }
      pedirOi = true;
      log(`YouTube: ${e.message}. Envios pausados; o resto da fila continua.`);
      await painel(cfg, `/tarefas/${t.id}/devolver`, { corpo: { motivo: ytAviso } }).catch(() => {});
      return;
    }
    const definitivo = !!(e.definitivo || (e instanceof ErroPainel && e.dados.definitivo));
    log(`FALHOU (tentativa ${t.tentativa}): ${e.message}`);
    await painel(cfg, `/tarefas/${t.id}/falhar`, { corpo: { erro: e.message, definitivo } }).catch((e2) => log('Não consegui avisar o painel da falha:', e2.message));
  } finally {
    clearInterval(vivo);
    atual = null;
    rmSync(pasta, { recursive: true, force: true });
  }
}

// Desligar com educação: interrompe o que estiver baixando, devolve a tarefa para a fila
// (sem contar como falha), avisa o painel e sai com 2 (o laço não religa).
async function parar(motivo) {
  if (parando) return;
  parando = true;
  log(motivo || 'Desligando…');
  matarFilhos();
  // 2.8.0: pode haver duas (o texto esperando a Groq + a tarefa adiantada); as duas voltam.
  for (let a = atual; a; a = a.emEspera) {
    await painel(a.cfg, `/tarefas/${a.tarefa.id}/devolver`, { corpo: {} }).catch(() => {});
    rmSync(a.pasta, { recursive: true, force: true });
    log('O trabalho em andamento voltou para a fila do painel.');
  }
  const cfg = lerConfig();
  if (cfg) await painel(cfg, '/tchau', { corpo: {} }).catch(() => {});
  try { unlinkSync(ARQ_PARAR); } catch { /* o laço já leu, ou foi Ctrl+C */ }
  log('Agente DESLIGADO.');
  process.exit(2);
}

async function ferramentas() {
  const f = {};
  try { f.ytdlp = (await rodar('yt-dlp', ['--version'])).trim(); } catch { f.ytdlp = null; }
  try { f.ffmpeg = ((await rodar('ffmpeg', ['-hide_banner', '-version'])).match(/version (\S+)/) || [])[1] || 'ok'; } catch { f.ffmpeg = null; }
  return f;
}

async function principal() {
  const cfg = lerConfig();
  if (!cfg || !cfg.painel || !cfg.chave) {
    console.log('Este PC ainda não está conectado. No painel, abra Cortex › PCs › "Conectar um PC" e rode o comando que aparece lá.');
    process.exit(2);
  }
  cfg.pasta = cfg.pasta || join(homedir(), 'Videos', 'Cortex');
  travar();
  try { unlinkSync(ARQ_PARAR); } catch { /* ligar à mão vale mais que um pedido antigo */ }
  setInterval(() => { if (existsSync(ARQ_PARAR)) parar('Pedido de desligar recebido (atalho).'); }, 2000);

  const f = await ferramentas();
  log(`Cortex agente ${VERSAO} · painel ${cfg.painel} · pasta ${cfg.pasta}`);
  log(`yt-dlp: ${f.ytdlp || 'NÃO ENCONTRADO'} · ffmpeg: ${f.ffmpeg || 'NÃO ENCONTRADO'}`);
  if (!f.ytdlp || !f.ffmpeg) {
    log('Instale o que falta e abra um terminal novo:');
    if (!f.ytdlp) log('  winget install yt-dlp.yt-dlp');
    if (!f.ffmpeg) log('  winget install Gyan.FFmpeg');
    process.exit(2);
  }

  let espera = 20000, oiEm = 0;
  while (!parando) {
    try {
      lerContaYT();      // reconectou em outra janela? sai da pausa e avisa o painel
      if (pedirOi || Date.now() - oiEm > 10 * 60000) {
        pedirOi = false;
        const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, ferramentas: f, pasta: cfg.pasta, youtube: estadoYT() } });
        await sincronizarEnvios(cfg);
        oiEm = Date.now();
        if (adotarPasta(cfg, oi.pasta)) oiEm = 0;      // conta a pasta nova ao painel na próxima volta
        log(`Conectado como PC "${oi.nome}"${oi.baixa_cortes ? '' : ' (sem receber downloads de corte)'}.`);
        if (oi.versao_atual && oi.versao_atual !== VERSAO) await atualizar(cfg, oi.versao_atual);
      }
      const { tarefa } = await painel(cfg, '/proxima', { corpo: { youtube: ytPronto() } });
      espera = 20000;
      if (parando) break;            // pediu para desligar enquanto perguntava: não pega nada
      if (tarefa) { await executar(cfg, tarefa); continue; }   // terminou uma: já pede a próxima
    } catch (e) {
      if (e instanceof ErroPainel && e.status === 401) {
        log('O painel recusou a chave deste PC:', e.message);
        process.exit(2);
      }
      log(`Sem contato com o painel (${e.message}). Tento de novo em ${Math.round(espera / 1000)}s.`);
      await dorme(espera);
      espera = Math.min(espera * 2, 5 * 60000);
      continue;
    }
    await dorme(espera);
  }
  await new Promise(() => {});      // desligando: parar() termina de avisar o painel e encerra
}

// Saída 2 = parar de vez (sem chave, chave revogada, programa faltando): o laço do
// "iniciar com o Windows" não fica reiniciando à toa. Qualquer outra saída reinicia em 30 s.
// Um agente por PC: duas janelas abertas pegariam tarefas em dobro.
function travar() {
  if (existsSync(ARQ_TRAVA)) {
    const pid = Number(readFileSync(ARQ_TRAVA, 'utf8'));
    try { if (pid && pid !== process.pid) { process.kill(pid, 0); console.log(`O agente já está rodando neste PC (processo ${pid}).`); process.exit(0); } } catch { /* processo morto: segue */ }
  }
  writeFileSync(ARQ_TRAVA, String(process.pid));
  const soltar = () => { try { if (Number(readFileSync(ARQ_TRAVA, 'utf8')) === process.pid) unlinkSync(ARQ_TRAVA); } catch { /* */ } };
  process.on('exit', soltar);
  process.on('SIGINT', () => parar('Ctrl+C: desligando…'));
}

// Versão nova no painel: baixa, troca este arquivo e reinicia sozinho.
async function atualizar(cfg, versao) {
  try {
    const r = await fetch(cfg.painel.replace(/\/$/, '') + '/projetos/cortex/agente/cortex-agente.mjs', { signal: AbortSignal.timeout(60000) });
    const txt = await r.text();
    if (!r.ok || !txt.includes(`const VERSAO = '${versao}'`)) throw new Error('arquivo novo não confere');
    const eu = fileURLToPath(import.meta.url);
    writeFileSync(eu + '.novo', txt);
    renameSync(eu + '.novo', eu);
    log(`Atualizado para a versão ${versao}. Reiniciando…`);
    try { unlinkSync(ARQ_TRAVA); } catch { /* */ }
    // Com "iniciar com o Windows", o laço religa sozinho; rodando à mão, religo eu.
    if (!process.env.CORTEX_LACO) ligarEmSegundoPlano();
    process.exit(0);
  } catch (e) {
    log(`Não consegui atualizar (${e.message}); sigo na versão ${VERSAO}.`);
  }
}

// ---------------------------------------------------------------- ligar e desligar
const EU = resolve(fileURLToPath(import.meta.url));
const ARQ_LACO = join(AQUI, 'cortex-laco.cmd');
const ARQ_ALTERNAR = join(AQUI, 'cortex-alternar.cmd');
const ARQ_ICONE = join(AQUI, 'cortex.ico');
const INICIAR_WIN = join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Cortex agente.cmd');

// Laço da janela minimizada: se o agente cair (erro, atualização), volta em 30 s.
// Saída 2 (desligado pelo atalho, chave revogada, programa faltando) fecha a janela.
function criarLaco() {
  writeFileSync(ARQ_LACO, ['@echo off', 'title Cortex agente (ligado)', `cd /d "${AQUI}"`, 'set CORTEX_LACO=1', ':de_novo',
    `"${process.execPath}" "${EU}"`,
    'if errorlevel 2 if not errorlevel 3 goto fim', 'if exist agente.parar goto fim',
    'timeout /t 30 /nobreak >nul', 'goto de_novo', ':fim', 'exit', ''].join('\r\n'));
  return ARQ_LACO;
}

function pidRodando() {
  if (!existsSync(ARQ_TRAVA)) return 0;
  const pid = Number(readFileSync(ARQ_TRAVA, 'utf8'));
  try { if (pid) { process.kill(pid, 0); return pid; } } catch { /* morto */ }
  return 0;
}

function ligarEmSegundoPlano() {
  if (WIN) {
    criarLaco();
    spawn('cmd.exe', ['/c', `start "Cortex agente" /min "${ARQ_LACO}"`],
      { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
  } else {
    spawn(process.execPath, [EU], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function alternar() {
  if (!lerConfig()) { console.log('Este PC ainda não está conectado ao painel (passo 2 da tela PCs).'); process.exit(1); }
  const pid = pidRodando();
  if (!pid) {
    try { unlinkSync(ARQ_PARAR); } catch { /* */ }
    ligarEmSegundoPlano();
    console.log('');
    console.log('  Cortex LIGADO.');
    console.log('  Ele fica minimizado na barra de tarefas pegando o trabalho da fila.');
    console.log('  Para desligar: dois cliques no atalho de novo.');
    return;
  }
  writeFileSync(ARQ_PARAR, '1');
  console.log('Desligando o Cortex (se estiver baixando algo, devolve para a fila)…');
  for (let i = 0; i < 30 && pidRodando(); i++) await dorme(500);
  if (pidRodando()) {   // não respondeu em 15 s: encerra à força; o painel devolve a tarefa no prazo
    if (WIN) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    else { try { process.kill(pid); } catch { /* */ } }
    try { unlinkSync(ARQ_TRAVA); } catch { /* */ }
  }
  console.log('');
  console.log('  Cortex DESLIGADO. Nada dele roda neste PC até você ligar de novo.');
  console.log('  O que chegar no painel espera na fila.');
}

async function criarAtalho() {
  const cfg = lerConfig();
  if (!cfg) { console.log('Conecte este PC primeiro (passo 2 da tela PCs).'); process.exit(1); }
  criarLaco();
  writeFileSync(ARQ_ALTERNAR, ['@echo off', 'title Cortex', `cd /d "${AQUI}"`,
    `"${process.execPath}" "${EU}" alternar`, 'timeout /t 5 >nul', ''].join('\r\n'));
  try {
    const r = await fetch(cfg.painel + '/projetos/cortex/agente/cortex.ico', { signal: AbortSignal.timeout(30000) });
    if (r.ok) writeFileSync(ARQ_ICONE, Buffer.from(await r.arrayBuffer()));
  } catch { /* sem ícone próprio, fica o padrão */ }
  const q = (t) => "'" + String(t).replace(/'/g, "''") + "'";
  const ps = [
    "$d = [Environment]::GetFolderPath('Desktop')",
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Cortex - ligar e desligar.lnk'))",
    `$s.TargetPath = ${q(ARQ_ALTERNAR)}`, `$s.WorkingDirectory = ${q(AQUI)}`,
    "$s.Description = 'Liga ou desliga o agente do Cortex neste PC'",
    existsSync(ARQ_ICONE) ? `$s.IconLocation = ${q(ARQ_ICONE + ',0')}` : '',
    '$s.Save()',
  ].filter(Boolean).join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) { console.log('Não consegui criar o atalho:', (r.stderr || r.error?.message || '').trim()); process.exit(1); }
  if (existsSync(INICIAR_WIN)) { unlinkSync(INICIAR_WIN); console.log('(Tirei o "ligar sozinho com o Windows": agora é você quem liga.)'); }
  console.log('Atalho "Cortex - ligar e desligar" criado na área de trabalho.');
  if (!pidRodando()) { await alternar(); } else console.log('O Cortex já está ligado.');
}

// ---------------------------------------------------------------- comandos
const [cmd, a1, a2] = process.argv.slice(2);

if (cmd === 'conectar') {
  if (!/^https:\/\/\S+$/.test(a1 || '') || !/^cx_/.test(a2 || '')) {
    console.log('Uso: node cortex-agente.mjs conectar https://<painel> <chave cx_...>');
    process.exit(1);
  }
  const antigo = lerConfig() || {};
  gravarConfig({ painel: a1.replace(/\/$/, ''), chave: a2, pasta: antigo.pasta || join(homedir(), 'Videos', 'Cortex') });
  try {
    const cfg = lerConfig();
    const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, ferramentas: await ferramentas() } });
    console.log(`Conectado! Este PC aparece no painel como "${oi.nome}".`);
    console.log(`Os cortes vão para: ${cfg.pasta}`);
    console.log('Falta ligar: rode  node cortex-agente.mjs criar-atalho  (cria o atalho e já liga).');
  } catch (e) {
    console.log('Gravei a configuração, mas o painel não respondeu:', e.message);
  }
} else if (cmd === 'criar-atalho') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  await criarAtalho();
} else if (cmd === 'alternar') {
  await alternar();
} else if (cmd === 'iniciar-com-windows') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  criarLaco();
  writeFileSync(INICIAR_WIN, `@echo off\r\nstart "Cortex agente" /min "${ARQ_LACO}"\r\n`);
  console.log('Pronto: o agente liga sozinho (minimizado) quando você entrar no Windows.');
} else if (cmd === 'parar-de-iniciar') {
  try { unlinkSync(INICIAR_WIN); console.log('O agente não liga mais sozinho.'); } catch { console.log('Não estava ligando sozinho.'); }
} else if (cmd === 'pasta') {
  const cfg = lerConfig();
  if (!cfg || !a1) { console.log('Uso: node cortex-agente.mjs pasta "D:\\Videos\\Cortex"'); process.exit(1); }
  cfg.pasta = resolve(a1); gravarConfig(cfg);
  console.log('Os cortes agora vão para:', cfg.pasta);
} else if (cmd === 'youtube') {
  await conectarYoutube().catch((e) => { console.log('Não conectei:', e.message); process.exit(1); });
} else if (cmd === 'youtube-sair') {
  await desconectarYoutube();
} else if (!cmd) {
  principal().catch((e) => { log('Erro inesperado:', e.stack || e.message); process.exit(1); });
} else {
  console.log('Comandos: conectar | criar-atalho | alternar | pasta "<caminho>" | iniciar-com-windows | parar-de-iniciar | youtube | youtube-sair | (vazio para rodar)');
}
