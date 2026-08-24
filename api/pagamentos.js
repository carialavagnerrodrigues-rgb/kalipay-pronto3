const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { requireAdmin } = require('./_lib/auth');

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection('pagamentos');

    if (req.method === 'POST') {
      const { numero, pacote, operadora, preco } = req.body || {};
      if (!numero || !pacote || !operadora || !preco) {
        return res.status(400).json({ error: 'Campos obrigatórios em falta.' });
      }
      const result = await col.insertOne({
        numero: String(numero).slice(0, 20),
        pacote: String(pacote).slice(0, 200),
        operadora: String(operadora).slice(0, 20),
        preco: Number(preco),
        status: 'pendente',
        origem: 'kalipay',
        criadoEm: new Date(),
      });
      return res.status(201).json({ success: true, id: result.insertedId });
    }

    if (req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const pagamentos = await col.find({}).sort({ criadoEm: -1 }).limit(50).toArray();
      return res.status(200).json({ pagamentos });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[pagamentos]', err);
    return res.status(500).json({ error: 'Erro interno do servidor.' });
  }
};
