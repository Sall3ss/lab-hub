#!/usr/bin/env node
// playhub-agente.mjs - o "braço" do Playhub no PC de casa (Windows). Node 20+, sem bibliotecas.
//
// O que faz (etapa 1 da ponte, 29/12/2026):
//   - Lê a lista de jogos que a extensão do Playnite grava em %APPDATA%\Playhub\biblioteca.json
//     e manda para a nuvem só o que a tela precisa: id do Playnite, nome, plataforma, instalado,
//     favorito, tempo jogado, última vez. Reduz as capas (240 px) e manda também.
//   - Pergunta à nuvem, a cada 8 s, se há pedido. Pedidos aceitos (lista fechada):
//       abrir_jogo       Playnite.DesktopApp.exe --start <id>  (só id que está na lista local e instalado)
//       tela_cheia       Playnite.FullscreenApp.exe            (o modo TV do Playnite)
//       atualizar_lista  manda a lista de novo
//     Nada mais roda. Nenhuma porta fica aberta: é o PC que busca, a nuvem nunca chama o PC.
//   - Não lê login, token nem passe de plataforma nenhuma. A chave deste PC fica no config.json
//     protegida pelo Windows (DPAPI do usuário): copiar o arquivo para outro PC não serve.
//
// Uso (a aba PC do Playhub mostra os comandos prontos):
//   node playhub-agente.mjs conectar <endereço do painel> <chave>   grava config.json
//   node playhub-agente.mjs instalar     põe a extensão no Playnite, liga com o Windows e já liga
//   node playhub-agente.mjs ligar | desligar | estado
//   node playhub-agente.mjs remover      tira a extensão do Playnite e o "ligar com o Windows"
//   node playhub-agente.mjs              roda nesta janela (para ver o que acontece)
//
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, statSync, unlinkSync, renameSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const VERSAO = '1.0.0';
const WIN = process.platform === 'win32';
const AQUI = dirname(fileURLToPath(import.meta.url));
const EU = resolve(fileURLToPath(import.meta.url));
const ARQ_CONFIG = join(AQUI, 'config.json');
const ARQ_LOG = join(AQUI, 'agente.log');
const ARQ_TRAVA = join(AQUI, 'agente.trava');
const ARQ_PARAR = join(AQUI, 'agente.parar');
const ARQ_LACO = join(AQUI, 'playhub-laco.cmd');
const PASTA_CAPAS = join(AQUI, 'capas');
const APPDATA = process.env.APPDATA || '';
// Onde a extensão grava (PLAYHUB_DADOS só para teste fora do Windows).
const PASTA_DADOS = process.env.PLAYHUB_DADOS || join(APPDATA, 'Playhub');
const ARQ_BIBLIOTECA = join(PASTA_DADOS, 'biblioteca.json');
const ARQ_JOGANDO = join(PASTA_DADOS, 'jogando.json');
const PASTA_EXTENSAO = join(APPDATA, 'Playnite', 'Extensions', 'Playhub_Ponte');
const INICIAR_WIN = join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Playhub agente.cmd');
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CAPA = 300 * 1024;

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
function log(...partes) {
  const linha = `[${new Date().toLocaleString('pt-BR')}] ${partes.join(' ')}`;
  console.log(linha);
  try {
    if (existsSync(ARQ_LOG) && statSync(ARQ_LOG).size > 2 * 1024 * 1024) renameSync(ARQ_LOG, ARQ_LOG + '.antigo');
    appendFileSync(ARQ_LOG, linha + '\n');
  } catch { /* log em arquivo é extra */ }
}

