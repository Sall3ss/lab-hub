// projetos/jean/api.js - rotas do projeto "Jean".
// Chega aqui tudo que for /api/p/jean/<resto>, ja com sessao conferida pela porta
// unica (functions/api/[[path]].js). Tabelas deste projeto levam o prefixo jean_,
// para nunca se misturarem com as de outro projeto do hub.
//
//   GET    /conversas?q=...        lista (fixadas primeiro); q busca no titulo e nas falas
//   GET    /conversas/:id          conversa + mensagens
//   PATCH  /conversas/:id          { titulo?, fixada? }
//   DELETE /conversas/:id          apaga a conversa e as falas
//   POST   /mensagem               { conversa_id?, texto, de? } -> resposta em streaming (SSE)
//                                  de = slug do projeto de onde a Jean foi chamada
//   POST   /audio?conversa_id&de&pagina&voz&segundos   corpo = audio cru (Modo B, etapa 4)
//   POST   /falar                  { texto } -> voz da Jean em streaming (Modo C, etapa 4)
//   POST   /acoes/:id              { decisao: 'confirmar'|'recusar' } (cartao da proposta)
//   GET    /painel                 projetos (cartao, tarefas, notas) + memorias
//   PATCH  /tarefas/:id            { estado: 'aberta'|'feita' }
//   DELETE /tarefas/:id | /notas/:id | /memorias/:id
//   GET    /agenda                 { configurada, conectada, email, precisa_reconectar }
//   GET    /agenda/conectar        manda para o login do Google (agenda, so leitura)
//   GET    /agenda/volta           volta do Google (grava o acesso cifrado)
//   GET    /agenda/eventos?dias=2  compromissos com os lembretes de cada um (16/11)
//   DELETE /agenda                 desconecta (revoga no Google e apaga)
//   GET    /missoes                missoes (etapas e cartoes de cada uma) - 15/12, missoes.js
//   POST   /missoes                { objetivo, titulo? } cria (a Jean planeja na 1a etapa)
//   POST   /missoes/avancar        { missao_id? } avanca UMA etapa (tela aberta)
//   POST   /missoes/:id/cancelar | /missoes/:id/retomar
//   DELETE /missoes/:id            so missao parada
//   GET    /monitor                Monitor (17/12, monitor.js): uso do dia, erros, missoes, lembretes
//   PATCH  /monitor                { trabalhar_sozinha?, teto_gemini_dia? }
//   GET    /lembretes              lembretes simples (17/12, lembretes.js)
//   POST   /lembretes              { texto, horario?, data?, em_minutos? } (Pulso)
//   POST   /lembretes/:id/avisar   a tela pega o lembrete para falar (so o primeiro aparelho)
//   DELETE /lembretes/:id          cancela
//   POST   /chamada?seguinte&continuacao  Modo escuta (17/12): confere se o nome foi dito e devolve o pedido
//   DELETE /nao-perturbe           desliga o não perturbe (21/12; GET /lembretes traz o estado)
//   GET    /listas                 listas (21/12, listas.js); POST { lista, item }; POST /listas/limpar { lista }
//   PATCH  /listas/:id             { feito } | DELETE /listas/:id  (um item)
//   GET    /rotinas                rotinas (18/12, rotinas.js)
//   POST   /rotinas                { titulo?, tipo, texto, horario, dias } (Pulso)
//   PATCH  /rotinas/:id            { ativa } pausar / retomar
//   DELETE /rotinas/:id            apaga
//   POST   /rotinas/:id/disparar   a tela pega a vez na hora (so o primeiro aparelho)
//   GET    /telegram               situacao do bot (17/12, telegram.js)
//   POST   /telegram/conectar      liga o webhook e gera o codigo de uso unico (15 min)
//   PATCH  /telegram               { avisar_lembretes } (todos os avisos: lembrete, agenda, missao, rotina)
//   POST   /telegram/aviso         { chave, texto } aviso que a tela deu (agenda), uma vez por chave
//   DELETE /telegram               desliga o bot e esquece a conversa do dono
//   GET    /casa                   aparelhos Smart Life/Tuya (19/12, casa.js)
//   POST   /casa                   { aparelho, acao, valor } liga/desliga/cor/brilho/branco
//   POST   /maquina/telegram       o Telegram chama aqui (sem sessao; senha no cabecalho)
//   POST   /maquina/despertador    o Worker com cron bate a cada minuto (19/12, despertador.js)
//   GET    /maquina/despertador    so horarios: o relogio acordou? a batida chegou? (sem login)
//
// A conversa so nasce no banco quando a primeira mensagem e enviada: "Nova conversa" na
// tela nao grava nada (fundamento: nao gravar sem intencao).
//
// Autoria: Claude (Opus 5.5), Lab Hub, 13/11/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';
import { responder, ErroMotor, transcrever, vozDoGemini, verImagem } from './motor.js';
import { instrucaoDeSistema } from './personalidade.js';
import { contextoParaJean, dadosDoPainel, projetoPorSlug, todosOsProjetos } from './contexto.js';
import { declaracoes, executar, decidirAcao, decidirSempre, publica, PROPOSTAS } from './ferramentas.js';
import { falaTrazDeFora, anotarSuspeito, acharOrdemEscondida } from './escudo.js';
import { revogarSempre } from './sempre-pode.js';
import { dadosDeSeguranca } from './seguranca.js';
import { dadosDoMonitor, salvarConfig } from './monitor.js';
import { somarUso, registrarEvento } from './missoes.js';
import { criarMissao, listarMissoes, avancarDoUsuario, cancelarMissao, retomarMissao, excluirMissao, missoesParaContexto } from './missoes.js';
import { entenderPedidoDeCaderno, anotar as anotarNoCaderno, apagarIdeia } from './caderno.js';
import { entenderPedidoDeLista, adicionar as adicionarNaLista, todasAsListas, mudarItem, apagarItem, limparMarcados, juntar } from './listas.js';
import { calcularQuando, criarLembrete, listarLembretes, cancelarLembrete, pegarParaAvisar, entenderPedidoDeLembrete, quandoEmTexto, entenderPedidoDeTimer, entenderPedidoDeCronometro, criarTimer, cronometro, naoPerturbe, ligarNaoPerturbe, desligarNaoPerturbe, entenderPedidoDeNaoPerturbe } from './lembretes.js';
import * as Telegram from './telegram.js';
import { dadosDoQuadro } from './quadro.js';
import { avisosDoCortex } from './comandos.js';
import { visitanteAtivo, renovarVisitante, rotaLiberadaParaVisitante, FERRAMENTAS_DO_VISITANTE, INSTRUCAO_VISITANTE } from './visitante.js';
import { rotaDespertador } from './despertador.js';
import { rotasFinanceiro, entenderLancamento } from './financeiro.js';
import { rotasTreinos, treinoDireto } from './treinos.js';
import { rotaCopia } from './copia.js';
import { rotaVisao, pedidoDeVisao } from './visao.js';
import { casaConfigurada, listarAparelhos, comandar, fraseDoComando, entenderPedidoDeCasa, acharAparelhos, ErroCasa, listarControles, comandarQualquer, entenderPedidoDeControle } from './casa.js';
import { listarCenas, salvarCena, apagarCena, rodarCena, acharCena, entenderPedidoDeCena, situacaoPresenca, ajustarPresenca } from './cenas.js';
import { dadosDoDiaADia, marcarData, resolverData, reabrirData, apagarData, criarHabito, marcarHabito, apagarHabito, apagarCardapio, confirmarVez, historicoDasVezes, diaADiaDireto } from './dia-a-dia.js';
import { previsao, entenderPerguntaDoTempo, fraseDoTempo } from './quadro.js';
import { listarRotinas, criarRotina, pausarRotina, excluirRotina, dispararRotina } from './rotinas.js';
import { agendaConfigurada, urlParaConectar, voltaDoGoogle, estadoDaAgenda, desconectar, eventosDaAgenda, ErroAgenda } from './agenda.js';

const MAX_TEXTO = 20000;         // caracteres por mensagem
const MAX_HISTORICO = 30;        // falas enviadas ao modelo (o plano gratis tem limite por minuto)

