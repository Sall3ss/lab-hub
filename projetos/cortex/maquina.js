// projetos/cortex/maquina.js - rotas do AGENTE DO PC (etapa 2 do Cortex).
// Chega aqui /api/p/cortex/maquina/<resto>, SEM sessao de pessoa (ver a porta unica,
// functions/api/[[path]].js). Quem prova identidade e a chave do agente, no cabecalho
// "Authorization: Bearer cx_...", que o dono gerou na tela "PCs" (o banco so tem o hash).
//
//   POST /oi                              { versao, ferramentas, pasta } -> config do agente (+ pasta escolhida no painel)
//   POST /proxima                         pega a proxima tarefa da fila (ou { tarefa: null })
//   POST /tarefas/:id/prorrogar           { progresso? } estende o prazo (download longo)
//   POST /tarefas/:id/meta                { titulo, canal, duracao_s, capturado_ate_s?, ao_vivo? }
//   POST /tarefas/:id/live                { uuid, fonte, titulo, ao_vivo } o PC achou o video da live da Kick (18/11)
//   POST /tarefas/:id/texto?parte&total&fonte=legenda   { segmentos: [{ i, f, t }] }
//   POST /tarefas/:id/audio?parte&total&inicio          corpo = audio cru (ogg/opus) -> Groq
//   POST /tarefas/:id/roteiro            um passo do roteiro com a IA (etapa 3); resposta chega aos poucos
//   POST /tarefas/:id/quadro?corte&s     corpo = foto JPEG crua do meio do curto -> R2 + cena pelo Gemini (19/11)
//   POST /tarefas/:id/palavras           corpo = audio cru do corte baixado -> Whisper (Groq) palavra a palavra,
//                                        para o PC gravar a legenda no vertical e o .srt (19/11, agente 2.2.0)
//   POST /tarefas/:id/sinais             { de, ate, fontes, picos } picos de volume e chat da live (27/11, agente 3.1.0)
//   POST /tarefas/:id/fala?corte&ini&fim&a&la&b  corpo = audio do começo + do fim do curto -> corte colado na fala (27/11)
//   POST /tarefas/:id/concluir            { arquivo_local? }
//   POST /tarefas/:id/falhar              { erro, definitivo? }
//   POST /tarefas/:id/devolver            o dono desligou o PC no meio: volta para a fila sem contar falha
//   POST /tchau                           o PC foi desligado pelo atalho: aparece offline na hora
//   POST /youtube/registrar               { corte_id, youtube_id } envio que o PC fez mas não conseguiu
//                                        avisar na hora (registro local do PC); 24/11, agente 3.0.0
//
// O PC nunca recebe nada que nao seja dele: toda consulta filtra pelo dono da chave.
// Autoria: Claude (Opus 5.5), Lab Hub, 14/11/2026.

import { db } from '../../lib/db.js';
import { passoRoteiro, perfilDoVideo, perguntar } from './roteiro.js';
import { elencoDoVideo } from './elenco.js';
import { marcasDoVideo, presentesDe, creditos, textoTela } from './shorts.js';
import { separarVozes, telasDeAviso } from './vozes.js';
import { receberFoto, receberExtras, MAX_FOTO } from './cena.js';
import { arquivos, chaveDe, temDeposito } from '../../lib/arquivos.js';
import { textosYoutube, configYoutube, modeloDoTipo, pcDoArquivo, sonsParaPc, LUGARES_SOM } from './youtube.js';
import { correcoesDoCanal, corrigirTexto, corrigirPalavras, nomesCertos } from './correcoes.js';
import { colarNaFala, separarPartes } from './fala.js';
import { registrarUso, groqApertada } from './uso.js';

export const AGENTE_VERSAO = '3.14.0';     // muda junto com public/projetos/cortex/agente/cortex-agente.mjs
// 22/11 (dono: "bem devagar da Entrada até o Roteiro IA"): a fila do PC era por ordem de
// chegada, então um vídeo novo esperava TODOS os downloads aprovados antes (cada curto hoje é
// download + legenda + vertical + logo), e o roteiro voltava para o fim da fila depois do texto.
// Agora: o que o dono espera na tela e é curto vai antes; downloads pesados por último.
// legenda (revisão, ~1 min) > roteiro (o PC só espera a nuvem) > fotos > texto > baixar_corte.
// 24/11: envio ao YouTube (um Short de ~50 MB, rápido) entra depois do roteiro.
const PRIORIDADE = "CASE tipo WHEN 'legenda' THEN 0 WHEN 'roteiro' THEN 1 WHEN 'enviar_youtube' THEN 2 WHEN 'quadros' THEN 3 WHEN 'texto' THEN 4 ELSE 5 END";
const PRAZO_MIN = { texto: 30, baixar_corte: 60, roteiro: 20, quadros: 15, legenda: 15, enviar_youtube: 30 };
const VERSAO_YOUTUBE = [3, 0, 0];      // 24/11: envio dos Shorts ao canal (token do YouTube só no PC)
const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const VERSAO_ROTEIRO = [1, 3, 0];       // agente mais velho nao sabe fazer 'roteiro': nao recebe
const VERSAO_TRECHO = [1, 7, 0];        // 16/11: so a 1.7.0+ respeita "analisar de/ate"; a velha buscaria a live inteira
const VERSAO_VERTICAL = [2, 0, 0];      // 19/11: curto com layout vertical 9:16 (o agente velho entregaria so o horizontal)
const VERSAO_FICHA = [1, 9, 0];         // 18/11: ficha .txt de corte "sem baixar"; o agente velho BAIXARIA o video
const VERSAO_QUADROS = [2, 1, 0];
const VERSAO_LEGENDA = [2, 4, 0];      // 19/11: legenda do curto revisada no painel antes de baixar      // 19/11: foto de cada curto (cena + previa do vertical)
const VERSAO_AGENDA = [3, 8, 0];       // 11/12: envio ao YouTube agendado (publishAt)
const VERSAO_VOZES = [3, 7, 0];        // 10/12: quem fala em cada curto (áudio -> Gemini)
const VERSAO_ABERTURA = [3, 4, 0];     // 04/12: abertura automática dos longos
const VERSAO_INTEIRO = [3, 2, 0];      // 27/11: layout "Horizontal inteiro" (vídeo todo no meio do vertical)
const VERSAO_ENQUADRAMENTO = [3, 10, 0];   // 12/12: "Horizontal inteiro" com enquadramento (a velha usaria o quadro todo)
const VERSAO_FALA = [3, 1, 0];          // 27/11: o PC ouve o começo e o fim do curto (corte colado na fala)
const VERSAO_LIVE = [1, 8, 2];          // 18/11: live da Kick (link do canal, m3u8, "Puxar o resto" com "ate") so a 1.8.2+
const MAX_TENTATIVAS = 3;
const VISTO_A_CADA_MS = 60 * 1000;      // grava "visto_em" no maximo 1x por minuto (poupa escrita no D1)
const GROQ_MODELO = 'whisper-large-v3-turbo';
// 19/11 (legenda): o modelo completo erra menos palavra e tempo; o corte e curto, a cota gratis aguenta.
const GROQ_MODELO_LEGENDA = 'whisper-large-v3';
const MAX_AUDIO = 24 * 1024 * 1024;     // limite da Groq no plano gratis e 25 MB

