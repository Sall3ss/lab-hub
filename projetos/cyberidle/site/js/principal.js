// Cyberidle: início, laço do jogo, painéis, salvamento (aparelho e nuvem) e avisos.
// Lab Hub, Claude (Opus 5.5), 22/12/2026.
import {
  CLASSES, ORDEM_CLASSES, TIME_MAX, atributos, compraNiveis, custoNivel, distritoDaFase, rotuloFase, ehChefe,
  numero, duracao, TEMPO_CHEFE,
  FORMAS, ORDEM_FORMAS, TIPOS, COPIAS_EVOLUIR, FASE_2O_CAMPO, atributosCompanheiro, ondeAparece,
  RARIDADES, CHANCES_BAU, ENCAIXES, FUNDIR, atributosMembro, bonusChips, lerChip,
  CHIPS, CHIPS_EFEITO, CHANCE_CHIP_EFEITO, REGRAS, DRONE, RENASCER_FASE, BONUS_NUCLEO, nucleosDaVolta, fatorNucleos,
} from './dados.js';
import { Jogo, PASSO, novoSalvo, salvoValido } from './jogo.js';
import { Cena, carregarArte } from './cena.js';
import * as nuvem from './nuvem.js';

const SALVO_LS = 'cyberidle.salvo.v2';
const LIMPO_LS = 'cyberidle.v2.limpo';
const SIMULA_MAX = 5 * 60_000;   // até 5 min fora: simula de verdade; mais que isso, ganho estimado
const AUSENCIA_MIN = 60_000;

const $ = (id) => document.getElementById(id);

// ---------- limpeza do jogo antigo (uma vez por aparelho) ----------
function limparJogoAntigo() {
  try {
    if (localStorage.getItem(LIMPO_LS)) return;
    indexedDB?.deleteDatabase?.('cyberidle');
    for (const chave of Object.keys(localStorage)) {
      if (chave.startsWith('cyberidle.') && chave !== 'cyberidle.nuvem' && chave !== SALVO_LS) localStorage.removeItem(chave);
    }
    localStorage.setItem(LIMPO_LS, '1');
  } catch { /* sem armazenamento */ }
}

function lerSalvoLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(SALVO_LS) || 'null');
    return salvoValido(s) ? s : null;
  } catch {
    return null;
  }
}
function lerSalvoTexto(texto) {
  try {
    const s = JSON.parse(texto);
    return salvoValido(s) ? s : null;
  } catch {
    return null;
  }
}
/** a está mais avançado que b? Recorde, depois Núcleos, depois fase atual e Edinho ganho. */
function maisAvancado(a, b) {
  if (!b) return Boolean(a);
  if (!a) return false;
  const chave = (s) => [Math.max(s.faseRecorde || 0, s.faseMax), s.nucleos || 0, s.faseMax, s.edinhoTotal || 0];
  const x = chave(a), y = chave(b);
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// ---------- estado da página ----------
let jogo = null;
let cena = null;
let vezes = 1;
let alterado = false;
let ultimoEnvio = 0;
let estadoSinc = '';
let estruturaTime = '';
let estruturaRecruta = '';
let estruturaColecao = '';
let estruturaChips = '';

function salvarLocal() {
  if (!jogo) return;
  jogo.s.salvoEm = Date.now();
  try { localStorage.setItem(SALVO_LS, JSON.stringify(jogo.s)); } catch { /* cheio ou bloqueado */ }
}

async function enviarNuvem(manter = false) {
  if (!jogo || !nuvem.contaNuvem()) return;
  salvarLocal();
  try {
    await nuvem.enviar(JSON.stringify(jogo.s), manter);
    ultimoEnvio = Date.now();
    alterado = false;
    estadoSinc = '';
  } catch (erro) {
    if (erro.status === 409) {
      await resolverConflito();
    } else {
      estadoSinc = erro.message;
    }
  }
  pintarConta();
}

/** Outro aparelho gravou depois: pergunta qual progresso fica. */
async function resolverConflito() {
  let remoto;
  try { remoto = await nuvem.baixar(); } catch (erro) { estadoSinc = erro.message; return; }
  const s = remoto.dados ? lerSalvoTexto(remoto.dados) : null;
  nuvem.marcarVersao(remoto.versao);
  if (!s) { await enviarNuvem(); return; }
  const escolha = await perguntarConflito(s, jogo.s);
  if (escolha === 'nuvem') trocarSalvo(s);
  await enviarNuvem();
}

function perguntarConflito(remoto, local) {
  const dlg = $('dlg-conflito');
  const rot = (s) => `Recorde ${rotuloFase(Math.max(s.faseRecorde || 0, s.faseMax))}${s.nucleos ? ` · ${numero(s.nucleos)} Núcleos` : ''} · ${numero(s.edinhoTotal)} Edinho ganhos`;
  $('usar-nuvem').textContent = `Usar o da nuvem (${rot(remoto)})`;
  $('usar-local').textContent = `Manter o deste aparelho (${rot(local)})`;
  return new Promise((ok) => {
    const fim = (v) => { dlg.close(); ok(v); };
    $('usar-nuvem').onclick = () => fim('nuvem');
    $('usar-local').onclick = () => fim('local');
    dlg.oncancel = (e) => e.preventDefault();
    dlg.showModal();
  });
}

function trocarSalvo(s) {
  jogo = new Jogo(s);
  estruturaTime = '';
  estruturaRecruta = '';
  estruturaColecao = '';
  estruturaChips = '';
  salvarLocal();
  pintarTudo();
}

// ---------- escolha da primeira classe ----------
function escolherClasse() {
  const dlg = $('dlg-inicio');
  const lista = $('escolha-classe');
  lista.replaceChildren(...ORDEM_CLASSES.map((id) => {
    const c = CLASSES[id];
    const li = document.createElement('li');
    li.innerHTML = `<button type="button" data-classe="${id}">
      <span class="retrato"><img src="/assets/personagens/${c.arte}.png" alt=""></span>
      <span><b>${c.nome} · ${c.papel}</b><small>${c.descricao} Especial: ${c.especial.nome}.</small></span></button>`;
    return li;
  }));
  return new Promise((ok) => {
    lista.onclick = (e) => {
      const b = e.target.closest('button[data-classe]');
      if (!b) return;
      dlg.close();
      ok(b.dataset.classe);
    };
    dlg.oncancel = (e) => e.preventDefault();
    dlg.showModal();
  });
}

function mostrarAusencia({ tempo, ganho, hacks = [], baus = 0, limitado }) {
  if (!ganho && !hacks.length && !baus) return;
  let texto = `Seu time lutou por ${duracao(tempo)}${limitado ? ' (o máximo guardado é 8 h)' : ''} e juntou ${numero(ganho)} Edinho.`;
  if (hacks.length) {
    const nomes = [...new Set(hacks)].map((f) => FORMAS[f].nome).join(', ');
    texto += ` Também hackeou ${hacks.length} inimigo${hacks.length > 1 ? 's' : ''} (${nomes}): veja na aba Coleção.`;
    marcarNovidade();
  }
  if (baus) {
    texto += ` E achou ${baus} baú${baus > 1 ? 's' : ''} de chips: abra na aba Chips.`;
    marcarNovidade('chips');
  }
  $('ausencia-texto').textContent = texto;
  const dlg = $('dlg-ausencia');
  if (!dlg.open) dlg.showModal();
}

// ---------- avisos ----------
let avisoTimer = 0;
function avisar(texto, tom = '') {
  const el = $('aviso');
  el.textContent = texto;
  el.className = `aviso ${tom}`;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { el.textContent = ''; el.className = 'aviso'; }, 6000);
}

