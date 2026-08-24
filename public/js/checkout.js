/**
 * KaliPay — Checkout (p.html)
 * Fluxo: carregar produto -> escolher método/número -> pagar -> "a processar,
 * introduz o PIN" -> poll a /api/status até success/failed -> ecrã final.
 */
(function () {
  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Number(n || 0).toLocaleString('pt-MZ') + ' MZN';

  const params = new URLSearchParams(location.search);
  const slug = params.get('slug');

  let produto = null;
  let operadora = 'VODACOM';
  let pollTimer = null;
  let pollTentativas = 0;
  const POLL_INTERVAL_MS = 3000;
  const POLL_MAX_TENTATIVAS = 40; // ~2 minutos

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function mostrar(id) {
    ['#box-pay', '#box-ussd', '#box-fail', '#box-ok'].forEach((sel) => $(sel).classList.add('hidden'));
    $(id).classList.remove('hidden');
  }

  // ---- Mensagens de falha por motivo ----
  // O backend pode devolver um "code" (preferível) e/ou "reason" (texto livre).
  // Mapeamos os códigos conhecidos para mensagens claras e caímos no texto do
  // backend (ou numa mensagem genérica) quando o código não é reconhecido.
  const MOTIVOS_FALHA = {
    saldo_insuficiente: {
      titulo: 'Saldo insuficiente',
      msg: 'O número que estás a usar não tem saldo suficiente para concluir este pagamento. Carrega a tua conta e tenta novamente.',
    },
    insufficient_funds: {
      titulo: 'Saldo insuficiente',
      msg: 'O número que estás a usar não tem saldo suficiente para concluir este pagamento. Carrega a tua conta e tenta novamente.',
    },
    pin_incorreto: {
      titulo: 'PIN incorreto',
      msg: 'O PIN introduzido está incorreto. Verifica o teu PIN e tenta novamente.',
    },
    pin_invalido: {
      titulo: 'PIN incorreto',
      msg: 'O PIN introduzido está incorreto. Verifica o teu PIN e tenta novamente.',
    },
    invalid_pin: {
      titulo: 'PIN incorreto',
      msg: 'O PIN introduzido está incorreto. Verifica o teu PIN e tenta novamente.',
    },
    cancelado_utilizador: {
      titulo: 'Pagamento cancelado',
      msg: 'O pagamento foi cancelado no teu telemóvel antes de ser autorizado.',
    },
    user_cancelled: {
      titulo: 'Pagamento cancelado',
      msg: 'O pagamento foi cancelado no teu telemóvel antes de ser autorizado.',
    },
    timeout: {
      titulo: 'Tempo esgotado',
      msg: 'Não respondeste ao pedido de pagamento a tempo. Tenta novamente e confirma assim que receberes a mensagem.',
    },
    expired: {
      titulo: 'Tempo esgotado',
      msg: 'Não respondeste ao pedido de pagamento a tempo. Tenta novamente e confirma assim que receberes a mensagem.',
    },
    numero_invalido: {
      titulo: 'Número inválido',
      msg: 'O número indicado não é válido para este método de pagamento.',
    },
    limite_excedido: {
      titulo: 'Limite excedido',
      msg: 'Este pagamento excede o limite de transação permitido para o teu número. Tenta um valor menor ou contacta a tua operadora.',
    },
    limit_exceeded: {
      titulo: 'Limite excedido',
      msg: 'Este pagamento excede o limite de transação permitido para o teu número. Tenta um valor menor ou contacta a tua operadora.',
    },
  };

  const FALHA_GENERICA = {
    titulo: 'Pagamento não concluído',
    msg: 'Não foi possível confirmar o pagamento.',
  };

  function resolverFalha(resp) {
    const code = (resp && (resp.code || resp.reasonCode || resp.motivo)) || null;
    if (code && MOTIVOS_FALHA[String(code).toLowerCase()]) {
      return MOTIVOS_FALHA[String(code).toLowerCase()];
    }
    // Sem código reconhecido: usa o texto vindo do backend, se existir.
    if (resp && resp.reason) {
      return { titulo: FALHA_GENERICA.titulo, msg: resp.reason };
    }
    return FALHA_GENERICA;
  }

  // ---- Carregar produto ----
  async function carregarProduto() {
    const box = $('#box-produto');
    if (!slug) {
      box.innerHTML = '<p class="err">Link de produto inválido.</p>';
      return;
    }
    try {
      const { produto: p } = await KPApi.obterProdutoPorSlug(slug);
      produto = p;
      if (produto.status !== 'Ativo') {
        box.innerHTML = '<p class="err">Este produto não está disponível de momento.</p>';
        return;
      }
      box.innerHTML = `
        ${produto.capa ? `<img src="${produto.capa}" alt="" style="width:100%;border-radius:14px;margin-bottom:14px;object-fit:cover;max-height:220px;" />` : ''}
        <div class="kicker">${escapeHtml(produto.tipo || 'Produto')}</div>
        <h1 style="font-size:1.4rem;font-weight:800;margin:4px 0 6px;">${escapeHtml(produto.titulo)}</h1>
        <p class="muted" style="font-size:.9rem;line-height:1.5;">${escapeHtml(produto.descricao || '')}</p>
        <div style="font-size:1.6rem;font-weight:800;margin-top:14px;">${fmt(produto.preco)}</div>
      `;
      $('#box-pay').classList.remove('hidden');
    } catch (err) {
      box.innerHTML = `<p class="err">${escapeHtml(err.message || 'Produto não encontrado.')}</p>`;
    }
  }

  // ---- Escolha de método ----
  document.querySelectorAll('.method').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.method').forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      operadora = btn.dataset.op;
      $('#tel-hint').textContent = operadora === 'VODACOM' ? 'Número Vodacom (84/85)' : 'Número Movitel (86/87)';
    });
  });

  // ---- Pagar ----
  $('#btn-pagar').addEventListener('click', async () => {
    const telRaw = $('#tel-pagador').value.replace(/\D/g, '').slice(-9);
    const errEl = $('#pay-err');
    errEl.classList.add('hidden');

    if (telRaw.length !== 9) {
      errEl.textContent = 'Indica um número válido (9 dígitos).';
      errEl.classList.remove('hidden');
      return;
    }
    const prefixo = telRaw.slice(0, 2);
    if (operadora === 'VODACOM' && !['84', '85'].includes(prefixo)) {
      errEl.textContent = 'Para M-Pesa, usa um número Vodacom (84/85).';
      errEl.classList.remove('hidden');
      return;
    }
    if (operadora === 'MOVITEL' && !['86', '87'].includes(prefixo)) {
      errEl.textContent = 'Para eMola, usa um número Movitel (86/87).';
      errEl.classList.remove('hidden');
      return;
    }

    const btn = $('#btn-pagar');
    btn.disabled = true;
    btn.textContent = 'A iniciar…';

    try {
      const resp = await KPApi.pagar({
        numero: telRaw,
        numero_pagador: telRaw,
        operadora,
        produtoId: produto._id,
      });

      $('#ussd-title').textContent = 'A processar pagamento…';
      $('#ussd-valor').textContent = fmt(produto.preco);
      $('#ussd-status').textContent = 'Aguarda a mensagem no teu telemóvel e introduz o teu PIN para autorizar a compra.';
      mostrar('#box-ussd');

      if (resp.status === 'success') {
        finalizarSucesso(resp);
      } else if (resp.status === 'failed') {
        finalizarFalha(resolverFalha(resp));
      } else {
        iniciarPolling(resp.source_id, resp.payment_id);
      }
    } catch (err) {
      errEl.textContent = err.message || 'Erro ao iniciar pagamento.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Pagar';
    }
  });

  // ---- Polling de estado ----
  function iniciarPolling(source_id, payment_id) {
    pollTentativas = 0;
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      pollTentativas++;
      if (pollTentativas > POLL_MAX_TENTATIVAS) {
        clearInterval(pollTimer);
        finalizarFalha(MOTIVOS_FALHA.timeout);
        return;
      }
      try {
        const r = await KPApi.status({ source_id, payment_id });
        if (r.status === 'success') {
          clearInterval(pollTimer);
          finalizarSucesso({ status: 'success', preco: produto.preco });
        } else if (r.status === 'failed') {
          clearInterval(pollTimer);
          finalizarFalha(resolverFalha(r));
        } else {
          // 'pending' -> continua a tentar, mas mostra estado se o backend o der
          if (r.status_msg) $('#ussd-status').textContent = r.status_msg;
        }
      } catch {
        // erro de rede pontual — continua a tentar até esgotar tentativas
      }
    }, POLL_INTERVAL_MS);
  }

  $('#btn-cancel').addEventListener('click', () => {
    clearInterval(pollTimer);
    mostrar('#box-pay');
  });

  $('#btn-tentar-novamente').addEventListener('click', () => {
    mostrar('#box-pay');
  });

  // ---- Falha ----
  function finalizarFalha(motivo) {
    const m = motivo || FALHA_GENERICA;
    $('#fail-title').textContent = m.titulo || FALHA_GENERICA.titulo;
    $('#fail-msg').textContent = m.msg || FALHA_GENERICA.msg;
    mostrar('#box-fail');
  }

  // ---- Sucesso ----
  function finalizarSucesso(resp) {
    $('#ok-valor').textContent = fmt(resp.preco || produto.preco);
    $('#ok-metodo').textContent = operadora === 'VODACOM' ? 'M-Pesa' : 'eMola';

    const btnAcao = $('#btn-download');
    const nota = $('#ok-nota');

    if (produto.tipo === 'Grupo privado' && produto.linkGrupo) {
      btnAcao.textContent = 'Entrar no grupo';
      btnAcao.href = produto.linkGrupo;
      nota.textContent = 'Guarda este ecrã. Clica no botão para entrares no grupo.';
    } else {
      const ficheiro = Array.isArray(produto.ficheiros) && produto.ficheiros.length ? produto.ficheiros[0] : null;
      btnAcao.textContent = 'Baixar produto';
      btnAcao.href = ficheiro || '#';
      nota.textContent = 'Guarda este ecrã. O ficheiro será enviado / libertado após confirmação.';
    }

    mostrar('#box-ok');
  }

  carregarProduto();
})();