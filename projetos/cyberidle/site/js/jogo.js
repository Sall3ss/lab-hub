// Cyberidle: motor do jogo (sem tela). Luta automática em passos de 100 ms, ondas, chefe com
// tempo, recompensas, níveis, recrutas e ganho com a aba fechada. A cena e a interface só
// leem o estado e os eventos daqui. Lab Hub, Claude (Opus 5.5), 22/12/2026.
// Etapa 2 (22/12/2026): companheiros hackeados dos inimigos, tipos e evolução.
// Etapa 3 (22/12/2026): chips com raridade nos membros do time, baús e forja.
import {
  CLASSES, ORDEM_CLASSES, TIME_MAX, CUSTO_RECRUTA, ONDAS_POR_FASE, TEMPO_CHEFE, OFFLINE_MAX, OFFLINE_FATOR,
  atributos, compraNiveis, inimigo, chefe, distritoDaFase, ehChefe,
  ENCAIXES, FUNDIR, ORDEM_CHIPS, BAU_INIMIGO, BAU_CHEFE_REPETIDO, chipValido, atributosMembro, sortearRaridade, custoBau,
  FORMAS, HACK_CHANCE, HACK_NETRUNNER, CAMPO_MAX, FASE_2O_CAMPO, COPIAS_EVOLUIR, atributosCompanheiro, fatorTipo,
} from './dados.js';

export const PASSO = 100;
const ANDAR_FASE = 1400;
const ANDAR_ONDA = 900;

export function novoSalvo(classeInicial) {
  const agora = Date.now();
  return {
    v: 2, jogo: 'cyberidle', criadoEm: agora, salvoEm: agora,
    edinho: 0, edinhoTotal: 0, fase: 1, faseMax: 1, autoAvancar: true,
    time: [{ classe: classeInicial, nivel: 1, chips: [null, null] }],
    renda: 0, abates: 0, chefes: 0,
    colecao: {}, campo: [], ritmo: 0, hacks: 0,
    chips: {}, baus: { comum: 0, chefe: 0 },
  };
}

/** Completa salvos antigos (antes da etapa 2) com os campos novos. */
export function normalizarSalvo(s) {
  if (!s.colecao || typeof s.colecao !== 'object') s.colecao = {};
  for (const forma of Object.keys(s.colecao)) if (!FORMAS[forma]) delete s.colecao[forma];
  if (!Array.isArray(s.campo)) s.campo = [];
  s.campo = s.campo.filter((f, i, l) => s.colecao[f] && l.indexOf(f) === i).slice(0, CAMPO_MAX);
  s.ritmo ||= 0;
  s.hacks ||= 0;
  // etapa 3: estoque de chips {chave: quantidade}, baús e encaixes de cada membro
  if (!s.chips || typeof s.chips !== 'object') s.chips = {};
  for (const [chave, n] of Object.entries(s.chips)) if (!chipValido(chave) || !(n > 0)) delete s.chips[chave];
  if (!s.baus || typeof s.baus !== 'object') s.baus = {};
  s.baus.comum = Math.max(0, Math.floor(s.baus.comum || 0));
  s.baus.chefe = Math.max(0, Math.floor(s.baus.chefe || 0));
  for (const m of s.time) {
    const lista = Array.isArray(m.chips) ? m.chips : [];
    m.chips = Array.from({ length: ENCAIXES }, (_, i) => (chipValido(lista[i]) ? lista[i] : null));
  }
  return s;
}

export function salvoValido(s) {
  return Boolean(s && s.v === 2 && s.jogo === 'cyberidle' && Array.isArray(s.time) && s.time.length && s.time.every((m) => CLASSES[m.classe]));
}

const varia = () => 0.9 + Math.random() * 0.2;

export class Jogo {
  constructor(salvo) {
    this.s = normalizarSalvo(salvo);
    this.eventos = [];
    this.janelaAbates = 0;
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
    const a = atributosMembro(membro);
    return { id: this.proximoId++, classe: membro.classe, vida: a.vida, vidaMax: a.vida, ataque: a.ataque, intervalo: a.intervalo, recarga: a.intervalo * Math.random(), caido: false };
  }