function receberEventos(eventos) {
  for (const e of eventos) {
    if (e.tipo === 'fase') {
      const d = distritoDaFase(e.fase);
      if (ehChefe(e.fase)) avisar(`Chefe do distrito ${d.indice + 1}! Vença em ${TEMPO_CHEFE / 1000} s.`);
      else if (e.fase % 10 === 1 && d.regra && e.fase === jogo.s.faseMax) avisar(`${d.nome}: ${REGRAS[d.regra].nome}. ${REGRAS[d.regra].texto}`);
    } else if (e.tipo === 'chefeVencido') {
      avisar(`Chefe vencido! Distrito ${distritoDaFase(e.fase + 1).indice + 1}: ${distritoDaFase(e.fase + 1).nome} liberado.`, 'bom');
      alterado = true;
    } else if (e.tipo === 'derrota') {
      avisar(e.motivo === 'tempo'
        ? `O tempo do chefe acabou. Voltando para a fase ${rotuloFase(jogo.s.fase)}: suba o nível do time e tente de novo com a seta ›.`
        : `O time caiu. Voltando para a fase ${rotuloFase(jogo.s.fase)}: suba o nível do time e tente de novo com a seta ›.`, 'ruim');
    } else if (e.tipo === 'venceu') {
      alterado = true;
    } else if (e.tipo === 'bau') {
      alterado = true;
      if (e.bau === 'chefe') avisar('Baú de chefe! Abra na aba Chips para ganhar um chip Incomum ou melhor.', 'bom');
      else avisar('Você achou um baú de chips! Abra na aba Chips.', 'bom');
      marcarNovidade('chips');
    } else if (e.tipo === 'objetivo') {
      alterado = true;
      avisar(`Objetivo cumprido: ${e.texto.replace(/ \(aba [^)]*\)$/, '')}. Ganhou 1 baú comum (aba Chips).`, 'bom');
      marcarNovidade('chips');
    } else if (e.tipo === 'boostFim') {
      avisar('O Edinho em dobro do drone acabou.');
    } else if (e.tipo === 'renasceu') {
      alterado = true;
    } else if (e.tipo === 'hack') {
      alterado = true;
      if (e.novo) {
        const emCampo = jogo.s.campo.includes(e.forma);
        avisar(`Você hackeou um ${FORMAS[e.forma].nome}! ${emCampo ? 'Ele já luta do seu lado.' : 'Ponha em campo na aba Coleção.'}`, 'bom');
        marcarNovidade();
      } else if (podeEvoluir(e.forma)) {
        marcarNovidade();
      }
    }
  }
}

// ---------- pintura dos painéis ----------
function pintarHud() {
  const s = jogo.s;
  const d = distritoDaFase(s.fase);
  $('distrito').textContent = `Distrito ${d.indice + 1} · ${d.nome}${d.volta ? ` (volta ${d.volta + 1})` : ''}${d.regra ? ` · ${REGRAS[d.regra].nome}` : ''}`;
  $('distrito').title = d.regra ? REGRAS[d.regra].texto : '';
  const o = jogo.objetivoAtual();
  $('objetivo-texto').textContent = o.texto;
  let num = o.alvo > 1 ? `${o.atual}/${o.alvo}` : '';
  if (o.vaga === 'fase') num = `vaga abre na fase ${rotuloFase(o.alvo)} (recorde ${rotuloFase(o.atual)})`;
  else if (o.vaga === 'edinho') num = o.atual >= o.alvo ? 'Edinho suficiente!' : `${numero(o.atual)}/${numero(o.alvo)} Edinho`;
  $('objetivo-num').textContent = num;
  $('objetivo-barra').style.transform = `scaleX(${o.alvo ? Math.min(1, o.atual / o.alvo) : 0})`;
  $('objetivo').classList.toggle('renascer', Boolean(o.renascer));
  $('dobro').hidden = !(jogo.boost > 0);
  if (jogo.boost > 0) $('dobro').textContent = `2x por ${Math.ceil(jogo.boost / 1000)} s`;
  $('fase').textContent = `Fase ${rotuloFase(s.fase)}`;
  $('fase-rotulo').textContent = rotuloFase(s.fase);
  $('edinho').textContent = numero(s.edinho);
  $('renda').textContent = numero(s.renda || 0);
  $('fase-ant').disabled = s.fase <= 1;
  $('fase-prox').disabled = s.fase >= s.faseMax;
  $('auto').checked = s.autoAvancar;

  const total = jogo.totalOndas();
  const ondas = $('ondas');
  if (ondas.childElementCount !== total) ondas.replaceChildren(...Array.from({ length: total }, () => document.createElement('li')));
  [...ondas.children].forEach((li, i) => {
    li.className = `${i < jogo.onda ? 'feita' : i === jogo.onda ? 'agora' : ''}${ehChefe(s.fase) ? ' chefe' : ''}`;
  });
  ondas.setAttribute('aria-label', ehChefe(s.fase) ? 'Luta contra o chefe' : `Onda ${Math.min(jogo.onda + 1, total)} de ${total}`);

  const caixa = $('chefe-tempo');
  const comChefe = jogo.chefeRestante > 0 && jogo.etapa === 'luta';
  caixa.hidden = !comChefe;
  if (comChefe) {
    $('chefe-barra').style.transform = `scaleX(${jogo.chefeRestante / TEMPO_CHEFE})`;
    $('chefe-seg').textContent = `${Math.ceil(jogo.chefeRestante / 1000)} s`;
  }
}

