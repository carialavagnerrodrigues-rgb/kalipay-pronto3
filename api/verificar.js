const { connectDB, DB_NAME, cors } = require('./_lib/db');

function normalizarComprovativo(msg) {
  return String(msg).replace(/\s+/g, ' ').trim().slice(0, 120).toLowerCase();
}

module.exports = async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const { comprovativo, numero, pacote, operadora, preco } = req.body || {};
  if (!comprovativo || !numero || !pacote || !preco) {
    return res.status(400).json({ error: 'Dados incompletos.' });
  }

  const chave = normalizarComprovativo(comprovativo);

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection('pagamentos');

    const existente = await col.findOne({ comprovativoChave: chave });
    if (existente) {
      return res.status(409).json({ duplicado: true, error: 'Comprovativo já utilizado.' });
    }

    await col.insertOne({
      numero: String(numero).slice(0, 20),
      pacote: String(pacote).slice(0, 200),
      operadora: String(operadora).slice(0, 20),
      preco: Number(preco),
      comprovativo: String(comprovativo).slice(0, 500),
      comprovativoChave: chave,
      status: 'verificado',
      origem: 'kalipay',
      criadoEm: new Date(),
    });

    return res.status(200).json({ success: true, mensagem: 'Pagamento verificado com sucesso.' });
  } catch (err) {
    console.error('[verificar]', err);
    return res.status(500).json({ error: 'Erro interno. Tente novamente.' });
  }
};
