// projetos/jean/motor.js - o "cerebro" da Jean. Hoje: Gemini no plano GRATUITO.
//
// A tela e as rotas nao sabem qual modelo responde: falam com `responder()`, que devolve
// pedacos de texto conforme chegam. Trocar de Gemini para Claude (se um dia valer pagar)
// e trocar este arquivo, sem mexer em mais nada.
//
// Modelos (conferidos na tabela de precos do Google em 13/11/2026, ambos com plano gratis):
//   principal  gemini-3.8-flash        (estavel)
//   reserva    gemini-3.5-flash-lite   (usado se o principal bater limite ou sair do ar)
// Podem ser trocados sem codigo pelas variaveis JEAN_MODELO e JEAN_MODELO_RESERVA no Pages.
//
// Ferramentas (etapa 3): o modelo pode pedir uma consulta ou propor uma acao
// (functionCall). O motor chama `executar`, devolve o resultado (functionResponse) e o
// modelo continua, em ate MAX_RODADAS. As partes que o modelo mandou voltam EXATAMENTE como
// vieram: o Gemini 3 assina as chamadas (thoughtSignature) e recusa historico alterado.
//
// Tempo (14/11/2026, erro 524 no ar): o modelo pensava em silencio antes da 1a palavra e
// a chamada passava de 100 s sem resposta, quando a Cloudflare corta. Por isso: pensamento
// curto (JEAN_PENSAMENTO, padrao "low") e includeThoughts, para o resumo do pensamento ir
// chegando e a conexao nao ficar parada. 524/504 tambem caem para o modelo reserva.
//
// ⚠️ Plano gratis: o Google pode usar o conteudo para melhorar os produtos dele, e ha
// limite de pedidos por minuto e por dia. Ver projetos/jean/PROJETO.md.
//
// Modo simulado (JEAN_SIMULADO=1): responde sem chamar ninguem. Existe para testar a tela
// nesta maquina, onde a chave NAO pode morar (regra da casa).
//
// Autoria: Claude (Opus 5.5), Lab Hub, 13/11/2026.

// JEAN_GEMINI_API: so para teste local (um Gemini de mentira que devolve 503); em producao fica vazio.
import { ocultar, ocultarEmTudo, contarOcultos } from './escudo.js';

const urlBase = (env) => (env.JEAN_GEMINI_API || 'https://generativelanguage.googleapis.com/') + 'v1beta/models/';
const MAX_RODADAS = 6;
const PRAZO_INICIO_MS = 90000;   // para o Google comecar a responder
const PRAZO_SILENCIO_MS = 60000; // sem nenhum byte no meio da resposta

/**
 * Chave do Gemini SO da Jean (JEAN_GEMINI_API_KEY, projeto proprio no Google, criada pelo
 * dono em 15/12/2026). Separada da GEMINI_API_KEY do Cortex para uma nao gastar a cota da
 * outra: sem reserva na chave do Cortex, de proposito. (Claude, 15/12/2026)
 */
export function chaveDaJean(env) {
  if (!env.JEAN_GEMINI_API_KEY) throw new ErroMotor('A chave do Gemini da Jean (JEAN_GEMINI_API_KEY) não está configurada no Pages.', 503);
  return env.JEAN_GEMINI_API_KEY;
}

export class ErroMotor extends Error {
  constructor(mensagem, status) { super(mensagem); this.status = status; }
}

// 22/12 no ar: dois "O Gemini não respondeu (erro 503)", às 14:48 e às 19:17 (Telegram). O
// Google estava sobrecarregado e a Jean desistia depois de UMA tentativa em cada modelo. Agora,
// em erro passageiro (sobrecarga, limite por minuto), espera um pouco e repete a mesma
// sequência, até 2 vezes (uns 8 s a mais no pior caso). Demora (504/524) não repete: já esperou
// demais. Cota do DIA acabada também não: só volta na virada do dia do Google. (Claude, 23/12)
const ESPERAS_MS = [2500, 6000];
const ehPassageiro = (status) => [429, 500, 502, 503].includes(status);
async function comPaciencia(tentar) {
  for (let i = 0; ; i++) {
    try { return await tentar(); }
    catch (e) {
      if (!e || !e.passageiro) throw e;
      if (i >= ESPERAS_MS.length) {
        e.message = e.message.replace(/ Tente de novo em instantes\.$/, '') + ` Tentei ${i + 1} vezes; o Google está sobrecarregado.`;
        throw e;
      }
      console.error('[jean/motor] erro passageiro', e.status, '- nova tentativa em', ESPERAS_MS[i], 'ms');
      await new Promise((ok) => setTimeout(ok, ESPERAS_MS[i]));
    }
  }
}