// ---------------------------------------------------------------- chave protegida pelo Windows
function protegerTexto(txt) {
  if (!WIN) return Buffer.from(txt, 'utf8').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -AssemblyName System.Security; $b = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); " +
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b, $null, 'CurrentUser'))"],
  { input: txt, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('não consegui proteger a chave com o Windows: ' + (r.stderr || '').trim().slice(0, 200));
  return 'dpapi:' + r.stdout.trim();
}
function abrirTexto(dado) {
  if (!dado.startsWith('dpapi:')) return Buffer.from(dado, 'base64').toString('utf8');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -AssemblyName System.Security; $b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b, $null, 'CurrentUser'))"],
  { input: dado.slice(6), encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('não consegui abrir a chave guardada (foi conectado por outro usuário do Windows?)');
  return r.stdout;
}
function lerConfig() {
  if (!existsSync(ARQ_CONFIG)) return null;
  try {
    const c = JSON.parse(readFileSync(ARQ_CONFIG, 'utf8'));
    if (typeof c.chave === 'string' && c.chave.startsWith('dpapi:')) c.chave = abrirTexto(c.chave).trim();
    else if (typeof c.chave === 'string' && !c.chave.startsWith('ph_')) c.chave = abrirTexto(c.chave).trim();
    return c;
  } catch (e) { log('config.json:', e.message); return null; }
}
function gravarConfig(c) {
  writeFileSync(ARQ_CONFIG, JSON.stringify({ ...c, chave: protegerTexto(c.chave) }, null, 2));
}

