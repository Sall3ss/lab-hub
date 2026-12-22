// Cyberidle (recomeço de 22/12/2026): dados fixos do jogo e fórmulas.
// Idle lateral cyberpunk, original (nada de jogo existente). Lab Hub, Claude (Opus 5.5).

/** As 5 classes (arte do dono, feita no spritelab, em assets/personagens/). */
export const CLASSES = {
  samurai: {
    nome: 'Street Samurai', papel: 'Tanque', arte: 'samurai',
    descricao: 'Segura a linha de frente: os inimigos atacam ele primeiro.',
    vida: 130, ataque: 7, intervalo: 1100, tipo: 'perto', provoca: true,
  },
  monk: {
    nome: 'Cyber Monk', papel: 'Lutador', arte: 'monk',
    descricao: 'Socos rápidos; 1 em cada 4 golpes é crítico (dano em dobro).',
    vida: 95, ataque: 8, intervalo: 850, tipo: 'perto', critico: 0.25,
  },
  gunslinger: {
    nome: 'Gunslinger', papel: 'Atirador', arte: 'gunslinger',
    descricao: 'Tiros de longe, os mais rápidos do time.',
    vida: 70, ataque: 6, intervalo: 650, tipo: 'longe',
  },
  netrunner: {
    nome: 'Netrunner', papel: 'Hacker', arte: 'netrunner',
    descricao: 'Pulso de dados que acerta todos os inimigos de uma vez.',
    vida: 65, ataque: 6, intervalo: 1500, tipo: 'area', fatorArea: 0.6,
  },
  biohacker: {
    nome: 'Biohacker', papel: 'Suporte', arte: 'biohacker',
    descricao: 'Cura quem estiver mais ferido; sem ninguém ferido, atira.',
    vida: 75, ataque: 4, intervalo: 1300, tipo: 'longe', cura: 2.4,
  },
};
export const ORDEM_CLASSES = ['samurai', 'monk', 'gunslinger', 'netrunner', 'biohacker'];
export const TIME_MAX = 4;

/** Custo para recrutar o 2º, 3º e 4º membro do time. */
export const CUSTO_RECRUTA = [0, 100, 1_000, 8_000];

/** As 9 formas de inimigo (arte do dono em assets/monstros/). */
export const FORMAS = {
  inseto: { nome: 'Drone-inseto', vida: 0.8, ataque: 0.9, intervalo: 1100 },
  bolha: { nome: 'Bolha tóxica', vida: 1.2, ataque: 0.8, intervalo: 1500 },
  ciborgue: { nome: 'Ciborgue de gangue', vida: 1.0, ataque: 1.0, intervalo: 1300 },
  holograma: { nome: 'Holograma hostil', vida: 0.7, ataque: 1.2, intervalo: 1200 },
  esqueleto: { nome: 'Esqueleto cromado', vida: 0.9, ataque: 1.1, intervalo: 1250 },
  fera: { nome: 'Mecha-fera', vida: 1.3, ataque: 1.1, intervalo: 1400 },
  daemon: { nome: 'Daemon', vida: 1.1, ataque: 1.3, intervalo: 1350 },
  mech: { nome: 'Mech de segurança', vida: 1.6, ataque: 1.0, intervalo: 1600 },
  tita: { nome: 'Titã', vida: 2.0, ataque: 1.3, intervalo: 1700 },
};

/** Distritos: 10 fases cada, a 10ª é o chefe. Depois do 5º, repetem mais fortes. */
export const DISTRITOS = [
  { nome: 'Neon Baixo', ceu: ['#0a0620', '#2a0a3a'], neon: '#ff3cd2', neon2: '#00e5ff', formas: ['inseto', 'bolha', 'ciborgue'], chefe: 'mech' },
  { nome: 'Doca Ácida', ceu: ['#03110f', '#0b3a2c'], neon: '#39ff88', neon2: '#ffd23c', formas: ['bolha', 'fera', 'esqueleto'], chefe: 'fera' },
  { nome: 'Torre Cromo', ceu: ['#05081a', '#13254a'], neon: '#00e5ff', neon2: '#7a5cff', formas: ['holograma', 'ciborgue', 'mech'], chefe: 'tita' },
  { nome: 'Mercado Fantasma', ceu: ['#14060a', '#3a0f1c'], neon: '#ff5a5a', neon2: '#ffb03c', formas: ['esqueleto', 'daemon', 'holograma'], chefe: 'daemon' },
  { nome: 'Núcleo', ceu: ['#0b0614', '#26104a'], neon: '#c06bff', neon2: '#00e5ff', formas: ['daemon', 'mech', 'tita'], chefe: 'tita' },
];

export const ONDAS_POR_FASE = 3;
export const TEMPO_CHEFE = 30_000;
export const OFFLINE_MAX = 8 * 3600_000;
export const OFFLINE_FATOR = 0.6;

export function distritoDaFase(fase) {
  const i = Math.floor((fase - 1) / 10);
  return { indice: i, ...DISTRITOS[i % DISTRITOS.length], volta: Math.floor(i / DISTRITOS.length) };
}
export function rotuloFase(fase) {
  return `${Math.floor((fase - 1) / 10) + 1}-${((fase - 1) % 10) + 1}`;
}
export const ehChefe = (fase) => fase % 10 === 0;

/** Atributos de um membro do time no nível dado. */
export function atributos(classe, nivel) {
  const c = CLASSES[classe];
  return {
    vida: Math.round(c.vida * 1.1 ** (nivel - 1)),
    ataque: c.ataque * 1.11 ** (nivel - 1),
    intervalo: c.intervalo,
  };
}

/** Custo para subir do nível `nivel` para o próximo. */
export function custoNivel(nivel) {
  return Math.ceil(10 * 1.16 ** (nivel - 1));
}
/** Custo e quantidade de níveis para subir `vezes` (ou o máximo possível com `saldo`). */
export function compraNiveis(nivel, vezes, saldo) {
  let total = 0;
  let n = 0;
  const limite = vezes === 'max' ? Infinity : vezes;
  while (n < limite) {
    const c = custoNivel(nivel + n);
    if (vezes === 'max' && total + c > saldo) break;
    total += c;
    n += 1;
    if (n > 5000) break;
  }
  return { niveis: n, custo: total };
}

/** Inimigo comum da fase. */
export function inimigo(fase, forma) {
  const f = FORMAS[forma];
  return {
    forma,
    nome: f.nome,
    vida: Math.round(18 * 1.165 ** (fase - 1) * f.vida),
    ataque: 3 * 1.14 ** (fase - 1) * f.ataque,
    intervalo: f.intervalo,
    recompensa: Math.ceil(3 * 1.15 ** (fase - 1)),
    chefe: false,
  };
}
export function chefe(fase) {
  const d = distritoDaFase(fase);
  const base = inimigo(fase, d.chefe);
  return { ...base, nome: `Chefe: ${FORMAS[d.chefe].nome}`, vida: base.vida * 6, ataque: base.ataque * 2.2, recompensa: base.recompensa * 15, chefe: true };
}

/** Números curtos com vírgula (1,2K, 3,4M…), sempre do mesmo jeito. */
const SUFIXOS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
export function numero(n) {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) < 1000) return String(Math.floor(n));
  let i = 0;
  let v = n;
  while (Math.abs(v) >= 1000 && i < SUFIXOS.length - 1) { v /= 1000; i += 1; }
  return `${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0).replace('.', ',')}${SUFIXOS[i]}`;
}
export function duracao(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min`;
  return `${s} s`;
}
