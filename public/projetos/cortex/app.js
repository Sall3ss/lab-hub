// Tela do projeto "cortex". A API dele responde em /api/p/cortex/...
// (servidor em projetos/cortex/api.js).
//
// O quadro tem 7 colunas em duas metades:
//   V1 Entrada, V2 Transcrição, V3 Roteiro IA   -> cartão = vídeo (o que a nuvem e o PC fazem)
//   C1 Triagem, C2 Download, C3 Edição, C4 Publicado -> cartão = corte (o que o dono decide)
// Abaixo, a linha do tempo do vídeo selecionado, com os cortes nas faixas L (longos) e C (curtos).
// Nada grava sem o dono confirmar: "Marcar corte" só cria ao apertar Salvar.
// Autoria: Claude (Opus 5.5), Lab Hub, 14/11/2026.
(function () {
  var API = '/api/p/cortex';   // fotos dos curtos: deposito R2 lab-hub-arquivos ligado em 19/11/2026 (2a publicacao)
  var COLUNAS = [
    { id: 'entrada', faixa: 'V1', nome: 'Entrada', grupo: 'video' },
    { id: 'transcricao', faixa: 'V2', nome: 'Transcrição', grupo: 'video' },
    { id: 'roteiro', faixa: 'V3', nome: 'Roteiro IA', grupo: 'video' },
    { id: 'triagem', faixa: 'C1', nome: 'Triagem', grupo: 'corte' },
    { id: 'download', faixa: 'C2', nome: 'Download no PC', grupo: 'corte' },
    { id: 'edicao', faixa: 'C3', nome: 'Edição (Movavi)', grupo: 'corte' },
    { id: 'publicado', faixa: 'C4', nome: 'Publicado', grupo: 'corte' },
  ];
  var VAZIO = {
    entrada: 'Cole um link acima para começar.',
    transcricao: 'Nada transcrevendo agora.',
    roteiro: 'Nenhum vídeo com a IA.',
    triagem: 'Os cortes sugeridos pela IA aparecem aqui para você aprovar.',
    download: 'Aprovou? O PC baixa só os minutos do corte.',
    edicao: 'Arquivos prontos no PC para abrir no Movavi.',
    publicado: 'O que já foi postado.',
  };
  var PLAT = { youtube: 'YT', twitch: 'TW', kick: 'KK' };
  var NOME_PLAT = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' };

  var $ = function (id) { return document.getElementById(id); };
  var quadroEl = $('quadro');
  var estado = { videos: [], cortes: [], pc: { online: false }, layouts: [] };
  var selVideo = null;        // id do vídeo na linha do tempo
  var detalhe = null;         // { video, cortes } do vídeo selecionado
  var gavetaAberta = null;    // função que redesenha a gaveta (ou null)

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dois(n) { return (n < 10 ? '0' : '') + n; }
  function tc(s) {
    s = Math.max(0, Math.round(Number(s) || 0));
    return dois(Math.floor(s / 3600)) + ':' + dois(Math.floor((s % 3600) / 60)) + ':' + dois(s % 60);
  }
  function duracao(s) {
    s = Math.round(s);
    if (s < 60) return s + 's';
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? h + 'h' + dois(m) : m + 'min' + (x ? dois(x) + 's' : '');
  }
  // "1:02:03", "62:03", "3723" -> segundos (null se inválido)
  function lerTC(t) {
    t = String(t || '').trim();
    if (!t) return null;
    if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
    var p = t.split(':').map(Number), s = 0;
    for (var i = 0; i < p.length; i++) s = s * 60 + p[i];
    return s;
  }
  // máscara de timecode: só dígitos e ":", e completa os ":" ao sair do campo
  function mascaraTC(el, aoMudar) {
    el.addEventListener('input', function () { this.value = this.value.replace(/[^\d:]/g, '').slice(0, 8); if (aoMudar) aoMudar(); });
    el.addEventListener('blur', function () { var s = lerTC(this.value); if (s != null) this.value = tc(s); });
  }
  // "Começar em…" (16/11): lê os dois campos -> { de, ate } em segundos, ou { erro }.
  function lerCamposTrecho(elDe, elAte) {
    var de = elDe.value.trim() ? lerTC(elDe.value) : null, ate = elAte.value.trim() ? lerTC(elAte.value) : null;
    if ((elDe.value.trim() && de == null) || (elAte.value.trim() && ate == null)) return { erro: 'Tempo do trecho inválido. Use HH:MM:SS.' };
    if (ate != null && ate - (de || 0) < 120) return { erro: 'O "até" precisa vir pelo menos 2 min depois do "a partir de".' };
    return { de: de || null, ate: ate };
  }
  function textoTrecho(v) {
    if (!v.analisar_de_s && !v.analisar_ate_s) return '';
    return (v.analisar_de_s ? tc(v.analisar_de_s) : '00:00:00') + ' → ' + (v.analisar_ate_s ? tc(v.analisar_ate_s) : 'fim');
  }
  function data(iso) {
    try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  // ---------- API ----------
  function irParaEntrar() { location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search)); }
  function api(caminho, opc) {
    opc = opc || {};
    var init = { method: opc.metodo || 'GET', headers: {}, credentials: 'same-origin' };
    if (opc.corpo !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opc.corpo); }
    return fetch(API + caminho, init).then(function (r) {
      if (r.status === 401) { irParaEntrar(); throw new Error('sessão expirada'); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.erro || 'Não foi possível concluir (erro ' + r.status + ').'); e.status = r.status; e.dados = j; throw e; }
        return j;
      });
    }, function () { throw new Error('Sem conexão. Confira a internet e tente de novo.'); });
  }

  var avisoT = null;
  function aviso(txt, erro) {
    var el = $('aviso');
    el.textContent = txt; el.className = 'aviso' + (erro ? ' erro' : ''); el.hidden = false;
    clearTimeout(avisoT); avisoT = setTimeout(function () { el.hidden = true; }, erro ? 6000 : 3000);
  }

  // ---------- relógio (timecode HH:MM:SS:FF, 30 fps) ----------
  function relogio() {
    var d = new Date();
    $('relogio').textContent = dois(d.getHours()) + ':' + dois(d.getMinutes()) + ':' + dois(d.getSeconds()) + ':' + dois(Math.floor(d.getMilliseconds() / 33.34));
    requestAnimationFrame(relogio);
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(function () { var d = new Date(); $('relogio').textContent = dois(d.getHours()) + ':' + dois(d.getMinutes()) + ':' + dois(d.getSeconds()) + ':00'; }, 1000);
  } else requestAnimationFrame(relogio);

  // ---------- importar link ----------
  function detectar(txt) {
    txt = String(txt || '').toLowerCase();
    if (/(youtube\.com|youtu\.be)/.test(txt)) return 'youtube';
    if (/twitch\.tv/.test(txt)) return 'twitch';
    if (/kick\.com/.test(txt)) return 'kick';
    return '';
  }
  $('link').addEventListener('input', function () {
    var p = detectar(this.value), el = $('plat');
    el.dataset.p = p; el.textContent = p ? NOME_PLAT[p].toUpperCase() : 'LINK';
    $('msg-link').textContent = ''; $('msg-link').className = 'ingest-msg';
  });
  // "Começar em…": campos aparecem só quando pedidos; ao fechar, limpam (nada escondido vai junto).
  function abrirTrechoImp(abrir) {
    $('trecho-imp').hidden = !abrir;
    $('btn-trecho').setAttribute('aria-expanded', abrir ? 'true' : 'false');
    if (abrir) $('imp-de').focus(); else { $('imp-de').value = ''; $('imp-ate').value = ''; }
  }
  $('btn-trecho').addEventListener('click', function () { abrirTrechoImp($('trecho-imp').hidden); });
  mascaraTC($('imp-de')); mascaraTC($('imp-ate'));
  $('form-link').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var campo = $('link'), btn = $('btn-importar'), msg = $('msg-link');
    var url = campo.value.trim();
    if (!url) { msg.textContent = 'Cole o link do vídeo.'; msg.className = 'ingest-msg erro'; campo.focus(); return; }
    var tr = $('trecho-imp').hidden ? { de: null, ate: null } : lerCamposTrecho($('imp-de'), $('imp-ate'));
    if (tr.erro) { msg.textContent = tr.erro; msg.className = 'ingest-msg erro'; $('imp-de').focus(); return; }
    btn.disabled = true; btn.textContent = 'Importando…';
    api('/videos', { metodo: 'POST', corpo: { url: url, analisar_de_s: tr.de, analisar_ate_s: tr.ate } }).then(function (r) {
      campo.value = ''; $('plat').dataset.p = ''; $('plat').textContent = 'LINK';
      abrirTrechoImp(false);
      msg.textContent = (r.ao_vivo_canal ? 'Live importada: o PC pega até o minuto em que buscar. ' : 'Importado. ') +
        (estado.pc.online ? 'O PC já vai buscar o texto.' : 'Quando o PC ligar, ele busca o texto.');
      msg.className = 'ingest-msg ok';
      selVideo = r.id;
      return carregar();
    }).catch(function (e) {
      msg.textContent = e.message; msg.className = 'ingest-msg erro';
      if (e.status === 409 && e.dados && e.dados.video_id) selecionar(e.dados.video_id);
    }).then(function () { btn.disabled = false; btn.textContent = 'Importar'; });
  });

  // ---------- quadro ----------
  function carregar() {
    return api('/quadro').then(function (j) {
      j.layouts = estado.layouts || [];      // os layouts vêm de /layouts, não do quadro
      estado = j; desenharPC(); desenharQuadro();
      if (selVideo) return carregarDetalhe(selVideo);
    }).catch(function (e) {
      if (!estado.videos.length && !estado.cortes.length) {
        ultimoQuadro = '';   // a próxima carga boa redesenha (a tela não fica presa no erro)
        quadroEl.innerHTML = '<div class="erro-carga"><p>' + esc(e.message) + '</p><button class="btn" type="button" id="tentar">Tentar de novo</button></div>';
        $('tentar').onclick = function () { quadroEl.innerHTML = '<p class="carregando">Carregando o quadro…</p>'; carregar(); };
      } else aviso(e.message, true);
    });
  }

  function desenharPC() {
    var el = $('pc'), pc = estado.pc || {};
    el.classList.toggle('online', pc.online > 0);
    el.querySelector('.pc-txt').textContent = !pc.total ? 'Conectar PC' : pc.online ? (pc.online === 1 ? pc.nomes_online[0] + ' online' : pc.online + ' PCs online') : 'PC offline';
    el.title = pc.total ? 'PCs conectados (toque para ver)' : 'Nenhum PC conectado ainda: toque para conectar';
  }
  $('pc').addEventListener('click', abrirPCs);

  // O que o PC está fazendo com este cartão, em uma linha.
  // 22/11: quantas tarefas o PC faz antes desta, na mesma ordem do servidor (maquina.js, PRIORIDADE):
  // legenda > roteiro > fotos > texto > download; empate pela ordem de chegada.
  var PRIO_FILA = { legenda: 0, roteiro: 1, enviar_youtube: 2, quadros: 3, texto: 4, baixar_corte: 5 };   // igual a PRIORIDADE em maquina.js
  function naFrente(x) {
    var fila = estado.fila || [];
    var t = fila.find(function (f) {
      return f.estado === 'pendente' && (x.corte_id ? f.corte_id === x.corte_id && f.tipo === 'baixar_corte'
        : f.video_id === x.id && (f.tipo === 'texto' || f.tipo === 'roteiro'));
    });
    if (!t) return '';
    var p = PRIO_FILA[t.tipo], antes = fila.filter(function (f) {
      var q = PRIO_FILA[f.tipo];
      return f.estado === 'pendente' && f.id !== t.id && (q < p || (q === p && f.id < t.id));
    });
    var baixando = fila.filter(function (f) { return f.estado === 'pega'; }).length;
    var n = antes.length;
    return n ? ' · ' + n + (n === 1 ? ' tarefa' : ' tarefas') + ' na frente' : baixando ? ' · é a próxima' : '';
  }
  function situacao(x, esperaTxt) {
    if (x.erro) return '<div class="c-estado falha"><span class="ponto"></span>' + esc(x.erro) + '</div>';
    if (x.tarefa_estado === 'pega') {
      // O PC manda sinal a cada 1 min enquanto trabalha (agente 1.4.0). Sem sinal há 3 min =
      // ele caiu (internet, PC desligado sem o atalho); a tarefa volta sozinha para a fila no prazo.
      var mudo = x.tarefa_atualizada ? Math.floor((Date.now() - Date.parse(x.tarefa_atualizada)) / 60000) : 0;
      if (mudo >= 3) return '<div class="c-estado falha"><span class="ponto"></span>' + esc((x.tarefa_pc ? x.tarefa_pc + ': ' : '') + 'sem notícia há ' + mudo + ' min (' + (x.tarefa_progresso || 'trabalhando') + ')') + '</div>';
      return '<div class="c-estado espera"><span class="ponto"></span>' + esc((x.tarefa_pc ? x.tarefa_pc + ': ' : '') + (x.tarefa_progresso || esperaTxt)) + '</div>';
    }
    if (x.tarefa_estado === 'pendente') {
      var pc = estado.pc || {};
      var txt = !pc.total ? 'Conecte um PC para começar' : !pc.online ? 'Esperando um PC ligar' : 'Na fila do PC' + naFrente(x);
      if (x.corte_fila && pc.total && !pc.baixam) txt = 'Nenhum PC recebe downloads (ver PCs)';
      return '<div class="c-estado espera"><span class="ponto"></span>' + txt + '</div>';
    }
    return '';
  }

  // 19/11 (pedido do dono): cortes em ordem de TEMPO dentro de cada vídeo (02:10:00 antes de
  // 02:30:00), e os vídeos na ordem do quadro (o mexido por último primeiro).
  function ordemCortes(a, b) {
    var ia = estado.videos.findIndex(function (v) { return v.id === a.video_id; }), ib = estado.videos.findIndex(function (v) { return v.id === b.video_id; });
    if (ia !== ib) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    return a.inicio_s - b.inicio_s || a.id - b.id;
  }
  var ultimoQuadro = '';
  function desenharQuadro() {
    var rolagem = quadroEl.scrollLeft, html = '', atalhos = '';
    COLUNAS.forEach(function (col, i) {
      var itens = col.grupo === 'video'
        ? estado.videos.filter(function (v) { return v.etapa === col.id || (col.id === 'roteiro' && semCortes(v)); })
        : estado.cortes.filter(function (c) { return c.estado === col.id; }).sort(ordemCortes);
      html += '<section class="coluna' + (i === 3 ? ' divisa' : '') + '" data-grupo="' + col.grupo + '" aria-label="' + esc(col.nome) + '">' +
        '<header class="col-topo"><span class="faixa">' + col.faixa + '</span><span class="col-nome">' + esc(col.nome) + '</span>' +
        '<span class="col-qtd">' + itens.length + '</span>' +
        // 23/11: voltar cortes para a Triagem em lote (refazer com as regras novas)
        ((col.id === 'download' || col.id === 'edicao') && itens.length ? '<button type="button" class="col-volta" data-voltar="1" title="Voltar cortes para a Triagem">↩ Triagem</button>' : '') +
        // 24/11: enviar Shorts da Edição ao YouTube, em lote
        (col.id === 'edicao' && itens.some(podeEnviarYT) ? '<button type="button" class="col-volta" data-yt-lote="1" title="Enviar Shorts ao YouTube">▲ YouTube</button>' : '') +
        '</header><div class="col-lista">' +
        (itens.length ? itens.map(col.grupo === 'video' ? cartaoVideo : cartaoCorte).join('') : '<p class="col-vazia">' + esc(VAZIO[col.id]) + '</p>') +
        '</div></section>';
      atalhos += '<button type="button" data-col="' + i + '">' + col.faixa + ' ' + esc(col.nome.split(' ')[0]) + '<b>' + itens.length + '</b></button>';
    });
    // 19/11: a atualização a cada 20 s jogava a rolagem das colunas para o topo. Agora: nada mudou =
    // não redesenha; mudou = redesenha e devolve cada coluna (e a página) para onde estava.
    if (html !== ultimoQuadro) {
      var rolCols = Array.prototype.map.call(quadroEl.querySelectorAll('.col-lista'), function (el) { return el.scrollTop; });
      var rolPagina = window.scrollY;
      quadroEl.innerHTML = html;
      quadroEl.querySelectorAll('.col-lista').forEach(function (el, k) { if (rolCols[k]) el.scrollTop = rolCols[k]; });
      if (window.scrollY !== rolPagina) window.scrollTo(0, rolPagina);
      ultimoQuadro = html;
    }
    quadroEl.scrollLeft = rolagem;   // atualizar não pode jogar o celular de volta para a 1ª coluna
    $('atalhos').innerHTML = atalhos; marcarAtalho();
    var nv = estado.videos.length, nc = estado.cortes.length;
    $('resumo').textContent = nv + (nv === 1 ? ' vídeo' : ' vídeos') + ' · ' + nc + (nc === 1 ? ' corte' : ' cortes');
    // Vídeos com todos os cortes aprovados já publicados: hora de concluir (limpa o quadro e a linha do tempo).
    var prontos = estado.videos.filter(function (v) { var n = contagem(v.id); return v.etapa === 'cortado' && n.publicados && !n.abertos; });
    $('prontos').hidden = !prontos.length;
    $('prontos').innerHTML = prontos.map(function (v) {
      var n = contagem(v.id);
      return '<div class="pronto-item"><span class="pronto-txt"><b>✓ Tudo publicado</b> ' + esc(v.titulo || v.url) + ' · ' + n.publicados + ' corte(s)' + (n.triagem ? ', ' + n.triagem + ' sobrando na triagem' : '') + '</span>' +
        '<button class="btn btn-ok" type="button" data-concluir="' + v.id + '">Concluir vídeo</button></div>';
    }).join('');
  }

  // 27/11: vídeo com roteiro pronto mas sem nenhum corte no quadro (ex.: live que acabou de
  // começar, trecho curto) sumia: não tinha coluna de vídeo nem cartão de corte. Fica na coluna
  // Roteiro IA com o aviso, para abrir e "Puxar o resto", mudar o trecho ou concluir.
  function semCortes(v) {
    return v.etapa === 'cortado' && !estado.cortes.some(function (c) { return c.video_id === v.id; });
  }

  function cartaoVideo(v) {
    // 18/11: live da Kick - o PC primeiro acha a live; "Puxar o resto" busca só a parte nova.
    var esperaEntrada = v.continuar_de_s != null ? 'puxando o resto…' : v.ao_vivo_canal && !v.capturado_ate_s ? 'procurando a live na Kick…' : 'buscando o texto…';
    var st = situacao(v, v.etapa === 'entrada' ? esperaEntrada : v.etapa === 'roteiro' ? 'IA começando a ler…' : 'transcrevendo…');
    if (!st && v.etapa === 'roteiro') st = '<div class="c-estado espera"><span class="ponto"></span>Texto pronto: aguardando a IA (etapa 3)</div>';
    if (v.etapa === 'cortado' && !v.erro) st = '<div class="c-estado falha"><span class="ponto"></span>A IA não achou corte neste trecho. Abra para ' + (v.ao_vivo_canal ? '"Puxar o resto", ' : '') + 'mudar o trecho ou concluir.</div>';
    return '<button type="button" class="cartao' + (v.id === selVideo ? ' sel' : '') + '" data-video="' + v.id + '">' +
      '<div class="c-linha"><span class="tag-plat ' + v.plataforma + '">' + PLAT[v.plataforma] + '</span>' +
      (v.ao_vivo ? '<span class="c-vivo" title="A live seguia no ar na última captura">● AO VIVO</span>' : '') +
      (v.duracao_s ? '<span class="c-tc">' + tc(v.duracao_s) + '</span>' : '') + '</div>' +
      '<p class="c-titulo" title="' + esc(v.titulo || v.url) + '">' + esc(v.titulo || v.url.replace(/^https:\/\/(www\.)?/, '')) + '</p>' +
      (v.canal ? '<div class="c-sub">' + esc(v.canal) + '</div>' : '') +
      (v.ao_vivo_canal && v.capturado_ate_s ? '<div class="c-trecho" title="Até onde o texto foi capturado">⟳ capturado até ' + tc(v.capturado_ate_s) + '</div>'
        : !v.ao_vivo_canal && podePuxar(v) ? '<div class="c-trecho" title="Analisado só até aqui: use Puxar mais">⟳ analisado até ' + tc(capturado(v)) + ' de ' + tc(v.duracao_s) + '</div>' : '') +
      (textoTrecho(v) ? '<div class="c-trecho" title="Parte do vídeo analisada">⏱ ' + textoTrecho(v) + '</div>' : '') + st + '</button>';
  }

  // 21/11 (pedido do dono): categoria principal do corte (etiqueta no cartão) e a leitura da IA
  // com os critérios na gaveta. Corte antigo, sem categoria, não ganha etiqueta.
  var CATS = {
    hype: 'HYPE', engracado: 'ENGRAÇADO', epico: 'ÉPICO', curiosidade: 'CURIOSIDADE', reacao: 'REAÇÃO',
    polemica: 'POLÊMICA', historia: 'HISTÓRIA', bastidores: 'BASTIDORES', outro: 'A DEFINIR',
  };
  var CRITERIOS = [
    ['forca', 'Força do acontecimento', 20], ['retencao', 'Retenção', 15], ['desfecho', 'Desfecho', 15], ['autonomia', 'Funciona sozinho', 15],
    ['contexto', 'Contexto', 10], ['desenvolvimento', 'Desenvolvimento', 10], ['compartilhamento', 'Compartilhamento', 10], ['diferencial', 'Diferencial na live', 5],
  ];
  var NOTA_FRACA = 45;   // abaixo disso a nota fica vermelha (decisão do dono, 21/11: só marcar, não descartar)
  function etiquetaCat(cat) {
    return cat && CATS[cat] ? '<span class="cat cat-' + cat + '">' + CATS[cat] + '</span>' : '';
  }
  function caixaIA(c) {
    var cr = null; try { cr = c.criterios ? JSON.parse(c.criterios) : null; } catch (e) { cr = null; }
    var cab = '<b>LEITURA DA IA' + (c.nota != null ? ' · POTENCIAL ' + c.nota + '/100' : '') + '</b>';
    var cat = c.categoria
      ? '<div class="ia-cat">' + etiquetaCat(c.categoria) +
        '<select id="c-cat" aria-label="Categoria do corte">' + Object.keys(CATS).map(function (k) {
          return '<option value="' + k + '"' + (k === c.categoria ? ' selected' : '') + '>' + CATS[k] + '</option>'; }).join('') + '</select></div>' +
        (c.categoria_porque ? '<p class="ia-linha"><span>Por quê</span>' + esc(c.categoria_porque) + '</p>' : '') +
        (c.acontecimento ? '<p class="ia-linha"><span>Acontecimento</span>' + esc(c.acontecimento) + '</p>' : '')
      : '';
    var motivo = c.motivo ? '<p class="ia-linha"><span>Gancho</span>' + esc(c.motivo) + '</p>' : '';
    var lim = c.limitacao ? '<p class="ia-lim">⚠ Só pelo texto não dá para avaliar: ' + esc(c.limitacao) + '</p>' : '';
    var barras = cr ? '<details class="ia-crit"><summary>Como a nota foi calculada</summary>' +
        CRITERIOS.map(function (k) {
          var v = Math.max(0, Math.min(10, Number(cr[k[0]]) || 0));
          return '<div class="crit"><span>' + k[1] + ' <small>' + k[2] + '%</small></span><i><em style="width:' + (v * 10) + '%"></em></i><b>' + v + '</b></div>';
        }).join('') +
        '<p class="ia-nota">A IA dá de 0 a 10 em cada critério lendo o texto da live; a nota é a média com esses pesos, vezes 10. É um potencial estimado, não uma previsão de visualizações.' +
        (c.nota_antiga != null ? ' Nota antiga, antes da classificação: ' + c.nota_antiga + '.' : '') + '</p></details>' : '';
    var botao = '<div class="ia-acoes"><button type="button" class="mini" id="c-classificar">' + (cr ? '↻ Reclassificar' : '🏷 Classificar com a IA') + '</button>' +
      (cr ? '' : '<small>Dá categoria, critérios e nota a este corte. Não muda título, tempo nem arquivo.</small>') + '</div>';
    return '<div class="caixa-ia" id="caixa-ia">' + cab + cat + motivo + lim + barras + botao + '</div>';
  }
  function ligarCaixaIA(box, c) {
    var area = box.querySelector('#caixa-ia'); if (!area) return;
    function atualizarQuadro() {
      var q = estado.cortes.find(function (x) { return x.id === c.id; });
      if (q) { q.categoria = c.categoria; q.nota = c.nota; desenharQuadro(); }
    }
    var sel = area.querySelector('#c-cat');
    if (sel) sel.onchange = function () {
      var antes = c.categoria, nova = sel.value;
      sel.disabled = true;
      api('/cortes/' + c.id, { metodo: 'PATCH', corpo: { categoria: nova } }).then(function () {
        c.categoria = nova; area.outerHTML = caixaIA(c); ligarCaixaIA(box, c); atualizarQuadro();
        aviso('Categoria trocada para ' + CATS[nova] + '.');
      }).catch(function (e) { sel.value = antes; sel.disabled = false; aviso(e.message, true); });
    };
    var bt = area.querySelector('#c-classificar');
    bt.onclick = function () {
      bt.disabled = true; bt.textContent = '🏷 A IA está lendo o corte…';
      api('/cortes/' + c.id + '/classificar', { metodo: 'POST' }).then(function (r) {
        if (!c.criterios && c.nota_antiga == null) c.nota_antiga = c.nota;
        ['categoria', 'categoria_porque', 'acontecimento', 'criterios', 'limitacao', 'nota'].forEach(function (k) { c[k] = r[k]; });
        area.outerHTML = caixaIA(c); ligarCaixaIA(box, c); atualizarQuadro();
        aviso('Corte classificado: ' + (CATS[r.categoria] || r.categoria) + ', potencial ' + r.nota + '/100.');
      }).catch(function (e) { bt.disabled = false; bt.textContent = c.criterios ? '↻ Reclassificar' : '🏷 Classificar com a IA'; aviso(e.message, true); });
    };
  }

  function cartaoCorte(c) {
    var acoes = '';
    if (c.estado === 'triagem') acoes = '<button type="button" class="mini sim" data-acao="download" data-corte="' + c.id + '">✓ Aprovar</button>' +
      (c.tipo === 'longo' ? '<button type="button" class="mini fora" data-acao="edicao" data-corte="' + c.id + '" title="Aprova sem o PC baixar: você baixa por fora com o tempo">↗ Sem baixar</button>' : '') +
      '<button type="button" class="mini nao" data-acao="descartado" data-corte="' + c.id + '">✕ Descartar</button>';
    else if (c.estado === 'download' && c.erro) acoes = '<button type="button" class="mini sim" data-tentar-corte="' + c.id + '">↻ Tentar de novo</button><button type="button" class="mini nao" data-acao="triagem" data-corte="' + c.id + '">Cancelar</button>';
    else if (c.estado === 'download' && c.tarefa_estado !== 'pega') acoes = '<button type="button" class="mini nao" data-acao="triagem" data-corte="' + c.id + '">Cancelar</button>';
    else if (c.estado === 'edicao') acoes = '<button type="button" class="mini sim" data-acao="publicado" data-corte="' + c.id + '">✓ Publicado</button>' +
      (podeEnviarYT(c) ? '<button type="button" class="mini yt" data-yt-enviar="' + c.id + '" title="Enviar este Short ao canal pelo PC">▲ YouTube</button>' : '');
    var st = c.estado === 'download' || c.erro ? situacao({ erro: c.erro, tarefa_estado: c.tarefa_estado, tarefa_pc: c.tarefa_pc, tarefa_progresso: c.tarefa_progresso, tarefa_atualizada: c.tarefa_atualizada, corte_fila: true, corte_id: c.id }, 'baixando…') : '';
    // 21/12 (revisão de interface): o cartão não é mais um "botão" com botões dentro; o título é o
    // botão que abre (teclado e leitor de tela) e o clique em qualquer parte do cartão continua abrindo.
    return '<div class="cartao ' + c.tipo + '" data-corte-abrir="' + c.id + '">' +
      '<div class="c-linha"><span class="tipo ' + c.tipo + '">' + (c.tipo === 'longo' ? 'LONGO' : 'CURTO') + '</span>' +
      '<span class="c-tc">' + tc(c.inicio_s) + '</span><span>' + duracao(c.fim_s - c.inicio_s) + '</span>' +
      (c.categoria || c.nota != null ? '<span class="c-ia">' + etiquetaCat(c.categoria) +
        (c.nota != null ? '<span class="nota' + (c.nota < NOTA_FRACA ? ' fraca' : '') + '" title="Potencial estimado pela leitura do texto (0-100). Não é previsão de views.">' + c.nota + '</span>' : '') + '</span>' : '') + '</div>' +
      '<p class="c-titulo" title="' + esc(c.titulo) + '"><button type="button" class="c-abrir" data-corte-bt="' + c.id + '">' + esc(c.titulo) + '</button></p>' +
      // 23/11: curto que demora a chegar no gancho (no Shorts a pessoa decide em 2 s)
      (c.tipo === 'curto' && c.gancho_inicio_s != null && c.gancho_inicio_s - c.inicio_s > 3 && ['triagem', 'edicao'].includes(c.estado)
        ? '<div class="c-frio" title="Abra o corte e use Começar no gancho">⚠ começa frio · gancho aos ' + Math.round(c.gancho_inicio_s - c.inicio_s) + ' s</div>' : '') +
      // 11/12: a foto do curto mostra a tela de aviso de queda da live ("SEM SINAL", "Voltamos já")
      (c.tipo === 'curto' && c.cena === 'aviso' && ['triagem', 'edicao'].includes(c.estado)
        ? '<div class="c-frio" title="A foto deste corte mostra a tela de aviso de queda da live: confira antes de aprovar">⚠ tela de "sem sinal"</div>' : '') +
      // 11/12 (Studio: longo que demorava a chegar no assunto do título, média de 14 s assistidos)
      // 11/12: com a conferência gancho x título, mede a HISTÓRIA do título (o pico a abertura já mostra)
      (c.tipo === 'longo' && ['triagem', 'edicao'].includes(c.estado) && !c.youtube_id
        ? (c.historia_s != null
          ? (c.historia_s - c.inicio_s > 60 ? '<div class="c-frio" title="Abra o corte e use Começar na história">⚠ a história do título só começa aos ' + duracao(c.historia_s - c.inicio_s) + '</div>' : '')
          : (c.gancho_inicio_s != null && c.gancho_inicio_s - c.inicio_s > 60 ? '<div class="c-frio" title="Abra o corte e use Conferir gancho e título">⚠ gancho x título não conferido · pico aos ' + duracao(c.gancho_inicio_s - c.inicio_s) + '</div>' : ''))
        : '') +
      '<div class="c-sub">' + esc(c.video_titulo || NOME_PLAT[c.plataforma]) + '</div>' +
      (c.baixar_fora && c.estado === 'edicao' ? '<div class="c-fora">↗ BAIXAR FORA · ' + tc(c.inicio_s) + ' → ' + tc(c.fim_s) + '</div>' : '') +
      (layoutEfetivo(c, c.video_layout_id) && nomeLayout(layoutEfetivo(c, c.video_layout_id)) && !c.baixar_fora
        ? '<div class="c-layout" title="Vertical 9:16 gerado no PC com este layout">▦ ' + esc(nomeLayout(layoutEfetivo(c, c.video_layout_id))) +
          (c.cena_auto && c.estado === 'triagem' ? ' <span class="c-auto" title="Escolhido pela cena que a IA viu na foto">· auto</span>' : '') +
          (c.legenda_editada ? ' <span class="c-auto" title="Legenda revisada no painel">· legenda ✓</span>' : '') + '</div>'
        // 19/11: curto sem layout sai só horizontal (sem vertical e sem legenda no vídeo): avisa antes de aprovar
        : c.tipo === 'curto' && !c.baixar_fora && c.estado !== 'publicado'
          ? '<div class="c-layout sem" title="Abra o corte e escolha um layout para o PC gerar o vertical legendado">▭ só horizontal · sem layout</div>' : '') +
      // 29/11 (item 7, etapa 1): a cena muda dentro do curto e o layout não é o "Horizontal inteiro"
      (c.troca_cena && c.tipo === 'curto' && !c.baixar_fora && c.estado !== 'publicado' && !ehInteiro(layoutEfetivo(c, c.video_layout_id))
        ? '<div class="c-frio" title="A cena muda entre o começo e o fim do corte: confira o layout (sugestão: Horizontal inteiro)">⚠ troca de cena</div>' : '') +
      (c.qualidade ? '<div class="c-qual" title="' + esc(c.qualidade) + '">▣ ' + esc(c.qualidade.split(' · ').slice(0, 2).join(' · ')) +
        (/· legendado/.test(c.qualidade) ? ' · legendado' : /legenda FALHOU/.test(c.qualidade) ? ' · <span style="color:var(--perigo)">sem legenda</span>' : '') + '</div>' : '') + linhaYT(c) + st +
      (acoes ? '<div class="c-acoes">' + acoes + '</div>' : '') + '</div>';
  }

  quadroEl.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-voltar]')) { ev.stopPropagation(); abrirVoltar(); return; }
    if (ev.target.closest('[data-yt-lote]')) { ev.stopPropagation(); abrirEnvioYT(); return; }
    var ye = ev.target.closest('[data-yt-enviar]');
    if (ye) { ev.stopPropagation(); enviarUmYT(Number(ye.dataset.ytEnviar), ye); return; }
    var tn = ev.target.closest('[data-tentar-corte]');
    if (tn) { ev.stopPropagation(); tentar('cortes', Number(tn.dataset.tentarCorte), tn); return; }
    var b = ev.target.closest('[data-acao]');
    if (b) { ev.stopPropagation(); mudarEstado(Number(b.dataset.corte), b.dataset.acao, b); return; }
    var v = ev.target.closest('[data-video]');
    if (v) { selecionar(Number(v.dataset.video)); abrirVideo(); return; }
    var c = ev.target.closest('[data-corte-abrir]');
    if (c) abrirCorte(Number(c.dataset.corteAbrir), true);
  });
  // 23/11 (pedido do dono): voltar cortes do Download e da Edição para a Triagem, escolhendo por
  // canal, para refazer aos poucos com as regras novas. Só grava ao confirmar.
  function abrirVoltar() {
    var lista = estado.cortes.filter(function (c) { return c.estado === 'download' || c.estado === 'edicao'; });
    var grupos = {};
    lista.forEach(function (c) { var k = c.video_canal || c.video_titulo || 'sem canal'; (grupos[k] = grupos[k] || []).push(c); });
    var nomes = Object.keys(grupos).sort(function (a, b) { return grupos[b].length - grupos[a].length; });
    var html = '<p class="volta-txt">Os cortes marcados voltam para a <b>Triagem</b> com título, textos e legenda. O arquivo que o PC já baixou continua na pasta; ao aprovar de novo, o PC baixa a versão nova (apague a antiga no PC se o nome mudar).</p>' +
      nomes.map(function (n, g) {
        return '<div class="volta-grupo"><label class="volta-canal"><input type="checkbox" data-grupo-todo="' + g + '"> <b>' + esc(n) + '</b> <span>' + grupos[n].length + ' corte(s)</span></label>' +
          grupos[n].map(function (c) {
            return '<label class="volta-item"><input type="checkbox" data-g="' + g + '" value="' + c.id + '"> <span class="tipo ' + c.tipo + '">' + (c.tipo === 'longo' ? 'L' : 'C') + '</span> ' +
              esc(c.titulo) + ' <small>' + (c.estado === 'download' ? 'download' : 'edição') + '</small></label>';
          }).join('') + '</div>';
      }).join('') +
      '<p class="msg-form" id="volta-msg"></p><div class="acoes"><button class="btn btn-cor" type="button" id="volta-ok" disabled>Voltar para a Triagem</button>' +
      '<button class="btn btn-fino" type="button" id="volta-cancelar">Cancelar</button></div>';
    abrirGaveta('Voltar para a Triagem', html, function (box) {
      var ok = box.querySelector('#volta-ok');
      function marcados() { return Array.prototype.filter.call(box.querySelectorAll('input[data-g]'), function (i) { return i.checked; }); }
      function contar() {
        var n = marcados().length; ok.disabled = !n; ok.textContent = n ? 'Voltar ' + n + ' para a Triagem' : 'Voltar para a Triagem';
        box.querySelectorAll('[data-grupo-todo]').forEach(function (t) {
          var itens = box.querySelectorAll('input[data-g="' + t.dataset.grupoTodo + '"]'), m = Array.prototype.filter.call(itens, function (i) { return i.checked; }).length;
          t.checked = m === itens.length; t.indeterminate = m > 0 && m < itens.length;
        });
      }
      box.addEventListener('change', function (ev) {
        var t = ev.target;
        if (t.dataset.grupoTodo != null) box.querySelectorAll('input[data-g="' + t.dataset.grupoTodo + '"]').forEach(function (i) { i.checked = t.checked; });
        contar();
      });
      box.querySelector('#volta-cancelar').onclick = fecharGaveta;
      ok.onclick = function () {
        var ids = marcados().map(function (i) { return Number(i.value); });
        confirmar('Voltar ' + ids.length + ' corte(s) para a Triagem? Para baixar de novo, aprove cada um quando estiver pronto.', 'Voltar').then(function (sim) {
          if (!sim) return;
          ok.disabled = true; ok.textContent = 'Voltando…';
          api('/cortes/voltar-triagem', { metodo: 'POST', corpo: { ids: ids } }).then(function (r) {
            fecharGaveta(); return carregar().then(function () {
              if (r.ficaram) alertaQuadro(r.voltaram + ' voltaram para a Triagem; ' + r.ficaram + (r.ficaram === 1 ? ' ficou' : ' ficaram') + ' porque o PC estava baixando.');
            });
          }).catch(function (e) { var m = box.querySelector('#volta-msg'); m.textContent = e.message; m.className = 'msg-form erro'; contar(); });
        });
      };
    });
  }
  function alertaQuadro(txt) { var m = $('msg-link'); if (m) { m.textContent = txt; m.className = 'ingest-msg ok'; } }
  // Celular: uma coluna por vez; os atalhos levam direto a ela.
  function marcarAtalho() {
    var col = quadroEl.querySelector('.coluna'); if (!col) return;
    var i = Math.round(quadroEl.scrollLeft / (col.offsetWidth + 6));
    $('atalhos').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.col) === i); });
  }
  quadroEl.addEventListener('scroll', function () { clearTimeout(marcarAtalho.t); marcarAtalho.t = setTimeout(marcarAtalho, 80); }, { passive: true });
  $('atalhos').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-col]'); if (!b) return;
    var col = quadroEl.querySelectorAll('.coluna')[Number(b.dataset.col)];
    if (col) quadroEl.scrollTo({ left: col.offsetLeft - 6, behavior: 'smooth' });
  });

  function tentar(tipo, id, botao) {
    if (botao) botao.disabled = true;
    return api('/' + tipo + '/' + id + '/tentar', { metodo: 'POST' }).then(function () { aviso('Voltou para a fila do PC.'); return carregar(); })
      .catch(function (e) { aviso(e.message, true); if (botao) botao.disabled = false; });
  }

  // extra: campos editados na gaveta (tempo, título...) que vão JUNTO com a mudança de estado.
  // 15/11: "Aprovar e baixar" mandava só o estado e o tempo editado sem "Salvar" se perdia.
  // Resolve true se deu certo, false se falhou (o aviso já mostrou o motivo).
  function mudarEstado(id, novo, botao, extra) {
    if (botao) botao.disabled = true;
    var corpo = Object.assign({}, extra || {}, { estado: novo });
    var antes = (estado.cortes.find(function (c) { return c.id === id; }) || {}).estado;
    return api('/cortes/' + id, { metodo: 'PATCH', corpo: corpo }).then(function () {
      aviso(novo === 'edicao' && antes === 'triagem' ? 'Aprovado sem baixar: o tempo está na C3 Edição e a ficha .txt vai para a pasta dos cortes no PC.'
        : ({ download: 'Aprovado: foi para a fila do PC.', descartado: 'Descartado.', triagem: 'Voltou para a triagem.', publicado: 'Marcado como publicado.', edicao: 'Voltou para a edição.' }[novo] || 'Feito.'));
      carregar();
      return true;
    }).catch(function (e) { aviso(e.message, true); if (botao) botao.disabled = false; return false; });
  }

  // ---------- concluir vídeo (15/11: "resetar a linha do tempo" quando tudo foi publicado) ----------
  // Concluir = arquivar: o vídeo e os cortes saem do quadro e da linha do tempo, nada é apagado,
  // e dá para reabrir em "Concluídos".
  function contagem(videoId) {
    var r = { publicados: 0, abertos: 0, triagem: 0, fila: 0 };
    estado.cortes.forEach(function (c) {
      if (c.video_id !== videoId) return;
      if (c.estado === 'publicado') r.publicados++;
      else if (c.estado === 'triagem') r.triagem++;
      else if (c.estado === 'download' || c.estado === 'edicao') { r.abertos++; if (c.estado === 'download') r.fila++; }
    });
    return r;
  }
  function concluirVideo(v) {
    var n = contagem(v.id), txt;
    if (n.fila) { aviso('Tem ' + n.fila + ' corte(s) na fila do PC. Espere baixar ou cancele antes de concluir.', true); return; }
    if (n.abertos) txt = 'Ainda tem ' + n.abertos + ' corte(s) aprovado(s) sem publicar na Edição. Concluir mesmo assim? Eles saem do quadro junto (nada é apagado).';
    else if (n.triagem) txt = 'Tudo o que foi aprovado está publicado. Os ' + n.triagem + ' corte(s) que ficaram na triagem saem junto. Concluir o vídeo?';
    else txt = 'Concluir este vídeo? Ele e os cortes saem do quadro e da linha do tempo. Fica tudo guardado em "Concluídos", dá para reabrir.';
    confirmar(txt, 'Concluir').then(function (sim) {
      if (!sim) return;
      api('/videos/' + v.id, { metodo: 'PATCH', corpo: { arquivado: true } }).then(function () {
        aviso('Vídeo concluído: está em "Concluídos".'); fecharGaveta(); selVideo = null; detalhe = null; desenharLinha(); carregar();
      }).catch(function (e) { aviso(e.message, true); });
    });
  }
  $('btn-concluir').addEventListener('click', function () { if (detalhe) concluirVideo(detalhe.video); });
  $('linha-nome').addEventListener('click', function () { if (detalhe) abrirVideo(); });
  // ---------- "Puxar o resto" (18/11): live da Kick, só a parte nova ----------
  // Até onde o texto do vídeo já foi buscado (live: a captura; vídeo gravado: o "até" do trecho).
  function capturado(v) { return v.capturado_ate_s || v.analisar_ate_s || null; }
  function podePuxar(v) {
    // só com o roteiro pronto: com a IA parada no meio, a parte já capturada ficaria sem leitura
    if (!(v && v.continuar_de_s == null && v.etapa === 'cortado' && capturado(v))) return false;
    // 19/11: também vídeo GRAVADO analisado só em parte (live de 10 h: pega 2 h, depois mais 2 h...)
    if (v.ao_vivo_canal) return true;
    return !!(v.duracao_s && capturado(v) < v.duracao_s - 60);
  }
  function puxarResto(v, botao, msgEl, ate) {
    botao.disabled = true;
    return api('/videos/' + v.id + '/continuar', { metodo: 'POST', corpo: { ate_s: ate == null ? null : ate } }).then(function (r) {
      var ate2 = r.ate != null ? ' até ' + tc(r.ate) : ' até o fim';
      aviso(estado.pc.online ? 'Puxando' + ate2 + ': o PC já vai buscar a parte nova.' : 'Na fila (' + ate2.trim() + '): quando o PC ligar, ele busca a parte nova.');
      fecharGaveta(); detalhe = null; carregar().then(function () { if (selVideo) carregarDetalhe(selVideo); });
    }).catch(function (e) { botao.disabled = false; if (msgEl) msgEl.textContent = e.message; else aviso(e.message, true); });
  }
  $('btn-resto').addEventListener('click', function () {
    if (!detalhe) return;
    abrirVideo(function (box) { var a = box.querySelector('#resto-ate'); if (a) { a.scrollIntoView({ block: 'center' }); a.focus(); } });
  });
  // ---------- "Refazer do zero" (23/11) ----------
  // Apaga os cortes NÃO publicados do vídeo e refaz desde o começo; os publicados ficam (a IA os vê
  // para não repetir o mesmo momento). Contexto, layout e trecho ficam. Só grava ao confirmar.
  function caixaRefazer() {
    return '<div class="bloco caixa-refazer"><b class="resto-tit">↻ Refazer do zero</b>' +
      '<p class="dica-trecho">Apaga os cortes deste vídeo que ainda <b>não foram publicados</b> e a IA corta tudo de novo, desde o começo, com as regras novas (curto começando no gancho, títulos pelo público do canal). Os publicados ficam e a IA não repete o mesmo momento. Contexto e layout ficam. Os arquivos já baixados no PC também ficam.</p>' +
      '<div class="acoes"><button class="btn btn-cor" type="button" data-refazer="texto">Refazer tudo (texto + cortes)</button>' +
      '<button class="btn" type="button" data-refazer="roteiro">Só os cortes (mais rápido)</button></div>' +
      '<small class="dica-layout"><b>Refazer tudo</b> (recomendado) busca o texto de novo, mais detalhado, para o corte começar no segundo certo. Com legenda da Kick sai em minutos; sem legenda gasta a cota grátis da Groq (live longa pode levar horas). <b>Só os cortes</b> usa o texto que já existe.</small>' +
      '<p class="msg-form" id="msg-refazer"></p></div>';
  }
  function ligarRefazer(box, v) {
    box.querySelectorAll('[data-refazer]').forEach(function (b) {
      b.onclick = function () { refazerVideo(v, b.dataset.refazer, b, box.querySelector('#msg-refazer')); };
    });
  }
  function refazerVideo(v, so, botao, msgEl) {
    var txt = (so === 'texto' ? 'Refazer tudo neste vídeo (texto e cortes)? ' : 'Refazer só os cortes deste vídeo? ') +
      'Os cortes que não foram publicados são apagados (inclusive os aprovados e os que estão na edição); os publicados ficam.';
    return confirmar(txt, 'Refazer').then(function (sim) {
      if (!sim) return;
      botao.disabled = true;
      return api('/videos/' + v.id + '/refazer', { metodo: 'POST', corpo: { so: so } }).then(function (r) {
        aviso('Refazendo: ' + r.saiu + ' corte(s) apagado(s)' + (r.ficou ? ', ' + r.ficou + ' publicado(s) mantido(s)' : '') + '. ' +
          (so === 'texto' ? 'O PC busca o texto de novo.' : 'A IA lê de novo.'));
        fecharGaveta(); selVideo = v.id; detalhe = null; return carregar();
      }).catch(function (e) { botao.disabled = false; if (msgEl) { msgEl.textContent = e.message; msgEl.className = 'msg-form erro'; } else aviso(e.message, true); });
    });
  }
  function abrirConcluidos() {
    api('/concluidos').then(function (j) {
      var lista = j.videos || [];
      abrirGaveta('Vídeos concluídos',
        (lista.length ? '<ul class="lista-conc">' + lista.map(function (v) {
          return '<li><div><span class="tag-plat ' + v.plataforma + '">' + PLAT[v.plataforma] + '</span> <b>' + esc(v.titulo || v.url) + '</b>' +
            '<small>' + v.publicados + ' publicado(s) de ' + v.cortes + ' corte(s) · concluído em ' + data(v.atualizado_em) + '</small></div>' +
            '<span class="conc-acoes"><button class="btn btn-fino" type="button" data-reabrir="' + v.id + '">Reabrir</button>' +
            '<button class="btn btn-fino" type="button" data-refazer-conc="' + v.id + '" title="Apaga os cortes não publicados e corta tudo de novo, desde o começo">↻ Refazer do zero</button>' +
            '<button class="btn btn-perigo" type="button" data-excluir-conc="' + v.id + '">Excluir</button></span></li>';
        }).join('') + '</ul>' : '<p style="color:var(--suave);margin:0">Nenhum vídeo concluído ainda. Quando todos os cortes aprovados de um vídeo estiverem publicados, use <b>Concluir vídeo</b> na linha do tempo.</p>') +
        '<div class="acoes"><button class="btn btn-fino" type="button" id="conc-fechar">Fechar</button></div>',
        function (box) {
          box.querySelector('#conc-fechar').onclick = fecharGaveta;
          // 23/11: refazer do zero (refaz o texto também) e excluir, direto da lista de concluídos
          box.querySelectorAll('[data-refazer-conc]').forEach(function (b) {
            b.onclick = function () { refazerVideo({ id: Number(b.dataset.refazerConc) }, 'texto', b, null); };
          });
          box.querySelectorAll('[data-excluir-conc]').forEach(function (b) {
            b.onclick = function () {
              confirmar('Excluir este vídeo, a transcrição e todos os cortes dele (inclusive os publicados, do painel)? Os arquivos no PC e os vídeos no YouTube ficam. Depois dá para colar o link de novo.').then(function (sim) {
                if (!sim) return;
                b.disabled = true;
                api('/videos/' + b.dataset.excluirConc, { metodo: 'DELETE' }).then(function () { aviso('Vídeo excluído.'); abrirConcluidos(); carregar(); })
                  .catch(function (e) { aviso(e.message, true); b.disabled = false; });
              });
            };
          });
          box.querySelectorAll('[data-reabrir]').forEach(function (b) {
            b.onclick = function () {
              b.disabled = true;
              api('/videos/' + b.dataset.reabrir, { metodo: 'PATCH', corpo: { arquivado: false } }).then(function () {
                aviso('Reaberto: voltou para o quadro.'); abrirConcluidos(); carregar();
              }).catch(function (e) { aviso(e.message, true); b.disabled = false; });
            };
          });
        });
    }).catch(function (e) { aviso(e.message, true); });
  }
  $('btn-concluidos').addEventListener('click', abrirConcluidos);

  // 14/12 (pedido do dono): painel "Cotas IA" - o quanto já foi usado do plano grátis da Groq e do
  // Gemini, o que recusou e quando volta. A luz no botão fica amarela a partir de 70% e vermelha
  // quando algum dos dois está recusando.
  function hm(s) { s = Math.max(0, Math.round(s / 60)); return s >= 60 ? Math.floor(s / 60) + 'h' + String(s % 60).padStart(2, '0') : s + ' min'; }
  function hora(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; }
  function falta(iso) { var m = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60000)); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; }
  var NOME_LIMITE = { ASD: 'áudio do dia', ASH: 'áudio da hora', RPD: 'pedidos do dia', RPM: 'pedidos por minuto', RPH: 'pedidos por hora' };
  function barraCota(rotulo, usado, limite, txtUso, rodape, cheia) {
    var pct = cheia ? 100 : limite ? Math.min(100, Math.round(usado / limite * 100)) : 0;
    var cls = cheia ? ' cheio' : !limite ? '' : pct >= 95 ? ' cheio' : pct >= 70 ? ' alerta' : '';
    return '<div class="cota-item"><div class="cota-cab"><span>' + esc(rotulo) + '</span><b>' + esc(txtUso) + (cheia ? ' · esgotado' : limite ? ' · ' + pct + '%' : '') + '</b></div>' +
      '<div class="cota-barra' + cls + '" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + esc(rotulo) + '"><i style="width:' + pct + '%"></i></div>' +
      (rodape ? '<small>' + rodape + '</small>' : '') + '</div>';
  }
  function nivelCota(u) {
    var g = u.groq, pior = Math.max(g.dia.usado_s / g.dia.limite_s, g.hora.usado_s / g.hora.limite_s);
    u.gemini.modelos.forEach(function (m) { if (m.limite) pior = Math.max(pior, m.usado / m.limite); });
    if (g.bloqueado || u.gemini.modelos.every(function (m) { return m.esgotado; })) return 'cheio';
    return pior >= 0.7 ? 'alerta' : 'ok';
  }
  function htmlCotas(u) {
    var g = u.groq, G = u.gemini;
    var h = '<p class="cota-intro">O <b>texto das lives</b> vai pela Groq enquanto ela tem folga. A partir de 60% do dia (ou 80% da hora), o <b>Gemini assume o texto</b> e o resto da Groq fica para as legendas dos Shorts. Se um recusar, o outro tenta.</p>';
    h += '<section class="cota-bloco"><h3>Groq <span>Whisper · texto e legendas</span></h3>';
    if (g.bloqueado) h += '<p class="cota-recusa">Recusando agora (' + esc(NOME_LIMITE[g.bloqueado.tipo] || 'limite') + '): volta por volta das <b>' + hora(g.bloqueado.ate) + '</b> (em ' + falta(g.bloqueado.ate) + ').</p>';
    h += barraCota('Áudio nas últimas 24 h', g.dia.usado_s, g.dia.limite_s, hm(g.dia.usado_s) + ' de ' + hm(g.dia.limite_s),
      g.dia.libera_em ? 'A janela anda: o áudio mais antigo deixa de contar às <b>' + hora(g.dia.libera_em) + '</b>.' : 'Nada usado nas últimas 24 h.');
    h += barraCota('Áudio na última hora', g.hora.usado_s, g.hora.limite_s, hm(g.hora.usado_s) + ' de ' + hm(g.hora.limite_s),
      g.hora.libera_em ? 'Libera um pouco às <b>' + hora(g.hora.libera_em) + '</b>.' : '');
    h += barraCota('Pedidos nas últimas 24 h', g.pedidos_dia.usado, g.pedidos_dia.limite, g.pedidos_dia.usado + ' de ' + g.pedidos_dia.limite, '');
    if (g.oficial) h += '<p class="cota-ofic">Número oficial da Groq na última recusa (' + quandoTxt(g.oficial.em) + '): ' + esc(NOME_LIMITE[g.oficial.tipo] || 'limite') + ' ' + (/^A/.test(g.oficial.tipo || 'A') ? hm(g.oficial.usado) + ' de ' + hm(g.oficial.limite) : g.oficial.usado + ' de ' + g.oficial.limite) + '.</p>';
    h += '</section><section class="cota-bloco"><h3>Gemini <span>roteiro, fotos, vozes e texto</span></h3>';
    h += '<p class="cota-reset">A cota do dia volta às <b>' + hora(G.reseta_em) + '</b> (em ' + falta(G.reseta_em) + '), meia-noite nos EUA.</p>';
    G.modelos.forEach(function (m) {
      var nome = m.modelo + (m.principal ? ' (principal)' : ' (reserva)');
      var rod = m.esgotado ? '<span class="cota-recusa">Esgotado hoje: volta às ' + hora(G.reseta_em) + '.</span>'
        : m.minuto_ate ? 'Limite por minuto: volta às ' + hora(m.minuto_ate) + '.'
        : !m.limite ? 'O Google só diz o limite quando recusa; a barra aparece depois da 1ª recusa.' : '';
      h += barraCota(nome, m.usado, m.limite, m.usado + (m.limite ? ' de ' + m.limite : '') + ' pedidos hoje', rod, m.esgotado);
    });
    if (G.por_finalidade.length) h += '<p class="cota-ofic">Hoje, por etapa: ' + G.por_finalidade.map(function (f) { return esc(f.finalidade) + ' ' + f.n; }).join(' · ') + '.</p>';
    h += '<p class="cota-ofic">A Jean usa a mesma chave do Gemini e não entra nesta conta.</p></section>';
    h += '<p class="cota-rodape">Atualizado às ' + hora(u.agora) + '. <button type="button" class="btn btn-fino" id="cota-atualizar">↻ Atualizar</button></p>';
    return h;
  }
  function luzCota(u) { var l = $('cota-luz'); if (l) l.className = 'cota-luz ' + nivelCota(u); }
  function lerCotas() { return api('/uso').then(function (u) { luzCota(u); return u; }); }
  var relogioCotas = null;
  function abrirCotas() {
    abrirGaveta('Cotas IA · plano grátis', '<p class="leg-msg">Carregando…</p>', function (corpo) {
      function pintar() {
        lerCotas().then(function (u) { if (!$('gaveta').hidden) { corpo.innerHTML = htmlCotas(u); $('cota-atualizar').onclick = pintar; } })
          .catch(function (e) { corpo.innerHTML = '<p class="leg-msg">Não deu para ler as cotas: ' + esc(e.message) + '</p><button type="button" class="btn btn-fino" id="cota-atualizar">Tentar de novo</button>'; $('cota-atualizar').onclick = pintar; });
      }
      pintar();
      clearInterval(relogioCotas);
      relogioCotas = setInterval(function () { if ($('gaveta').hidden || !$('cota-atualizar')) { clearInterval(relogioCotas); return; } pintar(); }, 60000);
    });
  }
  $('btn-cotas').addEventListener('click', abrirCotas);
  lerCotas().catch(function () {});
  setInterval(function () { if (!document.hidden) lerCotas().catch(function () {}); }, 5 * 60000);
  // ---------- layouts verticais dos curtos (19/11) ----------
  function nomeLayout(id) { var l = estado.layouts.find(function (x) { return x.id === id; }); return l ? l.nome : null; }
  // layout que vale para o corte curto: o dele; senão o do vídeo; 0 = nenhum
  function layoutEfetivo(c, videoLayout) {
    if (c.tipo !== 'curto') return null;
    var id = c.layout_id != null ? c.layout_id : videoLayout;
    return id ? id : null;
  }
  function opcoesLayout(valor, rotuloVazio) {
    return '<option value=""' + (valor == null ? ' selected' : '') + '>' + esc(rotuloVazio) + '</option>' +
      estado.layouts.map(function (l) { return '<option value="' + l.id + '"' + (valor === l.id ? ' selected' : '') + '>' + esc(l.nome) + '</option>'; }).join('') +
      '<option value="0"' + (valor === 0 ? ' selected' : '') + '>Nenhum (só o horizontal)</option>';
  }
  // 29/11: layout "Horizontal inteiro" (o quadro todo, sem cortar)
  function ehInteiro(id) { var l = id && estado.layouts.find(function (x) { return x.id === id; }); return !!(l && l.encaixe === 'inteiro'); }
  // 12/12: com enquadramento o "inteiro" também corta: para troca de cena, o de quadro todo vem primeiro
  function layoutInteiro() {
    var l = estado.layouts.filter(function (x) { return x.encaixe === 'inteiro'; });
    return l.find(function (x) { return !(x.jogo_w < 0.999 || x.jogo_h < 0.999); }) || l[0] || null;
  }
  // ---------- foto e cena do corte curto (19/11) ----------
  var CENAS = { fullcam: 'Full cam', jogo_webcam: 'Jogo com webcam', jogo: 'Só o jogo', aviso: 'Tela de sem sinal' };
  function blocoCena(c) {
    if (c.tipo !== 'curto') return '<div id="cena-vazia"></div>';
    var podeRefazer = c.estado === 'triagem';
    var txt = c.cena ? 'IA: <b>' + CENAS[c.cena] + '</b>' + (c.cena_conf != null ? ' (' + c.cena_conf + '%)' : '') +
        (c.cena_auto && c.estado === 'triagem' ? ' · layout escolhido pela cena' : '') : '';
    var quando = c.quadro_s != null ? 'Foto em ' + tc(c.quadro_s) : '';
    var corpo;
    if (c.quadro_chave) {
      corpo = '<div class="cena-fotos" id="cena-img"><div class="cena-quadro"><img id="cena-foto" alt="Foto do corte" src="' + API + '/quadros/' + c.id + '?v=' + encodeURIComponent(c.quadro_em || '') + '">' +
        '<div class="cena-caixa jogo" id="cena-jogo"><span>GAMEPLAY</span></div><div class="cena-caixa cam" id="cena-cam"><span>WEBCAM</span></div></div>' +
        '<canvas class="cena-previa" id="cena-previa" width="135" height="240" title="Como fica o vertical"></canvas></div>';
    } else if (c.quadro_em) {
      corpo = '<p class="cena-msg">Sem foto guardada (o depósito de arquivos ainda não está ligado), mas a IA já viu a cena.</p>';
    } else {
      corpo = '<p class="cena-msg">' + (c.estado === 'triagem' ? 'A foto ainda não chegou: o PC tira depois do roteiro (programa 2.1.0 ou mais novo).' : 'Sem foto (a foto é tirada enquanto o corte está na Triagem).') + '</p>';
    }
    // 29/11: começo, meio e fim - a cena muda dentro do corte?
    var trocaHtml = '';
    if (c.troca_cena) {
      var cs = []; try { cs = JSON.parse(c.cenas || '[]'); } catch (e) { cs = []; }
      var rot = ['começo', 'meio', 'fim'], li = layoutInteiro();
      trocaHtml = '<div class="cena-troca"><b>⚠ A cena muda dentro do corte</b><span>' +
        cs.map(function (x, k) { return x && x.cena ? rot[k] + ' (' + tc(x.s) + '): ' + CENAS[x.cena] : ''; }).filter(Boolean).join(' · ') + '</span>' +
        '<small>O layout vale para o corte inteiro: uma parte pode sair com o recorte errado. O <b>Horizontal inteiro</b> não corta nada.</small>' +
        (li && (c.estado === 'triagem' || c.estado === 'edicao') ? '<button type="button" class="mini" id="c-usa-inteiro">▦ Usar ' + esc(li.nome) + '</button>' : '') + '</div>';
    } else if (c.troca_cena === 0) {
      trocaHtml = '<p class="cena-ok">✓ Mesma cena no começo, no meio e no fim do corte.</p>';
    }
    return '<div class="cena">' + corpo + trocaHtml +
      ((txt || quando || podeRefazer) ? '<div class="cena-linha"><span>' + [quando, txt].filter(Boolean).join(' · ') + '</span>' +
        (podeRefazer ? '<button type="button" class="mini" id="c-foto">📷 Tirar foto de novo</button>' : '') + '</div>' : '') + '</div>';
  }
  function desenharCena(box, L) {
    var img = box.querySelector('#cena-foto'); if (!img) return;
    var j = box.querySelector('#cena-jogo'), cam = box.querySelector('#cena-cam'), cv = box.querySelector('#cena-previa');
    function pos(el, x, y, w, h) { el.hidden = false; el.style.left = x * 100 + '%'; el.style.top = y * 100 + '%'; el.style.width = w * 100 + '%'; el.style.height = h * 100 + '%'; }
    j.hidden = cam.hidden = true;
    var g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 135, 240);
    if (!L) { g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('sem vertical', 67, 124); return; }
    pos(j, L.jogo_x, L.jogo_y, L.jogo_w, L.jogo_h);
    j.querySelector('span').textContent = L.tipo === 'webcam' ? 'GAMEPLAY' : 'RECORTE';
    if (L.tipo === 'webcam') pos(cam, L.cam_x, L.cam_y, L.cam_w, L.cam_h);
    if (L.encaixe === 'inteiro') j.querySelector('span').textContent = L.jogo_w < 0.999 || L.jogo_h < 0.999 ? 'ENQUADRAMENTO' : 'VÍDEO INTEIRO';   // 12/12
    if (!img.naturalWidth) return;
    // 27/11: "Horizontal inteiro" - o quadro todo no meio do vertical (prévia do layouts.js)
    if (L.encaixe === 'inteiro' && window.CortexLayouts) { CortexLayouts.previaInteiro(g, img, L, 135, 240); return; }
    var W = img.naturalWidth, H = img.naturalHeight;
    var hc = L.tipo === 'webcam' ? Math.round((1920 * (L.cam_altura || 0.35)) / 2) * 2 / 8 : 0;   // 1080x1920 / 8
    if (L.tipo === 'webcam') g.drawImage(img, L.cam_x * W, L.cam_y * H, L.cam_w * W, L.cam_h * H, 0, 0, 135, hc);
    g.drawImage(img, L.jogo_x * W, L.jogo_y * H, L.jogo_w * W, L.jogo_h * H, 0, hc, 135, 240 - hc);
  }

  // 09/12 (pedido do dono): quem usa só o Cortex (não é administrador) não volta ao hub: o
  // "‹ Hub" vira "Sair". A trava de verdade é no servidor.
  fetch('/api/sessao', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
    if (!s || !s.logado || s.admin !== false) return;
    var v = document.querySelector('.barra .voltar'); if (!v) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'voltar'; b.textContent = 'Sair';
    b.title = 'Sair do Cortex' + (s.usuario && s.usuario.nome ? ' (' + s.usuario.nome + ')' : '');
    b.onclick = function () {
      confirmar('Sair do Cortex? O que está no PC continua rodando.', 'Sair').then(function (sim) {
        if (!sim) return;
        fetch('/api/sessao/sair', { method: 'POST', credentials: 'same-origin' }).finally(function () { location.replace('/entrar/?volta=/cortex/'); });
      });
    };
    v.replaceWith(b);
  }).catch(function () { /* segue como está */ });

  if (window.CortexLayouts) {
    CortexLayouts.iniciar({ api: api, aviso: aviso, confirmar: confirmar, esc: esc,
      aoMudar: function (l) { estado.layouts = l; desenharQuadro(); } });
    CortexLayouts.carregar().then(function (l) { estado.layouts = l; desenharQuadro(); }).catch(function () { /* a tela segue sem os nomes */ });
    $('btn-layouts').addEventListener('click', function () { CortexLayouts.abrir(); });
  }
  $('prontos').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-concluir]'); if (!b) return;
    var v = estado.videos.find(function (x) { return x.id === Number(b.dataset.concluir); });
    if (v) concluirVideo(v);
  });

  // ---------- linha do tempo ----------
  function selecionar(id) {
    selVideo = id;
    document.querySelectorAll('.cartao.sel').forEach(function (el) { el.classList.remove('sel'); });
    var el = quadroEl.querySelector('[data-video="' + id + '"]');
    if (el) el.classList.add('sel');
    return carregarDetalhe(id);
  }
  function carregarDetalhe(id) {
    return api('/videos/' + id).then(function (j) {
      if (selVideo !== id) return;
      detalhe = j; desenharLinha();
    }).catch(function (e) {
      if (e.status === 404) { selVideo = null; detalhe = null; desenharLinha(); } else aviso(e.message, true);
    });
  }

  function escala(total) {
    // passo da régua: o menor que deixa ~8-14 marcas
    var opcoes = [10, 30, 60, 120, 300, 600, 900, 1800, 3600];
    for (var i = 0; i < opcoes.length; i++) if (total / opcoes[i] <= 14) return opcoes[i];
    return 7200;
  }

  function desenharLinha() {
    var corpo = $('linha-corpo'), nome = $('linha-nome'), btn = $('btn-marcar');
    if (!detalhe) {
      nome.textContent = 'Nenhum vídeo selecionado'; nome.disabled = true; btn.hidden = true; $('btn-concluir').hidden = true; $('btn-resto').hidden = true;
      corpo.innerHTML = '<p class="linha-vazia">Toque num vídeo do quadro para ver os cortes dele aqui.</p>';
      return;
    }
    var v = detalhe.video, cortes = detalhe.cortes;
    nome.textContent = (v.titulo || v.url) + (v.duracao_s ? '  ·  ' + tc(v.duracao_s) : '');
    nome.title = 'Abrir os detalhes do vídeo: ' + nome.textContent;
    nome.disabled = false;
    $('btn-resto').hidden = !podePuxar(v);
    if (podePuxar(v)) $('btn-resto').textContent = '⟳ Puxar mais (de ' + tc(capturado(v)) + ')';
    btn.hidden = false;
    var cont = contagem(v.id), bc = $('btn-concluir');
    bc.hidden = v.etapa !== 'cortado';
    bc.classList.toggle('btn-ok', !!cont.publicados && !cont.abertos);
    bc.textContent = cont.publicados && !cont.abertos ? '✓ Concluir vídeo (tudo publicado)' : 'Concluir vídeo';
    var fimMax = cortes.reduce(function (m, c) { return Math.max(m, c.fim_s); }, 0);
    var total = v.duracao_s || Math.max(3600, Math.ceil(fimMax * 1.1 / 600) * 600);
    var passo = escala(total), marcas = '';
    for (var t = 0; t <= total; t += passo) {
      var x = (t / total * 100).toFixed(3);
      marcas += '<i style="left:' + x + '%"></i>' + (t < total ? '<span style="left:' + x + '%">' + tc(t) + '</span>' : '');
    }
    var passoPct = 'calc(100% * ' + (passo / total).toFixed(5) + ')';
    function pista(tipo) {
      return '<div class="pista" style="--passo:' + passoPct + '">' + cortes.filter(function (c) { return c.tipo === tipo; }).map(function (c) {
        var l = c.inicio_s / total * 100, w = (c.fim_s - c.inicio_s) / total * 100;
        return '<button type="button" class="clipe ' + tipo + (c.estado === 'descartado' ? ' descartado' : '') + '" data-clipe="' + c.id + '" style="left:' + l.toFixed(3) + '%;width:' + w.toFixed(3) + '%" title="' + esc(tc(c.inicio_s) + ' → ' + tc(c.fim_s) + ' · ' + c.titulo) + '">' + esc(c.titulo) + '</button>';
      }).join('') + '</div>';
    }
    var obs = !v.duracao_s ? '<span>Duração ainda desconhecida: o PC informa ao buscar o vídeo.</span>' : '';
    if (textoTrecho(v)) obs += '<span><b class="leg-fora"></b>Fora da análise (' + textoTrecho(v) + ')</span>';
    // 27/11: picos de reação medidos pelo PC (volume/chat), marcados em cima da régua
    var sinais = detalhe.sinais || [];
    var picos = sinais.map(function (p) {
      return '<i class="tl-pico" style="left:' + (p.segundo / total * 100).toFixed(3) + '%" title="' + esc('Reação aos ' + tc(p.segundo) + ': ' + textoSinal({ s: p.segundo, volume_db: p.volume_db, chat_x: p.chat_x }).replace(/<[^>]+>/g, '')) + '"></i>';
    }).join('');
    if (sinais.length) obs += '<span><b class="leg-pico"></b>Pico de reação (volume/chat)</span>';
    corpo.innerHTML =
      '<div class="tl"><div class="tl-cab"><div class="r">TC</div><div class="l">L</div><div class="c">C</div></div>' +
      '<div class="tl-area">' + foraDoTrecho(v, total) + '<div class="regua" style="--passo:' + passoPct + '">' + marcas + picos + '</div>' +
      pista('longo') + pista('curto') + '<span class="cabeca" id="cabeca"></span></div></div>' +
      '<div class="tl-legenda"><span><b style="background:var(--longo)"></b>Longo (30-40 min)</span><span><b style="background:var(--curto)"></b>Curto (45-90 s)</span>' +
      '<span><b style="background:var(--fio-2)"></b>Descartado (apagado)</span>' + obs +
      (cortes.length ? '' : '<span>Sem cortes ainda.</span>') + '</div>';
    var area = corpo.querySelector('.tl-area'), cab = $('cabeca');
    area.addEventListener('pointermove', function (ev) {
      var r = area.getBoundingClientRect(), p = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      cab.style.left = (p * 100) + '%'; cab.title = tc(p * total);
    });
    area.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-clipe]');
      if (b) abrirCorte(Number(b.dataset.clipe), false);
    });
  }
  $('btn-marcar').addEventListener('click', function () { if (detalhe) formCorte(null); });
  // Faixas listradas = parte do vídeo que ficou de fora da análise (antes do "de", depois do "até").
  function foraDoTrecho(v, total) {
    var h = '';
    if (v.analisar_de_s) h += '<span class="tl-fora" style="left:0;width:' + Math.min(100, v.analisar_de_s / total * 100).toFixed(3) + '%"></span>';
    if (v.analisar_ate_s && v.analisar_ate_s < total) {
      var l = v.analisar_ate_s / total * 100;
      h += '<span class="tl-fora" style="left:' + l.toFixed(3) + '%;width:' + (100 - l).toFixed(3) + '%"></span>';
    }
    return h;
  }

  // ---------- gaveta ----------
  // 21/12 (revisão de interface): ao abrir, o foco entra na gaveta (no celular vai para o "×",
  // para não abrir o teclado); ao fechar, volta para o que a abriu.
  var focoAntesGaveta = null;
  // anel de foco só para quem chegou pelo teclado (aberta por toque/mouse, o foco entra sem o anel)
  var peloTeclado = false;
  document.addEventListener('keydown', function () { peloTeclado = true; }, true);
  document.addEventListener('pointerdown', function () { peloTeclado = false; }, true);
  function abrirGaveta(titulo, html, aoMontar) {
    var jaAberta = !$('gaveta').hidden;
    if (!jaAberta) focoAntesGaveta = document.activeElement;
    $('gaveta-titulo').textContent = titulo;
    $('gaveta-corpo').innerHTML = html;
    $('gaveta').hidden = false; $('veu').hidden = false;
    document.body.style.overflow = 'hidden';
    if (aoMontar) aoMontar($('gaveta-corpo'));
    var f = $('gaveta-corpo').querySelector('input, textarea, button');
    if (f && matchMedia('(min-width: 721px)').matches) f.focus();
    else if (!jaAberta || !$('gaveta').contains(document.activeElement)) $('gaveta-fechar').focus({ preventScroll: true, focusVisible: peloTeclado });
  }
  function fecharGaveta() {
    $('gaveta').hidden = true; $('veu').hidden = true; document.body.style.overflow = '';
    var el = focoAntesGaveta; focoAntesGaveta = null;
    // o quadro pode ter sido redesenhado: procura o mesmo cartão pelo id
    if (el && !document.contains(el)) {
      var s = el.dataset && el.dataset.video ? '[data-video="' + el.dataset.video + '"]'
        : el.dataset && el.dataset.corteBt ? '[data-corte-bt="' + el.dataset.corteBt + '"]' : el.id ? '#' + el.id : null;
      el = s ? document.querySelector(s) : null;
    }
    if (el && el.focus && el !== document.body) el.focus({ preventScroll: true });
  }
  // Tab não sai da janela aberta (confirmação > Layouts > gaveta). A Jean fica de fora.
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Tab' || ev.target.closest && ev.target.closest('[class^="jp-"], [id^="jp-"]')) return;
    var caixa = !$('modal').hidden ? $('modal') : $('lay-tela') && !$('lay-tela').hidden ? $('lay-tela') : !$('gaveta').hidden ? $('gaveta') : null;
    if (!caixa) return;
    var itens = Array.prototype.filter.call(
      caixa.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      function (e) { return e.offsetWidth || e.offsetHeight || e.getClientRects().length; });
    if (!itens.length) return;
    var prim = itens[0], ult = itens[itens.length - 1], ativo = document.activeElement;
    if (!caixa.contains(ativo)) { ev.preventDefault(); (ev.shiftKey ? ult : prim).focus(); }
    else if (ev.shiftKey && ativo === prim) { ev.preventDefault(); ult.focus(); }
    else if (!ev.shiftKey && ativo === ult) { ev.preventDefault(); prim.focus(); }
  });
  $('gaveta-fechar').onclick = fecharGaveta;
  $('veu').onclick = fecharGaveta;
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (!$('modal').hidden) { $('modal-nao').click(); return; }
    if (!$('gaveta').hidden) fecharGaveta();
  });

  // 21/12 (revisão de interface): o botão só fica vermelho quando a ação apaga ou perde algo;
  // "Concluir", "Enviar", "Sair"... usam o botão normal (o vermelho em tudo deixava de avisar).
  // perigo: true/false força; sem ele, vale o rótulo.
  var ROTULO_PERIGO = /^(Excluir|Apagar|Descartar|Desconectar|Refazer|Voltar ao do Cortex)/;
  function confirmar(txt, rotulo, perigo) {
    var antes = document.activeElement;
    var r = rotulo || 'Excluir';
    if (perigo == null) perigo = ROTULO_PERIGO.test(r);
    return new Promise(function (ok) {
      $('modal-txt').textContent = txt; $('modal-sim').textContent = r;
      $('modal-sim').className = 'btn ' + (perigo ? 'btn-perigo' : 'btn-cor');
      $('modal').hidden = false; $('modal-nao').focus();
      function fim(v) {
        $('modal').hidden = true; $('modal-sim').onclick = $('modal-nao').onclick = null;
        if (antes && antes.focus && document.contains(antes)) antes.focus({ preventScroll: true });
        ok(v);
      }
      $('modal-sim').onclick = function () { fim(true); };
      $('modal-nao').onclick = function () { fim(false); };
    });
  }

  // 27/11: o que o PC mediu na live (picos de volume e de chat)
  function textoSinaisVideo(v) {
    if (v.sinais_fontes == null) return '';
    var n = detalhe && detalhe.video.id === v.id && detalhe.sinais ? detalhe.sinais.length : 0;
    var f = String(v.sinais_fontes || '').split(',').filter(Boolean);
    if (!f.length) return '<span style="color:var(--suave)">o PC não conseguiu medir volume nem chat; a IA leu só o texto</span>';
    return n + ' pico' + (n === 1 ? '' : 's') + ' medido' + (n === 1 ? '' : 's') + ' (' + f.map(function (x) { return x === 'volume' ? '🔊 volume' : '💬 chat'; }).join(' + ') + ')' +
      (f.indexOf('chat') < 0 ? ' <small style="color:var(--suave)">· chat só nas lives da Kick</small>' : '');
  }
  function ligarCorrecoes(box, v) {
    var lista = box.querySelector('#corr-lista'), f = box.querySelector('#f-corr'), onde = v.canal ? 'canal' : 'todos';
    function marcar() { box.querySelectorAll('#corr-onde button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === onde); }); }
    box.querySelectorAll('#corr-onde button').forEach(function (b) { b.onclick = function () { onde = b.dataset.v; marcar(); }; });
    marcar();
    function carregarCorr() {
      api('/correcoes?canal=' + encodeURIComponent(v.canal || '')).then(function (j) {
        if (!lista.isConnected) return;
        lista.innerHTML = j.correcoes.length ? '<ul class="corr-itens">' + j.correcoes.map(function (c) {
          return '<li><code>' + esc(c.errado) + '</code><span class="corr-seta">→</span><b>' + esc(c.certo) + '</b><small>' + (c.canal ? 'este canal' : 'todos') + '</small>' +
            '<button type="button" class="leg-apaga" data-corr="' + c.id + '" title="Apagar esta correção" aria-label="Apagar a correção ' + esc(c.errado) + '">✕</button></li>';
        }).join('') + '</ul>' : '<p class="dica-trecho">Nenhuma correção ainda.</p>';
        lista.querySelectorAll('[data-corr]').forEach(function (b) {
          b.onclick = function () {
            var item = j.correcoes.find(function (c) { return String(c.id) === b.dataset.corr; });
            confirmar('Apagar a correção "' + item.errado + '" → "' + item.certo + '"? O que já foi transcrito não muda.', 'Apagar').then(function (sim) {
              if (!sim) return;
              api('/correcoes/' + item.id, { metodo: 'DELETE' }).then(carregarCorr).catch(function (e) { aviso(e.message, true); });
            });
          };
        });
      }).catch(function (e) { lista.innerHTML = '<p class="leg-msg erro">' + esc(e.message) + ' <button type="button" class="mini" id="corr-de-novo">Tentar de novo</button></p>'; lista.querySelector('#corr-de-novo').onclick = carregarCorr; });
    }
    carregarCorr();
    f.onsubmit = function (ev) {
      ev.preventDefault();
      var msg = $('msg-corr'), b = f.querySelector('[type=submit]');
      if (!f.errado.value.trim() || !f.certo.value.trim()) { msg.textContent = 'Preencha como sai errado e como deve ficar.'; return; }
      b.disabled = true; msg.textContent = '';
      api('/correcoes', { metodo: 'POST', corpo: { errado: f.errado.value, certo: f.certo.value, canal: onde === 'canal' ? v.canal : null } }).then(function () {
        b.disabled = false; f.errado.value = ''; f.certo.value = ''; aviso('Correção salva.'); carregarCorr();
      }).catch(function (e) { b.disabled = false; msg.textContent = e.message; });
    };
  }

  function abrirVideo(depois) {   // depois(box): chamado com a gaveta montada (ex.: focar o "Puxar mais")
    var base = estado.videos.find(function (v) { return v.id === selVideo; });
    var pronto = detalhe && detalhe.video.id === selVideo ? Promise.resolve() : carregarDetalhe(selVideo);
    pronto.then(function () {
      var v = detalhe ? detalhe.video : base;
      if (!v) return;
      var etapas = { entrada: 'Entrada (esperando o PC)', transcricao: 'Transcrevendo', roteiro: 'Roteiro com a IA', cortado: 'Cortado' };
      abrirGaveta(v.titulo || 'Vídeo sem título',
        '<dl class="info"><dt>Origem</dt><dd><span class="tag-plat ' + v.plataforma + '">' + PLAT[v.plataforma] + '</span> ' + NOME_PLAT[v.plataforma] + '</dd>' +
        '<dt>Link</dt><dd><a href="' + esc(v.url) + '" target="_blank" rel="noopener">' + esc(v.url) + '</a></dd>' +
        (v.canal ? '<dt>Canal</dt><dd>' + esc(v.canal) + '</dd>' : '') +
        '<dt>Duração</dt><dd>' + (v.duracao_s ? tc(v.duracao_s) : 'o PC informa ao buscar') + '</dd>' +
        '<dt>Analisa</dt><dd>' + (textoTrecho(v) ? textoTrecho(v) : 'o vídeo inteiro') + '</dd>' +
        (v.ao_vivo_canal ? '<dt>Live</dt><dd>' + (v.ao_vivo ? '<b style="color:var(--perigo)">● no ar</b> na última captura' : 'encerrada') +
          (v.capturado_ate_s ? ' · capturado até <b>' + tc(v.capturado_ate_s) + '</b>' : ' · o PC ainda vai procurar') + '</dd>' : '') +
        '<dt>Etapa</dt><dd>' + etapas[v.etapa] + '</dd>' +
        (textoSinaisVideo(v) ? '<dt>Reações</dt><dd>' + textoSinaisVideo(v) + '</dd>' : '') +
        '<dt>Importado</dt><dd>' + data(v.criado_em) + '</dd>' +
        (v.erro ? '<dt>Falha</dt><dd style="color:var(--perigo)">' + esc(v.erro) + '</dd>' : '') + '</dl>' +
        (v.erro ? '<div class="acoes"><button class="btn btn-ok" type="button" id="v-tentar">↻ Tentar de novo</button></div>' : '') +
        // 18/11: "Puxar o resto" - só para vídeo que veio do link da live, depois da 1ª captura
        (podePuxar(v)
          ? '<div class="bloco caixa-resto"><b class="resto-tit">⟳ Puxar mais ' + (v.ao_vivo_canal ? 'da live' : 'do vídeo') + '</b><div class="dupla">' +
            '<label class="campo"><span>De (onde parou)</span><input class="tc-campo" value="' + tc(capturado(v)) + '" disabled></label>' +
            '<label class="campo"><span>Até (vazio = até o fim)</span><input class="tc-campo" id="resto-ate" inputmode="numeric" autocomplete="off" placeholder="fim do vídeo"></label></div>' +
            '<div class="acoes resto-mais">' + [1, 2, 3].map(function (h) { return '<button type="button" class="mini" data-mais="' + h * 3600 + '">+' + h + ' h</button>'; }).join('') +
            '<button type="button" class="mini" data-mais="0">Até o fim</button></div>' +
            '<div class="acoes"><button class="btn btn-ok" type="button" id="v-resto"></button></div>' +
            '<p class="dica-trecho">O PC busca só essa parte e a IA lê só ela; os cortes que você já tem ficam. Dá para ir puxando aos poucos até o fim' +
            (v.duracao_s ? ' (na última captura o vídeo tinha ' + tc(v.duracao_s) + (v.ao_vivo ? ' e a live seguia no ar' : '') + ')' : '') + '.</p>' +
            '<p class="msg-form" id="msg-resto"></p></div>' : '') +
        '<form class="bloco" id="f-video"><label class="campo"><span>Título</span><input name="titulo" maxlength="200" value="' + esc(v.titulo || '') + '" placeholder="O PC preenche com o título original"></label>' +
        // 19/11: layout padrão dos curtos deste vídeo (vídeo novo do mesmo canal herda)
        '<div class="campo"><span>Layout vertical dos curtos</span><div class="linha-layout"><select name="layout">' +
          estado.layouts.map(function (l) { return '<option value="' + l.id + '"' + (v.layout_id === l.id ? ' selected' : '') + '>' + esc(l.nome) + '</option>'; }).join('') +
          '<option value=""' + (!v.layout_id ? ' selected' : '') + '>Nenhum (só o horizontal)</option></select>' +
          '<button type="button" class="mini" id="v-layouts">Editar layouts</button></div>' +
          '<small class="dica-layout">Vale para todos os curtos deste vídeo (dá para trocar em cada corte). O próximo vídeo do mesmo canal já vem com ele.</small></div>' +
        // 19/11: contexto da live - a IA usa nos títulos/descrições e o Whisper acerta os nomes
        '<label class="campo"><span>Contexto da live (quem participa, o que está rolando)</span><textarea name="contexto" maxlength="1500" rows="3" placeholder="Ex.: o criador e a namorada numa live IRL com amigos provando os drinks do casamento. Convidados: Fulano, Ciclano.">' + esc(v.contexto || '') + '</textarea>' +
          '<small class="dica-layout">A IA usa nos títulos, descrições e tags, e a legenda passa a escrever esses nomes certo. Vale para os próximos textos e legendas (use "Refazer textos" no corte para aplicar já).</small></label>' +
        // 10/12: quadro da live e participantes extras (títulos, hashtags e tags no padrão do nicho)
        '<div class="dupla"><label class="campo"><span>Quadro da live</span><select name="quadro"><option value="">Não informado (a IA deduz)</option>' +
          Object.keys(QUADROS_TXT).map(function (k) { return '<option value="' + k + '"' + (v.quadro === k ? ' selected' : '') + '>' + QUADROS_TXT[k] + '</option>'; }).join('') + '</select></label>' +
        '<label class="campo"><span>Participantes extras</span><input name="participantes" data-mask="upper" maxlength="300" value="' + esc(v.participantes || '') + '" placeholder="NOMES DE QUEM APARECE (VÍRGULA)"></label></div>' +
        '<small class="dica-layout">' + (perfilDoCanal(v.canal) ? 'Criador desta live: <b>' + esc(perfilDoCanal(v.canal).nome) + '</b>' + (perfilDoCanal(v.canal).foco ? ' (★ foco do canal)' : '') + '. Títulos, hashtags e tags seguem o perfil dele; os outros criadores cadastrados podem aparecer junto.' : 'O canal "' + esc(v.canal || '?') + '" não casa com nenhum criador: a IA usa o nome do canal. Cadastre em <b>Criadores</b> (ou ponha o canal na ficha de quem é).') + '</small>' +
        '<p class="msg-form" id="msg-video"></p><div class="acoes"><button class="btn btn-cor" type="submit">Salvar</button>' +
        '<button class="btn" type="button" id="v-marcar">+ Marcar corte</button></div></form>' +
        // 27/11: correções de nomes do canal (a transcrição erra sempre os mesmos)
        '<div class="bloco caixa-corr"><b class="resto-tit">Aa Correções de nomes' + (v.canal ? ' · ' + esc(v.canal) : '') + '</b>' +
          '<p class="dica-trecho">Quando a transcrição escreve um nome errado (ex.: "GT6" em vez de "GTA 6"), cadastre aqui uma vez. Vale para o texto que a IA lê e para as legendas daqui em diante.</p>' +
          '<div id="corr-lista"><p class="dica-trecho">Carregando…</p></div>' +
          '<form id="f-corr" novalidate><div class="dupla"><label class="campo"><span>Sai errado</span><input name="errado" maxlength="60" autocomplete="off" placeholder="GT6"></label>' +
          '<label class="campo"><span>Fica certo</span><input name="certo" maxlength="60" autocomplete="off" placeholder="GTA 6"></label></div>' +
          '<div class="campo"><span>Vale para</span><div class="escolha" id="corr-onde"><button type="button" data-v="canal"' + (v.canal ? '' : ' disabled') + '>Só este canal</button><button type="button" data-v="todos">Todos os canais</button></div></div>' +
          '<p class="msg-form" id="msg-corr"></p><div class="acoes"><button class="btn" type="submit">+ Adicionar correção</button></div></form></div>' +
        '<form class="bloco" id="f-trecho" novalidate><div class="dupla">' +
        '<label class="campo"><span>Analisar a partir de</span><input class="tc-campo" name="de" inputmode="numeric" autocomplete="off" placeholder="00:00:00" value="' + (v.analisar_de_s ? tc(v.analisar_de_s) : '') + '"></label>' +
        '<label class="campo"><span>Até (vazio = até o fim)</span><input class="tc-campo" name="ate" inputmode="numeric" autocomplete="off" placeholder="fim do vídeo" value="' + (v.analisar_ate_s ? tc(v.analisar_ate_s) : '') + '"></label></div>' +
        '<p class="dica-trecho">' + (v.etapa === 'entrada' ? 'O PC ainda não começou: muda sem custo.' : 'Mudar o trecho refaz a análise (o painel avisa o que muda antes).') + '</p>' +
        '<p class="msg-form" id="msg-trecho"></p><div class="acoes"><button class="btn" type="submit">Salvar trecho</button></div></form>' +
        // 23/11: refazer todos os cortes do vídeo com as regras novas, sem mexer um a um
        (v.etapa === 'cortado' || v.etapa === 'roteiro' || v.erro ? caixaRefazer() : '') +
        '<div class="acoes"><button class="btn btn-fino esq" type="button" id="v-arquivar">Concluir vídeo</button><button class="btn btn-perigo" type="button" id="v-excluir">Excluir vídeo</button></div>',
        function (box) {
          box.querySelector('#f-video').onsubmit = function (ev) {
            ev.preventDefault();
            var titulo = this.titulo.value.trim(), lay = this.layout.value === '' ? null : Number(this.layout.value);
            api('/videos/' + v.id, { metodo: 'PATCH', corpo: { titulo: titulo, layout_id: lay, contexto: this.contexto.value, quadro: this.quadro.value || null, participantes: this.participantes.value } }).then(function () { aviso('Salvo.'); fecharGaveta(); carregar(); })
              .catch(function (e) { $('msg-video').textContent = e.message; });
          };
          box.querySelector('#v-marcar').onclick = function () { formCorte(null); };
          ligarCorrecoes(box, v);
          box.querySelector('#v-layouts').onclick = function () { CortexLayouts.abrir(v.layout_id || null); };
          var ft = box.querySelector('#f-trecho');
          mascaraTC(ft.de); mascaraTC(ft.ate);
          ft.onsubmit = function (ev) {
            ev.preventDefault();
            var tr = lerCamposTrecho(ft.de, ft.ate), msg = $('msg-trecho'), b = ft.querySelector('[type=submit]');
            if (tr.erro) { msg.textContent = tr.erro; return; }
            function enviar(confirmado) {
              b.disabled = true; msg.textContent = '';
              return api('/videos/' + v.id + '/trecho', { metodo: 'POST', corpo: { analisar_de_s: tr.de, analisar_ate_s: tr.ate, confirmado: confirmado } }).then(function (r) {
                aviso(r.refez === 'roteiro' ? 'Trecho salvo: a IA lê de novo só essa parte.' : r.refez === 'texto' ? 'Trecho salvo: o PC busca o texto dessa parte.' : 'Trecho salvo.');
                fecharGaveta(); detalhe = null; carregar().then(function () { if (selVideo) carregarDetalhe(selVideo); });
              }).catch(function (e) {
                b.disabled = false;
                if (e.status === 409 && e.dados && e.dados.confirmar) {
                  return confirmar(e.dados.confirmar + ' Continuar?', 'Refazer').then(function (sim) { if (sim) return enviar(true); });
                }
                msg.textContent = e.message;
              });
            }
            enviar(false);
          };
          var vr = box.querySelector('#v-resto');
          if (vr) {
            var ra = box.querySelector('#resto-ate');
            mascaraTC(ra, rotuloResto);
            ra.addEventListener('blur', rotuloResto);
            function rotuloResto() {
              var a = lerTC(ra.value);
              vr.textContent = '⟳ Puxar de ' + tc(capturado(v)) + (a != null ? ' até ' + tc(a) + ' (' + duracao(Math.max(0, a - capturado(v))) + ')' : ' até o fim');
            }
            rotuloResto();
            box.querySelectorAll('[data-mais]').forEach(function (b) {
              b.onclick = function () { var n = Number(b.dataset.mais); ra.value = n ? tc(capturado(v) + n) : ''; rotuloResto(); };
            });
            vr.onclick = function () {
              var txt = ra.value.trim(), a = txt ? lerTC(txt) : null;
              if (txt && a == null) { $('msg-resto').textContent = 'Tempo inválido. Use HH:MM:SS.'; return; }
              if (a != null && a - capturado(v) < 120) { $('msg-resto').textContent = 'O "até" precisa vir pelo menos 2 min depois de ' + tc(capturado(v)) + '.'; return; }
              puxarResto(v, vr, $('msg-resto'), a);
            };
          }
          var vt = box.querySelector('#v-tentar');
          if (vt) vt.onclick = function () { tentar('videos', v.id, vt).then(fecharGaveta); };
          box.querySelector('#v-arquivar').onclick = function () { concluirVideo(v); };
          ligarRefazer(box, v);
          box.querySelector('#v-excluir').onclick = function () {
            confirmar('Excluir este vídeo, a transcrição e todos os cortes dele? Os arquivos já baixados no PC ficam lá.').then(function (sim) {
              if (!sim) return;
              api('/videos/' + v.id, { metodo: 'DELETE' }).then(function () {
                aviso('Vídeo excluído.'); fecharGaveta(); selVideo = null; detalhe = null; desenharLinha(); carregar();
              }).catch(function (e) { aviso(e.message, true); });
            });
          };
          if (depois) depois(box);
        });
    });
  }

  function abrirCorte(id, doQuadro) {
    var c0 = estado.cortes.find(function (c) { return c.id === id; });
    var vid = c0 ? c0.video_id : selVideo;
    var pronto = (selVideo === vid && detalhe) ? Promise.resolve() : selecionar(vid);
    pronto.then(function () {
      var c = detalhe && detalhe.cortes.find(function (x) { return x.id === id; });
      if (c) formCorte(c);
    });
  }

  // 27/11: pico de reação dentro do corte (medido no áudio e no chat pelo PC)
  function textoSinal(js) {
    var x; try { x = typeof js === 'string' ? JSON.parse(js) : js; } catch (e) { x = null; }
    if (!x) return '';
    var p = [];
    if (x.volume_db != null && x.volume_db >= 3) p.push('🔊 volume +' + Math.round(x.volume_db) + ' dB');
    if (x.chat_x != null && x.chat_x >= 1.5) p.push('💬 chat ' + String(Math.round(x.chat_x * 10) / 10).replace('.', ',') + 'x');
    return p.length ? p.join(' · ') + ' <small style="color:var(--suave)">aos ' + tc(x.s) + '</small>' : '';
  }
  function ajusteFala(c) {
    var x; try { x = c.fala_ajuste ? JSON.parse(c.fala_ajuste) : null; } catch (e) { x = null; }
    if (!x || x.ini == null) return null;
    var p = [];
    if (x.ini_antes - x.ini > 0) p.push('começa ' + (x.ini_antes - x.ini) + ' s antes');
    if (x.fim - x.fim_antes > 0) p.push('termina ' + (x.fim - x.fim_antes) + ' s depois');
    if (!p.length) return null;
    return { texto: 'Colado na frase: ' + p.join(' e ') + ' do que a IA marcou', voltar: c.inicio_s === x.ini && c.fim_s === x.fim, x: x };
  }

  function ajustes(campo, livre, passo) {
    if (!livre) return '';
    passo = passo || 5;
    return '<span class="ajustes">' + [-passo, passo].map(function (d) {
      return '<button type="button" class="mini" data-campo="' + campo + '" data-ajuste="' + d + '">' + (d > 0 ? '+' : '−') + Math.abs(d) + ' s</button>';
    }).join('') + '</span>';
  }

  // Corte aprovado sem baixar (15/11): tudo o que o dono precisa para baixar por fora,
  // cada item com o próprio botão de copiar. O site abre em outra aba.
  function blocoFora(c, v) {
    function linha(rot, val, mono) {
      return '<div class="fora-item"><span>' + rot + '</span><code' + (mono ? '' : ' class="txt"') + '>' + esc(val) + '</code><button type="button" class="mini" data-copia="' + esc(val) + '">Copiar</button></div>';
    }
    var textos = c.titulo + '\n\n' + descricaoPronta(c.descricao, c.tags || []) + ((c.tags || []).length ? '\n\nTAGS: ' + tagsStudio(c.tags) : '');
    return '<div class="caixa-fora"><b>BAIXAR FORA DO CORTEX</b>' +
      linha('Início', tc(c.inicio_s), true) + linha('Fim', tc(c.fim_s), true) +
      linha('Duração', duracao(c.fim_s - c.inicio_s), true) +
      (c.gancho_inicio_s != null ? linha('Gancho', tc(c.gancho_inicio_s - c.inicio_s) + ' → ' + tc(c.gancho_fim_s - c.inicio_s), true) : '') +
      linha('Vídeo', v.url, false) +
      '<div class="fora-acoes"><a class="btn btn-cor" href="https://kick-video.download" target="_blank" rel="noopener">Abrir kick-video.download ↗</a>' +
      '<button type="button" class="btn btn-fino" data-copia="' + esc(textos) + '">Copiar título, descrição e tags</button></div>' +
      // 18/11: a ficha .txt (título, gancho, tempos...) vai para a pasta dos cortes no PC, mesmo sem baixar o vídeo
      '<div class="fora-ficha"><span>📄 ' + esc(textoFicha(c)) + '</span>' +
      '<button type="button" class="mini" id="c-ficha">' + (c.arquivo_local ? 'Gravar de novo' : 'Gravar ficha no PC') + '</button></div></div>';
  }
  function textoFicha(c) {
    var q = estado.cortes.find(function (x) { return x.id === c.id; }) || {};
    if (q.tarefa_estado === 'pendente' || q.tarefa_estado === 'pega') return 'Ficha .txt na fila do PC…';
    if (c.arquivo_local) return 'Ficha no PC: ' + c.arquivo_local;
    if (q.tarefa_estado === 'falhou') return 'A ficha falhou no PC: ' + (c.erro || 'veja o cartão');
    return 'Ficha .txt ainda não gravada no PC.';
  }

  // ---------- legenda do curto: revisar e corrigir antes de baixar (19/11) ----------
  // As palavras vêm com o tempo de cada uma. Aqui elas aparecem em FRASES; trocar o texto de uma
  // frase mantém o tempo dela (o novo texto é repartido no mesmo intervalo).
  function frasesDe(palavras) {
    var out = [], atual = [];
    palavras.forEach(function (w) {
      var ant = atual[atual.length - 1], tam = atual.reduce(function (n, x) { return n + x.p.length + 1; }, 0) + w.p.length;
      if (atual.length && (atual.length >= 8 || tam > 42 || w.i - ant.f > 0.8 || /[.!?…]$/.test(ant.p))) { out.push(atual); atual = []; }
      atual.push(w);
    });
    if (atual.length) out.push(atual);
    return out;
  }
  function textoDe(g) { return g.map(function (w) { return w.p; }).join(' '); }
  function seg(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function editorLegenda(el, c) {
    var frases = null, sujo = false, vivo = true, extra = null;
    function carregarLeg() {
      if (!el.isConnected) return;
      api('/cortes/' + c.id + '/legenda').then(function (j) {
        frases = j.palavras && j.palavras.length ? frasesDe(j.palavras) : null; sujo = false;
        desenhar(j);
        if (j.tarefa && el.isConnected) setTimeout(carregarLeg, 6000);   // o PC está transcrevendo: confere de novo
      }).catch(function (e) { el.innerHTML = '<p class="leg-msg erro">' + esc(e.message) + '</p>'; });
    }
    function desenhar(j) {
      var pedir = '<button type="button" class="mini" id="leg-pedir">📝 Transcrever para revisar</button>';
      if (j.tarefa) {
        el.innerHTML = '<p class="leg-msg">⏳ ' + (j.tarefa.estado === 'pega' ? 'O PC está transcrevendo o áudio deste trecho…' :
          (estado.pc.online ? 'Na fila do PC: começa em instantes.' : 'Na fila: começa quando o PC ligar.')) + '</p>';
        return;
      }
      if (!frases) {
        el.innerHTML = (j.erro ? '<p class="leg-msg erro">A transcrição falhou: ' + esc(j.erro) + '</p>' : '') +
          '<p class="leg-msg">Leia e corrija a legenda <b>antes de aprovar</b>: o PC busca só o áudio deste trecho e o texto aparece aqui em ~1 min. ' +
          'Sem isso, o PC transcreve sozinho na hora de baixar.</p><div class="leg-acoes">' + pedir + '</div>';
        el.querySelector('#leg-pedir').onclick = pedirLeg;
        return;
      }
      el.innerHTML = '<p class="leg-msg">' + (j.editada ? '✓ Corrigida por você' : 'Texto do Whisper') + ' · corrija nomes e gírias; o tempo de cada frase continua o mesmo. No vídeo sai em MAIÚSCULAS.</p>' +
        '<div class="leg-lista">' + frases.map(function (g, k) {
          // 19/11: buraco de 3,5 s ou mais sem texto (o Whisper pulou ou não há fala): dá para escrever ali
          var ant = k ? frases[k - 1][frases[k - 1].length - 1].f : 0, buraco = g[0].i - ant >= 3.5 ? '<label class="leg-linha leg-buraco"><span class="leg-tc">' + seg(ant) + '</span>' +
            '<input data-buraco="' + k + '" placeholder="⚠ ' + Math.round(g[0].i - ant) + ' s sem legenda: escreva o que é falado aqui (ou deixe vazio)" maxlength="200"></label>' : '';
          return buraco + '<label class="leg-linha"><span class="leg-tc">' + seg(g[0].i) + '</span><input data-k="' + k + '" value="' + esc(textoDe(g)) + '" maxlength="200">' +
            '<button type="button" class="leg-apaga" data-apaga="' + k + '" title="Apagar esta frase (não foi dita)" aria-label="Apagar esta frase">✕</button></label>';
        }).join('') + (function () {
          // buraco no FIM do corte (depois da última frase)
          var ult = frases[frases.length - 1], fimU = ult[ult.length - 1].f, durC = c.fim_s - c.inicio_s;
          return durC - fimU >= 3.5 ? '<label class="leg-linha leg-buraco"><span class="leg-tc">' + seg(fimU) + '</span><input data-buraco="' + frases.length + '" placeholder="⚠ ' +
            Math.round(durC - fimU) + ' s sem legenda no fim: escreva o que é falado aqui (ou deixe vazio)" maxlength="200"></label>' : '';
        })() + '</div>' +
        '<p class="leg-msg erro" id="leg-erro" hidden></p>' +
        '<div class="leg-acoes"><button type="button" class="mini sim" id="leg-salvar" disabled>Salvar legenda</button>' +
        '<button type="button" class="mini" id="leg-refazer">Transcrever de novo</button></div>';
      el.querySelectorAll('.leg-lista input').forEach(function (i) { i.oninput = function () { sujo = true; el.querySelector('#leg-salvar').disabled = false; }; });
      // 20/11: ✕ apaga a frase inventada com um toque (vazia = sai da legenda ao salvar)
      el.querySelectorAll('[data-apaga]').forEach(function (b) {
        b.onclick = function (ev) {
          ev.preventDefault();
          var inp = el.querySelector('input[data-k="' + b.dataset.apaga + '"]');
          inp.value = ''; inp.placeholder = '(apagada - some ao salvar)'; sujo = true; el.querySelector('#leg-salvar').disabled = false;
        };
      });
      el.querySelector('#leg-salvar').onclick = function () { salvar(); };
      el.querySelector('#leg-refazer').onclick = function () {
        confirmar('Transcrever de novo? ' + (j.editada || sujo ? 'As suas correções nesta legenda se perdem.' : 'O texto atual é trocado pelo novo.'), 'Transcrever', !!(j.editada || sujo)).then(function (sim) { if (sim) pedirLeg(); });
      };
    }
    function pedirLeg() {
      api('/cortes/' + c.id + '/legenda', { metodo: 'POST' }).then(function () { carregarLeg(); })
        .catch(function (e) { aviso(e.message, true); });
    }
    // Junta o que está nos campos: frase igual mantém as palavras (e o tempo de cada uma); frase
    // mudada reparte o intervalo dela entre as palavras novas, pelo tamanho de cada uma.
    function juntar() {
      var out = [];
      el.querySelectorAll('.leg-lista input').forEach(function (inp) {
        var txt = inp.value.replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
        if (inp.dataset.buraco !== undefined) {
          // texto escrito num buraco: ocupa o espaço entre a frase anterior e a próxima
          var kb = Number(inp.dataset.buraco), a0 = kb ? frases[kb - 1][frases[kb - 1].length - 1].f + 0.15 : 0,
            b0 = kb < frases.length ? frases[kb][0].i - 0.15 : (c.fim_s - c.inicio_s) - 0.3;
          if (txt) repartir(txt, a0, b0, out);
          return;
        }
        var g = frases[Number(inp.dataset.k)];
        if (txt === textoDe(g)) { out.push.apply(out, g); return; }
        if (!txt) return;
        repartir(txt, g[0].i, g[g.length - 1].f, out);
      });
      return out;
    }
    function repartir(txt, ini, fim, out) {
      var ps = txt.split(' '), total = ps.reduce(function (n, x) { return n + x.length + 1; }, 0), t = ini;
      ps.forEach(function (p) { var d = (fim - ini) * (p.length + 1) / total; out.push({ p: p.slice(0, 40), i: +t.toFixed(2), f: +(t + d).toFixed(2) }); t += d; });
    }
    function salvar() {
      var b = el.querySelector('#leg-salvar'), er = el.querySelector('#leg-erro'), palavras = juntar();
      if (!palavras.length) { er.hidden = false; er.textContent = 'A legenda ficou vazia. Para tirar a legenda, escolha o layout "Nenhum".'; return Promise.resolve(false); }
      b.disabled = true; er.hidden = true;
      return api('/cortes/' + c.id + '/legenda', { metodo: 'PUT', corpo: { palavras: palavras } }).then(function () {
        aviso('Legenda salva.'); carregarLeg(); return true;
      }).catch(function (e) { b.disabled = false; er.hidden = false; er.textContent = e.message; return false; });
    }
    carregarLeg();
    return { salvarSePreciso: function () { return sujo && frases ? salvar() : Promise.resolve(true); } };
  }

  // ---------- pronto para colar (19/11): o mesmo que a ficha .txt do PC monta ----------
  function hashtagsDe(tags) {
    var vistas = {};
    return (tags || []).map(function (t) { return '#' + String(t).replace(/^#/, '').replace(/[^\p{L}\p{N}_]+/gu, ''); })
      .filter(function (h) { var k = h.toLowerCase(); if (h.length < 2 || vistas[k]) return false; vistas[k] = 1; return true; });
  }
  // descrição sem a linha de hashtags do fim + uma linha só de hashtags (as da descrição mandam), sem repetir, poucas
  function descricaoPronta(desc, tags) {
    var linhas = String(desc || '').replace(/\r/g, '').split('\n'), daDesc = [];
    while (linhas.length && (!linhas[linhas.length - 1].trim() || /^(#[\p{L}\p{N}_]+[\s,]*)+$/u.test(linhas[linhas.length - 1].trim()))) {
      var l = linhas.pop().trim(); if (l) daDesc = l.split(/[\s,]+/).filter(Boolean).concat(daDesc);
    }
    var vistas = {}, hs = [];
    // 21/11 (padrão editorial): poucas hashtags. As da descrição mandam (até 5); só sem nenhuma lá
    // é que entram 4 tiradas das tags.
    (daDesc.length ? daDesc : hashtagsDe(tags)).forEach(function (h) { var k = h.toLowerCase(); if (h.length > 1 && !vistas[k] && hs.length < (daDesc.length ? 5 : 4)) { vistas[k] = 1; hs.push(h); } });
    var corpo = linhas.join('\n').trim();
    return (corpo + (hs.length ? (corpo ? '\n\n' : '') + hs.join(' ') : '')).trim();
  }
  // campo Tags do YouTube Studio: vírgulas, até 500 caracteres (tag com espaço conta +2)
  function tagsStudio(tags) {
    var out = [], n = 0;
    (tags || []).some(function (t) { var c = t.length + (/\s/.test(t) ? 2 : 0) + (out.length ? 1 : 0); if (n + c > 500) return true; out.push(t); n += c; return false; });
    return out.join(', ');
  }
  // 10/12: hashtags limpas como no servidor (minúsculas, sem acento/espaço, sem genéricas, até 5)
  function limparHs(txt) {
    var vazias = { viral: 1, fyp: 1, foryou: 1, foryoupage: 1, fy: 1, gaming: 1, trending: 1, shorts: 1, short: 1, youtube: 1 }, out = [];
    String(txt || '').split(/[\s,]+/).forEach(function (h) {
      var k = h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (k.length > 1 && !vazias[k] && out.indexOf('#' + k) < 0 && out.length < 5) out.push('#' + k);
    });
    return out;
  }
  function listaTags(txt) { return String(txt || '').split(',').map(function (t) { return t.replace(/^#/, '').trim(); }).filter(Boolean); }

  // ---------- quem fala (10/12): vozes separadas pelo áudio do curto ----------
  function lerFalantes(c) { try { var f = JSON.parse(c.falantes || 'null'); return f && Array.isArray(f.vozes) ? f : null; } catch (e) { return null; } }
  function blocoQuemFala(c) {
    var f = lerFalantes(c), triagem = c.estado === 'triagem';
    if (!f) {
      return '<div class="quem"><b class="pub-tit">QUEM FALA</b><p class="leg-msg">' +
        (c.falantes_em ? 'Não deu para separar as vozes deste corte.' : c.falantes === '{}' ? 'Na fila: o PC manda o áudio e o Gemini separa as vozes.' : 'Ainda não separado. O PC separa as vozes dos curtos novos depois do roteiro (agente 3.7.0).') + '</p>' +
        (triagem && c.falantes !== '{}' ? '<button type="button" class="mini" id="qf-separar">🎙 Separar as vozes</button>' : '') + '</div>';
    }
    var nomeDe = {}; f.vozes.forEach(function (v) { nomeDe[v.id] = v.id === 'jogo' ? 'Jogo/NPC' : v.nome || 'Voz ' + v.id.replace(/^v/, ''); });
    var temVoz = !!(c.voz_chave || c.tem_voz);
    return '<div class="quem"><b class="pub-tit">QUEM FALA <small>separado pelo áudio · corrija se errar e refaça os textos</small></b>' +
      '<div class="qf-vozes">' + f.vozes.filter(function (v) { return v.id !== 'jogo'; }).map(function (v) {
        return '<div class="qf-voz"><label class="qf-cr" title="Esta é a voz do criador"><input type="radio" name="qf-criador" value="' + esc(v.id) + '"' + (v.criador ? ' checked' : '') + '> criador</label>' +
          '<input class="qf-nome" data-voz="' + esc(v.id) + '" maxlength="40" value="' + esc(v.nome || '') + '" placeholder="Voz ' + esc(v.id.replace(/^v/, '')) + ' (sem nome = &quot;o amigo&quot;)">' +
          (v.como || v.certeza ? '<small>' + esc(v.como || '') + (v.certeza === 'media' ? ' · certeza média' : '') + '</small>' : '') +
          (!v.criador && ELENCO.length ? '<div class="qf-rostos" aria-label="Quem é esta voz?">' + ELENCO.map(function (p) {
            return '<button type="button" class="el-pessoa' + (v.nome === p.nome ? ' on' : '') + '" data-qf-pessoa="' + esc(v.id) + '" data-nome="' + esc(p.nome) + '" title="' + esc(p.nome) + '">' + rosto(p) + '<span>' + esc(p.nome) + '</span></button>';
          }).join('') + '</div>' : '') +
          (temVoz ? '<div class="qf-voz-acoes"><button type="button" class="mini" data-qf-ouvir="' + esc(v.id) + '">▶ Ouvir</button>' +
            (v.criador ? '' : '<button type="button" class="mini" data-qf-amostra="' + esc(v.id) + '" title="Guarda uns segundos desta voz na ficha do criador: a IA passa a reconhecer a voz nos próximos curtos">🎤 Guardar voz</button>') + '</div>' : '') + '</div>';
      }).join('') + '</div>' +
      (temVoz ? '' : '<p class="leg-msg">Para ouvir cada voz e guardar a amostra, use "Separar de novo" (o áudio dos curtos separados antes de 11/12 não ficou guardado).</p>') +
      '<details class="qf-linhas"><summary>Ver as falas marcadas (' + (f.linhas || []).length + ')</summary>' +
        (f.linhas || []).map(function (l) { return '<p><span>' + tc(l.s) + '</span> <b>' + esc(nomeDe[l.voz] || 'Outra pessoa') + ':</b> ' + esc(l.t) + '</p>'; }).join('') + '</details>' +
      '<div class="fora-acoes"><button type="button" class="mini" id="qf-salvar">Salvar nomes e refazer textos</button>' +
      (triagem ? '<button type="button" class="mini" id="qf-separar">🎙 Separar de novo</button>' : '') + '</div></div>';
  }

  // ---------- textos de publicação no padrão do canal (19/11) ----------
  function lerLista(x) { if (Array.isArray(x)) return x; try { var a = JSON.parse(x || 'null'); return Array.isArray(a) ? a : null; } catch (e) { return null; } }
  function blocoTextosIA(c) {
    var ts = lerLista(c.titulos) || [];
    return (ts.length ? '<div class="tit-opcoes"><span class="tit-rot">Opções da IA (toque para usar)</span>' +
        ts.map(function (t, k) { return '<button type="button" class="tit-op' + (t === c.titulo ? ' on' : '') + '" data-tit="' + k + '">' + (k + 1) + '. ' + esc(t) + ' <small class="tit-n">' + t.length + '</small></button>'; }).join('') +
        (c.titulo_porque ? '<p class="tit-porque"><b>Melhor:</b> ' + esc(c.titulo_porque) + '</p>' : '') + '</div>' : '') +
      (c.duvida ? '<p class="tit-duvida">⚠ A IA ficou com dúvida: ' + esc(c.duvida) + ' Escreva no "Contexto da live" (gaveta do vídeo) e refaça os textos.</p>' : '') +
      (c.thumb ? '<div class="tit-thumb"><b>THUMBNAIL</b>' + esc(c.thumb) + '</div>' : '') +
      '<div class="tit-acoes"><button type="button" class="mini" id="c-textos">✨ Refazer textos com a IA</button>' +
      '<small>Título (3 opções), descrição, tags e thumbnail no padrão do canal. Só grava ao apertar Salvar.</small></div>';
  }

  // Formulário de corte: novo (c = null) ou existente.
  // 12/12: quem aparece no Short (hashtags do título e créditos no rodapé do vídeo)
  function dicaTela(p) {
    var l = lerLista(p) || [];
    return 'Fica fixo no topo do vídeo, numa faixa vermelha (vazio = sem faixa). ' +
      (l.length ? 'Créditos no rodapé e hashtags do título: <b>' + l.map(esc).join(', ') + '</b> (+ o criador da live e quem o "Quem fala" reconheceu; só quem tem o Link live (ou o canal) na ficha de Criadores ganha crédito).'
        : 'Créditos no rodapé: o criador da live e quem o "Quem fala" reconheceu (precisa do Link live na ficha de Criadores).');
  }
  function formCorte(c) {
    var v = detalhe.video, novo = !c;
    c = c || { tipo: 'curto', inicio_s: '', fim_s: '', titulo: '', descricao: '', tags: [], gancho: '', estado: 'triagem', origem: 'manual' };
    // Tempo muda na triagem e no 'Baixar de novo' (edição): o PC baixa com o tempo novo.
    var tempoLivre = ['triagem', 'descartado', 'edicao'].indexOf(c.estado) >= 0;
    var fora = !novo && c.baixar_fora && c.estado === 'edicao';
    var nomes = { triagem: 'Triagem', download: 'Na fila do PC', edicao: fora ? 'Aprovado: baixar fora do Cortex' : 'Pronto para o Movavi', publicado: 'Publicado', descartado: 'Descartado' };
    var acoesEstado = '';
    if (!novo) {
      if (c.estado === 'triagem') acoesEstado = '<button class="btn btn-ok" type="button" data-ir="download">✓ Aprovar e baixar</button>' +
        (c.tipo === 'longo' ? '<button class="btn" type="button" data-ir="edicao">↗ Aprovar sem baixar</button>' : '') +
        '<button class="btn btn-fino" type="button" data-ir="descartado">Descartar</button>';
      else if (fora) acoesEstado = '<button class="btn btn-ok" type="button" data-ir="publicado">✓ Marcar publicado</button><button class="btn btn-fino" type="button" data-ir="download">Baixar pelo PC</button><button class="btn btn-fino" type="button" data-ir="triagem">Voltar para a triagem</button>';
      else if (c.estado === 'descartado') acoesEstado = '<button class="btn" type="button" data-ir="triagem">Voltar para a triagem</button>';
      else if (c.estado === 'download') acoesEstado = '<button class="btn btn-fino" type="button" data-ir="triagem">Cancelar download</button>';
      else if (c.estado === 'edicao') acoesEstado = '<button class="btn btn-ok" type="button" data-ir="publicado">✓ Marcar publicado</button><button class="btn btn-fino" type="button" data-ir="download">Baixar de novo</button>';
      else if (c.estado === 'publicado') acoesEstado = '<button class="btn btn-fino" type="button" data-ir="edicao">Voltar para a edição</button>';
    }
    var ia = novo ? '' : caixaIA(c);
    abrirGaveta(novo ? 'Marcar corte' : c.titulo,
      (novo ? '<p style="margin:0;color:var(--suave);font-size:.84rem">Em <b style="color:var(--texto)">' + esc(v.titulo || v.url) + '</b>. Só é criado ao apertar Salvar.</p>'
            : '<dl class="info"><dt>Estado</dt><dd>' + nomes[c.estado] + '</dd><dt>Origem</dt><dd>' + (c.origem === 'ia' ? 'Sugerido pela IA' : 'Marcado à mão') + '</dd>' +
              (c.arquivo_local ? '<dt>No PC</dt><dd style="font-family:var(--mono);font-size:.78rem">' + esc(c.arquivo_local) + '</dd>' : '') +
              (c.qualidade ? '<dt>Qualidade</dt><dd style="font-family:var(--mono);font-size:.78rem">' + esc(c.qualidade) + '</dd>' : '') +
              // 13/12: quando o PC terminou o último download (mostra que o "Baixar de novo" rodou)
              (c.baixado_em ? '<dt>Baixado</dt><dd>' + esc(quandoTxt(c.baixado_em)) + '</dd>' : '') +
              (c.erro ? '<dt>Falha</dt><dd style="color:var(--perigo)">' + esc(c.erro) + '</dd>' : '') +
              // 27/11: reação medida pelo PC (volume/chat) e o ajuste para não cortar no meio da frase
              (textoSinal(c.sinal) ? '<dt>Reação</dt><dd>' + textoSinal(c.sinal) + '</dd>' : '') +
              (ajusteFala(c) ? '<dt>Fala</dt><dd>' + ajusteFala(c).texto + (ajusteFala(c).voltar && tempoLivre ? ' <button type="button" class="mini" id="c-voltar-ia">Voltar ao tempo da IA</button>' : '') + '</dd>' : '') + '</dl>') +
      ia + (fora ? blocoFora(c, v) : '') + (novo ? '' : blocoYT(c)) +
      (acoesEstado ? '<div class="acoes">' + acoesEstado + '</div>' : '') +
      '<form class="bloco" id="f-corte" novalidate>' +
      '<div class="campo"><span>Tipo</span><div class="escolha" id="esc-tipo"><button type="button" data-v="curto">Curto · 45-90 s</button><button type="button" data-v="longo">Longo · 30-40 min</button></div></div>' +
      // 19/11: layout do vertical 9:16 (só curto). O PC gera o 1080x1920 pronto na pasta Shorts.
      '<div class="campo" id="campo-layout"><span>Vertical 9:16 (layout)</span>' + (novo ? '' : blocoCena(c)) + '<div class="linha-layout"><select name="layout">' +
        opcoesLayout(c.layout_id == null ? null : c.layout_id, 'Padrão do vídeo' + (v.layout_id ? ' (' + (nomeLayout(v.layout_id) || 'layout') + ')' : ' (nenhum)')) +
        '</select><button type="button" class="mini" id="c-layouts">Editar layouts</button></div>' +
        '<small class="dica-layout">' + (c.estado === 'edicao' && !fora ? 'Mudou o layout? Use <b>Baixar de novo</b> para gerar o vertical com ele.' : 'Com layout, o corte sai só na pasta Shorts: vertical pronto e legendado. Com "Nenhum", sai horizontal em Curtos, sem legenda.') + '</small></div>' +
      // 19/11: legenda do curto para revisar e corrigir antes de baixar (o Whisper erra nomes)
      (!novo && c.tipo === 'curto' && !fora && (c.estado === 'triagem' || c.estado === 'edicao') ? '<div class="campo" id="campo-legenda"><span>Legenda do vertical</span><div id="leg-corpo"><p class="leg-msg">Carregando…</p></div></div>' : '') +
      '<div class="dupla"><label class="campo"><span>Início</span><input class="tc-campo" name="inicio" inputmode="numeric" placeholder="00:00:00" value="' + (c.inicio_s === '' ? '' : tc(c.inicio_s)) + '"' + (tempoLivre ? '' : ' disabled') + '>' + ajustes('inicio', tempoLivre) + '</label>' +
      '<label class="campo"><span>Fim</span><input class="tc-campo" name="fim" inputmode="numeric" placeholder="00:00:00" value="' + (c.fim_s === '' ? '' : tc(c.fim_s)) + '"' + (tempoLivre ? '' : ' disabled') + '>' + ajustes('fim', tempoLivre) + '</label></div>' +
      (c.estado === 'edicao' ? '<p style="margin:-.2rem 0 0;font-size:.78rem;color:var(--suave)">' + (fora ? 'Sem arquivo no PC: ajuste o tempo e aperte <b>Salvar</b>.' : 'Mudou o tempo? Use <b>Baixar de novo</b>: o PC baixa com o tempo novo.') + '</p>' : '') +
      '<p style="margin:-.2rem 0 0;font:.74rem var(--mono);color:var(--suave)" id="dur-corte"></p>' +
      '<label class="campo"><span>Título</span><input name="titulo" maxlength="150" value="' + esc(c.titulo) + '" placeholder="Título de alto clique"><small class="tit-cont" id="tit-cont"></small></label>' +
      // 19/11: padrão do canal - 3 opções de título da IA, o porquê, thumbnail e "Refazer textos"
      (novo ? '' : '<div id="textos-ia">' + blocoTextosIA(c) + '</div>') +
      (novo || c.tipo !== 'curto' ? '' : '<div id="quem-fala">' + blocoQuemFala(c) + '</div>') +
      '<label class="campo"><span>Gancho (primeiros segundos)</span><input name="gancho" maxlength="300" value="' + esc(c.gancho || '') + '" placeholder="A frase que segura quem está rolando o feed"></label>' +
      // 15/11: onde o gancho é dito (tempo do vídeo original); abaixo, o tempo dentro do arquivo do corte.
      '<div class="dupla"><label class="campo"><span>Gancho começa</span><input class="tc-campo" name="g_inicio" inputmode="numeric" placeholder="00:00:00" value="' + (c.gancho_inicio_s == null ? '' : tc(c.gancho_inicio_s)) + '">' + ajustes('g_inicio', true, 1) + '</label>' +
      '<label class="campo"><span>Gancho termina</span><input class="tc-campo" name="g_fim" inputmode="numeric" placeholder="00:00:00" value="' + (c.gancho_fim_s == null ? '' : tc(c.gancho_fim_s)) + '">' + ajustes('g_fim', true, 1) + '</label></div>' +
      '<p class="dica-gancho" id="dica-gancho"></p>' +
      // 11/12: conferência gancho x título do longo (a IA lê a fala inteira com os picos medidos)
      (novo || c.tipo !== 'longo' ? '' : '<div class="campo alinhar" id="campo-alinhar"><span>Gancho x título</span><div id="al-corpo">' +
        '<p class="al-dica">O gancho deve ser o momento mais épico do longo (confirmado pelos picos de volume e chat) e o título deve prometer esse momento. A IA confere e diz onde começa a história do título.</p>' +
        '<button type="button" class="mini" id="c-alinhar">✨ Conferir gancho e título com a IA</button></div></div>') +
      // 04/12: abertura automática do longo (gancho + cartão), gravada pelo PC no download
      '<div class="campo abertura" id="campo-abertura"' + (c.tipo === 'longo' ? '' : ' hidden') + '><span>Abertura automática (longo)</span>' +
        '<label class="ab-liga"><input type="checkbox" name="abertura"' + (c.abertura === 0 ? '' : ' checked') + '> O PC grava no começo: ~8 s do gancho (sem texto por cima) + cartão de 3 s com a logo e o título</label>' +
        '<label class="campo"><span>Linha de contexto do cartão</span><input name="abertura_contexto" data-mask="upper" maxlength="80" value="' + esc(c.abertura_contexto || '') + '" placeholder="' + esc(((v.canal || '') + '').toUpperCase() || 'EX.: NOME DO CRIADOR · GTA 6 · DIA 2') + '"></label>' +
        '<canvas class="ab-previa" id="ab-previa" width="480" height="270" title="Prévia do cartão"></canvas>' +
        '<small class="dica-layout">Sem tempo de gancho, o PC usa o pico mais forte do corte. A logo do cartão é a da tela ▲ YouTube (não a dos Shorts). Vale para o próximo download (ou "Baixar de novo").</small></div>' +
      // 04/12: assinatura do canal nos primeiros 2,5 s do Short (a mesma coluna "abertura" do longo)
      // 12/12: frase do momento fixa por cima do vídeo + créditos de quem aparece (Short)
      '<div class="campo abertura" id="campo-tela"' + (c.tipo === 'longo' ? ' hidden' : '') + '><span>Texto na tela (Short)</span>' +
        '<input name="texto_tela" data-mask="upper" maxlength="48" value="' + esc(c.texto_tela || '') + '" placeholder="EX.: ENCONTROU UM R34 FAKE">' +
        '<small class="dica-layout" id="tela-dica">' + dicaTela(c.presentes) + '</small></div>' +
      '<div class="campo abertura" id="campo-assinatura"' + (c.tipo === 'longo' ? ' hidden' : '') + '><span>Assinatura do canal (Short)</span>' +
        '<label class="ab-liga"><input type="checkbox" name="assinatura"' + (c.abertura === 0 ? '' : ' checked') + '> Logo da abertura + o texto na tela por cima dos primeiros 2,5 s (se estiver ligada em ▲ YouTube). Vale para o próximo download (ou "Baixar de novo").</label></div>' +
      '<label class="campo"><span>Descrição</span><textarea name="descricao" maxlength="5000">' + esc(c.descricao || '') + '</textarea></label>' +
      // 10/12: hashtags em campo próprio (linha única pronta para colar) e tags de busca com contador
      '<label class="campo"><span>Hashtags <small>a IA sugere 3 a 5; você pode pôr até 15. Vão na descrição do YouTube</small></span><input name="hashtags" value="' + esc(lerLista(c.hashtags) ? lerLista(c.hashtags).join(' ') : '') + '" placeholder="#nomedocriador #cortes #gtarp" autocapitalize="off"></label>' +
      '<label class="campo"><span>Tags de busca (separadas por vírgula)</span><input name="tags" value="' + esc((c.tags || []).join(', ')) + '" placeholder="nome do criador, cortes do criador, gta rp"><small class="tit-cont" id="tags-cont"></small></label>' +
      // 19/11: pronto para colar no YouTube (o que está nos campos agora, mesmo antes de salvar)
      (novo ? '' : '<div class="pub"><b class="pub-tit">PARA PUBLICAR · COPIE E COLE</b>' +
        '<div class="pub-linha"><span>Título</span><button type="button" class="mini" data-pub="titulo">Copiar</button></div>' +
        '<div class="pub-linha"><span>Descrição <small>com as hashtags no fim</small></span><button type="button" class="mini" data-pub="descricao">Copiar</button></div>' +
        '<div class="pub-linha"><span>Hashtags <small>linha única</small></span><button type="button" class="mini" data-pub="hashtags">Copiar</button></div>' +
        '<div class="pub-linha"><span>Tags <small>campo "Tags" do YouTube Studio</small></span><button type="button" class="mini" data-pub="tags">Copiar</button></div></div>') +
      '<p class="msg-form" id="msg-corte"></p>' +
      '<div class="acoes"><button class="btn btn-cor" type="submit">Salvar</button><button class="btn btn-fino" type="button" id="c-cancelar">Cancelar</button>' +
      (novo ? '' : '<button class="btn btn-perigo" type="button" id="c-excluir" style="margin-left:auto">Excluir</button>') + '</div></form>',
      function (box) {
        var f = box.querySelector('#f-corte'), tipo = c.tipo;
        if (!novo) ligarBlocoYT(box, c);
        var bv = box.querySelector('#c-voltar-ia');
        if (bv) bv.onclick = function () {
          var x = ajusteFala(c).x;
          f.inicio.value = tc(x.ini_antes); f.fim.value = tc(x.fim_antes);
          f.inicio.dispatchEvent(new Event('input')); f.fim.dispatchEvent(new Event('input'));
          bv.disabled = true; bv.textContent = 'Tempo da IA nos campos: aperte Salvar';
        };
        box.querySelectorAll('[data-copia]').forEach(function (b) { b.onclick = function () { copiar(b, b.dataset.copia); }; });
        var bf = box.querySelector('#c-ficha');
        if (bf) bf.onclick = function () {
          bf.disabled = true;
          api('/cortes/' + c.id + '/ficha', { metodo: 'POST' }).then(function () {
            aviso(estado.pc.online ? 'O PC já vai gravar a ficha na pasta dos cortes.' : 'Na fila: quando o PC ligar, ele grava a ficha.');
            bf.textContent = 'Na fila do PC'; carregar();
          }).catch(function (e) { bf.disabled = false; aviso(e.message, true); });
        };
        function camposAbertura() {
          return tipo === 'longo' ? { abertura: f.abertura.checked ? 1 : 0, abertura_contexto: f.abertura_contexto.value.trim() }
            : Object.assign({ abertura: f.assinatura.checked ? 1 : 0, texto_tela: f.texto_tela.value.trim() }, presentesNovos ? { presentes: presentesNovos } : {});
        }
        function marcarTipo() {
          box.querySelectorAll('#esc-tipo button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === tipo); });
          box.querySelector('#campo-layout').hidden = tipo !== 'curto';     // vertical só para curto
          box.querySelector('#campo-abertura').hidden = tipo !== 'longo';   // 04/12: abertura só no longo
          box.querySelector('#campo-assinatura').hidden = tipo === 'longo';  // e a assinatura só no Short
          box.querySelector('#campo-tela').hidden = tipo === 'longo';        // 12/12: texto na tela só no Short
          if (tipo === 'longo') previaAbertura();
        }
        // 04/12: prévia do cartão da abertura (fundo escuro no lugar do vídeo desfocado)
        var logoAb = null, logoAbPronta = false;
        function previaAbertura() {
          var cv = box.querySelector('#ab-previa'); if (!cv || box.querySelector('#campo-abertura').hidden) return;
          if (!logoAbPronta) {
            logoAbPronta = true;
            cfgYoutube().then(function (cfg) {
              if (!cfg.logo_abertura) return;
              var im = new Image(); im.onload = function () { logoAb = im; previaAbertura(); }; im.src = API + '/youtube/logo-abertura?v=' + encodeURIComponent(cfg.logo_abertura.em);
            }).catch(function () { /* prévia sem logo */ });
          }
          var g = cv.getContext('2d'), W = cv.width, H = cv.height;
          var gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2a2f3a'); gr.addColorStop(1, '#14161c');
          g.fillStyle = gr; g.fillRect(0, 0, W, H);
          if (logoAb) { var lh = H * 0.3, lw = lh * logoAb.naturalWidth / logoAb.naturalHeight; g.drawImage(logoAb, (W - lw) / 2, H * 0.13, lw, lh); }
          var tit = (f.titulo.value || 'TÍTULO DO CORTE').toLocaleUpperCase('pt-BR'), ctx = (f.abertura_contexto.value || f.abertura_contexto.placeholder || '').toLocaleUpperCase('pt-BR');
          g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
          g.font = '900 ' + Math.round(H * 0.082) + 'px "Arial Black", Arial, sans-serif';
          var linhas = [], atual = '';
          tit.split(/\s+/).forEach(function (p) { var t = atual ? atual + ' ' + p : p; if (g.measureText(t).width > W * 0.84 && atual) { linhas.push(atual); atual = p; } else atual = t; });
          if (atual) linhas.push(atual);
          var y0 = H * (logoAb ? 0.6 : 0.46) - (linhas.length - 1) * H * 0.05;
          linhas.forEach(function (l, k) { g.lineWidth = H * 0.012; g.strokeStyle = '#000'; g.strokeText(l, W / 2, y0 + k * H * 0.1); g.fillStyle = '#fff'; g.fillText(l, W / 2, y0 + k * H * 0.1); });
          if (ctx) { g.font = '700 ' + Math.round(H * 0.036) + 'px Arial, sans-serif'; g.fillStyle = '#ffd700'; g.fillText(ctx, W / 2, H * (logoAb ? 0.82 : 0.7)); }
        }
        ['titulo', 'abertura_contexto'].forEach(function (n) { f[n].addEventListener('input', previaAbertura); });
        previaAbertura();
        // 19/11: o editor abre com a FOTO deste corte por trás (ajusta o recorte na cena certa)
        box.querySelector('#c-layouts').onclick = function () {
          var ft = box.querySelector('#cena-foto'), lid = Number(f.layout.value) || (f.layout.value === '' ? v.layout_id : null) || null;
          var opc = ft && ft.naturalWidth ? { foto: ft.src, rotulo: 'foto do corte (' + tc(c.quadro_s) + ')' } : {};
          // 19/11: ao fechar o editor, a gaveta já mostra o layout salvo (com as medidas novas) e o corte
          // passa a usar ele - nada de trocar de layout e voltar para atualizar.
          opc.aoFechar = function (salvo) {
            var antes = f.layout.value;
            f.layout.innerHTML = opcoesLayout(null, 'Padrão do vídeo' + (v.layout_id ? ' (' + (nomeLayout(v.layout_id) || 'layout') + ')' : ' (nenhum)'));
            f.layout.value = salvo ? String(salvo) : antes;
            desenharCena(box, layoutDoSelect());
            if (!salvo || !box.isConnected) return;
            if (c.estado !== 'triagem' && c.estado !== 'edicao') return;
            api('/cortes/' + c.id, { metodo: 'PATCH', corpo: { layout_id: salvo } }).then(function () {
              c.layout_id = salvo; c.cena_auto = 0;
              var lc = box.querySelector('.cena-linha span'); if (lc) lc.innerHTML = lc.innerHTML.replace(' · layout escolhido pela cena', '');
              aviso('Este corte agora usa o layout "' + (nomeLayout(salvo) || 'salvo') + '"' + (c.estado === 'edicao' ? '. Use "Baixar de novo" para gerar o vertical com ele.' : '.'));
              carregar();
            }).catch(function (e) { aviso(e.message, true); });
          };
          CortexLayouts.abrir(lid, opc);
        };
        var leg = box.querySelector('#campo-legenda') ? editorLegenda(box.querySelector('#leg-corpo'), c) : null;
        // 19/11: textos da IA. `extrasIA` vai junto no Salvar/Aprovar quando o dono refez os textos.
        // 11/12: conferência gancho x título (longo): historiaS alimenta o aviso; extrasAl vai no Salvar
        var historiaS = c.historia_s == null ? null : Number(c.historia_s), extrasAl = null;
        var presentesNovos = null;   // 12/12: quem aparece, vindo do "Refazer textos" (vai no Salvar)
        var extrasIA = null, cTextos = { titulos: c.titulos, titulo_porque: c.titulo_porque, thumb: c.thumb, duvida: c.duvida, titulo: c.titulo };
        function ligarTextos() {
          var areaT = box.querySelector('#textos-ia'); if (!areaT) return;
          areaT.querySelectorAll('[data-tit]').forEach(function (b) {
            b.onclick = function () {
              f.titulo.value = (lerLista(cTextos.titulos) || [])[Number(b.dataset.tit)] || f.titulo.value;
              areaT.querySelectorAll('[data-tit]').forEach(function (x) { x.classList.toggle('on', x === b); });
            };
          });
          var bt = areaT.querySelector('#c-textos');
          bt.onclick = function () {
            bt.disabled = true; bt.textContent = '✨ A IA está escrevendo…';
            api('/cortes/' + c.id + '/textos', { metodo: 'POST' }).then(function (r) {
              extrasIA = { titulos: r.titulos || [], titulo_porque: r.titulo_porque, thumb: r.thumb, duvida: r.duvida, motivo: r.motivo };
              cTextos = Object.assign({}, extrasIA, { titulo: r.titulo });
              if (r.titulo) f.titulo.value = r.titulo;
              if (r.texto_tela && f.texto_tela) f.texto_tela.value = r.texto_tela;
              if (r.presentes) { presentesNovos = r.presentes; var td = box.querySelector('#tela-dica'); if (td) td.innerHTML = dicaTela(r.presentes); }
              if (r.descricao) f.descricao.value = r.descricao;
              if (r.tags && r.tags.length) f.tags.value = r.tags.join(', ');
              if (r.hashtags && r.hashtags.length) f.hashtags.value = r.hashtags.join(' ');
              contarTags();
              areaT.innerHTML = blocoTextosIA(cTextos); ligarTextos();
              aviso('Textos novos no formulário. Confira e aperte Salvar.');
            }).catch(function (e) { bt.disabled = false; bt.textContent = '✨ Refazer textos com a IA'; aviso(e.message, true); });
          };
        }
        ligarTextos();
        ligarAlinhar();
        function ligarAlinhar() {
          var area = box.querySelector('#al-corpo'); if (!area) return;
          var bt = area.querySelector('#c-alinhar');
          if (bt) bt.onclick = function () {
            bt.disabled = true; bt.textContent = '✨ A IA está lendo o longo inteiro…';
            api('/cortes/' + c.id + '/alinhar', { metodo: 'POST' }).then(function (r) { mostrarAlinhar(area, r); })
              .catch(function (e) { bt.disabled = false; bt.textContent = '✨ Conferir gancho e título com a IA'; aviso(e.message, true); });
          };
        }
        function mostrarAlinhar(area, r) {
          var a = lerTC(f.inicio.value); if (a == null) a = c.inicio_s;
          var rot = { bate: ['ok', '✓ O título atual promete o pico'], parcial: ['meio', '~ O título fala do assunto, mas não do pico'], nao_bate: ['ruim', '✗ O título promete outra coisa'] }[r.titulo_atual] || ['meio', '?'];
          var rel = function (x) { return duracao(Math.max(0, x - a)); };
          area.innerHTML =
            '<p class="al-rel ' + rot[0] + '"><b>' + rot[1] + '</b>' + (r.titulo_atual_porque ? ' · ' + esc(r.titulo_atual_porque) : '') + '</p>' +
            '<div class="al-linha"><b>Pico</b> ' + tc(r.gancho_inicio_s) + ' (aos ' + rel(r.gancho_inicio_s) + ' do longo): ' + esc(r.pico || '') +
              (r.gancho ? ' <i>"' + esc(r.gancho) + '"</i>' : '') + (r.pico_porque ? '<small>' + esc(r.pico_porque) + '</small>' : '') + '</div>' +
            '<div class="al-linha"><b>História do título</b> começa em ' + tc(r.historia_s) + ' (aos ' + rel(r.historia_s) + ' do longo)' +
              (r.historia_s - a > 60 ? (r.inicio_sugerido_s != null ? '<small>Passa de 1 min: começar 10 s antes dela deixa o longo com ' + duracao(r.fim_s - r.inicio_sugerido_s) + '.</small>'
                : '<small>⚠ Passa de 1 min, e começar nela deixaria o longo com menos de 20 min. Escolha um título sobre o que abre o vídeo, ou encurte à mão.</small>') : '<small>✓ Dentro do 1º minuto.</small>') + '</div>' +
            ((r.titulos || []).length ? '<div class="tit-opcoes"><span class="tit-rot">Títulos sobre o pico (toque para usar)</span>' +
              r.titulos.map(function (t, k) { return '<button type="button" class="tit-op" data-al-tit="' + k + '">' + (k + 1) + '. ' + esc(t) + ' <small class="tit-n">' + t.length + '</small></button>'; }).join('') +
              (r.titulo_porque ? '<p class="tit-porque"><b>Melhor:</b> ' + esc(r.titulo_porque) + '</p>' : '') + '</div>' : '') +
            '<div class="tit-acoes"><button type="button" class="mini" id="al-usar">Usar o pico como gancho' + (r.inicio_sugerido_s != null && r.historia_s - a > 60 ? ' e começar na história' : '') + '</button>' +
              '<button type="button" class="mini" id="c-alinhar">Conferir de novo</button>' +
              '<small>Só grava ao apertar Salvar' + (c.estado === 'edicao' ? ' (e "Baixar de novo" para o arquivo sair com isso)' : '') + '.</small></div>';
          area.querySelectorAll('[data-al-tit]').forEach(function (b) {
            b.onclick = function () {
              f.titulo.value = r.titulos[Number(b.dataset.alTit)]; contarTit();
              area.querySelectorAll('[data-al-tit]').forEach(function (x) { x.classList.toggle('on', x === b); });
              extrasAl = Object.assign(extrasAl || {}, { titulos: r.titulos, titulo_porque: r.titulo_porque, thumb: cTextos.thumb, duvida: cTextos.duvida });
            };
          });
          area.querySelector('#al-usar').onclick = function () {
            f.g_inicio.value = tc(r.gancho_inicio_s); f.g_fim.value = tc(r.gancho_fim_s);
            if (r.gancho) f.gancho.value = r.gancho;
            if (r.inicio_sugerido_s != null && r.historia_s - a > 60) f.inicio.value = tc(r.inicio_sugerido_s);
            historiaS = r.historia_s; extrasAl = Object.assign(extrasAl || {}, { historia_s: r.historia_s });
            mostrarDur(); aviso('Gancho' + (r.inicio_sugerido_s != null && r.historia_s - a > 60 ? ' e começo' : '') + ' no formulário. Escolha um título acima, se quiser, e aperte Salvar.');
          };
          // conferiu e o título já bate: a história conta mesmo sem "Usar"
          if (r.titulo_atual === 'bate' && r.gancho_inicio_s === lerTC(f.g_inicio.value)) { historiaS = r.historia_s; extrasAl = Object.assign(extrasAl || {}, { historia_s: r.historia_s }); mostrarDur(); }
          ligarAlinhar();
        }
        ligarCaixaIA(box, c);
        // 10/12: quem fala - salvar os nomes das vozes e refazer os textos com eles; separar de novo
        var qfS = box.querySelector('#qf-salvar');
        if (qfS) qfS.onclick = function () {
          var nomes = {}; box.querySelectorAll('.qf-nome').forEach(function (i) { nomes[i.dataset.voz] = i.value.trim(); });
          var cr = box.querySelector('input[name=qf-criador]:checked');
          qfS.disabled = true;
          api('/cortes/' + c.id, { metodo: 'PATCH', corpo: { falantes_nomes: nomes, falantes_criador: cr ? cr.value : undefined } }).then(function () {
            var f = lerFalantes(c); if (f) { f.vozes.forEach(function (v) { if (nomes[v.id] !== undefined) v.nome = nomes[v.id]; v.criador = cr ? v.id === cr.value : v.criador; }); c.falantes = JSON.stringify(f); }
            aviso('Nomes salvos. Refazendo os textos com quem disse o quê…');
            var bt = box.querySelector('#c-textos'); if (bt) bt.click();
          }).catch(function (e) { aviso(e.message, true); }).then(function () { qfS.disabled = false; });
        };
        // 11/12: tocar no rosto preenche o nome da voz (grava no "Salvar nomes")
        box.querySelectorAll('[data-qf-pessoa]').forEach(function (b) {
          b.onclick = function () {
            var inp = box.querySelector('.qf-nome[data-voz="' + b.dataset.qfPessoa + '"]'); if (!inp) return;
            inp.value = b.dataset.nome;
            b.parentNode.querySelectorAll('.el-pessoa').forEach(function (x) { x.classList.toggle('on', x === b); });
          };
        });
        // 11/12: ouvir cada voz e guardar a amostra no Elenco
        box.querySelectorAll('[data-qf-ouvir]').forEach(function (b) { b.onclick = function () { ouvirVoz(c, b.dataset.qfOuvir, b); }; });
        box.querySelectorAll('[data-qf-amostra]').forEach(function (b) {
          b.onclick = function () {
            var inp = box.querySelector('.qf-nome[data-voz="' + b.dataset.qfAmostra + '"]');
            amostraNoElenco(c, b.dataset.qfAmostra, inp ? inp.value.trim() : '', b);
          };
        });
        var qfN = box.querySelector('#qf-separar');
        if (qfN) qfN.onclick = function () {
          qfN.disabled = true;
          api('/cortes/' + c.id + '/vozes', { metodo: 'POST' }).then(function () {
            c.falantes = '{}'; c.falantes_em = null; box.querySelector('#quem-fala').innerHTML = blocoQuemFala(c);
            aviso(estado.pc.online ? 'O PC já vai mandar o áudio deste curto para separar as vozes.' : 'Na fila: quando o PC ligar, ele separa as vozes.');
          }).catch(function (e) { qfN.disabled = false; aviso(e.message, true); });
        };
        box.querySelectorAll('[data-pub]').forEach(function (b) {
          b.onclick = function () {
            var tg = listaTags(f.tags.value), q = b.dataset.pub;
            var hs = limparHs(f.hashtags.value);
            copiar(b, q === 'titulo' ? f.titulo.value.trim() : q === 'tags' ? tagsStudio(tg) : q === 'hashtags' ? hs.join(' ')
              : hs.length ? (f.descricao.value.trim() + '\n\n' + hs.join(' ')).trim() : descricaoPronta(f.descricao.value, tg));
          };
        });
        // 19/11: foto do corte com o recorte do layout escolhido por cima + prévia do vertical
        function layoutDoSelect() {
          var val = f.layout.value, id = val === '' ? v.layout_id : Number(val);
          return id ? estado.layouts.find(function (l) { return l.id === id; }) || null : null;
        }
        f.layout.addEventListener('change', function () { desenharCena(box, layoutDoSelect()); });
        // 29/11: troca de cena -> "Horizontal inteiro" em um toque (só grava no Salvar/Aprovar)
        var bInt = box.querySelector('#c-usa-inteiro');
        if (bInt) bInt.onclick = function () {
          var li = layoutInteiro(); if (!li) return;
          f.layout.value = String(li.id); f.layout.dispatchEvent(new Event('change', { bubbles: true }));
          aviso('Layout "' + li.nome + '" escolhido. ' + (c.estado === 'edicao' ? 'Salve e use Baixar de novo para o PC gerar o vertical.' : 'Aperte Salvar (ou Aprovar) para gravar.'));
        };
        var foto = box.querySelector('#cena-foto');
        if (foto) { if (foto.complete) desenharCena(box, layoutDoSelect()); else foto.onload = function () { desenharCena(box, layoutDoSelect()); }; foto.onerror = function () { box.querySelector('#cena-img').hidden = true; }; }
        var bfo = box.querySelector('#c-foto');
        if (bfo) bfo.onclick = function () {
          bfo.disabled = true;
          api('/cortes/' + c.id + '/foto', { metodo: 'POST' }).then(function () {
            aviso(estado.pc.online ? 'O PC já vai tirar a foto de novo.' : 'Na fila: quando o PC ligar, ele tira a foto.');
            bfo.textContent = 'Foto na fila do PC';
          }).catch(function (e) { bfo.disabled = false; aviso(e.message, true); });
        };
        function layoutEscolhido() { return tipo !== 'curto' ? undefined : f.layout.value === '' ? null : Number(f.layout.value); }
        marcarTipo();
        if (leg) box.querySelector('#esc-tipo').addEventListener('click', function () { box.querySelector('#campo-legenda').hidden = tipo !== 'curto'; });
        box.querySelector('#esc-tipo').onclick = function (ev) { var b = ev.target.closest('button'); if (b) { tipo = b.dataset.v; marcarTipo(); mostrarDur(); contarTit(); } };
        // 27/11 (recomendação do YouTube Studio ao dono): no celular o título do Short aparece por
        // cima do vídeo e é cortado perto de 40 caracteres. Contador ao vivo: até 40 ideal, até 50 ok.
        function contarTit() {
          var el = box.querySelector('#tit-cont'); if (!el) return;
          // 12/12: no Short conta só a frase (as hashtags do fim não contam); limite do YouTube: 100 no total
          var tot = f.titulo.value.trim().length, n = tipo === 'curto' ? f.titulo.value.replace(/(^|\s)#\S+/g, ' ').trim().length : tot;
          var lim = tipo === 'curto' ? [40, 50] : [60, 60];
          el.textContent = tot ? (tipo === 'curto' ? n + ' caracteres na frase · Short: reação curta (até ~40) + as hashtags de quem aparece; máximo 100 no total' : n + ' caracteres · longo: máximo 60') : '';
          el.className = 'tit-cont' + (n > lim[1] || tot > 100 ? ' alto' : n > lim[0] ? ' medio' : '');
        }
        f.titulo.addEventListener('input', contarTit);
        // 10/12: tags de busca - o YouTube aceita 500 caracteres (tag com espaço conta as aspas); ideal 350-480
        function contarTags() {
          var el = box.querySelector('#tags-cont'); if (!el) return;
          var n = listaTags(f.tags.value).reduce(function (s, t, i) { return s + t.length + (/\s/.test(t) ? 2 : 0) + (i ? 1 : 0); }, 0);
          el.textContent = n ? n + '/500 caracteres · ideal entre 350 e 480' + (n > 500 ? ' · passou do limite do YouTube' : '') : '';
          el.className = 'tit-cont' + (n > 500 ? ' alto' : n < 350 || n > 480 ? ' medio' : '');
        }
        f.tags.addEventListener('input', contarTags);
        contarTags();
        box.addEventListener('click', function (ev) { if (ev.target.closest('[data-tit]')) setTimeout(contarTit, 0); });
        contarTit();
        // máscara de timecode: só dígitos e ":", e completa os ":" ao sair do campo
        [f.inicio, f.fim, f.g_inicio, f.g_fim].forEach(function (el) {
          el.addEventListener('input', function () { this.value = this.value.replace(/[^\d:]/g, '').slice(0, 8); mostrarDur(); });
          el.addEventListener('blur', function () { var s = lerTC(this.value); if (s != null) this.value = tc(s); });
        });
        function mostrarDur() {
          var a = lerTC(f.inicio.value), b = lerTC(f.fim.value), el = box.querySelector('#dur-corte');
          el.textContent = a != null && b != null && b > a ? 'Duração: ' + duracao(b - a) : '';
          // tempo do gancho dentro do arquivo do corte = o que aparece na linha do tempo do Movavi
          var gi = lerTC(f.g_inicio.value), gf = lerTC(f.g_fim.value), d = box.querySelector('#dica-gancho');
          if (gi == null || gf == null) {
            d.innerHTML = f.g_inicio.value || f.g_fim.value ? '' : 'Tempo do vídeo original. Vazio = sem tempo marcado. ' +
              '<button type="button" class="mini" id="g-estimar">Marcar no começo do corte</button>';
            var be = d.querySelector('#g-estimar');
            if (be) be.onclick = estimarGancho;
          }
          else if (a == null || b == null || gi < a || gf > b || gf <= gi) d.textContent = '⚠ O gancho precisa ficar dentro do corte (' + (a != null ? tc(a) : '?') + ' → ' + (b != null ? tc(b) : '?') + ').';
          else {
            d.textContent = 'No arquivo do corte (Movavi): ' + tc(gi - a) + ' → ' + tc(gf - a) + ' · ' + duracao(gf - gi);
            // 23/11 (YouTube Studio: o Short se decide nos 2 primeiros segundos): curto que demora a
            // chegar no gancho ganha o aviso e o botão que puxa o começo para 1 s antes dele.
            // O corte inteiro anda para a frente com a MESMA duração (dono, 23/11: só adiantar o início
            // transformava um corte de 1 min em 22 s); no fim do vídeo, encurta só o que não cabe.
            if (tipo === 'curto' && gi - a > 3) {
              var durV = detalhe && detalhe.video && detalhe.video.duracao_s, novoIni = gi - 1;
              var novoFim = durV ? Math.min(durV, novoIni + (b - a)) : novoIni + (b - a);
              d.innerHTML = '<span class="frio">⚠ O gancho só aparece aos ' + Math.round(gi - a) + ' s do corte. No Shorts a pessoa decide em 2 s se fica.</span> ' +
                '<button type="button" class="mini" id="g-comecar">Começar no gancho (' + duracao(novoFim - novoIni) + ')</button>';
              d.querySelector('#g-comecar').onclick = function () { f.inicio.value = tc(novoIni); f.fim.value = tc(novoFim); mostrarDur(); };
            }
            // 11/12 (Studio + dono): no longo, a abertura já mostra 6-8 s do pico; o que segura quem clicou
            // é a HISTÓRIA do título começar no 1º minuto (o pico pode vir aos 12 min, se o vídeo conta a
            // história dele até lá). Com a conferência feita, o aviso mede a história; sem ela, o gancho.
            if (tipo === 'longo') {
              var hs = historiaS, depois = c.estado === 'edicao' ? ' <small>Depois use "Baixar de novo".</small>' : '';
              if (hs != null && hs >= a && hs - a > 60) {
                var iniH = Math.max(a, hs - 10);
                d.innerHTML = '<span class="frio">⚠ A história do título só começa aos ' + duracao(hs - a) + ' do longo (o pico, aos ' + duracao(gi - a) + '). Quem clicou costuma sair antes.</span> ' +
                  '<button type="button" class="mini" id="g-perto">Começar na história (' + duracao(b - iniH) + ')</button>' + depois;
                d.querySelector('#g-perto').onclick = function () { f.inicio.value = tc(iniH); mostrarDur(); };
              } else if (hs != null && hs >= a) {
                d.textContent = 'No arquivo: pico aos ' + duracao(gi - a) + ' (a abertura mostra antes) · a história do título começa aos ' + (hs - a < 1 ? '0 s' : duracao(hs - a)) + '. ✓';
              } else if (gi - a > 60) {
                d.innerHTML = '<span class="frio">⚠ O pico do gancho só volta aos ' + duracao(gi - a) + ' do longo (a abertura mostra 6-8 s dele no começo). Falta conferir se o título fala dele e se a história começa logo.</span> ' +
                  '<button type="button" class="mini" id="g-conf">Conferir gancho e título</button>';
                d.querySelector('#g-conf').onclick = function () { var bc = box.querySelector('#c-alinhar'); if (bc) { bc.scrollIntoView({ block: 'center' }); bc.click(); } };
              }
            }
          }
        }
        // 17/11: corte sem tempo do gancho -> começo do corte + duração da frase (~2,5 palavras/s).
        // O curto começa no gancho; o resto se acerta com os botões ±1 s.
        function estimarGancho() {
          var a = lerTC(f.inicio.value), b = lerTC(f.fim.value);
          if (a == null) return;
          var palavras = f.gancho.value.trim().split(/\s+/).filter(Boolean).length;
          var fala = Math.min(15, Math.max(2, Math.round(palavras / 2.5)));
          f.g_inicio.value = tc(a); f.g_fim.value = tc(b != null ? Math.min(b, a + fala) : a + fala);
          mostrarDur();
        }
        mostrarDur();
        box.querySelector('#c-cancelar').onclick = fecharGaveta;
        function tempoGancho() {
          var gi = f.g_inicio.value.trim(), gf = f.g_fim.value.trim();
          if ((gi && lerTC(gi) == null) || (gf && lerTC(gf) == null)) return { erro: 'Tempo do gancho no formato 00:00:00.' };
          if (!gi !== !gf) return { erro: 'Preencha os dois tempos do gancho (ou deixe os dois vazios).' };
          return { gancho_inicio_s: gi ? lerTC(gi) : null, gancho_fim_s: gf ? lerTC(gf) : null };
        }
        // botões −5 s / +5 s ao lado do início e do fim
        box.querySelectorAll('[data-ajuste]').forEach(function (b) {
          b.onclick = function () {
            var el = f[b.dataset.campo], s = lerTC(el.value);
            // 17/11: gancho vazio + "±1 s" parte do começo do corte (antes não fazia nada)
            if (s == null && /^g_/.test(b.dataset.campo)) { estimarGancho(); return; }
            if (s == null) return;
            el.value = tc(Math.max(0, s + Number(b.dataset.ajuste))); mostrarDur();
          };
        });
        box.querySelectorAll('[data-ir]').forEach(function (b) {
          b.onclick = function () {
            var extra = null, msg = box.querySelector('#msg-corte');
            if (b.dataset.ir === 'download' || (b.dataset.ir === 'edicao' && c.estado === 'triagem')) {
              // Aprovar / baixar de novo leva junto o que foi editado no formulário.
              var ini = lerTC(f.inicio.value), fim = lerTC(f.fim.value);
              if (ini == null || fim == null) { msg.textContent = 'Preencha início e fim no formato 00:00:00.'; return; }
              var tg = tempoGancho(); if (tg.erro) { msg.textContent = tg.erro; return; }
              extra = Object.assign({ tipo: tipo, inicio_s: ini, fim_s: fim, titulo: f.titulo.value.trim(), gancho: f.gancho.value.trim(),
                descricao: f.descricao.value.trim(), tags: f.tags.value, hashtags: f.hashtags.value, layout_id: layoutEscolhido() }, tg, camposAbertura(), extrasIA || {}, extrasAl || {});
            }
            (leg && b.dataset.ir === 'download' ? leg.salvarSePreciso() : Promise.resolve(true)).then(function (seguir) {
              if (seguir) return mudarEstado(c.id, b.dataset.ir, b, extra).then(function (ok) { if (ok) fecharGaveta(); });
            });
          };
        });
        var ex = box.querySelector('#c-excluir');
        if (ex) ex.onclick = function () {
          confirmar('Excluir o corte "' + c.titulo + '"? O arquivo já baixado no PC fica lá.').then(function (sim) {
            if (!sim) return;
            api('/cortes/' + c.id, { metodo: 'DELETE' }).then(function () { aviso('Corte excluído.'); fecharGaveta(); carregar(); })
              .catch(function (e) { aviso(e.message, true); });
          });
        };
        f.onsubmit = function (ev) {
          ev.preventDefault();
          var msg = box.querySelector('#msg-corte');
          var ini = lerTC(f.inicio.value), fim = lerTC(f.fim.value);
          if (ini == null || fim == null) { msg.textContent = 'Preencha início e fim no formato 00:00:00.'; return; }
          var tg = tempoGancho(); if (tg.erro) { msg.textContent = tg.erro; return; }
          var corpo = Object.assign({ tipo: tipo, inicio_s: ini, fim_s: fim, titulo: f.titulo.value.trim(), gancho: f.gancho.value.trim(),
            descricao: f.descricao.value.trim(), tags: f.tags.value, hashtags: f.hashtags.value, layout_id: layoutEscolhido() }, tg, novo ? {} : camposAbertura(), novo ? {} : extrasIA || {}, novo ? {} : extrasAl || {});
          if (novo) corpo.video_id = v.id;
          var btn = f.querySelector('[type=submit]'); btn.disabled = true; msg.textContent = '';
          api(novo ? '/cortes' : '/cortes/' + c.id, { metodo: novo ? 'POST' : 'PATCH', corpo: corpo }).then(function () {
            aviso(novo ? 'Corte marcado: está na triagem.' : 'Salvo.'); fecharGaveta(); carregar();
          }).catch(function (e) { msg.textContent = e.message; btn.disabled = false; });
        };
      });
  }

  // ---------- YouTube: envio dos Shorts ao canal (24/11) ----------
  // O painel só pede: quem envia é o PC que tem o arquivo, com o acesso ao canal guardado nele.
  var PRIV = { private: 'Privado', unlisted: 'Não listado', public: 'Público' };
  var MARCA_TXT = { descricao: 'texto da IA, sem as hashtags', hashtags: 'as do corte, até 15 (o #Shorts entra só nos Shorts)', titulo: 'título do corte', criador: 'canal da live', link_live: 'link da live original' };
  function cfgYoutube() { return api('/youtube'); }
  // 05/12 (pedido do dono): o PC anota "FALHOU" no que deu errado (abertura, animação, legenda...).
  // Vídeo assim não vai ao YouTube pelo botão normal: o cartão avisa e a gaveta explica.
  function problemasYT(c) { return String(c.qualidade || '').split(' · ').filter(function (p) { return /FALHOU/.test(p); }); }
  function podeEnviarYT(c) {
    if (problemasYT(c).length) return false;
    // 04/12: longos também (o arquivo do PC, com a abertura)
    return (c.tipo === 'curto' || c.tipo === 'longo') && c.estado === 'edicao' && !!(c.tem_arquivo || c.arquivo_local) && !c.baixar_fora && !c.youtube_id &&
      ((c.youtube_estado !== 'fila' && c.youtube_estado !== 'enviando') || filaPerdida(c)) && !(c.tipo === 'curto' && /vertical FALHOU/.test(c.qualidade || ''));
  }
  function semPC(t) { return String(t || '').replace(/^[^:]{1,40}: /, ''); }
  // 05/12: marcado "na fila" mas sem tarefa de envio (perdeu a vez): pode enviar de novo
  function filaPerdida(c) { return (c.youtube_estado === 'fila' || c.youtube_estado === 'enviando') && c.youtube_tem_tarefa === 0; }
  function nomeTipo(c) { return c.tipo === 'longo' ? 'longo' : 'Short'; }
  function linkYT(c) { return c.tipo === 'longo' ? 'https://youtu.be/' + encodeURIComponent(c.youtube_id) : 'https://youtube.com/shorts/' + encodeURIComponent(c.youtube_id); }
  function linhaYT(c) {
    if (c.tipo !== 'curto' && c.tipo !== 'longo') return '';
    if (c.youtube_id && c.youtube_publicar_em && Date.parse(c.youtube_publicar_em) > Date.now()) return '<div class="c-yt ok" title="ID ' + esc(c.youtube_id) + '">▶ Agendado · vai ao ar ' + esc(quandoTxt(c.youtube_publicar_em)) + '</div>';
    if (c.youtube_id) return '<div class="c-yt ok" title="ID ' + esc(c.youtube_id) + '">▶ No YouTube · ' + esc((PRIV[c.youtube_privacidade] || 'enviado').toLowerCase()) + '</div>';
    if (c.youtube_estado === 'enviando' && c.youtube_progresso) return '<div class="c-yt">▲ ' + esc(c.youtube_progresso) + '</div>';
    if (filaPerdida(c)) return '<div class="c-yt erro">⚠ O envio perdeu a vez na fila: envie de novo</div>';
    var espera = esperaYT(c);
    if (c.youtube_estado === 'fila' && espera) return '<div class="c-yt erro" title="' + esc(espera) + '">▲ YouTube: na fila · ' + esc(espera) + '</div>';
    if (c.youtube_estado === 'fila' || c.youtube_estado === 'enviando') {
      return '<div class="c-yt"' + (c.youtube_erro ? ' title="' + esc(c.youtube_erro) + '"' : '') + '>▲ YouTube: na fila' + (c.youtube_erro ? ' · ' + esc(semPC(c.youtube_erro)) : '') + '</div>';
    }
    if (c.youtube_estado === 'erro') return '<div class="c-yt erro" title="' + esc(c.youtube_erro || '') + '">✕ YouTube: ' + esc(semPC(c.youtube_erro) || 'falhou') + '</div>';
    var pr = problemasYT(c);
    if (pr.length && c.estado === 'edicao' && !c.baixar_fora) return '<div class="c-yt erro" title="' + esc(pr.join(' · ')) + '">⚠ Não enviar: ' + esc(pr[0].replace(/ \(refaça.*$/, '').slice(0, 60)) + '</div>';
    return '';
  }
  // 28/11 (dono: "o PC de casa não envia, fica na fila"): quem envia é o PC que TEM o arquivo.
  // Se esse PC não está conectado ao YouTube (ou está pausado, ou com agente velho), o Short
  // esperava calado. Agora o cartão e a gaveta dizem por quê.
  function esperaYT(c) {
    if (!c.youtube_alvo) return '';
    var p = String(c.youtube_alvo).split('|'), nome = p[0], canal = p[1], avisoPc = p[2], ver = p[3], visto = p[4], ocupado = p[5];
    if (ver && ver < '3') return 'o PC ' + nome + ' precisa do agente 3.0.0 (reinicie o agente nele)';
    if (!canal) return 'o PC ' + nome + ' (onde está o arquivo) não está conectado ao YouTube';
    if (avisoPc) return nome + ': ' + avisoPc;
    // 05/12: o arquivo está num PC desligado (ou ocupado com outra tarefa longa): só ele pode enviar
    if (!visto || Date.now() - Date.parse(visto) > 3 * 60000) return 'o arquivo está no PC ' + nome + ', que está desligado' + (visto ? ' desde ' + data(visto) : '') + ': o envio sai quando ele ligar';
    if (ocupado && !/^enviar_youtube/.test(ocupado)) return 'o PC ' + nome + ' (onde está o arquivo) está ocupado (' + ocupado.replace(/^(\S+)/, function (t) { return NOME_TAREFA_PC[t] || t; }).trim() + '); o envio sai em seguida';
    return '';
  }
  var NOME_TAREFA_PC = { texto: 'buscando o texto', baixar_corte: 'baixando um corte', roteiro: 'roteiro', quadros: 'fotos dos cortes', legenda: 'legenda' };
  function pcDoArquivoCli(c) { var m = /^([^:]{1,40}): /.exec(c.arquivo_local || ''); return m ? m[1] : ''; }
  // Aviso da confirmação: o PC do arquivo precisa estar conectado.
  function avisoPcYT(cfg, cortes) {
    var faltam = {};
    cortes.forEach(function (c) {
      var nome = pcDoArquivoCli(c); if (!nome) return;
      var pc = cfg.pcs.find(function (p) { return p.nome === nome; });
      if (!pc || !pc.youtube_canal) faltam[nome] = true;
    });
    var l = Object.keys(faltam);
    return l.length ? ' Atenção: ' + (l.length > 1 ? 'os PCs ' : 'o PC ') + l.join(', ') + (l.length > 1 ? ' têm' : ' tem') + ' o arquivo mas não ' + (l.length > 1 ? 'estão conectados' : 'está conectado') +
      ' ao YouTube: o envio espera na fila até você rodar "node cortex-agente.mjs youtube" nele.' : '';
  }
  function escolhaPriv(id, valor) {
    return '<div class="escolha esc-priv" id="' + id + '">' + Object.keys(PRIV).map(function (k) {
      return '<button type="button" data-v="' + k + '"' + (k === valor ? ' class="on"' : '') + '>' + PRIV[k] + '</button>';
    }).join('') + '</div>';
  }
  function ligarPriv(el, aoMudar) {
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-v]'); if (!b) return;
      el.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      if (aoMudar) aoMudar(b.dataset.v);
    });
    return function () { var on = el.querySelector('button.on'); return on ? on.dataset.v : 'private'; };
  }
  function resultadoEnvio(r) {
    var txt = r.na_fila ? r.na_fila + (r.na_fila === 1 ? ' vídeo foi' : ' vídeos foram') + ' para a fila de envio do PC.' : 'Nenhum vídeo foi para a fila.';
    if (r.agendados && r.agendados.length) txt += ' Vão ao ar sozinhos: ' + r.agendados.map(function (a) { return quandoTxt(a.quando); }).join(', ') + '.';
    if (r.ficaram && r.ficaram.length) txt += ' ' + r.ficaram.length + ' ficou' + (r.ficaram.length > 1 ? 'aram' : '') + ' de fora: ' + r.ficaram.slice(0, 3).map(function (f) { return f.motivo; }).join('; ') + (r.ficaram.length > 3 ? '…' : '') + '.';
    return txt;
  }
  function enviarYT(ids, priv, forcar, agendar) { return api('/youtube/enviar', { metodo: 'POST', corpo: { ids: ids, privacidade: priv, forcar: !!forcar, agendar: agendar } }); }
  // 11/12: agendamento espaçado (o YouTube publica sozinho na hora marcada)
  function quandoTxt(iso) { var d = new Date(iso); return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function caixaAgendar(id, cfg) {
    return '<label class="ab-liga"><input type="checkbox" id="' + id + '"' + (cfg.agenda && cfg.agenda.ligada ? ' checked' : '') + '> <span><b>Agendar</b>: sobe já como privado e o YouTube publica sozinho, espaçado (longos a cada ' +
      (cfg.agenda ? cfg.agenda.longos_h : 12) + ' h, Shorts a cada ' + (cfg.agenda ? cfg.agenda.shorts_h : 3) + ' h, das ' + (cfg.agenda ? cfg.agenda.ini : 11) + 'h às ' + (cfg.agenda ? cfg.agenda.fim : 22) + 'h)</span></label>';
  }

  // Botão do cartão: um Short, com a privacidade padrão (confirma antes).
  function enviarUmYT(id, botao) {
    botao.disabled = true;
    cfgYoutube().then(function (cfg) {
      var ok = cfg.pcs.filter(function (p) { return p.youtube_canal; });
      var c = estado.cortes.find(function (x) { return x.id === id; }) || {}, pcArq = pcDoArquivoCli(c), falta = avisoPcYT(cfg, [c]);
      return confirmar('Enviar este ' + nomeTipo(c) + ' ao YouTube ' + (cfg.agenda && cfg.agenda.ligada ? 'AGENDADO (sobe privado e o YouTube publica sozinho no próximo horário livre)?' : 'como ' + PRIV[cfg.privacidade].toUpperCase() + '?') +
        (!ok.length ? ' Atenção: nenhum PC está conectado ao YouTube ainda; o envio espera na fila (veja ▲ YouTube no topo).'
          : falta || ' Quem envia é o PC ' + (pcArq || 'que tem o arquivo') + ' (canal "' + ok[0].youtube_canal + '").'), 'Enviar').then(function (sim) {
        if (!sim) { botao.disabled = false; return; }
        return enviarYT([id], cfg.privacidade).then(function (r) { (r.na_fila ? aviso : function (t) { aviso(t, true); })(resultadoEnvio(r)); return carregar(); });
      });
    }).catch(function (e) { botao.disabled = false; aviso(e.message, true); });
  }

  // Envio em lote, da coluna Edição: escolhe por canal, como no "↩ Triagem".
  function abrirEnvioYT() {
    cfgYoutube().then(function (cfg) {
      var lista = estado.cortes.filter(podeEnviarYT);
      var comProblema = estado.cortes.filter(function (c) { return c.estado === 'edicao' && !c.youtube_id && problemasYT(c).length; });
      var grupos = {};
      lista.forEach(function (c) { var k = c.video_canal || c.video_titulo || 'sem canal'; (grupos[k] = grupos[k] || []).push(c); });
      var nomes = Object.keys(grupos).sort(function (a, b) { return grupos[b].length - grupos[a].length; });
      var conectados = cfg.pcs.filter(function (p) { return p.youtube_canal; });
      var html = '<p style="margin:0;color:var(--metal);font-size:.84rem">Shorts e longos da Edição, já baixados pelo PC. Quem envia é o PC que tem o arquivo; o mesmo vídeo nunca sobe duas vezes. Longo é grande: pode levar bem mais tempo para subir.</p>' +
        (conectados.length ? (avisoPcYT(cfg, lista) ? '<p class="alerta">' + esc(avisoPcYT(cfg, lista).trim()) + '</p>' : '') : '<p class="alerta">Nenhum PC conectado ao YouTube ainda. Os envios esperam na fila até você conectar (botão ▲ YouTube no topo).</p>') +
        (comProblema.length ? '<p class="alerta">⚠ ' + comProblema.length + (comProblema.length === 1 ? ' vídeo ficou' : ' vídeos ficaram') + ' de fora porque saíram com problema: ' +
          comProblema.slice(0, 4).map(function (c) { return esc((c.titulo || '').slice(0, 40)) + ' (' + esc(problemasYT(c)[0].replace(/:.*$/, '')) + ')'; }).join(', ') +
          '. Abra o corte para ver o que houve.</p>' : '') +
        (lista.length ? '<div class="campo"><span>Privacidade</span>' + escolhaPriv('lote-priv', cfg.privacidade) +
          '<small class="dica-layout">Privado: só você vê; revise no YouTube Studio e publique de lá.</small></div>' + caixaAgendar('lote-agendar', cfg) +
          '<div class="volta-lista">' + nomes.map(function (n, g) {
            return '<div class="volta-grupo"><label class="volta-cab"><input type="checkbox" data-grupo-todo="' + g + '" checked> <b>' + esc(n) + '</b> <span>' + grupos[n].length + '</span></label>' +
              grupos[n].map(function (c) {
                return '<label class="volta-item"><input type="checkbox" data-g="' + g + '" value="' + c.id + '" checked> <span>' + esc(c.titulo) + '</span></label>';
              }).join('') + '</div>';
          }).join('') + '</div>' +
          '<p class="msg-form" id="lote-msg"></p><div class="acoes"><button class="btn btn-cor" type="button" id="lote-ok">Enviar</button><button class="btn btn-fino" type="button" id="lote-nao">Cancelar</button></div>'
          : '<p class="col-vazia">Nenhum vídeo pronto para enviar: precisa estar na Edição, baixado pelo PC e ainda sem envio.</p><div class="acoes"><button class="btn btn-fino" type="button" id="lote-nao">Fechar</button></div>');
      abrirGaveta('Enviar ao YouTube', html, function (box) {
        box.querySelector('#lote-nao').onclick = fecharGaveta;
        if (!lista.length) return;
        var priv = ligarPriv(box.querySelector('#lote-priv'));
        var ok = box.querySelector('#lote-ok');
        function marcados() { return Array.prototype.filter.call(box.querySelectorAll('input[data-g]'), function (i) { return i.checked; }); }
        function contar() {
          var n = marcados().length; ok.disabled = !n; ok.textContent = n ? 'Enviar ' + n + (n === 1 ? ' vídeo' : ' vídeos') : 'Enviar';
          box.querySelectorAll('[data-grupo-todo]').forEach(function (t) {
            var itens = box.querySelectorAll('input[data-g="' + t.dataset.grupoTodo + '"]'), m = Array.prototype.filter.call(itens, function (i) { return i.checked; }).length;
            t.checked = m === itens.length; t.indeterminate = m > 0 && m < itens.length;
          });
        }
        box.addEventListener('change', function (ev) {
          var t = ev.target;
          if (t.dataset.grupoTodo != null) box.querySelectorAll('input[data-g="' + t.dataset.grupoTodo + '"]').forEach(function (i) { i.checked = t.checked; });
          contar();
        });
        contar();
        ok.onclick = function () {
          var ids = marcados().map(function (i) { return Number(i.value); }), p = priv();
          confirmar('Enviar ' + ids.length + (ids.length === 1 ? ' vídeo' : ' vídeos') + ' ao YouTube como ' + PRIV[p].toUpperCase() + '? O PC envia um por vez (a cota grátis do YouTube é de cerca de 100 envios por dia).', 'Enviar').then(function (sim) {
            if (!sim) return;
            ok.disabled = true;
            enviarYT(ids, p, false, box.querySelector('#lote-agendar') && box.querySelector('#lote-agendar').checked).then(function (r) { fecharGaveta(); alertaQuadro(resultadoEnvio(r)); carregar(); })
              .catch(function (e) { var m = box.querySelector('#lote-msg'); m.textContent = e.message; m.className = 'msg-form erro'; contar(); });
          });
        };
      });
    }).catch(function (e) { aviso(e.message, true); });
  }

  // Na gaveta do curto: estado, links, enviar/cancelar/desvincular e o texto exato que vai.
  function blocoYT(c) {
    if ((c.tipo !== 'curto' && c.tipo !== 'longo') || c.baixar_fora || !(c.estado === 'edicao' || c.estado === 'publicado' || c.youtube_id || c.youtube_estado)) return '';
    return '<div class="caixa-yt" id="caixa-yt"><b class="pub-tit">YOUTUBE · ' + (c.tipo === 'longo' ? 'LONGO' : 'SHORT') + '</b><div id="yt-corpo"><p class="leg-msg">Carregando…</p></div></div>';
  }
  function ligarBlocoYT(box, c) {
    var el = box.querySelector('#yt-corpo'); if (!el) return;
    var q = estado.cortes.find(function (x) { return x.id === c.id; }) || {};
    ['youtube_progresso', 'tem_arquivo', 'youtube_alvo', 'youtube_tem_tarefa', 'youtube_publicar_em'].forEach(function (k) { if (q[k] != null) c[k] = q[k]; });
    cfgYoutube().then(function (cfg) {
      var h = '';
      if (c.youtube_id) {
        h = '<p class="leg-msg">▶ Enviado como <b>' + esc((PRIV[c.youtube_privacidade] || '?').toLowerCase()) + '</b>' + (c.youtube_em ? ' em ' + esc(data(c.youtube_em)) : '') +
          (c.youtube_publicar_em ? '. <b>Agendado: vai ao ar sozinho em ' + esc(quandoTxt(c.youtube_publicar_em)) + '</b> (dá para mudar no Studio).' : '. Revise e publique pelo YouTube Studio.') + '</p>' +
          '<div class="fora-acoes"><a class="btn btn-cor" href="https://studio.youtube.com/video/' + encodeURIComponent(c.youtube_id) + '/edit" target="_blank" rel="noopener">Abrir no Studio ↗</a>' +
          '<a class="btn btn-fino" href="' + linkYT(c) + '" target="_blank" rel="noopener">Ver o ' + nomeTipo(c) + ' ↗</a>' +
          '<button type="button" class="btn btn-fino" id="yt-desv" title="Para enviar de novo (ex.: depois de Baixar de novo)">Desvincular</button></div>';
      } else if ((c.youtube_estado === 'fila' || c.youtube_estado === 'enviando') && !filaPerdida(c)) {
        h = '<p class="leg-msg">▲ ' + esc(c.youtube_progresso || (esperaYT(c) ? 'Parado na fila: ' + esperaYT(c) + (/não está conectado/.test(esperaYT(c)) ? '. No PC, rode "node cortex-agente.mjs youtube" e reinicie o agente.' : '.') : 'Na fila de envio do PC.')) + (c.youtube_erro ? '<br><span style="color:var(--aviso,#f5b942)">' + esc(c.youtube_erro) + '</span>' : '') + '</p>' +
          '<div class="fora-acoes"><button type="button" class="btn btn-fino" id="yt-cancelar">Tirar da fila</button></div>';
      } else if (problemasYT(c).length && c.estado === 'edicao' && !c.baixar_fora && !/vertical FALHOU/.test(c.qualidade || '') && (c.tem_arquivo || c.arquivo_local)) {
        // 05/12: vídeo com falha anotada pelo PC - não sobe pelo botão normal
        h = '<div class="yt-alerta"><b>⚠ Este vídeo saiu com problema e não vai ao YouTube automaticamente</b><ul>' +
          problemasYT(c).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
          '<small>' + (c.baixado_em ? 'Último download: <b>' + esc(quandoTxt(c.baixado_em)) + '</b>. ' : '') +
            'Use <b>Baixar de novo</b>: o PC baixa e refaz tudo. Se o aviso voltar com a data nova, o PC tentou e o erro se repetiu: mande o texto do aviso para corrigir. ' +
            'Se você abriu o arquivo e ele está bom assim, dá para enviar mesmo assim.</small></div>' +
          '<div class="campo"><span>Privacidade</span>' + escolhaPriv('yt-priv', cfg.privacidade) + '</div>' + caixaAgendar('yt-agendar', cfg) +
          '<div class="fora-acoes"><button type="button" class="btn btn-perigo btn-fino" id="yt-forcar">Conferi o arquivo: enviar mesmo assim</button></div>';
      } else if (podeEnviarYT(c)) {
        h = (c.youtube_estado === 'erro' ? '<p class="leg-msg erro">O último envio falhou: ' + esc(c.youtube_erro || '') + '</p>' : '') +
          (filaPerdida(c) ? '<p class="leg-msg erro">Este vídeo estava marcado "na fila", mas o pedido de envio se perdeu (nenhum PC ia enviá-lo). Envie de novo: o mesmo vídeo não sobe duas vezes.</p>' : '') +
          '<div class="campo"><span>Privacidade</span>' + escolhaPriv('yt-priv', cfg.privacidade) + '</div>' + caixaAgendar('yt-agendar', cfg) +
          '<div class="fora-acoes"><button type="button" class="btn btn-cor" id="yt-enviar">▲ Enviar ao YouTube</button></div>';
      } else {
        h = '<p class="leg-msg">' + (c.estado === 'publicado' ? 'Marcado como publicado (enviado por fora do Cortex).' : (c.tipo === 'longo' ? 'Para enviar, o PC precisa ter baixado este longo.' : 'Para enviar, o PC precisa ter baixado o vertical deste Short.')) + '</p>';
      }
      el.innerHTML = h + '<details class="yt-texto"><summary>Ver o texto que vai para o YouTube</summary><div id="yt-prev"><p class="leg-msg">Carregando…</p></div></details>' +
        '<p class="msg-form" id="yt-msg"></p>';
      var msg = el.querySelector('#yt-msg');
      function falha(e) { msg.textContent = e.message; msg.className = 'msg-form erro'; }
      el.querySelector('details').addEventListener('toggle', function () {
        if (!this.open) return;
        api('/youtube/previa', { metodo: 'POST', corpo: { corte_id: c.id } }).then(function (p) { el.querySelector('#yt-prev').innerHTML = previaHTML(p); })
          .catch(function (e) { el.querySelector('#yt-prev').innerHTML = '<p class="leg-msg erro">' + esc(e.message) + '</p>'; });
      });
      var priv = el.querySelector('#yt-priv') ? ligarPriv(el.querySelector('#yt-priv')) : null;
      var be = el.querySelector('#yt-enviar');
      if (be) be.onclick = function () {
        var p = priv();
        var agd = el.querySelector('#yt-agendar') && el.querySelector('#yt-agendar').checked;
        confirmar('Enviar este ' + nomeTipo(c) + ' ao YouTube ' + (agd ? 'AGENDADO (o YouTube publica sozinho no próximo horário livre)?' : 'como ' + PRIV[p].toUpperCase() + '?'), 'Enviar').then(function (sim) {
          if (!sim) return;
          be.disabled = true;
          enviarYT([c.id], p, false, agd).then(function (r) {
            if (!r.na_fila) { be.disabled = false; falha(new Error(resultadoEnvio(r))); return; }
            aviso(resultadoEnvio(r)); c.youtube_estado = 'fila'; c.youtube_erro = null; carregar(); ligarBlocoYT(box, c);
          }).catch(function (e) { be.disabled = false; falha(e); });
        });
      };
      var bf = el.querySelector('#yt-forcar');
      if (bf) bf.onclick = function () {
        var p = priv();
        confirmar('Enviar mesmo com problema (' + problemasYT(c).join('; ') + ')? Só confirme se você abriu o arquivo e ele está bom. Vai como ' + PRIV[p].toUpperCase() + '.', 'Enviar mesmo assim').then(function (sim) {
          if (!sim) return;
          bf.disabled = true;
          enviarYT([c.id], p, true, el.querySelector('#yt-agendar') && el.querySelector('#yt-agendar').checked).then(function (r) {
            if (!r.na_fila) { bf.disabled = false; falha(new Error(resultadoEnvio(r))); return; }
            aviso(resultadoEnvio(r)); c.youtube_estado = 'fila'; c.youtube_erro = null; carregar(); ligarBlocoYT(box, c);
          }).catch(function (e) { bf.disabled = false; falha(e); });
        });
      };
      var bc = el.querySelector('#yt-cancelar');
      if (bc) bc.onclick = function () {
        bc.disabled = true;
        api('/youtube/cancelar', { metodo: 'POST', corpo: { id: c.id } }).then(function () {
          aviso('Saiu da fila de envio.'); c.youtube_estado = null; c.youtube_erro = null; carregar(); ligarBlocoYT(box, c);
        }).catch(function (e) { bc.disabled = false; falha(e); });
      };
      var bd = el.querySelector('#yt-desv');
      if (bd) bd.onclick = function () {
        confirmar('Desvincular o envio deste ' + nomeTipo(c) + '? O vídeo continua no YouTube (apague por lá se quiser); aqui ele volta para a Edição e pode ser enviado de novo, como um vídeo NOVO.', 'Desvincular').then(function (sim) {
          if (!sim) return;
          bd.disabled = true;
          api('/youtube/desvincular', { metodo: 'POST', corpo: { id: c.id } }).then(function () {
            aviso('Desvinculado.'); c.youtube_id = null; c.youtube_estado = null; carregar(); ligarBlocoYT(box, c);
          }).catch(function (e) { bd.disabled = false; falha(e); });
        });
      };
    }).catch(function (e) { el.innerHTML = '<p class="leg-msg erro">' + esc(e.message) + '</p>'; });
  }
  function previaHTML(p) {
    return '<dl class="yt-prev"><dt>Título</dt><dd>' + esc(p.titulo) + '</dd><dt>Descrição</dt><dd><pre>' + esc(p.descricao) + '</pre></dd>' +
      '<dt>Tags</dt><dd>' + (p.tags.length ? esc(p.tags.join(', ')) : '(nenhuma)') + '</dd></dl>';
  }

  // Tela "▲ YouTube": privacidade padrão, modelo da descrição (com prévia num Short real) e os PCs.
  // 04/12: logo do cartão de abertura dos longos (outra, não a dos Shorts). Reduzida aqui (até 800 px,
  // PNG com transparência) e enviada CRUA, como a logo dos layouts.
  function enviarLogoAbertura(arq) {
    return new Promise(function (ok, falha) {
      if (!arq || !/^image\//.test(arq.type)) { falha(new Error('Isso não é uma imagem. Use PNG (de preferência com fundo transparente).')); return; }
      var url = URL.createObjectURL(arq), i = new Image();
      i.onload = function () {
        var k = Math.min(1, 800 / Math.max(i.naturalWidth, i.naturalHeight)), cv = document.createElement('canvas');
        cv.width = Math.max(16, Math.round(i.naturalWidth * k)); cv.height = Math.max(16, Math.round(i.naturalHeight * k));
        cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (b) {
          fetch(API + '/youtube/logo-abertura?largura=' + cv.width + '&altura=' + cv.height, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'image/png' }, body: b })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.erro || 'Não consegui enviar a logo.'); ok(j); }); }).catch(falha);
        }, 'image/png');
      };
      i.onerror = function () { URL.revokeObjectURL(url); falha(new Error('Não consegui abrir essa imagem.')); };
      i.src = url;
    });
  }
  var ANIM_NOMES = { grafite: 'Grafite', recorte: 'Recorte', neon: 'Neon' };
  function selAnim(id, rotulo, valor, nenhuma) {
    return '<label class="anim-item"><span>' + rotulo + '</span><select id="' + id + '">' +
      Object.keys(ANIM_NOMES).map(function (k) { return '<option value="' + k + '"' + (valor === k ? ' selected' : '') + '>' + ANIM_NOMES[k] + '</option>'; }).join('') +
      '<option value="nenhuma"' + (valor === 'nenhuma' ? ' selected' : '') + '>' + nenhuma + '</option></select></label>';
  }
  // 11/12: biblioteca de sons - um por lugar da edição; ouvir, trocar pelo seu, voltar ao do Cortex
  var LUGARES_SOM = { transicao: ['Transição do gancho (longos)', 'whoosh'], logo: ['Entrada da logo (longos)', 'impacto'],
    assinatura: ['Assinatura dos Shorts', 'pop'], like: ['Curta e se inscreva (longos)', 'ding'] };
  function blocoSons(cfg) {
    return Object.keys(LUGARES_SOM).map(function (k) {
      var meu = cfg.sons_meus && cfg.sons_meus[k];
      var src = meu ? API + '/youtube/som?lugar=' + k + '&v=' + encodeURIComponent(meu.em) : '/projetos/cortex/sons/' + LUGARES_SOM[k][1] + '.ogg';
      return '<div class="som"><div class="som-cab"><b>' + LUGARES_SOM[k][0] + '</b><span>' + (meu ? 'seu som: ' + esc(meu.nome || '') : 'som do Cortex (' + LUGARES_SOM[k][1] + ')') + '</span></div>' +
        '<audio controls preload="none" src="' + src + '"></audio>' +
        '<div class="fora-acoes"><label class="btn btn-fino">' + (meu ? 'Trocar' : 'Usar o meu') + '<input type="file" accept="audio/ogg,audio/mpeg,audio/wav,.ogg,.mp3,.wav" data-som="' + k + '" hidden></label>' +
        (meu ? '<button type="button" class="btn btn-fino btn-perigo" data-som-exc="' + k + '">Voltar ao do Cortex</button>' : '') + '</div></div>';
    }).join('');
  }
  function ligarSons(box, cfg) {
    var lista = box.querySelector('#sons-lista'); if (!lista) return;
    function redesenhar() { cfgYoutube().then(function (c2) { cfg.sons_meus = c2.sons_meus; lista.innerHTML = blocoSons(cfg); ligarSons(box, cfg); }); }
    lista.querySelectorAll('[data-som]').forEach(function (inp) {
      inp.onchange = function () {
        var arq = this.files[0], k = this.dataset.som; this.value = '';
        if (!arq) return;
        if (arq.size > 1.5 * 1024 * 1024) { aviso('O som precisa ter até 1,5 MB (efeito curto).', true); return; }
        fetch(API + '/youtube/som?lugar=' + k + '&nome=' + encodeURIComponent(arq.name), { method: 'PUT', credentials: 'same-origin', body: arq })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.erro || 'Não consegui enviar o som.'); }); })
          .then(function () { aviso('Som salvo: vale para as próximas edições.'); redesenhar(); }).catch(function (e) { aviso(e.message, true); });
      };
    });
    lista.querySelectorAll('[data-som-exc]').forEach(function (b) {
      b.onclick = function () {
        confirmar('Voltar ao som do Cortex neste lugar? O seu som é apagado.', 'Voltar ao do Cortex').then(function (sim) {
          if (!sim) return;
          api('/youtube/som?lugar=' + b.dataset.somExc, { metodo: 'DELETE' }).then(function () { aviso('Voltou ao som do Cortex.'); redesenhar(); }).catch(function (e) { aviso(e.message, true); });
        });
      };
    });
  }
  function abrirYoutube() {
    cfgYoutube().then(function (cfg) {
      var modelo = cfg.modelo_descricao || cfg.modelo_padrao, modeloLongo = cfg.modelo_descricao_longo || cfg.modelo_padrao;
      var pcs = cfg.pcs.map(function (p) {
        return '<div class="pc-item"><div class="pc-cab"><b>' + esc(p.nome) + '</b><span class="pc-st' + (p.youtube_canal && !p.youtube_aviso ? ' on' : '') + '">' +
          (p.youtube_canal ? (p.youtube_aviso ? 'PAUSADO' : 'CONECTADO') : 'SEM YOUTUBE') + '</span></div>' +
          '<div class="pc-det">' + (p.youtube_canal ? 'Canal: <b>' + esc(p.youtube_canal) + '</b>' : 'Ainda não conectado ao YouTube.') +
          (p.youtube_aviso ? '<br><span style="color:var(--aviso,#f5b942)">' + esc(p.youtube_aviso) + '</span>' : '') +
          (p.versao && p.versao < '3.4' ? '<br>Agente ' + esc(p.versao) + ': precisa do 3.4.0 para os longos (chega sozinho ao reiniciar).' : '') + '</div></div>';
      }).join('');
      function blocoModelo(id, rotulo, valor, prevId, prevTit) {
        return '<label class="campo"><span>' + rotulo + '</span><textarea id="' + id + '" data-modelo rows="8" maxlength="4000" spellcheck="false">' + esc(valor) + '</textarea></label>' +
          '<div class="yt-previa"><b class="pub-tit">' + prevTit + '</b><div id="' + prevId + '"><p class="leg-msg">Carregando…</p></div></div>';
      }
      function blocoLogo() {
        var L = cfg.logo_abertura;
        return L ? '<div class="yt-logo-ab"><img alt="Logo da abertura" src="' + API + '/youtube/logo-abertura?v=' + encodeURIComponent(L.em) + '"><div>' +
            '<label class="btn btn-fino">Trocar logo<input type="file" accept="image/png,image/webp,image/jpeg" id="ab-logo-arq" hidden></label>' +
            '<button type="button" class="btn btn-fino btn-perigo" id="ab-logo-exc">Excluir logo</button></div></div>'
          : '<div class="yt-logo-ab vazio"><p>Nenhuma logo ainda: o cartão sai só com o título e o contexto.</p>' +
            '<label class="btn btn-fino">Enviar logo<input type="file" accept="image/png,image/webp,image/jpeg" id="ab-logo-arq" hidden></label></div>';
      }
      abrirGaveta('YouTube · envio dos cortes',
        '<p style="margin:0;color:var(--metal);font-size:.84rem">O PC que baixou o corte envia o vídeo direto ao canal: o vertical dos <b>Shorts</b> e o arquivo dos <b>longos</b> (com a abertura). O acesso ao canal fica <b>só no PC</b>; aqui ficam a fila, o texto e o ID de cada envio (o mesmo vídeo não sobe duas vezes).</p>' +
        '<form class="bloco" id="f-yt" novalidate>' +
        '<div class="campo"><span>Privacidade padrão</span>' + escolhaPriv('cfg-priv', cfg.privacidade) +
        '<small class="dica-layout">Recomendado: <b>Privado</b>. Você revisa no YouTube Studio e publica (ou agenda) de lá.</small></div>' +
        // 04/12: assinatura do canal nos Shorts (opção A do dono)
        '<label class="ab-liga"><input type="checkbox" id="cfg-assin"' + (cfg.assinatura_shorts ? ' checked' : '') + '> <span><b>Assinatura do canal nos Shorts</b>: nos primeiros 2,5 s, a logo da abertura e o título numa faixa, por cima do vídeo (não atrasa o gancho). Vale para os próximos downloads; dá para desligar por Short na gaveta.</span></label>' +
        // 05/12: animação da identidade NoClipz, peça por peça (para combinar estilos)
        '<div class="campo"><span>Animação da abertura (longos e assinatura dos Shorts)</span><div class="anim-esc">' +
          selAnim('anim-logo', 'Entrada da logo', cfg.animacao.logo, 'Logo parada') +
          selAnim('anim-trans', 'Transição do gancho (longos)', cfg.animacao.trans, 'Sem transição') +
          selAnim('anim-titulo', 'Entrada do título', cfg.animacao.titulo, 'Título simples') + '</div>' +
          '<small class="dica-layout">Grafite (escolhida): carimbo com respingos, faixa preta e letras creme, tinta escorrendo. Recorte: lâmina e faixa roxa. Neon: pisca e acende. Dá para misturar. Vale para os próximos downloads.</small></div>' +
        // 11/12 (YouTube Studio: vídeos demais no mesmo dia dividem a atenção do público)
        '<div class="campo agenda-cfg"><span>Espaçar as publicações</span>' +
          '<label class="ab-liga"><input type="checkbox" id="ag-ligada"' + (cfg.agenda.ligada ? ' checked' : '') + '> <span>Agendar por padrão: o vídeo sobe já como privado e o YouTube publica sozinho no próximo horário livre</span></label>' +
          '<div class="anim-esc"><label class="anim-item"><span>Longos: um a cada (horas)</span><input type="number" id="ag-longos" min="1" max="72" value="' + cfg.agenda.longos_h + '"></label>' +
          '<label class="anim-item"><span>Shorts: um a cada (horas)</span><input type="number" id="ag-shorts" min="1" max="48" value="' + cfg.agenda.shorts_h + '"></label>' +
          '<label class="anim-item"><span>Publicar das (hora)</span><input type="number" id="ag-ini" min="0" max="23" value="' + cfg.agenda.ini + '"></label>' +
          '<label class="anim-item"><span>até as (hora)</span><input type="number" id="ag-fim" min="1" max="24" value="' + cfg.agenda.fim + '"></label></div>' +
          '<small class="dica-layout">Horário de Brasília. O Studio recomendou algumas horas ou um dia entre longos da mesma viagem. Dá para mudar a data de cada vídeo no YouTube Studio.</small></div>' +
        '<div class="yt-marcas"><span>Inserir no campo onde está o cursor:</span>' + cfg.marcadores.map(function (k) {
          return '<button type="button" class="mini" data-marca="' + k + '" title="' + esc(MARCA_TXT[k] || '') + '">{{' + k + '}}</button>';
        }).join('') + '</div>' +
        '<small class="dica-layout">' + cfg.marcadores.map(function (k) { return '<code>{{' + k + '}}</code> ' + esc(MARCA_TXT[k] || ''); }).join(' · ') + '</small>' +
        blocoModelo('yt-modelo', 'Modelo da descrição · Shorts', modelo, 'cfg-prev', 'PRÉVIA · com um Short real') +
        blocoModelo('yt-modelo-longo', 'Modelo da descrição · longos (sem #Shorts)', modeloLongo, 'cfg-prev-longo', 'PRÉVIA · com um longo real') +
        '<p class="msg-form" id="cfg-msg"></p>' +
        '<div class="acoes"><button class="btn btn-cor" type="submit">Salvar</button><button class="btn btn-fino" type="button" id="cfg-cancelar">Cancelar</button>' +
        '<button class="btn btn-fino" type="button" id="cfg-padrao" style="margin-left:auto" title="Coloca o modelo padrão nos dois campos">Voltar ao padrão</button></div></form>' +
        // 04/12: abertura automática dos longos - a logo do cartão (salva na hora; não depende do Salvar acima)
        '<div class="passo"><h3><i>▶</i>Logo da abertura (longos e assinatura dos Shorts)</h3>' +
        '<p class="dica-layout" style="margin:0 0 .5rem">Longos: o PC grava no começo ~8 s do gancho (sem texto por cima) e um cartão de 3 s com o título sobre o vídeo desfocado, esta logo e uma linha de contexto. Shorts: esta logo e o título nos primeiros 2,5 s (se a assinatura estiver ligada acima). Liga, desliga e o contexto ficam na gaveta de cada corte.</p>' +
        '<div id="ab-logo">' + blocoLogo() + '</div></div>' +
        // 11/12: edição dos longos
        '<div class="passo"><h3><i>✂</i>Edição dos longos</h3>' +
          '<label class="ab-liga"><input type="checkbox" id="ed-sem-sinal"' + (cfg.edicao.sem_sinal ? ' checked' : '') + '> <span><b>Tirar o trecho "sem sinal"</b>: quando a live cai e entra a tela de aviso ("SEM SINAL", "Voltamos já", "BRB"...), o PC acha pela imagem e corta do longo sem recodificar. Vale para qualquer criador.</span></label>' +
          '<label class="ab-liga"><input type="checkbox" id="ed-marca"' + (cfg.edicao.marca ? ' checked' : '') + '> <span><b>Marca d\'água</b>: a logo da abertura entra animada no canto esquerdo, fica ~10 s e sai. O PC refaz só esses trechos.</span></label>' +
          '<div class="anim-esc"><label class="anim-item"><span>Marca d\'água a cada (minutos)</span><input type="number" id="ed-marca-min" min="2" max="30" value="' + cfg.edicao.marca_cada_min + '"></label></div>' +
          '<label class="ab-liga"><input type="checkbox" id="ed-like"' + (cfg.edicao.like ? ' checked' : '') + '> <span><b>"Curta e se inscreva"</b>: animação de 4 s no canto de baixo, aos 25% e aos 65% do vídeo, com um "ding".</span></label>' +
          '<small class="dica-layout">Salva com o botão Salvar acima. Vale para os próximos downloads.</small></div>' +
        // 11/12: sons da edição (os do Cortex, gerados por código, ou os enviados pelo dono)
        '<div class="passo"><h3><i>♪</i>Sons da edição</h3>' +
          '<label class="ab-liga"><input type="checkbox" id="sons-ligados"' + (cfg.edicao.sons ? ' checked' : '') + '> <span>Efeitos sonoros na abertura dos longos e na assinatura dos Shorts (salva com o botão Salvar acima)</span></label>' +
          '<div id="sons-lista">' + blocoSons(cfg) + '</div>' +
          '<small class="dica-layout">Os sons do Cortex foram gerados por código (sem direitos de terceiros). Se trocar por um de banco gratuito, prefira os com licença de uso comercial. Efeito curto: até 1,5 MB, em OGG, MP3 ou WAV.</small></div>' +
        '<div class="passo"><h3><i>▲</i>PCs e o YouTube</h3>' + (pcs ? '<div class="pcs">' + pcs + '</div>' : '<p>Nenhum PC conectado ao Cortex.</p>') + '</div>' +
        '<details class="passo yt-passos"><summary><h3 style="display:inline"><i>?</i>Conectar um PC ao YouTube (uma vez)</h3></summary>' +
        '<p><b>1. Google Cloud</b> (na sua conta pessoal, em <a href="https://console.cloud.google.com" target="_blank" rel="noopener">console.cloud.google.com</a>): crie um projeto só para isto (ex.: cortex-youtube) e ative a <b>YouTube Data API v3</b>.</p>' +
        '<p><b>2. Tela de consentimento OAuth:</b> tipo Externo, com o seu e-mail; acrescente as permissões <code>youtube.upload</code> e <code>youtube.readonly</code>; depois aperte <b>Publicar app</b> (em "Teste", o acesso vence a cada 7 dias).</p>' +
        '<p><b>3. Credenciais › Criar › ID do cliente OAuth › App para computador.</b> Baixe o JSON <b>direto no PC</b> e salve em <code>C:\\Cortex</code> com o nome <code>youtube-cliente.json</code>. Ele não passa pelo painel. Cada PC precisa do arquivo e da própria conexão.</p>' +
        '<p><b>4. No PC</b> (PowerShell), rode e entre na conta do canal. O aviso "app não verificado" é normal (o app é seu): Avançado › continuar.</p>' +
        blocoCmd('cmd-yt', 'cd C:\\Cortex\nnode cortex-agente.mjs youtube') +
        '<p>Para desconectar este PC depois: <code>node cortex-agente.mjs youtube-sair</code></p>' +
        '<p><b>Longos (mais de 15 min):</b> o YouTube só aceita se o canal estiver verificado por telefone (YouTube Studio › Configurações › Canal › Qualificação para recursos).</p></details>',
        function (box) {
          ligarCopiar(box);
          var f = box.querySelector('#f-yt'), ta = box.querySelector('#yt-modelo'), taL = box.querySelector('#yt-modelo-longo'), msg = box.querySelector('#cfg-msg');
          var priv = ligarPriv(box.querySelector('#cfg-priv'));
          var ultimo = ta;
          ligarSons(box, cfg);
          function previa(campo, tipo, alvo) {
            var t = null, el = box.querySelector(alvo);
            return function () {
              clearTimeout(t);
              t = setTimeout(function () {
                api('/youtube/previa', { metodo: 'POST', corpo: { modelo: campo.value, tipo: tipo } }).then(function (p) { el.innerHTML = previaHTML(p); })
                  .catch(function (e) { el.innerHTML = '<p class="leg-msg">' + esc(e.message) + '</p>'; });
              }, 500);
            };
          }
          var pv = { 'yt-modelo': previa(ta, 'curto', '#cfg-prev'), 'yt-modelo-longo': previa(taL, 'longo', '#cfg-prev-longo') };
          [ta, taL].forEach(function (x) {
            x.addEventListener('input', pv[x.id]); x.addEventListener('focus', function () { ultimo = x; }); pv[x.id]();
          });
          box.querySelectorAll('[data-marca]').forEach(function (b) {
            b.onclick = function () {
              var c = ultimo, m = '{{' + b.dataset.marca + '}}', i = c.selectionStart, j = c.selectionEnd;
              c.value = c.value.slice(0, i) + m + c.value.slice(j); c.focus(); c.selectionStart = c.selectionEnd = i + m.length; pv[c.id]();
            };
          });
          box.querySelector('#cfg-padrao').onclick = function () {
            ta.value = cfg.modelo_padrao; taL.value = cfg.modelo_padrao; pv['yt-modelo'](); pv['yt-modelo-longo']();
            msg.textContent = 'Modelo padrão nos dois campos: aperte Salvar para usar.'; msg.className = 'msg-form';
          };
          box.querySelector('#cfg-cancelar').onclick = fecharGaveta;
          f.onsubmit = function (ev) {
            ev.preventDefault();
            var btn = f.querySelector('[type=submit]'); btn.disabled = true; msg.textContent = '';
            api('/youtube', { metodo: 'PUT', corpo: { privacidade: priv(), modelo_descricao: ta.value, modelo_descricao_longo: taL.value, assinatura_shorts: box.querySelector('#cfg-assin').checked,
              animacao: { logo: box.querySelector('#anim-logo').value, trans: box.querySelector('#anim-trans').value, titulo: box.querySelector('#anim-titulo').value },
              edicao: { sons: box.querySelector('#sons-ligados').checked, sem_sinal: box.querySelector('#ed-sem-sinal').checked,
                marca: box.querySelector('#ed-marca').checked, marca_cada_min: box.querySelector('#ed-marca-min').value, like: box.querySelector('#ed-like').checked },
              agenda: { ligada: box.querySelector('#ag-ligada').checked, longos_h: box.querySelector('#ag-longos').value, shorts_h: box.querySelector('#ag-shorts').value,
                ini: box.querySelector('#ag-ini').value, fim: box.querySelector('#ag-fim').value } } }).then(function () {
              aviso('Configuração do YouTube salva.'); fecharGaveta();
            }).catch(function (e) { btn.disabled = false; msg.textContent = e.message; msg.className = 'msg-form erro'; });
          };
          // logo da abertura: enviar/trocar na hora; excluir confirma
          function ligarLogo() {
            var arq = box.querySelector('#ab-logo-arq'), exc = box.querySelector('#ab-logo-exc');
            if (arq) arq.onchange = function () {
              var a = this.files[0]; this.value = '';
              enviarLogoAbertura(a).then(function (j) { cfg.logo_abertura = j.logo_abertura; box.querySelector('#ab-logo').innerHTML = blocoLogo(); ligarLogo(); aviso('Logo da abertura salva.'); })
                .catch(function (e) { aviso(e.message, true); });
            };
            if (exc) exc.onclick = function () {
              confirmar('Excluir a logo da abertura? Os próximos longos saem com o cartão só com título e contexto (os já gerados ficam como estão).', 'Excluir').then(function (sim) {
                if (!sim) return;
                api('/youtube/logo-abertura', { metodo: 'DELETE' }).then(function () { cfg.logo_abertura = null; box.querySelector('#ab-logo').innerHTML = blocoLogo(); ligarLogo(); aviso('Logo da abertura excluída.'); })
                  .catch(function (e) { aviso(e.message, true); });
              });
            };
          }
          ligarLogo();
        });
    }).catch(function (e) { aviso(e.message, true); });
  }
  $('btn-youtube').addEventListener('click', abrirYoutube);

  // ---------- Criadores (10/12/2026; 11/12 unificado com o Elenco, pedido do dono) ----------
  // Todo mundo que aparece nas lives é um criador: hoje os cortes são de um, amanhã de outro. Uma
  // ficha por criador: identidade (nome, apelidos, erros da transcrição, quem é, RP, foto do rosto,
  // amostras de voz) e, para quando os cortes forem das lives DELE, o perfil de busca (canal, nomes
  // de busca, hashtags, servidor de RP, público). "Foco do canal" = o público do canal vem por ele.
  var QUADROS_TXT = { rp: 'GTA RP / RP', react: 'React', gta6: 'GTA 6', irl: 'IRL / Conversa', outro: 'Outro' };
  var CRIADORES = [], ELENCO = [], ELENCO_R2 = true;   // ELENCO = os mesmos criadores (nome antigo, usado no "Quem fala")
  function chaveCanal(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }
  function perfilDoCanal(canal) {
    var k = chaveCanal(canal); if (!k) return null;
    var nomes = function (p) { return (p.canais || []).concat([p.nome]).map(chaveCanal).filter(Boolean); };
    return CRIADORES.find(function (p) { return nomes(p).some(function (x) { return x === k; }); }) ||
      CRIADORES.find(function (p) { return nomes(p).some(function (x) { return Math.min(x.length, k.length) >= 5 && (k.indexOf(x) >= 0 || x.indexOf(k) >= 0); }); }) || null;
  }
  function carregarCriadores() {
    return api('/criadores').then(function (j) { CRIADORES = ELENCO = j.criadores || []; ELENCO_R2 = j.deposito !== false; }).catch(function () { /* segue sem */ });
  }
  var carregarElenco = carregarCriadores;
  carregarCriadores();
  function rosto(p) {
    if (p.tem_foto) return '<img class="el-rosto" src="' + API + '/criadores/' + p.id + '/foto?v=' + encodeURIComponent(p.foto_em || '') + '" alt="" loading="lazy">';
    var h = 0; String(p.nome).split('').forEach(function (ch) { h = (h * 31 + ch.charCodeAt(0)) % 360; });
    return '<span class="el-rosto el-ini" style="background:hsl(' + h + ',45%,32%)" aria-hidden="true">' + esc(String(p.nome).charAt(0).toUpperCase()) + '</span>';
  }
  function pessoaPorNome(nome) {
    var k = chaveCanal(nome); if (!k) return null;
    return CRIADORES.find(function (p) { return [p.nome].concat(p.apelidos || []).some(function (n) { return chaveCanal(n) === k; }); }) || null;
  }
  function abrirCriadores(editar) {
    var p = editar || null;
    var lista = CRIADORES.map(function (x) {
      var temPerfil = (x.canais || []).length || (x.nomes_busca || []).length || (x.hashtags_base || []).length;
      return '<div class="crd"><div class="crd-cab">' + rosto(x) + '<b>' + esc(x.nome) + '</b>' + (x.foco ? '<span class="crd-foco">★ foco do canal</span>' : '') +
        '<span>' + (x.link_live ? 'live: ' + esc(x.link_live.replace(/^https:\/\//, '')) : (x.canais || []).length ? 'canal: ' + esc(x.canais.join(', ')) : 'sem link da live (casa pelo nome)') + '</span></div>' +
        (x.quem_e || x.personagem ? '<div class="crd-det">' + esc(x.quem_e || '') + (x.personagem ? (x.quem_e ? ' · ' : '') + 'RP: ' + esc(x.personagem) : '') + '</div>' : '') +
        ((x.apelidos || []).length || (x.erros || []).length ? '<div class="crd-det">' + ((x.apelidos || []).length ? 'chamado de: ' + esc(x.apelidos.join(', ')) : '') +
          ((x.erros || []).length ? ((x.apelidos || []).length ? ' · ' : '') + 'corrige: ' + esc(x.erros.join(', ')) : '') + '</div>' : '') +
        (temPerfil ? '<div class="crd-det">' + esc((x.hashtags_base || []).join(' ')) + (x.servidor_rp ? ' · RP: ' + esc(x.servidor_rp) : '') + '</div>' :
          '<div class="crd-det">Perfil de busca vazio: preencha quando for cortar as lives dele.</div>') +
        '<div class="el-amostras">' + ((x.amostras || []).length ? x.amostras.map(function (a, k) {
          return '<span class="el-am"><button type="button" class="mini" data-el-ouvir="' + x.id + ':' + k + '">▶ Voz ' + (k + 1) + ' · ' + Math.round(a.s) + ' s</button>' +
            '<button type="button" class="mini btn-perigo" data-el-am-ex="' + x.id + ':' + k + '" title="Excluir esta amostra" aria-label="Excluir amostra ' + (k + 1) + '">✕</button></span>';
        }).join('') : '<small>Sem amostra de voz. Guarde na gaveta de um curto (QUEM FALA › 🎤 Guardar voz) ou em 👤 Vozes sem nome.</small>') + '</div>' +
        '<div class="fora-acoes"><button type="button" class="btn btn-fino" data-crd-ed="' + x.id + '">Editar</button>' +
        '<button type="button" class="btn btn-fino btn-perigo" data-crd-ex="' + x.id + '">Excluir</button></div></div>';
    }).join('') || '<p class="col-vazia">Nenhum criador cadastrado. Cadastre quem você corta e quem aparece nas lives.</p>';
    var v = p || { nome: '', apelidos: [], erros: [], quem_e: '', personagem: '', foco: 0, canais: [], nomes_busca: [], hashtags_base: [], servidor_rp: '', publico: '' };
    var abrePerfil = !p || (v.canais || []).length || (v.nomes_busca || []).length || (v.hashtags_base || []).length || v.servidor_rp || v.publico;
    abrirGaveta('Criadores',
      '<p style="margin:0;color:var(--metal);font-size:.84rem">Todo streamer que você corta ou que aparece nas lives. A IA escreve o nome <b>como está aqui</b>, entende os apelidos, reconhece a voz pelas amostras e, quando a live é dele, usa o perfil de busca dele. A live casa com o criador pelo canal (ou pelo nome).</p>' +
      (ELENCO_R2 ? '' : '<p class="tit-duvida">⚠ O depósito de arquivos (R2) não está ligado: as fichas valem, mas não dá para guardar foto nem amostra de voz.</p>') +
      '<div class="fora-acoes"><button type="button" class="btn btn-fino" id="crd-sem-nome">👤 Vozes sem nome</button></div>' +
      '<div class="crds">' + lista + '</div>' +
      '<form class="bloco" id="f-crd" novalidate><b class="pub-tit">' + (p ? 'EDITAR ' + esc(p.nome).toUpperCase() : 'NOVO CRIADOR') + '</b>' +
      '<div class="dupla"><label class="campo"><span>Nome <small>(como sai no título)</small></span><input name="nome" maxlength="80" value="' + esc(v.nome) + '" placeholder="Nome do streamer"></label>' +
      '<label class="campo"><span>Apelidos <small>(como chamam na live; vírgula)</small></span><input name="apelidos" maxlength="300" autocapitalize="off" value="' + esc((v.apelidos || []).join(', ')) + '" placeholder="apelido, outro apelido"></label></div>' +
      '<label class="campo"><span>Como a transcrição erra o nome <small>(vira correção automática; vírgula)</small></span><input name="erros" maxlength="300" autocapitalize="off" value="' + esc((v.erros || []).join(', ')) + '" placeholder="como o texto escreve errado"></label>' +
      '<div class="dupla"><label class="campo"><span>Quem é</span><input name="quem_e" maxlength="160" value="' + esc(v.quem_e || '') + '" placeholder="ex.: streamer de GTA RP, dupla de outro criador"></label>' +
      '<label class="campo"><span>Personagem no RP <small>(se tiver)</small></span><input name="personagem" maxlength="60" value="' + esc(v.personagem || '') + '"></label></div>' +
      // 12/12: perfil das lives - aparece nos créditos dos Shorts (KICK.COM/NOME)
      '<label class="campo"><span>Link live <small>(perfil das lives; aparece nos créditos dos Shorts)</small></span><input name="link_live" type="url" inputmode="url" maxlength="200" autocapitalize="off" autocorrect="off" spellcheck="false" value="' + esc(v.link_live || '') + '" placeholder="https://kick.com/nome"></label>' +
      '<label class="el-chip el-foco"><input type="checkbox" name="foco"' + (v.foco ? ' checked' : '') + '> ★ Foco do canal <small>o público do seu canal vem por este criador: o nome dele abre os títulos (troque quando o foco mudar)</small></label>' +
      '<div class="campo"><span>Foto do rosto <small>(só para você reconhecer; não vai para a IA)</small></span>' +
        '<div class="el-foto"><div class="el-quadro" id="el-quadro">' + (p && p.tem_foto ? rosto(p) : '<span class="el-vazio">sem foto</span>') + '</div>' +
        '<div class="el-foto-ctl"><label class="btn btn-fino el-arq">Escolher imagem<input type="file" id="el-arq" accept="image/*" hidden></label>' +
        '<label class="el-zoom" hidden>Zoom <input type="range" id="el-zoom" min="1" max="5" step="0.05" value="1"></label>' +
        '<small>Pode ser um print da live: depois arraste e dê zoom até o rosto encher o quadro.</small>' +
        (p && p.tem_foto ? '<button type="button" class="btn btn-fino btn-perigo" id="el-tirar">Remover foto</button>' : '') + '</div></div></div>' +
      '<details class="crd-perfil"' + (abrePerfil ? ' open' : '') + '><summary>Perfil de busca <small>(quando os cortes forem das lives dele)</small></summary>' +
      '<label class="campo"><span>Canal nas lives <small>(como aparece no link; vírgula. Vazio = casa pelo nome)</small></span><input name="canais" maxlength="300" autocapitalize="off" value="' + esc((v.canais || []).join(', ')) + '" placeholder="nome_do_canal"></label>' +
      '<label class="campo"><span>Nomes de busca <small>(camada 1 das tags: nome, apelidos, nome real, organização, "cortes do ...")</small></span><textarea name="nomes_busca" rows="3" autocapitalize="off" placeholder="nome do criador, cortes do criador, live do criador">' + esc((v.nomes_busca || []).join(', ')) + '</textarea></label>' +
      '<div class="dupla"><label class="campo"><span>Hashtags fixas</span><input name="hashtags_base" autocapitalize="off" value="' + esc((v.hashtags_base || []).join(' ')) + '" placeholder="#nomedocriador #cortes"></label>' +
      '<label class="campo"><span>Servidor de RP <small>(se joga RP)</small></span><input name="servidor_rp" data-mask="upper" maxlength="60" value="' + esc(v.servidor_rp || '') + '"></label></div>' +
      '<label class="campo"><span>Público <small>(o que ele gosta, gírias, quadros fortes, quem aparece junto)</small></span><textarea name="publico" rows="3" maxlength="1000">' + esc(v.publico || '') + '</textarea></label></details>' +
      '<p class="msg-form" id="crd-msg"></p><div class="acoes"><button class="btn btn-cor" type="submit">' + (p ? 'Salvar' : 'Cadastrar') + '</button>' +
      (p ? '<button class="btn btn-fino" type="button" id="crd-novo">Cancelar edição</button>' : '<button class="btn btn-fino" type="button" id="crd-fechar">Fechar</button>') + '</div></form>',
      function (box) {
        if (window.Campos) Campos.aplicar(box);
        var f = box.querySelector('#f-crd'), msg = box.querySelector('#crd-msg');
        var acha = function (id) { return CRIADORES.find(function (x) { return x.id === Number(id); }); };
        box.querySelector('#crd-sem-nome').onclick = function () { abrirSemNome(); };
        box.querySelectorAll('[data-crd-ed]').forEach(function (b) { b.onclick = function () { abrirCriadores(acha(b.dataset.crdEd)); }; });
        box.querySelectorAll('[data-crd-ex]').forEach(function (b) {
          b.onclick = function () {
            var c = acha(b.dataset.crdEx);
            confirmar('Excluir ' + c.nome + '? A ficha, a foto e as amostras de voz saem; as lives dele passam a usar só o nome do canal (os cortes já feitos não mudam).', 'Excluir').then(function (sim) {
              if (!sim) return;
              api('/criadores/' + c.id, { metodo: 'DELETE' }).then(carregarCriadores).then(function () { aviso(c.nome + ' excluído.'); abrirCriadores(); }).catch(function (e) { aviso(e.message, true); });
            });
          };
        });
        box.querySelectorAll('[data-el-ouvir]').forEach(function (b) {
          b.onclick = function () { var q = b.dataset.elOuvir.split(':'); tocar(API + '/criadores/' + q[0] + '/amostra/' + q[1], b); };
        });
        box.querySelectorAll('[data-el-am-ex]').forEach(function (b) {
          b.onclick = function () {
            var q = b.dataset.elAmEx.split(':'), x = acha(q[0]);
            confirmar('Excluir a amostra de voz ' + (Number(q[1]) + 1) + ' de ' + x.nome + '?', 'Excluir').then(function (sim) {
              if (!sim) return;
              api('/criadores/' + q[0] + '/amostra/' + q[1], { metodo: 'DELETE' }).then(carregarCriadores).then(function () { aviso('Amostra excluída.'); abrirCriadores(p ? acha(p.id) : null); }).catch(function (e) { aviso(e.message, true); });
            });
          };
        });
        // foto: recorte quadrado (arrastar + zoom) feito no navegador; só sobe ao Salvar
        var foto = { img: null, zoom: 1, x: 0, y: 0, tirar: false };
        var quadro = box.querySelector('#el-quadro'), zoom = box.querySelector('#el-zoom');
        var desenhar = function () {
          var im = foto.img; if (!im) return;
          var L = quadro.clientWidth, e = L / Math.min(im.width, im.height) * foto.zoom;
          var w = im.width * e, h = im.height * e;
          foto.x = Math.min(0, Math.max(L - w, foto.x)); foto.y = Math.min(0, Math.max(L - h, foto.y));
          quadro.style.backgroundImage = 'url(' + foto.url + ')'; quadro.style.backgroundSize = w + 'px ' + h + 'px';
          quadro.style.backgroundPosition = foto.x + 'px ' + foto.y + 'px';
        };
        box.querySelector('#el-arq').onchange = function () {
          var arq = this.files && this.files[0]; if (!arq) return;
          var url = URL.createObjectURL(arq), im = new Image();
          im.onload = function () {
            if (foto.url) URL.revokeObjectURL(foto.url);
            foto.img = im; foto.url = url; foto.zoom = 1; zoom.value = 1; foto.tirar = false;
            var L = quadro.clientWidth, e = L / Math.min(im.width, im.height);
            foto.x = (L - im.width * e) / 2; foto.y = (L - im.height * e) / 2;
            quadro.innerHTML = ''; quadro.classList.add('mexe'); zoom.parentNode.hidden = false; desenhar();
          };
          im.onerror = function () { URL.revokeObjectURL(url); aviso('Não deu para abrir esta imagem.', true); };
          im.src = url;
        };
        zoom.oninput = function () {
          var L = quadro.clientWidth, z0 = foto.zoom, z1 = Number(zoom.value), cx = L / 2;
          foto.x = cx - (cx - foto.x) * z1 / z0; foto.y = cx - (cx - foto.y) * z1 / z0; foto.zoom = z1; desenhar();
        };
        var arr = null;
        quadro.addEventListener('pointerdown', function (e) { if (!foto.img) return; arr = { x: e.clientX, y: e.clientY }; quadro.setPointerCapture(e.pointerId); });
        quadro.addEventListener('pointermove', function (e) { if (!arr) return; foto.x += e.clientX - arr.x; foto.y += e.clientY - arr.y; arr = { x: e.clientX, y: e.clientY }; desenhar(); });
        quadro.addEventListener('pointerup', function () { arr = null; });
        quadro.addEventListener('pointercancel', function () { arr = null; });
        var bt = box.querySelector('#el-tirar');
        if (bt) bt.onclick = function () { foto.tirar = true; foto.img = null; quadro.style.backgroundImage = ''; quadro.classList.remove('mexe'); quadro.innerHTML = '<span class="el-vazio">sem foto (ao salvar)</span>'; bt.hidden = true; };
        var fotoPronta = function () {
          if (!foto.img) return Promise.resolve(null);
          var L = quadro.clientWidth, k = 256 / L, cv = document.createElement('canvas'); cv.width = cv.height = 256;
          var e = L / Math.min(foto.img.width, foto.img.height) * foto.zoom;
          cv.getContext('2d').drawImage(foto.img, foto.x * k, foto.y * k, foto.img.width * e * k, foto.img.height * e * k);
          return new Promise(function (ok) { cv.toBlob(ok, 'image/jpeg', 0.86); });
        };
        var salvarFoto = function (pid) {
          if (foto.tirar) return api('/criadores/' + pid + '/foto', { metodo: 'DELETE' });
          return fotoPronta().then(function (blob) {
            if (!blob) return null;
            return fetch(API + '/criadores/' + pid + '/foto', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg' }, body: blob })
              .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || 'A ficha foi salva, mas a foto não.'); }); });
          });
        };
        var bn = box.querySelector('#crd-novo'); if (bn) bn.onclick = function () { abrirCriadores(); };
        var bf = box.querySelector('#crd-fechar'); if (bf) bf.onclick = fecharGaveta;
        f.onsubmit = function (ev) {
          ev.preventDefault();
          if (window.Campos && !Campos.tudoValido(f)) return;
          var corpo = { nome: f.nome.value, apelidos: f.apelidos.value.split(','), erros: f.erros.value.split(','), quem_e: f.quem_e.value, personagem: f.personagem.value, foco: f.foco.checked, link_live: f.link_live.value.trim(),
            canais: f.canais.value, nomes_busca: f.nomes_busca.value, hashtags_base: f.hashtags_base.value.split(/[\s,]+/), servidor_rp: f.servidor_rp.value, publico: f.publico.value };
          var b = f.querySelector('[type=submit]'); b.disabled = true; msg.textContent = '';
          api(p ? '/criadores/' + p.id : '/criadores', { metodo: p ? 'PATCH' : 'POST', corpo: corpo }).then(function (j) { return salvarFoto(p ? p.id : j.id); }).then(carregarCriadores).then(function () {
            aviso(p ? 'Ficha salva.' : 'Criador cadastrado.'); abrirCriadores();
          }).catch(function (e) { b.disabled = false; msg.textContent = e.message; msg.className = 'msg-form erro'; carregarCriadores(); });
        };
      });
  }
  $('btn-criadores').addEventListener('click', function () { carregarCriadores().then(function () { abrirCriadores(); }); });
  var abrirElenco = abrirCriadores;

  // Vozes sem nome nos curtos (com o áudio guardado): ouvir e tocar no rosto de quem é.
  function abrirSemNome() {
    abrirGaveta('Vozes sem nome', '<p class="carregando">Carregando…</p>', function () {});
    Promise.all([api('/criadores/sem-nome'), carregarCriadores()]).then(function (r) {
      var itens = r[0].vozes || [];
      var pessoas = ELENCO.map(function (p) {
        return '<button type="button" class="el-pessoa" data-sn-p="IDX:' + p.id + '" title="' + esc(p.nome) + '">' + rosto(p) + '<span>' + esc(p.nome) + '</span></button>';
      }).join('');
      abrirGaveta('Vozes sem nome',
        '<p style="margin:0;color:var(--metal);font-size:.84rem">Vozes que a IA separou mas não soube quem é. Ouça e toque no rosto de quem fala. Se não souber, toque em "Não sei quem é" e a voz sai da lista. Para alguém novo, cadastre em <b>Criadores</b> primeiro.</p>' +
        '<label class="el-chip"><input type="checkbox" id="sn-amostra" checked> guardar a voz como amostra (de quem ainda tem menos de 2)</label>' +
        '<div class="fora-acoes"><button type="button" class="btn btn-fino" id="sn-elenco">‹ Voltar aos Criadores</button></div>' +
        (itens.length ? itens.map(function (it, k) {
          return '<div class="crd sn" data-sn="' + k + '"><div class="crd-cab"><b>' + esc(it.corte.titulo || 'Curto') + '</b><span>' + esc(it.corte.video_titulo || '') + '</span></div>' +
            '<div class="crd-det">Voz ' + esc(it.voz.replace(/^v/, '')) + ' · ' + it.falas + (it.falas === 1 ? ' fala' : ' falas') + (it.como ? ' · ' + esc(it.como) : '') + '</div>' +
            '<div class="sn-falas">' + it.exemplo.map(function (t) { return '<q>' + esc(t) + '</q>'; }).join(' ') + '</div>' +
            '<div class="qf-rostos">' + pessoas.replace(/IDX/g, k) + '</div>' +
            '<div class="fora-acoes"><button type="button" class="mini" data-sn-ouvir="' + k + '">▶ Ouvir</button>' +
            '<button type="button" class="mini" data-sn-fora="' + k + '">Não sei quem é</button>' +
            '<button type="button" class="mini" data-sn-abrir="' + k + '">Abrir o curto</button></div></div>';
        }).join('') : '<p class="col-vazia">Nenhuma voz sem nome nos curtos em andamento. (Só entram curtos separados a partir de hoje, que têm o áudio guardado.)</p>'),
        function (box) {
          box.querySelector('#sn-elenco').onclick = function () { abrirElenco(); };
          var some = function (k, txt) { var el = box.querySelector('[data-sn="' + k + '"]'); if (el) el.outerHTML = '<p class="sn-ok">' + txt + '</p>'; };
          box.querySelectorAll('[data-sn-ouvir]').forEach(function (b) { b.onclick = function () { var it = itens[b.dataset.snOuvir]; ouvirVoz(it.corte, it.voz, b); }; });
          box.querySelectorAll('[data-sn-abrir]').forEach(function (b) {
            b.onclick = function () {
              var it = itens[b.dataset.snAbrir]; fecharGaveta(); detalhe = null;   // recarrega: o nome da voz pode ter mudado aqui
              selecionar(it.corte.video_id).then(function () { var c = detalhe && detalhe.cortes.find(function (x) { return x.id === it.corte.id; }); if (c) formCorte(c); });
            };
          });
          box.querySelectorAll('[data-sn-fora]').forEach(function (b) {
            b.onclick = function () {
              var k = b.dataset.snFora, it = itens[k]; b.disabled = true;
              api('/criadores/sem-nome', { metodo: 'POST', corpo: { corte_id: it.corte.id, voz: it.voz } })
                .then(function () { some(k, 'Voz ' + esc(it.voz.replace(/^v/, '')) + ' de "' + esc(it.corte.titulo || 'curto') + '" fica sem nome.'); })
                .catch(function (e) { b.disabled = false; aviso(e.message, true); });
            };
          });
          box.querySelectorAll('[data-sn-p]').forEach(function (b) {
            b.onclick = function () {
              var q = b.dataset.snP.split(':'), it = itens[q[0]], p = ELENCO.find(function (x) { return x.id === Number(q[1]); });
              b.disabled = true;
              api('/criadores/' + p.id + '/voz', { metodo: 'POST', corpo: { corte_id: it.corte.id, voz: it.voz } }).then(function () {
                var f = lerFalantes(it.corte); if (f) { f.vozes.forEach(function (v) { if (v.id === it.voz) v.nome = p.nome; }); it.corte.falantes = JSON.stringify(f); }
                var guarda = box.querySelector('#sn-amostra').checked && (p.amostras || []).length < 2;
                some(q[0], '✓ ' + esc(p.nome) + ' em "' + esc(it.corte.titulo || 'curto') + '". Para o título usar o nome, abra o curto e toque em "Salvar nomes e refazer textos".');
                if (guarda) amostraNoElenco(it.corte, it.voz, p.nome, b);
              }).catch(function (e) { b.disabled = false; aviso(e.message, true); });
            };
          });
        });
    }).catch(function (e) {
      abrirGaveta('Vozes sem nome', '<p class="tit-duvida">' + esc(e.message) + '</p><div class="fora-acoes"><button type="button" class="btn btn-fino" id="sn-de-novo">Tentar de novo</button></div>',
        function (box) { box.querySelector('#sn-de-novo').onclick = abrirSemNome; });
    });
  }
  
  // Tocar um áudio (um por vez); o mesmo botão para.
  var tocando = null;
  function pararAudio() { if (tocando) { tocando.a.pause(); if (tocando.b) tocando.b.textContent = tocando.txt; if (tocando.url) URL.revokeObjectURL(tocando.url); tocando = null; } }
  function tocar(src, botao, de, ate) {
    var era = tocando && tocando.b === botao; pararAudio(); if (era) return;
    var a = new Audio(src), t = { a: a, b: botao, txt: botao.textContent, url: null };
    tocando = t; botao.textContent = '■ Parar';
    a.onended = pararAudio; a.onerror = function () { pararAudio(); aviso('Não deu para tocar o áudio.', true); };
    if (de) a.addEventListener('loadedmetadata', function () { a.currentTime = de; }, { once: true });
    if (ate) a.ontimeupdate = function () { if (a.currentTime >= ate) pararAudio(); };
    a.play().catch(function () { pararAudio(); });
  }

  // Áudio do curto: baixado uma vez por corte (mp3 leve do R2), decodificado a 16 kHz para recortar.
  var audioCurto = {};
  function baixarAudioCurto(c) {
    if (audioCurto[c.id]) return audioCurto[c.id];
    audioCurto[c.id] = fetch(API + '/cortes/' + c.id + '/voz', { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.erro || 'Áudio do curto indisponível.'); });
      return r.arrayBuffer();
    }).then(function (buf) {
      var Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Ctx) throw new Error('Este navegador não consegue recortar áudio.');
      var ctx = new Ctx(1, 16000, 16000);
      return new Promise(function (ok, erro) { ctx.decodeAudioData(buf.slice(0), ok, function () { erro(new Error('Não deu para ler o áudio do curto.')); }); })
        .then(function (dec) { return { buf: buf, pcm: dec.getChannelData(0), taxa: dec.sampleRate }; });
    });
    audioCurto[c.id].catch(function () { delete audioCurto[c.id]; });
    return audioCurto[c.id];
  }
  // Trechos de uma voz (segundos DENTRO do áudio do curto): da fala até a próxima fala (de qualquer voz).
  function trechosDaVoz(c, voz) {
    var f = lerFalantes(c); if (!f) return [];
    var ls = (f.linhas || []).slice().sort(function (a, b) { return a.s - b.s; }), dur = c.fim_s - c.inicio_s, out = [];
    ls.forEach(function (l, i) {
      if (l.voz !== voz) return;
      var a = Math.max(0, l.s - c.inicio_s), b = Math.min(dur, i + 1 < ls.length ? ls[i + 1].s - c.inicio_s : a + 6, a + 6);
      if (b - a >= 0.8) out.push([a, b]);
    });
    return out;
  }
  function ouvirVoz(c, voz, botao) {
    var tr = trechosDaVoz(c, voz);
    if (!tr.length) { aviso('Não há fala marcada desta voz.', true); return; }
    if (tocando && tocando.b === botao) { pararAudio(); return; }
    botao.disabled = true;
    baixarAudioCurto(c).then(function (d) {
      botao.disabled = false;
      var wav = montarWav(d, tr, 20), url = URL.createObjectURL(wav.blob);
      tocar(url, botao); if (tocando) tocando.url = url;
    }).catch(function (e) { botao.disabled = false; aviso(e.message, true); });
  }
  // Junta os trechos (até `max` s) com 0,3 s de silêncio entre eles e grava WAV PCM 16 bits mono.
  function montarWav(d, trechos, max) {
    var taxa = d.taxa, pausa = Math.round(taxa * 0.3), partes = [], total = 0;
    for (var i = 0; i < trechos.length && total < max * taxa; i++) {
      var a = Math.round(trechos[i][0] * taxa), b = Math.min(d.pcm.length, Math.round(trechos[i][1] * taxa), a + Math.round(max * taxa) - total);
      if (b <= a) continue;
      if (partes.length) { partes.push(new Float32Array(pausa)); total += pausa; }
      partes.push(d.pcm.subarray(a, b)); total += b - a;
    }
    var dv = new DataView(new ArrayBuffer(44 + total * 2)), o = 44;
    var txt = function (p, s) { for (var k = 0; k < s.length; k++) dv.setUint8(p + k, s.charCodeAt(k)); };
    txt(0, 'RIFF'); dv.setUint32(4, 36 + total * 2, true); txt(8, 'WAVE'); txt(12, 'fmt '); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, taxa, true); dv.setUint32(28, taxa * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); txt(36, 'data'); dv.setUint32(40, total * 2, true);
    partes.forEach(function (pt) { for (var k = 0; k < pt.length; k++, o += 2) { var x = Math.max(-1, Math.min(1, pt[k])); dv.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); } });
    return { blob: new Blob([dv.buffer], { type: 'audio/wav' }), s: Math.round(total / taxa * 10) / 10 };
  }
  function amostraNoElenco(c, voz, nome, botao) {
    if (!nome) { aviso('Escreva o nome desta voz antes de guardar a amostra.', true); return; }
    if (!ELENCO_R2) { aviso('O depósito de arquivos (R2) não está ligado: não dá para guardar amostra.', true); return; }
    var tr = trechosDaVoz(c, voz);
    var p = pessoaPorNome(nome);
    var pronto = p ? Promise.resolve(p) : confirmar(nome + ' ainda não está em Criadores. Cadastrar agora (você completa a ficha depois) e guardar esta voz?', 'Cadastrar e guardar').then(function (sim) {
      if (!sim) return null;
      return api('/criadores', { metodo: 'POST', corpo: { nome: nome } }).then(function (j) { return carregarElenco().then(function () { return ELENCO.find(function (x) { return x.id === j.id; }); }); });
    });
    botao.disabled = true;
    pronto.then(function (pessoa) {
      if (!pessoa) return null;
      return baixarAudioCurto(c).then(function (d) {
        var wav = montarWav(d, tr, 15);
        if (wav.s < 3) throw new Error('Esta voz fala pouco neste curto (' + wav.s + ' s). Guarde a amostra de um curto em que ela fala mais.');
        return fetch(API + '/criadores/' + pessoa.id + '/amostra?s=' + wav.s + '&corte=' + c.id, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'audio/wav' }, body: wav.blob })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || 'Não deu para guardar a amostra.'); return j; }); })
          .then(function () { return carregarElenco(); })
          .then(function () { aviso('Amostra de ' + wav.s + ' s guardada na ficha de ' + pessoa.nome + '. Os próximos curtos já usam.'); });
      });
    }).catch(function (e) { aviso(e.message, true); }).then(function () { botao.disabled = false; });
  }

  // ---------- PCs (agente que roda em casa e no trabalho) ----------
  var PAINEL = location.origin;
  function copiar(botao, texto) {
    var feito = function () { var t = botao.textContent; botao.textContent = 'Copiado'; setTimeout(function () { botao.textContent = t; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(feito, function () { aviso('Não consegui copiar: selecione o texto e copie.', true); });
    else aviso('Selecione o texto e copie.', true);
  }
  function blocoCmd(id, texto) {
    return '<pre class="cmd" id="' + id + '">' + esc(texto) + '<button type="button" class="mini" data-copiar="' + id + '">Copiar</button></pre>';
  }
  function ligarCopiar(box) {
    box.querySelectorAll('[data-copiar]').forEach(function (b) {
      b.onclick = function () { var pre = $(b.dataset.copiar); copiar(b, pre.firstChild.textContent); };
    });
  }
  var INSTALAR = 'winget install OpenJS.NodeJS.LTS\nwinget install yt-dlp.yt-dlp\nwinget install Gyan.FFmpeg';

  function LIGAR() {
    return 'cd C:\\Cortex\n' +
      'Invoke-WebRequest -UseBasicParsing ' + PAINEL + '/projetos/cortex/agente/cortex-agente.mjs -OutFile cortex-agente.mjs\n' +
      'node cortex-agente.mjs criar-atalho';
  }

  function abrirPCs() {
    api('/agentes').then(function (j) {
      var lista = j.agentes;
      var itens = lista.map(function (a) {
        var f = a.ferramentas || {};
        return '<div class="pc-item"><div class="pc-cab"><b>' + esc(a.nome) + '</b><span class="pc-st' + (a.online ? ' on' : '') + '">' + (a.online ? 'ONLINE' : 'OFFLINE') + '</span></div>' +
          '<div class="pc-det">' + (a.visto_em ? 'Visto por último ' + data(a.visto_em) : 'Ainda não falou com o painel') +
          (a.versao ? ' · agente ' + esc(a.versao) + (a.desatualizado ? ' (atualiza sozinho ao reiniciar)' : '') : '') +
          (f.ytdlp ? ' · yt-dlp ' + esc(f.ytdlp) : '') + '</div>' +
          '<div class="simnao"><span>Recebe os downloads de corte?</span><button type="button" data-baixa="' + a.id + '" data-v="1" class="' + (a.baixa_cortes ? 'on' : '') + '">Sim</button>' +
          '<button type="button" data-baixa="' + a.id + '" data-v="0" class="nao' + (a.baixa_cortes ? '' : ' on') + '">Não</button></div>' +
          // 18/11: pasta dos cortes escolhida aqui (antes só por comando no PC). "Usando agora" = o que o PC contou.
          (a.baixa_cortes ? '<form class="pc-pasta" data-pasta-form="' + a.id + '" novalidate>' +
            '<label class="campo"><span>Pasta dos cortes neste PC</span><input name="pasta" autocomplete="off" spellcheck="false" maxlength="240" value="' + esc(a.pasta || a.pasta_atual || '') + '" placeholder="D:\\Meus Documentos\\Vídeos\\Cortex"></label>' +
            '<p class="pc-det">' + (a.pasta_atual ? 'Usando agora: <code>' + esc(a.pasta_atual) + '</code>' : 'O PC ainda não contou qual pasta usa (precisa do agente 1.8.3, que chega sozinho).') +
            (a.pasta && a.pasta_atual && a.pasta !== a.pasta_atual ? '<br><b style="color:var(--curto)">Pasta nova salva: o PC passa a usar no próximo download.</b>' : '') + '</p>' +
            '<p class="msg-form"></p><div class="acoes"><button class="btn btn-fino" type="submit">Salvar pasta</button></div></form>' : '') +
          '<div class="acoes"><button type="button" class="btn btn-perigo btn-fino" data-desligar="' + a.id + '" data-nome="' + esc(a.nome) + '">Desconectar</button></div></div>';
      }).join('');
      abrirGaveta('PCs conectados',
        '<p style="margin:0;color:var(--metal);font-size:.84rem">O painel decide; o PC só baixa. Buscar o texto de um vídeo qualquer PC ligado faz. O vídeo do corte vai só para o PC marcado com <b>Sim</b> em "Recebe os downloads".</p>' +
        (lista.length ? '<div class="pcs">' + itens + '</div>' : '<p class="alerta">Nenhum PC conectado ainda. Conecte o primeiro abaixo.</p>') +
        (lista.length ? '<div class="passo"><h3><i>⏻</i>Ligar e desligar o Cortex num PC já conectado</h3>' +
          '<p>Se ainda não tem o atalho <b>Cortex - ligar e desligar</b> na área de trabalho desse PC, abra o PowerShell nele e cole:</p>' + blocoCmd('cmd-atalho', LIGAR()) +
          '<p>Dois cliques no atalho liga; dois cliques de novo desliga.</p></div>' : '') +
        '<form class="passo" id="f-pc" novalidate><h3><i>+</i>Conectar um PC</h3>' +
        '<label class="campo"><span>Nome do PC</span><input name="nome" data-mask="upper" maxlength="40" placeholder="CASA, TRABALHO…"></label>' +
        '<p class="msg-form" id="msg-pc"></p><div class="acoes"><button class="btn btn-cor" type="submit">Gerar chave e instruções</button></div></form>',
        function (box) {
          if (window.Campos) Campos.aplicar(box);
          ligarCopiar(box);
          box.querySelectorAll('[data-baixa]').forEach(function (b) {
            b.onclick = function () {
              api('/agentes/' + b.dataset.baixa, { metodo: 'PATCH', corpo: { baixa_cortes: b.dataset.v === '1' } })
                .then(function () { abrirPCs(); carregar(); }).catch(function (e) { aviso(e.message, true); });
            };
          });
          box.querySelectorAll('[data-pasta-form]').forEach(function (f) {
            f.onsubmit = function (ev) {
              ev.preventDefault();
              var btn = f.querySelector('[type=submit]'), msg = f.querySelector('.msg-form');
              btn.disabled = true; msg.textContent = '';
              api('/agentes/' + f.dataset.pastaForm, { metodo: 'PATCH', corpo: { pasta: f.pasta.value } })
                .then(function () { aviso('Pasta salva. O PC passa a usar no próximo download.'); abrirPCs(); })
                .catch(function (e) { btn.disabled = false; msg.textContent = e.message; });
            };
          });
          box.querySelectorAll('[data-desligar]').forEach(function (b) {
            b.onclick = function () {
              confirmar('Desconectar o PC ' + b.dataset.nome + '? A chave dele para de valer na hora. Para voltar, gere uma chave nova.', 'Desconectar').then(function (sim) {
                if (!sim) return;
                api('/agentes/' + b.dataset.desligar, { metodo: 'DELETE' }).then(function () { aviso('PC desconectado.'); abrirPCs(); carregar(); })
                  .catch(function (e) { aviso(e.message, true); });
              });
            };
          });
          box.querySelector('#f-pc').onsubmit = function (ev) {
            ev.preventDefault();
            var nome = this.nome.value.trim(), msg = box.querySelector('#msg-pc'), btn = this.querySelector('[type=submit]');
            if (!nome) { msg.textContent = 'Dê um nome ao PC.'; return; }
            btn.disabled = true;
            api('/agentes', { metodo: 'POST', corpo: { nome: nome } }).then(function (r) { mostrarChave(r); carregar(); })
              .catch(function (e) { msg.textContent = e.message; btn.disabled = false; });
          };
        });
    }).catch(function (e) { aviso(e.message, true); });
  }

  function mostrarChave(r) {
    var conectar = 'mkdir C:\\Cortex -Force | Out-Null; cd C:\\Cortex\n' +
      'Invoke-WebRequest -UseBasicParsing ' + PAINEL + '/projetos/cortex/agente/cortex-agente.mjs -OutFile cortex-agente.mjs\n' +
      'node cortex-agente.mjs conectar ' + PAINEL + ' ' + r.chave;
    var ligar = LIGAR();
    abrirGaveta('Conectar o PC ' + r.nome,
      '<p class="alerta">A chave deste PC aparece <b>só agora</b>. Faça os passos com esta tela aberta, <b>no próprio PC ' + esc(r.nome) + '</b>. Se perder, desconecte e gere outra.</p>' +
      '<div class="passo"><h3><i>1</i>Instalar os programas (só na primeira vez)</h3><p>Abra o <b>PowerShell</b> (menu Iniciar › digite PowerShell) e rode uma linha por vez. Depois <b>feche e abra o PowerShell de novo</b>.</p>' + blocoCmd('cmd1', INSTALAR) + '</div>' +
      '<div class="passo"><h3><i>2</i>Baixar o agente e conectar</h3><p>No PowerShell novo, cole tudo de uma vez:</p>' + blocoCmd('cmd2', conectar) +
      '<p>Deve aparecer <b>"Conectado! Este PC aparece no painel como ' + esc(r.nome) + '"</b>.</p></div>' +
      '<div class="passo"><h3><i>3</i>Criar o atalho de ligar e desligar</h3><p>No mesmo PowerShell, cole:</p>' + blocoCmd('cmd3', ligar) +
      '<p>Aparece na área de trabalho o atalho <b>Cortex - ligar e desligar</b>, e o Cortex já fica <b>ligado</b> (minimizado na barra de tarefas). Daqui pra frente:</p>' +
      '<p>• <b>Dois cliques no atalho</b> com ele desligado → liga.<br>• <b>Dois cliques de novo</b> → desliga. Se estiver baixando algo, o trabalho volta para a fila e nada se perde.<br>• Desligado, não roda nada no PC. O que você importar no painel espera até ligar.</p>' +
      '<p>Os cortes caem em <b>Vídeos › Cortex</b>, uma pasta por vídeo, com Longos, Curtos (sem layout) e Shorts (verticais legendados) separados e um .txt com título, descrição e tags ao lado de cada arquivo.</p></div>' +
      '<div class="acoes"><button class="btn" type="button" id="pc-voltar">Voltar para PCs</button></div>',
      function (box) { ligarCopiar(box); box.querySelector('#pc-voltar').onclick = abrirPCs; });
  }

  // ---------- início e atualização ----------
  carregar();
  // O PC trabalha sozinho: a cada 20 s o quadro se atualiza (só com a aba visível).
  setInterval(function () { if (!document.hidden && $('gaveta').hidden) carregar(); }, 30000);   // 19/11: 30 s (poupa o limite diário de leituras do D1)
  document.addEventListener('visibilitychange', function () { if (!document.hidden) carregar(); });
})();