// ---------------------------------------------------------------- conversa com a nuvem
class ErroPainel extends Error { constructor(m, status) { super(m); this.status = status; } }
async function painel(cfg, caminho, { corpo, bruto, tipo } = {}) {
  const headers = { authorization: 'Bearer ' + cfg.chave, 'user-agent': 'playhub-agente/' + VERSAO };
  let body;
  if (bruto) { body = bruto; headers['content-type'] = tipo || 'application/octet-stream'; }
  else { body = JSON.stringify(corpo || {}); headers['content-type'] = 'application/json'; }
  const r = await fetch(cfg.painel.replace(/\/$/, '') + '/api/p/playhub/maquina' + caminho, {
    method: 'POST', headers, body, signal: AbortSignal.timeout(bruto ? 120000 : 30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroPainel(j.erro || `painel respondeu ${r.status}`, r.status);
  return j;
}

// ---------------------------------------------------------------- o que a extensão gravou
function lerJson(arq) {
  try { return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}
function biblioteca() {
  const b = lerJson(ARQ_BIBLIOTECA);
  return b && Array.isArray(b.jogos) ? b : null;
}
function jogandoAgora() {
  const j = lerJson(ARQ_JOGANDO);
  return j && typeof j.id === 'string' && GUID.test(j.id) ? j.id.toLowerCase() : null;
}
function exePlaynite(b, nome) {
  const pasta = b && typeof b.playnite === 'string' ? b.playnite : join(process.env.LOCALAPPDATA || '', 'Playnite');
  const exe = join(pasta, nome);
  return existsSync(exe) ? exe : null;
}
function estadoPlaynite() {
  const b = biblioteca();
  const achado = !!exePlaynite(b, 'Playnite.DesktopApp.exe');
  const extensao = existsSync(join(PASTA_EXTENSAO, 'Playhub.psm1'));
  let aviso = null;
  if (!achado && !b) aviso = 'Playnite não encontrado neste PC (instale pelo playnite.link).';
  else if (!extensao) aviso = 'Extensão do Playhub não instalada (rode: node playhub-agente.mjs instalar).';
  else if (!b) aviso = 'A extensão ainda não gravou a lista: feche e abra o Playnite.';
  return { achado, extensao, lista_em: b ? b.gerado_em : null, aviso };
}
const marcaDe = (arq) => { try { const s = statSync(arq); return s.isFile() ? `${s.size}-${Math.round(s.mtimeMs)}` : null; } catch { return null; } };

// ---------------------------------------------------------------- lista e capas
const capasRuins = new Set();      // capa que o Windows não conseguiu abrir (ex.: .webp): não insiste
let ultimaLista = '';
async function mandarLista(cfg, forcar) {
  const b = biblioteca();
  if (!b) return false;
  const jogos = b.jogos.filter((g) => g && typeof g.id === 'string' && GUID.test(g.id) && g.nome).map((g) => {
    const id = g.id.toLowerCase();
    return { id, nome: String(g.nome).slice(0, 200), plataforma: g.plataforma ? String(g.plataforma).slice(0, 60) : null,
      instalado: !!g.instalado, favorito: !!g.favorito, tempo_s: Number(g.tempo_s) || 0, ultima_vez: g.ultima_vez || null,
      capa_marca: g.capa && !capasRuins.has(id) ? marcaDe(g.capa) : null };
  });
  const assinatura = createHash('sha256').update(JSON.stringify(jogos)).digest('hex');
  if (!forcar && assinatura === ultimaLista) return false;
  const r = await painel(cfg, '/lista', { corpo: { jogos } });
  ultimaLista = assinatura;
  log(`Lista enviada: ${r.jogos} jogos${r.sairam ? ` (${r.sairam} saíram)` : ''}.`);
  if (r.capas_faltando && r.capas_faltando.length) {
    const porId = new Map(b.jogos.map((g) => [String(g.id).toLowerCase(), g]));
    await mandarCapas(cfg, r.capas_faltando.map((id) => ({ id, de: porId.get(id) && porId.get(id).capa })).filter((x) => x.de));
    ultimaLista = '';                       // pergunta de novo na próxima volta: pode faltar mais capa
  }
  return true;
}

// Reduz as capas com o próprio Windows (System.Drawing), numa chamada só para o lote.
function reduzirCapas(itens) {
  if (!WIN) return itens.map((i) => ({ ...i, ok: false }));
  mkdirSync(PASTA_CAPAS, { recursive: true });
  const lote = itens.map((i) => ({ id: i.id, de: i.de, para: join(PASTA_CAPAS, i.id + '.jpg') }));
  const ps = [
    '[Console]::InputEncoding = [Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Drawing',
    '$itens = [Console]::In.ReadToEnd() | ConvertFrom-Json',
    "$enc = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }",
    '$p = New-Object Drawing.Imaging.EncoderParameters 1',
    '$p.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), 82L',
    'foreach ($i in $itens) { try {',
    '  $img = [Drawing.Image]::FromFile($i.de)',
    '  $w = 240; $h = [int][Math]::Round($img.Height * $w / $img.Width); if ($h -gt 480) { $h = 480 }; if ($h -lt 1) { $h = 1 }',
    '  $bmp = New-Object Drawing.Bitmap $w, $h',
    "  $g = [Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'",
    '  $g.DrawImage($img, 0, 0, $w, $h); $g.Dispose(); $img.Dispose()',
    "  $bmp.Save($i.para, $enc, $p); $bmp.Dispose(); 'OK ' + $i.id",
    "} catch { 'ERRO ' + $i.id } }",
  ].join('\n');
  // -EncodedCommand: o script vai inteiro, sem depender de como o Windows separa as aspas.
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { input: JSON.stringify(lote), encoding: 'utf8', windowsHide: true, timeout: 120000 });
  const ok = new Set(String(r.stdout || '').split(/\r?\n/).filter((l) => l.startsWith('OK ')).map((l) => l.slice(3).trim()));
  return lote.map((i) => ({ ...i, ok: ok.has(i.id) }));
}

async function mandarCapas(cfg, itens) {
  let enviadas = 0;
  for (const i of reduzirCapas(itens)) {
    if (!i.ok) { capasRuins.add(i.id); continue; }
    try {
      const bytes = readFileSync(i.para);
      if (bytes.length > MAX_CAPA) { capasRuins.add(i.id); continue; }
      await painel(cfg, '/capa?id=' + i.id, { bruto: bytes, tipo: 'image/jpeg' });
      enviadas++;
    } catch (e) {
      if (e instanceof ErroPainel && e.status === 401) throw e;
      log(`Capa ${i.id} não foi: ${e.message}`);
      if (e instanceof ErroPainel && e.status < 500) capasRuins.add(i.id);
    } finally { try { unlinkSync(i.para); } catch { /* */ } }
  }
  if (enviadas) log(`${enviadas} capa(s) enviada(s).`);
}

// ---------------------------------------------------------------- pedidos (lista fechada)
function abrirPrograma(exe, args) {
  if (!WIN) { log('(fora do Windows) abriria:', exe, args.join(' ')); return; }
  // Sem shell: o id já foi conferido (GUID) e vai como argumento separado.
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}
async function executar(cfg, p) {
  const b = biblioteca();
  if (p.tipo === 'abrir_jogo') {
    const id = String(p.playnite_id || '').toLowerCase();
    if (!GUID.test(id)) throw new Error('id de jogo inválido');
    const jogo = b && b.jogos.find((g) => String(g.id).toLowerCase() === id);
    if (!jogo) throw new Error('o jogo não está na lista do Playnite deste PC');
    if (!jogo.instalado) throw new Error('o jogo não está instalado');
    const exe = exePlaynite(b, 'Playnite.DesktopApp.exe') || (WIN ? null : 'Playnite.DesktopApp.exe');
    if (!exe) throw new Error('Playnite não encontrado neste PC');
    abrirPrograma(exe, ['--start', id]);
    log(`Abrindo ${jogo.nome} pelo Playnite.`);
  } else if (p.tipo === 'tela_cheia') {
    const exe = exePlaynite(b, 'Playnite.FullscreenApp.exe') || (WIN ? null : 'Playnite.FullscreenApp.exe');
    if (!exe) throw new Error('Playnite não encontrado neste PC');
    abrirPrograma(exe, []);
    log('Abrindo o Playnite em tela cheia.');
  } else if (p.tipo === 'atualizar_lista') {
    if (!b) throw new Error('a extensão ainda não gravou a lista (feche e abra o Playnite)');
    await mandarLista(cfg, true);
  } else {
    throw new Error('pedido desconhecido');
  }
}

// ---------------------------------------------------------------- laço principal
let parando = false;
async function principal() {
  const cfg = lerConfig();
  if (!cfg || !cfg.painel || !cfg.chave) {
    console.log('Este PC ainda não está conectado. Na aba PC do Playhub, gere a chave e rode o comando que aparece lá.');
    process.exit(2);
  }
  travar();
  try { unlinkSync(ARQ_PARAR); } catch { /* */ }
  log(`Playhub agente ${VERSAO} · painel ${cfg.painel}`);
  let espera = 8000, oiEm = 0, listaEm = 0, mtimeLista = 0;
  while (!parando) {
    try {
      if (existsSync(ARQ_PARAR)) { await sair('Pedido de desligar recebido.'); break; }
      if (Date.now() - oiEm > 5 * 60000) {
        const pl = estadoPlaynite();
        const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, playnite: pl, jogando: jogandoAgora() } });
        if (!oiEm) log(`Conectado como PC "${oi.nome}".` + (pl.aviso ? ' Aviso: ' + pl.aviso : ''));
        oiEm = Date.now();
        if (oi.versao_atual && oi.versao_atual !== VERSAO) await atualizar(cfg, oi.versao_atual);
      }
      const m = existsSync(ARQ_BIBLIOTECA) ? statSync(ARQ_BIBLIOTECA).mtimeMs : 0;
      if (m !== mtimeLista || Date.now() - listaEm > 10 * 60000) {
        if (await mandarLista(cfg, false) && m !== mtimeLista) oiEm = 0;   // conta a lista nova ao painel
        mtimeLista = m; listaEm = Date.now();
      }
      const { pedido } = await painel(cfg, '/proxima', { corpo: { jogando: jogandoAgora() } });
      espera = 8000;
      if (pedido) {
        try { await executar(cfg, pedido); await painel(cfg, `/pedidos/${pedido.id}/feito`); } catch (e) {
          if (e instanceof ErroPainel && e.status === 401) throw e;
          log(`Pedido ${pedido.tipo} não rodou: ${e.message}`);
          await painel(cfg, `/pedidos/${pedido.id}/falhou`, { corpo: { erro: e.message } }).catch(() => {});
        }
        continue;
      }
    } catch (e) {
      if (e instanceof ErroPainel && e.status === 401) { log('O painel recusou a chave deste PC:', e.message); process.exit(2); }
      log(`Sem contato com o painel (${e.message}). Tento de novo em ${Math.round(espera / 1000)} s.`);
      await dorme(espera);
      espera = Math.min(espera * 2, 5 * 60000);
      continue;
    }
    await dorme(espera);
  }
}