export async function rotas({ request, env, data, u, partes, metodo, json, waitUntil }) {
  const [rota, id, sub] = partes;

  if (rota === 'ping' && metodo === 'GET') return json({ ok: true, projeto: 'jean' });

  // 20/12: modo visitante (visitante.js) - outra pessoa no tablet: so conversar. A lista de
  // conversas vem vazia (a tela nao quebra) e o resto responde 423 ate o dono liberar.
  if (!rotaLiberadaParaVisitante(rota, id, sub, metodo)) {
    const vis = await visitanteAtivo(env);
    if (vis) {
      if (rota === 'conversas' && !id && metodo === 'GET') return json({ conversas: [], visitante: true });
      return json({ erro: 'Modo visitante: a Jean percebeu que outra pessoa está usando e fechou esta parte. O Matheus libera pelo Telegram ("Sou eu, pode sair") ou ela volta sozinha em até 30 min.', visitante: true }, 423);
    }
  }

  if (rota === 'conversas' && !id && metodo === 'GET') {
    const q = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 100);
    // Conversa rapida (so lembrete) nao aparece e some depois de 24 h (17/12, pedido do dono).
    await apagarRapidasVelhas(env, u.id);
    const base = 'SELECT c.id, c.titulo, c.fixada, c.atualizada_em FROM jean_conversas c WHERE c.usuario_id = ?1 AND c.rapida = 0';
    const ordem = ' ORDER BY c.fixada DESC, c.atualizada_em DESC LIMIT 200';
    if (!q) return json({ conversas: await db(env).all(base + ordem, u.id) });
    const termo = '%' + q.replace(/[%_\\]/g, (c) => '\\' + c) + '%';
    const filtro = ` AND (c.titulo LIKE ?2 ESCAPE '\\' OR EXISTS (SELECT 1 FROM jean_mensagens m
      WHERE m.conversa_id = c.id AND m.conteudo LIKE ?2 ESCAPE '\\'))`;
    return json({ conversas: await db(env).all(base + filtro + ordem, u.id, termo) });
  }

  if (rota === 'conversas' && id) {
    const conversa = await db(env).first(
      'SELECT id, titulo, fixada, rapida, criada_em, atualizada_em FROM jean_conversas WHERE id = ? AND usuario_id = ?',
      Number(id), u.id,
    );
    if (!conversa) return json({ erro: 'conversa não encontrada' }, 404);

    if (metodo === 'GET') {
      const mensagens = await db(env).all(
        'SELECT id, papel, conteudo, entrada, motor, extras, criada_em FROM jean_mensagens WHERE conversa_id = ? ORDER BY id',
        conversa.id,
      );
      const acoes = await db(env).all('SELECT id, ferramenta, argumentos, estado FROM jean_acoes WHERE conversa_id = ? AND usuario_id = ?', conversa.id, u.id);
      const porId = new Map(acoes.map((a) => [a.id, publica(a)]));
      for (const m of mensagens) {
        let ex = null;
        try { ex = m.extras ? JSON.parse(m.extras) : null; } catch { /* ignora */ }
        m.acoes = ((ex && ex.acoes) || []).map((id) => porId.get(id)).filter(Boolean);
        delete m.extras;
      }
      return json({ conversa, mensagens });
    }

    if (metodo === 'PATCH') {
      const corpo = await request.json().catch(() => ({}));
      const titulo = corpo.titulo !== undefined ? String(corpo.titulo).trim().slice(0, 120) : conversa.titulo;
      if (!titulo) return json({ erro: 'O título não pode ficar vazio.' }, 400);
      const fixada = corpo.fixada !== undefined ? (corpo.fixada ? 1 : 0) : conversa.fixada;
      // 20/12: "Salvar" a conversa por voz (ou rapida) = entra na lista lateral e nao some
      const rapida = corpo.salvar === true ? 0 : conversa.rapida;
      await db(env).run('UPDATE jean_conversas SET titulo = ?, fixada = ?, rapida = ? WHERE id = ?', titulo, fixada, rapida, conversa.id);
      return json({ ok: true, conversa: { ...conversa, titulo, fixada, rapida } });
    }

    if (metodo === 'DELETE') {
      await db(env).batch([
        ['DELETE FROM jean_mensagens WHERE conversa_id = ?', [conversa.id]],
        ["DELETE FROM jean_acoes WHERE conversa_id = ? AND estado = 'pendente'", [conversa.id]],
        ['DELETE FROM jean_conversas WHERE id = ?', [conversa.id]],
      ]);
      await auditar(env, {
        quem: u.email, acao: 'excluir', entidade: 'jean_conversas', entidade_id: conversa.id,
        antes: { titulo: conversa.titulo }, ip: data.ip,
      });
      return json({ ok: true });
    }
  }

  if (rota === 'mensagem' && metodo === 'POST') return await mensagem({ request, env, u, json, waitUntil });
  if (rota === 'audio' && metodo === 'POST') return await mensagemDeAudio({ request, env, u, json, waitUntil });
  if (rota === 'transcrever' && metodo === 'POST') return await soTranscrever({ request, env, json });
  if (rota === 'chamada' && metodo === 'POST') return await chamadaPeloNome({ request, env, json });
  // 19/12: o jeito de chamar aprendido na escuta vale em TODOS os aparelhos (o dono ensina no
  // PC com o headset e usa no tablet). Só palavras do ouvido (minúsculas, sem espaço), até 8.
  if (rota === 'escuta' && id === 'nomes') {
    const chave = 'escuta_nomes:' + u.id;
    if (metodo === 'GET') {
      const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chave);
      let nomes = []; try { nomes = l ? JSON.parse(l.valor) : []; } catch { nomes = []; }
      return json({ nomes: Array.isArray(nomes) ? nomes : [] });
    }
    if (metodo === 'PUT') {
      const corpo = await request.json().catch(() => ({}));
      if (!Array.isArray(corpo.nomes)) return json({ erro: 'lista inválida' }, 400);
      const nomes = [...new Set(corpo.nomes.map((w) => String(w || '').trim().toLowerCase()).filter((w) => /^[a-zà-ú]{1,20}$/.test(w)))].slice(-8);
      await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
        chave, JSON.stringify(nomes), new Date().toISOString());
      return json({ nomes });
    }
  }
  if (rota === 'falar' && metodo === 'POST') return await falar({ request, env, json });

  if (rota === 'acoes' && id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    if (!['confirmar', 'recusar', 'sempre'].includes(corpo.decisao)) return json({ erro: 'decisão inválida' }, 400);
    // 29/12: "sempre" = confirma este cartão e libera o tipo (sempre-pode.js)
    const r = corpo.decisao === 'sempre' ? await decidirSempre(env, u, data.ip, Number(id)) : await decidirAcao(env, u, data.ip, Number(id), corpo.decisao);
    return json(r.corpo, r.status);
  }

  // 29/12: Pulso › Ajustes › Privacidade e segurança (seguranca.js, sempre-pode.js)
  if (rota === 'seguranca' && !id && metodo === 'GET') return json(await dadosDeSeguranca(env, u));
  if (rota === 'sempre-pode' && id && metodo === 'DELETE') return json(await revogarSempre(env, u, String(id).slice(0, 40), data.ip));

  // 20/12: o quadro do tablet parado (quadro.js); com o modo visitante, só hora e clima
  if (rota === 'quadro' && metodo === 'GET') return json(await dadosDoQuadro(env, u, { visitante: !!(await visitanteAtivo(env)) }));
  // 30/12: dados dos painéis que surgem enquanto ela fala (visao.js)
  if (rota === 'visao' && id && metodo === 'GET') return await rotaVisao({ env, u, tipo: String(id), json });
  if (rota === 'painel' && metodo === 'GET') return json(await dadosDoPainel(env, u.id));

  if (rota === 'monitor' && !id && metodo === 'GET') return json(await dadosDoMonitor(env, u));
  if (rota === 'monitor' && !id && metodo === 'PATCH') {
    const corpo = await request.json().catch(() => ({}));
    const r = await salvarConfig(env, corpo);
    if (r.erro) return json({ erro: r.erro }, 400);
    await auditar(env, { quem: u.email, acao: 'jean-monitor-config', entidade: 'jean_config', depois: r.mudou, ip: data.ip });
    return json({ ok: true, ...r });
  }

  // 21/12: avisos simples do Cortex na tela (comandos.js), sem fala
  if (rota === 'cortex-avisos' && !id && metodo === 'GET') {
    try { return json({ avisos: await avisosDoCortex(env, u) }); }
    catch (e) { console.error('[jean/cortex-avisos]', e && e.message); return json({ avisos: [], erro: 'Cortex indisponível' }); }
  }
  // 21/12: caderno - apagar uma ideia (Pulso › Memórias, com confirmação na tela)
  if (rota === 'caderno' && id && metodo === 'DELETE') {
    if (!(await apagarIdeia(env, u, id))) return json({ erro: 'ideia não encontrada' }, 404);
    await auditar(env, { quem: u.email, acao: 'caderno-apagar', entidade: 'jean_caderno', entidade_id: Number(id), ip: data.ip });
    return json({ ok: true });
  }
  // 21/12: não perturbe (chip na tela: tocar desliga)
  if (rota === 'nao-perturbe' && !id && metodo === 'DELETE') { await desligarNaoPerturbe(env, u); return json({ ok: true }); }
  // 21/12: listas (listas.js) - Pulso › Agenda
  if (rota === 'listas') {
    if (!id && metodo === 'GET') return json({ listas: await todasAsListas(env, u) });
    if (!id && metodo === 'POST') {
      const corpo = await request.json().catch(() => ({}));
      const r = await adicionarNaLista(env, u, corpo.lista, [corpo.item]);
      if (r.erro) return json({ erro: r.erro }, 400);
      return json(r, 201);
    }
    if (id === 'limpar' && metodo === 'POST') {
      const corpo = await request.json().catch(() => ({}));
      return json(await limparMarcados(env, u, corpo.lista));
    }
    if (id && metodo === 'PATCH') {
      const corpo = await request.json().catch(() => ({}));
      return (await mudarItem(env, u, id, !!corpo.feito)) ? json({ ok: true }) : json({ erro: 'item não encontrado' }, 404);
    }
    if (id && metodo === 'DELETE') return (await apagarItem(env, u, id)) ? json({ ok: true }) : json({ erro: 'item não encontrado' }, 404);
  }
  if (rota === 'rotinas') return await rotasRotinas({ request, env, data, u, id, sub, metodo, json });
  if (rota === 'telegram') return await rotasTelegram({ request, env, data, u, id, metodo, json });
  if (rota === 'casa') return await rotasCasa({ request, env, data, u, partes, metodo, json });
  if (rota === 'dia-a-dia') return await rotasDiaADia({ request, env, data, u, partes, metodo, json });
  // 23/12: Financeiro do dono (financeiro.js; página /projetos/jean/financeiro/)
  if (rota === 'financeiro') return await rotasFinanceiro({ request, env, u, partes, metodo, json });
  if (rota === 'treinos') return await rotasTreinos({ request, env, u, partes, metodo, json });
  // 28/12: copia de seguranca (Pulso > Ajustes)
  if (rota === 'copia' && metodo === 'GET') return await rotaCopia({ request, env, u, json });
  if (rota === 'lembretes') return await rotasLembretes({ request, env, data, u, id, sub, metodo, json, waitUntil });
  if (rota === 'missoes') return await rotasMissoes({ request, env, data, u, id, sub, metodo, json });

  if (rota === 'agenda') return await rotasAgenda({ request, env, data, u, id, metodo, json });

  if (rota === 'tarefas' && id && metodo === 'PATCH') {
    const corpo = await request.json().catch(() => ({}));
    if (!['aberta', 'feita'].includes(corpo.estado)) return json({ erro: 'estado inválido' }, 400);
    const r = await db(env).run(
      'UPDATE jean_tarefas SET estado = ?, concluida_em = ? WHERE id = ? AND usuario_id = ?',
      corpo.estado, corpo.estado === 'feita' ? new Date().toISOString() : null, Number(id), u.id,
    );
    if (!r.meta.changes) return json({ erro: 'tarefa não encontrada' }, 404);
    await auditar(env, { quem: u.email, acao: 'tarefa-' + corpo.estado, entidade: 'jean_tarefas', entidade_id: Number(id), ip: data.ip });
    return json({ ok: true });
  }

  const APAGAVEIS = { tarefas: 'jean_tarefas', notas: 'jean_notas', memorias: 'jean_memorias' };
  if (APAGAVEIS[rota] && id && metodo === 'DELETE') {
    const tabela = APAGAVEIS[rota];
    const antes = await db(env).first(`SELECT * FROM ${tabela} WHERE id = ? AND usuario_id = ?`, Number(id), u.id);
    if (!antes) return json({ erro: 'não encontrado' }, 404);
    await db(env).run(`DELETE FROM ${tabela} WHERE id = ? AND usuario_id = ?`, Number(id), u.id);
    await auditar(env, { quem: u.email, acao: 'excluir', entidade: tabela, entidade_id: Number(id), antes, ip: data.ip });
    return json({ ok: true });
  }

  return json({ erro: 'rota nao encontrada', projeto: 'jean' }, 404);
}

