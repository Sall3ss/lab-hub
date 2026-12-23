// Cyberidle (recomeço de 22/12/2026): dados fixos do jogo e fórmulas.
// Idle lateral cyberpunk, original (nada de jogo existente). Lab Hub, Claude (Opus 5.5).

/** As 5 classes (arte do dono, feita no spritelab, em assets/personagens/). */
export const CLASSES = {
  samurai: {
    nome: 'Street Samurai', papel: 'Tanque', arte: 'samurai',
    descricao: 'Segura a linha de frente: os inimigos atacam ele primeiro.',
    vida: 130, ataque: 7, intervalo: 1100, tipo: 'perto', provoca: true,
    especial: { nome: 'Corte em linha', golpes: 8, texto: 'Corte que atravessa a fila: 2,5x o ataque em todos os inimigos.' },
  },
  monk: {
    nome: 'Cyber Monk', papel: 'Lutador', arte: 'monk',
    descricao: 'Socos rápidos; 1 em cada 4 golpes é crítico (dano em dobro).',
    vida: 95, ataque: 8, intervalo: 850, tipo: 'perto', critico: 0.25,
    especial: { nome: 'Rajada de punhos', golpes: 10, texto: '5 socos seguidos no mesmo inimigo, o último sempre crítico.' },
  },
  gunslinger: {
    nome: 'Gunslinger', papel: 'Atirador', arte: 'gunslinger',
    descricao: 'Tiros de longe, os mais rápidos do time.',
    vida: 70, ataque: 6, intervalo: 650, tipo: 'longe',
    especial: { nome: 'Ricochete', golpes: 12, texto: '3 tiros de 2x o ataque que pulam de um inimigo para outro.' },
  },
  netrunner: {
    nome: 'Netrunner', papel: 'Hacker', arte: 'netrunner',
    descricao: 'Pulso de dados que acerta todos os inimigos de uma vez. No time, hackeia inimigos com mais facilidade.',
    vida: 65, ataque: 6, intervalo: 1500, tipo: 'area', fatorArea: 0.6,
    especial: { nome: 'Curto-circuito', golpes: 6, texto: 'Trava todos os inimigos por 3 s; quem cair travado tem o triplo de chance de ser hackeado.' },
  },
  biohacker: {
    nome: 'Biohacker', papel: 'Suporte', arte: 'biohacker',
    descricao: 'Cura quem estiver mais ferido; sem ninguém ferido, atira.',
    vida: 75, ataque: 4, intervalo: 1300, tipo: 'longe', cura: 2.4,
    especial: { nome: 'Reinício vital', golpes: 7, texto: 'Levanta quem caiu com metade da vida; sem ninguém caído, cura 40% de todos.' },
  },
};
export const ORDEM_CLASSES = ['samurai', 'monk', 'gunslinger', 'netrunner', 'biohacker'];
export const TIME_MAX = 4;

/**
 * Vagas do time (23/12/2026, pedido do dono: o time enchia rápido demais, antes da fase 5-7).
 * Cada vaga nova pede chegar a uma fase (pelo recorde, então o Reinício de rede não tira a vaga)
 * E pagar Edinho. Antes era só Edinho: 100, 1.000 e 8.000.
 */
export const VAGAS_TIME = [null, { fase: 11, custo: 1_000 }, { fase: 21, custo: 15_000 }, { fase: 51, custo: 400_000 }];
export const CUSTO_RECRUTA = VAGAS_TIME.map((v) => (v ? v.custo : 0));
/** A vaga de número `n` (2, 3 ou 4) já abriu pela fase? */
export const vagaAberta = (n, s) => Boolean(VAGAS_TIME[n - 1]) && s.faseRecorde >= VAGAS_TIME[n - 1].fase;

/**
 * Tipos (etapa 2, 22/12/2026): triângulo de vantagem. Quem vence causa 1,5x e recebe 0,7x.
 * Digital vence Mecânico (invade o sistema), Mecânico vence Biológico (blindagem), Biológico vence
 * Digital (vírus orgânico que o código não prevê).
 */
