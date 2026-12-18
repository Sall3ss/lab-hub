// projetos/jean/despertador/worker.js - o "relogio" da Jean (19/12/2026). Lab Hub, Claude (Opus 5.5).
//
// Worker separado, na Cloudflare pessoal do dono, com cron a cada minuto (o Pages nao tem
// cron). Ele NAO faz o trabalho: so bate em /api/p/jean/maquina/despertador, e quem trabalha
// e o codigo da Jean no Pages (projetos/jean/despertador.js), com os mesmos segredos de la.
// Publicado pelo deploy (.github/workflows/deploy.yml, passo "Despertador da Jean").
//
// Senha: le `despertador_chave` em jean_config (mesmo D1 do hub). Na primeira vez, cria uma
// com 32 bytes aleatorios. Assim ninguem precisa gravar segredo novo, e o valor nunca passa
// por maquina de desenvolvimento.

async function chave(env) {
  const ler = () => env.DB.prepare("SELECT valor FROM jean_config WHERE chave = 'despertador_chave'").first();
  let r = await ler();
  if (r && r.valor) return r.valor;
  const b = crypto.getRandomValues(new Uint8Array(32));
  const nova = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare("INSERT INTO jean_config (chave, valor, atualizada_em) VALUES ('despertador_chave', ?, ?) ON CONFLICT(chave) DO NOTHING")
    .bind(nova, new Date().toISOString()).run();
  r = await ler();
  return r.valor;
}

async function bater(env) {
  const url = String(env.JEAN_URL || '').replace(/\/+$/, '') + '/api/p/jean/maquina/despertador';
  const resp = await fetch(url, { method: 'POST', headers: { 'X-Despertador-Chave': await chave(env) } });
  const texto = await resp.text();
  if (!resp.ok) throw new Error(`despertador: ${resp.status} ${texto.slice(0, 300)}`);
  console.log('[jean/despertador]', texto.slice(0, 300));
}

// 19/12: o relogio anota no D1 cada vez que acorda (e o erro, se a chamada falhar). Assim o
// Monitor mostra se ele esta instalado e por que a batida nao chegou, sem precisar abrir o
// painel da Cloudflare.
async function anotar(env, ok, erro) {
  const agora = new Date().toISOString();
  await env.DB.prepare("INSERT INTO jean_config (chave, valor, atualizada_em) VALUES ('despertador_worker', ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em")
    .bind(JSON.stringify({ quando: agora, ok, erro: erro ? String(erro).slice(0, 300) : null }), agora).run();
}

async function acordar(env) {
  try { await bater(env); await anotar(env, true, null); }
  catch (e) { console.error('[jean/despertador]', e && e.message); await anotar(env, false, (e && e.message) || String(e)).catch(() => {}); }
}

export default {
  async scheduled(_evento, env, ctx) { ctx.waitUntil(acordar(env)); },
  async fetch() { return new Response('Despertador da Jean (sem pagina).', { status: 404 }); },
};
