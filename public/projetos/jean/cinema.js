// cinema.js - "bom dia" em tela cheia (dono, 30/12/2026, ideia 2). SÓ quando ele pede: a Jean
// usou resumo_do_dia e está falando (ou ele tocou em "Ouvir" nessa resposta). A tela escurece e
// cada cartão entra na hora em que ela fala do assunto. Termina e some sozinha; Fechar ou Esc
// calam a Jean. Os lembretes continuam aparecendo por cima.
// Autoria: Claude (Opus 5.6), Lab Hub, 30/12/2026.
var CinemaJean = (function () {
  var el = null, frases = [], total = 1, cartoes = [], laco = null, voltaFoco = null, aoFechar = null, saida = null;
  var ASSUNTO = {
    clima: /graus|°|chuv|chover|\bsol\b|nublad|c[ée]u|tempo |temperatura|nuve|calor|\bfrio|garoa|m[áa]xima|clima/i,
    treino: /trein|academia|b[íi]ceps|tr[íi]ceps|peito|costas|perna|ombro/i,
    agenda: /agenda|compromisso|reuni|consulta|marcad/i, lembretes: /lembr/i, cortex: /cortex|corte|v[íi]deo|\bfila\b|\blive/i,
  };
  var esc = function (s) { return VisoesJean.esc(s); };
  function linhas(l, a, b) { return '<ul>' + l.map(function (x) { return '<li><time>' + esc(x[a]) + '</time><span>' + esc(x[b]) + '</span></li>'; }).join('') + '</ul>'; }
  function montarCartoes(d) {
    var l = [], c = d.clima, ev = d.agenda && d.agenda.eventos, cx = d.cortex;
    if (c && c.agora) l.push(['clima', 'Tempo', '<p class="cine-grande">' + c.agora.temperatura + '°</p><p>' + esc(c.agora.tempo) + '</p><p class="cine-fraco">máxima ' + c.hoje.max + '°, mínima ' + c.hoje.min + '°' + (c.hoje.chuva != null ? ', chuva ' + c.hoje.chuva + '%' : '') + '</p>']);
    if (ev) l.push(['agenda', 'Agenda', ev.length ? linhas(ev, 'quando', 'titulo') : '<p class="cine-fraco">Nada marcado até amanhã.</p>']);
    if (d.treino) l.push(['treino', 'Treino', d.treino.feito_hoje.length ? '<p class="cine-medio">Feito hoje</p><p>' + esc(d.treino.feito_hoje.join(', ')) + '</p>' : '<p class="cine-medio">' + esc(d.treino.proximo) + '</p>' + (d.treino.ultimo ? '<p class="cine-fraco">último: ' + esc(d.treino.ultimo.titulo) + '</p>' : '')]);
    if (d.lembretes && d.lembretes.length) l.push(['lembretes', 'Lembretes', linhas(d.lembretes, 'quando', 'texto')]);
    if (cx && !cx.erro) l.push(['cortex', 'Cortex', '<p>' + (cx.triagem ? '<b>' + cx.triagem + '</b> para revisar' : 'Nada para revisar') + '</p><p class="cine-fraco">' + (cx.fila ? cx.fila + ' na fila' : 'fila vazia') + ', PC ' + (cx.pc_ligado ? 'ligado' : 'desligado') + '</p>' + (cx.com_erro ? '<p class="cine-alerta">' + cx.com_erro + ' com erro</p>' : '')]);
    return l;
  }
  function criar() {
    el = document.createElement('div');
    el.className = 'cinema'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Resumo do dia');
    el.innerHTML = '<button type="button" class="cine-fechar">Fechar</button><canvas class="cine-esfera" aria-hidden="true"></canvas><div class="cine-cartoes"></div><p class="cine-legenda"></p>';
    document.body.appendChild(el);
    el.querySelector('.cine-fechar').addEventListener('click', function () { fechar(true); });
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); fechar(true); }
      if (ev.key === 'Tab') ev.preventDefault(); // só há um botão aqui
    });
  }
  function aberto() { return !!el && !el.hidden; }
  /** dados = GET /visao/dia; texto = o que ela vai falar. */
  function abrir(dados, texto, opcoes) {
    if (aberto()) fechar(false);
    if (!el) criar();
    clearTimeout(saida);
    aoFechar = (opcoes && opcoes.aoFechar) || null; voltaFoco = document.activeElement;
    frases = (String(texto).replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || [String(texto)]).map(function (f) { return f.trim(); }).filter(Boolean);
    total = frases.reduce(function (s, f) { return s + f.length; }, 0) || 1;
    var lista = montarCartoes(dados), soma = 0, comecos = frases.map(function (f) { var a = soma / total; soma += f.length; return a; });
    el.querySelector('.cine-cartoes').innerHTML = lista.map(function (c) { return '<section data-cartao="' + c[0] + '"><h2>' + c[1] + '</h2>' + c[2] + '</section>'; }).join('');
    cartoes = lista.map(function (c, i) {
      var k = frases.findIndex(function (f) { return ASSUNTO[c[0]].test(f); });
      // ela não citou: entra espaçado, na ordem, para a tela não terminar vazia
      return { el: el.querySelector('[data-cartao=' + c[0] + ']'), id: c[0], em: k >= 0 ? comecos[k] : (i + 1) / (lista.length + 1) };
    });
    el.querySelector('.cine-legenda').textContent = '';
    el.hidden = false; el.classList.remove('fim');
    document.body.classList.add('com-cinema');
    document.getElementById('app').setAttribute('aria-hidden', 'true');
    el.querySelector('.cine-fechar').focus({ preventScroll: true });
    Esfera.em(el.querySelector('canvas')); Esfera.forma(null);
    SonsJean.tocar('abrir', false);
    clearInterval(laco); laco = setInterval(passo, 120); passo();
  }
  function passo() {
    var p = VozJean.progresso();
    if (p < 0) return; // a voz ainda não começou
    var andou = 0, k = 0;
    while (k < frases.length - 1 && (andou + frases[k].length) / total <= p) { andou += frases[k].length; k++; }
    var leg = el.querySelector('.cine-legenda');
    if (leg.textContent !== frases[k]) leg.textContent = frases[k];
    cartoes.forEach(function (c) {
      if (p >= c.em - .005 && !c.el.classList.contains('entrou')) {
        c.el.classList.add('entrou');
        if (c.id === 'clima') Esfera.forma(VisoesJean.formaDoTempo(c.el.textContent), 1); // enquanto ela fala
        if (c.id === 'treino') Esfera.forma('halter', 1);
        if (c.id === 'agenda') Esfera.forma('agenda', 1);
        if (c.id === 'cortex') Esfera.forma('video', 1);
        if (c.id === 'lembretes') Esfera.forma('sino', 1);
      }
      c.el.classList.toggle('agora', ASSUNTO[c.id].test(frases[k]));
    });
  }
  /** A fala acabou: mostra o que faltou, segura um pouco e sai. */
  function terminar(ms) {
    if (!aberto()) return;
    clearInterval(laco);
    cartoes.forEach(function (c) { c.el.classList.add('entrou'); c.el.classList.remove('agora'); });
    el.classList.add('fim'); Esfera.forma(null);
    clearTimeout(saida); saida = setTimeout(function () { fechar(false); }, ms);
  }
  function fechar(pelaPessoa) {
    if (!aberto()) return;
    clearInterval(laco); clearTimeout(saida);
    el.hidden = true;
    document.body.classList.remove('com-cinema');
    document.getElementById('app').removeAttribute('aria-hidden');
    Esfera.em(null); Esfera.forma(null);
    if (voltaFoco && voltaFoco.isConnected) voltaFoco.focus({ preventScroll: true });
    if (pelaPessoa && aoFechar) aoFechar();
  }
  return { abrir: abrir, terminar: terminar, fechar: fechar, aberto: aberto };
})();
