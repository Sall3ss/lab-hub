// Tela do projeto "jean". A API dele responde em /api/p/jean/...
// (servidor em projetos/jean/api.js). A sessao e a do hub (/api/sessao): sem login, a
// tela manda para /entrar/ e volta para ca depois.
// Etapa 2 (13/11/2026): conversa por texto com resposta em streaming, lista de conversas
// com busca, fixar, renomear e excluir. Claude (Opus 5.5).
(function () {
  var API = '/api/p/jean';
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), carregando = $('carregando'), lista = $('conversas'), busca = $('busca');
  var rolagem = $('rolagem'), msgs = $('mensagens'), boasVindas = $('boas-vindas');
  // 20/12: com/sem conversa vira classe (o CSS usava :has, que o Chrome 95 do tablet nao tem)
  function marcarEnquadramento() {
    var p = $('principal'); if (!p) return;
    p.classList.toggle('com-conversa', boasVindas.hidden);
    p.classList.toggle('sem-conversa', !boasVindas.hidden);
    posicionarPecas();
  }
  // 22/12 (dono, visual B com as cores da C): no PC e no tablet a coluna "Agora" fica ao lado
  // da conversa. Sem conversa, a esfera fica grande no meio; com conversa ela sobe para o topo
  // da coluna Agora; na conversa por voz cresce lá. No celular (e no painel por cima de outra
  // página) a esfera fica na conversa e o Agora abre por cima. Os avisos do Cortex entram no
  // bloco Cortex do Agora; soltos no canto quando o Agora não está à vista ou o quadro está na frente.
  var mqLargo = window.matchMedia('(min-width: 761px)'), mqTrilho = window.matchMedia('(min-width: 761px) and (max-width: 1100px)');
  function agoraAoLado() { return mqLargo.matches && !document.body.classList.contains('compacto'); }
  function posicionarPecas() {
    var p = $('principal'), palco = $('palco'), pres = $('agora-presenca');
    if (!p || !palco || !pres) return;
    var emVoz = p.classList.contains('em-voz');
    var naColuna = agoraAoLado() && (emVoz || p.classList.contains('com-conversa'));
    if (naColuna && palco.parentNode !== pres) pres.appendChild(palco);
    if (!naColuna && palco.parentNode !== p) p.insertBefore(palco, $('lembretes'));
    $('app').classList.toggle('voz-na-coluna', naColuna && emVoz);
    var caixa = $('cortex-avisos'), lugar = $('ag-cortex-avisos');
    if (caixa) {
      var alvo = agoraAoLado() && lugar && !document.body.classList.contains('com-quadro') ? lugar : document.body;
      if (caixa.parentNode !== alvo) alvo.appendChild(caixa);
    }
  }
  marcarEnquadramento();
  new MutationObserver(marcarEnquadramento).observe(boasVindas, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(posicionarPecas).observe($('principal'), { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(posicionarPecas).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  (mqLargo.addEventListener ? mqLargo.addEventListener.bind(mqLargo, 'change') : mqLargo.addListener.bind(mqLargo))(function () { posicionarPecas(); if (!mqLargo.matches) return; agoraAberto(false); });
  var form = $('entrada'), campo = $('texto'), botao = $('enviar'), tituloBarra = $('titulo-conversa');
  var menu = $('menu-conversa');
  var esc = TextoJean.esc;
  var toque = window.matchMedia('(hover: none)').matches;

  var estado = { conversas: [], atual: null, gerando: null, menuDe: null };
  // De qual projeto a Jean foi chamada (?de=<slug>), para ela saber o que e "este projeto".
  var parametros = new URL(location.href).searchParams;
  var projetoDe = parametros.get('de') || null;
  // Etapa 5: aberta dentro do painel global (/jean-painel.js), num iframe.
  var embutido = parametros.get('embutido') === '1' && window.parent !== window;
  var pagina = (parametros.get('pagina') || '').slice(0, 200) || null;
  if (embutido) {
    document.body.classList.add('compacto', 'embutido');
    document.getElementById('fechar-embutido').hidden = false;
  }
  function pedirFechar() { if (embutido) window.parent.postMessage({ jean: 'fechar' }, location.origin); }

  // ---------------------------------------------------------------- utilidades
  function irParaEntrar() {
    location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search));
  }

  async function api(caminho, opcoes) {
    var r = await fetch(API + caminho, Object.assign({ credentials: 'same-origin', headers: { 'content-type': 'application/json' } }, opcoes || {}));
    if (r.status === 401) { irParaEntrar(); throw new Error('sessão expirada'); }
    var dados = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(dados.erro || 'Não foi possível concluir. Tente de novo.');
    return dados;
  }

  function erroDeRede(e) {
    return e && e.message === 'Failed to fetch' ? 'Sem conexão. Confira a internet e tente de novo.' : (e && e.message) || 'Erro inesperado.';
  }

  function primeiroNome(nome) {
    var n = String(nome || '').trim().split(/\s+/)[0] || '';
    return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : '';
  }

  // Datas do banco: "2026-12-21 13:30:00" (UTC, sem fuso) ou ISO com Z.
  function dataDoBanco(t) {
    if (!t) return null;
    var x = String(t);
    if (!/[zZ]|[+-]\d\d:?\d\d$/.test(x)) x = x.replace(' ', 'T') + 'Z';
    return new Date(x);
  }

  function noFim() { return rolagem.scrollHeight - rolagem.scrollTop - rolagem.clientHeight < 80; }
  function descer() { rolagem.scrollTop = rolagem.scrollHeight; }

  function ajustarCampo() {
    campo.style.height = 'auto';
    campo.style.height = Math.min(campo.scrollHeight, window.innerHeight * 0.4) + 'px';
    botao.disabled = !estado.gerando && !campo.value.trim();
  }

  function marcarUrl(id) {
    var url = new URL(location.href);
    if (id) url.searchParams.set('c', id); else url.searchParams.delete('c');
    history.replaceState(null, '', url);
  }

  // ---------------------------------------------------------------- lateral
  // 20/12 (dono): recolher no PC/tablet, ficando so os icones. Lembrado no aparelho.
  function recolherLateral(sim) {
    app.classList.toggle('recolhida', sim);
    var b = $('recolher-lateral');
    b.setAttribute('aria-expanded', String(!sim));
    b.setAttribute('aria-label', sim ? 'Abrir a lista de conversas' : 'Recolher a lista de conversas');
    b.title = sim ? 'Abrir a lista' : 'Recolher a lista';
    try { localStorage.setItem('jean.lateral', sim ? 'recolhida' : 'aberta'); } catch (e) { /* nada */ }
  }
  try { if (localStorage.getItem('jean.lateral') === 'recolhida') recolherLateral(true); } catch (e) { /* nada */ }
  $('recolher-lateral').addEventListener('click', function () {
    // 22/12: no tablet (761 a 1100) a lista é sempre um trilho; o botão abre a lista por cima
    if (mqTrilho.matches) return lateral(!app.classList.contains('lateral-aberta'));
    recolherLateral(!app.classList.contains('recolhida'));
  });
  $('nova-barra').addEventListener('click', function () { novaConversa(); });
  function lateral(abrir) {
    app.classList.toggle('lateral-aberta', abrir);
    document.querySelector('.veu').hidden = !abrir;
  }

  function desenharLista() {
    var cs = estado.conversas;
    if (!cs.length) {
      lista.innerHTML = '<p class="vazio-lateral">' + (busca.value.trim()
        ? 'Nenhuma conversa encontrada para essa busca.'
        : 'Nenhuma conversa ainda. A primeira aparece aqui assim que você mandar uma mensagem.') + '</p>';
      return;
    }
    var fixadas = cs.filter(function (c) { return c.fixada; });
    var outras = cs.filter(function (c) { return !c.fixada; });
    // 22/12: grupos por dia (Hoje, Ontem, Esta semana, Antes) e a hora/dia de cada uma
    var hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0);
    function quandoDe(c) { var d = dataDoBanco(c.atualizada_em); return d && !isNaN(d) ? d : null; }
    function grupoDe(c) {
      var d = quandoDe(c); if (!d) return 'Antes';
      var dias = Math.floor((hoje0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
      return dias <= 0 ? 'Hoje' : dias === 1 ? 'Ontem' : dias < 7 ? 'Esta semana' : 'Antes';
    }
    function quandoTexto(c) {
      var d = quandoDe(c); if (!d) return '';
      var g = grupoDe(c);
      if (g === 'Hoje') return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (g === 'Ontem') return 'ontem';
      if (g === 'Esta semana') return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    }
    function item(c) {
      var q = quandoTexto(c);
      return '<div class="item' + (estado.atual && estado.atual.id === c.id ? ' ativo' : '') + '">' +
        '<button type="button" class="item-abrir" data-abrir="' + c.id + '" title="' + esc(c.titulo) + '">' +
        (c.fixada ? '<svg class="pino" viewBox="0 0 24 24" aria-label="fixada"><path d="M9 4h6l-1 6 4 4H6l4-4-1-6zM12 14v6"/></svg>' : '') +
        '<span class="item-textos"><span>' + esc(c.titulo) + '</span>' + (q ? '<small class="item-quando">' + esc(q) + '</small>' : '') + '</span></button>' +
        '<button type="button" class="item-mais" data-mais="' + c.id + '" aria-label="Opções de ' + esc(c.titulo) + '" aria-haspopup="menu">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg></button></div>';
    }
    var grupos = ['Hoje', 'Ontem', 'Esta semana', 'Antes'], porGrupo = {};
    outras.forEach(function (c) { var g = grupoDe(c); (porGrupo[g] = porGrupo[g] || []).push(c); });
    lista.innerHTML =
      (fixadas.length ? '<h3>Fixadas</h3>' + fixadas.map(item).join('') : '') +
      grupos.filter(function (g) { return porGrupo[g]; }).map(function (g) { return '<h3>' + g + '</h3>' + porGrupo[g].map(item).join(''); }).join('');
  }

  // 20/12: modo visitante (o servidor e quem trava; aqui so mostra)
  function marcarVisitante(sim) {
    $('visitante-chip').hidden = !sim;
    document.body.classList.toggle('modo-visitante', sim);
    if (sim) $('salvar-conversa').hidden = true;
  }
  async function carregarLista() {
    try {
      var q = busca.value.trim();
      var r = await api('/conversas' + (q ? '?q=' + encodeURIComponent(q) : ''));
      estado.conversas = r.conversas;
      marcarVisitante(!!r.visitante);
      desenharLista();
    } catch (e) {
      lista.innerHTML = '<p class="vazio-lateral">Não foi possível carregar as conversas. <button type="button" class="link" data-recarregar>Tentar de novo</button></p>';
    }
  }

  var esperaBusca;
  busca.addEventListener('input', function () { clearTimeout(esperaBusca); esperaBusca = setTimeout(carregarLista, 300); });

  lista.addEventListener('click', function (ev) {
    var abrir = ev.target.closest('[data-abrir]');
    var mais = ev.target.closest('[data-mais]');
    if (ev.target.closest('[data-recarregar]')) return carregarLista();
    if (abrir) { abrirConversa(Number(abrir.dataset.abrir)); lateral(false); }
    if (mais) { ev.stopPropagation(); abrirMenu(Number(mais.dataset.mais), mais); }
  });

  // ---------------------------------------------------------------- menu de uma conversa
  function abrirMenu(id, ancora) {
    var c = estado.conversas.find(function (x) { return x.id === id; });
    if (!c) return;
    estado.menuDe = c;
    menu.querySelector('[data-acao="fixar"]').textContent = c.fixada ? 'Desafixar' : 'Fixar';
    menu.hidden = false;
    var r = ancora.getBoundingClientRect();
    var top = Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
    menu.style.top = top + 'px';
    menu.style.left = Math.max(8, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.querySelector('button').focus();
  }
  function fecharMenu() { menu.hidden = true; }
  document.addEventListener('click', function (ev) { if (!menu.hidden && !menu.contains(ev.target)) fecharMenu(); });

  menu.addEventListener('click', async function (ev) {
    var b = ev.target.closest('[data-acao]');
    if (!b) return;
    var c = estado.menuDe;
    fecharMenu();
    if (b.dataset.acao === 'fixar') {
      try { await api('/conversas/' + c.id, { method: 'PATCH', body: JSON.stringify({ fixada: !c.fixada }) }); await carregarLista(); }
      catch (e) { aviso(erroDeRede(e)); }
    }
    if (b.dataset.acao === 'renomear') {
      var f = $('form-renomear');
      f.titulo.value = c.titulo;
      mostrarErro(f, '');
      $('janela-renomear').showModal();
      f.titulo.select();
    }
    if (b.dataset.acao === 'excluir') {
      $('excluir-nome').textContent = c.titulo;
      mostrarErro($('janela-excluir'), '');
      $('janela-excluir').showModal();
    }
  });

  function mostrarErro(box, msg) {
    var el = box.querySelector('[data-erro]');
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  document.querySelectorAll('dialog [data-cancelar]').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('dialog').close(); });
  });

  $('form-renomear').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var f = ev.target, titulo = f.titulo.value.trim(), c = estado.menuDe;
    if (!titulo) return mostrarErro(f, 'O título não pode ficar vazio.');
    try {
      await api('/conversas/' + c.id, { method: 'PATCH', body: JSON.stringify({ titulo: titulo }) });
      $('janela-renomear').close();
      if (estado.atual && estado.atual.id === c.id) { estado.atual.titulo = titulo; tituloBarra.textContent = titulo; }
      await carregarLista();
    } catch (e) { mostrarErro(f, erroDeRede(e)); }
  });

  $('confirmar-excluir').addEventListener('click', async function () {
    var c = estado.menuDe, j = $('janela-excluir');
    try {
      await api('/conversas/' + c.id, { method: 'DELETE' });
      j.close();
      if (estado.atual && estado.atual.id === c.id) novaConversa();
      await carregarLista();
    } catch (e) { mostrarErro(j, erroDeRede(e)); }
  });

  // ---------------------------------------------------------------- mensagens
  function bolha(papel, conteudo, acoes, entrada) {
    var el = document.createElement('div');
    el.className = 'msg msg-' + papel;
    if (papel === 'usuario') {
      el.innerHTML = (entrada === 'audio' ? '<span class="por-audio">🎤 por áudio</span>' : '') + '<div class="balao"></div>';
      el.querySelector('.balao').textContent = conteudo;
    } else {
      el.innerHTML = '<img class="avatar" src="./icone-192.png" alt="" aria-hidden="true" width="32" height="32"><div class="corpo"><div class="md"></div>' +
        '<div class="acoes"><button type="button" class="acao" data-copiar>Copiar</button>' +
        '<button type="button" class="acao ouvir" data-ouvir><span class="barrinhas" aria-hidden="true"><i></i><i></i><i></i></span><span class="ouvir-rotulo">Ouvir</span></button></div></div>';
      el.querySelector('.md').innerHTML = TextoJean.paraHtml(conteudo);
      el.dataset.bruto = conteudo;
    }
    (acoes || []).forEach(function (a) { cartaoAcao(el, a); });
    msgs.appendChild(el);
    return el;
  }

  function mostrarConversa(lista) {
    msgs.innerHTML = '';
    boasVindas.hidden = lista.length > 0;
    lista.forEach(function (m) { bolha(m.papel, m.conteudo === '(proposta abaixo)' ? '' : m.conteudo, m.acoes, m.entrada); });
    descer();
  }

  function novaConversa() {
    if (estado.gerando) estado.gerando.abort();
    estado.atual = null;
    $('salvar-conversa').hidden = true;
    tituloBarra.textContent = 'Jean';
    mostrarConversa([]);
    marcarUrl(null);
    desenharLista();
    lateral(false);
    campo.focus();
  }
  $('nova').addEventListener('click', novaConversa);

  async function abrirConversa(id) {
    if (estado.gerando) estado.gerando.abort();
    try {
      var r = await api('/conversas/' + id);
      estado.atual = r.conversa;
      estado.atual.nao_salva = r.conversa.rapida === 2;
      $('salvar-conversa').hidden = !estado.atual.nao_salva;
      tituloBarra.textContent = r.conversa.titulo;
      mostrarConversa(r.mensagens);
      marcarUrl(id);
      desenharLista();
      // Ficou pergunta sem resposta (erro ou tela fechada)? Oferece tentar de novo.
      var ultima = r.mensagens[r.mensagens.length - 1];
      if (ultima && ultima.papel === 'usuario') mostrarFalha('A resposta para esta mensagem não chegou.');
    } catch (e) {
      if (e.message !== 'sessão expirada') aviso(erroDeRede(e));
      marcarUrl(null);
    }
  }

  function mostrarFalha(texto) {
    var el = document.createElement('div');
    el.className = 'msg msg-falha';
    el.innerHTML = '<div class="falha"><span></span><button type="button" class="link" data-repetir>Tentar de novo</button></div>';
    el.querySelector('span').textContent = texto;
    msgs.appendChild(el);
    descer();
  }

  function aviso(texto) {
    boasVindas.hidden = true;
    mostrarFalhaSimples(texto);
  }
  function mostrarFalhaSimples(texto) {
    var el = document.createElement('div');
    el.className = 'msg msg-falha';
    el.innerHTML = '<div class="falha"><span></span></div>';
    el.querySelector('span').textContent = texto;
    msgs.appendChild(el);
    descer();
  }

  msgs.addEventListener('click', function (ev) {
    var b;
    if ((b = ev.target.closest('[data-repetir]'))) {
      b.closest('.msg').remove();
      return gerar({ repetir: true, conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina });
    }
    if ((b = ev.target.closest('[data-ouvir]'))) {
      var m = b.closest('.msg');
      if (m.classList.contains('falando')) VozJean.parar(); else falarMensagem(m);
      return;
    }
    if ((b = ev.target.closest('[data-copiar]'))) return copiar(b.closest('.msg').dataset.bruto, b);
    if ((b = ev.target.closest('.copiar-codigo'))) return copiar(b.closest('.codigo').querySelector('code').textContent, b);
  });

  function copiar(texto, botaoCopiar) {
    var volta = botaoCopiar.textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(texto) : Promise.reject())
      .then(function () { botaoCopiar.textContent = 'Copiado'; })
      .catch(function () { botaoCopiar.textContent = 'Não copiou'; })
      .then(function () { setTimeout(function () { botaoCopiar.textContent = volta; }, 1500); });
  }

  // ---------------------------------------------------------------- enviar e receber
  function modoGerando(sim) {
    form.classList.toggle('gerando', sim);
    // A esfera "pensa" enquanto a resposta vem (na conversa por voz quem manda e o laco dela).
    if (!conversaVoz.ativa && !VozJean.falando()) Esfera.modo(sim ? 'pensando' : 'repouso');
    $('gravar').disabled = sim;
    botao.setAttribute('aria-label', sim ? 'Parar resposta' : 'Enviar');
    ajustarCampo();
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (estado.gerando) { estado.gerando.abort(); return; }
    var texto = campo.value.trim();
    if (!texto) return;
    campo.value = '';
    ajustarCampo();
    boasVindas.hidden = true;
    bolha('usuario', texto);
    descer();
    gerar({ texto: texto, conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina });
  });

  campo.addEventListener('input', ajustarCampo);
  // No PC, Enter envia e Shift+Enter quebra linha. No celular, Enter quebra linha e o botão envia.
  campo.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !toque && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); }
  });

  // Etapa atual, mostrada ao vivo na conversa por voz ("Transcrevendo... 2 s").
  function etapaVoz(nome) { conversaVoz.etapa = nome; conversaVoz.etapaDesde = Date.now(); }

  // audio (Modo B): { blob, segundos, bolha } -> vai para /audio, cru no corpo.
  async function gerar(corpo, audio) {
    etapaVoz(audio ? 'Transcrevendo' : 'Pensando');
    corpo.voz = vozAutomatica || conversaVoz.ativa || !!corpo.chamada;
    // 20/12 (dono): conversa por voz (e chamada pelo nome) nasce "não salva"; a tela pergunta
    // no fim se salva. Conversa já salva continua salva.
    corpo.temporaria = (conversaVoz.ativa || !!corpo.chamada) && (!estado.atual || estado.atual.nao_salva !== false);
    $('salvar-conversa').hidden = true;
    var controle = new AbortController();
    estado.gerando = controle;
    modoGerando(true);
    var el = bolha('jean', '');
    el.classList.add('pensando');
    var md = el.querySelector('.md'), bruto = '', terminou = false, falha = null, tempos = null, visoes = {};
    descer();
    // Vigia (14/11 no ar: a conversa por voz ficou "pensando" para sempre). O servidor
    // manda sinal de vida a cada 15 s; 75 s sem nada, ou 4 min no total, e desiste.
    var inicioPedido = Date.now(), ultimoSinal = Date.now(), estourou = null;
    var vigia = setInterval(function () {
      var agora = Date.now();
      if (agora - ultimoSinal > 75000) estourou = 'A resposta parou de chegar (75 s sem nenhum sinal).';
      else if (agora - inicioPedido > 240000) estourou = 'A Jean passou de 4 minutos sem terminar.';
      if (estourou) { clearInterval(vigia); controle.abort(); }
    }, 5000);

    try {
      var r;
      if (audio) {
        var q = new URLSearchParams({ segundos: String(audio.segundos || 0) });
        if (corpo.conversa_id) q.set('conversa_id', corpo.conversa_id);
        if (corpo.de) q.set('de', corpo.de);
        if (corpo.pagina) q.set('pagina', corpo.pagina);
        if (corpo.voz) q.set('voz', '1');
        if (corpo.temporaria) q.set('temporaria', '1');
        r = await fetch(API + '/audio?' + q.toString(), {
          method: 'POST', credentials: 'same-origin', signal: controle.signal,
          headers: { 'content-type': (audio.blob.type || 'audio/webm').split(';')[0] }, body: audio.blob,
        });
      } else {
        r = await fetch(API + '/mensagem', {
          method: 'POST', credentials: 'same-origin', signal: controle.signal,
          headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo),
        });
      }
      if (r.status === 401) { irParaEntrar(); return { falha: 'sessão expirada' }; }
      if (!r.ok) {
        var d = await r.json().catch(function () { return {}; });
        if (audio && audio.bolha) { audio.bolha.classList.add('nao-enviado'); audio.bolha.querySelector('.balao').textContent = '🎤 Áudio não enviado'; }
        throw new Error(d.erro || 'Não foi possível enviar.');
      }
      var leitor = r.body.getReader(), dec = new TextDecoder(), resto = '';
      for (;;) {
        var parte = await leitor.read();
        if (parte.done) break;
        ultimoSinal = Date.now();
        resto += dec.decode(parte.value, { stream: true });
        var i;
        while ((i = resto.indexOf('\n\n')) >= 0) {
          var linha = resto.slice(0, i).trim();
          resto = resto.slice(i + 2);
          if (linha.indexOf('data:') !== 0) continue;
          var ev = JSON.parse(linha.slice(5));
          if (ev.tipo === 'conversa') {
            if (!estado.atual || estado.atual.id !== ev.id) {
              estado.atual = { id: ev.id, titulo: ev.titulo, nao_salva: !!ev.nao_salva };
              tituloBarra.textContent = ev.titulo;
              marcarUrl(ev.id);
            }
            if (ev.nova) carregarLista();
          } else if (ev.tipo === 'transcricao') {
            etapaVoz('Pensando');
            if (audio && audio.bolha) { audio.bolha.querySelector('.balao').textContent = ev.texto; audio.bolha.classList.remove('transcrevendo'); }
          } else if (ev.tipo === 'passo') {
            // 30/12: o painel com os mesmos dados surge enquanto ela responde (visoes.js)
            if (ev.ferramenta === 'resumo_do_dia') pedirDia(el);
            else if (VisoesJean.tipoDe(ev.ferramenta)) { visoes[ev.ferramenta] = 1; VisoesJean.mostrar(md, VisoesJean.tipoDe(ev.ferramenta)).then(function (c) { if (c && noFim()) descer(); }); }
            // 29/12 (ideia 5): o que a Jean está fazendo agora ("Olhando a agenda...")
            mostrarPasso(el, ev.texto);
            if (conversaVoz.ativa) { etapaVoz(String(ev.texto || '').replace(/\.+$/, '')); estadoVoz(ev.texto, 'pensando'); }
          } else if (ev.tipo === 'texto') {
            mostrarPasso(el, '');
            var acompanhar = noFim();
            bruto += ev.t;
            el.classList.remove('pensando');
            md.innerHTML = TextoJean.paraHtml(bruto);
            if (acompanhar) descer();
          } else if (ev.tipo === 'acao') {
            mostrarPasso(el, '');
            el.classList.remove('pensando');
            cartaoAcao(el, ev.acao);
            if (noFim()) descer();
          } else if (ev.tipo === 'erro') {
            falha = ev.erro;
          } else if (ev.tipo === 'fim') {
            terminou = true;
            tempos = ev.tempos || null;
            // comando direto (sem o Gemini) não manda "passo": o painel sai aqui
            ((tempos && tempos.ferramentas) || []).forEach(function (n) {
              if (/^(criar_lembrete|criar_timer)$/.test(n)) Esfera.forma('sino', 4000);
              if (visoes[n] || !VisoesJean.tipoDe(n) || falha) return;
              visoes[n] = 1; VisoesJean.mostrar(md, VisoesJean.tipoDe(n), /^mostrar_/.test(n)).then(function () { descer(); });
            });
            if (tempos && (tempos.ferramentas || []).some(function (n) { return /lembrete|timer|perturbe/.test(n); })) LembretesJean.atualizarMeus();
            if (tempos && (tempos.ferramentas || []).some(function (n) { return /lista/.test(n); })) { listas.dados = null; if (!painel.hidden && ehAgenda()) carregarListas(); }
            if (ev.rapida === true || ev.rapida === false) carregarLista(); // rapida: sai (ou volta) da lista lateral
            if (estado.atual && ev.nao_salva !== undefined) estado.atual.nao_salva = !!ev.nao_salva;
            if (ev.visitante !== undefined) marcarVisitante(!!ev.visitante);
          }
        }
      }
      if (!terminou && !falha) falha = 'A resposta foi interrompida no meio.';
    } catch (e) {
      var parou = e.name === 'AbortError' && !estourou;
      if (estourou) falha = estourou + ' Tente de novo.';
      else if (e.name === 'AbortError') {
        if (bruto) md.insertAdjacentHTML('beforeend', '<p class="parou">(você parou a resposta)</p>');
        else mostrarFalhaSimples('Você parou a resposta.');
      }
      else falha = erroDeRede(e);
    } finally {
      el.dataset.bruto = bruto;
      el.classList.remove('pensando');
      if (!bruto && !el.querySelector('.proposta')) el.remove();
      if (!falha && bruto && !corpo.voz && Date.now() - inicioPedido > 4000) SonsJean.tocar('concluir');
      if (falha) mostrarFalha(falha);
      clearInterval(vigia);
      mostrarPasso(el, '');
      if (estado.gerando === controle) estado.gerando = null;
      modoGerando(false);
      carregarLista();
      perguntarSeSalva(); // chamada pelo nome: fica a pergunta (na conversa por voz, só ao encerrar)
    }
    // Voz automatica: le a resposta assim que chega (na conversa por voz quem le e o laco dela).
    if (!falha && !parou && bruto && vozAutomatica && !conversaVoz.ativa) falarMensagem(el);
    return { bruto: bruto, falha: falha, parou: !!parou, el: el, tempos: tempos };
  }

  // 30/12 (ideia 2): resposta do "bom dia". Falada, abre em tela cheia (cinema.js); escrita, ganha
  // o botão "Apresentar". No painel por cima de outra página não cabe: fica só o texto.
  function pedirDia(el) {
    if (embutido || el.__dia) return;
    el.__dia = api('/visao/dia').then(function (r) { return r.dados; }).catch(function () { return null; });
    el.__dia.then(function (d) {
      if (!d || !el.isConnected) return;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'acao'; b.dataset.apresentar = '1'; b.textContent = 'Apresentar';
      el.querySelector('.acoes').appendChild(b);
      b.addEventListener('click', function () { VozJean.destravar(); falarMensagem(el); });
    });
  }

  // 29/12 (ideia 5): linha de passo dentro da bolha enquanto a Jean usa as ferramentas.
  function mostrarPasso(el, texto) {
    var p = el.querySelector('.passo');
    if (!texto) { if (p) p.remove(); return; }
    if (!p) {
      p = document.createElement('p');
      p.className = 'passo';
      p.setAttribute('role', 'status');
      var md = el.querySelector('.md');
      md.parentNode.insertBefore(p, md);
    }
    p.textContent = texto;
  }

  // ---------------------------------------------------------------- voz (etapa 4)
  function falarMensagem(el, aoTerminar) {
    document.querySelectorAll('.msg.falando').forEach(function (x) { x.classList.remove('falando'); x.querySelector('.ouvir-rotulo').textContent = 'Ouvir'; });
    var rotulo = el.querySelector('.ouvir-rotulo');
    if (!rotulo || !el.dataset.bruto) { if (aoTerminar) aoTerminar({}); return; }
    el.classList.add('falando');
    rotulo.textContent = 'Parar';
    VozJean.falar(el.dataset.bruto, {
      aoComecar: function (motor) {
        $('voz-motor').textContent = motor ? 'Voz: ' + motor : '';
        if (el.__resposta) { el.__resposta.vozComecou = Date.now() - el.__resposta.t0 - el.__resposta.esperou; mostrarTempos(el.__resposta); }
        if (conversaVoz.ativa) estadoVoz('Falando...', 'falando'); else Esfera.modo('falando');
        if (el.__dia) el.__dia.then(function (d) {
          if (d && el.classList.contains('falando')) CinemaJean.abrir(d, VozJean.paraVoz(el.dataset.bruto), { aoFechar: pararDeFalar });
        });
      },
      aoTerminar: function (info) {
        el.classList.remove('falando');
        if (info && info.interrompida) CinemaJean.fechar(false); else CinemaJean.terminar(conversaVoz.ativa ? 1500 : info && info.erro ? 12000 : 6000);
        if (!conversaVoz.ativa) Esfera.modo(estado.gerando ? 'pensando' : 'repouso');
        rotulo.textContent = 'Ouvir';
        if (aoTerminar) aoTerminar(info || {});
      },
    });
  }

  // Interruptor "Voz da Jean": lembrado neste aparelho (preferencia, nao dado).
  var vozAutomatica = false;
  try { vozAutomatica = localStorage.getItem('jean.vozAutomatica') === '1'; } catch (e) { /* sem armazenamento */ }
  function marcarVozAutomatica() {
    var b = $('voz-auto');
    b.setAttribute('aria-pressed', vozAutomatica ? 'true' : 'false');
    b.classList.toggle('ligado', vozAutomatica);
    b.title = vozAutomatica ? 'Voz da Jean ligada: respostas são lidas em voz alta' : 'Voz da Jean desligada';
  }
  $('voz-auto').addEventListener('click', function () {
    vozAutomatica = !vozAutomatica;
    try { localStorage.setItem('jean.vozAutomatica', vozAutomatica ? '1' : '0'); } catch (e) { /* nada */ }
    if (!vozAutomatica) VozJean.parar();
    VozJean.destravar();
    marcarVozAutomatica();
  });
  marcarVozAutomatica();
  document.addEventListener('pointerdown', function () { VozJean.destravar(); });

  // Erros do reconhecimento de voz do navegador, em portugues e com o que fazer.
  function erroDeEscuta(cod) {
    var msgs = {
      'not-allowed': 'O navegador bloqueou o microfone. Clique no cadeado ao lado do endereço do site e libere o microfone.',
      'service-not-allowed': 'O reconhecimento de voz deste navegador não está disponível (acontece no Brave e no Opera). Use o botão de gravar áudio, ou na conversa por voz escolha ouvir pelo Gemini (botão Microfone).',
      'network': 'O reconhecimento de voz deste navegador não está funcionando (acontece no Brave e no Opera, ou sem internet). Use o botão de gravar áudio, ou na conversa por voz escolha ouvir pelo Gemini (botão Microfone).',
      'audio-capture': 'O navegador não encontrou microfone. Confira se ele está conectado e escolhido (botão Microfone, na conversa por voz).',
      'language-not-supported': 'O reconhecimento de voz deste navegador não aceita português. Use o botão de gravar áudio.',
    };
    return msgs[cod] || 'O reconhecimento de voz falhou (' + cod + '). Use o botão de gravar áudio.';
  }
  var NAO_OUVI = 'Não ouvi nada. Confira qual microfone o navegador está usando (conversa por voz › botão Microfone) ou use o botão de gravar áudio.';

  // ---- Modo A: ditado (o texto aparece na caixa enquanto fala)
  // 19/12 (dono: o botao nao captava nem no PC nem no tablet): dois motores.
  //  - 'navegador': reconhecimento do proprio navegador, texto ao vivo. Usa SEMPRE o microfone
  //    padrao do sistema (nao da para escolher) e no tablet antigo nao recebia som.
  //  - 'gemini': grava com o microfone escolhido; ao tocar de novo, o Gemini escreve na caixa.
  //  Vai pelo Gemini quando ha microfone escolhido, quando o navegador nao tem ditado ou depois
  //  que o do navegador falhou uma vez neste aparelho (lembrado em jean.ditado).
  var ditado = null;
  var botaoDitado = $('ditado');
  botaoDitado.hidden = !(VozJean.temDitado || VozJean.temGravador);
  function motorDitado() {
    if (!VozJean.temDitado) return 'gemini';
    if (!VozJean.temGravador) return 'navegador';
    var salvo = ''; try { salvo = localStorage.getItem('jean.ditado') || ''; } catch (e) { /* nada */ }
    if (salvo === 'gemini' || VozJean.microfoneEscolhido()) return 'gemini';
    return 'navegador';
  }
  function ditadoAceso(sim, rotulo) {
    botaoDitado.classList.toggle('ouvindo', sim);
    botaoDitado.setAttribute('aria-label', sim ? (rotulo || 'Parar o ditado') : 'Ditar (falar e o texto aparece)');
  }
  function fimDoDitado() { ditado = null; ditadoAceso(false); devolverEscuta(); campo.focus(); }
  // A escuta pelo nome solta o microfone enquanto ditado, gravacao ou conversa por voz usam
  // (o tablet so aceita uma captura) e volta quando nenhum deles esta mais usando.
  function devolverEscuta() {
    setTimeout(function () { if (!ditado && !gravacao && !conversaVoz.ativa && !abrindoMic) EscutaJean.retomar(); }, 1500);
  }
  var abrindoMic = false;
  botaoDitado.addEventListener('click', function () {
    if (ditado) { ditado.parar(); return; }
    if (gravacao || estado.gerando) return;
    VozJean.parar();
    EscutaJean.liberar('ditado');
    if (motorDitado() === 'gemini') return ditarPeloGemini();
    var antes = campo.value.trim() ? campo.value.trim() + ' ' : '';
    var ouviuAlgo = false, errou = false, trocou = false;
    // Vigia (19/12, PC e tablet do dono): o ditado do navegador ficava aceso "ouvindo" sem
    // receber som e sem dar erro. 6 s sem nenhuma palavra: passa a gravar pelo Gemini na hora.
    var vigia = VozJean.temGravador ? setTimeout(function () {
      if (ouviuAlgo || !ditado) return;
      trocou = true;
      try { localStorage.setItem('jean.ditado', 'gemini'); } catch (e) { /* nada */ }
      var d = ditado; ditado = null; d.abortar();
      aviso('O ditado do navegador não estava recebendo o microfone. Agora estou gravando: fale de novo e toque no microfone para terminar (o Gemini escreve).');
      ditarPeloGemini();
    }, 6000) : null;
    ditado = VozJean.ouvir({
      continuo: true,
      aoTexto: function (t) { if (t) ouviuAlgo = true; campo.value = antes + t; ajustarCampo(); },
      aoErro: function (e) {
        errou = true; clearTimeout(vigia);
        if (trocou) return;
        // nao achou/abriu o microfone ou o servico: passa a ditar pelo Gemini neste aparelho
        if ((e === 'audio-capture' || e === 'network' || e === 'service-not-allowed' || e === 'language-not-supported') && VozJean.temGravador) { trocarDitadoParaGemini(); return; }
        aviso(erroDeEscuta(e));
      },
      aoFim: function () {
        clearTimeout(vigia);
        if (trocou) { if (!ditado) ditadoAceso(false); return; } // o Gemini assumiu
        if (!ouviuAlgo && !errou) { if (VozJean.temGravador) trocarDitadoParaGemini(); else aviso(NAO_OUVI); }
        fimDoDitado();
      },
    });
    if (ditado) ditadoAceso(true); else devolverEscuta();
  });
  function trocarDitadoParaGemini() {
    try { localStorage.setItem('jean.ditado', 'gemini'); } catch (e) { /* nada */ }
    aviso('O ditado do navegador não recebeu som do microfone. Agora o microfone grava e o Gemini escreve: toque nele de novo, fale e toque mais uma vez para terminar.');
  }

  var LIMITE_DITADO = 120; // 2 min
  async function ditarPeloGemini() {
    var g;
    abrindoMic = true;
    try { g = await VozJean.gravar(); }
    catch (e) {
      abrindoMic = false; devolverEscuta();
      aviso(e && e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere o microfone para este site e tente de novo.' : 'Não consegui abrir o microfone: ' + ((e && e.message) || 'erro desconhecido'));
      return;
    }
    abrindoMic = false;
    var antes = campo.value, maior = 0, laco = setInterval(function () {
      maior = Math.max(maior, g.nivel());
      campo.placeholder = 'Ouvindo ' + minutos(g.segundos()) + ' · toque para terminar';
      if (g.segundos() >= LIMITE_DITADO) ditado.parar();
    }, 200);
    var placeholder = campo.placeholder;
    ditadoAceso(true, 'Terminar o ditado');
    ditado = {
      parar: async function () {
        if (ditado && ditado.fechando) return;
        ditado.fechando = true;
        clearInterval(laco);
        var segundos = g.segundos();
        campo.placeholder = 'Escrevendo o que você falou...';
        botaoDitado.classList.add('pensando');
        var blob = await g.terminar();
        try {
          if (segundos < 1 || blob.size < 800) throw new Error('Fale um pouco mais antes de tocar de novo.');
          if (maior < 0.02) throw new Error('O microfone não mandou som nenhum. Confira qual microfone está escolhido (conversa por voz › Microfone).');
          var d = await api('/transcrever', { method: 'POST', headers: { 'content-type': (blob.type || 'audio/webm').split(';')[0] }, body: blob });
          var texto = (d.texto || '').trim();
          if (texto) { campo.value = (antes.trim() ? antes.trim() + ' ' : '') + texto; ajustarCampo(); }
        } catch (e) { aviso(erroDeRede(e)); }
        finally { botaoDitado.classList.remove('pensando'); campo.placeholder = placeholder; fimDoDitado(); }
      },
      cancelar: function () { clearInterval(laco); g.cancelar(); campo.placeholder = placeholder; fimDoDitado(); },
    };
  }

  // ---- Modo B: gravar audio (como nota de voz)
  var gravacao = null, lacoOnda = null, niveis = [];
  var LIMITE_GRAVACAO = 600; // 10 minutos
  var botaoGravar = $('gravar'), barraGravando = $('gravando'), onda = $('gravar-onda');
  botaoGravar.hidden = !VozJean.temGravador;
  function minutos(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function mostrarGravando(sim) { barraGravando.hidden = !sim; form.hidden = sim; }

  botaoGravar.addEventListener('click', async function () {
    if (gravacao || estado.gerando) return;
    VozJean.parar();
    if (ditado) { if (ditado.cancelar) ditado.cancelar(); else ditado.parar(); }
    EscutaJean.liberar('gravador de áudio');
    abrindoMic = true;
    try { gravacao = await VozJean.gravar(); abrindoMic = false; }
    catch (e) {
      abrindoMic = false; devolverEscuta();
      aviso(e && e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere o microfone para este site e tente de novo.' : 'Não foi possível gravar: ' + ((e && e.message) || 'erro desconhecido'));
      return;
    }
    niveis = [];
    barraGravando.classList.remove('pausado');
    mostrarGravando(true);
    desenharOnda();
  });

  function desenharOnda() {
    if (!gravacao) return;
    var s = gravacao.segundos();
    $('gravar-tempo').textContent = minutos(s);
    if (s >= LIMITE_GRAVACAO) { enviarGravacao(); return; }
    var dpr = window.devicePixelRatio || 1, w = onda.clientWidth, h = onda.clientHeight;
    if (onda.width !== Math.round(w * dpr)) { onda.width = Math.round(w * dpr); onda.height = Math.round(h * dpr); }
    var g = onda.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!gravacao.pausado()) { niveis.push(gravacao.nivel()); if (niveis.length > Math.floor(w / 4)) niveis.shift(); }
    g.fillStyle = getComputedStyle(document.body).getPropertyValue('--destaque') || '#c8322b';
    for (var i = 0; i < niveis.length; i++) {
      var alt = Math.max(2, niveis[i] * h);
      g.fillRect(w - (niveis.length - i) * 4, (h - alt) / 2, 2, alt);
    }
    lacoOnda = requestAnimationFrame(desenharOnda);
  }

  function pararGravacaoTela() { cancelAnimationFrame(lacoOnda); mostrarGravando(false); }

  $('gravar-cancelar').addEventListener('click', function () {
    if (!gravacao) return;
    gravacao.cancelar(); gravacao = null; pararGravacaoTela(); devolverEscuta(); campo.focus();
  });
  $('gravar-pausar').addEventListener('click', function () {
    if (!gravacao) return;
    if (gravacao.pausado()) gravacao.continuar(); else gravacao.pausar();
    barraGravando.classList.toggle('pausado', gravacao.pausado());
    $('gravar-pausar').setAttribute('aria-label', gravacao.pausado() ? 'Continuar gravação' : 'Pausar gravação');
  });
  $('gravar-enviar').addEventListener('click', enviarGravacao);

  async function enviarGravacao() {
    if (!gravacao) return;
    var g = gravacao; gravacao = null;
    var segundos = g.segundos();
    pararGravacaoTela();
    var blob = await g.terminar();
    devolverEscuta();
    if (segundos < 1 || blob.size < 800) { aviso('O áudio ficou curto demais. Segure um pouco mais e fale.'); return; }
    boasVindas.hidden = true;
    var b = bolha('usuario', '🎤 Áudio de ' + minutos(segundos) + ' · a Jean está ouvindo...', null, 'audio');
    b.classList.add('transcrevendo');
    descer();
    gerar({ conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina }, { blob: blob, segundos: segundos, bolha: b });
  }

  // ---- Conversa por voz (Modo A, maos livres): ouve -> envia na pausa -> fala -> ouve
  var conversaVoz = { ativa: false, escuta: null, silencio: null, ultimo: '' };
  var telaVoz = $('voz-conversa'), estadoDaVoz = '';
  // Como ouvir na conversa por voz: 'navegador' (texto ao vivo) ou 'gemini' (grava e o
  // Gemini transcreve; qualquer navegador, microfone escolhido). Lembrado no aparelho.
  var escutaPreferida = VozJean.temDitado ? 'navegador' : 'gemini';
  // 19/12: a escuta pelo nome usava esta mesma chave ('1'/'0'); só vale navegador/gemini.
  try { var salva = localStorage.getItem('jean.escuta'); if (salva === 'navegador' || salva === 'gemini') escutaPreferida = salva; } catch (e) { /* nada */ }
  if (!VozJean.temDitado) escutaPreferida = 'gemini';
  function ouvirPeloGemini() { return escutaPreferida === 'gemini' || conversaVoz.forcarGemini; }
  $('abrir-conversa-voz').hidden = !(VozJean.temDitado || VozJean.temGravador);
  function estadoVoz(texto, classe) {
    $('voz-estado').textContent = texto;
    estadoDaVoz = classe || '';
    if (!(classe === 'pensando' && VozJean.falando())) Esfera.modo(classe || 'repouso');
    $('voz-falar-agora').hidden = classe !== 'parado';
  }
  function escutarConversa() {
    if (!conversaVoz.ativa) return;
    Esfera.nivelEntrada(0);
    if (ouvirPeloGemini()) return escutarConversaPeloGemini();
    conversaVoz.ultimo = '';
    // Vigia (14/11, PC do dono): o reconhecimento do navegador pode ficar "ouvindo" sem
    // receber som nenhum, sem dar erro. Mede o microfone em paralelo: se ha voz e o
    // navegador nao escreve nada em 2,5 s, troca para o Gemini (e lembra a escolha).
    var vigia = { voz: 0, texto: false, inicio: Date.now(), medidor: null, vivo: true };
    VozJean.medirMicrofone(VozJean.microfoneEscolhido(), function (n) { Esfera.nivelEntrada(n); if (n > 0.15 && !vigia.voz) vigia.voz = Date.now(); })
      .then(function (m) { if (vigia.vivo) vigia.medidor = m; else m.parar(); }).catch(function () { /* sem medidor: segue sem vigia */ });
    function encerrarVigia() { vigia.vivo = false; clearInterval(vigia.laco); if (vigia.medidor) vigia.medidor.parar(); }
    vigia.laco = setInterval(function () {
      if (vigia.texto || !conversaVoz.escuta) return;
      if (vigia.voz && Date.now() - vigia.voz > 2500 && VozJean.temGravador) {
        encerrarVigia();
        escutaPreferida = 'gemini';
        try { localStorage.setItem('jean.escuta', 'gemini'); } catch (e) { /* nada */ }
        conversaVoz.trocou = true;
        conversaVoz.escuta.abortar();
      } else if (Date.now() - vigia.inicio > 10000) {
        encerrarVigia();
        conversaVoz.semNada = true;
        conversaVoz.escuta.abortar();
      }
    }, 300);
    $('voz-transcricao').textContent = '';
    estadoVoz('Ouvindo... pode falar.', 'ouvindo');
    conversaVoz.escuta = VozJean.ouvir({
      aoTexto: function (t) {
        if (t) vigia.texto = true;
        conversaVoz.ultimo = t;
        $('voz-transcricao').textContent = t;
        clearTimeout(conversaVoz.silencio);
        // Pausa de 1,3 s depois da ultima palavra = terminou de falar.
        if (t) conversaVoz.silencio = setTimeout(function () { if (conversaVoz.escuta) conversaVoz.escuta.parar(); }, 1300);
      },
      aoErro: function (e) {
        // Navegador sem o servico (Brave, Opera...): passa a ouvir pelo Gemini sozinho.
        if ((e === 'network' || e === 'service-not-allowed' || e === 'language-not-supported') && VozJean.temGravador) { conversaVoz.forcarGemini = true; conversaVoz.trocou = true; return; }
        estadoVoz(erroDeEscuta(e), 'parado'); conversaVoz.bloqueado = true;
      },
      aoFim: function (final) {
        encerrarVigia();
        conversaVoz.escuta = null;
        clearTimeout(conversaVoz.silencio);
        if (!conversaVoz.ativa) return;
        if (conversaVoz.trocou) { conversaVoz.trocou = false; $('voz-motor').textContent = 'O navegador não estava transcrevendo o seu microfone: agora ouço pelo Gemini (dá para mudar em Microfone).'; escutarConversa(); return; }
        if (conversaVoz.semNada) { conversaVoz.semNada = false; estadoVoz('O navegador não ouviu nada em 10 s. Toque em Microfone, confira a barra e escolha "Gemini".', 'parado'); return; }
        if (conversaVoz.bloqueado) return;
        var t = (final || conversaVoz.ultimo || '').trim();
        if (!t) { estadoVoz('Não ouvi nada. Confira o microfone (botão Microfone) e toque em "Falar agora".', 'parado'); return; }
        enviarFalaDaConversa(t);
      },
    });
    if (!conversaVoz.escuta) estadoVoz('Não foi possível abrir o microfone.', 'parado');
  }
  async function escutarConversaPeloGemini() {
    $('voz-transcricao').textContent = '';
    estadoVoz('Ouvindo... pode falar (o Gemini transcreve quando você parar).', 'ouvindo');
    var escuta;
    try {
      escuta = await VozJean.escutarPeloGemini({
        aoNivel: function (n) { Esfera.nivelEntrada(n); },
        aoComecarFala: function () { $('voz-transcricao').textContent = '(ouvindo você...)'; },
        aoParar: function () { Esfera.nivelEntrada(0); etapaVoz('Transcrevendo'); estadoVoz('Transcrevendo...', 'pensando'); },
        aoFim: function (blob, segundos) {
          conversaVoz.escuta = null;
          Esfera.nivelEntrada(0);
          if (!conversaVoz.ativa) return;
          if (!blob) { estadoVoz('Não ouvi nada. Confira o microfone (botão Microfone) e toque em "Falar agora".', 'parado'); return; }
          enviarAudioDaConversa(blob, segundos);
        },
      });
    } catch (e) {
      estadoVoz(e && e.name === 'NotAllowedError' ? erroDeEscuta('not-allowed') : 'Não foi possível abrir o microfone: ' + ((e && e.message) || 'erro'), 'parado');
      return;
    }
    if (!conversaVoz.ativa) { escuta.abortar(); return; }
    conversaVoz.escuta = escuta;
  }

  async function enviarAudioDaConversa(blob, segundos) {
    boasVindas.hidden = true;
    var b = bolha('usuario', '🎤 Áudio de ' + minutos(segundos) + ' · a Jean está ouvindo...', null, 'audio');
    b.classList.add('transcrevendo');
    descer();
    var r = await esperarResposta(gerar.bind(null, { conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina }, { blob: blob, segundos: segundos, bolha: b }));
    $('voz-transcricao').textContent = b.classList.contains('transcrevendo') ? '' : b.querySelector('.balao').textContent;
    responderNaConversa(r);
  }

  // "Pensando... N s" enquanto a resposta nao chega.
  async function esperarResposta(pedir) {
    estadoVoz((conversaVoz.etapa || 'Pensando') + '...', 'pensando');
    var t0 = Date.now();
    var contador = setInterval(function () {
      if (estadoDaVoz === 'pensando') $('voz-estado').textContent = (conversaVoz.etapa || 'Pensando') + '... ' + Math.round((Date.now() - (conversaVoz.etapaDesde || t0)) / 1000) + ' s';
    }, 500);
    $('voz-tempos').textContent = '';
    var r;
    try { r = await pedir(); }
    catch (e) { r = { falha: (e && e.message) || 'erro inesperado' }; }
    finally { clearInterval(contador); }
    r.t0 = t0; r.esperou = Date.now() - t0;
    return r;
  }

  function responderNaConversa(r) {
    if (!conversaVoz.ativa) return;
    if (!r || r.falha || !r.bruto) { estadoVoz(r && r.falha ? 'Algo falhou: ' + r.falha : 'A Jean não respondeu.', 'parado'); return; }
    // A voz demora um pouco para chegar: "Preparando a voz" ate o primeiro som.
    estadoVoz('Preparando a voz...', 'pensando');
    var tVoz = Date.now();
    var contaVoz = setInterval(function () {
      if (!conversaVoz.ativa || estadoDaVoz !== 'pensando') { clearInterval(contaVoz); return; }
      $('voz-estado').textContent = 'Preparando a voz... ' + Math.round((Date.now() - tVoz) / 1000) + ' s';
    }, 500);
    r.el.__resposta = r;
    mostrarTempos(r);
    falarMensagem(r.el, function (info) {
      if (!conversaVoz.ativa) return;
      if (info && info.erro) { estadoVoz('Sem voz neste navegador. A resposta está na tela.', 'parado'); return; }
      escutarConversa();
    });
  }

  // Tempos da ultima volta, para medir onde demora (pedido do dono em 14/11).
  function seg(ms) { return (ms / 1000).toFixed(1).replace('.', ',') + ' s'; }
  function mostrarTempos(r) {
    var t = r.tempos || {}, partes = [];
    if (t.transcricao) partes.push('transcrição ' + seg(t.transcricao));
    if (t.primeira_palavra) partes.push('1ª palavra ' + seg(t.primeira_palavra));
    if (t.resposta) partes.push('resposta completa ' + seg(t.resposta));
    if (r.vozComecou) partes.push('voz começou ' + seg(r.vozComecou) + ' depois');
    partes.push('total ' + seg((r.vozComecou || 0) + r.esperou));
    if (t.ferramentas && t.ferramentas.length) partes.push('consultou ' + t.ferramentas.join(', '));
    $('voz-tempos').textContent = 'Tempos: ' + partes.join(' · ');
  }

  async function enviarFalaDaConversa(t) {
    boasVindas.hidden = true;
    bolha('usuario', t);
    descer();
    var r = await esperarResposta(gerar.bind(null, { texto: t, conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina }));
    responderNaConversa(r);
  }

  function abrirConversaVoz() {
    VozJean.destravar();
    VozJean.parar();
    if (ditado) { if (ditado.cancelar) ditado.cancelar(); else ditado.parar(); }
    EscutaJean.liberar('conversa por voz');
    conversaVoz.ativa = true; conversaVoz.bloqueado = false; conversaVoz.trocou = false;
    $('voz-motor').textContent = '';
    telaVoz.hidden = false;
    $('principal').classList.add('em-voz');
    form.hidden = true;
    descer();
    escutarConversa();
  }
  function encerrarConversaVoz() {
    if (!conversaVoz.ativa) return;
    conversaVoz.ativa = false;
    clearTimeout(conversaVoz.silencio);
    if (conversaVoz.escuta) { conversaVoz.escuta.abortar(); conversaVoz.escuta = null; }
    VozJean.parar();
    devolverEscuta();
    // pergunta antes de "fechar" se a conversa deve ficar salva (fala e mostra os botões)
    if (perguntarSeSalva()) falarLembrete('Quer que eu salve esta conversa para voltar nela depois?', function () {});
    telaVoz.hidden = true;
    $('principal').classList.remove('em-voz');
    form.hidden = false;
    ajustarCampo(); // a caixa foi medida escondida: refaz a altura
    Esfera.nivelEntrada(0);
    Esfera.modo(estado.gerando ? 'pensando' : 'repouso');
    descer();
  }
  // ---- Salvar ou não a conversa por voz (20/12, pedido do dono)
  function perguntarSeSalva() {
    var mostrar = !!(estado.atual && estado.atual.nao_salva && !conversaVoz.ativa && !estado.gerando && !document.body.classList.contains('modo-visitante'));
    $('salvar-conversa').hidden = !mostrar;
    if (mostrar) descer();
    return mostrar;
  }
  $('salvar-conversa-sim').addEventListener('click', async function () {
    if (!estado.atual) return;
    try {
      await api('/conversas/' + estado.atual.id, { method: 'PATCH', body: JSON.stringify({ salvar: true }) });
      estado.atual.nao_salva = false;
      $('salvar-conversa').hidden = true;
      carregarLista();
    } catch (e) { aviso(erroDeRede(e)); }
  });
  $('nao-salvar-conversa').addEventListener('click', async function () {
    if (!estado.atual) return;
    VozJean.parar();
    try {
      await api('/conversas/' + estado.atual.id, { method: 'DELETE' });
      $('salvar-conversa').hidden = true;
      novaConversa();
    } catch (e) { aviso(erroDeRede(e)); }
  });

  $('abrir-conversa-voz').addEventListener('click', abrirConversaVoz);
  $('voz-encerrar').addEventListener('click', encerrarConversaVoz);
  $('voz-falar-agora').addEventListener('click', function () { conversaVoz.bloqueado = false; escutarConversa(); });

  // ---- Janela "Microfone": escolher, testar o volume e como ouvir
  var medidor = null, janelaMic = $('janela-microfone');
  async function abrirJanelaMicrofone() {
    // Pausa a escuta enquanto a janela esta aberta (os dois brigariam pelo microfone).
    if (conversaVoz.escuta) { conversaVoz.escuta.abortar(); conversaVoz.escuta = null; }
    estadoVoz('Pausado enquanto você confere o microfone.', 'parado');
    janelaMic.querySelectorAll('input[name=escuta]').forEach(function (r) {
      r.checked = r.value === escutaPreferida;
      r.disabled = r.value === 'navegador' && !VozJean.temDitado;
    });
    janelaMic.showModal();
    await trocarMedidor(VozJean.microfoneEscolhido());
    var lista = await VozJean.listarMicrofones().catch(function () { return []; });
    var sel = $('mic-lista'), atual = VozJean.microfoneEscolhido();
    sel.innerHTML = '<option value="">Padrão do sistema</option>' + lista.filter(function (m) { return m.id && m.id !== 'default'; })
      .map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === atual ? ' selected' : '') + '>' + esc(m.nome) + '</option>'; }).join('');
  }
  async function trocarMedidor(id) {
    if (medidor) { medidor.parar(); medidor = null; }
    try {
      medidor = await VozJean.medirMicrofone(id, function (n) { $('mic-nivel').style.width = Math.round(n * 100) + '%'; });
      $('mic-dica').textContent = 'Fale alguma coisa: a barra acima deve se mexer. Se não mexer, escolha outro microfone.';
    } catch (e) {
      $('mic-dica').textContent = e && e.name === 'NotAllowedError' ? erroDeEscuta('not-allowed') : 'Não foi possível abrir este microfone.';
    }
  }
  $('mic-lista').addEventListener('change', function () { VozJean.escolherMicrofone(this.value); trocarMedidor(this.value); });
  janelaMic.querySelectorAll('input[name=escuta]').forEach(function (r) {
    r.addEventListener('change', function () {
      escutaPreferida = r.value; conversaVoz.forcarGemini = false;
      try { localStorage.setItem('jean.escuta', escutaPreferida); } catch (e) { /* nada */ }
    });
  });
  janelaMic.addEventListener('close', function () { if (medidor) { medidor.parar(); medidor = null; } $('mic-nivel').style.width = '0'; });
  $('voz-microfone').addEventListener('click', abrirJanelaMicrofone);

  // ---------------------------------------------------------------- propostas (cartões)
  var ROTULO_ESTADO = { confirmada: 'Feito', recusada: 'Recusada' };
  function cartaoAcao(bolhaEl, a) {
    var corpo = bolhaEl.querySelector('.corpo');
    var c = corpo.querySelector('.proposta[data-id="' + a.id + '"]') || document.createElement('div');
    c.className = 'proposta proposta-' + a.estado;
    c.dataset.id = a.id;
    // 29/12: cartão do escudo (li conteúdo de fora), "Sempre pode" e feito sozinha
    var rotulo = a.estado === 'pendente' ? (a.escudo ? '🛡️ Confirme antes' : 'Proposta da Jean')
      : a.estado === 'confirmada' && a.automatica ? 'Feito sozinha (Sempre pode)' : ROTULO_ESTADO[a.estado] || a.estado;
    c.innerHTML = '<div class="proposta-texto"><span class="proposta-rotulo">' + rotulo + '</span><span></span></div>' +
      (a.estado === 'pendente' && a.so_telegram
        ? '<p class="proposta-aviso">Sugestão de visitante: só o Matheus aprova, pelo Telegram.</p>'
        : a.estado === 'pendente'
        ? (a.escudo ? '<p class="proposta-aviso">Nesta resposta eu li conteúdo de fora (internet, agenda, foto ou mensagem encaminhada), então pergunto antes de fazer.</p>' : '') +
          '<div class="proposta-botoes"><button type="button" class="secundario" data-decidir="recusar">Recusar</button>' +
          (a.pode_sempre ? '<button type="button" class="secundario" data-decidir="sempre" title="Confirma este e, da próxima vez, faço este tipo sem perguntar. Dá para desfazer em Pulso › Ajustes.">Sempre pode</button>' : '') +
          '<button type="button" class="primario" data-decidir="confirmar">Confirmar</button></div>'
        : '') + '<p class="erro" data-erro hidden></p>';
    c.querySelector('.proposta-texto span:last-child').textContent = a.resumo;
    if (a.ferramenta === 'propor_missao' && a.estado === 'confirmada') {
      c.insertAdjacentHTML('beforeend', '<div class="proposta-botoes"><button type="button" class="secundario" data-ver-missoes>Acompanhar em Pulso › Missões</button></div>');
    }
    if (!c.parentNode) corpo.insertBefore(c, corpo.querySelector('.acoes'));
  }

  msgs.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-ver-missoes]')) abrirAba('missoes');
  });
  msgs.addEventListener('click', async function (ev) {
    var b = ev.target.closest('[data-decidir]');
    if (!b) return;
    var c = b.closest('.proposta');
    c.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
    try {
      var r = await api('/acoes/' + c.dataset.id, { method: 'POST', body: JSON.stringify({ decisao: b.dataset.decidir }) });
      cartaoAcao(c.closest('.msg'), r.acao);
      if (b.dataset.decidir === 'sempre') seg.dados = null;
      if (!painel.hidden) carregarPainel();
      if (r.acao.ferramenta === 'propor_missao' || r.acao.missao_id) carregarMissoes();
    } catch (e) {
      c.querySelectorAll('button').forEach(function (x) { x.disabled = false; });
      mostrarErro(c, erroDeRede(e));
    }
  });

  // ---------------------------------------------------------------- pulso do Lab Hub
  var painel = $('painel'), veuPainel = $('veu-painel'), corpoPainel = $('painel-corpo');
  var abaAtual = 'projetos', dadosPainel = null;
  // 22/12 (dono): "Ajustes" saiu da aba Agenda (Modo painel, Chamar pelo nome, Telegram, Casa)
  function ehAgenda() { return abaAtual === 'agenda' || abaAtual === 'ajustes'; }
  var FASE = { beta: 'Beta', pronto: 'Pronto para migrar', migrado: 'Migrado', 'no ar': 'No ar' };
  var TIPO = { fato: 'Fato', preferencia: 'Preferência', decisao: 'Decisão', regra: 'Regra' };

  function abrirPainel(abrir) {
    painel.hidden = !abrir;
    veuPainel.hidden = !abrir;
    if (abrir) { carregarPainel(); $('fechar-painel').focus(); }
  }
  $('abrir-painel').addEventListener('click', function () { abrirPainel(true); });
  $('fechar-painel').addEventListener('click', function () { abrirPainel(false); });
  veuPainel.addEventListener('click', function () { abrirPainel(false); });

  painel.querySelectorAll('[data-aba]').forEach(function (b) {
    b.addEventListener('click', function () {
      abaAtual = b.dataset.aba;
      painel.querySelectorAll('[data-aba]').forEach(function (x) {
        x.classList.toggle('ativa', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false');
      });
      if (ehAgenda()) { LembretesJean.atualizar(); carregarTelegram(); carregarCasa(); carregarListas(); }
      if (abaAtual === 'monitor') return carregarMonitor();
      if (abaAtual === 'dia') { desenharDia(); return carregarDia(); }
      desenharPainel();
    });
  });

  async function carregarPainel() {
    if (ehAgenda()) { carregarTelegram(); desenharAgenda(); return LembretesJean.atualizar(); }
    if (abaAtual === 'dia') { desenharDia(); return carregarDia(); }
    if (abaAtual === 'missoes') { desenharMissoes(); return carregarMissoes(); }
    if (abaAtual === 'monitor') return carregarMonitor();
    if (!dadosPainel) corpoPainel.innerHTML = '<p class="vazio-lateral">Carregando...</p>';
    try { dadosPainel = await api('/painel'); desenharPainel(); }
    catch (e) {
      if (/^Modo visitante/.test(e.message || '')) { marcarVisitante(true); corpoPainel.innerHTML = '<p class="vazio-lateral">👤 ' + esc(e.message) + '</p>'; return; }
      corpoPainel.innerHTML = '<p class="vazio-lateral">Não foi possível carregar. <button type="button" class="link" data-recarregar-painel>Tentar de novo</button></p>';
    }
  }

  // Data no horario de Brasilia (o banco guarda em UTC: a noite, a data em texto adiantava um dia).
  function data(iso) { return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : ''; }
  var lixeira = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

  function desenharPainel() {
    if (ehAgenda()) return desenharAgenda();
    if (abaAtual === 'dia') return desenharDia();
    if (abaAtual === 'missoes') return desenharMissoes();
    if (abaAtual === 'monitor') return desenharMonitor();
    if (!dadosPainel) return;
    if (abaAtual === 'memorias') {
      var ms = dadosPainel.memorias, cad = dadosPainel.caderno || [];
      // 21/12: caderno de ideias (ideias soltas, sem projeto, até o dono pedir para organizar)
      var caderno = '<section class="projeto"><div class="projeto-topo"><h3>Caderno de ideias</h3><span class="fase">' + cad.length + ' ideia' + (cad.length === 1 ? '' : 's') + '</span></div>' +
        '<p class="painel-dica">Diga "Jean, anota: ..." e a ideia cai aqui, sem projeto. Para distribuir nos projetos: "Jean, organiza o caderno" (ela propõe, você confirma).</p>' +
        (cad.length ? cad.map(function (c) {
          return '<div class="linha"><div class="linha-texto"><span class="etiqueta">' + esc(data(c.criada_em)) + '</span> ' + esc(c.texto) + '</div>' +
            '<button type="button" class="icone pequeno" data-apagar="caderno" data-id="' + c.id + '" aria-label="Apagar ideia">' + lixeira + '</button></div>';
        }).join('') : '<p class="painel-vazio">Nenhuma ideia anotada.</p>') + '</section>';
      corpoPainel.innerHTML = caderno + (ms.length
        ? '<p class="painel-dica">O que a Jean lembra entre conversas. Para guardar algo novo, peça a ela: "Jean, lembre que...".</p>' +
          ms.map(function (m) {
            return '<div class="linha"><div class="linha-texto"><span class="etiqueta">' + esc(TIPO[m.tipo] || m.tipo) + '</span>' +
              (m.projeto_slug ? '<span class="etiqueta">' + esc(m.projeto_slug) + '</span>' : '') + ' ' + esc(m.texto) + '</div>' +
              '<button type="button" class="icone pequeno" data-apagar="memorias" data-id="' + m.id + '" aria-label="Apagar memória">' + lixeira + '</button></div>';
          }).join('')
        : '<p class="vazio-lateral">A Jean ainda não guardou nenhuma memória. Diga, por exemplo: "Jean, lembre que eu prefiro respostas curtas".</p>');
      return;
    }
    corpoPainel.innerHTML = dadosPainel.projetos.map(function (p) {
      var abertas = p.tarefas.filter(function (t) { return t.estado === 'aberta'; });
      var feitas = p.tarefas.filter(function (t) { return t.estado === 'feita'; });
      var link = p.slug === 'hub' ? '/' : (p.endereco || '/projetos/' + encodeURIComponent(p.slug) + '/');
      var tarefa = function (t) {
        // Botao com nome, e nao caixinha: em 14/11 o dono marcou a caixinha achando que era
        // "aprovar" e a tarefa foi dada como feita.
        var feita = t.estado === 'feita';
        return '<div class="linha"><div class="tarefa' + (feita ? ' feita' : '') + '"><span>' + esc(t.titulo) +
          (t.detalhe ? '<small>' + esc(t.detalhe) + '</small>' : '') + '</span></div>' +
          '<button type="button" class="mini" data-tarefa="' + t.id + '" data-estado="' + (feita ? 'aberta' : 'feita') + '">' +
          (feita ? 'Reabrir' : 'Concluir') + '</button>' +
          '<button type="button" class="icone pequeno" data-apagar="tarefas" data-id="' + t.id + '" aria-label="Excluir tarefa">' + lixeira + '</button></div>';
      };
      return '<section class="projeto">' +
        '<div class="projeto-topo"><h3>' + esc(p.titulo) + '</h3><span class="fase">' + esc(FASE[p.fase] || p.fase) + '</span></div>' +
        (p.proximo ? '<p class="projeto-proximo"><strong>Próximo passo:</strong> ' + esc(p.proximo.replace(/\n+/g, ' ').slice(0, 220)) + (p.proximo.length > 220 ? '...' : '') + '</p>' : '') +
        '<h4>Tarefas abertas (' + abertas.length + ')</h4>' +
        (abertas.length ? abertas.map(tarefa).join('') : '<p class="painel-vazio">Nenhuma. Peça à Jean: "crie uma tarefa aqui para..."</p>') +
        (feitas.length ? '<details><summary>' + feitas.length + ' feita' + (feitas.length > 1 ? 's' : '') + '</summary>' + feitas.map(tarefa).join('') + '</details>' : '') +
        (p.notas.length ? '<h4>Notas</h4>' + p.notas.map(function (n) {
          return '<div class="linha"><div class="linha-texto"><span class="data">' + data(n.criada_em) + '</span> ' + esc(n.texto) + '</div>' +
            '<button type="button" class="icone pequeno" data-apagar="notas" data-id="' + n.id + '" aria-label="Excluir nota">' + lixeira + '</button></div>';
        }).join('') : '') +
        ((abertas.length || p.notas.length)
          ? '<button type="button" class="copiar-claude" data-copiar-claude="' + esc(p.slug) + '">Copiar para o Claude</button>' : '') +
        '<a class="projeto-abrir" href="' + esc(link) + '" target="_blank" rel="noopener">Abrir ' + esc(p.slug === 'hub' ? 'o hub' : p.titulo) + ' →</a>' +
        '</section>';
    }).join('');
  }

  corpoPainel.addEventListener('click', async function (ev) {
    var b = ev.target.closest('[data-tarefa]');
    if (!b) return;
    b.disabled = true;
    try { await api('/tarefas/' + b.dataset.tarefa, { method: 'PATCH', body: JSON.stringify({ estado: b.dataset.estado }) }); await carregarPainel(); }
    catch (e) { b.disabled = false; alertaPainel(erroDeRede(e)); }
  });

  // "Copiar para o Claude" (opcao A, escolhida pelo dono em 14/11): o Claude Code nao enxerga
  // o banco da Jean, entao o dono leva as tarefas colando este texto na conversa do projeto.
  // Comeca com a etiqueta do projeto ([Cyberidle], [Hub]), como combinado no CLAUDE.md.
  function textoParaClaude(p) {
    var abertas = p.tarefas.filter(function (t) { return t.estado === 'aberta'; });
    var hoje = new Date().toLocaleDateString('pt-BR');
    var etiqueta = p.slug === 'hub' ? '[Hub]' : '[' + p.titulo + ']';
    var linhas = [etiqueta + ' Tarefas e notas que a Jean registrou para este projeto (copiado em ' + hoje + '):', ''];
    if (abertas.length) {
      linhas.push('Tarefas abertas:');
      abertas.forEach(function (t) { linhas.push('- ' + t.titulo + (t.detalhe ? ' (' + t.detalhe.replace(/\s+/g, ' ') + ')' : '') + ' [Jean, tarefa ' + t.id + ', ' + data(t.criada_em) + ']'); });
      linhas.push('');
    }
    if (p.notas.length) {
      linhas.push('Notas:');
      p.notas.forEach(function (n) { linhas.push('- (' + data(n.criada_em) + ') ' + n.texto.replace(/\s+/g, ' ')); });
      linhas.push('');
    }
    linhas.push('Registre isso na ficha do projeto e me diga por onde começar.');
    return linhas.join('\n');
  }

  corpoPainel.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-copiar-claude]');
    if (!b || !dadosPainel) return;
    var p = dadosPainel.projetos.find(function (x) { return x.slug === b.dataset.copiarClaude; });
    var texto = textoParaClaude(p);
    var volta = b.textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(texto) : Promise.reject())
      .then(function () { b.textContent = 'Copiado. Cole no Claude Code'; setTimeout(function () { b.textContent = volta; }, 2500); })
      .catch(function () {
        // Navegador sem acesso a area de copia (ex.: aberto dentro de outro app): mostra o texto.
        $('copiar-texto').value = texto;
        $('janela-copiar').showModal();
        $('copiar-texto').select();
      });
  });

  var apagarPendente = null;
  var NOME_APAGAR = { tarefas: 'tarefa', notas: 'nota', memorias: 'memória', lembretes: 'lembrete', caderno: 'ideia' };
  corpoPainel.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-recarregar-painel]')) return carregarPainel();
    if (ev.target.closest('[data-desconectar-agenda]')) {
      apagarPendente = { tipo: 'agenda' };
      $('confirmar-titulo').textContent = 'Desconectar a Agenda Google?';
      $('confirmar-texto').textContent = 'A Jean deixa de ver a sua agenda e de avisar dos compromissos. O acesso também é revogado na sua conta Google. Dá para conectar de novo quando quiser.';
      $('confirmar-sim').textContent = 'Desconectar';
      mostrarErro($('janela-confirmar'), '');
      $('janela-confirmar').showModal();
      return;
    }
    var b = ev.target.closest('[data-apagar]');
    if (!b) return;
    $('confirmar-sim').textContent = 'Excluir';
    apagarPendente = { tipo: b.dataset.apagar, id: b.dataset.id };
    var linha = b.closest('.linha');
    $('confirmar-titulo').textContent = 'Excluir ' + NOME_APAGAR[apagarPendente.tipo] + '?';
    $('confirmar-texto').textContent = '"' + linha.textContent.trim().slice(0, 160) + '" será apagada. Não dá para desfazer.';
    mostrarErro($('janela-confirmar'), '');
    $('janela-confirmar').showModal();
  });
  $('confirmar-sim').addEventListener('click', async function () {
    var j = $('janela-confirmar');
    try {
      if (apagarPendente.tipo === 'missao-cancelar') await api('/missoes/' + apagarPendente.id + '/cancelar', { method: 'POST', body: '{}' });
      else if (apagarPendente.tipo === 'missao-excluir') await api('/missoes/' + apagarPendente.id, { method: 'DELETE' });
      else if (apagarPendente.tipo === 'rotinas') { await api('/rotinas/' + apagarPendente.id, { method: 'DELETE' }); await LembretesJean.atualizarMeus(); }
      else if (apagarPendente.tipo === 'telegram') { await api('/telegram', { method: 'DELETE' }); tg.dados = null; }
      else if (apagarPendente.tipo === 'presenca-casa') { await api('/casa/presenca', { method: 'PATCH', body: JSON.stringify({ esquecer_casa: true }) }); casa.dados = null; carregarCasa(); }
      else await api(apagarPendente.tipo === 'agenda' ? '/agenda' : '/' + apagarPendente.tipo + (apagarPendente.id ? '/' + apagarPendente.id : ''), { method: 'DELETE' });
      if (/^dia-a-dia/.test(apagarPendente.tipo)) { j.close(); return carregarDia(); }
      if (apagarPendente.tipo === 'casa/cenas') { j.close(); casa.dados = null; return carregarCasa(); }
      j.close();
      await carregarPainel();
    } catch (e) { mostrarErro(j, erroDeRede(e)); }
  });
  // ---- Aba "Missões" (15/12/2026): a Jean trabalhando em etapas (servidor: missoes.js).
  // Enquanto esta página está aberta, ela mesma avança as missões, uma etapa por pedido.
  // Com a página fechada, quem avança é o despertador da Cloudflare (19/12, projetos/jean/despertador.js).
  var missoes = null, missaoErro = '', motorRodando = false, missaoTrabalhando = null, reTentar = null;
  var ESTADO_MISSAO = { planejando: 'Planejando', andamento: 'Em andamento', esperando: 'Esperando o seu OK', concluida: 'Concluída', cancelada: 'Cancelada', erro: 'Parada com erro' };
  var MARCA_ETAPA = { pendente: '○', esperando: '⏸', feita: '✓', pulada: '–' };
  var ativaMissao = function (m) { return m.estado === 'planejando' || m.estado === 'andamento' || m.estado === 'esperando'; };
  var naVez = function (m) { return (m.estado === 'planejando' || m.estado === 'andamento') && (!m.proxima_em || new Date(m.proxima_em) <= new Date()); };

  function abrirAba(aba) {
    abaAtual = aba;
    painel.querySelectorAll('[data-aba]').forEach(function (x) { var a = x.dataset.aba === aba; x.classList.toggle('ativa', a); x.setAttribute('aria-selected', a ? 'true' : 'false'); });
    if (painel.hidden) abrirPainel(true); else carregarPainel();
  }

  async function buscarMissoes() {
    try { missoes = (await api('/missoes')).missoes; missaoErro = ''; anunciarMissoes(); }
    catch (e) { missaoErro = erroDeRede(e); }
    marcarSelos();
    if (abaAtual === 'missoes' && !painel.hidden) desenharMissoes();
  }
  async function carregarMissoes() {
    await buscarMissoes();
    if (missoes && missoes.some(naVez)) motorMissoes();
    else agendarRetentativa();
  }

  async function motorMissoes() {
    if (motorRodando) return;
    motorRodando = true;
    try {
      // No máximo 20 etapas seguidas por vez nesta tela (trava contra laço).
      for (var i = 0; i < 20 && missoes && missoes.some(naVez); i++) {
        missaoTrabalhando = missoes.filter(naVez)[0].id;
        if (abaAtual === 'missoes' && !painel.hidden) desenharMissoes();
        var r = await api('/missoes/avancar', { method: 'POST', body: JSON.stringify({ missao_id: missaoTrabalhando }) });
        missaoTrabalhando = null;
        await buscarMissoes();
        if (!r.trabalhou) break;
      }
    } catch (e) { missaoErro = erroDeRede(e); }
    motorRodando = false; missaoTrabalhando = null;
    if (abaAtual === 'missoes' && !painel.hidden) desenharMissoes();
    agendarRetentativa();
  }

  // Missão esperando a cota/erro passar: tenta de novo na hora marcada, se a página seguir aberta.
  function agendarRetentativa() {
    clearTimeout(reTentar);
    if (!missoes) return;
    var horas = missoes.filter(function (m) { return (m.estado === 'planejando' || m.estado === 'andamento') && m.proxima_em; })
      .map(function (m) { return new Date(m.proxima_em).getTime(); });
    if (!horas.length) return;
    var espera = Math.min.apply(null, horas) - Date.now() + 2000;
    reTentar = setTimeout(carregarMissoes, Math.min(Math.max(espera, 5000), 30 * 60 * 1000));
  }

  // 17/12 (pedido do dono): a Jean FALA quando uma missão pede o OK, termina ou para com
  // erro, e deixa o cartão na tela. Cada situação é avisada uma vez neste aparelho; na
  // primeira vez que a tela abre, o que já existia fica marcado sem falar.
  function anunciarMissoes() {
    if (embutido || !missoes) return; // no painel por cima de outra página, quem avisa é a página da Jean
    var CHAVE = 'jean.missoesAvisadas', vistos = null;
    try { vistos = JSON.parse(localStorage.getItem(CHAVE)); } catch (e) { /* nada */ }
    var primeira = !vistos; vistos = vistos || {};
    var nome = nomeDoDono ? nomeDoDono + ', ' : '';
    missoes.forEach(function (m) {
      var pend = m.acoes.filter(function (a) { return a.estado === 'pendente'; });
      var chave = null, av = null;
      if (m.estado === 'esperando' && pend.length) {
        chave = m.id + '|esperando|' + pend.map(function (a) { return a.id; }).join(',');
        av = { rotulo: 'Missão esperando o seu OK', detalhe: pend.length === 1 ? pend[0].resumo : pend.length + ' propostas para confirmar',
          fala: nome + 'a missão ' + m.titulo + ' precisa do seu OK em ' + (pend.length === 1 ? 'uma proposta' : pend.length + ' propostas') + '. Está no Pulso, em Missões.' };
      } else if (m.estado === 'concluida') {
        chave = m.id + '|concluida';
        av = { rotulo: 'Missão concluída', detalhe: 'O resultado está no Pulso › Missões.',
          fala: nome + 'terminei a missão ' + m.titulo + '. O resultado está no Pulso, em Missões.' };
      } else if (m.estado === 'erro') {
        chave = m.id + '|erro|' + (m.atualizada_em || '');
        av = { rotulo: 'Missão parada', detalhe: m.erro || 'Parou com erro.',
          fala: nome + 'a missão ' + m.titulo + ' parou com um erro. Dá para tentar de novo no Pulso, em Missões.' };
      }
      if (!chave || vistos[chave]) return;
      vistos[chave] = Date.now();
      if (!primeira) LembretesJean.aviso(Object.assign({ tipo: 'missao', titulo: m.titulo, missao_id: m.id }, av));
    });
    var limite = Date.now() - 30 * 864e5;
    Object.keys(vistos).forEach(function (k) { if (vistos[k] < limite) delete vistos[k]; });
    try { localStorage.setItem(CHAVE, JSON.stringify(vistos)); } catch (e) { /* nada */ }
  }

  function marcarSelos() {
    var n = (missoes || []).filter(function (m) { return m.estado === 'esperando'; }).length;
    $('selo-missoes').hidden = !n; $('selo-missoes').textContent = n;
    $('ponto-missoes').hidden = !n;
  }

  function hora(iso) { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); }

  function cartaoMissao(m) {
    var trabalhando = missaoTrabalhando === m.id;
    var etapas = m.etapas.map(function (e) {
      return '<li class="etapa etapa-' + e.estado + '"><span class="etapa-marca" aria-hidden="true">' + (MARCA_ETAPA[e.estado] || '○') + '</span><div>' +
        esc(e.descricao) + (e.resultado ? '<details><summary>Resultado</summary><div class="md">' + TextoJean.paraHtml(e.resultado) + '</div></details>' : '') + '</div></li>';
    }).join('');
    var pendentes = m.acoes.filter(function (a) { return a.estado === 'pendente'; });
    var cartoes = pendentes.map(function (a) {
      return '<div class="proposta proposta-pendente" data-acao-missao="' + a.id + '"><div class="proposta-texto"><span class="proposta-rotulo">Proposta da Jean</span><span>' + esc(a.resumo) + '</span></div>' +
        '<div class="proposta-botoes"><button type="button" class="secundario" data-decidir-missao="recusar">Recusar</button><button type="button" class="primario" data-decidir-missao="confirmar">Confirmar</button></div></div>';
    }).join('');
    var aviso = '';
    if (trabalhando) aviso = '<p class="missao-trabalhando">' + (m.estado === 'planejando' ? 'Montando o plano...' : 'Trabalhando na próxima etapa...') + '</p>';
    else if (m.erro) aviso = '<p class="erro">' + esc(m.erro) + '</p>';
    else if (naVez(m) === false && (m.estado === 'andamento' || m.estado === 'planejando') && m.proxima_em) aviso = '<p class="painel-dica">Continua às ' + hora(m.proxima_em) + '.</p>';
    var botoes = [];
    if (m.estado === 'erro') botoes.push('<button type="button" class="mini" data-missao-retomar="' + m.id + '">Tentar de novo</button>');
    if (ativaMissao(m) || m.estado === 'erro') botoes.push('<button type="button" class="mini" data-missao-cancelar="' + m.id + '">Cancelar</button>');
    else botoes.push('<button type="button" class="icone pequeno" data-missao-excluir="' + m.id + '" aria-label="Excluir missão">' + lixeira + '</button>');
    return '<section class="projeto missao missao-' + m.estado + '" data-missao="' + m.id + '">' +
      '<div class="projeto-topo"><h3>' + esc(m.titulo) + '</h3><span class="fase">' + esc(ESTADO_MISSAO[m.estado] || m.estado) + '</span></div>' +
      '<p class="missao-objetivo">' + esc(m.objetivo) + '</p>' + aviso +
      (etapas ? '<ol class="missao-etapas">' + etapas + '</ol>' : '') + cartoes +
      (m.resultado ? '<div class="missao-resultado"><h4>Resultado</h4><div class="md">' + TextoJean.paraHtml(m.resultado) + '</div></div>' : '') +
      '<div class="missao-pe"><span class="data">' + data(m.criada_em) + ' · ' + m.chamadas + ' pedido' + (m.chamadas === 1 ? '' : 's') + ' ao Gemini</span>' + botoes.join('') + '</div>' +
      '</section>';
  }

  function desenharMissoes() {
    if (!corpoPainel.querySelector('#missao-nova')) {
      corpoPainel.innerHTML =
        '<form class="missao-nova" id="missao-nova">' +
        '<label for="missao-objetivo">Nova missão</label>' +
        '<textarea id="missao-objetivo" rows="3" maxlength="2000" placeholder="Ex.: Veja o que falta para o Cortex sair do beta e proponha as tarefas"></textarea>' +
        '<p class="erro" id="missao-erro" hidden></p>' +
        '<div class="missao-nova-pe"><span class="painel-dica">A Jean monta um plano e faz uma etapa por vez. O que grava algo aparece aqui para você confirmar. Também dá para pedir na conversa.</span>' +
        '<button type="submit" class="primario">Criar missão</button></div></form>' +
        '<div id="missoes-lista"></div>';
    }
    var alvo = $('missoes-lista');
    if (missaoErro && !missoes) { alvo.innerHTML = '<p class="erro">' + esc(missaoErro) + ' <button type="button" class="link" data-recarregar-painel>Tentar de novo</button></p>'; return; }
    if (!missoes) { alvo.innerHTML = '<p class="vazio-lateral">Carregando...</p>'; return; }
    alvo.innerHTML = (missaoErro ? '<p class="erro">' + esc(missaoErro) + '</p>' : '') + (missoes.length
      ? missoes.map(cartaoMissao).join('')
      : '<p class="vazio-lateral">Nenhuma missão ainda. Escreva um objetivo acima, ou peça na conversa: "Jean, faça uma missão para...".</p>');
  }

  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'missao-nova') return;
    ev.preventDefault();
    var campoM = $('missao-objetivo'), botaoM = ev.target.querySelector('button[type="submit"]'), erroM = $('missao-erro');
    var objetivo = campoM.value.trim();
    erroM.hidden = true;
    if (objetivo.length < 10) { erroM.textContent = 'Descreva a missão em pelo menos uma frase.'; erroM.hidden = false; campoM.focus(); return; }
    botaoM.disabled = true;
    try {
      await api('/missoes', { method: 'POST', body: JSON.stringify({ objetivo: objetivo }) });
      campoM.value = '';
      await carregarMissoes();
    } catch (e) { erroM.textContent = erroDeRede(e); erroM.hidden = false; }
    botaoM.disabled = false;
  });

  corpoPainel.addEventListener('click', async function (ev) {
    var dec = ev.target.closest('[data-decidir-missao]');
    if (dec) {
      var c = dec.closest('[data-acao-missao]');
      c.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      try { await api('/acoes/' + c.dataset.acaoMissao, { method: 'POST', body: JSON.stringify({ decisao: dec.dataset.decidirMissao }) }); }
      catch (e) { alertaPainel(erroDeRede(e)); }
      return carregarMissoes();
    }
    var ret = ev.target.closest('[data-missao-retomar]');
    if (ret) {
      ret.disabled = true;
      try { await api('/missoes/' + ret.dataset.missaoRetomar + '/retomar', { method: 'POST', body: '{}' }); }
      catch (e) { alertaPainel(erroDeRede(e)); }
      return carregarMissoes();
    }
    var can = ev.target.closest('[data-missao-cancelar]'), exc = ev.target.closest('[data-missao-excluir]');
    if (!can && !exc) return;
    var sec = (can || exc).closest('[data-missao]');
    var titulo = sec.querySelector('h3').textContent;
    apagarPendente = { tipo: can ? 'missao-cancelar' : 'missao-excluir', id: sec.dataset.missao };
    $('confirmar-titulo').textContent = can ? 'Cancelar a missão?' : 'Excluir a missão?';
    $('confirmar-texto').textContent = can
      ? '"' + titulo + '" para onde está, e as propostas ainda abertas dela são recusadas. O que já foi feito fica.'
      : '"' + titulo + '" e as etapas dela serão apagadas. O que você já confirmou (tarefas, notas) continua. Não dá para desfazer.';
    $('confirmar-sim').textContent = can ? 'Cancelar missão' : 'Excluir';
    mostrarErro($('janela-confirmar'), '');
    $('janela-confirmar').showModal();
  });

  // ---- Aba "Monitor" (17/12): como a Jean está rodando (servidor: monitor.js).
  // Atualiza ao abrir, no botão e a cada 60 s só enquanto a aba está aberta.
  var monitor = null, monitorErro = '', monitorTimer = null;
  var NOME_USO = [
    ['gemini_conversa', 'Conversa (texto e respostas)'],
    ['gemini_voz', 'Voz da Jean (fala)'],
    ['gemini_transcricao', 'Áudio gravado (transcrição)'],
    ['gemini_missoes', 'Missões'],
    ['gemini_rotinas', 'Rotinas'],
    ['gemini_pesquisa', 'Pesquisa na internet'],
    ['gemini_foto', 'Fotos (Telegram)'],
  ];
  var NOME_ESTADO = { planejando: 'planejando', andamento: 'em andamento', esperando: 'esperando o seu OK', erro: 'parada com erro' };

  async function carregarMonitor() {
    clearTimeout(monitorTimer);
    if (!monitor) desenharMonitor();
    try { monitor = await api('/monitor'); monitorErro = ''; }
    catch (e) { monitorErro = erroDeRede(e); }
    if (abaAtual !== 'monitor' || painel.hidden) return;
    desenharMonitor();
    monitorTimer = setTimeout(function () { if (abaAtual === 'monitor' && !painel.hidden) carregarMonitor(); }, 60000);
  }

  function horaDe(iso) { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); }
  function diaCurto(d) { var p = d.split('-'); return p[2] + '/' + p[1]; }

  function desenharMonitor() {
    if (!monitor) {
      corpoPainel.innerHTML = monitorErro ? '<p class="erro">' + esc(monitorErro) + ' <button type="button" class="link" data-recarregar-painel>Tentar de novo</button></p>' : '<p class="vazio-lateral">Carregando...</p>';
      return;
    }
    var m = monitor, u = m.uso_hoje, c = m.config;
    var totalGemini = NOME_USO.reduce(function (s, k) { return s + (u[k[0]] || 0); }, 0);
    var usoMissoes = u.gemini_missoes || 0, pctTeto = Math.min(100, Math.round(usoMissoes / c.teto_gemini_dia * 100));
    var linhasUso = NOME_USO.map(function (k) {
      return '<div class="mon-linha"><span>' + k[1] + '</span><strong>' + (u[k[0]] || 0) + '</strong></div>';
    }).join('');
    var limite = u.gemini_limite || 0;
    var semana = m.semana.slice(1).map(function (d) {
      return '<div class="mon-linha"><span>' + diaCurto(d.dia) + '</span><strong>' + d.gemini + ' pedido' + (d.gemini === 1 ? '' : 's') + (d.erros ? ' · ' + d.erros + ' erro' + (d.erros === 1 ? '' : 's') : '') + '</strong></div>';
    }).join('');
    var pe = m.missoes.por_estado;
    var ativas = m.missoes.ativas.map(function (x) {
      return '<div class="mon-linha"><span>' + esc(x.titulo) + '</span><strong>' + esc(NOME_ESTADO[x.estado] || x.estado) + '</strong></div>' +
        (x.estado === 'erro' && x.erro ? '<p class="ag-detalhe mon-sub">' + esc(x.erro) + '</p>' : '');
    }).join('');
    var eventos = m.eventos.map(function (e) {
      return '<div class="mon-evento mon-' + (e.origem === 'escudo' ? 'alerta' : e.tipo) + '"><span class="mon-hora">' + data(e.quando) + ' ' + horaDe(e.quando) + '</span>' +
        '<span class="etiqueta">' + esc(e.origem) + '</span> ' + esc(e.texto) + '</div>';
    }).join('');
    var d = m.despertador;
    corpoPainel.innerHTML =
      '<div class="mon-topo"><span class="ag-detalhe">Atualizado às ' + horaDe(m.agora) + '</span><button type="button" class="mini" data-recarregar-painel>Atualizar</button></div>' +
      (monitorErro ? '<p class="erro">' + esc(monitorErro) + '</p>' : '') +

      '<section class="projeto"><div class="projeto-topo"><h3>Gemini da Jean hoje</h3><span class="fase">' + totalGemini + ' pedido' + (totalGemini === 1 ? '' : 's') + '</span></div>' +
      linhasUso +
      '<div class="mon-linha"><span>Pedidos resolvidos sem o Gemini (lembretes)</span><strong>' + (u.comandos_diretos || 0) + '</strong></div>' +
      // 23/12: busca nas conversas antigas, com teto por dia (ferramentas.js, BUSCAS_POR_DIA)
      (u.buscas_conversas ? '<div class="mon-linha"><span>Buscas nas conversas antigas (limite 40 por dia)</span><strong>' + u.buscas_conversas + '</strong></div>' : '') +
      ((u.escuta_chamadas || u.escuta_descartada) ? '<div class="mon-linha"><span>Chamadas pelo nome (atendidas · alarme falso descartado)</span><strong>' + (u.escuta_chamadas || 0) + ' · ' + (u.escuta_descartada || 0) + '</strong></div>' : '') +
      (limite ? '<p class="erro">O Google recusou ' + limite + ' pedido' + (limite === 1 ? '' : 's') + ' hoje por limite da cota grátis. A cota diária volta por volta das 05:00.</p>' : '') +
      '<p class="painel-dica">Chave própria da Jean, separada do Cortex. O Google não mostra o saldo da cota grátis: aqui é o que a Jean pediu.</p>' +
      (semana ? '<details><summary>Últimos dias</summary>' + semana + '</details>' : '') +
      '</section>' +

      '<section class="projeto"><div class="projeto-topo"><h3>Missões</h3><span class="fase">' + usoMissoes + ' de ' + c.teto_gemini_dia + ' hoje</span></div>' +
      '<div class="mon-barra" role="img" aria-label="' + pctTeto + '% do teto diário das missões"><span style="width:' + pctTeto + '%"></span></div>' +
      '<div class="mon-linha"><span>Em andamento</span><strong>' + ((pe.planejando || 0) + (pe.andamento || 0)) + '</strong></div>' +
      '<div class="mon-linha"><span>Esperando o seu OK</span><strong>' + (pe.esperando || 0) + '</strong></div>' +
      '<div class="mon-linha"><span>Paradas com erro</span><strong>' + (pe.erro || 0) + '</strong></div>' +
      '<div class="mon-linha"><span>Concluídas hoje</span><strong>' + m.missoes.concluidas_hoje + '</strong></div>' +
      (ativas ? '<h4>Abertas</h4>' + ativas : '') +
      '<form class="mon-teto" id="mon-teto"><label for="mon-teto-n">Teto diário de pedidos das missões</label>' +
      '<input type="number" id="mon-teto-n" min="10" max="1000" step="10" value="' + c.teto_gemini_dia + '"><button type="submit" class="mini">Salvar</button></form>' +
      '<p class="erro" id="mon-teto-erro" hidden></p>' +
      '</section>' +

      '<section class="projeto"><div class="projeto-topo"><h3>Trabalhando sozinha</h3><span class="fase">' + (c.trabalhar_sozinha ? 'Ligado' : 'Desligado') + '</span></div>' +
      '<label class="chave"><input type="checkbox" id="mon-sozinha"' + (c.trabalhar_sozinha ? ' checked' : '') + '> <span>Deixar a Jean avançar missões com a página fechada</span></label>' +
      (d ? '<div class="mon-linha"><span>Despertador: última batida</span><strong>' + data(d.quando) + ' ' + horaDe(d.quando) + '</strong></div><p class="ag-detalhe mon-sub">' + esc(d.fez || '') + '</p>' +
          (Date.now() - new Date(d.quando).getTime() > 10 * 60000 ? '<p class="erro">O despertador parou de bater há mais de 10 minutos. Com a página fechada, lembretes, rotinas e missões ficam esperando.</p>' : '')
        : '<p class="erro">O despertador ainda não bateu nenhuma vez. Ele é instalado pela publicação do hub; enquanto isso, lembretes, rotinas e missões só andam com esta página aberta.</p>') +
      (m.relogio && !m.relogio.ok ? '<p class="erro">O relógio acordou às ' + horaDe(m.relogio.quando) + ', mas não conseguiu chamar a Jean: ' + esc(m.relogio.erro || 'erro') + '</p>' : '') +
      (!d && !m.relogio ? '<p class="ag-detalhe mon-sub">O relógio da Cloudflare nunca acordou: ele não foi instalado pela publicação (veja a permissão do token na ficha da Jean).</p>' : '') +
      '<p class="painel-dica">O despertador acorda a Jean a cada minuto, mesmo com o tablet desligado: lembretes e rotinas vão para o Telegram e, com a chave acima ligada, as missões avançam uma etapa por vez.</p>' +
      '</section>' +

      '<section class="projeto"><div class="projeto-topo"><h3>Lembretes</h3><span class="fase">' + m.lembretes.ativos + ' ativo' + (m.lembretes.ativos === 1 ? '' : 's') + '</span></div>' +
      (m.lembretes.proximo ? '<div class="mon-linha"><span>Próximo: ' + esc(m.lembretes.proximo.texto) + '</span><strong>' + data(m.lembretes.proximo.quando) + ' ' + horaDe(m.lembretes.proximo.quando) + '</strong></div>' : '<p class="painel-vazio">Nenhum marcado.</p>') +
      (LembretesJean.conferidoEm() ? '<p class="ag-detalhe">Esta tela conferiu os lembretes às ' + horaDe(new Date(LembretesJean.conferidoEm()).toISOString()) + (versaoTela ? ' · versão ' + esc(versaoTela.versao) : '') + '</p>' : '') +
      '</section>' +

      '<section class="projeto"><div class="projeto-topo"><h3>O que aconteceu</h3><span class="fase">' + (m.uso_hoje.erros || 0) + ' erro' + ((m.uso_hoje.erros || 0) === 1 ? '' : 's') + ' hoje</span></div>' +
      (eventos || '<p class="painel-vazio">Nada registrado nos últimos 14 dias.</p>') +
      '</section>';
  }

  corpoPainel.addEventListener('change', async function (ev) {
    if (ev.target.id !== 'mon-sozinha') return;
    ev.target.disabled = true;
    try { await api('/monitor', { method: 'PATCH', body: JSON.stringify({ trabalhar_sozinha: ev.target.checked }) }); }
    catch (e) { alertaPainel(erroDeRede(e)); }
    carregarMonitor();
  });
  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'mon-teto') return;
    ev.preventDefault();
    var erroT = $('mon-teto-erro'), n = Number($('mon-teto-n').value);
    erroT.hidden = true;
    if (!(n >= 10 && n <= 1000)) { erroT.textContent = 'Use um número entre 10 e 1000.'; erroT.hidden = false; return; }
    try { await api('/monitor', { method: 'PATCH', body: JSON.stringify({ teto_gemini_dia: n }) }); carregarMonitor(); }
    catch (e) { erroT.textContent = erroDeRede(e); erroT.hidden = false; }
  });

  // ---- Aba "Agenda" (16/11): Agenda Google, lembretes por voz
  // 17/12: lembretes simples da Jean, no topo da aba (valem com ou sem Agenda Google).
  function secaoLembretes() {
    var l = LembretesJean.meus(), ativos = l.filter(function (x) { return x.estado === 'ativo'; });
    var feitos = l.filter(function (x) { return x.estado === 'avisado'; });
    var quando = function (x) {
      var d = new Date(x.quando), hoje = new Date().toDateString(), amanha = new Date(Date.now() + 864e5).toDateString();
      var dia = d.toDateString() === hoje ? 'hoje' : d.toDateString() === amanha ? 'amanhã' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      return dia + ' ' + LembretesJean.hora(x.quando);
    };
    var linha = function (x) {
      return '<div class="linha"><div class="linha-texto"><span class="etiqueta">' + esc(quando(x)) + '</span> ' + esc(x.texto) + '</div>' +
        (x.estado === 'ativo' ? '<button type="button" class="icone pequeno" data-cancelar-lembrete="' + x.id + '" aria-label="Cancelar lembrete">' + lixeira + '</button>' : '') + '</div>';
    };
    return '<section class="projeto"><div class="projeto-topo"><h3>Lembretes da Jean</h3><span class="fase">' + ativos.length + ' ativo' + (ativos.length === 1 ? '' : 's') + '</span></div>' +
      '<p class="painel-dica">Peça na conversa ou por voz: "Jean, me lembre de pedir marmita às 11h" ou "Jean, timer de 15 minutos" (o timer toca alarme até o OK). Na hora, ela fala e deixa o aviso na tela (com esta página aberta em algum aparelho).</p>' +
      (LembretesJean.erroMeus() ? '<p class="erro">' + esc(LembretesJean.erroMeus()) + '</p>' : '') +
      (ativos.length ? ativos.map(linha).join('') : '<p class="painel-vazio">Nenhum lembrete marcado.</p>') +
      '<p class="ag-detalhe lem-saude">' + (LembretesJean.conferidoEm() ? 'Esta tela conferiu os lembretes às ' + LembretesJean.hora(new Date(LembretesJean.conferidoEm()).toISOString()) : 'Esta tela ainda não conferiu os lembretes') +
        (versaoTela ? ' · versão ' + esc(versaoTela.versao) : '') + '</p>' +
      (feitos.length ? '<details><summary>' + feitos.length + ' já avisado' + (feitos.length > 1 ? 's' : '') + ' (24 h)</summary>' + feitos.map(linha).join('') + '</details>' : '') +
      '<form class="lembrete-novo" id="lembrete-novo"><input type="text" id="lem-texto" maxlength="300" placeholder="Lembrar de..." aria-label="O que lembrar">' +
      '<input type="time" id="lem-hora" aria-label="Horário"><button type="submit" class="mini">Criar</button></form>' +
      '<p class="erro" id="lem-erro" hidden></p>' +
      '<label class="chave"><input type="checkbox" id="ag-voz"' + (LembretesJean.vozLigada() ? ' checked' : '') + '> <span>Avisar por voz neste aparelho</span></label>' +
      (LembretesJean.temTelaAcesa ? '<label class="chave"><input type="checkbox" id="ag-tela"' + (LembretesJean.telaAcesaLigada() ? ' checked' : '') + '> <span>Manter a tela acesa (tablet do setup)</span></label>' : '') +
      '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="mini" id="ag-testar">Testar aviso</button></div>' +
      '</section>';
  }

  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'lembrete-novo') return;
    ev.preventDefault();
    var texto = $('lem-texto').value.trim(), h = $('lem-hora').value, erroL = $('lem-erro'), b = ev.target.querySelector('button');
    erroL.hidden = true;
    if (!texto || !h) { erroL.textContent = 'Escreva o que lembrar e o horário.'; erroL.hidden = false; return; }
    b.disabled = true;
    try {
      var r = await api('/lembretes', { method: 'POST', body: JSON.stringify({ texto: texto, horario: h }) });
      $('lem-texto').value = ''; $('lem-hora').value = '';
      await LembretesJean.atualizarMeus();
      if (r.ficou_para_amanha) alertaPainel('Esse horário já passou hoje: o lembrete ficou para amanhã.');
    } catch (e) { erroL.textContent = erroDeRede(e); erroL.hidden = false; b.disabled = false; }
  });
  corpoPainel.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-cancelar-lembrete]');
    if (!b) return;
    apagarPendente = { tipo: 'lembretes', id: b.dataset.cancelarLembrete };
    $('confirmar-titulo').textContent = 'Cancelar o lembrete?';
    $('confirmar-texto').textContent = '"' + b.closest('.linha').textContent.trim().slice(0, 160) + '" não será mais avisado.';
    $('confirmar-sim').textContent = 'Cancelar lembrete';
    mostrarErro($('janela-confirmar'), '');
    $('janela-confirmar').showModal();
  });

  // 18/12: a aba se redesenha sozinha (lembretes novos, Telegram, escuta) e apagava o que a
  // pessoa estava digitando nos formularios. Guarda e devolve os campos e o foco.
  var CAMPOS_AGENDA = ['lis-item', 'lis-nome', 'lem-texto', 'lem-hora', 'rot-texto', 'rot-hora', 'rot-pedido', 'rot-insistir'];
  function desenharAgenda() {
    // 28/12: o editor de cena não perde o que foi digitado quando a aba se redesenha sozinha
    // (quem acabou de mudar os passos já leu o formulário: não relê o antigo por cima)
    if (cenaJaLida) cenaJaLida = false; else lerFormCena();
    var guardados = {}, foco = document.activeElement && document.activeElement.id;
    CAMPOS_AGENDA.forEach(function (id) { var el = $(id); if (el) guardados[id] = el.type === 'checkbox' ? el.checked : el.value; });
    desenharAgendaDeFato();
    CAMPOS_AGENDA.forEach(function (id) { var el = $(id); if (el && id in guardados) { if (el.type === 'checkbox') el.checked = guardados[id]; else el.value = guardados[id]; } });
    if (foco && CAMPOS_AGENDA.indexOf(foco) >= 0 && $(foco)) $(foco).focus();
  }
  function desenharAgendaDeFato() {
    var st = LembretesJean.estado(), erroAg = LembretesJean.erro();
    if (abaAtual === 'ajustes') {
      if (!tg.dados && !tg.carregando && !tg.erro) carregarTelegram();
      if (!casa.dados && !casa.carregando && !casa.erro) carregarCasa();
      if (!seg.dados && !seg.carregando && !seg.erro) carregarSeguranca();
      corpoPainel.innerHTML = secaoAparencia() + secaoPainel() + secaoEscuta() + secaoTelegram() + secaoCasa() + secaoSeguranca() + secaoCopia();
      return;
    }
    var topo = secaoLembretes() + secaoListas() + secaoRotinas();
    if (!listas.dados && !listas.carregando && !listas.erro) carregarListas();
    if (!st) { corpoPainel.innerHTML = topo + (erroAg ? '<p class="erro">' + esc(erroAg) + '</p>' : '<p class="vazio-lateral">Carregando a agenda...</p>'); return; }
    if (!st.configurada) {
      corpoPainel.innerHTML = topo + '<p class="painel-dica">A Jean pode ler a sua Agenda Google e avisar por voz dos compromissos enquanto esta página estiver aberta.</p>' +
        '<p class="vazio-lateral">Falta um passo seu no Google Cloud: criar o acesso da Jean e gravar dois segredos no Cloudflare. O passo a passo está na ficha da Jean (Agenda Google).</p>';
      return;
    }
    if (!st.conectada || st.precisa_reconectar) {
      corpoPainel.innerHTML = topo + (st.precisa_reconectar ? '<p class="erro">O Google encerrou o acesso da Jean à agenda. Conecte de novo.</p>' : '') +
        '<p class="painel-dica">A Jean lê a sua Agenda Google, marca compromissos quando você pede (sempre com cartão para confirmar) e avisa por voz nos horários das notificações de cada compromisso, enquanto esta página estiver aberta.</p>' +
        '<a class="primario botao-link" href="' + API + '/agenda/conectar">' + (st.precisa_reconectar ? 'Reconectar' : 'Conectar') + ' minha Agenda Google</a>';
      return;
    }
    var evs = LembretesJean.eventos(), porDia = {}, dias = [];
    evs.forEach(function (e) {
      var d = e.dia_inteiro ? new Date(e.inicio + 'T12:00:00') : new Date(e.inicio);
      var k = d.toDateString();
      if (!porDia[k]) { porDia[k] = { data: d, itens: [] }; dias.push(k); }
      porDia[k].itens.push(e);
    });
    var hoje = new Date().toDateString(), amanha = new Date(Date.now() + 864e5).toDateString();
    var nomeDia = function (k, d) { return k === hoje ? 'Hoje' : k === amanha ? 'Amanhã' : d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }); };
    var avisa = function (e) {
      if (e.dia_inteiro) return 'dia inteiro (sem aviso por voz)';
      var m = e.lembretes && e.lembretes.length ? e.lembretes : [0];
      return 'avisa ' + m.map(function (x) { return x === 0 ? 'na hora' : x < 60 ? x + ' min antes' : x % 1440 === 0 ? (x === 1440 ? '1 dia antes' : (x / 1440) + ' dias antes') : x % 60 === 0 ? (x / 60) + ' h antes' : x + ' min antes'; }).join(', ');
    };
    corpoPainel.innerHTML = topo +
      '<section class="projeto"><div class="projeto-topo"><h3>Agenda Google</h3><span class="fase">Conectada</span></div>' +
      '<p class="projeto-proximo">' + esc(st.email || 'conta Google') + '</p>' +
      (st.pode_marcar ? '' : '<p class="painel-dica"><b>Novo:</b> a Jean também pode marcar compromissos (com cartão de confirmação). Para liberar, conecte de novo uma vez: <a class="link" href="' + API + '/agenda/conectar">Conectar de novo</a></p>') +
      '<p class="painel-dica">Os avisos acontecem enquanto esta página estiver aberta, nos horários das notificações de cada evento no Google. Evento sem notificação é avisado na hora.</p>' +
      '<div class="proposta-botoes" style="justify-content:flex-start">' +
      '<button type="button" class="mini" id="ag-atualizar">Atualizar</button>' +
      '<button type="button" class="link perigo" data-desconectar-agenda>Desconectar</button></div></section>' +
      (erroAg ? '<p class="erro">' + esc(erroAg) + '</p>' : '') +
      (dias.length ? dias.map(function (k) {
        return '<section class="projeto"><h4>' + esc(nomeDia(k, porDia[k].data)) + '</h4>' + porDia[k].itens.map(function (e) {
          return '<div class="linha"><div class="linha-texto"><span class="etiqueta">' + (e.dia_inteiro ? 'dia todo' : esc(LembretesJean.hora(e.inicio))) + '</span> ' + esc(e.titulo) +
            '<small class="ag-detalhe">' + esc(avisa(e)) + (e.local ? ' · ' + esc(e.local) : '') + (e.calendario ? ' · ' + esc(e.calendario) : '') + '</small></div></div>';
        }).join('') + '</section>';
      }).join('') : '<p class="vazio-lateral">Nenhum compromisso nos próximos 8 dias.</p>');
  }
  corpoPainel.addEventListener('change', function (ev) {
    if (ev.target.id === 'esc-ligada') { if (ev.target.checked) { VozJean.destravar(); EscutaJean.ligar(); prepararFalasDaChamada(3000); } else EscutaJean.desligar(); desenharAgenda(); }
    if (ev.target.id === 'esc-continuar') { try { localStorage.setItem('jean.continuarOuvindo', ev.target.checked ? '1' : '0'); } catch (e) { /* nada */ } }
    if (ev.target.id === 'esc-responder') { try { localStorage.setItem('jean.responderChamada', ev.target.checked ? '1' : '0'); } catch (e) { /* nada */ } if (ev.target.checked) prepararFalasDaChamada(0); }
    if (ev.target.id === 'ag-voz') LembretesJean.ligarVoz(ev.target.checked);
    if (ev.target.id === 'ag-tela') LembretesJean.telaAcesa(ev.target.checked);
  });
  corpoPainel.addEventListener('click', function (ev) {
    if (ev.target.id === 'ag-testar') { VozJean.destravar(); LembretesJean.testar(); }
    if (ev.target.closest('[data-escuta-ensinar]')) EscutaJean.ensinar();
    if (ev.target.closest('[data-escuta-cancelar-ensino]')) EscutaJean.cancelarEnsino();
    if (ev.target.closest('[data-escuta-esquecer]')) EscutaJean.esquecerAprendidas();
    var nv = ev.target.closest('[data-escuta-nivel]');
    if (nv) { EscutaJean.mudarNivel(nv.dataset.escutaNivel); desenharAgenda(); }
    if (ev.target.id === 'ag-atualizar') { ev.target.disabled = true; LembretesJean.atualizar(); }
  });

  // ---------------------------------------------------------------- Rotinas (18/12)
  // O que se repete. Cria pela conversa ("todo dia útil às 9h me dê o resumo do dia") ou aqui.
  var DIAS_CURTOS = ['', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
  function diasTexto(d) { return d === '1234567' ? 'todo dia' : d === '12345' ? 'dias úteis' : d === '67' ? 'fim de semana' : d.split('').map(function (n) { return DIAS_CURTOS[Number(n)]; }).join(', '); }
  var rotinaDias = '12345';
  // 28/12 (ideia 8): rotina que insiste - os últimos 7 dias (✓ feito, ✗ sem confirmar, · não tocou)
  function historicoVezes(r) {
    var vz = (LembretesJean.vezes() || {})[r.id] || [], porDia = {};
    vz.forEach(function (v) { porDia[v.dia] = v; });
    var hoje = new Date(Date.now() - 3 * 3600e3), marcas = [], abertaHoje = null;
    for (var i = 6; i >= 0; i--) {
      var d = new Date(hoje.getTime() - i * 864e5).toISOString().slice(0, 10), v = porDia[d];
      var rot = d.slice(8, 10) + '/' + d.slice(5, 7);
      marcas.push('<span class="vez ' + (v ? (v.feito ? 'vez-ok' : 'vez-nao') : '') + '" title="' + rot + (v ? (v.feito ? ' feito às ' + v.hora : ' sem confirmar') : ' sem aviso') + '">' + (v ? (v.feito ? '✓' : '✗') : '·') + '</span>');
      if (i === 0 && v && !v.feito) abertaHoje = v;
    }
    return '<small class="ag-detalhe">Insiste até o "Feito" · últimos 7 dias: <span class="vezes" aria-label="Últimos 7 dias: ✓ feito, ✗ sem confirmar">' + marcas.join('') + '</span></small>' +
      (abertaHoje ? '<button type="button" class="mini" data-vez-feito="' + abertaHoje.id + '">Feito hoje</button>' : '');
  }
  corpoPainel.addEventListener('click', async function (ev) {
    var b = ev.target.closest('[data-vez-feito]');
    if (!b) return;
    b.disabled = true;
    try { await api('/dia-a-dia/vez/' + b.dataset.vezFeito, { method: 'POST', body: '{}' }); await LembretesJean.atualizarMeus(); desenharAgenda(); }
    catch (e) { b.disabled = false; alertaPainel(erroDeRede(e)); }
  });
  function secaoRotinas() {
    if (embutido) return '';
    var l = LembretesJean.rotinas(), ativas = l.filter(function (r) { return r.ativa; }).length;
    var linhas = l.map(function (r) {
      var prox = r.ativa && r.proxima_em ? 'próxima ' + (new Date(r.proxima_em).toDateString() === new Date().toDateString() ? 'hoje' : new Date(r.proxima_em).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' })) + ' ' + LembretesJean.hora(r.proxima_em) : 'pausada';
      return '<div class="linha' + (r.ativa ? '' : ' pausada') + '"><div class="linha-texto"><span class="etiqueta">' + esc(r.horario) + '</span> <strong>' + esc(r.titulo) + '</strong>' +
        '<small class="ag-detalhe">' + esc(diasTexto(r.dias)) + ' · ' + (r.tipo === 'pedido' ? 'a Jean prepara (Gemini)' : 'só lembrar') + ' · ' + esc(prox) + '</small>' +
        (r.tipo === 'pedido' || r.texto !== r.titulo ? '<small class="ag-detalhe">' + esc(r.texto) + '</small>' : '') +
        (r.insistir ? historicoVezes(r) : '') + '</div>' +
        '<button type="button" class="mini" data-rotina-ativa="' + r.id + '" data-valor="' + (r.ativa ? '0' : '1') + '">' + (r.ativa ? 'Pausar' : 'Retomar') + '</button>' +
        '<button type="button" class="icone pequeno" data-apagar-rotina="' + r.id + '" aria-label="Apagar rotina">' + lixeira + '</button></div>';
    }).join('');
    var dias = [['12345', 'Dias úteis'], ['1234567', 'Todo dia'], ['67', 'Fim de semana']].map(function (d) {
      return '<button type="button" class="mini' + (rotinaDias === d[0] ? ' ativo' : '') + '" data-rotina-dias="' + d[0] + '">' + d[1] + '</button>';
    }).join('');
    return '<section class="projeto" id="sec-rotinas"><div class="projeto-topo"><h3>Rotinas</h3><span class="fase">' + ativas + ' ativa' + (ativas === 1 ? '' : 's') + '</span></div>' +
      '<p class="painel-dica">O que se repete. Peça na conversa: "todo dia útil às 9h me dê o resumo do dia" ou "toda sexta às 18h me lembre de fazer o backup". Na hora, ela fala no tablet e manda no Telegram.</p>' +
      (LembretesJean.erroRotinas() ? '<p class="erro">' + esc(LembretesJean.erroRotinas()) + '</p>' : '') +
      (l.length ? linhas : '<p class="painel-vazio">Nenhuma rotina ainda.</p>') +
      '<form class="lembrete-novo" id="rotina-nova"><input type="text" id="rot-texto" maxlength="300" placeholder="Lembrar de... (ou o que a Jean prepara)" aria-label="O que a rotina faz">' +
      '<input type="time" id="rot-hora" aria-label="Horário"></form>' +
      '<div class="esc-niveis">' + dias + '</div>' +
      '<div class="esc-niveis"><label class="chave"><input type="checkbox" id="rot-pedido"> <span>A Jean prepara na hora (usa o Gemini)</span></label></div>' +
      '<div class="esc-niveis"><label class="chave"><input type="checkbox" id="rot-insistir"> <span>Insistir até eu confirmar (remédio, água)</span></label></div>' +
      '<div class="proposta-botoes" style="justify-content:flex-start"><button type="submit" form="rotina-nova" class="mini">Criar rotina</button></div>' +
      '<p class="erro" id="rot-erro" hidden></p></section>';
  }
  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'rotina-nova') return;
    ev.preventDefault();
    var texto = $('rot-texto').value.trim(), h = $('rot-hora').value, er = $('rot-erro');
    er.hidden = true;
    if (!texto || !h) { er.textContent = 'Escreva o que a rotina faz e o horário.'; er.hidden = false; return; }
    try {
      if ($('rot-pedido').checked && $('rot-insistir').checked) { er.textContent = '"Insistir" vale só para lembrete (sem "A Jean prepara").'; er.hidden = false; return; }
      await api('/rotinas', { method: 'POST', body: JSON.stringify({ texto: texto, horario: h, dias: rotinaDias, tipo: $('rot-pedido').checked ? 'pedido' : 'lembrete', insistir: $('rot-insistir').checked }) });
      $('rot-texto').value = ''; $('rot-hora').value = ''; $('rot-pedido').checked = false; $('rot-insistir').checked = false;
      await LembretesJean.atualizarMeus();
      desenharAgenda();
    } catch (e) { er.textContent = erroDeRede(e); er.hidden = false; }
  });
  corpoPainel.addEventListener('click', async function (ev) {
    var d = ev.target.closest('[data-rotina-dias]');
    if (d) {
      rotinaDias = d.dataset.rotinaDias;
      document.querySelectorAll('[data-rotina-dias]').forEach(function (b) { b.classList.toggle('ativo', b === d); });
      return;
    }
    var a = ev.target.closest('[data-rotina-ativa]');
    if (a) {
      a.disabled = true;
      try { await api('/rotinas/' + a.dataset.rotinaAtiva, { method: 'PATCH', body: JSON.stringify({ ativa: a.dataset.valor === '1' }) }); await LembretesJean.atualizarMeus(); desenharAgenda(); }
      catch (e) { a.disabled = false; alertaPainel(erroDeRede(e)); }
      return;
    }
    var x = ev.target.closest('[data-apagar-rotina]');
    if (!x) return;
    apagarPendente = { tipo: 'rotinas', id: x.dataset.apagarRotina };
    $('confirmar-titulo').textContent = 'Apagar a rotina?';
    $('confirmar-texto').textContent = '"' + x.closest('.linha').querySelector('strong').textContent + '" deixa de acontecer. Dá para criar de novo depois.';
    $('confirmar-sim').textContent = 'Apagar rotina';
    mostrarErro($('janela-confirmar'), '');
    $('janela-confirmar').showModal();
  });

  // ---------------------------------------------------------------- Telegram (17/12)
  // O bot e do dono (segredo TELEGRAM_BOT_TOKEN). Aqui: ligar com codigo de uso unico,
  // lembretes tambem no Telegram, desligar. Servidor: projetos/jean/telegram.js.
  var tg = { dados: null, carregando: false, erro: '', vigia: null };
  async function carregarTelegram() {
    if (tg.carregando || embutido) return;
    tg.carregando = true;
    var antes = JSON.stringify([tg.dados, tg.erro]);
    try { tg.dados = await api('/telegram'); tg.erro = ''; }
    catch (e) { tg.erro = erroDeRede(e); }
    finally { tg.carregando = false; }
    // Esperando o dono mandar o codigo: confere a cada 4 s ate ligar (ou o codigo vencer).
    clearTimeout(tg.vigia);
    if (tg.dados && tg.dados.codigo && !painel.hidden && ehAgenda()) tg.vigia = setTimeout(carregarTelegram, 4000);
    if (!painel.hidden && ehAgenda() && JSON.stringify([tg.dados, tg.erro]) !== antes) desenharAgenda();
  }
  function secaoTelegram() {
    if (embutido) return '';
    var d = tg.dados, topo = function (fase) { return '<section class="projeto" id="sec-telegram"><div class="projeto-topo"><h3>Telegram</h3><span class="fase">' + fase + '</span></div>'; };
    if (!d) return topo(tg.erro ? 'Erro' : '...') + (tg.erro ? '<p class="erro">' + esc(tg.erro) + ' <button type="button" class="link" data-tg-recarregar>Tentar de novo</button></p>' : '<p class="painel-dica">Carregando...</p>') + '</section>';
    if (!d.configurado) return topo('Falta o bot') + '<p class="painel-dica">Falta gravar o segredo TELEGRAM_BOT_TOKEN no Cloudflare (Pages › lab-hub › Variáveis e segredos) e publicar de novo.</p></section>';
    var bot = d.bot ? '@' + esc(d.bot) : 'o bot';
    var h = topo(d.pareado && d.ligado ? 'Ligado' : d.codigo ? 'Esperando você' : 'Desligado');
    if (d.erro) h += '<p class="erro">' + esc(d.erro) + '</p>';
    if (d.pareado && d.ligado) {
      h += '<p class="painel-dica">Fale com a Jean por ' + bot + ', por texto ou áudio, de qualquer lugar (não precisa de tela aberta). Ligado à conversa de ' + esc(d.pareado.nome) + ' desde ' + esc(data(d.pareado.desde)) + '.</p>' +
        '<label class="chave"><input type="checkbox" id="tg-lembretes"' + (d.avisar_lembretes ? ' checked' : '') + '> <span>Mandar os avisos também no Telegram</span></label>' +
        '<p class="ag-detalhe">Lembretes, rotinas e compromissos da agenda vão quando uma tela da Jean der o aviso (ex.: o tablet do setup). Missões que esperam o seu OK vão com os botões, para confirmar de onde estiver.</p>' +
        (d.erro_recente ? '<p class="erro">Último erro do Telegram (24 h): ' + esc(d.erro_recente) + '</p>' : '') +
        '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="link perigo" data-tg-desligar>Desligar o Telegram</button></div>';
    } else if (d.codigo) {
      var min = Math.max(1, Math.round((d.codigo.expira - Date.now()) / 60000));
      h += '<p class="painel-dica">Abra ' + bot + ' e toque em <strong>Iniciar</strong>. Se o botão não aparecer, envie a mensagem abaixo para o bot. Vale por ' + min + ' min, uma vez só.</p>' +
        (d.codigo.link ? '<a class="primario botao-link" href="' + esc(d.codigo.link) + '" target="_blank" rel="noopener">Abrir ' + bot + ' no Telegram</a>' : '') +
        '<p class="tg-codigo"><code>/start ' + esc(d.codigo.codigo) + '</code></p>' +
        '<p class="ag-detalhe">Esperando a sua mensagem... esta tela atualiza sozinha.</p>' +
        '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="mini" data-tg-conectar>Gerar outro código</button></div>';
    } else {
      h += '<p class="painel-dica">' + (d.pareado ? 'O bot ficou desligado da Jean. Ligue de novo.' : 'Ligue ' + bot + ' à Jean para conversar por texto e áudio de qualquer lugar, e receber os lembretes.') + '</p>' +
        '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="primario" data-tg-conectar>Ligar o Telegram</button></div>';
    }
    return h + '<p class="erro" id="tg-erro" hidden></p></section>';
  }
  corpoPainel.addEventListener('click', async function (ev) {
    if (ev.target.closest('[data-tg-recarregar]')) { tg.erro = ''; return carregarTelegram(); }
    if (ev.target.closest('[data-tg-desligar]')) {
      apagarPendente = { tipo: 'telegram' };
      $('confirmar-titulo').textContent = 'Desligar o Telegram?';
      $('confirmar-texto').textContent = 'A Jean para de responder no Telegram e não manda mais lembretes lá. As conversas já feitas continuam aqui. Dá para ligar de novo quando quiser.';
      $('confirmar-sim').textContent = 'Desligar';
      mostrarErro($('janela-confirmar'), '');
      return $('janela-confirmar').showModal();
    }
    var b = ev.target.closest('[data-tg-conectar]');
    if (!b) return;
    b.disabled = true;
    try { tg.dados = await api('/telegram/conectar', { method: 'POST', body: '{}' }); desenharAgenda(); carregarTelegram(); }
    catch (e) { b.disabled = false; var er = $('tg-erro'); if (er) { er.textContent = erroDeRede(e); er.hidden = false; } }
  });
  corpoPainel.addEventListener('change', async function (ev) {
    if (ev.target.id !== 'tg-lembretes') return;
    try { tg.dados = await api('/telegram', { method: 'PATCH', body: JSON.stringify({ avisar_lembretes: ev.target.checked }) }); }
    catch (e) { ev.target.checked = !ev.target.checked; alertaPainel(erroDeRede(e)); }
  });

  // ---------------------------------------------------------------- Listas (21/12, ideia D)
  // "Jean, põe café na lista de compras" (servidor: projetos/jean/listas.js). Aqui: ver,
  // marcar, tirar item, limpar os marcados e acrescentar à mão.
  var listas = { dados: null, carregando: false, erro: '' };
  async function carregarListas() {
    if (listas.carregando || embutido) return;
    listas.carregando = true;
    var antes = JSON.stringify([listas.dados, listas.erro]);
    try { listas.dados = (await api('/listas')).listas || []; listas.erro = ''; }
    catch (e) { listas.erro = erroDeRede(e); }
    finally { listas.carregando = false; }
    if (!painel.hidden && ehAgenda() && JSON.stringify([listas.dados, listas.erro]) !== antes) desenharAgenda();
  }
  function secaoListas() {
    if (embutido) return '';
    var l = listas.dados || [];
    var pend = 0; l.forEach(function (x) { x.itens.forEach(function (i) { if (!i.feito) pend++; }); });
    return '<section class="projeto" id="sec-listas"><div class="projeto-topo"><h3>Listas</h3><span class="fase">' + (l.length ? pend + ' pendente' + (pend === 1 ? '' : 's') : 'Nenhuma') + '</span></div>' +
      '<p class="painel-dica">Peça falando: "Jean, põe café e leite na lista de compras", "o que tem na lista?", "me manda a lista no Telegram" (lá, cada item vira um botão para marcar no mercado).</p>' +
      (listas.erro ? '<p class="erro">' + esc(listas.erro) + '</p>' : '') +
      (!listas.dados && !listas.erro ? '<p class="vazio-lateral">Carregando...</p>' : '') +
      l.map(function (x) {
        var marcados = x.itens.filter(function (i) { return i.feito; }).length;
        return '<div class="lista-bloco"><div class="lista-topo"><strong>' + esc(x.lista.charAt(0).toUpperCase() + x.lista.slice(1)) + '</strong>' +
          (marcados ? '<button type="button" class="mini" data-lista-limpar="' + esc(x.lista) + '">Limpar marcados (' + marcados + ')</button>' : '') + '</div>' +
          x.itens.map(function (i) {
            return '<div class="linha lista-item' + (i.feito ? ' feito' : '') + '"><label class="lista-marca"><input type="checkbox" data-lista-item="' + i.id + '"' + (i.feito ? ' checked' : '') + '> <span>' + esc(i.item) + '</span></label>' +
              '<button type="button" class="icone pequeno" data-lista-apagar="' + i.id + '" aria-label="Tirar ' + esc(i.item) + ' da lista">' + lixeira + '</button></div>';
          }).join('') + '</div>';
      }).join('') +
      '<form class="lembrete-novo" id="lista-nova"><input type="text" id="lis-item" maxlength="120" placeholder="Item" aria-label="Item">' +
      '<input type="text" id="lis-nome" maxlength="40" placeholder="Lista" aria-label="Nome da lista" list="lis-nomes" style="flex:0 1 9rem">' +
      '<datalist id="lis-nomes">' + l.map(function (x) { return '<option value="' + esc(x.lista) + '">'; }).join('') + '</datalist>' +
      '<button type="submit" class="mini">Pôr</button></form><p class="erro" id="lis-erro" hidden></p>' +
      '</section>';
  }
  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'lista-nova') return;
    ev.preventDefault();
    var item = $('lis-item').value.trim(), nome = $('lis-nome').value.trim(), er = $('lis-erro');
    er.hidden = true;
    if (!item) { er.textContent = 'Escreva o item.'; er.hidden = false; return; }
    try {
      await api('/listas', { method: 'POST', body: JSON.stringify({ lista: nome, item: item }) });
      $('lis-item').value = '';
      await carregarListas();
      if ($('lis-item')) $('lis-item').focus();
    } catch (e) { er.textContent = erroDeRede(e); er.hidden = false; }
  });
  corpoPainel.addEventListener('change', async function (ev) {
    var id = ev.target.dataset && ev.target.dataset.listaItem;
    if (!id) return;
    try { await api('/listas/' + id, { method: 'PATCH', body: JSON.stringify({ feito: ev.target.checked }) }); }
    catch (e) { alertaPainel(erroDeRede(e)); }
    carregarListas();
  });
  corpoPainel.addEventListener('click', async function (ev) {
    var b = ev.target.closest('[data-lista-apagar]'), c = ev.target.closest('[data-lista-limpar]');
    if (!b && !c) return;
    try {
      if (b) await api('/listas/' + b.dataset.listaApagar, { method: 'DELETE' });
      else await api('/listas/limpar', { method: 'POST', body: JSON.stringify({ lista: c.dataset.listaLimpar }) });
    } catch (e) { alertaPainel(erroDeRede(e)); }
    carregarListas();
  });

  // ---------------------------------------------------------------- Dia a dia (28/12)
  // Datas (prazos e aniversários), hábitos e cardápio da semana (servidor: projetos/jean/dia-a-dia.js).
  // Tudo também pela conversa: "o IPVA vence dia 15", "fui na academia", "monta o cardápio da semana".
  var dia = { dados: null, carregando: false, erro: '', tipoData: 'prazo' };
  async function carregarDia() {
    if (dia.carregando || embutido) return;
    dia.carregando = true;
    try { dia.dados = await api('/dia-a-dia'); dia.erro = ''; }
    catch (e) { dia.erro = erroDeRede(e); }
    finally { dia.carregando = false; }
    if (!painel.hidden && abaAtual === 'dia') desenharDia();
  }
  var CAMPOS_DIA = ['dt-titulo', 'dt-data', 'dt-repete', 'hb-nome', 'hb-vezes'];
  function desenharDia() {
    var guardados = {}, foco = document.activeElement && document.activeElement.id;
    CAMPOS_DIA.forEach(function (id) { var el = $(id); if (el) guardados[id] = el.value; });
    corpoPainel.innerHTML = dia.dados ? secaoDatas() + secaoHabitos() + secaoCardapio()
      : dia.erro ? '<p class="erro">' + esc(dia.erro) + ' <button type="button" class="link" data-dia-recarregar>Tentar de novo</button></p>' : '<p class="vazio-lateral">Carregando...</p>';
    CAMPOS_DIA.forEach(function (id) { var el = $(id); if (el && id in guardados) el.value = guardados[id]; });
    if (foco && CAMPOS_DIA.indexOf(foco) >= 0 && $(foco)) $(foco).focus();
  }
  function dm(d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }
  var REPETE = [['0', 'Uma vez'], ['1', 'Todo mês'], ['3', 'A cada 3 meses'], ['6', 'A cada 6 meses'], ['12', 'Todo ano']];
  function secaoDatas() {
    var l = dia.dados.datas, f = dia.dados.datas_feitas || [];
    var linha = function (d) {
      var falta = d.faltam_dias, cls = falta < 0 ? ' atrasada' : falta <= 7 ? ' perto' : '';
      return '<div class="linha data-linha' + cls + '"><div class="linha-texto"><span class="etiqueta">' + esc(dm(d.data)) + '</span> ' +
        (d.tipo === 'aniversario' ? '🎂 ' : '') + '<strong>' + esc(d.titulo) + '</strong>' +
        '<small class="ag-detalhe">' + esc(d.quando) + (d.idade ? ' · faz ' + d.idade + ' anos' : '') +
        (d.tipo === 'prazo' && d.repete_meses ? ' · ' + esc((REPETE.filter(function (r) { return Number(r[0]) === d.repete_meses; })[0] || [0, 'a cada ' + d.repete_meses + ' meses'])[1].toLowerCase()) : '') + '</small></div>' +
        (d.tipo === 'prazo' ? '<button type="button" class="mini" data-data-resolver="' + d.id + '">Resolvi</button>' : '') +
        '<button type="button" class="icone pequeno" data-data-apagar="' + d.id + '" aria-label="Apagar ' + esc(d.titulo) + '">' + lixeira + '</button></div>';
    };
    var tipos = [['prazo', 'Prazo'], ['aniversario', 'Aniversário']].map(function (t) {
      return '<button type="button" class="mini' + (dia.tipoData === t[0] ? ' ativo' : '') + '" aria-pressed="' + (dia.tipoData === t[0]) + '" data-data-tipo="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    return '<section class="projeto" id="sec-datas"><div class="projeto-topo"><h3>Datas</h3><span class="fase">' + l.length + ' marcada' + (l.length === 1 ? '' : 's') + '</span></div>' +
      '<p class="painel-dica">Prazos e aniversários. Diga à Jean: "o IPVA vence dia 15/01", "trocar o filtro de água a cada 6 meses, o próximo é em março", "o aniversário da minha mãe é 12/03". Ela avisa no Telegram às 9h (prazo: 7 dias antes, 1 dia antes e no dia; aniversário: na véspera e no dia).</p>' +
      (l.length ? l.map(linha).join('') : '<p class="painel-vazio">Nenhuma data marcada.</p>') +
      '<form class="lembrete-novo" id="data-nova"><div class="esc-niveis" style="flex-basis:100%">' + tipos + '</div>' +
      '<input type="text" id="dt-titulo" maxlength="120" placeholder="' + (dia.tipoData === 'aniversario' ? 'De quem (ex.: Mãe)' : 'O que vence (ex.: IPVA do carro)') + '" aria-label="' + (dia.tipoData === 'aniversario' ? 'De quem é o aniversário' : 'O que vence') + '">' +
      '<input type="date" id="dt-data" aria-label="Data">' +
      (dia.tipoData === 'prazo' ? '<select id="dt-repete" aria-label="Repetir">' + REPETE.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select>' : '') +
      '<button type="submit" class="mini">Marcar</button></form><p class="erro" id="dt-erro" hidden></p>' +
      (f.length ? '<details><summary>' + f.length + ' resolvida' + (f.length > 1 ? 's' : '') + '</summary>' + f.map(function (d) {
        return '<div class="linha"><div class="linha-texto"><span class="etiqueta">' + esc(dm(d.data)) + '</span> ' + esc(d.titulo) + '</div><button type="button" class="mini" data-data-reabrir="' + d.id + '">Reabrir</button></div>';
      }).join('') + '</details>' : '') + '</section>';
  }
  function secaoHabitos() {
    var l = dia.dados.habitos;
    var linhas = l.map(function (h) {
      var bat = h.nesta_semana >= h.meta_semana;
      return '<div class="habito"><div class="habito-topo"><strong>' + esc(h.nome.charAt(0).toUpperCase() + h.nome.slice(1)) + '</strong>' +
        '<span class="ag-detalhe">' + h.nesta_semana + ' de ' + h.meta_semana + ' nesta semana' + (bat ? ' · meta batida 🎉' : '') + (h.semanas_seguidas_batidas > 1 ? ' · ' + h.semanas_seguidas_batidas + ' semanas seguidas' : '') + '</span>' +
        '<button type="button" class="icone pequeno" data-habito-apagar="' + h.id + '" aria-label="Apagar o hábito ' + esc(h.nome) + '">' + lixeira + '</button></div>' +
        '<div class="habito-dias" role="group" aria-label="Últimos 7 dias de ' + esc(h.nome) + '">' + h.ultimos_7_dias.map(function (d) {
          return '<button type="button" class="dia-marca' + (d.feito ? ' feito' : '') + '" aria-pressed="' + d.feito + '" data-habito="' + h.id + '" data-dia="' + d.dia + '" aria-label="' + esc(d.semana + ' ' + dm(d.dia)) + (d.feito ? ', feito' : ', não feito') + '">' +
            '<span>' + esc(d.semana) + '</span><b>' + (d.feito ? '✓' : d.dia.slice(8, 10)) + '</b></button>';
        }).join('') + '</div></div>';
    }).join('');
    var vezes = [7, 6, 5, 4, 3, 2, 1].map(function (n) { return '<option value="' + n + '"' + (n === 3 ? ' selected' : '') + '>' + (n === 7 ? 'Todo dia' : n + 'x por semana') + '</option>'; }).join('');
    return '<section class="projeto" id="sec-habitos"><div class="projeto-topo"><h3>Hábitos</h3><span class="fase">' + l.length + '</span></div>' +
      '<p class="painel-dica">Toque no dia para marcar. Pela conversa: "fui na academia", "li ontem", "como estou essa semana?".</p>' +
      (l.length ? linhas : '<p class="painel-vazio">Nenhum hábito ainda.</p>') +
      '<form class="lembrete-novo" id="habito-novo"><input type="text" id="hb-nome" maxlength="40" placeholder="Hábito (ex.: academia)" aria-label="Hábito">' +
      '<select id="hb-vezes" aria-label="Meta">' + vezes + '</select><button type="submit" class="mini">Criar</button></form><p class="erro" id="hb-erro" hidden></p></section>';
  }
  function secaoCardapio() {
    var c = dia.dados.cardapio;
    if (!c) return '<section class="projeto" id="sec-cardapio"><div class="projeto-topo"><h3>Cardápio da semana</h3></div>' +
      '<p class="painel-dica">Peça à Jean: "monta o cardápio da semana". Ela combina com você, salva aqui e põe os ingredientes na lista de compras. "Acabou o café" também vai direto para a lista.</p></section>';
    return '<section class="projeto" id="sec-cardapio"><div class="projeto-topo"><h3>Cardápio da semana</h3><span class="fase">desde ' + esc(dm(c.semana_de)) + '</span></div>' +
      '<div class="cardapio">' + c.dias.map(function (d) {
        return '<div class="cardapio-dia"><strong>' + esc(d.dia) + '</strong>' + (d.almoco ? '<span><span class="ag-detalhe">Almoço</span> ' + esc(d.almoco) + '</span>' : '') + (d.jantar ? '<span><span class="ag-detalhe">Jantar</span> ' + esc(d.jantar) + '</span>' : '') + '</div>';
      }).join('') + '</div>' +
      (c.ingredientes && c.ingredientes.length ? '<p class="ag-detalhe">Ingredientes: ' + esc(c.ingredientes.join(', ')) + '</p>' : '') +
      '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="link perigo" data-cardapio-apagar>Apagar cardápio</button></div></section>';
  }
  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id === 'data-nova') {
      ev.preventDefault();
      var t = $('dt-titulo').value.trim(), d = $('dt-data').value, er = $('dt-erro');
      er.hidden = true;
      if (!t || !d) { er.textContent = dia.tipoData === 'aniversario' ? 'Escreva de quem é e a data.' : 'Escreva o que vence e a data.'; er.hidden = false; return; }
      try {
        await api('/dia-a-dia/datas', { method: 'POST', body: JSON.stringify({ tipo: dia.tipoData, titulo: t, data: d, repete_meses: $('dt-repete') ? Number($('dt-repete').value) : 0 }) });
        $('dt-titulo').value = ''; $('dt-data').value = '';
        await carregarDia();
      } catch (e) { er.textContent = erroDeRede(e); er.hidden = false; }
    }
    if (ev.target.id === 'habito-novo') {
      ev.preventDefault();
      var n = $('hb-nome').value.trim(), eh = $('hb-erro');
      eh.hidden = true;
      if (!n) { eh.textContent = 'Escreva o hábito.'; eh.hidden = false; return; }
      try { await api('/dia-a-dia/habitos', { method: 'POST', body: JSON.stringify({ nome: n, vezes_semana: Number($('hb-vezes').value) }) }); $('hb-nome').value = ''; await carregarDia(); }
      catch (e) { eh.textContent = erroDeRede(e); eh.hidden = false; }
    }
  });
  function pedirConfirmacao(pend, titulo, texto, botao) {
    apagarPendente = pend;
    $('confirmar-titulo').textContent = titulo;
    $('confirmar-texto').textContent = texto;
    $('confirmar-sim').textContent = botao;
    mostrarErro($('janela-confirmar'), '');
    $('janela-confirmar').showModal();
  }
  corpoPainel.addEventListener('click', async function (ev) {
    if (abaAtual !== 'dia') return;
    if (ev.target.closest('[data-dia-recarregar]')) { dia.erro = ''; desenharDia(); return carregarDia(); }
    var tp = ev.target.closest('[data-data-tipo]');
    if (tp) { dia.tipoData = tp.dataset.dataTipo; desenharDia(); if ($('dt-titulo')) $('dt-titulo').focus(); return; }
    var b;
    if ((b = ev.target.closest('[data-data-resolver]'))) {
      b.disabled = true;
      try { var r = await api('/dia-a-dia/datas/' + b.dataset.dataResolver + '/resolver', { method: 'POST', body: '{}' }); if (r.proxima) alertaPainel('Resolvido. A próxima vez ficou para ' + dm(r.proxima) + '/' + r.proxima.slice(0, 4) + '.'); await carregarDia(); }
      catch (e) { b.disabled = false; alertaPainel(erroDeRede(e)); }
      return;
    }
    if ((b = ev.target.closest('[data-data-reabrir]'))) {
      b.disabled = true;
      try { await api('/dia-a-dia/datas/' + b.dataset.dataReabrir + '/reabrir', { method: 'POST', body: '{}' }); await carregarDia(); }
      catch (e) { b.disabled = false; alertaPainel(erroDeRede(e)); }
      return;
    }
    if ((b = ev.target.closest('.dia-marca'))) {
      var feito = b.getAttribute('aria-pressed') !== 'true';
      b.disabled = true;
      try { await api('/dia-a-dia/habitos/' + b.dataset.habito + '/dia', { method: 'PUT', body: JSON.stringify({ dia: b.dataset.dia, marcado: feito }) }); await carregarDia(); }
      catch (e) { b.disabled = false; alertaPainel(erroDeRede(e)); }
      return;
    }
    if ((b = ev.target.closest('[data-data-apagar]'))) return pedirConfirmacao({ tipo: 'dia-a-dia/datas', id: b.dataset.dataApagar }, 'Apagar a data?', '"' + b.closest('.linha').querySelector('strong').textContent + '" sai da lista e não será mais avisada.', 'Apagar');
    if ((b = ev.target.closest('[data-habito-apagar]'))) return pedirConfirmacao({ tipo: 'dia-a-dia/habitos', id: b.dataset.habitoApagar }, 'Apagar o hábito?', '"' + b.closest('.habito').querySelector('strong').textContent + '" e todo o histórico dele serão apagados. Não dá para desfazer.', 'Apagar');
    if (ev.target.closest('[data-cardapio-apagar]')) return pedirConfirmacao({ tipo: 'dia-a-dia/cardapio' }, 'Apagar o cardápio?', 'O cardápio da semana sai daqui. A lista de compras continua como está.', 'Apagar');
  });

  // ---------------------------------------------------------------- Casa (19/12)
  // Aparelhos Smart Life/Tuya (servidor: projetos/jean/casa.js). Liga/desliga aqui; cor e
  // brilho pela conversa ("deixa a fita em azul").
  var casa = { dados: null, carregando: false, erro: '' };
  async function carregarCasa() {
    if (casa.carregando || embutido) return;
    casa.carregando = true;
    var antes = JSON.stringify([casa.dados, casa.erro]);
    try { casa.dados = await api('/casa'); casa.erro = ''; }
    catch (e) { casa.erro = erroDeRede(e); }
    finally { casa.carregando = false; }
    if (!painel.hidden && ehAgenda() && JSON.stringify([casa.dados, casa.erro]) !== antes) desenharAgenda();
  }
  var TIPO_CASA = { luz: 'Luz', fita: 'Fita de LED', tomada: 'Tomada', interruptor: 'Interruptor', ventilador: 'Ventilador', outro: 'Só leitura' };
  // ---- Modo painel (20/12, pedido do dono): este aparelho é o tablet do setup (quadro.js)
  // 29/12: Privacidade e segurança (ideias 3 e 4 da avaliação do OpenJarvis): para onde vão os
  // dados, o que o escudo e o filtro seguraram e o "Sempre pode".
  var seg = { dados: null, carregando: false, erro: '' };
  async function carregarSeguranca() {
    if (seg.carregando || embutido) return;
    seg.carregando = true;
    var antes = JSON.stringify([seg.dados, seg.erro]);
    try { seg.dados = await api('/seguranca'); seg.erro = ''; }
    catch (e) { seg.erro = erroDeRede(e); }
    finally { seg.carregando = false; }
    if (!painel.hidden && abaAtual === 'ajustes' && JSON.stringify([seg.dados, seg.erro]) !== antes) desenharAgenda();
  }
  function secaoSeguranca() {
    if (embutido) return '';
    var h = '<section class="projeto" id="sec-seguranca"><div class="projeto-topo"><h3>Privacidade e segurança</h3></div><p class="erro" data-erro hidden></p>';
    if (seg.erro) return h + '<p class="erro">' + esc(seg.erro) + '</p><button type="button" class="mini" data-seg-recarregar>Tentar de novo</button></section>';
    if (!seg.dados) return h + '<p class="vazio-lateral">Carregando...</p></section>';
    var d = seg.dados, s = d.semana;
    h += '<p class="ag-detalhe">Últimos 7 dias: <b>' + s.ocultos + '</b> ' + (s.ocultos === 1 ? 'dado sensível ocultado' : 'dados sensíveis ocultados') + ' antes de ir ao Gemini · <b>' +
      s.suspeitos + '</b> ' + (s.suspeitos === 1 ? 'texto suspeito' : 'textos suspeitos') + ' de fora · <b>' + s.cartoes + '</b> ' + (s.cartoes === 1 ? 'ação segurada' : 'ações seguradas') + ' pelo escudo.</p>';
    if (d.alertas && d.alertas.length) {
      h += '<ul class="seg-alertas">' + d.alertas.map(function (a) { return '<li><span class="mon-hora">' + data(a.quando) + ' ' + horaDe(a.quando) + '</span> ' + esc(a.texto) + '</li>'; }).join('') + '</ul>';
    }
    h += '<h4 class="seg-titulo">Sempre pode</h4>';
    var lib = d.sempre.liberadas;
    h += lib.length
      ? '<p class="ag-detalhe">Faço sozinha, sem cartão (fora de missões e depois de ler conteúdo de fora):</p><ul class="seg-lista">' + lib.map(function (x) {
          return '<li><span>' + esc(x.rotulo) + '</span><button type="button" class="mini" data-sempre-revogar="' + esc(x.ferramenta) + '">Voltar a perguntar</button></li>';
        }).join('') + '</ul>'
      : '<p class="ag-detalhe">Nada liberado: tudo que grava algo vem num cartão. Para liberar um tipo, toque em "Sempre pode" no cartão. Apagar, desmarcar e concluir sempre perguntam.</p>';
    h += '<h4 class="seg-titulo">Para onde vão os seus dados</h4>';
    h += d.destinos.map(function (x) {
      return '<details class="seg-destino"><summary><span>' + esc(x.nome) + '</span><span class="fase">' + (x.ligado ? 'Em uso' : 'Desligado') + '</span></summary>' +
        '<p class="seg-rotulo">O que vai</p><ul>' + x.vai.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
        '<p class="seg-rotulo">O que nunca vai</p><ul>' + x.nunca.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
        (x.nota ? '<p class="ag-detalhe">' + esc(x.nota) + '</p>' : '') + '</details>';
    }).join('');
    return h + '</section>';
  }
  corpoPainel.addEventListener('click', async function (ev) {
    if (ev.target.closest('[data-seg-recarregar]')) { seg.erro = ''; seg.dados = null; desenharAgenda(); return carregarSeguranca(); }
    var b = ev.target.closest('[data-sempre-revogar]');
    if (!b) return;
    b.disabled = true;
    try { await api('/sempre-pode/' + encodeURIComponent(b.dataset.sempreRevogar), { method: 'DELETE' }); seg.dados = null; await carregarSeguranca(); }
    catch (e) { b.disabled = false; mostrarErro(b.closest('section'), erroDeRede(e)); }
  });

  // 28/12: cópia de segurança (arquivo .json; sem senhas, tokens nem chaves Pix).
  function secaoCopia() {
    return '<section class="projeto" id="sec-copia"><div class="projeto-topo"><h3>Cópia de segurança</h3></div>' +
      '<p class="ag-detalhe">Baixa um arquivo com memórias, notas, tarefas, caderno, listas, lembretes, rotinas e o Financeiro inteiro, para guardar fora da nuvem. Não leva senhas, tokens, chaves Pix nem as conversas.</p>' +
      '<a class="mini botao-link" href="' + API + '/copia" download>Baixar cópia</a></section>';
  }
  // 30/12: tema e sons deste aparelho (tema.js, sons.js)
  function secaoAparencia() {
    return '<section class="projeto" id="sec-aparencia"><div class="projeto-topo"><h3>Aparência e sons</h3></div>' +
      '<fieldset class="temas"><legend>Tema</legend>' + TemaJean.lista.map(function (t) {
        var c = TemaJean.coresDe(t.id);
        return '<label><input type="radio" name="tema" value="' + t.id + '"' + (TemaJean.atual() === t.id ? ' checked' : '') + '><i aria-hidden="true" style="background:radial-gradient(circle at 40% 35%,rgb(' + c.particulas[0] + '),rgb(' + c.particulas[2] + ') 40%,rgb(' + c.particulas[5] + ') 78%)"></i><span>' + esc(t.nome) + '<small>' + esc(t.desc) + '</small></span></label>';
      }).join('') + '</fieldset>' +
      '<label class="chave"><input type="checkbox" id="sons-ligados"' + (SonsJean.ligado() ? ' checked' : '') + '> <span>Sons curtos da interface</span></label>' +
      '<p class="ag-detalhe">Vale só neste aparelho, também no Financeiro e nos Treinos. Os sons calam com o "não perturbe" e na conversa por voz.</p></section>';
  }
  corpoPainel.addEventListener('change', function (ev) {
    if (ev.target.name === 'tema') TemaJean.mudar(ev.target.value);
    if (ev.target.id === 'sons-ligados') SonsJean.ligar(ev.target.checked);
  });
  function secaoPainel() {
    if (embutido) return '';
    var q = QuadroJean.situacao();
    var h = '<section class="projeto" id="sec-painel"><div class="projeto-topo"><h3>Modo painel</h3><span class="fase">' + (q.painel ? 'Ligado neste aparelho' : 'Desligado') + '</span></div>' +
      '<label class="chave"><input type="checkbox" id="painel-ligado"' + (q.painel ? ' checked' : '') + '> <span>Este aparelho é o painel do setup (tablet)</span></label>' +
      '<p class="ag-detalhe">Ligado, a tela não apaga com a Jean aberta e, depois de 2 min parada, mostra o quadro: hora, clima de Caraguatatuba, agenda, lembretes e Cortex. Um toque ou "Jean" volta. Deixe desligado no PC.</p>';
    if (q.painel) {
      h += '<p class="ag-detalhe">Tela sempre ligada: ' + (q.tela_ligada ? 'sim' : q.pode_manter ? 'ainda não (toque na tela uma vez)' : 'este navegador não deixa (ajuste o tempo de tela nas configurações do tablet)') + '.</p>';
      h += q.instalada ? '<p class="ag-detalhe">Instalada na tela inicial: sim.</p>'
        : q.pode_instalar ? '<button type="button" class="mini" data-painel-instalar>Instalar na tela inicial</button> '
        : '<p class="ag-detalhe">Para abrir em tela cheia: menu ⋮ do Chrome › "Adicionar à tela inicial" (ou "Instalar app") e abra a Jean pelo ícone.</p>';
      h += '<button type="button" class="mini" data-painel-ver>Ver o quadro agora</button>';
    }
    return h + '</section>';
  }
  corpoPainel.addEventListener('change', function (ev) {
    if (ev.target.id === 'painel-ligado') { QuadroJean.ligarPainel(ev.target.checked); desenharAgenda(); }
  });
  corpoPainel.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-painel-instalar]')) QuadroJean.instalar().then(function () { desenharAgenda(); });
    if (ev.target.closest('[data-painel-ver]')) { abrirPainel(false); QuadroJean.mostrar(); }
  });

  function secaoCasa() {
    if (embutido) return '';
    var d = casa.dados, topo = function (fase) { return '<section class="projeto" id="sec-casa"><div class="projeto-topo"><h3>Casa</h3><span class="fase">' + fase + '</span></div>'; };
    if (!d) return topo(casa.erro ? 'Erro' : '...') + (casa.erro ? '<p class="erro">' + esc(casa.erro) + ' <button type="button" class="link" data-casa-recarregar>Tentar de novo</button></p>' : '<p class="painel-dica">Carregando...</p>') + '</section>';
    var h;
    if (!d.configurada) {
      h = topo('Não conectada') + '<p class="painel-dica">A Jean controla luzes, fitas de LED, tomadas, interruptores e ventiladores do app <strong>Smart Life / Tuya</strong> e, com um controle infravermelho Smart Life, a TV e o ar-condicionado, por voz, texto ou Telegram, mesmo com o tablet desligado.</p>' +
        '<p class="ag-detalhe">Falta: um aparelho no app Smart Life e o acesso da Jean na plataforma da Tuya (dois segredos no Cloudflare). O passo a passo está na ficha da Jean (Casa). As cenas abaixo já podem ser montadas.</p>';
    } else {
      var qtd = d.aparelhos.filter(function (a) { return a.categoria !== 'wnykq'; }).length + (d.controles || []).length;
      h = topo(qtd + ' aparelho' + (qtd === 1 ? '' : 's'));
      if (d.erro) h += '<p class="erro">' + esc(d.erro) + ' <button type="button" class="link" data-casa-recarregar>Tentar de novo</button></p>';
      else if (!d.aparelhos.length) h += '<p class="painel-vazio">Nenhum aparelho. Cadastre no app Smart Life e ligue a conta do app ao projeto da Tuya.</p>';
      h += d.aparelhos.filter(function (a) { return a.categoria !== 'wnykq'; }).map(function (a) {
        var estado = !a.online ? 'Desconectado' : a.ligado === true ? 'Ligado' : a.ligado === false ? 'Desligado' : '';
        var botoes = a.controla && a.online
          ? '<button type="button" class="mini" data-casa-id="' + esc(a.id) + '" data-casa-acao="' + (a.ligado ? 'desligar' : 'ligar') + '">' + (a.ligado ? 'Desligar' : 'Ligar') + '</button>' : '';
        return '<div class="mon-linha casa-linha"><span>' + esc(a.nome) + ' <span class="ag-detalhe">· ' + esc(TIPO_CASA[a.tipo] || a.tipo) + (estado ? ' · ' + estado : '') + '</span></span>' + botoes + '</div>';
      }).join('');
      // 28/12 (ideia 2): controles infravermelhos (TV, ar)
      h += (d.controles || []).map(function (c) {
        var b = function (acao, rotulo, valor) { return '<button type="button" class="mini" data-casa-id="' + esc(c.id) + '" data-casa-acao="' + acao + '"' + (valor ? ' data-casa-valor="' + valor + '"' : '') + (c.online ? '' : ' disabled') + '>' + rotulo + '</button>'; };
        var botoes = c.tipo === 'ar'
          ? b('ligar', 'Ligar') + b('desligar', 'Desligar') + '<select class="mini" data-ar-temp="' + esc(c.id) + '" aria-label="Temperatura de ' + esc(c.nome) + '"' + (c.online ? '' : ' disabled') + '><option value="">°C</option>' + [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28].map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>'
          : b('ligar', 'Liga/desliga') + b('volume_menos', 'Vol −') + b('volume_mais', 'Vol +') + b('mudo', 'Mudo');
        return '<div class="mon-linha casa-linha casa-controle"><span>' + esc(c.nome) + ' <span class="ag-detalhe">· ' + (c.tipo === 'ar' ? 'Ar (IR)' : c.tipo === 'tv' ? 'TV (IR)' : 'Controle IR') + (c.online ? '' : ' · Desconectado') + '</span></span><span class="casa-botoes">' + botoes + '</span></div>';
      }).join('');
      h += '<p class="ag-detalhe">Pela conversa: "deixa a fita em azul", "liga a TV", "ar em 23 graus", "aumenta o volume". Fechadura, portão, câmera e alarme ficam fora.</p>';
    }
    h += secaoCenas(d) + secaoPresenca(d);
    return h + '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="link" data-casa-recarregar>Atualizar</button></div>' +
      '<p class="erro" id="casa-erro" hidden></p></section>';
  }

  // 28/12 (ideia 1): cenas - um nome e uma lista de passos (aparelho, ação, valor)
  var ACOES_CENA = [['ligar', 'Ligar'], ['desligar', 'Desligar'], ['cor', 'Cor'], ['brilho', 'Brilho %'], ['branco', 'Luz branca'], ['temperatura', 'Ar: graus'], ['modo', 'Ar: modo'], ['volume_mais', 'TV: volume +'], ['volume_menos', 'TV: volume −'], ['mudo', 'TV: mudo'], ['canal', 'TV: canal']];
  var COM_VALOR = { cor: 'azul', brilho: '50', branco: 'quente', temperatura: '23', modo: 'frio', volume_mais: 'vezes', volume_menos: 'vezes', canal: 'nº' };
  var cenaEditando = null, cenaJaLida = false; // { id?, nome, passos: [] }
  function nomeAcao(a) { var x = ACOES_CENA.filter(function (y) { return y[0] === a; })[0]; return x ? x[1].replace(/^(Ar|TV): /, '') : a; }
  function secaoCenas(d) {
    var l = d.cenas || [];
    var h = '<h4 id="titulo-cenas">Cenas</h4><p class="ag-detalhe">Um comando faz várias coisas: "Jean, modo cinema". Também dá para pedir à Jean: "cria a cena boa noite: apaga tudo e desliga a TV".</p>';
    h += l.length ? l.map(function (c) {
      return '<div class="linha"><div class="linha-texto"><strong>' + esc(c.nome) + '</strong><small class="ag-detalhe">' + c.passos.map(function (p) { return esc(p.aparelho) + ': ' + esc(nomeAcao(p.acao)) + (p.valor ? ' ' + esc(p.valor) : ''); }).join(' · ') + '</small></div>' +
        '<button type="button" class="mini" data-cena-rodar="' + c.id + '"' + (d.configurada ? '' : ' disabled title="A casa ainda não está conectada"') + '>Rodar</button>' +
        '<button type="button" class="mini" data-cena-editar="' + c.id + '">Editar</button>' +
        '<button type="button" class="icone pequeno" data-cena-apagar="' + c.id + '" aria-label="Apagar a cena ' + esc(c.nome) + '">' + lixeira + '</button></div>';
    }).join('') : '<p class="painel-vazio">Nenhuma cena ainda.</p>';
    if (!cenaEditando) return h + '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="mini" data-cena-nova>+ Nova cena</button></div>';
    var nomes = (d.aparelhos || []).filter(function (a) { return a.controla; }).map(function (a) { return a.nome; }).concat((d.controles || []).map(function (c) { return c.nome; }));
    h += '<form class="cena-form" id="cena-form" aria-labelledby="titulo-cena-form"><p id="titulo-cena-form"><strong>' + (cenaEditando.id ? 'Editar cena' : 'Nova cena') + '</strong></p>' +
      '<input type="text" id="cena-nome" maxlength="40" placeholder="Nome (ex.: cinema)" aria-label="Nome da cena" value="' + esc(cenaEditando.nome || '') + '">' +
      '<datalist id="cena-aparelhos">' + nomes.concat(['tudo', 'tv', 'ar']).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      cenaEditando.passos.map(function (p, i) {
        return '<div class="cena-passo" data-passo="' + i + '"><input type="text" class="p-aparelho" list="cena-aparelhos" maxlength="60" placeholder="Aparelho (ex.: luz da sala)" aria-label="Aparelho do passo ' + (i + 1) + '" value="' + esc(p.aparelho || '') + '">' +
          '<select class="p-acao" aria-label="Ação do passo ' + (i + 1) + '">' + ACOES_CENA.map(function (a) { return '<option value="' + a[0] + '"' + (p.acao === a[0] ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select>' +
          '<input type="text" class="p-valor" maxlength="30" placeholder="' + esc(COM_VALOR[p.acao] || '') + '" aria-label="Valor do passo ' + (i + 1) + '" value="' + esc(p.valor || '') + '"' + (COM_VALOR[p.acao] ? '' : ' hidden') + '>' +
          '<button type="button" class="icone pequeno" data-passo-tirar="' + i + '" aria-label="Tirar o passo ' + (i + 1) + '">' + lixeira + '</button></div>';
      }).join('') +
      '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="mini" data-passo-mais>+ Passo</button>' +
      '<button type="submit" class="mini ativo">Salvar cena</button><button type="button" class="link" data-cena-cancelar>Cancelar</button></div><p class="erro" id="cena-erro" hidden></p></form>';
    return h;
  }
  function lerFormCena() {
    var f = $('cena-form');
    if (!f || !cenaEditando) return;
    cenaEditando.nome = $('cena-nome').value;
    cenaEditando.passos = [].map.call(f.querySelectorAll('.cena-passo'), function (el) {
      return { aparelho: el.querySelector('.p-aparelho').value.trim(), acao: el.querySelector('.p-acao').value, valor: el.querySelector('.p-valor').value.trim() };
    });
  }
  // 28/12 (ideia 3): chegando e saindo de casa pela localização em tempo real do Telegram
  function secaoPresenca(d) {
    var p = d.presenca || {}, l = d.cenas || [];
    var opcoes = function (sel) { return '<option value="">Nenhuma</option>' + l.map(function (c) { return '<option value="' + c.id + '"' + (sel === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join(''); };
    var estado = !p.casa_marcada ? 'Desligado' : p.estado === 'casa' ? '🏠 Em casa' : p.estado === 'fora' ? '🚪 Fora de casa' : 'Esperando a localização';
    return '<h4>Chegando e saindo de casa</h4>' +
      '<div class="mon-linha"><span>Agora</span><strong>' + estado + (p.casa_marcada && p.desde ? ' <span class="ag-detalhe">desde ' + esc(data(p.desde)) + ' ' + esc(horaDe(p.desde)) + '</span>' : '') + '</strong></div>' +
      (p.casa_marcada ? '' : '<p class="ag-detalhe">Para ligar: no Telegram, na conversa com a Jean, toque em 📎 › Localização › "Compartilhar localização em tempo real" › "Até eu desativar", estando em casa, e toque em "Estou em casa". Só fica guardado o ponto da casa e se você está dentro ou fora; por onde você anda não fica guardado.</p>') +
      '<div class="presenca-cenas"><label for="pr-chegar">Ao chegar, rodar</label><select id="pr-chegar" data-presenca="cena_chegar">' + opcoes(p.cena_chegar) + '</select>' +
      '<label for="pr-sair">Ao sair, rodar</label><select id="pr-sair" data-presenca="cena_sair">' + opcoes(p.cena_sair) + '</select></div>' +
      '<label class="chave"><input type="checkbox" id="pr-avisar"' + (p.avisar !== false ? ' checked' : '') + '> <span>Avisar no Telegram quando eu chegar e sair</span></label>' +
      (p.casa_marcada ? '<div class="proposta-botoes" style="justify-content:flex-start"><button type="button" class="link perigo" data-presenca-esquecer>Esquecer o ponto da casa</button></div>' : '');
  }
  corpoPainel.addEventListener('change', async function (ev) {
    if (ev.target.classList && ev.target.classList.contains('p-acao')) {
      var v = ev.target.parentNode.querySelector('.p-valor');
      v.hidden = !COM_VALOR[ev.target.value]; v.placeholder = COM_VALOR[ev.target.value] || '';
      return;
    }
    var at = ev.target.dataset && ev.target.dataset.arTemp;
    if (at && ev.target.value) {
      ev.target.disabled = true;
      try { var r = await api('/casa', { method: 'POST', body: JSON.stringify({ aparelho: at, acao: 'temperatura', valor: ev.target.value }) }); alertaPainel(r.frase || 'Pronto.'); }
      catch (e) { alertaPainel(erroDeRede(e)); }
      ev.target.disabled = false; ev.target.value = '';
      return;
    }
    var campo = ev.target.dataset && ev.target.dataset.presenca;
    if (campo || ev.target.id === 'pr-avisar') {
      var corpo = {};
      if (campo) corpo[campo] = ev.target.value ? Number(ev.target.value) : null; else corpo.avisar = ev.target.checked;
      try { casa.dados.presenca = await api('/casa/presenca', { method: 'PATCH', body: JSON.stringify(corpo) }); }
      catch (e) { alertaPainel(erroDeRede(e)); }
    }
  });
  corpoPainel.addEventListener('submit', async function (ev) {
    if (ev.target.id !== 'cena-form') return;
    ev.preventDefault();
    lerFormCena();
    var er = $('cena-erro'), passos = cenaEditando.passos.filter(function (p) { return p.aparelho; });
    er.hidden = true;
    if (!cenaEditando.nome.trim()) { er.textContent = 'Dê um nome à cena.'; er.hidden = false; return; }
    if (!passos.length) { er.textContent = 'Preencha pelo menos um passo (aparelho e ação).'; er.hidden = false; return; }
    try {
      await api('/casa/cenas' + (cenaEditando.id ? '/' + cenaEditando.id : ''), { method: cenaEditando.id ? 'PUT' : 'POST', body: JSON.stringify({ nome: cenaEditando.nome, passos: passos }) });
      cenaEditando = null; casa.dados = null; await carregarCasa();
    } catch (e) { er.textContent = erroDeRede(e); er.hidden = false; }
  });
  corpoPainel.addEventListener('click', async function (ev) {
    var b;
    if (ev.target.closest('[data-cena-nova]')) { cenaJaLida = true; cenaEditando = { nome: '', passos: [{ aparelho: '', acao: 'ligar', valor: '' }] }; desenharAgenda(); if ($('cena-nome')) $('cena-nome').focus(); return; }
    if ((b = ev.target.closest('[data-cena-editar]'))) {
      var c = casa.dados.cenas.filter(function (x) { return x.id === Number(b.dataset.cenaEditar); })[0];
      cenaJaLida = true; cenaEditando = { id: c.id, nome: c.nome, passos: c.passos.map(function (p) { return Object.assign({}, p); }) };
      desenharAgenda(); if ($('cena-nome')) $('cena-nome').focus(); return;
    }
    if (ev.target.closest('[data-cena-cancelar]')) { cenaEditando = null; desenharAgenda(); return; }
    if (ev.target.closest('[data-passo-mais]')) { lerFormCena(); cenaJaLida = true; if (cenaEditando.passos.length < 15) cenaEditando.passos.push({ aparelho: '', acao: 'ligar', valor: '' }); desenharAgenda(); var ps = document.querySelectorAll('.cena-passo .p-aparelho'); if (ps.length) ps[ps.length - 1].focus(); return; }
    if ((b = ev.target.closest('[data-passo-tirar]'))) { lerFormCena(); cenaJaLida = true; cenaEditando.passos.splice(Number(b.dataset.passoTirar), 1); if (!cenaEditando.passos.length) cenaEditando.passos.push({ aparelho: '', acao: 'ligar', valor: '' }); desenharAgenda(); return; }
    if ((b = ev.target.closest('[data-cena-rodar]'))) {
      b.disabled = true;
      try { var r = await api('/casa/cenas/' + b.dataset.cenaRodar + '/rodar', { method: 'POST', body: '{}' }); alertaPainel(r.frase); }
      catch (e) { alertaPainel(erroDeRede(e)); }
      b.disabled = false; return;
    }
    if ((b = ev.target.closest('[data-cena-apagar]'))) return pedirConfirmacao({ tipo: 'casa/cenas', id: b.dataset.cenaApagar }, 'Apagar a cena?', '"' + b.closest('.linha').querySelector('strong').textContent + '" deixa de existir (e sai de "chegar/sair de casa", se estiver lá).', 'Apagar');
    if (ev.target.closest('[data-presenca-esquecer]')) return pedirConfirmacao({ tipo: 'presenca-casa' }, 'Esquecer o ponto da casa?', 'A Jean para de perceber quando você chega e sai. Para ligar de novo, mande a localização em tempo real no Telegram estando em casa.', 'Esquecer');
  });
  corpoPainel.addEventListener('click', async function (ev) {
    if (ev.target.closest('[data-casa-recarregar]')) { casa.erro = ''; casa.dados = null; desenharAgenda(); return carregarCasa(); }
    var b = ev.target.closest('[data-casa-acao]');
    if (!b) return;
    b.disabled = true;
    try {
      var rc = await api('/casa', { method: 'POST', body: JSON.stringify({ aparelho: b.getAttribute('data-casa-id'), acao: b.getAttribute('data-casa-acao'), valor: b.getAttribute('data-casa-valor') || '' }) });
      if (/:/.test(b.getAttribute('data-casa-id'))) { b.disabled = false; if (rc.frase) alertaPainel(rc.frase); return; } // controle IR: não muda a lista
      await carregarCasa();
    } catch (e) { b.disabled = false; var er = $('casa-erro'); if (er) { er.textContent = erroDeRede(e); er.hidden = false; } }
  });

  // ---------------------------------------------------------------- Modo escuta (17/12)
  // Chamar pelo nome sem tocar na tela. O ouvido e local (escuta.js); depois do nome, o
  // trecho vai ao servidor, que confere com o Gemini se o nome foi dito mesmo (/chamada).
  var NOME_ESCUTA = { desligada: 'Desligada', carregando: 'Preparando', toque: 'Precisa de um toque', ouvindo: 'Ouvindo', chamada: 'Ouvi o nome', ensinando: 'Aprendendo', pausada: 'Em pausa', erro: 'Com erro', indisponivel: 'Indisponível' };
  var chamadaEmCurso = false, ultimaEscuta = '';
  function textoEscuta(x) {
    if (x.estado === 'ouvindo') return 'Esperando ouvir "Jean".';
    if (x.estado === 'ensinando') return 'Aprendendo o seu jeito de chamar.';
    return x.detalhe || NOME_ESCUTA[x.estado] || '';
  }
  // 19/12: "Jean" ou o segundo nome escolhido (Aurora por padrão)
  function comoChamar(x, comReticencias) {
    var todos = ['Jean'].concat(x.apelidos || []).map(function (n) { return '"' + n + (comReticencias ? ', ...' : '') + '"'; });
    return todos.length > 1 ? todos.slice(0, -1).join(', ') + ' ou ' + todos[todos.length - 1] : todos[0];
  }
  function secaoEscuta() {
    if (embutido) return '';
    var x = EscutaJean.situacao();
    if (!EscutaJean.suportado) return '<section class="projeto"><div class="projeto-topo"><h3>Chamar pelo nome</h3><span class="fase">Indisponível</span></div><p class="painel-dica">Este navegador não consegue rodar a escuta. No tablet, use o Chrome.</p></section>';
    var niveis = Object.keys(EscutaJean.NIVEIS).map(function (k) {
      return '<button type="button" class="mini' + (x.nivel === k ? ' ativo' : '') + '" data-escuta-nivel="' + k + '" aria-pressed="' + (x.nivel === k) + '">' + EscutaJean.NIVEIS[k] + '</button>';
    }).join('');
    return '<section class="projeto" id="sec-escuta"><div class="projeto-topo"><h3>Chamar pelo nome</h3><span class="fase" id="esc-fase">' + esc(x.ligada ? NOME_ESCUTA[x.estado] || '' : 'Desligada') + '</span></div>' +
      '<p class="painel-dica">Diga ' + esc(comoChamar(x, true)) + ' perto do aparelho, sem tocar em nada. O ouvido roda aqui no aparelho: nada sai dele até ouvir o nome. Baixa 31 MB na primeira vez. Funciona com esta página aberta na frente e a tela acesa.</p>' +
      '<label class="chave"><input type="checkbox" id="esc-ligada"' + (x.ligada ? ' checked' : '') + '> <span>Ouvir quando chamarem ' + esc(comoChamar(x)) + ' neste aparelho</span></label>' +
      '<p class="ag-detalhe">"Djin" não existe em português e o ouvido do aparelho confunde com "gim", "tim" e "din". Por isso ela também atende por Sexta-Feira (do Homem de Ferro) e Trinity (de Matrix), só para chamar: continua sendo a Jean.</p>' +
      (x.ligada ? '<p class="ag-detalhe" id="esc-estado">' + esc(textoEscuta(x)) + '</p>' +
        '<label class="chave"><input type="checkbox" id="esc-responder"' + (responderChamada() ? ' checked' : '') + '> <span>Responder quando eu chamar ("Oi?", "Já vejo"). Desligado, fica só o bipe.</span></label>' +
        '<label class="chave"><input type="checkbox" id="esc-continuar"' + (continuarOuvindo() ? ' checked' : '') + '> <span>Depois de responder, continuar ouvindo uns segundos (dá para perguntar de novo sem dizer o nome; "obrigado" encerra)</span></label>' +
        '<label class="esc-mic"><span class="ag-detalhe">Microfone</span><select id="esc-mic"><option value="">Padrão do sistema</option></select></label>' +
        '<div class="esc-niveis"><span class="ag-detalhe">Sensibilidade</span>' + niveis + '</div>' +
        '<p class="painel-dica">Se ela não atende quando você chama, suba para Alta. Se atende sem ninguém chamar, desça para Baixa.</p>' +
        '<p class="ag-detalhe" id="esc-ouvi">' + esc(ouviTexto(x)) + '</p>' +
        '<div class="esc-diag" id="esc-diag">' + diagEscutaHtml(x) + '</div>' +
        '<div class="esc-testes" id="esc-testes">' + testesEscutaHtml(x) + '</div>' +
        '<div class="esc-ensino" id="esc-ensino">' + ensinoHtml(x) + '</div>' : '') +
      '</section>';
  }
  // 18/12: o dono chamava e ela nao atendia. Ensinar = ela aprende em que palavra o "Jean"
  // da pessoa vira (escuta.js) e passa a atender por ela neste aparelho.
  function ensinoHtml(x) {
    var h = '';
    if (x.estado === 'ensinando') {
      return '<p class="painel-dica"><strong>' + esc(x.detalhe) + '</strong></p>' +
        (x.ensino && x.ensino.tentativas.length ? '<p class="ag-detalhe">Até agora: ' + x.ensino.tentativas.map(function (t) { return '"' + esc(t) + '"'; }).join(', ') + '</p>' : '') +
        '<button type="button" class="mini" data-escuta-cancelar-ensino>Cancelar</button>';
    }
    var r = x.resultadoEnsino;
    if (r) {
      var ditas = ' (ouvi: ' + r.tentativas.map(function (t) { return '"' + esc(t) + '"'; }).join(', ') + ')';
      if (r.tipo === 'aprendeu') h += '<p class="painel-dica ok">Aprendi: quando ouvir "' + esc(r.palavras.join('" ou "')) + '", é você me chamando.' + ditas + '</p>';
      else if (r.tipo === 'ja_reconhecia') h += '<p class="painel-dica ok">Já reconheço o seu jeito de chamar' + ditas + '. Se ainda não atende, tente a sensibilidade Alta.</p>';
      else if (r.tipo === 'nada') h += '<p class="erro">Não ouvi nenhuma palavra em 45 s. Confira se o microfone deste aparelho é o que está perto de você e fale mais perto.</p>';
      else if (r.tipo === 'nao_aprendeu') h += '<p class="erro">Não consegui aprender' + ditas + '. ' + (r.comuns.length ? 'Virou uma palavra comum demais ("' + esc(r.comuns.join('", "')) + '"). ' : 'Cada vez saiu uma palavra diferente. ') + 'Tente falar mais perto, sem barulho, ou experimente "Ei, Jean".</p>';
    }
    if (x.aprendidas.length) h += '<p class="ag-detalhe">Também atende por: ' + x.aprendidas.map(function (w) { return '"' + esc(w) + '"'; }).join(', ') + ' <button type="button" class="link" data-escuta-esquecer>Esquecer</button></p>';
    if (x.estado === 'ouvindo') h += '<button type="button" class="mini" data-escuta-ensinar>Ensinar meu jeito de chamar</button>';
    return h;
  }
  // 19/12: o dono ficou preso em "1 de 4" duas vezes. Medidor ao vivo do microfone e o que o
  // ouvido esta fazendo, para saber em qual parte trava (o print disto basta para o Claude).
  function diagEscutaHtml(x) {
    var d = x.diag || {};
    if (!d.taxa) return '';
    var agora = Date.now(), cheio = 0.15;
    var vol = Math.min(100, Math.round((x.volume || 0) * 100 / cheio)), lim = Math.min(100, Math.round((x.limiar || 0) * 100 / cheio));
    var som = !d.somEm ? 'nenhum som chegou ainda' : agora - d.somEm > 2000 ? 'o som PAROU de chegar há ' + Math.round((agora - d.somEm) / 1000) + ' s' : 'chegando';
    var linhas = [
      'Microfone' + (d.nomeMicrofone ? ' "' + d.nomeMicrofone + '"' : '') + ': ' + som + (d.microfone && d.microfone !== 'live' ? ' (microfone ' + d.microfone + ')' : '') + ' · áudio ' + d.taxa + ' Hz ' + (d.som === 'running' ? 'ligado' : d.som),
      d.pausa ? 'Pausada: ' + d.pausa + ' (há ' + Math.round((agora - d.pausaDesde) / 1000) + ' s)' : 'Volume ' + (x.volume || 0).toFixed(3) + ' · conta como voz acima de ' + (x.limiar || 0).toFixed(3),
      'Frases fechadas: ' + d.frases + ' · respostas do ouvido: ' + d.resultados + ' (sem palavra: ' + d.frasesVazias + ') · som enviado: ' + x.enviados,
    ];
    return '<div class="esc-medidor" title="Volume do microfone; o traço é a partir de onde conta como voz"><span class="esc-vol" style="width:' + vol + '%"></span><span class="esc-lim" style="left:' + lim + '%"></span></div>' +
      linhas.map(function (l) { return '<p class="ag-detalhe">' + esc(l) + '</p>'; }).join('');
  }
  // 19/12: dois testes que separam "o motor não funciona neste aparelho" de "o microfone não
  // chega direito" (escuta.js), e o diagnóstico inteiro para copiar e colar para o Claude.
  function testesEscutaHtml(x) {
    var d = x.diag || {}, a = d.autoteste, g = d.gravacaoTeste, h = '';
    if (d.motorMudo) h += '<p class="erro">O ouvido recebeu ' + d.frases + ' frases e não respondeu nenhuma vez. Toque em "Testar o ouvido".</p>';
    h += '<div class="esc-botoes"><button type="button" class="mini" data-escuta-autoteste' + (a && a.rodando ? ' disabled' : '') + '>Testar o ouvido</button>' +
      '<button type="button" class="mini" data-escuta-gravar' + (d.gravando || (g && g.rodando) || x.estado !== 'ouvindo' ? ' disabled' : '') + '>' + (d.gravando ? 'Gravando 4 s... fale "Jean, que horas são?"' : 'Gravar 4 s e ver o que entendo') + '</button>' +
      '<button type="button" class="mini" data-escuta-copiar>Copiar diagnóstico</button></div>';
    if (a) {
      if (a.rodando) h += '<p class="ag-detalhe">Testando o ouvido com um áudio conhecido...</p>';
      else if (a.erro && !a.texto) h += '<p class="erro">Teste do ouvido: ' + esc(a.erro) + '. O motor não funciona neste aparelho/navegador.</p>';
      else h += '<p class="' + (a.acertos >= 3 ? 'painel-dica ok' : 'erro') + '">Teste do ouvido: ' + (a.acertos >= 3 ? 'funcionando' : 'entendeu mal') + ' (' + a.acertos + ' de ' + a.de + ' palavras, ' + (a.ms / 1000).toFixed(1) + ' s). Ouviu: "' + esc(a.texto) + '"</p>';
    }
    // 19/12: o que foi enviado ao Gemini na ultima chamada (tablet: chamada descartada com texto vazio)
    var c = d.ultimaCaptura, curl = EscutaJean.ultimaCapturaUrl && EscutaJean.ultimaCapturaUrl();
    if (c && curl) {
      h += '<p class="ag-detalhe">Última chamada (' + esc(c.em) + '): ' + c.segundos + ' s gravados depois do nome, volume original ' + c.pico.toFixed(3) + (c.pico < 0.02 ? ' (muito baixo)' : '') + ', aumentado ' + c.ganho + 'x. Ouça o que foi enviado:</p>' +
        '<audio controls src="' + curl + '" class="esc-audio"></audio>';
    }
    if (g) {
      if (g.rodando) h += '<p class="ag-detalhe">Lendo a gravação...</p>';
      else h += '<p class="ag-detalhe">Gravação (volume máximo ' + g.pico.toFixed(2) + (g.pico < 0.05 ? ', MUITO BAIXO' : '') + '): ' + (g.texto ? 'entendi "' + esc(g.texto) + '"' : 'não entendi nenhuma palavra') + (g.erro ? ' (' + esc(g.erro) + ')' : '') + '</p>';
      if (g.url) h += '<audio controls src="' + g.url + '" class="esc-audio"></audio>';
    }
    // 19/12: o dono pediu para remover os audios de teste depois de ouvir
    if (curl || (g && g.url)) h += '<p class="ag-detalhe"><button type="button" class="mini" data-escuta-apagar>Apagar gravações</button> Ficam só nesta página (não vão para o servidor) e somem sozinhas em 10 min.</p>';
    return h;
  }
  // 19/12: escolher o microfone da escuta aqui mesmo (headset no PC). É o mesmo da conversa por voz.
  async function preencherMicEscuta() {
    var sel = $('esc-mic'); if (!sel || sel.dataset.cheio) return;
    sel.dataset.cheio = '1';
    var lista = await VozJean.listarMicrofones().catch(function () { return []; }), atual = VozJean.microfoneEscolhido();
    sel.innerHTML = '<option value="">Padrão do sistema</option>' + lista.filter(function (m) { return m.id && m.id !== 'default'; })
      .map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === atual ? ' selected' : '') + '>' + esc(m.nome) + '</option>'; }).join('');
  }
  corpoPainel.addEventListener('change', function (ev) {
    if (ev.target.id !== 'esc-mic') return;
    VozJean.escolherMicrofone(ev.target.value);
    EscutaJean.reabrirMicrofone();
  });
  corpoPainel.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-escuta-autoteste]')) EscutaJean.autoteste();
    else if (ev.target.closest('[data-escuta-gravar]')) EscutaJean.gravarTeste();
    else if (ev.target.closest('[data-escuta-apagar]')) EscutaJean.apagarGravacoes();
    else if (ev.target.closest('[data-escuta-copiar]')) {
      var t = EscutaJean.textoDiagnostico(), b = ev.target.closest('[data-escuta-copiar]');
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { b.textContent = 'Copiado! Cole na conversa com o Claude'; })
        .catch(function () { window.prompt('Copie o diagnóstico:', t); });
    }
  });
  setInterval(function () { if ($('esc-mic') && !$('esc-mic').dataset.cheio && EscutaJean.situacao().estado === 'ouvindo') preencherMicEscuta(); }, 1000);
  setInterval(function () { var el = $('esc-diag'); if (el && EscutaJean.situacao().ligada) el.innerHTML = diagEscutaHtml(EscutaJean.situacao()); }, 300);
  function ouviTexto(x) {
    if (x.parcial) return 'Ouvindo agora: "' + x.parcial + '"';
    var partes = [];
    if (x.ouvi) partes.push('Último som que o ouvido reconheceu: "' + x.ouvi + '" às ' + LembretesJean.hora(new Date(x.ouviEm).toISOString()));
    if (x.chamadas) partes.push('ouviu o nome ' + x.chamadas + ' vez' + (x.chamadas === 1 ? '' : 'es') + ' nesta página');
    if (ultimaEscuta) partes.push(ultimaEscuta);
    return partes.join(' · ');
  }
  function desenharPilulaEscuta(x) {
    var b = $('escuta-pilula');
    b.hidden = !x.ligada || embutido;
    b.dataset.estado = x.estado;
    $('escuta-pilula-texto').textContent = x.estado === 'ouvindo' ? 'Diga ' + comoChamar(x) : x.estado === 'chamada' ? 'Pode falar' :
      x.estado === 'carregando' ? (x.progresso ? x.progresso + '%' : 'Preparando') : x.estado === 'toque' ? 'Toque para ouvir' : x.estado === 'ensinando' ? 'Aprendendo' : x.estado === 'pausada' ? 'Escuta em pausa' :
      x.estado === 'erro' || x.estado === 'indisponivel' ? 'Escuta parada' : 'Escuta';
    b.title = textoEscuta(x);
    if (x.estado === 'chamada' && !conversaVoz.ativa) Esfera.modo('ouvindo');
    // Agenda aberta: so os textos (sem redesenhar a aba inteira a cada som)
    if ($('esc-estado')) {
      $('esc-estado').textContent = textoEscuta(x); $('esc-fase').textContent = NOME_ESCUTA[x.estado] || ''; $('esc-ouvi').textContent = ouviTexto(x);
      var chave = JSON.stringify([x.estado, x.detalhe, x.ensino, x.resultadoEnsino, x.aprendidas]);
      if ($('esc-ensino').dataset.chave !== chave) { $('esc-ensino').dataset.chave = chave; $('esc-ensino').innerHTML = ensinoHtml(x); }
      var chaveT = JSON.stringify([x.estado, x.diag && x.diag.autoteste, x.diag && x.diag.gravando, x.diag && x.diag.gravacaoTeste, x.diag && x.diag.motorMudo, x.diag && x.diag.ultimaCaptura, !!(EscutaJean.ultimaCapturaUrl && EscutaJean.ultimaCapturaUrl())]);
      if ($('esc-testes') && $('esc-testes').dataset.chave !== chaveT) { $('esc-testes').dataset.chave = chaveT; $('esc-testes').innerHTML = testesEscutaHtml(x); }
    }
  }
  $('escuta-pilula').addEventListener('click', function () {
    var x = EscutaJean.situacao();
    if (x.estado === 'toque') return; // o toque ja destrava (escuta.js)
    abaAtual = 'ajustes';
    painel.querySelectorAll('[data-aba]').forEach(function (y) { y.classList.toggle('ativa', y.dataset.aba === 'ajustes'); y.setAttribute('aria-selected', y.dataset.aba === 'ajustes' ? 'true' : 'false'); });
    abrirPainel(true);
  });

  // Toque curto quando ouve o nome: a pessoa sabe que a Jean esta ouvindo.
  function bipe() {
    try {
      VozJean.destravar();
      var C = window.AudioContext || window.webkitAudioContext, c = new C(), o = c.createOscillator(), g = c.createGain();
      o.frequency.value = 880; o.frequency.setValueAtTime(1320, c.currentTime + 0.09);
      g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.22);
      o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
      setTimeout(function () { c.close(); }, 600);
    } catch (e) { /* sem som: segue */ }
  }

  // Aviso curto na tela quando a chamada não vira resposta (some sozinho em 8 s).
  function avisoEscuta(texto) {
    var el = $('escuta-aviso');
    if (!el) { el = document.createElement('div'); el.id = 'escuta-aviso'; el.className = 'escuta-aviso'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = 'Escuta: ' + texto; el.hidden = false;
    clearTimeout(avisoEscuta.t); avisoEscuta.t = setTimeout(function () { el.hidden = true; }, 8000);
  }
  // 20/12 (dono): ao ser chamada ela RESPONDE, não só muda a cor do ícone. Frases curtas, sem
  // o nome do dono (pode ser visita no tablet), sorteadas sem repetir a última. Tocam na hora:
  // ficam gravadas no aparelho com a voz dela (VozJean.prepararFalas).
  // 20/12 (dono: "um repertório solto, não sempre a mesma"): listas maiores, e ela evita as
  // últimas 6 de cada lista (guardadas no aparelho, valem depois de recarregar).
  var FALAS_CHAMADO = ['Oi?', 'Pode falar.', 'Tô ouvindo.', 'Oi, tô aqui.', 'Diga.', 'Sim?', 'Pois não?', 'Fala comigo.',
    'Tô aqui, pode mandar.', 'Opa, pode falar.', 'Oi, o que manda?', 'Hum? Tô ouvindo.', 'Pronto, pode falar.', 'Chamou?', 'Às ordens.',
    'Oi, pode dizer.', 'Tô na escuta.', 'Aqui! Pode falar.'];
  var FALAS_ENTENDI = ['Entendi, só um instante.', 'Certo, já vejo.', 'Deixa comigo.', 'Já te respondo.', 'Só um segundo.',
    'Beleza, um momento.', 'Ok, vou ver aqui.', 'Hum, deixa eu ver.', 'Pode deixar.', 'Já vou ver isso.', 'Certo, um instante.',
    'Entendido.', 'Tá, deixa eu conferir.', 'Um momentinho.', 'Anotado, já volto com isso.', 'Boa, deixa eu olhar.'];
  // Fim da conversa contínua ("obrigado", "valeu"): resposta curta, sem gastar o Gemini.
  var FALAS_TCHAU = ['De nada!', 'Por nada.', 'Disponha.', 'Imagina!', 'Tamo junto.', 'Qualquer coisa, me chama.'];
  var FIM_DE_PAPO = /^(obrigad[oa]|brigad[oa]|valeu|vlw|beleza|blz|show|ok|okay|t[aá] bom|t[aá] certo|t[aá] [oó]timo|perfeito|[oó]timo|entendi|s[oó] isso|era s[oó] isso|nada|nada n[aã]o|n[aã]o,? obrigad[oa]|tchau|falou|at[eé] mais|pode parar|chega|para|pare)( jean| sexta[- ]feira| trinity)?[.!,]*( obrigad[oa]| valeu)?[.!]*$/i;
  var EVITAR_ULTIMAS = 6;
  // 21/12 (dono, ideia A): depois de responder, ela fica uns 6 s ouvindo a continuação, sem
  // precisar do nome ("E no sábado?"). Silêncio ou "obrigado" encerram. No máximo 5 seguidas,
  // para um barulho de TV não prender a Jean num laço.
  var MAX_CONTINUACOES = 5, continuacoes = 0, esperandoContinuacao = false;
  function continuarOuvindo() { try { return localStorage.getItem('jean.continuarOuvindo') !== '0'; } catch (e) { return true; } }
  function abrirContinuacao() {
    if (!continuarOuvindo() || conversaVoz.ativa || continuacoes >= MAX_CONTINUACOES) { continuacoes = 0; return; }
    continuacoes++;
    esperandoContinuacao = true;
    if (!EscutaJean.ouvirPedido()) esperandoContinuacao = false;
  }
  function responderChamada() { try { return localStorage.getItem('jean.responderChamada') !== '0'; } catch (e) { return true; } }
  function prepararFalasDaChamada(espera) {
    if (!responderChamada()) return;
    // intercala as duas listas, para as primeiras guardadas já cobrirem os dois momentos
    var todas = [];
    for (var i = 0; i < Math.max(FALAS_CHAMADO.length, FALAS_ENTENDI.length); i++) {
      if (FALAS_CHAMADO[i]) todas.push(FALAS_CHAMADO[i]);
      if (FALAS_ENTENDI[i]) todas.push(FALAS_ENTENDI[i]);
    }
    setTimeout(function () { VozJean.prepararFalas(todas.concat(FALAS_TCHAU), 8); }, espera);
  }
  function falasRecentes() { try { return JSON.parse(localStorage.getItem('jean.falasRecentes') || '[]'); } catch (e) { return []; } }
  async function escolherFala(lista) {
    var recentes = falasRecentes();
    var livres = lista.filter(function (f) { return recentes.indexOf(f) < 0; });
    if (!livres.length) livres = lista.slice();
    // Prefere as já guardadas (voz dela, na hora); se sobrarem menos de 3, usa qualquer uma
    // (a voz do navegador fala as que ainda não foram guardadas).
    var guardadas = await VozJean.falasGuardadas();
    var prontas = livres.filter(function (f) { return guardadas.indexOf(f) >= 0; });
    var opcoes = prontas.length >= 3 ? prontas : livres;
    var texto = opcoes[Math.floor(Math.random() * opcoes.length)];
    var daLista = recentes.filter(function (f) { return lista.indexOf(f) >= 0; }).concat(texto).slice(-EVITAR_ULTIMAS);
    var outras = recentes.filter(function (f) { return lista.indexOf(f) < 0; });
    try { localStorage.setItem('jean.falasRecentes', JSON.stringify(outras.concat(daLista))); } catch (e) { /* nada */ }
    return texto;
  }
  async function falarConfirmacao(lista) {
    var texto = await escolherFala(lista);
    return new Promise(function (ok) {
      VozJean.falarCurto(texto, {
        aoComecar: function () { if (!conversaVoz.ativa) Esfera.modo('falando'); },
        aoTerminar: function () { if (!conversaVoz.ativa) Esfera.modo(chamadaEmCurso || estado.gerando ? 'pensando' : 'repouso'); ok(); },
      });
    });
  }
  async function atenderChamada(wav, segundos, info) {
    if (chamadaEmCurso) return;
    chamadaEmCurso = true;
    var continuacao = !info.comNome && esperandoContinuacao;
    esperandoContinuacao = false;
    if (info.comNome) continuacoes = 0;
    var abrirDepois = false;
    Esfera.modo('pensando');
    try {
      var q = new URLSearchParams({ segundos: String(segundos) });
      if (!info.comNome) q.set('seguinte', '1');
      if (continuacao) q.set('continuacao', '1');
      if (window.__simularChamada) q.set('simular', window.__simularChamada);
      var r = await fetch(API + '/chamada?' + q.toString(), { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'audio/wav' }, body: wav });
      if (r.status === 401) { irParaEntrar(); return; }
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) { ultimaEscuta = 'a última chamada falhou: ' + (d.erro || 'erro ' + r.status); EscutaJean.anotarChamada({ erro: d.erro || r.status }); avisoEscuta(ultimaEscuta); return; }
      // Continuação sem fala que preste (barulho, TV): volta a esperar o nome, sem aviso.
      if (d.ignorado && continuacao) { continuacoes = 0; return; }
      // 19/12: antes era silencioso; o dono chamava e "não tinha retorno nenhum".
      if (d.ignorado) { ultimaEscuta = 'ouvi o nome, mas a conferência não achou o nome' + (d.texto ? ' em: "' + d.texto.slice(0, 80) + '"' : ' (não entendeu a fala)'); EscutaJean.anotarChamada({ descartada: true, texto: d.texto || '' }); avisoEscuta(ultimaEscuta); return; }
      EscutaJean.anotarChamada({ texto: d.texto || '', so_nome: !!d.so_nome });
      ultimaEscuta = '';
      if (d.so_nome) {
        // So chamou: responde e escuta o pedido sem precisar do nome de novo.
        chamadaEmCurso = false;
        if (responderChamada()) falarConfirmacao(FALAS_CHAMADO).then(function () { EscutaJean.ouvirPedido(); });
        else { bipe(); EscutaJean.ouvirPedido(); }
        return;
      }
      if (estado.gerando) return; // ja ha uma resposta saindo: nao atropela
      if (FIM_DE_PAPO.test(String(d.pedido || d.texto || '').trim())) {
        continuacoes = 0;
        if (responderChamada()) await falarConfirmacao(FALAS_TCHAU);
        return;
      }
      // Nome + pedido de uma vez: confirma que entendeu enquanto a resposta é preparada.
      // Depois do "Oi?" (info.comNome falso) não repete: ela já tinha respondido.
      var confirmando = info.comNome && responderChamada() ? falarConfirmacao(FALAS_ENTENDI) : Promise.resolve();
      boasVindas.hidden = true;
      bolha('usuario', d.pedido || d.texto);
      descer();
      var resp = await gerar({ texto: d.pedido || d.texto, conversa_id: estado.atual && estado.atual.id, de: projetoDe, pagina: pagina, chamada: true });
      await confirmando; // a resposta não corta o "Já vejo" no meio
      var interrompida = false;
      if (resp && !resp.falha && resp.bruto && !vozAutomatica) await new Promise(function (ok) { falarMensagem(resp.el, function (i) { interrompida = !!(i && i.interrompida); ok(); }); });
      else while (VozJean.falando()) await new Promise(function (ok) { setTimeout(ok, 200); }); // voz automática lendo
      // Respondeu (e não foi mandada parar): abre a continuação. Com cartão para confirmar
      // ou a pergunta de salvar na tela, também: o dono pode responder falando.
      abrirDepois = !!(resp && !resp.falha && !resp.parou && resp.bruto && !interrompida && !paradaPeloDono);
    } catch (e) {
      ultimaEscuta = 'a última chamada falhou: ' + erroDeRede(e);
    } finally {
      chamadaEmCurso = false;
      paradaPeloDono = false;
      if (!VozJean.falando() && !estado.gerando && !conversaVoz.ativa) Esfera.modo('repouso');
      desenharPilulaEscuta(EscutaJean.situacao());
      // 0,4 s depois: o fim da voz dela pela caixa de som não entra como pedido.
      if (abrirDepois) setTimeout(abrirContinuacao, 400); else if (!esperandoContinuacao) continuacoes = 0;
    }
  }

  if (!embutido) {
    // 20/12: quadro do tablet parado (quadro.js). "Ocupado" = algo acontecendo na tela.
    QuadroJean.iniciar({
      api: api,
      escuta: function () { return EscutaJean.situacao(); },
      ocupado: function () {
        return chamadaEmCurso || !!estado.gerando || VozJean.falando() || conversaVoz.ativa || !!gravacao || !!ditado ||
          EscutaJean.situacao().estado === 'chamada' || !!document.querySelector('#lembretes > *');
      },
    });
    QuadroJean.aoMudar(function () { if (!painel.hidden && ehAgenda() && $('sec-painel')) desenharAgenda(); });
    EscutaJean.aoMudar(desenharPilulaEscuta);
    EscutaJean.aoMudar(function (x) { if (x.estado === 'chamada') bipe(); });
    EscutaJean.iniciar({
      // Enquanto a Jean pensa, fala, grava ou conversa por voz, a escuta nao conta.
      // 19/12: devolve o MOTIVO (aparece no diagnostico da escuta na Agenda).
      ocupada: function () {
        return chamadaEmCurso ? 'atendendo uma chamada' : estado.gerando ? 'a Jean está respondendo' : VozJean.falando() ? 'a Jean está falando' :
          conversaVoz.ativa ? 'conversa por voz aberta' : ditado ? 'ditado ligado' : gravacao ? 'gravando áudio' : '';
      },
      aoChamar: atenderChamada,
      // 19/12: o jeito de chamar aprendido vale em todos os aparelhos
      nomes: {
        ler: function () { return api('/escuta/nomes'); },
        gravar: function (lista) { return api('/escuta/nomes', { method: 'PUT', body: JSON.stringify({ nomes: lista }) }); },
      },
    });
    desenharPilulaEscuta(EscutaJean.situacao());
    if (EscutaJean.situacao().ligada) prepararFalasDaChamada(20000);
  }

  // 21/12 (dono, ideia 4): avisos SIMPLES do Cortex na tela (análise terminou, erro, Short
  // enviado). Sem fala e sem Telegram: o dono lê quando passar pelo tablet e, se quiser saber
  // mais, pergunta à Jean. Some no ✕ (lembrado neste aparelho). O servidor confere o Cortex no
  // máximo a cada 5 min (projetos/jean/comandos.js, avisosDoCortex).
  var ICONE_CORTEX = { pronto: '✂️', erro: '⚠️', youtube: '▶️' };
  function cortexVistos() { try { return JSON.parse(localStorage.getItem('jean.cortexVistos') || '[]'); } catch (e) { return []; } }
  async function buscarAvisosCortex() {
    if (embutido || document.hidden) return;
    var d;
    try { d = await api('/cortex-avisos'); } catch (e) { return; } // visitante, sem rede: nada
    var vistos = cortexVistos(), caixa = $('cortex-avisos');
    if (!caixa) { caixa = document.createElement('div'); caixa.id = 'cortex-avisos'; caixa.className = 'cortex-avisos'; caixa.setAttribute('aria-live', 'polite'); document.body.appendChild(caixa); }
    var novos = (d.avisos || []).filter(function (x) { return vistos.indexOf(x.id) < 0; }).slice(0, 4);
    caixa.innerHTML = novos.map(function (x) {
      return '<div class="cortex-aviso cortex-' + esc(x.tipo) + '"><span class="cortex-aviso-icone" aria-hidden="true">' + (ICONE_CORTEX[x.tipo] || '•') + '</span>' +
        '<a href="/cortex/" class="cortex-aviso-texto"><b>Cortex</b> · ' + esc(new Date(x.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })) + '<br>' + esc(x.texto) + '</a>' +
        '<button type="button" class="cortex-aviso-x" data-cortex-visto="' + x.id + '" aria-label="Dispensar aviso">✕</button></div>';
    }).join('');
    posicionarPecas();
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-cortex-visto]');
    if (!b) return;
    var l = cortexVistos(); l.push(Number(b.dataset.cortexVisto));
    try { localStorage.setItem('jean.cortexVistos', JSON.stringify(l.slice(-60))); } catch (e) { /* nada */ }
    b.closest('.cortex-aviso').remove();
  });
  if (!embutido) {
    setTimeout(buscarAvisosCortex, 8000);
    setInterval(buscarAvisosCortex, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) buscarAvisosCortex(); });
  }

  // ---------------------------------------------------------------- coluna "Agora" (22/12)
  // Só dados reais (pedido do dono ao escolher o visual B): timer correndo, compromissos de hoje,
  // próximos lembretes, Cortex (com os avisos simples) e o clima. Agenda, Cortex e clima vêm da
  // mesma rota do quadro do tablet (GET /quadro: Cortex guardado 10 min e clima 30 min no
  // servidor); timer e lembretes vêm da lista que a página já confere (LembretesJean.meus()).
  var agoraDados = null, agoraErro = null, agoraTique = null;
  function agoraAberto(abrir) {
    app.classList.toggle('agora-aberta', !!abrir);
    $('veu-agora').hidden = !abrir;
    $('abrir-agora').setAttribute('aria-expanded', abrir ? 'true' : 'false');
    if (abrir) { desenharAgora(); $('fechar-agora').focus(); }
  }
  $('abrir-agora').addEventListener('click', function () { agoraAberto(true); });
  $('fechar-agora').addEventListener('click', function () { agoraAberto(false); $('abrir-agora').focus(); });
  $('veu-agora').addEventListener('click', function () { agoraAberto(false); });
  function mmss(ms) {
    var t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0');
  }
  function horaCurta(d) {
    var hoje = new Date(), amanha = new Date(Date.now() + 864e5);
    var hh = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === hoje.toDateString()) return hh;
    if (d.toDateString() === amanha.toDateString()) return 'amanhã ' + hh;
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hh;
  }
  function desenharAgora() {
    var el = $('agora-blocos'); if (!el || embutido) return;
    var caixa = $('cortex-avisos');
    if (caixa && el.contains(caixa)) document.body.appendChild(caixa); // não some junto com o redesenho
    var d = agoraDados || {}, agora = Date.now(), h = '';
    var meus = (window.LembretesJean && LembretesJean.meus ? LembretesJean.meus() : []).filter(function (l) { return l.estado === 'ativo' && new Date(l.quando).getTime() > agora - 1000; });
    var c = d.clima;
    if (c && c.agora) h += '<div class="ag-clima"><span aria-hidden="true">' + esc(c.agora.icone || '') + '</span><b>' + esc(String(c.agora.temperatura)) + '°</b><span>' + esc(c.agora.tempo || '') + (c.cidade ? ' · ' + esc(c.cidade) : '') + '</span></div>';
    var timers = d.visitante ? [] : meus.filter(function (l) { return l.tipo === 'timer'; });
    Esfera.timer(timers.length ? Math.min.apply(null, timers.map(function (l) { return new Date(l.quando).getTime(); })) : 0); // a esfera vira a contagem
    if (d.visitante) { el.innerHTML = h; return; }
    meus.filter(function (l) { return l.tipo === 'timer'; }).forEach(function (l) {
      h += '<section class="ag-bloco"><h3>Timer</h3><div class="ag-timer"><b data-timer="' + esc(l.quando) + '">' + mmss(new Date(l.quando).getTime() - agora) + '</b><span>' + esc(l.texto) + '</span></div></section>';
    });
    var ev = (d.agenda && d.agenda.eventos) || [];
    h += '<section class="ag-bloco"><h3>Hoje <small>agenda</small></h3>' + (ev.length
      ? ev.map(function (e) { return '<p class="ag-linha"><span class="ag-hora">' + esc(e.quando) + '</span><span>' + esc(e.titulo) + '</span></p>'; }).join('')
      : '<p class="ag-vazio">' + (!agoraDados ? (agoraErro ? 'sem conexão agora' : 'carregando…') : d.agenda && d.agenda.erro ? 'agenda indisponível' : 'nada até amanhã') + '</p>') + '</section>';
    var lem = meus.filter(function (l) { return l.tipo !== 'timer'; }).slice(0, 4);
    h += '<section class="ag-bloco"><h3>Lembretes</h3>' + (lem.length
      ? lem.map(function (l) { return '<p class="ag-linha"><span class="ag-hora">' + esc(horaCurta(new Date(l.quando))) + '</span><span>' + esc(l.texto) + '</span></p>'; }).join('')
      : '<p class="ag-vazio">nenhum marcado</p>') + '</section>';
    var cx = d.cortex;
    h += '<section class="ag-bloco"><h3>Cortex</h3>' + (cx && !cx.erro
      ? '<p class="ag-linha"><span>' + (cx.pc_ligado ? '🟢 PC ligado' : '⚪ PC desligado') + '</span></p>' +
        (cx.triagem ? '<p class="ag-linha"><span>' + cx.triagem + ' corte' + (cx.triagem === 1 ? '' : 's') + ' para revisar</span></p>' : '') +
        (cx.fila ? '<p class="ag-linha"><span>' + cx.fila + ' tarefa' + (cx.fila === 1 ? '' : 's') + ' na fila</span></p>' : '<p class="ag-vazio">fila vazia</p>') +
        (cx.com_erro ? '<p class="ag-linha ag-alerta"><span>⚠ ' + cx.com_erro + ' com erro</span></p>' : '')
      : '<p class="ag-vazio">' + (agoraDados ? 'sem dados do Cortex agora' : 'carregando…') + '</p>') +
      '<div id="ag-cortex-avisos"></div></section>';
    el.innerHTML = h;
    posicionarPecas();
    clearInterval(agoraTique); agoraTique = null;
    if (el.querySelector('[data-timer]')) agoraTique = setInterval(function () {
      var acabou = false;
      el.querySelectorAll('[data-timer]').forEach(function (b) { var f = new Date(b.dataset.timer).getTime() - Date.now(); b.textContent = mmss(f); if (f <= 0) acabou = true; });
      if (acabou) desenharAgora();
    }, 1000);
  }
  async function buscarAgora() {
    if (embutido || document.hidden) return;
    try { agoraDados = await api('/quadro'); agoraErro = null; } catch (e) { agoraErro = erroDeRede(e); }
    desenharAgora();
  }
  if (!embutido) {
    desenharAgora();
    setTimeout(buscarAgora, 1500);
    setInterval(buscarAgora, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) buscarAgora(); });
  }

  // 21/12 (dono, ideia C): parar a Jean no meio da fala. Enquanto ela fala aparece o botão
  // "Parar de falar"; tocar na esfera ou apertar Esc também para. (Pela voz não: a escuta fica
  // surda enquanto ela fala, para não se ouvir pela caixa de som.)
  var paradaPeloDono = false;
  function pararDeFalar() {
    if (!VozJean.falando()) return false;
    paradaPeloDono = chamadaEmCurso;
    VozJean.parar();
    continuacoes = 0;
    return true;
  }
  (function () {
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'parar-fala'; b.className = 'parar-fala'; b.hidden = true;
    b.innerHTML = '<span class="parar-fala-icone" aria-hidden="true"></span>Parar de falar';
    b.addEventListener('click', pararDeFalar);
    document.body.appendChild(b);
    var esf = $('esfera');
    if (esf) esf.addEventListener('click', pararDeFalar);
    setInterval(function () {
      var mostrar = VozJean.falando() && !conversaVoz.ativa;
      if (b.hidden === mostrar) b.hidden = !mostrar;
    }, 250);
  })();

  // A Jean fala o lembrete: a esfera pulsa junto (Esfera "falando").
  function falarLembrete(texto, aoFim) {
    var comecou = false;
    VozJean.falar(texto, {
      aoComecar: function () { comecou = true; if (!conversaVoz.ativa) Esfera.modo('falando'); },
      aoTerminar: function () { if (!conversaVoz.ativa) Esfera.modo(estado.gerando ? 'pensando' : 'repouso'); aoFim(comecou); },
    });
  }
  var nomeDoDono = '';
  function iniciarLembretes() {
    if (embutido) return; // no painel por cima de outra página, quem avisa é a página da Jean
    LembretesJean.iniciar({
      api: api,
      nomeDono: function () { return nomeDoDono; },
      ocupada: function () { return !!estado.gerando || conversaVoz.ativa || !!gravacao || !!ditado; },
      falar: falarLembrete,
      verMissao: function () { abrirAba('missoes'); },
      aoMudar: function () { desenharAgora(); if (!painel.hidden && ehAgenda()) desenharAgenda(); },
    });
    // Volta do login do Google (?agenda=ok|recusado|...): abre a aba Agenda e explica.
    var volta = parametros.get('agenda');
    if (volta) {
      var u = new URL(location.href); u.searchParams.delete('agenda'); history.replaceState(null, '', u);
      var MSG = { ok: '', recusado: 'Você não autorizou o acesso à agenda no Google.', 'sem-permissao': 'A permissão de ver a agenda ficou desmarcada no Google. Conecte de novo e deixe marcada.', expirou: 'O pedido de conexão expirou. Tente de novo.', falhou: 'O Google não concluiu a conexão. Tente de novo.' };
      abaAtual = 'agenda';
      painel.querySelectorAll('[data-aba]').forEach(function (x) { var a = x.dataset.aba === 'agenda'; x.classList.toggle('ativa', a); x.setAttribute('aria-selected', a ? 'true' : 'false'); });
      abrirPainel(true);
      if (MSG[volta]) setTimeout(function () { alertaPainel(MSG[volta]); }, 600);
    }
  }

  function alertaPainel(msg) {
    corpoPainel.insertAdjacentHTML('afterbegin', '<p class="erro">' + esc(msg) + '</p>');
  }

  // ---------------------------------------------------------------- versão nova
  // 17/12: o lembrete das 11h não tocou porque o tablet seguia com a página antiga (aberta
  // antes da publicação). A página confere a versão publicada (arquivo gerado no deploy) a
  // cada 10 min e ao voltar para ela; se mudou e a Jean está parada, recarrega sozinha.
  // Os avisos não vistos ficam guardados no aparelho e voltam depois de recarregar.
  var versaoTela = null;
  async function lerVersao() {
    try { var r = await fetch('/projetos/jean/versao.json', { cache: 'no-store' }); return r.ok ? await r.json() : null; }
    catch (e) { return null; }
  }
  function parada() {
    return !estado.gerando && !conversaVoz.ativa && !gravacao && !ditado && !(window.VozJean && VozJean.falando()) &&
      !campo.value.trim() && !document.querySelector('dialog[open]') && !motorRodando;
  }
  async function conferirVersao() {
    var v = await lerVersao();
    if (!v) return;
    if (!versaoTela) { versaoTela = v; window.__versaoJean = v; return; }
    window.__versaoNoAr = v;
    if (v.versao === versaoTela.versao) return;
    if (parada()) location.reload();
    else setTimeout(conferirVersao, 60000); // ocupada: tenta de novo em 1 min
  }
  conferirVersao();
  // 19/12: a cada 2 min (era 10): o tablet testou a escuta antiga logo depois de uma publicacao.
  setInterval(conferirVersao, 2 * 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) conferirVersao(); });

  // ---------------------------------------------------------------- início
  $('abrir-lateral').addEventListener('click', function () { lateral(true); });
  document.querySelectorAll('[data-fechar-lateral]').forEach(function (el) {
    el.addEventListener('click', function () { lateral(false); });
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
      // Ctrl+K: dentro do painel global fecha; na pagina da Jean, vai para a caixa de texto.
      e.preventDefault();
      if (embutido) pedirFechar(); else campo.focus();
      return;
    }
    if (e.key !== 'Escape') return;
    if (!conversaVoz.ativa && pararDeFalar()) return;
    if (conversaVoz.ativa) { encerrarConversaVoz(); return; }
    if (gravacao) { $('gravar-cancelar').click(); return; }
    var algoAberto = app.classList.contains('lateral-aberta') || app.classList.contains('agora-aberta') || !menu.hidden || !painel.hidden || document.querySelector('dialog[open]');
    lateral(false); fecharMenu(); if (!painel.hidden) abrirPainel(false);
    if (app.classList.contains('agora-aberta')) agoraAberto(false);
    if (!algoAberto) pedirFechar();
  });
  document.getElementById('fechar-embutido').addEventListener('click', pedirFechar);
  window.addEventListener('message', function (e) {
    if (e.origin === location.origin && e.data && e.data.jean === 'focar' && !app.hidden) campo.focus();
  });
  if (projetoDe) { var chip = $('contexto-chip'); chip.textContent = 'em ' + (projetoDe === 'hub' ? 'Lab Hub' : projetoDe); chip.hidden = false; }

  // Esfera da Jean e aviso da fase beta (escondido, fica lembrado no aparelho).
  Esfera.iniciar($('esfera'));
  // 30/12: painéis, mapa e sons
  MapaJean.iniciar({ api: api });
  VisoesJean.iniciar({ api: api, mapa: function () { lateral(false); MapaJean.abrir(); } });
  $('abrir-mapa').addEventListener('click', function () { lateral(false); MapaJean.abrir(); });
  SonsJean.calarQuando(function () { return conversaVoz.ativa || !!gravacao || !!ditado || VozJean.falando() || !!document.querySelector('.nao-perturbe-chip:not([hidden])') || document.body.classList.contains('quadro-noturno'); });
  try { if (localStorage.getItem('jean.avisoBeta') === 'oculto') $('aviso-beta').hidden = true; } catch (e) { /* nada */ }
  $('fechar-aviso').addEventListener('click', function () {
    $('aviso-beta').hidden = true;
    try { localStorage.setItem('jean.avisoBeta', 'oculto'); } catch (e) { /* nada */ }
  });

  $('sair').addEventListener('click', async function () {
    try { await fetch('/api/sessao/sair', { method: 'POST', credentials: 'same-origin' }); } catch (e) { /* sai mesmo assim */ }
    location.replace('/');
  });

  fetch('/api/sessao', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (s) {
      if (!s.logado || s.definir_acesso) return irParaEntrar();
      var nome = primeiroNome(s.usuario && s.usuario.nome);
      if ($('saudacao')) $('saudacao').textContent = nome ? 'Olá, ' + nome + '.' : 'Olá.';
      nomeDoDono = nome;
      $('quem').textContent = (s.usuario && s.usuario.email) || '';
      carregando.hidden = true;
      app.hidden = false;
      ajustarCampo();
      carregarLista();
      iniciarLembretes();
      carregarMissoes();
      var c = Number(new URL(location.href).searchParams.get('c'));
      if (c) abrirConversa(c); else if (!toque) campo.focus();
    })
    .catch(function () {
      carregando.textContent = 'Não foi possível abrir a Jean. Confira a internet e recarregue a página.';
    });
})();
