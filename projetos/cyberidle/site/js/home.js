// Cyberidle: página inicial (23/12/2026, pedido do dono: ter algo antes do jogo).
// A cidade do jogo anda no fundo (mesma cena, modo vitrine, trocando de distrito), as classes
// e os distritos vêm dos dados do jogo (nunca ficam desatualizados) e o ranking é o da nuvem.
// Não mexe no salvamento: só lê para mostrar "Continuar". Lab Hub, Claude (Opus 5.5).
import { CLASSES, ORDEM_CLASSES, DISTRITOS, REGRAS, FORMAS, rotuloFase, numero } from './dados.js';
import { Cena, carregarArte } from './cena.js';
import * as nuvem from './nuvem.js';

const $ = (id) => document.getElementById(id);
const movimentoReduzido = matchMedia('(prefers-reduced-motion: reduce)');

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// ---------- continuar de onde parou ----------
function lerSalvo() {
  try {
    const s = JSON.parse(localStorage.getItem('cyberidle.salvo.v2') || 'null');
    return s && s.jogo === 'cyberidle' && Array.isArray(s.time) ? s : null;
  } catch {
    return null;
  }
}

function pintarChamada() {
  const s = lerSalvo();
  if (s) {
    const recorde = Math.max(Number(s.faseRecorde) || 1, Number(s.faseMax) || 1);
    $('cta-texto').textContent = 'Continuar';
    $('cta-detalhe').textContent = `fase ${rotuloFase(Number(s.fase) || 1)} · recorde ${rotuloFase(recorde)} · time de ${s.time.length}`;
  }
  const conta = nuvem.contaNuvem();
  if (conta) {
    $('hero-conta').hidden = false;
    $('hero-conta').textContent = `Conectado como ${conta.usuario}: o progresso também fica na nuvem.`;
  }
}

// ---------- classes e distritos (dos dados do jogo) ----------
function pintarClasses() {
  const lista = $('lista-classes');
  for (const chave of ORDEM_CLASSES) {
    const c = CLASSES[chave];
    const li = el('li', `classe classe-${chave}`);
    const retrato = el('div', 'classe-retrato');
    const img = el('img');
    img.src = `/assets/personagens/${c.arte}.png`;
    img.alt = '';
    retrato.append(img);
    const corpo = el('div', 'classe-corpo');
    corpo.append(el('p', 'classe-papel', c.papel), el('h3', '', c.nome), el('p', 'classe-texto', c.descricao));
    const esp = el('p', 'classe-especial');
    esp.append(el('b', '', `Especial: ${c.especial.nome}. `), document.createTextNode(c.especial.texto));
    corpo.append(esp);
    li.append(retrato, corpo);
    lista.append(li);
  }
}

function pintarDistritos() {
  const lista = $('lista-distritos');
  DISTRITOS.forEach((d, i) => {
    const li = el('li', 'distrito');
    li.style.setProperty('--neon', d.neon);
    li.style.setProperty('--neon2', d.neon2);
    li.style.setProperty('--ceu1', d.ceu[0]);
    li.style.setProperty('--ceu2', d.ceu[1]);
    const regra = d.regra ? REGRAS[d.regra] : null;
    li.append(
      el('p', 'distrito-num', `Distrito ${i + 1}`),
      el('h3', '', d.nome),
      el('p', 'distrito-regra', regra ? regra.nome : 'Sem regra especial'),
      el('p', 'distrito-texto', regra ? regra.texto : 'O começo da jornada: aprenda a montar o time.'),
      el('p', 'distrito-chefe', `Chefe: ${FORMAS[d.chefe].nome}`),
    );
    lista.append(li);
  });
}

// ---------- ranking ----------
async function carregarRanking() {
  const estado = $('home-ranking-estado');
  const lista = $('home-ranking');
  const tentar = $('home-ranking-tentar');
  estado.textContent = 'Carregando o ranking…';
  tentar.hidden = true;
  try {
    const r = await nuvem.placar('fase');
    lista.replaceChildren();
    const top = (r.lista || []).slice(0, 5);
    if (!top.length) { estado.textContent = 'Ninguém no ranking ainda. Pode ser você.'; return; }
    const total = r.total ?? top.length;
    estado.textContent = `${numero(total)} ${total === 1 ? 'jogador' : 'jogadores'} no ranking.`;
    top.forEach((p, i) => {
      const li = el('li', 'posto');
      const quem = el('div', 'quem');
      quem.append(el('b', '', p.usuario), el('small', '', CLASSES[p.classe]?.nome ?? ''));
      li.append(el('span', 'pos', `${p.pos ?? i + 1}º`), quem, el('span', 'valor', rotuloFase(p.fase || 1)));
      lista.append(li);
    });
  } catch {
    estado.textContent = 'Não deu para carregar o ranking agora.';
    tentar.hidden = false;
  }
}

// ---------- cidade andando no fundo ----------
async function ligarVitrine() {
  const canvas = $('vitrine');
  let arte;
  try { arte = await carregarArte(); } catch { canvas.hidden = true; return; }
  const cena = new Cena(canvas, arte, { vitrine: true });
  // PC: time do lado direito (o texto fica à esquerda); celular: no meio da parte de cima
  const largo = matchMedia('(min-width: 900px)');
  const posicionar = () => { cena.frenteTime = largo.matches ? 590 : 330; };
  posicionar();
  largo.addEventListener('change', posicionar);
  const time = ['samurai', 'monk', 'gunslinger', 'biohacker'];
  const vitrine = {
    s: { fase: 5 },
    etapa: 'andando',
    herois: time.map((classe, i) => ({ id: i + 1, classe, vida: 1, vidaMax: 1, caido: false })),
    inimigos: [],
    carga: () => 0,
  };
  const fases = [5, 15, 25, 35, 45];
  let indice = 0;
  let ultimo = 0;
  let trocou = 0;
  let visivel = true;
  new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }).observe(canvas);
  const quadro = (agora) => {
    const dt = Math.min(100, ultimo ? agora - ultimo : 16);
    ultimo = agora;
    trocou += dt;
    if (trocou > 8000 && !movimentoReduzido.matches) {
      trocou = 0;
      indice = (indice + 1) % fases.length;
      vitrine.s.fase = fases[indice];
      cena.impacto(0, 0, 0.35);
    }
    if (visivel && !document.hidden) cena.desenhar(vitrine, dt);
    requestAnimationFrame(quadro);
  };
  requestAnimationFrame(quadro);
}

pintarChamada();
pintarClasses();
pintarDistritos();
$('home-ranking-tentar').addEventListener('click', carregarRanking);
void carregarRanking();
void ligarVitrine();
