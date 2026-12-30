// corpo.js - corpo holográfico dos treinos (dono, 30/12/2026): pontos em 3D que giram, com o que
// foi treinado nos últimos 7 dias aceso e os músculos do próximo treino piscando.
// Sem imagem nem biblioteca: o corpo é uma soma de elipsoides (PARTES). Usado em Treinos ›
// Progresso e no painel "treino" da conversa. A lista ao lado diz tudo em texto: ninguém
// depende de enxergar a cor. Dados: estado.musculos (projetos/jean/treinos.js).
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var CorpoJean = (function () {
  // [grupo, x, y, z, raio x, raio y, raio z]; x > 0 é espelhado; frente = z positivo
  var PARTES = [
    ['', 0, .8, .01, .085, .118, .1], ['', 0, .645, 0, .05, .07, .05], ['', 0, .02, 0, .135, .1, .085],
    ['ombros', .226, .52, 0, .078, .082, .078], ['peito', .092, .43, .055, .108, .085, .07],
    ['costas', .088, .37, -.05, .108, .17, .065], ['costas', .07, .555, -.03, .12, .05, .05],
    ['core', 0, .2, .045, .1, .165, .06], ['core', .1, .19, .01, .045, .14, .075],
    ['biceps', .282, .35, .025, .044, .105, .042], ['triceps', .288, .35, -.03, .044, .11, .042],
    ['antebraco', .34, .125, .015, .037, .13, .037], ['', .365, -.05, .03, .028, .062, .034],
    ['gluteos', .075, -.03, -.055, .085, .09, .075],
    ['quadriceps', .092, -.26, .03, .073, .2, .062], ['posterior', .092, -.27, -.035, .066, .19, .055],
    ['', .094, -.48, .01, .046, .05, .046], ['panturrilha', .098, -.63, -.028, .05, .125, .05],
    ['', .1, -.65, .018, .034, .16, .034], ['', .105, -.84, .05, .04, .03, .1],
  ];
  var FRENTE = ['peito', 'ombros', 'biceps', 'antebraco', 'core', 'quadriceps'];
  var pontos = null;
  function montarPontos() {
    if (pontos) return pontos;
    var partes = [];
    PARTES.forEach(function (p) { partes.push(p); if (p[1] > 0) partes.push([p[0], -p[1]].concat(p.slice(2))); });
    var l = [], aureo = Math.PI * (3 - Math.sqrt(5));
    partes.forEach(function (p, k) {
      var n = Math.round(9500 * Math.pow(p[4] * p[5] * p[6], 2 / 3)) + 24;
      for (var i = 0; i < n; i++) {
        var y = 1 - (i + .5) / n * 2, r = Math.sqrt(1 - y * y), a = i * aureo, nx = Math.cos(a) * r, nz = Math.sin(a) * r;
        var X = p[1] + nx * p[4], Y = p[2] + y * p[5], Z = p[3] + nz * p[6];
        // ponto escondido dentro de outra parte não ajuda a ler a forma
        var dentro = partes.some(function (q, j) { if (j === k) return false; var a1 = (X - q[1]) / q[4], b1 = (Y - q[2]) / q[5], c1 = (Z - q[3]) / q[6]; return a1 * a1 + b1 * b1 + c1 * c1 < .8; });
        if (!dentro) l.push({ g: p[0], x: X, y: Y, z: Z, nx: nx, nz: nz });
      }
    });
    return (pontos = l);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function quando(d) { return d === null ? 'sem registro' : d === 0 ? 'hoje' : d === 1 ? 'ontem' : 'há ' + d + ' dias'; }

  /** Monta dentro de `el`. compacto = só a lista do que importa (painel da conversa). */
  function montar(el, musculos, opcoes) {
    var op = opcoes || {}, ids = Object.keys(musculos), calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var parados = ids.filter(function (g) { return musculos[g].dias_atras === null || musculos[g].dias_atras >= 7; });
    var ordem = ids.slice().sort(function (a, b) { return musculos[b].series - musculos[a].series; });
    if (op.compacto) ordem = ordem.filter(function (g) { return musculos[g].series || musculos[g].proximo; });
    el.innerHTML = '<div class="corpo-palco"><canvas aria-hidden="true"></canvas>' +
      '<div class="corpo-giro" role="group" aria-label="Lado do corpo"><button type="button" data-lado="0">Frente</button><button type="button" data-lado="3.1416">Costas</button></div></div>' +
      '<div class="corpo-dados"><ul class="corpo-lista">' + ordem.map(function (g) {
        var m = musculos[g];
        return '<li><button type="button" data-grupo="' + g + '" aria-pressed="false"><i class="' + (m.series ? 'aceso' : '') + (m.proximo ? ' vem' : '') + '" aria-hidden="true"></i><span>' + esc(m.nome) +
          '<small>' + (m.series ? m.series + (m.series === 1 ? ' série' : ' séries') + ' em 7 dias · ' : '') + quando(m.dias_atras) + (m.proximo ? ' · no próximo treino' : '') + '</small></span></button></li>';
      }).join('') + '</ul>' +
      (!op.compacto && parados.length && parados.length < ids.length ? '<p class="corpo-parados">Sem treino há 7 dias ou mais: <b>' + parados.map(function (g) { return esc(musculos[g].nome); }).join(', ') + '</b>.</p>' : '') +
      '<p class="corpo-legenda"><span><i class="aceso" aria-hidden="true"></i>treinado em 7 dias</span><span><i class="vem" aria-hidden="true"></i>próximo treino</span></p></div>';

    var tela = el.querySelector('canvas'), g = tela.getContext('2d'), P = montarPontos();
    var angulo = 0, alvo = null, foco = null, visivel = true, ultimo = 0, t = 0, arrasto = null, vivo = true;
    function escolher(novo) {
      foco = foco === novo ? null : novo;
      el.querySelectorAll('[data-grupo]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.grupo === foco ? 'true' : 'false'); });
      alvo = foco ? (FRENTE.indexOf(foco) >= 0 ? .35 : Math.PI + .35) : null;
      if (calmo) desenhar(0);
    }
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-grupo]'), l = ev.target.closest('[data-lado]');
      if (b) escolher(b.dataset.grupo);
      if (l) { alvo = Number(l.dataset.lado); if (calmo) desenhar(0); }
    });
    tela.addEventListener('pointerdown', function (ev) { arrasto = { x: ev.clientX, a: angulo }; alvo = null; try { tela.setPointerCapture(ev.pointerId); } catch (e) { /* segue */ } });
    tela.addEventListener('pointermove', function (ev) { if (arrasto) { angulo = arrasto.a + (ev.clientX - arrasto.x) * .012; if (calmo) desenhar(0); } });
    ['pointerup', 'pointercancel'].forEach(function (n) { tela.addEventListener(n, function () { arrasto = null; }); });
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { visivel = e[e.length - 1].isIntersecting; }).observe(tela);

    function desenhar(dt) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2), W = tela.clientWidth, H = tela.clientHeight;
      if (!W || !H) return;
      if (tela.width !== Math.round(W * dpr) || tela.height !== Math.round(H * dpr)) { tela.width = Math.round(W * dpr); tela.height = Math.round(H * dpr); }
      if (alvo !== null) {
        var dif = Math.atan2(Math.sin(alvo - angulo), Math.cos(alvo - angulo));
        angulo += calmo ? dif : dif * Math.min(1, dt * 5);
      } else if (!arrasto && !calmo) angulo += dt * .45;
      var C = TemaJean.cores(), E = H / 1.98, cx = W / 2, cy = H * .47, ca = Math.cos(angulo), sa = Math.sin(angulo), pulso = calmo ? 1 : .5 + .5 * Math.sin(t * 3);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      // chão do holograma
      for (var k = 0; k < 3; k++) { g.strokeStyle = 'rgba(' + C.anel + ',' + (.32 - k * .09) + ')'; g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cy + E * .9, E * (.24 + k * .09), E * (.045 + k * .018), 0, 0, 7); g.stroke(); }
      g.globalCompositeOperation = 'lighter';
      var tam = Math.max(1.5, E / 92);
      for (var i = 0; i < P.length; i++) {
        var p = P[i], m = p.g ? musculos[p.g] : null, frente = p.nz * ca - p.nx * sa; // normal virada para quem olha
        var luz = frente > 0 ? (.5 + frente * .5) : .14, cor = C.anel, a = .62 * luz;
        if (m) {
          if (m.series) { cor = C.brilho; a = luz * (.55 + Math.min(1, m.series / 10) * .45); }
          if (m.proximo) { cor = m.series ? C.brilho : C.ouvindo; a = luz * (.5 + .5 * pulso); }
          if (foco) a = p.g === foco ? luz : a * .3;
        } else if (foco) a *= .5;
        var z = p.z * ca - p.x * sa, e = 1 + z * .12;
        g.fillStyle = 'rgba(' + cor + ',' + a.toFixed(2) + ')';
        g.fillRect(cx + (p.x * ca + p.z * sa) * E * e, cy - p.y * E * e, tam * e, tam * e);
      }
      g.globalCompositeOperation = 'source-over';
    }
    function quadro(agora) {
      if (!vivo || !tela.isConnected) return; // saiu da tela: para de vez
      requestAnimationFrame(quadro);
      if (!visivel || document.hidden || agora - ultimo < 30) return;
      var dt = Math.min(.05, (agora - ultimo) / 1000); ultimo = agora; t += dt;
      desenhar(dt);
    }
    if (calmo) { angulo = .35; requestAnimationFrame(function () { desenhar(0); }); window.addEventListener('resize', function () { if (tela.isConnected) desenhar(0); }); }
    else requestAnimationFrame(quadro);
    return { parar: function () { vivo = false; }, focar: escolher };
  }
  return { montar: montar };
})();
