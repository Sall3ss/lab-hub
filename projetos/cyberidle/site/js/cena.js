// Cyberidle: cena lateral em canvas 2D. Só lê o estado do motor e os eventos; não decide nada
// do jogo. Lab Hub, Claude (Opus 5.5), 22/12/2026.
// Etapa 5 (22/12/2026): peso nos grandes momentos (tremida e zoom, nunca no HUD e nunca com
// "reduzir movimento"), especiais, escudo, camuflagem, inimigo travado, chuva ácida, carga do especial.
// Visual v2 (23/12/2026, pedido do dono: "mais bonito, estilo cyberpunk"): cidade em 6 camadas
// com céu, holo-painéis, carros voadores, letreiros que piscam, rua molhada refletindo a cidade,
// névoa e peças próprias de cada distrito; personagens com respiração, passo, preparo do golpe,
// recuo, clarão branco com separação de cor e morte em fatias "glitch"; faíscas, cortes, tiros
// com brilho, anéis hexagonais, Edinho voando e faixa de alerta do chefe.
// Tudo desenhado por código (nenhuma arte de outro jogo). Brilho por sprite pronto, não por
// shadowBlur a cada quadro (pesa no celular). "Reduzir movimento" desliga o que se mexe à toa.
import { CLASSES, TIPOS, FORMAS, distritoDaFase } from './dados.js';

const COR_CLASSE = { samurai: '#ff3cd2', monk: '#ffd23c', gunslinger: '#ffb03c', netrunner: '#c06bff', biohacker: '#39ff88' };

const L = 640;
const A = 320;
const LARG = L * 2;          // largura das camadas que repetem
const ESCALA = 2;
const CHAO = 262;
const FRENTE_TIME = 232;
const FRENTE_INIMIGO = 408;
const MATIZ_DISTRITO = [0, 95, 190, 320, 250];
const MAX_PARTICULAS = 220;

const movimentoReduzido = matchMedia('(prefers-reduced-motion: reduce)');

function aleatorioSemente(semente) {
  let x = semente * 9301 + 49297;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
}

/** Número fixo de 0 a 1 a partir de dois números (fatias e pisca-piscas estáveis). */
function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(h, a) {
  const [r, g, b] = hexRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}
