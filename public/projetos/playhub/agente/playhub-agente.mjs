#!/usr/bin/env node
// playhub-agente.mjs - o "braço" do Playhub no PC de casa (Windows). Node 20+, sem bibliotecas.
//
// O que faz (etapa 1 da ponte, 29/12/2026):
//   - Lê a lista de jogos que a extensão do Playnite grava em %APPDATA%\Playhub\biblioteca.json
//     e manda para a nuvem só o que a tela precisa: id do Playnite, nome, plataforma, instalado,
//     favorito, tempo jogado, última vez. Reduz as capas (240 px) e manda também.
//     1.3.0 (30/12): também a arte larga (fundo, 1280 px) dos jogos de destaque que a nuvem pedir.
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
//   node playhub-agente.mjs instalar ["<pasta do Playnite>"]   põe a extensão no Playnite, cria o atalho e já liga
//                                        (sem pasta, procura: registro, Playnite aberto, pastas comuns em todos os discos)
//   node playhub-agente.mjs criar-atalho "Playhub - ligar e desligar" na área de trabalho
//   node playhub-agente.mjs alternar     liga se estiver desligado, desliga se estiver ligado
//   node playhub-agente.mjs ligar | desligar | estado
//   node playhub-agente.mjs iniciar-com-windows | parar-de-iniciar   (opcional) ligar sozinho
//   node playhub-agente.mjs remover      tira a extensão, o atalho e o "ligar com o Windows"
//
// 1.1.0 (29/12, pedido do dono): quem liga e desliga é o dono, pelo atalho (como no Cortex),
// para não deixar nada rodando quando não está jogando. Desligado, nada dele roda no PC, e a
// página e a Jean avisam que o PC está desligado. Ligar com o Windows virou opcional.
//   node playhub-agente.mjs              roda nesta janela (para ver o que acontece)
//
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, statSync, unlinkSync, renameSync, appendFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const VERSAO = '1.3.0';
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
const INICIAR_WIN = join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Playhub agente.cmd');
const ARQ_ALTERNAR = join(AQUI, 'playhub-alternar.cmd');
const ARQ_ICONE = join(AQUI, 'playhub.ico');
const NOME_ATALHO = 'Playhub - ligar e desligar.lnk';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CAPA = 300 * 1024;
const MAX_FUNDO = 450 * 1024;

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
// ---------------------------------------------------------------- onde está o Playnite
// 1.1.0 (29/12): o Playnite pode estar em outro disco (o do dono está no E:) ou ser a versão
// portátil. Instalado com instalador (tem unins000.exe), as extensões ficam em
// %APPDATA%\Playnite\Extensions; portátil, dentro da própria pasta dele (PlaynitePaths.cs).
// A pasta achada no "instalar" fica no config.json.
const ehPastaPlaynite = (p) => typeof p === 'string' && !!p && existsSync(join(p, 'Playnite.DesktopApp.exe'));
function dadosPlaynite(programa) {
  const portatil = !existsSync(join(programa, 'unins000.exe'));
  return { programa, portatil, extensao: join(portatil ? programa : join(APPDATA, 'Playnite'), 'Extensions', 'Playhub_Ponte') };
}
function procurarPlaynite() {
  const lista = [join(process.env.LOCALAPPDATA || '', 'Playnite')];
  if (WIN) {
    // Registro (desinstalar programas), Playnite aberto agora e pastas comuns em todos os discos.
    const r = powershell([
      '$c = @()',
      "foreach ($k in 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*') {",
      "  Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Playnite*' -and $_.InstallLocation } | ForEach-Object { $c += $_.InstallLocation } }",
      "Get-Process Playnite.DesktopApp, Playnite.FullscreenApp -ErrorAction SilentlyContinue | Where-Object { $_.Path } | ForEach-Object { $c += (Split-Path $_.Path) }",
      "Get-PSDrive -PSProvider FileSystem | ForEach-Object { foreach ($s in 'Playnite', 'Program Files\\Playnite', 'Program Files (x86)\\Playnite', 'Games\\Playnite', 'Jogos\\Playnite', 'Programas\\Playnite') { $c += (Join-Path $_.Root $s) } }",
      "$c | ForEach-Object { $_.TrimEnd('\\') }",
    ].join('\n'));
    lista.push(...String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  }
  const vistos = new Set();
  return lista.map((p) => resolve(p)).filter((p) => { const k = p.toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return ehPastaPlaynite(p); });
}
// O Playnite deste PC: o do config.json, senão o que a extensão contou, senão a pasta padrão.
function playniteDe(cfg, b) {
  for (const p of [cfg && cfg.playnite && cfg.playnite.programa, b && b.playnite, join(process.env.LOCALAPPDATA || '', 'Playnite')]) {
    if (ehPastaPlaynite(p)) return dadosPlaynite(p);
  }
  return null;
}
function exePlaynite(cfg, b, nome) {
  const pl = playniteDe(cfg, b);
  return pl && existsSync(join(pl.programa, nome)) ? join(pl.programa, nome) : null;
}
function estadoPlaynite(cfg) {
  const b = biblioteca();
  const pl = playniteDe(cfg, b);
  const achado = !!pl;
  const extensao = !!pl && existsSync(join(pl.extensao, 'Playhub.psm1'));
  let aviso = null;
  if (!achado && !b) aviso = 'Playnite não encontrado neste PC. Rode o instalar com a pasta dele, ex.: node playhub-agente.mjs instalar "E:\\Playnite".';
  else if (!extensao) aviso = 'Extensão do Playhub não instalada (rode: node playhub-agente.mjs instalar).';
  else if (!b) {
    const erro = erroDaExtensao(pl);
    aviso = erro ? 'A extensão deu erro no Playnite: ' + erro
      : existsSync(ARQ_JOGANDO) ? 'A extensão carregou, mas ainda não gravou a lista: feche e abra o Playnite.'
        : 'O Playnite ainda não carregou a extensão: feche e abra o Playnite (inclusive pelo ícone perto do relógio) e veja se ela está ligada em Complementos.';
  }
  else if (!b) aviso = 'A extensão ainda não gravou a lista: feche e abra o Playnite.';
  return { achado, extensao, lista_em: b ? b.gerado_em : null, aviso };
}
const marcaDe = (arq) => { try { const s = statSync(arq); return s.isFile() ? `${s.size}-${Math.round(s.mtimeMs)}` : null; } catch { return null; } };

// 1.2.0 (29/12): o último erro da extensão no registro do Playnite (playnite.log), para o dono
// ver o motivo sem abrir nada. Só lê as linhas com "Playhub".
function erroDaExtensao(pl) {
  try {
    const arq = join(pl.portatil ? pl.programa : join(APPDATA, 'Playnite'), 'playnite.log');
    if (!existsSync(arq)) return null;
    const tam = statSync(arq).size, ini = Math.max(0, tam - 512 * 1024);
    const txt = readFileSync(arq).subarray(ini).toString('utf8');
    const linhas = txt.split(/\r?\n/).filter((l) => /Playhub/i.test(l) && /ERROR|nao gravei|pulado|Failed|Cannot/i.test(l));
    return linhas.length ? linhas[linhas.length - 1].replace(/\s+/g, ' ').trim().slice(-220) : null;
  } catch { return null; }
}

// 1.2.0: extensão nova no painel é trocada sozinha (a versão vem do extension.yaml).
async function atualizarExtensao(cfg) {
  const pl = playniteDe(cfg, biblioteca());
  if (!pl || !existsSync(join(pl.extensao, 'extension.yaml'))) return;
  const versaoDe = (txt) => (String(txt).match(/^Version:\s*(\S+)/m) || [])[1] || '';
  try {
    const local = versaoDe(readFileSync(join(pl.extensao, 'extension.yaml'), 'utf8'));
    const base = cfg.painel.replace(/\/$/, '') + '/projetos/playhub/agente/extensao/';
    const yaml = await (await fetch(base + 'extension.yaml', { signal: AbortSignal.timeout(30000) })).text();
    const nova = versaoDe(yaml);
    if (!nova || nova === local) return;
    const psm = await fetch(base + 'Playhub.psm1', { signal: AbortSignal.timeout(30000) });
    const txt = await psm.text();
    if (!psm.ok || !txt.includes('function ExportarBiblioteca')) throw new Error('arquivo da extensão não confere');
    writeFileSync(join(pl.extensao, 'Playhub.psm1'), txt.replace(/\r?\n/g, '\r\n'));
    writeFileSync(join(pl.extensao, 'extension.yaml'), yaml.replace(/\r?\n/g, '\r\n'));
    log(`Extensão do Playnite atualizada (${local || '?'} -> ${nova}). FECHE e ABRA o Playnite para ela valer.`);
  } catch (e) { log('Não consegui atualizar a extensão do Playnite:', e.message); }
}

// ---------------------------------------------------------------- lista e capas
const capasRuins = new Set();      // capa que o Windows não conseguiu abrir (ex.: .webp): não insiste
const fundosRuins = new Set();
let ultimaLista = '';
async function mandarLista(cfg, forcar) {
  const b = biblioteca();
  if (!b) return false;
  const jogos = b.jogos.filter((g) => g && typeof g.id === 'string' && GUID.test(g.id) && g.nome).map((g) => {
    const id = g.id.toLowerCase();
    return { id, nome: String(g.nome).slice(0, 200), plataforma: g.plataforma ? String(g.plataforma).slice(0, 60) : null,
      instalado: !!g.instalado, favorito: !!g.favorito, tempo_s: Number(g.tempo_s) || 0, ultima_vez: g.ultima_vez || null,
      capa_marca: g.capa && !capasRuins.has(id) ? marcaDe(g.capa) : null,
      fundo_marca: g.fundo && !fundosRuins.has(id) ? marcaDe(g.fundo) : null };
  });
  const assinatura = createHash('sha256').update(JSON.stringify(jogos)).digest('hex');
  if (!forcar && assinatura === ultimaLista) return false;
  const r = await painel(cfg, '/lista', { corpo: { jogos } });
  ultimaLista = assinatura;
  log(`Lista enviada: ${r.jogos} jogos${r.sairam ? ` (${r.sairam} saíram)` : ''}.`);
  const porId = new Map(b.jogos.map((g) => [String(g.id).toLowerCase(), g]));
  if (r.capas_faltando && r.capas_faltando.length) {
    await mandarImagens(cfg, r.capas_faltando.map((id) => ({ id, de: porId.get(id) && porId.get(id).capa })).filter((x) => x.de), CAPA);
    ultimaLista = '';                       // pergunta de novo na próxima volta: pode faltar mais capa
  }
  if (r.fundos_faltando && r.fundos_faltando.length) {
    await mandarImagens(cfg, r.fundos_faltando.map((id) => ({ id, de: porId.get(id) && porId.get(id).fundo })).filter((x) => x.de), FUNDO);
    ultimaLista = '';
  }
  return true;
}

// Capa: 240 px de largura (até 480 de altura). Fundo: 1280 px de largura (até 720 de altura).
const CAPA = { rota: '/capa', largura: 240, altura: 480, qualidade: 82, max: MAX_CAPA, ruins: capasRuins, nome: 'capa' };
const FUNDO = { rota: '/fundo', largura: 1280, altura: 720, qualidade: 74, max: MAX_FUNDO, ruins: fundosRuins, nome: 'fundo' };

// Reduz as imagens com o próprio Windows (System.Drawing), numa chamada só para o lote.
function reduzirImagens(itens, t) {
  if (!WIN) return itens.map((i) => ({ ...i, ok: false }));
  mkdirSync(PASTA_CAPAS, { recursive: true });
  const lote = itens.map((i) => ({ id: i.id, de: i.de, para: join(PASTA_CAPAS, i.id + '-' + t.nome + '.jpg') }));
  const ps = [
    '[Console]::InputEncoding = [Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Drawing',
    '$itens = [Console]::In.ReadToEnd() | ConvertFrom-Json',
    "$enc = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }",
    '$p = New-Object Drawing.Imaging.EncoderParameters 1',
    `$p.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ${t.qualidade}L`,
    'foreach ($i in $itens) { try {',
    '  $img = [Drawing.Image]::FromFile($i.de)',
    // Imagem mais alta que o limite: corta o centro (antes achatava). Menor que a largura: não aumenta.
    `  $w = [Math]::Min(${t.largura}, $img.Width); $h = [int][Math]::Round($img.Height * $w / $img.Width)`,
    `  $sx = 0; $sy = 0; $sw = $img.Width; $sh = $img.Height`,
    `  if ($h -gt ${t.altura}) { $h = ${t.altura}; $sh = [int][Math]::Round($h * $img.Width / $w); $sy = [int](($img.Height - $sh) / 2) }`,
    '  if ($h -lt 1) { $h = 1 }',
    '  $bmp = New-Object Drawing.Bitmap $w, $h',
    "  $g = [Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'",
    '  $g.DrawImage($img, (New-Object Drawing.Rectangle 0, 0, $w, $h), (New-Object Drawing.Rectangle $sx, $sy, $sw, $sh), [Drawing.GraphicsUnit]::Pixel)',
    '  $g.Dispose(); $img.Dispose()',
    "  $bmp.Save($i.para, $enc, $p); $bmp.Dispose(); 'OK ' + $i.id",
    "} catch { 'ERRO ' + $i.id } }",
  ].join('\n');
  // -EncodedCommand: o script vai inteiro, sem depender de como o Windows separa as aspas.
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { input: JSON.stringify(lote), encoding: 'utf8', windowsHide: true, timeout: 120000 });
  const ok = new Set(String(r.stdout || '').split(/\r?\n/).filter((l) => l.startsWith('OK ')).map((l) => l.slice(3).trim()));
  return lote.map((i) => ({ ...i, ok: ok.has(i.id) }));
}

