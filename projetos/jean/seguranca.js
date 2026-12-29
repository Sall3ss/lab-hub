// projetos/jean/seguranca.js - "Para onde vão meus dados" (ideia 3 da avaliacao do OpenJarvis,
// pedida pelo dono em 29/12/2026). Pulso › Ajustes › Privacidade e segurança mostra, servico
// por servico, o que sai daqui e o que nunca sai, se ele esta ligado, e o que o escudo e o
// filtro (escudo.js) seguraram nos ultimos 7 dias. Junto, o "Sempre pode" (sempre-pode.js).
//
// O texto de cada servico foi escrito a partir do codigo (o que cada arquivo manda), nao do
// que se imagina: ao ligar um servico novo, acrescente aqui.
//
// Autoria: Claude (Opus 5.5), Lab Hub, 29/12/2026.

import { db } from '../../lib/db.js';
import { diaBR } from './missoes.js';
import { estadoDaAgenda } from './agenda.js';
import { casaConfigurada } from './casa.js';
import { situacaoSempre } from './sempre-pode.js';

export async function dadosDeSeguranca(env, u) {
  const chat = await db(env).first("SELECT 1 AS ok FROM jean_config WHERE chave = 'telegram_chat'");
  const agendaLigada = (await estadoDaAgenda(env, u).catch(() => ({}))).conectada === true;
  const destinos = [
    {
      nome: 'Google Gemini (a inteligência da Jean)', ligado: !!env.JEAN_GEMINI_API_KEY,
      vai: ['suas mensagens e as últimas falas da conversa', 'fichas dos projetos, memórias e missões (o contexto)', 'áudios para transcrever e fotos do Telegram para descrever (não ficam guardados)', 'o texto que a Jean fala em voz alta', 'perguntas de pesquisa na internet', 'treinos e peso, só quando você pergunta sobre eles'],
      nunca: ['CPF, CNPJ, número de cartão, senha, chave Pix e chaves de serviços: o filtro troca por "[oculto]" antes de sair', 'chaves Pix do Financeiro (só aparecem na página)'],
      nota: 'Plano grátis: o Google pode usar o conteúdo para melhorar os produtos dele.',
    },
    {
      nome: 'Telegram (o seu bot)', ligado: !!(env.TELEGRAM_BOT_TOKEN && chat),
      vai: ['respostas, lembretes, avisos, listas e cartões para você', 'a sua localização em tempo real, se você compartilhar (aqui fica só "em casa" ou "fora")'],
      nunca: ['o trajeto (onde você andou)', 'prévia de links: vem desligada, para nenhum site receber visita por causa de uma resposta'],
    },
    {
      nome: 'Google Agenda', ligado: agendaLigada,
      vai: ['leitura dos seus compromissos', 'criar, mudar ou desmarcar: só depois do seu OK no cartão'],
      nunca: ['conversas, Financeiro ou memórias'],
    },
    {
      nome: 'Smart Life / Tuya (casa)', ligado: casaConfigurada(env),
      vai: ['o comando do aparelho (qual e o que fazer)'],
      nunca: ['conversas, localização ou qualquer outro dado'],
    },
    {
      nome: 'Open-Meteo (clima)', ligado: true,
      vai: ['só as coordenadas de Caraguatatuba'],
      nunca: ['o seu endereço ou qualquer dado seu'],
    },
    {
      nome: 'Este aparelho', ligado: true,
      vai: ['"Chamar pelo nome" escuta no próprio aparelho (nada sai até ouvir "Jean")', 'o ditado do Chrome usa o reconhecimento de voz do Google'],
      nunca: ['senhas: o login fica só no Lab Hub'],
    },
  ];
  const dias = [];
  for (let i = 0; i < 7; i++) dias.push(diaBR(new Date(Date.now() - i * 864e5)));
  const uso = await db(env).all("SELECT chave, SUM(quantidade) AS n FROM jean_uso WHERE dia >= ? AND chave IN ('filtro_ocultos', 'escudo_suspeitos', 'escudo_cartoes') GROUP BY chave", dias[6]);
  const contagem = Object.fromEntries(uso.map((l) => [l.chave, l.n]));
  const alertas = await db(env).all("SELECT quando, texto FROM jean_eventos WHERE origem = 'escudo' ORDER BY quando DESC LIMIT 5");
  return {
    destinos,
    semana: { ocultos: contagem.filtro_ocultos || 0, suspeitos: contagem.escudo_suspeitos || 0, cartoes: contagem.escudo_cartoes || 0 },
    alertas,
    sempre: await situacaoSempre(env, u),
  };
}