export const TIPOS = {
  mecanico: { nome: 'Mecânico', cor: '#ffb03c', vence: 'biologico' },
  biologico: { nome: 'Biológico', cor: '#39ff88', vence: 'digital' },
  digital: { nome: 'Digital', cor: '#7ab8ff', vence: 'mecanico' },
};
export const ORDEM_TIPOS = ['mecanico', 'biologico', 'digital'];
export function fatorTipo(atacante, defensor) {
  if (!atacante || !defensor) return 1;
  if (TIPOS[atacante].vence === defensor) return 1.5;
  if (TIPOS[defensor].vence === atacante) return 0.7;
  return 1;
}

/**
 * As 9 formas de inimigo (arte do dono em assets/monstros/). Cada uma pode ser hackeada e virar
 * companheiro, com 3 estágios de evolução (nomes em `estagios`).
 */
export const FORMAS = {
  inseto: { nome: 'Drone-inseto', tipo: 'mecanico', alcance: 'longe', vida: 0.8, ataque: 0.9, intervalo: 1100, estagios: ['Drone-inseto', 'Enxame-vespa', 'Rainha-colmeia'] },
  bolha: { nome: 'Bolha tóxica', tipo: 'biologico', alcance: 'longe', vida: 1.2, ataque: 0.8, intervalo: 1500, estagios: ['Bolha tóxica', 'Lodo ácido', 'Maré tóxica'] },
  ciborgue: { nome: 'Ciborgue de gangue', tipo: 'biologico', alcance: 'perto', vida: 1.0, ataque: 1.0, intervalo: 1300, estagios: ['Ciborgue de gangue', 'Ciborgue tenente', 'Chefão de carne e aço'] },
  holograma: { nome: 'Holograma hostil', tipo: 'digital', alcance: 'longe', vida: 0.7, ataque: 1.2, intervalo: 1200, estagios: ['Holograma hostil', 'Espectro de luz', 'Prisma fantasma'] },
  esqueleto: { nome: 'Esqueleto cromado', tipo: 'digital', alcance: 'perto', vida: 0.9, ataque: 1.1, intervalo: 1250, estagios: ['Esqueleto cromado', 'Ceifador de IA', 'Lich de dados'] },
  fera: { nome: 'Mecha-fera', tipo: 'biologico', alcance: 'perto', vida: 1.3, ataque: 1.1, intervalo: 1400, estagios: ['Mecha-fera', 'Fera alfa', 'Fera primordial'] },
  daemon: { nome: 'Daemon', tipo: 'digital', alcance: 'longe', vida: 1.1, ataque: 1.3, intervalo: 1350, estagios: ['Daemon', 'Daemon raiz', 'Arquidaemon'] },
  mech: { nome: 'Mech de segurança', tipo: 'mecanico', alcance: 'perto', vida: 1.6, ataque: 1.0, intervalo: 1600, estagios: ['Mech de segurança', 'Mech de assalto', 'Fortaleza móvel'] },
  tita: { nome: 'Titã', tipo: 'mecanico', alcance: 'perto', vida: 2.0, ataque: 1.3, intervalo: 1700, estagios: ['Titã', 'Titã blindado', 'Colosso'] },
};
export const ORDEM_FORMAS = ['inseto', 'bolha', 'ciborgue', 'holograma', 'esqueleto', 'fera', 'daemon', 'mech', 'tita'];

/** Companheiros: chance de hackear por inimigo comum derrotado; o chefe sempre entrega uma cópia. */
export const HACK_CHANCE = 0.01;
export const HACK_NETRUNNER = 1.5;        // Netrunner no time: chance x1,5
export const CAMPO_MAX = 2;               // companheiros lutando ao mesmo tempo
export const FASE_2O_CAMPO = 21;          // 2ª vaga abre ao chegar no distrito 3
export const COPIAS_EVOLUIR = [5, 20];    // cópias para ir ao estágio 2 e ao 3
export const PODER_ESTAGIO = [1, 2.2, 5]; // multiplicador de vida e ataque por estágio