// A cota gratuita do dia vira à meia-noite do Pacífico (05:00 ou 04:00 em Brasília, conforme o
// horário de verão de lá). Devolve a hora em Brasília, "05:00".
export function voltaDaCotaDoDia(agora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(agora).map((x) => [x.type, x.value]));
  const passou = (Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000;
  const volta = new Date(agora.getTime() + 864e5 - passou + 60e3);
  return volta.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}

/**
 * Gera { texto } a cada pedaco, { acao } quando uma proposta vira cartao e, no fim,
 * { fim: true, motor, entrada, saida, ferramentas }.
 * historico: [{ papel: 'usuario'|'jean', conteudo }] terminando na fala do usuario.
 * ferramentas: declaracoes (functionDeclarations); executar(nome, args) -> { resposta, acao? }
 */
export async function* responder(env, { sistema, historico, ferramentas, executar, propostas = [], pensamento }) {
  if (env.JEAN_SIMULADO === '1') { yield* simulado(historico, executar); return; }
  const chave = chaveDaJean(env);

  // 29/12 (filtro do que sai, escudo.js): CPF, cartao, senha, chave Pix e chaves de API viram
  // "[... oculto]" antes de qualquer texto ir ao Google. Falas da propria Jean tambem passam.
  let ocultos = 0;
  const filtrar = (t) => { const r = ocultar(t); ocultos += r.n; return r.texto; };
  const contents = historico.map((m) => ({ role: m.papel === 'jean' ? 'model' : 'user', parts: [{ text: filtrar(m.conteudo) }] }));
  sistema = filtrar(sistema);
  // Configuracoes de pensamento, da preferida para a mais simples: se o Google recusar uma
  // (nome de nivel diferente num modelo), cai para a seguinte em vez de falhar.
  const pensamentos = [
    // Resposta que vai ser FALADA: pensamento minimo (14/11, conversa por voz lenta no PC).
    { thinkingConfig: { thinkingLevel: pensamento || env.JEAN_PENSAMENTO || 'LOW', includeThoughts: true } },
    { thinkingConfig: { includeThoughts: true } },
    null,
  ];
  const base = { systemInstruction: { parts: [{ text: sistema }] }, generationConfig: pensamentos.shift() };
  if (ferramentas && ferramentas.length) base.tools = [{ functionDeclarations: ferramentas }];

  let modelos = [env.JEAN_MODELO || 'gemini-3.8-flash', env.JEAN_MODELO_RESERVA || 'gemini-3.5-flash-lite'];
  let entrada = 0, saida = 0;
  const usadas = [];
  let textoTurno = '';

  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    let r;
    for (;;) {
      try {
        const corpo = { ...base, contents };
        if (!corpo.generationConfig) delete corpo.generationConfig;
        r = await chamar(env, modelos, JSON.stringify(corpo), rodada);
        break;
      } catch (e) {
        if (!e.recusouPensamento || !base.generationConfig) throw e;
        base.generationConfig = pensamentos.shift();
      }
    }
    // Depois da primeira resposta, fica no mesmo modelo: as assinaturas sao dele. Sem
    // modelo reserva nessas rodadas, o plano B e tentar o mesmo de novo (14/11: o 524 veio
    // justamente na 2a rodada, com a ficha dentro).
    modelos = [r.modelo, r.modelo];
    let fimLeitura = null;
    for await (const p of lerSSE(r.resposta)) {
      if (p.texto) { textoTurno += p.texto; yield { texto: p.texto }; }
      else fimLeitura = p;
    }
    entrada += fimLeitura.entrada || 0;
    saida += fimLeitura.saida || 0;

    const chamadas = fimLeitura.partes.filter((p) => p.functionCall);
    if (!chamadas.length && executar && propostas.length && anunciouSemChamar(textoTurno, usadas, propostas)) {
      // 14/11 no ar: a Jean escreveu "preparei uma tarefa, confirme no cartao" sem chamar a
      // ferramenta, e o cartao nao existia. Aqui o servidor cobra a chamada, com o modo
      // ANY (o Gemini e obrigado a chamar uma das ferramentas de proposta).
      contents.push({ role: 'model', parts: fimLeitura.partes });
      yield* cobrarProposta(env, r.modelo, base, contents, propostas, executar, usadas);
      await contarOcultos(env, ocultos);
      yield { fim: true, motor: r.modelo, entrada, saida, ferramentas: usadas, rodadas: rodada + 1 };
      return;
    }

    if (!chamadas.length || !executar) {
      if (fimLeitura.bloqueio) yield { texto: `\n\n_(O Gemini interrompeu esta resposta: ${fimLeitura.bloqueio}.)_` };
      await contarOcultos(env, ocultos);
      yield { fim: true, motor: r.modelo, entrada, saida, ferramentas: usadas, rodadas: rodada + 1 };
      return;
    }

    contents.push({ role: 'model', parts: fimLeitura.partes });
    const respostas = [];
    for (const c of chamadas) {
      const { name, args } = c.functionCall;
      usadas.push(name);
      const feito = await executar(name, args || {});
      if (feito.acao) yield { acao: feito.acao };
      const limpo = ocultarEmTudo(feito.resposta);
      ocultos += limpo.n;
      respostas.push({ functionResponse: { name, response: limpo.valor } });
    }
    contents.push({ role: 'user', parts: respostas });
  }
  yield { texto: '\n\n_(Parei aqui: foram consultas demais para uma mensagem só.)_' };
  await contarOcultos(env, ocultos);
  yield { fim: true, motor: modelos[0], entrada, saida, ferramentas: usadas, rodadas: MAX_RODADAS };
}

