/**
 * _lib/notificacoes.js — helper partilhado para criar notificações internas.
 * Usado por qualquer rota que precise de avisar um vendedor (ou todos) no sino
 * de notificações do painel: verificação, levantamentos, mensagens do admin, etc.
 */

const COL_NOTIFICACOES = 'notificacoes_kalipay';

/**
 * Cria uma notificação para um destinatário específico.
 * @param {import('mongodb').MongoClient} client
 * @param {object} params
 * @param {string} params.destino - telefoneRaw do vendedor, ou 'todos' para broadcast
 * @param {string} params.tipo - identificador do tipo de notificação
 * @param {string} params.titulo
 * @param {string} params.descricao
 */
async function criarNotificacao(client, { destino, tipo, titulo, descricao }) {
  const db = client.db(process.env.MONGODB_DB || 'kalipay');
  const col = db.collection(COL_NOTIFICACOES);
  await col.insertOne({
    destino: String(destino),
    tipo: String(tipo || 'geral'),
    titulo: String(titulo || '').slice(0, 200),
    descricao: String(descricao || '').slice(0, 2000),
    lida: false,
    criadoEm: new Date(),
  });
}

module.exports = { criarNotificacao, COL_NOTIFICACOES };
