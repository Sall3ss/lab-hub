// Cyberidle: cena lateral em canvas 2D. Cidade neon em 3 camadas (desenhada por código, uma vez
// por distrito), time à esquerda, inimigos vindo da direita. Só lê o estado do motor e os
// eventos; não decide nada do jogo. Lab Hub, Claude (Opus 5.5), 22/12/2026.
import { CLASSES, TIPOS, distritoDaFase } from './dados.js';

const L = 640;
const A = 320;
const ESCALA = 2;
const CHAO = 262;
const FRENTE_TIME = 232;
const FRENTE_INIMIGO = 408;
const MATIZ_DISTRITO = [0, 95, 190, 320, 250];

const movimentoReduzido = matchMedia('(prefers-reduced-motion: reduce)');

function aleatorioSemente(semente) {
  let x = semente * 9301 + 49297;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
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
    ...personagens.map(async (n) => { arte.personagens[n] = await carregar(`assets/personagens/${n}.png`); }),
    ...monstros.map(async (n) => { arte.monstros[n] = await carregar(`assets/monstros/${n}.png`); }),
  ]);
  return arte;
}

function tela(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Cenário do distrito: céu, prédios ao longe, prédios perto com letreiros, calçada e rua. */
function construirCenario(distrito, indice) {
  const r = aleatorioSemente(indice + 7);
  const larg = L * 2;

  const longe = tela(larg, A);
  let c = longe.getContext('2d');
  for (let x = 0; x < larg;) {
    const w = 28 + r() * 46;
    const h = 90 + r() * 120;
    c.fillStyle = '#0c0f22';
    c.fillRect(x, 236 - h, w, h + 10);
    for (let wy = 236 - h + 8; wy < 230; wy += 9) {
      for (let wx = x + 5; wx < x + w - 5; wx += 7) {
        if (r() < 0.16) {
          c.fillStyle = r() < 0.5 ? distrito.neon : distrito.neon2;
          c.globalAlpha = 0.35 + r() * 0.4;
          c.fillRect(wx, wy, 3, 4);
          c.globalAlpha = 1;
        }
      }
    }
    x += w + 2 + r() * 8;
  }

  const meio = tela(larg, A);
  c = meio.getContext('2d');
  for (let x = 0; x < larg;) {
    const w = 60 + r() * 80;
    const h = 70 + r() * 90;
    const topo = 246 - h;
    c.fillStyle = '#070914';
    c.fillRect(x, topo, w, h);
    c.fillStyle = '#111530';
    c.fillRect(x, topo, w, 3);
    // faixa de luz vertical
    if (r() < 0.6) {
      c.fillStyle = distrito.neon2;
      c.globalAlpha = 0.5;
      c.fillRect(x + w * (0.2 + r() * 0.6), topo + 6, 2, h - 20);
      c.globalAlpha = 1;
    }
    // letreiro
    if (r() < 0.75) {
      const lw = 22 + r() * 34;
      const lx = x + 6 + r() * Math.max(1, w - lw - 12);
      const ly = topo + 14 + r() * 30;
      const cor = r() < 0.5 ? distrito.neon : distrito.neon2;
      c.shadowColor = cor;
      c.shadowBlur = 10;
      c.strokeStyle = cor;
      c.lineWidth = 2;
      c.strokeRect(lx, ly, lw, 11);
      c.fillStyle = cor;
      c.globalAlpha = 0.25;
      c.fillRect(lx, ly, lw, 11);
      c.globalAlpha = 1;
      c.shadowBlur = 0;
    }
    x += w + 6 + r() * 30;
  }

  const chao = tela(larg, A);
  c = chao.getContext('2d');
  c.fillStyle = '#151a2e';
  c.fillRect(0, 238, larg, 22);
  c.fillStyle = '#1c2340';
  for (let x = 0; x < larg; x += 32) c.fillRect(x, 238, 1, 22);
  c.fillStyle = distrito.neon;
  c.shadowColor = distrito.neon;
  c.shadowBlur = 8;
  c.fillRect(0, 259, larg, 2);
  c.shadowBlur = 0;
  c.fillStyle = '#0b0d16';
  c.fillRect(0, 261, larg, A - 261);
  c.fillStyle = '#d8b54a';
  c.globalAlpha = 0.55;
  for (let x = 0; x < larg; x += 64) c.fillRect(x, 292, 34, 3);
  c.globalAlpha = 1;
  // poças com reflexo
  for (let i = 0; i < 6; i += 1) {
    c.fillStyle = r() < 0.5 ? distrito.neon : distrito.neon2;
    c.globalAlpha = 0.12;
    c.beginPath();
    c.ellipse(r() * larg, 272 + r() * 40, 18 + r() * 20, 3, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  return { longe, meio, chao };
}

export class Cena {
  constructor(canvas, arte) {
    this.canvas = canvas;
    this.arte = arte;
    canvas.width = L * ESCALA;
    canvas.height = A * ESCALA;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.cenarios = new Map();
    this.tingidos = new Map();
    this.deslocamento = 0;
    this.visual = new Map();
    this.efeitos = [];
    this.numeros = [];
    this.tempo = 0;
    this.distritoAtual = -1;
  }

  cenario(indice, distrito) {
    if (!this.cenarios.has(indice)) this.cenarios.set(indice, construirCenario(distrito, indice));
    return this.cenarios.get(indice);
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
    if (!v) { v = { flash: 0, avanco: 0, entrada: 0, morte: 0 }; this.visual.set(id, v); }
    return v;
  }

  posicaoHeroi(jogo, id) {
    const i = jogo.herois.findIndex((h) => h.id === id);
    const passo = jogo.herois.length > 4 ? 38 : 46;
    return { x: FRENTE_TIME - i * passo, y: CHAO + (i % 2) * 7 };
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

  receber(jogo, eventos) {
    for (const e of eventos) {
      if (e.tipo === 'onda') {
        for (const inim of jogo.inimigos) this.vis(inim.id).entrada = movimentoReduzido.matches ? 0 : 1;
      } else if (e.tipo === 'golpe') {
        const v = this.vis(e.de);
        if (e.estilo === 'perto') v.avanco = 1;
        const de = this.posicaoHeroi(jogo, e.de);
        const quem = jogo.herois.find((h) => h.id === e.de);
        const classe = quem?.classe;
        if (e.estilo === 'longe' && e.para) {
          const para = this.posicaoInimigo(jogo, e.para);
          const cor = quem?.comp ? TIPOS[quem.tipo].cor : classe === 'biohacker' ? '#39ff88' : '#ffd23c';
          this.efeitos.push({ tipo: 'tiro', x0: de.x + 14, y0: de.y - 34, x1: para.x - 8, y1: para.y - 30, t: 0, dur: 160, cor });
        } else if (e.estilo === 'area') {
          this.efeitos.push({ tipo: 'pulsoOrigem', x: de.x, y: de.y - 36, t: 0, dur: 300 });
        }
      } else if (e.tipo === 'dano') {
        const p = this.posicaoInimigo(jogo, e.alvo);
        this.vis(e.alvo).flash = 1;
        if (e.estilo === 'area') this.efeitos.push({ tipo: 'anel', x: p.x, y: p.y - 30, t: 0, dur: 320, cor: '#c06bff' });
        const cor = e.critico ? '#ffd23c' : e.vantagem ? '#ff9a3c' : e.desvantagem ? '#8f97b8' : '#ffffff';
        this.numeros.push({ x: p.x + (Math.random() * 16 - 8), y: p.y - 70, texto: e.vantagem ? `${e.dano}!` : String(e.dano), cor, grande: e.critico || e.vantagem, t: 0, dur: 750 });
      } else if (e.tipo === 'golpeInimigo') {
        const v = this.vis(e.de);
        v.avanco = -1;
        const p = this.posicaoHeroi(jogo, e.alvo);
        this.vis(e.alvo).flash = 1;
        this.numeros.push({ x: p.x + (Math.random() * 12 - 6), y: p.y - 70, texto: String(e.dano), cor: '#ff6b6b', t: 0, dur: 700 });
      } else if (e.tipo === 'cura') {
        const p = this.posicaoHeroi(jogo, e.alvo);
        this.efeitos.push({ tipo: 'cura', x: p.x, y: p.y - 40, t: 0, dur: 600 });
        this.numeros.push({ x: p.x, y: p.y - 72, texto: `+${e.valor}`, cor: '#39ff88', t: 0, dur: 750 });
      } else if (e.tipo === 'abate') {
        const v = this.vis(e.alvo);
        v.morte = 0.0001;
        const p = this.posicaoInimigo(jogo, e.alvo);
        v.ultimaPos = p;
        this.numeros.push({ x: p.x, y: p.y - 90, texto: `+${e.recompensa} Ⓔ`, cor: '#00e5ff', t: 0, dur: 900 });
        if (e.chefe) this.efeitos.push({ tipo: 'anel', x: p.x, y: p.y - 40, t: 0, dur: 700, cor: '#ff3cd2', grande: true });
      } else if (e.tipo === 'hack' && e.alvo) {
        const p = this.vis(e.alvo).ultimaPos ?? this.posicaoInimigo(jogo, e.alvo);
        this.efeitos.push({ tipo: 'anel', x: p.x + 16, y: p.y - 34, t: 0, dur: 900, cor: '#00e5ff', grande: true });
        this.numeros.push({ x: p.x + 16, y: p.y - 108, texto: e.novo ? 'HACKEADO!' : '+1 cópia', cor: '#00e5ff', grande: e.novo, t: 0, dur: 1400 });
      } else if (e.tipo === 'evoluiu') {
        const h = jogo.herois.find((x) => x.comp && x.forma === e.forma);
        if (h) {
          const p = this.posicaoHeroi(jogo, h.id);
          this.vis(h.id).flash = 1;
          this.efeitos.push({ tipo: 'anel', x: p.x + 16, y: p.y - 34, t: 0, dur: 900, cor: TIPOS[h.tipo].cor, grande: true });
        }
      }
    }
  }

  desenhar(jogo, dt) {
    const ctx = this.ctx;
    const reduzido = movimentoReduzido.matches;
    this.tempo += dt;
    const d = distritoDaFase(jogo.s.fase);
    const cen = this.cenario(d.indice, d);

    if (jogo.etapa === 'andando' && !reduzido) this.deslocamento += dt * 0.09;

    ctx.setTransform(ESCALA, 0, 0, ESCALA, 0, 0);
    const ceu = ctx.createLinearGradient(0, 0, 0, A);
    ceu.addColorStop(0, d.ceu[0]);
    ceu.addColorStop(0.75, d.ceu[1]);
    ctx.fillStyle = ceu;
    ctx.fillRect(0, 0, L, A);
    const camada = (img, fator) => {
      const off = -((this.deslocamento * fator) % (L * 2));
      ctx.drawImage(img, off, 0);
      ctx.drawImage(img, off + L * 2, 0);
    };
    camada(cen.longe, 0.18);
    camada(cen.meio, 0.45);
    camada(cen.chao, 1);

    // inimigos
    for (const e of jogo.inimigos) {
      const v = this.vis(e.id);
      if (v.entrada > 0) v.entrada = Math.max(0, v.entrada - dt / 700);
      if (e.vida <= 0 && !v.morte) v.morte = 0.0001;
      if (v.morte) v.morte = Math.min(1, v.morte + dt / 450);
      if (v.morte >= 1) continue;
      const p = this.posicaoInimigo(jogo, e.id);
      const img = this.arteInimigo(e.forma, d.indice);
      const escala = e.chefe ? 1.6 : 1;
      this.desenharAtor(img, p.x, p.y, escala, true, v, e.id, reduzido);
      if (!v.morte) this.barra(p.x + (img.width * escala) / 2, p.y - img.height * escala - 8, e.vida / e.vidaMax, e.chefe ? '#ff3cd2' : '#ff4d6d', e.chefe ? 60 : 30);
    }
    // time
    // time: de trás para a frente, para quem está na frente ficar por cima
    for (let i = jogo.herois.length - 1; i >= 0; i -= 1) {
      const h = jogo.herois[i];
      const v = this.vis(h.id);
      const p = this.posicaoHeroi(jogo, h.id);
      const img = this.arteLutador(h);
      // companheiro: menor que o inimigo original, cresce a cada estágio, com brilho da cor do tipo
      const escala = h.comp ? 0.72 + (h.estagio - 1) * 0.12 : 1;
      ctx.globalAlpha = h.caido ? 0.3 : 1;
      this.desenharAtor(img, p.x, p.y, escala, false, v, h.id, reduzido || h.caido, jogo.etapa === 'andando' && !h.caido, h.comp && h.estagio > 1 ? TIPOS[h.tipo].cor : null);
      ctx.globalAlpha = 1;
      if (!h.caido) this.barra(p.x + (img.width * escala) / 2, p.y - img.height * escala - 8, h.vida / h.vidaMax, h.comp ? TIPOS[h.tipo].cor : '#39ff88', h.comp ? 24 : 30);
    }

    // efeitos
    this.efeitos = this.efeitos.filter((f) => {
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      if (f.tipo === 'tiro') {
        const x = f.x0 + (f.x1 - f.x0) * k;
        const y = f.y0 + (f.y1 - f.y0) * k;
        ctx.strokeStyle = f.cor;
        ctx.lineWidth = 2;
        ctx.shadowColor = f.cor;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(x - 10, y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (f.tipo === 'anel' || f.tipo === 'pulsoOrigem') {
        const raio = (f.grande ? 60 : f.tipo === 'pulsoOrigem' ? 22 : 26) * (reduzido ? 1 : 0.3 + k * 0.7);
        ctx.strokeStyle = f.cor ?? '#c06bff';
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(f.x, f.y, raio, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.tipo === 'cura') {
        ctx.fillStyle = '#39ff88';
        ctx.globalAlpha = 1 - k;
        const sobe = reduzido ? 0 : k * 16;
        ctx.fillRect(f.x - 1, f.y - 5 - sobe, 3, 11);
        ctx.fillRect(f.x - 5, f.y - 1 - sobe, 11, 3);
        ctx.globalAlpha = 1;
      }
      return k < 1;
    });

    // números
    ctx.textAlign = 'center';
    this.numeros = this.numeros.filter((n) => {
      n.t += dt;
      const k = Math.min(1, n.t / n.dur);
      const y = n.y - (reduzido ? 0 : k * 22);
      ctx.font = `bold ${n.grande ? 15 : 11}px "JetBrains Mono", monospace`;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#05060d';
      ctx.strokeText(n.texto, n.x, y);
      ctx.fillStyle = n.cor;
      ctx.fillText(n.texto, n.x, y);
      ctx.globalAlpha = 1;
      return k < 1;
    });
    if (this.numeros.length > 60) this.numeros.splice(0, this.numeros.length - 60);

    // limpa visuais de quem já saiu
    if (this.visual.size > 200) {
      const vivos = new Set([...jogo.herois, ...jogo.inimigos].map((x) => x.id));
      for (const id of this.visual.keys()) if (!vivos.has(id)) this.visual.delete(id);
    }
  }

  desenharAtor(img, x, y, escala, espelhar, v, id, parado, andando = false, brilho = null) {
    const ctx = this.ctx;
    const w = img.width * escala;
    const h = img.height * escala;
    let dx = 0;
    if (v.avanco) {
      const passo = Math.sin(Math.min(1, Math.abs(v.avanco)) * Math.PI);
      dx = (v.avanco > 0 ? 1 : -1) * passo * 12;
      v.avanco = v.avanco > 0 ? Math.max(0, v.avanco - 0.12) : Math.min(0, v.avanco + 0.12);
      if (Math.abs(v.avanco) < 0.05) v.avanco = 0;
    }
    const respira = parado ? 0 : Math.sin(this.tempo * (andando ? 0.012 : 0.004) + id) * (andando ? 2 : 1.2);
    const queda = v.morte ? v.morte * 10 : 0;
    ctx.save();
    if (v.morte) ctx.globalAlpha = 1 - v.morte;
    ctx.translate(x + dx, y - h + respira + queda);
    if (espelhar) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    // sombra no chão
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(w / 2, h - respira - queda + 1, w * 0.36, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    if (brilho) { ctx.shadowColor = brilho; ctx.shadowBlur = 8; }
    ctx.drawImage(img, 0, 0, w, h);
    ctx.shadowBlur = 0;
    if (v.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = v.flash * 0.55;
      ctx.drawImage(img, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      v.flash = Math.max(0, v.flash - 0.15);
    }
    ctx.restore();
  }

  barra(centro, y, fracao, cor, w) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(centro - w / 2, y, w, 4);
    ctx.fillStyle = cor;
    ctx.fillRect(centro - w / 2, y, Math.max(0, Math.min(1, fracao)) * w, 4);
  }
}
