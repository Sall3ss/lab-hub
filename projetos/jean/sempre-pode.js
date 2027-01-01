// projetos/jean/sempre-pode.js - "Aprovar sempre" (ideia 4 da avaliacao do OpenJarvis,
// pedida pelo dono em 29/12/2026). No cartao, o botao "Sempre pode" confirma aquele e libera o
// TIPO de acao: da proxima vez a Jean ja faz e so conta o que fez.
//
// Travas:
//   - so os tipos da lista abaixo (nada que apaga, desmarca, conclui ou mexe em outro projeto);
//   - nunca em missao, nunca com visitante, nunca depois de ler conteudo de fora (escudo.js);
//   - o dono volta a "perguntar sempre" em Pulso › Ajustes › Privacidade e segurança.
// Guardado em jean_config ('sempre_pode:<usuario>' = lista de ferramentas).
//
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { db } from '../../lib/db.js';
import { auditar } from '../../lib/audit.js';

export const LIBERAVEIS = {
  criar_nota: 'Anotar nos projetos',
  criar_tarefa: 'Criar tarefa',
  lembrar: 'Guardar memória',
  criar_evento: 'Marcar compromisso na Agenda',
  mover_ideia: 'Levar ideia do caderno para um projeto',
  cardapio_salvar: 'Salvar o cardápio da semana',
  combinar_cobranca: 'Combinar de eu cobrar depois',
  fin_gasto: 'Lançar gasto (cartão, Pix ou débito)',
  fin_lancar_valor: 'Lançar valor de conta ou fatura',
  fin_marcar_pago: 'Marcar conta como paga',
  fin_guardar: 'Lançar dinheiro guardado',
  fin_saldos: 'Atualizar saldos das contas',
  fin_assinatura: 'Cadastrar assinatura',
};

export function sempreLiberada(nome) { return Object.prototype.hasOwnProperty.call(LIBERAVEIS, nome); }

const chave = (u) => 'sempre_pode:' + u.id;

export async function listarSempre(env, u) {
  const l = await db(env).first('SELECT valor FROM jean_config WHERE chave = ?', chave(u));
  let lista = [];
  try { lista = l ? JSON.parse(l.valor) : []; } catch { lista = []; }
  return (Array.isArray(lista) ? lista : []).filter(sempreLiberada);
}

export async function podeSempre(env, u, nome) {
  return sempreLiberada(nome) && (await listarSempre(env, u)).includes(nome);
}

async function gravarLista(env, u, lista) {
  await db(env).run(
    'INSERT INTO jean_config (chave, valor, atualizada_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizada_em = excluded.atualizada_em',
    chave(u), JSON.stringify(lista), new Date().toISOString(),
  );
}

/** Libera um tipo. Devolve { erro } se nao for liberavel. */
export async function liberarSempre(env, u, nome, ip) {
  if (!sempreLiberada(nome)) return { erro: 'Esse tipo de ação sempre pede confirmação.' };
  const lista = await listarSempre(env, u);
  if (!lista.includes(nome)) {
    lista.push(nome);
    await gravarLista(env, u, lista);
    await auditar(env, { quem: u.email, acao: 'jean-sempre-pode-liberar', entidade: 'jean_config', depois: { ferramenta: nome }, ip });
  }
  return { lista };
}

export async function revogarSempre(env, u, nome, ip) {
  const lista = (await listarSempre(env, u)).filter((n) => n !== nome);
  await gravarLista(env, u, lista);
  await auditar(env, { quem: u.email, acao: 'jean-sempre-pode-revogar', entidade: 'jean_config', depois: { ferramenta: nome }, ip });
  return { lista };
}

/** Para a tela: o que esta liberado e o que da para liberar. */
export async function situacaoSempre(env, u) {
  const lista = await listarSempre(env, u);
  return {
    liberadas: lista.map((n) => ({ ferramenta: n, rotulo: LIBERAVEIS[n] })),
    possiveis: Object.entries(LIBERAVEIS).map(([ferramenta, rotulo]) => ({ ferramenta, rotulo, liberada: lista.includes(ferramenta) })),
  };
}