function mistura(a, b, k) {
  const x = hexRgb(a);
  const y = hexRgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`;
}

function carregar(src) {
  return new Promise((ok, erro) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => erro(new Error(`Não carregou ${src}`));
    img.src = src;
  });
}

export async function carregarArte() {
  const personagens = ['samurai', 'monk', 'gunslinger', 'netrunner', 'biohacker'];
  const monstros = ['inseto', 'bolha', 'ciborgue', 'holograma', 'esqueleto', 'fera', 'daemon', 'mech', 'tita'];
  const arte = { personagens: {}, monstros: {} };
  await Promise.all([
    ...personagens.map(async (n) => { arte.personagens[n] = await carregar(`/assets/personagens/${n}.png`); }),
    ...monstros.map(async (n) => { arte.monstros[n] = await carregar(`/assets/monstros/${n}.png`); }),
  ]);
  return arte;
}

function tela(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ---------- peças do cenário (desenhadas uma vez por distrito) ----------

/** "Letra" de um alfabeto inventado: 5x5 pontos, espelhada para parecer escrita. */
function glifo(c, x, y, r) {
  for (let gy = 0; gy < 5; gy += 1) {
    for (let gx = 0; gx < 3; gx += 1) {
      if (r() < 0.5) {
        c.fillRect(x + gx, y + gy, 1, 1);
        c.fillRect(x + 4 - gx, y + gy, 1, 1);
      }
    }
  }
}

/** Letreiro de neon: moldura acesa, fundo translúcido e escrita inventada. */
function letreiro(c, x, y, w, h, cor, r, vertical) {
  c.save();
  c.shadowColor = cor;
  c.shadowBlur = 8;
  c.fillStyle = rgba(cor, 0.18);
  c.fillRect(x, y, w, h);
  c.strokeStyle = cor;
  c.lineWidth = 1;
  c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  c.fillStyle = cor;
  if (vertical) for (let gy = y + 3; gy + 5 < y + h - 2; gy += 7) glifo(c, x + Math.round((w - 5) / 2), gy, r);
  else for (let gx = x + 3; gx + 5 < x + w - 2; gx += 7) glifo(c, gx, y + Math.round((h - 5) / 2), r);
  c.restore();
}

function janelas(c, x, topo, w, base, r, cores, chance) {
  for (let wy = topo + 6; wy < base - 6; wy += 6) {
    for (let wx = x + 3; wx < x + w - 3; wx += 5) {
      if (r() < chance) {
        c.fillStyle = cores[Math.floor(r() * cores.length)];
        c.globalAlpha = 0.3 + r() * 0.5;
        c.fillRect(wx, wy, 2, 3);
      }
    }
  }
  c.globalAlpha = 1;
}

/** Holo-painel que flutua sobre a cidade (desenho abstrato, sem marca). */
function holoPainel(cor, r) {
  const w = 34 + Math.floor(r() * 16);
  const h = 22 + Math.floor(r() * 8);
  const t = tela(w + 8, h + 8);
  const c = t.getContext('2d');
  c.translate(4, 4);
  c.shadowColor = cor;
  c.shadowBlur = 6;
  c.fillStyle = rgba(cor, 0.22);
  c.fillRect(0, 0, w, h);
  c.strokeStyle = cor;
  c.strokeRect(0.5, 0.5, w - 1, h - 1);
  c.shadowBlur = 0;
  c.fillStyle = cor;
  c.strokeStyle = cor;
  const forma = Math.floor(r() * 4);
  const cx = w / 2;
  const cy = h / 2;
  c.beginPath();
  if (forma === 0) { // olho
    c.ellipse(cx, cy, w * 0.3, h * 0.22, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillRect(cx - 2, cy - 2, 4, 4);
  } else if (forma === 1) { // losango
    c.moveTo(cx, cy - h * 0.32); c.lineTo(cx + h * 0.32, cy); c.lineTo(cx, cy + h * 0.32); c.lineTo(cx - h * 0.32, cy); c.closePath();
    c.stroke();
  } else if (forma === 2) { // onda
    for (let i = 0; i <= w - 8; i += 2) c.lineTo(4 + i, cy + Math.sin(i * 0.5) * h * 0.25);
    c.stroke();
  } else { // barras
    for (let i = 0; i < 5; i += 1) { const bh = 3 + r() * h * 0.45; c.fillRect(6 + i * ((w - 12) / 5), cy + h * 0.3 - bh, 3, bh); }
  }
  c.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 1; y < h; y += 2) c.fillRect(0, y, w, 1);
  return t;
}

/** Cenário do distrito: céu, cidade ao longe, prédios perto, calçada e rua, primeiro plano. */
function construirCenario(d, indice) {
  const tema = indice % 5;
  const r = aleatorioSemente(indice + 7);
  const cores = [d.neon, d.neon2];
  const escuro = mistura(d.ceu[0], '#000000', 0.35);

  // céu (não repete: fica parado, com lua e brilho no horizonte)
  const ceu = tela(L, A);
  let c = ceu.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 240);
  g.addColorStop(0, d.ceu[0]);
  g.addColorStop(1, d.ceu[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, L, A);
  for (let i = 0; i < 70; i += 1) {
    c.fillStyle = r() < 0.2 ? d.neon2 : '#ffffff';
    c.globalAlpha = 0.15 + r() * 0.5;
    c.fillRect(Math.floor(r() * L), Math.floor(r() * 150), 1, 1);
  }
  c.globalAlpha = 1;
  // lua artificial com halo
  const lx = 470 + r() * 90;
  const ly = 58 + r() * 26;
  const halo = c.createRadialGradient(lx, ly, 6, lx, ly, 90);
  halo.addColorStop(0, rgba(d.neon2, 0.35));
  halo.addColorStop(1, rgba(d.neon2, 0));
  c.fillStyle = halo;
  c.fillRect(lx - 90, ly - 90, 180, 180);
  c.fillStyle = mistura(d.neon2, '#ffffff', 0.55);
  c.beginPath();
  c.arc(lx, ly, 20, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = ly - 20; y < ly + 20; y += 4) c.fillRect(lx - 22, y, 44, 1);
  // brilho da cidade no horizonte
  const hz = c.createLinearGradient(0, 150, 0, 240);
  hz.addColorStop(0, rgba(d.neon, 0));
  hz.addColorStop(1, rgba(d.neon, 0.28));
  c.fillStyle = hz;
  c.fillRect(0, 150, L, 90);
  if (tema === 2) { // Torre Cromo: a megatorre ao fundo
    c.fillStyle = mistura(d.ceu[1], '#000000', 0.25);
    c.fillRect(270, 18, 46, 230);
    c.fillRect(282, 0, 22, 20);
    c.fillStyle = rgba(d.neon, 0.5);
    for (let y = 30; y < 240; y += 10) c.fillRect(276, y, 34, 1);
  }

  // cidade ao longe (repete)
  const longe = tela(LARG, A);
  c = longe.getContext('2d');
  const antenas = [];
  const corLonge = mistura(d.ceu[1], '#000000', 0.55);
  for (let x = 0; x < LARG;) {
    const w = 22 + r() * 40;
    const alto = tema === 2 ? 110 + r() * 120 : 70 + r() * 110;
    const topo = 240 - alto;
    c.fillStyle = corLonge;
    c.fillRect(x, topo, w, alto + 10);
    if (tema === 2) { // torres de vidro: faixa clara de reflexo
      c.fillStyle = rgba(d.neon, 0.12);
      c.fillRect(x + w * 0.65, topo, w * 0.15, alto);
    }
    janelas(c, x, topo, w, 240, r, cores, 0.12);
    if (r() < 0.35) {
      const ax = Math.round(x + w * (0.3 + r() * 0.4));
      const ah = 8 + r() * 16;
      c.fillStyle = corLonge;
      c.fillRect(ax, topo - ah, 1, ah);
      antenas.push({ x: ax, y: Math.round(topo - ah - 1), fase: r() * 6 });
    }
    x += w + 1 + r() * 6;
  }
  if (tema === 1) { // Doca Ácida: guindastes
    for (let i = 0; i < 4; i += 1) {
      const gx = 80 + i * 310 + r() * 60;
      c.strokeStyle = mistura(d.ceu[1], '#000000', 0.3);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(gx, 240); c.lineTo(gx, 70); c.lineTo(gx + 90, 70); c.moveTo(gx - 30, 70); c.lineTo(gx, 70);
      c.moveTo(gx, 90); c.lineTo(gx + 60, 70);
      c.stroke();
      c.lineWidth = 1;
      for (let y = 80; y < 240; y += 8) { c.beginPath(); c.moveTo(gx - 3, y); c.lineTo(gx + 3, y + 8); c.stroke(); }
      c.beginPath(); c.moveTo(gx + 70, 70); c.lineTo(gx + 70, 120); c.stroke();
      antenas.push({ x: Math.round(gx + 88), y: 67, fase: r() * 6 });
    }
  }
  const holos = [];
  for (let i = 0; i < 3; i += 1) {
    holos.push({ img: holoPainel(cores[i % 2], r), x: 120 + i * 420 + r() * 120, y: 70 + r() * 60, fase: r() * 10 });
  }

  // prédios de perto (repete)
  const meio = tela(LARG, A);
  c = meio.getContext('2d');
  const letreiros = [];
  const topos = [];
  for (let x = 0; x < LARG;) {
    const w = 56 + r() * 80;
    const alto = 64 + r() * 96;
    const topo = 246 - alto;
    topos.push([x, topo, w]);
    const fachada = c.createLinearGradient(x, 0, x + w, 0);
    fachada.addColorStop(0, escuro);
    fachada.addColorStop(1, mistura(d.ceu[1], '#000000', 0.7));
    c.fillStyle = fachada;
    c.fillRect(x, topo, w, alto);
    c.fillStyle = rgba(d.neon2, 0.35);
    c.fillRect(x, topo, w, 1);
    janelas(c, x, topo + 4, w, 246, r, ['#ffcf8a', d.neon2], 0.06);
    // ar-condicionado e caixas no telhado
    for (let k = 0; k < 2; k += 1) if (r() < 0.6) { c.fillStyle = '#0b0e1d'; c.fillRect(x + 4 + r() * (w - 18), topo - 5, 10, 5); }
    if (r() < 0.55) { // faixa de luz vertical
      c.fillStyle = rgba(d.neon2, 0.5);
      c.fillRect(Math.round(x + w * (0.15 + r() * 0.7)), topo + 6, 1, alto - 20);
    }
    if (r() < 0.8) {
      const vertical = r() < 0.45;
      const lw = vertical ? 11 : 26 + Math.floor(r() * 26);
      const lh = vertical ? 30 + Math.floor(r() * 20) : 11;
      const lx2 = Math.round(x + 4 + r() * Math.max(1, w - lw - 8));
      const ly2 = Math.round(topo + 10 + r() * Math.max(1, alto - lh - 40));
      letreiro(c, lx2, ly2, lw, lh, cores[Math.floor(r() * 2)], r, vertical);
      letreiros.push({ x: lx2, y: ly2, w: lw, h: lh, pisca: r() < 0.35, fase: r() * 100 });
    }
    x += w + 4 + r() * 26;
  }
  // fios entre prédios
  c.strokeStyle = 'rgba(0,0,0,0.6)';
  c.lineWidth = 1;
  for (let i = 0; i + 1 < topos.length; i += 1) {
    if (r() < 0.5) continue;
    const [x1, t1, w1] = topos[i];
    const [x2, t2] = topos[i + 1];
    c.beginPath();
    c.moveTo(x1 + w1, t1 + 14);
    c.quadraticCurveTo((x1 + w1 + x2) / 2, Math.max(t1, t2) + 34, x2, t2 + 14);
    c.stroke();
  }
  if (tema === 1) { // contêineres empilhados no cais
    for (let x = 20; x < LARG; x += 180 + r() * 120) {
      const pilha = 2 + Math.floor(r() * 2);
      for (let k = 0; k < pilha; k += 1) {
        const cw = 44;
        const cy = 236 - (k + 1) * 14;
        const cx = x + (k % 2) * 10;
        c.fillStyle = ['#3a1e1e', '#1e2f3a', '#3a361e', '#1e3a2a'][Math.floor(r() * 4)];
        c.fillRect(cx, cy, cw, 13);
        c.fillStyle = 'rgba(0,0,0,0.35)';
        for (let lx3 = cx + 3; lx3 < cx + cw; lx3 += 4) c.fillRect(lx3, cy + 2, 1, 9);
      }
    }
  } else if (tema === 3) { // Mercado Fantasma: varal de lanternas e toldos
    for (let x = 0; x < LARG; x += 150 + r() * 80) {
      const y0 = 150 + r() * 20;
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      c.beginPath(); c.moveTo(x, y0); c.quadraticCurveTo(x + 60, y0 + 24, x + 120, y0); c.stroke();
      for (let k = 1; k < 6; k += 1) {
        const t = k / 6;
        const lx3 = x + 120 * t;
        const ly3 = y0 + 2 * (1 - t) * t * 24 + 2;
        const cor = k % 2 ? d.neon : d.neon2;
        c.save(); c.shadowColor = cor; c.shadowBlur = 6; c.fillStyle = cor; c.fillRect(Math.round(lx3) - 2, Math.round(ly3), 4, 5); c.restore();
      }
      c.fillStyle = rgba(d.neon, 0.5);
      for (let k = 0; k < 4; k += 1) c.fillRect(x + 10 + k * 26, 224, 20, 3);
      c.fillStyle = '#120a0e';
      c.fillRect(x + 8, 227, 100, 11);
    }
  } else if (tema === 4) { // Núcleo: pilares de dados
    for (let x = 30; x < LARG; x += 140 + r() * 60) {
      c.fillStyle = '#0a0716';
      c.fillRect(x, 120, 14, 120);
      c.fillStyle = rgba(d.neon, 0.6);
      for (let y = 124; y < 236; y += 6) if (r() < 0.6) c.fillRect(x + 3, y, 8, 2);
    }
  } else if (tema === 0) { // Neon Baixo: placas verticais longas
    for (let x = 60; x < LARG; x += 230 + r() * 90) letreiro(c, Math.round(x), 120 + Math.round(r() * 30), 11, 60, cores[Math.floor(r() * 2)], r, true);
  }

  // calçada e rua (repete, anda junto com o time)
  const chao = tela(LARG, A);
  c = chao.getContext('2d');
  c.fillStyle = '#121729';
  c.fillRect(0, 238, LARG, 22);
  c.fillStyle = '#1b2240';
  for (let x = 0; x < LARG; x += 24) c.fillRect(x, 238, 1, 21);
  c.fillRect(0, 238, LARG, 1);
  c.fillStyle = '#0a0d18';
  c.fillRect(0, 248, LARG, 1);
  c.save();
  c.fillStyle = d.neon;
  c.shadowColor = d.neon;
  c.shadowBlur = 8;
  c.fillRect(0, 259, LARG, 2);
  c.restore();
  const rua = c.createLinearGradient(0, 261, 0, A);
  rua.addColorStop(0, '#0b0e19');
  rua.addColorStop(1, '#05060c');
  c.fillStyle = rua;
  c.fillRect(0, 261, LARG, A - 261);
  c.fillStyle = '#d8b54a';
  c.globalAlpha = 0.45;
  for (let x = 0; x < LARG; x += 64) c.fillRect(x, 293, 30, 2);
  c.globalAlpha = 1;

  // primeiro plano escuro (só embaixo, nunca na frente dos lutadores)
  const frente = tela(LARG, A);
  c = frente.getContext('2d');
  c.fillStyle = '#020309';
  for (let x = 0; x < LARG;) {
    const tipo = r();
    if (tipo < 0.4) { // grade baixa
      const w = 60 + r() * 60;
      c.fillRect(x, 306, w, 3);
      for (let k = x; k < x + w; k += 10) c.fillRect(k, 306, 2, 14);
      x += w + 40 + r() * 80;
    } else if (tipo < 0.7) { // sacos e caixas
      c.beginPath(); c.ellipse(x + 10, 316, 12, 8, 0, 0, Math.PI * 2); c.ellipse(x + 26, 318, 10, 7, 0, 0, Math.PI * 2); c.fill();
      c.fillRect(x + 34, 304, 18, 16);
      x += 90 + r() * 120;
    } else { // poste baixo com luz
      c.fillRect(x, 298, 4, 22);
      c.fillStyle = rgba(d.neon2, 0.9);
      c.fillRect(x, 298, 4, 2);
      c.fillStyle = '#020309';
      x += 120 + r() * 140;
    }
  }

  return { tema, ceu, longe, meio, chao, frente, antenas, holos, letreiros, lua: { x: lx, y: ly } };
}

/** Brilho redondo pronto (desenhado com 'lighter': barato, sem shadowBlur por quadro). */
function spriteBrilho(cor) {
  const t = tela(64, 64);
  const c = t.getContext('2d');
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, rgba(cor, 1));
  g.addColorStop(0.25, rgba(cor, 0.55));
  g.addColorStop(1, rgba(cor, 0));
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return t;
}

function caminhoHex(ctx, x, y, raio) {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const px = x + Math.cos(a) * raio;
    const py = y + Math.sin(a) * raio;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

export class Cena {
  /** opcoes.vitrine: só a cidade e o time andando, sem barras (fundo da página inicial, 23/12). */
  constructor(canvas, arte, opcoes = {}) {
    this.vitrine = Boolean(opcoes.vitrine);
    this.frenteTime = FRENTE_TIME; // a página inicial muda para o time não ficar atrás do texto
    this.canvas = canvas;
    this.arte = arte;
    canvas.width = L * ESCALA;
    canvas.height = A * ESCALA;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.cenarios = new Map();
    this.tingidos = new Map();
    this.silhuetas = new Map();
    this.brilhos = new Map();
    // cidade pronta em 2 camadas (fundo e perto), refeita só quando o time anda ou o distrito muda
    this.cache = { fundo: tela(L, A), perto: tela(L, A), chave: '' };
    this.deslocamento = 0;
    this.visual = new Map();
    this.efeitos = [];
    this.particulas = [];
    this.numeros = [];
    this.faixa = null;  // faixa de alerta do chefe
    this.tempo = 0;
    this.trauma = 0;    // tremida: 0 a 1, cai sozinha; o maior evento manda (max, não soma)
    this.soco = 0;      // zoom rápido: 0 a 1
    this.clarao = 0;    // tela clara rápida (chefe vencido, renascimento)
    this.chuva = Array.from({ length: 70 }, (_, i) => ({ x: (i * 97) % L, y: (i * 53) % A, v: 0.35 + ((i * 7) % 5) * 0.07, perto: i % 3 === 0 }));
    this.carros = Array.from({ length: 5 }, (_, i) => ({ x: (i * 173) % L, y: 46 + ((i * 37) % 110), v: (i % 2 ? -1 : 1) * (0.02 + (i % 3) * 0.012), perto: i % 2 === 0 }));
  }

  /** Peso: tremida e zoom nos grandes momentos (nada com reduzir movimento). */
  impacto(trauma, soco = 0, clarao = 0) {
    if (movimentoReduzido.matches) return;
    this.trauma = Math.max(this.trauma, trauma);
    this.soco = Math.max(this.soco, soco);
    this.clarao = Math.max(this.clarao, clarao);
  }

  texto(x, y, texto, cor, grande = false, dur = 900) {
    this.numeros.push({ x, y, texto, cor, grande, t: 0, dur });
  }

  cenario(indice, distrito) {
    if (!this.cenarios.has(indice)) this.cenarios.set(indice, construirCenario(distrito, indice));
    return this.cenarios.get(indice);
  }

  brilho(cor) {
    if (!this.brilhos.has(cor)) this.brilhos.set(cor, spriteBrilho(cor));
    return this.brilhos.get(cor);
  }

  /** Mancha de luz: x, y no centro; raio em pixels do jogo; achatar < 1 deita a luz no chão. */
  luz(x, y, raio, cor, alfa = 1, achatar = 1, alvo = this.ctx) {
    if (alfa <= 0) return;
    const ctx = alvo;
    const antes = ctx.globalCompositeOperation;
    const alfaAntes = ctx.globalAlpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alfa);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.brilho(cor), x - raio, y - raio * achatar, raio * 2, raio * 2 * achatar);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = alfaAntes;
    ctx.globalCompositeOperation = antes;
  }

  /** Luz no chão embaixo de quem luta: duas elipses (barato; o brilho grande pesava no celular). */
  aura(x, y, raio, cor, alfa) {
    const ctx = this.ctx;
    ctx.fillStyle = rgba(cor, alfa * 0.6);
    ctx.beginPath();
    ctx.ellipse(x, y + 1, raio, raio * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba(cor, alfa);
    ctx.beginPath();
    ctx.ellipse(x, y + 1, raio * 0.6, raio * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Silhueta da arte numa cor só (clarão do golpe, separação de cor, entrada digital). */
  silhueta(img, cor) {
    let porCor = this.silhuetas.get(img);
    if (!porCor) { porCor = new Map(); this.silhuetas.set(img, porCor); }
    if (!porCor.has(cor)) {
      const t = tela(img.width, img.height);
      const c = t.getContext('2d');
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = cor;
      c.fillRect(0, 0, t.width, t.height);
      porCor.set(cor, t);
    }
    return porCor.get(cor);
  }

  /** Inimigo com a cor do distrito (matiz girado uma vez e guardado). */
  arteInimigo(forma, indiceDistrito) {
    const chave = `${forma}:${indiceDistrito % MATIZ_DISTRITO.length}`;
    if (this.tingidos.has(chave)) return this.tingidos.get(chave);
    const img = this.arte.monstros[forma];
    const matiz = MATIZ_DISTRITO[indiceDistrito % MATIZ_DISTRITO.length];
    let saida = img;
    if (matiz && 'filter' in CanvasRenderingContext2D.prototype) {
      const c = tela(img.width, img.height);
      const x = c.getContext('2d');
      x.filter = `hue-rotate(${matiz}deg)`;
      x.drawImage(img, 0, 0);
      saida = c;
    }
    this.tingidos.set(chave, saida);
    return saida;
  }

  vis(id) {
    let v = this.visual.get(id);
    if (!v) { v = { flash: 0, golpe: 0, dir: 1, recuo: 0, dirRecuo: 1, entrada: 0, morte: 0 }; this.visual.set(id, v); }
    return v;
  }

  posicaoHeroi(jogo, id) {
    const i = jogo.herois.findIndex((h) => h.id === id);
    const passo = jogo.herois.length > 4 ? 38 : 46;
    return { x: this.frenteTime - i * passo, y: CHAO + (i % 2) * 7 };
  }

  /** Arte de quem luta do nosso lado: classe ou forma hackeada (sem o tom do distrito). */
  arteLutador(h) {
    return h.comp ? this.arte.monstros[h.forma] : this.arte.personagens[CLASSES[h.classe].arte];
  }

  posicaoInimigo(jogo, id) {
    const i = jogo.inimigos.findIndex((e) => e.id === id);
    const v = this.vis(id);
    return { x: FRENTE_INIMIGO + i * 54 + v.entrada * 260, y: CHAO + (i % 2) * 7 };
  }

  particula(p) {
    if (this.particulas.length >= MAX_PARTICULAS) this.particulas.shift();
    this.particulas.push({ t: 0, g: 0, ...p });
  }

  faiscas(x, y, n, cor, dir = 1) {
    const qtd = movimentoReduzido.matches ? Math.min(n, 2) : n;
    for (let i = 0; i < qtd; i += 1) {
      const a = (Math.random() - 0.5) * 1.6 + (dir > 0 ? 0 : Math.PI);
      const vel = 0.08 + Math.random() * 0.14;
      this.particula({ tipo: 'faisca', x, y, vx: Math.cos(a) * vel, vy: Math.sin(a) * vel - 0.05, g: 0.0004, dur: 220 + Math.random() * 200, cor });
    }
  }

  receber(jogo, eventos) {
    const reduzido = movimentoReduzido.matches;
    for (const e of eventos) {
      if (e.tipo === 'onda') {
        for (const inim of jogo.inimigos) this.vis(inim.id).entrada = reduzido ? 0 : 1;
        const chefe = jogo.inimigos.find((x) => x.chefe);
        if (chefe) this.faixa = { t: 0, dur: reduzido ? 1800 : 2400, nome: FORMAS[chefe.forma]?.nome ?? 'Chefe' };
      } else if (e.tipo === 'golpe') {
        const v = this.vis(e.de);
        const de = this.posicaoHeroi(jogo, e.de);
        const quem = jogo.herois.find((h) => h.id === e.de);
        const classe = quem?.classe;
        const cor = quem?.comp ? TIPOS[quem.tipo].cor : COR_CLASSE[classe] ?? '#ffffff';
        if (e.estilo === 'perto') {
          v.golpe = 0.0001; v.dir = 1;
          this.efeitos.push({ tipo: 'arco', x: de.x + 50, y: de.y - 34, t: 0, dur: 230, cor, atraso: 80 });
        } else if (e.estilo === 'longe' && e.para) {
          v.recuo = 0.6; v.dirRecuo = -1;
          const para = this.posicaoInimigo(jogo, e.para);
          const corTiro = quem?.comp ? TIPOS[quem.tipo].cor : classe === 'biohacker' ? '#39ff88' : '#ffd23c';
          this.efeitos.push({ tipo: 'tiro', x0: de.x + 40, y0: de.y - 36, x1: para.x + 8, y1: para.y - 32, t: 0, dur: 150, cor: corTiro });
        } else if (e.estilo === 'area') {
          this.efeitos.push({ tipo: 'pulsoOrigem', x: de.x + 26, y: de.y - 38, t: 0, dur: 320, cor: '#c06bff' });
        }
      } else if (e.tipo === 'dano') {
        const p = this.posicaoInimigo(jogo, e.alvo);
        const v = this.vis(e.alvo);
        v.flash = 1; v.recuo = 1; v.dirRecuo = 1;
        if (e.estilo === 'area') this.efeitos.push({ tipo: 'anel', x: p.x + 20, y: p.y - 32, t: 0, dur: 320, cor: '#c06bff' });
        if (e.estilo === 'especial') this.efeitos.push({ tipo: 'anel', x: p.x + 20, y: p.y - 34, t: 0, dur: 380, cor: '#ffd23c' });
        const cor = e.escudo ? '#7ad7ff' : e.critico ? '#ffd23c' : e.vantagem ? '#ff9a3c' : e.desvantagem ? '#8f97b8' : '#ffffff';
        this.faiscas(p.x + 8, p.y - 34, e.critico ? 9 : 5, e.escudo ? '#7ad7ff' : e.critico ? '#ffd23c' : '#ffe9b0', 1);
        if (e.critico) this.impacto(0.12);
        this.numeros.push({ x: p.x + 18 + (Math.random() * 16 - 8), y: p.y - 72, texto: e.vantagem ? `${e.dano}!` : String(e.dano), cor, grande: e.critico || e.vantagem, t: 0, dur: 800 });
      } else if (e.tipo === 'escudoQuebrado') {
        const p = this.posicaoInimigo(jogo, e.alvo);
        this.efeitos.push({ tipo: 'anel', x: p.x + 16, y: p.y - 34, t: 0, dur: 500, cor: '#7ad7ff', grande: true });
        this.faiscas(p.x + 16, p.y - 34, 12, '#7ad7ff', 1);
        // só o texto se o inimigo segue vivo (se caiu no mesmo golpe, o "+Edinho" é que aparece)
        if (jogo.inimigos.find((x) => x.id === e.alvo)?.vida > 0) this.texto(p.x + 16, p.y - 96, 'ESCUDO QUEBRADO', '#7ad7ff', false, 900);
        this.impacto(0.25);
      } else if (e.tipo === 'especial') {
        const p = this.posicaoHeroi(jogo, e.de);
        const cor = COR_CLASSE[e.classe] ?? '#ffffff';
        const v = this.vis(e.de);
        v.flash = 1;
        if (e.classe === 'samurai' || e.classe === 'monk') { v.golpe = 0.0001; v.dir = 1; }
        this.texto(p.x + 16, p.y - 104, `${e.nome.toUpperCase()}!`, cor, true, 1200);
        this.efeitos.push({ tipo: 'aura', x: p.x + 24, y: p.y - 30, t: 0, dur: 600, cor });
        if (e.classe === 'samurai') this.efeitos.push({ tipo: 'corte', x0: p.x + 30, x1: L - 10, y: p.y - 30, t: 0, dur: 320, cor });
        else if (e.classe === 'netrunner' || e.classe === 'biohacker') this.efeitos.push({ tipo: 'anel', x: e.classe === 'netrunner' ? FRENTE_INIMIGO + 40 : FRENTE_TIME - 40, y: CHAO - 36, t: 0, dur: 700, cor, grande: true });
        this.impacto(0.35, 0.4);
      } else if (e.tipo === 'golpeInimigo') {
        const v = this.vis(e.de);
        const inim = jogo.inimigos.find((x) => x.id === e.de);
        const p = this.posicaoHeroi(jogo, e.alvo);
        const alvo = this.vis(e.alvo);
        alvo.flash = 1; alvo.recuo = 1; alvo.dirRecuo = -1;
        if (inim && FORMAS[inim.forma]?.alcance === 'longe') {
          const de = this.posicaoInimigo(jogo, e.de);
          v.recuo = 0.6; v.dirRecuo = 1;
          this.efeitos.push({ tipo: 'tiro', x0: de.x, y0: de.y - 36, x1: p.x + 30, y1: p.y - 34, t: 0, dur: 160, cor: '#ff4d6d' });
        } else {
          v.golpe = 0.0001; v.dir = -1;
        }
        this.faiscas(p.x + 30, p.y - 34, 4, '#ff8a8a', -1);
        this.numeros.push({ x: p.x + 20 + (Math.random() * 12 - 6), y: p.y - 70, texto: String(e.dano), cor: '#ff6b6b', t: 0, dur: 700 });
      } else if (e.tipo === 'cura') {
        const p = this.posicaoHeroi(jogo, e.alvo);
        this.efeitos.push({ tipo: 'cura', x: p.x + 24, y: p.y - 40, t: 0, dur: 650 });
        this.numeros.push({ x: p.x + 24, y: p.y - 72, texto: `+${e.valor}`, cor: '#39ff88', t: 0, dur: 750 });
        if (e.levantou) this.texto(p.x + 16, p.y - 100, 'DE PÉ!', '#39ff88', true, 1100);
      } else if (e.tipo === 'abate') {
        const v = this.vis(e.alvo);
        v.morte = 0.0001;
        v.flash = 1;
        const p = this.posicaoInimigo(jogo, e.alvo);
        v.ultimaPos = p;
        const cor = e.dobro ? '#ffd23c' : '#00e5ff';
        const n = reduzido ? 3 : e.chefe ? 26 : 12;
        for (let i = 0; i < n; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const vel = 0.04 + Math.random() * 0.12;
          this.particula({ tipo: 'bit', x: p.x + 20 + Math.random() * 16, y: p.y - 20 - Math.random() * 40, vx: Math.cos(a) * vel, vy: Math.sin(a) * vel - 0.06, g: 0.0002, dur: 500 + Math.random() * 400, cor: i % 3 ? cor : '#ffffff', tam: 2 });
        }
        // Edinho voa para o canto de cima, onde fica o saldo
        for (let i = 0; i < (reduzido ? 0 : e.chefe ? 8 : 3); i += 1) {
          this.particula({ tipo: 'moeda', x0: p.x + 20, y0: p.y - 40, x: p.x + 20, y: p.y - 40, dur: 650 + i * 90, cor });
        }
        this.numeros.push({ x: p.x + 20, y: p.y - 90, texto: `+${e.recompensa} Ⓔ`, cor, t: 0, dur: 900 });
        if (e.chefe) { this.efeitos.push({ tipo: 'anel', x: p.x + 30, y: p.y - 40, t: 0, dur: 700, cor: '#ff3cd2', grande: true }); this.impacto(0.85, 1, 0.5); }
      } else if (e.tipo === 'hack' && e.alvo) {
        const p = this.vis(e.alvo).ultimaPos ?? this.posicaoInimigo(jogo, e.alvo);
        this.efeitos.push({ tipo: 'anel', x: p.x + 16, y: p.y - 34, t: 0, dur: 900, cor: '#00e5ff', grande: true });
        this.numeros.push({ x: p.x + 16, y: p.y - 108, texto: e.novo ? 'HACKEADO!' : '+1 cópia', cor: '#00e5ff', grande: e.novo, t: 0, dur: 1400 });
        if (e.novo) this.impacto(0.3, 0.5);
      } else if (e.tipo === 'evoluiu') {
        const h = jogo.herois.find((x) => x.comp && x.forma === e.forma);
        if (h) {
          const p = this.posicaoHeroi(jogo, h.id);
          this.vis(h.id).flash = 1;
          this.efeitos.push({ tipo: 'anel', x: p.x + 16, y: p.y - 34, t: 0, dur: 900, cor: TIPOS[h.tipo].cor, grande: true });
          this.efeitos.push({ tipo: 'aura', x: p.x + 16, y: p.y - 30, t: 0, dur: 900, cor: TIPOS[h.tipo].cor });
          this.texto(p.x + 16, p.y - 108, 'EVOLUIU!', TIPOS[h.tipo].cor, true, 1400);
        }
        this.impacto(0.5, 0.7, 0.25);
      } else if (e.tipo === 'regra' && e.regra === 'acida') {
        for (const h of jogo.herois) if (!h.caido) { const p = this.posicaoHeroi(jogo, h.id); this.vis(h.id).flash = 0.6; this.texto(p.x + 16, p.y - 76, 'ácido', '#39ff88', false, 700); }
      } else if (e.tipo === 'regra' && e.regra === 'sobrecarga') {
        for (const inim of jogo.inimigos) if (inim.vida > 0) { const p = this.posicaoInimigo(jogo, inim.id); this.texto(p.x + 16, p.y - 92, '+15% ATQ', '#ff5a5a', false, 900); }
      } else if (e.tipo === 'renasceu') {
        this.impacto(0.6, 1, 1);
      }
    }
  }

  /**
   * Monta as 2 camadas prontas da cidade: "fundo" (céu e prédios ao longe) e "perto" (prédios perto,
   * névoa, calçada, rua e o reflexo). Durante a luta nada disso se mexe, então o quadro só copia
   * as duas; refaz quando o time anda ou o distrito muda (desempenho no celular, 23/12).
   */
  montarCidade(cen, d, offLonge, offMeio, offChao) {
    const chave = `${d.indice}|${offLonge}|${offMeio}|${offChao}`;
    if (this.cache.chave === chave) return;
    this.cache.chave = chave;
    let c = this.cache.fundo.getContext('2d');
    c.drawImage(cen.ceu, 0, 0);
    c.drawImage(cen.longe, offLonge, 0);
    c.drawImage(cen.longe, offLonge + LARG, 0);

    c = this.cache.perto.getContext('2d');
    c.clearRect(0, 0, L, A);
    c.drawImage(cen.meio, offMeio, 0);
    c.drawImage(cen.meio, offMeio + LARG, 0);
    // névoa baixa com a cor do distrito
    const nevoa = c.createLinearGradient(0, 170, 0, 250);
    nevoa.addColorStop(0, rgba(d.neon, 0));
    nevoa.addColorStop(1, rgba(d.neon, 0.13));
    c.fillStyle = nevoa;
    c.fillRect(0, 170, L, 80);
    c.drawImage(cen.chao, offChao, 0);
    c.drawImage(cen.chao, offChao + LARG, 0);
    // rua molhada: a cidade refletida (espelhada na linha de neon), mais fraca para baixo
    c.save();
    c.beginPath();
    c.rect(0, 262, L, A - 262);
    c.clip();
    c.globalAlpha = 0.34;
    c.translate(0, 518);
    c.scale(1, -1);
    c.drawImage(cen.meio, offMeio, 0);
    c.drawImage(cen.meio, offMeio + LARG, 0);
    c.restore();
    const fundoRua = c.createLinearGradient(0, 262, 0, A);
    fundoRua.addColorStop(0, 'rgba(5,6,12,0)');
    fundoRua.addColorStop(1, 'rgba(5,6,12,0.75)');
    c.fillStyle = fundoRua;
    c.fillRect(0, 262, L, A - 262);
    this.luz(cen.lua.x, 300, 60, d.neon2, 0.12, 0.25, c);
  }

  /** Cidade: céu, longe, holos, carros, perto, névoa, rua com reflexo. */
  desenharCidade(cen, d, dt, reduzido) {
    const ctx = this.ctx;
    const t = this.tempo;
    const deslocar = (fator) => Math.round(-((this.deslocamento * fator) % LARG));
    const offLonge = deslocar(0.12);
    const offMeio = deslocar(0.4);
    this.montarCidade(cen, d, offLonge, offMeio, deslocar(1));

    ctx.drawImage(this.cache.fundo, 0, 0);
    if (cen.tema === 4) { // Núcleo: anel gigante pulsando no céu
      const pulso = reduzido ? 0.5 : 0.5 + Math.sin(t * 0.002) * 0.5;
      ctx.strokeStyle = rgba(d.neon, 0.25 + pulso * 0.25);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(320, 120, 70 + pulso * 4, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(320, 120, 52, 0, Math.PI * 2); ctx.stroke();
      this.luz(320, 120, 60, d.neon, 0.2 + pulso * 0.2);
    }
    if (cen.tema === 2) { // Torre Cromo: holofotes varrendo o céu
      for (let i = 0; i < 2; i += 1) {
        const ang = -Math.PI / 2 + (reduzido ? (i ? 0.3 : -0.3) : Math.sin(t * 0.0005 + i * 2) * 0.5);
        const bx = 160 + i * 320;
        const g = ctx.createLinearGradient(bx, 240, bx + Math.cos(ang) * 260, 240 + Math.sin(ang) * 260);
        g.addColorStop(0, rgba(d.neon, 0.2));
        g.addColorStop(1, rgba(d.neon, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx - 3, 240);
        ctx.lineTo(bx + Math.cos(ang - 0.07) * 300, 240 + Math.sin(ang - 0.07) * 300);
        ctx.lineTo(bx + Math.cos(ang + 0.07) * 300, 240 + Math.sin(ang + 0.07) * 300);
        ctx.lineTo(bx + 3, 240);
        ctx.fill();
      }
    }

    for (const car of this.carros) if (!car.perto) this.carro(car, dt, reduzido, 0.6);
    for (const an of cen.antenas) {
      const x = (((an.x + offLonge) % LARG) + LARG) % LARG;
      if (x > L + 4) continue;
      const aceso = reduzido || Math.sin(t * 0.004 + an.fase) > 0.2;
      if (aceso) { ctx.fillStyle = 'rgba(255, 59, 59, 0.3)'; ctx.fillRect(Math.round(x) - 1, an.y - 1, 4, 4); ctx.fillStyle = '#ff3b3b'; ctx.fillRect(Math.round(x), an.y, 2, 2); }
    }
    for (const h of cen.holos) {
      const x = (((h.x + offLonge * 1.4) % LARG) + LARG) % LARG - 40;
      if (x > L) continue;
      // falha de imagem de vez em quando
      const falha = !reduzido && hash(Math.floor(t / 90), h.fase) < 0.06;
      const flutua = reduzido ? 0 : Math.sin(t * 0.0015 + h.fase) * 2;
      ctx.globalAlpha = falha ? 0.15 : 0.75 + (reduzido ? 0 : Math.sin(t * 0.01 + h.fase) * 0.08);
      ctx.drawImage(h.img, Math.round(x + (falha ? 3 : 0)), Math.round(h.y + flutua));
      ctx.globalAlpha = 1;
    }

    for (const car of this.carros) if (car.perto) this.carro(car, dt, reduzido, 1);

    ctx.drawImage(this.cache.perto, 0, 0);
    // letreiros com mau contato: apagam por instantes
    if (!reduzido) {
      ctx.fillStyle = 'rgba(4,5,12,0.78)';
      const ciclo = Math.floor(t / 70);
      for (const l of cen.letreiros) {
        if (!l.pisca) continue;
        if (hash(ciclo, l.fase) < 0.12 || (Math.floor(t / 2600 + l.fase) % 5 === 0 && hash(ciclo, l.fase + 1) < 0.5)) {
          const x = (((l.x + offMeio) % LARG) + LARG) % LARG;
          if (x < L) ctx.fillRect(Math.round(x) - 1, l.y - 1, l.w + 2, l.h + 2);
        }
      }
    }
  }

  carro(car, dt, reduzido, k) {
    const ctx = this.ctx;
    if (!reduzido) {
      car.x += car.v * dt * k;
      if (car.x > L + 30) car.x = -30;
      if (car.x < -30) car.x = L + 30;
    }
    const w = 9 * k + 3;
    ctx.fillStyle = k < 1 ? '#0a0c18' : '#05060d';
    ctx.fillRect(Math.round(car.x), Math.round(car.y), Math.round(w), 2 + Math.round(k));
    const frente = car.v > 0 ? car.x + w : car.x - 1;
    const tras = car.v > 0 ? car.x - 1 : car.x + w;
    ctx.fillStyle = '#fff6c8';
    ctx.fillRect(Math.round(frente), Math.round(car.y), 1, 1);
    ctx.fillStyle = '#ff3b5c';
    ctx.fillRect(Math.round(tras), Math.round(car.y + 1), 1, 1);
    if (k >= 1) { // só os carros de perto ganham farol com brilho (brilho custa no celular)
      ctx.fillStyle = 'rgba(255, 246, 200, 0.25)';
      ctx.fillRect(Math.round(car.v > 0 ? frente + 1 : frente - 6), Math.round(car.y) - 1, 6, 3);
    }
  }

  desenhar(jogo, dt) {
    const ctx = this.ctx;
    const reduzido = movimentoReduzido.matches;
    this.tempo += dt;
    const d = distritoDaFase(jogo.s.fase);
    const cen = this.cenario(d.indice, d);

    if (jogo.etapa === 'andando' && !reduzido) this.deslocamento += dt * 0.09;

    // peso: tremida (trauma ao quadrado) e zoom curto em volta do centro da luta
    let tx = 0, ty = 0, z = 1;
    if (!reduzido && (this.trauma > 0 || this.soco > 0)) {
      const amp = this.trauma * this.trauma * 7;
      tx = Math.sin(this.tempo * 0.09) * amp;
      ty = Math.cos(this.tempo * 0.11) * amp * 0.6;
      z = 1 + this.soco * 0.05;
    }
    this.trauma = Math.max(0, this.trauma - dt / 650);
    this.soco = Math.max(0, this.soco - dt / 260);
    ctx.setTransform(ESCALA * z, 0, 0, ESCALA * z, (L / 2) * ESCALA * (1 - z) + tx * ESCALA, (CHAO - 60) * ESCALA * (1 - z) + ty * ESCALA);

    this.desenharCidade(cen, d, dt, reduzido);

    // chuva: fina em toda a cidade; ácida e mais forte na Doca
    if (!reduzido) {
      const acida = d.regra === 'acida';
      ctx.fillStyle = acida ? 'rgba(57, 255, 136, 0.38)' : 'rgba(170, 200, 255, 0.16)';
      const qtd = acida ? this.chuva.length : 36;
      for (let i = 0; i < qtd; i += 1) {
        const g = this.chuva[i];
        g.y += dt * g.v;
        g.x -= dt * g.v * 0.25;
        if (g.y > A) { g.y -= A; g.x = (g.x + 211) % L; }
        if (g.x < 0) g.x += L;
        ctx.fillRect(Math.round(g.x), Math.round(g.y), 1, g.perto ? 9 : 6);
      }
    }

    // inimigos
    for (const e of jogo.inimigos) {
      const v = this.vis(e.id);
      if (v.entrada > 0) v.entrada = Math.max(0, v.entrada - dt / 700);
      if (e.vida <= 0 && !v.morte) v.morte = 0.0001;
      if (v.morte) v.morte = Math.min(1, v.morte + dt / 480);
      if (v.morte >= 1) continue;
      const p = this.posicaoInimigo(jogo, e.id);
      const img = this.arteInimigo(e.forma, d.indice);
      const escala = e.chefe ? 1.6 : 1;
      const centro = p.x + (img.width * escala) / 2;
      if (e.chefe && !v.morte) this.aura(centro, p.y, img.width * escala * 0.6, '#ff2d55', 0.25 + (reduzido ? 0 : Math.sin(this.tempo * 0.004) * 0.08));
      if (e.travado > 0 && !v.morte) {
        ctx.strokeStyle = '#c06bff';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.ellipse(centro, p.y + 1, img.width * escala * 0.42, 5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // camuflado: quase invisível (pisca de leve), só o ataque em área acerta
      const alfa = e.oculto > 0 && !v.morte ? (reduzido ? 0.25 : 0.18 + Math.abs(Math.sin(this.tempo * 0.01)) * 0.15) : 1;
      this.desenharAtor(img, p.x, p.y, escala, true, v, e.id, { parado: reduzido || e.travado > 0, alfa, dt, reduzido, entradaCor: d.neon2 });
      if (!v.morte && v.entrada < 0.5) {
        const topo = p.y - img.height * escala - 8;
        this.barra(centro, topo, e.vida / e.vidaMax, e.chefe ? '#ff3cd2' : '#ff4d6d', e.chefe ? 60 : 30);
        if (e.escudo > 0) this.barra(centro, topo - 6, e.escudo / e.escudoMax, '#7ad7ff', e.chefe ? 60 : 30);
      }
    }
    // time: de trás para a frente, para quem está na frente ficar por cima
    for (let i = jogo.herois.length - 1; i >= 0; i -= 1) {
      const h = jogo.herois[i];
      const v = this.vis(h.id);
      const p = this.posicaoHeroi(jogo, h.id);
      const img = this.arteLutador(h);
      // companheiro: menor que o inimigo original, cresce a cada estágio, com brilho da cor do tipo
      const escala = h.comp ? 0.72 + (h.estagio - 1) * 0.12 : 1;
      const corAura = h.comp ? TIPOS[h.tipo].cor : COR_CLASSE[h.classe];
      const centro = p.x + (img.width * escala) / 2;
      if (!h.caido) this.aura(centro, p.y, img.width * escala * 0.5, corAura, h.comp && h.estagio < 2 ? 0.12 : 0.2);
      this.desenharAtor(img, p.x, p.y, escala, false, v, h.id, {
        parado: reduzido || h.caido, andando: jogo.etapa === 'andando' && !h.caido, alfa: h.caido ? 0.3 : 1, dt, reduzido,
        contorno: h.comp && h.estagio > 1 ? TIPOS[h.tipo].cor : null,
      });
      if (!h.caido && !this.vitrine) {
        const topo = p.y - img.height * escala - 8;
        this.barra(centro, topo, h.vida / h.vidaMax, h.comp ? TIPOS[h.tipo].cor : '#39ff88', h.comp ? 24 : 30);
        if (!h.comp) this.barra(centro, topo + 6, jogo.carga(h.classe), '#ffd23c', 30, 2);
      }
    }

    this.desenharEfeitos(dt, reduzido);
    this.desenharParticulas(dt, reduzido);

    // primeiro plano: passa mais rápido que a rua
    const offFrente = Math.round(-((this.deslocamento * 1.5) % LARG));
    ctx.drawImage(cen.frente, 0, 296, LARG, A - 296, offFrente, 296, LARG, A - 296);
    ctx.drawImage(cen.frente, 0, 296, LARG, A - 296, offFrente + LARG, 296, LARG, A - 296);

    this.desenharNumeros(dt, reduzido);

    // por cima de tudo, sem tremida: faixa do chefe, clarão (a vinheta é do CSS)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.faixa) this.desenharFaixa(dt, reduzido);
    if (this.clarao > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${this.clarao * 0.35})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.clarao = Math.max(0, this.clarao - dt / 300);
    }

    // limpa visuais de quem já saiu
    if (this.visual.size > 200) {
      const vivos = new Set([...jogo.herois, ...jogo.inimigos].map((x) => x.id));
      for (const id of this.visual.keys()) if (!vivos.has(id)) this.visual.delete(id);
    }
  }

  desenharEfeitos(dt, reduzido) {
    const ctx = this.ctx;
    this.efeitos = this.efeitos.filter((f) => {
      f.t += dt;
      const tt = f.t - (f.atraso ?? 0);
      if (tt < 0) return true;
      const k = Math.min(1, tt / f.dur);
      if (f.tipo === 'tiro') {
        const x = f.x0 + (f.x1 - f.x0) * k;
        const y = f.y0 + (f.y1 - f.y0) * k;
        const dir = Math.sign(f.x1 - f.x0) || 1;
        if (k < 0.35) this.luz(f.x0, f.y0, 10, f.cor, (0.35 - k) * 2.6); // clarão do cano
        ctx.lineCap = 'round';
        ctx.strokeStyle = rgba(f.cor, 0.35);
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x - dir * 16, y); ctx.lineTo(x, y); ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x - dir * 9, y); ctx.lineTo(x, y); ctx.stroke();
        ctx.lineCap = 'butt';
        this.luz(x, y, 7, f.cor, 0.7);
      } else if (f.tipo === 'arco') { // corte de perto: meia-lua que some
        const a0 = -1.2;
        const a1 = a0 + 2.2 * (reduzido ? 1 : Math.min(1, k * 1.6));
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = rgba(f.cor, 0.45);
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(f.x - 10, f.y, 20, a0, a1); ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(f.x - 10, f.y, 20, a0 + 0.2, a1); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.tipo === 'anel' || f.tipo === 'pulsoOrigem') {
        const raio = (f.grande ? 60 : f.tipo === 'pulsoOrigem' ? 22 : 26) * (reduzido ? 1 : 0.3 + k * 0.7);
        const cor = f.cor ?? '#c06bff';
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = rgba(cor, 0.35);
        ctx.lineWidth = 5;
        caminhoHex(ctx, f.x, f.y, raio);
        ctx.stroke();
        ctx.strokeStyle = cor;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (k < 0.3) this.luz(f.x, f.y, raio * 0.8, cor, (0.3 - k) * 1.5);
      } else if (f.tipo === 'aura') {
        this.luz(f.x, f.y, 40, f.cor, (1 - k) * 0.7);
      } else if (f.tipo === 'corte') {
        const x = f.x0 + (f.x1 - f.x0) * (reduzido ? 1 : Math.min(1, k * 1.4));
        ctx.globalAlpha = 1 - k * 0.8;
        ctx.strokeStyle = rgba(f.cor, 0.4);
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(f.x0, f.y); ctx.lineTo(x, f.y - 6); ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
        this.luz(x, f.y - 6, 18, f.cor, 1 - k);
      } else if (f.tipo === 'cura') {
        ctx.fillStyle = '#39ff88';
        for (let i = 0; i < 3; i += 1) {
          const kk = Math.min(1, Math.max(0, k * 1.3 - i * 0.15));
          const sobe = reduzido ? i * 8 : kk * 22;
          ctx.globalAlpha = 1 - kk;
          const px = f.x - 10 + i * 10;
          const py = f.y - sobe + (i % 2) * 6;
          ctx.fillRect(px - 1, py - 4, 3, 9);
          ctx.fillRect(px - 4, py - 1, 9, 3);
        }
        ctx.globalAlpha = 1;
        this.luz(f.x, f.y, 20, '#39ff88', (1 - k) * 0.5);
      }
      return k < 1;
    });
  }

  desenharParticulas(dt, reduzido) {
    const ctx = this.ctx;
    this.particulas = this.particulas.filter((p) => {
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      if (p.tipo === 'moeda') {
        // curva até o canto de cima à esquerda (onde fica o saldo)
        const e = k * k;
        p.x = p.x0 + (10 - p.x0) * e;
        p.y = p.y0 + (6 - p.y0) * e - Math.sin(k * Math.PI) * 40;
        ctx.fillStyle = p.cor;
        ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 1, 1);
        this.luz(p.x, p.y, 7, p.cor, 0.6 * (1 - k * 0.5));
        return k < 1;
      }
      if (!reduzido) {
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      ctx.globalAlpha = 1 - k;
      if (p.tipo === 'faisca') {
        ctx.strokeStyle = p.cor;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 30, p.y - p.vy * 30); ctx.stroke();
      } else {
        const tam = p.tam ?? 2;
        ctx.fillStyle = p.cor;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), tam, tam);
      }
      ctx.globalAlpha = 1;
      return k < 1;
    });
  }

  desenharNumeros(dt, reduzido) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    this.numeros = this.numeros.filter((n) => {
      n.t += dt;
      const k = Math.min(1, n.t / n.dur);
      const y = n.y - (reduzido ? 0 : (1 - (1 - k) ** 2) * 24);
      // estoura grande e assenta (só sem "reduzir movimento")
      let pop = 1;
      if (!reduzido) {
        const pico = n.grande ? 1.5 : 1.2;
        if (k < 0.12) pop = 0.5 + (k / 0.12) * (pico - 0.5);
        else if (k < 0.25) pop = pico - ((k - 0.12) / 0.13) * (pico - 1);
      }
      ctx.save();
      ctx.translate(n.x, y);
      ctx.scale(pop, pop);
      ctx.font = `${n.grande ? 16 : 12}px "Tiny5", "JetBrains Mono", monospace`;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#05060d';
      ctx.strokeText(n.texto, 0, 0);
      ctx.fillStyle = n.cor;
      ctx.fillText(n.texto, 0, 0);
      ctx.restore();
      return k < 1;
    });
    if (this.numeros.length > 60) this.numeros.splice(0, this.numeros.length - 60);
  }

  /** Faixa de alerta quando o chefe entra (no tamanho real do canvas, sem tremida). */
  desenharFaixa(dt, reduzido) {
    const ctx = this.ctx;
    const f = this.faixa;
    f.t += dt;
    const k = f.t / f.dur;
    if (k >= 1) { this.faixa = null; return; }
    const W = this.canvas.width;
    const abre = reduzido ? 1 : Math.max(0, Math.min(1, k / 0.12, (1 - k) / 0.12));
    const alto = 110 * abre;
    const y = 190;
    const listra = 12 * abre;
    ctx.fillStyle = 'rgba(8, 2, 10, 0.84)';
    ctx.fillRect(0, y - alto / 2, W, alto);
    // listras de aviso em cima e embaixo
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y - alto / 2, W, listra);
    ctx.rect(0, y + alto / 2 - listra, W, listra);
    ctx.clip();
    ctx.fillStyle = '#ffd23c';
    ctx.fillRect(0, y - alto / 2, W, alto);
    ctx.fillStyle = '#140a00';
    const corre = reduzido ? 0 : (f.t * 0.12) % 32;
    for (let x = -alto - 40 + corre; x < W + 40; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, y - alto / 2); ctx.lineTo(x + 16, y - alto / 2); ctx.lineTo(x + 16 + alto, y + alto / 2); ctx.lineTo(x + alto, y + alto / 2);
      ctx.fill();
    }
    ctx.restore();
    if (abre > 0.6) {
      // o aviso pisca de cor no começo (só sem "reduzir movimento"), mas nunca some
      const pisca = !reduzido && k < 0.3 && Math.floor(f.t / 200) % 2 === 1;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 26px "Silkscreen", "JetBrains Mono", monospace';
      ctx.fillStyle = pisca ? '#ffd23c' : '#ff5a78';
      ctx.fillText('ALERTA: CHEFE DO DISTRITO', W / 2, y - 18);
      ctx.font = '40px "Tiny5", "JetBrains Mono", monospace';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#05060d';
      ctx.strokeText(f.nome.toUpperCase(), W / 2, y + 20);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(f.nome.toUpperCase(), W / 2, y + 20);
    }
  }

  /**
   * Um lutador: respiração (estica e encolhe a partir dos pés), passo com balanço, golpe com
   * preparo (recua antes de avançar), recuo quando apanha, clarão branco com separação de cor,
   * entrada "digitalizando" e morte em fatias que escorregam.
   */
  desenharAtor(img, x, y, escala, espelhar, v, id, o) {
    const ctx = this.ctx;
    const { dt, reduzido } = o;
    const w = img.width * escala;
    const h = img.height * escala;
    let dx = 0;
    let sx = 1;
    let sy = 1;
    if (v.golpe) {
      v.golpe = Math.min(1, v.golpe + dt / 300);
      const k = v.golpe;
      let avanco;
      if (k < 0.25) { avanco = -4 * (k / 0.25); sx = 1 - 0.05 * (k / 0.25); sy = 1 + 0.04 * (k / 0.25); }
      else if (k < 0.45) { avanco = -4 + 20 * ((k - 0.25) / 0.2); sx = 1.1; sy = 0.93; }
      else { const q = (k - 0.45) / 0.55; avanco = 16 * (1 - q) ** 2; sx = 1 + 0.1 * (1 - q); sy = 1 - 0.07 * (1 - q); }
      if (reduzido) { sx = 1; sy = 1; }
      dx += v.dir * avanco * (reduzido ? 0.5 : 1);
      if (v.golpe >= 1) v.golpe = 0;
    }
    if (v.recuo > 0) {
      if (!reduzido) dx += v.dirRecuo * v.recuo * 4;
      v.recuo = Math.max(0, v.recuo - dt / 180);
    }
    let dy = 0;
    if (!o.parado && !v.morte) {
      if (o.andando) {
        const fase = this.tempo * 0.014 + id;
        dy = -Math.abs(Math.sin(fase)) * 3;
        sy *= 1 + Math.abs(Math.cos(fase)) * 0.03;
      } else {
        const r = Math.sin(this.tempo * 0.0035 + id * 1.7);
        sy *= 1 + r * 0.025;
        sx *= 1 - r * 0.012;
      }
    }
    const base = x + dx + w / 2;
    ctx.save();
    // sombra no chão (não pula junto)
    ctx.globalAlpha = o.alfa * (v.morte ? 1 - v.morte : 1) * 0.55;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(base, y + 1, w * 0.36 * (1 + dy / 30), 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = o.alfa;
    ctx.translate(base, y + dy);
    ctx.scale(sx * (espelhar ? -1 : 1), sy);
    const x0 = -w / 2;
    const y0 = -h;

    if (v.morte) {
      // fatias que escorregam para os lados e somem
      const fatias = 7;
      const k = v.morte;
      ctx.globalAlpha = o.alfa * (1 - k);
      const fh = img.height / fatias;
      for (let i = 0; i < fatias; i += 1) {
        const desvio = reduzido ? 0 : (hash(i, id) - 0.5) * 2 * k * 22;
        ctx.drawImage(img, 0, i * fh, img.width, fh, x0 + desvio, y0 + i * fh * escala, w, fh * escala);
      }
      if (k < 0.25) {
        ctx.globalAlpha = (0.25 - k) * 4;
        ctx.drawImage(this.silhueta(img, '#ffffff'), x0, y0, w, h);
      }
      ctx.restore();
      return;
    }

    if (o.contorno) {
      // contorno brilhante do companheiro evoluído (silhueta colorida por trás)
      const sil = this.silhueta(img, o.contorno);
      ctx.globalAlpha = o.alfa * 0.55;
      ctx.drawImage(sil, x0 - 1, y0, w, h);
      ctx.drawImage(sil, x0 + 1, y0, w, h);
      ctx.drawImage(sil, x0, y0 - 1, w, h);
      ctx.globalAlpha = o.alfa;
    }
    if (v.entrada > 0 && !reduzido) {
      // chegando: aparece "digitalizado", na cor do distrito
      ctx.globalAlpha = o.alfa * Math.min(1, (1 - v.entrada) * 1.6 + 0.15);
      ctx.drawImage(img, x0, y0, w, h);
      ctx.globalAlpha = v.entrada * 0.9;
      ctx.drawImage(this.silhueta(img, o.entradaCor ?? '#00e5ff'), x0, y0, w, h);
      ctx.globalAlpha = o.alfa;
    } else {
      ctx.drawImage(img, x0, y0, w, h);
    }
    if (v.flash > 0) {
      const f = v.flash;
      if (!reduzido) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = f * 0.6;
        ctx.drawImage(this.silhueta(img, '#00e5ff'), x0 - 2 * f, y0, w, h);
        ctx.drawImage(this.silhueta(img, '#ff3cd2'), x0 + 2 * f, y0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = f * 0.75 * o.alfa;
      ctx.drawImage(this.silhueta(img, '#ffffff'), x0, y0, w, h);
      v.flash = Math.max(0, v.flash - dt / 200);
    }
    ctx.restore();
  }

  barra(centro, y, fracao, cor, w, alto = 4) {
    const ctx = this.ctx;
    const x = Math.round(centro - w / 2);
    const cheio = Math.max(0, Math.min(1, fracao)) * w;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x - 1, Math.round(y) - 1, w + 2, alto + 2);
    ctx.fillStyle = cor;
    ctx.fillRect(x, Math.round(y), cheio, alto);
    if (alto >= 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x, Math.round(y), cheio, 1);
    }
  }
}
