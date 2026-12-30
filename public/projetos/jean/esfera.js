// esfera.js - a Jean em pessoa: uma esfera de partículas com núcleo de brasa e anéis.
// Desenhada por código num <canvas> (sem imagem nem biblioteca). Modos: repouso, ouvindo,
// pensando, falando, parado. Falando, pulsa com o VOLUME real da voz (VozJean.nivel()); com a
// voz do navegador (sem acesso ao som) imita o ritmo. Ouvindo, reage ao microfone.
// 30/12/2026 (dono, ideia 4): partículas no lugar do plasma. Elas se desfazem e viram o assunto
// (Esfera.forma): relógio com o tempo do timer, sol, nuvem, chuva, halter, cifrão, calendário,
// play e sino; depois voltam a ser a esfera. As cores vêm do tema (tema.js).
// Leve de propósito: o tablet do setup é antigo. Menos partículas lá, 30 quadros por segundo em
// repouso, e a quantidade cai sozinha se o aparelho engasgar.
// Autoria: Claude (Opus 5.5) 14/11/2026; refeita em partículas por Claude (Opus 5.6) 30/12/2026.
var Esfera = (function () {
  var tela = null, casa = null, g = null, largura = 0, altura = 0, dpr = 1;
  var modo = 'repouso', entrada = 0, nivel = 0, giro = 0, t = 0, ultimo = 0, custo = 0;
  var ondas = [], ultimaOnda = 0, hud = {}, observador = null;
  var calmo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ROTULOS = { repouso: 'Em repouso', ouvindo: 'Ouvindo', pensando: 'Pensando', falando: 'Falando', parado: 'Aguardando' };
  var VELOCIDADE = { repouso: 0.22, ouvindo: 0.35, pensando: 1.5, falando: 0.5, parado: 0.12 };
  var MAX = 1500, ativas = MAX;
  var bx = new Float32Array(MAX), by = new Float32Array(MAX), bz = new Float32Array(MAX); // lugar na esfera (raio 1)
  var px = new Float32Array(MAX), py = new Float32Array(MAX), pz = new Float32Array(MAX); // onde está agora
  var ritmo = new Float32Array(MAX), semente = new Float32Array(MAX), cor = new Uint8Array(MAX);
  var forma = null, formaAte = 0, timerAte = 0, textoTempo = '', pontosTempo = null, abertura = 0;

  (function semear() {
    var aureo = Math.PI * (3 - Math.sqrt(5)), ordem = [];
    // ordem sorteada: usar só as primeiras N continua cobrindo a esfera toda, sem desenhar grade
    for (var o = 0; o < MAX; o++) { var j = Math.floor(Math.random() * (o + 1)); ordem[o] = ordem[j]; ordem[j] = o; }
    for (var i = 0; i < MAX; i++) {
      var k = ordem[i], y = 1 - (k + .5) / MAX * 2, r = Math.sqrt(1 - y * y), a = k * aureo;
      semente[i] = Math.random();
      var fundura = i % 5 === 0 ? .45 + semente[i] * .4 : 1; // 1 em 5 fica dentro, dá volume
      bx[i] = Math.cos(a) * r * fundura; by[i] = y * fundura; bz[i] = Math.sin(a) * r * fundura;
      ritmo[i] = 4 + Math.random() * 5;
      cor[i] = fundura < 1 ? (i % 2) : Math.min(5, 1 + Math.floor(Math.abs(y + (Math.random() - .5) * .5) * 4 + Math.random() * 1.3));
      px[i] = bx[i]; py[i] = by[i]; pz[i] = bz[i];
    }
  })();

  // ------------------------------------------------ formas: desenha, lê os pontos acesos
  var LADO = 180, folha = null, memoria = {};
  function pontosDe(desenho) {
    if (!folha) { folha = document.createElement('canvas'); folha.width = folha.height = LADO; }
    var c = folha.getContext('2d', { willReadFrequently: true });
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, LADO, LADO);
    c.translate(LADO / 2, LADO / 2); c.scale(LADO / 2.3, LADO / 2.3); // a forma mora em -1..1
    c.fillStyle = c.strokeStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = .1;
    desenho(c);
    var d = c.getImageData(0, 0, LADO, LADO).data, l = [];
    for (var x = 0; x < LADO; x += 2) for (var y = 0; y < LADO; y += 2) if (d[(y * LADO + x) * 4 + 3] > 110) l.push((x - LADO / 2) / (LADO / 2.3), (y - LADO / 2) / (LADO / 2.3));
    return new Float32Array(l);
  }
  // letra com tamanho de verdade e escala: fonte de menos de 1 px sai com as letras separadas
  function escrever(c, txt, tam, y, larg) { c.save(); c.scale(.01, .01); c.font = '700 ' + tam * 100 + 'px Saira, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 0, y * 100, larg * 100); c.restore(); }
  function linha(c, pts) { c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke(); }
  function nuvem(c, dy) {
    [[-.42, .1, .26], [-.1, -.14, .36], [.32, -.02, .29], [.56, .14, .2]].forEach(function (b) { c.beginPath(); c.arc(b[0], b[1] + dy, b[2], 0, 7); c.fill(); });
    c.fillRect(-.5, .08 + dy, 1.1, .27);
  }
  var FORMAS = {
    sol: function (c) { c.beginPath(); c.arc(0, 0, .42, 0, 7); c.fill(); for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2; linha(c, [[Math.cos(a) * .62, Math.sin(a) * .62], [Math.cos(a) * .95, Math.sin(a) * .95]]); } },
    nuvem: function (c) { nuvem(c, 0); },
    chuva: function (c) { nuvem(c, -.3); c.lineWidth = .07; for (var k = 0; k < 6; k++) linha(c, [[-.45 + k * .2, .28 + (k % 2) * .25], [-.52 + k * .2, .5 + (k % 2) * .25]]); },
    halter: function (c) { c.save(); c.rotate(-.4); c.fillRect(-.5, -.07, 1, .14); [[-.68, .46], [.5, .46], [-.86, .3], [.68, .3]].forEach(function (b) { c.fillRect(b[0], -b[1], .17, b[1] * 2); }); c.restore(); },
    dinheiro: function (c) { c.lineWidth = .06; c.beginPath(); c.arc(0, 0, .95, 0, 7); c.stroke(); escrever(c, 'R$', .92, .06, 1.4); },
    agenda: function (c) { c.lineWidth = .08; c.strokeRect(-.75, -.6, 1.5, 1.35); c.fillRect(-.75, -.6, 1.5, .32); linha(c, [[-.4, -.8], [-.4, -.5]]); linha(c, [[.4, -.8], [.4, -.5]]); for (var i = 0; i < 4; i++) for (var j = 0; j < 3; j++) c.fillRect(-.55 + i * .32, -.1 + j * .27, .15, .15); },
    video: function (c) { c.lineWidth = .08; c.beginPath(); c.arc(0, 0, .92, 0, 7); c.stroke(); c.beginPath(); c.moveTo(-.28, -.46); c.lineTo(.52, 0); c.lineTo(-.28, .46); c.fill(); },
    sino: function (c) { c.beginPath(); c.moveTo(-.72, .45); c.quadraticCurveTo(-.45, .2, -.45, -.15); c.bezierCurveTo(-.45, -.95, .45, -.95, .45, -.15); c.quadraticCurveTo(.45, .2, .72, .45); c.closePath(); c.fill(); c.beginPath(); c.arc(0, .66, .16, 0, 7); c.fill(); },
  };
  function pontosDaForma(nome) { return memoria[nome] || (memoria[nome] = pontosDe(FORMAS[nome])); }
  function escreverTempo() {
    var s = Math.max(0, Math.round((timerAte - Date.now()) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    var txt = h ? h + ':' + (m < 10 ? '0' : '') + m : (m < 10 ? '0' : '') + m + ':' + (x < 10 ? '0' : '') + x;
    var chave = txt + '|' + x;
    if (chave === textoTempo) return;
    textoTempo = chave;
    pontosTempo = pontosDe(function (c) {
      escrever(c, txt, .66, .04, 1.7);
      c.lineWidth = .05; c.beginPath(); c.arc(0, 0, 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (x || 60) / 60); c.stroke(); // o anel são os segundos
    });
  }

  // ------------------------------------------------ vida
  function medir() {
    if (!tela) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    largura = tela.clientWidth; altura = tela.clientHeight;
    var w = Math.round(largura * dpr), h = Math.round(altura * dpr);
    if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; }
  }
  function iniciar(canvas) {
    casa = tela = canvas; g = tela.getContext('2d');
    document.querySelectorAll('[data-hud]').forEach(function (el) { hud[el.dataset.hud] = el; });
    if (window.ResizeObserver) { observador = new ResizeObserver(medir); observador.observe(tela); } else window.addEventListener('resize', medir);
    medir();
    var toque = window.matchMedia && window.matchMedia('(hover: none)').matches;
    ativas = toque || (navigator.hardwareConcurrency || 8) <= 4 ? 850 : MAX;
    // Abertura: nasce espalhada e se junta, uma vez por sessão (recarregar sozinha não repete)
    var vista = false; try { vista = sessionStorage.getItem('jean.abertura') === '1'; sessionStorage.setItem('jean.abertura', '1'); } catch (e) { /* nada */ }
    if (!vista && !calmo) {
      abertura = 1.8;
      for (var i = 0; i < MAX; i++) { var a = semente[i] * 50, r = 1.8 + semente[i] * 2.2; px[i] = Math.cos(a) * r; py[i] = Math.sin(a) * r; }
    }
    requestAnimationFrame(quadro);
  }
  // Muda a esfera de tela (o "bom dia" em tela cheia usa a mesma esfera); null = volta para casa.
  function em(canvas) {
    if (observador && tela && tela !== casa) observador.unobserve(tela);
    tela = canvas || casa; g = tela.getContext('2d');
    if (observador && tela !== casa) observador.observe(tela);
    medir();
  }
  function definirModo(m) {
    modo = ROTULOS[m] ? m : 'repouso';
    if (modo !== 'ouvindo') entrada = 0;
    document.documentElement.dataset.jean = modo;
    if (hud.modo) hud.modo.textContent = ROTULOS[modo];
  }
  /** Vira uma forma por `ms` (e, se ela estiver falando, até terminar). null = esfera. */
  function virar(nome, ms) {
    forma = nome && FORMAS[nome] ? nome : null;
    formaAte = forma ? Date.now() + (ms || 6000) : 0;
  }
  function alvo() {
    if (modo === 'ouvindo') return Math.min(1, entrada * 1.4);
    if (modo !== 'falando') return 0;
    var v = window.VozJean && VozJean.nivel ? VozJean.nivel() : -1;
    if (v >= 0) return v;
    return Math.max(0, 0.35 + 0.35 * Math.sin(t * 9.1) * Math.sin(t * 3.7) + 0.15 * Math.sin(t * 17));
  }
  function pontosDaVez() {
    if (forma) {
      if (Date.now() < formaAte || modo === 'falando' || modo === 'pensando') return pontosDaForma(forma);
      forma = null;
    }
    if (modo === 'repouso' && timerAte > Date.now()) { escreverTempo(); return pontosTempo; }
    return null;
  }

  function quadro(agora) {
    requestAnimationFrame(quadro);
    agora = agora || 0;
    if (!largura || !altura || document.hidden || (tela === casa && document.body.classList.contains('com-quadro'))) { ultimo = agora; return; }
    // parada: 30 quadros por segundo bastam
    if ((modo === 'repouso' || modo === 'parado') && !forma && abertura <= 0 && agora - ultimo < 30) return;
    var dt = Math.min(0.05, (agora - ultimo) / 1000 || 0.016);
    ultimo = agora; t += dt; abertura -= dt;
    var a = alvo();
    nivel += (a - nivel) * (a > nivel ? 0.4 : 0.12);
    giro += dt * (VELOCIDADE[modo] + nivel * 0.7) * (calmo ? 0.3 : 1);
    if (modo === 'falando' && nivel > 0.45 && t - ultimaOnda > 0.28 && !calmo) { ondas.push({ r: 1, a: 0.45 }); ultimaOnda = t; }
    var antes = performance.now();
    desenhar(dt);
    custo += (performance.now() - antes - custo) * .05;
    if (custo > 10 && ativas > 350) { ativas = Math.round(ativas * .8); custo = 4; } // engasgou: menos partículas
  }

  function desenhar(dt) {
    var C = TemaJean.cores(), pts = pontosDaVez();
    var ouvindo = modo === 'ouvindo', anel = ouvindo ? C.ouvindo : C.anel;
    var cx = largura / 2, cy = altura / 2, base = Math.min(largura, altura) * 0.285;
    var R = base * (1 + (calmo ? 0 : Math.sin(t * 1.3) * 0.015) + nivel * 0.12);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, largura, altura);

    // brilho do núcleo (some quando ela vira outra coisa: a forma precisa ser lida)
    var forca = pts ? .1 : .3 + nivel * .4;
    var b = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.9);
    b.addColorStop(0, 'rgba(' + C.brilho + ',' + forca + ')');
    b.addColorStop(.45, 'rgba(' + C.brilho2 + ',' + forca * .4 + ')');
    b.addColorStop(1, 'rgba(' + C.brilho2 + ',0)');
    g.fillStyle = b; g.fillRect(cx - R * 2, cy - R * 2, R * 4, R * 4);

    // anel de instrumentos
    var rh = base * 1.72;
    g.save(); g.translate(cx, cy); g.rotate(-giro * 0.15);
    g.lineWidth = 1;
    for (var forte = 0; forte < 2; forte++) {
      g.strokeStyle = 'rgba(' + anel + ',' + (forte ? .42 : .15) + ')';
      g.beginPath();
      for (var k = 0; k < 72; k++) if ((k % 6 === 0) === !!forte) { var q = k / 72 * Math.PI * 2, q1 = rh - (forte ? 9 : 4); g.moveTo(Math.cos(q) * rh, Math.sin(q) * rh); g.lineTo(Math.cos(q) * q1, Math.sin(q) * q1); }
      g.stroke();
    }
    g.strokeStyle = 'rgba(' + anel + ',' + (ouvindo ? .75 : .35) + ')'; g.lineWidth = 1.5;
    for (var s = 0; s < 3; s++) { g.beginPath(); g.arc(0, 0, rh * .91, s * 2.1 + giro * .6, s * 2.1 + giro * .6 + .9); g.stroke(); }
    g.restore();

    ondas = ondas.filter(function (o) { return o.a > 0.01; });
    ondas.forEach(function (o) {
      o.r += dt * .8; o.a *= 0.955;
      g.strokeStyle = 'rgba(' + C.brilho + ',' + o.a + ')'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(cx, cy, R * o.r, 0, Math.PI * 2); g.stroke();
    });

    var rx = Math.min(largura * 0.47, base * 1.85), ry = rx * 0.27;
    if (!pts) orbitas(cx, cy, rx, ry, Math.PI, Math.PI * 2, 0.28, anel, ouvindo);
    particulas(cx, cy, R, dt, pts, C, ouvindo);
    if (!pts) orbitas(cx, cy, rx, ry, 0, Math.PI, 0.7, anel, ouvindo);
  }

  // Lotes por cor e profundidade: 18 pinceladas em vez de uma por partícula.
  var lotes = [], usados = new Int32Array(18);
  for (var L = 0; L < 18; L++) lotes.push(new Float32Array(MAX * 3));
  function particulas(cx, cy, R, dt, pts, C, ouvindo) {
    var cg = Math.cos(giro), sg = Math.sin(giro), ci = Math.cos(.35), si = Math.sin(.35);
    var n = ativas, qtd = pts ? pts.length / 2 : 0, chuva = forma === 'chuva' && pts, aperto = modo === 'pensando' ? .86 : 1;
    var junto = abertura > 0 ? .45 : 1, tam = Math.max(1, R / 62);
    usados.fill(0);
    for (var i = 0; i < n; i++) {
      var tx, ty, tz;
      if (qtd) {
        var j = Math.floor(i / n * qtd) * 2;
        tx = pts[j] * 1.32 + (semente[i] - .5) * .03; ty = pts[j + 1] * 1.32; tz = .55 + semente[i] * .4;
        if (chuva && ty > .2) ty = .25 + ((ty - .25 + (calmo ? 0 : t * .55)) % .95);
      } else {
        var onda = 1 + Math.sin(bx[i] * 4 + t * 2.1) * Math.sin(by[i] * 5 - t * 1.7) * (.035 + nivel * .3);
        var x = bx[i] * cg - bz[i] * sg, z = bx[i] * sg + bz[i] * cg, y = by[i];
        tx = x * onda * aperto; ty = (y * ci - z * si) * onda * aperto; tz = y * si + z * ci;
      }
      var f = calmo ? 1 : 1 - Math.exp(-dt * ritmo[i] * junto * (qtd ? 1 : 1.6));
      px[i] += (tx - px[i]) * f; py[i] += (ty - py[i]) * f; pz[i] += (tz - pz[i]) * f;
      var fundo = pz[i] < -.25 ? 0 : pz[i] < .35 ? 1 : 2, l = cor[i] * 3 + fundo, u = usados[l];
      lotes[l][u] = cx + px[i] * R; lotes[l][u + 1] = cy + py[i] * R; lotes[l][u + 2] = tam * (.75 + fundo * .4 + semente[i] * .5);
      usados[l] = u + 3;
    }
    g.globalCompositeOperation = 'lighter';
    for (var m = 0; m < 18; m++) {
      if (!usados[m]) continue;
      var c = ouvindo && Math.floor(m / 3) % 2 ? C.ouvindo : C.particulas[Math.floor(m / 3)];
      g.fillStyle = 'rgba(' + c + ',' + (pts ? .9 : [.22, .55, .95][m % 3]) + ')';
      for (var v = 0; v < usados[m]; v += 3) g.fillRect(lotes[m][v], lotes[m][v + 1], lotes[m][v + 2], lotes[m][v + 2]);
    }
    g.globalCompositeOperation = 'source-over';
  }

  function orbitas(cx, cy, rx, ry, de, ate, forca, anel, ouvindo) {
    var vivo = ouvindo ? 1 : modo === 'pensando' ? 0.85 : 0.6;
    [[-0.22, 1], [0.3, 0.86]].forEach(function (o, n) {
      g.strokeStyle = 'rgba(' + anel + ',' + (forca * vivo * (n ? 0.5 : .85)) + ')'; g.lineWidth = n ? 1 : 1.4;
      g.beginPath(); g.ellipse(cx, cy, rx * o[1], ry * o[1], o[0], de, ate); g.stroke();
      var ang = (giro * (n ? -1.3 : 1) + n * 2) % (Math.PI * 2);
      if (ang < 0) ang += Math.PI * 2;
      if (ang >= de && ang <= ate) {
        var ex = rx * o[1] * Math.cos(ang), ey = ry * o[1] * Math.sin(ang);
        g.fillStyle = 'rgba(255,255,255,' + forca + ')';
        g.beginPath(); g.arc(cx + ex * Math.cos(o[0]) - ey * Math.sin(o[0]), cy + ex * Math.sin(o[0]) + ey * Math.cos(o[0]), 2.4, 0, Math.PI * 2); g.fill();
      }
    });
  }

  return {
    iniciar: iniciar, modo: definirModo, em: em, forma: virar,
    modoAtual: function () { return modo; },
    formaAtual: function () { return forma || (modo === 'repouso' && timerAte > Date.now() ? 'tempo' : null); },
    timer: function (ate) { timerAte = ate || 0; },
    nivelEntrada: function (n) { entrada = Math.max(0, Math.min(1, n || 0)); },
    medidas: function () { return { ativas: ativas, custo: custo }; },
  };
})();
