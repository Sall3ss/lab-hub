#!/usr/bin/env node
// Modo escuta da Jean: prepara o "ouvido" local (modelo de portugues do Vosk) para o Pages.
// Lab Hub, Claude (Opus 5.5), 17/12/2026.
//
// Por que existe: o modelo tem 32 MB e o Pages recusa arquivo acima de 25 MiB. Em vez de
// guardar 32 MB no Git, o deploy baixa o modelo oficial (alphacephei.com, Apache 2.0),
// confere a impressao digital (sha256), empacota como o vosk-browser espera (.tar.gz) e
// divide em pedacos de 16 MB. A tela junta os pedacos e guarda no aparelho (Cache API).
//
// Uso:  node scripts/jean-escuta-modelo.mjs        (gera public/projetos/jean/escuta/modelo/)
// Sem rede ou com o arquivo diferente: avisa e sai com 0 (o hub publica; so a escuta fica
// indisponivel e a tela diz isso).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_MODELO = 'https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip';
const SHA256 = '6e1ce909032e1afa7a88e68a3d628ecafff302bdf195befab308826c395e93b7';
const PASTA_MODELO = 'vosk-model-small-pt-0.3';
const PEDACO = 16 * 1024 * 1024;

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'public/projetos/jean/escuta/modelo');
const manifesto = join(destino, 'manifesto.json');

if (existsSync(manifesto) && JSON.parse(readFileSync(manifesto, 'utf8')).sha256 === SHA256) {
  console.log('Modelo da escuta ja preparado.');
  process.exit(0);
}

const tmp = mkdtempSync(join(tmpdir(), 'jean-escuta-'));
try {
  const zip = join(tmp, 'modelo.zip');
  const cache = process.env.JEAN_ESCUTA_ZIP; // o deploy guarda o zip entre execucoes
  let bytes;
  if (cache && existsSync(cache)) bytes = readFileSync(cache);
  else {
    const r = await fetch(URL_MODELO);
    if (!r.ok) throw new Error('download respondeu ' + r.status);
    bytes = Buffer.from(await r.arrayBuffer());
    if (cache) { mkdirSync(dirname(cache), { recursive: true }); writeFileSync(cache, bytes); }
  }
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== SHA256) throw new Error('o arquivo baixado nao e o esperado (sha256 ' + sha.slice(0, 12) + '...)');
  writeFileSync(zip, bytes);
  execFileSync('unzip', ['-q', zip, '-d', tmp]);
  const tgz = join(tmp, 'modelo.tar.gz');
  execFileSync('tar', ['czf', tgz, '-C', tmp, PASTA_MODELO]);
  const todo = readFileSync(tgz);
  rmSync(destino, { recursive: true, force: true });
  mkdirSync(destino, { recursive: true });
  const partes = [];
  for (let i = 0; i * PEDACO < todo.length; i++) {
    const nome = `parte-${i + 1}.bin`;
    writeFileSync(join(destino, nome), todo.subarray(i * PEDACO, (i + 1) * PEDACO));
    partes.push(nome);
  }
  writeFileSync(manifesto, JSON.stringify({ sha256: SHA256, versao: SHA256.slice(0, 8), tamanho: todo.length, partes }, null, 2));
  console.log(`Modelo da escuta pronto: ${partes.length} pedacos, ${(todo.length / 1048576).toFixed(1)} MB.`);
} catch (e) {
  console.warn('AVISO: modelo da escuta nao preparado (' + e.message + '). O Modo escuta fica indisponivel nesta publicacao.');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
