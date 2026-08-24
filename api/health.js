/** GET /api/health — verifica se o servidor está activo */
module.exports = async function handler(_req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.status(200).json({
    ok: true,
    service: 'kalipay',
    env: {
      mongodb: Boolean(process.env.MONGODB_URI),
      admin: Boolean(process.env.ADMIN_SECRET),
      zumbopay: Boolean(process.env.ZUMBO_API_KEY && process.env.ZUMBO_MERCHANT_ID),
    },
  });
};
