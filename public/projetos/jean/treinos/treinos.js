// Treinos da Jean - a tela (29/12/2026). Claude (Opus 5.5), Lab Hub.
// Tudo vem de GET /api/p/jean/treinos (projetos/jean/treinos.js no servidor). O plano é
// montado pelo servidor a partir do perfil (regras fixas, sem IA); aqui só se mostra, troca
// exercício, registra o treino feito e o peso. Cada mudança grava e recarrega.
// Desde 29/12 o plano é uma SEQUÊNCIA (peito e tríceps → costas e bíceps → pernas e ombros...)
// que anda pelos treinos feitos, não pelo dia da semana.
(function () {
  'use strict';
  var API = '/api/p/jean/treinos';
  var DESENHOS = '/projetos/jean/treinos/desenhos/';
  var $ = function (id) { return document.getElementById(id); };
  var principal = $('conteudo'), janela = $('janela'), form = $('janela-form');
  var estado = null, aba = 'hoje', ver = null, voltarFoco = null, aoSalvar = null;
  var filtro = { local: 'todos', grupo: 'todos' };
  var DIVISAO_TXT = {
    'pt-cb-po': 'Cada músculo com bastante volume num dia só. Bom para 3 a 6 idas por semana.',
    'sup-inf': 'Cada músculo duas vezes a cada 4 treinos. Bom para 4 idas por semana.',
    'corpo-inteiro': 'O corpo todo em cada treino. Bom para quem vai 2 ou 3 vezes por semana.',
  };
  var LOCAL = { academia: 'Academia', casa: 'Casa', descanso: 'Descanso', outra: 'Outra' };
  var NIVEL = { iniciante: 'Iniciante', intermediario: 'Intermediário', avancado: 'Avançado' };
  var NIVEL_EX = ['', 'iniciante', 'intermediário', 'avançado'];
  var DORES = { joelho: 'Joelho', ombro: 'Ombro', lombar: 'Lombar / coluna', punho: 'Punho' };
  var ESFORCO = [[3, 'Leve'], [5, 'Moderado'], [7, 'Puxado'], [9, 'Muito puxado']];

  // ------------------------------------------------ utilidades
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return String(n).replace('.', ','); }
  function dataCurta(d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function aviso(txt) {
    var a = $('aviso'); a.textContent = txt; a.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(function () { a.hidden = true; }, 3500);
  }
  function irParaEntrar() { location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search)); }
  function ex(id) { return estado.porId[id] || { id: id, nome: id, musculos: [], como: [], erros: [], evitar: [], grupo: '' }; }
  function grupoNome(g) { return estado.catalogo.grupos[g] || g; }
  function doresDe(t) {
    t = semAcento(t); var d = [];
    if (/joelho/.test(t)) d.push('joelho');
    if (/ombro/.test(t)) d.push('ombro');
    if (/lombar|coluna|costas|hernia/.test(t)) d.push('lombar');
    if (/punho|pulso/.test(t)) d.push('punho');
    return d;
  }
  function permitido(e) {
    var p = estado.perfil || { limitacoes: '', equipamento: [] };
    var dores = doresDe(p.limitacoes), eq = p.equipamento || [];
    if (e.evitar.some(function (d) { return dores.indexOf(d) >= 0; })) return false;
    if (e.local === 'casa' && e.equip && eq.indexOf(e.equip) < 0 && !(e.equip === 'elastico' && eq.indexOf('halteres') >= 0)) return false;
    return true;
  }
  function alternativas(id, local) {
    var e = ex(id);
    return estado.catalogo.exercicios.filter(function (o) {
      return o.id !== id && o.grupo === e.grupo && (o.local === local || (o.tipo === 'core' && e.tipo === 'core')) && permitido(o);
    });
  }
  function topo(reps) { var m = String(reps || '').match(/(\d+)\s*s?\s*$/); return m ? Number(m[1]) : 10; } // "10-12" -> 12, "30 s" -> 30
  function ehTempo(p) { return /s$/.test(String(p.reps || '').trim()); }

  function chamar(metodo, caminho, corpo) {
    return fetch(API + caminho, {
      method: metodo, credentials: 'same-origin',
      headers: corpo ? { 'content-type': 'application/json' } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    }).then(function (r) {
      if (r.status === 401) { irParaEntrar(); throw new Error('Sessão expirada.'); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.erro || 'Não deu certo (' + r.status + ').');
        return j;
      });
    }, function () { throw new Error('Sem conexão. Confira a internet e tente de novo.'); });
  }

  // ------------------------------------------------ carregar e desenhar
  function receber(j) {
    estado = j;
    estado.porId = {};
    j.catalogo.exercicios.forEach(function (e) { estado.porId[e.id] = e; });
    // depois de salvar um treino, a tela já mostra o próximo da sequência
    if (j.plano) ver = j.proximos.academia.chave;
  }
  function treinosDoPlano() { var p = estado.plano; return p ? p.ordem.concat(p.casa) : []; }
  function carregar() {
    principal.setAttribute('aria-busy', 'true');
    return chamar('GET', '').then(function (j) { receber(j); desenhar(); }).catch(function (e) {
      principal.innerHTML = '<div class="comeco"><h2>Não consegui abrir os treinos</h2><p>' + esc(e.message) + '</p><div class="form-acoes"><button type="button" class="botao principal" id="tentar">Tentar de novo</button></div></div>';
      $('tentar').onclick = carregar;
    }).then(function () { principal.setAttribute('aria-busy', 'false'); });
  }
  // grava e redesenha com o estado que o servidor devolve
  function gravar(metodo, caminho, corpo) { return chamar(metodo, caminho, corpo).then(function (j) { receber(j); desenhar(); return j; }); }

  function desenhar() {
    var temPerfil = !!estado.perfil;
    $('abas').hidden = $('perfil').hidden = !temPerfil;
    if (!temPerfil) { principal.innerHTML = comeco(); ligarPerfil(principal, false); return; }
    Array.prototype.forEach.call($('abas').querySelectorAll('button'), function (b) {
      if (b.dataset.aba === aba) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    principal.innerHTML = aba === 'plano' ? telaPlano() : aba === 'exercicios' ? telaExercicios() : aba === 'progresso' ? telaProgresso() : telaHoje();
    if (window.Campos) Campos.aplicar(principal);
    if (aba === 'exercicios') ligarFiltros();
    if (aba === 'progresso') ligarPeso();
    if (aba === 'hoje') ligarHoje();
  }

  $('abas').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-aba]');
    if (!b || b.dataset.aba === aba) return;
    pararRelogio();
    aba = b.dataset.aba;
    history.replaceState(null, '', aba === 'hoje' ? location.pathname : '#' + aba);
    desenhar();
    principal.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  $('perfil').onclick = function () { abrirPerfil(this); };

  // ------------------------------------------------ perfil (primeira vez e "Meu perfil")
  function comeco() {
    return '<div class="comeco"><h2>Vamos montar seus treinos</h2>' +
      '<p>Responda 4 coisas e eu monto a sequência: na academia um treino depois do outro, não importa o dia da semana (faltou um dia, o próximo continua o mesmo), e calistenia (sem aparelhos, em casa) para os dias em que você não for. O foco é condicionamento e perda de peso: força para manter os músculos e cardio no fim.</p>' +
      '<form id="form-perfil" novalidate>' + camposPerfil(null) +
      '<p class="erro" id="perfil-erro" role="alert" hidden></p>' +
      '<div class="form-acoes"><button type="submit" class="botao principal">Montar meu plano</button><a class="botao leve" href="/projetos/jean/">Agora não</a></div>' +
      '<p class="aviso-saude">Não substitui orientação de médico ou educador físico. Dor forte, tontura ou falta de ar fora do normal: pare.</p>' +
      '</form></div>';
  }
  function radios(nome, opcoes, atual, legenda, classe) {
    return '<fieldset class="opcoes' + (classe ? ' ' + classe : '') + '"><legend>' + legenda + '</legend>' + opcoes.map(function (o) {
      return '<label><input type="radio" name="' + nome + '" value="' + o[0] + '"' + (String(atual) === String(o[0]) ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
    }).join('') + '</fieldset>';
  }
  function camposPerfil(p) {
    var partes = String(p && p.limitacoes || '').split(';');
    var dores = p ? doresDe(partes[0]) : [];
    var outra = partes.slice(1).join(';').trim();
    var div = p ? p.divisao : 'pt-cb-po', sem = p ? p.semana : { academia: 4, casa: 1 };
    var h = '<fieldset class="opcoes"><legend>Seu nível hoje</legend>' +
      ['iniciante', 'intermediario', 'avancado'].map(function (n) {
        return '<label><input type="radio" name="nivel" value="' + n + '"' + ((p ? p.nivel : 'iniciante') === n ? ' checked' : '') + '><span>' + NIVEL[n] + '</span></label>';
      }).join('') + '</fieldset>' +
      '<p class="resumo-semana">Iniciante: parado ou voltando agora. Intermediário: treina há uns meses. Avançado: treina há mais de um ano.</p>' +
      '<fieldset class="opcoes divisoes"><legend>Como você divide a academia</legend>' +
      Object.keys(estado.divisoes).map(function (k) {
        var d = estado.divisoes[k];
        return '<label><input type="radio" name="divisao" value="' + k + '"' + (div === k ? ' checked' : '') + '><span><b>' + esc(d.ordem.map(function (o) { return o.titulo.replace(/ \(.*\)$/, ''); }).join(' → ')) + '</b>' +
          '<small>' + (k === 'pt-cb-po' ? 'O seu jeito, com antebraço e abdômen encaixados. ' : '') + esc(DIVISAO_TXT[k] || '') + '</small></span></label>';
      }).join('') + '</fieldset>' +
      '<div id="comecar-box"></div>' +
      radios('vezes-academia', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], sem.academia, 'Quantas vezes por semana você quer ir à academia', 'numeros') +
      radios('vezes-casa', [[0, 'Nenhuma'], [1, '1'], [2, '2'], [3, '3']], sem.casa, 'E calistenia em casa, nos dias sem academia', 'numeros') +
      '<p class="resumo-semana" id="resumo-semana" aria-live="polite"></p>' +
      '<fieldset class="opcoes"><legend>Tempo por treino</legend>' +
      [30, 45, 60, 75, 90].map(function (m) {
        return '<label><input type="radio" name="minutos" value="' + m + '"' + ((p ? p.minutos : 60) === m ? ' checked' : '') + '><span>' + m + ' min</span></label>';
      }).join('') + '</fieldset>' +
      '<fieldset class="opcoes"><legend>O que você tem em casa (pode ser nada)</legend>' +
      Object.keys(estado.catalogo.equipamentos).map(function (k) {
        return '<label><input type="checkbox" name="equip" value="' + k + '"' + (p && p.equipamento.indexOf(k) >= 0 ? ' checked' : '') + '><span>' + esc(estado.catalogo.equipamentos[k]) + '</span></label>';
      }).join('') + '</fieldset>' +
      '<fieldset class="opcoes"><legend>Sente dor ou tem cuidado com (tiro os exercícios de risco)</legend>' +
      Object.keys(DORES).map(function (k) {
        return '<label><input type="checkbox" name="dor" value="' + k + '"' + (dores.indexOf(k) >= 0 ? ' checked' : '') + '><span>' + DORES[k] + '</span></label>';
      }).join('') + '</fieldset>' +
      '<label class="campo"><span>Outra observação (opcional)</span><input name="outra" data-mask="upper" maxlength="120" value="' + esc(outra) + '" autocomplete="off"></label>';
    return h;
  }
  // "Por qual começar": muda com a divisão escolhida. No perfil já salvo, o padrão é continuar.
  function desenharComecar(box) {
    var alvo = box.querySelector('#comecar-box'); if (!alvo) return;
    var div = (box.querySelector('input[name="divisao"]:checked') || {}).value || 'pt-cb-po';
    if (alvo.dataset.div === div) return;
    var atual = (alvo.querySelector('input:checked') || {}).value;
    alvo.dataset.div = div;
    var ops = estado.divisoes[div].ordem.map(function (o) { return [o.chave, o.titulo.replace(/ \(.*\)$/, '')]; });
    var continuar = estado.perfil && estado.perfil.divisao === div;
    if (continuar) ops.unshift(['', 'Continuar de onde parei']);
    alvo.innerHTML = radios('comecar', ops, atual && ops.some(function (o) { return o[0] === atual; }) ? atual : ops[0][0], continuar ? 'Próximo treino na academia' : 'Qual treino você faz hoje (ou o próximo)?');
  }
  function lerPerfil(box) {
    var val = function (n) { var i = box.querySelector('input[name="' + n + '"]:checked'); return i ? i.value : null; };
    var marcados = function (n) { return Array.prototype.map.call(box.querySelectorAll('input[name="' + n + '"]:checked'), function (i) { return i.value; }); };
    var outra = (box.querySelector('input[name="outra"]').value || '').trim();
    return { nivel: val('nivel'), divisao: val('divisao'), comecar: val('comecar') || null, semana: { academia: Number(val('vezes-academia')) || 0, casa: Number(val('vezes-casa')) || 0 }, minutos: Number(val('minutos')), equipamento: marcados('equip'), limitacoes: marcados('dor').join(', ') + (outra ? '; ' + outra : '') };
  }
  function resumoSemana(box) {
    desenharComecar(box);
    var p = lerPerfil(box), a = p.semana.academia, c = p.semana.casa, n = estado.divisoes[p.divisao || 'pt-cb-po'].ordem.length;
    var el = box.querySelector('#resumo-semana'); if (!el) return;
    var t = a + ' na academia' + (c ? ' + ' + c + ' em casa' : '') + ' = ' + (a + c) + (a + c === 1 ? ' treino' : ' treinos') + ' e ' + (7 - a - c) + (7 - a - c === 1 ? ' dia' : ' dias') + ' de descanso. ';
    t += a >= n ? 'A sequência de ' + n + ' treinos dá uma volta a cada ' + num(Math.round(n / a * 7 * 10) / 10) + ' dias.' : 'Com ' + a + ' por semana a sequência de ' + n + ' demora mais de uma semana para fechar: considere outra divisão.';
    el.textContent = a + c > 6 ? 'No máximo 6 treinos na semana: deixe pelo menos um dia de descanso.' : t;
  }
  function ligarPerfil(box, naJanela) {
    if (window.Campos) Campos.aplicar(box);
    resumoSemana(box);
    box.addEventListener('change', function () { resumoSemana(box); });
    if (naJanela) return;
    $('form-perfil').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var erro = $('perfil-erro'); erro.hidden = true;
      var b = this.querySelector('[type="submit"]'); b.disabled = true;
      gravar('PUT', '/perfil', lerPerfil(this)).then(function () { aviso('Plano montado. Este é o seu próximo treino.'); principal.focus(); })
        .catch(function (e) { erro.textContent = e.message; erro.hidden = false; b.disabled = false; });
    });
  }
  function abrirPerfil(opener) {
    abrir('Meu perfil', '<p class="confirmar-texto">Ao salvar, eu refaço o plano. Trocas de exercício feitas à mão voltam ao padrão; os treinos registrados e o peso ficam.</p>' + camposPerfil(estado.perfil),
      '<button type="button" class="botao leve" data-acao="cancelar">Cancelar</button><button type="submit" class="botao principal" data-acao="salvar">Salvar e refazer o plano</button>',
      { salvar: function () { return gravar('PUT', '/perfil', lerPerfil($('janela-corpo'))).then(function () { fechar(); aviso('Plano refeito.'); }); } }, opener);
    ligarPerfil($('janela-corpo'), true);
  }

  // ------------------------------------------------ Hoje
  function prescrTexto(p, d) {
    if (d.local === 'casa') return d.circuito.trabalho + ' s fazendo · ' + d.circuito.pausa + ' s parado';
    return p.series + ' × ' + p.reps + ' · descanso ' + p.descanso;
  }
  function quando(u) { return u.dias_atras === 0 ? 'hoje' : u.dias_atras === 1 ? 'ontem' : 'há ' + u.dias_atras + ' dias'; }
  function telaHoje() {
    var plano = estado.plano;
    if (!plano) return '<div class="comeco"><h2>Sem plano ainda</h2><p>Abra "Meu perfil" e salve para eu montar a sequência.</p></div>';
    var px = estado.proximos, d = plano.treinos[ver], casa = d.local === 'casa';
    var proximo = ver === (casa ? px.casa.chave : px.academia.chave);
    var ult = px.academia.ultima;
    var opcao = function (k) { var t = plano.treinos[k]; return '<option value="' + k + '"' + (k === ver ? ' selected' : '') + '>' + esc(t.titulo) + (k === px.academia.chave || k === px.casa.chave ? ' (próximo)' : '') + '</option>'; };
    var h = '<div class="hoje-topo"><div><span class="selo ' + d.local + '">' + LOCAL[d.local] + '</span>' +
      '<h2>' + (proximo ? 'Próximo: ' : '') + esc(d.titulo) + '</h2>' +
      (proximo ? '<p>' + (casa ? 'Circuito para os dias sem academia.' : ult ? 'Último na academia: ' + esc(ult.titulo) + ', ' + quando(ult) + '.' : 'Primeiro treino da sequência.') + '</p>'
        : '<p>Fora da ordem. Ao salvar, a sequência continua a partir deste treino.</p>') + '</div>' +
      '<div class="lado"><label class="sr" for="outro-treino">Fazer outro treino</label><select id="outro-treino" class="botao">' +
      '<optgroup label="Academia">' + plano.ordem.map(opcao).join('') + '</optgroup><optgroup label="Em casa">' + plano.casa.map(opcao).join('') + '</optgroup>' +
      '</select><button type="button" class="botao" id="outra-atividade">Outra atividade</button></div></div>';
    if (!casa && proximo && ult && ult.dias_atras >= 10) h += '<p class="passo-a"><b>Faz ' + ult.dias_atras + ' dias sem academia.</b> Hoje use uns 10% menos carga e volte ao normal no próximo.</p>';
    h += '<p class="passo-a"><b>Aquecimento:</b> ' + esc(d.aquecimento) + '</p>';
    if (casa) h += '<div class="circuito"><ol class="exercicios" id="lista-ex">' + d.exercicios.map(function (p, i) { return cartaoCasa(p, i, d); }).join('') + '</ol>' + relogio(d) + '</div>';
    else h += '<ol class="exercicios" id="lista-ex">' + d.exercicios.map(function (p, i) { return cartaoAcademia(p, i, d); }).join('') + (d.cardio ? cartaoCardio(d) : '') + '</ol>';
    h += '<p class="passo-a" style="margin-top:.9rem">' + esc(d.dica) + '</p>' + salvarTreino(d);
    h += feitosHoje();
    return h;
  }
  function cabecalhoEx(p, i, extra) {
    var e = ex(p.id);
    return '<div class="ex-topo"><span class="numero">' + (i + 1) + '</span><div class="ex-nome"><h3>' + esc(e.nome) + '</h3>' +
      '<small>' + esc(e.musculos.join(', ')) + '</small>' + extra + '</div>' +
      (e.desenho
        ? '<button type="button" class="icone mini-desenho" data-ficha="' + esc(p.id) + '" aria-label="Ver o desenho e como fazer: ' + esc(e.nome) + '"><img src="' + DESENHOS + e.desenho + '-1.webp" alt="" width="44" height="44" loading="lazy"></button></div>'
        : '<button type="button" class="icone" data-ficha="' + esc(p.id) + '" aria-label="Como fazer: ' + esc(e.nome) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg></button></div>');
  }
  function cartaoAcademia(p, i, d) {
    var sug = estado.sugestoes[p.id], ult = estado.ultimas[p.id];
    var tempo = ehTempo(p);
    var series = [];
    for (var s = 0; s < p.series; s++) {
      var u = ult && ult.series[s];
      series.push({ reps: u ? u.reps : topo(p.reps), kg: u && u.kg ? u.kg : '' });
    }
    var extra = '<div class="ex-prescr">' + esc(prescrTexto(p, d)) + '</div>' +
      (sug ? '<div class="ex-dica">Última vez: ' + esc(sug.ultima) + ' → ' + esc(sug.proxima) + '</div>' : '');
    return '<li class="ex" data-ex="' + esc(p.id) + '">' + cabecalhoEx(p, i, extra) +
      '<div class="series">' + series.map(function (x, k) { return linhaSerie(p.id, k, x, tempo); }).join('') + '</div>' +
      '<div class="series-acoes"><button type="button" class="botao leve" data-serie="mais">+ série</button><button type="button" class="botao leve" data-serie="menos">− série</button></div></li>';
  }
  function linhaSerie(id, k, x, tempo) {
    var n = ex(id).nome;
    return '<div class="serie"><span>' + (k + 1) + 'ª</span>' +
      '<label><small>' + (tempo ? 'seg' : 'reps') + '</small><input type="number" inputmode="numeric" min="0" max="500" data-campo="reps" value="' + esc(x.reps) + '" aria-label="' + esc(n) + ', série ' + (k + 1) + ', ' + (tempo ? 'segundos' : 'repetições') + '"></label>' +
      '<label><small>kg</small><input type="number" inputmode="decimal" min="0" max="500" step="0.5" data-campo="kg" value="' + esc(x.kg) + '" placeholder="-" aria-label="' + esc(n) + ', série ' + (k + 1) + ', carga em kg"></label></div>';
  }
  function cartaoCardio(d) {
    var e = ex(d.cardio.id);
    return '<li class="ex cardio-fim">' + cabecalhoEx({ id: d.cardio.id }, d.exercicios.length, '<div class="ex-prescr">' + d.cardio.minutos + ' min, ritmo em que dá para falar mas não cantar</div>') + '</li>';
  }
  function cartaoCasa(p, i, d) {
    return '<li class="ex" data-ex="' + esc(p.id) + '" data-i="' + i + '">' + cabecalhoEx(p, i, '<div class="ex-prescr">' + esc(prescrTexto(p, d)) + '</div>') + '</li>';
  }
  function relogio(d) {
    var c = d.circuito;
    return '<div class="bloco relogio" id="relogio"><div class="fase" id="rel-fase">Circuito</div>' +
      '<div class="tempo" id="rel-tempo">' + c.voltas + '×</div>' +
      '<div class="qual" id="rel-qual" aria-live="polite">' + c.voltas + ' voltas de ' + d.exercicios.length + ' exercícios<small>' + c.trabalho + ' s fazendo · ' + c.pausa + ' s parado · ' + esc(c.entre_voltas) + ' entre voltas</small></div>' +
      '<div class="botoes"><button type="button" class="botao principal" id="rel-ir">Começar</button><button type="button" class="botao" id="rel-pular" hidden>Pular</button><button type="button" class="botao leve" id="rel-parar" hidden>Parar</button></div></div>';
  }
  function salvarTreino(d) {
    var casa = d.local === 'casa';
    return '<div class="bloco salvar-treino"><h3>Terminou?</h3><div class="linha-campos">' +
      (casa ? '<label class="campo"><span>Voltas feitas</span><input type="number" inputmode="numeric" min="0" max="20" id="voltas" value="' + d.circuito.voltas + '"></label>'
        : '<label class="campo"><span>Duração (min)</span><input type="number" inputmode="numeric" min="1" max="600" id="duracao" value="' + estado.perfil.minutos + '"></label>') +
      '<fieldset class="opcoes" style="margin:0"><legend>Como foi?</legend>' + ESFORCO.map(function (x) {
        return '<label><input type="radio" name="esforco" value="' + x[0] + '"><span>' + x[1] + '</span></label>';
      }).join('') + '</fieldset></div>' +
      '<p class="erro" id="salvar-erro" role="alert" hidden style="margin-left:0"></p>' +
      '<div class="form-acoes"><button type="button" class="botao principal" id="salvar-treino">Salvar treino</button></div></div>';
  }
  function feitosHoje() {
    var l = estado.feito_hoje;
    if (!l.length) return '';
    return '<section class="feitos" aria-label="Registrado hoje"><h3 class="sr">Registrado hoje</h3>' + l.map(function (s) {
      return '<div class="feito"><svg viewBox="0 0 24 24" aria-hidden="true" style="color:var(--ok)"><path d="M5 12l5 5 9-10" /></svg><div><b>' + esc(s.titulo) + '</b><small>' +
        esc(resumoSessao(s)) + '</small></div><button type="button" class="icone" data-apagar-sessao="' + s.id + '" aria-label="Apagar o registro: ' + esc(s.titulo) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" /></svg></button></div>';
    }).join('') + '</section>';
  }
  function resumoSessao(s) {
    var t = [LOCAL[s.local]];
    if (s.exercicios.length) t.push(s.exercicios.length + ' exercícios');
    if (s.minutos) t.push(s.minutos + ' min');
    var esf = ESFORCO.filter(function (x) { return x[0] === s.esforco; })[0];
    if (esf) t.push(esf[1].toLowerCase());
    return t.join(' · ');
  }
  function ligarHoje() {
    var sel = $('outro-treino');
    if (sel) sel.onchange = function () { pararRelogio(); ver = this.value; desenhar(); $('outro-treino').focus(); };
    var oa = $('outra-atividade'); if (oa) oa.onclick = function () { abrirOutra(this); };
    var lista = $('lista-ex');
    if (lista) lista.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-serie]');
      if (!b) return;
      var li = b.closest('.ex'), box = li.querySelector('.series'), n = box.children.length;
      if (b.dataset.serie === 'mais' && n < 10) {
        var ultima = box.lastElementChild;
        var x = { reps: ultima ? ultima.querySelector('[data-campo="reps"]').value : 10, kg: ultima ? ultima.querySelector('[data-campo="kg"]').value : '' };
        box.insertAdjacentHTML('beforeend', linhaSerie(li.dataset.ex, n, x, ultima && /seg/.test(ultima.querySelector('small').textContent)));
        box.lastElementChild.querySelector('input').focus();
      } else if (b.dataset.serie === 'menos' && n > 1) box.removeChild(box.lastElementChild);
    });
    var st = $('salvar-treino'); if (st) st.onclick = salvarHoje;
    if ($('rel-ir')) ligarRelogio();
  }
  function salvarHoje() {
    var d = estado.plano.treinos[ver], erro = $('salvar-erro'); erro.hidden = true;
    var esf = principal.querySelector('input[name="esforco"]:checked');
    var corpo = { local: d.local, titulo: d.titulo, treino: ver, esforco: esf ? Number(esf.value) : null, exercicios: [] };
    if (d.local === 'casa') {
      var voltas = Number($('voltas').value) || 0;
      corpo.exercicios = d.exercicios.map(function (p) { return { id: p.id, series: [], voltas: voltas }; });
      corpo.minutos = Math.max(5, Math.round(voltas * d.exercicios.length * (d.circuito.trabalho + d.circuito.pausa) / 60 + 5));
      corpo.nota = voltas + ' voltas do circuito';
    } else {
      corpo.minutos = Number($('duracao').value) || null;
      Array.prototype.forEach.call(principal.querySelectorAll('#lista-ex .ex[data-ex]'), function (li) {
        var series = Array.prototype.map.call(li.querySelectorAll('.serie'), function (s) {
          return { reps: Number(s.querySelector('[data-campo="reps"]').value) || 0, kg: s.querySelector('[data-campo="kg"]').value || 0 };
        }).filter(function (s) { return s.reps > 0; });
        if (series.length) corpo.exercicios.push({ id: li.dataset.ex, series: series });
      });
      if (!corpo.exercicios.length) { erro.textContent = 'Preencha as repetições de pelo menos um exercício.'; erro.hidden = false; return; }
    }
    var b = $('salvar-treino'); b.disabled = true;
    gravar('POST', '/sessoes', corpo).then(function (j) {
      aviso('Treino salvo' + (j.registrado && j.registrado.habito ? ' e hábito "' + j.registrado.habito + '" marcado' : '') + '. Próximo: ' + estado.plano.treinos[estado.proximos.academia.chave].titulo + '.');
      window.scrollTo(0, 0);
    }).catch(function (e) { erro.textContent = e.message; erro.hidden = false; b.disabled = false; });
  }
  function abrirOutra(opener) {
    abrir('Outra atividade',
      '<label class="campo"><span>O que você fez</span><input id="o-titulo" data-mask="upper" maxlength="60" placeholder="FUTEBOL, CAMINHADA, BIKE..." autocomplete="off"></label>' +
      '<label class="campo"><span>Quantos minutos</span><input id="o-min" type="number" inputmode="numeric" min="1" max="600"></label>' +
      '<fieldset class="opcoes"><legend>Como foi?</legend>' + ESFORCO.map(function (x) { return '<label><input type="radio" name="o-esf" value="' + x[0] + '"><span>' + x[1] + '</span></label>'; }).join('') + '</fieldset>',
      '<button type="button" class="botao leve" data-acao="cancelar">Cancelar</button><button type="submit" class="botao principal" data-acao="salvar">Salvar</button>',
      { salvar: function () {
        var t = $('o-titulo').value.trim(), m = Number($('o-min').value);
        if (!t) throw new Error('Diga o que você fez.');
        if (!m) throw new Error('Quantos minutos durou?');
        var esf = janela.querySelector('input[name="o-esf"]:checked');
        return gravar('POST', '/sessoes', { local: 'outra', titulo: t.charAt(0) + t.slice(1).toLowerCase(), minutos: m, esforco: esf ? Number(esf.value) : null }).then(function () { fechar(); aviso('Atividade salva.'); });
      } }, opener);
  }

  // relógio do circuito (casa): prepara 10 s, depois trabalho/pausa por exercício, descanso entre voltas
  var rel = null;
  function montarSequencia(d) {
    var c = d.circuito, seq = [{ fase: 'prepare', s: 10, i: 0, volta: 1 }];
    for (var v = 1; v <= c.voltas; v++) {
      d.exercicios.forEach(function (p, i) {
        seq.push({ fase: 'trabalho', s: c.trabalho, i: i, volta: v });
        var ultimo = i === d.exercicios.length - 1;
        if (!ultimo) seq.push({ fase: 'pausa', s: c.pausa, i: i + 1, volta: v });
        else if (v < c.voltas) seq.push({ fase: 'volta', s: 90, i: 0, volta: v + 1 });
      });
    }
    return seq;
  }
  function ligarRelogio() {
    $('rel-ir').onclick = function () {
      if (!rel) { rel = { seq: montarSequencia(estado.plano.treinos[ver]), passo: 0, fim: 0, pausado: false, resto: 0 }; iniciarPasso(); this.textContent = 'Pausar'; $('rel-pular').hidden = $('rel-parar').hidden = false; return; }
      if (rel.pausado) { rel.pausado = false; rel.fim = Date.now() + rel.resto; this.textContent = 'Pausar'; }
      else { rel.pausado = true; rel.resto = rel.fim - Date.now(); this.textContent = 'Continuar'; }
    };
    $('rel-pular').onclick = function () { if (rel) { rel.passo++; iniciarPasso(); } };
    $('rel-parar').onclick = function () { pararRelogio(); desenhar(); };
  }
  function iniciarPasso() {
    var d = estado.plano.treinos[ver], atual = rel.seq[rel.passo];
    if (!atual) {
      var voltas = d.circuito.voltas;
      pararRelogio();
      $('rel-fase').textContent = 'Fim'; $('rel-tempo').textContent = '✓';
      $('rel-qual').textContent = 'Circuito completo! Salve o treino logo abaixo.';
      $('rel-ir').textContent = 'Começar de novo'; $('rel-pular').hidden = $('rel-parar').hidden = true;
      if ($('voltas')) $('voltas').value = voltas;
      vibrar([200, 100, 200]);
      return;
    }
    rel.fim = Date.now() + atual.s * 1000;
    var e = ex(d.exercicios[atual.i].id);
    var rotulo = { prepare: 'Prepare-se', trabalho: 'Agora', pausa: 'Pausa · a seguir', volta: 'Descanso · próxima volta' }[atual.fase];
    var f = $('rel-fase'); f.textContent = rotulo; f.className = 'fase ' + (atual.fase === 'trabalho' ? 'trabalho' : 'pausa');
    $('rel-qual').innerHTML = esc(e.nome) + '<small>volta ' + atual.volta + ' de ' + d.circuito.voltas + '</small>';
    Array.prototype.forEach.call(principal.querySelectorAll('#lista-ex .ex'), function (li) { li.classList.toggle('agora', Number(li.dataset.i) === atual.i && atual.fase === 'trabalho'); });
    if ($('voltas')) $('voltas').value = Math.max(0, atual.volta - 1);
    vibrar(atual.fase === 'trabalho' ? [150] : [60, 60, 60]);
    clearInterval(rel.t);
    rel.t = setInterval(tique, 250);
    tique();
  }
  function tique() {
    if (!rel || rel.pausado) return;
    var falta = Math.max(0, Math.ceil((rel.fim - Date.now()) / 1000));
    var el = $('rel-tempo'); if (el) el.textContent = falta;
    if (falta <= 0) { rel.passo++; iniciarPasso(); }
  }
  function pararRelogio() { if (rel) { clearInterval(rel.t); rel = null; } }
  function vibrar(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* sem vibração */ } }

  // ------------------------------------------------ Plano
  function telaPlano() {
    var plano = estado.plano, contagem = {}, px = estado.proximos, sem = estado.perfil.semana;
    plano.ordem.forEach(function (k) {
      (plano.treinos[k].exercicios || []).forEach(function (p) { var g = ex(p.id).grupo; contagem[g] = (contagem[g] || 0) + 1; });
      if (plano.treinos[k].cardio) contagem.cardio = (contagem.cardio || 0) + 1;
    });
    var grupos = Object.keys(estado.catalogo.grupos).filter(function (g) { return contagem[g]; });
    return '<div class="hoje-topo"><div><h2>Sua sequência</h2><p>' + esc(plano.divisao) + ' · ' + NIVEL[estado.perfil.nivel].toLowerCase() + ' · ' + estado.perfil.minutos + ' min · meta: ' + sem.academia + 'x academia' + (sem.casa ? ' + ' + sem.casa + 'x casa' : '') + ' por semana</p></div>' +
      '<div class="lado"><button type="button" class="botao" id="refazer">Refazer o plano</button></div></div>' +
      '<p class="passo-a">Não tem dia fixo: depois do último treino feito vem o seguinte. Faltou um dia? O próximo continua o mesmo. Dia sem academia, faça o circuito de casa.</p>' +
      '<h3 class="sr">Exercícios por músculo em uma volta da sequência</h3><ul class="musculos-semana" aria-label="Exercícios por músculo em uma volta da sequência">' +
      grupos.map(function (g) { return '<li>' + esc(grupoNome(g)) + ' <b>' + contagem[g] + '</b></li>'; }).join('') + '</ul>' +
      '<h3 class="sub-plano">Academia, em sequência</h3>' +
      '<div class="dias">' + plano.ordem.map(function (k, i) { return cartaoDia(k, plano.treinos[k], (i + 1) + 'º', k === px.academia.chave); }).join('') + '</div>' +
      '<h3 class="sub-plano">Em casa (dias sem academia), alternando</h3>' +
      '<div class="dias">' + plano.casa.map(function (k) { return cartaoDia(k, plano.treinos[k], '', k === px.casa.chave); }).join('') + '</div>' +
      '<p class="aviso-saude">Toque no exercício para ver como fazer e quais músculos ele trabalha. "Trocar" mostra outros do mesmo músculo que cabem para você.</p>';
  }
  function cartaoDia(k, dia, ordem, proximo) {
    var h = '<section class="dia' + (proximo ? ' hoje' : '') + '" aria-labelledby="t-' + k + '"><div class="dia-topo"><h3 id="t-' + k + '">' + (ordem ? ordem + ' · ' : '') + esc(dia.titulo) + '</h3><span class="selo ' + dia.local + '">' + (proximo ? 'Próximo' : LOCAL[dia.local]) + '</span></div>';
    h += '<p>' + (dia.circuito ? dia.circuito.voltas + ' voltas · ' + dia.circuito.trabalho + ' s fazendo' : dia.exercicios.length + ' exercícios' + (dia.cardio ? ' + ' + dia.cardio.minutos + ' min de cardio' : '')) + '</p><ul class="dia-lista">';
    dia.exercicios.forEach(function (p, i) {
      var e = ex(p.id);
      h += '<li><button type="button" class="item-botao" data-ficha="' + esc(p.id) + '"><b>' + esc(e.nome) + '</b><small>' + esc(grupoNome(e.grupo)) + (p.series ? ' · ' + p.series + ' × ' + esc(p.reps) : '') + '</small></button>' +
        (alternativas(p.id, dia.local).length ? '<button type="button" class="botao leve trocar" data-trocar="' + k + ':' + i + '" aria-label="Trocar ' + esc(e.nome) + ' (' + esc(dia.titulo) + ')">Trocar</button>' : '<span></span>') + '</li>';
    });
    if (dia.cardio) h += '<li><button type="button" class="item-botao" data-ficha="' + esc(dia.cardio.id) + '"><b>' + esc(ex(dia.cardio.id).nome) + '</b><small>Cardio · ' + dia.cardio.minutos + ' min</small></button><span></span></li>';
    return h + '</ul></section>';
  }
  function abrirTroca(chave, opener) {
    var partes = chave.split(':'), d = partes[0], i = Number(partes[1]);
    var dia = estado.plano.treinos[d], atual = ex(dia.exercicios[i].id);
    var alts = alternativas(atual.id, dia.local);
    abrir('Trocar ' + atual.nome,
      '<p class="confirmar-texto">Mesmo músculo (' + esc(grupoNome(atual.grupo)) + '), ' + (dia.local === 'casa' ? 'em casa' : 'na academia') + ', sem os que pioram as dores marcadas no perfil.</p>' +
      '<ul class="trocas">' + alts.map(function (a) {
        return '<li><button type="button" data-novo="' + esc(a.id) + '"><b>' + esc(a.nome) + '</b><small>' + esc(a.musculos.join(', ')) + ' · ' + NIVEL_EX[a.nivel] + '</small></button></li>';
      }).join('') + '</ul>',
      '<button type="button" class="botao leve" data-acao="cancelar">Cancelar</button>', {}, opener);
    $('janela-corpo').querySelector('.trocas').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-novo]'); if (!b) return;
      b.disabled = true;
      gravar('POST', '/troca', { treino: d, indice: i, novo: b.dataset.novo }).then(function () {
        voltarFoco = principal.querySelector('[data-trocar="' + chave + '"]');
        fechar(); aviso('Trocado por ' + ex(b.dataset.novo).nome + '.');
      }).catch(function (e) { mostrarErro(e.message); b.disabled = false; });
    });
  }

  // ------------------------------------------------ Exercícios (biblioteca)
  function telaExercicios() {
    var noPlano = {};
    treinosDoPlano().forEach(function (k) { var t = estado.plano.treinos[k]; (t.exercicios || []).forEach(function (p) { noPlano[p.id] = 1; }); if (t.cardio) noPlano[t.cardio.id] = 1; });
    var lista = estado.catalogo.exercicios.filter(function (e) {
      return (filtro.local === 'todos' || e.local === filtro.local) && (filtro.grupo === 'todos' || e.grupo === filtro.grupo);
    });
    var radios = function (nome, opcoes, atual, rotulo) {
      return '<fieldset class="opcoes"><legend class="sr">' + rotulo + '</legend>' + opcoes.map(function (o) {
        return '<label><input type="radio" name="' + nome + '" value="' + o[0] + '"' + (atual === o[0] ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
      }).join('') + '</fieldset>';
    };
    return '<div class="hoje-topo"><div><h2>Exercícios</h2><p>O que cada um trabalha e como fazer. Academia e casa separados.</p></div></div>' +
      '<div class="filtros" id="filtros">' +
      radios('f-local', [['todos', 'Todos'], ['academia', 'Academia'], ['casa', 'Casa (calistenia)']], filtro.local, 'Onde') +
      radios('f-grupo', [['todos', 'Todos os músculos']].concat(Object.keys(estado.catalogo.grupos).map(function (g) { return [g, grupoNome(g)]; })), filtro.grupo, 'Músculo') +
      '</div><p class="texto-suave" aria-live="polite" style="margin:0 0 .6rem">' + lista.length + ' exercícios</p>' +
      '<ul class="biblioteca">' + lista.map(function (e) {
        return '<li><button type="button" data-ficha="' + esc(e.id) + '"><span class="linha-selos"><span class="selo ' + e.local + '">' + LOCAL[e.local] + '</span><span class="nivel">' + NIVEL_EX[e.nivel] + '</span>' + (noPlano[e.id] ? '<span class="nivel" style="color:var(--ouro)">· no seu plano</span>' : '') + (permitido(e) ? '' : '<span class="nivel" style="color:var(--fogo)">· cuidado com suas dores</span>') + '</span>' +
          '<b>' + esc(e.nome) + '</b><small>' + esc(e.musculos.join(', ')) + '</small></button></li>';
      }).join('') + '</ul>';
  }
  function ligarFiltros() {
    $('filtros').addEventListener('change', function (ev) {
      if (ev.target.name === 'f-local') filtro.local = ev.target.value;
      if (ev.target.name === 'f-grupo') filtro.grupo = ev.target.value;
      var nome = ev.target.name, valor = ev.target.value;
      desenhar();
      var de = principal.querySelector('input[name="' + nome + '"][value="' + valor + '"]'); if (de) de.focus();
    });
  }
  // Desenho do exercício (início e fim do movimento), com o crédito pedido pela licença
  function desenhoDe(e) {
    if (!e.desenho) return '';
    var c = estado.catalogo.credito_desenhos;
    var quadro = function (n, rotulo) {
      return '<div class="quadro"><img src="' + DESENHOS + e.desenho + '-' + n + '.webp" alt="' + esc(e.nome) + ': ' + rotulo.toLowerCase() + ' do movimento" width="220" height="220" loading="lazy"><span>' + rotulo + '</span></div>';
    };
    return '<figure class="desenho"><div class="quadros">' + quadro(1, 'Início') + quadro(2, 'Fim') + '</div>' +
      '<figcaption><a href="' + esc(c.licenca) + '" target="_blank" rel="noopener noreferrer">' + esc(c.texto) + '</a></figcaption></figure>';
  }
  function abrirFicha(id, opener) {
    var e = ex(id);
    var eq = e.equip ? estado.catalogo.equipamentos[e.equip] : null;
    abrir(e.nome,
      '<div class="ficha"><p class="linha-selos" style="display:flex;gap:.4rem;flex-wrap:wrap;margin:0"><span class="selo ' + e.local + '">' + LOCAL[e.local] + '</span><span class="nivel">' + NIVEL_EX[e.nivel] + (eq ? ' · precisa de: ' + esc(eq.toLowerCase()) : '') + '</span></p>' +
      desenhoDe(e) +
      '<h3>Músculos</h3><ul class="musculos">' + e.musculos.map(function (m, k) { return '<li' + (k === 0 ? ' style="color:var(--ouro)"' : '') + '>' + esc(m) + '</li>'; }).join('') + '</ul>' +
      '<h3>Como fazer</h3><ol>' + e.como.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ol>' +
      (e.erros.length ? '<h3>Erros comuns</h3><ul>' + e.erros.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' : '') +
      (e.evitar.length ? '<p class="cuidado">Cuidado se tiver dor em: ' + esc(e.evitar.map(function (d) { return DORES[d] ? DORES[d].toLowerCase() : d; }).join(', ')) + '.</p>' : '') + '</div>',
      '<button type="button" class="botao principal" data-acao="cancelar">Fechar</button>', {}, opener);
  }

  // ------------------------------------------------ Progresso
  function telaProgresso() {
    var sem = estado.semanas, atual = sem[sem.length - 1];
    var meta = estado.perfil ? estado.perfil.semana.academia + estado.perfil.semana.casa : 0;
    var total = function (s) { return s.academia + s.casa + s.outra; };
    var ult4 = sem.slice(-5, -1), media = ult4.reduce(function (a, s) { return a + total(s); }, 0) / (ult4.length || 1);
    var peso = estado.peso, pIni = peso[0], pFim = peso[peso.length - 1];
    var dif = pIni && pFim && pIni !== pFim ? Math.round((pFim.kg - pIni.kg) * 10) / 10 : null;
    var h = '<div class="cifras">' +
      '<div class="cifra"><span>Nesta semana</span><strong>' + total(atual) + ' / ' + meta + '</strong><small>treinos feitos / planejados</small></div>' +
      '<div class="cifra"><span>Média (4 semanas)</span><strong>' + num(Math.round(media * 10) / 10) + '</strong><small>treinos por semana</small></div>' +
      '<div class="cifra"><span>Peso</span><strong>' + (pFim ? num(pFim.kg) + ' kg' : '-') + '</strong><small' + (dif !== null && dif < 0 ? ' class="positivo"' : '') + '>' + (dif !== null ? (dif > 0 ? '+' : '') + num(dif) + ' kg desde ' + dataCurta(pIni.dia) : 'anote abaixo') + '</small></div>' +
      '</div><section class="bloco bloco-corpo"><h3>Seu corpo nos últimos 7 dias</h3><div class="corpo-holo" id="corpo"></div></section><div class="grade-2">' + blocoSemanas(sem, meta) + blocoPeso() + blocoRecordes() + blocoHistorico() + '</div>' +
      '<p class="aviso-saude">O peso varia de um dia para o outro (água, sal, intestino). Pese no mesmo horário, de preferência de manhã, e olhe a tendência das semanas.</p>';
    return h;
  }
  function blocoSemanas(sem, meta) {
    var maior = Math.max(meta, 1, Math.max.apply(null, sem.map(function (s) { return s.academia + s.casa + s.outra; })));

    return '<section class="bloco"><h3>Treinos por semana</h3><div class="barras-semana" role="img" aria-label="' + esc(sem.map(function (s) { return 'semana de ' + dataCurta(s.inicio) + ': ' + (s.academia + s.casa + s.outra); }).join('; ')) + '">' +
      (meta ? '<div class="meta" style="bottom:calc((8rem - 1.3rem) * ' + (meta / maior).toFixed(3) + ' + 1.3rem)"></div>' : '') +
      sem.map(function (s, k) {
        var t = s.academia + s.casa + s.outra;
        return '<div class="col' + (k === sem.length - 1 ? ' atual' : '') + '"><div class="pilha" style="height:calc((8rem - 1.3rem) * ' + (t / maior).toFixed(3) + ')">' +
          (s.academia ? '<i class="academia" style="flex:' + s.academia + '"></i>' : '') + (s.casa ? '<i class="casa" style="flex:' + s.casa + '"></i>' : '') + (s.outra ? '<i class="outra" style="flex:' + s.outra + '"></i>' : '') +
          '</div><span>' + dataCurta(s.inicio) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="legenda"><span><i style="background:var(--academia)"></i>Academia</span><span><i style="background:var(--casa)"></i>Casa</span><span><i style="background:var(--descanso)"></i>Outra</span>' + (meta ? '<span><i style="border-top:2px dashed var(--ouro);height:0;border-radius:0"></i>Meta: ' + meta + ' por semana</span>' : '') + '</div></section>';
  }
  function graficoPeso(l) {
    if (l.length < 2) return '';
    var W = 300, H = 120, m = 18;
    var kgs = l.map(function (p) { return p.kg; }), min = Math.min.apply(null, kgs) - .5, max = Math.max.apply(null, kgs) + .5;
    var x = function (i) { return m + i * (W - 2 * m) / (l.length - 1); }, y = function (k) { return 8 + (max - k) * (H - 26) / (max - min); };
    var pts = l.map(function (p, i) { return x(i).toFixed(1) + ',' + y(p.kg).toFixed(1); }).join(' ');
    return '<div class="grafico-peso"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Peso de ' + num(l[0].kg) + ' kg em ' + dataCurta(l[0].dia) + ' para ' + num(l[l.length - 1].kg) + ' kg em ' + dataCurta(l[l.length - 1].dia) + '" preserveAspectRatio="none">' +
      '<polyline points="' + pts + '" stroke="var(--ouro)" fill="none" vector-effect="non-scaling-stroke" />' +
      l.map(function (p, i) { return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.kg).toFixed(1) + '" r="2.5" fill="var(--ouro)" stroke="none" />'; }).join('') +
      '<text x="' + m + '" y="' + (H - 3) + '">' + dataCurta(l[0].dia) + '</text><text x="' + (W - m) + '" y="' + (H - 3) + '" text-anchor="end">' + dataCurta(l[l.length - 1].dia) + '</text></svg></div>';
  }
  function blocoPeso() {
    var l = estado.peso.slice(-30);
    return '<section class="bloco"><h3>Peso</h3><form class="peso-form" id="peso-form" novalidate>' +
      '<label class="campo"><span>Peso hoje (kg)</span><input id="peso-kg" type="number" inputmode="decimal" min="30" max="300" step="0.1" placeholder="82,5"></label>' +
      '<label class="campo"><span>Cintura (cm, opcional)</span><input id="peso-cint" type="number" inputmode="decimal" min="40" max="250" step="0.5"></label>' +
      '<button type="submit" class="botao principal">Anotar</button></form><p class="erro" id="peso-erro" role="alert" hidden style="margin-left:0"></p>' +
      graficoPeso(l) +
      (l.length ? '<ul class="lista">' + l.slice(-5).reverse().map(function (p) {
        return '<li><div><b class="num">' + num(p.kg) + ' kg' + (p.cintura_cm ? ' · ' + num(p.cintura_cm) + ' cm' : '') + '</b><small>' + dataCurta(p.dia) + '</small></div><button type="button" class="icone" data-apagar-peso="' + p.dia + '" aria-label="Apagar o peso de ' + dataCurta(p.dia) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" /></svg></button></li>';
      }).join('') + '</ul>' : '<p class="vazio-bloco">Nenhum peso anotado. Também dá para dizer à Jean: "pesei 82,5".</p>') + '</section>';
  }
  function blocoRecordes() {
    var r = estado.recordes, ids = Object.keys(r);
    return '<section class="bloco"><h3>Maiores cargas (12 semanas)</h3>' + (ids.length ? '<ul class="lista">' + ids.slice(0, 10).map(function (id) {
      return '<li><div><b>' + esc(ex(id).nome) + '</b><small>' + dataCurta(r[id].dia) + '</small></div><span class="num">' + num(r[id].kg) + ' kg × ' + r[id].reps + '</span></li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Aparecem aqui quando você salvar treinos com carga.</p>') + '</section>';
  }
  function blocoHistorico() {
    var l = estado.sessoes.slice(0, 12);
    return '<section class="bloco"><h3>Últimos treinos</h3>' + (l.length ? '<ul class="lista">' + l.map(function (s) {
      return '<li><div><b>' + esc(s.titulo) + '</b><small>' + dataCurta(s.dia) + ' · ' + esc(resumoSessao(s)) + '</small></div><button type="button" class="icone" data-apagar-sessao="' + s.id + '" aria-label="Apagar o registro de ' + dataCurta(s.dia) + ': ' + esc(s.titulo) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3" /></svg></button></li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Nenhum treino salvo ainda. Comece pela aba Hoje.</p>') + '</section>';
  }
  function ligarPeso() {
    CorpoJean.montar($('corpo'), estado.musculos); // 30/12 (../corpo.js)
    $('peso-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var erro = $('peso-erro'); erro.hidden = true;
      var kg = $('peso-kg').value, cint = $('peso-cint').value;
      if (!kg) { erro.textContent = 'Digite o peso.'; erro.hidden = false; $('peso-kg').focus(); return; }
      gravar('PUT', '/peso', { kg: kg, cintura_cm: cint || null }).then(function () { aviso('Peso anotado.'); $('peso-kg').focus(); })
        .catch(function (e) { erro.textContent = e.message; erro.hidden = false; });
    });
  }

  // ------------------------------------------------ cliques gerais (ficha, trocar, apagar)
  principal.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-ficha],[data-trocar],[data-apagar-sessao],[data-apagar-peso],#refazer');
    if (!b) return;
    if (b.id === 'refazer') return abrirPerfil(b);
    if (b.dataset.ficha) return abrirFicha(b.dataset.ficha, b);
    if (b.dataset.trocar) return abrirTroca(b.dataset.trocar, b);
    if (b.dataset.apagarSessao) {
      var s = estado.sessoes.filter(function (x) { return x.id === Number(b.dataset.apagarSessao); })[0] || estado.feito_hoje.filter(function (x) { return x.id === Number(b.dataset.apagarSessao); })[0];
      return confirmar('Apagar este registro?', 'O treino "' + (s ? s.titulo : '') + '" de ' + (s ? dataCurta(s.dia) : '') + ' sai do histórico. O hábito marcado no Dia a dia continua.', function () {
        return gravar('DELETE', '/sessoes/' + b.dataset.apagarSessao).then(function () { aviso('Registro apagado.'); });
      }, b);
    }
    if (b.dataset.apagarPeso) {
      return confirmar('Apagar este peso?', 'O peso de ' + dataCurta(b.dataset.apagarPeso) + ' sai do histórico.', function () {
        return gravar('DELETE', '/peso/' + b.dataset.apagarPeso).then(function () { aviso('Peso apagado.'); });
      }, b);
    }
  });

  // ------------------------------------------------ janela genérica
  function abrir(titulo, corpo, botoes, acoes, opener) {
    voltarFoco = opener || document.activeElement;
    $('janela-titulo').textContent = titulo;
    $('janela-corpo').innerHTML = corpo;
    $('janela-erro').hidden = true;
    $('janela-botoes').innerHTML = botoes;
    aoSalvar = acoes;
    if (window.Campos) Campos.aplicar($('janela-corpo'));
    if (!janela.open) janela.showModal();
    var primeiro = janela.querySelector('#janela-corpo input:not([type="radio"]):not([type="checkbox"]), #janela-corpo .trocas button, .janela-botoes .principal, .janela-botoes .perigo');
    if (primeiro) primeiro.focus();
  }
  function fechar() { janela.close(); }
  function mostrarErro(t) { var e = $('janela-erro'); e.textContent = t; e.hidden = false; }
  function confirmar(titulo, texto, fn, opener) {
    abrir(titulo, '<p class="confirmar-texto">' + esc(texto) + '</p>',
      '<button type="button" class="botao leve" data-acao="cancelar">Cancelar</button><button type="button" class="botao perigo" data-acao="sim">Apagar</button>',
      { sim: function () { var foco = principal; return fn().then(function () { voltarFoco = foco; fechar(); }); } }, opener);
  }
  janela.addEventListener('close', function () {
    aoSalvar = null;
    if (voltarFoco && document.contains(voltarFoco)) voltarFoco.focus(); else principal.focus({ preventScroll: true });
  });
  $('janela-fechar').onclick = fechar;
  janela.addEventListener('click', function (ev) {
    if (ev.target === janela) return fechar();
    var b = ev.target.closest('.janela-botoes button');
    if (!b) return;
    if (b.dataset.acao === 'cancelar') return fechar();
    if (b.dataset.acao && aoSalvar && aoSalvar[b.dataset.acao]) { ev.preventDefault(); executar(aoSalvar[b.dataset.acao], b); }
  });
  form.addEventListener('submit', function (ev) { ev.preventDefault(); if (aoSalvar && aoSalvar.salvar) executar(aoSalvar.salvar, form.querySelector('[data-acao="salvar"]')); });
  function executar(fn, botao) {
    $('janela-erro').hidden = true;
    var r;
    try { r = fn(); } catch (e) { mostrarErro(e.message); return; }
    if (!r || !r.then) return;
    if (botao) botao.disabled = true;
    r.catch(function (e) { mostrarErro(e.message); }).then(function () { if (botao && document.contains(botao)) botao.disabled = false; });
  }

  // ------------------------------------------------ começo
  var h = location.hash.replace('#', '');
  if (['plano', 'exercicios', 'progresso'].indexOf(h) >= 0) aba = h;
  carregar();
})();
