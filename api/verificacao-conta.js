/**
 * GET  /api/verificacao-conta?telefone=... — estado da verificação do vendedor
 * GET  /api/verificacao-conta?admin=1 — lista pendentes (requer X-Admin-Key)
 * POST /api/verificacao-conta — submeter documentos (action:'submit')
 * POST /api/verificacao-conta — aprovar/rejeitar (requer X-Admin-Key)
 */
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { requireAdmin, sanitizeVerificacao } = require('./_lib/auth');

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDB();
    const col = client.db(DB_NAME).collection('verificacoes_kalipay');

    if (req.method === 'GET') {
      const { telefone, admin } = req.query || {};

      if (admin) {
        if (!requireAdmin(req, res)) return;
        const lista = await col.find({}).sort({ criadoEm: -1 }).limit(200).toArray();
        return res.status(200).json({ verificacoes: lista });
      }

      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
      const v = await col.findOne({ telefone: String(telefone) }, { sort: { criadoEm: -1 } });
      return res.status(200).json({ verificacao: sanitizeVerificacao(v) });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || 'submit';

      if (action === 'submit') {
        const { telefone, nome, biImagem, fotoImagem } = body;
        if (!telefone || !biImagem || !fotoImagem) {
          return res.status(400).json({ error: 'Envia o BI e a foto para continuar.' });
        }
        if (String(biImagem).length > 6_000_000 || String(fotoImagem).length > 6_000_000) {
          return res.status(400).json({ error: 'Imagens demasiado grandes. Usa fotos menores.' });
        }
        const doc = {
          telefone: String(telefone),
          nome: String(nome || '').slice(0, 120),
          biImagem,
          fotoImagem,
          status: 'pendente',
          criadoEm: new Date(),
          atualizadoEm: new Date(),
        };
        await col.updateOne({ telefone: String(telefone) }, { $set: doc }, { upsert: true });
        return res.status(201).json({ success: true, verificacao: sanitizeVerificacao(doc) });
      }

      if (action === 'aprovar' || action === 'rejeitar') {
        if (!requireAdmin(req, res)) return;
        const { telefone, motivo } = body;
        if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
        const status = action === 'aprovar' ? 'aprovado' : 'rejeitado';
        await col.updateOne(
          { telefone: String(telefone) },
          { $set: { status, motivo: String(motivo || '').slice(0, 500), atualizadoEm: new Date() } }
        );
        const v = await col.findOne({ telefone: String(telefone) });

        const notifCol = client.db(DB_NAME).collection('notificacoes_kalipay');
        await notifCol.insertOne({
          destino: String(telefone),
          tipo: status === 'aprovado' ? 'verificacao_aprovada' : 'verificacao_rejeitada',
          titulo: status === 'aprovado' ? 'Conta verificada' : 'Verificação rejeitada',
          descricao:
            status === 'aprovado'
              ? 'A tua conta foi verificada com sucesso. Já tens o selo de vendedor verificado.'
              : `A tua verificação foi rejeitada. ${motivo || 'Tenta enviar documentos mais nítidos.'}`,
          lida: false,
          criadoEm: new Date(),
        });

        return res.status(200).json({ success: true, verificacao: sanitizeVerificacao(v) });
      }

      return res.status(400).json({ error: 'Ação inválida.' });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[verificacao-conta]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