// O texto diz que ha uma proposta/cartao esperando, mas nenhuma ferramenta de proposta
// foi chamada neste turno.
function anunciouSemChamar(texto, usadas, propostas) {
  if (usadas.some((n) => propostas.includes(n))) return false;
  return /(no cart[aã]o|confirm(e|ar) (a|o|no|na|abaixo)|preparei (uma|a|o)|propus|deixei (pronta|pronto)|aguardando (a )?(sua )?confirma)/i.test(texto);
}

async function* cobrarProposta(env, modelo, base, contents, propostas, executar, usadas) {
  const corpo = {
    ...base,
    contents: [...contents, { role: 'user', parts: [{ text: '[Aviso do sistema, não do dono] Você anunciou uma proposta, mas não chamou a ferramenta, então o cartão não apareceu. Chame AGORA a ferramenta da proposta que você anunciou, com os mesmos dados. Não escreva texto.' }] }],
    toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: propostas } },
  };
  if (!corpo.generationConfig) delete corpo.generationConfig;
  const falhou = '\n\n_(A proposta não chegou a virar cartão. Peça de novo: "crie o cartão dessa tarefa".)_';
  let fim = null;
  try {
    const r = await chamar(env, [modelo, modelo], JSON.stringify(corpo), 99);
    for await (const p of lerSSE(r.resposta)) if (!p.texto) fim = p;
  } catch (e) {
    console.error('[jean/motor] cobrar proposta', e && e.message);
    yield { texto: falhou };
    return;
  }
  const chamadas = (fim ? fim.partes : []).filter((p) => p.functionCall && propostas.includes(p.functionCall.name));
  let cartoes = 0;
  for (const c of chamadas) {
    usadas.push(c.functionCall.name);
    const feito = await executar(c.functionCall.name, c.functionCall.args || {});
    if (feito.acao) { cartoes++; yield { acao: feito.acao }; }
  }
  if (!cartoes) yield { texto: falhou };
}

function chamar(env, modelos, corpo, rodada) {
  return comPaciencia(() => chamarUmaVez(env, modelos, corpo, rodada));
}

