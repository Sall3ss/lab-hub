// Financeiro da Jean - a tela (23/12/2026). Claude (Opus 5.5), Lab Hub.
// Tudo vem de GET /api/p/jean/financeiro?mes=AAAA-MM (financeiro.js do servidor); cada
// mudança grava na hora e recarrega o mês. Dinheiro em centavos do começo ao fim.
// Chaves Pix: só aparecem aqui (nunca vão para a Jean/Gemini nem para a planilha baixada).
(function () {
  'use strict';
  var API = '/api/p/jean/financeiro';
  var $ = function (id) { return document.getElementById(id); };
  var principal = $('conteudo'), janela = $('janela'), form = $('janela-form');
  var estado = null, mes = null, voltarFoco = null, aoSalvar = null, depoisDeCarregar = null;

  // ------------------------------------------------ utilidades
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function semRS(c) { return (Math.abs(c) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fmt(c) { return c == null ? '—' : (c < 0 ? '−' : '') + 'R$ ' + semRS(c); }
  function centavos(txt) { var d = String(txt || '').replace(/\D/g, ''); return d ? parseInt(d, 10) : null; }
  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function nomeMes(m) { return MESES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(0, 4); }
  function nomeMesCurto(m) { return MESES[Number(m.slice(5, 7)) - 1]; }
  function somaMes(m, n) { var a = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)); var t = a * 12 + mm - 1 + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); }
  function itemPorId(id) { return (estado.itens || []).filter(function (i) { return i.id === id; })[0] || null; }
  function porTipo(t) { return (estado.itens || []).filter(function (i) { return i.tipo === t; }); }
  function historicoDe(id) { return (estado.historico.itens || []).filter(function (i) { return i.id === id; })[0] || null; }
  function aviso(txt) {
    var a = $('aviso'); a.textContent = txt; a.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(function () { a.hidden = true; }, 3500);
  }
  function chaveNome(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function dataCurta(d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }
  function irParaEntrar() { location.replace('/entrar/?volta=' + encodeURIComponent(location.pathname + location.search)); }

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
  function carregar(m) {
    principal.setAttribute('aria-busy', 'true');
    return chamar('GET', m ? '?mes=' + m : '').then(function (j) {
      estado = j; mes = j.mes;
      var url = new URL(location.href);
      if (mes === j.mes_padrao) url.searchParams.delete('mes'); else url.searchParams.set('mes', mes);
      history.replaceState(null, '', url.pathname + url.search);
      desenhar();
      if (depoisDeCarregar) { var f = depoisDeCarregar; depoisDeCarregar = null; f(); }
    }).catch(function (e) {
      principal.innerHTML = '<div class="comeco"><h2>Não consegui abrir o Financeiro</h2><p>' + esc(e.message) + '</p><div class="botoes"><button type="button" class="botao principal" id="tentar">Tentar de novo</button></div></div>';
      $('tentar').onclick = function () { carregar(mes); };
    }).then(function () { principal.setAttribute('aria-busy', 'false'); });
  }

  function desenhar() {
    $('mes-nome').textContent = estado.nome_mes;
    var ehAberto = mes === estado.mes_padrao;
    $('mes-hoje').title = ehAberto ? 'Mês aberto' : 'Voltar ao mês aberto (' + nomeMes(estado.mes_padrao) + ')';
    $('mes-hoje').setAttribute('aria-label', estado.nome_mes + (ehAberto ? ', mês aberto' : '. Voltar ao mês aberto, ' + nomeMes(estado.mes_padrao)));
    $('novo-gasto').hidden = $('baixar').hidden = !!estado.vazio;
    if (estado.vazio) { principal.innerHTML = comeco(); ligarComeco(); return; }
    principal.innerHTML = faixaFechado() + resumo() + alertas() + ciclos() + faturas() + assinaturas() + guardado() + metaDoMes() + listas();
  }

  function comeco() {
    return '<div class="comeco"><h2>Seu Financeiro, organizado</h2>' +
      '<p>Eu monto a página igual à sua planilha: salário (dia 10) e adiantamento (dia 20), luz, água, prestação da casa, IPTU, internet, as faturas dos 4 cartões, os saldos, onde está guardado, o FGTS e os bancos das chaves Pix.</p>' +
      '<p>Os valores você digita uma vez aqui. Depois é só lançar, ou pedir para a Jean.</p>' +
      '<div class="botoes"><button type="button" class="botao principal" id="montar">Montar igual à minha planilha</button>' +
      '<button type="button" class="botao" id="do-zero">Começar do zero</button></div></div>';
  }
  function ligarComeco() {
    $('montar').onclick = function () {
      this.disabled = true;
      chamar('POST', '/modelo').then(function () { aviso('Pronto. Agora é só lançar os valores.'); return carregar(mes); })
        .catch(function (e) { aviso(e.message); $('montar').disabled = false; });
    };
    $('do-zero').onclick = function () { dlgItem('entrada'); };
  }

  // 23/12: mês fechado (tudo pago); o que se lança vai para o mês aberto.
  function faixaFechado() {
    if (!estado.fechado) return '';
    return '<div class="faixa" role="note"><span><b>' + esc(estado.nome_mes) + ' fechado:</b> tudo pago. O que você lançar agora vai para ' + nomeMes(estado.mes_padrao) + '.</span>' +
      '<span class="faixa-botoes"><button type="button" class="botao" id="ver-resumo">Ver resumo</button><button type="button" class="botao leve" id="reabrir">Reabrir</button></span></div>';
  }
  function resumo() {
    var entra = 0, contas = 0, avulsos = 0, temEntrada = false;
    estado.ciclos.forEach(function (c) { if (c.entrada.valor != null) { entra += c.entrada.valor; temEntrada = true; } contas += c.total; avulsos += c.gastos_pix; });
    if (estado.sem_entrada) { contas += estado.sem_entrada.total; avulsos += estado.sem_entrada.gastos_pix; }
    var sai = contas + avulsos, sobra = entra - sai, g = estado.guardado;
    return '<section class="resumo" aria-label="Resumo de ' + esc(estado.nome_mes) + '">' +
      cifra('Entra no mês', temEntrada ? fmt(entra) : '—', temEntrada ? '' : 'lance o salário') +
      cifra('Contas e gastos', fmt(sai), avulsos ? 'contas ' + fmt(contas) + ' + gastos ' + fmt(avulsos) : '') +
      cifra('Sobra', temEntrada ? '<span class="' + (sobra >= 0 ? 'positivo' : 'negativo') + '">' + fmt(sobra) + '</span>' : '—', temEntrada && sobra < 0 ? 'faltando' : '') +
      cifra('Guardado', fmt(g.total), (g.variacao >= 0 ? '+' : '−') + 'R$ ' + semRS(g.variacao) + ' no mês') + '</section>';
  }
  function cifra(rotulo, valor, sub) { return '<div class="cifra"><span>' + rotulo + '</span><strong>' + valor + '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>'; }

  // Os que vencem logo primeiro; só 3 à vista (no começo do mês, tudo sem valor viraria um
  // muro de avisos). "Ver mais" abre o resto.
  var alertasAbertos = false;
  function alertas() {
    if (!estado.alertas.length) return '';
    var lista = estado.alertas.slice().sort(function (a, b) { return (a.nivel === 'perto' ? 0 : 1) - (b.nivel === 'perto' ? 0 : 1); });
    var mostrar = alertasAbertos ? lista : lista.slice(0, 3), resto = lista.length - mostrar.length;
    return '<ul class="alertas" aria-label="Avisos de vencimento">' + mostrar.map(function (a) {
      return '<li class="' + a.nivel + '"><button type="button" data-valor="' + a.item_id + '">' + esc(a.texto) + '</button></li>';
    }).join('') + (resto ? '<li class="mais-alertas"><button type="button" id="mais-alertas">Ver mais ' + resto + ' aviso' + (resto === 1 ? '' : 's') + '</button></li>' : '') + '</ul>';
  }

  function ciclos() {
    var lista = estado.ciclos.slice();
    var se = estado.sem_entrada; // só com gasto avulso não vira coluna (01/01)
    if (se && (se.linhas.length || se.parcelas.length || se.assinaturas.length)) lista.push(se);
    var corpo = lista.map(function (c) {
      var e = c.entrada;
      var topo = e
        ? '<h3>Dia ' + (e.dia || '?') + ' · ' + esc(e.nome) + '<small>paga ' + c.linhas.length + ' conta' + (c.linhas.length === 1 ? '' : 's') + '</small></h3>' +
          '<button type="button" class="entrada-valor" data-valor="' + e.id + '" aria-label="Valor de ' + esc(e.nome) + ': ' + (e.valor == null ? 'sem valor' : fmt(e.valor)) + '"><span class="num">' + (e.valor == null ? 'Lançar' : fmt(e.valor)) + '</span>' + (e.herdado ? '<small>igual ao mês passado</small>' : '<small>entra</small>') + '</button>'
        : '<h3>Sem dia de pagamento<small>escolha a entrada que paga cada uma</small></h3>';
      var linhas = c.linhas.map(linhaConta).join('');
      (c.assinaturas || []).forEach(function (a) { linhas += '<li class="linha"><span></span><span class="linha-nome"><b>' + esc(a.nome) + '</b><small>assinatura no Pix/débito</small></span><a class="valor" href="#t-assinaturas" style="display:grid;place-items:center end;color:inherit;text-decoration:none">' + fmt(a.valor) + '</a></li>'; });
      c.parcelas.forEach(function (p) { linhas += '<li class="linha"><span></span><span class="linha-nome"><b>' + esc(p.descricao) + '</b><small>parcela ' + p.parcela + ' de ' + p.de + '</small></span><span class="valor" style="display:grid;place-items:center end;cursor:default">' + fmt(p.valor) + '</span></li>'; });
      if (!linhas) linhas = '<li class="vazio-bloco">Nenhuma conta neste dia.</li>';
      var pe = '<div class="ciclo-pe"><div><span>Ainda a pagar</span><span class="num">' + fmt(c.a_pagar) + '</span></div>' +
        '<div><span>Total</span><span class="num">' + fmt(c.total) + '</span></div>' +
        (e ? '<div class="sobra"><span>Sobra depois das contas</span><span class="num ' + (c.sobra == null ? '' : c.sobra >= 0 ? 'positivo' : 'negativo') + '">' + (c.sobra == null ? 'lance a entrada' : fmt(c.sobra)) + '</span></div>' : '') + '</div>';
      var mais = '<div class="mais-linha">' + (c.linhas.length ? '<button type="button" class="botao" data-editar-contas="' + (e ? e.id : 0) + '" aria-label="Editar contas: ' + esc(e ? e.nome : 'sem dia de pagamento') + '">Editar contas</button>' : '') +
        (e ? '<button type="button" class="botao leve" data-nova-conta="' + e.id + '">+ Conta neste dia</button>' : '') + '</div>';
      return '<article class="bloco ciclo"><div class="ciclo-topo">' + topo + '</div><ul class="linhas">' + linhas + '</ul>' + pe + mais + '</article>';
    }).join('');
    return '<section class="secao" aria-labelledby="t-ciclos"><div class="secao-topo"><h2 id="t-ciclos">Quando pagar</h2><span class="dica">toque no valor para lançar; na bolinha, para marcar como paga</span>' +
      (mes === estado.mes_padrao ? '<button type="button" class="botao" id="fechar-mes">Fechar ' + esc(estado.nome_mes) + '</button>' : '') +
      '<button type="button" class="botao" data-novo="entrada">+ Entrada</button></div><div class="ciclos">' + corpo + '</div></section>';
  }
  function linhaConta(l) {
    var comp = '';
    if (l.valor != null && l.anterior) {
      var p = Math.round((l.valor - l.anterior) / l.anterior * 100);
      if (Math.abs(p) >= 5) comp = '<small class="' + (p > 0 ? 'subiu' : 'desceu') + '">' + (p > 0 ? '▲ ' : '▼ ') + Math.abs(p) + '% vs ' + nomeMesCurto(somaMes(mes, -1)) + '</small>';
    } else if (l.valor == null && l.anterior != null) comp = '<small>' + nomeMesCurto(somaMes(mes, -1)) + ': ' + fmt(l.anterior) + '</small>';
    return '<li class="linha' + (l.pago ? ' paga' : '') + '">' +
      '<button type="button" class="marcar" data-pagar="' + l.id + '" aria-pressed="' + l.pago + '" aria-label="' + esc(l.nome) + (l.pago ? ': paga. Desmarcar' : ': marcar como paga') + '"><span class="bola"></span></button>' +
      '<span class="linha-nome"><b>' + esc(l.nome) + '</b><small>' + (l.dia ? 'vence dia ' + l.dia : 'sem vencimento') + (l.pago ? ' · paga' + (itemPorId(l.conta_id) ? ' · ' + esc(itemPorId(l.conta_id).nome) : '') : '') + '</small></span>' +
      '<button type="button" class="valor' + (l.valor == null ? ' sem' : '') + '" data-valor="' + l.id + '" aria-label="Valor de ' + esc(l.nome) + ': ' + (l.valor == null ? 'sem valor' : fmt(l.valor)) + '">' + (l.valor == null ? 'Lançar' : fmt(l.valor)) + comp + '</button></li>';
  }

  function faturas() {
    var fs = estado.faturas;
    var corpo = fs.length ? fs.map(function (f) {
      var pct = f.fatura ? Math.min(100, Math.round(f.previa / f.fatura * 100)) : 0;
      var dif = f.diferenca;
      return '<article class="bloco fatura"><h3><span>' + esc(f.nome.replace(/^fatura\s+/i, '')) + '</span><small>' + (f.dia ? 'vence dia ' + f.dia : '') + (f.pago ? ' · paga' : '') + '</small></h3><dl>' +
        '<dt>Gastos lançados</dt><dd class="num">' + fmt(f.previa - (f.assinaturas || 0)) + '</dd>' +
        (f.assinaturas ? '<dt>Assinaturas</dt><dd class="num">' + fmt(f.assinaturas) + '</dd>' : '') +
        '<dt>Fatura</dt><dd><button type="button" class="valor' + (f.fatura == null ? ' sem' : '') + '" data-valor="' + f.id + '" style="padding:0 .3rem" aria-label="Fatura de ' + esc(f.nome) + ': ' + (f.fatura == null ? 'sem valor' : fmt(f.fatura)) + '">' + (f.fatura == null ? 'Lançar' : fmt(f.fatura)) + '</button></dd>' +
        (dif != null && f.previa ? '<dt>Sem lançar</dt><dd class="num">' + fmt(Math.max(0, dif)) + '</dd>' : '') +
        '</dl>' + (f.fatura ? '<div class="barra" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' : '') + '</article>';
    }).join('') : '<p class="vazio-bloco">Nenhum cartão.</p>';
    return '<section class="secao" aria-labelledby="t-cartoes"><div class="secao-topo"><h2 id="t-cartoes">Cartões</h2><span class="dica">gasto novo no cartão já soma na fatura, e é ela que conta na sobra</span>' +
      '<button type="button" class="botao" data-novo="cartao">+ Cartão</button></div><div class="faturas">' + corpo + '</div></section>';
  }

  function guardado() {
    var g = estado.guardado, max = Math.max.apply(null, g.serie.map(function (s) { return s.total; }).concat([1]));
    var barras = '<div class="barras" role="img" aria-label="Guardado nos últimos 6 meses: ' + g.serie.map(function (s) { return nomeMesCurto(s.mes) + ' ' + fmt(s.total); }).join(', ') + '">' +
      g.serie.map(function (s) { return '<div class="' + (s.mes === mes ? 'atual' : '') + '"><i style="height:' + Math.max(2, Math.round(s.total / max * 100)) + '%"></i><span>' + nomeMesCurto(s.mes) + '</span></div>'; }).join('') + '</div>';
    var itens = g.itens.length ? '<ul class="lista">' + g.itens.map(function (i) { return linhaLista(i, 'valor'); }).join('') + '</ul>' : '<p class="vazio-bloco">Nada cadastrado.</p>';
    var fg = estado.fgts.itens.map(function (i) { return linhaLista(i, 'valor'); }).join('');
    return '<section class="secao" aria-labelledby="t-guardado"><div class="secao-topo"><h2 id="t-guardado">Guardado</h2><span class="dica">o valor fica até você atualizar</span>' +
      '<button type="button" class="botao" data-novo="guardado">+ Onde guardo</button></div><div class="guardado">' +
      '<article class="bloco"><div class="total-grande">' + fmt(g.total) + '</div><p class="texto-suave">' + (g.variacao >= 0 ? '+' : '−') + 'R$ ' + semRS(g.variacao) + ' desde ' + nomeMes(somaMes(mes, -1)) + '</p>' + barras + '<div style="margin-top:1rem">' + itens + '</div></article>' +
      '<article class="bloco"><h3>Fora do guardado</h3>' + (fg ? '<ul class="lista">' + fg + '</ul>' : '<p class="vazio-bloco">FGTS não cadastrado.</p>') +
      '<div class="mais-linha"><button type="button" class="botao leve" data-novo="fgts">+ FGTS ou outro</button></div></article></div></section>';
  }
  function linhaLista(i, acao) {
    return '<li><button type="button" class="item-botao" data-' + acao + '="' + i.id + '"><b>' + esc(i.nome) + '</b><small>' + esc(i.detalhe || '') + (i.herdado ? (i.detalhe ? ' · ' : '') + 'desde ' + nomeMes(i.lancado_em) : '') + '</small></button>' +
      '<span class="lado num">' + fmt(i.valor) + '</span></li>';
  }

  function listas() {
    var s = estado.saldos;
    var saldos = s.itens.length ? '<ul class="lista">' + s.itens.map(function (i) { return linhaLista(i, 'valor'); }).join('') + '</ul><div class="lista-total"><span>Total</span><span class="num">' + fmt(s.total) + '</span></div>' : '<p class="vazio-bloco">Nenhuma conta.</p>';
    var nomeCartao = function (id) { var i = itemPorId(id); return i ? i.nome.replace(/^fatura\s+/i, 'cartão ') : 'cartão'; };
    var nomeEntrada = function (id) { var i = itemPorId(id); return i ? 'Pix · ' + i.nome : 'Pix'; };
    var parc = estado.parcelados.length ? '<ul class="lista">' + estado.parcelados.map(function (p) {
      return '<li><span class="item-botao" style="cursor:default"><b>' + esc(p.descricao) + '</b><small>' + (p.parcela_agora ? 'parcela ' + p.parcela_agora + ' de ' + p.parcelas : 'começa em ' + nomeMes(p.primeiro_mes)) + ' · ' + esc(p.cartao_id ? nomeCartao(p.cartao_id) : nomeEntrada(p.pago_por)) + ' · até ' + nomeMes(p.ultimo_mes) + '</small></span>' +
        '<span class="lado"><span class="num">' + fmt(p.valor_parcela) + '</span><button type="button" class="icone" data-tirar-parcelado="' + p.id + '" aria-label="Tirar ' + esc(p.descricao) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></span></li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Nenhuma compra parcelada.</p>';
    var comb = estado.combinados.length ? '<ul class="lista">' + estado.combinados.map(function (c) {
      return '<li><button type="button" class="item-botao" data-combinado="' + c.id + '"><b>' + esc(c.pessoa) + '</b><small>' + esc(c.descricao || 'toque para registrar um pagamento') + '</small></button><span class="lado num">falta ' + fmt(c.falta) + '</span></li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Nada combinado.</p>';
    var TIPOS = { cpf: 'CPF', cnpj: 'CNPJ', telefone: 'Telefone', email: 'E-mail', aleatoria: 'Aleatória' };
    var pix = estado.pix.length ? '<ul class="lista">' + estado.pix.map(function (p) {
      return '<li><button type="button" class="item-botao" data-pix="' + p.id + '"><b>' + esc(p.banco) + '<span class="etiqueta">' + TIPOS[p.tipo_chave] + '</span></b><small class="chave">' + (p.chave ? esc(p.chave) : 'toque para digitar a chave') + '</small></button>' +
        (p.chave ? '<span class="lado"><button type="button" class="botao leve" data-copiar="' + p.id + '" aria-label="Copiar chave Pix ' + esc(p.banco) + '">Copiar</button></span>' : '<span></span>') + '</li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Nenhuma chave.</p>';
    var noPix = 0, noCartao = 0;
    estado.gastos.forEach(function (g) { if (g.cartao_id) noCartao += g.valor; else noPix += g.valor; });
    var somaGastos = '<div class="lista-total"><span>No Pix/débito</span><span class="num">' + fmt(noPix) + '</span></div><div class="lista-total"><span>No cartão</span><span class="num">' + fmt(noCartao) + '</span></div>';
    var gastos = estado.gastos.length ? '<ul class="lista">' + estado.gastos.map(function (g) {
      var conta = g.conta_id && itemPorId(g.conta_id), toca = !g.cartao_id && porTipo('saldo').length;
      var onde = g.cartao_id ? nomeCartao(g.cartao_id) : conta ? 'Pix/débito ' + conta.nome : 'Pix/débito' + (toca ? ' · escolher conta' : '');
      return '<li>' + (toca ? '<button type="button" class="item-botao" data-gasto="' + g.id + '">' : '<span class="item-botao" style="cursor:default">') + '<b>' + esc(g.descricao) + '</b><small class="gasto-det">' + dataCurta(g.data) + ' · ' + esc(onde) + ' · ' + esc(g.categoria) + (g.origem === 'jean' ? ' · pela Jean' : '') + '</small>' + (toca ? '</button>' : '</span>') +
        '<span class="lado"><span class="num">' + fmt(g.valor) + '</span><button type="button" class="icone" data-apagar-gasto="' + g.id + '" aria-label="Apagar gasto ' + esc(g.descricao) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></span></li>';
    }).join('') + '</ul>' + somaGastos : '<p class="vazio-bloco">Nenhum gasto avulso em ' + esc(estado.nome_mes) + '. Use "+ Gasto" ou diga à Jean: "gastei 45 no mercado no cartão do MP".</p>';
    var bloco = function (id, titulo, botao, corpo, dica) {
      return '<article class="bloco" id="' + id + '"><div class="secao-topo"><h2>' + titulo + '</h2>' + (dica ? '<span class="dica">' + dica + '</span>' : '') + botao + '</div>' + corpo + '</article>';
    };
    return '<section class="secao grade-2" aria-label="Contas, parcelados, combinados, Pix e gastos">' +
      bloco('gastos', 'Gastos do mês', '<button type="button" class="botao" data-novo-gasto>+ Gasto</button>', gastos) +
      bloco('saldos', 'Nas contas', '<button type="button" class="botao" data-novo="saldo">+ Conta</button>', saldos) +
      bloco('parcelados', 'Parcelados', '<button type="button" class="botao" id="novo-parcelado">+ Parcelado</button>', parc) +
      bloco('combinados', 'Combinados', '<button type="button" class="botao" id="novo-combinado">+ Combinado</button>', comb) +
      bloco('pix', 'Chaves Pix', '<button type="button" class="botao" id="nova-pix">+ Chave</button>', pix, 'só aqui; a Jean não vê') +
      bloco('avisos', 'Avisos no Telegram', '', avisosHtml()) +
      '</section>';
  }

  // 28/12: avisos no Telegram (vencimento, saldos, meta do mês). Mudou, grava na hora.
  function avisosHtml() {
    var a = estado.avisos || {}, dias = '<option value="">Não pedir</option>';
    for (var d = 1; d <= 28; d++) dias += '<option value="' + d + '"' + (a.saldos_dia === d ? ' selected' : '') + '>Todo dia ' + d + '</option>';
    return '<label class="chave-linha"><input type="checkbox" id="av-venc"' + (a.vencimento ? ' checked' : '') + ' /><span>Contas vencendo<small>na véspera e no dia, às 9h, com o botão "Paguei"</small></span></label>' +
      '<label class="chave-linha"><input type="checkbox" id="av-desafio"' + (a.desafio ? ' checked' : '') + ' /><span>Meta de guardar<small>dia 25 às 18h, quanto falta no mês</small></span></label>' +
      '<label class="campo"><span>Pedir os saldos das contas (você responde a mensagem e eu lanço)</span><select id="av-saldos">' + dias + '</select></label>' +
      '<p class="texto-suave">Chegam no Telegram da Jean, se ele estiver ligado em Jean › Pulso › Ajustes.</p>';
  }
  principal.addEventListener('change', function (ev) {
    var id = ev.target.id, corpo = null;
    if (id === 'av-venc') corpo = { vencimento: ev.target.checked };
    else if (id === 'av-desafio') corpo = { desafio: ev.target.checked };
    else if (id === 'av-saldos') corpo = { saldos_dia: ev.target.value ? Number(ev.target.value) : null };
    if (!corpo) return;
    chamar('PUT', '/avisos', corpo).then(function () {
      for (var k in corpo) estado.avisos[k] = corpo[k];
      aviso('Aviso salvo.');
    }).catch(function (e) { aviso(e.message); carregar(mes); });
  });

  // ------------------------------------------------ assinaturas (28/12)
  function assinaturas() {
    var a = estado.assinaturas;
    var lista = a.itens.length ? '<ul class="lista">' + a.itens.map(function (x) {
      var det = [x.onde];
      if (x.dia) det.push('dia ' + x.dia);
      if (x.periodo === 'anual') det.push('anual, ' + fmt(x.por_mes) + '/mês');
      if (x.comeca_depois) det.push('começa em ' + nomeMes(x.desde));
      if (x.ate) det.push('última em ' + nomeMes(x.ate));
      return '<li><button type="button" class="item-botao" data-assinatura="' + x.id + '"><b>' + esc(x.nome) + '</b><small>' + esc(det.join(' · ')) + '</small></button><span class="lado num">' + fmt(x.valor) + '</span></li>';
    }).join('') + '</ul>' : '<p class="vazio-bloco">Nenhuma assinatura cadastrada. Cadastre as suas (Netflix, Spotify...) e elas entram sozinhas na fatura do cartão todo mês.</p>';
    var cartoes = a.por_cartao.length ? '<p class="texto-suave">Nas faturas de ' + esc(estado.nome_mes) + ': ' + a.por_cartao.map(function (c) { return esc(c.nome) + ' <b class="num">' + fmt(c.valor) + '</b>'; }).join(' · ') + '</p>' : '';
    var totais = '<div class="assin-totais"><div><span>Por mês</span><strong class="num">' + fmt(a.por_mes) + '</strong></div><div><span>Por ano</span><strong class="num">' + fmt(a.por_ano) + '</strong></div></div>';
    var sug = a.sugestoes.length ? '<article class="bloco"><h3>Parece assinatura</h3><p class="texto-suave">Achei nos gastos e ainda não está cadastrado. Cadastrando, passa a entrar sozinho todo mês.</p><ul class="lista">' + a.sugestoes.map(function (s, k) {
      return '<li class="sug"><span class="item-botao" style="cursor:default"><b>' + esc(s.nome) + '</b><small>' + fmt(s.valor) + ' · ' + (s.meses > 1 ? 'em ' + s.meses + ' meses seguidos' : 'categoria Assinaturas') + '</small></span>' +
        '<span class="lado"><button type="button" class="botao" data-cadastrar-sug="' + k + '">Cadastrar</button><button type="button" class="botao leve" data-ignorar-sug="' + k + '">Não é</button></span></li>';
    }).join('') + '</ul></article>' : '';
    return '<section class="secao" aria-labelledby="t-assinaturas"><div class="secao-topo"><h2 id="t-assinaturas">Assinaturas</h2><span class="dica">streaming, música, nuvem: entram sozinhas na fatura</span>' +
      '<button type="button" class="botao" id="nova-assinatura">+ Assinatura</button></div><div class="grade-2"><article class="bloco">' + totais + cartoes + lista + '</article>' + sug + '</div></section>';
  }
  var SERVICOS = ['Netflix', 'Spotify', 'YouTube Premium', 'Amazon Prime', 'Disney+', 'Max', 'Globoplay', 'Apple TV+', 'Paramount+', 'Crunchyroll', 'Deezer', 'Apple Music', 'iCloud', 'Google One', 'Microsoft 365', 'ChatGPT Plus', 'Xbox Game Pass', 'PlayStation Plus', 'Nintendo Switch Online', 'Kindle Unlimited'];
  function dlgAssinatura(x, opener, sugestao) {
    var onde = porTipo('cartao').map(function (c) { return ['c' + c.id, c.nome.replace(/^fatura\s+/i, '')]; })
      .concat(porTipo('entrada').map(function (e) { return ['e' + e.id, 'Pix · ' + e.nome]; }));
    var base = x || sugestao || {};
    var marcado = base.cartao_id ? 'c' + base.cartao_id : base.pago_por ? 'e' + base.pago_por : '';
    var corpo = '<label class="campo"><span>Serviço</span><input name="nome" list="servicos" maxlength="60" autocomplete="off" value="' + esc(base.nome || '') + '" placeholder="ex.: Spotify" /></label>' +
      '<datalist id="servicos">' + SERVICOS.map(function (s) { return '<option value="' + esc(s) + '"></option>'; }).join('') + '</datalist>' +
      campoDinheiro('valor', 'Valor de cada cobrança', base.valor != null ? base.valor : null) +
      opcoes('periodo', 'Cobrança', [['mensal', 'Todo mês'], ['anual', 'Uma vez por ano']], base.periodo || 'mensal') +
      opcoes('onde', 'Onde é cobrada', onde, marcado) +
      '<label class="campo"><span>Dia da cobrança (opcional)</span><input name="dia" type="number" inputmode="numeric" min="1" max="31" value="' + (base.dia || '') + '" /></label>' +
      '<label class="campo"><span>Primeira cobrança em</span><input name="desde" type="month" value="' + (x ? x.desde : estado.mes_padrao) + '" /><small class="ajuda">Anual: é cobrada de novo neste mês a cada ano.</small></label>';
    var acoes = {
      salvar: function () {
        var nome = valorDe('nome').trim(); exigir(nome, 'Diga o serviço.');
        var c = centavos(valorDe('valor')); exigir(c, 'Digite o valor.');
        var o = radio('onde'); exigir(o, 'Escolha onde é cobrada.');
        var d = valorDe('dia'); exigir(!d || (Number(d) >= 1 && Number(d) <= 31), 'Dia de 1 a 31.');
        var desde = valorDe('desde'); exigir(/^\d{4}-\d{2}$/.test(desde), 'Escolha o mês da primeira cobrança.');
        var corpo2 = { nome: nome, valor: c, periodo: radio('periodo') || 'mensal', dia: d ? Number(d) : null, desde: desde };
        corpo2[o[0] === 'c' ? 'cartao_id' : 'pago_por'] = Number(o.slice(1));
        return chamar(x ? 'PATCH' : 'POST', '/assinaturas' + (x ? '/' + x.id : ''), corpo2).then(function () { return x ? 'Assinatura salva.' : nome + ' cadastrada: entra sozinha todo mês.'; });
      },
    };
    if (x) {
      acoes.cancelar_assin = function () { dlgCancelarAssinatura(x, opener); };
      acoes.reativar = function () { return chamar('PATCH', '/assinaturas/' + x.id, { ate: null }).then(function () { return x.nome + ' reativada.'; }); };
      acoes.apagar = function () { confirmar('Apagar ' + x.nome + ' de todos os meses? Use só se foi cadastrada errado. Se você cancelou o serviço, use "Cancelei" (os meses passados continuam contando).', 'Apagar', function () { return chamar('DELETE', '/assinaturas/' + x.id); }, 'Assinatura apagada.', opener); };
    }
    abrir(x ? x.nome : 'Nova assinatura', corpo,
      (x ? btn('apagar', 'Apagar', 'perigo esquerda') + (x.ate ? btn('reativar', 'Reativar', 'leve') : btn('cancelar_assin', 'Cancelei', 'leve')) : '') + CANCELAR + btn('salvar', x ? 'Salvar' : 'Cadastrar', 'principal', 'submit'), acoes, opener);
  }
  function dlgCancelarAssinatura(x, opener) {
    abrir('Cancelei ' + x.nome, '<label class="campo"><span>Última cobrança em</span><input name="ate" type="month" min="' + x.desde + '" value="' + (mes < x.desde ? x.desde : mes) + '" /><small class="ajuda">Depois deste mês ela para de entrar. Os meses anteriores continuam contando.</small></label>',
      CANCELAR + btn('salvar', 'Confirmar', 'principal', 'submit'), {
        salvar: function () {
          var ate = valorDe('ate'); exigir(/^\d{4}-\d{2}$/.test(ate) && ate >= x.desde, 'Escolha um mês a partir de ' + nomeMes(x.desde) + '.');
          return chamar('PATCH', '/assinaturas/' + x.id, { ate: ate }).then(function () { return x.nome + ': última cobrança em ' + nomeMes(ate) + '.'; });
        },
      }, opener);
  }

  // ------------------------------------------------ meta de guardar do mês (28/12)
  // Dono: "prefiro que seja feito no mês, guardar dinheiro ou investir". Conta os "Guardei" do
  // mês (o que ele pôs de lado), não o rendimento; o total do guardado continua acima.
  function metaDoMes() {
    var m = estado.meta, gs = estado.guardadas || [], corpo;
    var guardou = '<p class="texto-suave">Guardado ou investido em ' + esc(estado.nome_mes) + ': <b class="num">' + fmt(m.guardei_no_mes) + '</b></p>';
    if (!m.valor) {
      corpo = '<h3>Sem meta ainda</h3>' + guardou + '<p class="texto-suave">' + (m.sugestao ? 'Pela sua sobra média, dá para começar guardando <b class="num">' + fmt(m.sugestao) + '</b> por mês.' : 'Escolha quanto quer guardar ou investir por mês.') +
        ' Cada vez que guardar, toque em "Guardei" ou diga à Jean: "guardei 100 no Inter". No dia 25 ela te conta no Telegram quanto falta.</p>' +
        '<div class="mais-linha"><button type="button" class="botao principal" id="definir-meta">Definir meta</button></div>';
    } else {
      var pct = Math.min(100, Math.round(m.guardei_no_mes / m.valor * 100));
      corpo = '<h3>Guardar <span class="num">' + fmt(m.valor) + '</span> por mês</h3>' + guardou +
        '<div class="meta-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Meta de ' + esc(estado.nome_mes) + '"><i style="width:' + pct + '%"></i></div>' +
        '<p class="texto-suave">' + (m.falta ? 'Faltam <b class="num">' + fmt(m.falta) + '</b> até o fim do mês.' : 'Meta do mês batida.') + (m.sequencia ? ' Sequência: <b>' + m.sequencia + (m.sequencia > 1 ? ' meses' : ' mês') + '</b>.' : '') + '</p>' +
        (m.meses.length > 1 ? '<ol class="semanas" aria-label="Meses da meta">' + m.meses.map(function (x, k) {
          var atual = k === m.meses.length - 1;
          return '<li class="' + (x.ok ? 'ok' : atual ? 'atual' : 'nao') + '"><i aria-hidden="true"></i><span>' + nomeMesCurto(x.mes) + '</span><span class="sr">' + (x.ok ? 'batida' : atual ? 'em andamento' : 'não batida') + ', ' + fmt(x.guardei) + '</span></li>';
        }).join('') + '</ol>' : '') +
        '<div class="mais-linha"><button type="button" class="botao leve" id="definir-meta">Mudar meta</button></div>';
    }
    var lista = gs.length ? '<article class="bloco"><h3>Últimas vezes que guardou</h3><ul class="lista">' + gs.map(function (g) {
      return '<li><span class="item-botao" style="cursor:default"><b>' + esc(g.nome || 'investimento') + '</b><small>' + dataCurta(g.data) + (g.origem === 'jean' ? ' · pela Jean' : '') + '</small></span>' +
        '<span class="lado"><span class="num">' + fmt(g.valor) + '</span><button type="button" class="icone" data-desfazer-guardei="' + g.id + '" aria-label="Desfazer: ' + fmt(g.valor) + ' em ' + esc(g.nome || '') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></span></li>';
    }).join('') + '</ul></article>' : '';
    return '<section class="secao" aria-labelledby="t-meta"><div class="secao-topo"><h2 id="t-meta">Meta de guardar do mês</h2><span class="dica">guardar ou investir: soma no guardado e conta na meta</span>' +
      '<button type="button" class="botao" id="guardei">+ Guardei</button></div><div class="grade-2"><article class="bloco">' + corpo + '</article>' + lista + '</div></section>';
  }
  function dlgGuardei(opener) {
    var gs = porTipo('guardado');
    if (!gs.length) return aviso('Cadastre antes onde você guarda (Guardado › + Onde guardo).');
    abrir('Guardei', campoDinheiro('valor', 'Quanto guardou ou investiu agora', null, 'Soma no que já tem lá (não troca o total) e conta na meta do mês.') + opcoes('onde', 'Onde', gs.map(function (g) { return [g.id, g.nome]; }), ''),
      CANCELAR + btn('salvar', 'Guardar', 'principal', 'submit'), {
        salvar: function () {
          var c = centavos(valorDe('valor')); exigir(c, 'Digite o valor.');
          var o = radio('onde'); exigir(o, 'Escolha onde guardou.');
          return chamar('POST', '/guardei', { item_id: Number(o), valor: c }).then(function (r) { return 'Guardado. ' + itemPorId(Number(o)).nome + ' passa a ' + fmt(r.total) + '.'; });
        },
      }, opener);
  }
  // ------------------------------------------------ resumo do mês (28/12)
  function dlgResumo(m, opener) {
    chamar('GET', '?mes=' + m).then(function (j) {
      var r = j.resumo_mes, a = r.anterior;
      var comp = function (agora, antes, maisEhBom) {
        if (agora == null || antes == null || !antes) return '';
        var dif = agora - antes; if (!dif) return '<small>igual a ' + nomeMesCurto(a.mes) + '</small>';
        var bom = (dif > 0) === maisEhBom;
        return '<small class="' + (bom ? 'desceu' : 'subiu') + '">' + fmt(Math.abs(dif)) + (dif > 0 ? ' a mais' : ' a menos') + ' que ' + nomeMesCurto(a.mes) + '</small>';
      };
      var cat = r.categorias.slice(0, 5), max = cat.length ? cat[0].valor : 1;
      var corpo = '<div class="resumo-mes">' +
        '<div><span>Entrou</span><strong class="num">' + fmt(r.entrou) + '</strong>' + comp(r.entrou, a.entrou, true) + '</div>' +
        '<div><span>Saiu</span><strong class="num">' + fmt(r.saiu) + '</strong>' + comp(r.saiu, a.saiu, false) + '</div>' +
        '<div><span>Sobrou</span><strong class="num ' + (r.sobra == null ? '' : r.sobra >= 0 ? 'positivo' : 'negativo') + '">' + fmt(r.sobra) + '</strong></div>' +
        '<div><span>Guardou</span><strong class="num">' + fmt(r.guardou) + '</strong>' + comp(r.guardou, a.guardou, true) + '</div></div>' +
        (cat.length ? '<h3 class="resumo-sub">Para onde foram os gastos</h3><ul class="categorias">' + cat.map(function (c) {
          return '<li><span>' + esc(c.categoria) + '</span><span class="num">' + fmt(c.valor) + '</span><i aria-hidden="true"><b style="width:' + Math.max(3, Math.round(c.valor / max * 100)) + '%"></b></i></li>';
        }).join('') + '</ul>' : '<p class="texto-suave">Nenhum gasto avulso lançado no mês.</p>') +
        (j.meta.valor ? '<p class="texto-suave">Meta de guardar: <b class="num">' + fmt(j.meta.guardei_no_mes) + '</b> de <b class="num">' + fmt(j.meta.valor) + '</b>' + (j.meta.falta ? ' (faltaram ' + fmt(j.meta.falta) + ').' : ', batida.') + '</p>' : '') +
        (j.assinaturas.no_mes ? '<p class="texto-suave">Assinaturas: <b class="num">' + fmt(j.assinaturas.no_mes) + '</b> no mês (' + fmt(j.assinaturas.por_ano) + ' por ano).</p>' : '');
      abrir('Resumo de ' + j.nome_mes, corpo, btn('cancelar', 'Fechar', 'principal'), {}, opener);
    }).catch(function (e) { aviso(e.message); });
  }

  // O que apagar um gasto desfaz (saldo da conta ou valor da fatura).
  function volta(id) {
    var g = estado.gastos.filter(function (x) { return x.id === id; })[0];
    if (!g || !g.aplicado) return '';
    var i = itemPorId(g.cartao_id || g.conta_id), f = g.cartao_id && estado.faturas.filter(function (x) { return x.id === g.cartao_id; })[0];
    if (!i || (f && f.pago)) return '';
    return g.cartao_id ? ' ' + fmt(g.aplicado) + ' saem da ' + i.nome + '.' : ' ' + fmt(g.aplicado) + ' voltam para o saldo de ' + i.nome + '.';
  }

  // ------------------------------------------------ cliques (um ouvinte só)
  principal.addEventListener('click', function (ev) {
    var b = ev.target.closest('button, a');
    if (!b || !estado) return;
    var d = b.dataset;
    if (d.valor) return dlgValor(Number(d.valor), b);
    if (d.pagar) return alternarPago(Number(d.pagar), b);
    if (d.novo) return dlgItem(d.novo, null, null, b);
    if (d.novaConta) return dlgItem('conta', null, Number(d.novaConta), b);
    if (d.editarContas !== undefined) return dlgContas(Number(d.editarContas) || null, b);
    if (d.novoGasto !== undefined) return dlgGasto(b);
    if (d.combinado) return dlgCombinado(Number(d.combinado), b);
    if (d.pix) return dlgPix(Number(d.pix), b);
    if (d.copiar) return copiarPix(Number(d.copiar));
    if (d.gasto) return dlgContaDoGasto(Number(d.gasto), b);
    if (d.apagarGasto) return confirmar('Apagar este gasto?' + volta(Number(d.apagarGasto)), 'Apagar', function () { return chamar('DELETE', '/gastos/' + d.apagarGasto); }, 'Gasto apagado.', b);
    if (d.assinatura) return dlgAssinatura(estado.assinaturas.itens.filter(function (x) { return x.id === Number(d.assinatura); })[0], b);
    if (d.cadastrarSug) return dlgAssinatura(null, b, estado.assinaturas.sugestoes[Number(d.cadastrarSug)]);
    if (d.ignorarSug) { var s = estado.assinaturas.sugestoes[Number(d.ignorarSug)]; return chamar('POST', '/assinaturas/ignorar', { chave: s.chave }).then(function () { aviso('Certo: ' + s.nome + ' não é assinatura.'); return carregar(mes); }).catch(function (e) { aviso(e.message); }); }
    if (d.desfazerGuardei) return confirmar('Desfazer este "guardei"? O valor sai do guardado e da meta do mês.', 'Desfazer', function () { return chamar('DELETE', '/guardei/' + d.desfazerGuardei); }, 'Desfeito.', b);
    if (b.id === 'nova-assinatura') return dlgAssinatura(null, b);
    if (b.id === 'guardei') return dlgGuardei(b);
    if (b.id === 'ver-resumo') return dlgResumo(mes, b);
    if (d.tirarParcelado) return confirmar('Tirar este parcelado? As parcelas deixam de aparecer nos meses.', 'Tirar', function () { return chamar('DELETE', '/parcelados/' + d.tirarParcelado); }, 'Parcelado tirado.', b);
    if (b.id === 'mais-alertas') { alertasAbertos = true; desenhar(); var al = principal.querySelector('.alertas li:nth-child(4) button'); if (al) al.focus(); return; }
    if (b.id === 'fechar-mes') {
      var prox = somaMes(mes, 1);
      return abrir('Fechar ' + estado.nome_mes + '?', '<p class="confirmar-texto">As contas e faturas lançadas em ' + esc(estado.nome_mes) + ' ficam como pagas (as que você ainda não marcou, sem descontar de nenhuma conta), e o que você (ou a Jean) lançar daqui em diante vai para ' + nomeMes(prox) + '. Dá para reabrir depois.</p>',
        CANCELAR + btn('ok', 'Fechar e ir para ' + nomeMes(prox), 'principal'), { ok: function () { var fechado = mes; return chamar('POST', '/fechar', { mes: mes }).then(function () { mes = prox; depoisDeCarregar = function () { dlgResumo(fechado, $('mes-hoje')); }; return nomeMes(fechado) + ' fechado.'; }); } }, b);
    }
    if (b.id === 'reabrir') return chamar('POST', '/reabrir', { mes: mes }).then(function () { aviso(estado.nome_mes + ' reaberto. As contas continuam marcadas como estavam.'); return carregar(mes); }).catch(function (e) { aviso(e.message); });
    if (b.id === 'definir-meta') return dlgMeta(b);
    if (b.id === 'novo-parcelado') return dlgParcelado(b);
    if (b.id === 'novo-combinado') return dlgCombinado(null, b);
    if (b.id === 'nova-pix') return dlgPix(null, b);
  });
  $('novo-gasto').onclick = function () { dlgGasto(this); };
  $('mes-ant').onclick = function () { if (mes) carregar(somaMes(mes, -1)); };
  $('mes-prox').onclick = function () { if (mes) carregar(somaMes(mes, 1)); };
  $('mes-hoje').onclick = function () { if (estado && mes !== estado.mes_padrao) carregar(estado.mes_padrao); };
  $('baixar').onclick = baixarPlanilha;

  function alternarPago(id, botao) {
    var linha = null;
    estado.ciclos.concat(estado.sem_entrada ? [estado.sem_entrada] : []).forEach(function (c) { c.linhas.forEach(function (l) { if (l.id === id) linha = l; }); });
    if (!linha || linha.valor == null) return dlgValor(id, botao, true);
    if (!linha.pago && porTipo('saldo').length) return dlgPagar(linha, botao);
    botao.disabled = true;
    chamar('PUT', '/valores', { item_id: id, mes: mes, pago: !linha.pago })
      .then(function () { var c = linha.pago && linha.aplicado && itemPorId(linha.conta_id); aviso(linha.nome + (linha.pago ? ' desmarcada.' : ' paga.') + (c ? ' ' + fmt(linha.aplicado) + ' voltaram para ' + c.nome + '.' : '')); return carregar(mes); })
      .then(function () { var nb = principal.querySelector('[data-pagar="' + id + '"]'); if (nb) nb.focus(); })
      .catch(function (e) { aviso(e.message); botao.disabled = false; });
  }

  // Pagar (01/01/2027): de qual conta saiu. Já vem marcada a conta usada no mês passado.
  function dlgPagar(linha, opener) {
    abrir('Pagar ' + linha.nome, '<p class="texto-suave">' + fmt(linha.valor) + ' de ' + esc(estado.nome_mes) + '</p>' + escolherConta(itemPorId(linha.conta_antes) ? linha.conta_antes : ''),
      CANCELAR + btn('salvar', 'Marcar como paga', 'principal', 'submit'), {
        salvar: function () {
          var o = radio('conta'); exigir(o, 'Escolha de qual conta saiu.');
          return chamar('PUT', '/valores', { item_id: linha.id, mes: mes, pago: true, conta_id: Number(o) || null }).then(function (r) { return linha.nome + ' paga' + (r.aplicado ? ' e descontada de ' + itemPorId(Number(o)).nome : '') + '.'; });
        },
      }, opener);
    $('janela-corpo').onchange = function () { $('janela-erro').hidden = true; contaDepois(linha.valor, null); };
    contaDepois(linha.valor, null);
  }

  // ------------------------------------------------ janela genérica
  function abrir(titulo, corpo, botoes, salvar, opener) {
    voltarFoco = opener || document.activeElement;
    $('janela-titulo').textContent = titulo;
    $('janela-corpo').innerHTML = corpo; ['onclick', 'onchange', 'oninput'].forEach(function (k) { $('janela-corpo')[k] = null; });
    $('janela-erro').hidden = true;
    delete form.dataset.mesmoAssim;
    $('janela-botoes').innerHTML = botoes;
    aoSalvar = salvar;
    if (window.Campos) Campos.aplicar($('janela-corpo'));
    if (!janela.open) janela.showModal();
    var primeiro = janela.querySelector('#janela-corpo input, #janela-corpo select, .janela-botoes .principal');
    if (primeiro) primeiro.focus();
  }
  function fechar() { janela.close(); }
  janela.addEventListener('close', function () { aoSalvar = null; if (voltarFoco && document.contains(voltarFoco)) voltarFoco.focus(); });
  $('janela-fechar').onclick = fechar;
  janela.addEventListener('click', function (ev) {
    if (ev.target === janela) return fechar(); // toque fora
    var b = ev.target.closest('.janela-botoes button');
    if (!b) return;
    if (b.dataset.acao === 'cancelar') return fechar();
    if (b.dataset.acao && aoSalvar && aoSalvar[b.dataset.acao]) { ev.preventDefault(); executar(aoSalvar[b.dataset.acao], b); }
  });
  form.addEventListener('submit', function (ev) { ev.preventDefault(); if (aoSalvar && aoSalvar.salvar) executar(aoSalvar.salvar, form.querySelector('[data-acao="salvar"]')); });
  function executar(fn, botao) {
    var erro = $('janela-erro'); erro.hidden = true;
    var r;
    try { r = fn(); } catch (e) { erro.textContent = e.message; erro.hidden = false; return; }
    if (!r || !r.then) return;
    if (botao) botao.disabled = true;
    r.then(function (msg) { fechar(); if (msg) aviso(msg); return carregar(mes); })
      .catch(function (e) { erro.textContent = e.message; erro.hidden = false; if (botao) botao.disabled = false; });
  }
  function btn(acao, texto, classe, tipo) { return '<button type="' + (tipo || 'button') + '" class="botao ' + (classe || '') + '" data-acao="' + acao + '">' + texto + '</button>'; }
  var CANCELAR = btn('cancelar', 'Cancelar', 'leve');
  function campoDinheiro(nome, rotulo, c, ajuda) {
    return '<label class="campo"><span>' + rotulo + '</span><input class="dinheiro" name="' + nome + '" data-mask="moeda" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + (c == null ? '' : semRS(c)) + '" />' + (ajuda ? '<small class="ajuda">' + ajuda + '</small>' : '') + '</label>';
  }
  function campoTexto(nome, rotulo, v, extra) { return '<label class="campo"><span>' + rotulo + '</span><input name="' + nome + '" value="' + esc(v || '') + '" autocomplete="off" ' + (extra || '') + ' /></label>'; }
  function opcoes(nome, legenda, lista, marcado) {
    return '<fieldset class="opcoes"><legend>' + legenda + '</legend>' + lista.map(function (o) {
      return '<label><input type="radio" name="' + nome + '" value="' + esc(o[0]) + '"' + (String(o[0]) === String(marcado) ? ' checked' : '') + ' /><span>' + esc(o[1]) + '</span></label>';
    }).join('') + '</fieldset>';
  }
  function valorDe(nome) { var el = form.elements[nome]; return el ? (el.value !== undefined ? el.value : '') : ''; }
  function radio(nome) { var el = form.querySelector('input[name="' + nome + '"]:checked'); return el ? el.value : ''; }
  function exigir(cond, msg) { if (!cond) throw new Error(msg); }
  function confirmar(texto, rotulo, acao, msg, opener) {
    abrir('Confirmar', '<p class="confirmar-texto">' + esc(texto) + '</p>', CANCELAR + btn('ok', rotulo, 'perigo'), { ok: function () { return acao().then(function () { return msg; }); } }, opener);
  }

  // ------------------------------------------------ lançar valor
  var ROTULO_VALOR = { entrada: 'Quanto entra', conta: 'Valor da conta', cartao: 'Valor da fatura', saldo: 'Saldo agora', guardado: 'Quanto tem agora', fgts: 'Valor agora' };
  function dlgValor(id, opener, marcarPago) {
    var it = itemPorId(id); if (!it) return;
    var h = historicoDe(id), atual = h ? h.valores[h.valores.length - 1] : null;
    var pagavel = it.tipo === 'conta' || it.tipo === 'cartao';
    var linha = null;
    if (pagavel) estado.ciclos.concat(estado.sem_entrada ? [estado.sem_entrada] : []).forEach(function (c) { c.linhas.forEach(function (l) { if (l.id === id) linha = l; }); });
    var pago = marcarPago || (linha && linha.pago);
    var hist = h ? h.valores.map(function (v, k) { return v == null ? '' : '<li>' + nomeMesCurto(estado.historico.meses[k]) + ' <b>' + fmt(v) + '</b></li>'; }).filter(Boolean).slice(-6).join('') : '';
    var corpo = campoDinheiro('valor', ROTULO_VALOR[it.tipo] + ' em ' + esc(estado.nome_mes), atual, !pagavel && it.tipo !== 'entrada' ? 'Fica valendo nos próximos meses até você mudar.' : '') +
      (pagavel ? opcoes('pago', 'Já foi paga?', [['1', 'Sim'], ['0', 'Não']], pago ? '1' : '0') + '<div id="de-onde" aria-live="polite"></div>' : '') +
      (hist ? '<p class="texto-suave">Últimos meses</p><ul class="mini-historico">' + hist + '</ul>' : '');
    var temValorNoMes = (it.tipo === 'conta' || it.tipo === 'cartao') ? atual != null : (function () { var i = null; ['guardado', 'saldos', 'fgts'].forEach(function (k) { (estado[k].itens || []).forEach(function (x) { if (x.id === id) i = x; }); }); return i ? i.lancado_em === mes : atual != null; })();
    abrir(it.nome, corpo,
      btn('editar', 'Editar item', 'leve esquerda') + (temValorNoMes ? btn('limpar', 'Limpar valor', 'leve') : '') + CANCELAR + btn('salvar', 'Salvar', 'principal', 'submit'),
      {
        salvar: function () {
          var c = centavos(valorDe('valor'));
          exigir(c != null, 'Digite o valor.');
          var corpo2 = { item_id: id, mes: mes, valor: c };
          if (pagavel) corpo2.pago = radio('pago') === '1';
          if (corpo2.pago && $('conta-depois')) { var o = radio('conta'); exigir(o, 'Escolha de qual conta saiu.'); corpo2.conta_id = Number(o) || null; }
          return chamar('PUT', '/valores', corpo2).then(function () { return it.nome + ': ' + fmt(c) + (corpo2.pago ? ', paga' : '') + '.'; });
        },
        limpar: function () { return chamar('PUT', '/valores', { item_id: id, mes: mes, valor: null }).then(function () { return 'Valor de ' + nomeMes(mes) + ' apagado.'; }); },
        editar: function () { dlgItem(it.tipo, it, null, opener); },
      }, opener);
    if (!pagavel || !porTipo('saldo').length) return;
    var jaPaga = !!(linha && linha.pago);
    var perguntar = function () {
      if (radio('pago') !== '1') { $('de-onde').innerHTML = ''; return; }
      if (!$('conta-depois')) $('de-onde').innerHTML = escolherConta(jaPaga ? (itemPorId(linha.conta_id) ? linha.conta_id : '0') : (linha && itemPorId(linha.conta_antes) ? linha.conta_antes : ''));
      contaDepois(centavos(valorDe('valor')), jaPaga ? linha : null);
    };
    $('janela-corpo').onchange = $('janela-corpo').oninput = function () { $('janela-erro').hidden = true; perguntar(); };
    perguntar();
  }

  // ------------------------------------------------ item (criar, editar, tirar)
  var NOVO = { entrada: 'Nova entrada', conta: 'Nova conta', cartao: 'Novo cartão', saldo: 'Nova conta bancária', guardado: 'Onde você guarda', fgts: 'Novo (fora do guardado)' };
  function dlgItem(tipo, it, pagoPor, opener) {
    var entradas = porTipo('entrada');
    var corpo = campoTexto('nome', tipo === 'cartao' ? 'Nome (ex.: Fatura Nubank)' : 'Nome', it ? it.nome : '', 'maxlength="60" required') +
      (['entrada', 'conta', 'cartao'].indexOf(tipo) >= 0 ? '<label class="campo"><span>' + (tipo === 'entrada' ? 'Dia que entra' : 'Dia do vencimento') + '</span><input name="dia" type="number" inputmode="numeric" min="1" max="31" value="' + (it && it.dia ? it.dia : '') + '" /></label>' : '') +
      ((tipo === 'conta' || tipo === 'cartao') && entradas.length ? opcoes('pago_por', 'Paga com', entradas.map(function (e) { return [e.id, e.nome + (e.dia ? ' (dia ' + e.dia + ')' : '')]; }), it ? it.pago_por : (pagoPor || entradas[0].id)) : '') +
      (['saldo', 'guardado', 'fgts'].indexOf(tipo) >= 0 ? campoTexto('detalhe', 'Detalhe (opcional, ex.: CDB 120% CDI)', it ? it.detalhe : '', 'maxlength="60"') : '');
    abrir(it ? 'Editar ' + it.nome : NOVO[tipo], corpo,
      (it ? btn('tirar', 'Tirar', 'perigo esquerda') : '') + CANCELAR + btn('salvar', it ? 'Salvar' : 'Criar', 'principal', 'submit'),
      {
        salvar: function () {
          var nome = valorDe('nome').trim(); exigir(nome, 'Dê um nome.');
          var c = { nome: nome };
          if (form.elements.dia) { var d = valorDe('dia'); exigir(!d || (Number(d) >= 1 && Number(d) <= 31), 'Dia de 1 a 31.'); c.dia = d ? Number(d) : null; }
          if (form.querySelector('input[name="pago_por"]')) c.pago_por = Number(radio('pago_por')) || null;
          if (form.elements.detalhe) c.detalhe = valorDe('detalhe');
          if (!it) c.tipo = tipo;
          return chamar(it ? 'PATCH' : 'POST', '/itens' + (it ? '/' + it.id : ''), c).then(function () { return it ? 'Salvo.' : nome + ' criado.'; });
        },
        tirar: function () {
          confirmar('Tirar "' + it.nome + '"? Ele some da página; os valores dos meses passados ficam guardados.', 'Tirar', function () { return chamar('DELETE', '/itens/' + it.id); }, it.nome + ' tirado.', opener);
        },
      }, opener);
  }

  // ------------------------------------------------ editar as contas de uma coluna (01/01/2027)
  // Nada grava antes do Salvar; "Remover" só marca a linha, com Desfazer ao lado.
  function dlgContas(entradaId, opener) {
    var entradas = porTipo('entrada'), ent = entradaId ? itemPorId(entradaId) : null, seq = 0;
    var ids = entradas.map(function (e) { return e.id; });
    var itens = (estado.itens || []).filter(function (i) { return (i.tipo === 'conta' || i.tipo === 'cartao') && (ent ? i.pago_por === ent.id : ids.indexOf(i.pago_por) < 0); });
    function linhaEd(i, tipo) {
      var k = 'c' + (++seq), paga = i ? i.pago_por : entradaId;
      return '<li class="ed-linha" data-tipo="' + tipo + '"' + (i ? ' data-id="' + i.id + '"' : '') + '><div class="ed-campos">' +
        '<label class="campo ed-nome"><span>' + (tipo === 'cartao' ? 'Cartão' : 'Conta') + '</span><input name="' + k + 'n" maxlength="60" autocomplete="off" value="' + esc(i ? i.nome : '') + '" /></label>' +
        '<label class="campo ed-dia"><span>Vence dia</span><input name="' + k + 'd" type="number" inputmode="numeric" min="1" max="31" value="' + (i && i.dia ? i.dia : '') + '" /></label>' +
        '<label class="campo ed-paga"><span>Paga com</span><select name="' + k + 'p">' + (ids.indexOf(paga) < 0 ? '<option value="">Escolher</option>' : '') + entradas.map(function (e) { return '<option value="' + e.id + '"' + (e.id === paga ? ' selected' : '') + '>' + esc(e.nome) + '</option>'; }).join('') + '</select></label>' +
        '<button type="button" class="botao leve ed-tirar" data-ed="tirar">Remover</button></div>' +
        '<div class="ed-sai" hidden><span></span><button type="button" class="botao leve" data-ed="voltar">Desfazer</button></div></li>';
    }
    abrir('Contas' + (ent ? ' · ' + ent.nome : ' sem dia de pagamento'),
      '<ul class="ed-lista">' + itens.map(function (i) { return linhaEd(i, i.tipo); }).join('') + '</ul>' +
      '<div class="mais-linha"><button type="button" class="botao" data-ed="conta">+ Conta</button><button type="button" class="botao" data-ed="cartao">+ Cartão</button></div>',
      CANCELAR + btn('salvar', 'Salvar', 'principal', 'submit'), {
        salvar: function () {
          var envio = { mudar: [], criar: [], tirar: [] };
          lista.querySelectorAll('.ed-linha').forEach(function (li) {
            var id = Number(li.dataset.id) || null;
            if (li.dataset.sai) { envio.tirar.push(id); return; }
            var c = { nome: li.querySelector('.ed-nome input').value.trim(), dia: li.querySelector('.ed-dia input').value.trim(), pago_por: Number(li.querySelector('select').value) || null };
            var antes = id && itemPorId(id);
            if (!id && !c.nome && !c.dia) return; // linha nova deixada em branco
            exigir(c.nome, 'Toda conta precisa de um nome.');
            exigir(!li.querySelector('.ed-dia input').validity.badInput && (!c.dia || /^([1-9]|[12]\d|3[01])$/.test(c.dia)), c.nome + ': o dia deve ser de 1 a 31.');
            c.dia = c.dia ? Number(c.dia) : null;
            if (!id) { c.tipo = li.dataset.tipo; envio.criar.push(c); }
            else if (c.nome !== antes.nome || c.dia !== antes.dia || c.pago_por !== antes.pago_por) { c.id = id; envio.mudar.push(c); }
          });
          if (!envio.mudar.length && !envio.criar.length && !envio.tirar.length) { fechar(); return; }
          return chamar('PUT', '/contas-fixas', envio).then(function () { return 'Contas atualizadas.'; });
        },
      }, opener);
    var lista = $('janela-corpo').querySelector('.ed-lista');
    function rotuloSalvar() {
      var n = lista.querySelectorAll('[data-sai]').length;
      form.querySelector('[data-acao="salvar"]').textContent = n ? 'Salvar e remover ' + n : 'Salvar';
    }
    $('janela-corpo').onclick = function (ev) {
      var b = ev.target.closest('[data-ed]'); if (!b) return;
      var li = b.closest('.ed-linha'), a = b.dataset.ed;
      if (a === 'conta' || a === 'cartao') {
        lista.insertAdjacentHTML('beforeend', linhaEd(null, a));
        lista.lastElementChild.scrollIntoView({ block: 'nearest' }); lista.lastElementChild.querySelector('input').focus();
      } else if (a === 'tirar' && !li.dataset.id) { // nova, nunca foi gravada
        li.remove(); form.querySelector('[data-ed="conta"]').focus();
      } else {
        var sai = a === 'tirar';
        if (sai) li.dataset.sai = '1'; else delete li.dataset.sai;
        li.querySelector('.ed-campos').hidden = sai; li.querySelector('.ed-sai').hidden = !sai;
        li.querySelector('.ed-sai span').innerHTML = '<b>' + esc(itemPorId(Number(li.dataset.id)).nome) + '</b> sai ao salvar' + (li.dataset.tipo === 'cartao' ? ', junto com o cartão lá em Cartões' : '') + '.';
        li.querySelector(sai ? '[data-ed="voltar"]' : '[data-ed="tirar"]').focus();
      }
      rotuloSalvar();
    };
  }

  // ------------------------------------------------ gasto
  function dlgGasto(opener) {
    var formas = porTipo('cartao').map(function (c) { return ['c' + c.id, c.nome.replace(/^fatura\s+/i, '')]; }).concat([['pix', 'Pix / débito']]);
    var hoje = estado.hoje;
    var corpo = campoDinheiro('valor', 'Valor', null) + campoTexto('descricao', 'O que foi', '', 'maxlength="80" placeholder="ex.: Mercado"') +
      opcoes('forma', 'Como pagou', formas, '') + '<div id="de-onde" aria-live="polite"></div>' + opcoes('categoria', 'Categoria', estado.categorias.map(function (c) { return [c, c]; }), 'Outros') +
      '<label class="campo"><span>Data</span><input name="data" type="date" max="' + hoje + '" value="' + hoje + '" />' +
      (hoje.slice(0, 7) < estado.mes_padrao ? '<small class="ajuda">' + nomeMes(hoje.slice(0, 7)) + ' está fechado: o gasto conta em ' + nomeMes(estado.mes_padrao) + '.</small>' : '') + '</label>';
    abrir('Novo gasto', corpo, CANCELAR + btn('salvar', 'Lançar', 'principal', 'submit'), {
      salvar: function () {
        var c = centavos(valorDe('valor')); exigir(c, 'Digite o valor.');
        var d = valorDe('descricao').trim(); exigir(d, 'Diga o que foi.');
        var f = radio('forma'); exigir(f, 'Escolha como pagou.');
        // 28/12: assinatura cadastrada já entra sozinha; lançar de novo contaria duas vezes.
        var kd = chaveNome(d), assin = estado.assinaturas.itens.filter(function (a) { var k = chaveNome(a.nome); return !a.ate && k && (kd === k || kd.indexOf(k) >= 0); })[0];
        if (assin && !form.dataset.mesmoAssim) { form.dataset.mesmoAssim = '1'; throw new Error(assin.nome + ' já está nas assinaturas e entra sozinha todo mês. Toque em "Lançar" de novo só se for uma cobrança a mais.'); }
        var corpo2 = { valor: c, descricao: d, categoria: radio('categoria') || 'Outros', data: valorDe('data') || hoje };
        if (f !== 'pix') { corpo2.cartao_id = Number(f.slice(1)); corpo2.somar_fatura = form.elements.somar.checked; }
        else if (porTipo('saldo').length) { var o = radio('conta'); exigir(o, 'Escolha de qual conta saiu.'); corpo2.conta_id = Number(o) || null; }
        return chamar('POST', '/gastos', corpo2).then(function (r) {
          return 'Gasto lançado ' + (corpo2.cartao_id ? 'na fatura de ' + nomeMes(r.mes) : r.aplicado ? 'e descontado de ' + itemPorId(corpo2.conta_id).nome : 'em ' + nomeMes(r.mes)) + '.';
        });
      },
    }, opener);
    // só aparece depois de escolher como pagou: qual conta (Pix/débito) ou somar na fatura (cartão)
    $('janela-corpo').onchange = function (ev) {
      if (ev.target.name === 'forma') {
        var f = ev.target.value;
        $('de-onde').innerHTML = f === 'pix' ? (porTipo('saldo').length ? escolherConta('') : '')
          : '<label class="chave-linha"><input type="checkbox" name="somar" checked /><span>Somar na fatura<small>desmarque se esse gasto já está no valor da fatura que você lançou</small></span></label>';
      }
      mostrarSobra();
    };
    $('janela-corpo').oninput = mostrarSobra;
    function mostrarSobra() { $('janela-erro').hidden = true; contaDepois(centavos(valorDe('valor')), null); }
  }
  // "De qual conta saiu", com o saldo de cada uma e quanto fica depois do gasto.
  function saldoDe(id) { var s = estado.saldos.itens.filter(function (i) { return i.id === id; })[0]; return s ? s.valor : null; }
  function escolherConta(marcada) {
    return opcoes('conta', 'De qual conta saiu', porTipo('saldo').map(function (s) { return [s.id, s.nome + (saldoDe(s.id) == null ? '' : ' · ' + fmt(saldoDe(s.id)))]; }).concat([['0', 'Dinheiro / não descontar']]), marcada) +
      '<p class="texto-suave" id="conta-depois" role="status"></p>';
  }
  function contaDepois(valor, g) {
    var p = $('conta-depois'), id = Number(radio('conta')); if (!p) return;
    var s = id ? saldoDe(id) : null;
    if (!id || !valor) { p.textContent = ''; return; }
    if (s == null) { p.textContent = itemPorId(id).nome + ' ainda não tem saldo lançado: fica anotado, sem descontar.'; return; }
    if (g && g.conta_id === id) { // já saiu desta conta: só a diferença conta
      if (!g.aplicado || g.aplicado === valor) { p.textContent = g.aplicado ? 'Já descontado de ' + itemPorId(id).nome + '.' : ''; return; }
      valor -= g.aplicado;
    }
    p.innerHTML = esc(itemPorId(id).nome) + ': ' + fmt(s) + ' → <b class="num' + (s - valor < 0 ? ' negativo' : '') + '">' + fmt(s - valor) + '</b>' + (s - valor < 0 ? ' (fica negativo: confira o saldo)' : '');
  }
  function dlgContaDoGasto(id, opener) {
    var g = estado.gastos.filter(function (x) { return x.id === id; })[0]; if (!g) return;
    abrir(g.descricao, '<p class="texto-suave">' + fmt(g.valor) + ' no Pix/débito, em ' + dataCurta(g.data) + '</p>' + escolherConta(g.conta_id || ''),
      CANCELAR + btn('salvar', 'Salvar', 'principal', 'submit'), {
        salvar: function () {
          var o = radio('conta'); exigir(o, 'Escolha de qual conta saiu.');
          return chamar('PATCH', '/gastos/' + id, { conta_id: Number(o) || null }).then(function (r) { return r.aplicado ? 'Descontado de ' + itemPorId(Number(o)).nome + '.' : 'Salvo.'; });
        },
      }, opener);
    $('janela-corpo').onchange = function () { contaDepois(g.valor, g); };
    contaDepois(g.valor, g);
  }

  // ------------------------------------------------ parcelado
  function dlgParcelado(opener) {
    var onde = porTipo('cartao').map(function (c) { return ['c' + c.id, c.nome.replace(/^fatura\s+/i, '')]; })
      .concat(porTipo('entrada').map(function (e) { return ['e' + e.id, 'Pix · ' + e.nome]; }));
    var corpo = campoTexto('descricao', 'O que é', '', 'maxlength="80" placeholder="ex.: Celular"') + campoDinheiro('valor', 'Valor de cada parcela', null) +
      '<label class="campo"><span>Quantas parcelas</span><input name="parcelas" type="number" inputmode="numeric" min="1" max="120" value="" /></label>' +
      '<label class="campo"><span>Primeira parcela em</span><input name="primeiro" type="month" value="' + mes + '" /></label>' + opcoes('onde', 'Onde cai', onde, '');
    abrir('Nova compra parcelada', corpo, CANCELAR + btn('salvar', 'Lançar', 'principal', 'submit'), {
      salvar: function () {
        var d = valorDe('descricao').trim(); exigir(d, 'Diga o que é.');
        var c = centavos(valorDe('valor')); exigir(c, 'Digite o valor da parcela.');
        var n = Number(valorDe('parcelas')); exigir(n >= 1 && n <= 120, 'Parcelas de 1 a 120.');
        var o = radio('onde'); exigir(o, 'Escolha onde cai.');
        var p = valorDe('primeiro'); exigir(/^\d{4}-\d{2}$/.test(p), 'Escolha o mês da primeira parcela.');
        var corpo2 = { descricao: d, valor_parcela: c, parcelas: n, primeiro_mes: p };
        corpo2[o[0] === 'c' ? 'cartao_id' : 'pago_por'] = Number(o.slice(1));
        return chamar('POST', '/parcelados', corpo2).then(function () { return d + ' em ' + n + 'x lançado.'; });
      },
    }, opener);
  }

  // ------------------------------------------------ combinado
  function dlgCombinado(id, opener) {
    var c = id ? estado.combinados.filter(function (x) { return x.id === id; })[0] : null;
    if (!c) {
      abrir('Novo combinado', campoTexto('pessoa', 'Com quem', '', 'maxlength="60" placeholder="ex.: Pai"') + campoTexto('descricao', 'O que é (opcional)', '', 'maxlength="120"') + campoDinheiro('falta', 'Quanto falta pagar', null),
        CANCELAR + btn('salvar', 'Criar', 'principal', 'submit'), {
          salvar: function () {
            var p = valorDe('pessoa').trim(); exigir(p, 'Com quem é?');
            var f = centavos(valorDe('falta')); exigir(f != null, 'Quanto falta?');
            return chamar('POST', '/combinados', { pessoa: p, descricao: valorDe('descricao'), falta: f }).then(function () { return 'Combinado criado.'; });
          },
        }, opener);
      return;
    }
    abrir(c.pessoa, '<p class="texto-suave">' + esc(c.descricao || '') + '</p><p>Falta <b class="num">' + fmt(c.falta) + '</b></p>' + campoDinheiro('pagamento', 'Paguei agora', null, 'Desconta do que falta. Chegou a zero, o combinado sai da lista.'),
      btn('apagar', 'Apagar', 'perigo esquerda') + CANCELAR + btn('salvar', 'Registrar pagamento', 'principal', 'submit'), {
        salvar: function () {
          var v = centavos(valorDe('pagamento')); exigir(v, 'Digite quanto pagou.');
          return chamar('PATCH', '/combinados/' + c.id, { pagamento: v }).then(function (r) { return r.quitado ? 'Combinado quitado.' : 'Pagamento registrado.'; });
        },
        apagar: function () { confirmar('Apagar o combinado com ' + c.pessoa + '?', 'Apagar', function () { return chamar('DELETE', '/combinados/' + c.id); }, 'Combinado apagado.', opener); },
      }, opener);
  }

  // ------------------------------------------------ Pix
  var TIPOS_PIX = [['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['telefone', 'Telefone'], ['email', 'E-mail'], ['aleatoria', 'Aleatória']];
  function campoChave(tipo, v) {
    var mask = { cpf: 'cpf', cnpj: 'cnpj', telefone: 'telefone', email: 'email' }[tipo];
    return '<label class="campo" id="campo-chave"><span>Chave</span><input name="chave" value="' + esc(v || '') + '" autocomplete="off" ' +
      (mask ? 'data-mask="' + mask + '" ' : '') + (tipo === 'email' ? 'type="email" ' : '') + (tipo === 'cpf' || tipo === 'cnpj' || tipo === 'telefone' ? 'inputmode="numeric" ' : '') + 'maxlength="120" /></label>';
  }
  function dlgPix(id, opener) {
    var p = id ? estado.pix.filter(function (x) { return x.id === id; })[0] : null;
    var corpo = campoTexto('banco', 'Banco', p ? p.banco : '', 'maxlength="40"') + opcoes('tipo_chave', 'Tipo da chave', TIPOS_PIX, p ? p.tipo_chave : 'cpf') + campoChave(p ? p.tipo_chave : 'cpf', p ? p.chave : '') +
      '<p class="texto-suave">Fica só nesta página: não vai para a Jean nem para a planilha baixada.</p>';
    abrir(p ? 'Chave Pix · ' + p.banco : 'Nova chave Pix', corpo, (p ? btn('apagar', 'Apagar', 'perigo esquerda') : '') + CANCELAR + btn('salvar', 'Salvar', 'principal', 'submit'), {
      salvar: function () {
        var banco = valorDe('banco').trim(); exigir(banco, 'Diga o banco.');
        exigir(!window.Campos || Campos.tudoValido(form), 'Confira a chave.');
        var corpo2 = { banco: banco, tipo_chave: radio('tipo_chave'), chave: valorDe('chave').trim() };
        return chamar(p ? 'PATCH' : 'POST', '/pix' + (p ? '/' + p.id : ''), corpo2).then(function () { return 'Chave salva.'; });
      },
      apagar: function () { confirmar('Apagar a chave Pix do ' + p.banco + '?', 'Apagar', function () { return chamar('DELETE', '/pix/' + p.id); }, 'Chave apagada.', opener); },
    }, opener);
    form.querySelectorAll('input[name="tipo_chave"]').forEach(function (r) {
      r.addEventListener('change', function () {
        var velho = $('campo-chave'), tmp = document.createElement('div');
        tmp.innerHTML = campoChave(r.value, '');
        velho.parentNode.replaceChild(tmp.firstChild, velho);
        if (window.Campos) Campos.aplicar($('campo-chave'));
      });
    });
  }
  function copiarPix(id) {
    var p = estado.pix.filter(function (x) { return x.id === id; })[0];
    if (!p || !p.chave) return;
    var ok = function () { aviso('Chave do ' + p.banco + ' copiada.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(p.chave).then(ok, reserva); else reserva();
    function reserva() {
      var t = document.createElement('textarea'); t.value = p.chave; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); ok(); } catch (e) { aviso('Não consegui copiar. Segure na chave para copiar.'); }
      document.body.removeChild(t);
    }
  }

  // ------------------------------------------------ meta
  function dlgMeta(opener) {
    var m = estado.meta;
    abrir('Meta de guardar do mês', campoDinheiro('valor', 'Quanto guardar ou investir por mês', m.valor || m.sugestao, m.sugestao ? 'Sugestão pela sua sobra média: ' + fmt(m.sugestao) + '.' : 'Conta o que você guardar ou investir no mês (botão "Guardei" ou "guardei 100 no Inter" para a Jean).'),
      (m.valor ? btn('tirar', 'Tirar meta', 'leve esquerda') : '') + CANCELAR + btn('salvar', 'Salvar', 'principal', 'submit'), {
        salvar: function () { var c = centavos(valorDe('valor')); exigir(c, 'Digite o valor.'); return chamar('PUT', '/meta', { valor: c }).then(function () { return 'Meta salva.'; }); },
        tirar: function () { return chamar('PUT', '/meta', { valor: null }).then(function () { return 'Meta tirada. O que você guardou continua no Guardado.'; }); },
      }, opener);
  }

  // ------------------------------------------------ baixar planilha (CSV para Excel/Google)
  function baixarPlanilha() {
    if (!estado) return;
    var n = function (c) { return c == null ? '' : (c / 100).toFixed(2).replace('.', ','); };
    var q = function (s) { s = String(s == null ? '' : s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var L = [];
    var linha = function () { L.push(Array.prototype.map.call(arguments, q).join(';')); };
    linha('Financeiro', estado.nome_mes); linha();
    linha('QUANDO PAGAR');
    estado.ciclos.concat(estado.sem_entrada ? [estado.sem_entrada] : []).forEach(function (c) {
      linha(c.entrada ? 'Dia ' + (c.entrada.dia || '') + ' - ' + c.entrada.nome : 'Sem dia de pagamento', '', c.entrada ? n(c.entrada.valor) : '');
      c.linhas.forEach(function (l) { linha(l.nome, l.dia ? 'dia ' + l.dia : '', n(l.valor), l.pago ? 'paga' : 'a pagar'); });
      c.parcelas.forEach(function (p) { linha(p.descricao + ' (' + p.parcela + '/' + p.de + ')', '', n(p.valor)); });
      linha('Total', '', n(c.total)); if (c.sobra != null) linha('Sobra depois das contas', '', n(c.sobra)); linha();
    });
    linha('CARTÕES', 'Gastos lançados', 'Fatura real', 'Situação');
    estado.faturas.forEach(function (f) { linha(f.nome, n(f.previa), n(f.fatura), f.pago ? 'paga' : ''); }); linha();
    linha('GUARDADO', 'Detalhe', 'Valor');
    estado.guardado.itens.forEach(function (i) { linha(i.nome, i.detalhe, n(i.valor)); }); linha('Total', '', n(estado.guardado.total)); linha();
    linha('NAS CONTAS', '', 'Valor');
    estado.saldos.itens.forEach(function (i) { linha(i.nome, i.detalhe, n(i.valor)); }); linha('Total', '', n(estado.saldos.total)); linha();
    estado.fgts.itens.forEach(function (i) { linha(i.nome, i.detalhe, n(i.valor)); }); linha();
    linha('PARCELADOS', 'Parcela', 'Valor', 'Até');
    estado.parcelados.forEach(function (p) { linha(p.descricao, p.parcela_agora ? p.parcela_agora + '/' + p.parcelas : 'começa ' + nomeMes(p.primeiro_mes), n(p.valor_parcela), nomeMes(p.ultimo_mes)); }); linha();
    linha('ASSINATURAS', 'Onde', 'Valor', 'Cobrança');
    estado.assinaturas.itens.forEach(function (x) { linha(x.nome, x.onde, n(x.valor), x.periodo === 'anual' ? 'anual' : 'mensal'); });
    linha('Total por mês', '', n(estado.assinaturas.por_mes)); linha('Total por ano', '', n(estado.assinaturas.por_ano)); linha();
    linha('COMBINADOS', 'O quê', 'Falta');
    estado.combinados.forEach(function (c) { linha(c.pessoa, c.descricao, n(c.falta)); }); linha();
    linha('GASTOS DO MÊS', 'Data', 'Categoria', 'Valor', 'Como pagou');
    estado.gastos.forEach(function (g) { var i = itemPorId(g.cartao_id); linha(g.descricao, g.data.split('-').reverse().join('/'), g.categoria, n(g.valor), g.cartao_id ? (i ? i.nome : 'cartão') : 'Pix/débito' + (itemPorId(g.conta_id) ? ' ' + itemPorId(g.conta_id).nome : '')); }); linha();
    linha.apply(null, ['ÚLTIMOS 12 MESES'].concat(estado.historico.meses.map(nomeMes)));
    estado.historico.itens.forEach(function (i) { linha.apply(null, [i.nome].concat(i.valores.map(n))); });
    var blob = new Blob(['\ufeff' + L.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'financeiro-' + mes + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    aviso('Planilha de ' + estado.nome_mes + ' baixada (sem as chaves Pix).');
  }

  // ------------------------------------------------ começo
  var inicial = new URL(location.href).searchParams.get('mes');
  carregar(/^\d{4}-\d{2}$/.test(inicial || '') ? inicial : null);
})();
