// projetos/jean/financeiro.js - o Financeiro do dono, dentro da Jean (pedido em 23/12/2026:
// trocar a planilha "Financeiro" por uma página, com a Jean lançando contas, faturas e gastos).
// Lab Hub, Claude (Opus 5.5), 23/12/2026.
//
// Como o dono organiza (a planilha dele): o dinheiro entra em dois dias (salário dia 10 e
// adiantamento dia 20) e cada conta/fatura é paga por uma dessas entradas. Aqui é igual:
//  - itens (jean_fin_itens): entradas, contas fixas, cartões, saldos nas contas, guardado, FGTS;
//  - valor de cada item por mês (jean_fin_valores). Saldo, guardado, FGTS e entrada "herdam" o
//    último valor lançado (não precisa redigitar todo mês); conta e fatura são do mês e pronto;
//  - gasto avulso: no cartão entra na PRÉVIA da fatura (não soma de novo: a fatura real é
//    lançada à parte e a tela mostra a diferença); no Pix/débito sai da sobra do MÊS. Desde
//    01/01/2027 (dono) gasto avulso não entra na lista nem no total das contas fixas do dia;
//  - parcelados, combinados (dívidas) e chaves Pix (só para consulta).
// Travas: dinheiro em centavos; chave Pix NUNCA vai para o Gemini, para a auditoria nem para a
// planilha baixada; a Jean só PROPÕE lançamentos (cartão de confirmação). Sem Gemini na página.
// Rotas (todas com login do dono, pela porta da Jean): /api/p/jean/financeiro/...

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';

const TIPOS = ['entrada', 'conta', 'cartao', 'saldo', 'guardado', 'fgts'];
const HERDAM = new Set(['entrada', 'saldo', 'guardado', 'fgts']); // valor continua até mudar
export const CATEGORIAS = ['Mercado', 'Comida fora', 'Transporte', 'Casa', 'Saúde', 'Lazer', 'Compras', 'Assinaturas', 'Outros'];
const TIPOS_PIX = ['cpf', 'cnpj', 'telefone', 'email', 'aleatoria'];
const MAX_CENTAVOS = 100000000000; // 1 bilhão de reais: só para barrar número absurdo

