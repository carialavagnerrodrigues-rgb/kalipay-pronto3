/**
 * POST /api/pagar — cobrança ZumboPay
 */
const { ObjectId } = require('mongodb');
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { creditarSaldo } = require('./_lib/saldos');

const ZUMBO_URL = 'https://zumbopay.com/api/public/v1/charges';
const rateLimitMap = new Map();

const PACOTES_DB = {
  n1: { preco: 38, nome: '3GB' },
  n2: { preco: 54, nome: '5GB' },
  n3: { preco: 81, nome: '8GB' },
  n4: { preco: 108, nome: '12GB' },
  n5: { preco: 162, nome: '20GB' },
  n6: { preco: 216, nome: '30GB' },
  n7: { preco: 323, nome: '42GB' },
  n8: { preco: 538, nome: '76GB' },
  n9: { preco: 807, nome: '86GB' },
  n10: { preco: 1076, nome: '99GB' },
  d1: { preco: 377, nome: '10GB Diamante' },
  d2: { preco: 538, nome: '25GB Diamante' },
  d3: { preco: 861, nome: '65GB Diamante' },
  d4: { preco: 1076, nome: '86GB Diamante' },
};

function getConfig() {
  const API_KEY = process.env.ZUMBO_API_KEY;
  const MERCHANT_ID = process.env.ZUMBO_MERCHANT_ID;
  const WALLET_MPESA = process.env.ZUMBO_WALLET_MPESA;
  const WALLET_EMOLA = process.env.ZUMBO_WALLET_EMOLA;
  if (!API_KEY || !MERCHANT_ID || !WALLET_MPESA || !WALLET_EMOLA) {
    throw new Error('Credenciais ZumboPay não configuradas.');
  }
  return { API_KEY, MERCHANT_ID, WALLET_MPESA, WALLET_EMOLA };
}

function checkRateLimit(ip) {
  const now = Date.now();
  if (!rateLimitMap.has(ip)) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + 60000 });
    return true;
  }
  const data = rateLimitMap.get(ip);
  if (now > data.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + 60000 });
    return true;
  }
  if (data.count >= 5) return false;
  data.count++;
  return true;
}

function normalizePhone(num) {
  if (!num) return '';
  let limpo = String(num).replace(/\D/g, '');
  if (limpo.startsWith('258')) limpo = limpo.slice(3);
  if (limpo.length === 9) return '258' + limpo;
  return num;
}

function getWalletId(operadora, wallets) {
  return operadora === 'MOVITEL' ? wallets.WALLET_EMOLA : wallets.WALLET_MPESA;
}

function mapError(msg) {
  const lower = String(msg || '').toLowerCase();
  if (lower.includes('insufficient')) return 'Saldo insuficiente na sua conta M-Pesa.';
  if (lower.includes('cancel')) return 'Pagamento cancelado no telemóvel.';
  if (lower.includes('timeout')) return 'Tempo limite esgotado. Tente novamente.';
  if (lower.includes('pin')) return 'PIN incorreto. Tente novamente.';
  if (lower.includes('invalid') || lower.includes('format')) return 'Formato de número inválido.';
  return 'Erro ao processar o pagamento na operadora.';
}