export async function hashChave(chave) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function maquina({ request, env, partes, metodo, json, waitUntil }) {
  const auth = request.headers.get('authorization') || '';
  const chave = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!/^cx_[A-Za-z0-9_-]{30,80}$/.test(chave)) return json({ erro: 'chave do agente ausente ou inválida' }, 401);
  const ag = await db(env).first(
    'SELECT id, usuario_id, nome, baixa_cortes, visto_em, versao, pasta FROM cortex_agentes WHERE chave_hash = ? AND revogado_em IS NULL',
    await hashChave(chave));
  if (!ag) return json({ erro: 'Este PC foi desconectado ou a chave não existe. Gere uma nova na tela "PCs".', revogado: true }, 401);
  if (metodo !== 'POST') return json({ erro: 'use POST' }, 405);

  const agora = new Date();
  const iso = agora.toISOString();
  const [rota, id, acao] = partes;

  if (rota === 'oi') {
    const corpo = await request.json().catch(() => ({}));
    // 18/11: o PC conta qual pasta usa (aparece na tela PCs) e recebe a escolhida no painel.
    await db(env).run('UPDATE cortex_agentes SET visto_em = ?, versao = ?, ferramentas = ?, pasta_atual = COALESCE(?, pasta_atual) WHERE id = ?',
      iso, String(corpo.versao || '').slice(0, 20), JSON.stringify(corpo.ferramentas || {}).slice(0, 500),
      corpo.pasta ? String(corpo.pasta).slice(0, 260) : null, ag.id);
    // 24/11 (3.0.0): o PC conta se está conectado ao YouTube (só o nome do canal e o aviso; o token fica lá).
    if (corpo.youtube && typeof corpo.youtube === 'object') {
      await db(env).run('UPDATE cortex_agentes SET youtube_canal = ?, youtube_aviso = ? WHERE id = ?',
        corpo.youtube.canal ? String(corpo.youtube.canal).slice(0, 120) : null,
        corpo.youtube.aviso ? String(corpo.youtube.aviso).slice(0, 200) : null, ag.id);
    }
    return json({ ok: true, nome: ag.nome, baixa_cortes: !!ag.baixa_cortes, versao_atual: AGENTE_VERSAO, intervalo_s: 20, pasta: ag.pasta || null });
  }

  if (rota === 'tchau') {
    // "visto" fica 3 min no passado: a tela mostra offline na hora, mas guarda quando saiu.
    await db(env).run('UPDATE cortex_agentes SET visto_em = ? WHERE id = ?', new Date(agora.getTime() - 3 * 60000).toISOString(), ag.id);
    return json({ ok: true });
  }

  // 11/12: som enviado pelo dono para um lugar da edição (o do Cortex o PC baixa do site público).
  if (rota === 'som') {
    const lugar = String(new URL(request.url).searchParams.get('lugar') || '');
    if (!LUGARES_SOM.includes(lugar)) return json({ erro: 'lugar inválido' }, 400);
    const m = await db(env).first('SELECT chave, tipo FROM cortex_sons WHERE usuario_id = ? AND lugar = ?', ag.usuario_id, lugar);
    if (!m || !temDeposito(env)) return json({ erro: 'sem som' }, 404);
    const obj = await arquivos(env).ler(m.chave);
    if (!obj) return json({ erro: 'sem som' }, 404);
    return new Response(obj.body, { headers: { 'content-type': m.tipo } });
  }

  // 04/12: a logo do cartão de abertura dos longos (outra, não a dos Shorts).
  if (rota === 'logo-abertura') {
    const m = await db(env).first('SELECT abertura_logo_chave FROM cortex_youtube WHERE usuario_id = ?', ag.usuario_id);
    if (!m || !m.abertura_logo_chave || !temDeposito(env)) return json({ erro: 'sem logo' }, 404);
    const obj = await arquivos(env).ler(m.abertura_logo_chave);
    if (!obj) return json({ erro: 'sem logo' }, 404);
    return new Response(obj.body, { headers: { 'content-type': 'image/png' } });
  }

  // 19/11: a logo do canal (PNG do R2) para o PC gravar nos verticais.
  if (rota === 'logo') {
    const m = await db(env).first('SELECT logo_chave FROM cortex_marca WHERE usuario_id = ?', ag.usuario_id);
    if (!m || !temDeposito(env)) return json({ erro: 'sem logo' }, 404);
    const obj = await arquivos(env).ler(m.logo_chave);
    if (!obj) return json({ erro: 'sem logo' }, 404);
    return new Response(obj.body, { headers: { 'content-type': 'image/png' } });
  }

  // 24/11: o PC enviou ao YouTube mas a tarefa saiu dele (prazo, painel fora do ar): o ID que ficou
  // no registro local chega aqui. Só preenche corte deste dono que ainda não tem ID.
  if (rota === 'youtube' && id === 'registrar') {
    const c = await request.json().catch(() => ({}));
    if (!ID_YOUTUBE.test(String(c.youtube_id || ''))) return json({ erro: 'ID do YouTube inválido' }, 400);
    const r = await db(env).run(
      `UPDATE cortex_cortes SET youtube_id = ?, youtube_estado = 'enviado', youtube_erro = NULL, youtube_em = ?,
              estado = CASE WHEN estado = 'edicao' THEN 'publicado' ELSE estado END, atualizado_em = ?
        WHERE id = ? AND usuario_id = ? AND youtube_id IS NULL AND NOT EXISTS (SELECT 1 FROM cortex_cortes o WHERE o.youtube_id = ?)`,
      c.youtube_id, iso, iso, Number(c.corte_id), ag.usuario_id, c.youtube_id);
    if (r.meta.changes) {
      await db(env).run("UPDATE cortex_tarefas SET estado = 'feita', erro = NULL, progresso = NULL, atualizada_em = ? WHERE corte_id = ? AND tipo = 'enviar_youtube' AND estado IN ('pendente', 'falhou')",
        iso, Number(c.corte_id));
    }
    return json({ ok: true, gravado: !!r.meta.changes });
  }

  if (!ag.visto_em || agora - Date.parse(ag.visto_em) > VISTO_A_CADA_MS) {
    await db(env).run('UPDATE cortex_agentes SET visto_em = ? WHERE id = ?', iso, ag.id);
  }

  if (rota === 'proxima') {
    // Tarefa pega por um PC que sumiu volta para a fila depois do prazo.
    await db(env).run(
      "UPDATE cortex_tarefas SET estado = 'pendente', agente_id = NULL, pega_ate = NULL, progresso = NULL WHERE usuario_id = ? AND estado = 'pega' AND pega_ate < ?",
      ag.usuario_id, iso);
    let lista = ['texto'];
    if (ag.baixa_cortes) lista.push('baixar_corte');
    if (versaoMin(ag.versao, VERSAO_ROTEIRO)) lista.push('roteiro');
    if (versaoMin(ag.versao, VERSAO_QUADROS)) lista.push('quadros');
    if (versaoMin(ag.versao, VERSAO_LEGENDA)) lista.push('legenda');
    // 22/11 (agente 2.8.0): o PC esperando a Groq no texto pede "qualquer coisa menos texto e roteiro".
    const pedido = await request.json().catch(() => ({}));
    // 24/11: envio ao YouTube só para o PC que diz estar conectado e sem pausa (cota, acesso vencido).
    if (versaoMin(ag.versao, VERSAO_YOUTUBE) && pedido.youtube === true) lista.push('enviar_youtube');
    if (Array.isArray(pedido.sem)) lista = lista.filter((x) => !pedido.sem.includes(x));
    if (!lista.length) return json({ tarefa: null });
    const tipos = '(' + lista.map((x) => `'${x}'`).join(', ') + ')';
    // 24/11: tarefa com PC de destino (o envio vai para quem tem o arquivo) só sai para ele.
    const alvo = ` AND (agente_alvo IS NULL OR agente_alvo = ${Number(ag.id)})`;
    // Agente antigo nao pega texto de video com trecho marcado (atualiza sozinho em ate 10 min).
    let semTrecho = versaoMin(ag.versao, VERSAO_TRECHO) ? '' :
      " AND NOT (tipo = 'texto' AND EXISTS (SELECT 1 FROM cortex_videos v WHERE v.id = video_id AND (v.analisar_de_s IS NOT NULL OR v.analisar_ate_s IS NOT NULL)))";
    // Agente < 1.8.0 nao sabe achar a live nem baixar pelo m3u8 (o link normal falha enquanto a live roda).
    if (!versaoMin(ag.versao, VERSAO_VERTICAL)) {
      semTrecho += ` AND NOT (tipo = 'baixar_corte' AND EXISTS (SELECT 1 FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
        WHERE c.id = corte_id AND c.tipo = 'curto' AND c.baixar_fora = 0 AND COALESCE(c.layout_id, v.layout_id, 0) <> 0))`;
    }
    // 04/12: longo com abertura só a 3.4.0+ (o velho baixaria sem ela, calado).
    if (!versaoMin(ag.versao, VERSAO_ABERTURA)) {
      semTrecho += ` AND NOT (tipo = 'baixar_corte' AND EXISTS (SELECT 1 FROM cortex_cortes c
        WHERE c.id = corte_id AND c.tipo = 'longo' AND c.abertura = 1 AND c.baixar_fora = 0))`;
    }
    // 11/12: envio agendado só a 3.8.0+ (a velha subiria privado sem data, calada)
    if (!versaoMin(ag.versao, VERSAO_AGENDA)) {
      semTrecho += ` AND NOT (tipo = 'enviar_youtube' AND EXISTS (SELECT 1 FROM cortex_cortes c WHERE c.id = corte_id AND c.youtube_publicar_em IS NOT NULL))`;
    }
    // 27/11: "Horizontal inteiro" só a 3.2.0+ (a velha esticaria o quadro todo para 9:16).
    if (!versaoMin(ag.versao, VERSAO_INTEIRO)) {
      semTrecho += ` AND NOT (tipo = 'baixar_corte' AND EXISTS (SELECT 1 FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
        JOIN cortex_layouts l ON l.id = COALESCE(c.layout_id, v.layout_id) WHERE c.id = corte_id AND c.tipo = 'curto' AND l.encaixe = 'inteiro'))`;
    }
    // 12/12: com enquadramento, só a 3.10.0+ (a velha sairia com o quadro todo, calada).
    if (!versaoMin(ag.versao, VERSAO_ENQUADRAMENTO)) {
      semTrecho += ` AND NOT (tipo = 'baixar_corte' AND EXISTS (SELECT 1 FROM cortex_cortes c JOIN cortex_videos v ON v.id = c.video_id
        JOIN cortex_layouts l ON l.id = COALESCE(c.layout_id, v.layout_id) WHERE c.id = corte_id AND c.tipo = 'curto' AND l.encaixe = 'inteiro'
          AND (l.jogo_w < 0.999 OR l.jogo_h < 0.999)))`;
    }
    if (!versaoMin(ag.versao, VERSAO_FICHA)) {
      semTrecho += " AND NOT (tipo = 'baixar_corte' AND EXISTS (SELECT 1 FROM cortex_cortes c WHERE c.id = corte_id AND c.baixar_fora = 1))";
    }
    if (!versaoMin(ag.versao, VERSAO_LIVE)) {
      semTrecho += " AND NOT (tipo IN ('texto', 'baixar_corte') AND EXISTS (SELECT 1 FROM cortex_videos v WHERE v.id = video_id AND (v.ao_vivo_canal IS NOT NULL OR v.fonte_m3u8 IS NOT NULL)))";
    }
    // Duas tentativas: se outro PC pegar a mesma tarefa no mesmo instante, tenta a seguinte.
    for (let i = 0; i < 2; i++) {
      const t = await db(env).first(
        `SELECT id, tipo, video_id, corte_id, tentativas, audio_ate_s FROM cortex_tarefas
          WHERE usuario_id = ? AND estado = 'pendente' AND tipo IN ${tipos}${semTrecho}${alvo} ORDER BY ${PRIORIDADE}, id LIMIT 1`, ag.usuario_id);
      if (!t) return json({ tarefa: null });
      const prazo = new Date(agora.getTime() + PRAZO_MIN[t.tipo] * 60000).toISOString();
      const r = await db(env).run(
        "UPDATE cortex_tarefas SET estado = 'pega', agente_id = ?, pega_ate = ?, progresso = NULL, atualizada_em = ? WHERE id = ? AND estado = 'pendente'",
        ag.id, prazo, iso, t.id);
      if (!r.meta.changes) continue;
      const video = await db(env).first(
        `SELECT id, url, plataforma, titulo, canal, duracao_s, analisar_de_s, analisar_ate_s, ao_vivo_canal, fonte_m3u8,
                capturado_ate_s, continuar_de_s, criado_em FROM cortex_videos WHERE id = ?`, t.video_id);
      let corte = null;
      if (t.corte_id) {
        corte = await db(env).first(
          `SELECT id, tipo, inicio_s, fim_s, titulo, descricao, tags, hashtags, gancho, gancho_inicio_s, gancho_fim_s, baixar_fora, arquivo_local, layout_id, legenda, legenda_editada, titulos, titulo_porque, thumb,
                  abertura, abertura_contexto, sinal, texto_tela, presentes, falantes
             FROM cortex_cortes WHERE id = ?`, t.corte_id);
        if (corte) {
          // 19/11: layout vertical do curto (o do corte; senao o do video; 0 = nenhum).
          const lid = corte.tipo !== 'curto' ? 0 : corte.layout_id !== null ? corte.layout_id
            : ((await db(env).first('SELECT layout_id FROM cortex_videos WHERE id = ?', t.video_id)) || {}).layout_id || 0;
          corte.layout = lid ? await db(env).first(
            `SELECT id, nome, tipo, cam_x, cam_y, cam_w, cam_h, cam_altura, jogo_x, jogo_y, jogo_w, jogo_h, proporcao,
                    logo_on, logo_x, logo_y, logo_w, logo_opac, encaixe, fundo
               FROM cortex_layouts WHERE id = ? AND usuario_id = ?`, lid, ag.usuario_id) : null;
          // 19/11: logo do canal - o PC baixa uma vez (por "em") e grava no vertical
          if (corte.layout && corte.layout.logo_on) {
            const m = await db(env).first('SELECT largura, altura, atualizado_em FROM cortex_marca WHERE usuario_id = ?', ag.usuario_id);
            corte.logo = m ? { largura: m.largura, altura: m.altura, em: m.atualizado_em } : null;
          }
          delete corte.layout_id;
          // 04/12 (3.4.0): abertura do longo - gancho (~8 s do melhor momento) + cartão (título,
          // logo da abertura e uma linha de contexto). Sem tempo de gancho, usa o pico mais forte.
          if (t.tipo === 'baixar_corte' && corte.tipo === 'longo' && corte.abertura && !corte.baixar_fora) {
            corte.abertura = await dadosAbertura(env, ag.usuario_id, corte, video);
          } else if (t.tipo === 'baixar_corte' && corte.tipo === 'curto' && corte.layout && corte.abertura && !corte.baixar_fora) {
            // 04/12 (3.5.0): assinatura do canal nos primeiros ~2,5 s do vertical (logo da abertura + título)
            const cy = await configYoutube(env, ag.usuario_id);
            // 12/12: a assinatura mostra a frase do momento (texto_tela); o título do Short agora é uma
            // reação com emoji e hashtags, que não serve escrita no vídeo
            const fraseAss = corte.texto_tela || textoTela(corte.titulo);
            corte.assinatura = cy.assinatura_shorts && fraseAss ? { titulo: fraseAss.slice(0, 80), logo: cy.logo_abertura, animacao: cy.animacao, sons: sonsParaPc(cy) } : null;
            corte.abertura = null;
          } else corte.abertura = null;
          // 12/12 (agente 3.11.0): Short com layout - frase do momento fixa na tela e créditos (canal de
          // cada criador presente: os que a IA marcou + os reconhecidos pela voz + o criador da live)
          corte.tela = null;
          if (t.tipo === 'baixar_corte' && corte.tipo === 'curto' && corte.layout && !corte.baixar_fora) {
            const perfil = await perfilDoVideo(env, ag.usuario_id, video && video.canal);
            const marcas = marcasDoVideo({ perfil, elenco: await elencoDoVideo(env, ag.usuario_id, perfil, null) });
            let vozes = []; try { vozes = (JSON.parse(corte.falantes || 'null') || {}).vozes || []; } catch { vozes = []; }
            let nomes = []; try { nomes = JSON.parse(corte.presentes || '[]'); } catch { nomes = []; }
            const presentes = presentesDe([...(perfil ? [perfil.nome] : []), ...nomes, ...vozes.map((v) => v.nome).filter(Boolean)], marcas);
            const cred = creditos(presentes, video && video.plataforma);
            if (corte.texto_tela || cred.length) corte.tela = { texto: corte.texto_tela || null, creditos: cred };
          }
          delete corte.texto_tela; delete corte.presentes; delete corte.falantes;
          // 11/12 (3.9.1): longo baixado pelo PC leva as escolhas de edição (corte do "sem sinal" etc.)
          if (t.tipo === 'baixar_corte' && corte.tipo === 'longo' && !corte.baixar_fora) {
            const cy = await configYoutube(env, ag.usuario_id);
            // 3.9.2: marca d'água e "curta e se inscreva" usam a logo/animação e o som do dono
            corte.edicao = { ...cy.edicao, animacao: cy.animacao, logo: cy.logo_abertura, sons: sonsParaPc(cy) };
          }
          delete corte.abertura_contexto; delete corte.sinal;
          // 19/11: legenda revisada no painel (o PC usa em vez de transcrever de novo)
          try { corte.legenda = corte.legenda ? JSON.parse(corte.legenda) : null; } catch { corte.legenda = null; }
          try { corte.titulos = corte.titulos ? JSON.parse(corte.titulos) : null; } catch { corte.titulos = null; }   // 19/11: vão para a ficha .txt
          try { corte.tags = JSON.parse(corte.tags || '[]'); } catch { corte.tags = []; }
          // 10/12: hashtags têm campo próprio; vão também na última linha da descrição da ficha .txt
          // (o agente já lê as hashtags do fim da descrição) e o envio ao YouTube usa a lista.
          try { corte.hashtags = JSON.parse(corte.hashtags || '[]'); } catch { corte.hashtags = []; }
          if (corte.hashtags.length && t.tipo !== 'enviar_youtube') corte.descricao = (corte.descricao || '').trim() + '\n\n' + corte.hashtags.join(' ');
          // numero do corte dentro do video (01, 02...) para o nome do arquivo seguir a ordem do tempo
          const n = await db(env).first(
            "SELECT COUNT(*) AS n FROM cortex_cortes WHERE video_id = ? AND tipo = ? AND estado <> 'descartado' AND inicio_s < ?",
            t.video_id, corte.tipo, corte.inicio_s);
          corte.numero = (n ? n.n : 0) + 1;
        }
      }
      if (t.tipo === 'texto' || t.tipo === 'roteiro') {
        await db(env).run("UPDATE cortex_videos SET erro = NULL, atualizado_em = ? WHERE id = ?", iso, t.video_id);
      }
      // 19/11: fotos - os curtos da Triagem ainda sem foto, com o segundo do meio de cada um.
      let cortes;
      if (t.tipo === 'quadros') {
        cortes = (await db(env).all(
          `SELECT id, inicio_s, fim_s FROM cortex_cortes WHERE video_id = ? AND tipo = 'curto' AND estado = 'triagem' AND quadro_em IS NULL
            ORDER BY inicio_s LIMIT 80`, t.video_id)).map((c) => {
          // 29/11: + 2 fotos para ver se a cena troca dentro do curto (10% para dentro de cada ponta, mín. 2 s)
          const borda = Math.max(2, Math.round((c.fim_s - c.inicio_s) * 0.1));
          return { id: c.id, s: Math.round((c.inicio_s + c.fim_s) / 2), extras: [c.inicio_s + borda, c.fim_s - borda] };
        });
      }
      // 27/11 (3.1.0): curtos da IA ainda na Triagem, sem legenda e sem ajuste: o PC ouve o começo e o fim.
      let falas;
      if (t.tipo === 'quadros' && versaoMin(ag.versao, VERSAO_FALA)) {
        falas = await db(env).all(
          `SELECT id, inicio_s, fim_s FROM cortex_cortes WHERE video_id = ? AND tipo = 'curto' AND origem = 'ia' AND estado = 'triagem'
              AND fala_em IS NULL AND legenda IS NULL ORDER BY inicio_s LIMIT 80`, t.video_id);
      }
      // 24/11: envio ao YouTube - os textos exatos (pelo modelo do dono), a privacidade, o caminho do
      // arquivo neste PC e os IDs que o dono desvinculou (o registro local não vale para eles).
      let envio;
      if (t.tipo === 'enviar_youtube' && corte) {
        const extra = await db(env).first('SELECT youtube_id, youtube_privacidade, youtube_antigos, youtube_publicar_em FROM cortex_cortes WHERE id = ?', corte.id);
        const cfg = await configYoutube(env, ag.usuario_id);
        const pc = pcDoArquivo(corte.arquivo_local);
        let antigos = []; try { antigos = JSON.parse(extra.youtube_antigos || '[]'); } catch { antigos = []; }
        envio = { ...textosYoutube(corte, video, modeloDoTipo(cfg, corte.tipo)), privacidade: extra.youtube_privacidade || cfg.privacidade,
          arquivo: pc ? pc.caminho : null, ja_enviado: extra.youtube_id || null, ignorar: antigos,
          publicar_em: extra.youtube_publicar_em || null };   // 11/12 (3.8.0): sobe privado com data marcada
        await db(env).run("UPDATE cortex_cortes SET youtube_estado = 'enviando', youtube_erro = NULL WHERE id = ?", corte.id);
      }
      // pasta: a escolhida no painel vale ja neste download (sem esperar o proximo "oi").
      // 10/12 (3.7.0): curtos da IA na Triagem ainda sem "quem fala": o PC manda o áudio de cada um
      let vozes;
      if (t.tipo === 'quadros' && versaoMin(ag.versao, VERSAO_VOZES)) {
        vozes = await db(env).all(
          `SELECT id, inicio_s, fim_s FROM cortex_cortes WHERE video_id = ? AND tipo = 'curto' AND estado = 'triagem'
              AND falantes_em IS NULL AND (origem = 'ia' OR falantes IS NOT NULL) ORDER BY inicio_s LIMIT 60`, t.video_id);
      }
      // 16/12 (agente 3.14.0): texto retoma do ponto já transcrito em vez de recomeçar a live
      return json({ tarefa: { id: t.id, tipo: t.tipo, tentativa: t.tentativas + 1, prazo, video, corte, cortes, falas, vozes, envio, pasta: ag.pasta || null,
        retomar_s: t.tipo === 'texto' && t.audio_ate_s != null ? t.audio_ate_s : null } });
    }
    return json({ tarefa: null });
  }

  if (rota !== 'tarefas' || !id) return json({ erro: 'rota nao encontrada' }, 404);
  const tarefa = await db(env).first(
    "SELECT * FROM cortex_tarefas WHERE id = ? AND usuario_id = ? AND agente_id = ? AND estado = 'pega'",
    Number(id), ag.usuario_id, ag.id);
  if (!tarefa) return json({ erro: 'tarefa não está com este PC (venceu o prazo ou foi cancelada)', perdida: true }, 409);

  if (acao === 'prorrogar') {
    const corpo = await request.json().catch(() => ({}));
    const prazo = new Date(agora.getTime() + PRAZO_MIN[tarefa.tipo] * 60000).toISOString();
    await db(env).run('UPDATE cortex_tarefas SET pega_ate = ?, progresso = ?, atualizada_em = ? WHERE id = ?',
      prazo, corpo.progresso ? String(corpo.progresso).slice(0, 80) : tarefa.progresso, iso, tarefa.id);
    return json({ ok: true, prazo });
  }

  if (acao === 'meta') {
    const c = await request.json().catch(() => ({}));
    const dur = Math.round(Number(c.duracao_s)) || null;
    // 18/11: ate onde esta captura vai (live: o minuto em que o PC pediu) e se a live segue no ar.
    const cap = Math.round(Number(c.capturado_ate_s)) || null;
    const vivo = c.ao_vivo === undefined ? null : (c.ao_vivo ? 1 : 0);
    await db(env).run(
      `UPDATE cortex_videos SET titulo = COALESCE(titulo, ?), canal = COALESCE(?, canal), duracao_s = COALESCE(?, duracao_s),
              capturado_ate_s = COALESCE(?, capturado_ate_s), ao_vivo = COALESCE(?, ao_vivo), atualizado_em = ? WHERE id = ?`,
      c.titulo ? String(c.titulo).slice(0, 200) : null, c.canal ? String(c.canal).slice(0, 120) : null, dur, cap, vivo, iso, tarefa.video_id);
    await herdarLayout(env, tarefa.video_id);
    return json({ ok: true });
  }

  if (acao === 'live') {
    // O PC achou, na Kick, o video gravado da live do canal colado. Troca o id provisorio
    // (live:<canal>:<hora>) pelo de verdade e guarda o m3u8, que e por onde se baixa.
    const c = await request.json().catch(() => ({}));
    const uuid = String(c.uuid || '').toLowerCase();
    const fonte = String(c.fonte || '');
    if (!/^[0-9a-f-]{36}$/.test(uuid) || !/^https:\/\/[^\s]+\.m3u8(\?\S*)?$/.test(fonte)) return json({ erro: 'resposta da Kick fora do esperado (uuid/m3u8)', definitivo: true }, 400);
    const video = await db(env).first('SELECT id, id_externo, ao_vivo_canal FROM cortex_videos WHERE id = ?', tarefa.video_id);
    if (!video || !video.ao_vivo_canal) return json({ erro: 'este vídeo não veio de um link de live', definitivo: true }, 400);
    const idExt = 'v' + uuid;
    if (video.id_externo !== idExt) {
      const ja = await db(env).first(
        "SELECT id, titulo FROM cortex_videos WHERE usuario_id = ? AND plataforma = 'kick' AND id_externo = ? AND id <> ?",
        ag.usuario_id, idExt, video.id);
      if (ja) {
        return json({ erro: `Essa live já está no quadro ("${String(ja.titulo || 'sem título').slice(0, 60)}"). Abra ela e use "Puxar o resto"; este cartão pode ser excluído.`, definitivo: true }, 409);
      }
    }
    await db(env).run(
      `UPDATE cortex_videos SET id_externo = ?, url = ?, fonte_m3u8 = ?, titulo = COALESCE(titulo, ?), canal = COALESCE(canal, ?),
              ao_vivo = ?, atualizado_em = ? WHERE id = ?`,
      idExt, `https://kick.com/${video.ao_vivo_canal}/videos/${uuid}`, fonte.slice(0, 500),
      c.titulo ? String(c.titulo).slice(0, 200) : null, video.ao_vivo_canal, c.ao_vivo ? 1 : 0, iso, video.id);
    await herdarLayout(env, video.id);
    return json({ ok: true });
  }

  if (acao === 'texto' || acao === 'audio') {
    // 16/12 (agente 3.14.0, fluxo=1): o Gemini pode levar mais de 100 s num pedaço de 10 min e a
    // Cloudflare corta conexão muda nesse tempo (524). Com fluxo, a resposta sai na hora, com um
    // espaço a cada 15 s e o JSON no fim (com _status). O corpo é lido antes de responder.
    const bruto = acao === 'audio' ? await request.arrayBuffer() : await request.text();
    const tratar = async (json) => {
      if (tarefa.tipo !== 'texto') return json({ erro: 'tarefa não é de texto' }, 400);
      const url = new URL(request.url);
      const parte = Math.max(0, Number(url.searchParams.get('parte')) || 0);
      const total = Math.max(1, Number(url.searchParams.get('total')) || 1);
      let segmentos, fonte, ateAudio = null;

      if (acao === 'texto') {
        const corpo = (() => { try { return JSON.parse(bruto); } catch { return {}; } })();
        segmentos = Array.isArray(corpo.segmentos) ? corpo.segmentos : [];
        fonte = 'legenda';
      } else {
        if (!env.GROQ_API_KEY) {
          return json({ erro: 'Falta a chave GROQ_API_KEY no Cloudflare (o vídeo não tem legenda e precisa do Whisper).', definitivo: true }, 503);
        }
        const inicio = Math.max(0, Number(url.searchParams.get('inicio')) || 0);
        const audio = bruto;
        if (!audio.byteLength) return json({ erro: 'áudio vazio' }, 400);
        if (audio.byteLength > MAX_AUDIO) return json({ erro: 'parte de áudio maior que 24 MB', definitivo: true }, 413);
        const tipoAudio = request.headers.get('content-type') || 'audio/ogg';
        // 14/12: o Gemini DIVIDE o texto com a Groq (pedido do dono). Pedaço pequeno (reserva=1, agente
        // 3.12.3+): com a Groq perto do fim da cota (60% do dia ou 80% da hora), o Gemini transcreve e o
        // resto da Groq fica para as legendas dos Shorts. Se um recusar por limite, tenta o outro.
        const dur = Number(url.searchParams.get('dur')) || 0;
        const podeGemini = url.searchParams.get('reserva') === '1' && !!env.GEMINI_API_KEY && dur > 0 && dur <= 760;
        const pelaGemini = async () => (await transcreverGemini(env, audio, tipoAudio, dur)).map((s) => ({ i: s.i + inicio, f: s.f + inicio, t: s.t }));
        let r = null, falhaGemini = null;
        if (podeGemini && await groqApertada(env, dur)) {
          try { segmentos = await pelaGemini(); fonte = 'gemini'; } catch (e) { falhaGemini = e; }
        }
        if (!segmentos) {
          r = await transcreverGroq(env, audio, tipoAudio);
          if (r.status === 429 && r.esperar_s >= 600 && podeGemini && !falhaGemini) {
            try { segmentos = await pelaGemini(); fonte = 'gemini'; r = null; } catch (e) { falhaGemini = e; }
          }
        }
        if (dur > 0) ateAudio = inicio + dur;   // 16/12: ponto de retomada (só vale se der certo abaixo)
        if (segmentos) { /* pronto pelo Gemini */ }
        else if (r.status === 429 && falhaGemini) {
          const esp = Math.min(r.esperar_s, Number(falhaGemini.esperar_s) || r.esperar_s);
          return json({ erro: r.erro, esperar_s: esp, motivo: (r.motivo || 'limite da Groq') + (falhaGemini.esperar_s ? ' e Gemini' : '') }, 429);
        } else if (r.erro) return json({ erro: r.erro, esperar_s: r.esperar_s, motivo: r.motivo, definitivo: !!r.definitivo }, r.status || 502);
        else {
          segmentos = r.segmentos.map((s) => ({ i: s.i + inicio, f: s.f + inicio, t: s.t }));
          fonte = 'whisper';
        }
      }

      // 27/11: correções de nomes do canal ("GT6" -> "GTA 6") já no texto que a IA vai ler.
      const vc = await db(env).first('SELECT canal FROM cortex_videos WHERE id = ?', tarefa.video_id);
      const corr = await correcoesDoCanal(env, ag.usuario_id, vc && vc.canal);
      const blocos = juntar(segmentos).map((b) => ({ ...b, t: corrigirTexto(b.t, corr) }));
      const lotes = [];
      // 18/11: "Puxar o resto" (continuar_de_s): o texto antigo fica; sai so o que vier dali em diante.
      const vid = await db(env).first('SELECT continuar_de_s FROM cortex_videos WHERE id = ?', tarefa.video_id);
      const cont = vid ? vid.continuar_de_s : null;
      // 14/12 (agente 3.12.3): a parte pode ir em pedaços; só o 1º pedaço da parte 0 limpa o texto
      // antigo, e só o último pedaço da última parte fecha o texto.
      const sub = Math.max(0, Number(url.searchParams.get('sub')) || 0);
      const mais = url.searchParams.get('mais') === '1';
      if (parte === 0 && sub === 0) {
        if (cont !== null) lotes.push(['DELETE FROM cortex_transcricao WHERE video_id = ? AND inicio_s >= ?', [tarefa.video_id, cont]]);
        else lotes.push(['DELETE FROM cortex_transcricao WHERE video_id = ?', [tarefa.video_id]]);
        lotes.push(["UPDATE cortex_videos SET etapa = 'transcricao', atualizado_em = ? WHERE id = ? AND etapa = 'entrada'", [iso, tarefa.video_id]]);
      }
      // D1 aceita ate 100 parametros por consulta: 20 linhas x 4 por INSERT.
      for (let i = 0; i < blocos.length; i += 20) {
        const fatia = blocos.slice(i, i + 20);
        lotes.push([
          'INSERT INTO cortex_transcricao (video_id, inicio_s, fim_s, texto) VALUES ' + fatia.map(() => '(?, ?, ?, ?)').join(', '),
          fatia.flatMap((b) => [tarefa.video_id, b.i, b.f, b.t]),
        ]);
      }
      const ultima = parte >= total - 1 && !mais;
      if (ultima) {
        // A IA le a partir de roteiro_de_s: no "Puxar o resto", so a parte nova (cortes antigos ficam).
        // 16/12: a coluna só aceita 'legenda' ou 'whisper' (CHECK da 0006). Pedaço final pelo Gemini
        // gravava 'gemini', a gravação falhava e o texto NUNCA fechava (defeito de 14/12). Texto
        // ouvido do áudio = 'whisper' (o Gemini só aparece no progresso e no painel Cotas IA).
        lotes.push(["UPDATE cortex_videos SET etapa = 'roteiro', fonte_texto = ?, roteiro_de_s = ?, continuar_de_s = NULL, erro = NULL, atualizado_em = ? WHERE id = ?",
          [fonte === 'legenda' ? 'legenda' : 'whisper', cont, iso, tarefa.video_id]]);
        // Texto pronto: o roteiro com a IA entra na fila (refeito do zero se o texto foi refeito).
        lotes.push(['DELETE FROM cortex_roteiro_partes WHERE video_id = ?', [tarefa.video_id]]);
        lotes.push(["DELETE FROM cortex_tarefas WHERE video_id = ? AND tipo = 'roteiro' AND estado <> 'pega'", [tarefa.video_id]]);
        lotes.push(["INSERT INTO cortex_tarefas (usuario_id, tipo, video_id, criada_em, atualizada_em) VALUES (?, 'roteiro', ?, ?, ?)",
          [tarefa.usuario_id, tarefa.video_id, iso, iso]]);
        lotes.push(["UPDATE cortex_tarefas SET estado = 'feita', progresso = NULL, atualizada_em = ? WHERE id = ?", [iso, tarefa.id]]);
      } else {
        const prazo = new Date(agora.getTime() + PRAZO_MIN.texto * 60000).toISOString();
        lotes.push(['UPDATE cortex_tarefas SET pega_ate = ?, progresso = ?, atualizada_em = ? WHERE id = ?',
          [prazo, `transcrevendo ${parte + 1}/${total}${mais || sub ? ` (pedaço ${sub + 1}${fonte === 'gemini' ? ', pelo Gemini' : ''})` : ''}`, iso, tarefa.id]]);
      }
      if (ateAudio != null && !ultima) lotes.push(['UPDATE cortex_tarefas SET audio_ate_s = ? WHERE id = ?', [ateAudio, tarefa.id]]);
      await db(env).batch(lotes);
      return json({ ok: true, blocos: blocos.length, concluido: ultima });
    };
    if (new URL(request.url).searchParams.get('fluxo') !== '1') return await tratar(json);
    return emFluxo(waitUntil, async () => {
      const r = await tratar((c, st) => ({ c, st: st || 200 }));
      return { ...r.c, _status: r.st };
    });
  }

  if (acao === 'roteiro') {
    if (tarefa.tipo !== 'roteiro') return json({ erro: 'tarefa não é de roteiro' }, 400);
    // O Gemini pode levar mais de um minuto num trecho grande; a Cloudflare corta conexao
    // muda por 100 s (lição da Jean, erro 524). Entao a resposta sai na hora e manda um
    // espaco a cada 15 s ate o JSON final (o agente le o texto todo e interpreta no fim).
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter();
    const enc = new TextEncoder();
    const bate = setInterval(() => { w.write(enc.encode(' ')).catch(() => {}); }, 15000);
    const trabalho = (async () => {
      let res;
      try { res = { ok: true, ...(await passoRoteiro(env, tarefa)) }; }
      catch (e) {
        res = { erro: String(e.message || e).slice(0, 300), esperar_s: e.esperar_s, aviso: e.aviso, diario: !!e.diario, definitivo: !!e.definitivo };
        // 14/12: o aviso da espera carrega o passo ("trecho 3 de 6"), senão o painel só mostrava o limite
        const passo = /trecho \d+ de \d+|escolhendo os cortes longos|gancho e título dos longos/.exec(tarefa.progresso || '');
        if (e.esperar_s && passo && res.aviso) res.aviso = passo[0] + ' · ' + res.aviso;
      }
      clearInterval(bate);
      try { await w.write(enc.encode(JSON.stringify(res))); await w.close(); } catch { /* o PC desligou no meio */ }
    })();
    if (waitUntil) waitUntil(trabalho);
    return new Response(readable, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }

  if (acao === 'quadro') {
    if (tarefa.tipo !== 'quadros') return json({ erro: 'tarefa não é de fotos' }, 400);
    const url = new URL(request.url);
    const corte = await db(env).first(
      "SELECT id, tipo, estado, layout_id, cena_auto, inicio_s, fim_s FROM cortex_cortes WHERE id = ? AND video_id = ? AND usuario_id = ?",
      Number(url.searchParams.get('corte')), tarefa.video_id, ag.usuario_id);
    if (!corte) return json({ erro: 'corte não existe mais (apagado no painel)', pular: true }, 404);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length < 500 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return json({ erro: 'a foto não é um JPEG', pular: true }, 400);
    if (bytes.length > MAX_FOTO) return json({ erro: 'foto maior que 1,5 MB', pular: true }, 413);
    const s = Math.round(Number(url.searchParams.get('s')));
    try {
      const r = await receberFoto(env, { usuarioId: ag.usuario_id, corte, segundo: Number.isFinite(s) ? s : null, bytes, agora: iso });
      const prog = url.searchParams.get('progresso');
      await db(env).run('UPDATE cortex_tarefas SET pega_ate = ?, progresso = ?, atualizada_em = ? WHERE id = ?',
        new Date(agora.getTime() + PRAZO_MIN.quadros * 60000).toISOString(), prog ? String(prog).slice(0, 80) : tarefa.progresso, iso, tarefa.id);
      return json({ ok: true, ...r });
    } catch (e) {
      if (e.esperar_s) return json({ erro: e.message, esperar_s: e.esperar_s }, 429);
      return json({ erro: String(e.message || e).slice(0, 200) }, 502);
    }
  }

  // 29/11 (3.3.0): as 2 fotos extras do curto (começo e fim), coladas no corpo; n1 = tamanho da
  // primeira. Não são guardadas: só a cena de cada uma (aviso de troca de cena no cartão).
  if (acao === 'quadro-extra') {
    if (tarefa.tipo !== 'quadros') return json({ erro: 'tarefa não é de fotos' }, 400);
    const url = new URL(request.url);
    const corte = await db(env).first('SELECT id FROM cortex_cortes WHERE id = ? AND video_id = ? AND usuario_id = ?',
      Number(url.searchParams.get('corte')), tarefa.video_id, ag.usuario_id);
    if (!corte) return json({ erro: 'corte não existe mais (apagado no painel)', pular: true }, 404);
    const tudo = new Uint8Array(await request.arrayBuffer()), n1 = Number(url.searchParams.get('n1'));
    if (!(n1 > 500 && n1 < tudo.length - 500) || tudo.length > 2 * MAX_FOTO) return json({ erro: 'fotos extras fora do esperado', pular: true }, 400);
    const fotos = [[0, n1, 's1'], [n1, tudo.length, 's2']].map(([a, b, k]) => ({ bytes: tudo.subarray(a, b), s: Math.round(Number(url.searchParams.get(k))) || null }));
    if (fotos.some((f) => f.bytes[0] !== 0xff || f.bytes[1] !== 0xd8)) return json({ erro: 'as fotos extras não são JPEG', pular: true }, 400);
    try {
      return json({ ok: true, ...(await receberExtras(env, { corte, fotos, agora: iso })) });
    } catch (e) {
      if (e.esperar_s) return json({ erro: e.message, esperar_s: e.esperar_s }, 429);
      return json({ erro: String(e.message || e).slice(0, 200) }, 502);
    }
  }

  if (acao === 'palavras') {
    // 19/11: legenda. O texto guardado do video vem em blocos de ~30 s (grosso demais); o PC manda
    // o audio SO do corte e o Whisper devolve cada palavra com o tempo, contado do inicio do corte.
    if (tarefa.tipo !== 'baixar_corte' && tarefa.tipo !== 'legenda') return json({ erro: 'tarefa não é de corte' }, 400);
    if (!env.GROQ_API_KEY) return json({ erro: 'Falta a chave GROQ_API_KEY no Cloudflare (legenda).', definitivo: true }, 503);
    const audio = await request.arrayBuffer();
    if (!audio.byteLength) return json({ erro: 'áudio vazio' }, 400);
    if (audio.byteLength > MAX_AUDIO) return json({ erro: 'áudio do corte maior que 24 MB', definitivo: true }, 413);
    // 19/11: idioma FIXO (padrao pt). Sem ele o Whisper adivinhava e um trecho de jogo virou
    // legenda em ingles, com o tempo das palavras errado junto.
    const url = new URL(request.url);
    const idioma = /^[a-z]{2}$/.test(url.searchParams.get('idioma') || '') ? url.searchParams.get('idioma') : 'pt';
    // 19/11: o contexto da live (escrito pelo dono) vai como "prompt" do Whisper: os nomes saem certos.
    const vid = await db(env).first('SELECT contexto, canal FROM cortex_videos WHERE id = ?', tarefa.video_id);
    // 27/11: os nomes certos das correções do canal também vão para o Whisper.
    const corr = await correcoesDoCanal(env, ag.usuario_id, vid && vid.canal);
    const ctx = [nomesCertos(corr), vid && vid.contexto].filter(Boolean).join('. ');   // os nomes certos primeiro (a lista corta em 160 letras)
    const r = await transcreverGroq(env, audio, request.headers.get('content-type') || 'audio/ogg',
      { palavras: true, idioma, contexto: ctx, buraco: !!url.searchParams.get('buraco') });
    if (r.erro) return json({ erro: r.erro, esperar_s: r.esperar_s, definitivo: !!r.definitivo }, r.status || 502);
    if (r.palavras) r.palavras = corrigirPalavras(r.palavras, corr);
    // 19/11: guarda para o dono revisar. Pedido de revisao ('legenda') sobrescreve; o do download
    // so preenche se ainda nao ha legenda (nunca apaga uma correcao do dono).
    // 2.5.0: "parcial" = o PC ainda vai juntar pedaços (buracos transcritos de novo) e grava no fim (legenda_final).
    if (tarefa.corte_id && r.palavras && r.palavras.length && !url.searchParams.get('parcial')) {
      await db(env).run(
        `UPDATE cortex_cortes SET legenda = ?, legenda_em = ?, legenda_editada = 0, legenda_erro = NULL
          WHERE id = ?${tarefa.tipo === 'legenda' ? '' : ' AND legenda IS NULL'}`,
        JSON.stringify(r.palavras), iso, tarefa.corte_id);
    }
    // 20/11: os trechos descartados (fala inventada) voltam para o PC não pedir de novo esse pedaço
    return json({ ok: true, palavras: r.palavras, idioma: r.idioma || null, descartados: r.descartados || [] });
  }

  // 19/11 (2.5.0): o PC juntou a legenda (com os buracos transcritos de novo) e manda a versão final.
  if (acao === 'legenda_final') {
    if ((tarefa.tipo !== 'baixar_corte' && tarefa.tipo !== 'legenda') || !tarefa.corte_id) return json({ erro: 'tarefa não é de corte' }, 400);
    const corpo = await request.json().catch(() => ({}));
    const palavras = (Array.isArray(corpo.palavras) ? corpo.palavras : []).slice(0, 20000)
      .map((w) => ({ p: String((w && w.p) || '').trim().slice(0, 40), i: Math.round(Number(w && w.i) * 100) / 100, f: Math.round(Number(w && w.f) * 100) / 100 }))
      .filter((w) => w.p && Number.isFinite(w.i) && Number.isFinite(w.f) && w.f >= w.i && w.i >= 0);
    if (palavras.length) {
      await db(env).run(
        `UPDATE cortex_cortes SET legenda = ?, legenda_em = ?, legenda_editada = 0, legenda_erro = NULL
          WHERE id = ?${tarefa.tipo === 'legenda' ? '' : ' AND legenda IS NULL'}`,
        JSON.stringify(palavras), iso, tarefa.corte_id);
    }
    return json({ ok: true, palavras: palavras.length });
  }

  // 27/11 (agente 3.1.0): picos da live medidos pelo PC (volume acima do normal do streamer e
  // velocidade do chat acima do normal da live). Chega antes do texto, na mesma tarefa: o roteiro
  // já nasce sabendo onde a live "explodiu". Refazer a mesma parte troca os picos dela.
  if (acao === 'sinais') {
    if (tarefa.tipo !== 'texto') return json({ erro: 'tarefa não é de texto' }, 400);
    const c = await request.json().catch(() => ({}));
    const de = Math.max(0, Math.floor(Number(c.de) || 0));
    const ate = Number(c.ate) > de ? Math.ceil(Number(c.ate)) : null;
    const num = (x, max) => { const v = Number(x); return Number.isFinite(v) ? Math.round(Math.min(max, Math.max(0, v)) * 10) / 10 : null; };
    const picos = (Array.isArray(c.picos) ? c.picos : []).slice(0, 120)
      .map((p) => ({ s: Math.round(Number(p && p.s)), vol: num(p && p.volume_db, 80), chat: num(p && p.chat_x, 50), forca: num(p && p.forca, 200) }))
      .filter((p) => Number.isFinite(p.s) && p.s >= de && (!ate || p.s <= ate) && p.forca !== null);
    const fontes = [c.fontes && c.fontes.volume ? 'volume' : null, c.fontes && c.fontes.chat ? 'chat' : null].filter(Boolean).join(',');
    const lotes = [[`DELETE FROM cortex_sinais WHERE video_id = ? AND segundo >= ?${ate ? ' AND segundo <= ?' : ''}`, ate ? [tarefa.video_id, de, ate] : [tarefa.video_id, de]]];
    for (let i = 0; i < picos.length; i += 20) {
      const f = picos.slice(i, i + 20);
      lotes.push(['INSERT INTO cortex_sinais (video_id, segundo, volume_db, chat_x, forca) VALUES ' + f.map(() => '(?, ?, ?, ?, ?)').join(', '),
        f.flatMap((p) => [tarefa.video_id, p.s, p.vol, p.chat, p.forca])]);
    }
    lotes.push(['UPDATE cortex_videos SET sinais_fontes = ?, sinais_em = ? WHERE id = ?', [fontes, iso, tarefa.video_id]]);
    await db(env).batch(lotes);
    return json({ ok: true, picos: picos.length });
  }

  // 27/11 (agente 3.1.0): corte colado na fala. O PC manda o áudio do começo (parte A) e do fim
  // (parte B) do curto, juntos com 1 s de silêncio no meio; o Whisper dá o tempo de cada palavra e
  // o curto estica até o início/fim da frase (fala.js). Só mexe se o tempo ainda é o que o PC
  // recebeu, sem legenda e na Triagem: ajuste do dono nunca é desfeito.
  // 11/12 (3.9.1): "sem sinal" no longo - fotos pequenas (uma a cada ~10 s, ou segundo a segundo nas
  // bordas) coladas no corpo; n = tamanhos. O Gemini diz quais mostram a tela de aviso de queda.
  if (acao === 'sem-sinal') {
    if (tarefa.tipo !== 'baixar_corte') return json({ erro: 'tarefa não é de download' }, 400);
    const url = new URL(request.url);
    const tam = String(url.searchParams.get('n') || '').split(',').map(Number).filter((x) => x > 100 && x < 400000);
    const tudo = new Uint8Array(await request.arrayBuffer());
    if (!tam.length || tam.length > 400 || tam.reduce((a, x) => a + x, 0) !== tudo.length) return json({ erro: 'fotos fora do esperado', pular: true }, 400);
    const fotos = []; let p = 0;
    for (const x of tam) { fotos.push(tudo.subarray(p, p + x)); p += x; }
    try {
      return json({ ok: true, marcados: await telasDeAviso(env, fotos) });
    } catch (e) {
      if (e.esperar_s) return json({ erro: e.message, esperar_s: e.esperar_s }, 429);
      return json({ erro: String(e.message || e).slice(0, 200) }, 502);
    }
  }

  // 10/12 (3.7.0): áudio de UM curto (mp3 mono leve) -> Gemini separa as vozes -> textos refeitos.
  if (acao === 'vozes') {
    if (tarefa.tipo !== 'quadros') return json({ erro: 'tarefa não é de fotos' }, 400);
    const url = new URL(request.url);
    const q = (k) => Number(url.searchParams.get(k));
    const corte = await db(env).first(
      "SELECT * FROM cortex_cortes WHERE id = ? AND video_id = ? AND usuario_id = ? AND tipo = 'curto'", q('corte'), tarefa.video_id, ag.usuario_id);
    if (!corte) return json({ erro: 'corte não existe mais', pular: true }, 404);
    if (corte.falantes_em || corte.estado !== 'triagem' || corte.inicio_s !== q('ini') || corte.fim_s !== q('fim')) return json({ ok: true, motivo: 'o corte mudou no painel' });
    const audio = new Uint8Array(await request.arrayBuffer());
    if (audio.length < 1000 || audio.length > 6 * 1024 * 1024) return json({ erro: 'áudio do curto vazio ou grande demais', pular: true }, 400);
    // 11/12: o áudio fica no R2 (mesma chave a cada "Separar de novo") para o dono ouvir cada voz
    // na gaveta e tirar a amostra do Elenco. Sai junto com a foto do corte (apagarFotos).
    if (temDeposito(env)) {
      try {
        const chave = chaveDe(ag.usuario_id, corte.id, 'cortex-voz.mp3');
        await arquivos(env).guardar(chave, audio, { tipo: 'audio/mpeg' });
        await db(env).run('UPDATE cortex_cortes SET voz_chave = ? WHERE id = ?', chave, corte.id);
      } catch { /* sem o áudio guardado a separação segue; só não dá para tirar amostra */ }
    }
    try {
      const r = await separarVozes(env, corte, audio, request.headers.get('content-type') || 'audio/mpeg');
      await db(env).run('UPDATE cortex_tarefas SET pega_ate = ?, atualizada_em = ? WHERE id = ?',
        new Date(agora.getTime() + PRAZO_MIN.quadros * 60000).toISOString(), iso, tarefa.id);
      return json({ ok: true, ...r });
    } catch (e) {
      if (e.esperar_s) return json({ erro: e.message, esperar_s: e.esperar_s }, 429);
      return json({ erro: String(e.message || e).slice(0, 200), pular: true }, 502);
    }
  }

  if (acao === 'fala') {
    if (tarefa.tipo !== 'quadros') return json({ erro: 'tarefa não é de fotos' }, 400);
    const url = new URL(request.url);
    const q = (k) => Number(url.searchParams.get(k));
    const corte = await db(env).first(
      "SELECT id, inicio_s, fim_s, gancho_inicio_s, gancho_fim_s, estado, legenda, fala_em FROM cortex_cortes WHERE id = ? AND video_id = ? AND usuario_id = ? AND tipo = 'curto'",
      q('corte'), tarefa.video_id, ag.usuario_id);
    const marcar = (nota) => db(env).run('UPDATE cortex_cortes SET fala_em = ?, fala_ajuste = COALESCE(fala_ajuste, ?) WHERE id = ? AND fala_em IS NULL', iso, nota, corte.id);
    if (!corte) return json({ erro: 'corte não existe mais', pular: true }, 404);
    if (corte.fala_em || corte.estado !== 'triagem' || corte.legenda || corte.inicio_s !== q('ini') || corte.fim_s !== q('fim')) {
      return json({ ok: true, mudou: false, motivo: 'o corte mudou no painel' });
    }
    if (!env.GROQ_API_KEY) return json({ erro: 'Falta a chave GROQ_API_KEY no Cloudflare.', pular: true }, 503);
    const audio = await request.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > 4 * 1024 * 1024) return json({ erro: 'áudio do ajuste vazio ou grande demais', pular: true }, 400);
    const vid = await db(env).first('SELECT contexto, canal FROM cortex_videos WHERE id = ?', tarefa.video_id);
    const corr = await correcoesDoCanal(env, ag.usuario_id, vid && vid.canal);
    const r = await transcreverGroq(env, audio, request.headers.get('content-type') || 'audio/ogg',
      { palavras: true, idioma: 'pt', finalidade: 'ajuste do corte', contexto: [nomesCertos(corr), vid && vid.contexto].filter(Boolean).join('. ') });
    if (r.erro) return json({ erro: r.erro, esperar_s: r.esperar_s, pular: !r.esperar_s }, r.status || 502);
    const { A, B } = separarPartes(r.palavras || [], q('a'), q('la'), q('b'));
    const x = colarNaFala({ inicio: corte.inicio_s, fim: corte.fim_s }, A, B);
    if (!x.mudou) { await marcar(null); return json({ ok: true, mudou: false }); }
    const ajuste = JSON.stringify({ ini_antes: corte.inicio_s, fim_antes: corte.fim_s, ini: x.inicio, fim: x.fim });
    // o gancho continua dentro do corte
    const gi = corte.gancho_inicio_s == null ? null : Math.max(x.inicio, corte.gancho_inicio_s);
    const gf = corte.gancho_fim_s == null ? null : Math.min(x.fim, Math.max(gi ?? x.inicio, corte.gancho_fim_s));
    const u = await db(env).run(
      `UPDATE cortex_cortes SET inicio_s = ?, fim_s = ?, gancho_inicio_s = ?, gancho_fim_s = ?, fala_em = ?, fala_ajuste = ?, atualizado_em = ?
        WHERE id = ? AND inicio_s = ? AND fim_s = ? AND estado = 'triagem' AND legenda IS NULL AND fala_em IS NULL`,
      x.inicio, x.fim, gi, gf, iso, ajuste, iso, corte.id, corte.inicio_s, corte.fim_s);
    return json({ ok: true, mudou: !!u.meta.changes, inicio_s: x.inicio, fim_s: x.fim });
  }

  if (acao === 'concluir') {
    const corpo = await request.json().catch(() => ({}));
    const lotes = [["UPDATE cortex_tarefas SET estado = 'feita', progresso = NULL, erro = NULL, atualizada_em = ? WHERE id = ?", [iso, tarefa.id]]];
    if (tarefa.tipo === 'baixar_corte' && tarefa.corte_id && corpo.so_ficha) {
      // 18/11: so a ficha .txt (corte aprovado sem baixar): grava onde ficou, o estado nao muda.
      lotes.push(['UPDATE cortex_cortes SET arquivo_local = ?, erro = NULL, atualizado_em = ? WHERE id = ? AND baixar_fora = 1',
        [corpo.arquivo_local ? `${ag.nome}: ${String(corpo.arquivo_local).slice(0, 400)}` : null, iso, tarefa.corte_id]]);
    } else if (tarefa.tipo === 'baixar_corte' && tarefa.corte_id) {
      lotes.push([
        // 13/12: baixado_em = quando terminou (a gaveta mostra: dá para ver que o "Baixar de novo" rodou)
        "UPDATE cortex_cortes SET estado = 'edicao', arquivo_local = ?, qualidade = ?, baixado_em = ?, erro = NULL, atualizado_em = ? WHERE id = ? AND estado = 'download'",
        [corpo.arquivo_local ? `${ag.nome}: ${String(corpo.arquivo_local).slice(0, 400)}` : null,
         corpo.qualidade ? String(corpo.qualidade).slice(0, 600) : null, iso, iso, tarefa.corte_id]]);
    } else if (tarefa.tipo === 'enviar_youtube' && tarefa.corte_id) {
      // 24/11: o ID do vídeo no YouTube. O primeiro que chegar fica (nunca troca um ID por outro).
      // 25/11 (pedido do dono): enviado ao YouTube = publicado; o corte sai da Edição para Publicado.
      if (!ID_YOUTUBE.test(String(corpo.youtube_id || ''))) return json({ erro: 'o PC não mandou o ID do vídeo no YouTube' }, 400);
      lotes.push([`UPDATE cortex_cortes SET youtube_id = COALESCE(youtube_id, ?), youtube_estado = 'enviado', youtube_erro = NULL, youtube_em = ?,
                          estado = CASE WHEN estado = 'edicao' THEN 'publicado' ELSE estado END, atualizado_em = ?
                    WHERE id = ? AND NOT EXISTS (SELECT 1 FROM cortex_cortes o WHERE o.youtube_id = ? AND o.id <> ?)`,
        [corpo.youtube_id, iso, iso, tarefa.corte_id, corpo.youtube_id, tarefa.corte_id]]);
    }
    await db(env).batch(lotes);
    return json({ ok: true });
  }

  if (acao === 'devolver') {
    await db(env).run(
      "UPDATE cortex_tarefas SET estado = 'pendente', agente_id = NULL, pega_ate = NULL, progresso = NULL, atualizada_em = ? WHERE id = ?",
      iso, tarefa.id);
    // 24/11: envio devolvido (desligou, cota, acesso vencido) volta a "na fila", com o motivo.
    if (tarefa.tipo === 'enviar_youtube') {
      const corpo = await request.json().catch(() => ({}));
      await db(env).run("UPDATE cortex_cortes SET youtube_estado = 'fila', youtube_erro = ? WHERE id = ?",
        corpo.motivo ? `${ag.nome}: ${String(corpo.motivo).slice(0, 250)}` : null, tarefa.corte_id);
    }
    return json({ ok: true });
  }

  if (acao === 'falhar') {
    const corpo = await request.json().catch(() => ({}));
    const erro = String(corpo.erro || 'falha sem detalhe').slice(0, 300);
    const tentativas = tarefa.tentativas + 1;
    const fim = corpo.definitivo || tentativas >= MAX_TENTATIVAS;
    const lotes = [[
      'UPDATE cortex_tarefas SET estado = ?, tentativas = ?, erro = ?, agente_id = NULL, pega_ate = NULL, progresso = NULL, atualizada_em = ? WHERE id = ?',
      [fim ? 'falhou' : 'pendente', tentativas, erro, iso, tarefa.id]]];
    // 24/11: envio que ainda vai ser tentado de novo mostra o motivo no cartão (sem virar erro).
    if (!fim && tarefa.tipo === 'enviar_youtube') {
      lotes.push(["UPDATE cortex_cortes SET youtube_estado = 'fila', youtube_erro = ? WHERE id = ?", [`${ag.nome}: ${erro} (tento de novo)`.slice(0, 300), tarefa.corte_id]]);
    }
    if (fim) {
      const msg = `${ag.nome}: ${erro}`;
      // Foto que falhou nao e erro do video (o corte segue sem foto; "Tirar foto de novo" na gaveta).
      if (tarefa.tipo === 'legenda') lotes.push(['UPDATE cortex_cortes SET legenda_erro = ? WHERE id = ?', [msg.slice(0, 300), tarefa.corte_id]]);
      else if (tarefa.tipo === 'enviar_youtube') lotes.push(["UPDATE cortex_cortes SET youtube_estado = 'erro', youtube_erro = ? WHERE id = ?", [msg.slice(0, 300), tarefa.corte_id]]);
      else if (tarefa.tipo !== 'baixar_corte' && tarefa.tipo !== 'quadros') lotes.push(['UPDATE cortex_videos SET erro = ?, atualizado_em = ? WHERE id = ?', [msg, iso, tarefa.video_id]]);
      else if (tarefa.corte_id) lotes.push(['UPDATE cortex_cortes SET erro = ?, atualizado_em = ? WHERE id = ?', [msg, iso, tarefa.corte_id]]);
    }
    await db(env).batch(lotes);
    return json({ ok: true, desistiu: fim, tentativas });
  }

  return json({ erro: 'rota nao encontrada' }, 404);
}

