// Tela do Playhub: a biblioteca do Playnite do PC de casa, com "Jogar no PC" e a aba do PC.
// API em /api/p/playhub/... (servidor em projetos/playhub/api.js).
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.
(function () {
  'use strict';
  var API = '/api/p/playhub';
  var PAINEL = location.origin;
  var $ = function (s, el) { return (el || document).querySelector(s); };

  var estado = { pcs: [], jogos: [], filtro: 'todos', busca: '', plataforma: '', ordem: 'recentes', carregado: false };
  var jogoAberto = null;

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
  function aviso(txt, erro) { var a = $('#aviso'); a.textContent = txt || ''; a.classList.toggle('erro', !!erro); }

  function horas(s) {
    s = Number(s) || 0;
    if (s < 60) return 'nunca jogado';
    if (s < 3600) return Math.round(s / 60) + ' min jogados';
    var h = Math.round(s / 360) / 10;
    return String(h).replace('.', ',') + ' h jogadas';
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
    return 'em ' + dia(iso);
  }
  // Cor da capa sem imagem, tirada do nome (sempre a mesma para o mesmo jogo).
  function corDe(nome) {
    var h = 0; for (var i = 0; i < nome.length; i++) h = (h * 31 + nome.charCodeAt(i)) % 360;
    return 'hsl(' + h + ' 32% 26%)';
  }
  function capaHtml(j, extra) {
    var ini = esc((String(j.nome).match(/[A-Za-z0-9À-ÿ]/) || ['?'])[0].toUpperCase());
    return '<span class="capa' + (j.tem_capa ? '' : ' sem') + '" style="background:' + corDe(String(j.nome)) + '">' +
      '<span class="inicial" aria-hidden="true">' + ini + '</span>' +
      (j.tem_capa ? '<img src="' + API + '/capa/' + j.id + '" alt="" loading="lazy" decoding="async" width="240" height="360">' : '') +
      (extra || '') + '</span>';
  }

  // ------------------------------------------------------------------ carregar
  function carregar() {
    return Promise.all([api('/resumo'), api('/jogos')]).then(function (r) {
      estado.pcs = r[0].pcs; estado.versao = r[0].versao_atual; estado.jogos = r[1].jogos; estado.carregado = true;
      montarPlataformas();
      desenharPc();
      desenhar();
    }).catch(function (e) {
      if (estado.carregado) { aviso(e.message, true); return; }
      $('#conteudo').innerHTML = '<div class="vazio"><h2>Não deu para carregar a biblioteca</h2><p>' + esc(e.message) + '</p>' +
        '<button type="button" class="btn" id="tentar">Tentar de novo</button></div>';
      $('#conteudo').setAttribute('aria-busy', 'false');
      $('#tentar').onclick = function () { $('#conteudo').innerHTML = '<p class="carregando">Carregando a biblioteca…</p>'; carregar(); };
    });
  }
  // Só o estado do PC (ligado, jogo aberto), a cada 30 s com a aba visível.
  function atualizarPc() {
    if (document.hidden || !estado.carregado) return;
    api('/resumo').then(function (r) {
      var mudouTotal = r.jogos.total !== estado.jogos.length;
      estado.pcs = r.pcs; desenharPc();
      if (mudouTotal) carregar();
    }).catch(function () { /* tenta de novo na próxima */ });
  }

  function pcLigado() { return estado.pcs.filter(function (p) { return p.online; })[0] || null; }

  function desenharPc() {
    var b = $('#pc'), on = pcLigado(), txt = $('.pc-txt', b);
    if (!estado.pcs.length) txt.textContent = 'Conectar o PC';
    else if (on) txt.textContent = on.nome + ' ligado';
    else txt.textContent = (estado.pcs.length === 1 ? estado.pcs[0].nome : 'PC') + ' desligado';
    b.classList.toggle('on', !!on);
    var j = $('#jogando');
    if (on && on.jogando) { j.innerHTML = 'Jogando agora no ' + esc(on.nome) + ': <b>' + esc(on.jogando) + '</b>'; j.hidden = false; }
    else j.hidden = true;
  }

  function montarPlataformas() {
    var lista = [];
    estado.jogos.forEach(function (j) { if (j.plataforma && lista.indexOf(j.plataforma) < 0) lista.push(j.plataforma); });
    lista.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
    var sel = $('#plataforma');
    if (lista.indexOf(estado.plataforma) < 0) estado.plataforma = '';
    sel.innerHTML = '<option value="">Todas as lojas</option>' + lista.map(function (p) {
      return '<option' + (p === estado.plataforma ? ' selected' : '') + '>' + esc(p) + '</option>';
    }).join('');
    $('#sel-plataforma').hidden = lista.length < 2;
  }

  // ------------------------------------------------------------------ grade
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function filtrados() {
    var b = semAcento(estado.busca.trim());
    var l = estado.jogos.filter(function (j) {
      if (estado.filtro === 'instalados' && !j.instalado) return false;
      if (estado.filtro === 'favoritos' && !j.favorito) return false;
      if (estado.plataforma && j.plataforma !== estado.plataforma) return false;
      return !b || semAcento(j.nome).indexOf(b) >= 0;
    });
    var nome = function (a, c) { return a.nome.localeCompare(c.nome, 'pt-BR', { sensitivity: 'base' }); };
    if (estado.ordem === 'nome') l.sort(nome);
    else if (estado.ordem === 'tempo') l.sort(function (a, c) { return (c.tempo_s - a.tempo_s) || nome(a, c); });
    else l.sort(function (a, c) { return String(c.ultima_vez || '').localeCompare(String(a.ultima_vez || '')) || nome(a, c); });
    return l;
  }

  function desenhar() {
    var c = $('#conteudo');
    c.setAttribute('aria-busy', 'false');
    var tem = estado.jogos.length > 0;
    $('#ferramentas').hidden = !tem;
    if (!estado.pcs.length) {
      c.innerHTML = '<div class="vazio"><h2>Conecte o PC de casa</h2><p>Os jogos aparecem aqui depois que o agente do Playhub estiver rodando no PC que tem o Playnite.</p>' +
        '<button type="button" class="btn btn-cor" id="vazio-pc">Conectar o PC</button></div>';
      $('#vazio-pc').onclick = abrirPc;
      return;
    }
    if (!tem) {
      var pc = estado.pcs[0], av = pc.playnite && pc.playnite.aviso;
      c.innerHTML = '<div class="vazio"><h2>A lista de jogos ainda não chegou</h2><p>' +
        esc(!pc.online ? 'O PC ' + pc.nome + ' está desligado, ou o Playhub está desligado nele (atalho "Playhub - ligar e desligar").' : av || 'Abra o Playnite no PC. Em até 1 minuto os jogos aparecem aqui.') +
        '</p><button type="button" class="btn" id="vazio-pc">Ver o PC</button></div>';
      $('#vazio-pc').onclick = abrirPc;
      return;
    }
    var cont = { todos: estado.jogos.length, instalados: 0, favoritos: 0 };
    estado.jogos.forEach(function (j) { if (j.instalado) cont.instalados++; if (j.favorito) cont.favoritos++; });
    document.querySelectorAll('[data-filtro]').forEach(function (b) {
      $('span', b).textContent = cont[b.dataset.filtro];
      b.setAttribute('aria-pressed', String(b.dataset.filtro === estado.filtro));
    });
    var l = filtrados();
    var on = pcLigado(), rodando = on && on.jogando;
    if (!l.length) {
      c.innerHTML = '<div class="vazio"><h2>Nenhum jogo com esse filtro</h2><p>' +
        (estado.busca ? 'Nada com "' + esc(estado.busca.trim()) + '".' : 'Troque o filtro para ver os outros.') +
        '</p><button type="button" class="btn" id="limpar">Mostrar todos</button></div>';
      $('#limpar').onclick = function () {
        estado.busca = ''; estado.filtro = 'todos'; estado.plataforma = '';
        $('#busca').value = ''; $('#plataforma').value = ''; desenhar();
      };
      return;
    }
    c.innerHTML = '<ul class="grade">' + l.map(function (j) {
      var sub = [j.plataforma, j.instalado ? '' : 'não instalado'].filter(Boolean).join(' · ');
      var selo = rodando && rodando === j.nome ? '<span class="selo rodando">Jogando</span>' : (j.favorito ? '<span class="selo"><span aria-hidden="true">★</span><span class="sr">Favorito</span></span>' : '');
      return '<li><button type="button" class="cartao' + (j.instalado ? '' : ' fora') + '" data-jogo="' + j.id + '">' +
        capaHtml(j, selo) +
        '<p class="nome">' + esc(j.nome) + '</p>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</button></li>';
    }).join('') + '</ul>';
  }

  // ------------------------------------------------------------------ janela do jogo
  var acompanhar = null;
  function abrirJogo(id) {
    var j = estado.jogos.filter(function (x) { return x.id === id; })[0];
    if (!j) return;
    jogoAberto = j;
    clearTimeout(acompanhar);
    $('#jogo-capa').innerHTML = capaHtml(j);
    $('#jogo-nome').textContent = j.nome;
    $('#jogo-meta').textContent = [j.plataforma, horas(j.tempo_s), j.ultima_vez ? 'última vez ' + dia(j.ultima_vez) : ''].filter(Boolean).join(' · ');
    var on = estadoDoPcDoJogo(j);
    var e = $('#jogo-estado'); e.className = 'jogo-estado';
    var bt = $('#jogar');
    if (!j.instalado) { bt.disabled = true; e.textContent = 'Não está instalado. Instale pelo Playnite no PC; pelo Playhub chega na etapa 2.'; }
    else if (!on) { bt.disabled = true; e.textContent = 'O PC está desligado, ou o Playhub está desligado nele: dois cliques no atalho "Playhub - ligar e desligar".'; }
    else { bt.disabled = false; e.textContent = ''; }
    $('#janela-jogo').showModal();
    if (!bt.disabled) bt.focus();
  }
  function estadoDoPcDoJogo(j) { return estado.pcs.filter(function (p) { return p.id === j.pc_id && p.online; })[0] || null; }

  function jogar() {
    var j = jogoAberto, e = $('#jogo-estado'), bt = $('#jogar');
    if (!j) return;
    bt.disabled = true; e.className = 'jogo-estado'; e.textContent = 'Mandando para o PC…';
    api('/pedidos', { metodo: 'POST', corpo: { tipo: 'abrir_jogo', jogo_id: j.id } }).then(function (r) {
      e.textContent = 'Esperando o PC ' + r.pc + ' abrir…';
      seguirPedido(r.id, Date.now(), function (p) {
        if (p.estado === 'feito') { e.className = 'jogo-estado ok'; e.textContent = 'Abrindo no PC ' + r.pc + '. Para jogar na TV, abra o Moonlight no Fire Stick.'; }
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

  function modoTv() {
    var b = $('#modo-tv');
    b.disabled = true; aviso('Mandando o PC abrir o Playnite em tela cheia…');
    api('/pedidos', { metodo: 'POST', corpo: { tipo: 'tela_cheia' } }).then(function (r) {
      seguirPedido(r.id, Date.now(), function (p) {
        b.disabled = false;
        if (p.estado === 'feito') aviso('Playnite em tela cheia no PC ' + r.pc + '. No Fire Stick, abra o Moonlight e escolha a área de trabalho.');
        else aviso(p.estado === 'vencido' ? 'O PC não respondeu a tempo.' : 'O PC não abriu: ' + (p.erro || 'erro') + '.', true);
      });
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

  // ------------------------------------------------------------------ ligações
  // Capa que não carregou: volta para a letra do jogo (um ouvinte só, sem código na tag).
  document.addEventListener('error', function (ev) {
    var img = ev.target;
    if (img && img.tagName === 'IMG' && img.parentNode && img.parentNode.classList.contains('capa')) {
      img.parentNode.classList.add('sem'); img.remove();
    }
  }, true);
  document.addEventListener('click', function (ev) {
    var f = ev.target.closest('[data-fechar]');
    if (f) { f.closest('dialog').close(); return; }
    var c = ev.target.closest('[data-jogo]');
    if (c) abrirJogo(Number(c.dataset.jogo));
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
  var tBusca = null;
  $('#busca').addEventListener('input', function () {
    var v = this.value; clearTimeout(tBusca);
    tBusca = setTimeout(function () { estado.busca = v; desenhar(); }, 120);
  });
  document.querySelectorAll('[data-filtro]').forEach(function (b) {
    b.onclick = function () { estado.filtro = b.dataset.filtro; desenhar(); };
  });
  $('#plataforma').onchange = function () { estado.plataforma = this.value; desenhar(); };
  $('#ordem').onchange = function () { estado.ordem = this.value; desenhar(); };

  carregar();
  setInterval(atualizarPc, 30000);
  document.addEventListener('visibilitychange', atualizarPc);
})();
