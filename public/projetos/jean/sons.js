// sons.js - sons curtos da interface da Jean (dono, 30/12/2026), feitos por código (sem arquivo).
// Liga e desliga em Pulso › Ajustes › Aparência e sons. Calados: com o "não perturbe" ligado,
// na conversa por voz (o microfone está aberto), enquanto ela fala e com o quadro noturno.
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var SonsJean = (function () {
  var CHAVE = 'jean.sons', ctx = null, calado = function () { return false; };
  // [frequência, começo, duração, volume] - quinta e oitava, sem melodia que canse
  var NOTAS = {
    abrir: [[196, 0, .5, .05], [294, .12, .5, .05], [587, .26, .7, .04]],
    concluir: [[659, 0, .16, .05], [988, .08, .28, .045]],
    painel: [[1175, 0, .1, .025], [1568, .05, .16, .02]],
    aviso: [[784, 0, .18, .06], [784, .22, .28, .05]],
  };
  function ligado() { try { return localStorage.getItem(CHAVE) !== '0'; } catch (e) { return true; } }
  // O navegador só libera som depois de um toque: antes disso fica em silêncio, sem fila.
  function destravar() {
    try { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { ctx = null; }
  }
  ['pointerdown', 'keydown'].forEach(function (t) { window.addEventListener(t, destravar, { capture: true, passive: true }); });
  function tocar(nome, teste) {
    if (!teste && (!ligado() || calado())) return;
    if (!ctx || ctx.state !== 'running' || !NOTAS[nome]) return;
    NOTAS[nome].forEach(function (n) {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + n[1];
      o.type = 'sine'; o.frequency.value = n[0];
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(n[3], t + .015); g.gain.exponentialRampToValueAtTime(.0001, t + n[2]);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + n[2] + .02);
    });
  }
  return {
    tocar: tocar, ligado: ligado, calarQuando: function (f) { calado = f; },
    ligar: function (sim) { try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch (e) { /* nada */ } if (sim) { destravar(); tocar('concluir', true); } },
  };
})();
