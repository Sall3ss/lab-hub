// projetos/cortex/shorts.js - Shorts no formato que alcança (12/12/2026, pedido do dono, com um canal
// de cortes da mesma viagem como referência): título curto de reação + hashtags de quem aparece,
// frase do momento fixa na tela e créditos (canal de cada criador) no rodapé.
// Os criadores vêm da ficha de Criadores (nome, apelidos, hashtags fixas, canais).
// Autoria: Claude (Opus 5.5), Lab Hub, 12/12/2026.

const arr = (x) => { if (Array.isArray(x)) return x; try { const a = JSON.parse(x || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
export const chave = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const EMOJI = /\p{Extended_Pictographic}(\u{FE0F}|\u{200D}\p{Extended_Pictographic})*/gu;
export const TITULO_SHORT_MAX = 45;     // a frase (sem as hashtags): o celular mostra ~40 caracteres
export const TEXTO_TELA_MAX = 48;

// Criadores que podem estar no corte: o da live primeiro, depois os outros (video.perfil e video.elenco).
export function marcasDoVideo(video) {
  const ps = [video && video.perfil, ...((video && video.elenco) || [])].filter(Boolean);
  const vistos = new Set();
  return ps.map((p, i) => {
    const hb = arr(p.hashtags_base)[0];
    const hashtag = '#' + (hb ? chave(hb) : chave(p.nome));
    return { nome: p.nome, chaves: [p.nome, ...arr(p.apelidos)].map(chave).filter((k) => k.length >= 3),
      hashtag, canal: arr(p.canais)[0] || null, link: p.link_live || null, daLive: i === 0 && p === video.perfil };
  }).filter((m) => m.hashtag.length > 2 && !vistos.has(m.nome) && vistos.add(m.nome));
}

// Nomes vindos da IA (ou do "quem fala") -> criadores cadastrados, sem repetir, na ordem das marcas.
export function presentesDe(nomes, marcas) {
  const ks = arr(nomes).map(chave).filter(Boolean);
  // só o nome da ficha ou um apelido dela, exatos (parecido não vale: "Fulano" não é "Fulano Teste")
  return (marcas || []).filter((m) => ks.some((k) => m.chaves.includes(k)));
}

// Frase do título: sem hashtag (o painel põe), no máximo 1 emoji, curta. + hashtags dos presentes (até 3).
export function tituloShort(frase, presentes) {
  let e = 0;
  let t = String(frase || '').replace(/(^|\s)#\S+/g, ' ').replace(EMOJI, (m) => (++e === 1 ? m : ''))
    .replace(/[ \t]+/g, ' ').trim();
  if (t.length > TITULO_SHORT_MAX + 15) t = t.slice(0, TITULO_SHORT_MAX + 15).replace(/\s+\S*$/, '').trim();
  const tags = [...new Set((presentes || []).map((m) => m.hashtag))].slice(0, 3);
  let out = t;
  for (const h of tags) if ((out + ' ' + h).length <= 100) out += ' ' + h;
  return out.trim();
}

// 12/12: "Link live" da ficha (perfil das lives). Aceita com ou sem https://; devolve o link limpo,
// '' (vazio) ou null (não é um endereço).
export function lerLinkLive(t) {
  let x = String(t || '').trim();
  if (!x) return '';
  if (!/^https?:\/\//i.test(x)) x = 'https://' + x;
  let u; try { u = new URL(x); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !/\.[a-z]{2,}$/i.test(u.hostname) || u.pathname.replace(/\/+$/, '').length < 2) return null;
  return ('https://' + u.hostname.toLowerCase().replace(/^www\./, '') + u.pathname.replace(/\/+$/, '')).slice(0, 200);
}
// Como o link aparece nos créditos: "KICK.COM/NOME"
export function creditoDoLink(l) {
  const x = lerLinkLive(l);
  return x ? decodeURIComponent(x.replace(/^https:\/\//, '')).toUpperCase().slice(0, 50) : null;
}
// O nome no fim do link (para casar a live com o criador): "https://kick.com/nome" -> "nome"
export function canalDoLink(l) {
  const x = lerLinkLive(l);
  return x ? decodeURIComponent(x.split('/').pop()).replace(/^@/, '').toLowerCase() : null;
}

export function textoTela(t) {
  return String(t || '').replace(EMOJI, '').replace(/(^|\s)#\S+/g, ' ').replace(/\s+/g, ' ').trim()
    .toLocaleUpperCase('pt-BR').slice(0, TEXTO_TELA_MAX).trim() || null;
}

// Créditos no rodapé do vídeo: o "Link live" de cada presente (12/12); sem link, o canal da ficha com
// a plataforma da live; sem nenhum dos dois, fica de fora.
export function creditos(presentes, plataforma) {
  const base = plataforma === 'twitch' ? 'TWITCH.TV/' : plataforma === 'youtube' ? 'YOUTUBE.COM/@' : 'KICK.COM/';
  return [...new Set((presentes || []).map((m) => creditoDoLink(m.link) || (m.canal ? base + String(m.canal).toUpperCase() : null)).filter(Boolean))].slice(0, 4);
}