// 19/11: video novo de um canal ja cortado antes herda o layout vertical do ultimo video desse
// canal (o streamer costuma manter a webcam no mesmo lugar). So se o video ainda nao tem layout.
// 19/11 (tarde): canal novo (sem historico) fica com o layout COM WEBCAM salvo por ultimo pelo
// dono - antes ficava "Nenhum" e o curto saia so horizontal, sem o vertical legendado.
// Autoria: Claude (Opus 5.5), Lab Hub, 19/11/2026.
async function herdarLayout(env, videoId) {
  await db(env).run(
    `UPDATE cortex_videos SET layout_id = COALESCE(
        (SELECT o.layout_id FROM cortex_videos o
          WHERE o.usuario_id = cortex_videos.usuario_id AND o.canal = cortex_videos.canal AND o.id <> cortex_videos.id
            AND o.layout_id IS NOT NULL ORDER BY o.id DESC LIMIT 1),
        (SELECT l.id FROM cortex_layouts l WHERE l.usuario_id = cortex_videos.usuario_id AND l.tipo = 'webcam'
          ORDER BY l.atualizado_em DESC, l.id DESC LIMIT 1))
      WHERE id = ? AND layout_id IS NULL`, videoId);
}

function versaoMin(v, min) {
  const p = String(v || '0').split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i++) { if ((p[i] || 0) !== min[i]) return (p[i] || 0) > min[i]; }
  return true;
}

