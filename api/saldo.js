/**
 * GET /api/saldo?telefone=...[&carteiraId=...]
 *
 * Devolve o saldo de um vendedor. O saldo é sempre isolado por vendedorTelefone
 * (nunca mistura com outro vendedor) e, dentro do vendedor, separado por carteira
 * quando o produto vendido tinha uma carteira de destino definida.
 */
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { obterSaldos } = require('./_lib/saldos');

module.exports = async function handler(req, res) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

  try {
    const { telefone, carteiraId } = req.query || {};
    if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });

    const client = await connectDB();
    const { totalDisponivel, totalRecebido, porCarteira } = await obterSaldos(client, String(telefone));

    if (carteiraId) {
      const dados = porCarteira[String(carteiraId)] || { saldo: 0, totalRecebido: 0 };
      return res.status(200).json({ saldo: dados.saldo, totalRecebido: dados.totalRecebido });
    }

    return res.status(200).json({
      saldo: totalDisponivel,
      totalRecebido,
      porCarteira,
    });
  } catch (err) {
    console.error('[saldo]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
