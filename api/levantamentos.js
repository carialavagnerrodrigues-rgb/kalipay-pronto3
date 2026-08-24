/**
 * GET  /api/levantamentos?telefone=...   — histórico de levantamentos do vendedor
 * GET  /api/levantamentos?admin=1&status=pendente  — lista para o admin (requer X-Admin-Key)
 * POST /api/levantamentos  action:'solicitar' { telefone, carteiraId, valor }
 * POST /api/levantamentos  action:'aprovar'   { id }                (requer X-Admin-Key)
 * POST /api/levantamentos  action:'negar'     { id, motivo }        (requer X-Admin-Key)
 */
const { ObjectId } = require('mongodb');
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { requireAdmin } = require('./_lib/auth');
const { obterSaldos, COL_LEVANTAMENTOS } = require('./_lib/saldos');
const { criarNotificacao } = require('./_lib/notificacoes');

const VALOR_MINIMO = 200;

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection(COL_LEVANTAMENTOS);

    if (req.method === 'GET') {
      const { telefone, admin, status } = req.query || {};

      if (admin) {
        if (!requireAdmin(req, res)) return;
        const filtro = status ? { status: String(status) } : {};
        const lista = await col.find(filtro).sort({ criadoEm: -1 }).limit(200).toArray();
        return res.status(200).json({ levantamentos: lista });
      }

      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
      const lista = await col
        .find({ vendedorTelefone: String(telefone) })
        .sort({ criadoEm: -1 })
        .limit(100)
        .toArray();
      return res.status(200).json({ levantamentos: lista });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || '';

      // ---- Vendedor solicita levantamento ----
      if (action === 'solicitar') {
        const telefone = String(body.telefone || '').replace(/\D/g, '').slice(-9);
        const carteiraId = body.carteiraId ? String(body.carteiraId) : null;
        const valor = Number(body.valor);

        if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
        if (!carteiraId) return res.status(400).json({ error: 'Escolhe a carteira de destino.' });
        if (!valor || valor < VALOR_MINIMO) {
          return res.status(400).json({ error: `Valor mínimo de levantamento: ${VALOR_MINIMO} MZN.` });
        }

        // Valida saldo disponível NA carteira escolhida, no servidor — nunca confiar no cliente.
        const { porCarteira } = await obterSaldos(client, telefone);
        const saldoCarteira = (porCarteira[carteiraId] && porCarteira[carteiraId].saldo) || 0;
        if (valor > saldoCarteira) {
          return res.status(400).json({ error: `Saldo insuficiente nesta carteira. Disponível: ${saldoCarteira} MZN.` });
        }

        const doc = {
          vendedorTelefone: telefone,
          carteiraId,
          valor,
          status: 'pendente',
          criadoEm: new Date(),
          atualizadoEm: new Date(),
        };
        const result = await col.insertOne(doc);
        doc._id = result.insertedId;

        await criarNotificacao(client, {
          destino: 'admin',
          tipo: 'levantamento_solicitado',
          titulo: 'Novo pedido de levantamento',
          descricao: `Vendedor +258 ${telefone} solicitou ${valor} MZN.`,
        });

        return res.status(201).json({ success: true, levantamento: doc });
      }

      // ---- Admin aprova ----
      if (action === 'aprovar') {
        if (!requireAdmin(req, res)) return;
        const { id } = body;
        if (!id) return res.status(400).json({ error: 'Falta id.' });

        const doc = await col.findOne({ _id: new ObjectId(String(id)) });
        if (!doc) return res.status(404).json({ error: 'Levantamento não encontrado.' });
        if (doc.status !== 'pendente') return res.status(400).json({ error: 'Este pedido já foi processado.' });

        await col.updateOne(
          { _id: doc._id },
          { $set: { status: 'pago', atualizadoEm: new Date() } }
        );

        await criarNotificacao(client, {
          destino: doc.vendedorTelefone,
          tipo: 'levantamento_aprovado',
          titulo: 'Levantamento aprovado',
          descricao: `O teu levantamento de ${doc.valor} MZN foi aprovado e processado.`,
        });

        return res.status(200).json({ success: true });
      }

      // ---- Admin nega ----
      if (action === 'negar') {
        if (!requireAdmin(req, res)) return;
        const { id, motivo } = body;
        if (!id) return res.status(400).json({ error: 'Falta id.' });

        const doc = await col.findOne({ _id: new ObjectId(String(id)) });
        if (!doc) return res.status(404).json({ error: 'Levantamento não encontrado.' });
        if (doc.status !== 'pendente') return res.status(400).json({ error: 'Este pedido já foi processado.' });

        const motivoFinal = String(motivo || '').slice(0, 500);
        await col.updateOne(
          { _id: doc._id },
          { $set: { status: 'negado', motivo: motivoFinal, atualizadoEm: new Date() } }
        );

        // Ao negar, o saldo volta a ficar disponível automaticamente — obterSaldos só
        // subtrai levantamentos com status 'pendente' ou 'pago'.
        await criarNotificacao(client, {
          destino: doc.vendedorTelefone,
          tipo: 'levantamento_negado',
          titulo: 'Levantamento negado',
          descricao: motivoFinal || `O teu levantamento de ${doc.valor} MZN foi negado.`,
        });

        return res.status(200).json({ success: true });
      }

      return res.status(400).json({ error: 'Ação inválida.' });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[levantamentos]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
