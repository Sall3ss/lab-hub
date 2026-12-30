// lembretes.js - a Jean avisando dos compromissos da Agenda Google, POR VOZ.
// Pedido do dono (16/11/2026): nada rodando em segundo plano só para isso. Os lembretes
// existem enquanto a página da Jean está aberta (no tablet do setup, quase sempre):
//   - a cada 5 min (e ao voltar para a página) busca os próximos compromissos no servidor;
//   - a cada 15 s confere se chegou a hora de algum aviso;
//   - a hora do aviso segue as notificações do evento no Google (ex.: 10 min antes); evento
//     sem notificação nenhuma é avisado na hora de começar. Evento de dia inteiro não fala.
//   - o aviso aparece num cartão na própria tela e a Jean fala (a esfera pulsa junto).
// O que já foi avisado fica lembrado NESTE aparelho (para não repetir ao recarregar).
// 17/12 (pedido do dono): todo aviso da Jean (agenda e missões) FALA na hora e deixa o
// cartão na tela até o dono dar OK, mesmo recarregando a página, com "Falei às HH:MM" ou
// o motivo de não ter falado. Se o navegador bloqueou o som (página aberta sem nenhum
// toque), ela fala os avisos pendentes no primeiro toque.
// Claude (Opus 5.5), Lab Hub.
var LembretesJean = (function () {
  var BUSCA_MS = 5 * 60 * 1000, CONFERE_MS = 15 * 1000;
  var CHAVE_FEITOS = 'jean.lembretesFeitos', CHAVE_VOZ = 'jean.lembretesVoz', CHAVE_TELA = 'jean.telaAcesa', CHAVE_AVISOS = 'jean.avisos';
  var MAX_AVISOS = 10;
  var op = null, eventos = [], estado = null, ultimaBusca = 0, buscando = false, erro = null;
  var fila = [], falandoAgora = false, travaTela = null;
  // 17/12: lembretes simples da Jean ("me lembre de pedir marmita às 11h"), fora do Google.
  var meus = [], erroMeus = null, tentados = {}, buscandoMeus = false, conferidoEm = 0;
  var LEMBRETES_MS = 2 * 60 * 1000, ATRASO_MAX_MS = 12 * 3600 * 1000;
  // 18/12: rotinas (o que se repete). O servidor decide quem dispara e marca a proxima.
  var rotinas = [], erroRotinas = null, tentadasRotinas = {}, vezes = {};

  function ler(chave, padrao) { try { var v = localStorage.getItem(chave); return v === null ? padrao : v; } catch (e) { return padrao; } }
  function gravar(chave, v) { try { localStorage.setItem(chave, v); } catch (e) { /* sem armazenamento */ } }
  function feitos() { try { return JSON.parse(ler(CHAVE_FEITOS, '{}')) || {}; } catch (e) { return {}; } }
  function marcarFeito(chave) {
    var f = feitos(), limite = Date.now() - 3 * 24 * 3600 * 1000;
    Object.keys(f).forEach(function (k) { if (f[k] < limite) delete f[k]; });
    f[chave] = Date.now();
    gravar(CHAVE_FEITOS, JSON.stringify(f));
  }
  function vozLigada() { return ler(CHAVE_VOZ, '1') === '1'; }

  // 21/12: não perturbe ("Jean, não me perturbe até as 14h"). O servidor guarda; aqui os
  // avisos aparecem calados e um selo mostra até quando (tocar desliga).
  var naoPerturbe = null;
  function quieta() { return !!(naoPerturbe && new Date(naoPerturbe.ate).getTime() > Date.now()); }
  function desenharNaoPerturbe() {
    var b = document.getElementById('nao-perturbe-chip');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.id = 'nao-perturbe-chip'; b.className = 'nao-perturbe-chip'; b.hidden = true;
      b.title = 'Tocar para desligar o não perturbe';
      b.addEventListener('click', function () {
        b.disabled = true;
        op.api('/nao-perturbe', { method: 'DELETE' }).then(function () { naoPerturbe = null; desenharNaoPerturbe(); }).catch(function () { /* tenta de novo no próximo toque */ }).then(function () { b.disabled = false; });
      });
      document.body.appendChild(b);
    }
    var ligado = quieta();
    b.hidden = !ligado;
    if (ligado) b.textContent = '🔕 Não perturbe até ' + hora(naoPerturbe.ate) + ' · tocar desliga';
  }

  // ------------------------------------------------------------------ busca
  async function buscar(forcar) {
    if (buscando || (!forcar && Date.now() - ultimaBusca < BUSCA_MS - 2000)) return;
    buscando = true;
    try {
      estado = await op.api('/agenda');
      if (estado.conectada && !estado.precisa_reconectar) {
        var r = await op.api('/agenda/eventos?dias=8');
        eventos = r.eventos || [];
        erro = null;
      } else eventos = [];
      ultimaBusca = Date.now();
    } catch (e) {
      erro = (e && e.message) || 'Não foi possível ler a agenda.';
      // reconectar: o servidor marcou; na próxima busca o estado já vem certo
      if (/conect/i.test(erro)) ultimaBusca = Date.now();
    } finally {
      buscando = false;
      atualizarHud();
      if (op.aoMudarDica) op.aoMudarDica();
      if (op.aoMudar) op.aoMudar();
      conferir();
    }
  }

  async function buscarMeus() {
    if (buscandoMeus || !op) return;
    buscandoMeus = true;
    try { var dl = await op.api('/lembretes'); meus = dl.lembretes || []; naoPerturbe = dl.nao_perturbe || null; desenharNaoPerturbe(); erroMeus = null; }
    catch (e) { erroMeus = (e && e.message) || 'Não foi possível ler os lembretes.'; }
    try { var dr = await op.api('/rotinas'); rotinas = dr.rotinas || []; vezes = dr.vezes || {}; erroRotinas = null; }
    catch (e) { erroRotinas = (e && e.message) || 'Não foi possível ler as rotinas.'; }
    finally { buscandoMeus = false; if (op.aoMudar) op.aoMudar(); conferirMeus(); }
  }

  // Na hora (ou atrasado até 12 h, se a página estava fechada): pega no servidor e avisa.
  // Só o primeiro aparelho que pegar fala; os outros nao repetem.
  function conferirMeus() {
    var agora = Date.now();
    conferidoEm = agora;
    meus.forEach(function (l) {
      if (l.estado !== 'ativo' || tentados[l.id]) return;
      var t = new Date(l.quando).getTime();
      if (t > agora || t < agora - ATRASO_MAX_MS) return;
      tentados[l.id] = true;
      op.api('/lembretes/' + l.id + '/avisar', { method: 'POST', body: '{}' }).then(function (r) {
        l.estado = r.ok ? 'avisado' : l.estado;
        if (!r.ok) return buscarMeus();
        var atrasado = agora - t > 3 * 60000;
        var nome = op.nomeDono ? op.nomeDono() : '';
        if (l.tipo === 'timer') {
          // 21/12 (ideia B): timer toca alarme até o OK (no máximo 3 min) e fala uma vez.
          var titulo = 'Acabou o ' + l.texto;
          aviso({ tipo: 'timer', rotulo: 'Timer', titulo: titulo, alarme: !atrasado,
            detalhe: (atrasado ? 'Acabou às ' : 'Acabou agora, ') + hora(l.quando) + (atrasado ? ' (a página estava fechada)' : ''),
            fala: (nome ? nome + ', ' : '') + 'acabou o ' + l.texto.replace(/\s*\([^)]*\)\s*$/, '') + '.' });
          if (op.aoMudar) op.aoMudar();
          return;
        }
        if (l.tipo === 'cobranca') {
          // 28/12 (ideia 7): a Jean pergunta se o dono fez o que disse que ia fazer
          aviso({ tipo: 'lembrete', rotulo: 'Combinado', titulo: 'Você já conseguiu ' + l.texto + '?',
            detalhe: 'No Telegram dá para responder "Fiz", "Ainda não, amanhã" ou "Esquece".',
            fala: (nome ? nome + ', ' : '') + 'você já conseguiu ' + l.texto + '?' });
          if (op.aoMudar) op.aoMudar();
          return;
        }
        aviso({
          tipo: 'lembrete', rotulo: 'Lembrete', titulo: l.texto,
          detalhe: (atrasado ? 'Era para as ' : 'Marcado para as ') + hora(l.quando) + (atrasado ? ' (a página estava fechada)' : ''),
          fala: (nome ? nome + ', ' : '') + 'lembrete: ' + l.texto + (atrasado ? '. Era para as ' + hora(l.quando) : '') + '.',
        });
        if (op.aoMudar) op.aoMudar();
      }).catch(function () { tentados[l.id] = false; });
    });
  }

  // Rotina na hora: pede ao servidor (so o primeiro aparelho dispara). Tipo "pedido" demora uns
  // segundos (a Jean prepara a resposta).
  function conferirRotinas() {
    var agora = Date.now();
    rotinas.forEach(function (r) {
      if (!r.ativa || !r.proxima_em) return;
      var chave = r.id + '|' + r.proxima_em;
      if (tentadasRotinas[chave] || new Date(r.proxima_em).getTime() > agora) return;
      tentadasRotinas[chave] = true;
      op.api('/rotinas/' + r.id + '/disparar', { method: 'POST', body: '{}' }).then(function (d) {
        if (d.disparou) {
          aviso({ tipo: 'rotina', rotulo: 'Rotina', titulo: d.titulo, detalhe: d.tipo === 'pedido' ? d.texto : d.vez_id ? 'Toque em "Feito" quando fizer (até lá eu insisto no Telegram).' : 'Toda vez no horário marcado.', fala: d.fala, vez_id: d.vez_id || null });
        }
        buscarMeus();
      }).catch(function () { tentadasRotinas[chave] = false; });
    });
  }

  // ------------------------------------------------------------------ quando avisar
  function conferir() {
    conferirMeus();
    conferirRotinas();
    var agora = Date.now(), f = feitos();
    eventos.forEach(function (e) {
      if (e.dia_inteiro) return;
      var inicio = new Date(e.inicio).getTime();
      if (!(inicio > agora - 5 * 60 * 1000)) return; // já começou faz mais de 5 min
      var minutos = e.lembretes && e.lembretes.length ? e.lembretes : [0];
      // O aviso mais recente que já venceu (se a página abriu atrasada, avisa uma vez só).
      var vencido = null;
      minutos.forEach(function (m) {
        var hora = inicio - m * 60000;
        if (hora <= agora && (vencido === null || m < vencido)) vencido = m;
      });
      if (vencido === null) return;
      var chave = e.id + '|' + e.inicio + '|' + vencido;
      if (f[chave]) return;
      minutos.forEach(function (m) { if (m >= vencido) marcarFeito(e.id + '|' + e.inicio + '|' + m); });
      avisar(e, false, chave);
    });
  }

  function hora(iso) { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function quantoFalta(iso) {
    var min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
    if (min <= 0) return min < -1 ? 'começou há ' + (-min) + ' minutos' : 'está começando agora';
    if (min === 1) return 'começa em 1 minuto';
    if (min < 60) return 'começa em ' + min + ' minutos';
    var h = Math.floor(min / 60), r = min % 60;
    var hs = h === 1 ? '1 hora' : h + ' horas';
    if (h >= 20) {
      var amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
      var dia = new Date(iso).toDateString() === amanha.toDateString() ? 'amanhã' : new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' });
      return 'é ' + dia + ', às ' + hora(iso);
    }
    return 'começa em ' + hs + (r ? ' e ' + r + ' minutos' : '');
  }

  function textoFalado(e) {
    var nome = op.nomeDono ? op.nomeDono() : '';
    var t = (nome ? nome + ', ' : '') + 'lembrete: ' + e.titulo + ' ' + quantoFalta(e.inicio);
    if (!/às \d/.test(t)) t += ', às ' + hora(e.inicio);
    t += '.';
    if (e.local) t += ' Local: ' + e.local + '.';
    return t;
  }

  // ------------------------------------------------------------------ aviso na tela + voz
  var ICONES = {
    agenda: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    missao: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
    lembrete: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/></svg>',
    rotina: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4"/></svg>',
    timer: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg>',
  };

  // Alarme do timer (21/12): bipes duplos a cada 2,5 s até o OK, no máximo 3 min. Pausa
  // enquanto a Jean fala (para ouvir o aviso).
  var alarmes = {};
  function bipes() {
    try {
      var C = window.AudioContext || window.webkitAudioContext, c = new C();
      [0, 0.28, 0.56].forEach(function (t0) {
        var o = c.createOscillator(), g = c.createGain();
        o.frequency.value = 1046;
        g.gain.setValueAtTime(0.0001, c.currentTime + t0);
        g.gain.exponentialRampToValueAtTime(0.35, c.currentTime + t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + 0.2);
        o.connect(g); g.connect(c.destination); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + 0.22);
      });
      setTimeout(function () { c.close(); }, 1200);
    } catch (e) { /* sem som */ }
  }
  function tocarAlarme(id) {
    if (alarmes[id]) return;
    var fim = Date.now() + 3 * 60000;
    bipes();
    alarmes[id] = setInterval(function () {
      if (Date.now() > fim) return pararAlarme(id);
      if (window.VozJean && VozJean.falando()) return;
      bipes();
    }, 2500);
  }
  function pararAlarme(id) { clearInterval(alarmes[id]); delete alarmes[id]; }
  function avisosGuardados() { try { return JSON.parse(ler(CHAVE_AVISOS, '[]')) || []; } catch (e) { return []; } }
  function guardarAvisos(l) { gravar(CHAVE_AVISOS, JSON.stringify(l.slice(0, MAX_AVISOS))); }
  function atualizarAviso(id, mudar) {
    var l = avisosGuardados(), a = l.find(function (x) { return x.id === id; });
    if (!a) return null;
    mudar(a); guardarAvisos(l); return a;
  }
  function podeTocarSom() { return !(navigator.userActivation && !navigator.userActivation.hasBeenActive); }
  function horaCurta(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }

  /** Cartão na tela (fica até o OK) + voz na hora.
   *  av: { tipo: 'agenda'|'missao', rotulo, titulo, detalhe, fala, missao_id?, teste? } */
  function aviso(av) {
    av = Object.assign({ id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6), criado: Date.now(), falado: null, situacao: '' }, av);
    if (!av.teste) { var l = avisosGuardados(); l.unshift(av); guardarAvisos(l); }
    desenharAviso(av);
    if (av.alarme && podeTocarSom()) tocarAlarme(av.id);
    if (quieta() && !av.teste) marcar(av, 'Não falei: não perturbe até ' + hora(naoPerturbe.ate) + '.');
    else if (vozLigada() || av.teste) pedirFala(av);
    else marcar(av, 'Voz dos avisos desligada (Pulso › Agenda).');
  }

  function pedirFala(av) {
    if (!podeTocarSom()) {
      av.bloqueado = true; atualizarAviso(av.id, function (x) { x.bloqueado = true; });
      marcar(av, 'Não falei: o navegador só libera o som depois de um toque na página. Toque em qualquer lugar e eu falo.');
      return;
    }
    av.bloqueado = false; atualizarAviso(av.id, function (x) { x.bloqueado = false; });
    marcar(av, 'Falando...');
    fila.push(av); falarProximo();
  }

  function marcar(av, situacao, falado) {
    av.situacao = situacao;
    if (falado) av.falado = falado;
    atualizarAviso(av.id, function (x) { x.situacao = situacao; if (falado) x.falado = falado; });
    var el = document.querySelector('.lembrete[data-aviso="' + av.id + '"] .lembrete-situacao');
    if (el) el.textContent = situacao;
  }

  function desenharAviso(av) {
    var caixa = document.getElementById('lembretes');
    if (!caixa || caixa.querySelector('[data-aviso="' + av.id + '"]')) return;
    var el = document.createElement('div');
    if (av.tipo !== 'timer' && window.SonsJean) SonsJean.tocar('aviso'); // o timer já tem o alarme dele
    el.className = 'lembrete lembrete-' + (av.tipo || 'agenda');
    el.dataset.aviso = av.id;
    el.setAttribute('role', 'alert');
    el.innerHTML =
      '<div class="lembrete-icone" aria-hidden="true">' + (ICONES[av.tipo] || ICONES.agenda) + '</div>' +
      '<div class="lembrete-texto"><span class="lembrete-rotulo"></span><strong></strong><span class="lembrete-quando"></span><span class="lembrete-situacao"></span></div>' +
      '<div class="lembrete-botoes">' + (av.missao_id ? '<button type="button" class="secundario" data-ver-missao>Ver missão</button>' : '') +
      '<button type="button" class="secundario" data-de-novo>Ouvir de novo</button><button type="button" class="primario" data-ok>' + (av.vez_id ? 'Feito' : 'OK') + '</button></div>';
    el.querySelector('.lembrete-rotulo').textContent = (av.teste ? 'Teste · ' : '') + av.rotulo + ' · ' + horaCurta(av.criado);
    el.querySelector('strong').textContent = av.titulo;
    el.querySelector('.lembrete-quando').textContent = av.detalhe || '';
    el.querySelector('.lembrete-situacao').textContent = av.falado ? 'Falei às ' + horaCurta(av.falado) + '.' : (av.situacao || '');
    el.querySelector('[data-ok]').addEventListener('click', function () {
      // 28/12: rotina que insiste - "Feito" confirma no servidor (para de insistir no Telegram)
      if (av.vez_id && op) op.api('/dia-a-dia/vez/' + av.vez_id, { method: 'POST', body: '{}' }).then(buscarMeus).catch(function () { /* fica para o Telegram */ });
      pararAlarme(av.id);
      el.remove();
      guardarAvisos(avisosGuardados().filter(function (x) { return x.id !== av.id; }));
      fila = fila.filter(function (x) { return x.id !== av.id; });
      if (window.VozJean && falandoAgora === av.id) VozJean.parar();
    });
    el.querySelector('[data-de-novo]').addEventListener('click', function () { fila.push(av); falarProximo(); });
    var ver = el.querySelector('[data-ver-missao]');
    if (ver) ver.addEventListener('click', function () { if (op.verMissao) op.verMissao(av.missao_id); });
    caixa.prepend(el);
    // Teste some sozinho; aviso de verdade fica até o OK (o dono pode não ter ouvido).
    if (av.teste) setTimeout(function () { el.remove(); }, 60000);
    var cartoes = caixa.querySelectorAll('.lembrete');
    for (var i = MAX_AVISOS; i < cartoes.length; i++) cartoes[i].remove();
  }

  function avisar(e, teste, chave) {
    // 18/12: o compromisso tambem vai para o Telegram (o servidor manda uma vez por chave).
    if (!teste && op && chave) {
      op.api('/telegram/aviso', { method: 'POST', body: JSON.stringify({ chave: 'agenda:' + chave, texto: '📅 **' + e.titulo + '** - ' + hora(e.inicio) + ' (' + quantoFalta(e.inicio) + ')' + (e.local ? ' · ' + e.local : '') }) }).catch(function () { /* sem Telegram: segue */ });
    }
    aviso({
      tipo: 'agenda', rotulo: 'Lembrete da agenda', titulo: e.titulo, teste: !!teste,
      detalhe: hora(e.inicio) + ' · ' + quantoFalta(e.inicio) + (e.local ? ' · ' + e.local : ''),
      fala: textoFalado(e),
    });
  }

  // Fala quando a Jean está livre (não interrompe uma resposta nem a conversa por voz).
  var esperando = null;
  function falarProximo() {
    if (falandoAgora || !fila.length) return;
    var ocupada = (op.ocupada && op.ocupada()) || (window.VozJean && VozJean.falando());
    if (ocupada) { clearTimeout(esperando); esperando = setTimeout(falarProximo, 2000); return; }
    var av = fila.shift();
    falandoAgora = av.id || true;
    // O navegador pode segurar o som sem avisar (aparelho sem toque na página): o áudio só
    // sai no primeiro toque. O cartão não fica em "Falando..." para sempre.
    var vigia = setTimeout(function () {
      if (!av.falado) marcar(av, 'Ainda não consegui falar: o som parece bloqueado até um toque na tela. Toque em qualquer lugar.');
    }, 15000);
    op.falar(av.fala, function (falou) {
      clearTimeout(vigia);
      falandoAgora = false;
      if (falou) marcar(av, 'Falei às ' + horaCurta(Date.now()) + '.', Date.now());
      else if (!av.falado) marcar(av, 'Não consegui falar (sem voz neste aparelho). Toque em "Ouvir de novo".');
      setTimeout(falarProximo, 400);
    });
  }

  // ------------------------------------------------------------------ painel de instrumentos
  function proximo() {
    var agora = Date.now();
    return eventos.find(function (e) { return !e.dia_inteiro && new Date(e.inicio).getTime() > agora - 5 * 60000; }) || null;
  }
  function atualizarHud() {
    var rotulo = document.getElementById('hud-agenda-rotulo'), valor = document.getElementById('hud-agenda');
    if (!rotulo || !valor) return;
    if (!estado || !estado.conectada) { rotulo.textContent = 'CONTEXTO'; valor.textContent = 'LAB HUB'; return; }
    var p = proximo();
    rotulo.textContent = 'PRÓXIMO';
    if (!p) { valor.textContent = 'AGENDA LIVRE'; return; }
    var hoje = new Date(p.inicio).toDateString() === new Date().toDateString();
    valor.textContent = (hoje ? hora(p.inicio) : new Date(p.inicio).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hora(p.inicio)) +
      ' ' + p.titulo.slice(0, 22).toUpperCase();
  }

  // ------------------------------------------------------------------ manter a tela acesa
  async function pedirTelaAcesa() {
    if (ler(CHAVE_TELA, '0') !== '1' || !('wakeLock' in navigator) || travaTela || document.hidden) return;
    try { travaTela = await navigator.wakeLock.request('screen'); travaTela.addEventListener('release', function () { travaTela = null; }); }
    catch (e) { /* bateria fraca ou navegador recusou */ }
  }
  function telaAcesa(sim) {
    gravar(CHAVE_TELA, sim ? '1' : '0');
    if (sim) pedirTelaAcesa(); else if (travaTela) { travaTela.release(); travaTela = null; }
  }

  // ------------------------------------------------------------------ início
  function iniciar(opcoes) {
    op = opcoes;
    // Avisos que o dono ainda não deu OK voltam para a tela (mais antigos embaixo).
    avisosGuardados().slice().reverse().forEach(desenharAviso);
    // Som bloqueado até o primeiro toque: no toque, fala o que ficou sem falar.
    document.addEventListener('pointerdown', function () {
      setTimeout(function () {
        avisosGuardados().filter(function (a) { return !a.falado && a.bloqueado; }).reverse()
          .forEach(function (a) { if (vozLigada()) pedirFala(a); });
      }, 300);
    }, true);
    buscar(true);
    buscarMeus();
    setInterval(buscarMeus, LEMBRETES_MS);
    setInterval(function () { buscar(false); }, 60 * 1000);
    setInterval(function () { conferir(); atualizarHud(); }, CONFERE_MS);
    // 21/12: timer na hora certa (a conferência geral é a cada 15 s): olha a lista a cada 1 s.
    setInterval(function () {
      var agora = Date.now();
      if (meus.some(function (l) { return l.estado === 'ativo' && !tentados[l.id] && new Date(l.quando).getTime() <= agora; })) conferirMeus();
      if (naoPerturbe && !quieta()) { naoPerturbe = null; desenharNaoPerturbe(); }
    }, 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { buscar(false); buscarMeus(); conferir(); pedirTelaAcesa(); } });
    window.addEventListener('online', function () { buscar(true); buscarMeus(); });
    pedirTelaAcesa();
    // Navegador só deixa tocar som depois do primeiro toque na página. Se a página abriu
    // sozinha (tablet reiniciou), avisa para tocar uma vez.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      var dica = document.createElement('button');
      dica.type = 'button';
      dica.className = 'lembrete-liberar';
      dica.textContent = 'Toque aqui uma vez para a Jean poder falar os lembretes da agenda';
      document.getElementById('lembretes').appendChild(dica);
      var tirar = function () { dica.remove(); document.removeEventListener('pointerdown', tirar, true); };
      document.addEventListener('pointerdown', tirar, true);
      dica.hidden = true;
      op.aoMudarDica = function () { dica.hidden = !(estado && estado.conectada && vozLigada()); };
    }
  }

  return {
    iniciar: iniciar,
    atualizar: function () { buscarMeus(); return buscar(true); },
    estado: function () { return estado; },
    eventos: function () { return eventos; },
    erro: function () { return erro; },
    vozLigada: vozLigada,
    ligarVoz: function (sim) { gravar(CHAVE_VOZ, sim ? '1' : '0'); },
    telaAcesaLigada: function () { return ler(CHAVE_TELA, '0') === '1'; },
    temTelaAcesa: 'wakeLock' in navigator,
    telaAcesa: telaAcesa,
    testar: function () {
      avisar({ id: 'teste', titulo: 'Exemplo de compromisso', inicio: new Date(Date.now() + 10 * 60000).toISOString(), local: null }, true);
    },
    aviso: aviso,
    meus: function () { return meus; },
    rotinas: function () { return rotinas; },
    vezes: function () { return vezes; },
    erroRotinas: function () { return erroRotinas; },
    conferidoEm: function () { return conferidoEm; },
    erroMeus: function () { return erroMeus; },
    atualizarMeus: buscarMeus,
    quieta: quieta,
    quantoFalta: quantoFalta,
    hora: hora,
  };
})();
