/**
 * _lib/saldos.js — Créditos de saldo isolados por vendedor E por carteira.
 *
 * Regras de isolamento:
 *  - Cada crédito pertence sempre a um vendedorTelefone (nunca é visível a outro vendedor).
 *  - Se o pagamento tiver uma carteira de destino (carteiraId), o crédito fica
 *    também isolado dentro dessa carteira — a venda de um produto ligado à
 *    carteira A nunca aparece no saldo da carteira B, mesmo sendo do mesmo vendedor.
 *  - Idempotência: cada crédito é guardado com a chave `sourceId` (source_id/reference
 *    do pagamento). Se a mesma venda tentar creditar duas vezes (ex: pagar.js E
 *    webhook.js a processarem o mesmo pagamento), a segunda tentativa é ignorada.
 *
 * Comissão:
 *  - Cada vendedor tem um campo `comissaoPercent` em utilizadores_kalipay (default 85).
 *  - Quando um pagamento é creditado, o vendedor recebe apenas essa percentagem do
 *    valor bruto da venda; o resto fica retido pela plataforma.
 *  - Uma conta "restringida" pelo admin tem comissaoPercent = 15 — o resto (85%)
 *    fica retido para análise, sem alterar o resto do funcionamento da conta.
 */

const COL_CREDITOS = 'saldo_creditos_kalipay';
const COL_LEVANTAMENTOS = 'saldo_levantamentos_kalipay';
const COL_UTILIZADORES = 'utilizadores_kalipay';

const COMISSAO_DEFAULT = 85;

/**
 * Obtém a percentagem de comissão do vendedor (o que ele recebe da venda).
 * Se o vendedor não existir ou o campo não estiver definido, usa o default (85%).
 */
async function obterComissaoPercent(client, vendedorTelefone) {
  const db = client.db(process.env.MONGODB_DB || 'kalipay');
  const doc = await db
    .collection(COL_UTILIZADORES)
    .findOne({ telefoneRaw: String(vendedorTelefone) }, { projection: { comissaoPercent: 1 } });
  if (!doc || typeof doc.comissaoPercent !== 'number') return COMISSAO_DEFAULT;
  return Math.min(100, Math.max(0, doc.comissaoPercent));
}

/**
 * Credita um valor ao saldo de um vendedor (e opcionalmente de uma carteira específica).
 * Idempotente: usa sourceId como chave única — se já existir um crédito com o mesmo
 * sourceId, não credita de novo.
 *
 * O valor efetivamente creditado é `valorBruto * comissaoPercent / 100` — a comissão
 * do vendedor no momento da venda. O valor bruto e a percentagem aplicada ficam
 * guardados no documento para auditoria.
 *
 * @param {import('mongodb').MongoClient} client
 * @param {string} vendedorTelefone
 * @param {number} valorBruto - valor total da venda, antes da comissão
 * @param {string} sourceId - identificador único do pagamento (source_id ou reference)
 * @param {string|null} carteiraId - id da carteira de destino deste produto (opcional)
 */
async function creditarSaldo(client, vendedorTelefone, valorBruto, sourceId, carteiraId = null) {
  if (!vendedorTelefone || !valorBruto || valorBruto <= 0) return { credited: false, reason: 'dados inválidos' };
  const db = client.db(process.env.MONGODB_DB || 'kalipay');
  const col = db.collection(COL_CREDITOS);

  const chave = String(sourceId || '');
  if (!chave) return { credited: false, reason: 'sem sourceId' };

  try {
    // Índice único garante que, mesmo com duas chamadas concorrentes (pagar.js e
    // webhook.js para o mesmo pagamento), só uma consegue inserir o documento.
    await col.createIndex({ sourceId: 1 }, { unique: true }).catch(() => {});

    const comissaoPercent = await obterComissaoPercent(client, vendedorTelefone);
    const valorCreditado = Math.round(((Number(valorBruto) * comissaoPercent) / 100) * 100) / 100;

    await col.insertOne({
      sourceId: chave,
      vendedorTelefone: String(vendedorTelefone),
      carteiraId: carteiraId ? String(carteiraId) : null,
      valorBruto: Number(valorBruto),
      comissaoPercent,
      valor: valorCreditado, // valor efetivamente disponível para o vendedor
      criadoEm: new Date(),
    });
    return { credited: true, valor: valorCreditado, comissaoPercent };
  } catch (err) {
    // Erro de chave duplicada (E11000) = já foi creditado antes. Não é um erro real.
    if (err && err.code === 11000) {
      return { credited: false, reason: 'já creditado (idempotência)' };
    }
    throw err;
  }
}

/**
 * Calcula o saldo total (e por carteira) de um vendedor, a partir dos créditos
 * guardados e dos levantamentos já solicitados/pagos.
 *
 * @param {import('mongodb').MongoClient} client
 * @param {string} vendedorTelefone
 * @returns {Promise<{ totalDisponivel:number, totalRecebido:number, porCarteira: object }>}
 */
async function obterSaldos(client, vendedorTelefone) {
  const db = client.db(process.env.MONGODB_DB || 'kalipay');
  const colCreditos = db.collection(COL_CREDITOS);
  const colLevantamentos = db.collection(COL_LEVANTAMENTOS);

  const tel = String(vendedorTelefone);

  const creditos = await colCreditos.find({ vendedorTelefone: tel }).toArray();
  const levantamentos = await colLevantamentos
    .find({ vendedorTelefone: tel, status: { $in: ['pendente', 'pago'] } })
    .toArray();

  const porCarteira = {};
  let totalRecebido = 0;

  for (const c of creditos) {
    const chaveCarteira = c.carteiraId || '_sem_carteira';
    if (!porCarteira[chaveCarteira]) {
      porCarteira[chaveCarteira] = { saldo: 0, totalRecebido: 0 };
    }
    porCarteira[chaveCarteira].saldo += c.valor;
    porCarteira[chaveCarteira].totalRecebido += c.valor;
    totalRecebido += c.valor;
  }

  for (const l of levantamentos) {
    const chaveCarteira = l.carteiraId || '_sem_carteira';
    if (!porCarteira[chaveCarteira]) {
      porCarteira[chaveCarteira] = { saldo: 0, totalRecebido: 0 };
    }
    porCarteira[chaveCarteira].saldo -= l.valor;
  }

  const totalDisponivel = Object.values(porCarteira).reduce((acc, w) => acc + w.saldo, 0);

  return { totalDisponivel, totalRecebido, porCarteira };
}

module.exports = {
  creditarSaldo,
  obterSaldos,
  obterComissaoPercent,
  COL_CREDITOS,
  COL_LEVANTAMENTOS,
  COL_UTILIZADORES,
  COMISSAO_DEFAULT,
};