// ------------------------------------------------------------------ datas e dinheiro
const FUSO_MS = 3 * 3600e3; // Brasília, sem horário de verão
export const hojeBR = () => new Date(Date.now() - FUSO_MS).toISOString().slice(0, 10);
export const mesAtual = () => hojeBR().slice(0, 7);
export function somaMes(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const difMeses = (de, ate) => { const [a1, m1] = de.split('-').map(Number), [a2, m2] = ate.split('-').map(Number); return (a2 * 12 + m2) - (a1 * 12 + m1); };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const nomeMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;
export const mesValido = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
export const reais = (c) => (c < 0 ? '-' : '') + 'R$ ' + (Math.abs(c) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// "1.546,13" "187,40" "187.40" "1.230" "45" "R$ 45" -> centavos (ou null)
export function centavosDe(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v || '').replace(/r\$|\s|reais/gi, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.230 = mil duzentos e trinta
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
const centavosOk = (c) => Number.isInteger(c) && c >= 0 && c <= MAX_CENTAVOS;
const texto = (s, n) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').slice(0, n);

// ------------------------------------------------------------------ mês aberto (23/12)
// Dono: "dezembro já está todo pago; o que lançar a partir de hoje é para janeiro". O mês
// aberto (jean_config 'fin_mes_aberto:<id>') é onde a página abre e onde caem os lançamentos
// sem mês. "Fechar mês" marca o que foi lançado como pago e passa para o seguinte.
async function mesAberto(env, u) {
  const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', 'fin_mes_aberto:' + u.id);
  return l && mesValido(l.valor) ? l.valor : null;
}
/** Mês padrão: o aberto, se já passou do calendário; senão o do calendário. */
export async function mesPadrao(env, u) {
  const a = await mesAberto(env, u), h = mesAtual();
  return a && a > h ? a : h;
}
const diasAte = (data) => Math.round((Date.parse(data + 'T12:00:00Z') - Date.parse(hojeBR() + 'T12:00:00Z')) / 864e5);
const ultimoDia = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
const chaveNome = (s) => semAcento(s).replace(/[^a-z0-9]+/g, ' ').trim();

async function lerJson(env, chave, padrao) {
  const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chave);
  if (!l) return padrao;
  try { return JSON.parse(l.valor); } catch { return padrao; }
}
async function gravarConfig(env, chave, valor) {
  await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    chave, typeof valor === 'string' ? valor : JSON.stringify(valor), new Date().toISOString());
}

// Avisos no Telegram (28/12): vencimento (véspera e dia), lembrete dos saldos num dia do mês
// e o empurrão da meta de guardar no dia 25 ("desafio"). Tudo ligado de começo; o dono muda na página.
const AVISOS_PADRAO = { vencimento: true, saldos_dia: 1, desafio: true }; // desafio = aviso da meta do mês
export async function avisosDoDono(env, u) { return { ...AVISOS_PADRAO, ...(await lerJson(env, 'fin_avisos:' + u.id, {})) }; }

// Assinatura cobrada num mês: entre desde e ate; anual só no mês de aniversário.
const cobraEm = (a, m) => m >= a.desde && (!a.ate || m <= a.ate) && (a.periodo !== 'anual' || difMeses(a.desde, m) % 12 === 0);
const porMes = (a) => (a.periodo === 'anual' ? Math.round(a.valor / 12) : a.valor);

// ------------------------------------------------------------------ o mês inteiro
/**
 * Tudo do mês para a página (ou, com paraJean, um resumo sem ids internos e SEM chaves Pix).
 */
export async function estadoDoMes(env, u, mes, { paraJean = false } = {}) {
  const itens = await db(env).all('SELECT id, tipo, nome, dia, pago_por, detalhe, ordem FROM jean_fin_itens WHERE usuario_id = ? AND ativo = 1 ORDER BY ordem, id', u.id);
  const valores = await db(env).all(
    'SELECT v.item_id, v.mes, v.valor, v.pago, v.pago_em, v.conta_id, v.aplicado FROM jean_fin_valores v JOIN jean_fin_itens i ON i.id = v.item_id WHERE i.usuario_id = ? AND v.mes <= ? ORDER BY v.mes',
    u.id, mes);
  const porItem = new Map();
  for (const v of valores) { if (!porItem.has(v.item_id)) porItem.set(v.item_id, new Map()); porItem.get(v.item_id).set(v.mes, v); }
  // valor do item no mês: o do mês; nos que herdam, o último lançado até ali
  const valorEm = (it, m) => {
    const mp = porItem.get(it.id);
    if (!mp) return null;
    if (mp.has(m)) return { ...mp.get(m), herdado: false };
    if (!HERDAM.has(it.tipo)) return null;
    let ultimo = null;
    for (const [mm, v] of mp) if (mm < m) ultimo = v; // Map em ordem de mês (ORDER BY)
    return ultimo ? { ...ultimo, pago: 0, herdado: true } : null;
  };

  const desde = somaMes(mes, -3);
  const gastos = await db(env).all('SELECT id, data, mes, descricao, categoria, valor, cartao_id, pago_por, conta_id, aplicado, origem FROM jean_fin_gastos WHERE usuario_id = ? AND mes BETWEEN ? AND ? ORDER BY data DESC, id DESC', u.id, desde, mes);
  const parcelados = await db(env).all('SELECT id, descricao, valor_parcela, parcelas, primeiro_mes, cartao_id, pago_por FROM jean_fin_parcelados WHERE usuario_id = ? AND ativo = 1 ORDER BY id', u.id);
  const parcelaEm = (p, m) => { const n = difMeses(p.primeiro_mes, m) + 1; return n >= 1 && n <= p.parcelas ? n : 0; };
  const assinaturas = await db(env).all('SELECT id, nome, valor, periodo, dia, cartao_id, pago_por, desde, ate FROM jean_fin_assinaturas WHERE usuario_id = ? ORDER BY nome COLLATE NOCASE', u.id);

  const de = (tipo) => itens.filter((i) => i.tipo === tipo);
  const entradas = de('entrada').sort((a, b) => (a.dia || 99) - (b.dia || 99));
  const pagaveis = itens.filter((i) => i.tipo === 'conta' || i.tipo === 'cartao');
  const idsEntrada = new Set(entradas.map((e) => e.id));

  // Os ciclos de um mês qualquer (para o mês da tela e para a média da sugestão de meta).
  function ciclosEm(m) {
    const gm = gastos.filter((g) => g.mes === m && !g.cartao_id);
    const linhaDe = (i) => {
      const v = valorEm(i, m), ant = valorEm(i, somaMes(m, -1));
      return { id: i.id, nome: i.nome, tipo: i.tipo, dia: i.dia, valor: v ? v.valor : null, pago: !!(v && v.pago), anterior: ant ? ant.valor : null,
        conta_id: v && v.pago ? v.conta_id : null, aplicado: v ? v.aplicado : 0, conta_antes: ant ? ant.conta_id : null }; // conta_antes = sugestão ao pagar
    };
    const montar = (entrada, filtro) => {
      const linhas = pagaveis.filter(filtro).map(linhaDe);
      const pix = gm.filter((g) => (entrada ? g.pago_por === entrada.id : !idsEntrada.has(g.pago_por)));
      const parcelas = parcelados.filter((p) => !p.cartao_id && (entrada ? p.pago_por === entrada.id : !idsEntrada.has(p.pago_por)) && parcelaEm(p, m))
        .map((p) => ({ id: p.id, descricao: p.descricao, valor: p.valor_parcela, parcela: parcelaEm(p, m), de: p.parcelas }));
      const assin = assinaturas.filter((a) => !a.cartao_id && (entrada ? a.pago_por === entrada.id : !idsEntrada.has(a.pago_por)) && cobraEm(a, m))
        .map((a) => ({ id: a.id, nome: a.nome, valor: a.valor }));
      // total = só o que é fixo (contas, faturas, parcelas, assinaturas); gasto avulso vai à parte em gastos_pix
      const total = linhas.reduce((s, l) => s + (l.valor || 0), 0) + parcelas.reduce((s, p) => s + p.valor, 0) + assin.reduce((s, a) => s + a.valor, 0);
      const ve = entrada ? valorEm(entrada, m) : null;
      return {
        entrada: entrada ? { id: entrada.id, nome: entrada.nome, dia: entrada.dia, valor: ve ? ve.valor : null, herdado: !!(ve && ve.herdado) } : null,
        linhas, gastos_pix: pix.reduce((s, g) => s + g.valor, 0), qtd_gastos_pix: pix.length, parcelas, assinaturas: assin, total,
        a_pagar: linhas.filter((l) => !l.pago).reduce((s, l) => s + (l.valor || 0), 0),
        sobra: ve ? ve.valor - total : null,
      };
    };
    const ciclos = entradas.map((e) => montar(e, (i) => i.pago_por === e.id));
    const sem = montar(null, (i) => !idsEntrada.has(i.pago_por));
    return { ciclos, sem_entrada: sem.linhas.length || sem.qtd_gastos_pix || sem.parcelas.length || sem.assinaturas.length ? sem : null };
  }
  const { ciclos, sem_entrada } = ciclosEm(mes);

  const gastosDoMes = gastos.filter((g) => g.mes === mes);
  const faturas = de('cartao').map((c) => {
    const gs = gastosDoMes.filter((g) => g.cartao_id === c.id);
    const ps = parcelados.filter((p) => p.cartao_id === c.id && parcelaEm(p, mes));
    const as = assinaturas.filter((a) => a.cartao_id === c.id && cobraEm(a, mes));
    const noCartaoAssin = as.reduce((s, a) => s + a.valor, 0);
    const previa = gs.reduce((s, g) => s + g.valor, 0) + ps.reduce((s, p) => s + p.valor_parcela, 0) + noCartaoAssin;
    const v = valorEm(c, mes);
    return { id: c.id, nome: c.nome, dia: c.dia, previa, qtd_gastos: gs.length, qtd_parcelas: ps.length, qtd_assinaturas: as.length, assinaturas: noCartaoAssin, fatura: v ? v.valor : null, pago: !!(v && v.pago), diferenca: v ? v.valor - previa : null };
  });

  // Assinaturas (28/12): as que valem no mês (e as que começam depois), quanto custam por
  // mês e por ano, e o que PARECE assinatura nos gastos (mesmo nome em 2+ meses com valor
  // parecido, ou gasto na categoria Assinaturas) e ainda não foi cadastrado.
  const nomeCartao = new Map(de('cartao').map((c) => [c.id, c.nome.replace(/^fatura\s+/i, '')]));
  const visiveis = assinaturas.filter((a) => !a.ate || a.ate >= mes);
  const ativasNoMes = visiveis.filter((a) => a.desde <= mes);
  const ignoradas = new Set(await lerJson(env, 'fin_assin_ignorar:' + u.id, []));
  const cadastradas = assinaturas.filter((a) => !a.ate || a.ate >= somaMes(mes, -3)).map((a) => chaveNome(a.nome)).filter(Boolean);
  const grupos = new Map();
  for (const g of gastos) {
    const k = chaveNome(g.descricao);
    if (!k || ignoradas.has(k) || cadastradas.some((c) => k.includes(c) || c.includes(k))) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(g);
  }
  const sugestoes = [];
  for (const [k, gs] of grupos) {
    const meses = new Set(gs.map((g) => g.mes)), vs = gs.map((g) => g.valor);
    const parecido = Math.max(...vs) - Math.min(...vs) <= Math.max(...vs) * 0.1;
    if (!((meses.size >= 2 && parecido && gs.length <= meses.size + 1) || gs.some((g) => g.categoria === 'Assinaturas'))) continue;
    const u0 = gs[0]; // o mais recente (ORDER BY data DESC)
    sugestoes.push({ chave: k, nome: u0.descricao, valor: u0.valor, cartao_id: u0.cartao_id, pago_por: u0.pago_por, meses: meses.size });
  }
  const mensal = ativasNoMes.reduce((s, a) => s + porMes(a), 0);
  const assinaturasDoMes = {
    itens: visiveis.map((a) => ({ ...a, por_mes: porMes(a), cobra_no_mes: cobraEm(a, mes), comeca_depois: a.desde > mes, onde: a.cartao_id ? 'cartão ' + (nomeCartao.get(a.cartao_id) || '') : 'Pix/débito' })),
    no_mes: assinaturas.filter((a) => cobraEm(a, mes)).reduce((s, a) => s + a.valor, 0),
    por_mes: mensal, por_ano: mensal * 12,
    por_cartao: de('cartao').map((c) => ({ id: c.id, nome: nomeCartao.get(c.id), valor: assinaturas.filter((a) => a.cartao_id === c.id && cobraEm(a, mes)).reduce((s, a) => s + a.valor, 0) })).filter((x) => x.valor),
    sugestoes: sugestoes.slice(0, 6),
  };

  const totalDe = (tipo, m) => de(tipo).reduce((s, i) => { const v = valorEm(i, m); return s + (v ? v.valor : 0); }, 0);
  const listaDe = (tipo) => de(tipo).map((i) => { const v = valorEm(i, mes); return { id: i.id, nome: i.nome, detalhe: i.detalhe, valor: v ? v.valor : null, herdado: !!(v && v.herdado), lancado_em: v ? v.mes : null }; });
  const serie = [];
  for (let k = 5; k >= 0; k--) { const m = somaMes(mes, -k); serie.push({ mes: m, total: totalDe('guardado', m) }); }
  const guardado = { itens: listaDe('guardado'), total: totalDe('guardado', mes), anterior: totalDe('guardado', somaMes(mes, -1)), serie };
  guardado.variacao = guardado.total - guardado.anterior;
  const saldos = { itens: listaDe('saldo'), total: totalDe('saldo', mes) };
  const fgts = { itens: listaDe('fgts'), total: totalDe('fgts', mes) };

  // Alertas: só no mês de hoje. Conta/fatura sem pagar perto do vencimento, ou sem valor.
  const aberto = await mesAberto(env, u), padrao = aberto && aberto > mesAtual() ? aberto : mesAtual();
  const alertas = [];
  if (mes === padrao) {
    for (const i of pagaveis) {
      if (!i.dia) continue;
      const v = valorEm(i, mes);
      if (v && v.pago) continue;
      const falta = diasAte(`${mes}-${String(Math.min(i.dia, ultimoDia(mes))).padStart(2, '0')}`);
      if (falta < 0) alertas.push({ item_id: i.id, nivel: 'atrasada', texto: `${i.nome}: venceu dia ${i.dia}${v ? '' : ' (sem valor lançado)'}` });
      else if (falta <= 3) alertas.push({ item_id: i.id, nivel: 'perto', texto: `${i.nome}: vence ${falta === 0 ? 'hoje' : falta === 1 ? 'amanhã' : `em ${falta} dias`}${v ? ' · ' + reais(v.valor) : ' · sem valor lançado'}` });
    }
  }

  // Meta de guardar do mês (28/12, dono: "prefiro que seja no mês, guardar ou investir"; virou
  // também o desafio). Conta o que ele GUARDOU/INVESTIU no mês ("Guardei"), não o rendimento.
  // Sugestão = metade da sobra média dos meses anteriores com entrada lançada (precisa de 2),
  // arredondada em R$ 50.
  const metaCfg = await lerMeta(env, u);
  const sobras = [];
  for (let k = 1; k <= 3; k++) {
    const c = ciclosEm(somaMes(mes, -k)).ciclos.filter((x) => x.sobra !== null && !x.entrada.herdado);
    if (c.length) sobras.push(c.reduce((s, x) => s + x.sobra - x.gastos_pix, 0));
  }
  const media = sobras.length >= 2 ? sobras.reduce((a, b) => a + b, 0) / sobras.length : null;
  const meta = {
    valor: metaCfg ? metaCfg.valor : null, guardado_no_mes: guardado.variacao,
    ...(await estadoMeta(env, u, metaCfg, mes)),
    sugestao: media && media > 0 ? Math.max(5000, Math.round(media / 2 / 5000) * 5000) : null, meses_para_sugestao: sobras.length,
  };

  const parceladosDoMes = parcelados.map((p) => ({ id: p.id, descricao: p.descricao, valor_parcela: p.valor_parcela, parcelas: p.parcelas, primeiro_mes: p.primeiro_mes, parcela_agora: parcelaEm(p, mes), cartao_id: p.cartao_id, pago_por: p.pago_por, ultimo_mes: somaMes(p.primeiro_mes, p.parcelas - 1) }))
    .filter((p) => difMeses(mes, p.ultimo_mes) >= 0); // os que já acabaram somem
  const combinados = await db(env).all('SELECT id, pessoa, descricao, falta, atualizado_em FROM jean_fin_combinados WHERE usuario_id = ? AND quitado_em IS NULL ORDER BY id', u.id);

  // Histórico de 12 meses de cada item (gráfico das contas e a planilha baixada)
  const meses12 = []; for (let k = 11; k >= 0; k--) meses12.push(somaMes(mes, -k));
  const historico = { meses: meses12, itens: itens.map((i) => ({ id: i.id, tipo: i.tipo, nome: i.nome, valores: meses12.map((m) => { const v = valorEm(i, m); return v ? v.valor : null; }) })) };

  // Resumo do mês (28/12): aparece ao fechar o mês e em qualquer mês fechado.
  const somaCiclos = (cs) => {
    let entrou = 0, saiu = 0, tem = false;
    for (const c of cs.ciclos) { if (c.entrada.valor !== null) { entrou += c.entrada.valor; tem = true; } saiu += c.total + c.gastos_pix; }
    if (cs.sem_entrada) saiu += cs.sem_entrada.total + cs.sem_entrada.gastos_pix;
    return { entrou: tem ? entrou : null, saiu };
  };
  const esteMes = somaCiclos({ ciclos, sem_entrada }), mesAntes = somaCiclos(ciclosEm(somaMes(mes, -1)));
  const porCat = new Map();
  for (const g of gastosDoMes) porCat.set(g.categoria, (porCat.get(g.categoria) || 0) + g.valor);
  if (assinaturasDoMes.no_mes) porCat.set('Assinaturas', (porCat.get('Assinaturas') || 0) + assinaturasDoMes.no_mes);
  const resumoMes = {
    entrou: esteMes.entrou, saiu: esteMes.saiu, sobra: esteMes.entrou === null ? null : esteMes.entrou - esteMes.saiu, guardou: guardado.variacao,
    categorias: [...porCat].map(([categoria, valor]) => ({ categoria, valor })).sort((a, b) => b.valor - a.valor),
    // guardou do mês anterior só com base antes dele (no 1o mês lançado, a "variação" é o total inteiro)
    anterior: { mes: somaMes(mes, -1), entrou: mesAntes.entrou, saiu: mesAntes.saiu, guardou: totalDe('guardado', somaMes(mes, -2)) > 0 ? guardado.anterior - totalDe('guardado', somaMes(mes, -2)) : null },
  };

  const guardadas = await db(env).all(
    'SELECT d.id, d.data, d.valor, d.origem, i.nome FROM jean_fin_depositos d LEFT JOIN jean_fin_itens i ON i.id = d.item_id WHERE d.usuario_id = ? ORDER BY d.data DESC, d.id DESC LIMIT 8', u.id);

  if (paraJean) return resumoParaJean({ padrao, fechado: !!(aberto && mes < aberto), mes, ciclos, sem_entrada, faturas, guardado, saldos, fgts, parceladosDoMes, combinados, meta, alertas, historico, gastosDoMes, itens, assinaturas: assinaturasDoMes, resumoMes });

  const pix = await db(env).all('SELECT id, banco, tipo_chave, chave FROM jean_fin_pix WHERE usuario_id = ? ORDER BY ordem, id', u.id);
  return {
    mes, nome_mes: nomeMes(mes), hoje: hojeBR(), vazio: itens.length === 0,
    mes_padrao: padrao, fechado: !!(aberto && mes < aberto),
    itens, ciclos, sem_entrada, faturas, guardado, saldos, fgts, parcelados: parceladosDoMes, combinados,
    gastos: gastosDoMes, meta, alertas, pix, historico, categorias: CATEGORIAS,
    assinaturas: assinaturasDoMes, resumo_mes: resumoMes, guardadas, avisos: await avisosDoDono(env, u),
  };
}

// fin_meta:<id> = {"valor", "desde"} (antes de 28/12 era só o número, sem "desde").
async function lerMeta(env, u) {
  const v = await lerJson(env, 'fin_meta:' + u.id, null);
  if (typeof v === 'number') return v > 0 ? { valor: v, desde: null } : null;
  return v && Number(v.valor) > 0 ? { valor: Number(v.valor), desde: mesValido(v.desde) ? v.desde : null } : null;
}
// Quanto foi guardado/investido ("Guardei") no mês e nos 5 anteriores; sequência = meses
// seguidos batidos (o mês da tela só entra quando já bateu). Meses de antes da meta não contam.
async function estadoMeta(env, u, cfg, mes) {
  const inicio = somaMes(mes, -5);
  const primeiro = cfg && cfg.desde && cfg.desde > inicio ? (cfg.desde > mes ? mes : cfg.desde) : inicio;
  const ds = await db(env).all('SELECT mes, SUM(valor) AS total FROM jean_fin_depositos WHERE usuario_id = ? AND mes BETWEEN ? AND ? GROUP BY mes', u.id, primeiro, mes);
  const meses = [];
  for (let k = 5; k >= 0; k--) {
    const m = somaMes(mes, -k);
    if (m < primeiro) continue;
    const g = (ds.find((d) => d.mes === m) || {}).total || 0;
    meses.push({ mes: m, guardei: g, ok: !!cfg && g >= cfg.valor });
  }
  let sequencia = 0;
  for (let k = meses.length - 1; k >= 0; k--) {
    if (meses[k].ok) sequencia++;
    else if (k !== meses.length - 1) break;
  }
  const g = meses[meses.length - 1].guardei;
  return { guardei_no_mes: g, falta: cfg ? Math.max(0, cfg.valor - g) : null, sequencia, meses: cfg ? meses : [] };
}

// O que a Jean (Gemini) vê: valores em reais, sem ids de banco e SEM chaves Pix.
function resumoParaJean(e) {
  const r = (c) => (c === null || c === undefined ? 'sem valor' : reais(c));
  const cartao = new Map(e.itens.filter((i) => i.tipo === 'cartao').map((i) => [i.id, i.nome]));
  const entrada = new Map(e.itens.filter((i) => i.tipo === 'entrada').map((i) => [i.id, i.nome]));
  return {
    mes: nomeMes(e.mes) + (e.fechado ? ' (mês FECHADO: tudo pago)' : ''),
    mes_aberto_para_lancar: nomeMes(e.padrao),
    entradas_e_contas: e.ciclos.map((c) => ({
      entrada: `${c.entrada.nome} (dia ${c.entrada.dia || '?'}): ${r(c.entrada.valor)}${c.entrada.herdado ? ' (igual ao mês passado, não confirmado)' : ''}`,
      contas: c.linhas.map((l) => `${l.nome}${l.dia ? ' (vence dia ' + l.dia + ')' : ''}: ${r(l.valor)}${l.valor !== null ? (l.pago ? ', paga' + (l.conta_id ? ' pelo ' + ((e.itens.find((i) => i.id === l.conta_id) || {}).nome || '') : '') : ', a pagar') : ''}${l.anterior !== null ? ' · mês passado ' + reais(l.anterior) : ''}`),
      parcelas: c.parcelas.map((p) => `${p.descricao} ${p.parcela}/${p.de}: ${reais(p.valor)}`),
      total_das_contas_fixas: reais(c.total), gastos_avulsos_no_pix_fora_das_contas: reais(c.gastos_pix),
      sobra_depois_das_contas_e_dos_gastos: c.sobra === null ? 'sem entrada lançada' : reais(c.sobra - c.gastos_pix),
    })),
    ...(e.sem_entrada ? { sem_entrada_definida: e.sem_entrada.linhas.map((l) => `${l.nome}: ${r(l.valor)}`) } : {}),
    faturas: e.faturas.map((f) => `${f.nome}: prévia ${reais(f.previa)} (gastos lançados${f.qtd_parcelas ? ' + parcelas' : ''}), fatura real ${r(f.fatura)}${f.fatura !== null ? (f.pago ? ', paga' : ', a pagar') : ''}`),
    guardado: { total: reais(e.guardado.total), no_mes: reais(e.guardado.variacao), onde: e.guardado.itens.map((i) => `${i.nome}${i.detalhe ? ' (' + i.detalhe + ')' : ''}: ${r(i.valor)}`) },
    nas_contas: { total: reais(e.saldos.total), onde: e.saldos.itens.map((i) => `${i.nome}: ${r(i.valor)}`) },
    fgts: reais(e.fgts.total),
    parcelados: e.parceladosDoMes.map((p) => `${p.descricao}: ${p.parcela_agora ? 'parcela ' + p.parcela_agora + '/' + p.parcelas : 'começa ' + nomeMes(p.primeiro_mes)} de ${reais(p.valor_parcela)} (${p.cartao_id ? 'cartão ' + (cartao.get(p.cartao_id) || '') : 'Pix, ' + (entrada.get(p.pago_por) || '')})`),
    combinados: e.combinados.map((c) => `${c.pessoa}${c.descricao ? ' (' + c.descricao + ')' : ''}: falta ${reais(c.falta)}`),
    gastos_do_mes: e.gastosDoMes.slice(0, 15).map((g) => `${g.data.slice(8, 10)}/${g.data.slice(5, 7)} ${g.descricao} (${g.categoria}) ${reais(g.valor)} · ${g.cartao_id ? 'cartão ' + (cartao.get(g.cartao_id) || '') : 'Pix/débito' + (g.conta_id ? ' do ' + ((e.itens.find((i) => i.id === g.conta_id) || {}).nome || '') : '')}`),
    meta_de_guardar: e.meta.valor
      ? `guardar/investir ${reais(e.meta.valor)} por mês; neste mês guardou ${reais(e.meta.guardei_no_mes)}${e.meta.falta ? ', faltam ' + reais(e.meta.falta) : ' (meta batida)'}; sequência de ${e.meta.sequencia} mês(es) batido(s); o total guardado mudou ${reais(e.meta.guardado_no_mes)} (inclui rendimento)`
      : (e.meta.sugestao ? `sem meta; sugestão: ${reais(e.meta.sugestao)} por mês` : 'sem meta ainda') + `; neste mês guardou ${reais(e.meta.guardei_no_mes)}`,
    alertas: e.alertas.map((a) => a.texto),
    historico_12_meses: e.historico.itens.filter((i) => i.tipo === 'conta' || i.tipo === 'cartao').map((i) => `${i.nome}: ${i.valores.map((v, k) => v === null ? null : nomeMes(e.historico.meses[k]) + ' ' + reais(v)).filter(Boolean).slice(-6).join(', ') || 'sem histórico'}`),
    assinaturas: {
      total_por_mes: reais(e.assinaturas.por_mes), total_por_ano: reais(e.assinaturas.por_ano), cobradas_neste_mes: reais(e.assinaturas.no_mes),
      lista: e.assinaturas.itens.map((a) => `${a.nome}: ${reais(a.valor)}${a.periodo === 'anual' ? ' por ano (' + reais(a.por_mes) + '/mês)' : '/mês'} · ${a.onde}${a.dia ? ' · dia ' + a.dia : ''}${a.comeca_depois ? ' · começa ' + nomeMes(a.desde) : ''}${a.ate ? ' · cancelada, última em ' + nomeMes(a.ate) : ''}`),
      no_cartao: e.assinaturas.por_cartao.map((c) => `${c.nome}: ${reais(c.valor)} da fatura são assinaturas`),
      parecem_assinatura_sem_cadastro: e.assinaturas.sugestoes.map((s) => `${s.nome} ${reais(s.valor)} (${s.meses} ${s.meses === 1 ? 'mês' : 'meses'})`),
    },
    resumo_do_mes: {
      entrou: e.resumoMes.entrou === null ? 'sem entrada lançada' : reais(e.resumoMes.entrou), saiu: reais(e.resumoMes.saiu),
      sobra: e.resumoMes.sobra === null ? '-' : reais(e.resumoMes.sobra), guardou: reais(e.resumoMes.guardou),
      categorias_dos_gastos: e.resumoMes.categorias.map((c) => `${c.categoria} ${reais(c.valor)}`),
      mes_anterior: `${nomeMes(e.resumoMes.anterior.mes)}: entrou ${e.resumoMes.anterior.entrou === null ? '-' : reais(e.resumoMes.anterior.entrou)}, saiu ${reais(e.resumoMes.anterior.saiu)}, guardou ${e.resumoMes.anterior.guardou === null ? '-' : reais(e.resumoMes.anterior.guardou)}`,
    },
  };
}

// ------------------------------------------------------------------ estrutura inicial
// Igual à planilha do dono (print de 23/12): nomes, dias e quem paga. SEM valores (dinheiro
// não vai para o código) e sem as chaves Pix (ele digita na página).
const MODELO = {
  entradas: [['Salário', 10], ['Adiantamento', 20]],
  contas: [['Luz', 10, 0], ['Água', 10, 0], ['Prestação da casa', 10, 0], ['IPTU', 20, 1], ['Internet', 25, 1]],
  cartoes: [['Fatura Inter', 12, 0], ['Fatura Sicredi', 23, 0], ['Fatura Mercado Pago', 25, 1], ['Fatura Revolut', 25, 1]],
  saldos: ['Sicredi', 'Mercado Pago', 'Revolut', 'Inter', 'Santander'],
  guardado: [['Rico', 'Ativos e FIIs'], ['Inter', 'CDB 100% CDI'], ['Mercado Pago', 'CDB 120% CDI'], ['MP Cripto', 'Cripto Meli / Bitcoin'], ['Sicredi', 'CDB 101% CDI'], ['Revolut', 'Conta 100% CDI'], ['Revolut Dólar', 'Dólar'], ['Santander', 'Poupança / corrente']],
  fgts: [['FGTS', 'Guardado sem render']],
  pix: [['Sicredi', 'cpf'], ['Mercado Pago', 'aleatoria'], ['Revolut', 'telefone'], ['Inter', 'telefone'], ['Santander', 'aleatoria'], ['Rico', 'email']],
};

async function montarModelo(env, u) {
  const ja = await db(env).first('SELECT COUNT(*) AS n FROM jean_fin_itens WHERE usuario_id = ?', u.id);
  if (ja.n) return { erro: 'O Financeiro já foi montado.' };
  const agora = new Date().toISOString();
  let ordem = 0;
  const criar = async (tipo, nome, dia = null, pagoPor = null, detalhe = null) =>
    (await db(env).run('INSERT INTO jean_fin_itens (usuario_id, tipo, nome, dia, pago_por, detalhe, ordem, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u.id, tipo, nome, dia, pagoPor, detalhe, ordem++, agora)).meta.last_row_id;
  const ent = [];
  for (const [n, d] of MODELO.entradas) ent.push(await criar('entrada', n, d));
  for (const [n, d, e] of MODELO.contas) await criar('conta', n, d, ent[e]);
  for (const [n, d, e] of MODELO.cartoes) await criar('cartao', n, d, ent[e]);
  for (const n of MODELO.saldos) await criar('saldo', n);
  for (const [n, det] of MODELO.guardado) await criar('guardado', n, null, null, det);
  for (const [n, det] of MODELO.fgts) await criar('fgts', n, null, null, det);
  let o = 0;
  for (const [b, t] of MODELO.pix) await db(env).run('INSERT INTO jean_fin_pix (usuario_id, banco, tipo_chave, chave, ordem, criada_em) VALUES (?, ?, ?, ?, ?, ?)', u.id, b, t, '', o++, agora);
  return { ok: true };
}

// ------------------------------------------------------------------ apoio
async function itemDoDono(env, u, id, tipos) {
  const i = await db(env).first('SELECT id, tipo, nome, dia, pago_por, detalhe FROM jean_fin_itens WHERE id = ? AND usuario_id = ? AND ativo = 1', Number(id), u.id);
  return i && (!tipos || tipos.includes(i.tipo)) ? i : null;
}
async function entradas(env, u) {
  return db(env).all("SELECT id, nome, dia FROM jean_fin_itens WHERE usuario_id = ? AND ativo = 1 AND tipo = 'entrada' ORDER BY dia", u.id);
}
// Gasto no Pix num dia: a entrada mais recente até aquele dia (dia 15 -> salário do dia 10;
// dia 22 -> adiantamento do dia 20; dia 5 -> a última do mês anterior, o adiantamento).
export function entradaDoDia(lista, dia) {
  if (!lista.length) return null;
  const antes = lista.filter((e) => (e.dia || 1) <= dia);
  return (antes.length ? antes[antes.length - 1] : lista[lista.length - 1]).id;
}
// Fatura em que um gasto no cartão cai: a do mês da compra (nunca antes do mês aberto); se
// ela já foi paga, a seguinte.
async function mesDaFatura(env, cartaoId, data, piso) {
  let m = data.slice(0, 7);
  if (piso && m < piso) m = piso;
  for (let k = 0; k < 3; k++) {
    const v = await db(env).first('SELECT pago FROM jean_fin_valores WHERE item_id = ? AND mes = ?', cartaoId, m);
    if (!v || !v.pago) return m;
    m = somaMes(m, 1);
  }
  return m;
}

// 01/01/2027 (dono): gasto no Pix/débito desconta do saldo da conta usada; no cartão, soma na fatura.
// Instruções de banco prontas para ir no MESMO lote do gasto (ou grava tudo, ou nada).
const saldoEm = (env, id, mes) => db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1', id, mes);
// Saldo herda o último valor: parte dele e grava no mês aberto. Conta sem saldo lançado não muda.
const mexerSaldo = (id, mes, delta, agora) => [
  `INSERT INTO jean_fin_valores (item_id, mes, valor, pago, atualizado_em)
     SELECT item_id, ?, valor + ?, 0, ? FROM jean_fin_valores WHERE item_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1
   ON CONFLICT(item_id, mes) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em`,
  [mes, delta, agora, id, mes]];
// O que desfaz o efeito de um gasto (apagar ou trocar a conta). Fatura já paga não muda.
async function desfazerEfeito(env, u, g, agora) {
  if (!g.aplicado) return [];
  if (g.cartao_id) return [['UPDATE jean_fin_valores SET valor = MAX(0, valor - ?), atualizado_em = ? WHERE item_id = ? AND mes = ? AND pago = 0', [g.aplicado, agora, g.cartao_id, g.mes]]];
  return g.conta_id ? [mexerSaldo(g.conta_id, await mesPadrao(env, u), g.aplicado, agora)] : [];
}
/** Quanto a fatura tem e quanto passa a ter. Sem valor lançado, parte do que já está na prévia. */
async function faturaCom(env, u, cartaoId, mes, valor) {
  const v = await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes = ?', cartaoId, mes);
  if (v) return { antes: v.valor, depois: v.valor + valor };
  const f = (await estadoDoMes(env, u, mes)).faturas.find((x) => x.id === cartaoId);
  return { antes: null, depois: (f ? f.previa : 0) + valor };
}
/** Diz (ou troca) de qual conta saiu um gasto do Pix: devolve à antiga e desconta da nova. */
async function trocarContaDoGasto(env, u, id, contaId) {
  const g = await db(env).first('SELECT id, mes, descricao, valor, cartao_id, conta_id, aplicado FROM jean_fin_gastos WHERE id = ? AND usuario_id = ?', id, u.id);
  if (!g) return { erro: 'Gasto não encontrado.' };
  if (g.cartao_id) return { erro: 'Esse gasto foi no cartão.' };
  const c = contaId ? await itemDoDono(env, u, contaId, ['saldo']) : null;
  if (contaId && !c) return { erro: 'Conta não encontrada.' };
  if ((c ? c.id : null) === g.conta_id) return { ok: true, antes: g, aplicado: g.aplicado };
  const agora = new Date().toISOString(), mes = await mesPadrao(env, u);
  const aplicado = c && (await saldoEm(env, c.id, mes)) ? g.valor : 0;
  await db(env).batch([
    ...(await desfazerEfeito(env, u, g, agora)),
    ...(aplicado ? [mexerSaldo(c.id, mes, -aplicado, agora)] : []),
    ['UPDATE jean_fin_gastos SET conta_id = ?, aplicado = ? WHERE id = ?', [c ? c.id : null, aplicado, g.id]],
  ]);
  return { ok: true, antes: g, aplicado };
}

/** Grava um gasto (página e cartão da Jean). Devolve { id, mes, aplicado } ou { erro }. */
export async function gravarGasto(env, u, g, origem) {
  const valor = Number(g.valor);
  if (!centavosOk(valor) || !valor) return { erro: 'Valor inválido.' };
  const descricao = texto(g.descricao, 80);
  if (!descricao) return { erro: 'Diga o que foi o gasto.' };
  const data = /^\d{4}-\d{2}-\d{2}$/.test(g.data || '') ? g.data : hojeBR();
  const categoria = CATEGORIAS.includes(g.categoria) ? g.categoria : 'Outros';
  let cartaoId = null, pagoPor = null, contaId = null, aplicado = 0, mes;
  const efeito = [], agora = new Date().toISOString();
  if (g.cartao_id) {
    const c = await itemDoDono(env, u, g.cartao_id, ['cartao']);
    if (!c) return { erro: 'Cartão não encontrado.' };
    cartaoId = c.id; mes = await mesDaFatura(env, c.id, data, await mesAberto(env, u));
    if (g.somar_fatura !== false) { // false = "já está no valor que lancei"
      aplicado = valor;
      efeito.push([`INSERT INTO jean_fin_valores (item_id, mes, valor, pago, atualizado_em) VALUES (?, ?, ?, 0, ?)
        ON CONFLICT(item_id, mes) DO UPDATE SET valor = valor + ?, atualizado_em = excluded.atualizado_em`, [c.id, mes, (await faturaCom(env, u, c.id, mes, valor)).depois, agora, valor]]);
    }
  } else {
    const es = await entradas(env, u);
    const piso = await mesAberto(env, u);
    mes = piso && data.slice(0, 7) < piso ? piso : data.slice(0, 7);
    // gasto que caiu no mês aberto vindo de antes (dezembro -> janeiro): sai da 1a entrada dele
    const dia = mes === data.slice(0, 7) ? Number(data.slice(8, 10)) : 1;
    pagoPor = g.pago_por && es.some((e) => e.id === Number(g.pago_por)) ? Number(g.pago_por) : entradaDoDia(es, dia);
    if (g.conta_id) {
      const c = await itemDoDono(env, u, g.conta_id, ['saldo']);
      if (!c) return { erro: 'Conta não encontrada.' };
      contaId = c.id;
      const mesSaldo = await mesPadrao(env, u); // o saldo é o de agora, não o do mês do gasto
      if (await saldoEm(env, c.id, mesSaldo)) { aplicado = valor; efeito.push(mexerSaldo(c.id, mesSaldo, -valor, agora)); }
    }
  }
  const r = await db(env).batch([[
    'INSERT INTO jean_fin_gastos (usuario_id, data, mes, descricao, categoria, valor, cartao_id, pago_por, conta_id, aplicado, origem, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [u.id, data, mes, descricao, categoria, valor, cartaoId, pagoPor, contaId, aplicado, origem, agora]], ...efeito]);
  return { id: r[0].meta.last_row_id, mes, aplicado };
}

/** Lança o valor de um item num mês (e, se vier, se está pago). */
export async function gravarValor(env, u, itemId, mes, valor, pago, contaId) {
  const i = await itemDoDono(env, u, itemId);
  if (!i) return { erro: 'Item não encontrado.' };
  if (!mesValido(mes)) return { erro: 'Mês inválido.' };
  const agora = new Date().toISOString();
  if (valor !== null && valor !== undefined && !centavosOk(valor)) return { erro: 'Valor inválido.' };
  const atual = await db(env).first('SELECT valor, pago, conta_id, aplicado FROM jean_fin_valores WHERE item_id = ? AND mes = ?', i.id, mes);
  if (!atual && valor === undefined) return { erro: 'Lance o valor antes de marcar como pago.' };
  // 01/01/2027 (dono): pagar desconta do saldo da conta usada. contaId: id, null = não descontar,
  // undefined = deixa como está. Mudou o valor, a conta ou desmarcou: devolve o antigo e refaz.
  const mesSaldo = await mesPadrao(env, u);
  const devolver = atual && atual.aplicado && atual.conta_id ? [mexerSaldo(atual.conta_id, mesSaldo, atual.aplicado, agora)] : [];
  if (valor === null) {
    await db(env).batch([...devolver, ['DELETE FROM jean_fin_valores WHERE item_id = ? AND mes = ?', [i.id, mes]]]);
    return { ok: true, item: i, antes: atual, aplicado: 0 };
  }
  const v = valor === undefined ? atual.valor : valor;
  const p = pago === undefined ? (atual ? atual.pago : 0) : (pago ? 1 : 0);
  let conta = null, aplicado = 0;
  if (p && (i.tipo === 'conta' || i.tipo === 'cartao')) {
    conta = contaId === undefined ? (atual && atual.pago ? atual.conta_id : null) : contaId;
    if (contaId && !(await itemDoDono(env, u, contaId, ['saldo']))) return { erro: 'Conta não encontrada.' };
    const mesma = atual && atual.pago && atual.conta_id === conta;
    if (conta && mesma && !atual.aplicado) aplicado = 0; // na época a conta não tinha saldo lançado
    else if (conta && (await saldoEm(env, conta, mesSaldo))) aplicado = v;
  }
  await db(env).batch([...devolver, ...(aplicado ? [mexerSaldo(conta, mesSaldo, -aplicado, agora)] : []), [
    `INSERT INTO jean_fin_valores (item_id, mes, valor, pago, pago_em, conta_id, aplicado, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id, mes) DO UPDATE SET valor = excluded.valor, pago = excluded.pago, pago_em = excluded.pago_em,
       conta_id = excluded.conta_id, aplicado = excluded.aplicado, atualizado_em = excluded.atualizado_em`,
    [i.id, mes, v, p, p ? agora : null, conta, aplicado, agora]]]);
  return { ok: true, item: i, antes: atual, aplicado };
}

/** "Guardei 100 no Inter" (28/12): soma no guardado do mês aberto e conta para a meta do mês. */
export async function gravarDeposito(env, u, itemId, valor, origem) {
  const i = await itemDoDono(env, u, itemId, ['guardado']);
  if (!i) return { erro: 'Investimento não encontrado.' };
  if (!centavosOk(valor) || !valor) return { erro: 'Valor inválido.' };
  const mes = await mesPadrao(env, u);
  const atual = await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1', i.id, mes);
  const total = (atual ? atual.valor : 0) + valor;
  const r = await gravarValor(env, u, i.id, mes, total);
  if (r.erro) return r;
  const ins = await db(env).run('INSERT INTO jean_fin_depositos (usuario_id, data, item_id, mes, valor, origem, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?)',
    u.id, hojeBR(), i.id, mes, valor, origem, new Date().toISOString());
  return { id: ins.meta.last_row_id, item: i, mes, total };
}

// Assinatura: confere os campos (página e cartão da Jean). antes = a que está sendo mudada.
async function conferirAssinatura(env, u, c, antes) {
  const nome = c.nome !== undefined ? texto(c.nome, 60) : antes.nome;
  if (!nome) return { erro: 'Diga o nome da assinatura.' };
  const valor = c.valor !== undefined ? Number(c.valor) : antes.valor;
  if (!centavosOk(valor) || !valor) return { erro: 'Valor inválido.' };
  const periodo = c.periodo !== undefined ? c.periodo : antes ? antes.periodo : 'mensal';
  if (!['mensal', 'anual'].includes(periodo)) return { erro: 'Período inválido.' };
  const dia = c.dia !== undefined ? (c.dia === null || c.dia === '' ? null : Number(c.dia)) : antes ? antes.dia : null;
  if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return { erro: 'Dia deve ser de 1 a 31.' };
  let cartaoId = antes ? antes.cartao_id : null, pagoPor = antes ? antes.pago_por : null;
  if (c.cartao_id) {
    const k = await itemDoDono(env, u, c.cartao_id, ['cartao']);
    if (!k) return { erro: 'Cartão não encontrado.' };
    cartaoId = k.id; pagoPor = null;
  } else if (c.pago_por || c.forma === 'pix') {
    const es = await entradas(env, u);
    const e = c.pago_por ? es.find((x) => x.id === Number(c.pago_por)) : null;
    if (c.pago_por && !e) return { erro: 'Entrada não encontrada.' };
    cartaoId = null; pagoPor = e ? e.id : entradaDoDia(es, dia || 1);
  }
  if (!antes && !cartaoId && !pagoPor && c.forma !== 'pix') return { erro: 'Diga onde cai: em qual cartão ou no Pix/débito.' };
  const desde = mesValido(c.desde) ? c.desde : antes ? antes.desde : await mesPadrao(env, u);
  let ate = c.ate !== undefined ? (c.ate === null ? null : c.ate) : antes ? antes.ate : null;
  if (ate !== null && (!mesValido(ate) || ate < desde)) return { erro: 'O mês da última cobrança não pode ser antes da primeira.' };
  return { dados: { nome, valor, periodo, dia, cartao_id: cartaoId, pago_por: pagoPor, desde, ate } };
}
async function inserirAssinatura(env, u, d) {
  const r = await db(env).run('INSERT INTO jean_fin_assinaturas (usuario_id, nome, valor, periodo, dia, cartao_id, pago_por, desde, ate, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    u.id, d.nome, d.valor, d.periodo, d.dia, d.cartao_id, d.pago_por, d.desde, d.ate, new Date().toISOString());
  return r.meta.last_row_id;
}
async function assinaturasAtivas(env, u) {
  const m = await mesPadrao(env, u);
  return db(env).all('SELECT id, nome, valor, periodo, cartao_id FROM jean_fin_assinaturas WHERE usuario_id = ? AND (ate IS NULL OR ate >= ?)', u.id, m);
}

/** Botão "Paguei" do aviso de vencimento no Telegram (28/12). */
export async function pagarPeloTelegram(env, u, itemId, mes, contaId) {
  // Sem a conta: devolve as opções, e o Telegram troca o botão por elas (01/01/2027).
  if (contaId === undefined) {
    const i = await itemDoDono(env, u, itemId, ['conta', 'cartao']), contas = (await itensAtivos(env, u)).filter((x) => x.tipo === 'saldo');
    if (i && contas.length) return { escolher: contas.map((c) => ({ id: c.id, nome: c.nome })), nome: i.nome };
  }
  const r = await gravarValor(env, u, itemId, mes, undefined, true, contaId || null);
  if (r.erro) return r;
  await auditar(env, { quem: u.email, acao: 'fin-valor', entidade: 'jean_fin_valores', entidade_id: r.item.id, depois: { mes, pago: true, conta_id: contaId || null, aplicado: r.aplicado, pelo: 'telegram' }, ip: null });
  const c = r.aplicado ? await itemDoDono(env, u, contaId) : null, s = c && (await saldoEm(env, c.id, await mesPadrao(env, u)));
  return { ok: true, nome: r.item.nome, saiu: c ? `${reais(r.aplicado)} do ${c.nome} (fica com ${reais(s.valor)})` : null };
}

// ------------------------------------------------------------------ avisos do dia (Telegram)
// Chamado pelo despertador a cada minuto; trabalha UMA vez por dia (marca em
// fin_avisos_feito:<id>): de manhã (9h) vencimentos e, no dia escolhido, o lembrete dos
// saldos; dia 25 às 18h, a meta de guardar do mês. Devolve as mensagens; quem manda é o despertador.
export async function avisosDoDia(env, u) {
  const agoraBR = new Date(Date.now() - FUSO_MS), hora = agoraBR.getUTCHours(), hoje = hojeBR();
  if (hora < 9 || hora >= 22) return [];
  const feito = await lerJson(env, 'fin_avisos_feito:' + u.id, {});
  // Meta do mês: dia 25 às 18h, só quando o mês aberto é o do calendário (com janeiro aberto
  // em dezembro, o que se guarda já conta para janeiro: avisar em dezembro confundiria).
  const diaMeta = Number(hoje.slice(8, 10)) >= 25 && hora >= 18;
  if (feito.manha === hoje && (!diaMeta || feito.meta === hoje.slice(0, 7))) return [];
  const itens = await itensAtivos(env, u);
  if (!itens.length) return [];
  const cfg = await avisosDoDono(env, u), msgs = [];
  const mes = await mesPadrao(env, u);
  const valorAte = (id) => db(env).first('SELECT valor, mes FROM jean_fin_valores WHERE item_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1', id, mes);

  if (feito.manha !== hoje) {
    feito.manha = hoje;
    if (cfg.vencimento) {
      const grupos = { 0: [], 1: [] }, botoes = [];
      for (const i of itens.filter((x) => (x.tipo === 'conta' || x.tipo === 'cartao') && x.dia)) {
        const falta = diasAte(`${mes}-${String(Math.min(i.dia, ultimoDia(mes))).padStart(2, '0')}`);
        if (falta !== 0 && falta !== 1) continue;
        const v = await db(env).first('SELECT valor, pago FROM jean_fin_valores WHERE item_id = ? AND mes = ?', i.id, mes);
        if (v && v.pago) continue;
        grupos[falta].push(`• ${i.nome}: ${v ? reais(v.valor) : 'sem valor lançado'}`);
        if (v) botoes.push([{ text: '✅ Paguei: ' + i.nome.replace(/^fatura\s+/i, 'fatura ').slice(0, 40), callback_data: `fp:${i.id}:${mes}` }]);
      }
      if (grupos[0].length || grupos[1].length) {
        const partes = ['📅 Contas para pagar'];
        if (grupos[0].length) partes.push('Hoje:\n' + grupos[0].join('\n'));
        if (grupos[1].length) partes.push('Amanhã:\n' + grupos[1].join('\n'));
        partes.push(botoes.length ? 'Toque em "Paguei" quando pagar.' : '');
        if (grupos[0].concat(grupos[1]).some((l) => l.endsWith('sem valor lançado'))) partes.push('Sem valor: me mande, por exemplo, "a água deu 80".');
        msgs.push({ texto: partes.filter(Boolean).join('\n\n'), teclado: botoes.length ? { inline_keyboard: botoes } : null });
      }
    }
    if (cfg.saldos_dia && Number(hoje.slice(8, 10)) === Math.min(cfg.saldos_dia, ultimoDia(hoje.slice(0, 7)))) {
      const linhas = [];
      for (const i of itens.filter((x) => x.tipo === 'saldo')) { const v = await valorAte(i.id); linhas.push(`• ${i.nome}: ${v ? reais(v.valor) : 'sem valor'}`); }
      if (linhas.length) {
        msgs.push({
          texto: `💰 Dia de atualizar os saldos (${nomeMes(mes)}).\n\nComo estão agora:\n${linhas.join('\n')}\n\nResponda ESTA mensagem com os valores de hoje, por exemplo: Sicredi 1.200, Inter 350. Eu monto o cartão para você confirmar.`,
          teclado: { force_reply: true, input_field_placeholder: 'Sicredi 1.200, Inter 350' }, saldos: true,
        });
      }
    }
  }
  if (diaMeta && feito.meta !== hoje.slice(0, 7)) {
    feito.meta = hoje.slice(0, 7);
    const m = await lerMeta(env, u);
    if (cfg.desafio && m && mes === hoje.slice(0, 7)) {
      const e = await estadoMeta(env, u, m, mes);
      msgs.push({
        texto: e.falta
          ? `🐷 Meta de guardar de ${nomeMes(mes)}: você guardou/investiu ${reais(e.guardei_no_mes)} de ${reais(m.valor)}. Faltam ${reais(e.falta)} até o fim do mês.${e.sequencia ? ` Sequência: ${e.sequencia} ${e.sequencia > 1 ? 'meses' : 'mês'}.` : ''}\n\nQuando guardar ou investir, me diga: "guardei 100 no Inter".`
          : `🎉 Meta de guardar de ${nomeMes(mes)} batida: ${reais(e.guardei_no_mes)} guardados. Sequência: ${e.sequencia} ${e.sequencia > 1 ? 'meses' : 'mês'}.`,
      });
    }
  }
  await gravarConfig(env, 'fin_avisos_feito:' + u.id, feito);
  return msgs;
}
/** Guarda qual mensagem do Telegram pediu os saldos (a resposta a ela vira "saldos: ..."). */
export async function lembrarMsgSaldos(env, u, msgId) { await gravarConfig(env, 'fin_saldos_msg', { id: msgId, usuario_id: u.id }); }

// ------------------------------------------------------------------ rotas da página
export async function rotasFinanceiro({ request, env, u, partes, metodo, json }) {
  const [, recurso, idTxt] = partes; // financeiro/<recurso>/<id>
  const id = Number(idTxt) || null;
  const ip = request.headers.get('cf-connecting-ip') || null;
  const corpo = metodo === 'GET' || metodo === 'DELETE' ? {} : await request.json().catch(() => ({}));
  const audit = (acao, entidade, entidadeId, depois) => auditar(env, { quem: u.email, acao: 'fin-' + acao, entidade, entidade_id: entidadeId, depois, ip });

  if (!recurso && metodo === 'GET') {
    const m = new URL(request.url).searchParams.get('mes');
    return json(await estadoDoMes(env, u, mesValido(m) ? m : await mesPadrao(env, u)));
  }

  // Fechar o mês: o que foi lançado de conta/fatura nele fica pago e o aberto passa a ser o
  // seguinte. Reabrir: o aberto volta a ser aquele mês (o "pago" de cada conta não muda).
  if ((recurso === 'fechar' || recurso === 'reabrir') && metodo === 'POST') {
    if (!mesValido(corpo.mes)) return json({ erro: 'Mês inválido.' }, 400);
    const agora = new Date().toISOString();
    let novo;
    if (recurso === 'fechar') {
      await db(env).run(
        `UPDATE jean_fin_valores SET pago = 1, pago_em = COALESCE(pago_em, ?), atualizado_em = ?
          WHERE mes = ? AND pago = 0 AND item_id IN (SELECT id FROM jean_fin_itens WHERE usuario_id = ? AND tipo IN ('conta', 'cartao'))`,
        agora, agora, corpo.mes, u.id);
      novo = somaMes(corpo.mes, 1);
      const atual = await mesAberto(env, u);
      if (atual && atual > novo) novo = atual;
    } else novo = corpo.mes;
    await db(env).run('INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
      'fin_mes_aberto:' + u.id, novo, agora);
    await audit(recurso === 'fechar' ? 'fechar-mes' : 'reabrir-mes', 'jean_config', null, { mes: corpo.mes, aberto: novo });
    return json({ ok: true, mes_aberto: novo });
  }

  if (recurso === 'modelo' && metodo === 'POST') {
    const r = await montarModelo(env, u);
    if (r.erro) return json(r, 409);
    await audit('montar', 'jean_fin_itens', null, { modelo: 'planilha do dono' });
    return json(r);
  }

  if (recurso === 'itens') {
    if (metodo === 'POST' || metodo === 'PATCH') {
      const antes = metodo === 'PATCH' ? await itemDoDono(env, u, id) : null;
      if (metodo === 'PATCH' && !antes) return json({ erro: 'Item não encontrado.' }, 404);
      const tipo = antes ? antes.tipo : corpo.tipo;
      if (!TIPOS.includes(tipo)) return json({ erro: 'Tipo inválido.' }, 400);
      const nome = corpo.nome !== undefined ? texto(corpo.nome, 60) : antes.nome;
      if (!nome) return json({ erro: 'Dê um nome.' }, 400);
      const dia = corpo.dia !== undefined ? (corpo.dia === null || corpo.dia === '' ? null : Number(corpo.dia)) : (antes ? antes.dia : null);
      if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return json({ erro: 'Dia deve ser de 1 a 31.' }, 400);
      let pagoPor = corpo.pago_por !== undefined ? (corpo.pago_por ? Number(corpo.pago_por) : null) : (antes ? antes.pago_por : null);
      if (pagoPor && !(await itemDoDono(env, u, pagoPor, ['entrada']))) return json({ erro: 'Entrada não encontrada.' }, 400);
      if (!['conta', 'cartao'].includes(tipo)) pagoPor = null;
      const detalhe = corpo.detalhe !== undefined ? texto(corpo.detalhe, 60) || null : (antes ? antes.detalhe : null);
      if (antes) {
        await db(env).run('UPDATE jean_fin_itens SET nome = ?, dia = ?, pago_por = ?, detalhe = ? WHERE id = ?', nome, dia, pagoPor, detalhe, antes.id);
        await audit('item-mudar', 'jean_fin_itens', antes.id, { nome, dia, pago_por: pagoPor, detalhe });
        return json({ ok: true });
      }
      const ordem = (await db(env).first('SELECT COALESCE(MAX(ordem), 0) + 1 AS o FROM jean_fin_itens WHERE usuario_id = ?', u.id)).o;
      const r = await db(env).run('INSERT INTO jean_fin_itens (usuario_id, tipo, nome, dia, pago_por, detalhe, ordem, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u.id, tipo, nome, dia, pagoPor, detalhe, ordem, new Date().toISOString());
      await audit('item-criar', 'jean_fin_itens', r.meta.last_row_id, { tipo, nome, dia, pago_por: pagoPor, detalhe });
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (metodo === 'DELETE') {
      const i = await itemDoDono(env, u, id);
      if (!i) return json({ erro: 'Item não encontrado.' }, 404);
      if (i.tipo === 'entrada') await db(env).run('UPDATE jean_fin_itens SET pago_por = NULL WHERE pago_por = ? AND usuario_id = ?', i.id, u.id);
      await db(env).run('UPDATE jean_fin_itens SET ativo = 0 WHERE id = ?', i.id); // histórico fica
      await audit('item-tirar', 'jean_fin_itens', i.id, { nome: i.nome });
      return json({ ok: true });
    }
  }

  // 01/01/2027 (Claude, Opus 5.6): "Editar contas" de uma coluna. Renomear, mudar dia/entrada, criar
  // e tirar vão juntos: confere tudo antes e grava num lote só (ou entra tudo, ou nada).
  if (recurso === 'contas-fixas' && metodo === 'PUT') {
    const lista = (x) => (Array.isArray(x) ? x : []);
    const mudar = lista(corpo.mudar), criar = lista(corpo.criar), tirar = [...new Set(lista(corpo.tirar).map(Number))];
    if (mudar.length + criar.length + tirar.length > 60) return json({ erro: 'Mudanças demais de uma vez.' }, 400);
    const itens = await db(env).all('SELECT id, tipo, nome FROM jean_fin_itens WHERE usuario_id = ? AND ativo = 1', u.id);
    const conta = new Map(itens.filter((i) => i.tipo === 'conta' || i.tipo === 'cartao').map((i) => [i.id, i]));
    const ids = new Set(itens.filter((i) => i.tipo === 'entrada').map((i) => i.id));
    const campos = (c) => {
      const nome = texto(c && c.nome, 60), dia = !c || c.dia == null || c.dia === '' ? null : Number(c.dia), pagoPor = c && c.pago_por ? Number(c.pago_por) : null;
      if (!nome) return { erro: 'Toda conta precisa de um nome.' };
      if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return { erro: `${nome}: o dia deve ser de 1 a 31.` };
      if (pagoPor && !ids.has(pagoPor)) return { erro: `${nome}: escolha quem paga.` };
      return { nome, dia, pagoPor };
    };
    const lote = [], agora = new Date().toISOString();
    for (const t of tirar) {
      if (!conta.has(t)) return json({ erro: 'Conta não encontrada. Abra de novo e tente outra vez.' }, 404);
      lote.push(['UPDATE jean_fin_itens SET ativo = 0 WHERE id = ? AND usuario_id = ?', [t, u.id]]); // os valores ficam
    }
    for (const m of mudar) {
      if (!m || !conta.has(Number(m.id)) || tirar.includes(Number(m.id))) return json({ erro: 'Conta não encontrada. Abra de novo e tente outra vez.' }, 404);
      const c = campos(m); if (c.erro) return json(c, 400);
      lote.push(['UPDATE jean_fin_itens SET nome = ?, dia = ?, pago_por = ? WHERE id = ? AND usuario_id = ?', [c.nome, c.dia, c.pagoPor, Number(m.id), u.id]]);
    }
    for (const n of criar) {
      const c = campos(n); if (c.erro) return json(c, 400);
      lote.push([`INSERT INTO jean_fin_itens (usuario_id, tipo, nome, dia, pago_por, ordem, criada_em)
        SELECT ?, ?, ?, ?, ?, COALESCE(MAX(ordem), 0) + 1, ? FROM jean_fin_itens WHERE usuario_id = ?`, [u.id, n.tipo === 'cartao' ? 'cartao' : 'conta', c.nome, c.dia, c.pagoPor, agora, u.id]]);
    }
    if (lote.length) {
      await db(env).batch(lote);
      await audit('contas-editar', 'jean_fin_itens', null, { mudar, criar, tirar: tirar.map((t) => ({ id: t, nome: conta.get(t).nome })) });
    }
    return json({ ok: true });
  }

  if (recurso === 'valores' && metodo === 'PUT') {
    const valor = corpo.valor === null ? null : corpo.valor === undefined ? undefined : Number(corpo.valor);
    const r = await gravarValor(env, u, corpo.item_id, corpo.mes, valor, corpo.pago, corpo.conta_id === undefined ? undefined : Number(corpo.conta_id) || null);
    if (r.erro) return json(r, 400);
    await audit('valor', 'jean_fin_valores', r.item.id, { mes: corpo.mes, valor, pago: corpo.pago, conta_id: corpo.conta_id, aplicado: r.aplicado, antes: r.antes || null });
    return json({ ok: true, aplicado: r.aplicado });
  }

  if (recurso === 'gastos') {
    if (metodo === 'PATCH') { // de qual conta saiu
      const r = await trocarContaDoGasto(env, u, id, Number(corpo.conta_id) || null);
      if (r.erro) return json(r, r.erro === 'Gasto não encontrado.' ? 404 : 400);
      await audit('gasto-conta', 'jean_fin_gastos', id, { conta_id: corpo.conta_id || null, aplicado: r.aplicado, antes: r.antes });
      return json({ ok: true, aplicado: r.aplicado });
    }
    if (metodo === 'POST') {
      const r = await gravarGasto(env, u, corpo, 'tela');
      if (r.erro) return json(r, 400);
      await audit('gasto', 'jean_fin_gastos', r.id, { valor: corpo.valor, descricao: corpo.descricao, mes: r.mes, conta_id: corpo.conta_id || null, aplicado: r.aplicado });
      return json({ ok: true, ...r });
    }
    if (metodo === 'DELETE') {
      const g = await db(env).first('SELECT id, mes, descricao, valor, cartao_id, conta_id, aplicado FROM jean_fin_gastos WHERE id = ? AND usuario_id = ?', id, u.id);
      if (!g) return json({ erro: 'Gasto não encontrado.' }, 404);
      await db(env).batch([...(await desfazerEfeito(env, u, g, new Date().toISOString())), ['DELETE FROM jean_fin_gastos WHERE id = ?', [g.id]]]);
      await audit('gasto-apagar', 'jean_fin_gastos', g.id, { antes: g });
      return json({ ok: true });
    }
  }

  if (recurso === 'parcelados') {
    if (metodo === 'POST') {
      const descricao = texto(corpo.descricao, 80), valor = Number(corpo.valor_parcela), parcelas = Number(corpo.parcelas);
      if (!descricao) return json({ erro: 'Diga o que é.' }, 400);
      if (!centavosOk(valor) || !valor) return json({ erro: 'Valor da parcela inválido.' }, 400);
      if (!(Number.isInteger(parcelas) && parcelas >= 1 && parcelas <= 120)) return json({ erro: 'Parcelas de 1 a 120.' }, 400);
      const primeiro = mesValido(corpo.primeiro_mes) ? corpo.primeiro_mes : mesAtual();
      let cartaoId = null, pagoPor = null;
      if (corpo.cartao_id) { const c = await itemDoDono(env, u, corpo.cartao_id, ['cartao']); if (!c) return json({ erro: 'Cartão não encontrado.' }, 400); cartaoId = c.id; }
      else if (corpo.pago_por) { const e = await itemDoDono(env, u, corpo.pago_por, ['entrada']); if (!e) return json({ erro: 'Entrada não encontrada.' }, 400); pagoPor = e.id; }
      const r = await db(env).run('INSERT INTO jean_fin_parcelados (usuario_id, descricao, valor_parcela, parcelas, primeiro_mes, cartao_id, pago_por, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u.id, descricao, valor, parcelas, primeiro, cartaoId, pagoPor, new Date().toISOString());
      await audit('parcelado', 'jean_fin_parcelados', r.meta.last_row_id, { descricao, valor, parcelas, primeiro });
      return json({ ok: true });
    }
    if (metodo === 'DELETE') {
      const p = await db(env).first('SELECT id, descricao FROM jean_fin_parcelados WHERE id = ? AND usuario_id = ? AND ativo = 1', id, u.id);
      if (!p) return json({ erro: 'Parcelado não encontrado.' }, 404);
      await db(env).run('UPDATE jean_fin_parcelados SET ativo = 0 WHERE id = ?', p.id);
      await audit('parcelado-tirar', 'jean_fin_parcelados', p.id, { descricao: p.descricao });
      return json({ ok: true });
    }
  }

  if (recurso === 'combinados') {
    const agora = new Date().toISOString();
    if (metodo === 'POST') {
      const pessoa = texto(corpo.pessoa, 60), falta = Number(corpo.falta);
      if (!pessoa) return json({ erro: 'Com quem é o combinado?' }, 400);
      if (!centavosOk(falta)) return json({ erro: 'Valor inválido.' }, 400);
      const r = await db(env).run('INSERT INTO jean_fin_combinados (usuario_id, pessoa, descricao, falta, criada_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)', u.id, pessoa, texto(corpo.descricao, 120) || null, falta, agora, agora);
      await audit('combinado', 'jean_fin_combinados', r.meta.last_row_id, { pessoa, falta });
      return json({ ok: true });
    }
    const c = id ? await db(env).first('SELECT id, pessoa, descricao, falta FROM jean_fin_combinados WHERE id = ? AND usuario_id = ? AND quitado_em IS NULL', id, u.id) : null;
    if ((metodo === 'PATCH' || metodo === 'DELETE') && !c) return json({ erro: 'Combinado não encontrado.' }, 404);
    if (metodo === 'PATCH') {
      let falta = c.falta;
      if (corpo.pagamento !== undefined) { const p = Number(corpo.pagamento); if (!centavosOk(p) || !p) return json({ erro: 'Valor do pagamento inválido.' }, 400); falta = Math.max(0, c.falta - p); }
      else if (corpo.falta !== undefined) { falta = Number(corpo.falta); if (!centavosOk(falta)) return json({ erro: 'Valor inválido.' }, 400); }
      await db(env).run('UPDATE jean_fin_combinados SET falta = ?, atualizado_em = ?, quitado_em = ? WHERE id = ?', falta, agora, falta === 0 ? agora : null, c.id);
      await audit('combinado-mudar', 'jean_fin_combinados', c.id, { antes: c.falta, falta, pagamento: corpo.pagamento });
      return json({ ok: true, quitado: falta === 0 });
    }
    if (metodo === 'DELETE') {
      await db(env).run('DELETE FROM jean_fin_combinados WHERE id = ?', c.id);
      await audit('combinado-apagar', 'jean_fin_combinados', c.id, { antes: c });
      return json({ ok: true });
    }
  }

  // Chaves Pix: a auditoria registra só o banco e o tipo, nunca a chave.
  if (recurso === 'pix') {
    if (metodo === 'POST' || metodo === 'PATCH') {
      const antes = metodo === 'PATCH' ? await db(env).first('SELECT id, banco, tipo_chave, chave FROM jean_fin_pix WHERE id = ? AND usuario_id = ?', id, u.id) : null;
      if (metodo === 'PATCH' && !antes) return json({ erro: 'Chave não encontrada.' }, 404);
      const banco = corpo.banco !== undefined ? texto(corpo.banco, 40) : antes.banco;
      const tipo = corpo.tipo_chave !== undefined ? corpo.tipo_chave : antes.tipo_chave;
      const chave = corpo.chave !== undefined ? texto(corpo.chave, 120) : antes.chave;
      if (!banco) return json({ erro: 'Diga o banco.' }, 400);
      if (!TIPOS_PIX.includes(tipo)) return json({ erro: 'Tipo de chave inválido.' }, 400);
      if (antes) {
        await db(env).run('UPDATE jean_fin_pix SET banco = ?, tipo_chave = ?, chave = ? WHERE id = ?', banco, tipo, chave, antes.id);
        await audit('pix-mudar', 'jean_fin_pix', antes.id, { banco, tipo });
        return json({ ok: true });
      }
      const r = await db(env).run('INSERT INTO jean_fin_pix (usuario_id, banco, tipo_chave, chave, ordem, criada_em) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM jean_fin_pix WHERE usuario_id = ?), ?)', u.id, banco, tipo, chave, u.id, new Date().toISOString());
      await audit('pix-criar', 'jean_fin_pix', r.meta.last_row_id, { banco, tipo });
      return json({ ok: true });
    }
    if (metodo === 'DELETE') {
      const p = await db(env).first('SELECT id, banco FROM jean_fin_pix WHERE id = ? AND usuario_id = ?', id, u.id);
      if (!p) return json({ erro: 'Chave não encontrada.' }, 404);
      await db(env).run('DELETE FROM jean_fin_pix WHERE id = ?', p.id);
      await audit('pix-apagar', 'jean_fin_pix', p.id, { banco: p.banco });
      return json({ ok: true });
    }
  }

  if (recurso === 'meta' && metodo === 'PUT') {
    const chave = 'fin_meta:' + u.id;
    if (corpo.valor === null) await db(env).run('DELETE FROM jean_config WHERE chave = ?', chave);
    else {
      const v = Number(corpo.valor);
      if (!centavosOk(v) || !v) return json({ erro: 'Valor da meta inválido.' }, 400);
      const antes = await lerMeta(env, u); // mudar o valor não zera a sequência
      await gravarConfig(env, chave, { valor: v, desde: antes && antes.desde ? antes.desde : await mesPadrao(env, u) });
    }
    await audit('meta', 'jean_config', null, { valor: corpo.valor });
    return json({ ok: true });
  }

  // Assinaturas (28/12). Cancelar = PATCH com "ate" (última cobrança); o histórico fica.
  // Apagar = cadastro errado (some de todos os meses).
  if (recurso === 'assinaturas') {
    if (idTxt === 'ignorar' && metodo === 'POST') {
      const k = chaveNome(corpo.chave || '');
      if (!k) return json({ erro: 'Nada para ignorar.' }, 400);
      const lista = (await lerJson(env, 'fin_assin_ignorar:' + u.id, [])).filter((x) => x !== k).concat([k]).slice(-100);
      await gravarConfig(env, 'fin_assin_ignorar:' + u.id, lista);
      await audit('assinatura-ignorar', 'jean_config', null, { chave: k });
      return json({ ok: true });
    }
    const antes = id ? await db(env).first('SELECT id, nome, valor, periodo, dia, cartao_id, pago_por, desde, ate FROM jean_fin_assinaturas WHERE id = ? AND usuario_id = ?', id, u.id) : null;
    if ((metodo === 'PATCH' || metodo === 'DELETE') && !antes) return json({ erro: 'Assinatura não encontrada.' }, 404);
    if (metodo === 'POST' || metodo === 'PATCH') {
      const r = await conferirAssinatura(env, u, corpo, antes);
      if (r.erro) return json(r, 400);
      const d = r.dados;
      if (antes) {
        await db(env).run('UPDATE jean_fin_assinaturas SET nome = ?, valor = ?, periodo = ?, dia = ?, cartao_id = ?, pago_por = ?, desde = ?, ate = ? WHERE id = ?',
          d.nome, d.valor, d.periodo, d.dia, d.cartao_id, d.pago_por, d.desde, d.ate, antes.id);
        await audit('assinatura-mudar', 'jean_fin_assinaturas', antes.id, { antes, depois: d });
        return json({ ok: true });
      }
      const novo = await inserirAssinatura(env, u, d);
      await audit('assinatura', 'jean_fin_assinaturas', novo, d);
      return json({ ok: true, id: novo });
    }
    if (metodo === 'DELETE') {
      await db(env).run('DELETE FROM jean_fin_assinaturas WHERE id = ?', antes.id);
      await audit('assinatura-apagar', 'jean_fin_assinaturas', antes.id, { antes });
      return json({ ok: true });
    }
  }

  // Guardei (28/12): soma no guardado e conta para a meta do mês. Desfazer tira a soma.
  if (recurso === 'guardei') {
    if (metodo === 'POST') {
      const r = await gravarDeposito(env, u, corpo.item_id, Number(corpo.valor), 'tela');
      if (r.erro) return json(r, 400);
      await audit('guardei', 'jean_fin_depositos', r.id, { item: r.item.nome, valor: Number(corpo.valor), mes: r.mes });
      return json({ ok: true, total: r.total, mes: r.mes });
    }
    if (metodo === 'DELETE') {
      const d = await db(env).first('SELECT id, item_id, mes, valor, data FROM jean_fin_depositos WHERE id = ? AND usuario_id = ?', id, u.id);
      if (!d) return json({ erro: 'Não achei esse registro.' }, 404);
      const v = await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes = ?', d.item_id, d.mes);
      if (v) await db(env).run('UPDATE jean_fin_valores SET valor = ?, atualizado_em = ? WHERE item_id = ? AND mes = ?', Math.max(0, v.valor - d.valor), new Date().toISOString(), d.item_id, d.mes);
      await db(env).run('DELETE FROM jean_fin_depositos WHERE id = ?', d.id);
      await audit('guardei-desfazer', 'jean_fin_depositos', d.id, { antes: d });
      return json({ ok: true });
    }
  }

  if (recurso === 'avisos' && metodo === 'PUT') {
    const atual = await avisosDoDono(env, u);
    const novo = {
      vencimento: corpo.vencimento !== undefined ? !!corpo.vencimento : atual.vencimento,
      desafio: corpo.desafio !== undefined ? !!corpo.desafio : atual.desafio,
      saldos_dia: corpo.saldos_dia !== undefined ? (corpo.saldos_dia ? Number(corpo.saldos_dia) : null) : atual.saldos_dia,
    };
    if (novo.saldos_dia !== null && !(Number.isInteger(novo.saldos_dia) && novo.saldos_dia >= 1 && novo.saldos_dia <= 28)) return json({ erro: 'Dia dos saldos de 1 a 28.' }, 400);
    await gravarConfig(env, 'fin_avisos:' + u.id, novo);
    await audit('avisos', 'jean_config', null, novo);
    return json({ ok: true });
  }

  return json({ erro: 'rota não encontrada' }, 404);
}

// ------------------------------------------------------------------ a Jean lançando (cartão)
// Acha o item pelo nome como o dono fala: "luz", "fatura do sicredi", "cartão do MP".
const APELIDOS = [[/\bmp\b|mercado ?pago|merc ?pag/g, 'mercado pago'], [/\bluz\b|energia|eletrica/g, 'luz'], [/\bagua\b/g, 'agua']];
function normalizarNome(s) {
  let t = ' ' + semAcento(s).replace(/[^a-z0-9 ]/g, ' ') + ' ';
  for (const [re, por] of APELIDOS) t = t.replace(re, por);
  return t.replace(/\b(fatura|cartao|conta|do|da|de|no|na|o|a)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
export function acharItem(itens, nome, tipos) {
  const alvo = normalizarNome(nome);
  if (!alvo) return null;
  const candidatos = itens.filter((i) => !tipos || tipos.includes(i.tipo));
  const igual = candidatos.filter((i) => semAcento(i.nome).trim() === semAcento(nome).trim()); // "Fatura Inter" escrito igual
  if (igual.length === 1) return igual[0];
  const exato = candidatos.filter((i) => normalizarNome(i.nome) === alvo);
  if (exato.length === 1) return exato[0];
  const contem = candidatos.filter((i) => { const n = normalizarNome(i.nome); return n && (alvo.includes(n) || n.includes(alvo)); });
  return contem.length === 1 ? contem[0] : null;
}
async function itensAtivos(env, u) {
  return db(env).all('SELECT id, tipo, nome, dia, pago_por FROM jean_fin_itens WHERE usuario_id = ? AND ativo = 1', u.id);
}

// De qual conta saiu um pagamento dito à Jean: { id, texto } ou { erro } para ela perguntar.
async function contaDoPagamento(env, u, itens, dita, valor) {
  const contas = itens.filter((x) => x.tipo === 'saldo');
  if (!contas.length || /^(dinheiro|nenhuma)$/.test(semAcento(dita).trim())) return { id: null, texto: '' };
  const c = acharItem(itens, dita || '', ['saldo']);
  if (!c) return { erro: `de qual conta saiu? As do dono: ${contas.map((x) => x.nome).join(', ')} (ou "dinheiro", para não descontar)` };
  const s = await saldoEm(env, c.id, await mesPadrao(env, u));
  return { id: c.id, texto: ` · saiu do ${c.nome}${s ? ` (fica com ${reais(s.valor - valor)})` : ' (sem saldo lançado, não desconto)'}` };
}

/** Confere o pedido da Jean e monta o resumo do cartão. { args, resumo } ou { erro }. */
export async function validarLancamento(env, u, nome, a) {
  const itens = await itensAtivos(env, u);
  if (!itens.length) return { erro: 'o Financeiro ainda não foi montado: o dono precisa abrir a página Financeiro uma vez' };
  const mes = mesValido(a.mes) ? a.mes : await mesPadrao(env, u);
  if (nome === 'fin_lancar_valor' || nome === 'fin_marcar_pago') {
    // "Mercado Pago" é saldo, guardado e cartão ao mesmo tempo: o tipo desempata.
    const tipos = nome === 'fin_marcar_pago' ? ['conta', 'cartao'] : TIPOS.includes(a.tipo) ? [a.tipo] : null;
    const i = acharItem(itens, a.item, tipos);
    const repetidos = itens.filter((x) => normalizarNome(x.nome) === normalizarNome(a.item || ''));
    if (!i && repetidos.length > 1) return { erro: `"${a.item}" existe como ${repetidos.map((x) => x.tipo).join(', ')}: mande o tipo (saldo = dinheiro na conta, guardado = investimento, cartao = fatura)` };
    if (!i) return { erro: `não achei "${a.item}" no Financeiro. Itens: ${itens.filter((x) => !tipos || tipos.includes(x.tipo)).map((x) => x.nome).join(', ')}` };
    if (nome === 'fin_marcar_pago') {
      const v = await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes = ?', i.id, mes);
      if (!v && centavosDe(a.valor) === null) return { erro: `${i.nome} de ${nomeMes(mes)} ainda não tem valor: pergunte o valor e use fin_lancar_valor com pago=true` };
      const valor = v ? v.valor : centavosDe(a.valor);
      const pg = await contaDoPagamento(env, u, itens, a.conta, valor); if (pg.erro) return pg;
      return { args: { item_id: i.id, mes, valor, pago: true, conta_id: pg.id }, resumo: `Financeiro: ${i.nome} de ${nomeMes(mes)} paga (${reais(valor)})${pg.texto}` };
    }
    const valor = centavosDe(a.valor);
    if (valor === null || !centavosOk(valor)) return { erro: 'valor inválido (mande em reais, ex.: 187.40)' };
    const pago = (a.pago === true || a.pago === 'true') && (i.tipo === 'conta' || i.tipo === 'cartao');
    const pg = pago ? await contaDoPagamento(env, u, itens, a.conta, valor) : null; if (pg && pg.erro) return pg;
    const rotulo = { entrada: 'entrada', saldo: 'saldo em conta', guardado: 'guardado', fgts: 'FGTS' }[i.tipo];
    return { args: { item_id: i.id, mes, valor, ...(pago ? { pago: true, conta_id: pg.id } : {}) }, resumo: `Financeiro: ${i.nome}${rotulo ? ' (' + rotulo + ')' : ''} de ${nomeMes(mes)} = ${reais(valor)}${pago ? ', paga' + pg.texto : ''}` };
  }
  if (nome === 'fin_gasto') {
    const valor = centavosDe(a.valor);
    if (!valor || !centavosOk(valor)) return { erro: 'valor inválido (mande em reais, ex.: 45.90)' };
    const descricao = texto(a.descricao, 80);
    if (!descricao) return { erro: 'falta dizer o que foi o gasto' };
    const data = /^\d{4}-\d{2}-\d{2}$/.test(a.data || '') && a.data <= hojeBR() ? a.data : hojeBR();
    const categoria = CATEGORIAS.includes(a.categoria) ? a.categoria : 'Outros';
    let cartao = null;
    if (a.forma === 'cartao') {
      cartao = acharItem(itens, a.cartao || '', ['cartao']);
      if (!cartao) return { erro: `qual cartão? Os do dono: ${itens.filter((x) => x.tipo === 'cartao').map((x) => x.nome).join(', ')}` };
    } else if (a.forma !== 'pix') return { erro: 'falta saber como pagou: forma "cartao" (e qual) ou "pix" (Pix/débito/dinheiro)' };
    const contas = itens.filter((x) => x.tipo === 'saldo'), dinheiro = /^(dinheiro|nenhuma)$/.test(semAcento(a.conta).trim());
    let conta = null;
    if (!cartao && contas.length && !dinheiro) {
      conta = acharItem(itens, a.conta || '', ['saldo']);
      if (!conta) return { erro: `de qual conta saiu? As do dono: ${contas.map((x) => x.nome).join(', ')} (ou "dinheiro", se foi em espécie)` };
    }
    const piso = await mesAberto(env, u);
    const mes = cartao ? await mesDaFatura(env, cartao.id, data, piso) : (piso && data.slice(0, 7) < piso ? piso : data.slice(0, 7));
    const fat = cartao ? await faturaCom(env, u, cartao.id, mes, valor) : null, sal = conta ? await saldoEm(env, conta.id, await mesPadrao(env, u)) : null;
    const efeito = fat ? ` (passa a ${reais(fat.depois)})` : conta ? (sal ? ` (fica com ${reais(sal.valor - valor)})` : ' (sem saldo lançado, não desconto)') : '';
    return {
      args: { data, descricao, categoria, valor, ...(cartao ? { cartao_id: cartao.id } : {}), ...(conta ? { conta_id: conta.id } : {}) },
      resumo: `Financeiro: gasto ${reais(valor)} · ${descricao} (${categoria}) · ${cartao ? cartao.nome.replace(/^fatura\s+/i, 'cartão ') + ', fatura de ' + nomeMes(mes) : (conta ? 'Pix/débito do ' + conta.nome : a.conta ? 'dinheiro' : 'Pix/débito') + ', gasto de ' + nomeMes(mes)}${efeito} · ${data.slice(8, 10)}/${data.slice(5, 7)}`,
    };
  }
  if (nome === 'fin_guardar') {
    const i = acharItem(itens, a.item || '', ['guardado']);
    if (!i) return { erro: `onde guardou? Investimentos do dono: ${itens.filter((x) => x.tipo === 'guardado').map((x) => x.nome).join(', ')}` };
    const valor = centavosDe(a.valor);
    if (!valor || !centavosOk(valor)) return { erro: 'valor inválido (mande em reais, ex.: 100)' };
    const atual = await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1', i.id, mes);
    return { args: { item_id: i.id, valor }, resumo: `Financeiro: guardei ${reais(valor)} em ${i.nome} (passa a ${reais((atual ? atual.valor : 0) + valor)})` };
  }
  if (nome === 'fin_saldos') {
    const lista = Array.isArray(a.saldos) ? a.saldos.slice(0, 12) : [];
    if (!lista.length) return { erro: 'mande a lista de saldos: [{item, valor}]' };
    const saldos = [], nomes = [];
    for (const s of lista) {
      const i = acharItem(itens, s.item || '', ['saldo']);
      if (!i) return { erro: `não achei a conta "${s.item}". Contas do dono: ${itens.filter((x) => x.tipo === 'saldo').map((x) => x.nome).join(', ')}` };
      const valor = centavosDe(s.valor);
      if (valor === null || !centavosOk(valor)) return { erro: `valor inválido para ${i.nome}` };
      saldos.push({ item_id: i.id, valor }); nomes.push(`${i.nome} ${reais(valor)}`);
    }
    return { args: { mes, saldos }, resumo: `Financeiro: saldos de ${nomeMes(mes)} · ${nomes.join(' · ')}` };
  }
  if (nome === 'fin_assinatura') {
    let cartao = null;
    if (a.forma === 'cartao') {
      cartao = acharItem(itens, a.cartao || '', ['cartao']);
      if (!cartao) return { erro: `em qual cartão? Os do dono: ${itens.filter((x) => x.tipo === 'cartao').map((x) => x.nome).join(', ')}` };
    } else if (a.forma !== 'pix') return { erro: 'falta saber onde é cobrada: forma "cartao" (e qual) ou "pix" (Pix/débito)' };
    const valor = centavosDe(a.valor);
    const ja = (await assinaturasAtivas(env, u)).find((x) => chaveNome(x.nome) === chaveNome(a.nome || ''));
    if (ja) return { erro: `${ja.nome} já está nas assinaturas (${reais(ja.valor)}); para mudar o valor, é na página Financeiro › Assinaturas` };
    const r = await conferirAssinatura(env, u, { nome: a.nome, valor: valor === null ? NaN : valor, periodo: a.periodo === 'anual' ? 'anual' : 'mensal', dia: a.dia ? Number(a.dia) : null, forma: a.forma, cartao_id: cartao ? cartao.id : null }, null);
    if (r.erro) return { erro: r.erro };
    const d = r.dados;
    return { args: d, resumo: `Financeiro: assinatura ${d.nome} · ${reais(d.valor)}${d.periodo === 'anual' ? ' por ano' : ' por mês'} · ${cartao ? cartao.nome.replace(/^fatura\s+/i, 'cartão ') : 'Pix/débito'}${d.dia ? ' · dia ' + d.dia : ''} · a partir de ${nomeMes(d.desde)}` };
  }
  return { erro: 'lançamento desconhecido' };
}

/** Executa o cartão confirmado. */
export async function aplicarLancamento(env, u, nome, args) {
  if (nome === 'fin_gasto') {
    const r = await gravarGasto(env, u, args, 'jean');
    if (r.erro) throw new Error(r.erro);
    return { gasto_id: r.id, mes: r.mes };
  }
  if (nome === 'fin_guardar') {
    const r = await gravarDeposito(env, u, args.item_id, args.valor, 'jean');
    if (r.erro) throw new Error(r.erro);
    return { item: r.item.nome, total: r.total, mes: r.mes };
  }
  if (nome === 'fin_saldos') {
    for (const s of args.saldos) { const r = await gravarValor(env, u, s.item_id, args.mes, s.valor); if (r.erro) throw new Error(r.erro); }
    return { saldos: args.saldos.length, mes: args.mes };
  }
  if (nome === 'fin_assinatura') {
    const r = await conferirAssinatura(env, u, args, null);
    if (r.erro) throw new Error(r.erro);
    return { assinatura_id: await inserirAssinatura(env, u, r.dados) };
  }
  const r = await gravarValor(env, u, args.item_id, args.mes, args.valor, args.pago, args.conta_id);
  if (r.erro) throw new Error(r.erro);
  return { item: r.item.nome, mes: args.mes };
}

// ------------------------------------------------------------------ pedido direto (sem Gemini)
// "gastei 45 no mercado no MP", "a luz deu 187,40", "a fatura do sicredi veio 1.546,13",
// "paguei a luz". Vira o MESMO cartão de confirmação, sem gastar o Gemini. Na dúvida (sem
// forma de pagamento, item que não existe), devolve null e a Jean normal resolve.
const NUM = '(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
export async function entenderLancamento(env, u, frase) {
  // t = sem acento e minúsculo (para entender); o = como o dono escreveu (para a descrição).
  // semAcento não muda o tamanho de texto já composto (NFC), então as posições batem.
  let o = String(frase || '').normalize('NFC').trim();
  let t = semAcento(o);
  const pre = t.match(/^(jean|sexta[- ]feira|trinity)[,!.\s]+/);
  if (pre) { t = t.slice(pre[0].length); o = o.slice(pre[0].length); }
  t = t.replace(/[?!.]+$/, '').trimEnd();
  // 28/12: "saldos: Sicredi 1.200, Inter 350" (também a resposta à mensagem do Telegram que
  // pede os saldos). Todos os nomes têm que ser contas da página; senão, a Jean normal resolve.
  const sd = t.match(/^saldos?\s*(?:de hoje|agora)?\s*[:\-]?\s*(.+)$/s);
  if (sd && /\d/.test(sd[1]) && t.length <= 400) {
    const itens = await itensAtivos(env, u), saldos = [];
    for (const p of sd[1].split(/\s*(?:;|\n|,(?=\s*[a-z])|\s+e\s+)\s*/)) {
      const x = p.replace(/[:=]/g, ' ').trim().match(new RegExp(`^(.+?)\\s+(?:r\\$\\s*)?${NUM}\\s*(?:reais)?$`));
      const i = x && acharItem(itens, x[1], ['saldo']);
      if (!i) return null;
      saldos.push({ item: i.nome, valor: x[2] });
    }
    return saldos.length ? { nome: 'fin_saldos', args: { saldos } } : null;
  }
  if (t.length > 140 || !/\d|paguei/.test(t)) return null;
  // 28/12: "guardei 100 no Inter", "investi 200 na Rico"
  let m = t.match(new RegExp(`^(?:guardei|investi|apliquei|coloquei)\\s+(?:r\\$\\s*)?${NUM}\\s*(?:reais|conto|pila)?\\s+(?:no|na|em|pro|pra|para o|para a)\\s+(?:cdb\\s+(?:do|da)\\s+)?(.+)$`));
  if (m) {
    const i = acharItem(await itensAtivos(env, u), m[2], ['guardado']);
    return i ? { nome: 'fin_guardar', args: { item: i.nome, valor: m[1] } } : null;
  }
  m = t.match(new RegExp(`^(?:gastei|comprei|paguei)\\s+(?:r\\$\\s*)?${NUM}\\s*(?:reais|conto|pila)?\\s+(?:no|na|em|de|com|num|numa)\\s+(.+)$`));
  if (m) {
    const itens = await itensAtivos(env, u);
    let resto = m[2], forma = null, cartao = null;
    const fp = resto.match(/\s+(?:no|na|em|pelo|pela|com o|com a|via)?\s*(?:cartao de )?(pix|debito|dinheiro)(?:\s+(?:do|da|no|na|pelo|pela)\s+(.+))?$/);
    let conta = null;
    if (fp) {
      forma = 'pix'; resto = resto.slice(0, fp.index);
      const contas = itens.filter((x) => x.tipo === 'saldo'), c = fp[2] ? acharItem(itens, fp[2], ['saldo']) : null;
      if (fp[2] && !c) return null; // "em dinheiro no bar": a Jean normal entende
      if (fp[1] === 'dinheiro') conta = 'dinheiro';
      else if (c) conta = c.nome;
      else if (contas.length) return { aviso: `De qual conta saiu? Me diga assim: "gastei ${m[1]} em ${resto.trim()} no ${fp[1] === 'pix' ? 'pix' : 'débito'} do ${contas[0].nome}". Suas contas: ${contas.map((x) => x.nome).join(', ')}.` };
    }
    else {
      const fc = resto.match(/\s+(?:no|na|pelo|pela|com o|com a)\s+(?:cartao\s+(?:do|da|de)?\s*)?(.+)$/);
      if (fc) { const c = acharItem(itens, fc[1], ['cartao']); if (c) { forma = 'cartao'; cartao = c.nome; resto = resto.slice(0, fc.index); } }
    }
    if (!forma) return null;
    const inicio = m[0].length - m[2].length;
    const desc = (o.length === semAcento(o).length ? o.slice(inicio, inicio + resto.length) : resto).trim();
    if (!desc || desc.length > 60) return null;
    // Já é assinatura cadastrada: entra sozinha na fatura; lançar de novo contaria duas vezes.
    const assin = (await assinaturasAtivas(env, u)).find((a) => { const k = chaveNome(a.nome), d = chaveNome(desc); return k && d && (d === k || d.includes(k)); });
    if (assin) return { aviso: `${assin.nome} já está nas suas assinaturas (${reais(assin.valor)}${assin.periodo === 'anual' ? ' por ano' : ' por mês'}) e entra sozinha ${assin.cartao_id ? 'na fatura' : 'nas contas do mês'}. Não lancei de novo para não contar duas vezes. Se o valor mudou, é na página Financeiro › Assinaturas.` };
    return { nome: 'fin_gasto', args: { valor: m[1], descricao: desc.charAt(0).toUpperCase() + desc.slice(1), forma, cartao, conta, categoria: categoriaDe(desc) } };
  }
  m = t.match(new RegExp(`^(?:a |o )?(.+?)\\s+(?:deu|veio|ficou|foi|chegou|vai ser)\\s+(?:de\\s+)?(?:r\\$\\s*)?${NUM}\\s*(?:reais)?$`));
  if (m) {
    const itens = await itensAtivos(env, u);
    const i = acharItem(itens, m[1], ['conta', 'cartao']);
    if (!i) return null;
    return { nome: 'fin_lancar_valor', args: { item: i.nome, tipo: i.tipo, valor: m[2] } };
  }
  m = t.match(/^(?:ja )?paguei\s+(?:a |o )?(.+)$/);
  if (m && !/\d/.test(m[1])) {
    const itens = await itensAtivos(env, u);
    // "paguei a luz pelo Inter", "paguei a fatura do Inter no pix do Mercado Pago": testa cada
    // "do/no/pelo..." do fim para o começo até os dois lados baterem com itens da página.
    let i = null, conta = null;
    const re = /\s+(?:(?:no|com o|pelo|via)\s+)?(?:(?:pix|debito)\s+)?(?:do|da|no|na|pelo|pela|com o|com a|em)\s+/g;
    const cortes = []; for (let x; (x = re.exec(m[1]));) { cortes.push([x.index, re.lastIndex]); re.lastIndex = x.index + 1; }
    for (const [de, ate] of cortes.reverse()) {
      const dir = m[1].slice(ate).trim(), it = acharItem(itens, m[1].slice(0, de), ['conta', 'cartao']);
      const c = dir === 'dinheiro' ? { nome: 'dinheiro' } : acharItem(itens, dir, ['saldo']);
      if (it && c) { i = it; conta = c.nome; break; }
    }
    if (!i) i = acharItem(itens, m[1], ['conta', 'cartao']);
    if (!i) return null;
    const contas = itens.filter((x) => x.tipo === 'saldo');
    if (!conta && contas.length && (await db(env).first('SELECT valor FROM jean_fin_valores WHERE item_id = ? AND mes = ?', i.id, await mesPadrao(env, u)))) {
      return { aviso: `De qual conta saiu? Me diga assim: "paguei a ${i.nome.toLowerCase()} pelo ${contas[0].nome}". Suas contas: ${contas.map((x) => x.nome).join(', ')} (ou "em dinheiro", para não descontar).` };
    }
    return { nome: 'fin_marcar_pago', args: { item: i.nome, conta } };
  }
  return null;
}
function categoriaDe(d) {
  const s = semAcento(d);
  if (/mercado|supermercado|atacad|feira|padaria|acougue|hortifruti/.test(s)) return 'Mercado';
  if (/ifood|restaurante|lanche|pizza|hamburg|bar\b|almoco|janta|marmita|cafe/.test(s)) return 'Comida fora';
  if (/uber|99|gasolina|combustivel|posto|onibus|pedagio|estacionamento/.test(s)) return 'Transporte';
  if (/farmacia|remedio|medico|consulta|exame|dentista/.test(s)) return 'Saúde';
  if (/netflix|spotify|assinatura|prime|youtube|disney|hbo|icloud/.test(s)) return 'Assinaturas';
  if (/cinema|show|jogo|steam|passeio|viagem/.test(s)) return 'Lazer';
  if (/material|construcao|casa|movel|eletro/.test(s)) return 'Casa';
  return 'Outros';
}