module.exports = async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Muitas tentativas. Aguarde 1 minuto.' });
  }

  const body = req.body || {};
  const { numero, numero_pagador, pacoteId, operadora, produtoId } = body;
  if (!numero || !operadora) {
    return res.status(400).json({ error: 'Dados incompletos.' });
  }

  let preco;
  let pacoteNome;
  let produtoRef = null;
  let carteiraIdRef = null;

  try {
    const config = getConfig();
    const dbClient = await connectDB();
    const db = dbClient.db(DB_NAME);

    if (produtoId) {
      let _id;
      try {
        _id = new ObjectId(String(produtoId));
      } catch {
        return res.status(400).json({ error: 'Produto inválido.' });
      }
      const produto = await db.collection('produtos_kalipay').findOne({ _id });
      if (!produto || produto.status !== 'Ativo') {
        return res.status(400).json({ error: 'Produto indisponível.' });
      }
      preco = Number(produto.preco);
      pacoteNome = produto.titulo;
      produtoRef = String(produto._id);
      carteiraIdRef = produto.carteiraId || null;
    } else if (pacoteId) {
      const pacoteReal = PACOTES_DB[pacoteId];
      if (!pacoteReal) return res.status(400).json({ error: 'Pacote inválido.' });
      preco = pacoteReal.preco;
      pacoteNome = pacoteReal.nome;
    } else {
      return res.status(400).json({ error: 'Indica produtoId ou pacoteId.' });
    }

    const msisdn_destino = normalizePhone(numero);
    const msisdn_pagador = numero_pagador ? normalizePhone(numero_pagador) : msisdn_destino;
    const source_id = 'KP_' + Date.now() + Math.floor(Math.random() * 1000);
    const wallet_id = getWalletId(operadora, config);
    const col = db.collection('pagamentos');

    const quinzeMinutosAtras = new Date(Date.now() - 15 * 60 * 1000);
    const falhasRecentes = await col.countDocuments({
      numero_pagador: msisdn_pagador,
      status: 'failed',
      criadoEm: { $gte: quinzeMinutosAtras },
    });
    if (falhasRecentes >= 3) {
      return res.status(400).json({
        error: 'Muitas tentativas falhadas. Por favor, aguarda 15 minutos.',
      });
    }

    await col.insertOne({
      source_id,
      numero: msisdn_destino,
      numero_pagador: msisdn_pagador,
      pacote: pacoteNome,
      produtoId: produtoRef,
      carteiraId: carteiraIdRef,
      preco,
      operadora,
      status: 'pending',
      gateway: 'zumbopay',
      origem: 'kalipay',
      criadoEm: new Date(),
    });

    const zpResponse = await fetch(ZUMBO_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.API_KEY}`,
        'X-Merchant-Id': config.MERCHANT_ID,
        'Content-Type': 'application/json',
        'Idempotency-Key': source_id,
      },
      body: JSON.stringify({
        wallet_id,
        amount: preco,
        msisdn: msisdn_pagador,
        customer_name: 'Cliente',
        source_id,
      }),
    });

    const zpData = await zpResponse.json();

    if (zpResponse.status === 402 || zpData.error) {
      const errorMsg = mapError(zpData.error?.message || zpData.error?.code);
      await col.updateOne(
        { source_id },
        { $set: { status: 'failed', reason: errorMsg, atualizadoEm: new Date() } }
      );
      return res.status(400).json({ error: errorMsg });
    }

    const zpStatus = zpData.data?.status || 'pending';
    const reference = zpData.data?.reference || null;
    const statusFinal = zpStatus === 'success' ? 'success' : 'pending';

    await col.updateOne(
      { source_id },
      {
        $set: {
          payment_id: reference,
          zpReference: reference,
          status: statusFinal,
          atualizadoEm: new Date(),
        },
      }
    );

    if (statusFinal === 'success' && produtoRef) {
      const vendedorRecebe = Math.round(preco * 0.85 * 100) / 100;
      const taxaPlataforma = Math.round(preco * 0.15 * 100) / 100;
      await col.updateOne(
        { source_id },
        { $set: { vendedorRecebe, taxaPlataforma } }
      );
      const produtoAtualizado = await db.collection('produtos_kalipay').findOneAndUpdate(
        { _id: new ObjectId(produtoRef) },
        { $inc: { vendas: 1 } },
        { returnDocument: 'after' }
      );
      const vendedorTelefone =
        produtoAtualizado?.value?.vendedorTelefone || produtoAtualizado?.vendedorTelefone;
      if (vendedorTelefone) {
        // 💰 Credita o saldo SÓ deste vendedor — nunca de outro (isolado por telefone),
        // e dentro da carteira certa (isolado por carteiraId), protegido contra
        // crédito duplicado via source_id.
        await creditarSaldo(dbClient, vendedorTelefone, vendedorRecebe, source_id, carteiraIdRef).catch((e) =>
          console.error('[pagar] falha ao creditar saldo', e.message)
        );
        await db.collection('notificacoes_kalipay').insertOne({
          destino: String(vendedorTelefone),
          tipo: 'venda_confirmada',
          titulo: '💰 Pagamento confirmado',
          descricao: `Recebeste ${vendedorRecebe} MZN por "${pacoteNome}". 🎉`,
          lida: false,
          criadoEm: new Date(),
        });
      }
    }

    return res.status(200).json({
      success: true,
      status: statusFinal,
      source_id,
      payment_id: reference || source_id,
      preco,
      produto: pacoteNome,
    });
  } catch (err) {
    console.error('[ZumboPay]', err.message);
    const msg = err.message?.includes('não configuradas')
      ? 'Pagamentos temporariamente indisponíveis.'
      : 'Erro de comunicação. Tente novamente.';
    return res.status(400).json({ error: msg });
  }
};