async function mandarImagens(cfg, itens, t) {
  let enviadas = 0;
  for (const i of reduzirImagens(itens, t)) {
    if (!i.ok) { t.ruins.add(i.id); continue; }
    try {
      const bytes = readFileSync(i.para);
      if (bytes.length > t.max) { t.ruins.add(i.id); continue; }
      await painel(cfg, t.rota + '?id=' + i.id, { bruto: bytes, tipo: 'image/jpeg' });
      enviadas++;
    } catch (e) {
      if (e instanceof ErroPainel && e.status === 401) throw e;
      log(`${t.nome === 'capa' ? 'Capa' : 'Fundo'} ${i.id} não foi: ${e.message}`);
      if (e instanceof ErroPainel && e.status < 500) t.ruins.add(i.id);
    } finally { try { unlinkSync(i.para); } catch { /* */ } }
  }
  if (enviadas) log(`${enviadas} ${t.nome === 'capa' ? 'capa(s)' : 'fundo(s)'} enviada(s).`);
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
    const exe = exePlaynite(cfg, b, 'Playnite.DesktopApp.exe') || (WIN ? null : 'Playnite.DesktopApp.exe');
    if (!exe) throw new Error('Playnite não encontrado neste PC');
    abrirPrograma(exe, ['--start', id]);
    log(`Abrindo ${jogo.nome} pelo Playnite.`);
  } else if (p.tipo === 'tela_cheia') {
    const exe = exePlaynite(cfg, b, 'Playnite.FullscreenApp.exe') || (WIN ? null : 'Playnite.FullscreenApp.exe');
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
let ultimoAviso;
async function principal() {
  const cfg = lerConfig();
  if (!cfg || !cfg.painel || !cfg.chave) {
    console.log('Este PC ainda não está conectado. Na aba PC do Playhub, gere a chave e rode o comando que aparece lá.');
    process.exit(2);
  }
  travar();
  try { unlinkSync(ARQ_PARAR); } catch { /* */ }
  log(`Playhub agente ${VERSAO} · painel ${cfg.painel}`);
  await atualizarExtensao(cfg);
  let espera = 8000, oiEm = 0, listaEm = 0, mtimeLista = 0;
  while (!parando) {
    try {
      if (existsSync(ARQ_PARAR)) { await sair('Pedido de desligar recebido.'); break; }
      if (Date.now() - oiEm > 5 * 60000) {
        const pl = estadoPlaynite(cfg);
        const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, playnite: pl, jogando: jogandoAgora() } });
        if (!oiEm) log(`Conectado como PC "${oi.nome}".`);
        if (pl.aviso !== ultimoAviso) { if (pl.aviso) log('Aviso: ' + pl.aviso); else if (ultimoAviso) log('Tudo certo com o Playnite: lista gravada pela extensão.'); ultimoAviso = pl.aviso; }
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
  console.log('');
  console.log('  Playhub DESLIGADO. Nada dele roda neste PC até você ligar de novo.');
  console.log('  Enquanto isso, a página e a Jean não abrem jogo (avisam que o PC está desligado).');
}
function ligar() {
  if (pidRodando()) { console.log('O Playhub já está ligado.'); return; }
  try { unlinkSync(ARQ_PARAR); } catch { /* */ }
  ligarEmSegundoPlano();
  console.log('');
  console.log('  Playhub LIGADO (minimizado na barra de tarefas).');
  console.log('  A página e a Jean já podem abrir jogo neste PC. Para desligar: dois cliques no atalho de novo.');
}
async function alternar() {
  if (!lerConfig()) { console.log('Este PC ainda não está conectado (passo 2 da aba PC do Playhub).'); process.exit(1); }
  if (pidRodando()) await desligar(); else ligar();
}

// Atalho na área de trabalho (a pasta vem do Windows: funciona com a área de trabalho no OneDrive).
const aspas = (t) => "'" + String(t).replace(/'/g, "''") + "'";
function powershell(ps) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true });
}
async function criarAtalho(cfg) {
  criarLaco();
  writeFileSync(ARQ_ALTERNAR, ['@echo off', 'title Playhub', `cd /d "${AQUI}"`,
    `"${process.execPath}" "${EU}" alternar`, 'timeout /t 5 >nul', ''].join('\r\n'));
  try {
    const r = await fetch(cfg.painel + '/projetos/playhub/agente/playhub.ico', { signal: AbortSignal.timeout(30000) });
    if (r.ok) writeFileSync(ARQ_ICONE, Buffer.from(await r.arrayBuffer()));
  } catch { /* sem ícone próprio, fica o padrão */ }
  const r = powershell([
    "$d = [Environment]::GetFolderPath('Desktop')",
    `$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d ${aspas(NOME_ATALHO)}))`,
    `$s.TargetPath = ${aspas(ARQ_ALTERNAR)}`, `$s.WorkingDirectory = ${aspas(AQUI)}`,
    "$s.Description = 'Liga ou desliga o agente do Playhub neste PC'",
    existsSync(ARQ_ICONE) ? `$s.IconLocation = ${aspas(ARQ_ICONE + ',0')}` : '',
    '$s.Save()',
  ].filter(Boolean).join('; '));
  if (r.status !== 0) throw new Error('não consegui criar o atalho: ' + (r.stderr || r.error?.message || '').trim().slice(0, 200));
  if (existsSync(INICIAR_WIN)) { unlinkSync(INICIAR_WIN); console.log('(Tirei o "ligar sozinho com o Windows": agora é você quem liga, pelo atalho.)'); }
  console.log('Atalho "Playhub - ligar e desligar" criado na área de trabalho.');
}
function apagarAtalho() {
  const r = powershell(`$a = Join-Path ([Environment]::GetFolderPath('Desktop')) ${aspas(NOME_ATALHO)}; if (Test-Path -LiteralPath $a) { Remove-Item -LiteralPath $a; 'APAGADO' }`);
  if (/APAGADO/.test(r.stdout || '')) console.log('Atalho tirado da área de trabalho.');
}

