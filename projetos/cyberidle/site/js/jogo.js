// Cyberidle: motor do jogo (sem tela). Luta automática em passos de 100 ms, ondas, chefe com
// tempo, recompensas, níveis, recrutas e ganho com a aba fechada. A cena e a interface só
// leem o estado e os eventos daqui. Lab Hub, Claude (Opus 5.5), 22/12/2026.
import {
  CLASSES, ORDEM_CLASSES, TIME_MAX, CUSTO_RECRUTA, ONDAS_POR_FASE, TEMPO_CHEFE, OFFLINE_MAX, OFFLINE_FATOR,
  atributos, compraNiveis, inimigo, chefe, distritoDaFase, ehChefe,
} from './dados.js';

export const PASSO = 100;
const ANDAR_FASE = 1400;
const ANDAR_ONDA = 900;

export function novoSalvo(classeInicial) {
  const agora = Date.now();
  return {
    v: 2, jogo: 'cyberidle', criadoEm: agora, salvoEm: agora,
    edinho: 0, edinhoTotal: 0, fase: 1, faseMax: 1, autoAvancar: true,
    time: [{ classe: classeInicial, nivel: 1 }],
    renda: 0, abates: 0, chefes: 0,
  };
}

export function salvoValido(s) {
  return Boolean(s && s.v === 2 && s.jogo === 'cyberidle' && Array.isArray(s.time) && s.time.length && s.time.every((m) => CLASSES[m.classe]));
}

const varia = () => 0.9 + Math.random() * 0.2;

export class Jogo {
  constructor(salvo) {
    this.s = salvo;
    this.eventos = [];
    this.relogio = 0;
    this.janelaGanho = 0;
    this.janelaTempo = 0;
    this.proximoId = 1;
    this.iniciarFase();
  }

  emitir(evento) {
    this.eventos.push(evento);
    if (this.eventos.length > 400) this.eventos.splice(0, this.eventos.length - 400);
  }

  /** Ordem na tela: tanques na frente. */
  ordenarTime() {
    this.s.time.sort((a, b) => ORDEM_CLASSES.indexOf(a.classe) - ORDEM_CLASSES.indexOf(b.classe));
  }

  montarHeroi(membro) {
    const a = atributos(membro.classe, membro.nivel);
    return { id: this.proximoId++, classe: membro.classe, vida: a.vida, vidaMax: a.vida, ataque: a.ataque, intervalo: a.intervalo, recarga: a.intervalo * Math.random(), caido: false };
  }

  iniciarFase() {
    this.ordenarTime();
    this.herois = this.s.time.map((m) => this.montarHeroi(m));
    this.inimigos = [];
    this.onda = 0;
    this.chefeRestante = 0;
    this.etapa = 'andando';
    this.tempoEtapa = ANDAR_FASE;
    this.emitir({ tipo: 'fase', fase: this.s.fase });
  }

  totalOndas() {
    return ehChefe(this.s.fase) ? 1 : ONDAS_POR_FASE;
  }

  gerarOnda() {
    const fase = this.s.fase;
    if (ehChefe(fase)) {
      this.inimigos = [{ id: this.proximoId++, ...chefe(fase), recarga: 1200 }];
      this.chefeRestante = TEMPO_CHEFE;
    } else {
      const d = distritoDaFase(fase);
      const qtd = 1 + (Math.random() < 0.55 ? 1 : 0) + (fase >= 4 && Math.random() < 0.35 ? 1 : 0);
      this.inimigos = Array.from({ length: qtd }, () => {
        const forma = d.formas[Math.floor(Math.random() * d.formas.length)];
        const e = inimigo(fase, forma);
        return { id: this.proximoId++, ...e, vidaMax: e.vida, recarga: 600 + Math.random() * e.intervalo };
      });
    }
    for (const e of this.inimigos) e.vidaMax = e.vida;
    this.etapa = 'luta';
    this.emitir({ tipo: 'onda', onda: this.onda, total: this.totalOndas() });
  }

