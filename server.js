/**
 * server.js — Servidor de desenvolvimento local (npm run dev)
 *
 * Este projeto foi desenhado para correr como funções serverless (estilo
 * Vercel: cada ficheiro em /api exporta `module.exports = async (req, res) => {}`).
 * Este servidor Express simula exatamente esse ambiente localmente, para
 * poderes testar tudo (frontend + backend) numa única porta, sem precisar
 * de fazer deploy.
 *
 * IMPORTANTE: todo o site (html, css/, js/, assets/, api/) vive dentro da
 * pasta public/, não na raiz do projeto. O PUBLIC_DIR abaixo aponta para lá.
 *
 * Rotas:
 *   GET/POST /api/produtos          -> public/api/produtos.js
 *   GET/POST /api/pagar             -> public/api/pagar.js
 *   POST     /api/webhook           -> public/api/webhook.js (raw body, sem JSON parsing)
 *   GET/POST /api/carteiras         -> public/api/carteiras.js
 *   GET      /api/saldo             -> public/api/saldo.js
 *   GET/POST /api/auth              -> public/api/auth.js (se existir)
 *   GET/POST /api/verificacao-conta -> public/api/verificacao-conta.js (se existir)
 *   GET/POST /api/notificacoes      -> public/api/notificacoes.js (se existir)
 *   GET/POST /api/status            -> public/api/status.js (se existir)
 *   GET      /api/pagamentos        -> public/api/pagamentos.js (se existir)
 *   GET      /api/verificar         -> public/api/verificar.js (se existir)
 *
 * Todas as rotas que não existirem em /api são ignoradas com um aviso no
 * arranque, para não rebentar o servidor — mas o frontend vai dar erro 404
 * nessa chamada específica até criares o ficheiro correspondente.
 */
require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const API_DIR = path.join(PUBLIC_DIR, 'api');

const app = express();

// ---------------------------------------------------------------------------
// 1) Ficheiros estáticos: html, css, js, assets — tudo dentro de public/.
// ---------------------------------------------------------------------------
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

// ---------------------------------------------------------------------------
// 2) Descobre automaticamente todas as rotas de API existentes em
//    public/api/*.js (ignora a pasta _lib, que é código partilhado, não uma rota).
// ---------------------------------------------------------------------------
function listarRotasApi() {
  if (!fs.existsSync(API_DIR)) return [];
  return fs
    .readdirSync(API_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => f.replace(/\.js$/, ''));
}

// ---------------------------------------------------------------------------
// 3) Adaptador: transforma um handler estilo Vercel (req, res) => {} num
//    middleware Express. O req/res do Express já são compatíveis com a
//    interface que os handlers esperam (req.query, req.body, res.status().json()),
//    por isso o adaptador é só sobre garantir o parsing certo do body.
// ---------------------------------------------------------------------------
const jsonParser = express.json({ limit: '10mb' });

for (const nome of listarRotasApi()) {
  const modulePath = path.join(API_DIR, nome + '.js');
  // eslint-disable-next-line import/no-dynamic-require, global-require
  const mod = require(modulePath);
  const handler = typeof mod === 'function' ? mod : mod.handler;

  if (typeof handler !== 'function') {
    console.warn(`[dev-server] api/${nome}.js não exporta uma função handler — a ignorar.`);
    continue;
  }

  const semBodyParser = mod.config && mod.config.api && mod.config.api.bodyParser === false;

  const rota = `/api/${nome}`;
  if (semBodyParser) {
    // ex: webhook.js — lê o raw body ele próprio via req.on('data', ...)
    app.all(rota, (req, res) => handler(req, res));
  } else {
    app.all(rota, jsonParser, (req, res) => handler(req, res));
  }

  console.log(`[dev-server] rota registada: ${rota}  (${nome}.js)`);
}

// ---------------------------------------------------------------------------
// 4) 404 amigável para chamadas /api/* que não têm ficheiro correspondente
//    (ex: /api/auth, /api/notificacoes — se ainda não os tiveres criado).
// ---------------------------------------------------------------------------
app.use('/api', (req, res) => {
  res.status(404).json({
    error: `Rota /api${req.path} não encontrada. Cria o ficheiro public/api${req.path}.js para a implementar.`,
  });
});

// ---------------------------------------------------------------------------
// 5) Fallback SPA-like: qualquer outro caminho que não seja ficheiro/API cai
//    no index.html (útil se navegares diretamente para uma rota "bonita").
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.listen(PORT, () => {
  console.log('');
  console.log(`  KaliPay — dev server a correr em http://localhost:${PORT}`);
  console.log('');
  if (!process.env.MONGODB_URI) {
    console.warn('  ⚠ MONGODB_URI não está definida. Copia .env.example para .env e preenche os valores.');
  }
});