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

  // Tabela de precos: tocar num servico abre o WhatsApp pedindo aquele servico.
  document.querySelectorAll('.cardapio li[data-servico]').forEach(function (li) {
    li.tabIndex = 0;
    li.setAttribute('role', 'link');
    var abrir = function () {
      window.open(linkWhats('Olá! Quero agendar: ' + li.getAttribute('data-servico') + '.'), '_blank', 'noopener');
    };
    li.addEventListener('click', abrir);
    li.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
    });
  });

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

  // Menu do celular (abre, fecha no X, num link ou no Esc).
  var botaoMenu = document.getElementById('abre-menu');
  function menu(aberto) {
    document.body.classList.toggle('menu-aberto', aberto);
    botaoMenu.setAttribute('aria-expanded', String(aberto));
    botaoMenu.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
  }
  botaoMenu.addEventListener('click', function () {
    menu(!document.body.classList.contains('menu-aberto'));
  });
  document.querySelectorAll('#menu a').forEach(function (a) {
    a.addEventListener('click', function () { menu(false); });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu(false); });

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

  // Video do Dia do Noivo: so baixa e toca quando aparece na tela (e pausa ao sair).
  var video = document.querySelector('.noivo-video');
  var semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (video && !semMovimento && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (itens) {
      itens.forEach(function (it) {
        if (it.isIntersecting) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
        else video.pause();
      });
    }, { threshold: 0.25 }).observe(video);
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
