const { MongoClient } = require('mongodb');

const DB_NAME = process.env.MONGODB_DB || 'megasmz';
let cachedClient = null;
let connectingPromise = null;

function getMongoUri() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI não configurada. Cria/edita o .env.local na raiz do projeto com: MONGODB_URI=mongodb+srv://...');
  }
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    throw new Error('MONGODB_URI com formato inválido — tem de começar por "mongodb://" ou "mongodb+srv://".');
  }
  return uri;
}

async function connectDB() {
  if (cachedClient) return cachedClient;
  if (connectingPromise) return connectingPromise;

  const uri = getMongoUri();

  // Só ativa se DEV_ALLOW_INSECURE_TLS=1 estiver explicitamente no .env.local.
  // Serve para contornar antivírus/proxy locais que fazem SSL-inspection e quebram
  // a verificação do certificado do MongoDB Atlas. NUNCA usar isto em produção —
  // no Vercel não defines esta variável, por isso lá fica sempre seguro por defeito.
  const inseguroLocal = process.env.DEV_ALLOW_INSECURE_TLS === '1';
  if (inseguroLocal && process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    console.warn('[db] ⚠ DEV_ALLOW_INSECURE_TLS=1 — verificação de certificado TLS desativada (só para dev local).');
  }

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
    ...(inseguroLocal && process.env.NODE_ENV !== 'production' && !process.env.VERCEL
      ? { tlsAllowInvalidCertificates: true, tlsAllowInvalidHostnames: true }
      : {}),
  });

  connectingPromise = client
    .connect()
    .then(async (c) => {
      // Confirma que a ligação está mesmo viva (connect() pode resolver antes do handshake completo em alguns casos)
      await c.db(DB_NAME).command({ ping: 1 });
      cachedClient = c;
      connectingPromise = null;
      console.log(`[db] Ligado ao MongoDB — base "${DB_NAME}".`);
      return c;
    })
    .catch((err) => {
      connectingPromise = null;
      console.error('[db] FALHA AO LIGAR AO MONGODB');
      console.error('[db] name:', err.name);
      console.error('[db] code:', err.code || err.codeName || '(sem code)');
      console.error('[db] message:', err.message);

      // Diagnóstico das causas mais comuns
      if (err.name === 'MongoServerSelectionError') {
        console.error('[db] → Causa provável: o teu IP não está na whitelist do MongoDB Atlas.');
        console.error('[db]   Atlas → Network Access → Add IP Address → "Allow Access from Anywhere" (0.0.0.0/0) para testar, depois restringe.');
      } else if (err.message && /bad auth|authentication failed/i.test(err.message)) {
        console.error('[db] → Causa provável: utilizador/senha errados na connection string, ou a senha tem caracteres especiais não codificados (usa encodeURIComponent na password).');
      } else if (err.message && /ENOTFOUND|querySrv/i.test(err.message)) {
        console.error('[db] → Causa provável: cluster/host errado na URI, ou sem internet/DNS a resolver mongodb+srv.');
      } else if (err.message && /certificate|self signed|unable to verify/i.test(err.message)) {
        console.error('[db] → Causa provável: antivírus/proxy local a interceptar HTTPS (SSL-inspection).');
        console.error('[db]   Fix rápido para dev local: adiciona ao .env.local a linha:  DEV_ALLOW_INSECURE_TLS=1');
        console.error('[db]   (isto NUNCA se aplica em produção no Vercel — só afeta dev local nesta máquina)');
      } else if (err.name === 'MongoParseError') {
        console.error('[db] → Causa provável: MONGODB_URI mal formatada (verifica espaços, aspas a mais no .env.local).');
      }

      throw err;
    });

  return connectingPromise;
}

function cors(res, methods = 'GET, POST, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Key, Authorization');
}

module.exports = { connectDB, DB_NAME, cors };