/**
 * GET  /api/carteiras?telefone=...        — lista as carteiras de um vendedor
 * POST /api/carteiras  { action:'create' | 'remove', ... }
 *
 * Carteiras ficam persistidas no backend (nunca em localStorage), isoladas por
 * vendedorTelefone. Cada vendedor pode ligar até 10 carteiras por método.
 */
const { randomUUID } = require('crypto');
const { connectDB, DB_NAME, cors } = require('./_lib/db');

const COL = 'carteiras_kalipay';
const MAX_POR_METODO = 10;

function normalizeNumero(numero) {
  return String(numero || '').replace(/\D/g, '').slice(-9);
}

module.exports = async function handler(req, res) {
  cors(res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection(COL);

    if (req.method === 'GET') {
      const { telefone } = req.query || {};
      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
      const carteiras = await col
        .find({ vendedorTelefone: String(telefone) })
        .sort({ criadoEm: 1 })
        .toArray();
      // Expor "id" (string) em vez de _id do Mongo, para o frontend usar diretamente.
      const lista = carteiras.map((c) => ({
        id: c.id,
        metodo: c.metodo,
        numero: c.numero,
        titular: c.titular,
        apelido: c.apelido || '',
        criadoEm: c.criadoEm,
      }));
      return res.status(200).json({ carteiras: lista });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action;

      if (action === 'create') {
        const vendedorTelefone = String(body.vendedorTelefone || '');
        const metodo = body.metodo === 'emola' ? 'emola' : 'mpesa';
        const numero = normalizeNumero(body.numero);
        const titular = String(body.titular || '').trim().slice(0, 120);
        const apelido = String(body.apelido || '').trim().slice(0, 40);

        if (!vendedorTelefone) return res.status(400).json({ error: 'Falta o telefone do vendedor.' });
        if (numero.length !== 9) return res.status(400).json({ error: 'Número de telefone inválido.' });
        if (!titular) return res.status(400).json({ error: 'Indica o nome do titular.' });

        const prefixo = numero.slice(0, 2);
        if (metodo === 'mpesa' && !['84', '85'].includes(prefixo)) {
          return res.status(400).json({ error: 'M-Pesa aceita apenas números Vodacom (84/85).' });
        }
        if (metodo === 'emola' && !['86', '87'].includes(prefixo)) {
          return res.status(400).json({ error: 'eMola aceita apenas números Movitel (86/87).' });
        }

        const existentesDoMetodo = await col.countDocuments({ vendedorTelefone, metodo });
        if (existentesDoMetodo >= MAX_POR_METODO) {
          return res.status(400).json({ error: `Podes ligar no máximo ${MAX_POR_METODO} carteiras ${metodo === 'mpesa' ? 'M-Pesa' : 'eMola'}.` });
        }

        const duplicada = await col.findOne({ vendedorTelefone, metodo, numero });
        if (duplicada) {
          return res.status(400).json({ error: 'Já tens uma carteira ligada com este número.' });
        }

        const doc = {
          id: randomUUID(),
          vendedorTelefone,
          metodo,
          numero,
          titular,
          apelido,
          criadoEm: new Date(),
        };
        await col.insertOne(doc);
        return res.status(201).json({
          success: true,
          carteira: { id: doc.id, metodo: doc.metodo, numero: doc.numero, titular: doc.titular, apelido: doc.apelido },
        });
      }

      if (action === 'remove') {
        const vendedorTelefone = String(body.vendedorTelefone || '');
        const id = String(body.id || '');
        if (!vendedorTelefone || !id) return res.status(400).json({ error: 'Dados incompletos.' });

        const result = await col.deleteOne({ vendedorTelefone, id });
        if (!result.deletedCount) return res.status(404).json({ error: 'Carteira não encontrada.' });
        return res.status(200).json({ success: true });
      }

      return res.status(400).json({ error: 'Ação inválida.' });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[carteiras]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