function pintarTime() {
  const s = jogo.s;
  const lista = $('lista-time');
  const chave = s.time.map((m) => m.classe).join(',');
  if (chave !== estruturaTime) {
    estruturaTime = chave;
    lista.replaceChildren(...s.time.map((m, i) => {
      const c = CLASSES[m.classe];
      const li = document.createElement('li');
      li.className = 'membro';
      li.dataset.indice = String(i);
      li.innerHTML = `
        <span class="retrato"><img src="/assets/personagens/${c.arte}.png" alt=""></span>
        <div class="membro-info">
          <b>${c.nome}</b>
          <small>${c.papel} · <span class="nivel"></span></small>
          <div class="numeros-membro"><span>Vida <strong class="v"></strong></span><span>Ataque <strong class="a"></strong></span></div>
          <small class="chips-membro"></small>
          <small class="especial-membro"></small>
          <div class="vida-mini" aria-hidden="true"><i></i></div>
        </div>
        <button type="button" class="btn subir" data-indice="${i}"><span class="subir-txt"></span><small class="subir-custo"></small></button>`;
      return li;
    }));
  }
  [...lista.children].forEach((li) => {
    const i = Number(li.dataset.indice);
    const m = s.time[i];
    const a = atributosMembro(m);
    const h = jogo.herois.find((x) => x.classe === m.classe);
    li.querySelector('.nivel').textContent = `Nível ${m.nivel}`;
    const chips = m.chips.filter(Boolean).map((c) => lerChip(c).nome);
    li.querySelector('.chips-membro').textContent = chips.length ? `Chips: ${chips.join(', ')}` : 'Sem chips (aba Chips)';
    li.querySelector('.v').textContent = numero(a.vida);
    li.querySelector('.a').textContent = numero(a.ataque * jogo.fator() * 1000 / a.intervalo);
    li.querySelector('.a').parentElement.title = 'Dano por segundo';
    const esp = CLASSES[m.classe].especial;
    li.querySelector('.especial-membro').textContent = `Especial: ${esp.nome} · ${Math.floor(jogo.carga(m.classe) * 100)}%`;
    li.querySelector('.especial-membro').title = esp.texto;
    li.classList.toggle('caido', Boolean(h?.caido));
    li.querySelector('.vida-mini i').style.transform = `scaleX(${h ? Math.max(0, h.vida / h.vidaMax) : 1})`;
    const compra = compraNiveis(m.nivel, vezes, s.edinho);
    const niveis = vezes === 'max' ? compra.niveis : vezes;
    const custo = vezes === 'max' ? (compra.niveis ? compra.custo : custoNivel(m.nivel)) : compra.custo;
    const b = li.querySelector('.subir');
    b.disabled = vezes === 'max' ? compra.niveis === 0 : custo > s.edinho;
    li.querySelector('.subir-txt').textContent = `Subir ${Math.max(1, niveis)} nível${Math.max(1, niveis) > 1 ? 'is' : ''}`;
    li.querySelector('.subir-custo').textContent = b.disabled ? `faltam ${numero(custo - s.edinho)} Edinho` : `${numero(custo)} Edinho`;
    b.setAttribute('aria-label', `Subir ${CLASSES[m.classe].nome} ${Math.max(1, niveis)} nível. ${li.querySelector('.subir-custo').textContent}`);
  });
}

function pintarRecruta() {
  const s = jogo.s;
  const custo = jogo.custoRecruta();
  const vaga = jogo.proximaVaga();
  const livres = ORDEM_CLASSES.filter((id) => !s.time.some((m) => m.classe === id));
  $('recruta-resumo').textContent = !vaga
    ? `Time completo (${TIME_MAX} de ${TIME_MAX}). Em breve: trocar quem luta.`
    : vaga.aberta
      ? `Vagas no time: ${s.time.length} de ${TIME_MAX}. A ${s.time.length + 1}ª vaga está aberta: o recruta custa ${numero(custo)} Edinho.`
      : `Vagas no time: ${s.time.length} de ${TIME_MAX}. A ${s.time.length + 1}ª vaga abre ao chegar na fase ${rotuloFase(vaga.fase)} (seu recorde: ${rotuloFase(s.faseRecorde)}) e custa ${numero(custo)} Edinho.`;
  const lista = $('lista-recruta');
  const chave = `${livres.join(',')}|${custo}`;
  if (chave !== estruturaRecruta) {
    estruturaRecruta = chave;
    lista.replaceChildren(...(custo === null ? [] : livres).map((id) => {
      const c = CLASSES[id];
      const li = document.createElement('li');
      li.className = 'recruta';
      li.innerHTML = `
        <span class="retrato"><img src="/assets/personagens/${c.arte}.png" alt=""></span>
        <div><b>${c.nome}</b><span class="papel">${c.papel}</span><p>${c.descricao} Especial: ${c.especial.nome} (${c.especial.texto.charAt(0).toLowerCase()}${c.especial.texto.slice(1, -1)}).</p>
          <button type="button" class="btn recrutar" data-classe="${id}">Recrutar <small class="recruta-custo"></small></button></div>`;
      return li;
    }));
  }
  lista.querySelectorAll('.recrutar').forEach((b) => {
    b.disabled = !vaga || !vaga.aberta || s.edinho < custo;
    b.querySelector('.recruta-custo').textContent = !vaga ? '' : !vaga.aberta ? `abre na fase ${rotuloFase(vaga.fase)}`
      : s.edinho < custo ? `faltam ${numero(custo - s.edinho)} Edinho` : `${numero(custo)} Edinho`;
  });
}

// ---------- coleção (companheiros hackeados) ----------
const nomeComp = (forma, estagio) => FORMAS[forma].estagios[estagio - 1];
const listaNatural = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : String(l[0] ?? ''));
function podeEvoluir(forma) {
  const c = jogo.s.colecao[forma];
  return Boolean(c && c.estagio <= COPIAS_EVOLUIR.length && c.copias >= COPIAS_EVOLUIR[c.estagio - 1]);
}
function marcarNovidade(aba = 'colecao') {
  if ($(`aba-${aba}`).getAttribute('aria-selected') !== 'true') $(`selo-${aba}`).hidden = false;
}

