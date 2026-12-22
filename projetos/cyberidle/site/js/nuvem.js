// Cyberidle: conta e salvamento na nuvem (cliente). Usa as MESMAS rotas e a MESMA derivação de
// senha do jogo anterior (projetos/cyberidle/nuvem/), então as contas existentes continuam
// valendo e quem já estava conectado segue conectado. A senha não sai do aparelho: vai só uma
// chave derivada (PBKDF2, feita aqui para o servidor grátis não gastar CPU).
// Lab Hub, Claude (Opus 5.5), 22/12/2026.

const CHAVE_LS = 'cyberidle.nuvem';
const ITERACOES = 150_000;
const USUARIO = /^[a-zA-Z0-9_-]{3,20}$/;

export class ErroNuvem extends Error {
  constructor(mensagem, status = 0, dados = {}) {
    super(mensagem);
    this.status = status;
    this.dados = dados;
  }
}

export function contaNuvem() {
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE_LS) || 'null');
    return c && typeof c.token === 'string' && typeof c.usuario === 'string' ? { versao: 0, ...c } : null;
  } catch {
    return null;
  }
}

function guardar(conta) {
  try {
    if (conta) localStorage.setItem(CHAVE_LS, JSON.stringify(conta));
    else localStorage.removeItem(CHAVE_LS);
  } catch { /* sem armazenamento: segue só neste aparelho */ }
}

export function marcarVersao(versao) {
  const c = contaNuvem();
  if (c) guardar({ ...c, versao });
}

async function derivarChave(usuario, senha) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(`cyberidle:${usuario.toLowerCase()}`), iterations: ITERACOES },
    base,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function pedir(metodo, rota, corpo, token, manter = false) {
  let r;
  try {
    r = await fetch(`/api/nuvem/${rota}`, {
      method: metodo,
      keepalive: manter,
      headers: {
        ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroNuvem('Sem conexão com a nuvem. Confira a internet e tente de novo.');
  }
  let dados = {};
  try { dados = await r.json(); } catch { /* resposta vazia */ }
  if (!r.ok) {
    if (r.status === 401 && token) guardar(null);
    throw new ErroNuvem(dados.error || 'A nuvem não respondeu. Tente de novo em instantes.', r.status, dados);
  }
  return dados;
}

export function validarUsuario(usuario) {
  if (!USUARIO.test(usuario)) return 'Use de 3 a 20 letras, números, hífen ou sublinhado.';
  return '';
}

export async function entrar(usuario, senha, criar) {
  const chave = await derivarChave(usuario, senha);
  const r = await pedir('POST', criar ? 'registrar' : 'entrar', { usuario, chave });
  guardar({ usuario: r.usuario, token: r.token, versao: 0 });
  return r.usuario;
}

export async function sair() {
  const c = contaNuvem();
  guardar(null);
  if (c) await pedir('POST', 'sair', {}, c.token).catch(() => undefined);
}

/** Save da nuvem: { versao, atualizadoEm, dados } (dados = texto ou null). */
export async function baixar() {
  const c = contaNuvem();
  if (!c) throw new ErroNuvem('Entre na sua conta.', 401);
  return pedir('GET', 'save', undefined, c.token);
}

export async function enviar(dados, manter = false) {
  const c = contaNuvem();
  if (!c) throw new ErroNuvem('Entre na sua conta.', 401);
  const r = await pedir('PUT', 'save', { versaoBase: c.versao || 0, dados }, c.token, manter);
  marcarVersao(r.versao);
  return r;
}

/** Ranking (etapa 4, 22/12/2026): aberto; com conta, a nuvem devolve também o lugar dela. */
export async function placar(tipo) {
  const c = contaNuvem();
  return pedir('GET', `placar?tipo=${encodeURIComponent(tipo)}`, undefined, c?.token);
}
