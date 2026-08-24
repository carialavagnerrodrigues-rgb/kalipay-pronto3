/**
 * KPApi — wrapper das chamadas ao backend /api/*
 */
(function () {
  function adminHeaders() {
    const u = window.KPAuth && KPAuth.get();
    if (u && u.isAdmin && u.adminKey) {
      return { 'X-Admin-Key': u.adminKey };
    }
    return {};
  }

  async function req(path, options = {}) {
    const res = await fetch('/api/' + path.replace(/^\/+/, ''), {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...adminHeaders(),
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || 'Erro no pedido.');
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const KPApi = {
    listarProdutos(telefone) {
      return req(`produtos?telefone=${encodeURIComponent(telefone)}`);
    },
    obterProdutoPorSlug(slug) {
      return req(`produtos?slug=${encodeURIComponent(slug)}`);
    },
    obterProdutoPorId(id) {
      return req(`produtos?id=${encodeURIComponent(id)}`);
    },
    criarProduto(produto) {
      return req('produtos', { method: 'POST', body: produto });
    },
    atualizarProduto(id, patch) {
      return req('produtos', { method: 'POST', body: { action: 'update', id, ...patch } });
    },
    pagar(payload) {
      return req('pagar', { method: 'POST', body: payload });
    },
    status(payload) {
      return req('status', { method: 'POST', body: payload });
    },
    listarPagamentos() {
      return req('pagamentos');
    },
    verificarComprovativo(payload) {
      return req('verificar', { method: 'POST', body: payload });
    },
    obterVerificacao(telefone) {
      return req(`verificacao-conta?telefone=${encodeURIComponent(telefone)}`);
    },
    listarVerificacoesAdmin() {
      return req('verificacao-conta?admin=1');
    },
    submeterVerificacao(payload) {
      return req('verificacao-conta', { method: 'POST', body: { action: 'submit', ...payload } });
    },
    aprovarVerificacao(telefone) {
      return req('verificacao-conta', { method: 'POST', body: { action: 'aprovar', telefone } });
    },
    rejeitarVerificacao(telefone, motivo) {
      return req('verificacao-conta', { method: 'POST', body: { action: 'rejeitar', telefone, motivo } });
    },
    listarNotificacoes(telefone) {
      return req(`notificacoes?telefone=${encodeURIComponent(telefone)}`);
    },
    listarNotificacoesAdmin() {
      return req('notificacoes?admin=1');
    },
    marcarNotificacaoLida(id) {
      return req('notificacoes', { method: 'POST', body: { action: 'marcar-lida', id } });
    },
    marcarTodasLidas(telefone, admin) {
      return req('notificacoes', { method: 'POST', body: { action: 'marcar-todas', telefone, admin } });
    },

    // ---- Carteiras (persistidas no backend, não em localStorage) ----
    listarCarteiras(telefone) {
      return req(`carteiras?telefone=${encodeURIComponent(telefone)}`);
    },
    criarCarteira({ vendedorTelefone, metodo, numero, titular, apelido }) {
      return req('carteiras', {
        method: 'POST',
        body: { action: 'create', vendedorTelefone, metodo, numero, titular, apelido },
      });
    },
    removerCarteira(vendedorTelefone, id) {
      return req('carteiras', { method: 'POST', body: { action: 'remove', vendedorTelefone, id } });
    },

    // ---- Saldo (isolado por vendedor e por carteira) ----
    obterSaldo(telefone, carteiraId) {
      const qs = carteiraId
        ? `saldo?telefone=${encodeURIComponent(telefone)}&carteiraId=${encodeURIComponent(carteiraId)}`
        : `saldo?telefone=${encodeURIComponent(telefone)}`;
      return req(qs);
    },
  };

  window.KPApi = KPApi;
})();