// Junta frases curtas em blocos de ~10 s: menos linhas no banco e o roteiro da IA continua
// com o tempo de cada trecho. 23/11: era 30 s, e a IA só conseguia começar o curto no começo do
// bloco (até 30 s antes do momento-chave: o Short "começava frio"). Vale para textos novos.
function juntar(segs) {
  const limpos = segs
    .map((s) => ({ i: Number(s.i), f: Number(s.f), t: String(s.t || '').replace(/\s+/g, ' ').trim() }))
    .filter((s) => Number.isFinite(s.i) && Number.isFinite(s.f) && s.t)
    .sort((a, b) => a.i - b.i);
  const blocos = [];
  let atual = null;
  for (const s of limpos) {
    if (atual && s.i - atual.i < 10 && atual.t.length < 600) {
      atual.f = Math.max(atual.f, s.f);
      atual.t += ' ' + s.t;
    } else {
      atual = { i: Math.round(s.i * 10) / 10, f: s.f, t: s.t };
      blocos.push(atual);
    }
  }
  for (const b of blocos) { b.f = Math.round(Math.max(b.f, b.i) * 10) / 10; b.t = b.t.slice(0, 4000); }
  return blocos;
}

// Groq (API compativel com a da OpenAI): Whisper na nuvem, segundos por hora de audio.
// opc.palavras (19/11, legenda): pede tambem o tempo de CADA palavra. Se a Groq recusar o pedido
// (400), refaz sem e reparte o tempo de cada frase entre as palavras dela.
// ---- 20/11: filtro de frase inventada pelo Whisper ----
const FANTASMA = /amara\.org|legendas? (pela|por) comunidade|legendado por|transcri[çc][ãa]o (por|de) |subt[ií]tulos? (por|realizados)|obrigad[oa] por assistir|inscreva-se no canal|portugu[eê]s do brasil de um trecho|trecho de live,? com pontua|contexto e nomes:/i;
// o prompt que ia até a 2.6 ("Transcrição em português do Brasil de um trecho de live, com pontuação.")
const PROMPT_ANTIGO = 'transcrição português brasil trecho live pontuação contexto nomes';
const sem = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function palavrasChave(t) { return new Set(sem(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2)); }
function trechoRuim(s, eco, buraco) {
  const lp = Number(s.avg_logprob), ns = Number(s.no_speech_prob), cr = Number(s.compression_ratio);
  const txt = String(s.text || '');
  if (FANTASMA.test(txt)) return true;
  if (cr > 2.4) return true;                               // texto em loop ("GTA de GTA 6, GTA de GTA 6...")
  if (lp < -1) return true;                                // o próprio Whisper sem confiança
  if (ns > 0.5 && lp < -0.5) return true;                  // provável trecho sem fala
  if (buraco && (lp < -0.6 || ns > 0.35)) return true;     // buraco refeito: só fala clara entra
  // eco do prompt/contexto: quase todas as palavras do trecho estão no contexto
  const ws = sem(txt).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  if (ws.length >= 2 && ws.filter((w) => eco.has(w)).length / ws.length >= 0.85) return true;
  return false;
}
const NAO_NOME = new Set(['convidado', 'convidados', 'convidada', 'live', 'ex', 'eles', 'ela', 'ele', 'hoje', 'depois', 'durante', 'numa', 'num']);
// Só os NOMES do contexto escrito pelo dono (palavras com maiúscula e números: "Coringa, Tainá Costa, GTA 6").
function nomesDoContexto(ctx) {
  const vistos = new Set(), out = [];
  for (const m of String(ctx || '').matchAll(/\b[\p{Lu}][\p{L}'’]+(?:\s+(?:[\p{Lu}][\p{L}'’]+|\d+))*|\b[A-Z]{2,}\s?\d+\b/gu)) {
    const n = m[0].trim(); const k = n.toLowerCase();
    if (n.length > 2 && !vistos.has(k) && !NAO_NOME.has(k)) { vistos.add(k); out.push(n); }
  }
  return out.join(', ').slice(0, 160);
}

