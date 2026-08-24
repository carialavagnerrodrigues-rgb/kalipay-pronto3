/**
 * _lib/db.js — ligação partilhada ao MongoDB + helper de CORS
 * Usado por todas as rotas em /api.
 */
const { MongoClient } = require('mongodb');

const DB_NAME = process.env.MONGODB_DB || 'kalipay';
const MONGODB_URI = process.env.MONGODB_URI;

let clientPromise = null;

async function connectDB() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI não configurada.');
  }
  if (clientPromise) return clientPromise;
  const client = new MongoClient(MONGODB_URI, {
    maxPoolSize: 10,
  });
  clientPromise = client.connect().then(() => client);
  return clientPromise;
}

/**
 * Aplica cabeçalhos CORS básicos a uma resposta.
 * @param {import('http').ServerResponse} res
 * @param {string} methods - lista de métodos permitidos, ex: 'GET, POST, OPTIONS'
 */
function cors(res, methods = 'GET, POST, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Key');
}

module.exports = { connectDB, DB_NAME, cors };
