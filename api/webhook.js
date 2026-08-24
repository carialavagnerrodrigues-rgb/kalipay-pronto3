const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { connectDB, DB_NAME } = require('./_lib/db');
const { creditarSaldo } = require('./_lib/saldos');

const getRawBody = async (req) =>
  new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  const WEBHOOK_SECRET = process.env.ZUMBO_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    console.error('[webhook] ZUMBO_WEBHOOK_SECRET não configurado');
    return res.status(503).send('Webhook not configured');
  }

  try {
    const rawBody = await getRawBody(req);
    const signature = req.headers['x-zumbopay-signature'];
    if (!signature) return res.status(401).send('Missing signature');

    const expectedSignature = crypto
      .createHmac('sha256', WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    if (expectedSignature !== signature) {
      return res.status(401).send('Invalid signature');
    }

    const payload = JSON.parse(rawBody);
    const event = payload.event;
    const data = payload.data || {};
    const source_id = data.source_id || null;
    const reference = data.reference || null;
    const rawStatus = data.status || '';

    const statusFinal =
      rawStatus === 'success' || event === 'payment.succeeded'
        ? 'success'
        : rawStatus === 'failed' || event === 'payment.failed'
          ? 'failed'
          : 'pending';

    let reasonTranslated = 'Erro ao processar na operadora.';
    if (statusFinal === 'failed') {
      const rawReason = data.reason || (data.error && data.error.message) || '';
      const lower = rawReason.toLowerCase();
      if (lower.includes('insufficient'))
        reasonTranslated = 'Saldo insuficiente na sua conta M-Pesa.';
      else if (lower.includes('cancel')) reasonTranslated = 'Pagamento cancelado no telemóvel.';
      else if (lower.includes('timeout'))
        reasonTranslated = 'Tempo limite esgotado. Tente novamente.';
      else if (lower.includes('pin')) reasonTranslated = 'PIN incorreto. Tente novamente.';
      else if (lower.includes('invalid') || lower.includes('format'))
        reasonTranslated = 'Formato de número inválido.';
      else if (rawReason) reasonTranslated = rawReason;
    }

    if (source_id || reference) {
      const client = await connectDB();
      const col = client.db(DB_NAME).collection('pagamentos');
      const query = source_id ? { source_id } : { zpReference: reference };
      const updateFields = {
        status: statusFinal,
        zpEvent: event,
        atualizadoEm: new Date(),
        webhook: true,
      };
      if (statusFinal === 'failed') updateFields.reason = reasonTranslated;
      await col.updateOne(query, { $set: updateFields });

      if (statusFinal === 'success') {
        const doc = await col.findOne(query);
        if (doc?.produtoId) {
          try {
            const vendedorRecebe = Math.round((doc.preco || 0) * 0.85 * 100) / 100;
            const taxaPlataforma = Math.round((doc.preco || 0) * 0.15 * 100) / 100;
            await col.updateOne(query, { $set: { vendedorRecebe, taxaPlataforma } });
            const produto = await client
              .db(DB_NAME)
              .collection('produtos_kalipay')
              .findOneAndUpdate(
                { _id: new ObjectId(String(doc.produtoId)) },
                { $inc: { vendas: 1 } },
                { returnDocument: 'after' }
              );
            const vendedorTelefone = produto?.value?.vendedorTelefone || produto?.vendedorTelefone;
            if (vendedorTelefone) {
              // 💰 Credita só o saldo deste vendedor, na carteira certa (isolado por
              // carteiraId). Usa o source_id/reference como chave de idempotência,
              // para não creditar 2x caso o pagar.js já tenha creditado.
              await creditarSaldo(
                client,
                vendedorTelefone,
                vendedorRecebe,
                source_id || reference,
                doc.carteiraId || null
              ).catch((e) => console.error('[webhook] falha ao creditar saldo', e.message));

              await client.db(DB_NAME).collection('notificacoes_kalipay').insertOne({
                destino: String(vendedorTelefone),
                tipo: 'venda_confirmada',
                titulo: '💰 Pagamento confirmado',
                descricao: `Recebeste ${vendedorRecebe} MZN por "${doc.pacote}". 🎉`,
                lida: false,
                criadoEm: new Date(),
              });
            }
          } catch (_) {}
        }
      }
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('[webhook]', err);
    return res.status(500).send('Internal Server Error');
  }
};

module.exports.config = { api: { bodyParser: false } };