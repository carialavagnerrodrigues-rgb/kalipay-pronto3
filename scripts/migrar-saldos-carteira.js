/**
 * Script de migração ONE-OFF — corre uma única vez, manualmente, depois de
 * fazer deploy do backend novo (saldos.js com carteiraId) e ANTES de apagar
 * o saldos.js antigo do ar.
 *
 * O que faz:
 *  - Encontra todos os documentos de `saldos_kalipay` que NÃO têm `carteiraId`
 *    (formato antigo, de antes desta alteração).
 *  - Marca-os com `carteiraId: '__legacy__'`, para continuarem visíveis e
 *    não se perder saldo já creditado.
 *
 * IMPORTANTE:
 *  - Corre isto UMA VEZ, offline (ex: `node scripts/migrar-saldos-carteira.js`),
 *    não como rota HTTP pública.
 *  - Depois de migrar, o saldo "antigo" de cada vendedor aparece como uma
 *    carteira especial "__legacy__" no `porCarteira` devolvido por
 *    `obterSaldosPorVendedor`. Convém avisar o vendedor no painel para ligar
 *    uma carteira real e, se quiseres, criar manualmente uma entrada em
 *    `carteiras_kalipay` chamada "Saldo anterior" para esse dinheiro poder
 *    ser levantado.
 *
 * Uso:
 *   MONGODB_URI="..." node scripts/migrar-saldos-carteira.js
 */
const { MongoClient } = require('mongodb');

const LEGACY_CARTEIRA = '__legacy__';

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Falta MONGODB_URI no ambiente.');
    process.exit(1);
  }
  const dbName = process.env.MONGODB_DB || 'kalipay';

  const client = new MongoClient(uri);
  await client.connect();
  const col = client.db(dbName).collection('saldos_kalipay');

  const semCarteira = await col.find({ carteiraId: { $exists: false } }).toArray();
  console.log(`Encontrados ${semCarteira.length} documento(s) de saldo sem carteiraId.`);

  let migrados = 0;
  for (const doc of semCarteira) {
    // Se já existir um doc { telefone, carteiraId: '__legacy__' } (execução repetida
    // do script, por exemplo), soma os valores em vez de duplicar.
    const jaExiste = await col.findOne({ telefone: doc.telefone, carteiraId: LEGACY_CARTEIRA, _id: { $ne: doc._id } });
    if (jaExiste) {
      await col.updateOne(
        { _id: jaExiste._id },
        {
          $inc: { saldo: doc.saldo || 0, totalRecebido: doc.totalRecebido || 0 },
          $push: { creditos: { $each: doc.creditos || [] } },
        }
      );
      await col.deleteOne({ _id: doc._id });
    } else {
      await col.updateOne({ _id: doc._id }, { $set: { carteiraId: LEGACY_CARTEIRA } });
    }
    migrados++;
  }

  console.log(`Migração concluída. ${migrados} documento(s) atualizado(s) para carteiraId="${LEGACY_CARTEIRA}".`);
  await client.close();
}

main().catch((err) => {
  console.error('Erro na migração:', err);
  process.exit(1);
});
