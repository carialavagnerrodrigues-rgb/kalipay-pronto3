/**
 * api/usuarios.js — Gestão de vendedores pelo admin (requer X-Admin-Key em todas as rotas).
 *
 * GET  /api/usuarios                          — lista todos os vendedores
 * GET  /api/usuarios?telefone=...              — detalhe de um vendedor
 * POST /api/usuarios  action:'restringir'       { telefone, comissaoPercent? }  — baixa a % (default 15)
 * POST /api/usuarios  action:'remover-restricao' { telefone }                   — volta a 85% (ou valor anterior)
 * POST /api/usuarios  action:'suspender'         { telefone, motivo }           — bloqueia login, conta continua a existir
 * POST /api/usuarios  action:'reativar'          { telefone }
 * POST /api/usuarios  action:'eliminar'           { telefone }                  — apaga tudo: user, produtos, pagamentos, créditos
 * POST /api/usuarios  action:'reset-senha'        { telefone }                  — gera senha temporária, devolve em texto simples
 * POST /api/usuarios  action:'definir-comissao'   { telefone, comissaoPercent }
 */
const bcrypt = require('bcryptjs');
const { connectDB, DB_NAME, cors } = require('./_lib/db');
const { requireAdmin } = require('./_lib/auth');
const { obterSaldos } = require('./_lib/saldos');
const { criarNotificacao } = require('./_lib/notificacoes');

const COL_USERS = 'utilizadores_kalipay';
const COL_PRODUTOS = 'produtos';
const COL_PAGAMENTOS = 'pagamentos';
const COL_CREDITOS = 'saldo_creditos_kalipay';
const COL_LEVANTAMENTOS = 'saldo_levantamentos_kalipay';
const COL_VERIFICACOES = 'verificacoes_kalipay';

const COMISSAO_NORMAL = 85;
const COMISSAO_RESTRITA = 15;