function tituloDe(texto) {
  const t = texto.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? t.slice(0, 57).trimEnd() + '...' : t;
}

async function mensagem({ request, env, u, json, waitUntil }) {
  const corpo = await request.json().catch(() => ({}));
  const texto = String(corpo.texto || '').trim();
  const op = opcoesDaFala(corpo);
  // "Tentar de novo" depois de um erro: a fala do usuario ja esta gravada, so falta a resposta.
  if (corpo.repetir && corpo.conversa_id) return await repetir({ env, u, json, conversaId: Number(corpo.conversa_id), waitUntil, ...op });
  if (!texto) return json({ erro: 'Escreva uma mensagem.' }, 400);
  if (texto.length > MAX_TEXTO) return json({ erro: `Mensagem longa demais (máximo ${MAX_TEXTO} caracteres).` }, 400);
  const conversa = await registrarFala(env, u, Number(corpo.conversa_id) || null, op.de, texto, 'texto', null, op.temporaria);
  if (!conversa) return json({ erro: 'conversa não encontrada' }, 404);
  return responderEmStreaming({ env, u, conversa, waitUntil, ...op });
}

// de: projeto de onde a Jean foi chamada; pagina: tela aberta; voz: a resposta vai ser
// falada em voz alta (a Jean responde mais curto e sem lista/codigo).
function opcoesDaFala(o) {
  return {
    de: o.de && projetoPorSlug(String(o.de)) ? String(o.de) : null,
    pagina: o.pagina ? String(o.pagina).replace(/[\r\n]+/g, ' ').slice(0, 200) : null,
    voz: o.voz === true || o.voz === '1',
    // 20/12 (dono): conversa por voz nasce "nao salva" (rapida = 2) e a tela pergunta se salva
    temporaria: o.temporaria === true || o.temporaria === '1',
  };
}

async function registrarFala(env, u, conversaId, de, texto, entrada, extras, temporaria = false) {
  const agora = () => new Date().toISOString();
  let conversa;
  if (conversaId) {
    conversa = await db(env).first('SELECT id, titulo FROM jean_conversas WHERE id = ? AND usuario_id = ?', conversaId, u.id);
    if (!conversa) return null;
  } else {
    const r = await db(env).run(
      'INSERT INTO jean_conversas (usuario_id, titulo, projeto_slug, criada_em, atualizada_em, rapida) VALUES (?, ?, ?, ?, ?, ?)',
      u.id, tituloDe(texto), de, agora(), agora(), temporaria ? 2 : 0,
    );
    conversa = { id: r.meta.last_row_id, titulo: tituloDe(texto), nova: true, temporaria: !!temporaria };
  }
  await db(env).run(
    "INSERT INTO jean_mensagens (conversa_id, papel, conteudo, entrada, extras, criada_em) VALUES (?, 'usuario', ?, ?, ?, ?)",
    conversa.id, texto, entrada, extras ? JSON.stringify(extras) : null, agora(),
  );
  await db(env).run('UPDATE jean_conversas SET atualizada_em = ? WHERE id = ?', agora(), conversa.id);
  return conversa;
}

// Modo B (etapa 4): audio gravado. O arquivo vem CRU no corpo (regra da casa: nada de
// base64 em JSON) e os dados na URL. O Gemini ouve, transcreve e percebe o tom; a
// transcricao entra na conversa como fala do dono e o audio NAO e guardado.
const MAX_AUDIO = 8 * 1024 * 1024;
const MIMES_AUDIO = { 'audio/webm': 'audio/webm', 'audio/ogg': 'audio/ogg', 'audio/mp4': 'audio/m4a', 'audio/m4a': 'audio/m4a', 'audio/x-m4a': 'audio/m4a', 'audio/aac': 'audio/aac', 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mp3', 'audio/wav': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/flac': 'audio/flac', 'audio/opus': 'audio/opus' };

async function mensagemDeAudio({ request, env, u, json, waitUntil }) {
  const url = new URL(request.url);
  const op = opcoesDaFala(Object.fromEntries(url.searchParams));
  const tipo = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const mime = MIMES_AUDIO[tipo];
  if (!mime) return json({ erro: `Formato de áudio não aceito (${tipo || 'desconhecido'}).` }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) return json({ erro: 'O áudio chegou vazio. Grave de novo.' }, 400);
  if (bytes.length > MAX_AUDIO) return json({ erro: 'Áudio grande demais (máximo de uns 8 MB, perto de 10 minutos).' }, 413);

  let ouvido;
  try {
    ouvido = await transcrever(env, bytes, mime, ['Jean', 'Lab Hub', 'Pulso', ...todosOsProjetos().map((p) => p.titulo)]);
    await contar(env, 'gemini_transcricao');
  } catch (e) {
    const msg = e instanceof ErroMotor ? e.message : 'Não foi possível ouvir o áudio agora. Tente de novo.';
    await anotarErro(env, 'transcrição', msg, e);
    return json({ erro: msg }, 502);
  }
  if (!ouvido.transcricao) return json({ erro: 'Não consegui entender o áudio. Fale mais perto do microfone e tente de novo.' }, 422);

  const conversa = await registrarFala(env, u, Number(url.searchParams.get('conversa_id')) || null, op.de,
    ouvido.transcricao.slice(0, MAX_TEXTO), 'audio', { tom: ouvido.tom || null, segundos: Number(url.searchParams.get('segundos')) || null }, op.temporaria);
  if (!conversa) return json({ erro: 'conversa não encontrada' }, 404);
  return responderEmStreaming({ env, u, conversa, waitUntil, ...op, ouvido });
}

// Ditado pelo Gemini (19/12): o ditado do navegador usa sempre o microfone padrao e, no
// tablet, nao captava. A tela grava com o microfone escolhido e recebe so o TEXTO para pôr
// na caixa (a pessoa revisa e envia). Nada e gravado aqui, nem o audio nem o texto.
async function soTranscrever({ request, env, json }) {
  const tipo = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const mime = MIMES_AUDIO[tipo];
  if (!mime) return json({ erro: `Formato de áudio não aceito (${tipo || 'desconhecido'}).` }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) return json({ erro: 'O áudio chegou vazio. Fale de novo.' }, 400);
  if (bytes.length > MAX_AUDIO) return json({ erro: 'Ditado longo demais.' }, 413);
  try {
    const ouvido = await transcrever(env, bytes, mime, ['Jean', 'Lab Hub', 'Pulso', ...todosOsProjetos().map((p) => p.titulo)]);
    await contar(env, 'gemini_transcricao');
    if (!ouvido.transcricao) return json({ erro: 'Não entendi o que foi falado. Fale mais perto do microfone.' }, 422);
    return json({ texto: ouvido.transcricao.slice(0, MAX_TEXTO) });
  } catch (e) {
    const msg = e instanceof ErroMotor ? e.message : 'Não foi possível transcrever agora. Tente de novo.';
    await anotarErro(env, 'ditado', msg, e);
    return json({ erro: msg }, 502);
  }
}