/** Atributos de um companheiro (forma, estágio 1-3, nível). */
export function atributosCompanheiro(forma, estagio, nivel) {
  const f = FORMAS[forma];
  const p = PODER_ESTAGIO[estagio - 1];
  return {
    vida: Math.round(60 * f.vida * p * 1.1 ** (nivel - 1)),
    ataque: 5 * f.ataque * p * 1.11 ** (nivel - 1),
    intervalo: f.intervalo,
  };
}

/** Em quais distritos a forma aparece (para a coleção dizer onde procurar). */
export function ondeAparece(forma) {
  return DISTRITOS.map((d, i) => (d.formas.includes(forma) || d.chefe === forma ? i + 1 : 0)).filter(Boolean);
}

/** Distritos: 10 fases cada, a 10ª é o chefe. Depois do 5º, repetem mais fortes. */
export const DISTRITOS = [
  { nome: 'Neon Baixo', ceu: ['#0a0620', '#2a0a3a'], neon: '#ff3cd2', neon2: '#00e5ff', formas: ['inseto', 'bolha', 'ciborgue'], chefe: 'mech', regra: null },
  { nome: 'Doca Ácida', ceu: ['#03110f', '#0b3a2c'], neon: '#39ff88', neon2: '#ffd23c', formas: ['bolha', 'fera', 'esqueleto'], chefe: 'fera', regra: 'acida' },
  { nome: 'Torre Cromo', ceu: ['#05081a', '#13254a'], neon: '#00e5ff', neon2: '#7a5cff', formas: ['holograma', 'ciborgue', 'mech'], chefe: 'tita', regra: 'escudo' },
  { nome: 'Mercado Fantasma', ceu: ['#14060a', '#3a0f1c'], neon: '#ff5a5a', neon2: '#ffb03c', formas: ['esqueleto', 'daemon', 'holograma'], chefe: 'daemon', regra: 'camuflagem' },
  { nome: 'Núcleo', ceu: ['#0b0614', '#26104a'], neon: '#c06bff', neon2: '#00e5ff', formas: ['daemon', 'mech', 'tita'], chefe: 'tita', regra: 'sobrecarga' },
];

/**
 * Regras dos distritos (etapa 5, 22/12/2026): cada distrito muda o jeito de lutar, não só o visual.
 * Os números ficam aqui para ajustar sem mexer no motor.
 */
export const REGRAS = {
  acida: { nome: 'Chuva ácida', texto: 'A cada 5 s a chuva tira 4% da vida de todo o time (nunca derruba ninguém). Cura ajuda.', cada: 5000, fracao: 0.04 },
  escudo: { nome: 'Escudos', texto: 'Inimigos chegam com escudo de 40% da vida, que só leva metade do dano. Companheiro com vantagem de tipo quebra o escudo 3x mais rápido.', fracao: 0.4, contra: 0.5, vantagem: 3 },
  camuflagem: { nome: 'Camuflagem', texto: 'Inimigos chegam invisíveis por 3 s: só ataque em área acerta. Com Netrunner no time, aparecem na hora.', tempo: 3000 },
  sobrecarga: { nome: 'Sobrecarga', texto: 'A cada 8 s de luta os inimigos ganham +15% de ataque. Vença rápido.', cada: 8000, ganho: 0.15 },
};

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
    tipo: f.tipo,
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

// ---------- etapa 3 (22/12/2026): chips, baús e forja ----------

/** Raridades dos chips (a cor sempre vem com o nome, nunca sozinha). */
export const RARIDADES = [
  { nome: 'Comum', cor: '#c3cae3' },
  { nome: 'Incomum', cor: '#39ff88' },
  { nome: 'Raro', cor: '#4da3ff' },
  { nome: 'Épico', cor: '#c98bff' },
  { nome: 'Lendário', cor: '#ffb03c' },
];
/** Tipos de chip: bônus em fração por raridade (0,06 = +6%). */
export const CHIPS = {
  ataque: { nome: 'Chip de Ataque', efeito: 'de ataque', valores: [0.06, 0.12, 0.22, 0.38, 0.6] },
  vida: { nome: 'Chip de Blindagem', efeito: 'de vida', valores: [0.08, 0.16, 0.28, 0.45, 0.7] },
  velocidade: { nome: 'Chip de Reflexo', efeito: 'de velocidade', valores: [0.03, 0.06, 0.1, 0.16, 0.25] },
};
export const ORDEM_CHIPS = ['ataque', 'vida', 'velocidade'];
/**
 * Chips com efeito (etapa 5, 22/12/2026): mudam o jeito de lutar, não só um número. Só existem de
 * Raro para cima (os valores das raridades abaixo de Raro ficam null). Num baú, raridade Rara ou
 * melhor tem CHANCE_CHIP_EFEITO de vir com efeito.
 */