async function sair(motivo) {
  parando = true;
  log(motivo);
  const cfg = lerConfig();
  if (cfg) await painel(cfg, '/tchau').catch(() => {});
  try { unlinkSync(ARQ_PARAR); } catch { /* */ }
  process.exit(2);
}

// Um agente por PC.
function travar() {
  const pid = pidRodando();
  if (pid && pid !== process.pid) { console.log(`O agente do Playhub já está rodando neste PC (processo ${pid}).`); process.exit(0); }
  writeFileSync(ARQ_TRAVA, String(process.pid));
  process.on('exit', () => { try { if (Number(readFileSync(ARQ_TRAVA, 'utf8')) === process.pid) unlinkSync(ARQ_TRAVA); } catch { /* */ } });
  process.on('SIGINT', () => { sair('Ctrl+C: desligando…'); });
}
function pidRodando() {
  if (!existsSync(ARQ_TRAVA)) return 0;
  const pid = Number(readFileSync(ARQ_TRAVA, 'utf8'));
  try { if (pid) { process.kill(pid, 0); return pid; } } catch { /* morto */ }
  return 0;
}

// Versão nova no painel: baixa, confere, troca este arquivo e reinicia.
async function atualizar(cfg, versao) {
  try {
    const r = await fetch(cfg.painel.replace(/\/$/, '') + '/projetos/playhub/agente/playhub-agente.mjs', { signal: AbortSignal.timeout(60000) });
    const txt = await r.text();
    if (!r.ok || !txt.includes(`const VERSAO = '${versao}'`)) throw new Error('arquivo novo não confere');
    writeFileSync(EU + '.novo', txt);
    renameSync(EU + '.novo', EU);
    log(`Atualizado para a versão ${versao}. Reiniciando…`);
    try { unlinkSync(ARQ_TRAVA); } catch { /* */ }
    if (!process.env.PLAYHUB_LACO) ligarEmSegundoPlano();
    process.exit(0);
  } catch (e) {
    log(`Não consegui atualizar (${e.message}); sigo na versão ${VERSAO}.`);
  }
}

