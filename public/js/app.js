/**
 * KaliPay — Painel (app.html)
 */
(function () {
  const user = KPAuth.require();
  if (!user) return;
  if (user.precisaTrocarSenha) {
    location.href = '/trocar-senha.html';
    return;
  }

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const fmt = (n) => Number(n || 0).toLocaleString('pt-MZ') + ' MZN';

  let produtos = [];
  let pagamentos = [];
  let periodo = 'total';
  let carteiras = [];       // carregadas da API (backend, não localStorage)
  let saldosPorCarteira = {}; // { carteiraId: { saldo, totalRecebido } } — vindo da API

  // ---- Nav topo: nome/avatar ----
  $('#nav-nome').textContent = user.primeiroNome || user.nome || 'Utilizador';
  $('#nav-avatar').textContent = (user.nome || 'U').trim().charAt(0).toUpperCase();

  // ---- Carteiras (M-Pesa / eMola, múltiplas) — agora vêm do backend ----
  async function carregarCarteiras() {
    try {
      const { carteiras: lista } = await KPApi.listarCarteiras(user.telefoneRaw);
      carteiras = lista || [];
    } catch {
      carteiras = [];
    }
  }

  // Saldo por carteira: vem diretamente do backend (fonte de verdade),
  // já não é calculado a partir de pagamentos no cliente.
  async function carregarSaldos() {
    try {
      const { porCarteira } = await KPApi.obterSaldo(user.telefoneRaw);
      saldosPorCarteira = porCarteira || {};
    } catch {
      saldosPorCarteira = {};
    }
  }

  function saldoDaCarteira(carteiraId) {
    return (saldosPorCarteira[carteiraId] && saldosPorCarteira[carteiraId].saldo) || 0;
  }

  function renderWalletCard() {
    const box = $('#lista-carteiras-painel');
    const btnConectar = $('#btn-conectar-carteira');
    const selectLev = $('#lev-carteira');
    if (!box) return;

    if (!carteiras.length) {
      box.innerHTML = '<div class="empty-box">Ainda não ligaste nenhuma carteira.<br /><span class="muted">Liga uma para poderes receber e levantar.</span></div>';
      if (btnConectar) btnConectar.textContent = 'Ligar carteira';
      if (selectLev) selectLev.innerHTML = '<option value="">Nenhuma carteira ligada</option>';
      return;
    }

    if (btnConectar) btnConectar.textContent = 'Gerir carteiras';

    box.innerHTML = `<div class="grid4" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));">` + carteiras.map((w) => {
      const isMpesa = w.metodo === 'mpesa';
      const logo = isMpesa ? '/assets/mpesa.png' : '/assets/emola.png';
      const nomeMetodo = isMpesa ? 'M-Pesa' : 'eMola';
      const saldo = saldoDaCarteira(w.id);
      return `
      <div class="stat glass" style="text-align:left;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <img src="${logo}" alt="${nomeMetodo}" style="height:26px;width:26px;object-fit:contain;border-radius:5px;" />
          <strong style="font-size:.92rem;">${escapeHtml(w.apelido || nomeMetodo)}</strong>
        </div>
        <div class="num" style="font-size:1.2rem;">${fmt(saldo)}</div>
        <div class="sub">+258 ${w.numero}</div>
      </div>`;
    }).join('') + `</div>`;

    if (selectLev) {
      selectLev.innerHTML = carteiras.map((w) => {
        const nomeMetodo = w.metodo === 'mpesa' ? 'M-Pesa' : 'eMola';
        return `<option value="${w.id}">${w.apelido || nomeMetodo} · +258 ${w.numero} (${fmt(saldoDaCarteira(w.id))})</option>`;
      }).join('');
    }
  }

  // ---- Sino de notificações ----
  KPBell.init({ container: '#bell-mount', telefone: user.telefoneRaw, admin: false });

  // ---- Selo / banner de verificação ----
  async function carregarVerificacao() {
    try {
      const { verificacao } = await KPApi.obterVerificacao(user.telefoneRaw);
      const banner = $('#banner-verif');
      const titulo = $('#verif-titulo');
      const desc = $('#verif-desc');
      const cta = $('#verif-cta');
      const mpVerif = $('#mp-verif');

      if (verificacao.status === 'aprovado') {
        titulo.textContent = '✓ Conta verificada';
        desc.textContent = 'Os teus links de venda mostram o selo de vendedor verificado.';
        cta.classList.add('hidden');
        banner.classList.add('banner-verif-ok');
        if (mpVerif) mpVerif.textContent = 'Verificada';
      } else if (verificacao.status === 'pendente') {
        titulo.textContent = 'Verificacao em analise';
        desc.textContent = 'Vamos avisar-te assim que for revista.';
        cta.textContent = 'Ver estado';
        if (mpVerif) mpVerif.textContent = 'Em analise';
      } else if (verificacao.status === 'rejeitado') {
        titulo.textContent = 'Verificacao rejeitada';
        desc.textContent = verificacao.motivo || 'Tenta enviar documentos mais nitidos.';
        cta.textContent = 'Tentar novamente';
        if (mpVerif) mpVerif.textContent = 'Rejeitada';
      } else {
        if (mpVerif) mpVerif.textContent = 'Nao verificada';
      }
    } catch {
      /* silencioso */
    }
  }

  // ---- Troca de views (tabs) ----
  const views = { painel: '#view-painel', vendas: '#view-vendas', carteira: '#view-carteira', config: '#view-config' };
  function mudarView(nome) {
    $$('.nav-tabs button, .mobile-tabbar button[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === nome));
    Object.values(views).forEach((sel) => $(sel).classList.add('hidden'));
    $(views[nome]).classList.remove('hidden');
  }
  $$('.nav-tabs button[data-view], .mobile-tabbar button[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => mudarView(btn.dataset.view));
  });

  // ---- Carregar produtos ----
  async function carregarProdutos() {
    try {
      const { produtos: lista } = await KPApi.listarProdutos(user.telefoneRaw);
      produtos = lista || [];
    } catch (e) {
      produtos = [];
    }
    renderProdutos();
    renderMetricas();
  }

  function produtoIcone(tipo) {
    return { Ebook: 'E', Templates: 'T', 'Grupo privado': 'G', Videoaula: 'V' }[tipo] || 'P';
  }

  function tagClasse(status) {
    return { Ativo: 'ativo', Rascunho: 'rascunho', 'Em análise': 'analise' }[status] || 'rascunho';
  }

  function renderProdutos() {
    const busca = ($('#busca').value || '').toLowerCase();
    const fEstado = $('#filtro-estado').value;
    const fTipo = $('#filtro-tipo').value;

    const filtrados = produtos.filter((p) => {
      if (busca && !p.titulo.toLowerCase().includes(busca)) return false;
      if (fEstado && p.status !== fEstado) return false;
      if (fTipo && p.tipo !== fTipo) return false;
      return true;
    });

    $('#prod-count').textContent = produtos.length;
    const box = $('#lista-produtos');

    if (!filtrados.length) {
      box.innerHTML = `<div class="empty-box">Nenhum produto encontrado.<br /><span class="muted">Cria o teu primeiro produto para começar a vender.</span></div>`;
      return;
    }

    box.innerHTML = filtrados
      .map(
        (p) => `
      <div class="prod" data-id="${p._id}">
        <div class="prod-ic">${produtoIcone(p.tipo)}</div>
        <div class="prod-body">
          <h3>${escapeHtml(p.titulo)}</h3>
          <p>${p.tipo} · ${fmt(p.preco)} · ${p.vendas || 0} vendas · ${p.visualizacoes || 0} views</p>
        </div>
        <span class="tag ${tagClasse(p.status)}">${p.status}</span>
      </div>`
      )
      .join('');

    $$('.prod').forEach((el) => {
      el.addEventListener('click', () => {
        const p = produtos.find((x) => x._id === el.dataset.id);
        if (p) window.open(`/p.html?slug=${p.slug}`, '_blank');
      });
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  $('#busca').addEventListener('input', renderProdutos);
  ['#filtro-estado', '#filtro-tipo'].forEach((sel) => $(sel).addEventListener('change', renderProdutos));

  // ---- Métricas / vendas ----
  function dentroDoPeriodo(dataStr) {
    if (periodo === 'total') return true;
    const data = new Date(dataStr);
    const agora = new Date();
    const diffDias = (agora - data) / 86400000;
    if (periodo === 'hoje') return diffDias < 1;
    if (periodo === '7d') return diffDias < 7;
    if (periodo === '30d') return diffDias < 30;
    return true;
  }

  function renderMetricas() {
    const confirmados = pagamentos.filter((p) => p.status === 'success' && dentroDoPeriodo(p.criadoEm));
    const total = confirmados.reduce((acc, p) => acc + Number(p.preco || 0), 0);
    const views = produtos.reduce((acc, p) => acc + Number(p.visualizacoes || 0), 0);

    $('#m-total').textContent = fmt(total);
    $('#m-count').textContent = confirmados.length;

    // Saldo real (todas as carteiras somadas), vindo da API — não recalculado no cliente.
    const saldoTotalReal = Object.values(saldosPorCarteira).reduce((acc, s) => acc + (s.saldo || 0), 0);
    $('#s-disp').textContent = fmt(saldoTotalReal);
    $('#s-cont').textContent = fmt(total);
    $('#s-views').textContent = views;

    $('#c-disp').textContent = fmt(saldoTotalReal);
    $('#c-pend').textContent = fmt(pagamentos.filter((p) => p.status === 'pending').reduce((a, p) => a + Number(p.preco || 0), 0));
    $('#c-total').textContent = fmt(total);

    renderWalletCard();
  }

  $('#periods').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-p]');
    if (!btn) return;
    $$('#periods button').forEach((b) => b.classList.remove('on'));
    btn.classList.add('on');
    periodo = btn.dataset.p;
    renderMetricas();
  });

  // ---- Carregar vendas ----
  async function carregarVendas() {
    try {
      const { pagamentos: lista } = await KPApi.listarPagamentos();
      pagamentos = (lista || []).filter((p) => p.produtoId || p.origem === 'kalipay');
    } catch {
      pagamentos = [];
    }
    renderVendas();
    renderMetricas();
  }

  function renderVendas() {
    const box = $('#lista-vendas');
    if (!pagamentos.length) {
      box.innerHTML = `<div class="empty-box">Ainda não tens vendas.<br /><span class="muted">Partilha o link dos teus produtos para começar.</span></div>`;
      return;
    }
    box.innerHTML = pagamentos
      .map((p) => {
        const estado = p.status === 'success' ? 'pago' : 'pendente';
        const label = p.status === 'success' ? 'Pago' : p.status === 'failed' ? 'Falhou' : 'Pendente';
        return `
        <div class="sale glass">
          <div>
            <strong>${escapeHtml(p.pacote || 'Produto')}</strong>
            <div class="meta">${p.operadora || ''} · ${p.numero_pagador || p.numero || ''}</div>
          </div>
          <span class="tag ${estado}">${label}</span>
        </div>`;
      })
      .join('');
  }

  // ---- Levantamento ----
  $('#btn-levantar').addEventListener('click', async () => {
    const valor = Number($('#lev-valor').value);
    const carteiraId = $('#lev-carteira').value;
    const msg = $('#lev-msg');
    const btn = $('#btn-levantar');

    if (!carteiras.length) {
      msg.textContent = 'Liga uma carteira (M-Pesa/eMola) antes de levantar.';
      msg.style.color = 'var(--danger)';
      return;
    }
    if (!carteiraId) {
      msg.textContent = 'Escolhe qual carteira vai receber o levantamento.';
      msg.style.color = 'var(--danger)';
      return;
    }
    if (!valor || valor < 200) {
      msg.textContent = 'Valor mínimo de levantamento: 200 MZN.';
      msg.style.color = 'var(--danger)';
      return;
    }

    const saldoDisponivel = saldoDaCarteira(carteiraId);
    if (valor > saldoDisponivel) {
      msg.textContent = `Saldo insuficiente nesta carteira. Disponível: ${fmt(saldoDisponivel)}.`;
      msg.style.color = 'var(--danger)';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'A enviar...';
    try {
      await KPApi.solicitarLevantamento({ telefone: user.telefoneRaw, carteiraId, valor });
      msg.textContent = 'Pedido de levantamento enviado. A nossa equipa vai analisar em breve.';
      msg.style.color = 'var(--green)';
      $('#lev-valor').value = '';
      await carregarSaldos();
      renderWalletCard();
      renderMetricas();
    } catch (err) {
      msg.textContent = err.message || 'Erro ao enviar o pedido. Tenta novamente.';
      msg.style.color = 'var(--danger)';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Solicitar levantamento';
    }
  });

  // ---- Modais ----
  function abrirModal(id) {
    $(id).classList.remove('hidden');
  }
  function fecharModais() {
    $$('.overlay').forEach((o) => o.classList.add('hidden'));
  }
  $$('.overlay [data-close]').forEach((btn) => btn.addEventListener('click', fecharModais));
  $$('.overlay').forEach((ov) => ov.addEventListener('click', (e) => { if (e.target === ov) fecharModais(); }));

  $('#btn-perfil').addEventListener('click', () => {
    $('#mp-nome').textContent = user.nome || '—';
    $('#mp-tel').textContent = user.telefone || '—';
    $('#mp-tel2').textContent = user.telefone || '—';
    abrirModal('#modal-perfil');
  });
  $('#card-saldo').addEventListener('click', () => mudarView('carteira'));
  $('#card-views').addEventListener('click', () => abrirModal('#modal-views'));

  $('#btn-logout').addEventListener('click', () => KPAuth.logout());
  $('#cfg-sair').addEventListener('click', () => KPAuth.logout());
  $('#cfg-perfil').addEventListener('click', () => $('#btn-perfil').click());

  // ---- Init ----
  async function init() {
    await Promise.all([carregarCarteiras(), carregarSaldos()]);
    renderWalletCard();
    await Promise.all([carregarProdutos(), carregarVendas()]);
    carregarVerificacao();
  }
  init();
})();