// Modo escuta (17/12): o tablet ouviu o nome sozinho (ouvido local, escuta.js) e manda o
// trecho. Segunda trava contra alarme falso: so devolve o pedido se o Gemini TAMBEM ouviu
// o nome. Nada e gravado aqui: a tela envia o pedido como mensagem normal (e ai valem o
// lembrete direto, as ferramentas etc.). ?seguinte=1: a Jean ja tinha dito "Pode falar".
// 19/12: + grafias que o Gemini usa para "Djin" (o dono chamava e era descartado)
const NOME_NA_FALA = /(^|[^\p{L}])(jean|djin|djim|dji|gin|jin|jim|gim|tim|tin|din|dim|gene|dean|jeans?|jinn|jeen|dian)(?![\p{L}])/iu;
const NOME_NO_COMECO = /^[\s\p{P}]*((ei|oi|ô|olá|ola|ah)[\s,]+)?(jean|djin|djim|dji|gin|jin|jim|gim|tim|tin|din|dim|gene|dean|jeans?|jinn|jeen|dian)(?![\p{L}])[\s\p{P}]*/iu;
const MAX_CHAMADA = 2 * 1024 * 1024; // 16 kHz mono: uns 60 s

// 19/12: o "Djin" do dono vira "gim", "tim" ou "din" no ouvido do aparelho. Ela tambem atende
// por Sexta-Feira e Trinity, SO PARA CHAMAR (dono): continua sendo a Jean. Testados no ouvido
// (12/12, sem alarme falso em 23 min de audiolivro). Grafias que o Gemini pode usar:
const OUTROS_NOMES = ['Sexta-Feira', 'Trinity'];
const OUTROS_RE = 'sexta[-\\s]*feira|trinit[yi]|trindade';
const CHAMADA_NA_FALA = new RegExp(NOME_NA_FALA.source.replace(')(?!', '|' + OUTROS_RE + ')(?!'), 'iu');
const CHAMADA_NO_COMECO = new RegExp(NOME_NO_COMECO.source.replace(')(?!', '|' + OUTROS_RE + ')(?!'), 'iu');

async function chamadaPeloNome({ request, env, json }) {
  const url = new URL(request.url);
  const tipo = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const mime = MIMES_AUDIO[tipo];
  if (!mime) return json({ erro: `Formato de áudio não aceito (${tipo || 'desconhecido'}).` }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_CHAMADA) return json({ erro: 'Trecho de áudio vazio ou grande demais.' }, 400);
  const seguinte = url.searchParams.get('seguinte') === '1';
  let texto;
  try {
    if (env.JEAN_SIMULADO === '1' && url.searchParams.has('simular')) texto = url.searchParams.get('simular');
    else {
      texto = (await transcrever(env, bytes, mime, ['Jean', 'Lab Hub', 'Pulso', ...todosOsProjetos().map((p) => p.titulo)], { chamada: !seguinte, outrosNomes: OUTROS_NOMES })).transcricao;
      await contar(env, 'gemini_transcricao');
    }
  } catch (e) {
    const msg = e instanceof ErroMotor ? e.message : 'Não foi possível ouvir o áudio agora.';
    await anotarErro(env, 'escuta', msg, e);
    return json({ erro: msg }, 502);
  }
  texto = String(texto || '').trim();
  if (!seguinte && !CHAMADA_NA_FALA.test(texto)) {
    await contar(env, 'escuta_descartada');
    return json({ ignorado: true, texto: texto.slice(0, 200) });
  }
  // 21/12: continuação (a Jean ficou ouvindo depois de responder). Barulho que o Gemini
  // transcreve como "[música]" ou nada: volta a esperar o nome, sem responder.
  if (url.searchParams.get('continuacao') === '1' && !texto.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/[\p{P}\s]/gu, '')) {
    return json({ ignorado: true, continuacao: true, texto: texto.slice(0, 200) });
  }
  await contar(env, 'escuta_chamadas');
  const pedido = texto.replace(CHAMADA_NO_COMECO, '').trim();
  return json({ texto, pedido: pedido.slice(0, MAX_TEXTO), so_nome: !pedido.replace(/[\p{P}\s]/gu, '') });
}

