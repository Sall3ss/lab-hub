// Tela do projeto "nova-era-barbershop". A API dele responde em /api/p/nova-era-barbershop/...
// (servidor em projetos/nova-era-barbershop/api.js). Por enquanto o site nao usa a API:
// agendar = abrir o WhatsApp da barbearia com a mensagem pronta.
// Claude (Opus 5.5), 14/12/2026.
(function () {
  'use strict';

  var WHATS = '5512982878997';

  function linkWhats(texto) {
    return 'https://wa.me/' + WHATS + '?text=' + encodeURIComponent(texto);
  }

  // Todo elemento com data-whats vira link do WhatsApp com a mensagem dele.
  document.querySelectorAll('[data-whats]').forEach(function (a) {
    a.href = linkWhats(a.getAttribute('data-whats'));
    a.target = '_blank';
    a.rel = 'noopener';
  });

  // Link que abre em outra aba avisa isso a quem usa leitor de tela (texto so para ele).
  document.querySelectorAll('a[target="_blank"]').forEach(function (a) {
    var aviso = document.createElement('span');
    aviso.className = 'so-leitor';
    aviso.textContent = ' (abre em outra aba)';
    a.appendChild(aviso);
  });

  // Tabela de precos: cada servico e um link de verdade (<a data-whats>), tratado acima.

  // Avisos com data (ex.: fim de ano por ordem de chegada): so aparecem entre data-de e data-ate.
  var d = new Date();
  var hojeTexto = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  document.querySelectorAll('[data-de][data-ate]').forEach(function (el) {
    el.hidden = !(hojeTexto >= el.getAttribute('data-de') && hojeTexto <= el.getAttribute('data-ate'));
  });

  // Horario: marca o dia de hoje.
  var hoje = document.querySelector('.horarios tr[data-dia="' + new Date().getDay() + '"]');
  if (hoje) hoje.classList.add('hoje');

  // Faixa corrida: duplica o conteudo para o giro nao ter emenda.
  var trilho = document.querySelector('.faixa-trilho');
  if (trilho) trilho.innerHTML += trilho.innerHTML;

  // Menu do celular (abre, fecha no X, num link ou no Esc). Aberto, o Tab fica dentro dele;
  // fechado pelo teclado, o foco volta ao botao (Claude, 21/12).
  var botaoMenu = document.getElementById('abre-menu');
  var linksMenu = Array.prototype.slice.call(document.querySelectorAll('#menu a'));
  function menuAberto() { return document.body.classList.contains('menu-aberto'); }
  function menu(aberto, peloTeclado) {
    document.body.classList.toggle('menu-aberto', aberto);
    botaoMenu.setAttribute('aria-expanded', String(aberto));
    botaoMenu.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
    // foco no 1o link so quando aberto pelo teclado (no toque, o contorno ficaria a toa)
    if (aberto && peloTeclado && linksMenu[0]) requestAnimationFrame(function () { linksMenu[0].focus(); });
    else if (!aberto && peloTeclado) botaoMenu.focus();
  }
  botaoMenu.addEventListener('click', function (e) { menu(!menuAberto(), e.detail === 0); });
  linksMenu.forEach(function (a) {
    a.addEventListener('click', function () { menu(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (!menuAberto()) return;
    if (e.key === 'Escape') { menu(false, true); return; }
    if (e.key !== 'Tab') return;
    var giro = [botaoMenu].concat(linksMenu);
    var i = giro.indexOf(document.activeElement);
    var prox = e.shiftKey ? (i <= 0 ? giro.length - 1 : i - 1) : (i === giro.length - 1 ? 0 : i + 1);
    e.preventDefault();
    giro[prox].focus();
  });

  // Topo ganha linha ao rolar; botao fixo de agendar aparece depois da abertura.
  var topo = document.getElementById('topo');
  var fixo = document.querySelector('.agendar-fixo');
  var visite = document.getElementById('visite');
  var abertura = document.getElementById('inicio');
  function aoRolar() {
    var y = window.scrollY;
    topo.classList.toggle('rolou', y > 10);
    // topo escuro enquanto estiver por cima da abertura (que e escura)
    topo.classList.toggle('no-escuro', abertura.getBoundingClientRect().bottom > topo.offsetHeight);
    var noFim = visite.getBoundingClientRect().top < window.innerHeight * 0.8;
    fixo.classList.toggle('mostra', y > window.innerHeight * 0.7 && !noFim);
  }
  window.addEventListener('scroll', aoRolar, { passive: true });
  aoRolar();

  // Movimento: botao que pausa as animacoes decorativas (faixa, anel, selo, poste) e guarda a
  // escolha no aparelho; e o que esta fora da tela fica parado sozinho (Claude, 21/12).
  var semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var botaoPausa = document.getElementById('pausa-movimento');
  var parado = false;
  try { parado = localStorage.getItem('novaera-parado') === '1'; } catch (e) {}
  function aplicaParado() {
    document.body.classList.toggle('parado', parado);
    if (botaoPausa) {
      botaoPausa.setAttribute('aria-pressed', String(parado));
      botaoPausa.setAttribute('aria-label', parado ? 'Retomar animações' : 'Pausar animações');
    }
  }
  aplicaParado();
  if (botaoPausa) botaoPausa.addEventListener('click', function () {
    parado = !parado;
    try { localStorage.setItem('novaera-parado', parado ? '1' : '0'); } catch (e) {}
    aplicaParado();
    if (parado && video) { videoPausadoPelaPessoa = true; video.pause(); }
  });
  if ('IntersectionObserver' in window) {
    var foraDaTela = new IntersectionObserver(function (itens) {
      itens.forEach(function (it) { it.target.classList.toggle('fora', !it.isIntersecting); });
    });
    document.querySelectorAll('.anel, .faixa, .selo').forEach(function (el) { foraDaTela.observe(el); });
  }

  // Video do Dia do Noivo: so baixa e toca quando aparece na tela (e pausa ao sair). O botao
  // em cima dele pausa e retoma; pausado pela pessoa, nao volta a tocar sozinho.
  var video = document.querySelector('.noivo-video');
  var botaoVideo = document.getElementById('video-botao');
  var videoNaTela = false;
  var videoPausadoPelaPessoa = semMovimento || parado;
  function tocaVideo() { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
  function marcaVideo() {
    var tocando = !video.paused;
    botaoVideo.classList.toggle('tocando', tocando);
    botaoVideo.setAttribute('aria-label', tocando ? 'Pausar vídeo' : 'Tocar vídeo');
  }
  if (video && botaoVideo) {
    video.addEventListener('play', marcaVideo);
    video.addEventListener('pause', marcaVideo);
    botaoVideo.addEventListener('click', function () {
      if (video.paused) { videoPausadoPelaPessoa = false; tocaVideo(); }
      else { videoPausadoPelaPessoa = true; video.pause(); }
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (itens) {
        itens.forEach(function (it) {
          videoNaTela = it.isIntersecting;
          if (videoNaTela && !videoPausadoPelaPessoa) tocaVideo();
          else if (!videoNaTela) video.pause();
        });
      }, { threshold: 0.25 }).observe(video);
    }
    marcaVideo();
  }

  // Blocos aparecem suavemente ao entrar na tela.
  if ('IntersectionObserver' in window) {
    var alvos = document.querySelectorAll('.titulo-secao, .sobre-texto, .sobre-foto, .fachada, .cardapio-grupo, .equipe-lista li, .galeria-grade figure, .noivo-texto, .noivo-midia, .avaliacoes blockquote, .visite-cartao');
    var olho = new IntersectionObserver(function (itens) {
      itens.forEach(function (it) {
        if (it.isIntersecting) { it.target.classList.add('visivel'); olho.unobserve(it.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    alvos.forEach(function (el) { el.classList.add('surge'); olho.observe(el); });
  }
})();

// Ano da faixa de direitos sempre o atual (Claude, 14/12)
document.querySelectorAll('[data-ano]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