  passo(dt = PASSO) {
    this.relogio += dt;
    this.medirRenda(dt);
    if (this.etapa === 'andando') {
      this.tempoEtapa -= dt;
      for (const h of this.herois) if (!h.caido) h.vida = Math.min(h.vidaMax, h.vida + h.vidaMax * 0.0015 * dt / 10);
      if (this.tempoEtapa <= 0) this.gerarOnda();
      return;
    }
    if (this.etapa !== 'luta') return;
    if (this.chefeRestante > 0) {
      this.chefeRestante -= dt;
      if (this.chefeRestante <= 0) { this.derrota('tempo'); return; }
    }
    for (const h of this.herois) {
      if (h.caido) continue;
      h.recarga -= dt;
      if (h.recarga <= 0) { h.recarga += h.intervalo; this.heroiAge(h); }
    }
    for (const e of this.inimigos) {
      if (e.vida <= 0) continue;
      e.recarga -= dt;
      if (e.recarga <= 0) { e.recarga += e.intervalo; this.inimigoAge(e); }
    }
    if (this.inimigos.every((e) => e.vida <= 0)) {
      this.onda += 1;
      if (this.onda >= this.totalOndas()) { this.venceuFase(); return; }
      this.inimigos = [];
      this.etapa = 'andando';
      this.tempoEtapa = ANDAR_ONDA;
      for (const h of this.herois) if (!h.caido) h.vida = Math.min(h.vidaMax, h.vida + h.vidaMax * 0.15);
    } else if (this.herois.every((h) => h.caido)) {
      this.derrota('time');
    }
  }

  alvoInimigo() {
    return this.inimigos.find((e) => e.vida > 0) ?? null;
  }

  ferir(e, dano, h, extra = {}) {
    const real = Math.max(1, Math.round(dano));
    e.vida -= real;
    this.emitir({ tipo: 'dano', alvo: e.id, de: h.id, dano: real, ...extra });
    if (e.vida <= 0) {
      e.vida = 0;
      this.s.edinho += e.recompensa;
      this.s.edinhoTotal += e.recompensa;
      this.janelaGanho += e.recompensa;
      this.s.abates += 1;
      this.emitir({ tipo: 'abate', alvo: e.id, recompensa: e.recompensa, chefe: e.chefe });
    }
  }

  heroiAge(h) {
    const c = CLASSES[h.classe];
    if (c.cura) {
      const ferido = this.herois.filter((x) => !x.caido && x.vida / x.vidaMax < 0.7).sort((a, b) => a.vida / a.vidaMax - b.vida / b.vidaMax)[0];
      if (ferido) {
        const cura = Math.round(h.ataque * c.cura * varia());
        ferido.vida = Math.min(ferido.vidaMax, ferido.vida + cura);
        this.emitir({ tipo: 'cura', de: h.id, alvo: ferido.id, valor: cura });
        return;
      }
    }
    if (c.tipo === 'area') {
      const vivos = this.inimigos.filter((e) => e.vida > 0);
      if (!vivos.length) return;
      this.emitir({ tipo: 'golpe', de: h.id, estilo: 'area' });
      for (const e of vivos) this.ferir(e, h.ataque * c.fatorArea * varia(), h, { estilo: 'area' });
      return;
    }
    const alvo = this.alvoInimigo();
    if (!alvo) return;
    const critico = Boolean(c.critico && Math.random() < c.critico);
    this.emitir({ tipo: 'golpe', de: h.id, para: alvo.id, estilo: c.tipo });
    this.ferir(alvo, h.ataque * varia() * (critico ? 2 : 1), h, { estilo: c.tipo, critico });
  }

