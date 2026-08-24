/**
 * Gestão do saldo individual de cada vendedor (KaliPay).
 *
 * REGRA DE OURO: o saldo é sempre indexado pelo `telefone` (telefoneRaw)
 * do vendedor. O $inc é ATÓMICO ao nível do documento — a venda de um
 * vendedor nunca é somada ao saldo de outro, mesmo com vendas simultâneas.
 */
const { DB_NAME } = require('./db');

const COLLECTION = 'saldos_kalipay';

/**
 * Credita `valor` (MZN) ao saldo do vendedor identificado por `vendedorTelefone`.
 * Idempotência: passa sempre um `source_id` (id do pagamento) para evitar
 * creditar duas vezes o mesmo pagamento (ex: chamado pelo pagar.js E pelo webhook.js).
 */
async function creditarSaldo(client, vendedorTelefone, valor, sourceId) {
  if (!vendedorTelefone || !valor || valor <= 0) return null;
  const telefone = String(vendedorTelefone);
  const db = client.db(DB_NAME);
  const col = db.collection(COLLECTION);

  // Evita crédito duplicado do mesmo pagamento (idempotência por source_id)
  if (sourceId) {
    const jaCreditado = await col.findOne({ telefone, 'creditos.sourceId': String(sourceId) });
    if (jaCreditado) return jaCreditado;
  }

  const update = {
    $inc: { saldo: valor, totalRecebido: valor },
    $set: { atualizadoEm: new Date() },
    $setOnInsert: { criadoEm: new Date() },
  };
  if (sourceId) {
    update.$push = {
      creditos: { sourceId: String(sourceId), valor, criadoEm: new Date() },
    };
  }

  const result = await col.findOneAndUpdate(
    { telefone },
    update,
    { upsert: true, returnDocument: 'after' }
  );
  return result?.value || result;
}

/** Devolve o saldo atual de um vendedor (0 se ainda não tiver registo). */
async function obterSaldo(client, telefone) {
  const db = client.db(DB_NAME);
  const doc = await db.collection(COLLECTION).findOne({ telefone: String(telefone) });
  return doc ? doc.saldo || 0 : 0;
}

module.exports = { creditarSaldo, obterSaldo };