function gerarSenhaTemporaria() {
  // Legível para copiar/colar e ditar por WhatsApp: sem caracteres ambíguos (0/O, 1/l/I).
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function sanitizeUserAdmin(doc, saldo) {
  return {
    id: String(doc._id),
    nome: doc.nome,
    telefoneRaw: doc.telefoneRaw,
    telefone: doc.telefone,
    email: doc.email || '',
    verificacaoStatus: (doc.verificacao && doc.verificacao.status) || 'nenhum',
    comissaoPercent: typeof doc.comissaoPercent === 'number' ? doc.comissaoPercent : COMISSAO_NORMAL,
    restringido: (doc.comissaoPercent || COMISSAO_NORMAL) < COMISSAO_NORMAL,
    suspenso: !!doc.suspenso,
    suspensoMotivo: doc.suspensoMotivo || '',
    precisaTrocarSenha: !!doc.precisaTrocarSenha,
    criadoEm: doc.criadoEm,
    saldoDisponivel: saldo ? saldo.totalDisponivel : undefined,
  };
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;

  try {
    const client = await connectDB();
    const db = client.db(DB_NAME);
    const col = db.collection(COL_USERS);

    if (req.method === 'GET') {
      const { telefone } = req.query || {};

      if (telefone) {
        const doc = await col.findOne({ telefoneRaw: String(telefone) });
        if (!doc) return res.status(404).json({ error: 'Vendedor não encontrado.' });
        const saldo = await obterSaldos(client, telefone);
        return res.status(200).json({ usuario: sanitizeUserAdmin(doc, saldo) });
      }

      const lista = await col.find({ eliminado: { $ne: true } }).sort({ criadoEm: -1 }).toArray();
      return res.status(200).json({ usuarios: lista.map((d) => sanitizeUserAdmin(d)) });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || '';
      const telefone = String(body.telefone || '').replace(/\D/g, '').slice(-9);

      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });

      const alvo = await col.findOne({ telefoneRaw: telefone });
      if (!alvo) return res.status(404).json({ error: 'Vendedor não encontrado.' });

      // ---- Restringir: baixa a comissão, conta continua ativa normalmente ----
      if (action === 'restringir') {
        const pct = typeof body.comissaoPercent === 'number' ? body.comissaoPercent : COMISSAO_RESTRITA;
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { comissaoPercent: pct, atualizadoEm: new Date() } }
        );
        await criarNotificacao(client, {
          destino: telefone,
          tipo: 'conta_restringida',
          titulo: 'A tua conta foi restringida',
          descricao: `A partir de agora passas a receber ${pct}% das tuas vendas. A conta continua ativa normalmente — contacta o suporte para mais informações.`,
        });
        return res.status(200).json({ success: true });
      }

      // ---- Remover restrição: volta à comissão normal ----
      if (action === 'remover-restricao') {
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { comissaoPercent: COMISSAO_NORMAL, atualizadoEm: new Date() } }
        );
        await criarNotificacao(client, {
          destino: telefone,
          tipo: 'conta_normalizada',
          titulo: 'Restrição removida',
          descricao: `A tua conta voltou ao normal. Passas a receber ${COMISSAO_NORMAL}% das tuas vendas.`,
        });
        return res.status(200).json({ success: true });
      }

      // ---- Definir comissão diretamente (edição fina) ----
      if (action === 'definir-comissao') {
        const pct = Number(body.comissaoPercent);
        if (!(pct >= 0 && pct <= 100)) return res.status(400).json({ error: 'comissaoPercent inválido (0–100).' });
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { comissaoPercent: pct, atualizadoEm: new Date() } }
        );
        return res.status(200).json({ success: true });
      }

      // ---- Suspender: bloqueia login, conta continua a existir ----
      if (action === 'suspender') {
        const motivo = String(body.motivo || '').slice(0, 500);
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { suspenso: true, suspensoMotivo: motivo, atualizadoEm: new Date() } }
        );
        await criarNotificacao(client, {
          destino: telefone,
          tipo: 'conta_suspensa',
          titulo: 'Conta suspensa',
          descricao: motivo || 'A tua conta foi suspensa. Contacta o suporte para mais informações.',
        });
        return res.status(200).json({ success: true });
      }

      if (action === 'reativar') {
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { suspenso: false, suspensoMotivo: '', atualizadoEm: new Date() } }
        );
        await criarNotificacao(client, {
          destino: telefone,
          tipo: 'conta_reativada',
          titulo: 'Conta reativada',
          descricao: 'A tua conta foi reativada e já podes entrar normalmente.',
        });
        return res.status(200).json({ success: true });
      }

      // ---- Eliminar: apaga tudo — irreversível ----
      if (action === 'eliminar') {
        await Promise.all([
          col.deleteOne({ telefoneRaw: telefone }),
          db.collection(COL_PRODUTOS).deleteMany({ vendedorTelefone: telefone }),
          db.collection(COL_PAGAMENTOS).deleteMany({ numero: telefone }),
          db.collection(COL_CREDITOS).deleteMany({ vendedorTelefone: telefone }),
          db.collection(COL_LEVANTAMENTOS).deleteMany({ vendedorTelefone: telefone }),
          db.collection(COL_VERIFICACOES).deleteMany({ telefone }),
        ]);
        return res.status(200).json({ success: true });
      }

      // ---- Reset de senha: gera senha temporária, devolve em texto simples ----
      // O admin copia esta senha e envia manualmente por WhatsApp. O utilizador
      // é obrigado a trocá-la (precisaTrocarSenha) no próximo login.
      if (action === 'reset-senha') {
        const senhaTemp = gerarSenhaTemporaria();
        const hashSenha = await bcrypt.hash(senhaTemp, 12);
        await col.updateOne(
          { telefoneRaw: telefone },
          { $set: { hashSenha, precisaTrocarSenha: true, atualizadoEm: new Date() } }
        );
        // Devolvida uma única vez, em texto simples, só nesta resposta — nunca fica
        // guardada em claro na base de dados nem em nenhum outro lado.
        return res.status(200).json({ success: true, senhaTemporaria: senhaTemp, telefone });
      }

      return res.status(400).json({ error: 'Ação inválida.' });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[usuarios]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};
