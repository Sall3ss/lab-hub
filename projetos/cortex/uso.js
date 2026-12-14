// projetos/cortex/uso.js - quanto o Cortex gastou da Groq e do Gemini grátis (painel "Cotas IA").
// 14/12/2026, pedido do dono: "visualizar o quão próximo estou do limite e quando vai resetar".
// Autoria: Claude (Opus 5.5), Lab Hub.
//
// A conta é do Cortex (cada pedido que ele faz). O número oficial só aparece quando o serviço recusa
// (429): aí a Groq diz "Used X, Limit Y" e o Gemini diz o limite do modelo; isso fica guardado e passa
// a valer como limite. A Jean usa a MESMA chave do Gemini e não entra nesta conta (outro projeto).
import { db } from '../../lib/db.js';

// Plano grátis da Groq para o Whisper (valem até a Groq informar outro numa recusa).
export const GROQ_PADRAO = { ASH: 7200, ASD: 28800, RPD: 2000 };

export async function registrarUso(env, x) {
  try {
    const agora = new Date().toISOString();
    await db(env).run(
      `INSERT INTO cortex_uso_ia (servico, modelo, finalidade, audio_s, ok, limite_tipo, limite, usado, livre_em, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      x.servico, x.modelo || null, x.finalidade || null, Number(x.audio_s) || 0, x.ok === false ? 0 : 1,
      x.limite_tipo || null, x.limite ?? null, x.usado ?? null, x.livre_em || null, agora);
    if (Math.random() < 0.02) {
      await db(env).run('DELETE FROM cortex_uso_ia WHERE criado_em < ?', new Date(Date.now() - 3 * 86400000).toISOString());
    }
  } catch { /* a conta nunca atrapalha o trabalho */ }
}

// A cota diária do Gemini vira à meia-noite do Pacífico.
export function viradaGemini(agora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false,
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(agora).map((x) => [x.type, x.value]));
  const passou = (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second);
  return { ultima: new Date(agora.getTime() - passou * 1000), proxima: new Date(agora.getTime() + (86400 - passou) * 1000) };
}

const ISO = (ms) => new Date(ms).toISOString();

// Groq: áudio da última hora e das últimas 24 h (mínimo de 10 s por pedido, como ela cobra).
export async function usoGroq(env, agora = Date.now()) {
  const b = db(env);
  const soma = async (desde) => b.first(
    `SELECT COALESCE(SUM(CASE WHEN audio_s < 10 THEN 10 ELSE audio_s END), 0) AS s, COUNT(*) AS n, MIN(criado_em) AS mais_antigo
       FROM cortex_uso_ia WHERE servico = 'groq' AND ok = 1 AND criado_em >= ?`, ISO(desde));
  const [h, d] = await Promise.all([soma(agora - 3600000), soma(agora - 86400000)]);
  const recusas = await b.all(
    `SELECT limite_tipo, limite, usado, livre_em, criado_em FROM cortex_uso_ia
      WHERE servico = 'groq' AND ok = 0 AND criado_em >= ? ORDER BY criado_em DESC LIMIT 50`, ISO(agora - 2 * 86400000));
  const lim = { ...GROQ_PADRAO };
  for (const r of recusas.slice().reverse()) if (r.limite_tipo && r.limite) lim[r.limite_tipo] = r.limite;
  const bloq = recusas.filter((r) => r.livre_em && Date.parse(r.livre_em) > agora).sort((a, c) => c.livre_em.localeCompare(a.livre_em))[0] || null;
  const ultima = recusas[0] || null;
  // O número da própria Groq numa recusa recente vale mais que a nossa conta (que começou em 14/12 e
  // não vê o que veio antes): dia até 1 h depois da recusa, hora até 10 min.
  const oficial = (tipo, prazo) => { const r = recusas.find((x) => x.limite_tipo === tipo && x.usado != null); return r && agora - Date.parse(r.criado_em) < prazo ? r.usado : 0; };
  h.s = Math.max(h.s, oficial('ASH', 600000)); d.s = Math.max(d.s, oficial('ASD', 3600000));
  return {
    hora: { usado_s: Math.round(h.s), limite_s: lim.ASH, libera_em: h.mais_antigo ? ISO(Date.parse(h.mais_antigo) + 3600000) : null },
    dia: { usado_s: Math.round(d.s), limite_s: lim.ASD, libera_em: d.mais_antigo ? ISO(Date.parse(d.mais_antigo) + 86400000) : null },
    pedidos_dia: { usado: d.n, limite: lim.RPD },
    bloqueado: bloq ? { tipo: bloq.limite_tipo, ate: bloq.livre_em } : null,
    // o que a própria Groq disse na última recusa (o número oficial)
    oficial: ultima && ultima.usado != null ? { tipo: ultima.limite_tipo, usado: ultima.usado, limite: ultima.limite, em: ultima.criado_em } : null,
  };
}

// Gemini: pedidos de cada modelo desde a virada do dia (meia-noite do Pacífico).
export async function usoGemini(env, agora = new Date()) {
  const b = db(env);
  const { ultima, proxima } = viradaGemini(agora);
  const modelos = [env.CORTEX_MODELO || 'gemini-3.8-flash', env.CORTEX_MODELO_RESERVA || 'gemini-3.5-flash-lite'];
  const usos = await b.all(
    `SELECT modelo, COUNT(*) AS n FROM cortex_uso_ia WHERE servico = 'gemini' AND ok = 1 AND criado_em >= ? GROUP BY modelo`, ISO(ultima.getTime()));
  const fins = await b.all(
    `SELECT finalidade, COUNT(*) AS n FROM cortex_uso_ia WHERE servico = 'gemini' AND ok = 1 AND criado_em >= ? GROUP BY finalidade ORDER BY n DESC`, ISO(ultima.getTime()));
  const recusas = await b.all(
    `SELECT modelo, limite_tipo, limite, livre_em, criado_em FROM cortex_uso_ia WHERE servico = 'gemini' AND ok = 0 ORDER BY criado_em DESC LIMIT 200`);
  return {
    reseta_em: proxima.toISOString(),
    modelos: modelos.map((m) => {
      const dia = recusas.find((r) => r.modelo === m && r.limite_tipo === 'dia' && r.limite);
      const hoje = recusas.find((r) => r.modelo === m && r.limite_tipo === 'dia' && r.criado_em >= ultima.toISOString());
      const minuto = recusas.find((r) => r.modelo === m && r.limite_tipo === 'minuto' && r.livre_em && Date.parse(r.livre_em) > agora.getTime());
      return {
        modelo: m, principal: m === modelos[0],
        usado: (usos.find((u) => u.modelo === m) || {}).n || 0,
        limite: dia ? dia.limite : null,        // só se conhece depois da 1ª recusa diária
        esgotado: !!hoje,
        minuto_ate: minuto ? minuto.livre_em : null,
      };
    }),
    por_finalidade: fins.map((f) => ({ finalidade: f.finalidade || 'outros', n: f.n })),
  };
}

// Divide o texto das lives: a Groq faz enquanto tem folga; perto do fim da cota dela, o Gemini
// assume (o resto da Groq fica para as legendas dos Shorts, que precisam do tempo de cada palavra).
export async function groqApertada(env, dur) {
  try {
    const g = await usoGroq(env);
    if (g.bloqueado) return true;
    return g.dia.usado_s + dur > g.dia.limite_s * 0.6 || g.hora.usado_s + dur > g.hora.limite_s * 0.8;
  } catch { return false; }
}
export async function geminiEsgotado(env) {
  try { return (await usoGemini(env)).modelos.every((m) => m.esgotado); } catch { return false; }
}
