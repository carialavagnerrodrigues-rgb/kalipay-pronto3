/**
 * POST /api/auth — registo e login com senha bcrypt
 * action=register | action=login | action=trocar-senha
 */
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { contaBloqueada } = require('./_lib/auth');

const rateLimitMap = new Map();

function checkRateLimit(ip, max = 8) {
  const now = Date.now();
  const key = 'auth:' + ip;
  const entry = rateLimitMap.get(key) || { count: 0, resetTime: now + 60000 };
  if (now > entry.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + 60000 });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count++;
  rateLimitMap.set(key, entry);
  return true;
}

function getJwtSecret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET não configurado.');
  return s;
}

function sanitizeUser(doc) {
  return {
    id: String(doc._id),
    nome: doc.nome,
    telefoneRaw: doc.telefoneRaw,
    email: doc.email || '',
    isAdmin: doc.isAdmin || false,
    verificacao: doc.verificacao || { status: 'nenhum' },
    suspenso: !!doc.suspenso,
    comissaoPercent: typeof doc.comissaoPercent === 'number' ? doc.comissaoPercent : 85,
    precisaTrocarSenha: !!doc.precisaTrocarSenha,
  };
}

function isAdminCredentials(telefoneRaw, senha) {
  const adminPhone = (process.env.ADMIN_PHONE || '840777366').replace(/\D/g, '');
  const adminPass = process.env.ADMIN_PASSWORD || 'adm@kalipay';
  return telefoneRaw === adminPhone && senha === adminPass;
}

