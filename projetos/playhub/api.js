// projetos/playhub/api.js - rotas do projeto "Playhub".
// Chega aqui tudo que for /api/p/playhub/<resto>, ja com sessao conferida pela porta
// unica (functions/api/[[path]].js). Tabelas deste projeto levam o prefixo playhub_,
// para nunca se misturarem com as de outro projeto do hub.
// Autoria: Claude (Opus 5.5).

export async function rotas({ partes, metodo, json }) {
  // Exemplo: GET /api/p/playhub/ping
  if (partes[0] === 'ping' && metodo === 'GET') return json({ ok: true, projeto: 'playhub' });
  return json({ erro: 'rota nao encontrada', projeto: 'playhub' }, 404);
}