export const CHIPS_EFEITO = {
  vampiro: { nome: 'Chip Vampiro', valores: [null, null, 0.08, 0.14, 0.22], texto: (v) => `cura ${Math.round(v * 100)}% do dano causado` },
  ricochete: { nome: 'Chip de Ricochete', valores: [null, null, 0.2, 0.35, 0.55], texto: (v) => `${Math.round(v * 100)}% de chance de o golpe pular para outro inimigo` },
  sobrecarga: { nome: 'Chip de Sobrecarga', valores: [null, null, 0.25, 0.45, 0.75], texto: (v) => `especial carrega ${Math.round(v * 100)}% mais rápido` },
};
export const ORDEM_CHIPS_EFEITO = ['vampiro', 'ricochete', 'sobrecarga'];
export const CHANCE_CHIP_EFEITO = 0.4;
export const ENCAIXES = 2;               // chips por membro do time
export const FUNDIR = 3;                 // 3 iguais viram 1 da raridade acima
/** Chance de cada raridade (em %) por tipo de baú. */
export const CHANCES_BAU = {
  comum: [60, 25, 10, 4, 1],
  chefe: [0, 45, 35, 15, 5],
};
export const BAU_INIMIGO = 0.004;        // chance de baú comum por inimigo comum
export const BAU_CHEFE_REPETIDO = 0.15;  // chefe já vencido: chance de baú comum

/** Chave do chip: "tipo:raridade", ex.: "ataque:2" (Chip de Ataque Raro). */
export function chipValido(chave) {
  if (typeof chave !== 'string') return false;
  const [tipo, r] = chave.split(':');
  if (!/^[0-4]$/.test(r ?? '')) return false;
  if (CHIPS[tipo]) return true;
  return Boolean(CHIPS_EFEITO[tipo]) && CHIPS_EFEITO[tipo].valores[Number(r)] !== null;
}
export function lerChip(chave) {
  const [tipo, r] = chave.split(':');
  const raridade = Number(r);
  const e = CHIPS_EFEITO[tipo];
  if (e) {
    const v = e.valores[raridade];
    return { tipo, raridade, efeito: true, nome: `${e.nome} ${RARIDADES[raridade].nome}`, bonus: v, texto: e.texto(v), cor: RARIDADES[raridade].cor };
  }
  const c = CHIPS[tipo];
  return { tipo, raridade, efeito: false, nome: `${c.nome} ${RARIDADES[raridade].nome}`, bonus: c.valores[raridade], texto: `+${Math.round(c.valores[raridade] * 100)}% ${c.efeito}`, cor: RARIDADES[raridade].cor };
}
/** Soma dos chips encaixados: atributos (ataque, vida, velocidade) e efeitos (vampiro...). */
export function bonusChips(chips = []) {
  const b = { ataque: 0, vida: 0, velocidade: 0, vampiro: 0, ricochete: 0, sobrecarga: 0 };
  for (const chave of chips) if (chave && chipValido(chave)) { const c = lerChip(chave); b[c.tipo] += c.bonus; }
  return b;
}
/** Atributos do membro com os chips encaixados. */
export function atributosMembro(membro) {
  const a = atributos(membro.classe, membro.nivel);
  const b = bonusChips(membro.chips);
  return { vida: Math.round(a.vida * (1 + b.vida)), ataque: a.ataque * (1 + b.ataque), intervalo: Math.round(a.intervalo / (1 + b.velocidade)) };
}
export function custoBau(faseMax) {
  return 60 * Math.ceil(3 * 1.15 ** (faseMax - 1));
}
/** Sorteia a raridade de um baú. */
export function sortearRaridade(tipoBau, sorte = Math.random()) {
  const chances = CHANCES_BAU[tipoBau];
  let acumulado = 0;
  for (let r = 0; r < chances.length; r += 1) {
    acumulado += chances[r] / 100;
    if (sorte < acumulado) return r;
  }
  return chances.length - 1;
}

