/**
 * GET  /api/notificacoes?telefone=...   — notificações de um vendedor (inclui broadcasts 'todos')
 * GET  /api/notificacoes?admin=1        — notificações destinadas ao admin (requer X-Admin-Key)
 * POST /api/notificacoes                — ações:
 *   action:'marcar-lida'  { id }
 *   action:'marcar-todas' { telefone, admin }
 *   action:'enviar'       { telefone|'todos', titulo, mensagem }  (requer X-Admin-Key) — mensagem do admin p/ vendedor(es)
 */
const { ObjectId } = require('mongodb');
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { requireAdmin } = require('./_lib/auth');
const { criarNotificacao, COL_NOTIFICACOES } = require('./_lib/notificacoes');

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection(COL_NOTIFICACOES);

    if (req.method === 'GET') {
      const { telefone, admin } = req.query || {};

      if (admin) {
        if (!requireAdmin(req, res)) return;
        const lista = await col.find({ destino: 'admin' }).sort({ criadoEm: -1 }).limit(100).toArray();
        return res.status(200).json({ notificacoes: lista });
      }

      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
      const lista = await col
        .find({ destino: { $in: [String(telefone), 'todos'] } })
        .sort({ criadoEm: -1 })
        .limit(100)
        .toArray();
      return res.status(200).json({ notificacoes: lista });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || '';

      if (action === 'marcar-lida') {
        const { id } = body;
        if (!id) return res.status(400).json({ error: 'Falta id.' });
        await col.updateOne({ _id: new ObjectId(String(id)) }, { $set: { lida: true } });
        return res.status(200).json({ success: true });
      }

      if (action === 'marcar-todas') {
        const { telefone, admin } = body;
        const filtro = admin ? { destino: 'admin' } : { destino: { $in: [String(telefone), 'todos'] } };
        if (!admin && !telefone) return res.status(400).json({ error: 'Falta telefone.' });
        await col.updateMany(filtro, { $set: { lida: true } });
        return res.status(200).json({ success: true });
      }

      // Admin envia mensagem/notificação interna a um vendedor específico ou a todos.
      if (action === 'enviar') {
        if (!requireAdmin(req, res)) return;
        const { telefone, titulo, mensagem } = body;
        const destino = telefone ? String(telefone) : 'todos';
        const tituloFinal = String(titulo || 'Mensagem da KaliPay').slice(0, 200);
        const mensagemFinal = String(mensagem || '').trim();
        if (!mensagemFinal) return res.status(400).json({ error: 'Escreve uma mensagem.' });

        await criarNotificacao(client, {
          destino,
          tipo: 'mensagem_admin',
          titulo: tituloFinal,
          descricao: mensagemFinal,
        });

        return res.status(201).json({ success: true });
      }

      return res.status(400).json({ error: 'Ação inválida.' });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[notificacoes]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
