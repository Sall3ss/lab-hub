// visoes.js - painéis que surgem enquanto a Jean fala (dono, 30/12/2026, ideia 1).
// Quando ela consulta o Financeiro, a agenda, o clima, os treinos ou o Cortex, a tela pede os
// MESMOS dados em GET /visao/<tipo> (sem Gemini) e monta o painel dentro da resposta. Só dado
// real. No modo visitante o servidor nega tudo menos o clima, e o painel simplesmente não aparece.
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var VisoesJean = (function () {
  var api = null, abrirMapa = null;
  var DA_FERRAMENTA = { financeiro_ver: 'mes', treino_hoje: 'treino', treino_plano: 'treino', treino_progresso: 'treino', ver_agenda: 'agenda', previsao_do_tempo: 'clima', cortex_situacao: 'cortex' };
  var FORMA = { mes: 'dinheiro', treino: 'halter', agenda: 'agenda', cortex: 'video' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function reais(c) { return (c < 0 ? '-' : '') + 'R$ ' + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function redondo(c) { return c % 100 ? reais(c) : reais(c).slice(0, -3); }
  function plural(n, um, mais) { return n + ' ' + (n === 1 ? um : mais); }
  function quando(d) { return d === 0 ? 'hoje' : d === 1 ? 'ontem' : 'há ' + d + ' dias'; }
  function barra(rotulo, valor, maior, texto, classe) {
    return '<li class="' + (classe || '') + '"><span>' + esc(rotulo) + '</span><i aria-hidden="true"><b style="--v:' + Math.max(.012, maior ? valor / maior : 0).toFixed(3) + '"></b></i><strong>' + texto + '</strong></li>';
  }
  function cifra(rotulo, valor, classe) { return '<div class="holo-cifra ' + (classe || '') + '"><span>' + esc(rotulo) + '</span><strong>' + valor + '</strong></div>'; }
  function moldura(titulo, sub, corpo, link) {
    return '<header><h3>' + esc(titulo) + (sub ? ' <small>' + esc(sub) + '</small>' : '') + '</h3>' + (link ? '<a href="' + link[1] + '">' + link[0] + '</a>' : '') + '</header>' + corpo;
  }
  function formaDoTempo(txt) { return /chuva|garoa|tempestade/.test(txt) ? 'chuva' : /limpo|poucas/.test(txt) ? 'sol' : 'nuvem'; }

  var DESENHO = {
    mes: function (d) {
      if (d.vazio) return null;
      var maior = Math.max.apply(null, [1].concat(d.categorias.map(function (c) { return c.valor; })));
      var h = '<div class="holo-cifras">' + cifra('Entrou', d.entrou === null ? 'sem lançamento' : reais(d.entrou)) + cifra('Saiu', reais(d.saiu)) +
        (d.sobra === null ? '' : cifra(d.sobra < 0 ? 'Falta' : 'Sobra', reais(Math.abs(d.sobra)), 'principal')) + '</div>';
      if (d.categorias.length) h += '<h4>Gastos por categoria</h4><ul class="holo-barras">' + d.categorias.map(function (c) { return barra(c.categoria, c.valor, maior, reais(c.valor)); }).join('') + '</ul>';
      if (d.faturas.length) h += '<h4>Faturas</h4><ul class="holo-linhas">' + d.faturas.map(function (f) { return '<li><span>' + esc(f.nome) + '<small>' + (f.pago ? 'paga' : (f.previa ? 'prévia' : 'a pagar') + (f.dia ? ', vence dia ' + f.dia : '')) + '</small></span><strong>' + reais(f.valor) + '</strong></li>'; }).join('') + '</ul>';
      if (d.meta) h += '<h4>Meta de guardar</h4><ul class="holo-barras">' + barra(d.meta.guardei >= d.meta.valor ? 'Batida' : 'Guardado', Math.min(d.meta.guardei, d.meta.valor), d.meta.valor, redondo(d.meta.guardei) + ' de ' + redondo(d.meta.valor)) + '</ul>';
      if (d.alertas.length) h += '<ul class="holo-alertas">' + d.alertas.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>';
      return moldura(d.titulo.charAt(0).toUpperCase() + d.titulo.slice(1), '', h, ['Abrir o Financeiro', '/projetos/jean/financeiro/']);
    },
    clima: function (d) {
      var min = Math.min.apply(null, d.dias.map(function (x) { return x.min; })), max = Math.max.apply(null, d.dias.map(function (x) { return x.max; })), vao = Math.max(1, max - min);
      return moldura(d.cidade, d.agora ? 'agora ' + d.agora.temperatura + '°, sensação de ' + d.agora.sensacao + '°' : '',
        '<ul class="holo-clima">' + d.dias.map(function (x, i) {
          return '<li><span>' + (i ? esc(x.dia_semana.slice(0, 3)) : 'hoje') + '</span><em aria-hidden="true">' + esc(x.icone) + '</em><i aria-hidden="true"><b style="--de:' + ((x.min - min) / vao).toFixed(3) + ';--ate:' + ((x.max - min) / vao).toFixed(3) + '"></b></i>' +
            '<strong>' + x.max + '°</strong><small>' + x.min + '°</small><small class="chuva"><span class="so-leitor">' + esc(x.tempo) + ', chance de chuva </span>' + (x.chuva_chance == null ? '-' : x.chuva_chance + '%') + '</small></li>';
        }).join('') + '</ul><p class="holo-nota">Máxima, mínima e chance de chuva de cada dia.</p>');
    },
    agenda: function (d) {
      if (d.erro) return null;
      var dias = {}, ordem = [], hoje = new Date().toDateString(), amanha = new Date(Date.now() + 864e5).toDateString();
      d.eventos.forEach(function (e) { var q = e.dia_inteiro ? new Date(e.inicio + 'T12:00:00') : new Date(e.inicio), k = q.toDateString(); if (!dias[k]) { dias[k] = { q: q, l: [] }; ordem.push(k); } dias[k].l.push(e); });
      var hora = function (iso) { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
      return moldura('Agenda', 'próximos 7 dias', ordem.length ? '<ol class="holo-agenda">' + ordem.map(function (k) {
        return '<li><b>' + (k === hoje ? 'Hoje' : k === amanha ? 'Amanhã' : esc(dias[k].q.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', ''))) + '</b><ul>' + dias[k].l.map(function (e) {
          return '<li><time>' + (e.dia_inteiro ? 'dia todo' : hora(e.inicio)) + '</time><span>' + esc(e.titulo) + (e.local ? '<small>' + esc(e.local) + '</small>' : '') + '</span></li>';
        }).join('') + '</ul></li>';
      }).join('') + '</ol>' : '<p class="holo-nota">Nada marcado nos próximos 7 dias.</p>');
    },
    cortex: function (d) {
      if (d.erro) return null;
      var etapas = Object.keys(d.por_etapa || {}), maior = Math.max.apply(null, [1].concat(etapas.map(function (k) { return d.por_etapa[k]; })));
      return moldura('Cortex', d.pc_ligado ? 'PC ligado' : 'PC desligado',
        '<div class="holo-cifras">' + cifra('Para revisar', d.triagem, d.triagem ? 'principal' : '') + cifra('Na fila', d.fila) + cifra('Com erro', d.com_erro, d.com_erro ? 'alerta' : '') + '</div>' +
        (etapas.length ? '<h4>Vídeos por etapa</h4><ul class="holo-barras">' + etapas.map(function (k) { return barra(k.charAt(0).toUpperCase() + k.slice(1), d.por_etapa[k], maior, d.por_etapa[k]); }).join('') + '</ul>' : ''), ['Abrir o Cortex', '/cortex']);
    },
    treino: function (d) {
      if (d.sem_plano) return null;
      return moldura('Próximo: ' + d.proximo, d.ultimo ? 'último: ' + d.ultimo.titulo + ', ' + quando(d.ultimo.dias_atras) : '',
        '<ol class="holo-sequencia">' + d.sequencia.map(function (s) { return '<li' + (s.proximo ? ' class="agora" aria-current="step"' : '') + '>' + esc(s.titulo) + '</li>'; }).join('') + '</ol><div class="corpo-holo" data-corpo></div>' +
        (d.semana.meta ? '<p class="holo-nota">' + plural(d.semana.feitos, 'treino feito', 'treinos feitos') + ' nesta semana, de ' + d.semana.meta + ' planejados.</p>' : ''), ['Abrir os Treinos', '/projetos/jean/treinos/']);
    },
  };

  /** Pede e monta o painel. `antes` = elemento antes do qual ele entra (o texto da resposta). */
  async function mostrar(antes, tipo, pedidoDireto) {
    if (tipo === 'projetos') { if (abrirMapa) abrirMapa(); return; }
    if (antes.parentNode.querySelector('[data-visao="' + tipo + '"]')) return;
    var caixa = document.createElement('section');
    caixa.className = 'holo'; caixa.dataset.visao = tipo; caixa.hidden = true;
    antes.parentNode.insertBefore(caixa, antes);
    var d, h;
    try { d = (await api('/visao/' + tipo)).dados; h = DESENHO[tipo](d); } catch (e) { h = null; }
    if (!h) {
      caixa.remove();
      if (pedidoDireto) antes.insertAdjacentHTML('beforeend', '<p>' + esc(d && d.vazio ? 'O Financeiro ainda está vazio.' : d && d.sem_plano ? 'Você ainda não montou o plano de treinos.' : (d && d.erro) || 'Mas não consegui montar o painel agora. Tente de novo.') + '</p>');
      return;
    }
    caixa.innerHTML = h; caixa.hidden = false;
    caixa.setAttribute('aria-label', caixa.querySelector('h3').textContent);
    [].forEach.call(caixa.querySelectorAll('.holo-cifra, .holo-barras li, .holo-linhas li, .holo-clima li, .holo-agenda > li, .holo-sequencia li, .holo-alertas li'), function (x, i) { x.style.setProperty('--i', Math.min(i, 14)); });
    var c = caixa.querySelector('[data-corpo]'); if (c) CorpoJean.montar(c, d.musculos, { compacto: true });
    Esfera.forma(tipo === 'clima' ? formaDoTempo(d.dias[0].tempo) : FORMA[tipo], 7000);
    SonsJean.tocar('painel');
    return caixa;
  }
  return {
    iniciar: function (o) { api = o.api; abrirMapa = o.mapa; },
    tipoDe: function (ferramenta) { return DA_FERRAMENTA[ferramenta] || (/^mostrar_/.test(ferramenta) ? ferramenta.slice(8) : null); },
    mostrar: mostrar, formaDoTempo: formaDoTempo, esc: esc,
  };
})();
