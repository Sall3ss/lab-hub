// Tela do Playhub: a biblioteca do Playnite do PC de casa, com "Jogar no PC" e a aba do PC.
// Visual de app de streaming (30/12/2026): Início (destaque + fileiras) e Biblioteca (grade
// completa com busca e filtros), trocadas pelo endereço (#biblioteca), para o "voltar" funcionar.
// API em /api/p/playhub/... (servidor em projetos/playhub/api.js).
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12 e 30/12/2026.
(function () {
  'use strict';
  var API = '/api/p/playhub';
  var PAINEL = location.origin;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var MENOS_MOVIMENTO = window.matchMedia('(prefers-reduced-motion: reduce)');

  var estado = { pcs: [], jogos: [], aba: 'inicio', filtro: 'todos', busca: '', plataforma: '', ordem: 'recentes', carregado: false };
  var jogoAberto = null;

  var ICONE = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></svg>',
    esq: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    dir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
    lupa: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function irParaEntrar() { location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search)); }
  function api(caminho, op) {
    op = op || {};
    var init = { method: op.metodo || 'GET', credentials: 'same-origin', headers: {} };
    if (op.corpo !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(op.corpo); }
    return fetch(API + caminho, init).then(function (r) {
      if (r.status === 401) { irParaEntrar(); throw new Error('sessão expirada'); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.erro || 'O servidor respondeu ' + r.status + '.');
        return j;
      });
    }, function () { throw new Error('Sem conexão. Confira a internet e tente de novo.'); });
  }
  // Aviso que aparece no canto e some sozinho (erro fica mais tempo).
  var tAviso = null;
  function aviso(txt, erro) {
    var a = $('#aviso');
    clearTimeout(tAviso);
    a.textContent = txt || '';
    a.classList.toggle('erro', !!erro);
    a.classList.toggle('ver', !!txt);
    if (txt) tAviso = setTimeout(function () { a.classList.remove('ver'); }, erro ? 9000 : 6000);
  }

  function horas(s) {
    s = Number(s) || 0;
    if (s < 60) return 'nunca jogado';
    if (s < 3600) return Math.round(s / 60) + ' min jogados';
    var h = Math.round(s / 360) / 10;
    return String(h).replace('.', ',') + ' h jogadas';
  }
  function horasCurto(s) {
    s = Number(s) || 0;
    if (s < 3600) return s < 60 ? '' : Math.round(s / 60) + ' min';
    return String(Math.round(s / 360) / 10).replace('.', ',') + ' h';
  }
  function dia(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  function quando(iso) {
    if (!iso) return 'nunca';
    var min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return 'há ' + min + ' min';
    if (min < 1440) return 'há ' + Math.round(min / 60) + ' h';
    var d = Math.round(min / 1440);
    if (d === 1) return 'ontem';
    if (d < 7) return 'há ' + d + ' dias';
    return 'em ' + dia(iso);
  }
  // Cor da capa sem imagem, tirada do nome (sempre a mesma para o mesmo jogo).
  function corDe(nome) {
    var h = 0; for (var i = 0; i < nome.length; i++) h = (h * 31 + nome.charCodeAt(i)) % 360;
    return 'hsl(' + h + ' 32% 24%)';
  }
  function inicial(j) { return esc((String(j.nome).match(/[A-Za-z0-9À-ÿ]/) || ['?'])[0].toUpperCase()); }
  function urlCapa(j) { return API + '/capa/' + j.id; }
  function urlFundo(j) { return API + '/fundo/' + j.id; }

  // Capa 2:3 (sem imagem: a cor do nome, a inicial e o nome escrito).
  function capaHtml(j, extra) {
    return '<span class="capa' + (j.tem_capa ? '' : ' sem') + '" style="background:' + corDe(String(j.nome)) + '">' +
      '<span class="inicial" aria-hidden="true">' + inicial(j) + '</span><span class="nome-na-capa" aria-hidden="true">' + esc(j.nome) + '</span>' +
      (j.tem_capa ? '<img src="' + urlCapa(j) + '" alt="" loading="lazy" decoding="async" width="240" height="360">' : '') +
      (extra || '') + '</span>';
  }
  // Arte larga 16:9: o fundo do Playnite; sem ele, a capa sobre a própria capa borrada.
  function largoHtml(j, extra) {
    var miolo;
    if (j.tem_fundo) miolo = '<img src="' + urlFundo(j) + '" alt="" loading="lazy" decoding="async" width="640" height="360">';
    else if (j.tem_capa) miolo = '<img class="borrao" src="' + urlCapa(j) + '" alt="" loading="lazy" decoding="async"><img class="mini" src="' + urlCapa(j) + '" alt="" loading="lazy" decoding="async">';
    else miolo = '<span class="inicial" aria-hidden="true">' + inicial(j) + '</span>';
    return '<span class="capa' + (j.tem_fundo || j.tem_capa ? '' : ' sem') + '" style="background:' + corDe(String(j.nome)) + '">' + miolo + (extra || '') + '</span>';
  }

  function pcLigado() { return estado.pcs.filter(function (p) { return p.online; })[0] || null; }
  function jogandoAgora() { var on = pcLigado(); return on && on.jogando ? on.jogando : null; }
  function selos(j) {
    var s = '';
    if (jogandoAgora() === j.nome) s += '<span class="selo rodando">Jogando</span>';
    if (j.favorito) s += '<span class="selo fav"><span aria-hidden="true">★</span><span class="sr">Favorito</span></span>';
    return s;
  }
  function subDe(j) { return [j.plataforma, j.instalado ? '' : 'não instalado'].filter(Boolean).join(' · '); }

  // ------------------------------------------------------------------ carregar
  function carregar() {
    return Promise.all([api('/resumo'), api('/jogos')]).then(function (r) {
      estado.pcs = r[0].pcs; estado.versao = r[0].versao_atual; estado.jogos = r[1].jogos; estado.carregado = true;
      desenharPc();
      desenhar();
    }).catch(function (e) {
      if (estado.carregado) { aviso(e.message, true); return; }
      var c = $('#conteudo');
      c.innerHTML = '<div class="vazio"><h2>Não deu para carregar a biblioteca</h2><p>' + esc(e.message) + '</p>' +
        '<button type="button" class="btn" id="tentar">Tentar de novo</button></div>';
      c.setAttribute('aria-busy', 'false');
      $('#tentar').onclick = function () { c.innerHTML = '<p class="carregando">Carregando a biblioteca…</p>'; carregar(); };
    });
  }
  // Só o estado do PC (ligado, jogo aberto), a cada 30 s com a aba visível. Não redesenha as
  // fileiras (perderia onde cada uma estava rolada): só troca o selo "Jogando".
  function atualizarPc() {
    if (document.hidden || !estado.carregado) return;
    api('/resumo').then(function (r) {
      var antes = jogandoAgora();
      var mudouTotal = r.jogos.total !== estado.jogos.length;
      estado.pcs = r.pcs; desenharPc();
      if (mudouTotal) carregar();
      else if (antes !== jogandoAgora()) marcarJogando();
    }).catch(function () { /* tenta de novo na próxima */ });
  }

  function desenharPc() {
    var b = $('#pc'), on = pcLigado(), txt = $('.pc-txt', b);
    if (!estado.pcs.length) txt.textContent = 'Conectar o PC';
    else {
      // No celular só o nome aparece (a luz diz o resto); o leitor de tela ouve a frase inteira.
      var nomePc = on ? on.nome : estado.pcs.length === 1 ? estado.pcs[0].nome : 'PC', st = on ? ' ligado' : ' desligado';
      txt.innerHTML = esc(nomePc) + '<span class="pc-estado">' + st + '</span>';
      b.setAttribute('aria-label', nomePc + st + ', ver o PC');
    }
    if (!estado.pcs.length) b.setAttribute('aria-label', 'Conectar o PC');
    b.classList.toggle('on', !!on);
  }
  function marcarJogando() {
    var nome = jogandoAgora();
    document.querySelectorAll('[data-jogo]').forEach(function (b) {
      var j = porId(Number(b.dataset.jogo)), capa = b.querySelector('.capa'), selo = capa && capa.querySelector('.selo.rodando');
      if (!j || !capa) return;
      if (nome === j.nome && !selo) capa.insertAdjacentHTML('beforeend', '<span class="selo rodando">Jogando</span>');
      else if (nome !== j.nome && selo) selo.remove();
    });
    var r = $('#destaque-rotulo');
    if (r && destaqueAtual) rotuloDestaque(r, destaqueAtual);
  }
  function porId(id) { return estado.jogos.filter(function (x) { return x.id === id; })[0] || null; }

  // ------------------------------------------------------------------ abas
  function abaDoEndereco() { return location.hash === '#biblioteca' ? 'biblioteca' : 'inicio'; }
  function irPara(aba, depois) {
    var hash = aba === 'biblioteca' ? '#biblioteca' : '';
    if ((location.hash || '') !== hash) {
      history.pushState(null, '', location.pathname + location.search + hash);
    }
    trocarAba(aba);
    if (depois) depois();
    else $('#conteudo').focus({ preventScroll: true });   // leitor de tela e teclado seguem para a aba nova
  }
  function trocarAba(aba) {
    estado.aba = aba;
    document.querySelectorAll('[data-aba]').forEach(function (a) {
      if (a.dataset.aba === aba) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = aba === 'biblioteca' ? 'Biblioteca - Playhub' : 'Playhub';
    document.body.classList.toggle('inicio', aba === 'inicio');
    document.body.classList.toggle('no-inicio', aba !== 'inicio');
    if (estado.carregado) desenhar();
    window.scrollTo(0, 0);
    barraSolida();
  }

  // ------------------------------------------------------------------ desenhar
  function desenhar() {
    var c = $('#conteudo');
    c.setAttribute('aria-busy', 'false');
    pararSetas();
    if (!estado.pcs.length) {
      c.innerHTML = '<div class="vazio"><h2>Conecte o PC de casa</h2><p>Os jogos aparecem aqui depois que o agente do Playhub estiver rodando no PC que tem o Playnite.</p>' +
        '<button type="button" class="btn btn-cor" id="vazio-pc">Conectar o PC</button></div>';
      $('#vazio-pc').onclick = abrirPc;
      return;
    }
    if (!estado.jogos.length) {
      var pc = estado.pcs[0], av = pc.playnite && pc.playnite.aviso;
      c.innerHTML = '<div class="vazio"><h2>A lista de jogos ainda não chegou</h2><p>' +
        esc(!pc.online ? 'O PC ' + pc.nome + ' está desligado, ou o Playhub está desligado nele (atalho "Playhub - ligar e desligar").' : av || 'Abra o Playnite no PC. Em até 1 minuto os jogos aparecem aqui.') +
        '</p><button type="button" class="btn" id="vazio-pc">Ver o PC</button></div>';
      $('#vazio-pc').onclick = abrirPc;
      return;
    }
    if (estado.aba === 'biblioteca') desenharBiblioteca(c);
    else desenharInicio(c);
  }

  // ---------- Início: destaque + fileiras
  var destaqueAtual = null;
  function escolherDestaque() {
    var nome = jogandoAgora();
    var l = estado.jogos;
    var achar = function (f) { return l.filter(f)[0] || null; };
    var recentes = l.filter(function (j) { return j.ultima_vez && j.instalado; })
      .sort(function (a, b) { return String(b.ultima_vez).localeCompare(String(a.ultima_vez)); });
    // Com arte larga fica mais bonito: entre os 3 últimos, o primeiro que tem fundo.
    var comFundo = recentes.slice(0, 3).filter(function (j) { return j.tem_fundo; })[0];
    return (nome && achar(function (j) { return j.nome === nome; })) || comFundo || recentes[0] ||
      achar(function (j) { return j.favorito && j.instalado; }) || achar(function (j) { return j.instalado; }) || l[0];
  }
  function rotuloDestaque(el, j) {
    var nome = jogandoAgora(), on = pcLigado();
    el.className = 'rotulo';
    if (nome === j.nome) { el.classList.add('rodando'); el.textContent = 'Jogando agora no ' + on.nome; }
    else if (j.ultima_vez) el.textContent = 'Continue de onde parou';
    else if (j.favorito) el.textContent = 'Favorito';
    else el.textContent = 'Na sua biblioteca';
  }
  function desenharInicio(c) {
    var j = destaqueAtual = escolherDestaque();
    var meta = [j.plataforma, j.tempo_s >= 60 ? horas(j.tempo_s) : '', j.ultima_vez ? 'última vez ' + quando(j.ultima_vez) : '', j.instalado ? '' : 'não instalado']
      .filter(Boolean).map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('');
    var img = j.tem_fundo ? '<img class="destaque-img" src="' + urlFundo(j) + '" alt="" fetchpriority="high" decoding="async">'
      : j.tem_capa ? '<img class="destaque-img borrada" src="' + urlCapa(j) + '" alt="" decoding="async">' : '';
    var poster = !j.tem_fundo && j.tem_capa ? '<img class="destaque-poster" src="' + urlCapa(j) + '" alt="" width="240" height="360" decoding="async">' : '';
    var html = '<section class="destaque" aria-labelledby="destaque-nome"' + (img ? '' : ' style="background:' + corDe(String(j.nome)) + '"') + '>' + img +
      '<div class="destaque-corpo"><div class="destaque-texto"><p class="rotulo" id="destaque-rotulo"></p>' +
      '<h2 id="destaque-nome">' + esc(j.nome) + '</h2>' + (meta ? '<p class="destaque-meta">' + meta + '</p>' : '') +
      '<div class="acoes">' +
        (j.instalado ? '<button type="button" class="btn btn-cor btn-grande" id="destaque-jogar">' + ICONE.play + 'Jogar no PC</button>' : '') +
        '<button type="button" class="btn btn-vidro btn-grande" data-jogo="' + j.id + '">' + ICONE.info + 'Detalhes</button>' +
      '</div></div>' + poster + '</div></section>';

    var l = estado.jogos;
    var nome = function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }); };
    var recentes = l.filter(function (x) { return x.ultima_vez; }).sort(function (a, b) { return String(b.ultima_vez).localeCompare(String(a.ultima_vez)); });
    var fileiras = [];
    fileiras.push({ titulo: 'Continuar jogando', jogos: recentes.slice(0, 12), tipo: 'largo', ver: { ordem: 'recentes' } });
    fileiras.push({ titulo: 'Favoritos', jogos: l.filter(function (x) { return x.favorito; }).sort(nome), ver: { filtro: 'favoritos' } });
    fileiras.push({ titulo: 'Mais jogados', jogos: l.filter(function (x) { return x.tempo_s >= 600; }).sort(function (a, b) { return b.tempo_s - a.tempo_s; }).slice(0, 10), tipo: 'top', ver: { ordem: 'tempo' } });
    var lojas = {};
    l.forEach(function (x) { if (x.plataforma) (lojas[x.plataforma] = lojas[x.plataforma] || []).push(x); });
    var nomesLojas = Object.keys(lojas).filter(function (p) { return lojas[p].length >= 3; })
      .sort(function (a, b) { return lojas[b].length - lojas[a].length; });
    fileiras.push({ titulo: 'Prontos para jogar', jogos: l.filter(function (x) { return x.instalado; }).sort(nome), ver: { filtro: 'instalados', ordem: 'nome' } });
    if (nomesLojas.length > 1) nomesLojas.forEach(function (p) {
      fileiras.push({ titulo: 'Na ' + p, jogos: lojas[p].slice().sort(function (a, b) { return (b.instalado - a.instalado) || nome(a, b); }), ver: { plataforma: p, ordem: 'nome' } });
    });
    fileiras.push({ titulo: 'Para instalar', jogos: l.filter(function (x) { return !x.instalado; }).sort(nome), ver: { filtro: 'fora', ordem: 'nome' } });

    html += '<div class="fileiras">' + fileiras.filter(function (f) { return f.jogos.length; }).map(function (f, i) {
      var limite = f.tipo === 'top' ? 10 : 24;
      var mais = f.jogos.length > limite;
      return '<section class="fileira" aria-labelledby="fil-' + i + '"><div class="fileira-cab"><h2 id="fil-' + i + '">' + esc(f.titulo) + '</h2>' +
        (f.tipo === 'top' && !mais && f.jogos.length < 4 ? '' : '<button type="button" class="ver-tudo" data-ver=\'' + esc(JSON.stringify(f.ver)) + '\'>Ver tudo<span class="sr"> em ' + esc(f.titulo) + '</span>' + (mais ? ' (' + f.jogos.length + ')' : '') + ' ›</button>') +
        '</div><div class="trilho-box"><button type="button" class="seta seta-esq" tabindex="-1" aria-hidden="true" hidden>' + ICONE.esq + '</button>' +
        '<ul class="trilho">' + f.jogos.slice(0, limite).map(function (x, n) { return '<li>' + cartaoHtml(x, f.tipo, n) + '</li>'; }).join('') + '</ul>' +
        '<button type="button" class="seta seta-dir" tabindex="-1" aria-hidden="true">' + ICONE.dir + '</button></div></section>';
    }).join('') + '</div>';
    c.innerHTML = html;
    rotuloDestaque($('#destaque-rotulo'), j);
    var bj = $('#destaque-jogar');
    if (bj) bj.onclick = function () { abrirJogo(j.id, true); };
    ligarSetas(c);
  }

  function cartaoHtml(j, tipo, n) {
    var cls = 'cartao' + (j.instalado ? '' : ' fora');
    if (tipo === 'largo') {
      var t = horasCurto(j.tempo_s);
      return '<button type="button" class="' + cls + ' largo" data-jogo="' + j.id + '">' + largoHtml(j, selos(j) + (t ? '<span class="tempo">' + esc(t) + '</span>' : '')) +
        '<p class="nome">' + esc(j.nome) + '</p><p class="sub">' + esc(j.ultima_vez ? 'Jogado ' + quando(j.ultima_vez) : subDe(j)) + '</p></button>';
    }
    if (tipo === 'top') {
      return '<button type="button" class="' + cls + ' top" data-jogo="' + j.id + '" aria-label="' + esc((n + 1) + 'º mais jogado: ' + j.nome + ', ' + horas(j.tempo_s)) + '">' +
        '<span class="num" aria-hidden="true">' + (n + 1) + '</span>' + capaHtml(j, selos(j)) + '</button>';
    }
    var sub = subDe(j);
    return '<button type="button" class="' + cls + '" data-jogo="' + j.id + '">' + capaHtml(j, selos(j)) +
      '<p class="nome">' + esc(j.nome) + '</p>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</button>';
  }

  // Setas das fileiras (só com mouse; no toque a fileira corre com o dedo).
  var setasVivas = [];
  function pararSetas() { setasVivas.forEach(function (f) { f(); }); setasVivas = []; }
  function ligarSetas(c) {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    c.querySelectorAll('.trilho-box').forEach(function (box) {
      var t = $('.trilho', box), e = $('.seta-esq', box), d = $('.seta-dir', box), quadro = 0;
      function conferir() {
        quadro = 0;
        e.hidden = t.scrollLeft < 8;
        d.hidden = t.scrollLeft + t.clientWidth >= t.scrollWidth - 8;
      }
      function aoRolar() { if (!quadro) quadro = requestAnimationFrame(conferir); }
      function passo(lado) { t.scrollBy({ left: lado * Math.max(200, t.clientWidth * 0.85), behavior: MENOS_MOVIMENTO.matches ? 'auto' : 'smooth' }); }
      e.onclick = function () { passo(-1); };
      d.onclick = function () { passo(1); };
      t.addEventListener('scroll', aoRolar, { passive: true });
      setasVivas.push(function () { t.removeEventListener('scroll', aoRolar); if (quadro) cancelAnimationFrame(quadro); });
      conferir();
    });
  }

  // ---------- Biblioteca: grade completa com busca e filtros
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function filtrados() {
    var b = semAcento(estado.busca.trim());
    var l = estado.jogos.filter(function (j) {
      if (estado.filtro === 'instalados' && !j.instalado) return false;
      if (estado.filtro === 'favoritos' && !j.favorito) return false;
      if (estado.filtro === 'fora' && j.instalado) return false;
      if (estado.plataforma && j.plataforma !== estado.plataforma) return false;
      return !b || semAcento(j.nome).indexOf(b) >= 0;
    });
    var nome = function (a, c) { return a.nome.localeCompare(c.nome, 'pt-BR', { sensitivity: 'base' }); };
    if (estado.ordem === 'nome') l.sort(nome);
    else if (estado.ordem === 'tempo') l.sort(function (a, c) { return (c.tempo_s - a.tempo_s) || nome(a, c); });
    else l.sort(function (a, c) { return String(c.ultima_vez || '').localeCompare(String(a.ultima_vez || '')) || nome(a, c); });
    return l;
  }
  function desenharBiblioteca(c) {
    // A moldura (busca e filtros) é montada uma vez; digitar só troca a grade, sem perder o foco.
    if (!$('#grade-box', c)) {
      var lojas = [];
      estado.jogos.forEach(function (j) { if (j.plataforma && lojas.indexOf(j.plataforma) < 0) lojas.push(j.plataforma); });
      lojas.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
      if (lojas.indexOf(estado.plataforma) < 0) estado.plataforma = '';
      c.innerHTML = '<section class="biblioteca" aria-labelledby="bib-titulo"><h2 id="bib-titulo">Biblioteca</h2>' +
        '<div class="ferramentas" role="search">' +
          '<label class="busca"><span class="sr">Buscar jogo</span>' + ICONE.lupa +
          '<input id="busca" type="search" placeholder="Buscar jogo" autocomplete="off" spellcheck="false" enterkeyhint="search" value="' + esc(estado.busca) + '"></label>' +
          '<div class="filtros" role="group" aria-label="Mostrar">' +
            [['todos', 'Todos'], ['instalados', 'Instalados'], ['favoritos', 'Favoritos'], ['fora', 'Para instalar']].map(function (f) {
              return '<button type="button" data-filtro="' + f[0] + '" aria-pressed="false">' + f[1] + ' <span></span></button>';
            }).join('') + '</div>' +
          '<div class="selecoes">' +
            (lojas.length > 1 ? '<label class="sel"><span class="sr">Loja</span><select id="plataforma"><option value="">Todas as lojas</option>' +
              lojas.map(function (p) { return '<option' + (p === estado.plataforma ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>' : '') +
            '<label class="sel"><span class="sr">Ordem</span><select id="ordem">' +
              [['recentes', 'Recentes'], ['nome', 'A a Z'], ['tempo', 'Mais jogados']].map(function (o) {
                return '<option value="' + o[0] + '"' + (o[0] === estado.ordem ? ' selected' : '') + '>' + o[1] + '</option>';
              }).join('') + '</select></label>' +
          '</div></div><p class="contagem" id="contagem" aria-live="polite"></p><div id="grade-box"></div></section>';
      var tBusca = null;
      $('#busca').addEventListener('input', function () {
        var v = this.value; clearTimeout(tBusca);
        tBusca = setTimeout(function () { estado.busca = v; desenharGrade(); }, 120);
      });
      c.querySelectorAll('[data-filtro]').forEach(function (b) { b.onclick = function () { estado.filtro = b.dataset.filtro; desenharGrade(); }; });
      if ($('#plataforma')) $('#plataforma').onchange = function () { estado.plataforma = this.value; desenharGrade(); };
      $('#ordem').onchange = function () { estado.ordem = this.value; desenharGrade(); };
    }
    desenharGrade();
  }
  function desenharGrade() {
    var cont = { todos: estado.jogos.length, instalados: 0, favoritos: 0, fora: 0 };
    estado.jogos.forEach(function (j) { if (j.instalado) cont.instalados++; else cont.fora++; if (j.favorito) cont.favoritos++; });
    document.querySelectorAll('[data-filtro]').forEach(function (b) {
      $('span', b).textContent = cont[b.dataset.filtro];
      b.setAttribute('aria-pressed', String(b.dataset.filtro === estado.filtro));
    });
    var l = filtrados(), box = $('#grade-box');
    $('#contagem').textContent = l.length === estado.jogos.length ? '' : l.length + (l.length === 1 ? ' jogo' : ' jogos');
    if (!l.length) {
      box.innerHTML = '<div class="vazio"><h2>Nenhum jogo com esse filtro</h2><p>' +
        (estado.busca.trim() ? 'Nada com "' + esc(estado.busca.trim()) + '".' : 'Troque o filtro para ver os outros.') +
        '</p><button type="button" class="btn" id="limpar">Mostrar todos</button></div>';
      $('#limpar').onclick = function () {
        estado.busca = ''; estado.filtro = 'todos'; estado.plataforma = '';
        $('#busca').value = ''; if ($('#plataforma')) $('#plataforma').value = ''; desenharGrade();
      };
      return;
    }
    box.innerHTML = '<ul class="grade">' + l.map(function (j) { return '<li>' + cartaoHtml(j) + '</li>'; }).join('') + '</ul>';
  }
  function verTudo(v) {
    estado.filtro = v.filtro || 'todos'; estado.ordem = v.ordem || 'recentes'; estado.plataforma = v.plataforma || ''; estado.busca = '';
    var c = $('#conteudo'); c.innerHTML = '';
    irPara('biblioteca');
  }

  // ------------------------------------------------------------------ janela do jogo
  var acompanhar = null;
  function abrirJogo(id, jaJogar) {
    var j = porId(id);
    if (!j) return;
    jogoAberto = j;
    clearTimeout(acompanhar);
    var arte = $('#jogo-arte');
    arte.style.background = corDe(String(j.nome));
    arte.innerHTML = j.tem_fundo ? '<img src="' + urlFundo(j) + '" alt="" decoding="async">'
      : j.tem_capa ? '<img class="borrao" src="' + urlCapa(j) + '" alt="" decoding="async"><img class="mini" src="' + urlCapa(j) + '" alt="" decoding="async">'
      : '<span class="inicial" aria-hidden="true">' + inicial(j) + '</span>';
    $('#jogo-nome').textContent = j.nome;
    $('#jogo-meta').innerHTML = [j.plataforma, j.tempo_s < 60 && j.ultima_vez ? '' : horas(j.tempo_s), j.ultima_vez ? 'última vez ' + dia(j.ultima_vez) : '', j.favorito ? '★ favorito' : '']
      .filter(Boolean).map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('');
    var on = estadoDoPcDoJogo(j);
    var e = $('#jogo-estado'); e.className = 'jogo-estado';
    var bt = $('#jogar');
    if (!j.instalado) { bt.disabled = true; e.textContent = 'Não está instalado. Instale pelo Playnite no PC; pelo Playhub chega na etapa 2.'; }
    else if (!on) { bt.disabled = true; e.textContent = 'O PC está desligado, ou o Playhub está desligado nele: dois cliques no atalho "Playhub - ligar e desligar".'; }
    else { bt.disabled = false; e.textContent = ''; }
    $('#janela-jogo').showModal();
    $('#janela-jogo').scrollTop = 0;
    if (!bt.disabled) { bt.focus(); if (jaJogar) jogar(); }
  }
  function estadoDoPcDoJogo(j) { return estado.pcs.filter(function (p) { return p.id === j.pc_id && p.online; })[0] || null; }

  function jogar() {
    var j = jogoAberto, e = $('#jogo-estado'), bt = $('#jogar');
    if (!j) return;
    bt.disabled = true; e.className = 'jogo-estado'; e.textContent = 'Mandando para o PC…';
    api('/pedidos', { metodo: 'POST', corpo: { tipo: 'abrir_jogo', jogo_id: j.id } }).then(function (r) {
      e.textContent = 'Esperando o PC ' + r.pc + ' abrir…';
      seguirPedido(r.id, Date.now(), function (p) {
        if (p.estado === 'feito') { e.className = 'jogo-estado ok'; e.textContent = 'Abrindo no PC ' + r.pc + '.'; }
        else { e.className = 'jogo-estado erro'; e.textContent = p.estado === 'vencido' ? 'O PC não respondeu a tempo. Confira se ele está ligado.' : 'O PC não abriu: ' + (p.erro || 'erro desconhecido') + '.'; bt.disabled = false; }
      });
    }).catch(function (err) { e.className = 'jogo-estado erro'; e.textContent = err.message; bt.disabled = false; });
  }
  // Acompanha o pedido até o PC responder (o agente pergunta a cada 8 s).
  function seguirPedido(id, inicio, fim) {
    acompanhar = setTimeout(function () {
      api('/pedidos/' + id).then(function (r) {
        var p = r.pedido;
        if (p.estado === 'feito' || p.estado === 'falhou' || p.estado === 'vencido') return fim(p);
        if (Date.now() - inicio > 150000) return fim({ estado: 'vencido' });
        seguirPedido(id, inicio, fim);
      }).catch(function () { if (Date.now() - inicio < 150000) seguirPedido(id, inicio, fim); });
    }, 1500);
  }

  var tvAcompanhar = null;
  function modoTv() {
    var b = $('#modo-tv');
    if (!pcLigado()) { aviso(estado.pcs.length ? 'O PC está desligado, ou o Playhub está desligado nele.' : 'Conecte o PC de casa primeiro.', true); return; }
    b.disabled = true; aviso('Mandando o PC abrir o Playnite em tela cheia…');
    api('/pedidos', { metodo: 'POST', corpo: { tipo: 'tela_cheia' } }).then(function (r) {
      (function seguir(inicio) {
        tvAcompanhar = setTimeout(function () {
          api('/pedidos/' + r.id).then(function (x) {
            var p = x.pedido;
            if (p.estado === 'pendente' || p.estado === 'pego') { if (Date.now() - inicio < 150000) return seguir(inicio); p = { estado: 'vencido' }; }
            b.disabled = false;
            if (p.estado === 'feito') aviso('Playnite em tela cheia no PC ' + r.pc + '. No Fire Stick, abra o Moonlight e escolha a área de trabalho.');
            else aviso(p.estado === 'vencido' ? 'O PC não respondeu a tempo.' : 'O PC não abriu: ' + (p.erro || 'erro') + '.', true);
          }).catch(function () { if (Date.now() - inicio < 150000) seguir(inicio); else b.disabled = false; });
        }, 1500);
      })(Date.now());
    }).catch(function (e) { b.disabled = false; aviso(e.message, true); });
  }

  // ------------------------------------------------------------------ janela do PC
  function blocoCmd(txt) {
    return '<div class="cmd"><pre>' + esc(txt) + '</pre><button type="button" class="btn btn-fino" data-copiar>Copiar</button></div>';
  }
  function ligarCopiar(box) {
    box.querySelectorAll('[data-copiar]').forEach(function (b) {
      b.onclick = function () {
        var t = b.previousElementSibling.textContent;
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () {
          b.textContent = 'Copiado'; setTimeout(function () { b.textContent = 'Copiar'; }, 1800);
        }, function () { b.textContent = 'Selecione e copie'; });
      };
    });
  }

  function abrirPc() {
    var d = $('#janela-pc');
    if (!d.open) d.showModal();
    $('#pc-titulo').textContent = 'PC de casa';
    var corpo = $('#pc-corpo');
    corpo.innerHTML = '<p class="carregando">Carregando…</p>';
    api('/pcs').then(function (r) {
      estado.pcs = r.pcs; desenharPc();
      var itens = r.pcs.map(function (p) {
        var pl = p.playnite || {};
        var linhas = [
          p.online ? (p.jogando ? 'Jogando agora: ' + esc(p.jogando) : 'Agente ligado') : 'Visto por último ' + esc(quando(p.visto_em)),
          p.versao ? 'Agente ' + esc(p.versao) + (p.desatualizado ? ' (atualiza sozinho)' : '') : 'O agente ainda não falou com a nuvem',
          p.jogos ? p.jogos + ' jogos na lista' + (pl.lista_em ? ' · lista de ' + esc(quando(pl.lista_em)) : '') : 'Nenhum jogo recebido ainda',
        ];
        return '<div class="pc-item"><h3>' + esc(p.nome) + '<span class="estado' + (p.online ? ' on' : '') + '">' + (p.online ? 'LIGADO' : 'DESLIGADO') + '</span></h3>' +
          '<ul>' + linhas.map(function (l) { return '<li>' + l + '</li>'; }).join('') + (pl.aviso ? '<li class="falta">' + esc(pl.aviso) + '</li>' : '') + '</ul>' +
          '<div class="acoes">' + (p.online ? '<button type="button" class="btn btn-fino" data-lista="' + p.id + '">Mandar a lista de novo</button>' : '') +
          '<button type="button" class="btn btn-fino btn-perigo" data-desconectar="' + p.id + '" data-nome="' + esc(p.nome) + '">Desconectar</button></div></div>';
      }).join('');
      corpo.innerHTML = (itens || '<p class="alerta">Nenhum PC conectado ainda.</p>') +
        (r.pcs.length ? '<div class="passo"><h3>Ligar e desligar</h3><p>No PC, <b>dois cliques no atalho "Playhub - ligar e desligar"</b> da área de trabalho: liga quando está desligado e desliga quando está ligado. Desligado, nada dele roda no PC, e a página e a Jean não abrem jogo.</p>' +
          '<p>Se o atalho sumiu, no PowerShell do PC:</p>' +
          blocoCmd('cd C:\\Playhub\nnode playhub-agente.mjs criar-atalho') +
          '<p>Para ele ligar sozinho quando você entrar no Windows (opcional): <code>node playhub-agente.mjs iniciar-com-windows</code>. Para voltar a ligar só pelo atalho: <code>parar-de-iniciar</code>.</p></div>' : '') +
        '<form class="passo" id="f-pc" novalidate><h3>Conectar um PC</h3>' +
        '<p>Use no PC que tem o Playnite e o Sunshine. A chave aparece uma vez só.</p>' +
        '<label class="campo"><span>Nome do PC</span><input name="nome" data-mask="upper" maxlength="40" autocomplete="off" placeholder="CASA" aria-describedby="msg-pc"></label>' +
        '<p class="msg" id="msg-pc" role="alert"></p><div class="acoes"><button class="btn btn-cor" type="submit">Gerar chave e instruções</button></div></form>';
      if (window.Campos) Campos.aplicar(corpo);
      ligarCopiar(corpo);
      corpo.querySelectorAll('[data-lista]').forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          api('/pedidos', { metodo: 'POST', corpo: { tipo: 'atualizar_lista', pc_id: Number(b.dataset.lista) } })
            .then(function () { b.textContent = 'Pedido enviado'; setTimeout(carregar, 12000); })
            .catch(function (e) { b.disabled = false; aviso(e.message, true); });
        };
      });
      corpo.querySelectorAll('[data-desconectar]').forEach(function (b) {
        b.onclick = function () {
          confirmar('Desconectar o PC ' + b.dataset.nome + '? A chave dele para de valer na hora e a lista de jogos dele sai do Playhub. Para voltar, gere uma chave nova.').then(function (sim) {
            if (!sim) return;
            api('/pcs/' + b.dataset.desconectar, { metodo: 'DELETE' }).then(function () { aviso('PC desconectado.'); abrirPc(); carregar(); })
              .catch(function (e) { aviso(e.message, true); });
          });
        };
      });
      $('#f-pc').onsubmit = function (ev) {
        ev.preventDefault();
        var f = this, nome = f.nome.value.trim(), msg = $('#msg-pc'), bt = $('[type=submit]', f);
        if (window.Campos && !Campos.tudoValido(f)) return;
        if (!nome) { msg.textContent = 'Dê um nome ao PC, por exemplo CASA.'; f.nome.setAttribute('aria-invalid', 'true'); f.nome.focus(); return; }
        f.nome.removeAttribute('aria-invalid');
        bt.disabled = true; msg.textContent = '';
        api('/pcs', { metodo: 'POST', corpo: { nome: nome } }).then(function (r) { mostrarChave(r); carregar(); })
          .catch(function (e) { msg.textContent = e.message; f.nome.setAttribute('aria-invalid', 'true'); f.nome.focus(); bt.disabled = false; });
      };
    }).catch(function (e) {
      corpo.innerHTML = '<p class="msg">' + esc(e.message) + '</p><button type="button" class="btn" id="pc-tentar">Tentar de novo</button>';
      $('#pc-tentar').onclick = abrirPc;
    });
  }

  function mostrarChave(r) {
    $('#pc-titulo').textContent = 'Conectar o PC ' + r.nome;
    var corpo = $('#pc-corpo');
    corpo.innerHTML =
      '<p class="alerta">A chave deste PC aparece <b>só agora</b>. Faça os passos com esta tela aberta, <b>no próprio PC ' + esc(r.nome) + '</b>. Se perder, desconecte e gere outra.</p>' +
      '<div class="passo"><h3>1. Node.js (só se o PC ainda não tiver)</h3><p>No PC que já roda o Cortex, pule este passo. Se precisar, rode no <b>PowerShell</b> e depois feche e abra o PowerShell de novo:</p>' +
        blocoCmd('winget install OpenJS.NodeJS.LTS') + '</div>' +
      '<div class="passo"><h3>2. Baixar o agente e conectar</h3><p>No PowerShell, cole tudo de uma vez:</p>' +
        blocoCmd('mkdir C:\\Playhub -Force | Out-Null; cd C:\\Playhub\n' +
          'Invoke-WebRequest -UseBasicParsing ' + PAINEL + '/projetos/playhub/agente/playhub-agente.mjs -OutFile playhub-agente.mjs\n' +
          'node playhub-agente.mjs conectar ' + PAINEL + ' ' + r.chave) +
        '<p>Deve aparecer <b>"Conectado! Este PC aparece no Playhub como ' + esc(r.nome) + '"</b>.</p></div>' +
      '<div class="passo"><h3>3. Instalar a ponte no Playnite e ligar</h3><p>No mesmo PowerShell:</p>' + blocoCmd('node playhub-agente.mjs instalar') +
        '<p>Isso põe a extensão do Playhub no Playnite, cria na área de trabalho o atalho <b>Playhub - ligar e desligar</b> e já liga. Depois <b>feche e abra o Playnite</b> (inclusive pelo ícone perto do relógio). Em até 1 minuto os jogos aparecem aqui.</p>' +
        '<p>Ele procura o Playnite sozinho, em qualquer disco. Se disser que não achou, rode com a pasta do Playnite (a que tem o <code>Playnite.DesktopApp.exe</code>), por exemplo:</p>' +
        blocoCmd('node playhub-agente.mjs instalar "E:\\Playnite"') +
        '<p>Daqui para frente: dois cliques no atalho liga; dois cliques de novo desliga.</p></div>' +
      '<div class="acoes"><button type="button" class="btn" id="pc-voltar">Pronto, voltar</button></div>';
    ligarCopiar(corpo);
    $('#pc-voltar').onclick = abrirPc;
  }

  // Confirmação própria (Esc e Cancelar não fazem nada).
  function confirmar(texto) {
    return new Promise(function (ok) {
      var d = $('#janela-confirmar');
      $('#confirmar-texto').textContent = texto;
      var sim = $('#confirmar-sim');
      var feito = false;
      function fim(v) { if (feito) return; feito = true; d.removeEventListener('close', aoFechar); if (d.open) d.close(); ok(v); }
      function aoFechar() { fim(false); }
      sim.onclick = function () { fim(true); };
      d.addEventListener('close', aoFechar);
      d.showModal();
      $('[data-fechar]', d).focus();
    });
  }

  // ------------------------------------------------------------------ barra do topo
  // Transparente sobre o destaque; sólida depois de rolar um pouco (só na Início).
  var quadroBarra = 0;
  function barraSolida() { quadroBarra = 0; $('#barra').classList.toggle('solida', window.scrollY > 40); }
  window.addEventListener('scroll', function () { if (!quadroBarra) quadroBarra = requestAnimationFrame(barraSolida); }, { passive: true });

  // ------------------------------------------------------------------ ligações
  // Imagem que não carregou: a capa volta para a letra do jogo; nas outras, a imagem some.
  document.addEventListener('error', function (ev) {
    var img = ev.target;
    if (!img || img.tagName !== 'IMG') return;
    var pai = img.parentNode;
    if (pai && pai.classList && pai.classList.contains('capa') && !pai.querySelector('.inicial')) {
      pai.insertAdjacentHTML('afterbegin', '<span class="inicial" aria-hidden="true">?</span>');
    }
    if (pai && pai.classList && pai.classList.contains('capa')) pai.classList.add('sem');
    img.remove();
  }, true);
  document.addEventListener('click', function (ev) {
    var f = ev.target.closest('[data-fechar]');
    if (f) { f.closest('dialog').close(); return; }
    var v = ev.target.closest('[data-ver]');
    if (v) { verTudo(JSON.parse(v.dataset.ver)); return; }
    var c = ev.target.closest('[data-jogo]');
    if (c) { abrirJogo(Number(c.dataset.jogo)); return; }
    var a = ev.target.closest('a[data-aba]');
    if (a && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey) { ev.preventDefault(); irPara(a.dataset.aba); }
  });
  // Toque no fundo escuro fecha. O fundo é o próprio <dialog>, e a margem interna também:
  // por isso confere se o toque caiu FORA do retângulo da janela.
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('click', function (ev) {
      if (ev.target !== d) return;
      var r = d.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) d.close();
    });
  });
  $('#janela-jogo').addEventListener('close', function () { clearTimeout(acompanhar); jogoAberto = null; });
  $('#jogar').onclick = jogar;
  $('#modo-tv').onclick = modoTv;
  $('#pc').onclick = abrirPc;
  $('#ir-buscar').onclick = function () {
    irPara('biblioteca', function () { var b = $('#busca'); if (b) { b.focus(); b.select(); } });
  };
  window.addEventListener('popstate', function () { trocarAba(abaDoEndereco()); });

  trocarAba(abaDoEndereco());
  carregar();
  setInterval(atualizarPc, 30000);
  document.addEventListener('visibilitychange', atualizarPc);
})();