// 16/12: resposta em fluxo (ver rota texto/audio): espaço a cada 15 s até o JSON final.
function emFluxo(waitUntil, trabalho) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const enc = new TextEncoder();
  const bate = setInterval(() => { w.write(enc.encode(' ')).catch(() => {}); }, 15000);
  const feito = (async () => {
    let res;
    try { res = await trabalho(); } catch (e) { res = { erro: String(e.message || e).slice(0, 300), _status: 502 }; }
    clearInterval(bate);
    try { await w.write(enc.encode(JSON.stringify(res))); await w.close(); } catch { /* o PC desligou no meio */ }
  })();
  if (waitUntil) waitUntil(feito);
  return new Response(readable, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

// 14/12: "Rate limit reached for model `whisper-large-v3-turbo` ... on seconds of audio per day (ASD):
// Limit 28800, Used 28100, Requested 1800. Please try again in 23m20s." -> motivo curto + espera.
export function limiteGroq(txt) {
  let msg = '';
  try { msg = String((JSON.parse(txt).error || {}).message || ''); } catch { msg = String(txt || ''); }
  const h = (n) => { n = Math.round(n / 60); return n >= 60 ? `${Math.floor(n / 60)}h${String(n % 60).padStart(2, '0')}` : `${n} min`; };
  const t = msg.match(/try again in\s*((?:[\d.]+h)?(?:[\d.]+m(?!s))?(?:[\d.]+s)?)/i);
  let esperar_s = 0;
  if (t) for (const [, n, u] of t[1].matchAll(/([\d.]+)([hms])/g)) esperar_s += Number(n) * ({ h: 3600, m: 60, s: 1 })[u];
  const u = msg.match(/Used\s*(\d+)/i), l = msg.match(/Limit\s*(\d+)/i);
  const uso = u && l ? ` (${h(Number(u[1]))} de ${h(Number(l[1]))})` : '';
  const tipo = (msg.match(/\((ASD|ASH|RPD|RPM|RPH)\)/) || [])[1] || null;
  const motivo = /\(ASD\)|audio per day/i.test(msg) ? 'Groq: áudio do dia esgotado' + uso
    : /\(ASH\)|audio per hour/i.test(msg) ? 'Groq: áudio da hora esgotado' + uso
    : /\(RPD\)|requests per day/i.test(msg) ? 'Groq: pedidos do dia esgotados'
    : 'limite da Groq';
  return { motivo, esperar_s: Math.ceil(esperar_s), tipo, limite: l ? Number(l[1]) : null, usado: u ? Number(u[1]) : null };
}

// 14/12: reserva quando a Groq manda esperar muito: o Gemini (grátis) ouve o pedaço (até ~12 min)
// e devolve as frases com tempo. Menos preciso no tempo que o Whisper, mas o roteiro lê em blocos
// de ~10 s, então serve; a legenda dos Shorts continua sendo do Whisper (outra etapa).
const ESQ_FALAS = { type: 'object', properties: { segmentos: { type: 'array', items: { type: 'object',
  properties: { i: { type: 'number' }, f: { type: 'number' }, t: { type: 'string' } }, required: ['i', 'f', 't'] } } }, required: ['segmentos'] };
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
export async function transcreverGemini(env, audio, tipo, dur) {
  const { dados } = await perguntar(env,
    `Transcreva o áudio (trecho de live, ${Math.round(dur || 600)} s). Uma entrada por frase falada, até ~10 s cada, ` +
    'com "i" e "f" = segundos desde o início DESTE áudio e "t" = o que foi dito, em português do Brasil, como foi falado ' +
    '(gírias e palavrões inclusive). Não invente fala: música, barulho de jogo ou silêncio ficam de fora. Áudio sem fala = lista vazia.',
    ESQ_FALAS, { sistema: 'Você é um transcritor fiel de áudio de lives. Responde só o JSON pedido.', finalidade: 'texto', partes: [{ tipo, base64: b64(new Uint8Array(audio)) }] });
  const max = Number(dur) || 900;
  return (dados.segmentos || []).map((x) => ({ i: Math.min(Math.max(0, Number(x.i) || 0), max), f: Math.min(Math.max(0, Number(x.f) || 0), max + 5), t: String(x.t || '') }))
    .filter((x) => x.t.trim() && x.f >= x.i);
}

async function transcreverGroq(env, audio, tipo, opc = {}) {
  const pedir = (comPalavras) => {
    const form = new FormData();
    const ext = tipo.includes('ogg') ? 'ogg' : tipo.includes('mpeg') ? 'mp3' : tipo.includes('mp4') ? 'm4a' : 'webm';
    form.append('file', new Blob([audio], { type: tipo }), 'parte.' + ext);
    form.append('model', opc.palavras ? GROQ_MODELO_LEGENDA : GROQ_MODELO);
    if (opc.idioma) form.append('language', opc.idioma);
    // 20/11: NADA de frase de instrução no prompt - em gameplay (barulho, música) o Whisper não acha
    // fala e REPETE o prompt como se fosse fala ("...em português do Brasil de um trecho de live").
    // Vai só uma lista curta de nomes (do contexto da live), e nunca no buraco refeito.
    const vocab = !opc.buraco ? nomesDoContexto(opc.contexto) : '';
    if (vocab) form.append('prompt', vocab);
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');
    if (comPalavras) { form.append('timestamp_granularities[]', 'word'); form.append('timestamp_granularities[]', 'segment'); }
    return fetch(env.CORTEX_GROQ_URL || 'https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { authorization: 'Bearer ' + env.GROQ_API_KEY }, body: form,
    });
  };
  let r;
  try {
    r = await pedir(!!opc.palavras);
    if (opc.palavras && r.status === 400) r = await pedir(false);
  } catch {
    return { erro: 'Groq fora do ar (rede). O PC tenta de novo.', status: 502 };
  }
  if (r.status === 429) {
    // 14/12: a mensagem da Groq diz QUAL limite (áudio por hora/dia, pedidos) e quanto falta; vai ao painel.
    const txt = await r.text().catch(() => '');
    const lim = limiteGroq(txt);
    const esperar = Math.max(Number(r.headers.get('retry-after')) || 0, lim.esperar_s || 0) || 120;
    await registrarUso(env, { servico: 'groq', modelo: opc.palavras ? GROQ_MODELO_LEGENDA : GROQ_MODELO, finalidade: opc.finalidade || (opc.palavras ? 'legenda' : 'texto'),
      ok: false, limite_tipo: lim.tipo, limite: lim.limite, usado: lim.usado, livre_em: new Date(Date.now() + esperar * 1000).toISOString() });
    return { erro: 'Limite da Groq atingido; o PC espera e tenta de novo.', status: 429, esperar_s: esperar, motivo: lim.motivo };
  }
  if (!r.ok) {
    const txt = (await r.text().catch(() => '')).slice(0, 200);
    if (r.status === 401) return { erro: 'A Groq recusou a chave GROQ_API_KEY. Confira a chave no Cloudflare.', status: 503, definitivo: true };
    return { erro: `Groq respondeu ${r.status}: ${txt}`, status: 502 };
  }
  const j = await r.json();
  const segmentos = (j.segments || []).map((s) => ({ i: s.start, f: s.end, t: s.text }));
  // 14/12: painel "Cotas IA" - segundos de áudio que a Groq cobrou deste pedido
  const durAudio = Number(j.duration) || Math.max(0, ...segmentos.map((x) => Number(x.f) || 0));
  await registrarUso(env, { servico: 'groq', modelo: opc.palavras ? GROQ_MODELO_LEGENDA : GROQ_MODELO, finalidade: opc.finalidade || (opc.palavras ? 'legenda' : 'texto'), audio_s: durAudio });
  if (!opc.palavras) return { segmentos };
  let palavras = (j.words || []).map((w) => ({ p: String(w.word || '').trim(), i: Number(w.start), f: Number(w.end) }))
    .filter((w) => w.p && Number.isFinite(w.i) && Number.isFinite(w.f));
  // 19/11 + 20/11: o Whisper "inventa" frase em trecho sem fala (gameplay, música): tira as palavras
  // dos trechos que ele mesmo marca como duvidosos (nota baixa, "sem fala", texto em loop), dos que
  // repetem o prompt/contexto e das frases-fantasma conhecidas. No buraco refeito, régua mais dura.
  const eco = palavrasChave(nomesDoContexto(opc.contexto) + ' ' + PROMPT_ANTIGO);
  const ruins = (j.segments || []).filter((s) => trechoRuim(s, eco, !!opc.buraco)).map((s) => [Number(s.start), Number(s.end)]);
  if (ruins.length) palavras = palavras.filter((w) => !ruins.some(([a, b]) => w.i >= a - 0.05 && w.f <= b + 0.05));
  if (!palavras.length) {
    // sem tempo por palavra: reparte o tempo da frase pelo tamanho de cada palavra
    for (const s of segmentos) {
      const ps = String(s.t || '').trim().split(/\s+/).filter(Boolean);
      const total = ps.reduce((n, x) => n + x.length, 0) || 1;
      let t = Number(s.i);
      for (const x of ps) { const d = (Number(s.f) - Number(s.i)) * (x.length / total); palavras.push({ p: x, i: t, f: t + d }); t += d; }
    }
  }
  palavras = palavras.slice(0, 20000).map((w) => ({ p: w.p.slice(0, 40), i: Math.round(w.i * 100) / 100, f: Math.round(Math.max(w.f, w.i) * 100) / 100 }));
  return { segmentos, palavras, idioma: j.language || null, descartados: ruins.slice(0, 200) };
}