async function chamarUmaVez(env, modelos, corpo, rodada) {
  let ultimoErro = null;
  for (const modelo of modelos) {
    const inicio = Date.now();
    // 14/11 no ar: a conversa por voz ficou "pensando" para sempre. Nada aqui pode esperar
    // sem prazo: 90 s para o Google comecar a responder.
    let r;
    try {
      r = await fetch(`${urlBase(env)}${encodeURIComponent(modelo)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': chaveDaJean(env) },
        body: corpo,
        signal: AbortSignal.timeout(PRAZO_INICIO_MS),
      });
    } catch (e) {
      console.error('[jean/motor]', modelo, 'sem resposta', e && e.name);
      ultimoErro = new ErroMotor(`O Gemini não começou a responder em ${PRAZO_INICIO_MS / 1000} s (${modelo}, rodada ${rodada + 1}). Tente de novo.`, 504);
      continue;
    }
    if (r.ok) return { modelo, resposta: r };
    ultimoErro = await erroDoGoogle(r, modelo, Math.round((Date.now() - inicio) / 1000), rodada + 1);
    // Limite, modelo inexistente, fora do ar ou demorado demais: tenta a reserva.
    // Chave errada ou pedido recusado: nao adianta.
    if (![404, 429, 500, 502, 503, 504, 524].includes(r.status)) break;
  }
  throw ultimoErro;
}

async function erroDoGoogle(r, modelo, segundos, rodada) {
  const e = await erroDoGoogleSemMarca(r, modelo, segundos, rodada);
  e.passageiro = ehPassageiro(r.status) && !e.diario;
  return e;
}

async function erroDoGoogleSemMarca(r, modelo, segundos, rodada) {
  const corpo = await r.text().catch(() => '');
  console.error('[jean/motor]', modelo, r.status, `${segundos}s rodada ${rodada}`, corpo.slice(0, 500));
  if (r.status === 429 && /PerDay/i.test(corpo)) {
    const e = new ErroMotor(`A cota gratuita do dia do Gemini da Jean acabou (${modelo}). Volta por volta das ${voltaDaCotaDoDia()}.`, 429);
    e.diario = true;
    return e;
  }
  if (r.status === 429) return new ErroMotor('O limite gratuito do Gemini foi atingido. Espere um minuto e tente de novo (se persistir, o limite do dia acabou e volta amanhã).', 429);
  if (r.status === 400 && /API key/i.test(corpo)) return new ErroMotor('A chave do Gemini foi recusada pelo Google. Confira o secret JEAN_GEMINI_API_KEY no Pages.', 502);
  if (r.status === 403) return new ErroMotor('O Google recusou o acesso com esta chave (403). Confira se a chave é do Google AI Studio e está ativa.', 502);
  if (r.status === 400 && /thinking/i.test(corpo)) { const e = new ErroMotor('O modelo recusou a configuração de pensamento.', 502); e.recusouPensamento = true; return e; }
  if (r.status === 524 || r.status === 504) return new ErroMotor(`O Gemini demorou demais para responder (erro ${r.status}, ${modelo}, rodada ${rodada}, ${segundos} s). Tente de novo; se repetir, peça algo mais curto.`, 504);
  return new ErroMotor(`O Gemini não respondeu (erro ${r.status}, ${modelo}). Tente de novo em instantes.`, 502);
}

// Le o streaming do Google. Gera { texto } e termina com { partes, entrada, saida, bloqueio },
// onde `partes` sao TODAS as partes recebidas, intactas (para devolver ao modelo).
async function* lerSSE(r) {
  const leitor = r.body.getReader();
  const dec = new TextDecoder();
  let resto = '';
  const partes = [];
  let entrada = 0, saida = 0, bloqueio = null;
  for (;;) {
    // Leitura com prazo: se o Google parar de mandar no meio, desiste em vez de esperar
    // para sempre (era o que deixava a tela "pensando" sem fim).
    let prazo;
    const { value, done } = await Promise.race([
      leitor.read(),
      new Promise((_, falha) => { prazo = setTimeout(() => falha(new ErroMotor(`O Gemini parou de mandar a resposta no meio (${PRAZO_SILENCIO_MS / 1000} s sem nada). Tente de novo.`, 504)), PRAZO_SILENCIO_MS); }),
    ]).catch((e) => { leitor.cancel().catch(() => {}); throw e; }).finally(() => clearTimeout(prazo));
    if (done) break;
    resto += dec.decode(value, { stream: true });
    let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i).trim();
      resto = resto.slice(i + 1);
      if (!linha.startsWith('data:')) continue;
      let ev;
      try { ev = JSON.parse(linha.slice(5)); } catch { continue; }
      const cand = ev.candidates && ev.candidates[0];
      for (const p of (cand && cand.content && cand.content.parts) || []) {
        partes.push(p);
        if (p.text && !p.thought) yield { texto: p.text };
      }
      if (cand && cand.finishReason && !['STOP', 'MAX_TOKENS'].includes(cand.finishReason)) bloqueio = cand.finishReason;
      if (ev.promptFeedback && ev.promptFeedback.blockReason) bloqueio = ev.promptFeedback.blockReason;
      if (ev.usageMetadata) {
        entrada = ev.usageMetadata.promptTokenCount ?? entrada;
        saida = (ev.usageMetadata.candidatesTokenCount ?? 0) + (ev.usageMetadata.thoughtsTokenCount ?? 0);
      }
    }
  }
  yield { partes, entrada, saida, bloqueio };
}

// Sem chamar ninguem. Se a mensagem pedir "tarefa" ou "lembre", simula a proposta (cartao)
// para testar o fluxo de confirmacao na tela.
async function* simulado(historico, executar) {
  const ultima = historico[historico.length - 1]?.conteudo || '';
  const usadas = [];
  if (/Responda SÓ com JSON/.test(ultima)) { // plano de missao (teste local)
    yield { texto: '```json\n{"etapas": ["Ler a ficha do projeto", "Propor uma tarefa de teste"]}\n```' };
    yield { fim: true, motor: 'simulado', entrada: 0, saida: 0, ferramentas: usadas };
    return;
  }
  if (executar && /teste do escudo/i.test(ultima)) { // 29/12: pesquisa e depois lista (teste local do escudo)
    usadas.push('pesquisar_na_internet', 'lista_adicionar');
    await executar('pesquisar_na_internet', { pergunta: 'teste' });
    const f = await executar('lista_adicionar', { lista: 'compras', itens: ['item do teste do escudo'] });
    if (f.acao) yield { acao: f.acao };
  }
  if (executar && /tarefa/i.test(ultima)) {
    usadas.push('criar_tarefa');
    const f = await executar('criar_tarefa', { projeto: 'jean', titulo: 'Testar a tarefa simulada', detalhe: ultima.slice(0, 200) });
    if (f.acao) yield { acao: f.acao };
  }
  if (executar && /marmita/i.test(ultima)) { // lembrete simples (teste local)
    usadas.push('criar_lembrete');
    await executar('criar_lembrete', { texto: 'pedir marmita', em_minutos: 1 });
  } else if (executar && /lembr/i.test(ultima)) {
    usadas.push('lembrar');
    const f = await executar('lembrar', { texto: 'Prefere respostas curtas (teste simulado)', tipo: 'preferencia' });
    if (f.acao) yield { acao: f.acao };
  }
  // 19/12: comandar o Cortex (teste local)
  let consulta = '';
  if (executar && /^bom dia/i.test(ultima.trim())) { // 20/12: "bom dia" (teste local)
    usadas.push('resumo_do_dia');
    const f = await executar('resumo_do_dia', {});
    consulta += '\n\n```json\n' + JSON.stringify(f.resposta).slice(0, 1500) + '\n```\n';
  }
  if (executar && /o matheus|seu criador/i.test(ultima)) { // 20/12: modo visitante (teste local)
    usadas.push('modo_visitante');
    const f = await executar('modo_visitante', { motivo: 'falou do dono na terceira pessoa', trecho: ultima.slice(0, 120) });
    consulta += '\n\n```json\n' + JSON.stringify(f.resposta) + '\n```\n';
  }
  // 21/12: listas, timer e resumo da semana (teste local)
  for (const [re, nome, args] of [[/manda a lista/i, 'lista_no_telegram', { lista: 'compras' }], [/resumo da semana/i, 'resumo_da_semana', {}], [/quanto falta/i, 'listar_lembretes', {}], [/apaga a lista/i, 'apagar_lista', { lista: 'compras' }], [/^pesquise /i, 'pesquisar_na_internet', { pergunta: ultima.slice(9, 200) }], [/organiza o caderno/i, 'caderno_ver', {}]]) {
    if (!executar || !re.test(ultima)) continue;
    usadas.push(nome);
    const f = await executar(nome, args);
    if (f.acao) yield { acao: f.acao };
    consulta += '\n\n```json\n' + JSON.stringify(f.resposta).slice(0, 1500) + '\n```\n';
  }
  if (executar && /organiza o caderno/i.test(ultima)) { // 21/12: mover a ideia mais nova para o Cortex (teste local)
    const v = await executar('caderno_ver', {});
    const ideia = v.resposta && v.resposta.ideias && v.resposta.ideias[0];
    if (ideia) { usadas.push('mover_ideia'); const g = await executar('mover_ideia', { ideia_id: ideia.numero, projeto: 'cortex', como: 'nota' }); if (g.acao) yield { acao: g.acao }; }
  }
  if (executar && /por que .*jean/i.test(ultima)) { // 20/12: motivo do nome (teste local)
    usadas.push('motivo_do_nome');
    const f = await executar('motivo_do_nome', {});
    consulta = '\n\n```json\n' + JSON.stringify(f.resposta) + '\n```\n';
  }
  if (executar && /cortex/i.test(ultima)) {
    usadas.push('cortex_situacao');
    const f = await executar('cortex_situacao', {});
    consulta = '\n\n```json\n' + JSON.stringify(f.resposta).slice(0, 1500) + '\n```\n';
    const tentar = ultima.match(/tentar de novo (?:o )?v[ií]deo (\d+)/i), link = ultima.match(/https?:\/\/\S+/);
    const puxar = ultima.match(/puxar o resto (?:do )?v[ií]deo (\d+)/i);
    const pedido = tentar ? ['cortex_tentar_de_novo', { video_id: Number(tentar[1]) }] : puxar ? ['cortex_puxar_resto', { video_id: Number(puxar[1]) }] : link ? ['cortex_adicionar_video', { link: link[0] }] : null;
    if (pedido) {
      usadas.push(pedido[0]);
      const g = await executar(pedido[0], pedido[1]);
      if (g.acao) yield { acao: g.acao }; else consulta += '\nRecusado antes do cartão: ' + JSON.stringify(g.resposta) + '\n';
    }
  }
  const texto = `**Modo simulado** (sem chamar o Gemini).\n\nVocê disse: "${ultima.slice(0, 200)}"${consulta}\n\n` +
    (usadas.length ? 'Preparei a proposta abaixo; confirme no cartão.\n\n' : '') +
    'Exemplo de lista:\n\n- item um\n- item `dois`\n\n```js\nconsole.log("Jean");\n```\n\nFim do teste.';
  for (const pedaco of texto.match(/[\s\S]{1,12}/g)) {
    await new Promise((ok) => setTimeout(ok, 25));
    yield { texto: pedaco };
  }
  yield { fim: true, motor: 'simulado', entrada: 0, saida: 0, ferramentas: usadas };
}

// ======================================================================= VOZ (etapa 4)
// Decidido em 14/11/2026. O dono pediu edge-tts (voz do "Ler em voz alta" do Edge). Nao
// foi usado: nao e API oficial (imita o navegador Edge e contorna a trava Sec-MS-GEC que
// a Microsoft criou para barrar esse uso), quebra quando a Microsoft muda a trava, a
// biblioteca e AGPL e exige Node (nao roda no Pages). No lugar: a voz OFICIAL do Gemini,
// mesma chave, plano gratis. Reserva: a voz do proprio navegador (na tela).

/**
 * Modo B: o Gemini OUVE o audio gravado e devolve { transcricao, tom }. O audio nao fica
 * guardado em lugar nenhum: so a transcricao vai para a conversa.
 */
export async function transcrever(env, bytes, mime, nomes = [], { chamada = false, outrosNomes = [] } = {}) {
  if (env.JEAN_SIMULADO === '1') return { transcricao: 'Mensagem de voz simulada: crie uma tarefa de teste', tom: 'calmo (simulado)' };
  const chave = chaveDaJean(env);
  const corpo = JSON.stringify({
    contents: [{ role: 'user', parts: [
      { inlineData: { mimeType: mime, data: paraBase64(bytes) } },
      { text: `Transcreva fielmente este áudio em português do Brasil, com pontuação. A assistente se chama Jean, pronunciado em inglês "Djin" (/dʒiːn/): quando ouvir "Djin", "Gin", "Jin", "Jim", "Tim" ou "Din" chamando a assistente, escreva "Jean".${outrosNomes.length ? ' Para chamá-la, também podem dizer ' + outrosNomes.map((n) => `"${n}"`).join(' ou ') + ': escreva assim.' : ''}${nomes.length ? ' Nomes próprios que podem aparecer (escreva assim): ' + nomes.join(', ') + '.' : ''} ${chamada ? ' Este trecho foi gravado porque o aparelho ouviu alguém chamar a assistente pelo nome: se a primeira palavra soar como "Djin", "Gin", "Jin", "Jim", "Tim", "Din", "Gene", "Dean" ou "Jeans", ela é o nome e se escreve "Jean".' : ''} Não repita palavras nem trechos. Em "tom", descreva em poucas palavras o tom de voz e a intenção (ex.: "animado, com pressa"). Se não houver fala compreensível, devolva transcricao vazia.` },
    ] }],
    generationConfig: {
      // Transcrever nao precisa raciocinar: pensamento minimo deixa bem mais rapido.
      thinkingConfig: { thinkingLevel: 'MINIMAL' },
      responseMimeType: 'application/json',
      responseSchema: { type: 'object', properties: { transcricao: { type: 'string' }, tom: { type: 'string' } }, required: ['transcricao'] },
    },
  });
  // Modelo leve primeiro (mais rapido para so transcrever); o principal fica de reserva.
  const modelos = [env.JEAN_MODELO_TRANSCRICAO || 'gemini-3.5-flash-lite', env.JEAN_MODELO || 'gemini-3.8-flash'];
  return comPaciencia(async () => {
    let ultimoErro = null, semPensamento = null;
    for (let k = 0; k < modelos.length; k++) {
      const modelo = modelos[k];
      const inicio = Date.now();
      let r;
      try {
        r = await fetch(`${urlBase(env)}${encodeURIComponent(modelo)}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave }, body: semPensamento || corpo,
          signal: AbortSignal.timeout(PRAZO_INICIO_MS),
        });
      } catch (e) {
        ultimoErro = new ErroMotor(`O Gemini não ouviu o áudio em ${PRAZO_INICIO_MS / 1000} s (${modelo}). Tente de novo.`, 504);
        continue;
      }
      if (r.ok) {
        const j = await r.json();
        const texto = (j.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
        let saida = {};
        try { saida = JSON.parse(texto); } catch { saida = { transcricao: texto }; }
        return { transcricao: semRepeticao(saida.transcricao), tom: String(saida.tom || '').trim(), motor: modelo, ms: Date.now() - inicio };
      }
      ultimoErro = await erroDoGoogle(r, modelo, Math.round((Date.now() - inicio) / 1000), 1);
      // Modelo que nao aceita o nivel de pensamento: repete o mesmo sem ele.
      if (ultimoErro.recusouPensamento && !semPensamento) {
        const c = JSON.parse(corpo); delete c.generationConfig.thinkingConfig; semPensamento = JSON.stringify(c); k--; continue;
      }
      if (![404, 429, 500, 502, 503, 504, 524].includes(r.status)) break;
    }
    throw ultimoErro;
  });
}