// ------------------------------------------------------------------ Rotinas (18/12)
async function rotasRotinas({ request, env, data, u, id, sub, metodo, json }) {
  if (!id && metodo === 'GET') return json({ rotinas: await listarRotinas(env, u), vezes: await historicoDasVezes(env, u) });
  if (!id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const r = await criarRotina(env, u, corpo);
    if (r.erro) return json({ erro: r.erro }, 400);
    await auditar(env, { quem: u.email, acao: 'rotina-criar', entidade: 'jean_rotinas', entidade_id: r.id, depois: r, ip: data.ip });
    return json({ ok: true, rotina: r }, 201);
  }
  if (id && sub === 'disparar' && metodo === 'POST') return json(await dispararRotina(env, u, id, nomeBonito(u.nome)));
  if (id && !sub && metodo === 'PATCH') {
    const corpo = await request.json().catch(() => ({}));
    const r = await pausarRotina(env, u, id, !!corpo.ativa);
    if (!r) return json({ erro: 'rotina não encontrada' }, 404);
    await auditar(env, { quem: u.email, acao: corpo.ativa ? 'rotina-retomar' : 'rotina-pausar', entidade: 'jean_rotinas', entidade_id: r.id, ip: data.ip });
    return json({ ok: true, rotina: r });
  }
  if (id && !sub && metodo === 'DELETE') {
    const r = await excluirRotina(env, u, id);
    if (!r) return json({ erro: 'rotina não encontrada' }, 404);
    await auditar(env, { quem: u.email, acao: 'excluir', entidade: 'jean_rotinas', entidade_id: r.id, antes: r, ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'rota nao encontrada' }, 404);
}

// ------------------------------------------------------------------ Telegram (17/12)
// Rotas de maquina: o Telegram chama sem sessao (a porta unica so encaminha; quem confere a
// senha e telegram.js).
function falaDoTelegram() {
  return {
    registrarFala, responderEmStreaming, decidirAcao, decidirSempre, contar, anotarErro, registrarEvento,
    transcrever: (e, bytes, mime) => transcrever(e, bytes, mime, ['Jean', 'Lab Hub', 'Pulso', ...todosOsProjetos().map((p) => p.titulo)]),
    verImagem,
  };
}

export async function maquina({ request, env, partes, metodo, json }) {
  if (partes[0] === 'telegram' && metodo === 'POST') {
    return Telegram.webhook({ request, env, json }, falaDoTelegram());
  }
  // o despertador também entrega a resposta do Telegram que o Gemini sobrecarregado deixou (23/12)
  if (partes[0] === 'despertador' && (metodo === 'POST' || metodo === 'GET')) return rotaDespertador({ request, env, json, metodo }, falaDoTelegram());
  return json({ erro: 'rota nao encontrada' }, 404);
}

// A casa (19/12, casa.js): lista e botoes do Pulso.
async function rotasCasa({ request, env, data, u, partes, metodo, json }) {
  const [, sub, id, acao] = partes;
  const corpo = metodo === 'GET' || metodo === 'DELETE' ? {} : await request.json().catch(() => ({}));
  const aud = (a, extra) => auditar(env, { quem: u.email, acao: a, entidade: 'casa', ip: data.ip, ...extra });
  try {
    if (!sub && metodo === 'GET') {
      const [cenas, presenca] = await Promise.all([listarCenas(env, u), situacaoPresenca(env, u)]);
      if (!casaConfigurada(env)) return json({ configurada: false, aparelhos: [], controles: [], cenas, presenca });
      try {
        const aparelhos = await listarAparelhos(env);
        const controles = await listarControles(env, { aparelhos, forcar: new URL(request.url).searchParams.has('atualizar') }).catch(() => []);
        return json({ configurada: true, aparelhos, controles, cenas, presenca });
      } catch (e) { if (e instanceof ErroCasa) return json({ configurada: true, aparelhos: [], controles: [], cenas, presenca, erro: e.message }); throw e; }
    }
    if (!sub && metodo === 'POST') {
      const pedido = { aparelho: String(corpo.aparelho || '').slice(0, 80), acao: String(corpo.acao || '').slice(0, 20), valor: String(corpo.valor || '').slice(0, 30) };
      if (!pedido.aparelho || !pedido.acao) return json({ erro: 'aparelho e acao são obrigatórios' }, 400);
      const r = await comandarQualquer(env, pedido);
      await aud('jean-casa', { depois: { ...pedido, feitos: r.feitos, falhas: r.falhas } });
      return json(r);
    }
    // 28/12: cenas e presença (cenas.js)
    if (sub === 'cenas') {
      if (!id && metodo === 'POST') {
        const r = await salvarCena(env, u, corpo);
        if (r.erro) return json({ erro: r.erro }, 400);
        await aud('jean-cena-salvar', { entidade: 'jean_cenas', entidade_id: r.id, depois: r });
        return json(r, 201);
      }
      if (id && !acao && metodo === 'PUT') {
        const r = await salvarCena(env, u, { ...corpo, id });
        if (r.erro) return json({ erro: r.erro }, 400);
        await aud('jean-cena-salvar', { entidade: 'jean_cenas', entidade_id: r.id, depois: r });
        return json(r);
      }
      if (id && !acao && metodo === 'DELETE') {
        const r = await apagarCena(env, u, id);
        if (!r) return json({ erro: 'cena não encontrada' }, 404);
        await aud('excluir', { entidade: 'jean_cenas', entidade_id: r.id, antes: r });
        return json({ ok: true });
      }
      if (id && acao === 'rodar' && metodo === 'POST') {
        const c = (await listarCenas(env, u)).find((x) => x.id === Number(id));
        if (!c) return json({ erro: 'cena não encontrada' }, 404);
        const r = await rodarCena(env, u, c);
        if (r.erro) return json({ erro: r.erro }, 409);
        await aud('jean-cena-rodar', { entidade: 'jean_cenas', entidade_id: c.id, depois: { feitos: r.feitos, falhas: r.falhas } });
        return json(r);
      }
    }
    if (sub === 'presenca' && metodo === 'PATCH') {
      const r = await ajustarPresenca(env, u, corpo);
      if (r.erro) return json({ erro: r.erro }, 400);
      await aud('jean-presenca', { entidade: 'jean_config', depois: { cena_chegar: r.cena_chegar, cena_sair: r.cena_sair, avisar: r.avisar, esquecer_casa: !!corpo.esquecer_casa } });
      return json(r);
    }
  } catch (e) { if (e instanceof ErroCasa) return json({ erro: e.message }, e.status || 502); throw e; }
  return json({ erro: 'rota nao encontrada' }, 404);
}

// 28/12: Dia a dia (dia-a-dia.js) - datas, hábitos, cardápio e o "Feito" da rotina que insiste.
async function rotasDiaADia({ request, env, data, u, partes, metodo, json }) {
  const [, sub, id, acao] = partes;
  const corpo = metodo === 'GET' || metodo === 'DELETE' ? {} : await request.json().catch(() => ({}));
  const aud = (a, entidade, entidadeId, extra) => auditar(env, { quem: u.email, acao: a, entidade, entidade_id: entidadeId, ip: data.ip, ...extra });
  if (!sub && metodo === 'GET') return json(await dadosDoDiaADia(env, u));
  if (sub === 'datas') {
    if (!id && metodo === 'POST') {
      const r = await marcarData(env, u, corpo);
      if (r.erro) return json({ erro: r.erro.charAt(0).toUpperCase() + r.erro.slice(1) + '.' }, 400);
      await aud('data-marcar', 'jean_datas', r.id, { depois: r });
      return json(r, 201);
    }
    if (id && acao === 'resolver' && metodo === 'POST') {
      const r = await resolverData(env, u, id);
      if (!r) return json({ erro: 'Data não encontrada ou já resolvida.' }, 404);
      await aud('data-resolver', 'jean_datas', Number(id), { depois: { proxima: r.proxima || null } });
      return json({ ok: true, proxima: r.proxima || null });
    }
    if (id && acao === 'reabrir' && metodo === 'POST') {
      if (!(await reabrirData(env, u, id))) return json({ erro: 'Data não encontrada.' }, 404);
      await aud('data-reabrir', 'jean_datas', Number(id));
      return json({ ok: true });
    }
    if (id && !acao && metodo === 'DELETE') {
      const r = await apagarData(env, u, id);
      if (!r) return json({ erro: 'Data não encontrada.' }, 404);
      await aud('excluir', 'jean_datas', r.id, { antes: r });
      return json({ ok: true });
    }
  }
  if (sub === 'habitos') {
    if (!id && metodo === 'POST') {
      const r = await criarHabito(env, u, corpo);
      if (r.erro) return json({ erro: r.erro.charAt(0).toUpperCase() + r.erro.slice(1) + '.' }, 400);
      await aud('habito-criar', 'jean_habitos', r.id, { depois: r });
      return json(r, 201);
    }
    if (id && acao === 'dia' && metodo === 'PUT') {
      const r = await marcarHabito(env, u, { habito: id, dia: corpo.dia, marcado: corpo.marcado !== false });
      if (r.erro) return json({ erro: r.erro }, 400);
      return json(r);
    }
    if (id && !acao && metodo === 'DELETE') {
      const r = await apagarHabito(env, u, id);
      if (!r) return json({ erro: 'Hábito não encontrado.' }, 404);
      await aud('excluir', 'jean_habitos', r.id, { antes: r });
      return json({ ok: true });
    }
  }
  if (sub === 'cardapio' && !id && metodo === 'DELETE') {
    await apagarCardapio(env, u);
    await aud('cardapio-apagar', 'jean_config', null);
    return json({ ok: true });
  }
  if (sub === 'vez' && id && metodo === 'POST') {
    const v = await confirmarVez(env, u, id);
    if (!v) return json({ erro: 'Não encontrado.' }, 404);
    return json({ ok: true });
  }
  return json({ erro: 'rota nao encontrada', projeto: 'jean' }, 404);
}

async function rotasTelegram({ request, env, data, u, id, metodo, json }) {
  try {
    if (!id && metodo === 'GET') return json(await Telegram.situacao(env));
    if (id === 'conectar' && metodo === 'POST') {
      const s = await Telegram.conectar(env, u, new URL(request.url).origin);
      await auditar(env, { quem: u.email, acao: 'jean-telegram-conectar', entidade: 'jean_config', ip: data.ip });
      return json(s);
    }
    if (!id && metodo === 'PATCH') {
      const corpo = await request.json().catch(() => ({}));
      await Telegram.mudarLembretes(env, !!corpo.avisar_lembretes);
      await auditar(env, { quem: u.email, acao: 'jean-telegram-lembretes', entidade: 'jean_config', depois: { avisar_lembretes: !!corpo.avisar_lembretes }, ip: data.ip });
      return json(await Telegram.situacao(env));
    }
    // A tela deu um aviso (agenda) e manda tambem para o Telegram (18/12). Uma vez por chave.
    if (id === 'aviso' && metodo === 'POST') {
      const corpo = await request.json().catch(() => ({}));
      const chave = String(corpo.chave || '').slice(0, 200), texto = String(corpo.texto || '').trim().slice(0, 1000);
      if (!chave || !texto) return json({ erro: 'chave e texto são obrigatórios' }, 400);
      return json({ enviado: await Telegram.avisoNoTelegram(env, u.id, 'tela:' + chave, texto) });
    }
    if (!id && metodo === 'DELETE') {
      await Telegram.desconectar(env);
      await auditar(env, { quem: u.email, acao: 'jean-telegram-desligar', entidade: 'jean_config', ip: data.ip });
      return json({ ok: true });
    }
  } catch (e) {
    if (e instanceof Telegram.ErroTelegram) return json({ erro: 'Telegram: ' + e.message }, 502);
    throw e;
  }
  return json({ erro: 'rota nao encontrada' }, 404);
}

// Modo C: a voz da Jean. Repassa o streaming do Google direto para a tela.
async function falar({ request, env, json }) {
  const corpo = await request.json().catch(() => ({}));
  const texto = limparParaVoz(String(corpo.texto || ''));
  if (!texto) return json({ erro: 'nada para falar' }, 400);
  if (env.JEAN_SIMULADO === '1') return json({ erro: 'modo simulado: use a voz do navegador', reserva: true }, 503);
  try {
    const { resposta, modelo, reserva } = await vozDoGemini(env, texto);
    await contar(env, 'gemini_voz');
    if (reserva) await contar(env, 'voz_reserva');
    return new Response(resposta.body, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-jean-voz': modelo, ...(reserva ? { 'x-jean-voz-reserva': '1' } : {}) },
    });
  } catch (e) {
    await anotarErro(env, 'voz', (e instanceof ErroMotor ? e.message : 'A voz do Gemini não respondeu.') + ' (usou a voz do navegador)', e);
    return json({ erro: e instanceof ErroMotor ? e.message : 'A voz do Gemini não respondeu.', reserva: true }, e && e.status === 429 ? 429 : 502);
  }
}

