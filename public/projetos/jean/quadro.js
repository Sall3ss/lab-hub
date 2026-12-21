// projetos/jean/quadro.js (tela) - o tablet como painel do setup (pedido do dono, 20/12/2026).
// Autoria: Claude (Opus 5.5), Lab Hub, 20/12/2026.
//
// Vale só no aparelho marcado como "painel" (Pulso › Agenda › Modo painel), para não
// manter ligado o monitor do PC:
//  - a tela não apaga enquanto a Jean estiver aberta (Wake Lock do navegador);
//  - parada há 2 min (ninguém tocando, a Jean sem falar nem pensar), mostra o quadro: hora,
//    clima de Caraguatatuba, próximos compromissos e lembretes e como está o Cortex;
//  - qualquer toque, uma chamada pelo nome ou um aviso tiram o quadro da frente.
// Também guarda o pedido de instalação (Chrome) para o botão "Instalar na tela inicial".
var QuadroJean = (function () {
  var CHAVE = 'jean.painel';
  var PARADA_MS = 2 * 60 * 1000, ATUALIZA_MS = 5 * 60 * 1000;
  var op = { api: null, ocupado: function () { return false; }, escuta: function () { return null; } };
  var ultimoToque = Date.now(), el = null, dados = null, erro = null, buscadoEm = 0, trava = null, pedidoInstalar = null, ouvintes = [];

  function ler() { try { return localStorage.getItem(CHAVE) === '1'; } catch (e) { return false; } }
  function ehPainel() { return ler(); }
  function instalada() { return (window.matchMedia && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches)) || navigator.standalone === true; }
  function avisar() { ouvintes.forEach(function (f) { try { f(situacao()); } catch (e) { /* tela */ } }); }
  function situacao() {
    return { painel: ehPainel(), tela_ligada: !!trava, pode_manter: 'wakeLock' in navigator, instalada: instalada(), pode_instalar: !!pedidoInstalar, mostrando: !!(el && !el.hidden) };
  }

  // ---- tela sempre ligada
  async function manterLigada() {
    if (!ehPainel() || document.hidden || trava || !('wakeLock' in navigator)) return;
    try {
      trava = await navigator.wakeLock.request('screen');
      trava.addEventListener('release', function () { trava = null; avisar(); });
    } catch (e) { trava = null; }
    avisar();
  }
  function soltarTela() { if (trava) { try { trava.release(); } catch (e) { /* nada */ } trava = null; } }

  // ---- o quadro
  function montar() {
    if (el) return;
    el = document.createElement('div');
    el.className = 'quadro'; el.id = 'quadro'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Quadro da Jean (toque para voltar)');
    el.innerHTML = '<div class="quadro-miolo" id="quadro-miolo"></div>';
    document.body.appendChild(el);
    el.addEventListener('pointerdown', function (ev) { ev.preventDefault(); esconder(); });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function desenhar() {
    if (!el || el.hidden) return;
    var agora = new Date();
    // 21/12 (dono): das 22h às 6h, só a hora, grande e fraca (não clareia o quarto nem gasta a tela)
    var noite = agora.getHours() >= 22 || agora.getHours() < 6;
    el.classList.toggle('noturno', noite);
    document.body.classList.toggle('quadro-noturno', noite);
    if (noite) {
      var mn = document.getElementById('quadro-miolo'), mm = agora.getMinutes();
      mn.innerHTML = '<div class="quadro-hora">' + agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</div>';
      mn.style.transform = 'translate(' + ((mm % 7) * 14 - 42) + 'px,' + ((Math.floor(mm / 7) % 5) * 12 - 24) + 'px)';
      return;
    }
    var h = '<div class="quadro-hora">' + agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</div>' +
      '<div class="quadro-data">' + (function (t) { return t.charAt(0).toUpperCase() + t.slice(1); })(agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })) + '</div>';
    var c = dados && dados.clima;
    if (c) {
      h += '<div class="quadro-clima"><span class="quadro-icone">' + c.agora.icone + '</span><b>' + c.agora.temperatura + '°</b>' +
        '<span>' + esc(c.agora.tempo) + ' · ' + esc(c.cidade) + '<br><small>máx ' + c.hoje.max + '° · mín ' + c.hoje.min + '°' + (c.hoje.chuva != null ? ' · chuva ' + c.hoje.chuva + '%' : '') + '</small></span></div>';
    }
    var cols = '';
    if (dados && !dados.visitante) {
      var ev = (dados.agenda && dados.agenda.eventos) || [];
      cols += '<section><h3>Agenda</h3>' + (ev.length ? ev.map(function (e) { return '<p><b>' + esc(e.quando) + '</b> ' + esc(e.titulo) + '</p>'; }).join('') : '<p class="quadro-vazio">' + (dados.agenda && dados.agenda.erro ? 'agenda indisponível' : 'nada até amanhã') + '</p>') + '</section>';
      var lem = dados.lembretes || [];
      cols += '<section><h3>Lembretes</h3>' + (lem.length ? lem.map(function (l) { return '<p><b>' + esc(l.quando) + '</b> ' + esc(l.texto) + '</p>'; }).join('') : '<p class="quadro-vazio">nenhum nas próximas horas</p>') + '</section>';
      var cx = dados.cortex;
      if (cx && !cx.erro) {
        cols += '<section><h3>Cortex</h3><p>' + (cx.pc_ligado ? '🟢 PC ligado' : '⚪ PC desligado') + '</p>' +
          (cx.fila ? '<p>' + cx.fila + ' tarefa' + (cx.fila === 1 ? '' : 's') + ' na fila</p>' : '<p class="quadro-vazio">fila vazia</p>') +
          (cx.triagem ? '<p>' + cx.triagem + ' corte' + (cx.triagem === 1 ? '' : 's') + ' para revisar</p>' : '') +
          (cx.com_erro ? '<p class="quadro-alerta">' + cx.com_erro + ' com erro</p>' : '') + '</section>';
      }
    }
    if (cols) h += '<div class="quadro-colunas">' + cols + '</div>';
    var x = op.escuta();
    if (x && x.ligada) h += '<p class="quadro-rodape">' + (x.estado === 'ouvindo' ? 'Chame "Jean" quando precisar' : 'Toque para voltar') + '</p>';
    else h += '<p class="quadro-rodape">Toque para voltar</p>';
    if (erro && !dados) h += '<p class="quadro-vazio">' + esc(erro) + '</p>';
    var miolo = document.getElementById('quadro-miolo');
    miolo.innerHTML = h;
    // move um pouco a cada minuto: tela parada horas não marca a imagem
    var m = agora.getMinutes();
    miolo.style.transform = 'translate(' + ((m % 5) * 6 - 12) + 'px,' + ((Math.floor(m / 5) % 4) * 6 - 9) + 'px)';
  }
  async function buscar() {
    if (!op.api) return;
    try { dados = await op.api('/quadro'); erro = null; buscadoEm = Date.now(); }
    catch (e) { erro = (e && e.message) || 'sem conexão'; }
    desenhar();
  }
  function mostrar() {
    montar();
    if (!el.hidden) return;
    el.hidden = false;
    document.body.classList.add('com-quadro');
    desenhar();
    if (Date.now() - buscadoEm > ATUALIZA_MS / 2) buscar();
    avisar();
  }
  function esconder() {
    ultimoToque = Date.now();
    if (!el || el.hidden) return;
    el.hidden = true;
    document.body.classList.remove('com-quadro');
    document.body.classList.remove('quadro-noturno');
    avisar();
  }

  function laco() {
    if (!ehPainel()) { if (el && !el.hidden) esconder(); return; }
    if (el && !el.hidden) {
      if (op.ocupado()) { esconder(); return; }
      desenhar();
      if (Date.now() - buscadoEm > ATUALIZA_MS) buscar();
      return;
    }
    if (document.hidden || op.ocupado() || document.querySelector('dialog[open]')) { ultimoToque = Date.now(); return; }
    if (Date.now() - ultimoToque > PARADA_MS) mostrar();
  }

  function ligarPainel(sim) {
    try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch (e) { /* nada */ }
    ultimoToque = Date.now();
    if (sim) manterLigada(); else { soltarTela(); esconder(); }
    avisar();
  }

  async function instalar() {
    if (!pedidoInstalar) return false;
    pedidoInstalar.prompt();
    var r = await pedidoInstalar.userChoice.catch(function () { return {}; });
    pedidoInstalar = null; avisar();
    return r && r.outcome === 'accepted';
  }

  function iniciar(opcoes) {
    op.api = opcoes.api; op.ocupado = opcoes.ocupado || op.ocupado; op.escuta = opcoes.escuta || op.escuta;
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (t) { document.addEventListener(t, function () { if (!el || el.hidden) ultimoToque = Date.now(); }, true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { ultimoToque = Date.now(); manterLigada(); } });
    setInterval(laco, 5000);
    if (ehPainel()) manterLigada();
  }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); pedidoInstalar = e; avisar(); });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js').catch(function () { /* sem instalar: o resto funciona */ }); });
  }

  return {
    iniciar: iniciar, ehPainel: ehPainel, ligarPainel: ligarPainel, situacao: situacao, instalar: instalar,
    mostrar: mostrar, esconder: esconder, aoMudar: function (f) { ouvintes.push(f); },
  };
})();