function pintarColecao() {
  const s = jogo.s;
  const conhecidos = ORDEM_FORMAS.filter((f) => s.colecao[f]);
  const vagas = jogo.vagasCampo();
  $('colecao-resumo').textContent = `Hackeados: ${conhecidos.length} de ${ORDEM_FORMAS.length} · Em campo: ${s.campo.length} de ${vagas}`
    + `${vagas < 2 ? ` (a 2ª vaga abre na fase ${rotuloFase(FASE_2O_CAMPO)})` : ''} · Chance de hackear: ${String(Math.round(jogo.chanceHack() * 1000) / 10).replace('.', ',')}% por inimigo`;
  const d = distritoDaFase(s.fase);
  $('colecao-distrito').textContent = `Neste distrito: ${d.formas.map((f) => `${FORMAS[f].nome} (${TIPOS[FORMAS[f].tipo].nome})`).join(', ')}; chefe: ${FORMAS[d.chefe].nome} (${TIPOS[FORMAS[d.chefe].tipo].nome}).${d.regra ? ` Regra: ${REGRAS[d.regra].nome}. ${REGRAS[d.regra].texto}` : ''}`;

  const lista = $('lista-colecao');
  const chave = ORDEM_FORMAS.map((f) => (s.colecao[f] ? `${f}${s.colecao[f].estagio}` : '-')).join(',') + '|' + s.campo.join(',') + '|' + vagas;
  if (chave !== estruturaColecao) {
    estruturaColecao = chave;
    lista.replaceChildren(...ORDEM_FORMAS.map((forma) => {
      const f = FORMAS[forma];
      const c = s.colecao[forma];
      const li = document.createElement('li');
      li.dataset.forma = forma;
      if (!c) {
        const onde = ondeAparece(forma);
        li.className = 'comp desconhecido';
        li.innerHTML = `<span class="retrato"><img src="/assets/monstros/${forma}.png" alt=""></span>
          <div><b>Ainda não hackeado</b>
          <span class="linha"><span class="tipo ${f.tipo}">${TIPOS[f.tipo].nome}</span>
          ${onde.length > 1 ? 'Aparece nos distritos' : 'Aparece no distrito'} ${listaNatural(onde)}</span></div>`;
        return li;
      }
      const emCampo = s.campo.includes(forma);
      li.className = `comp${emCampo ? ' em-campo' : ''}`;
      const cheio = !emCampo && s.campo.length >= vagas;
      li.innerHTML = `<span class="retrato"><img src="/assets/monstros/${forma}.png" alt=""></span>
        <div>
          <b>${nomeComp(forma, c.estagio)}</b>
          <span class="linha"><span class="tipo ${f.tipo}">${TIPOS[f.tipo].nome}</span>
            <span class="estrelas" aria-label="Estágio ${c.estagio} de 3">${'★'.repeat(c.estagio)}${'☆'.repeat(3 - c.estagio)}</span>
            <span class="nivel"></span></span>
          <div class="numeros-membro"><span>Vida <strong class="v"></strong></span><span>Dano/s <strong class="a"></strong></span></div>
          <div class="copias"><span class="copias-txt"></span><div class="medidor-mini" aria-hidden="true"><i></i></div></div>
          <div class="acoes">
            <button type="button" class="btn campo" data-forma="${forma}" aria-pressed="${emCampo}" ${cheio ? 'disabled' : ''}>${emCampo ? 'Tirar de campo' : 'Pôr em campo'}${cheio ? '<small>vagas cheias</small>' : ''}</button>
            <button type="button" class="btn subir-comp" data-forma="${forma}"><span class="subir-txt"></span><small class="subir-custo"></small></button>
            ${c.estagio < 3 ? `<button type="button" class="btn evoluir" data-forma="${forma}">Evoluir<small>vira ${nomeComp(forma, c.estagio + 1)}</small></button>` : ''}
          </div>
        </div>`;
      return li;
    }));
  }
  lista.querySelectorAll('.comp:not(.desconhecido)').forEach((li) => {
    const forma = li.dataset.forma;
    const c = s.colecao[forma];
    const a = atributosCompanheiro(forma, c.estagio, c.nivel);
    li.querySelector('.nivel').textContent = `Nível ${c.nivel}`;
    li.querySelector('.v').textContent = numero(a.vida);
    li.querySelector('.a').textContent = numero(a.ataque * jogo.fator() * 1000 / a.intervalo);
    const precisa = c.estagio <= COPIAS_EVOLUIR.length ? COPIAS_EVOLUIR[c.estagio - 1] : null;
    li.querySelector('.copias-txt').textContent = precisa
      ? `Cópias: ${c.copias} de ${precisa} para evoluir`
      : `Estágio máximo · ${c.copias} cópia${c.copias === 1 ? '' : 's'} guardada${c.copias === 1 ? '' : 's'}`;
    li.querySelector('.medidor-mini i').style.transform = `scaleX(${precisa ? Math.min(1, c.copias / precisa) : 1})`;
    const ev = li.querySelector('.evoluir');
    if (ev) ev.disabled = !podeEvoluir(forma);
    const compra = compraNiveis(c.nivel, vezes, s.edinho);
    const niveis = Math.max(1, vezes === 'max' ? compra.niveis : vezes);
    const custo = vezes === 'max' ? (compra.niveis ? compra.custo : custoNivel(c.nivel)) : compra.custo;
    const b = li.querySelector('.subir-comp');
    b.disabled = vezes === 'max' ? compra.niveis === 0 : custo > s.edinho;
    li.querySelector('.subir-txt').textContent = `Subir ${niveis} nível${niveis > 1 ? 'is' : ''}`;
    li.querySelector('.subir-custo').textContent = b.disabled ? `faltam ${numero(custo - s.edinho)} Edinho` : `${numero(custo)} Edinho`;
    b.setAttribute('aria-label', `Subir ${nomeComp(forma, c.estagio)} ${niveis} nível. ${li.querySelector('.subir-custo').textContent}`);
  });
}

// ---------- chips, baús e forja ----------
const textoBonus = (b) => {
  const partes = [];
  if (b.ataque) partes.push(`+${Math.round(b.ataque * 100)}% de ataque`);
  if (b.vida) partes.push(`+${Math.round(b.vida * 100)}% de vida`);
  if (b.velocidade) partes.push(`+${Math.round(b.velocidade * 100)}% de velocidade`);
  for (const tipo of Object.keys(CHIPS_EFEITO)) if (b[tipo]) partes.push(CHIPS_EFEITO[tipo].texto(b[tipo]));
  return partes.length ? `Bônus: ${partes.join(', ')}` : 'Sem bônus';
};
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function pintarChips() {
  const s = jogo.s;
  $('qtd-comum').textContent = plural(s.baus.comum, 'guardado', 'guardados');
  $('qtd-chefe').textContent = plural(s.baus.chefe, 'guardado', 'guardados');
  $('abrir-comum').disabled = !s.baus.comum;
  $('abrir-chefe').disabled = !s.baus.chefe;
  const custo = jogo.custoBau();
  $('comprar-bau').disabled = s.edinho < custo;
  $('custo-bau').textContent = s.edinho < custo ? `faltam ${numero(custo - s.edinho)} Edinho` : `${numero(custo)} Edinho`;
  if (!$('chances-texto').textContent) {
    const linha = (tipo) => RARIDADES.map((r, i) => (CHANCES_BAU[tipo][i] ? `${r.nome} ${CHANCES_BAU[tipo][i]}%` : '')).filter(Boolean).join(', ');
    $('chances-texto').textContent = `Baú comum: ${linha('comum')}. Baú de chefe: ${linha('chefe')}. Chip Raro ou melhor tem ${Math.round(CHANCE_CHIP_EFEITO * 100)}% de chance de vir com efeito (Vampiro, Ricochete ou Sobrecarga). O chefe dá um baú de chefe na primeira vitória de cada volta; os inimigos às vezes deixam um baú comum; cada objetivo cumprido dá um baú comum.`;
  }

  const chave = JSON.stringify([s.chips, s.time.map((m) => [m.classe, m.chips])]);
  if (chave === estruturaChips) return;
  estruturaChips = chave;

  $('encaixes').replaceChildren(...s.time.map((m) => {
    const li = document.createElement('li');
    li.className = 'encaixe-membro';
    const nomeClasse = CLASSES[m.classe].nome;
    li.innerHTML = `<div><b>${nomeClasse}</b> <span class="resumo-bonus">${textoBonus(bonusChips(m.chips))}</span></div><div class="encaixe-slots"></div>`;
    const slots = li.querySelector('.encaixe-slots');
    m.chips.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot';
      b.dataset.classe = m.classe;
      b.dataset.encaixe = String(i);
      if (c) {
        const info = lerChip(c);
        b.classList.add('cheio');
        b.style.setProperty('--cor-chip', info.cor);
        b.innerHTML = `<span class="nome-chip">${info.nome}</span><small>${info.texto} · tocar para tirar</small>`;
        b.setAttribute('aria-label', `Tirar ${info.nome} de ${nomeClasse}`);
      } else {
        b.disabled = true;
        b.innerHTML = `Encaixe ${i + 1} vazio<small>escolha um chip abaixo</small>`;
      }
      slots.append(b);
    });
    return li;
  }));

  const chaves = Object.keys(s.chips).filter((c) => s.chips[c] > 0)
    .sort((a, b) => lerChip(b).raridade - lerChip(a).raridade || a.localeCompare(b));
  const lista = $('lista-chips');
  if (!chaves.length) {
    const li = document.createElement('li');
    li.className = 'vazio';
    li.textContent = 'Nenhum chip guardado. Abra um baú acima: o chefe de cada distrito dá um, e dá para comprar com Edinho.';
    lista.replaceChildren(li);
    return;
  }
  lista.replaceChildren(...chaves.map((c) => {
    const info = lerChip(c);
    const n = s.chips[c];
    const li = document.createElement('li');
    li.className = 'chip-linha';
    li.style.setProperty('--cor-chip', info.cor);
    const maximo = info.raridade >= RARIDADES.length - 1;
    const proxima = maximo ? '' : `${CHIPS_NOME(info.tipo)} ${RARIDADES[info.raridade + 1].nome}`;
    li.innerHTML = `<div class="linha"><span class="nome-chip">${info.nome}</span><span>${info.texto}</span><span>${n} guardado${n > 1 ? 's' : ''}</span></div>
      <div class="acoes">
        <button type="button" class="btn encaixar" data-chip="${c}">Encaixar</button>
        <button type="button" class="btn fundir" data-chip="${c}" ${maximo || n < FUNDIR ? 'disabled' : ''}>${maximo ? 'Raridade máxima' : `Forjar ${FUNDIR} em 1`}${maximo ? '' : `<small>${n < FUNDIR ? `faltam ${FUNDIR - n}` : `vira ${proxima}`}</small>`}</button>
      </div>`;
    return li;
  }));
}
const CHIPS_NOME = (tipo) => (CHIPS[tipo] ?? CHIPS_EFEITO[tipo]).nome;

