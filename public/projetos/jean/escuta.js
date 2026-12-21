/* Modo escuta da Jean: chamar pelo nome, sem tocar na tela. Lab Hub, Claude (Opus 5.5), 17/12/2026.
 *
 * Como funciona (decidido com o dono em 17/12):
 *  - Um "ouvido" LOCAL (Vosk, motor aberto que roda dentro do navegador) fica escutando o
 *    microfone e procura so o nome. Nada sai do aparelho enquanto ninguem chama a Jean.
 *  - O ouvido nao entende frases: ele so escolhe, entre o nome e uma lista de palavras comuns
 *    do portugues, a mais parecida com o que ouviu. As palavras comuns existem para "roubar" o
 *    que nao e o nome (testado em 23 min de audiolivro: so o nome = 65 alarmes falsos; com as
 *    1.256 palavras = 0). Menos palavras = mais sensivel (e mais alarme falso).
 *  - "Djin" sai como "gim" no modelo portugues (a palavra mais parecida que ele conhece).
 *  - Ouviu o nome: guarda o som desde ~2 s antes ate a pessoa parar de falar, e entrega em WAV
 *    para a tela (aoChamar). O servidor confere com o Gemini se o nome esta mesmo la (segunda
 *    trava contra alarme falso) e so entao a Jean responde.
 *  - Enquanto a Jean pensa ou fala, a escuta nao conta (senao ela ouve a propria voz).
 *
 * O modelo (31 MB) vem em pedacos de /projetos/jean/escuta/modelo/ e fica guardado no aparelho
 * (Cache API): baixa uma vez so.
 */