async function instalar(pastaDada) {
  const cfg = lerConfig();
  if (!cfg) { console.log('Conecte este PC primeiro (passo 2 da aba PC).'); process.exit(1); }
  let programa = null;
  if (pastaDada) {
    programa = resolve(pastaDada.replace(/^"|"$/g, ''));
    if (!ehPastaPlaynite(programa)) {
      console.log(`Não achei o Playnite.DesktopApp.exe em ${programa}. Confira a pasta (é a que tem o Playnite.DesktopApp.exe).`);
      process.exit(1);
    }
  } else {
    console.log('Procurando o Playnite neste PC…');
    const achados = procurarPlaynite();
    if (!achados.length) {
      console.log('Não achei o Playnite. Abra o Playnite e rode de novo, ou diga a pasta dele (a que tem o Playnite.DesktopApp.exe):');
      console.log('  node playhub-agente.mjs instalar "E:\\Playnite"');
      process.exit(1);
    }
    programa = achados[0];
    if (achados.length > 1) console.log('Achei mais de um Playnite; uso o primeiro. Para escolher outro: node playhub-agente.mjs instalar "<pasta>". Achados:\n  ' + achados.join('\n  '));
  }
  const pl = dadosPlaynite(programa);
  console.log(`Playnite: ${pl.programa}${pl.portatil ? ' (portátil)' : ''}`);
  gravarConfig({ ...cfg, playnite: { programa: pl.programa } });
  const PASTA_EXTENSAO = pl.extensao;
  mkdirSync(PASTA_EXTENSAO, { recursive: true });
  for (const nome of ['extension.yaml', 'Playhub.psm1']) {
    const r = await fetch(cfg.painel + '/projetos/playhub/agente/extensao/' + nome, { signal: AbortSignal.timeout(30000) });
    const txt = await r.text();
    if (!r.ok || (nome === 'Playhub.psm1' && !txt.includes('function ExportarBiblioteca'))) throw new Error('não consegui baixar a extensão (' + nome + ')');
    writeFileSync(join(PASTA_EXTENSAO, nome), txt.replace(/\r?\n/g, '\r\n'));
  }
  console.log('Extensão "Playhub (ponte do Lab Hub)" instalada em:', PASTA_EXTENSAO);
  await criarAtalho(cfg);
  if (pidRodando()) { await desligar(); }   // religa para ler a pasta nova do Playnite
  ligar();
  console.log('');
  console.log('  Agora FECHE e ABRA o Playnite (inclusive pela bandeja, perto do relógio)');
  console.log('  para ele carregar a extensão. Em até 1 minuto os jogos aparecem no Playhub.');
  console.log('  Daqui para frente: dois cliques no atalho "Playhub - ligar e desligar".');
}