function mensagemChip(texto, cor = '') {
  const el = $('bau-resultado');
  el.textContent = texto;
  el.style.color = cor;
}

function abrirEquipar(chave) {
  const info = lerChip(chave);
  $('equipar-texto').textContent = `Onde encaixar o ${info.nome} (${info.texto})? Se o encaixe já tiver um chip, ele volta para o estoque.`;
  const lista = $('escolha-encaixe');
  lista.replaceChildren(...jogo.s.time.flatMap((m) => m.chips.map((c, i) => {
    const li = document.createElement('li');
    const atual = c ? `troca o ${lerChip(c).nome}` : 'vazio';
    li.innerHTML = `<button type="button" class="btn" data-classe="${m.classe}" data-encaixe="${i}">${CLASSES[m.classe].nome} · encaixe ${i + 1}<small>${atual}</small></button>`;
    return li;
  })));
  lista.onclick = (e) => {
    const b = e.target.closest('button[data-classe]');
    if (!b) return;
    const classe = b.dataset.classe;
    const encaixe = Number(b.dataset.encaixe);
    if (jogo.equipar(chave, classe, encaixe)) {
      alterado = true;
      mensagemChip(`${info.nome} encaixado em ${CLASSES[classe].nome}.`, info.cor);
    }
    $('dlg-equipar').close();
    pintarChips();
    pintarTime();
    $('encaixes').querySelector(`.slot[data-classe="${classe}"][data-encaixe="${encaixe}"]`)?.focus();
  };
  $('dlg-equipar').showModal();
}

function ligarChips() {
  const abrir = (tipo) => {
    const chip = jogo.abrirBau(tipo);
    if (!chip) return;
    alterado = true;
    const info = lerChip(chip);
    mensagemChip(`Saiu: ${info.nome} (${info.texto}).`, info.cor);
    pintarChips();
  };
  $('abrir-comum').addEventListener('click', () => abrir('comum'));
  $('abrir-chefe').addEventListener('click', () => abrir('chefe'));
  $('comprar-bau').addEventListener('click', () => {
    if (jogo.comprarBau()) { alterado = true; mensagemChip('Baú comum comprado. Abra quando quiser.'); pintarChips(); pintarHud(); }
  });
  $('encaixes').addEventListener('click', (e) => {
    const b = e.target.closest('.slot.cheio');
    if (!b) return;
    const nome = lerChip(jogo.s.time.find((m) => m.classe === b.dataset.classe).chips[Number(b.dataset.encaixe)]).nome;
    if (jogo.desequipar(b.dataset.classe, Number(b.dataset.encaixe))) {
      alterado = true;
      mensagemChip(`${nome} voltou para o estoque.`);
      pintarChips();
      pintarTime();
      $('encaixes').querySelector(`.slot[data-classe="${b.dataset.classe}"][data-encaixe="${b.dataset.encaixe}"]`)?.closest('.encaixe-membro')?.querySelector('.slot:not(:disabled)')?.focus();
    }
  });
  $('lista-chips').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-chip]');
    if (!b || b.disabled) return;
    const chave = b.dataset.chip;
    if (b.classList.contains('encaixar')) { abrirEquipar(chave); return; }
    const nova = jogo.fundir(chave);
    if (!nova) return;
    alterado = true;
    const info = lerChip(nova);
    mensagemChip(`Forjado: ${info.nome} (${info.texto}).`, info.cor);
    pintarChips();
    ($('lista-chips').querySelector(`.fundir[data-chip="${chave}"]:not(:disabled)`) ?? $('lista-chips').querySelector(`.encaixar[data-chip="${nova}"]`))?.focus();
  });
}

function pintarConta() {
  const c = nuvem.contaNuvem();
  $('conta-fora').hidden = Boolean(c);
  $('conta-dentro').hidden = !c;
  $('btn-conta').textContent = c ? c.usuario : 'Conta';
  if (c) { $('btn-conta').title = c.usuario; $('btn-conta').setAttribute('aria-label', `Conta: ${c.usuario}`); } else { $('btn-conta').removeAttribute('title'); $('btn-conta').removeAttribute('aria-label'); }
  if (c) {
    $('conta-nome').textContent = c.usuario;
    $('conta-sinc').textContent = estadoSinc || (ultimoEnvio ? `Salvo na nuvem há ${duracao(Date.now() - ultimoEnvio)}.` : 'Ainda não salvo na nuvem nesta sessão.');
  }
  if (jogo) {
    const s = jogo.s;
    const linhas = [['Recorde de fase', rotuloFase(s.faseRecorde)], ['Fase mais longe nesta volta', rotuloFase(s.faseMax)], ['Núcleos', `${numero(s.nucleos)} (+${numero(Math.round(s.nucleos * BONUS_NUCLEO * 100))}% de ataque e Edinho)`], ['Reinícios de rede', numero(s.renascimentos)], ['Inimigos derrotados', numero(s.abates)], ['Chefes vencidos', numero(s.chefes)], ['Inimigos hackeados', numero(s.hacks)], ['Edinho ganho no total', numero(s.edinhoTotal)]];
    $('numeros').innerHTML = linhas.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  }
}

