// Pessoas - Lab Hub (09/12/2026, pedido do dono): criar acesso, liberar projetos, nova senha,
// desativar. Só o administrador; o servidor confere de novo em cada chamada. Claude (Opus 5.5).
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var estado = { pessoas: [], liberaveis: {}, eu: null };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(caminho, opc) {
    opc = opc || {};
    return fetch('/api' + caminho, { method: opc.metodo || 'GET', credentials: 'same-origin',
      headers: opc.corpo ? { 'content-type': 'application/json' } : {}, body: opc.corpo ? JSON.stringify(opc.corpo) : undefined })
      .then(function (r) {
        if (r.status === 401) { location.replace('/entrar/?volta=/pessoas/'); throw new Error('sessão expirada'); }
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.erro || 'Não foi possível concluir.'); return j; });
      }, function () { throw new Error('Sem conexão. Confira a internet e tente de novo.'); });
  }
  function data(iso) { if (!iso) return 'nunca'; var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function erro(el, msg) { el.textContent = msg; el.hidden = !msg; }

  // modal: saída sempre existe (Fechar/Cancelar, Esc, clique fora)
  function modal(titulo, corpoHtml, botoes) {
    return new Promise(function (ok) {
      $('modal-tit').textContent = titulo; $('modal-corpo').innerHTML = corpoHtml;
      var acoes = $('modal-acoes'); acoes.innerHTML = '';
      function fechar(v) { $('modal').hidden = true; document.removeEventListener('keydown', tecla); ok(v); }
      function tecla(e) { if (e.key === 'Escape') fechar(null); }
      botoes.forEach(function (b) {
        var el = document.createElement('button'); el.type = 'button'; el.className = 'btn ' + (b.classe || ''); el.textContent = b.rotulo;
        el.onclick = function () { if (b.copiar) { copiar(b.copiar, el); return; } fechar(b.valor); }; acoes.appendChild(el);
      });
      $('modal').onclick = function (e) { if (e.target === $('modal')) fechar(null); };
      document.addEventListener('keydown', tecla);
      $('modal').hidden = false;
    });
  }
  function confirmar(titulo, texto, rotulo) {
    return modal(titulo, '<p class="sub">' + esc(texto) + '</p>', [{ rotulo: 'Cancelar', valor: false }, { rotulo: rotulo, valor: true, classe: 'perigo' }]);
  }
  function copiar(texto, el) {
    var feito = function () { var t = el.textContent; el.textContent = 'Copiado'; setTimeout(function () { el.textContent = t; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(feito, function () { el.textContent = 'Selecione e copie'; });
    else el.textContent = 'Selecione e copie';
  }
  // A senha provisória aparece uma vez: o dono entrega à pessoa (por um canal dele).
  function entregar(titulo, login, senha) {
    var texto = 'Seu acesso ao Cortex:\n' + location.origin + '/cortex\nLogin: ' + login + '\nSenha provisória: ' + senha +
      '\nNo primeiro acesso você define seu nome, e-mail e uma senha só sua.';
    return modal(titulo, '<p class="sub">Esta senha aparece <b>só agora</b>. Copie e mande para a pessoa por um canal seu (WhatsApp, por exemplo).</p><div class="entrega">' + esc(texto) + '</div>',
      [{ rotulo: 'Copiar', copiar: texto, classe: 'cor' }, { rotulo: 'Fechar', valor: true }]);
  }

  function checks(nomeGrupo, marcados) {
    return Object.keys(estado.liberaveis).map(function (k) {
      return '<label><input type="checkbox" name="' + nomeGrupo + '" value="' + k + '"' + (marcados.indexOf(k) >= 0 ? ' checked' : '') + '> ' + esc(estado.liberaveis[k]) + '</label>';
    }).join('');
  }
  function marcados(raiz, nome) { return Array.prototype.map.call(raiz.querySelectorAll('input[name="' + nome + '"]:checked'), function (x) { return x.value; }); }

  function desenhar() {
    $('nova-projs').innerHTML = checks('nova-proj', ['cortex']);
    $('lista').innerHTML = estado.pessoas.map(function (p) {
      var admin = p.perfil === 'administrador';
      return '<div class="pessoa" data-id="' + p.id + '"><div class="p-cab"><b>' + esc(p.nome || '(sem nome)') + '</b><span class="p-login">' + esc(p.login) + '</span>' +
        (admin ? '<span class="selo ok">ADMINISTRADOR · VÊ TUDO</span>' : p.ativo ? '<span class="selo ok">ATIVO</span>' : '<span class="selo off">DESATIVADO</span>') +
        (p.senha_provisoria ? '<span class="selo">AINDA NÃO ENTROU</span>' : '') + '</div>' +
        '<div class="p-info">Criado em ' + esc(data(p.criado_em)) + ' · último acesso: ' + esc(data(p.ultimo_acesso)) + '</div>' +
        (admin ? '' : '<div class="p-projs">' + checks('proj-' + p.id, p.projetos || []) + '</div>' +
          '<div class="acoes"><button type="button" class="btn" data-salvar="' + p.id + '">Salvar projetos</button>' +
          '<button type="button" class="btn" data-senha="' + p.id + '">Nova senha provisória</button>' +
          '<button type="button" class="btn ' + (p.ativo ? 'perigo' : '') + '" data-ativo="' + p.id + '">' + (p.ativo ? 'Desativar' : 'Reativar') + '</button></div>') +
        '</div>';
    }).join('') || '<p class="sub">Ninguém além de você ainda.</p>';
  }

  function carregar() {
    return api('/pessoas').then(function (j) {
      estado.pessoas = j.pessoas; estado.liberaveis = j.liberaveis; estado.eu = j.eu;
      $('carregando').hidden = true; $('nova').hidden = false; $('lista-bloco').hidden = false;
      desenhar(); if (window.Campos) Campos.aplicar(document);
    }).catch(function (e) { $('carregando').hidden = true; erro($('erro'), e.message); });
  }

  $('f-nova').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = ev.target, el = $('nova-erro'), b = f.querySelector('[type=submit]');
    if (window.Campos && !Campos.tudoValido(f)) return;
    var corpo = { nome: f.nome.value.trim(), login: f.login.value.trim(), projetos: marcados(f, 'nova-proj') };
    if (!corpo.nome || !corpo.login) { erro(el, 'Preencha nome e login.'); return; }
    b.disabled = true; erro(el, '');
    api('/pessoas', { metodo: 'POST', corpo: corpo }).then(function (r) {
      f.reset(); return carregar().then(function () { return entregar('Acesso criado', r.login, r.senha_provisoria); });
    }).catch(function (e) { erro(el, e.message); }).then(function () { b.disabled = false; });
  });

  $('lista').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var id = Number(b.dataset.salvar || b.dataset.senha || b.dataset.ativo);
    var p = estado.pessoas.find(function (x) { return x.id === id; }); if (!p) return;
    if (b.dataset.salvar) {
      var lista = marcados($('lista'), 'proj-' + id);
      b.disabled = true;
      api('/pessoas/' + id, { metodo: 'PATCH', corpo: { projetos: lista } }).then(carregar).catch(function (e) { erro($('erro'), e.message); b.disabled = false; });
    } else if (b.dataset.senha) {
      confirmar('Nova senha provisória', 'A senha atual de ' + (p.nome || p.login) + ' deixa de valer e ela sai de onde estiver logada. No próximo acesso, define uma senha nova.', 'Gerar nova senha').then(function (sim) {
        if (!sim) return;
        api('/pessoas/' + id + '/senha', { metodo: 'POST' }).then(function (r) { return carregar().then(function () { return entregar('Nova senha provisória', r.login, r.senha_provisoria); }); })
          .catch(function (e) { erro($('erro'), e.message); });
      });
    } else if (b.dataset.ativo) {
      var desativar = !!p.ativo;
      (desativar ? confirmar('Desativar acesso', (p.nome || p.login) + ' deixa de entrar na hora. Os cortes e PCs dela ficam guardados; dá para reativar depois.', 'Desativar') : Promise.resolve(true)).then(function (sim) {
        if (!sim) return;
        api('/pessoas/' + id, { metodo: 'PATCH', corpo: { ativo: !desativar } }).then(carregar).catch(function (e) { erro($('erro'), e.message); });
      });
    }
  });

  // Só o administrador fica nesta tela; quem não é volta para o que pode usar.
  fetch('/api/sessao', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
    if (!s.logado) return location.replace('/entrar/?volta=/pessoas/');
    if (s.definir_acesso) return location.replace('/entrar/?volta=/pessoas/');
    if (!s.admin) return location.replace('/');
    carregar();
  }).catch(function () { $('carregando').hidden = true; erro($('erro'), 'Sem conexão. Confira a internet e tente de novo.'); });
})();
