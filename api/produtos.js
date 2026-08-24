/**
 * GET  /api/produtos?slug=... | ?id=... | lista do vendedor
 * POST /api/produtos — criar/atualizar produto
 */
const { ObjectId } = require('mongodb');
const { connectDB, DB_NAME, cors } = require('./_lib/db');

const LINK_GRUPO_REGEX = /^https:\/\//i;

let cachedClient = null;

async function connectDBCached() {
  if (cachedClient) return cachedClient;
  cachedClient = await connectDB();
  return cachedClient;
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const client = await connectDBCached();
    const col = client.db(DB_NAME).collection('produtos_kalipay');

    if (req.method === 'GET') {
      const { slug, id, telefone } = req.query || {};
      if (slug) {
        const p = await col.findOne({ slug: String(slug), status: { $ne: 'Arquivado' } });
        if (!p) return res.status(404).json({ error: 'Produto não encontrado.' });
        return res.status(200).json({ produto: p });
      }
      if (id) {
        let _id;
        try {
          _id = new ObjectId(String(id));
        } catch {
          return res.status(400).json({ error: 'ID inválido.' });
        }
        const p = await col.findOne({ _id });
        if (!p) return res.status(404).json({ error: 'Produto não encontrado.' });
        return res.status(200).json({ produto: p });
      }
      if (!telefone) return res.status(400).json({ error: 'Falta telefone.' });
      const produtos = await col
        .find({ vendedorTelefone: String(telefone) })
        .sort({ atualizadoEm: -1 })
        .limit(100)
        .toArray();
      return res.status(200).json({ produtos });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || 'create';

      if (action === 'update' && body.id) {
        let _id;
        try {
          _id = new ObjectId(String(body.id));
        } catch {
          return res.status(400).json({ error: 'ID inválido.' });
        }
        const existing = await col.findOne({ _id });
        if (!existing) return res.status(404).json({ error: 'Produto não encontrado.' });
        if (body.vendedorTelefone && body.vendedorTelefone !== existing.vendedorTelefone) {
          return res.status(403).json({ error: 'Não autorizado.' });
        }
        const patch = { ...body };
        delete patch.id;
        delete patch.action;
        delete patch._id;
        delete patch.slug;
        patch.atualizadoEm = new Date();
        if (patch.titulo) {
          patch.slug = slugify(patch.titulo) + '-' + String(body.id).slice(-4);
        }
        await col.updateOne({ _id }, { $set: patch });
        const produto = await col.findOne({ _id });
        return res.status(200).json({ success: true, produto });
      }

      const titulo = String(body.titulo || '').trim();
      const preco = Number(body.preco);
      const tipo = body.tipo || 'Ebook';
      if (!titulo || !preco || preco < 20) {
        return res.status(400).json({ error: 'Título e preço (min 20 MZN) são obrigatórios.' });
      }
      if (!body.vendedorTelefone) {
        return res.status(400).json({ error: 'Falta telefone do vendedor.' });
      }

      const isGrupoPrivado = tipo === 'Grupo privado';
      const ficheirosList = Array.isArray(body.ficheiros) ? body.ficheiros.filter(Boolean) : [];
      const linkGrupo = String(body.linkGrupo || '').trim();

      if (isGrupoPrivado) {
        // Grupo privado não tem ficheiro para descarregar — a entrega é feita
        // através de um link de convite (WhatsApp/Telegram/Discord/etc).
        if (!linkGrupo || !LINK_GRUPO_REGEX.test(linkGrupo)) {
          return res.status(400).json({ error: 'Indica o link de convite do grupo (tem de começar por https://).' });
        }
      } else {
        // Ficheiro obrigatorio para os restantes tipos de produto
        if (!ficheirosList.length) {
          return res.status(400).json({ error: 'O upload de pelo menos 1 ficheiro é obrigatório para publicar o produto.' });
        }
      }

      // Capa: pode ser um link (http...) OU uma imagem enviada diretamente (base64 data:image/...)
      // Já não é obrigatório colar link — o utilizador pode fazer upload direto no criar.js.
      if (body.capa && String(body.capa).startsWith('data:') && String(body.capa).length > 6_000_000) {
        return res.status(400).json({ error: 'Imagem de capa demasiado grande. Usa uma foto menor.' });
      }

      // Carteira de destino é obrigatória — define quem recebe o dinheiro das vendas.
      const carteiraId = String(body.carteiraId || '').trim();
      if (!carteiraId) {
        return res.status(400).json({ error: 'Escolhe qual carteira vai receber o dinheiro deste produto.' });
      }
      const carteira = await client
        .db(DB_NAME)
        .collection('carteiras_kalipay')
        .findOne({ id: carteiraId, vendedorTelefone: String(body.vendedorTelefone) });
      if (!carteira) {
        return res.status(400).json({ error: 'Carteira de destino inválida. Liga a carteira antes de criar o produto.' });
      }

      const baseSlug = slugify(titulo) || 'produto';
      const slug = baseSlug + '-' + Date.now().toString(36).slice(-4);

      const doc = {
        titulo,
        slug,
        descricao: String(body.descricao || '').slice(0, 2000),
        tipo,
        preco,
        status: body.status || 'Rascunho',
        ficheiros: isGrupoPrivado ? [] : (Array.isArray(body.ficheiros) ? body.ficheiros.slice(0, 5) : []),
        linkGrupo: isGrupoPrivado ? linkGrupo : null,
        capa: body.capa || null,
        previews: Array.isArray(body.previews) ? body.previews.slice(0, 5) : [],
        carteiraId,
        visualizacoes: 0,
        vendas: 0,
        vendedorNome: String(body.vendedorNome || 'Vendedor').slice(0, 120),
        vendedorTelefone: String(body.vendedorTelefone),
        criadoEm: new Date(),
        atualizadoEm: new Date(),
        origem: 'kalipay',
      };

      const result = await col.insertOne(doc);
      doc._id = result.insertedId;
      return res.status(201).json({ success: true, produto: doc });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('[produtos]', err);
    return res.status(500).json({ error: 'Erro interno.' });
  }
};