  montarCompanheiro(forma) {
    const c = this.s.colecao[forma];
    const f = FORMAS[forma];
    const a = atributosCompanheiro(forma, c.estagio, c.nivel);
    return { id: this.proximoId++, comp: true, forma, tipo: f.tipo, alcance: f.alcance, estagio: c.estagio, vida: a.vida, vidaMax: a.vida, ataque: a.ataque, intervalo: a.intervalo, recarga: a.intervalo * Math.random(), caido: false };
  }

  /** Lutadores: o time (tanques na frente) e, atrás, os companheiros em campo. */
  montarLutadores() {
    this.ordenarTime();
    return [...this.s.time.map((m) => this.montarHeroi(m)), ...this.s.campo.map((f) => this.montarCompanheiro(f))];
  }

  iniciarFase() {
    this.herois = this.montarLutadores();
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
      this.janelaAbates += 1;
      this.emitir({ tipo: 'abate', alvo: e.id, recompensa: e.recompensa, chefe: e.chefe });
      this.tentarHack(e);
      this.tentarBau(e);
    }
  }

  // ---- baús e chips -------------------------------------------------------------------

  tentarBau(e) {
    if (e.chefe && this.s.fase >= this.s.faseMax) this.ganharBau('chefe');
    else if (Math.random() < (e.chefe ? BAU_CHEFE_REPETIDO : BAU_INIMIGO)) this.ganharBau('comum');
  }

  ganharBau(tipo) {
    this.s.baus[tipo] += 1;
    this.emitir({ tipo: 'bau', bau: tipo });
  }

  custoBau() {
    return custoBau(this.s.faseMax);
  }

  comprarBau() {
    const custo = this.custoBau();
    if (this.s.edinho < custo) return false;
    this.s.edinho -= custo;
    this.s.baus.comum += 1;
    return true;
  }

  /** Abre um baú e devolve a chave do chip que saiu (ou null sem baú). */
  abrirBau(tipo) {
    if (!(this.s.baus[tipo] > 0)) return null;
    this.s.baus[tipo] -= 1;
    const chip = `${ORDEM_CHIPS[Math.floor(Math.random() * ORDEM_CHIPS.length)]}:${sortearRaridade(tipo)}`;
    this.s.chips[chip] = (this.s.chips[chip] || 0) + 1;
    return chip;
  }

  /** Recalcula o lutador do membro depois de nível ou chip. */
  reforcarHeroi(membro) {
    const h = this.herois.find((x) => !x.comp && x.classe === membro.classe);
    if (!h) return;
    const a = atributosMembro(membro);
    const fracao = h.vidaMax ? h.vida / h.vidaMax : 1;
    h.vidaMax = a.vida;
    h.ataque = a.ataque;
    h.intervalo = a.intervalo;
    if (!h.caido) h.vida = Math.max(1, Math.round(a.vida * fracao));
  }

  /** Encaixa o chip no membro; o que estava no encaixe volta para o estoque. */
  equipar(chave, classe, encaixe) {
    const m = this.s.time.find((x) => x.classe === classe);
    if (!m || !(this.s.chips[chave] > 0) || encaixe < 0 || encaixe >= ENCAIXES) return false;
    const antigo = m.chips[encaixe];
    if (antigo) this.s.chips[antigo] = (this.s.chips[antigo] || 0) + 1;
    this.s.chips[chave] -= 1;
    if (!this.s.chips[chave]) delete this.s.chips[chave];
    m.chips[encaixe] = chave;
    this.reforcarHeroi(m);
    return true;
  }

  desequipar(classe, encaixe) {
    const m = this.s.time.find((x) => x.classe === classe);
    const chave = m?.chips[encaixe];
    if (!chave) return false;
    m.chips[encaixe] = null;
    this.s.chips[chave] = (this.s.chips[chave] || 0) + 1;
    this.reforcarHeroi(m);
    return true;
  }

  /** Forja: 3 chips iguais (do estoque) viram 1 da raridade acima. Devolve a chave nova. */
  fundir(chave) {
    const [tipo, r] = chave.split(':');
    const raridade = Number(r);
    if (!(this.s.chips[chave] >= FUNDIR) || raridade >= 4) return null;
    this.s.chips[chave] -= FUNDIR;
    if (!this.s.chips[chave]) delete this.s.chips[chave];
    const nova = `${tipo}:${raridade + 1}`;
    this.s.chips[nova] = (this.s.chips[nova] || 0) + 1;
    return nova;
  }

  // ---- companheiros ----------------------------------------------------------------

  chanceHack() {
    return HACK_CHANCE * (this.s.time.some((m) => m.classe === 'netrunner') ? HACK_NETRUNNER : 1);
  }

  tentarHack(e) {
    // Chefe: cópia garantida na primeira vitória daquela fase; repetindo, chance x5.
    const garantido = e.chefe && this.s.fase >= this.s.faseMax;
    const chance = e.chefe ? this.chanceHack() * 5 : this.chanceHack();
    if (garantido || Math.random() < chance) this.hackear(e.forma, e.id);
  }

  /** Ganha a forma (primeira vez) ou uma cópia dela (para evoluir). */
  hackear(forma, alvo = null) {
    const col = this.s.colecao;
    const novo = !col[forma];
    if (novo) {
      col[forma] = { estagio: 1, nivel: 1, copias: 0 };
      if (this.s.campo.length < this.vagasCampo()) this.porEmCampo(forma);
    } else {
      col[forma].copias += 1;
    }
    this.s.hacks += 1;
    this.emitir({ tipo: 'hack', forma, novo, alvo });
  }

  vagasCampo() {
    return this.s.faseMax >= FASE_2O_CAMPO ? CAMPO_MAX : 1;
  }

  porEmCampo(forma) {
    if (!this.s.colecao[forma] || this.s.campo.includes(forma) || this.s.campo.length >= this.vagasCampo()) return false;
    this.s.campo.push(forma);
    if (this.herois) this.herois.push(this.montarCompanheiro(forma));
    return true;
  }

  tirarDeCampo(forma) {
    if (!this.s.campo.includes(forma)) return false;
    this.s.campo = this.s.campo.filter((f) => f !== forma);
    this.herois = this.herois.filter((h) => !(h.comp && h.forma === forma));
    if (this.etapa === 'luta' && this.herois.every((h) => h.caido)) this.derrota('time');
    return true;
  }

  /** Atualiza o lutador em campo depois de subir nível ou evoluir. */
  reforcarCompanheiro(forma) {
    const h = this.herois.find((x) => x.comp && x.forma === forma);
    if (!h) return;
    const c = this.s.colecao[forma];
    const a = atributosCompanheiro(forma, c.estagio, c.nivel);
    const fracao = h.vidaMax ? h.vida / h.vidaMax : 1;
    h.estagio = c.estagio;
    h.vidaMax = a.vida;
    h.ataque = a.ataque;
    if (!h.caido) h.vida = Math.max(1, Math.round(a.vida * fracao));
  }

  subirCompanheiro(forma, vezes) {
    const c = this.s.colecao[forma];
    if (!c) return false;
    const { niveis, custo } = compraNiveis(c.nivel, vezes, this.s.edinho);
    if (!niveis || custo > this.s.edinho) return false;
    this.s.edinho -= custo;
    c.nivel += niveis;
    this.reforcarCompanheiro(forma);
    return true;
  }

  copiasParaEvoluir(forma) {
    const c = this.s.colecao[forma];
    return c && c.estagio <= COPIAS_EVOLUIR.length ? COPIAS_EVOLUIR[c.estagio - 1] : null;
  }

  evoluir(forma) {
    const c = this.s.colecao[forma];
    const precisa = this.copiasParaEvoluir(forma);
    if (!c || precisa === null || c.copias < precisa) return false;
    c.copias -= precisa;
    c.estagio += 1;
    this.reforcarCompanheiro(forma);
    this.emitir({ tipo: 'evoluiu', forma, estagio: c.estagio });
    return true;
  }

  heroiAge(h) {
    if (h.comp) { this.companheiroAge(h); return; }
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

  companheiroAge(h) {
    const alvo = this.alvoInimigo();
    if (!alvo) return;
    const fator = fatorTipo(h.tipo, alvo.tipo);
    this.emitir({ tipo: 'golpe', de: h.id, para: alvo.id, estilo: h.alcance, comp: true });
    this.ferir(alvo, h.ataque * varia() * fator, h, { estilo: h.alcance, vantagem: fator > 1, desvantagem: fator < 1 });
  }

  inimigoAge(e) {
    const vivos = this.herois.filter((h) => !h.caido);
    if (!vivos.length) return;
    const alvo = vivos.find((h) => !h.comp && CLASSES[h.classe].provoca) ?? vivos[0];
    const fator = alvo.comp ? fatorTipo(e.tipo, alvo.tipo) : 1;
    const dano = Math.max(1, Math.round(e.ataque * varia() * fator));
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
    const ritmo = this.janelaAbates / (this.janelaTempo / 1000);
    this.s.ritmo = this.s.ritmo ? this.s.ritmo * 0.6 + ritmo * 0.4 : ritmo;
    this.janelaAbates = 0;
    this.janelaGanho = 0;
    this.janelaTempo = 0;
  }

  aplicarAusencia(ms) {
    const tempo = Math.min(ms, OFFLINE_MAX);
    const ganho = Math.floor((this.s.renda || 0) * (tempo / 1000) * OFFLINE_FATOR);
    if (ganho > 0) { this.s.edinho += ganho; this.s.edinhoTotal += ganho; }
    // Hacks com a aba fechada: o esperado pelo ritmo de abates, nas formas do distrito atual.
    const esperado = (this.s.ritmo || 0) * (tempo / 1000) * this.chanceHack() * OFFLINE_FATOR;
    let quantos = Math.floor(esperado) + (Math.random() < esperado % 1 ? 1 : 0);
    quantos = Math.min(quantos, 30);
    const formas = distritoDaFase(this.s.fase).formas;
    const hacks = [];
    for (let i = 0; i < quantos; i += 1) {
      const forma = formas[Math.floor(Math.random() * formas.length)];
      this.hackear(forma);
      hacks.push(forma);
    }
    // Baús com a aba fechada, pelo mesmo ritmo (até 10 por volta).
    const esperadoBaus = (this.s.ritmo || 0) * (tempo / 1000) * BAU_INIMIGO * OFFLINE_FATOR;
    const baus = Math.min(10, Math.floor(esperadoBaus) + (Math.random() < esperadoBaus % 1 ? 1 : 0));
    this.s.baus.comum += baus;
    return { tempo, ganho, hacks, baus, limitado: ms > OFFLINE_MAX };
  }

  // ---- ações do jogador -------------------------------------------------------------

  subirNivel(indice, vezes) {
    const membro = this.s.time[indice];
    if (!membro) return false;
    const { niveis, custo } = compraNiveis(membro.nivel, vezes, this.s.edinho);
    if (!niveis || custo > this.s.edinho) return false;
    this.s.edinho -= custo;
    membro.nivel += niveis;
    this.reforcarHeroi(membro);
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
    const membro = { classe, nivel: 1, chips: Array(ENCAIXES).fill(null) };
    this.s.time.push(membro);
    this.ordenarTime();
    this.herois.push(this.montarHeroi(membro));
    const ordem = (x) => (x.comp ? 100 : ORDEM_CLASSES.indexOf(x.classe));
    this.herois.sort((a, b) => ordem(a) - ordem(b));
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
