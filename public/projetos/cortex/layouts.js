// layouts.js - Cortex: editor dos layouts verticais (9:16) dos cortes CURTOS.
// Pedido do dono (19/11/2026): escolher onde está a webcam e centralizar a gameplay no
// personagem, para o PC dele já gerar o vertical 1080x1920 pronto (FFmpeg no Windows dele).
//
// Aqui só se desenha: dois recortes sobre um print da live (webcam e gameplay), em FRAÇÃO do
// quadro (0 a 1). A proporção de cada recorte é travada na do espaço que ele ocupa no vertical,
// então a prévia do celular é exatamente o que o FFmpeg vai gerar. O print fica só neste
// navegador (localStorage); o painel guarda só as coordenadas.
// Autoria: Claude (Opus 5.5), Lab Hub, 19/11/2026.
(function () {
  'use strict';
  var dep = null;                 // { api, aviso, confirmar, esc, aoMudar }
  var lista = [], atual = null, sujo = false, img = null, $ = function (id) { return document.getElementById(id); };
  var CHAVE_PRINT = 'cortex-print-';
  // 19/11: aberto pela gaveta do corte, o fundo é a foto daquele corte (a cena certa).
  // Ela não é guardada como "print" do layout (é do corte; some quando o vídeo é concluído).
  var fotoCorte = null;
  // 19/11: aberto pela gaveta do corte - ao fechar, avisa qual layout foi salvo por último (a
  // gaveta passa a usar ele e redesenha a prévia, sem precisar trocar de layout e voltar).
  var aoFecharCorte = null, salvoNaSessao = null, overflowAntes = '';
  // 19/11: logo do canal (uma por conta, no R2). Posição/tamanho são de cada layout.
  var logoInfo = null, logoImg = null;
  function carregarLogo() {
    return fetch('/api/p/cortex/logo/info', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      logoInfo = j.logo || null; logoImg = null;
      if (!logoInfo) return;
      return new Promise(function (ok) {
        var i = new Image(); i.onload = function () { logoImg = i; ok(); }; i.onerror = function () { ok(); };
        i.src = '/api/p/cortex/logo?v=' + encodeURIComponent(logoInfo.em);
      });
    }).catch(function () { logoInfo = null; logoImg = null; });
  }
  // A logo é reduzida aqui (até 800 px, PNG com transparência) e vai CRUA para o painel.
  function enviarLogo(arq) {
    if (!arq || !/^image\//.test(arq.type)) { dep.aviso('Isso não é uma imagem. Use a logo em PNG (de preferência com fundo transparente).', true); return; }
    var url = URL.createObjectURL(arq), i = new Image();
    i.onload = function () {
      var esc = Math.min(1, 800 / Math.max(i.naturalWidth, i.naturalHeight)), cv = document.createElement('canvas');
      cv.width = Math.max(16, Math.round(i.naturalWidth * esc)); cv.height = Math.max(16, Math.round(i.naturalHeight * esc));
      cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      cv.toBlob(function (b) {
        fetch('/api/p/cortex/logo?largura=' + cv.width + '&altura=' + cv.height, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'image/png' }, body: b })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.erro || 'Não consegui enviar a logo.'); }); })
          .then(carregarLogo).then(function () {
            dep.aviso('Logo do canal salva.');
            if (atual && !atual.logo_on) ligarLogo(atual);
            desenharLogoCampos(); desenhar();
          }).catch(function (e) { dep.aviso(e.message, true); });
      }, 'image/png');
    };
    i.onerror = function () { URL.revokeObjectURL(url); dep.aviso('Não consegui abrir essa imagem.', true); };
    i.src = url;
  }
  function excluirLogo() {
    dep.confirmar('Excluir a logo do canal? Ela sai de TODOS os layouts (os vídeos já gerados ficam como estão).', 'Excluir').then(function (sim) {
      if (!sim) return;
      fetch('/api/p/cortex/logo', { method: 'DELETE', credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Não consegui excluir a logo.'); })
        .then(function () { logoInfo = null; logoImg = null; if (atual) atual.logo_on = 0; dep.aviso('Logo excluída.'); return carregarLista(); })
        .then(function () { desenharLista(); desenharLogoCampos(); desenhar(); }).catch(function (e) { dep.aviso(e.message, true); });
    });
  }
  // Primeira vez ligada: canto de cima à esquerda, 22% da largura (longe dos botões do app).
  function ligarLogo(L) {
    L.logo_on = 1;
    if (L.logo_w == null) { L.logo_x = 0.04; L.logo_y = 0.025; L.logo_w = 0.22; L.logo_opac = 1; }
    sujo = true;
  }
  function alturaLogo(L) { return logoInfo ? L.logo_w * 1080 * (logoInfo.altura / logoInfo.largura) / 1920 : 0.1; }
  function desenharLogoCampos() {
    var box = $('lay-logo'); if (!box || !atual) return;
    var L = atual;
    if (!logoInfo) {
      box.innerHTML = '<span class="lay-rot">Logo do canal</span><p class="lay-logo-dica">Envie a logo uma vez (PNG com fundo transparente fica melhor) e escolha em cada layout onde ela aparece.</p>' +
        '<label class="btn btn-fino lay-logo-env">Enviar logo<input type="file" accept="image/png,image/webp,image/jpeg" id="lay-logo-arq" hidden></label>';
    } else {
      box.innerHTML = '<span class="lay-rot">Logo do canal</span>' +
        '<label class="lay-logo-on"><input type="checkbox" id="lay-logo-on"' + (L.logo_on ? ' checked' : '') + '> Mostrar a logo neste layout</label>' +
        (L.logo_on ? '<label class="lay-logo-faixa"><span>Tamanho <b>' + Math.round(L.logo_w * 100) + '%</b></span><input type="range" id="lay-logo-w" min="8" max="50" step="1" value="' + Math.round(L.logo_w * 100) + '"></label>' +
          '<label class="lay-logo-faixa"><span>Opacidade <b>' + Math.round((L.logo_opac || 1) * 100) + '%</b></span><input type="range" id="lay-logo-op" min="20" max="100" step="5" value="' + Math.round((L.logo_opac || 1) * 100) + '"></label>' +
          '<p class="lay-logo-dica">Arraste a logo na prévia. Evite as faixas vermelhas (botões e título do app) e a faixa clara da LEGENDA.</p>' : '') +
        '<div class="lay-logo-acoes"><label class="mini">Trocar logo<input type="file" accept="image/png,image/webp,image/jpeg" id="lay-logo-arq" hidden></label>' +
        '<button type="button" class="mini nao" id="lay-logo-del">Excluir logo</button></div>';
      $('lay-logo-on').onchange = function () { if (this.checked) ligarLogo(L); else { L.logo_on = 0; sujo = true; } desenharLogoCampos(); desenhar(); };
      if ($('lay-logo-w')) $('lay-logo-w').oninput = function () {
        L.logo_w = Number(this.value) / 100; L.logo_x = limitar(L.logo_x, 0, 1 - L.logo_w); L.logo_y = limitar(L.logo_y, 0, 1 - alturaLogo(L));
        this.previousElementSibling.querySelector('b').textContent = this.value + '%'; sujo = true; desenhar();
      };
      if ($('lay-logo-op')) $('lay-logo-op').oninput = function () { L.logo_opac = Number(this.value) / 100; this.previousElementSibling.querySelector('b').textContent = this.value + '%'; sujo = true; desenhar(); };
      $('lay-logo-del').onclick = excluirLogo;
    }
    $('lay-logo-arq').onchange = function () { enviarLogo(this.files[0]); this.value = ''; };
  }
  // Arrastar a logo na prévia do vertical (mouse e dedo).
  function ligarArrastoLogo() {
    var cv = $('lay-previa');
    cv.onpointerdown = function (ev) {
      var L = atual; if (!L || !L.logo_on || !logoInfo) return;
      var r = cv.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height, h = alturaLogo(L);
      if (fx < L.logo_x || fx > L.logo_x + L.logo_w || fy < L.logo_y || fy > L.logo_y + h) return;
      ev.preventDefault(); cv.setPointerCapture(ev.pointerId);
      var dx = fx - L.logo_x, dy = fy - L.logo_y;
      cv.onpointermove = function (e) {
        L.logo_x = limitar((e.clientX - r.left) / r.width - dx, 0, 1 - L.logo_w);
        L.logo_y = limitar((e.clientY - r.top) / r.height - dy, 0, 1 - h);
        sujo = true; previa();
      };
      cv.onpointerup = cv.onpointercancel = function () { cv.onpointermove = null; };
    };
  }

  // 27/11: "Horizontal inteiro" = sem webcam + encaixe 'inteiro' (o quadro todo, sem cortar).
  function tipoUI(L) { return L.encaixe === 'inteiro' ? 'inteiro' : L.tipo; }
  function proporcaoCam(L) { return (1080 / alturaCam(L)) / L.proporcao; }          // largura/altura (em fração)
  function proporcaoJogo(L) { return (1080 / (1920 - (L.tipo === 'webcam' ? alturaCam(L) : 0))) / L.proporcao; }
  function alturaCam(L) { return Math.round((1920 * (L.cam_altura || 0.35)) / 2) * 2; }
  function limitar(v, a, b) { return Math.min(b, Math.max(a, v)); }

  // Mantém a caixa com a proporção travada, do tamanho mais próximo do pedido, dentro do quadro.
  function ajustar(cx, cy, w, r) {      // cx, cy = centro; w = largura desejada; r = largura/altura
    var h = w / r;
    if (h > 1) { h = 1; w = h * r; }
    if (w > 1) { w = 1; h = w / r; }
    w = Math.max(w, 0.04); h = w / r;
    return { x: limitar(cx - w / 2, 0, 1 - w), y: limitar(cy - h / 2, 0, 1 - h), w: w, h: h };
  }
  // 12/12 (pedido do dono): no "Horizontal inteiro" a caixa ENQUADRAMENTO tem tamanho livre: o que
  // ficar dentro dela ocupa a largura toda do Short (caixa menor = vídeo maior). Não pode ficar mais
  // estreita que 9:16 (aí já não é horizontal: use "Sem webcam").
  var ENQ_MIN = 0.15, ENQ_PROP_MIN = 9 / 16;
  function propEnq(L) { return (L.proporcao || 16 / 9) * (L.jogo_w || 1) / (L.jogo_h || 1); }   // largura/altura em pixels
  function enqCheio(L) { return !(L.jogo_w < 0.999 || L.jogo_h < 0.999); }
  function prenderEnq(L) {
    var w = limitar(Number(L.jogo_w) || 1, ENQ_MIN, 1), h = limitar(Number(L.jogo_h) || 1, ENQ_MIN, 1);
    var hMax = w * (L.proporcao || 16 / 9) / ENQ_PROP_MIN; if (h > hMax) h = hMax;
    L.jogo_w = w; L.jogo_h = h;
    L.jogo_x = limitar(Number(L.jogo_x) || 0, 0, 1 - w); L.jogo_y = limitar(Number(L.jogo_y) || 0, 0, 1 - h);
  }
  function reenquadrar(L) {
    if (L.encaixe === 'inteiro') { prenderEnq(L); return; }
    // gameplay: mantém a altura quando der (é o que centraliza o personagem sem perder a cena)
    var jh = Math.min(1, L.jogo_h || 1), jw = jh * proporcaoJogo(L);
    if (jw > 1) { jw = 1; jh = jw / proporcaoJogo(L); }
    var j = ajustar(L.jogo_x + L.jogo_w / 2, L.jogo_y + L.jogo_h / 2, jw, proporcaoJogo(L));
    L.jogo_x = j.x; L.jogo_y = j.y; L.jogo_w = j.w; L.jogo_h = j.h;
    if (L.tipo === 'webcam') {
      if (L.cam_w == null) { L.cam_x = 0.75; L.cam_y = 0.02; L.cam_w = 0.22; L.cam_h = 0.2; }
      var c = ajustar(L.cam_x + L.cam_w / 2, L.cam_y + L.cam_h / 2, L.cam_w, proporcaoCam(L));
      L.cam_x = c.x; L.cam_y = c.y; L.cam_w = c.w; L.cam_h = c.h;
    }
  }

  // ---------- print (só neste navegador) ----------
  function lerPrintSalvo(id) { try { return localStorage.getItem(CHAVE_PRINT + id); } catch (e) { return null; } }
  function salvarPrint(id, url) { try { if (url && /^data:/.test(url)) localStorage.setItem(CHAVE_PRINT + id, url); } catch (e) { /* cheio ou bloqueado: segue sem */ } }
  function carregarImagem(url, pronto) {
    if (!url) { img = null; pronto(); return; }
    var i = new Image();
    i.onload = function () { img = i; pronto(); };
    i.onerror = function () { img = null; pronto(); };
    i.src = url;
  }
  // Reduz o print (até 1280 px de largura, JPEG) para caber no navegador.
  function receberArquivo(arq) {
    if (!arq || !/^image\//.test(arq.type)) { dep.aviso('Isso não é uma imagem. Use um print da live.', true); return; }
    var r = new FileReader();
    r.onload = function () {
      var i = new Image();
      i.onload = function () {
        var esc = Math.min(1, 1280 / i.naturalWidth), cv = document.createElement('canvas');
        cv.width = Math.round(i.naturalWidth * esc); cv.height = Math.round(i.naturalHeight * esc);
        cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height);
        var url = cv.toDataURL('image/jpeg', 0.8);
        atual.print = url;
        var p = i.naturalWidth / i.naturalHeight;
        if (Math.abs(p - atual.proporcao) > 0.01) { atual.proporcao = +p.toFixed(4); reenquadrar(atual); }
        sujo = true;
        carregarImagem(url, desenhar);
      };
      i.src = r.result;
    };
    r.readAsDataURL(arq);
  }

  // ---------- tela ----------
  function montar() {
    if ($('lay-tela')) return;
    var s = document.createElement('section');
    s.className = 'lay-tela'; s.id = 'lay-tela'; s.hidden = true;
    s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.setAttribute('aria-labelledby', 'lay-titulo');
    s.innerHTML =
      '<header class="lay-topo"><h2 id="lay-titulo">▦ Layouts verticais <small>só cortes curtos · 1080x1920</small></h2>' +
      '<button class="btn btn-fino" type="button" id="lay-fechar">Fechar</button></header>' +
      '<div class="lay-corpo">' +
      '<aside class="lay-lista"><div id="lay-itens"></div><button class="btn btn-fino" type="button" id="lay-novo">+ Novo layout</button></aside>' +
      '<div class="lay-editor" id="lay-editor"></div></div>';
    document.body.appendChild(s);
    $('lay-fechar').onclick = function () { fechar(); };
    $('lay-novo').onclick = function () {
      sairDaqui(function () {
        var base = lista.find(function (l) { return l.tipo === 'webcam'; }) || lista[0];
        atual = Object.assign({}, base || { tipo: 'webcam', cam_altura: 0.35, jogo_x: 0.25, jogo_y: 0, jogo_w: 0.49, jogo_h: 1, proporcao: 16 / 9 },
          { id: null, nome: 'Novo layout' });
        atual.print = fotoCorte ? fotoCorte.foto : base ? lerPrintSalvo(base.id) : null;
        sujo = true; abrirEditor();
      });
    };
    // Ctrl+V com um print da live
    document.addEventListener('paste', function (ev) {
      if ($('lay-tela').hidden || !atual) return;
      var it = Array.prototype.find.call((ev.clipboardData || {}).items || [], function (x) { return /^image\//.test(x.type); });
      if (it) { ev.preventDefault(); receberArquivo(it.getAsFile()); }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !$('lay-tela').hidden && $('modal').hidden) { ev.stopPropagation(); fechar(); }
    }, true);
  }

  function desenharLista() {
    $('lay-itens').innerHTML = lista.map(function (l) {
      return '<button type="button" class="lay-item' + (atual && atual.id === l.id ? ' on' : '') + '" data-lay="' + l.id + '">' +
        '<b>' + dep.esc(l.nome) + '</b><span>' + (l.tipo === 'webcam' ? 'webcam ' + Math.round(l.cam_altura * 100) + '% + gameplay' : l.encaixe === 'inteiro' ? (enqCheio(l) ? 'vídeo inteiro' : 'horizontal com zoom') + ', fundo ' + (l.fundo === 'preto' ? 'preto' : 'desfocado') : 'só gameplay') +
          (l.cena ? ' · auto: ' + (l.cena === 'fullcam' ? 'full cam' : 'só o jogo') : '') + '</span></button>';
    }).join('') || '<p class="lay-vazio">Nenhum layout ainda.</p>';
    $('lay-itens').querySelectorAll('[data-lay]').forEach(function (b) {
      b.onclick = function () {
        var id = Number(b.dataset.lay);
        if (atual && atual.id === id) return;
        sairDaqui(function () { escolher(id); });
      };
    });
  }
  function escolher(id) {
    var l = lista.find(function (x) { return x.id === id; });
    if (!l) return;
    atual = Object.assign({}, l); atual.print = fotoCorte ? fotoCorte.foto : lerPrintSalvo(id); sujo = false;
    abrirEditor();
  }

  function abrirEditor() {
    desenharLista();
    var L = atual, ed = $('lay-editor');
    ed.innerHTML =
      '<div class="lay-campos">' +
      '<label class="campo"><span>Nome</span><input id="lay-nome" maxlength="60" value="' + dep.esc(L.nome) + '"></label>' +
      '<div class="campo"><span>Tipo</span><div class="escolha" id="lay-tipo"><button type="button" data-v="webcam">Com webcam</button><button type="button" data-v="sem_webcam">Sem webcam</button><button type="button" data-v="inteiro">Horizontal inteiro</button></div></div>' +
      // 12/12: enquadramento livre do "Horizontal inteiro"
      '<div class="campo" id="lay-enq-campo"><span>Enquadramento: <b id="lay-enq-txt"></b></span><div class="lay-enq-acoes">' +
        '<button type="button" class="btn btn-fino" id="lay-enq-todo">↺ Quadro todo</button>' +
        '<label class="lay-enq-zoom">Zoom <input type="range" id="lay-enq-zoom" min="100" max="400" step="5"></label></div></div>' +
      '<div class="campo" id="lay-fundo-campo"><span>Fundo em cima e embaixo</span><div class="escolha" id="lay-fundo-esc"><button type="button" data-v="desfocado">Vídeo desfocado</button><button type="button" data-v="preto">Preto</button></div></div>' +
      // 19/11: a IA olha a foto de cada curto; o layout marcado aqui entra sozinho quando a cena bate.
      '<label class="campo"><span>Usar sozinho quando a foto do corte mostrar</span><select id="lay-cena">' +
        '<option value="">Nada (só quando eu escolher)</option><option value="fullcam">Full cam (só a câmera)</option>' +
        '<option value="jogo">Só o jogo (sem webcam)</option></select></label>' +
      '<label class="campo" id="lay-alt-campo"><span>Webcam ocupa <b id="lay-alt-txt"></b> da altura</span><input type="range" id="lay-alt" min="20" max="60" step="1"></label>' +
      '</div>' +
      '<div class="lay-area">' +
      '<div class="lay-palco-col"><p class="lay-dica">' + (L.encaixe === 'inteiro' ? 'O vídeo entra na horizontal, no meio do vertical. Arraste a caixa <b>ENQUADRAMENTO</b> para o que importa; o canto ◢ muda o tamanho livremente (ou use o Zoom). <b>Caixa menor = vídeo maior no Short.</b> ' : 'Arraste as caixas. O canto ◢ muda o tamanho (a proporção fica travada). <b>Gameplay</b>: deixe o personagem no meio. ') +
      (fotoCorte && L.print === fotoCorte.foto ? 'Fundo: <b>' + dep.esc(fotoCorte.rotulo) + '</b>. Para usar outro print: <b>Ctrl+V</b> ou ' : 'Para ver a live por trás: <b>Ctrl+V</b> com um print dela ou ') +
      '<label class="lay-arq">escolha a imagem<input type="file" accept="image/*" id="lay-arq" hidden></label>.</p>' +
      '<div class="lay-palco" id="lay-palco"><div class="lay-fundo" id="lay-fundo"></div>' +
      '<div class="lay-caixa jogo" data-caixa="jogo"><span>GAMEPLAY</span><i data-alca="jogo">◢</i></div>' +
      '<div class="lay-caixa cam" data-caixa="cam"><span>WEBCAM</span><i data-alca="cam">◢</i></div></div></div>' +
      '<div class="lay-previa-col"><span class="lay-rot">Prévia do vertical</span><canvas id="lay-previa" width="270" height="480"></canvas>' +
      '<div class="lay-logo" id="lay-logo"></div></div>' +
      '</div>' +
      '<p class="msg-form" id="lay-msg"></p>' +
      '<div class="acoes"><button class="btn btn-cor" type="button" id="lay-salvar">Salvar layout</button>' +
      (L.id ? '<button class="btn btn-fino" type="button" id="lay-dup">Duplicar</button>' : '') +
      (L.id ? '<button class="btn btn-perigo btn-fino" type="button" id="lay-excluir" style="margin-left:auto">Excluir</button>' : '') + '</div>';

    $('lay-nome').oninput = function () { L.nome = this.value; sujo = true; };
    $('lay-cena').value = L.cena || '';
    $('lay-cena').onchange = function () { L.cena = this.value || null; sujo = true; };
    $('lay-tipo').onclick = function (ev) {
      var b = ev.target.closest('button'); if (!b || b.dataset.v === tipoUI(L)) return;
      if (b.dataset.v === 'inteiro') { L.tipo = 'sem_webcam'; L.encaixe = 'inteiro'; L.fundo = L.fundo || 'desfocado'; L.jogo_x = 0; L.jogo_y = 0; L.jogo_w = 1; L.jogo_h = 1; }
      else {
        if (L.encaixe === 'inteiro') { L.encaixe = null; L.jogo_h = 1; L.jogo_w = 0.3; L.jogo_x = 0.35; L.jogo_y = 0; }
        L.tipo = b.dataset.v;
      }
      if (L.tipo === 'webcam' && !L.cam_altura) L.cam_altura = 0.35;
      reenquadrar(L); sujo = true; abrirEditor();    // redesenha a dica do tipo novo (o que não foi salvo continua em L)
    };
    $('lay-fundo-esc').onclick = function (ev) {
      var b = ev.target.closest('button'); if (!b || b.dataset.v === L.fundo) return;
      L.fundo = b.dataset.v; sujo = true; desenhar();
    };
    $('lay-enq-todo').onclick = function () { L.jogo_x = 0; L.jogo_y = 0; L.jogo_w = 1; L.jogo_h = 1; sujo = true; desenhar(); };
    // Zoom: muda o tamanho da caixa mantendo o centro e o formato dela
    $('lay-enq-zoom').oninput = function () {
      var z = Number(this.value) / 100, r = L.jogo_w / L.jogo_h, cx = L.jogo_x + L.jogo_w / 2, cy = L.jogo_y + L.jogo_h / 2;
      var w = 1 / z, h = w / r; if (h > 1) { h = 1; w = h * r; }
      if (w < ENQ_MIN || h < ENQ_MIN) return;
      L.jogo_w = w; L.jogo_h = h; L.jogo_x = cx - w / 2; L.jogo_y = cy - h / 2; prenderEnq(L);
      sujo = true; desenhar();
    };
    $('lay-alt').oninput = function () { L.cam_altura = Number(this.value) / 100; reenquadrar(L); sujo = true; desenhar(); };
    $('lay-arq').onchange = function () { receberArquivo(this.files[0]); this.value = ''; };
    $('lay-salvar').onclick = salvar;
    if ($('lay-dup')) $('lay-dup').onclick = function () {
      sairDaqui(function () {
        var p = atual.print; atual = Object.assign({}, atual, { id: null, nome: atual.nome + ' (cópia)' }); atual.print = p;
        sujo = true; abrirEditor();
      });
    };
    if ($('lay-excluir')) $('lay-excluir').onclick = excluir;
    ligarArrasto();
    ligarArrastoLogo();
    desenharLogoCampos();
    reenquadrar(L);
    carregarImagem(L.print, desenhar);
  }

  function desenhar() {
    var L = atual; if (!L) return;
    $('lay-tipo').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === tipoUI(L)); });
    $('lay-alt-campo').hidden = L.tipo !== 'webcam';
    $('lay-fundo-campo').hidden = L.encaixe !== 'inteiro';
    $('lay-enq-campo').hidden = L.encaixe !== 'inteiro';
    if (L.encaixe === 'inteiro') {
      // quanto da altura do Short o vídeo ocupa (largura toda: 1080 / formato da caixa)
      var alt = Math.min(1920, 1080 / propEnq(L));
      $('lay-enq-txt').textContent = enqCheio(L) ? 'quadro todo · ' + Math.round(alt / 19.2) + '% da altura do Short'
        : (100 / L.jogo_w / 100).toFixed(1).replace('.', ',') + 'x de zoom · ' + Math.round(alt / 19.2) + '% da altura do Short';
      var zz = $('lay-enq-zoom'); if (document.activeElement !== zz) zz.value = Math.round(100 / L.jogo_w);
      $('lay-enq-todo').disabled = enqCheio(L);
    }
    $('lay-fundo-esc').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === (L.fundo || 'desfocado')); });
    if (L.tipo === 'webcam') { $('lay-alt').value = Math.round(L.cam_altura * 100); $('lay-alt-txt').textContent = Math.round(L.cam_altura * 100) + '%'; }
    var palco = $('lay-palco');
    palco.style.aspectRatio = String(L.proporcao);
    $('lay-fundo').style.backgroundImage = img ? 'url("' + img.src + '")' : '';
    palco.classList.toggle('sem-print', !img);
    function pos(el, x, y, w, h) { el.style.left = x * 100 + '%'; el.style.top = y * 100 + '%'; el.style.width = w * 100 + '%'; el.style.height = h * 100 + '%'; }
    var jg = palco.querySelector('[data-caixa="jogo"]');
    pos(jg, L.jogo_x, L.jogo_y, L.jogo_w, L.jogo_h);
    jg.classList.remove('fixa');      // 12/12: o "Horizontal inteiro" também se arrasta (enquadramento livre)
    jg.querySelector('span').textContent = L.encaixe === 'inteiro' ? 'ENQUADRAMENTO' : 'GAMEPLAY';
    var cam = palco.querySelector('[data-caixa="cam"]');
    cam.hidden = L.tipo !== 'webcam';
    if (L.tipo === 'webcam') pos(cam, L.cam_x, L.cam_y, L.cam_w, L.cam_h);
    previa();
  }

  // Prévia do celular: o mesmo recorte que o FFmpeg vai fazer (270x480 = 1080x1920 / 4).
  function previa() {
    var L = atual, cv = $('lay-previa'), g = cv.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 270, 480);
    var hc = L.tipo === 'webcam' ? alturaCam(L) / 4 : 0;
    function parte(x, y, w, h, dy, dh, cor, rot) {
      if (img) g.drawImage(img, x * img.naturalWidth, y * img.naturalHeight, w * img.naturalWidth, h * img.naturalHeight, 0, dy, 270, dh);
      else {
        g.fillStyle = cor; g.fillRect(0, dy, 270, dh);
        g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 15px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(rot, 135, dy + dh / 2 + 5);
      }
    }
    if (L.encaixe === 'inteiro') previaInteiro(g, img, L, 270, 480);
    else {
      if (L.tipo === 'webcam') parte(L.cam_x, L.cam_y, L.cam_w, L.cam_h, 0, hc, '#0e5c66', 'WEBCAM');
      parte(L.jogo_x, L.jogo_y, L.jogo_w, L.jogo_h, hc, 480 - hc, '#6b3416', 'GAMEPLAY');
    }
    cv.style.touchAction = L.logo_on && logoInfo ? 'none' : '';   // arrastar a logo sem rolar a página (só com logo)
    // 19/11: logo do canal + as faixas onde o app (Shorts/TikTok/Reels) põe botões e título
    if (L.logo_on && logoInfo) {
      g.fillStyle = 'rgba(255,60,60,.16)';
      g.fillRect(270 - 34, 480 * 0.45, 34, 480 * 0.43);     // coluna dos botões (curtir, comentar...)
      g.fillRect(0, 480 * 0.83, 270, 480 * 0.17);           // título, canal e música
      g.fillRect(0, 0, 270, 480 * 0.045);                   // barra de cima
      // faixa da legenda (o PC centraliza nela: emenda webcam/jogo; sem webcam, 1340 de 1920)
      var yl = (L.tipo === 'webcam' ? alturaCam(L) : 1340) / 1920 * 480;
      g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, yl - 16, 270, 32);
      g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '700 9px system-ui, sans-serif'; g.textAlign = 'left'; g.fillText('LEGENDA', 5, yl + 3);
      var lw = L.logo_w * 270, lh = alturaLogo(L) * 480;
      g.save(); g.globalAlpha = L.logo_opac || 1;
      if (logoImg) g.drawImage(logoImg, L.logo_x * 270, L.logo_y * 480, lw, lh);
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([4, 3]); g.strokeRect(L.logo_x * 270 + .5, L.logo_y * 480 + .5, lw - 1, lh - 1); g.setLineDash([]);
    }
  }

  // 27/11: prévia do "Horizontal inteiro" (a mesma conta do FFmpeg: largura toda, no meio; fundo
  // = o quadro ampliado, desfocado e escurecido, ou preto). Também usada pela gaveta do corte.
  // 12/12: com enquadramento (jogo_*), só a área da caixa entra; o fundo desfocado é dela também.
  function previaInteiro(g, im, L, W, H) {
    var bx = Number(L.jogo_x) || 0, by = Number(L.jogo_y) || 0, bw = Number(L.jogo_w) || 1, bh = Number(L.jogo_h) || 1;
    var sx = 0, sy = 0, sw = 0, sh = 0;
    if (im) { sx = bx * im.naturalWidth; sy = by * im.naturalHeight; sw = bw * im.naturalWidth; sh = bh * im.naturalHeight; }
    var prop = im ? sw / sh : (L.proporcao || 16 / 9) * bw / bh;
    var w = W, h = W / prop; if (h > H) { h = H; w = H * prop; }
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (im && L.fundo !== 'preto') {
      var s = Math.max(W / sw, H / sh), fw = sw * s, fh = sh * s;
      g.save(); g.filter = 'blur(' + Math.round(W / 30) + 'px) brightness(.85)';
      g.drawImage(im, sx, sy, sw, sh, (W - fw) / 2, (H - fh) / 2, fw, fh); g.restore();
    } else if (!im && L.fundo !== 'preto') { g.fillStyle = '#3a2412'; g.fillRect(0, 0, W, H); }
    if (im) g.drawImage(im, sx, sy, sw, sh, (W - w) / 2, (H - h) / 2, w, h);
    else {
      g.fillStyle = '#6b3416'; g.fillRect((W - w) / 2, (H - h) / 2, w, h);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 ' + Math.round(W / 18) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('VÍDEO', W / 2, H / 2 + 5);
    }
  }

  // Arrastar (mover) e o canto ◢ (tamanho, proporção travada). Mouse e dedo (pointer events).
  function ligarArrasto() {
    var palco = $('lay-palco');
    palco.onpointerdown = function (ev) {
      var alvo = ev.target.closest('[data-alca],[data-caixa]'); if (!alvo || alvo.closest('.fixa')) return;
      ev.preventDefault();
      var qual = alvo.dataset.alca || alvo.dataset.caixa, redim = !!alvo.dataset.alca;
      var L = atual, k = qual === 'cam' ? 'cam' : 'jogo';
      var r = palco.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY;
      var b0 = { x: L[k + '_x'], y: L[k + '_y'], w: L[k + '_w'], h: L[k + '_h'] };
      var prop = k === 'cam' ? proporcaoCam(L) : proporcaoJogo(L);
      palco.setPointerCapture(ev.pointerId);
      palco.onpointermove = function (e) {
        var dx = (e.clientX - x0) / r.width, dy = (e.clientY - y0) / r.height, n;
        if (redim && L.encaixe === 'inteiro') {
          // 12/12: enquadramento com tamanho livre (largura e altura independentes)
          L.jogo_w = limitar(b0.w + dx, ENQ_MIN, 1 - b0.x); L.jogo_h = limitar(b0.h + dy, ENQ_MIN, 1 - b0.y);
          L.jogo_x = b0.x; L.jogo_y = b0.y; prenderEnq(L);
          sujo = true; desenhar(); return;
        }
        if (redim) {
          var w = Math.max(0.04, b0.w + Math.max(dx, dy * prop));
          w = Math.min(w, 1 - b0.x, (1 - b0.y) * prop);
          n = { x: b0.x, y: b0.y, w: w, h: w / prop };
        } else {
          n = { x: limitar(b0.x + dx, 0, 1 - b0.w), y: limitar(b0.y + dy, 0, 1 - b0.h), w: b0.w, h: b0.h };
        }
        L[k + '_x'] = n.x; L[k + '_y'] = n.y; L[k + '_w'] = n.w; L[k + '_h'] = n.h;
        sujo = true; desenhar();
      };
      palco.onpointerup = palco.onpointercancel = function () { palco.onpointermove = null; };
    };
  }

  function corpoDe(L) {
    var c = { nome: (L.nome || '').trim(), tipo: L.tipo, proporcao: L.proporcao, jogo_x: L.jogo_x, jogo_y: L.jogo_y, jogo_w: L.jogo_w, jogo_h: L.jogo_h, cena: L.cena || null,
      encaixe: L.encaixe === 'inteiro' ? 'inteiro' : null, fundo: L.encaixe === 'inteiro' ? (L.fundo || 'desfocado') : null };
    if (L.tipo === 'webcam') { c.cam_x = L.cam_x; c.cam_y = L.cam_y; c.cam_w = L.cam_w; c.cam_h = L.cam_h; c.cam_altura = L.cam_altura; }
    c.logo_on = L.logo_on ? 1 : 0;
    if (c.logo_on) { c.logo_x = L.logo_x; c.logo_y = L.logo_y; c.logo_w = L.logo_w; c.logo_opac = L.logo_opac || 1; }
    return c;
  }
  function salvar() {
    var L = atual, msg = $('lay-msg'), b = $('lay-salvar');
    if (!(L.nome || '').trim()) { msg.textContent = 'Dê um nome ao layout.'; $('lay-nome').focus(); return; }
    b.disabled = true; msg.textContent = '';
    dep.api(L.id ? '/layouts/' + L.id : '/layouts', { metodo: L.id ? 'PATCH' : 'POST', corpo: corpoDe(L) }).then(function (r) {
      var id = L.id || r.id;
      salvoNaSessao = id;
      salvarPrint(id, L.print);
      sujo = false; dep.aviso('Layout salvo.');
      return carregarLista().then(function () { escolher(id); if (dep.aoMudar) dep.aoMudar(lista); });
    }).catch(function (e) { msg.textContent = e.message; b.disabled = false; });
  }
  function excluir() {
    var L = atual;
    dep.confirmar('Excluir o layout "' + L.nome + '"? Os cortes e vídeos que usavam ele voltam para o padrão (sem vertical, se o vídeo não tiver outro).', 'Excluir').then(function (sim) {
      if (!sim) return;
      dep.api('/layouts/' + L.id, { metodo: 'DELETE' }).then(function () {
        try { localStorage.removeItem(CHAVE_PRINT + L.id); } catch (e) { /* */ }
        dep.aviso('Layout excluído.'); atual = null; sujo = false;
        return carregarLista().then(function () { if (lista[0]) escolher(lista[0].id); else { $('lay-editor').innerHTML = ''; desenharLista(); } if (dep.aoMudar) dep.aoMudar(lista); });
      }).catch(function (e) { dep.aviso(e.message, true); });
    });
  }
  // Alterações não salvas: pergunta antes de trocar de layout ou fechar.
  function sairDaqui(seguir) {
    if (!sujo) { seguir(); return; }
    dep.confirmar('Descartar as alterações deste layout?', 'Descartar').then(function (sim) { if (sim) { sujo = false; seguir(); } });
  }
  function carregarLista() {
    return dep.api('/layouts').then(function (j) { lista = j.layouts || []; return lista; });
  }
  var focoAntes = null, peloTeclado = false;
  document.addEventListener('keydown', function () { peloTeclado = true; }, true);
  document.addEventListener('pointerdown', function () { peloTeclado = false; }, true);
  function fechar() {
    sairDaqui(function () {
      $('lay-tela').hidden = true; document.body.style.overflow = overflowAntes; atual = null; fotoCorte = null;
      // 21/12: o foco volta para o botão que abriu a tela
      if (focoAntes && focoAntes.focus && document.contains(focoAntes)) focoAntes.focus({ preventScroll: true });
      focoAntes = null;
      var cb = aoFecharCorte, id = salvoNaSessao; aoFecharCorte = null; salvoNaSessao = null;
      if (cb) cb(id);
    });
  }

  window.CortexLayouts = {
    iniciar: function (d) { dep = d; },
    previaInteiro: previaInteiro,      // 27/11: a gaveta do corte desenha a mesma prévia
    carregar: carregarLista,
    // abre a tela (no layout pedido, ou no primeiro)
    // opc (19/11): { foto, rotulo } = foto do corte como fundo
    abrir: function (id, opc) {
      fotoCorte = opc && opc.foto ? opc : null;
      aoFecharCorte = opc && opc.aoFechar ? opc.aoFechar : null; salvoNaSessao = null;
      overflowAntes = document.body.style.overflow;
      montar();
      if ($('lay-tela').hidden) focoAntes = document.activeElement;
      $('lay-tela').hidden = false; document.body.style.overflow = 'hidden';
      $('lay-fechar').focus({ preventScroll: true, focusVisible: peloTeclado });   // 21/12: o foco entra na tela (anel só pelo teclado)
      $('lay-editor').innerHTML = '<p class="carregando">Carregando os layouts…</p>';
      Promise.all([carregarLista(), carregarLogo()]).then(function () {
        if (dep.aoMudar) dep.aoMudar(lista);
        if (lista.length) escolher(id && lista.some(function (l) { return l.id === id; }) ? id : lista[0].id); else desenharLista();
      }).catch(function (e) { $('lay-editor').innerHTML = '<p class="msg-form">' + dep.esc(e.message) + '</p>'; });
    },
  };
})();