// Segunda limpeza (a tela ja limpa): nada de simbolo de Markdown ou endereco sendo lido.
function limparParaVoz(t) {
  return t
    .replace(/```[\s\S]*?```/g, ' Enviei o código na tela. ')
    .replace(/https?:\/\/\S+/g, 'o link na tela')
    .replace(/[*_#`>|~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 5000);
}

async function repetir({ env, u, json, conversaId, waitUntil, de, pagina, voz }) {
  const conversa = await db(env).first('SELECT id, titulo FROM jean_conversas WHERE id = ? AND usuario_id = ?', conversaId, u.id);
  if (!conversa) return json({ erro: 'conversa não encontrada' }, 404);
  const ultima = await db(env).first('SELECT papel FROM jean_mensagens WHERE conversa_id = ? ORDER BY id DESC LIMIT 1', conversa.id);
  if (!ultima || ultima.papel !== 'usuario') return json({ erro: 'Não há pergunta sem resposta nesta conversa.' }, 409);
  return responderEmStreaming({ env, u, conversa, waitUntil, de, pagina, voz });
}

function responderEmStreaming({ env, u, conversa, waitUntil, de, pagina, voz, ouvido, temporaria = false }) {
  const agora = () => new Date().toISOString();
  const sistemaBase = instrucaoDeSistema({
    nomeDono: nomeBonito(u.nome),
    hoje: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }) +
      ', ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) + ' (horário de Brasília)',
  });

  const { readable, writable } = new TransformStream();
  const escritor = writable.getWriter();
  const enc = new TextEncoder();
  // A escrita NAO e aguardada: se a tela fechou e ninguem le, esperar a escrita trava o
  // trabalho para sempre e a resposta nao e gravada (visto no teste de 13/11). Quando a
  // tela cancela a leitura ("Parar" ou aba fechada), o fluxo da erro e clienteFoi liga.
  let clienteFoi = false;
  escritor.closed.catch(() => { clienteFoi = true; });
  const enviar = async (obj) => {
    if (clienteFoi) return;
    escritor.write(enc.encode('data: ' + JSON.stringify(obj) + '\n\n')).catch(() => { clienteFoi = true; });
  };

  // Sinal de vida a cada 15 s enquanto o modelo pensa: conexao parada e cortada no caminho.
  const pulso = setInterval(() => {
    if (!clienteFoi) escritor.write(enc.encode(': pulso\n\n')).catch(() => { clienteFoi = true; });
  }, 15000);
  const trabalho = (async () => {
    let resposta = '', fim = null, erro = null, erroOriginal = null, visitante = false;
    const acoes = [], feitas = [];
    // Tempos de cada etapa (14/11: "esta demorando mais que o normal"), mostrados na tela.
    const inicioResposta = Date.now();
    let primeiraPalavra = 0;
    await enviar({ tipo: 'conversa', id: conversa.id, titulo: conversa.titulo, nova: !!conversa.nova, nao_salva: !!conversa.temporaria });
    if (ouvido) await enviar({ tipo: 'transcricao', texto: ouvido.transcricao, tom: ouvido.tom || null });
    try {
      // Ultimas falas, em ordem. O modelo exige comecar pelo usuario.
      const falas = (await db(env).all(
        'SELECT papel, conteudo FROM jean_mensagens WHERE conversa_id = ? ORDER BY id DESC LIMIT ?',
        conversa.id, MAX_HISTORICO,
      )).reverse();
      while (falas.length && falas[0].papel !== 'usuario') falas.shift();
      // Pedido simples de lembrete ("me lembre de X às 11h"): resolvido aqui, sem o Gemini
      // (17/12: pelo Gemini o pedido do dono não virou lembrete e a resposta veio vazia).
      const textoDono = falas.length ? falas[falas.length - 1].conteudo : '';
      // 19/12: "liga a fita", "deixa a fita em azul": a casa também sem o Gemini.
      // 20/12: modo visitante - sem memórias nem retrato dos projetos no contexto, e só as
      // ferramentas do visitante. Telegram é sempre o dono (chat pareado).
      const pelaTela = !String(pagina || '').startsWith('Telegram');
      visitante = pelaTela && !!(await visitanteAtivo(env));
      if (visitante) await renovarVisitante(env);
      // (com o modo visitante ligado, nada de comando direto: casa e lembrete são do dono)
      // 29/12 (escudo): fala com texto de fora (foto, encaminhada) não vira comando direto
      const direto = (visitante || falaTrazDeFora(textoDono)) ? null : (pelaTela && pedidoDeVisao(textoDono)) || (await casaDireta(env, u, textoDono)) || await tempoDireto(env, textoDono) || await treinoDireto(env, u, textoDono).catch(() => null) || await diaADiaDireto(env, u, textoDono).catch(() => null) || await lembreteDireto(env, u, conversa.id, textoDono) || await timerDireto(env, u, conversa.id, textoDono) || await listaDireta(env, u, textoDono) || await cadernoDireto(env, u, textoDono) || await financeiroDireto(env, u, conversa.id, textoDono);
      if (direto) {
        resposta = direto.resposta;
        fim = { motor: 'comando direto', ferramentas: [direto.ferramenta || 'criar_lembrete'] };
        primeiraPalavra = Date.now() - inicioResposta;
        await enviar({ tipo: 'texto', t: resposta });
        if (direto.acao) { acoes.push(direto.acao.id); await enviar({ tipo: 'acao', acao: direto.acao }); }
        throw PULAR;
      }
      // Fala que veio por audio: a Jean sabe disso e do tom percebido (so neste turno).
      if (ouvido && falas.length) {
        const ult = falas[falas.length - 1];
        ult.conteudo += `\n\n[Mensagem enviada por áudio${ouvido.tom ? '. Tom percebido na voz: ' + ouvido.tom : ''}.]`;
      }
      let sistema = sistemaBase + '\n\n' + (visitante ? INSTRUCAO_VISITANTE + '\n\nProjetos do Lab Hub (só os nomes): ' + todosOsProjetos().map((p) => p.titulo).join(', ') + '.' : await contextoParaJean(env, u.id, de, pagina));
      const missoes = visitante ? '' : await missoesParaContexto(env, u.id);
      if (missoes) sistema += '\n\n' + missoes;
      if (voz) sistema += '\n\n## Esta resposta vai ser FALADA em voz alta\nResponda como numa conversa falada: curto (até umas 4 frases), sem listas longas, sem tabela e sem código, a menos que o dono peça. Se precisar de código ou lista longa, diga que deixou na tela.';
      // 29/12 (escudo.js): a fala do dono já traz texto de fora (foto, encaminhada)? Então o
      // que age na hora vira cartão nesta resposta. Frase com cara de ordem vai ao Monitor.
      const deFora = falaTrazDeFora(textoDono);
      const turno = { deFora: !!deFora };
      if (deFora) { const trecho = acharOrdemEscondida(textoDono.slice(textoDono.indexOf('['))); if (trecho) await anotarSuspeito(env, deFora === 'foto' ? 'foto do Telegram' : 'mensagem encaminhada', trecho); }
      // se a Jean ligar o modo visitante no meio da resposta, o resto dela já segue as travas
      const exec = async (nome, args) => {
        // 29/12 (ideia 5): a tela mostra o passo ("Olhando a agenda...") enquanto a Jean trabalha
        await enviar({ tipo: 'passo', ferramenta: nome, texto: textoDoPasso(nome) });
        const r = await executar(env, u, conversa.id, nome, args, null, { visitante: visitante && pelaTela, turno });
        if (nome === 'modo_visitante' && pelaTela) visitante = true;
        feitas.push({ nome, resposta: r.resposta }); return r;
      };
      const ferramentasDaVez = visitante ? declaracoes().filter((d) => FERRAMENTAS_DO_VISITANTE.includes(d.name)) : declaracoes().filter((d) => pelaTela || d.name !== 'modo_visitante');
      for await (const p of responder(env, { sistema, historico: falas, ferramentas: ferramentasDaVez, executar: exec, propostas: PROPOSTAS, pensamento: voz ? (env.JEAN_PENSAMENTO_VOZ || 'MINIMAL') : null })) {
        if (p.fim) { fim = p; break; }
        if (p.texto && !primeiraPalavra) primeiraPalavra = Date.now() - inicioResposta;
        if (p.acao) { acoes.push(p.acao.id); await enviar({ tipo: 'acao', acao: p.acao }); continue; }
        resposta += p.texto;
        await enviar({ tipo: 'texto', t: p.texto });
        if (clienteFoi) break; // apertou "Parar" ou fechou a tela: nao gasta cota a toa
      }
    } catch (e) {
      if (e !== PULAR) {
        erroOriginal = e;
        erro = e instanceof ErroMotor ? e.message : 'Não foi possível falar com o Gemini agora. Tente de novo.';
        if (!(e instanceof ErroMotor)) console.error('[jean/mensagem]', e && e.message);
      }
    }
    if (fim && fim.motor === 'comando direto') await contar(env, 'comandos_diretos');
    else if (fim) await contar(env, 'gemini_conversa', fim.rodadas || 1);
    if (erro) await anotarErro(env, 'conversa', erro, erroOriginal);
    // O Gemini às vezes usa a ferramenta e termina SEM escrever nada (17/12: o dono ficou sem
    // retorno). A resposta é montada pelo que as ferramentas fizeram.
    if (!erro && !resposta.trim() && !acoes.length && fim) {
      resposta = respostaDeReserva(feitas);
      await enviar({ tipo: 'texto', t: resposta });
    }
    // Grava o que chegou, mesmo que a pessoa tenha fechado a tela no meio.
    let mensagemId = null;
    if (resposta.trim() || acoes.length) {
      const extras = (acoes.length || fim?.ferramentas?.length) ? JSON.stringify({ acoes, ferramentas: fim?.ferramentas || [] }) : null;
      const r = await db(env).run(
        `INSERT INTO jean_mensagens (conversa_id, papel, conteudo, entrada, extras, motor, tokens_entrada, tokens_saida, criada_em)
         VALUES (?, 'jean', ?, 'texto', ?, ?, ?, ?, ?)`,
        conversa.id, resposta.trim() ? resposta : '(proposta abaixo)', extras, fim?.motor || null, fim?.entrada ?? null, fim?.saida ?? null, agora(),
      );
      mensagemId = r.meta.last_row_id;
      await db(env).run('UPDATE jean_conversas SET atualizada_em = ? WHERE id = ?', agora(), conversa.id);
    }
    // Conversa rapida: nasceu so para lembrete (criar/ver/cancelar) -> fora da lista lateral.
    // Se continuar com outro assunto, volta a ser conversa normal.
    let rapida = null;
    if (!erro && fim) {
      const soLembrete = (fim.ferramentas || []).length > 0 && fim.ferramentas.every((n) => FERRAMENTAS_RAPIDAS.includes(n)) && !acoes.length;
      if (conversa.nova && soLembrete) {
        await db(env).run('UPDATE jean_conversas SET rapida = 1 WHERE id = ?', conversa.id); rapida = true;
      } else if (!conversa.nova && !soLembrete) {
        // conversa por voz que começou num lembrete e seguiu: volta a "não salva", não a salva
        const r = await db(env).run('UPDATE jean_conversas SET rapida = ? WHERE id = ? AND rapida = 1', temporaria ? 2 : 0, conversa.id);
        if (r.meta.changes) rapida = false;
      }
    }
    const linha = await db(env).first('SELECT rapida FROM jean_conversas WHERE id = ?', conversa.id);
    // passageiro: o Telegram guarda o pedido e tenta de novo pelo despertador (23/12)
    if (erro) await enviar({ tipo: 'erro', erro, passageiro: !!(erroOriginal && erroOriginal.passageiro) });
    else await enviar({
      tipo: 'fim', mensagem_id: mensagemId, motor: fim?.motor || null, rapida, nao_salva: !!linha && linha.rapida === 2, visitante,
      tempos: { transcricao: ouvido?.ms ?? null, primeira_palavra: primeiraPalavra || null, resposta: Date.now() - inicioResposta, ferramentas: fim?.ferramentas || [] },
    });
    escritor.close().catch(() => { /* cliente ja saiu */ });
  })();
  trabalho.finally(() => clearInterval(pulso)).catch(() => {});
  if (waitUntil) waitUntil(trabalho);

  return new Response(readable, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' },
  });
}

