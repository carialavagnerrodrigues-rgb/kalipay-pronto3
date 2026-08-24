/**
 * KaliPay — Admin (admin.html)
 * Verificação de conta (KYC), gestão de vendedores, levantamentos e mensagens.
 */
(function () {
  const user = KPAuth.require();
  if (!user) return;
  if (!user.isAdmin) {
    location.href = '/app.html';
    return;
  }

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const fmt = (n) => Number(n || 0).toLocaleString('pt-MZ') + ' MZN';

  let verificacoes = [];
  let usuarios = [];
  let levantamentos = [];

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function formatarData(d) {
    if (!d) return '—';
    try {
      return new Date(d).toLocaleString('pt-MZ', { dateStyle: 'short', timeStyle: 'short' });
    } catch {
      return '—';
    }
  }

  const statusLabel = { pendente: 'Pendente', aprovado: 'Aprovado', rejeitado: 'Rejeitado', nenhum: 'Sem pedido' };
  const statusClasse = { pendente: 'analise', aprovado: 'ativo', rejeitado: 'rascunho', nenhum: 'rascunho' };

  // ---- Nav topo ----
  $('#nav-nome').textContent = 'Admin';
  $('#nav-avatar').textContent = 'A';
  KPBell.init && KPBell.init({ container: '#bell-mount', telefone: user.telefoneRaw, admin: true });

  // ---- Troca de views (tabs) ----
  const views = {
    pendentes: '#view-pendentes',
    todas: '#view-todas',
    vendedores: '#view-vendedores',
    levantamentos: '#view-levantamentos',
    mensagens: '#view-mensagens',
  };
  function mudarView(nome) {
    $$('.nav-tabs button[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === nome));
    Object.values(views).forEach((sel) => { const el = $(sel); if (el) el.classList.add('hidden'); });
    const alvo = $(views[nome]);
    if (alvo) alvo.classList.remove('hidden');
    if (nome === 'vendedores') carregarUsuarios();
    if (nome === 'levantamentos') carregarLevantamentos();
  }
  $$('.nav-tabs button[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => mudarView(btn.dataset.view));
  });

  // ======================================================================
  // VERIFICAÇÃO DE CONTAS (KYC) — já existente
  // ======================================================================
  async function carregarVerificacoes() {
    const boxP = $('#lista-pendentes');
    const boxT = $('#lista-todas');
    boxP.innerHTML = '<p class="muted" style="font-size:.9rem;">A carregar…</p>';
    boxT.innerHTML = '<p class="muted" style="font-size:.9rem;">A carregar…</p>';
    try {
      const { verificacoes: lista } = await KPApi.listarVerificacoesAdmin();
      verificacoes = lista || [];
    } catch (e) {
      const msg = `<p class="err">Não foi possível carregar as verificações. ${escapeHtml(e.message || '')}</p>`;
      boxP.innerHTML = msg;
      boxT.innerHTML = msg;
      return;
    }
    renderListasVerificacao();
  }

  function cardVerificacao(v) {
    const status = v.status || 'pendente';
    return `
    <div class="row-card" style="align-items:flex-start;flex-wrap:wrap;gap:14px;" data-tel="${escapeHtml(v.telefone)}">
      <div style="display:flex;gap:14px;flex:1;min-width:220px;">
        <div style="display:flex;gap:8px;">
          <img src="${v.biImagem || ''}" alt="BI" class="kyc-thumb" data-zoom="${v.biImagem || ''}" style="width:70px;height:70px;object-fit:cover;border-radius:10px;cursor:pointer;background:#eee;" />
          <img src="${v.fotoImagem || ''}" alt="Foto" class="kyc-thumb" data-zoom="${v.fotoImagem || ''}" style="width:70px;height:70px;object-fit:cover;border-radius:10px;cursor:pointer;background:#eee;" />
        </div>
        <div>
          <strong>${escapeHtml(v.nome || 'Sem nome')}</strong>
          <div class="muted" style="font-size:.85rem;">+258 ${escapeHtml(v.telefone)}</div>
          <div class="muted" style="font-size:.8rem;margin-top:4px;">Enviado: ${formatarData(v.criadoEm)}</div>
          ${status === 'rejeitado' && v.motivo ? `<div class="muted" style="font-size:.8rem;margin-top:2px;">Motivo: ${escapeHtml(v.motivo)}</div>` : ''}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="tag ${statusClasse[status] || 'rascunho'}">${statusLabel[status] || status}</span>
        ${status === 'pendente' ? `
          <button type="button" class="btn btn-primary btn-pill btn-aprovar" style="padding:.4rem .9rem;font-size:.8rem;">Aprovar</button>
          <button type="button" class="btn btn-outline btn-pill btn-rejeitar" style="padding:.4rem .9rem;font-size:.8rem;">Rejeitar</button>
        ` : ''}
      </div>
    </div>`;
  }

  function renderListasVerificacao() {
    const pendentes = verificacoes.filter((v) => v.status === 'pendente');
    const boxP = $('#lista-pendentes');
    const boxT = $('#lista-todas');

    boxP.innerHTML = pendentes.length
      ? pendentes.map(cardVerificacao).join('')
      : '<div class="empty-box">Sem pedidos pendentes.<br /><span class="muted">Novos pedidos de verificação aparecem aqui.</span></div>';

    boxT.innerHTML = verificacoes.length
      ? verificacoes.map(cardVerificacao).join('')
      : '<div class="empty-box">Ainda não há pedidos de verificação.</div>';

    ligarAcoesVerificacao(boxP);
    ligarAcoesVerificacao(boxT);
  }

  function ligarAcoesVerificacao(box) {
    $$('.kyc-thumb', box).forEach((img) => {
      img.addEventListener('click', () => {
        const src = img.dataset.zoom;
        if (!src) return;
        $('#zoom-img').src = src;
        $('#modal-zoom').classList.remove('hidden');
      });
    });

    $$('.row-card', box).forEach((card) => {
      const tel = card.dataset.tel;

      const btnAprovar = card.querySelector('.btn-aprovar');
      if (btnAprovar) {
        btnAprovar.addEventListener('click', async () => {
          btnAprovar.disabled = true;
          btnAprovar.textContent = 'A aprovar...';
          try {
            await KPApi.aprovarVerificacao(tel);
            await carregarVerificacoes();
          } catch (e) {
            alert(e.message || 'Erro ao aprovar.');
            btnAprovar.disabled = false;
            btnAprovar.textContent = 'Aprovar';
          }
        });
      }

      const btnRejeitar = card.querySelector('.btn-rejeitar');
      if (btnRejeitar) {
        btnRejeitar.addEventListener('click', async () => {
          const motivo = prompt('Motivo da rejeição (visível ao vendedor):', 'Documentos ilegíveis, tenta novamente com fotos mais nítidas.');
          if (motivo === null) return;
          btnRejeitar.disabled = true;
          btnRejeitar.textContent = 'A rejeitar...';
          try {
            await KPApi.rejeitarVerificacao(tel, motivo);
            await carregarVerificacoes();
          } catch (e) {
            alert(e.message || 'Erro ao rejeitar.');
            btnRejeitar.disabled = false;
            btnRejeitar.textContent = 'Rejeitar';
          }
        });
      }
    });
  }

  // ======================================================================
  // VENDEDORES — listar, restringir, suspender, eliminar, reset de senha
  // ======================================================================
  async function carregarUsuarios() {
    const box = $('#lista-vendedores');
    box.innerHTML = '<p class="muted" style="font-size:.9rem;">A carregar…</p>';
    try {
      const { usuarios: lista } = await KPApi.listarUsuariosAdmin();
      usuarios = lista || [];
    } catch (e) {
      box.innerHTML = `<p class="err">Não foi possível carregar os vendedores. ${escapeHtml(e.message || '')}</p>`;
      return;
    }
    renderUsuarios();
  }

  function cardUsuario(u) {
    const restrito = u.restringido;
    const suspenso = u.suspenso;
    return `
    <div class="row-card" style="align-items:flex-start;flex-wrap:wrap;gap:14px;" data-tel="${escapeHtml(u.telefoneRaw)}">
      <div style="flex:1;min-width:220px;">
        <strong>${escapeHtml(u.nome || 'Sem nome')}</strong>
        <div class="muted" style="font-size:.85rem;">${escapeHtml(u.telefone || '+258 ' + u.telefoneRaw)}</div>
        <div class="muted" style="font-size:.8rem;margin-top:4px;">
          Comissão: <strong>${u.comissaoPercent}%</strong>
          ${restrito ? '<span class="tag rascunho" style="margin-left:6px;">Restringido</span>' : ''}
          ${suspenso ? '<span class="tag rascunho" style="margin-left:6px;background:#fee;">Suspenso</span>' : ''}
        </div>
        ${suspenso && u.suspensoMotivo ? `<div class="muted" style="font-size:.78rem;margin-top:2px;">Motivo: ${escapeHtml(u.suspensoMotivo)}</div>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${restrito
          ? `<button type="button" class="btn btn-outline btn-pill btn-remover-restricao" style="padding:.4rem .8rem;font-size:.78rem;">Remover restrição</button>`
          : `<button type="button" class="btn btn-outline btn-pill btn-restringir" style="padding:.4rem .8rem;font-size:.78rem;">Restringir</button>`
        }
        ${suspenso
          ? `<button type="button" class="btn btn-outline btn-pill btn-reativar" style="padding:.4rem .8rem;font-size:.78rem;">Reativar</button>`
          : `<button type="button" class="btn btn-outline btn-pill btn-suspender" style="padding:.4rem .8rem;font-size:.78rem;">Suspender</button>`
        }
        <button type="button" class="btn btn-outline btn-pill btn-reset-senha" style="padding:.4rem .8rem;font-size:.78rem;">Repor senha</button>
        <button type="button" class="btn btn-danger-outline btn-pill btn-eliminar" style="padding:.4rem .8rem;font-size:.78rem;">Eliminar</button>
      </div>
    </div>`;
  }

  function renderUsuarios() {
    const busca = ($('#busca-vendedor')?.value || '').toLowerCase();
    const filtrados = usuarios.filter((u) => {
      if (!busca) return true;
      return (u.nome || '').toLowerCase().includes(busca) || (u.telefoneRaw || '').includes(busca);
    });
    const box = $('#lista-vendedores');
    box.innerHTML = filtrados.length
      ? filtrados.map(cardUsuario).join('')
      : '<div class="empty-box">Nenhum vendedor encontrado.</div>';
    ligarAcoesUsuario(box);
  }

  function ligarAcoesUsuario(box) {
    $$('.row-card', box).forEach((card) => {
      const tel = card.dataset.tel;

      const btnRestringir = card.querySelector('.btn-restringir');
      if (btnRestringir) {
        btnRestringir.addEventListener('click', async () => {
          if (!confirm('Restringir esta conta? O vendedor passa a receber apenas 15% das vendas. A conta continua ativa normalmente.')) return;
          btnRestringir.disabled = true;
          try {
            await KPApi.restringirConta(tel);
            await carregarUsuarios();
          } catch (e) {
            alert(e.message || 'Erro ao restringir.');
            btnRestringir.disabled = false;
          }
        });
      }

      const btnRemoverRestricao = card.querySelector('.btn-remover-restricao');
      if (btnRemoverRestricao) {
        btnRemoverRestricao.addEventListener('click', async () => {
          if (!confirm('Remover a restrição desta conta? Volta a receber 85% das vendas.')) return;
          btnRemoverRestricao.disabled = true;
          try {
            await KPApi.removerRestricao(tel);
            await carregarUsuarios();
          } catch (e) {
            alert(e.message || 'Erro ao remover restrição.');
            btnRemoverRestricao.disabled = false;
          }
        });
      }

      const btnSuspender = card.querySelector('.btn-suspender');
      if (btnSuspender) {
        btnSuspender.addEventListener('click', async () => {
          const motivo = prompt('Motivo da suspensão (visível ao vendedor):', '');
          if (motivo === null) return;
          btnSuspender.disabled = true;
          try {
            await KPApi.suspenderConta(tel, motivo);
            await carregarUsuarios();
          } catch (e) {
            alert(e.message || 'Erro ao suspender.');
            btnSuspender.disabled = false;
          }
        });
      }

      const btnReativar = card.querySelector('.btn-reativar');
      if (btnReativar) {
        btnReativar.addEventListener('click', async () => {
          btnReativar.disabled = true;
          try {
            await KPApi.reativarConta(tel);
            await carregarUsuarios();
          } catch (e) {
            alert(e.message || 'Erro ao reativar.');
            btnReativar.disabled = false;
          }
        });
      }

      const btnResetSenha = card.querySelector('.btn-reset-senha');
      if (btnResetSenha) {
        btnResetSenha.addEventListener('click', async () => {
          if (!confirm('Gerar uma senha temporária para este vendedor? A senha atual deixa de funcionar.')) return;
          btnResetSenha.disabled = true;
          try {
            const { senhaTemporaria, telefone } = await KPApi.resetarSenha(tel);
            mostrarSenhaTemporaria(telefone, senhaTemporaria);
          } catch (e) {
            alert(e.message || 'Erro ao repor senha.');
          } finally {
            btnResetSenha.disabled = false;
          }
        });
      }

      const btnEliminar = card.querySelector('.btn-eliminar');
      if (btnEliminar) {
        btnEliminar.addEventListener('click', async () => {
          const confirmacao = prompt(`Isto elimina PERMANENTEMENTE a conta, produtos, vendas e saldo de +258 ${tel}. Esta ação não pode ser desfeita.\n\nEscreve ELIMINAR para confirmar:`);
          if (confirmacao !== 'ELIMINAR') return;
          btnEliminar.disabled = true;
          try {
            await KPApi.eliminarConta(tel);
            await carregarUsuarios();
          } catch (e) {
            alert(e.message || 'Erro ao eliminar.');
            btnEliminar.disabled = false;
          }
        });
      }
    });
  }

  // Modal com a senha temporária em texto simples, pronta a copiar e mandar por WhatsApp.
  function mostrarSenhaTemporaria(telefone, senha) {
    $('#reset-tel').textContent = '+258 ' + telefone;
    $('#reset-senha-valor').textContent = senha;
    const linkWhats = `https://wa.me/258${telefone}?text=${encodeURIComponent(
      `Olá! A tua senha temporária da KaliPay é: ${senha}\n\nEntra em kalipay.co.mz e vais ser pedido para criares uma nova senha.`
    )}`;
    $('#reset-whatsapp-link').href = linkWhats;
    $('#modal-reset-senha').classList.remove('hidden');
  }

  $('#btn-copiar-senha')?.addEventListener('click', async () => {
    const senha = $('#reset-senha-valor').textContent;
    try {
      await navigator.clipboard.writeText(senha);
      $('#btn-copiar-senha').textContent = 'Copiado ✓';
      setTimeout(() => { $('#btn-copiar-senha').textContent = 'Copiar senha'; }, 1800);
    } catch {
      alert('Não foi possível copiar automaticamente. Seleciona e copia manualmente: ' + senha);
    }
  });

  $('#busca-vendedor')?.addEventListener('input', renderUsuarios);

  // ======================================================================
  // LEVANTAMENTOS — aprovar / negar
  // ======================================================================
  async function carregarLevantamentos() {
    const box = $('#lista-levantamentos');
    box.innerHTML = '<p class="muted" style="font-size:.9rem;">A carregar…</p>';
    try {
      const { levantamentos: lista } = await KPApi.listarLevantamentosAdmin();
      levantamentos = lista || [];
    } catch (e) {
      box.innerHTML = `<p class="err">Não foi possível carregar os levantamentos. ${escapeHtml(e.message || '')}</p>`;
      return;
    }
    renderLevantamentos();
  }

  const levStatusLabel = { pendente: 'Pendente', pago: 'Pago', negado: 'Negado' };
  const levStatusClasse = { pendente: 'analise', pago: 'ativo', negado: 'rascunho' };

  function cardLevantamento(l) {
    const status = l.status || 'pendente';
    return `
    <div class="row-card" style="align-items:flex-start;flex-wrap:wrap;gap:14px;" data-id="${l._id}">
      <div style="flex:1;min-width:220px;">
        <strong>${fmt(l.valor)}</strong>
        <div class="muted" style="font-size:.85rem;">Vendedor: +258 ${escapeHtml(l.vendedorTelefone)}</div>
        <div class="muted" style="font-size:.8rem;margin-top:4px;">Solicitado: ${formatarData(l.criadoEm)}</div>
        ${status === 'negado' && l.motivo ? `<div class="muted" style="font-size:.8rem;margin-top:2px;">Motivo: ${escapeHtml(l.motivo)}</div>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="tag ${levStatusClasse[status] || 'rascunho'}">${levStatusLabel[status] || status}</span>
        ${status === 'pendente' ? `
          <button type="button" class="btn btn-primary btn-pill btn-aprovar-lev" style="padding:.4rem .9rem;font-size:.8rem;">Aprovar</button>
          <button type="button" class="btn btn-outline btn-pill btn-negar-lev" style="padding:.4rem .9rem;font-size:.8rem;">Negar</button>
        ` : ''}
      </div>
    </div>`;
  }

  function renderLevantamentos() {
    const box = $('#lista-levantamentos');
    box.innerHTML = levantamentos.length
      ? levantamentos.map(cardLevantamento).join('')
      : '<div class="empty-box">Ainda não há pedidos de levantamento.</div>';

    $$('.row-card', box).forEach((card) => {
      const id = card.dataset.id;

      const btnAprovar = card.querySelector('.btn-aprovar-lev');
      if (btnAprovar) {
        btnAprovar.addEventListener('click', async () => {
          if (!confirm('Confirmar que este levantamento foi pago ao vendedor?')) return;
          btnAprovar.disabled = true;
          try {
            await KPApi.aprovarLevantamento(id);
            await carregarLevantamentos();
          } catch (e) {
            alert(e.message || 'Erro ao aprovar.');
            btnAprovar.disabled = false;
          }
        });
      }

      const btnNegar = card.querySelector('.btn-negar-lev');
      if (btnNegar) {
        btnNegar.addEventListener('click', async () => {
          const motivo = prompt('Motivo da recusa (visível ao vendedor):', '');
          if (motivo === null) return;
          btnNegar.disabled = true;
          try {
            await KPApi.negarLevantamento(id, motivo);
            await carregarLevantamentos();
          } catch (e) {
            alert(e.message || 'Erro ao negar.');
            btnNegar.disabled = false;
          }
        });
      }
    });
  }

  // ======================================================================
  // MENSAGENS — notificação interna + link WhatsApp
  // ======================================================================
  $('#form-mensagem')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alvo = $('#msg-destino').value.trim();
    const titulo = $('#msg-titulo').value.trim() || 'Mensagem da KaliPay';
    const texto = $('#msg-texto').value.trim();
    const feedback = $('#msg-feedback');
    const btn = $('#btn-enviar-msg');

    feedback.classList.add('hidden');
    if (!texto) {
      feedback.textContent = 'Escreve uma mensagem.';
      feedback.classList.remove('hidden');
      return;
    }

    const telefoneAlvo = alvo === 'todos' ? '' : alvo.replace(/\D/g, '').slice(-9);
    if (alvo !== 'todos' && !telefoneAlvo) {
      feedback.textContent = 'Indica um número válido ou escolhe "Todos".';
      feedback.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'A enviar...';
    try {
      await KPApi.enviarMensagem(telefoneAlvo || undefined, titulo, texto);
      feedback.textContent = 'Notificação enviada com sucesso.';
      feedback.style.color = 'var(--green)';
      feedback.classList.remove('hidden');
      $('#msg-texto').value = '';

      if (telefoneAlvo) {
        const linkWhats = `https://wa.me/258${telefoneAlvo}?text=${encodeURIComponent(texto)}`;
        $('#msg-whatsapp-wrap').classList.remove('hidden');
        $('#msg-whatsapp-link').href = linkWhats;
      } else {
        $('#msg-whatsapp-wrap').classList.add('hidden');
      }
    } catch (err) {
      feedback.textContent = err.message || 'Erro ao enviar.';
      feedback.style.color = 'var(--danger)';
      feedback.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar';
    }
  });

  // ---- Modal zoom / genérico ----
  function fecharModais() {
    $$('.overlay').forEach((o) => o.classList.add('hidden'));
  }
  $$('.overlay [data-close]').forEach((btn) => btn.addEventListener('click', fecharModais));
  $$('.overlay').forEach((ov) => ov.addEventListener('click', (e) => { if (e.target === ov) fecharModais(); }));

  // ---- Logout ----
  $('#btn-sair').addEventListener('click', () => {
    if (confirm('Sair da conta de administrador?')) KPAuth.logout();
  });

  carregarVerificacoes();
})();