// 04/12: o que o PC precisa para a abertura do longo. Tempos contados do INÍCIO DO CORTE.
// Gancho: o marcado no corte; sem ele, ~3 s antes do pico mais forte (cortex_cortes.sinal).
// Duração do trecho: 4 a 8 s. Texto embaixo: a frase do gancho (vazia = sem texto).
export async function dadosAbertura(env, usuarioId, corte, video) {
  const dur = corte.fim_s - corte.inicio_s;
  let gi = null, gf = null;
  if (corte.gancho_inicio_s != null && corte.gancho_fim_s != null) { gi = corte.gancho_inicio_s; gf = corte.gancho_fim_s; }
  else {
    let s = null; try { s = JSON.parse(corte.sinal || 'null'); } catch { s = null; }
    const pico = s && Number(s.s ?? s.t ?? s.segundo);
    if (Number.isFinite(pico) && pico >= corte.inicio_s && pico <= corte.fim_s) { gi = pico - 3; gf = pico + 5; }
  }
  let gancho = null;
  if (gi != null) {
    const ini = Math.max(0, Math.round(gi - corte.inicio_s));
    const tam = Math.min(8, Math.max(4, Math.round(gf - gi)));
    if (ini + tam <= dur) gancho = { ini, dur: tam };
  }
  const cfg = await configYoutube(env, usuarioId);
  return {
    titulo: String(corte.titulo || '').trim().slice(0, 120),
    // 09/12 (pedido do dono): o gancho do longo passa SEM a frase escrita por cima; só a logo e o
    // título no cartão depois dele. Vazio = o agente (3.4.0+) não escreve nada no trecho do gancho.
    texto_gancho: '',
    contexto: String(corte.abertura_contexto || (video && video.canal) || '').trim().slice(0, 80).toLocaleUpperCase('pt-BR'),
    gancho, logo: cfg.logo_abertura, animacao: cfg.animacao,   // 05/12 (3.6.0): peças animadas escolhidas no painel
    sons: sonsParaPc(cfg),                                     // 11/12 (3.9.0): efeitos sonoros (null = desligados)
    edicao: cfg.edicao,                                        // 11/12 (3.9.0): marca d'água, "curta e se inscreva", corte do "sem sinal"
  };
}