const FERRAMENTAS_RAPIDAS = ['criar_lembrete', 'listar_lembretes', 'cancelar_lembrete', 'casa_comando'];

// 29/12 (ideia 5): o que a tela mostra enquanto a Jean usa cada ferramenta.
const PASSOS = [
  [/^pesquisar_na_internet$/, 'Pesquisando na internet'], [/^(ver_agenda|criar_evento|mudar_evento|desmarcar_evento)$/, 'Olhando a agenda'],
  [/^resumo_do_dia$/, 'Montando o resumo do dia'], [/^resumo_da_semana$/, 'Montando o resumo da semana'],
  [/^(buscar_conversas|ler_conversa)$/, 'Procurando nas conversas antigas'], [/^(ler_ficha|listar_pendencias)$/, 'Lendo as fichas dos projetos'],
  [/^cortex_/, 'Consultando o Cortex'], [/^(casa_|cena_)/, 'Falando com a casa'], [/^previsao_do_tempo$/, 'Vendo a previsão do tempo'],
  [/^fin_|^financeiro_/, 'Abrindo o Financeiro'], [/^(lista_|apagar_lista)/, 'Mexendo nas listas'], [/^caderno_|^mover_ideia$/, 'Abrindo o caderno'],
  [/lembrete|timer|cronometro|rotina|perturbe/, 'Cuidando dos lembretes'], [/^(data_|habito_|cardapio_|combinar_cobranca)/, 'Abrindo o Dia a dia'],
  [/^(lembrar|esquecer)$/, 'Mexendo nas memórias'], [/^(criar_nota|criar_tarefa|concluir_tarefa|sugerir_fase)$/, 'Preparando a proposta'],
  [/^propor_missao$/, 'Planejando a missão'], [/^(treino_|exercicio_|peso_)/, 'Abrindo os treinos'],
];
function textoDoPasso(nome) { const p = PASSOS.find(([re]) => re.test(nome)); return (p ? p[1] : 'Trabalhando') + '...'; }
const PULAR = Symbol('resolvido sem o Gemini');

// Monitor (17/12): conta o uso e anota erros. Nunca derruba a resposta por causa disso.
async function contar(env, chave, n = 1) {
  try { await somarUso(env, chave, n); } catch (e) { console.error('[jean/monitor] contar', e && e.message); }
}
async function anotarErro(env, origem, msg, e) {
  try {
    if (e && e.status === 429) await somarUso(env, 'gemini_limite');
    await registrarEvento(env, 'erro', origem, msg);
  } catch (x) { console.error('[jean/monitor] erro', x && x.message); }
}

// Pedido simples para a casa: so age se o aparelho existir; senao segue para a Jean normal
// ("liga pro Joao" nao vira comando). Erro da nuvem vira resposta, para o dono saber.
async function casaDireta(env, u, texto) {
  if (!casaConfigurada(env)) return null;
  // 28/12: "modo cinema" (cena com esse nome) e TV/ar ("ar em 23 graus", "aumenta o volume")
  const nomeCena = entenderPedidoDeCena(texto);
  if (nomeCena) {
    const cena = await acharCena(env, u, nomeCena);
    if (cena) {
      const r = await rodarCena(env, u, cena);
      await auditar(env, { quem: u.email, acao: 'jean-cena-rodar', entidade: 'jean_cenas', entidade_id: cena.id, depois: { feitos: r.feitos, falhas: r.falhas } });
      return { resposta: r.frase || r.erro, ferramenta: 'casa_cena' };
    }
  }
  const ctl = entenderPedidoDeControle(texto);
  if (ctl) {
    try {
      const r = await comandarQualquer(env, ctl);
      await auditar(env, { quem: u.email, acao: 'jean-casa', entidade: 'casa', depois: { ...ctl, feitos: r.feitos, falhas: r.falhas } });
      return { resposta: r.frase, ferramenta: 'casa_comando' };
    } catch (e) {
      if (e instanceof ErroCasa && e.status === 404) return null; // não há TV/ar: a Jean normal responde
      if (e instanceof ErroCasa) return { resposta: 'Não consegui: ' + e.message + '.', ferramenta: 'casa_comando' };
      throw e;
    }
  }
  const pedido = entenderPedidoDeCasa(texto);
  if (!pedido) return null;
  try {
    if (!acharAparelhos(await listarAparelhos(env), pedido.aparelho).length) return null;
    const r = await comandar(env, pedido);
    await auditar(env, { quem: u.email, acao: 'jean-casa', entidade: 'casa', depois: { ...pedido, feitos: r.feitos, falhas: r.falhas } });
    return { resposta: fraseDoComando(pedido, r), ferramenta: 'casa_comando' };
  } catch (e) {
    if (e instanceof ErroCasa) return { resposta: 'Não consegui falar com a casa: ' + e.message + '.', ferramenta: 'casa_comando' };
    throw e;
  }
}

// 28/12 (ideia 4): previsão só quando perguntam, sem o Gemini. Falhou o serviço: a Jean normal.
async function tempoDireto(env, texto) {
  const p = entenderPerguntaDoTempo(texto);
  if (!p) return null;
  try { return { resposta: fraseDoTempo(await previsao(env), p), ferramenta: 'previsao_do_tempo' }; }
  catch { return null; }
}

async function lembreteDireto(env, u, conversaId, texto) {
  const pedido = entenderPedidoDeLembrete(texto);
  if (!pedido) return null;
  const q = calcularQuando(pedido);
  if (q.erro) return null; // deixa a Jean conversar sobre o problema
  const r = await criarLembrete(env, u, { texto: pedido.texto, quando: q.iso, conversaId });
  if (r.erro) return { resposta: `Não consegui marcar o lembrete: ${r.erro}.` };
  return {
    resposta: `Combinado: ${quandoEmTexto(r.quando)} eu te lembro de ${r.texto}.` +
      (q.ficou_para_amanha ? ' Esse horário já tinha passado hoje, então ficou para amanhã. Se era outro horário, é só me dizer.' : ''),
  };
}

// 21/12: não perturbe (lembretes.js). Mesma frase pela conversa direta e pela ferramenta.
export async function fraseNaoPerturbe(env, u, p) {
  if (p.acao === 'desligar') return (await desligarNaoPerturbe(env, u)) ? 'Pronto, voltei a avisar por voz.' : 'O não perturbe já estava desligado.';
  if (p.acao === 'ver') { const v = await naoPerturbe(env, u); return v ? `Está ligado até ${v.ate_texto}.` : 'O não perturbe está desligado.'; }
  const r = await ligarNaoPerturbe(env, u, p);
  if (r.erro) return `Não consegui: ${r.erro}.`;
  return `Combinado: fico quieta até ${r.ate_texto}. Os avisos aparecem na tela sem som e chegam no Telegram.`;
}

// 21/12 (ideia B): "timer de 15 minutos", "inicia o cronômetro" também sem o Gemini.
async function timerDireto(env, u, conversaId, texto) {
  const t = entenderPedidoDeTimer(texto);
  if (t) {
    const r = await criarTimer(env, u, { segundos: t.segundos, nome: t.nome, conversaId });
    if (r.erro) return { resposta: `Não consegui criar o timer: ${r.erro}.`, ferramenta: 'criar_timer' };
    return { resposta: `Timer${t.nome ? ' ' + t.nome : ''} de ${r.duracao} começando agora. Acaba às ${r.acaba}.`, ferramenta: 'criar_timer' };
  }
  const np = entenderPedidoDeNaoPerturbe(texto);
  if (np) return { resposta: await fraseNaoPerturbe(env, u, np), ferramenta: 'nao_perturbe' };
  const acao = entenderPedidoDeCronometro(texto);
  if (acao) return { resposta: (await cronometro(env, u, acao)).frase, ferramenta: 'cronometro' };
  return null;
}