// ---------- Reinício de rede (renascimento, etapa 5) ----------
function pintarRenascer() {
  const s = jogo.s;
  const ganho = nucleosDaVolta(s.faseMax);
  const bonus = (n) => `+${numero(Math.round(n * BONUS_NUCLEO * 100))}%`;
  const b = $('renascer-btn');
  b.disabled = !jogo.podeRenascer() || ganho < 1;
  if (!jogo.podeRenascer()) {
    $('renascer-texto').textContent = `Abre ao chegar na fase ${rotuloFase(RENASCER_FASE)} (nesta volta: ${rotuloFase(s.faseMax)}). Reiniciar a rede volta o time para a fase 1-1 e zera Edinho e níveis, mas dá Núcleos: cada um vale ${bonus(1)} de ataque e de Edinho para sempre. Time, coleção e chips ficam.`;
  } else {
    $('renascer-texto').textContent = `Reiniciar agora rende ${numero(ganho)} Núcleo${ganho === 1 ? '' : 's'} (você tem ${numero(s.nucleos)}: ${bonus(s.nucleos)} de ataque e Edinho; ficaria ${bonus(s.nucleos + ganho)}). Quanto mais longe nesta volta, mais Núcleos.`;
  }
  b.textContent = jogo.podeRenascer() ? `Reiniciar a rede (+${numero(ganho)} Núcleos)` : 'Reiniciar a rede';
}

function ligarRenascer() {
  const dlg = $('dlg-renascer');
  $('renascer-btn').addEventListener('click', () => {
    if (!jogo.podeRenascer()) return;
    const ganho = nucleosDaVolta(jogo.s.faseMax);
    const total = jogo.s.nucleos + ganho;
    $('renascer-pergunta').textContent = `Você ganha ${numero(ganho)} Núcleos e passa a ter ${numero(total)}: +${numero(Math.round(total * BONUS_NUCLEO * 100))}% de ataque e de Edinho para sempre.`;
    dlg.showModal();
    $('renascer-nao').focus();
  });
  $('renascer-nao').addEventListener('click', () => dlg.close());
  $('renascer-sim').addEventListener('click', () => {
    dlg.close();
    const ganho = jogo.renascer();
    if (!ganho) return;
    estruturaTime = '';
    estruturaColecao = '';
    alterado = true;
    avisar(`Rede reiniciada! +${numero(ganho)} Núcleos: agora +${numero(Math.round(jogo.s.nucleos * BONUS_NUCLEO * 100))}% de ataque e Edinho.`, 'bom');
    salvarLocal();
    pintarTudo();
    if (nuvem.contaNuvem()) void enviarNuvem();
    $('titulo-renascer').focus(); // o botão fica desativado depois de reiniciar
  });
}

// ---------- drone de dados (etapa 5): passa de vez em quando, tocar dá Edinho em dobro ----------
// ?qa=1 no endereço: o primeiro drone vem em 3 s (para testar; não muda mais nada).
let proximoDrone = new URLSearchParams(location.search).has('qa') ? 3000 : DRONE.primeiro;
let droneVisivel = 0;
function sortearProximoDrone() {
  const [a, b] = DRONE.entre;
  proximoDrone = a + Math.random() * (b - a);
}
function andarDrone(dt) {
  const drone = $('drone');
  if (droneVisivel > 0) {
    // parado enquanto o mouse está em cima ou com o foco do teclado: alvo que foge é ruim de pegar
    if (drone.matches(':hover, :focus-visible')) return;
    droneVisivel -= dt;
    if (droneVisivel <= 0) { drone.hidden = true; sortearProximoDrone(); return; }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const caixa = drone.parentElement.clientWidth;
      const k = 1 - droneVisivel / DRONE.visivel;
      drone.style.transform = `translateX(${Math.round((caixa + 10) * (1 - k) - drone.offsetWidth * k)}px)`;
    } else {
      drone.style.transform = '';
    }
    return;
  }
  if (jogo.boost > 0 || document.hidden) return;
  proximoDrone -= dt;
  if (proximoDrone > 0) return;
  droneVisivel = DRONE.visivel;
  drone.hidden = false;
}
function ligarDrone() {
  $('drone').addEventListener('click', () => {
    if (!(droneVisivel > 0)) return;
    droneVisivel = 0;
    $('drone').hidden = true;
    sortearProximoDrone();
    jogo.pegarDrone();
    avisar(`Drone hackeado! Edinho em dobro por ${DRONE.duracao / 1000} s.`, 'bom');
    pintarHud();
  });
}

// ---------- ranking (etapa 4) ----------
const RANKING = {
  fase: { explica: 'Quem chegou mais longe nas fases. Empate: quem chegou primeiro.' },
  colecao: { explica: 'Soma das estrelas de evolução da coleção. Empate: mais formas diferentes.' },
  chefes: { explica: 'Chefes vencidos, contando os repetidos.' },
};
let tipoRanking = 'fase';
let rankingEm = 0;
let rankingTipoCarregado = '';
let rankingPedido = 0;

function valorRanking(r) {
  if (tipoRanking === 'colecao') return [`${r.estagios} ★`, `${r.colecao} de ${ORDEM_FORMAS.length} formas`];
  if (tipoRanking === 'chefes') return [numero(r.chefes), `fase ${rotuloFase(r.fase)}`];
  return [rotuloFase(r.fase), `${numero(r.chefes)} chefes`];
}

function linhaRanking(r) {
  const li = document.createElement('li');
  li.className = `posto${r.voce ? ' voce' : ''}`;
  const [valor, extra] = valorRanking(r);
  const pos = document.createElement('span');
  pos.className = 'pos';
  pos.textContent = r.pos ? `${r.pos}º` : '-';
  const quem = document.createElement('div');
  quem.className = 'quem';
  const nome = document.createElement('b');
  nome.textContent = r.usuario;
  const det = document.createElement('small');
  det.textContent = `${r.voce ? 'Você · ' : ''}${CLASSES[r.classe]?.nome ?? ''} · ${extra}`;
  quem.append(nome, det);
  const v = document.createElement('span');
  v.className = 'valor';
  v.textContent = valor;
  li.append(pos, quem, v);
  return li;
}