module.exports = async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Muitas tentativas. Aguarda 1 minuto.' });
  }

  const body = req.body || {};
  const action = body.action || '';

  // ---- REGISTO ----
  if (action === 'register') {
    const nome = String(body.nome || '').trim().slice(0, 120);
    const telefoneRaw = String(body.telefoneRaw || '').replace(/\D/g, '').slice(-9);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200);
    const senha = String(body.senha || '');

    if (!nome || !telefoneRaw || telefoneRaw.length !== 9) {
      return res.status(400).json({ error: 'Nome e telefone (9 dígitos) são obrigatórios.' });
    }
    if (!senha || senha.length < 8) {
      return res.status(400).json({ error: 'A senha precisa de pelo menos 8 caracteres.' });
    }

    const adminPhone = (process.env.ADMIN_PHONE || '840777366').replace(/\D/g, '');
    if (telefoneRaw === adminPhone) {
      return res.status(400).json({ error: 'Este número está reservado.' });
    }

    try {
      const client = await connectDB();
      const col = client.db(DB_NAME).collection('utilizadores_kalipay');
      const existente = await col.findOne({ telefoneRaw });
      if (existente) {
        return res.status(409).json({ error: 'Já existe uma conta com este número.' });
      }

      const hashSenha = await bcrypt.hash(senha, 12);
      const doc = {
        nome,
        telefoneRaw,
        telefone: '+258 ' + telefoneRaw.replace(/(\d{2})(\d{3})(\d{4})/, '$1 $2 $3'),
        email,
        hashSenha,
        isAdmin: false,
        verificacao: { status: 'nenhum' },
        comissaoPercent: 85,
        suspenso: false,
        eliminado: false,
        precisaTrocarSenha: false,
        criadoEm: new Date(),
        atualizadoEm: new Date(),
      };
      const result = await col.insertOne(doc);
      doc._id = result.insertedId;

      const token = jwt.sign(sanitizeUser(doc), getJwtSecret(), { expiresIn: '30d' });
      return res.status(201).json({ success: true, token, user: sanitizeUser(doc) });
    } catch (err) {
      console.error('[auth/register]', err.message);
      return res.status(500).json({ error: 'Erro interno. Tenta novamente.' });
    }
  }

  // ---- LOGIN ----
  if (action === 'login') {
    const telefoneRaw = String(body.telefoneRaw || '').replace(/\D/g, '').slice(-9);
    const senha = String(body.senha || '');

    if (!telefoneRaw || !senha) {
      return res.status(400).json({ error: 'Telefone e senha são obrigatórios.' });
    }

    // Admin check
    if (isAdminCredentials(telefoneRaw, senha)) {
      // ADMIN_SECRET é o segredo que as rotas /api/*  (ver _lib/auth.js -> requireAdmin)
      // exigem no header X-Admin-Key. Sem env var configurada, o admin fica sem
      // permissão de aprovar/rejeitar mesmo com login válido — falhamos cedo e claro.
      const adminKey = process.env.ADMIN_SECRET;
      if (!adminKey) {
        console.error('[auth/login] ADMIN_SECRET não configurado — admin não pode operar rotas protegidas.');
        return res.status(503).json({ error: 'Admin não configurado no servidor (ADMIN_SECRET em falta).' });
      }

      const adminUser = {
        id: 'admin',
        nome: 'Administrador',
        telefoneRaw,
        telefone: '+258 ' + telefoneRaw.replace(/(\d{2})(\d{3})(\d{4})/, '$1 $2 $3'),
        email: 'admin@kalipay.co.mz',
        isAdmin: true,
        verificacao: { status: 'aprovado' },
      };
      // O token JWT continua a servir para identificar a sessão;
      // adminKey vai à parte, fora do JWT, e só é devolvido nesta resposta de login.
      const token = jwt.sign(adminUser, getJwtSecret(), { expiresIn: '12h' });
      return res.status(200).json({ success: true, token, user: { ...adminUser, adminKey } });
    }

    try {
      const client = await connectDB();
      const col = client.db(DB_NAME).collection('utilizadores_kalipay');
      const doc = await col.findOne({ telefoneRaw });
      if (!doc) {
        return res.status(401).json({ error: 'Número ou senha incorretos.' });
      }

      const ok = await bcrypt.compare(senha, doc.hashSenha || '');
      if (!ok) {
        return res.status(401).json({ error: 'Número ou senha incorretos.' });
      }

      // Conta eliminada ou suspensa pelo admin não pode entrar, mesmo com senha correta.
      const bloqueio = contaBloqueada(doc);
      if (bloqueio.blocked) {
        return res.status(403).json({ error: bloqueio.reason });
      }

      const token = jwt.sign(sanitizeUser(doc), getJwtSecret(), { expiresIn: '30d' });
      return res.status(200).json({ success: true, token, user: sanitizeUser(doc) });
    } catch (err) {
      console.error('[auth/login]', err.message);
      return res.status(500).json({ error: 'Erro interno. Tenta novamente.' });
    }
  }

  // ---- TROCAR SENHA (usado no login normal, e obrigatório após reposição pelo admin) ----
  if (action === 'trocar-senha') {
    const telefoneRaw = String(body.telefoneRaw || '').replace(/\D/g, '').slice(-9);
    const senhaAtual = String(body.senhaAtual || '');
    const novaSenha = String(body.novaSenha || '');

    if (!telefoneRaw || !senhaAtual || !novaSenha) {
      return res.status(400).json({ error: 'Preenche todos os campos.' });
    }
    if (novaSenha.length < 8) {
      return res.status(400).json({ error: 'A nova senha precisa de pelo menos 8 caracteres.' });
    }

    try {
      const client = await connectDB();
      const col = client.db(DB_NAME).collection('utilizadores_kalipay');
      const doc = await col.findOne({ telefoneRaw });
      if (!doc) return res.status(401).json({ error: 'Número ou senha incorretos.' });

      const ok = await bcrypt.compare(senhaAtual, doc.hashSenha || '');
      if (!ok) return res.status(401).json({ error: 'Senha atual incorreta.' });

      const bloqueio = contaBloqueada(doc);
      if (bloqueio.blocked) return res.status(403).json({ error: bloqueio.reason });

      const hashSenha = await bcrypt.hash(novaSenha, 12);
      await col.updateOne(
        { telefoneRaw },
        { $set: { hashSenha, precisaTrocarSenha: false, atualizadoEm: new Date() } }
      );

      return res.status(200).json({ success: true });
    } catch (err) {
      console.error('[auth/trocar-senha]', err.message);
      return res.status(500).json({ error: 'Erro interno. Tenta novamente.' });
    }
  }

  return res.status(400).json({ error: 'Ação inválida.' });
};