// 20/12 (dono: "Jean, que horas são?" virou "Que horas são?, que horas são?"): o mesmo
// trecho dito uma vez e escrito duas, colado. Um bloco de 2+ palavras repetido LOGO EM
// SEGUIDA fica uma vez só (vale a pontuação do fim da segunda cópia). Frase inteira de 1
// palavra repetida ("não não") é fala normal e fica.
export function semRepeticao(texto) {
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

// Base64 em pedacos (String.fromCharCode com lista grande estoura a pilha).
// ------------------------------------------------------------------ pesquisa e foto (21/12)
// Uma chamada separada, sem as ferramentas da Jean: o Gemini responde com a Busca Google ligada
// (ou olhando a imagem) e a Jean usa o resultado na conversa. Assim a busca e a imagem nunca
// se misturam com as ferramentas que mudam algo.
async function geminiSimples(env, corpo, { leve = false } = {}) {
  const chave = chaveDaJean(env);
  const modelos = leve ? [env.JEAN_MODELO_TRANSCRICAO || 'gemini-3.5-flash-lite', env.JEAN_MODELO || 'gemini-3.8-flash'] : [env.JEAN_MODELO || 'gemini-3.8-flash', env.JEAN_MODELO_RESERVA || 'gemini-3.5-flash-lite'];
  return comPaciencia(async () => {
    let ultimoErro = null;
    for (const modelo of modelos) {
      const inicio = Date.now();
      let r;
      try {
        r = await fetch(`${urlBase(env)}${encodeURIComponent(modelo)}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave }, body: JSON.stringify(corpo),
          signal: AbortSignal.timeout(PRAZO_INICIO_MS),
        });
      } catch (e) { ultimoErro = new ErroMotor(`O Gemini não respondeu em ${PRAZO_INICIO_MS / 1000} s (${modelo}).`, 504); continue; }
      if (r.ok) return { j: await r.json(), modelo };
      ultimoErro = await erroDoGoogle(r, modelo, Math.round((Date.now() - inicio) / 1000), 1);
      if (![404, 429, 500, 502, 503, 504, 524].includes(r.status)) break;
    }
    throw ultimoErro;
  });
}
const textoDe = (j) => (j.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();

/** Pesquisa na internet (Busca Google do Gemini). Devolve { resposta, fontes: [{ titulo, url }] }. */
export async function pesquisarNaInternet(env, pergunta) {
  if (env.JEAN_SIMULADO === '1') return { resposta: `(simulado) Resultado da pesquisa sobre: ${pergunta}`, fontes: [{ titulo: 'exemplo.com', url: 'https://exemplo.com' }] };
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
  const { j } = await geminiSimples(env, {
    contents: [{ role: 'user', parts: [{ text: `Hoje é ${hoje} (Brasil). Pesquise na internet e responda em português do Brasil, de forma direta e curta (até 6 frases), com números e datas quando houver. Se as fontes divergirem ou a informação não for confiável, diga isso. Pergunta: ${ocultar(pergunta).texto}` }] }],
    tools: [{ google_search: {} }],
  });
  const meta = j.candidates?.[0]?.groundingMetadata || {};
  const fontes = (meta.groundingChunks || []).map((c) => c.web).filter(Boolean).slice(0, 5).map((w) => ({ titulo: String(w.title || '').slice(0, 120), url: w.uri }));
  return { resposta: textoDe(j) || 'A pesquisa não trouxe resultado.', fontes };
}

/** O Gemini olha a foto (Telegram). Devolve um texto com o que tem nela e tudo que está escrito. */
export async function verImagem(env, bytes, mime, legenda = '') {
  if (env.JEAN_SIMULADO === '1') return 'Foto simulada: uma lista escrita à mão com arroz, feijão e café.';
  const { j } = await geminiSimples(env, {
    contents: [{ role: 'user', parts: [
      { inlineData: { mimeType: mime, data: paraBase64(bytes) } },
      { text: 'Descreva esta foto em português do Brasil para uma assistente que vai responder ao dono. Transcreva TODO texto legível (listas, valores, nomes, datas, totais de notas e contas), mantendo a ordem. Seja objetiva. Não invente o que não dá para ler.' + (legenda ? ` O dono escreveu junto da foto: "${ocultar(legenda.slice(0, 500)).texto}".` : '') },
    ] }],
    generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } },
  }, { leve: false });
  return textoDe(j).slice(0, 6000);
}

function paraBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Modo C: pede ao Gemini a voz da Jean (TTS oficial, plano gratis) EM STREAMING e devolve
 * a resposta do Google como veio, sem abrir no servidor: quem le o audio e a tela
 * (public/projetos/jean/voz.js). Assim o servidor quase nao gasta processamento.
 * O texto ja chega limpo da tela; aqui so a pronuncia ("Jean" -> "Djin") e o tamanho.
 */
export async function vozDoGemini(env, texto) {
  const chave = chaveDaJean(env);
  const fala = ocultar(pronunciaDaJean(texto).slice(0, 5000)).texto;
  // 29/12 (dono: "às vezes sinto que ela troca a voz durante as falas"): o modelo reserva soa
  // diferente do principal, mesmo com a mesma voz. Agora o principal é tentado DUAS vezes
  // (sobrecarga passageira costuma passar em 1 s); a reserva só entra se o principal estiver
  // fora (cota do dia, modelo sumido) ou falhar de novo. A tela é avisada (x-jean-voz-reserva)
  // e não guarda frase curta feita com a reserva.
  const principal = env.JEAN_MODELO_VOZ || 'gemini-3.8-flash-tts';
  const tentativas = [principal, principal, env.JEAN_MODELO_VOZ_RESERVA || 'gemini-3.8-flash-lite-tts'];
  let ultimoErro = null;
  for (let i = 0; i < tentativas.length; i++) {
    const modelo = tentativas[i];
    const inicio = Date.now();
    let r;
    try { r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse', {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': chave, 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({
        model: modelo,
        stream: true,
        input: [{ type: 'user_input', content: [{
          type: 'text', text: fala,
          annotations: [{ type: 'speech_metadata', style: ESTILO_DA_VOZ }],
        }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: env.JEAN_VOZ || 'Kore' }] },
      }),
    }); } catch (e) {
      ultimoErro = new ErroMotor(`A voz do Gemini não respondeu a tempo (${modelo}).`, 504);
      if (i === 0) i++; // demorou: repetir o mesmo só demoraria mais
      continue;
    }
    if (r.ok) return { resposta: r, modelo, reserva: modelo !== principal };
    ultimoErro = await erroDoGoogle(r, modelo, Math.round((Date.now() - inicio) / 1000), 1);
    if (![404, 429, 500, 502, 503, 504, 524].includes(r.status)) break;
    // cota do dia ou modelo inexistente: repetir o principal não adianta, vai direto à reserva
    if (i === 0 && (r.status === 404 || ultimoErro.diario)) i++;
    else if (i === 0) await new Promise((ok) => setTimeout(ok, 1200));
  }
  throw ultimoErro;
}

// Sempre o mesmo pedido de estilo, para a voz soar igual em toda fala (29/12: "do começo ao fim").
const ESTILO_DA_VOZ = 'Português do Brasil, sotaque paulista neutro. Voz feminina, calma, inteligente e acolhedora; ritmo natural de conversa, sem pressa. Mantenha a MESMA voz, o mesmo timbre e o mesmo sotaque do começo ao fim.';

/** "Jean" vira "Djin" SO no que vai ser falado; na tela continua "Jean". */
export function pronunciaDaJean(texto) {
  return String(texto || '').replace(/\bJean\b/g, 'Djin').replace(/\bJEAN\b/g, 'DJIN');
}