var EscutaJean = (function () {
  'use strict';
  var BASE = '/projetos/jean/escuta/';
  // 19/12: era 'jean.escuta', a MESMA chave que a conversa por voz usa para "navegador/gemini":
  // uma apagava a outra (o ditado falhar desligava a escuta). Agora separadas.
  var CH_LIGADA = 'jean.escutaLigada', CH_NIVEL = 'jean.escutaNivel', CH_APRENDIDAS = 'jean.escutaNomes';
  // 19/12: segundo nome para chamar (o "Djin" vira gim/tim/din no ouvido). Lista testada; o servidor confere igual.
  // 19/12: outros nomes SO PARA CHAMAR (dono: o "Djin" vira gim/tim/din no ouvido). Ela continua
  // sendo a Jean. Testados no ouvido: 12/12, sem alarme falso. Os de duas palavras so valem com
  // as duas em sequencia ("na sexta eu vou" nao chama).
  var APELIDOS = { 'sexta-feira': 'Sexta-Feira', trinity: 'Trinity' };
  var SEQUENCIAS = Object.keys(APELIDOS).map(function (k) { return k.split('-'); });
  // Palavras curtas e comuns demais para virar "nome" (disparariam o tempo todo).
  var COMUNS_DEMAIS = ['de', 'que', 'o', 'a', 'e', 'se', 'um', 'uma', 'não', 'do', 'da', 'para', 'com', 'os', 'as', 'em', 'no', 'na', 'é', 'ou', 'ao', 'eu', 'me', 'já', 'sim', 'mas', 'por', 'mais', 'tá', 'né'];
  var NIVEIS = { alta: 'Alta', normal: 'Normal', baixa: 'Baixa' };

  try { if (localStorage.getItem('jean.escutaLigada') === null && localStorage.getItem('jean.escuta') === '1') { localStorage.setItem('jean.escutaLigada', '1'); localStorage.removeItem('jean.escuta'); } } catch (e) { /* sem armazenamento */ }
  function ler(k, padrao) { try { var v = localStorage.getItem(k); return v === null ? padrao : v; } catch (e) { return padrao; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } }

  var st = {
    estado: 'desligada', // desligada | carregando | toque | ouvindo | chamada | ensinando | erro | indisponivel
    detalhe: '', progresso: 0, ouvi: '', ouviEm: 0, chamadas: 0, ultimaChamada: 0, parcial: '',
    volume: 0, limiar: 0, enviados: 0, // diagnostico (18/12): o que chega do microfone e o que vai ao motor
    // 19/12 (ensino ainda preso em 1/4 no tablet): mais diagnostico na tela
    somEm: 0, frases: 0, frasesVazias: 0, resultados: 0, pausa: '', pausaDesde: 0,
    autoteste: null, gravacaoTeste: null, resultadoChamada: null, // 19/12: "Testar o ouvido" e "Gravar e ver o que entendo"
  };
  var modelo = null, rec = null, ctx = null, stream = null, fonte = null, no = null, mudo = null;
  var palavras = null, ouvintes = [], ligando = null;
  var ocupada = function () { return false; }, aoChamar = null;
  var anel = [], ANEL_S = 2.2;           // som dos ultimos ~2 s (para nao cortar o "Jean")
  var ruidos = [], ultimaVoz = 0, ignorarAte = 0, estavaOcupada = false;
  var chamada = null;                     // captura em andamento depois do nome
  var ultimaCapturaUrl = null;            // 19/12: o ultimo audio enviado (para ouvir)
  var epoca = 0;                          // resultados de um reconhecedor antigo sao ignorados

  function publico() {
    return {
      estado: st.estado, detalhe: st.detalhe, progresso: st.progresso, ouvi: st.ouvi, ouviEm: st.ouviEm,
      chamadas: st.chamadas, ultimaChamada: st.ultimaChamada, ligada: ler(CH_LIGADA, '0') === '1', nivel: nivel(),
      parcial: st.parcial, volume: st.volume, limiar: st.limiar, enviados: st.enviados,
      diag: { somEm: st.somEm, frases: st.frases, frasesVazias: st.frasesVazias, resultados: st.resultados, pausa: st.pausa, pausaDesde: st.pausaDesde,
        autoteste: st.autoteste, gravacaoTeste: st.gravacaoTeste, gravando: !!gravTeste, ultimaCaptura: st.ultimaCaptura || null,
        motorMudo: st.frases >= 3 && st.resultados === 0,
        taxa: ctx ? ctx.sampleRate : 0, som: ctx ? ctx.state : '', microfone: stream ? (stream.getAudioTracks()[0] || {}).readyState || '' : '',
        nomeMicrofone: stream ? (stream.getAudioTracks()[0] || {}).label || '' : '' }, aprendidas: aprendidas(), apelidos: Object.keys(APELIDOS).map(function (k) { return APELIDOS[k]; }), ensino: ensino ? { tentativas: ensino.tentativas.slice(), alvo: ensino.alvo } : null, resultadoEnsino: resultadoEnsino,
    };
  }
  function mudar(estado, detalhe) {
    st.estado = estado; if (detalhe !== undefined) st.detalhe = detalhe;
    ouvintes.forEach(function (f) { try { f(publico()); } catch (e) { /* tela */ } });
  }
  function aprendidas() { try { var a = JSON.parse(ler(CH_APRENDIDAS, '[]')); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function nomes() { return palavras.nome.concat(aprendidas(), [].concat.apply([], SEQUENCIAS)); }

  function nivel() { var n = ler(CH_NIVEL, 'normal'); return NIVEIS[n] ? n : 'normal'; }

  var suportado = !!(window.WebAssembly && window.Worker && (window.AudioContext || window.webkitAudioContext) &&
    navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  // ------------------------------------------------------------------ modelo (uma vez so)
  function carregarScript(src) {
    return new Promise(function (ok, falhou) {
      if (window.Vosk) return ok();
      var s = document.createElement('script');
      s.src = src; s.onload = function () { ok(); }; s.onerror = function () { falhou(new Error('não carregou o motor da escuta')); };
      document.head.appendChild(s);
    });
  }

  async function baixarParte(url, cache, aoBytes) {
    if (cache) { var guardado = await cache.match(url); if (guardado) { var b0 = await guardado.blob(); aoBytes(b0.size); return b0; } }
    var r = await fetch(url);
    if (!r.ok) throw new Error('pedaço do modelo respondeu ' + r.status);
    var leitor = r.body.getReader(), pedacos = [];
    for (;;) { var p = await leitor.read(); if (p.done) break; pedacos.push(p.value); aoBytes(p.value.length); }
    var blob = new Blob(pedacos);
    if (cache) { try { await cache.put(url, new Response(blob)); } catch (e) { /* sem espaco: baixa de novo da proxima */ } }
    return blob;
  }

  async function carregarModelo() {
    if (modelo) return modelo;
    var r = await fetch(BASE + 'modelo/manifesto.json', { cache: 'no-store' });
    if (!r.ok) { var e = new Error('O ouvido da escuta não está nesta publicação.'); e.indisponivel = true; throw e; }
    var m = await r.json();
    var nomeCache = 'jean-escuta-' + m.versao, cache = null;
    if (window.caches) {
      try {
        cache = await caches.open(nomeCache);
        (await caches.keys()).forEach(function (k) { if (k.indexOf('jean-escuta-') === 0 && k !== nomeCache) caches.delete(k); });
      } catch (e) { cache = null; }
    }
    var recebidos = 0, partes = [];
    for (var i = 0; i < m.partes.length; i++) {
      partes.push(await baixarParte(BASE + 'modelo/' + m.partes[i] + '?v=' + m.versao, cache, function (n) {
        recebidos += n;
        st.progresso = Math.min(99, Math.round(recebidos * 100 / m.tamanho));
        mudar('carregando', 'Baixando o ouvido (' + st.progresso + '%, só na primeira vez)');
      }));
    }
    mudar('carregando', 'Preparando o ouvido...');
    if (!palavras) palavras = await (await fetch(BASE + 'palavras.json?v=' + m.versao)).json();
    await carregarScript(BASE + 'vosk.js?v=1');
    var url = URL.createObjectURL(new Blob(partes, { type: 'application/gzip' }));
    try { modelo = await window.Vosk.createModel(url, -1); }
    finally { setTimeout(function () { URL.revokeObjectURL(url); }, 60000); }
    return modelo;
  }

  // nivel 'todas': usado no ensino (a palavra mais parecida entre TODAS as que o ouvido conhece)
  function gramatica(n) {
    n = n || nivel();
    var nm = nomes(), resto;
    if (n === 'alta') resto = palavras.comuns.slice(0, 400);
    else if (n === 'normal') resto = palavras.parecidas.concat(palavras.comuns.slice(0, 800));
    else resto = palavras.parecidas.concat(palavras.comuns);
    if (n === 'todas') nm = palavras.nome.slice();
    // Sem "[unk]" (18/12): com ele, o "Djin" quase sempre caia em "nao sei o que e" e era
    // descartado. Sem ele, o som vira a palavra mais parecida (o nome, ou a aprendida no
    // ensino). Medido: 1 alarme falso em 15 min de fala continua, descartado pelo Gemini.
    return JSON.stringify(nm.concat(resto.filter(function (w) { return nm.indexOf(w) < 0; })));
  }

  function temNome(texto) {
    var p = String(texto || '').split(/\s+/);
    if (palavras.nome.concat(aprendidas()).some(function (w) { return p.indexOf(w) >= 0; })) return true;
    return SEQUENCIAS.some(function (seq) {
      for (var i = 0; i + seq.length <= p.length; i++) if (seq.every(function (w, k) { return p[i + k] === w; })) return true;
      return false;
    });
  }

  function novoReconhecedor() {
    if (rec) { try { rec.remove(); } catch (e) { /* ja saiu */ } }
    var minha = ++epoca;
    rec = new modelo.KaldiRecognizer(ctx.sampleRate, gramatica(ensino ? 'todas' : null));
    rec.on('partialresult', function (m) {
      if (minha !== epoca) return;
      var t = ((m.result && m.result.partial) || '').replace(/\[unk\]/g, '').replace(/\s+/g, ' ').trim();
      if (t && t !== st.parcial) { st.parcial = t; st.parcialEm = Date.now(); mudar(st.estado); }
      if (t && !ensino && temNome(t)) ouviuONome();
    });
    rec.on('result', function (m) {
      if (minha !== epoca) return;
      var t = ((m.result && m.result.text) || '').replace(/\[unk\]/g, '').replace(/\s+/g, ' ').trim();
      // O final as vezes volta vazio quando forcamos o fim; o ultimo parcial vale.
      if (!t && st.ultimoParcial) t = st.ultimoParcial;
      st.parcial = ''; st.ultimoParcial = ''; st.resultados++;
      if (!t) { st.frasesVazias++; if (ensino) mudar('ensinando', 'Ouvi um som, mas não formei palavra (' + st.frasesVazias + '). Fale "Jean" um pouco mais alto e perto (' + (ensino.tentativas.length + 1) + ' de ' + ensino.alvo + ').'); }
      if (ensino) return anotarEnsino(t);
      if (!t) return;
      st.ouvi = t; st.ouviEm = Date.now();
      mudar(st.estado);
      if (temNome(t)) ouviuONome();
    });
  }

  // ------------------------------------------------------------------ ensinar o nome (18/12)
  // 18/12 no ar: o dono chamava e ela nao atendia. A lista de palavras comuns (que corta o
  // alarme falso) tambem "engole" o nome: o "Djin" de cada pessoa vira a palavra mais
  // parecida da lista. Aqui a pessoa diz "Jean" 4 vezes; a palavra em que isso vira (2+ vezes)
  // passa a contar como nome NESTE aparelho (localStorage) e sai da lista de comuns.
  var ensino = null, resultadoEnsino = null;
  function ensinar() {
    if (!ctx || st.estado !== 'ouvindo') return false;
    ensino = { tentativas: [], alvo: 4, ate: Date.now() + 45000 };
    resultadoEnsino = null;
    novoReconhecedor();
    mudar('ensinando', 'Diga "Jean" e espere um segundo (1 de 4).');
    return true;
  }
  function anotarEnsino(t) {
    // Trecho so de silencio ou ruido (sem palavra) nao conta como tentativa.
    if (!ensino || !t) return;
    ensino.tentativas.push(t);
    if (ensino.tentativas.length < ensino.alvo && Date.now() < ensino.ate) {
      return mudar('ensinando', 'Ouvi "' + t + '". De novo: diga "Jean" (' + (ensino.tentativas.length + 1) + ' de ' + ensino.alvo + ').');
    }
    terminarEnsino();
  }
  function terminarEnsino(cancelado) {
    if (!ensino) return;
    var e = ensino; ensino = null;
    var conta = {};
    e.tentativas.forEach(function (t) {
      var vistas = {};
      t.split(' ').forEach(function (w) { if (w && !vistas[w]) { vistas[w] = 1; conta[w] = (conta[w] || 0) + 1; } });
    });
    var minimo = e.tentativas.length >= 3 ? 2 : 1;
    var achadas = Object.keys(conta).filter(function (w) { return conta[w] >= minimo; });
    var jaEra = achadas.filter(function (w) { return palavras.nome.indexOf(w) >= 0; });
    var comunsDemais = achadas.filter(function (w) { return COMUNS_DEMAIS.indexOf(w) >= 0; });
    var conhecidas = palavras.parecidas.concat(palavras.comuns);
    var novas = achadas.filter(function (w) { return palavras.nome.indexOf(w) < 0 && COMUNS_DEMAIS.indexOf(w) < 0 && conhecidas.indexOf(w) >= 0; });
    if (cancelado) resultadoEnsino = { tipo: 'cancelado', tentativas: e.tentativas };
    else if (!e.tentativas.length) resultadoEnsino = { tipo: 'nada', tentativas: [] };
    else if (novas.length) {
      var lista = aprendidas();
      novas.forEach(function (w) { if (lista.indexOf(w) < 0) lista.push(w); });
      gravar(CH_APRENDIDAS, JSON.stringify(lista.slice(-8)));
      subirNomes();
      resultadoEnsino = { tipo: 'aprendeu', palavras: novas, tentativas: e.tentativas };
    } else if (jaEra.length) resultadoEnsino = { tipo: 'ja_reconhecia', tentativas: e.tentativas };
    else resultadoEnsino = { tipo: 'nao_aprendeu', comuns: comunsDemais, tentativas: e.tentativas };
    ignorarAte = Date.now() + 1500;
    novoReconhecedor();
    mudar('ouvindo', '');
  }
  function esquecerAprendidas() { gravar(CH_APRENDIDAS, '[]'); subirNomes(); resultadoEnsino = null; if (rec && ctx) novoReconhecedor(); mudar(st.estado); }

  // 19/12: o jeito de chamar aprendido vai para o servidor e vale em todos os aparelhos
  // (ensinar no PC com o headset, usar no tablet). O aparelho guarda uma cópia.
  var nomesServidor = null;
  function subirNomes() { if (nomesServidor) nomesServidor.gravar(aprendidas()).catch(function () { /* fica no aparelho; sobe na próxima */ }); }
  function sincronizarNomes() {
    if (!nomesServidor) return;
    nomesServidor.ler().then(function (r) {
      var doServidor = r && r.nomes;
      if (!Array.isArray(doServidor)) return;
      var local = aprendidas(), juntos = doServidor.slice();
      local.forEach(function (w) { if (juntos.indexOf(w) < 0) juntos.push(w); });
      juntos = juntos.slice(-8);
      var mudou = JSON.stringify(juntos) !== JSON.stringify(local);
      gravar(CH_APRENDIDAS, JSON.stringify(juntos));
      if (JSON.stringify(juntos) !== JSON.stringify(doServidor)) subirNomes();
      if (mudou) { if (rec && ctx && palavras && !ensino) novoReconhecedor(); mudar(st.estado); }
    }).catch(function () { /* sem rede: segue com o do aparelho */ });
  }

  // ------------------------------------------------------------------ microfone
  function rms(d) { var s = 0; for (var i = 0; i < d.length; i++) s += d[i] * d[i]; return Math.sqrt(s / d.length); }

  function aoSom(ev) {
    var d = new Float32Array(ev.inputBuffer.getChannelData(0));
    var agora = Date.now(), n = rms(d), dur = d.length / ctx.sampleRate;
    anel.push(d);
    while (anel.length * dur > ANEL_S) anel.shift();
    // Ruido do ambiente = o volume que fica por baixo 80% do tempo nos ultimos ~6 s (19/12: o
    // minimo absoluto errava com ventoinha/PC ligado: tudo parecia voz).
    ruidos.push(n); if (ruidos.length > Math.round(6 / dur)) ruidos.shift();
    var ordenados = ruidos.slice().sort(function (a, b) { return a - b; });
    var piso = ordenados[Math.floor(ordenados.length * 0.2)] || 0;
    var limiar = Math.max(0.006, Math.min(0.05, piso * 2.2 + 0.003));
    var temVoz = n > limiar;
    st.volume = Math.max(n, st.volume * 0.9); st.limiar = limiar;
    if (gravTeste) { gravTeste.partes.push(d); if (agora - gravTeste.inicio > 4000) terminarGravacaoTeste(); return; }

    if (chamada) return capturar(d, n, limiar, agora, dur);

    st.somEm = agora;
    var motivo = ocupada();
    if (motivo) {
      if (!st.pausa) st.pausaDesde = agora;
      st.pausa = typeof motivo === 'string' ? motivo : 'ocupada';
      estavaOcupada = true; ignorarAte = agora + 1200; return;
    }
    st.pausa = '';
    if (estavaOcupada) { estavaOcupada = false; novoReconhecedor(); } // limpa o que ouviu da Jean
    if (st.estado !== 'ouvindo' && st.estado !== 'ensinando') return;
    if (ensino && Date.now() > ensino.ate) { terminarEnsino(); return; }

    // So manda para o motor quando ha voz (economiza processador no tablet parado), com
    // 0,5 s de antes para nao comer o comeco da palavra.
    if (temVoz) {
      if (agora - ultimaVoz > 1500) { var antes = Math.max(1, Math.round(0.5 / dur)); anel.slice(-antes - 1, -1).forEach(function (x) { rec.acceptWaveformFloat(x, ctx.sampleRate); }); }
      if (!frase) frase = { inicio: agora };
      ultimaVoz = agora;
    }
    if (agora - ultimaVoz < 1500) { rec.acceptWaveformFloat(d, ctx.sampleRate); st.enviados++; }
    // Fim da frase decidido AQUI (19/12: o dono ficou preso em "1 de 4" no ensino). Antes era o
    // motor, esperando silencio de verdade; com ruido de fundo a frase nunca terminava. Agora:
    // 0,7 s abaixo do limiar, ou 6 s de "fala" sem parar (ruido constante), ou o texto parcial
    // parado ha 1,5 s -> pede o resultado final.
    if (frase) {
      var parado = st.parcial && st.parcialEm && agora - st.parcialEm > 1500;
      if (agora - ultimaVoz > 700 || agora - frase.inicio > 6000 || parado) { frase = null; fecharFrase(); }
    }
  }
  var frase = null;
  function fecharFrase() {
    if (!rec) return;
    st.frases++;
    st.ultimoParcial = st.parcial; st.parcialEm = 0;
    try { rec.retrieveFinalResult(); } catch (e) { /* motor ocupado: a proxima frase fecha */ }
  }

  function ouviuONome() {
    if (chamada || st.estado !== 'ouvindo' || Date.now() < ignorarAte || ocupada()) return;
    st.chamadas++; st.ultimaChamada = Date.now();
    comecarCaptura(true);
  }

  // Captura do pedido: do som guardado ate a pessoa parar de falar. Se ela so disse "Jean"
  // e ficou quieta, fecha em ~1 s (20/12: antes esperava 6 s, e o dono achava que ela so
  // "escutava"); a tela confere o nome e a Jean responde "Oi?" antes de ouvir o pedido.
  function comecarCaptura(comAnel) {
    chamada = { partes: comAnel ? anel.slice() : [], inicio: Date.now(), ultimaVoz: Date.now(), vozDepois: 0, comNome: comAnel };
    epoca++; // descarta o que o motor ainda devolver desta frase
    mudar('chamada', 'Ouvi! Pode falar...');
  }
  function capturar(d, n, limiar, agora, dur) {
    var c = chamada;
    c.partes.push(d);
    if (n > limiar) { c.ultimaVoz = agora; c.vozDepois += dur * 1000; }
    else if (n > limiar * 0.6) c.ultimaVoz = agora;
    var desde = agora - c.inicio, silencio = agora - c.ultimaVoz;
    var acabou = (c.vozDepois > 500 && silencio > 1200) || // falou o pedido e parou
      (c.comNome && c.vozDepois <= 500 && desde > 1000 && silencio > 1000) || // so o nome, e silencio
      (c.vozDepois <= 500 && desde > 6000) ||               // depois do "Oi?": nada foi dito
      desde > 25000;
    if (!acabou) return;
    chamada = null;
    var temPedido = c.vozDepois > 500 || c.comNome;
    var wav = paraWav(c.partes, ctx.sampleRate, true), segundos = Math.round(c.partes.length * dur);
    // 19/12: guarda o que foi enviado, para o dono ouvir (Pulso › Agenda) e ir no diagnostico.
    if (ultimaCapturaUrl) URL.revokeObjectURL(ultimaCapturaUrl);
    ultimaCapturaUrl = URL.createObjectURL(wav); agendarApagar();
    st.ultimaCaptura = { em: new Date().toLocaleTimeString('pt-BR'), segundos: segundos, pico: +(paraWav.ultimo.pico || 0).toFixed(4),
      ganho: +(paraWav.ultimo.ganho || 1).toFixed(1), voz_ms: Math.round(c.vozDepois), comNome: !!c.comNome, enviada: !!(temPedido && aoChamar) };
    ignorarAte = Date.now() + 1500;
    mudar('ouvindo', '');
    novoReconhecedor();
    if (temPedido && aoChamar) aoChamar(wav, segundos, { comNome: c.comNome });
  }

  // WAV de 16 kHz, mono, 16 bits (o Gemini aceita; uns 32 KB por segundo).
  // normalizar (19/12): headset no PC chegava a 0,003 de volume e o Gemini nao entendia o nome.
  // Sobe o volume ate o pico ficar em ~0,9 (no maximo 60x desde 19/12).
  function paraWav(partes, taxa, normalizar) {
    var total = 0; partes.forEach(function (p) { total += p.length; });
    var ganho = 1, pico = 0;
    if (normalizar) {
      // 19/12 (tablet com volume 0,0017): pico pelo percentil 99,9, para um estalo nao travar o
      // ganho, e ate 60x. Fica anotado em ultimaCaptura para o diagnostico.
      var abs = new Float32Array(total), q = 0;
      partes.forEach(function (p) { for (var k = 0; k < p.length; k++) abs[q++] = Math.abs(p[k]); });
      abs.sort();
      pico = abs.length ? abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.999))] : 0;
      if (pico > 0) ganho = Math.min(60, Math.max(1, 0.9 / pico));
      paraWav.ultimo = { pico: pico, ganho: ganho };
    }
    var passo = taxa / 16000, saida = new Int16Array(Math.floor(total / passo));
    var tudo = new Float32Array(total), o = 0;
    partes.forEach(function (p) { tudo.set(p, o); o += p.length; });
    for (var i = 0; i < saida.length; i++) {
      var a = Math.floor(i * passo), b = Math.min(total, Math.floor((i + 1) * passo)), s = 0;
      for (var j = a; j < b; j++) s += tudo[j];
      var v = b > a ? s / (b - a) * ganho : 0;
      saida[i] = Math.max(-1, Math.min(1, v)) * 0x7fff;
    }
    var buf = new ArrayBuffer(44 + saida.length * 2), dv = new DataView(buf);
    function txt(p, t) { for (var k = 0; k < t.length; k++) dv.setUint8(p + k, t.charCodeAt(k)); }
    txt(0, 'RIFF'); dv.setUint32(4, 36 + saida.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    txt(36, 'data'); dv.setUint32(40, saida.length * 2, true);
    new Int16Array(buf, 44).set(saida);
    return new Blob([buf], { type: 'audio/wav' });
  }

  async function abrirMicrofone() {
    // Sem o filtro de ruido do navegador (18/12): ele deforma a voz para o motor local.
    var base = { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 };
    var id = window.VozJean && VozJean.microfoneEscolhido && VozJean.microfoneEscolhido();
    if (id) {
      try { return await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: id } }, base) }); }
      catch (e) { if (e && e.name === 'NotAllowedError') throw e; }
    }
    return navigator.mediaDevices.getUserMedia({ audio: base });
  }

  // ------------------------------------------------------------------ testes (19/12)
  // O dono seguia preso em "1 de 4" e o ouvido nao formava palavra nenhuma. Dois testes que
  // separam as causas sem precisar de ninguem olhando o tablet:
  //  1) Testar o ouvido: passa 3 s de audio conhecido DIRETO no motor (sem microfone). Se
  //     nao sair "caiu morto na rua...", o motor nao funciona neste aparelho.
  //  2) Gravar e ver o que entendo: grava 4 s do microfone e passa num reconhecedor com as
  //     palavras comuns; mostra o texto e deixa ouvir a gravacao.
  var gravTeste = null;
  function reconhecerLivre(amostras, taxa) {
    return new Promise(function (ok) {
      var r, textos = [], fim = false;
      // 19/12: com lista de palavras (as comuns + as do teste). O reconhecedor LIVRE monta o
      // vocabulario inteiro e nao terminava em 10 s num tablet com 1 GB de memoria.
      var lista = ['caiu', 'morto', 'na', 'rua', 'ao', 'lado', 'da', 'carroça'].concat(nomes(), palavras.parecidas, palavras.comuns);
      lista = lista.filter(function (w, i) { return lista.indexOf(w) === i; });
      try { r = new modelo.KaldiRecognizer(taxa, JSON.stringify(lista)); } catch (e) { return ok({ erro: 'não criou o reconhecedor: ' + (e && e.message) }); }
      function acabar(extra) { if (fim) return; fim = true; try { r.remove(); } catch (e) { /* nada */ } ok(Object.assign({ texto: textos.join(' ').replace(/\s+/g, ' ').trim() }, extra || {})); }
      r.on('result', function (m) { var t = (m.result && m.result.text) || ''; if (t) textos.push(t); });
      r.on('error', function (m) { acabar({ erro: String((m && m.error) || 'erro do motor') }); });
      var passo = 4096;
      for (var i = 0; i < amostras.length; i += passo) r.acceptWaveformFloat(amostras.subarray(i, Math.min(amostras.length, i + passo)), taxa);
      r.retrieveFinalResult();
      // o resultado final chega depois; sem resposta em 10 s = motor travado
      var t0 = Date.now();
      (function esperar() { if (fim) return; if (textos.length && Date.now() - t0 > 1500) return acabar(); if (Date.now() - t0 > 25000) return acabar(textos.length ? null : { erro: 'o motor não respondeu em 25 s' }); setTimeout(esperar, 300); })();
    });
  }
  async function autoteste() {
    if (!modelo) { st.autoteste = { erro: 'ligue a escuta primeiro' }; mudar(st.estado); return; }
    st.autoteste = { rodando: true }; mudar(st.estado);
    try {
      var buf = await (await fetch(BASE + 'teste.wav?v=1')).arrayBuffer();
      var pcm = new Int16Array(buf, 44, Math.floor((buf.byteLength - 44) / 2)), f = new Float32Array(pcm.length);
      for (var i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
      var t0 = Date.now(), r = await reconhecerLivre(f, 16000);
      var esperadas = ['caiu', 'morto', 'rua', 'lado', 'carroça'], ouvidas = (r.texto || '').split(' ');
      var acertos = esperadas.filter(function (w) { return ouvidas.indexOf(w) >= 0; }).length;
      st.autoteste = { texto: r.texto || '', erro: r.erro || '', acertos: acertos, de: esperadas.length, ms: Date.now() - t0 };
    } catch (e) { st.autoteste = { erro: (e && e.message) || 'falhou' }; }
    mudar(st.estado);
  }
  function gravarTeste() {
    if (!ctx || gravTeste || ctx.state !== 'running' || (st.estado !== 'ouvindo' && st.estado !== 'ensinando')) return false;
    st.gravacaoTeste = null;
    gravTeste = { partes: [], inicio: Date.now() };
    mudar(st.estado);
    return true;
  }
  async function terminarGravacaoTeste() {
    var g = gravTeste; gravTeste = null;
    var total = 0; g.partes.forEach(function (p) { total += p.length; });
    var tudo = new Float32Array(total), o = 0, pico = 0;
    g.partes.forEach(function (p) { tudo.set(p, o); o += p.length; });
    for (var i = 0; i < tudo.length; i++) pico = Math.max(pico, Math.abs(tudo[i]));
    if (st.gravacaoTeste && st.gravacaoTeste.url) URL.revokeObjectURL(st.gravacaoTeste.url);
    st.gravacaoTeste = { rodando: true, pico: pico, url: URL.createObjectURL(paraWav(g.partes, ctx.sampleRate)) }; agendarApagar();
    mudar(st.estado);
    var r = await reconhecerLivre(tudo, ctx.sampleRate);
    st.gravacaoTeste = { texto: r.texto || '', erro: r.erro || '', pico: pico, url: st.gravacaoTeste.url };
    novoReconhecedor(); // a escuta segue de onde estava
    mudar(st.estado);
  }
  function textoDiagnostico() {
    var x = publico(), d = x.diag, n = navigator;
    return [
      'Diagnóstico da escuta da Jean - ' + new Date().toLocaleString('pt-BR'),
      // 19/12: qual versao esta rodando (o tablet mandou diagnostico da escuta antiga) e o aparelho
      // de verdade (Chrome do Android em "Site para computador" se apresenta como Windows).
      'Versão da tela: ' + ((window.__versaoJean && window.__versaoJean.versao) || '?') + (window.__versaoNoAr && window.__versaoJean && window.__versaoNoAr.versao !== window.__versaoJean.versao ? ' (NO AR: ' + window.__versaoNoAr.versao + ' - recarregue a página)' : ''),
      'Aparelho: ' + n.userAgent + ' | memória ' + (n.deviceMemory || '?') + ' GB | núcleos ' + (n.hardwareConcurrency || '?') +
        ' | toque ' + (n.maxTouchPoints || 0) + ' | tela ' + screen.width + 'x' + screen.height +
        (n.userAgentData ? ' | plataforma ' + (n.userAgentData.platform || '?') + (n.userAgentData.mobile ? ' (celular)' : '') : ''),
      'Estado: ' + x.estado + ' ' + (x.detalhe || '') + ' | nível ' + x.nivel + ' | aprendidas: ' + JSON.stringify(x.aprendidas),
      'Áudio: ' + d.taxa + ' Hz ' + d.som + ' | microfone ' + d.microfone + ' | som chegou há ' + (d.somEm ? Math.round((Date.now() - d.somEm) / 1000) + ' s' : 'nunca'),
      'Volume ' + (x.volume || 0).toFixed(4) + ' | limiar ' + (x.limiar || 0).toFixed(4) + ' | pausa: ' + (d.pausa || 'não'),
      'Frases fechadas ' + d.frases + ' | respostas ' + d.resultados + ' | sem palavra ' + d.frasesVazias + ' | som enviado ' + x.enviados,
      'Último ouvido: "' + (x.ouvi || '') + '" | parcial: "' + (x.parcial || '') + '"',
      'Ensino: ' + JSON.stringify(x.ensino || x.resultadoEnsino || null),
      'Testar o ouvido: ' + JSON.stringify(st.autoteste),
      'Chamadas pelo nome: ' + st.chamadas + ' | última: ' + JSON.stringify(st.resultadoChamada),
      'Última captura enviada: ' + JSON.stringify(st.ultimaCaptura || null),
      'Gravação: ' + JSON.stringify(st.gravacaoTeste ? { texto: st.gravacaoTeste.texto, erro: st.gravacaoTeste.erro, pico: st.gravacaoTeste.pico } : null),
    ].join('\n');
  }

  // ------------------------------------------------------------------ ligar / desligar
  async function ligar() {
    if (!suportado) { mudar('indisponivel', 'Este navegador não consegue rodar a escuta.'); return; }
    gravar(CH_LIGADA, '1');
    if (ligando) return ligando;
    if (st.estado === 'ouvindo' || st.estado === 'chamada') return;
    ligando = (async function () {
      try {
        mudar('carregando', 'Preparando o ouvido...');
        await carregarModelo();
        if (ler(CH_LIGADA, '0') !== '1') return; // desligou enquanto baixava
        stream = await abrirMicrofone();
        // emprestou o microfone ao ditado/gravacao enquanto abria: devolve na hora
        if (st.emprestado) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; return; }
        var AC = window.AudioContext || window.webkitAudioContext;
        // 16 kHz direto (18/12): e a taxa do modelo; sem conversao no motor e com 1/3 do processador.
        try { ctx = new AC({ sampleRate: 16000 }); } catch (e) { ctx = new AC(); }
        fonte = ctx.createMediaStreamSource(stream);
        no = ctx.createScriptProcessor(4096, 1, 1);
        mudo = ctx.createGain(); mudo.gain.value = 0;
        no.onaudioprocess = aoSom;
        fonte.connect(no); no.connect(mudo); mudo.connect(ctx.destination);
        anel = []; ruidos = []; chamada = null;
        novoReconhecedor();
        // 19/12: o navegador pode pausar o som depois (tela, outra aba, outro app tocando). Sem
        // isto a escuta dizia "Diga Jean" sem receber nada.
        ctx.onstatechange = function () {
          if (!ctx) return;
          if (ctx.state !== 'running' && (st.estado === 'ouvindo' || st.estado === 'ensinando')) { ensino = null; mudar('toque', 'O navegador pausou o microfone. Toque na tela para eu voltar a ouvir.'); }
        };
        if (ctx.state === 'suspended') { try { await Promise.race([ctx.resume(), new Promise(function (ok) { setTimeout(ok, 800); })]); } catch (e) { /* precisa de toque */ } }
        if (ctx.state !== 'running') mudar('toque', 'Toque na tela para eu voltar a ouvir.');
        else mudar('ouvindo', '');
      } catch (e) {
        soltar();
        if (e && e.indisponivel) mudar('indisponivel', e.message);
        else if (e && e.name === 'NotAllowedError') mudar('erro', 'O navegador bloqueou o microfone. Libere no cadeado da barra de endereço.');
        else mudar('erro', 'A escuta não ligou: ' + ((e && e.message) || 'erro'));
      } finally { ligando = null; }
    })();
    return ligando;
  }

  function soltar() {
    epoca++;
    chamada = null; ensino = null;
    if (no) { no.onaudioprocess = null; try { no.disconnect(); } catch (e) { /* nada */ } }
    if (fonte) { try { fonte.disconnect(); } catch (e) { /* nada */ } }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    if (ctx) { try { ctx.close(); } catch (e) { /* nada */ } }
    if (rec) { try { rec.remove(); } catch (e) { /* nada */ } }
    no = fonte = stream = ctx = rec = mudo = null;
  }

  function desligar() {
    gravar(CH_LIGADA, '0');
    st.emprestado = '';
    soltar();
    mudar('desligada', '');
  }

  // Precisa de um toque (o navegador so libera o som depois de um gesto da pessoa).
  function destravar() {
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().then(function () { if (ctx && ctx.state === 'running' && st.estado === 'toque') mudar('ouvindo', ''); });
    else if (st.estado === 'toque' && ctx) ctx.resume().then(function () { if (ctx && ctx.state === 'running') mudar('ouvindo', ''); });
    else if (st.estado === 'erro' && ler(CH_LIGADA, '0') === '1') ligar();
  }
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, destravar, true); });

  function mudarNivel(n) {
    if (!NIVEIS[n]) return;
    gravar(CH_NIVEL, n);
    if (rec && modelo && ctx) novoReconhecedor();
    mudar(st.estado);
  }

  // A Jean pediu "Pode falar" depois de ouvir so o nome: captura sem precisar do nome de novo.
  function ouvirPedido() {
    if (!ctx || st.estado !== 'ouvindo') return false;
    comecarCaptura(false);
    return true;
  }

  // Trocou o microfone (ex.: headset no PC): reabre a escuta com ele.
  function reabrirMicrofone() {
    if (ler(CH_LIGADA, '0') !== '1' || ligando) return;
    soltar(); st.estado = 'desligada';
    ligar();
  }

  // 19/12 (dono: "remova esses audios de teste"): as gravacoes de teste so existem na memoria
  // desta pagina (nunca vao ao servidor nem ao disco). Somem pelo botao "Apagar gravações" ou
  // sozinhas 10 min depois de feitas; o diagnostico continua com os numeros (pico, ganho...).
  var VIDA_GRAVACAO_MS = 10 * 60 * 1000, apagarDepois = null;
  function agendarApagar() { clearTimeout(apagarDepois); apagarDepois = setTimeout(apagarGravacoes, VIDA_GRAVACAO_MS); }
  function apagarGravacoes() {
    clearTimeout(apagarDepois);
    if (ultimaCapturaUrl) { URL.revokeObjectURL(ultimaCapturaUrl); ultimaCapturaUrl = null; }
    if (st.gravacaoTeste && st.gravacaoTeste.url) { URL.revokeObjectURL(st.gravacaoTeste.url); st.gravacaoTeste = Object.assign({}, st.gravacaoTeste, { url: null }); }
    if (st.ultimaCaptura) st.ultimaCaptura = Object.assign({}, st.ultimaCaptura, { apagada: true });
    mudar(st.estado);
  }

  // 19/12 (dono: ditado e gravar audio nao captavam com a escuta ligada): o tablet (Android 5)
  // so deixa UMA captura do microfone por vez, e headset no Windows pode ser exclusivo. Antes a
  // escuta so parava de contar e seguia com o microfone aberto; agora SOLTA de verdade enquanto
  // o ditado, a gravacao ou a conversa por voz usam, e reabre quando terminam.
  function liberar(motivo) {
    if (ler(CH_LIGADA, '0') !== '1' || st.emprestado) return;
    st.emprestado = motivo || 'outra função';
    soltar();
    mudar('pausada', 'Microfone emprestado para o ' + st.emprestado + '. Volto a ouvir quando terminar.');
  }
  function retomar() {
    if (!st.emprestado) return;
    st.emprestado = '';
    if (ler(CH_LIGADA, '0') !== '1') { mudar('desligada', ''); return; }
    st.estado = 'desligada';
    setTimeout(ligar, 400); // da tempo do navegador fechar a outra captura
  }

  function iniciar(opcoes) {
    ocupada = opcoes.ocupada || ocupada;
    aoChamar = opcoes.aoChamar || null;
    nomesServidor = opcoes.nomes || null;
    sincronizarNomes();
    // volta para a página (ex.: ensinou no PC, abre o tablet): pega o que foi aprendido lá
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sincronizarNomes(); });
    if (ler(CH_LIGADA, '0') === '1') ligar();
  }

  return {
    suportado: suportado, NIVEIS: NIVEIS,
    iniciar: iniciar, ligar: ligar, desligar: desligar, mudarNivel: mudarNivel, ouvirPedido: ouvirPedido,
    ensinar: ensinar, cancelarEnsino: function () { terminarEnsino(true); }, esquecerAprendidas: esquecerAprendidas,
    situacao: publico,
    aoMudar: function (f) { ouvintes.push(f); },
    // para teste: finge que ouviu o nome
    _simularNome: function () { ouviuONome(); },
    // teste: finge que a pessoa falou na captura em andamento (continuação depois da resposta)
    _simularFala: function () { if (chamada) { chamada.vozDepois = 1000; chamada.ultimaVoz = Date.now(); } },
    // a tela conta o que o servidor respondeu na ultima chamada (vai no diagnostico)
    anotarChamada: function (info) { st.resultadoChamada = Object.assign({ em: new Date().toLocaleTimeString('pt-BR') }, info); mudar(st.estado); },
    ultimaCapturaUrl: function () { return ultimaCapturaUrl; },
    autoteste: autoteste, gravarTeste: gravarTeste, reabrirMicrofone: reabrirMicrofone, liberar: liberar, retomar: retomar, apagarGravacoes: apagarGravacoes, textoDiagnostico: textoDiagnostico,
  };
})();