function pintarRanking(dados) {
  const lista = $('lista-ranking');
  lista.replaceChildren(...dados.lista.map(linhaRanking));
  const caixa = $('ranking-voce');
  caixa.replaceChildren();
  const conta = nuvem.contaNuvem();
  const voceNaLista = dados.lista.some((r) => r.voce);
  if (!conta) {
    const p = document.createElement('p');
    p.className = 'rotulo';
    p.textContent = 'Crie uma conta para aparecer no ranking. O progresso também passa a abrir no PC e no celular.';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn primario';
    b.textContent = 'Criar conta';
    b.addEventListener('click', () => { $('aba-conta').click(); $('usuario').focus(); });
    caixa.append(p, b);
  } else if (!dados.voce) {
    const p = document.createElement('p');
    p.className = 'rotulo';
    p.textContent = 'Seu lugar aparece depois do próximo salvamento na nuvem (até 1 minuto jogando).';
    caixa.append(p);
  } else if (!voceNaLista) {
    const p = document.createElement('p');
    p.className = 'rotulo';
    p.textContent = dados.voce.conferencia ? 'Você (fora do ranking público por enquanto)' : 'Seu lugar';
    const ol = document.createElement('ol');
    ol.className = 'lista-ranking';
    ol.append(linhaRanking(dados.voce));
    caixa.append(p, ol);
    if (dados.voce.conferencia) {
      const aviso = document.createElement('p');
      aviso.className = 'aviso';
      aviso.textContent = `Seus números estão em conferência: ${dados.voce.conferencia}. Se você jogou antes de criar a conta, isso se resolve sozinho com o tempo de conta.`;
      caixa.append(aviso);
    }
  }
  caixa.hidden = !caixa.childElementCount;
  $('ranking-estado').textContent = dados.lista.length
    ? `${numero(dados.total)} ${dados.total === 1 ? 'jogador' : 'jogadores'} no ranking.`
    : 'Ninguém no ranking ainda. Seja o primeiro.';
}

async function carregarRanking(forcar = false) {
  // Memória de 1 minuto, só para o mesmo tipo e a mesma conta (entrar ou sair recarrega).
  const chave = `${tipoRanking}|${nuvem.contaNuvem()?.usuario ?? ''}`;
  if (!forcar && rankingTipoCarregado === chave && Date.now() - rankingEm < 60_000) return;
  const pedido = ++rankingPedido;
  const botao = $('ranking-atualizar');
  botao.disabled = true;
  $('ranking-estado').textContent = 'Carregando o ranking...';
  try {
    if (nuvem.contaNuvem() && alterado) await enviarNuvem(); // o seu lugar já com o progresso de agora
    const dados = await nuvem.placar(tipoRanking);
    if (pedido !== rankingPedido) return;
    rankingEm = Date.now();
    rankingTipoCarregado = chave;
    pintarRanking(dados);
    botao.textContent = 'Atualizar';
  } catch (erro) {
    if (pedido !== rankingPedido) return;
    $('ranking-estado').textContent = erro.message;
    botao.textContent = 'Tentar de novo';
  } finally {
    if (pedido === rankingPedido) botao.disabled = false;
  }
}

function ligarRanking() {
  const filtro = document.querySelector('.filtro-ranking');
  filtro.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tipo]');
    if (!b || b.dataset.tipo === tipoRanking) return;
    tipoRanking = b.dataset.tipo;
    for (const x of filtro.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    $('ranking-explica').textContent = RANKING[tipoRanking].explica;
    void carregarRanking();
  });
  $('ranking-atualizar').addEventListener('click', () => void carregarRanking(true));
}

function pintarTudo() {
  pintarHud();
  pintarTime();
  pintarRecruta();
  pintarColecao();
  pintarChips();
  pintarConta();
  pintarRenascer();
}

// ---------- abas (setas do teclado mudam de aba) ----------
function ligarAbas() {
  const abas = [...document.querySelectorAll('[role="tab"]')];
  const abrir = (aba, focar) => {
    for (const a of abas) {
      const sel = a === aba;
      a.setAttribute('aria-selected', String(sel));
      a.tabIndex = sel ? 0 : -1;
      $(a.getAttribute('aria-controls')).hidden = !sel;
    }
    if (aba.id === 'aba-colecao') $('selo-colecao').hidden = true;
    if (aba.id === 'aba-chips') $('selo-chips').hidden = true;
    if (aba.id === 'aba-ranking' && jogo) void carregarRanking();
    if (focar) aba.focus();
  };
  abas.forEach((a, i) => {
    a.addEventListener('click', () => abrir(a));
    a.addEventListener('keydown', (e) => {
      const passo = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (e.key === 'Home') { e.preventDefault(); abrir(abas[0], true); }
      else if (e.key === 'End') { e.preventDefault(); abrir(abas[abas.length - 1], true); }
      else if (passo) { e.preventDefault(); abrir(abas[(i + passo + abas.length) % abas.length], true); }
    });
  });
  $('btn-conta').addEventListener('click', () => {
    abrir($('aba-conta'));
    $('painel').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    $('aba-conta').focus({ preventScroll: true });
  });
}

