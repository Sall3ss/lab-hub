// voz.js - a voz da Jean na tela (etapa 4, 14/11/2026). Tudo gratis:
//   Modo A  ditado / conversa por voz  -> reconhecimento de fala do PROPRIO navegador
//   Modo B  audio gravado             -> gravador do navegador; quem ouve e o Gemini
//   Modo C  Jean falando              -> voz OFICIAL do Gemini (TTS), em streaming;
//                                        reserva: a voz do proprio navegador
// O nome "Jean" vira "Djin" so no que e falado (pronuncia de Jean Grey); na tela fica "Jean".
// Claude (Opus 5.5), Lab Hub.
var VozJean = (function () {
  var API = '/api/p/jean';

  // ------------------------------------------------------------------ texto para fala
  // Markdown nao se le em voz alta: tira simbolos, troca codigo longo e links por aviso.
  function paraVoz(md) {
    var t = String(md || '');
    t = t.replace(/```[\s\S]*?(```|$)/g, function (bloco) {
      var miolo = bloco.replace(/^```[^\n]*\n?/, '').replace(/```$/, '').trim();
      return miolo.length > 120 || miolo.split('\n').length > 2 ? '\nEnviei o código na tela.\n' : ' ' + miolo + ' ';
    });
    t = t
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/https?:\/\/\S+/g, 'o link está na tela')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, '$1.')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*[-*•]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
      .replace(/^\s*(-{3,}|\*{3,})\s*$/gm, '')
      .replace(/\|/g, ', ')
      .replace(/(\*\*|__|\*|_|~~)/g, '')
      .replace(/\(proposta abaixo\)/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
      .replace(/([^.!?:;\n])\n+/g, '$1. ')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length > 4500) t = t.slice(0, 4500).replace(/\s\S*$/, '') + '. O restante está na tela.';
    return t;
  }
  function pronuncia(t) { return t.replace(/\bJean\b/g, 'Djin'); }

  // ------------------------------------------------------------------ tocar (Modo C)
  var ctx = null;
  function destravar() {
    // Navegadores (iPhone principalmente) so liberam som depois de um toque da pessoa.
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { /* sem WebAudio: a reserva do navegador ainda funciona */ }
  }

  // Medidor do som que sai (14/11): a esfera da Jean pulsa com o volume real da fala.
  var analisador = null, amostrasNivel = null;
  function saida() {
    if (!analisador) {
      analisador = ctx.createAnalyser();
      analisador.fftSize = 512;
      analisador.connect(ctx.destination);
      amostrasNivel = new Float32Array(analisador.fftSize);
    }
    return analisador;
  }
  // Volume da fala agora, de 0 a 1. -1 = falando sem dar para medir (voz do navegador).
  function nivel() {
    if (!atual) return 0;
    if (!analisador || !atual.fontes.length) return -1;
    analisador.getFloatTimeDomainData(amostrasNivel);
    var soma = 0;
    for (var i = 0; i < amostrasNivel.length; i++) soma += amostrasNivel[i] * amostrasNivel[i];
    return Math.min(1, Math.sqrt(soma / amostrasNivel.length) * 3.5);
  }

  // 30/12: quanto da fala já saiu, de 0 a 1 (-1 = o som ainda não começou). Enquanto a voz do
  // Gemini chega em pedaços o total é estimado (uns 15 caracteres por segundo); depois é exato.
  var progressoAntes = 0;
  function progresso() {
    var a = atual, p;
    if (!a) return 1;
    if (a.frases) p = (a.ditas + Math.min(a.agora * .95, (Date.now() - a.fraseEm) / 1000 * 15)) / a.total;
    else {
      if (!a.fontes.length || !ctx) return -1;
      var tocado = Math.max(0, ctx.currentTime - a.inicio);
      p = tocado / Math.max(.1, a.acabouRede ? a.fim - a.inicio : Math.max(a.letras / 15, a.fim - a.inicio + 1));
    }
    progressoAntes = Math.max(progressoAntes, Math.min(1, p));
    return progressoAntes;
  }

  var atual = null; // fala em andamento
  var ultimoMotor = null;

  function parar() {
    if (!atual) return;
    var a = atual; atual = null;
    a.parado = true;
    try { a.controle && a.controle.abort(); } catch (e) { /* nada */ }
    a.fontes.forEach(function (f) { try { f.stop(); } catch (e) { /* ja parou */ } });
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) { /* nada */ }
    if (a.aoTerminar) a.aoTerminar({ interrompida: true });
  }

  /** Fala o texto (Markdown). opcoes: aoComecar(motor), aoTerminar(info). */
  function falar(md, opcoes) {
    opcoes = opcoes || {};
    parar();
    var texto = paraVoz(md);
    if (!texto) { if (opcoes.aoTerminar) opcoes.aoTerminar({}); return; }
    destravar();
    var a = { fontes: [], parado: false, aoTerminar: opcoes.aoTerminar, controle: new AbortController(), fim: 0, pendentes: 0, acabouRede: false, letras: texto.length, inicio: 0 };
    atual = a; progressoAntes = 0;
    pelaVozDoGemini(a, texto, opcoes).catch(function () {
      if (a.parado || atual !== a) return;
      if (a.fontes.length) return terminouSeAcabou(a); // ja tocou parte: nao recomeca do zero
      pelaVozDoNavegador(a, texto, opcoes);
    });
  }

  function terminouSeAcabou(a) {
    if (!a.acabouRede || a.pendentes > 0 || a.parado) return;
    var resto = Math.max(0, (a.fim - (ctx ? ctx.currentTime : 0)) * 1000);
    setTimeout(function () {
      if (atual !== a || a.parado) return;
      atual = null;
      if (a.aoTerminar) a.aoTerminar({ motor: ultimoMotor });
    }, resto + 50);
  }

  async function pelaVozDoGemini(a, texto, opcoes) {
    if (!ctx) throw new Error('sem WebAudio');
    // Na conversa nao da para esperar: 12 s sem o primeiro pedaco de voz, desiste e a voz
    // do navegador assume (14/11: houve espera de mais de 80 s no PC).
    var semVoz = setTimeout(function () { if (!a.fontes.length) a.controle.abort(); }, 12000);
    try { return await pelaVozDoGeminiDeFato(a, texto, opcoes); } finally { clearTimeout(semVoz); }
  }

  async function pelaVozDoGeminiDeFato(a, texto, opcoes, guardada) {
    var r = guardada || await fetch(API + '/falar', {
      method: 'POST', credentials: 'same-origin', signal: a.controle.signal,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: texto }),
    });
    if (!r.ok) throw new Error('voz do Gemini indisponível (' + r.status + ')');
    ultimoMotor = 'Gemini (' + (r.headers.get('x-jean-voz') || 'voz') + ')';
    var leitor = r.body.getReader(), dec = new TextDecoder(), resto = '', viuDelta = false, sobra = null, tocou = false;
    a.fim = ctx.currentTime + 0.08;
    for (;;) {
      var parte = await leitor.read();
      if (parte.done) break;
      resto += dec.decode(parte.value, { stream: true });
      var i;
      while ((i = resto.indexOf('\n')) >= 0) {
        var linha = resto.slice(0, i).trim();
        resto = resto.slice(i + 1);
        if (linha.indexOf('data:') !== 0) continue;
        var ev; try { ev = JSON.parse(linha.slice(5)); } catch (e) { continue; }
        var achados = [];
        acharAudio(ev, [], achados);
        var deltas = achados.filter(function (x) { return x.delta; });
        var usar = deltas.length ? deltas : (viuDelta ? [] : achados);
        if (deltas.length) viuDelta = true;
        for (var k = 0; k < usar.length; k++) {
          if (a.parado) return;
          sobra = await tocarPedaco(a, usar[k], sobra);
          if (!tocou) { tocou = true; if (opcoes.aoComecar) opcoes.aoComecar(ultimoMotor); }
        }
      }
    }
    if (!tocou) throw new Error('a voz veio vazia');
    a.acabouRede = true;
    terminouSeAcabou(a);
  }

  // Procura audio em qualquer lugar do evento ({type:'audio', data} ou mime audio/*),
  // marcando se veio dentro de um "delta" (pedaco do streaming).
  function acharAudio(o, caminho, saida) {
    if (!o || typeof o !== 'object') return;
    var mime = o.mime_type || o.mimeType || '';
    if (typeof o.data === 'string' && o.data.length > 16 && (o.type === 'audio' || /^audio\//.test(mime))) {
      saida.push({ data: o.data, mime: mime, delta: caminho.indexOf('delta') >= 0 });
      return;
    }
    for (var c in o) if (Object.prototype.hasOwnProperty.call(o, c)) acharAudio(o[c], caminho.concat(c), saida);
  }

  function base64ParaBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function tocarPedaco(a, pedaco, sobra) {
    var bytes = base64ParaBytes(pedaco.data);
    var buffer;
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
      // WAV completo (RIFF): o navegador decodifica.
      buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
    } else {
      // PCM 16 bits little-endian, mono. Um byte pode sobrar entre pedacos.
      if (sobra) { var junto = new Uint8Array(sobra.length + bytes.length); junto.set(sobra); junto.set(bytes, sobra.length); bytes = junto; sobra = null; }
      if (bytes.length % 2) { sobra = bytes.slice(bytes.length - 1); bytes = bytes.slice(0, bytes.length - 1); }
      var taxa = Number((/rate=(\d+)/.exec(pedaco.mime) || [])[1]) || 24000;
      var amostras = bytes.length / 2, dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (!amostras) return sobra;
      buffer = ctx.createBuffer(1, amostras, taxa);
      var canal = buffer.getChannelData(0);
      for (var i = 0; i < amostras; i++) canal[i] = dv.getInt16(i * 2, true) / 32768;
    }
    if (a.parado) return sobra;
    var fonte = ctx.createBufferSource();
    fonte.buffer = buffer;
    fonte.connect(saida());
    var inicio = Math.max(ctx.currentTime + 0.03, a.fim);
    if (!a.fontes.length) a.inicio = inicio;
    fonte.start(inicio);
    a.fim = inicio + buffer.duration;
    a.fontes.push(fonte);
    a.pendentes++;
    fonte.onended = function () { a.pendentes--; terminouSeAcabou(a); };
    return sobra;
  }

  // ------------------------------------------------------------------ falas curtas (20/12)
  // Dono: "quando eu chamar a Jean, quero que ela responda algo para confirmar que ouviu".
  // Gerar a voz na hora leva segundos; aqui as frases curtas ("Oi?", "Já vejo") sao geradas
  // UMA vez com a voz dela e guardadas no aparelho (Cache do navegador, ~50 KB cada). Na
  // chamada tocam na hora. Sem a gravacao (ainda baixando, ou sem a voz do Gemini), a voz do
  // navegador fala, que tambem e imediata.
  // v2 (29/12): a v1 podia ter frases feitas com o modelo reserva (voz diferente); agora so
  // entra frase feita com o modelo principal, e a v1 e apagada.
  var CACHE_FALAS = 'jean-falas-v2', preparando = false;
  try { if (window.caches) caches.delete('jean-falas-v1'); } catch (e) { /* nada */ }
  function chaveFala(texto) { return '/__jean-falas/' + encodeURIComponent(texto); }
  // No maximo `porVez` frases novas por abertura da pagina: cada uma gasta uma geracao da voz
  // do Gemini (uma vez so por aparelho); o repertorio completa ao longo de algumas aberturas.
  async function prepararFalas(lista, porVez) {
    if (preparando || !window.caches) return;
    preparando = true;
    var novas = 0;
    try {
      var c = await caches.open(CACHE_FALAS);
      for (var i = 0; i < lista.length; i++) {
        if (await c.match(chaveFala(lista[i]))) continue;
        if (porVez && novas >= porVez) break;
        novas++;
        var r = await fetch(API + '/falar', { method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: lista[i] }) });
        if (!r.ok || !/event-stream/.test(r.headers.get('content-type') || '')) break; // sem a voz do Gemini agora: tenta outro dia
        if (r.headers.get('x-jean-voz-reserva')) { try { await r.body.cancel(); } catch (e) { /* nada */ } break; } // voz reserva: não guarda
        var corpo = await r.text();
        if (corpo.indexOf('data:') < 0) break;
        await c.put(chaveFala(lista[i]), new Response(corpo, { headers: { 'content-type': 'text/event-stream', 'x-jean-voz': r.headers.get('x-jean-voz') || 'voz' } }));
      }
    } catch (e) { /* sem rede ou sem cota: fica a voz do navegador */ }
    finally { preparando = false; }
  }
  // Frases ja guardadas neste aparelho (a tela prefere essas: tocam com a voz dela).
  async function falasGuardadas() {
    try {
      if (!window.caches) return [];
      return (await (await caches.open(CACHE_FALAS)).keys()).map(function (r) {
        return decodeURIComponent(new URL(r.url).pathname.replace('/__jean-falas/', ''));
      });
    } catch (e) { return []; }
  }
  async function falarCurto(texto, opcoes) {
    opcoes = opcoes || {};
    parar(); destravar();
    var a = { fontes: [], parado: false, aoTerminar: opcoes.aoTerminar, controle: new AbortController(), fim: 0, pendentes: 0, acabouRede: false };
    atual = a;
    var guardada = null;
    try { if (window.caches) guardada = await (await caches.open(CACHE_FALAS)).match(chaveFala(texto)); } catch (e) { /* sem cache */ }
    if (a.parado || atual !== a) return;
    if (!guardada || !ctx) return pelaVozDoNavegador(a, texto, opcoes);
    pelaVozDoGeminiDeFato(a, texto, opcoes, guardada).catch(function () {
      if (a.parado || atual !== a) return;
      if (a.fontes.length) return terminouSeAcabou(a);
      pelaVozDoNavegador(a, texto, opcoes);
    });
  }

  // Reserva: voz do proprio navegador (gratis, sem internet do lado do Google).
  // 29/12 (dono: "às vezes ela troca a voz"): o Chrome entrega a lista de vozes ATRASADO; na
  // primeira fala a lista vinha vazia e saia a voz padrao do aparelho, nas seguintes a escolhida.
  // Agora a lista e carregada ao abrir a pagina, a voz escolhida fica lembrada neste aparelho
  // (sempre a mesma) e a fala espera a lista por ate 1,5 s.
  var vozes = [];
  function carregarVozes() { try { var v = window.speechSynthesis.getVoices(); if (v && v.length) vozes = v; } catch (e) { /* nada */ } return vozes; }
  if (window.speechSynthesis) {
    carregarVozes();
    try { window.speechSynthesis.addEventListener('voiceschanged', carregarVozes); } catch (e) { window.speechSynthesis.onvoiceschanged = carregarVozes; }
  }
  function esperarVozes() {
    return new Promise(function (ok) {
      if (carregarVozes().length || !window.speechSynthesis) return ok();
      var t0 = Date.now();
      (function olhar() { if (carregarVozes().length || Date.now() - t0 > 1500) return ok(); setTimeout(olhar, 100); })();
    });
  }
  function vozDoNavegadorPtBR() {
    var lista = carregarVozes();
    var pt = lista.filter(function (v) { return /^pt[-_]BR/i.test(v.lang); });
    if (!pt.length) pt = lista.filter(function (v) { return /^pt/i.test(v.lang); });
    var lembrada = null;
    try { lembrada = localStorage.getItem('jean.vozNavegador'); } catch (e) { /* nada */ }
    var escolhida = (lembrada && pt.find(function (v) { return v.name === lembrada; })) ||
      pt.find(function (v) { return /francisca|thalita|luciana|maria|vit[oó]ria|female|feminin/i.test(v.name); }) ||
      pt.find(function (v) { return /google/i.test(v.name); }) || pt[0] || null;
    if (escolhida && escolhida.name !== lembrada) { try { localStorage.setItem('jean.vozNavegador', escolhida.name); } catch (e) { /* nada */ } }
    return escolhida;
  }

  function pelaVozDoNavegador(a, texto, opcoes) {
    if (!window.speechSynthesis) { atual = null; if (a.aoTerminar) a.aoTerminar({ erro: 'sem voz' }); return; }
    if (!vozes.length) { esperarVozes().then(function () { if (!a.parado && atual === a) pelaVozDoNavegadorDeFato(a, texto, opcoes); }); return; }
    pelaVozDoNavegadorDeFato(a, texto, opcoes);
  }
  function pelaVozDoNavegadorDeFato(a, texto, opcoes) {
    ultimoMotor = 'voz do navegador (reserva)';
    // Frases curtas: o Chrome corta falas longas no meio.
    var frases = pronuncia(texto).match(/[^.!?]+[.!?]*/g) || [texto];
    var voz = vozDoNavegadorPtBR();
    var k = 0;
    a.frases = frases; a.ditas = 0; a.agora = 0; a.fraseEm = Date.now(); a.total = frases.join('').length || 1;
    if (opcoes.aoComecar) opcoes.aoComecar(ultimoMotor);
    (function proxima() {
      if (a.parado || atual !== a) return;
      if (k >= frases.length) { atual = null; if (a.aoTerminar) a.aoTerminar({ motor: ultimoMotor }); return; }
      a.ditas += a.agora; a.agora = frases[k].length; a.fraseEm = Date.now();
      var u = new SpeechSynthesisUtterance(frases[k++].trim());
      u.lang = 'pt-BR'; if (voz) u.voice = voz; u.rate = 1.05;
      u.onend = proxima; u.onerror = proxima;
      window.speechSynthesis.speak(u);
    })();
  }

  // ------------------------------------------------------------------ ouvir (Modo A)
  var Reconhecedor = window.SpeechRecognition || window.webkitSpeechRecognition;

  // O navegador nao conhece "Jean" em ingles nem os nomes do hub: corrige os enganos comuns.
  function corrigirNome(t) {
    return t
      .replace(/^(\s*)(djin|djim|gin|jin|jim|gim|dim|din|jean)\b[,.]?/i, '$1Jean,')
      .replace(/\b(djin|djim|gin|jin|jim|gim)\b(?=\s*[,!?])/gi, 'Jean')
      .replace(/\bcyber[\s-]?(idol|ido|idle|aidol|aidou|aido|idou|ideal|ideo|io)\b/gi, 'Cyberidle')
      .replace(/\blab[\s-]?(hub|hab|rub|rab|ab)\b/gi, 'Lab Hub')
      .replace(/^Jean,\s*$/, 'Jean');
  }

  // 14/11 no ar (Android): o Chrome do celular reenvia a frase INTEIRA a cada pedaco
  // ("dim o que", "dim o que ficou", "dim o que ficou faltando"...) e somar os pedacos
  // duplicava tudo. Agora o texto e remontado do zero a cada evento, e um pedaco que
  // apenas repete o anterior com mais palavras SUBSTITUI o anterior em vez de somar.
  function normal(t) { return t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim(); }
  // 20/12 (dono: "Jean, que horas são?" virou "Que horas são?, que horas são?"): o mesmo
  // trecho dito uma vez e escrito duas, colado. Um bloco de 2+ palavras repetido LOGO EM
  // SEGUIDA fica uma vez só (vale a pontuação do fim da segunda cópia). Frase inteira de 1
  // palavra repetida ("não não") é fala normal e fica.
  function semRepeticao(texto) {
    var t = String(texto || '').trim().split(/\s+/).filter(Boolean);
    var n = t.map(function (w) { return w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); });
    var mudou = true;
    while (mudou) {
      mudou = false;
      for (var tam = Math.floor(t.length / 2); tam >= 2 && !mudou; tam--) {
        for (var i = 0; i + 2 * tam <= t.length; i++) {
          var igual = true;
          for (var k = 0; k < tam; k++) if (!n[i + k] || n[i + k] !== n[i + tam + k]) { igual = false; break; }
          if (!igual) continue;
          var fimDaSegunda = t[i + 2 * tam - 1];
          t.splice(i + tam, tam); n.splice(i + tam, tam);
          t[i + tam - 1] = t[i + tam - 1].replace(/[^\p{L}\p{N}]+$/u, '') + (fimDaSegunda.match(/[^\p{L}\p{N}]+$/u) || [''])[0];
          mudou = true; break;
        }
      }
    }
    return t.join(' ');
  }
  function juntar(pedacos) {
    var partes = [];
    pedacos.forEach(function (t) {
      t = String(t || '').trim();
      if (!t) return;
      var ult = partes[partes.length - 1];
      if (ult === undefined) { partes.push(t); return; }
      var a = normal(ult).split(' '), b = normal(t).split(' '), comum = 0;
      while (comum < a.length && comum < b.length && a[comum] === b[comum]) comum++;
      if (comum === b.length && b.length <= a.length) return;                 // repetiu igual ou menor: ignora
      // 17/12 no ar (tablet): a mesma frase veio duas vezes com uma diferenca pequena
      // ("as 11:00" / "as 11 horas") e saiu dobrada. Frase quase igual a anterior = a mesma
      // frase reescrita pelo navegador: fica a mais nova.
      if (parecida(a, b)) { partes[partes.length - 1] = t; return; }
      if (comum >= 1 && comum >= a.length - 1) partes[partes.length - 1] = t;  // cresceu (ou corrigiu a ultima palavra): troca
      else partes.push(t);
    });
    // Mesma palavra 3+ vezes seguidas ("dim dim dim") vira uma so. "que que" (2x) e fala normal.
    return semRepeticao(partes.join(' ').replace(/\b(\p{L}+)(\s+\1\b){2,}/giu, '$1').replace(/\s+/g, ' ').trim());
  }

  // Frases com 4+ palavras e 70% das palavras em comum (na mesma ordem aproximada).
  function parecida(a, b) {
    if (a.length < 4 || b.length < 4) return false;
    var conta = {}, comuns = 0;
    a.forEach(function (w) { conta[w] = (conta[w] || 0) + 1; });
    b.forEach(function (w) { if (conta[w]) { conta[w]--; comuns++; } });
    return comuns / Math.max(a.length, b.length) >= 0.7 && a[0] === b[0];
  }

  // Tablet Android no "modo computador" do Chrome diz que e Linux/PC: sem isto, caia no
  // modo continuo, que no Android repete a frase (17/12).
  var android = /Android/i.test(navigator.userAgent) ||
    !!(navigator.userAgentData && /android/i.test(navigator.userAgentData.platform || '')) ||
    (/Linux/i.test(navigator.platform || '') && navigator.maxTouchPoints > 0 && !/Windows|Mac|CrOS/i.test(navigator.userAgent));

  /**
   * Ouve em pt-BR. opcoes.aoTexto(texto) enquanto fala; aoFim(texto) ao terminar.
   * opcoes.continuo: no ditado, segue ouvindo ate a pessoa parar (no Android, que nao
   * aguenta o modo continuo, isso e feito religando a escuta a cada frase).
   */
  function ouvir(opcoes) {
    if (!Reconhecedor) return null;
    var rec = new Reconhecedor();
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    rec.continuous = !android;
    rec.maxAlternatives = 1;
    var anteriores = '', atual = '', parado = false;
    function textoTodo() { return corrigirNome(juntar([anteriores, atual])); }
    rec.onresult = function (ev) {
      var lista = [];
      for (var i = 0; i < ev.results.length; i++) lista.push(ev.results[i][0].transcript);
      atual = juntar(lista);
      if (opcoes.aoTexto) opcoes.aoTexto(textoTodo());
    };
    // 'no-speech' e 'aborted' nao sao defeito: terminam com texto vazio, e quem chamou
    // avisa "nao ouvi nada" (antes isso sumia calado - foi o caso do PC em 14/11).
    rec.onerror = function (ev) {
      if (ev.error === 'no-speech' || ev.error === 'aborted') return;
      if (opcoes.aoErro) opcoes.aoErro(ev.error);
    };
    rec.onend = function () {
      if (android && opcoes.continuo && !parado) {
        anteriores = juntar([anteriores, atual]); atual = '';
        try { rec.start(); return; } catch (e) { /* nao religou: termina */ }
      }
      if (opcoes.aoFim) opcoes.aoFim(textoTodo());
    };
    try { rec.start(); } catch (e) { if (opcoes.aoErro) opcoes.aoErro('start'); return null; }
    return {
      parar: function () { parado = true; try { rec.stop(); } catch (e) { /* ja parou */ } },
      abortar: function () { parado = true; try { rec.abort(); } catch (e) { /* nada */ } },
    };
  }

  // ------------------------------------------------------------------ gravar (Modo B)
  var FORMATOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

  // Microfone escolhido na tela (vale para gravar e para ouvir pelo Gemini). O ditado do
  // navegador NAO deixa escolher: usa o microfone padrao do proprio navegador.
  function microfoneEscolhido() { try { return localStorage.getItem('jean.microfone') || ''; } catch (e) { return ''; } }
  function escolherMicrofone(id) { try { localStorage.setItem('jean.microfone', id || ''); } catch (e) { /* nada */ } }

  async function abrirMicrofone(id) {
    var base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (id) {
      try { return await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: id } }, base) }); }
      catch (e) { if (e && e.name === 'NotAllowedError') throw e; /* sumiu (desplugado): usa o padrao */ }
    }
    return navigator.mediaDevices.getUserMedia({ audio: base });
  }

  async function listarMicrofones() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    var lista = await navigator.mediaDevices.enumerateDevices();
    return lista.filter(function (d) { return d.kind === 'audioinput'; })
      .map(function (d, i) { return { id: d.deviceId, nome: d.label || ('Microfone ' + (i + 1)) }; });
  }

  /** Mede o volume do microfone ao vivo (janela "Microfone"). Devolve { parar }. */
  async function medirMicrofone(id, aoNivel) {
    destravar();
    var stream = await abrirMicrofone(id);
    var src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
    an.fftSize = 512; src.connect(an);
    var d = new Uint8Array(an.fftSize), vivo = true;
    (function laco() {
      if (!vivo) return;
      an.getByteTimeDomainData(d);
      var soma = 0; for (var i = 0; i < d.length; i++) { var v = (d[i] - 128) / 128; soma += v * v; }
      aoNivel(Math.min(1, Math.sqrt(soma / d.length) * 4));
      requestAnimationFrame(laco);
    })();
    return { parar: function () { vivo = false; stream.getTracks().forEach(function (t) { t.stop(); }); } };
  }

  async function gravar(opcoes) {
    opcoes = opcoes || {};
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('Este navegador não grava áudio.');
    var stream = await abrirMicrofone(opcoes.microfone !== undefined ? opcoes.microfone : microfoneEscolhido());
    var formato = FORMATOS.find(function (f) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(f); }) || '';
    var rec = new MediaRecorder(stream, formato ? { mimeType: formato, audioBitsPerSecond: 32000 } : undefined);
    var pedacos = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) pedacos.push(e.data); };
    destravar();
    var analisador = null;
    try {
      var src = ctx.createMediaStreamSource(stream);
      analisador = ctx.createAnalyser(); analisador.fftSize = 512;
      src.connect(analisador);
    } catch (e) { /* sem onda: grava mesmo assim */ }
    var tempo = 0, marco = Date.now(), pausado = false;
    rec.start(250);
    function soltar() { stream.getTracks().forEach(function (t) { t.stop(); }); }
    return {
      formato: function () { return (rec.mimeType || formato || 'audio/webm').split(';')[0]; },
      segundos: function () { return Math.round((tempo + (pausado ? 0 : Date.now() - marco)) / 1000); },
      pausado: function () { return pausado; },
      pausar: function () { if (!pausado && rec.state === 'recording') { rec.pause(); tempo += Date.now() - marco; pausado = true; } },
      continuar: function () { if (pausado && rec.state === 'paused') { rec.resume(); marco = Date.now(); pausado = false; } },
      nivel: function () {
        if (!analisador) return 0;
        var d = new Uint8Array(analisador.fftSize); analisador.getByteTimeDomainData(d);
        var soma = 0; for (var i = 0; i < d.length; i++) { var v = (d[i] - 128) / 128; soma += v * v; }
        return Math.min(1, Math.sqrt(soma / d.length) * 4);
      },
      terminar: function () {
        return new Promise(function (ok) {
          rec.onstop = function () { soltar(); ok(new Blob(pedacos, { type: (rec.mimeType || formato || 'audio/webm') })); };
          if (!pausado) tempo += Date.now() - marco;
          pausado = true;
          rec.stop();
        });
      },
      cancelar: function () { try { rec.onstop = soltar; rec.stop(); } catch (e) { soltar(); } },
    };
  }

  /**
   * Ouvir pelo GEMINI (conversa por voz em qualquer navegador, com o microfone escolhido):
   * grava, percebe quando a pessoa comecou e parou de falar (volume) e entrega o audio.
   * aoNivel(n) para animar; aoFim(blob, segundos) - blob null se ninguem falou.
   */
  async function escutarPeloGemini(opcoes) {
    var g = await gravar({});
    var inicio = Date.now(), recentes = [], falou = false, ultimaVoz = 0, acabou = false, tempoDeVoz = 0;
    // Quando a pessoa terminou de falar (14/11, ajustado no ar):
    //  - 1,3 s de silencio parecia lento; 0,75 s CORTOU "Jean, [pausa] que horas sao?" no
    //    "Jean" (a pausa depois do nome e natural). Agora o silencio exigido depende de
    //    quanto ja foi falado: fala curta (ate 1,5 s de voz, tipo so o nome) espera 1,8 s;
    //    depois disso, 1,1 s.
    //  - Histerese: depois que a fala comecou, so conta silencio abaixo de 60% do limiar.
    //  - Ruido do ambiente = MENOR volume do ultimo 1,5 s (medir so no comeco errava quando a
    //    pessoa ja comecava falando ou a voz da Jean ainda saia da caixa de som), com teto.
    var LIMIAR_MIN = 0.1, LIMIAR_MAX = 0.22, SILENCIO_CURTO_MS = 1800, SILENCIO_MS = 1100, VOZ_CURTA_MS = 1500, ESPERA_MAX_MS = 12000, FALA_MAX_MS = 120000;
    function fim(comAudio) {
      if (acabou) return; acabou = true;
      clearInterval(laco);
      if (!comAudio) { g.cancelar(); opcoes.aoFim(null, 0); return; }
      if (opcoes.aoParar) opcoes.aoParar(); // a tela ja mostra "Pensando" enquanto o arquivo fecha
      var segs = g.segundos();
      g.terminar().then(function (blob) { opcoes.aoFim(blob, segs); });
    }
    var laco = setInterval(function () {
      var n = g.nivel(), agora = Date.now();
      if (opcoes.aoNivel) opcoes.aoNivel(n);
      if (agora - inicio < 200) return; // o clique de comecar
      recentes.push(n); if (recentes.length > 15) recentes.shift();
      var ruido = Math.min.apply(null, recentes);
      var limiar = Math.min(LIMIAR_MAX, Math.max(LIMIAR_MIN, ruido * 2.5));
      if (n > limiar) { if (!falou && opcoes.aoComecarFala) opcoes.aoComecarFala(); falou = true; ultimaVoz = agora; tempoDeVoz += 100; }
      else if (falou && n > limiar * 0.6) ultimaVoz = agora; // ainda falando baixinho
      var silencioPedido = tempoDeVoz < VOZ_CURTA_MS ? SILENCIO_CURTO_MS : SILENCIO_MS;
      if (falou && agora - ultimaVoz > silencioPedido) fim(true);
      else if (!falou && agora - inicio > ESPERA_MAX_MS) fim(false);
      else if (agora - inicio > FALA_MAX_MS) fim(true);
    }, 100);
    return { parar: function () { fim(falou); }, abortar: function () { fim(false); } };
  }

  return {
    microfoneEscolhido: microfoneEscolhido, escolherMicrofone: escolherMicrofone,
    listarMicrofones: listarMicrofones, medirMicrofone: medirMicrofone, escutarPeloGemini: escutarPeloGemini,
    paraVoz: paraVoz, falar: falar, parar: parar, destravar: destravar,
    falarCurto: falarCurto, prepararFalas: prepararFalas, falasGuardadas: falasGuardadas,
    falando: function () { return !!atual; },
    nivel: nivel, progresso: progresso,
    motor: function () { return ultimoMotor; },
    temDitado: !!Reconhecedor, ouvir: ouvir,
    temGravador: !!(navigator.mediaDevices && window.MediaRecorder), gravar: gravar,
  };
})();