async function remover() {
  await desligar();
  try { unlinkSync(INICIAR_WIN); console.log('Não liga mais sozinho com o Windows.'); } catch { /* */ }
  if (WIN) apagarAtalho();
  const pl = playniteDe(lerConfig(), biblioteca());
  if (pl && existsSync(pl.extensao)) { rmSync(pl.extensao, { recursive: true, force: true }); console.log('Extensão tirada do Playnite (feche e abra o Playnite).'); }
  console.log('Para desconectar este PC de vez, use "Desconectar" na aba PC do Playhub.');
}

// ---------------------------------------------------------------- comandos
const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === 'conectar') {
  if (!/^https:\/\/\S+$/.test(a1 || '') || !/^ph_[A-Za-z0-9_-]{30,80}$/.test(a2 || '')) {
    console.log('Uso: node playhub-agente.mjs conectar https://<painel> <chave ph_...>');
    process.exit(1);
  }
  const antigo = lerConfig() || {};
  const cfg = { painel: a1.replace(/\/$/, ''), chave: a2, ...(antigo.playnite ? { playnite: antigo.playnite } : {}) };
  gravarConfig(cfg);
  try {
    const oi = await painel(cfg, '/oi', { corpo: { versao: VERSAO, playnite: estadoPlaynite(cfg) } });
    console.log(`Conectado! Este PC aparece no Playhub como "${oi.nome}".`);
    console.log('Falta: node playhub-agente.mjs instalar');
  } catch (e) {
    console.log('Gravei a configuração, mas o painel não respondeu:', e.message);
  }
} else if (cmd === 'instalar') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  await instalar(a1).catch((e) => { console.log('Não instalei:', e.message); process.exit(1); });
} else if (cmd === 'remover') {
  await remover();
} else if (cmd === 'criar-atalho') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  const cfg = lerConfig();
  if (!cfg) { console.log('Conecte este PC primeiro (passo 2 da aba PC).'); process.exit(1); }
  await criarAtalho(cfg).catch((e) => { console.log(e.message); process.exit(1); });
  if (!pidRodando()) ligar();
} else if (cmd === 'alternar') {
  await alternar();
} else if (cmd === 'iniciar-com-windows') {
  if (!WIN) { console.log('Só no Windows.'); process.exit(1); }
  criarLaco();
  writeFileSync(INICIAR_WIN, `@echo off\r\nstart "Playhub agente" /min "${ARQ_LACO}"\r\n`);
  console.log('Pronto: o Playhub liga sozinho (minimizado) quando você entrar no Windows. O atalho continua desligando.');
} else if (cmd === 'parar-de-iniciar') {
  try { unlinkSync(INICIAR_WIN); console.log('O Playhub não liga mais sozinho com o Windows.'); } catch { console.log('Não estava ligando sozinho.'); }
} else if (cmd === 'ligar') {
  ligar();
} else if (cmd === 'desligar') {
  await desligar();
} else if (cmd === 'estado') {
  const cfgE = lerConfig();
  const pl = estadoPlaynite(cfgE);
  const onde = playniteDe(cfgE, biblioteca());
  console.log(`Agente: ${pidRodando() ? 'ligado' : 'desligado'} · versão ${VERSAO} · liga com o Windows: ${existsSync(INICIAR_WIN) ? 'sim' : 'não'}`);
  console.log(`Playnite: ${onde ? onde.programa + (onde.portatil ? ' (portátil)' : '') : 'não encontrado'} · extensão: ${pl.extensao ? 'instalada' : 'não instalada'} · lista: ${pl.lista_em || 'ainda não gravada'}`);
  if (pl.aviso) console.log('Aviso:', pl.aviso);
} else if (!cmd) {
  principal().catch((e) => { log('Erro inesperado:', e.stack || e.message); process.exit(1); });
} else {
  console.log('Comandos: conectar | instalar | criar-atalho | alternar | ligar | desligar | estado | iniciar-com-windows | parar-de-iniciar | remover | (vazio para rodar)');
}