// ---------------------------------------------------------------- ligar, desligar, instalar
// Laço da janela minimizada: se o agente cair (erro, atualização), volta em 30 s.
// Saída 2 (desligado, chave revogada) fecha a janela.
function criarLaco() {
  writeFileSync(ARQ_LACO, ['@echo off', 'title Playhub agente (ligado)', `cd /d "${AQUI}"`, 'set PLAYHUB_LACO=1', ':de_novo',
    `"${process.execPath}" "${EU}"`,
    'if errorlevel 2 if not errorlevel 3 goto fim', 'if exist agente.parar goto fim',
    'timeout /t 30 /nobreak >nul', 'goto de_novo', ':fim', 'exit', ''].join('\r\n'));
}
function ligarEmSegundoPlano() {
  if (WIN) {
    criarLaco();
    spawn('cmd.exe', ['/c', `start "Playhub agente" /min "${ARQ_LACO}"`],
      { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
  } else {
    spawn(process.execPath, [EU], { detached: true, stdio: 'ignore' }).unref();
  }
}
async function desligar() {
  const pid = pidRodando();
  if (!pid) { console.log('O agente do Playhub já estava desligado.'); return; }
  writeFileSync(ARQ_PARAR, '1');
  for (let i = 0; i < 40 && pidRodando(); i++) await dorme(500);
  if (pidRodando()) {
    if (WIN) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    else { try { process.kill(pid); } catch { /* */ } }
    try { unlinkSync(ARQ_TRAVA); } catch { /* */ }
  }
  console.log('Agente do Playhub DESLIGADO. A Jean e a página não abrem jogo até ligar de novo.');
}

async function instalar() {
  const cfg = lerConfig();
  if (!cfg) { console.log('Conecte este PC primeiro (passo 2 da aba PC).'); process.exit(1); }
  if (!existsSync(join(APPDATA, 'Playnite'))) {
    console.log('Não achei o Playnite deste usuário (%APPDATA%\\Playnite). Instale pelo playnite.link, abra uma vez e rode de novo.');
    console.log('(Playnite portátil não é suportado por este instalador.)');
    process.exit(1);
  }
  mkdirSync(PASTA_EXTENSAO, { recursive: true });
  for (const nome of ['extension.yaml', 'Playhub.psm1']) {
    const r = await fetch(cfg.painel + '/projetos/playhub/agente/extensao/' + nome, { signal: AbortSignal.timeout(30000) });
    const txt = await r.text();
    if (!r.ok || (nome === 'Playhub.psm1' && !txt.includes('function ExportarBiblioteca'))) throw new Error('não consegui baixar a extensão (' + nome + ')');
    writeFileSync(join(PASTA_EXTENSAO, nome), txt.replace(/\r?\n/g, '\r\n'));
  }
  console.log('Extensão "Playhub (ponte do Lab Hub)" instalada em:', PASTA_EXTENSAO);
  criarLaco();
  writeFileSync(INICIAR_WIN, `@echo off\r\nstart "Playhub agente" /min "${ARQ_LACO}"\r\n`);
  console.log('O agente liga sozinho (minimizado) quando você entrar no Windows.');
  if (!pidRodando()) ligarEmSegundoPlano();
  console.log('');
  console.log('  Agente do Playhub LIGADO.');
  console.log('  Agora FECHE e ABRA o Playnite (inclusive pela bandeja, perto do relógio)');
  console.log('  para ele carregar a extensão. Em até 1 minuto os jogos aparecem no Playhub.');
}

async function remover() {
  await desligar();
  try { unlinkSync(INICIAR_WIN); console.log('Não liga mais sozinho com o Windows.'); } catch { /* */ }
  if (existsSync(PASTA_EXTENSAO)) { rmSync(PASTA_EXTENSAO, { recursive: true, force: true }); console.log('Extensão tirada do Playnite (feche e abra o Playnite).'); }
  console.log('Para desconectar este PC de vez, use "Desconectar" na aba PC do Playhub.');
}

// ---------------------------------------------------------------- comandos
const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === 'conectar') {
  if (!/^https:\/\/\S+$/.test(a1 || '') || !/^ph_[A-Za-z0-9_-]{30,80}$/.test(a2 || '')) {
    console.log('Uso: node playhub-agente.mjs conectar https://<painel> <chave ph_...>');
    process.exit(1);
  }
  const cfg = { painel: a1.replace(/\/$/, ''), chave: a2 };
  gravarConfig(cfg);
  try {
    const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, playnite: estadoPlaynite() } });
    console.log(`Conectado! Este PC aparece no Playhub como "${oi.nome}".`);
    console.log('Falta: node playhub-agente.mjs instalar');
  } catch (e) {
    console.log('Gravei a configuração, mas o painel não respondeu:', e.message);
  }
} else if (cmd === 'instalar') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  await instalar().catch((e) => { console.log('Não instalei:', e.message); process.exit(1); });
} else if (cmd === 'remover') {
  await remover();
} else if (cmd === 'ligar') {
  if (pidRodando()) console.log('O agente do Playhub já está ligado.');
  else { try { unlinkSync(ARQ_PARAR); } catch { /* */ } ligarEmSegundoPlano(); console.log('Agente do Playhub LIGADO (minimizado na barra de tarefas).'); }
} else if (cmd === 'desligar') {
  await desligar();
} else if (cmd === 'estado') {
  const pl = estadoPlaynite();
  console.log(`Agente: ${pidRodando() ? 'ligado' : 'desligado'} · versão ${VERSAO}`);
  console.log(`Playnite: ${pl.achado ? 'encontrado' : 'não encontrado'} · extensão: ${pl.extensao ? 'instalada' : 'não instalada'} · lista: ${pl.lista_em || 'ainda não gravada'}`);
  if (pl.aviso) console.log('Aviso:', pl.aviso);
} else if (!cmd) {
  principal().catch((e) => { log('Erro inesperado:', e.stack || e.message); process.exit(1); });
} else {
  console.log('Comandos: conectar | instalar | ligar | desligar | estado | remover | (vazio para rodar)');
}
