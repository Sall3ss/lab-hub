// projetos/nova-era-barbershop/api.js - rotas do projeto "Nova Era Barbershop".
// Chega aqui tudo que for /api/p/nova-era-barbershop/<resto>, ja com sessao conferida pela porta
// unica (functions/api/[[path]].js). Tabelas deste projeto levam o prefixo nova_era_barbershop_,
// para nunca se misturarem com as de outro projeto do hub.
// Autoria: Claude (Opus 5.5).

export async function rotas({ partes, metodo, json }) {
  // Exemplo: GET /api/p/nova-era-barbershop/ping
  if (partes[0] === 'ping' && metodo === 'GET') return json({ ok: true, projeto: 'nova-era-barbershop' });
  return json({ erro: 'rota nao encontrada', projeto: 'nova-era-barbershop' }, 404);
}
