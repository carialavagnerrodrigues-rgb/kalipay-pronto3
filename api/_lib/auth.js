function getAdminKey(req) {
  const header = req.headers['x-admin-key'];
  if (header) return String(header);
  const body = req.body || {};
  if (body.adminKey) return String(body.adminKey);
  return '';
}

function isAdminAuthorized(req) {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return false;
  return getAdminKey(req) === secret;
}

function requireAdmin(req, res) {
  if (!process.env.ADMIN_SECRET) {
    res.status(503).json({ error: 'Admin não configurado (ADMIN_SECRET em falta).' });
    return false;
  }
  if (!isAdminAuthorized(req)) {
    res.status(403).json({ error: 'Acesso negado.' });
    return false;
  }
  return true;
}

function sanitizeVerificacao(doc) {
  if (!doc) return { status: 'nenhum' };
  return {
    status: doc.status || 'nenhum',
    motivo: doc.motivo || '',
    criadoEm: doc.criadoEm,
    atualizadoEm: doc.atualizadoEm,
  };
}

/**
 * Verifica se uma conta de vendedor está bloqueada para login (eliminada ou suspensa).
 * Usado no fluxo de login para recusar entrada mesmo com senha correta.
 * @param {object} userDoc - documento de utilizadores_kalipay
 * @returns {{blocked:boolean, reason?:string}}
 */
function contaBloqueada(userDoc) {
  if (!userDoc) return { blocked: false };
  if (userDoc.eliminado) return { blocked: true, reason: 'Esta conta foi eliminada.' };
  if (userDoc.suspenso) return { blocked: true, reason: userDoc.suspensoMotivo || 'A tua conta está suspensa. Contacta o suporte.' };
  return { blocked: false };
}

module.exports = { isAdminAuthorized, requireAdmin, sanitizeVerificacao, contaBloqueada };