// ---------- etapa 5 (22/12/2026): objetivos, drone, renascimento ----------

/** Drone de dados: passa de vez em quando; tocar dá Edinho em dobro por um tempo. */
export const DRONE = { primeiro: 90_000, entre: [180_000, 300_000], visivel: 14_000, duracao: 60_000, fator: 2 };

/** Reinício de rede (renascimento): abre ao chegar na fase 4-1. */
export const RENASCER_FASE = 31;
export const BONUS_NUCLEO = 0.1;         // cada Núcleo: +10% de ataque e de Edinho, para sempre
/**
 * Núcleos que a volta atual renderia ao reiniciar. Cresce em potência (não exponencial) com a fase:
 * 4-1 → 3, 5-1 → 9, 6-1 → 17, 8-1 → 39, 11-1 → 84. Com crescimento exponencial a simulação
 * disparava (fase 200 em 4 h); assim cada volta rende menos que a anterior e o ritmo freia.
 */
export function nucleosDaVolta(faseMax) {
  if (faseMax < RENASCER_FASE) return 0;
  return Math.floor(((faseMax - 21) / 5) ** 1.6);
}
export const fatorNucleos = (nucleos) => 1 + BONUS_NUCLEO * (nucleos || 0);

/**
 * Objetivos fixos, na ordem (o primeiro ainda não feito aparece na tela). Cada um cumprido dá 1 baú
 * comum. Depois deles, o objetivo vira "vencer o próximo chefe" e, com o renascimento aberto, renascer.
 * Cada um tem `progresso(s)` ([atual, alvo]) ou `recruta` (tamanho do time pedido).
 */
export const OBJETIVOS = [
  { texto: 'Chegue à fase 1-5', progresso: (s) => [Math.min(s.faseRecorde, 5), 5] },
  { texto: 'Vença o chefe do distrito 1 (fase 1-10)', progresso: (s) => [Math.min(s.faseRecorde - 1, 10), 10] },
  { texto: 'Recrute o 2º membro do time (aba Time)', recruta: 2 },
  { texto: 'Encaixe um chip num membro (aba Chips)', progresso: (s) => [s.time.some((m) => m.chips.some(Boolean)) ? 1 : 0, 1] },
  { texto: 'Chegue à fase 3-1: abre a 3ª vaga do time e a 2ª de companheiro', progresso: (s) => [Math.min(s.faseRecorde, FASE_2O_CAMPO), FASE_2O_CAMPO] },
  { texto: 'Recrute o 3º membro do time', recruta: 3 },
  { texto: 'Evolua um companheiro (aba Coleção)', progresso: (s) => [Object.values(s.colecao).some((c) => c.estagio >= 2) ? 1 : 0, 1] },
  { texto: 'Chegue à fase 4-1 para abrir o Reinício de rede', progresso: (s) => [Math.min(s.faseRecorde, RENASCER_FASE), RENASCER_FASE] },
  { texto: 'Recrute o 4º membro do time', recruta: 4 },
];
/**
 * Progresso [atual, alvo] do objetivo. Recrutar: primeiro a fase que abre a vaga (recorde), depois o
 * Edinho juntado para o custo (cumprido só ao recrutar).
 */
export function progressoObjetivo(o, s) {
  if (o.recruta) {
    if (s.time.length >= o.recruta) return [1, 1];
    const v = VAGAS_TIME[o.recruta - 1];
    if (!vagaAberta(o.recruta, s)) return [Math.min(s.faseRecorde, v.fase), v.fase];
    return [Math.min(s.edinho, v.custo), v.custo];
  }
  return o.progresso(s);
}
export const objetivoFeito = (o, s) => (o.recruta ? s.time.length >= o.recruta : progressoObjetivo(o, s)[0] >= progressoObjetivo(o, s)[1]);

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