function ligarControles() {
  $('fase-ant').addEventListener('click', () => { jogo.irParaFase(jogo.s.fase - 1); alterado = true; pintarHud(); });
  $('fase-prox').addEventListener('click', () => { jogo.irParaFase(jogo.s.fase + 1); alterado = true; pintarHud(); });
  $('auto').addEventListener('change', () => { jogo.alternarAuto(); alterado = true; pintarHud(); });
  // As duas escolhas de "Subir 1/10/Máx" (Time e Coleção) andam juntas.
  document.querySelectorAll('.compra').forEach((grupo) => grupo.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-vezes]');
    if (!b) return;
    vezes = b.dataset.vezes === 'max' ? 'max' : Number(b.dataset.vezes);
    document.querySelectorAll('.compra button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.vezes === b.dataset.vezes)));
    pintarTime();
    pintarColecao();
  }));
  $('lista-colecao').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-forma]');
    if (!b || b.disabled) return;
    const forma = b.dataset.forma;
    const focoEm = b.classList.contains('campo') ? 'campo' : b.classList.contains('evoluir') ? 'evoluir' : 'subir-comp';
    if (b.classList.contains('campo')) {
      if (jogo.s.campo.includes(forma)) jogo.tirarDeCampo(forma);
      else jogo.porEmCampo(forma);
    } else if (b.classList.contains('evoluir')) {
      const antes = nomeComp(forma, jogo.s.colecao[forma].estagio);
      if (jogo.evoluir(forma)) avisar(`${antes} evoluiu para ${nomeComp(forma, jogo.s.colecao[forma].estagio)}!`, 'bom');
    } else {
      jogo.subirCompanheiro(forma, vezes);
    }
    alterado = true;
    pintarColecao();
    pintarHud();
    // o cartão pode ter sido refeito: devolve o foco ao botão equivalente
    const cartao = $('lista-colecao').querySelector(`li[data-forma="${forma}"]`);
    const novo = [focoEm, 'subir-comp', 'campo'].map((c) => cartao?.querySelector(`.${c}`)).find((x) => x && !x.disabled);
    if (novo && document.activeElement !== novo) novo.focus();
  });
  $('lista-time').addEventListener('click', (e) => {
    const b = e.target.closest('.subir');
    if (!b || b.disabled) return;
    if (jogo.subirNivel(Number(b.dataset.indice), vezes)) { alterado = true; pintarTime(); pintarHud(); }
  });
  $('lista-recruta').addEventListener('click', (e) => {
    const b = e.target.closest('.recrutar');
    if (!b || b.disabled) return;
    if (jogo.recrutar(b.dataset.classe)) {
      alterado = true;
      avisar(`${CLASSES[b.dataset.classe].nome} entrou para o time.`, 'bom');
      pintarTudo();
    }
  });

  // conta
  const form = $('form-conta');
  let modo = 'entrar';
  form.querySelectorAll('button[data-modo]').forEach((b) => b.addEventListener('click', () => { modo = b.dataset.modo; }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const usuario = $('usuario').value.trim();
    const senha = $('senha').value;
    const erroEl = $('conta-erro');
    $('usuario').removeAttribute('aria-invalid');
    $('senha').removeAttribute('aria-invalid');
    const erroUsuario = nuvem.validarUsuario(usuario);
    if (erroUsuario) { erroEl.textContent = erroUsuario; $('usuario').setAttribute('aria-invalid', 'true'); $('usuario').focus(); return; }
    if (senha.length < 6) { erroEl.textContent = 'A senha precisa ter pelo menos 6 caracteres.'; $('senha').setAttribute('aria-invalid', 'true'); $('senha').focus(); return; }
    const botoes = form.querySelectorAll('button');
    botoes.forEach((b) => { b.disabled = true; });
    erroEl.textContent = modo === 'criar' ? 'Criando a conta…' : 'Entrando…';
    try {
      await nuvem.entrar(usuario, senha, modo === 'criar');
      erroEl.textContent = '';
      form.reset();
      await juntarComNuvem();
      avisar(`Conectado como ${usuario}. O progresso agora é salvo na nuvem.`, 'bom');
    } catch (erro) {
      erroEl.textContent = erro.message;
    } finally {
      botoes.forEach((b) => { b.disabled = false; });
      pintarConta();
    }
  });
  $('salvar-agora').addEventListener('click', async () => {
    estadoSinc = 'Salvando…';
    pintarConta();
    await enviarNuvem();
  });
  $('sair-conta').addEventListener('click', async () => {
    await enviarNuvem();
    await nuvem.sair();
    avisar('Você saiu da conta. O jogo continua salvo neste aparelho.');
    pintarConta();
  });
}

/** Ao entrar: o progresso maior fica; se forem diferentes de verdade, pergunta. */
async function juntarComNuvem() {
  let remoto;
  try { remoto = await nuvem.baixar(); } catch (erro) { estadoSinc = erro.message; return; }
  nuvem.marcarVersao(remoto.versao);
  const s = remoto.dados ? lerSalvoTexto(remoto.dados) : null;
  if (s && jogo) {
    const novoAqui = jogo.s.faseRecorde <= 1 && jogo.s.edinhoTotal < 50 && !jogo.s.renascimentos;
    if (novoAqui) trocarSalvo(s);
    else if (maisAvancado(s, jogo.s) || maisAvancado(jogo.s, s)) {
      const escolha = await perguntarConflito(s, jogo.s);
      if (escolha === 'nuvem') trocarSalvo(s);
    }
  }
  await enviarNuvem();
}

// ---------- laço ----------
let ultimoQuadro = 0;
let acumulado = 0;
let ultimaPintura = 0;

function quadro(agora) {
  const dt = ultimoQuadro ? agora - ultimoQuadro : 16;
  ultimoQuadro = agora;
  avancar(dt);
  const eventos = jogo.eventos.splice(0);
  if (eventos.length) { cena.receber(jogo, eventos); receberEventos(eventos); }
  cena.desenhar(jogo, Math.min(dt, 100));
  andarDrone(Math.min(dt, 100));
  if (agora - ultimaPintura > 200) {
    ultimaPintura = agora;
    pintarHud();
    if (!$('p-time').hidden) { pintarTime(); pintarRecruta(); pintarRenascer(); }
    if (!$('p-chips').hidden) pintarChips();
    if (!$('p-colecao').hidden) pintarColecao();
  }
  requestAnimationFrame(quadro);
}

function avancar(dt) {
  if (dt > SIMULA_MAX) {
    mostrarAusencia(jogo.aplicarAusencia(dt));
    acumulado = 0;
    return;
  }
  acumulado += dt;
  let passos = 0;
  while (acumulado >= PASSO && passos < 4000) { jogo.passo(PASSO); acumulado -= PASSO; passos += 1; }
}

// Aba escondida: o navegador para os quadros; ao voltar, o tempo fora é recuperado.
let escondidaEm = 0;
document.addEventListener('visibilitychange', () => {
  if (!jogo) return;
  if (document.hidden) {
    escondidaEm = performance.now();
    salvarLocal();
    if (alterado) void enviarNuvem(true);
  } else if (escondidaEm) {
    ultimoQuadro = performance.now() - Math.max(0, performance.now() - escondidaEm);
    escondidaEm = 0;
  }
});
addEventListener('pagehide', () => { salvarLocal(); if (jogo && nuvem.contaNuvem() && alterado) void enviarNuvem(true); });

// ---------- início ----------
async function iniciar() {
  limparJogoAntigo();
  ligarAbas();
  let arte;
  try {
    arte = await carregarArte();
  } catch {
    $('carregando').textContent = 'Não deu para carregar a arte do jogo. Confira a internet e recarregue a página.';
    return;
  }
  let salvo = lerSalvoLocal();
  if (nuvem.contaNuvem()) {
    try {
      const remoto = await nuvem.baixar();
      nuvem.marcarVersao(remoto.versao);
      const s = remoto.dados ? lerSalvoTexto(remoto.dados) : null;
      if (s && maisAvancado(s, salvo)) salvo = s;
    } catch (erro) {
      estadoSinc = erro.message;
    }
  }
  $('carregando').hidden = true;
  if (!salvo) salvo = novoSalvo(await escolherClasse());
  jogo = new Jogo(salvo);
  cena = new Cena($('tela'), arte);
  ligarControles();
  ligarChips();
  ligarRanking();
  ligarRenascer();
  ligarDrone();
  const fora = Date.now() - (salvo.salvoEm || Date.now());
  if (fora > AUSENCIA_MIN) mostrarAusencia(jogo.aplicarAusencia(fora));
  salvarLocal();
  pintarTudo();
  requestAnimationFrame(quadro);
  setInterval(salvarLocal, 5000);
  setInterval(() => {
    pintarConta();
    if (alterado && nuvem.contaNuvem() && Date.now() - ultimoEnvio > 60_000) void enviarNuvem();
  }, 10_000);
  if (nuvem.contaNuvem()) void enviarNuvem();
}

void iniciar();