// 21/12: "anota: ideia de..." direto no caderno (caderno.js), sem o Gemini.
async function cadernoDireto(env, u, texto) {
  const t = entenderPedidoDeCaderno(texto);
  if (!t) return null;
  const r = await anotarNoCaderno(env, u, t);
  if (r.erro) return { resposta: `Não consegui anotar: ${r.erro}.`, ferramenta: 'caderno_anotar' };
  return { resposta: `Anotei no caderno: "${r.texto}". ${r.abertas === 1 ? 'É a primeira ideia lá.' : `Agora são ${r.abertas} ideias.`} Quando quiser, peça para eu organizar o caderno.`, ferramenta: 'caderno_anotar' };
}

// 21/12 (ideia D): "põe café e leite na lista de compras" sem o Gemini.
async function listaDireta(env, u, texto) {
  const p = entenderPedidoDeLista(texto);
  if (!p) return null;
  const r = await adicionarNaLista(env, u, p.lista, p.itens);
  if (r.erro) return { resposta: `Não consegui pôr na lista: ${r.erro}.`, ferramenta: 'lista_adicionar' };
  const partes = [];
  if (r.adicionados.length) partes.push(`Coloquei ${juntar(r.adicionados)} na lista de ${r.lista}.`);
  if (r.ja_estavam.length) partes.push(`${juntar(r.ja_estavam)} já ${r.ja_estavam.length > 1 ? 'estavam' : 'estava'} lá.`);
  return { resposta: partes.join(' ') + ` Agora são ${r.total_pendentes} ite${r.total_pendentes === 1 ? 'm' : 'ns'}.`, ferramenta: 'lista_adicionar' };
}

// 23/12: "gastei 45 no mercado no MP", "a luz deu 187", "paguei a luz": o cartão do
// Financeiro sai sem o Gemini. Na dúvida (sem forma de pagamento etc.), segue para a Jean normal.
async function financeiroDireto(env, u, conversaId, texto) {
  const p = await entenderLancamento(env, u, texto).catch(() => null);
  if (!p) return null;
  if (p.aviso) return { resposta: p.aviso, ferramenta: 'financeiro_ver' }; // 28/12: assinatura já cadastrada
  const r = await executar(env, u, conversaId, p.nome, p.args);
  if (!r.acao) return null; // não fechou (item ambíguo etc.): a Jean normal pergunta
  return { resposta: 'Confere e confirme no cartão:', ferramenta: p.nome, acao: r.acao };
}

function respostaDeReserva(feitas) {
  const criado = feitas.find((f) => f.nome === 'criar_lembrete' && f.resposta && f.resposta.situacao === 'lembrete_criado');
  if (criado) return `Combinado: ${criado.resposta.quando} eu te lembro de ${criado.resposta.texto}.`;
  const falhou = feitas.find((f) => f.resposta && f.resposta.erro);
  if (falhou) return `Não consegui concluir (${falhou.nome.replace(/_/g, ' ')}: ${falhou.resposta.erro}). Pode repetir de outro jeito?`;
  return 'Não consegui escrever a resposta desta vez. Pode repetir?';
}

async function apagarRapidasVelhas(env, usuarioId) {
  const limite = new Date(Date.now() - 864e5).toISOString();
  const velhas = await db(env).all('SELECT id FROM jean_conversas WHERE usuario_id = ? AND rapida IN (1, 2) AND atualizada_em < ? LIMIT 50', usuarioId, limite);
  for (const c of velhas) {
    await db(env).run('DELETE FROM jean_mensagens WHERE conversa_id = ?', c.id);
    await db(env).run("DELETE FROM jean_acoes WHERE conversa_id = ? AND estado = 'pendente'", c.id);
    await db(env).run('DELETE FROM jean_conversas WHERE id = ? AND rapida IN (1, 2)', c.id);
  }
}

function nomeBonito(nome) {
  return String(nome || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).trim();
}

// Agenda Google (16/11/2026). Ver agenda.js.
async function rotasAgenda({ request, env, data, u, id, metodo, json }) {
  if (!id && metodo === 'GET') return json(await estadoDaAgenda(env, u));
  if (!id && metodo === 'DELETE') {
    if (!(await desconectar(env, u, data.ip))) return json({ erro: 'A agenda já não estava conectada.' }, 404);
    return json({ ok: true });
  }
  if (!agendaConfigurada(env)) return json({ erro: 'A agenda Google ainda não foi configurada no servidor.', codigo: 'sem-config' }, 503);
  if (id === 'conectar' && metodo === 'GET') return Response.redirect(await urlParaConectar(env, request, u), 302);
  if (id === 'volta' && metodo === 'GET') return await voltaDoGoogle(env, request, u, data.ip);
  if (id === 'eventos' && metodo === 'GET') {
    try {
      const dias = Number(new URL(request.url).searchParams.get('dias')) || 2;
      return json(await eventosDaAgenda(env, u, { dias }));
    } catch (e) {
      if (e instanceof ErroAgenda) return json({ erro: e.message, codigo: e.codigo }, e.status);
      throw e;
    }
  }
  return json({ erro: 'rota nao encontrada', projeto: 'jean' }, 404);
}

// Missoes (15/12/2026, opcao 1 do agente). Ver missoes.js.
async function rotasMissoes({ request, env, data, u, id, sub, metodo, json }) {
  if (!id && metodo === 'GET') return json(await listarMissoes(env, u));
  if (!id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const objetivo = String(corpo.objetivo || '').trim().slice(0, 2000);
    if (objetivo.length < 10) return json({ erro: 'Descreva a missão (pelo menos uma frase).' }, 400);
    const titulo = String(corpo.titulo || '').trim().slice(0, 80) || tituloDe(objetivo);
    const m = await criarMissao(env, u, { objetivo, titulo, projeto: corpo.projeto || null });
    await auditar(env, { quem: u.email, acao: 'missao-criar', entidade: 'jean_missoes', entidade_id: m.id, depois: { objetivo, titulo }, ip: data.ip });
    return json({ ok: true, id: m.id }, 201);
  }
  if (id === 'avancar' && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    return json(await avancarDoUsuario(env, u, corpo.missao_id || null));
  }
  if (id && (sub === 'cancelar' || sub === 'retomar') && metodo === 'POST') {
    const r = sub === 'cancelar' ? await cancelarMissao(env, u, id) : await retomarMissao(env, u, id);
    if (r.status === 200) await auditar(env, { quem: u.email, acao: 'missao-' + sub, entidade: 'jean_missoes', entidade_id: Number(id), ip: data.ip });
    return json(r.corpo, r.status);
  }
  if (id && !sub && metodo === 'DELETE') {
    const r = await excluirMissao(env, u, id);
    if (r.status === 200) await auditar(env, { quem: u.email, acao: 'excluir', entidade: 'jean_missoes', entidade_id: Number(id), antes: r.corpo.antes, ip: data.ip });
    return json({ ok: r.status === 200, erro: r.corpo.erro }, r.status);
  }
  return json({ erro: 'rota nao encontrada', projeto: 'jean' }, 404);
}

// Lembretes simples (17/12/2026). Ver lembretes.js.
async function rotasLembretes({ request, env, data, u, id, sub, metodo, json, waitUntil }) {
  if (!id && metodo === 'GET') return json({ lembretes: await listarLembretes(env, u), agora: new Date().toISOString(), nao_perturbe: await naoPerturbe(env, u) });
  if (!id && metodo === 'POST') {
    const corpo = await request.json().catch(() => ({}));
    const q = calcularQuando(corpo);
    if (q.erro) return json({ erro: q.erro.charAt(0).toUpperCase() + q.erro.slice(1) + '.' }, 400);
    const r = await criarLembrete(env, u, { texto: corpo.texto, quando: q.iso });
    if (r.erro) return json({ erro: r.erro }, 400);
    await auditar(env, { quem: u.email, acao: 'lembrete-criar', entidade: 'jean_lembretes', entidade_id: r.id, depois: r, ip: data.ip });
    return json({ ok: true, ...r, ficou_para_amanha: !!q.ficou_para_amanha }, 201);
  }
  if (id && sub === 'avisar' && metodo === 'POST') {
    const ok = await pegarParaAvisar(env, u, id);
    // 17/12: o aviso tambem vai para o Telegram do dono (se ligado), para quem saiu de perto.
    if (ok && Telegram.telegramConfigurado(env)) {
      const l = await db(env).first('SELECT texto, tipo FROM jean_lembretes WHERE id = ?', Number(id));
      const envio = Telegram.lembreteNoTelegram(env, u.id, l ? l.texto : 'lembrete', Number(id), l && l.tipo).catch((e) => anotarErro(env, 'telegram', 'Lembrete no Telegram: ' + e.message, e));
      if (waitUntil) waitUntil(envio); else await envio;
    }
    return json({ ok });
  }
  if (id && !sub && metodo === 'DELETE') {
    if (!(await cancelarLembrete(env, u, id))) return json({ erro: 'Lembrete não encontrado ou já avisado.' }, 404);
    await auditar(env, { quem: u.email, acao: 'lembrete-cancelar', entidade: 'jean_lembretes', entidade_id: Number(id), ip: data.ip });
    return json({ ok: true });
  }
  return json({ erro: 'rota nao encontrada', projeto: 'jean' }, 404);
}
