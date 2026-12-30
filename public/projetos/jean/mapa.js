// mapa.js - mapa dos projetos (dono, 30/12/2026, ideia 7): cada projeto é um planeta em volta da
// Jean. Tamanho = tarefas abertas; anel aceso = tem algo esperando o dono (Cortex com cortes
// para revisar ou com erro). Financeiro e Treinos são as luas dela. Tudo vem de GET
// /visao/projetos; projeto com "jean": false não entra (ela não o enxerga).
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var MapaJean = (function () {
  var api, janela = null, corpos = [], ang = 0, ultimo = 0, escolhido = null, dados = null;
  var calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FASE = { beta: 'Beta', pronto: 'Pronto para migrar', migrado: 'Migrado', 'no ar': 'No ar' };
  var MATIZ = { hub: 190, cyberidle: 318, cortex: 14, playhub: 265 };
  var esc = function (s) { return VisoesJean.esc(s); };
  function nome(p) { return p.titulo.replace(/ \(.*\)$/, ''); } // "Lab Hub (o próprio hub)"
  function matiz(slug) { if (slug in MATIZ) return MATIZ[slug]; var h = 0; for (var i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) % 360; return h; }
  function criar() {
    janela = document.createElement('dialog');
    janela.className = 'mapa'; janela.setAttribute('aria-labelledby', 'mapa-titulo');
    janela.innerHTML = '<header><h2 id="mapa-titulo">Mapa dos projetos</h2><button type="button" class="secundario" data-fechar>Fechar</button></header>' +
      '<div class="mapa-ceu"><canvas class="mapa-fundo" aria-hidden="true"></canvas><canvas class="mapa-esfera" aria-hidden="true"></canvas><div class="mapa-corpos"></div></div><div class="mapa-ficha" aria-live="polite"></div>';
    document.body.appendChild(janela);
    janela.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-fechar]')) return janela.close();
      if (ev.target.closest('[data-tentar]')) return carregar();
      var b = ev.target.closest('[data-planeta]'); if (b) escolher(b.dataset.planeta);
    });
    janela.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') ev.stopPropagation(); });
    janela.addEventListener('close', function () { Esfera.em(null); });
    // a ficha muda de altura e o céu encolhe junto: os planetas acompanham
    var refazer = function () { if (janela.open) { fundo(); posicionar(); } };
    if (window.ResizeObserver) new ResizeObserver(refazer).observe(janela.querySelector('.mapa-ceu')); else window.addEventListener('resize', refazer);
  }
  function abrir() {
    if (!janela) criar();
    if (janela.open) return;
    escolhido = null; janela.showModal(); Esfera.em(janela.querySelector('.mapa-esfera')); Esfera.forma(null); SonsJean.tocar('painel');
    fundo(); carregar(); requestAnimationFrame(quadro);
  }
  async function carregar() {
    var ficha = janela.querySelector('.mapa-ficha');
    ficha.innerHTML = '<p>' + (dados ? 'Toque em um planeta.' : 'Procurando os projetos…') + '</p>';
    try { dados = (await api('/visao/projetos')).dados; }
    catch (e) { ficha.innerHTML = '<p>' + esc(e.message || 'Não foi possível carregar.') + '</p><button type="button" class="secundario" data-tentar>Tentar de novo</button>'; return; }
    var n = dados.projetos.length, h = '';
    corpos = [];
    [['Financeiro', '/projetos/jean/financeiro/'], ['Treinos', '/projetos/jean/treinos/']].forEach(function (l, i) {
      h += '<a class="lua" href="' + l[1] + '"><i aria-hidden="true"></i><span>' + l[0] + '</span></a>'; corpos.push({ f: .5, a: Math.PI * (i + .22), v: 1.6 });
    });
    dados.projetos.forEach(function (p, i) {
      var estado = p.alertas.length ? p.alertas.join(', ') : p.tarefas ? p.tarefas + (p.tarefas === 1 ? ' tarefa aberta' : ' tarefas abertas') : '';
      h += '<button type="button" class="planeta' + (p.com_erro ? ' erro' : p.alertas.length ? ' espera' : '') + '" data-planeta="' + esc(p.slug) + '" aria-pressed="false" style="--h:' + matiz(p.slug) + ';--t:' + (2.5 + Math.min(p.tarefas, 8) * .16).toFixed(2) + 'rem">' +
        '<i aria-hidden="true"></i><span>' + esc(nome(p)) + (estado ? '<small>' + esc(estado) + '</small>' : '') + '</span></button>';
      corpos.push({ f: i % 2 ? .97 : .82, a: i / n * Math.PI * 2 - .7, v: 1 });
    });
    var caixa = janela.querySelector('.mapa-corpos'); caixa.innerHTML = h;
    corpos.forEach(function (c, i) { c.el = caixa.children[i]; });
    ficha.innerHTML = '<p>Toque em um planeta. Quanto maior, mais tarefas abertas; anel aceso é o que espera por você.</p>';
    posicionar();
  }
  function escolher(slug) {
    escolhido = escolhido === slug ? null : slug;
    janela.querySelectorAll('[data-planeta]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.planeta === escolhido ? 'true' : 'false'); });
    var p = escolhido && dados.projetos.filter(function (x) { return x.slug === escolhido; })[0], ficha = janela.querySelector('.mapa-ficha');
    if (!p) { ficha.innerHTML = '<p>Toque em um planeta.</p>'; return; }
    var fora = /^https?:/.test(p.endereco);
    ficha.innerHTML = '<h3>' + esc(nome(p)) + ' <small>' + esc(FASE[p.fase] || p.fase || '') + '</small></h3>' +
      (p.alertas.length ? '<p class="mapa-alerta">' + esc(p.alertas.join(', ')) + '</p>' : '') +
      '<p>' + (p.proximo ? '<b>Próximo passo:</b> ' + esc(p.proximo) + (p.proximo.length >= 260 ? '…' : '') : esc(p.ideia)) + '</p>' +
      '<p class="mapa-conta">' + p.tarefas + (p.tarefas === 1 ? ' tarefa aberta' : ' tarefas abertas') + ', ' + p.notas + (p.notas === 1 ? ' nota' : ' notas') + '</p>' +
      '<a class="primario" href="' + esc(p.endereco) + '"' + (fora ? ' target="_blank" rel="noopener"' : '') + '>Abrir ' + esc(nome(p)) + '</a>';
  }
  function medidas() { var c = janela.querySelector('.mapa-ceu'), W = c.clientWidth, H = c.clientHeight; return { W: W, H: H, rx: Math.min(W / 2 - 52, 460), ry: H / 2 - 56 }; }
  function posicionar() {
    var m = medidas();
    corpos.forEach(function (c) { var a = c.a + ang * c.v; c.el.style.transform = 'translate(' + (m.W / 2 + Math.cos(a) * m.rx * c.f).toFixed(1) + 'px,' + (m.H / 2 + Math.sin(a) * m.ry * c.f).toFixed(1) + 'px) translate(-50%,-50%)'; });
  }
  function fundo() {
    var tela = janela.querySelector('.mapa-fundo'), m = medidas(), d = Math.min(window.devicePixelRatio || 1, 2), g = tela.getContext('2d'), C = TemaJean.cores(), s = 7;
    tela.width = m.W * d; tela.height = m.H * d; g.scale(d, d);
    var sorte = function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; // estrelas sempre no mesmo lugar
    for (var i = 0; i < 130; i++) { g.fillStyle = 'rgba(255,255,255,' + (.08 + sorte() * .35).toFixed(2) + ')'; var t = .6 + sorte() * 1.3; g.fillRect(sorte() * m.W, sorte() * m.H, t, t); }
    [.5, .82, .97].forEach(function (f) { g.strokeStyle = 'rgba(' + C.anel + ',.16)'; g.beginPath(); g.ellipse(m.W / 2, m.H / 2, m.rx * f, m.ry * f, 0, 0, 7); g.stroke(); });
  }
  function quadro(agora) {
    if (!janela.open) return;
    requestAnimationFrame(quadro);
    var dt = Math.min(.05, (agora - ultimo) / 1000 || 0); ultimo = agora;
    // parado enquanto há um escolhido ou o teclado/mouse está em cima de um planeta
    if (calmo || escolhido || document.hidden || !corpos.length || janela.querySelector('.mapa-corpos :hover, .mapa-corpos :focus-visible')) return;
    ang += dt * .035; posicionar();
  }
  return { iniciar: function (o) { api = o.api; }, abrir: abrir, aberto: function () { return !!janela && janela.open; } };
})();