  inimigoAge(e) {
    const vivos = this.herois.filter((h) => !h.caido);
    if (!vivos.length) return;
    const alvo = vivos.find((h) => CLASSES[h.classe].provoca) ?? vivos[0];
    const dano = Math.max(1, Math.round(e.ataque * varia()));
    alvo.vida -= dano;
    this.emitir({ tipo: 'golpeInimigo', de: e.id, alvo: alvo.id, dano });
    if (alvo.vida <= 0) {
      alvo.vida = 0;
      alvo.caido = true;
      this.emitir({ tipo: 'caido', alvo: alvo.id });
    }
  }

  venceuFase() {
    const fase = this.s.fase;
    if (ehChefe(fase)) { this.s.chefes += 1; this.emitir({ tipo: 'chefeVencido', fase }); }
    this.s.faseMax = Math.max(this.s.faseMax, fase + 1);
    if (this.s.autoAvancar) this.s.fase = fase + 1;
    this.emitir({ tipo: 'venceu', fase });
    this.iniciarFase();
  }

  derrota(motivo) {
    const fase = this.s.fase;
    this.s.autoAvancar = false;
    this.s.fase = Math.max(1, fase - 1);
    this.emitir({ tipo: 'derrota', fase, motivo });
    this.iniciarFase();
  }

  /** Renda média (Edinho/s) para o ganho com a aba fechada. */
  medirRenda(dt) {
    this.janelaTempo += dt;
    if (this.janelaTempo < 20_000) return;
    const atual = this.janelaGanho / (this.janelaTempo / 1000);
    this.s.renda = this.s.renda ? this.s.renda * 0.6 + atual * 0.4 : atual;
    this.janelaGanho = 0;
    this.janelaTempo = 0;
  }

  aplicarAusencia(ms) {
    const tempo = Math.min(ms, OFFLINE_MAX);
    const ganho = Math.floor((this.s.renda || 0) * (tempo / 1000) * OFFLINE_FATOR);
    if (ganho > 0) { this.s.edinho += ganho; this.s.edinhoTotal += ganho; }
    return { tempo, ganho, limitado: ms > OFFLINE_MAX };
  }

  // ---- ações do jogador -------------------------------------------------------------

  subirNivel(indice, vezes) {
    const membro = this.s.time[indice];
    if (!membro) return false;
    const { niveis, custo } = compraNiveis(membro.nivel, vezes, this.s.edinho);
    if (!niveis || custo > this.s.edinho) return false;
    this.s.edinho -= custo;
    membro.nivel += niveis;
    const h = this.herois.find((x) => x.classe === membro.classe);
    if (h) {
      const a = atributos(membro.classe, membro.nivel);
      const fracao = h.vidaMax ? h.vida / h.vidaMax : 1;
      h.vidaMax = a.vida;
      h.ataque = a.ataque;
      if (!h.caido) h.vida = Math.max(1, Math.round(a.vida * fracao));
    }
    this.emitir({ tipo: 'nivel', classe: membro.classe, nivel: membro.nivel });
    return true;
  }

  custoRecruta() {
    return this.s.time.length < TIME_MAX ? CUSTO_RECRUTA[this.s.time.length] : null;
  }

  recrutar(classe) {
    const custo = this.custoRecruta();
    if (custo === null || !CLASSES[classe] || this.s.time.some((m) => m.classe === classe) || this.s.edinho < custo) return false;
    this.s.edinho -= custo;
    const membro = { classe, nivel: 1 };
    this.s.time.push(membro);
    this.ordenarTime();
    this.herois.push(this.montarHeroi(membro));
    this.herois.sort((a, b) => ORDEM_CLASSES.indexOf(a.classe) - ORDEM_CLASSES.indexOf(b.classe));
    this.emitir({ tipo: 'recruta', classe });
    return true;
  }

  irParaFase(fase) {
    const f = Math.max(1, Math.min(this.s.faseMax, Math.floor(fase)));
    if (f === this.s.fase) return;
    this.s.fase = f;
    this.iniciarFase();
  }

  alternarAuto() {
    this.s.autoAvancar = !this.s.autoAvancar;
    if (this.s.autoAvancar && this.s.fase < this.s.faseMax && this.etapa === 'andando') this.iniciarFase();
  }
}
