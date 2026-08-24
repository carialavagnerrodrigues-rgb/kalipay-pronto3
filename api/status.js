const { connectDB, DB_NAME, cors } = require('./_lib/db');

module.exports = async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const { source_id, payment_id } = req.body || {};
  if (!source_id && !payment_id) {
    return res.status(400).json({ error: 'Falta source_id ou payment_id.' });
  }

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection('pagamentos');
    const query = source_id ? { source_id: String(source_id) } : { payment_id: String(payment_id) };
    const pagamentoDB = await col.findOne(query);

    if (!pagamentoDB) return res.status(200).json({ status: 'pending' });

    return res.status(200).json({
      status: pagamentoDB.status || 'pending',
      reason: pagamentoDB.reason || '',
    });
  } catch (err) {
    console.error('[Status API]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
