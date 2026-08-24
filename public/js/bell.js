/**
 * KPBell — sino de notificações (dropdown), reutilizável em app.html / admin.html.
 * Uso: KPBell.init({ container: '#bell-mount', telefone, admin });
 */
(function () {
  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function tempoRelativo(dataStr) {
    if (!dataStr) return '';
    const data = new Date(dataStr);
    if (isNaN(data)) return '';
    const diffMs = Date.now() - data.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'agora mesmo';
    if (diffMin < 60) return `há ${diffMin} min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `há ${diffH}h`;
    const diffD = Math.floor(diffH / 24);
    return `há ${diffD}d`;
  }

  const BELL_SVG = `
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" width="20" height="20" aria-hidden="true">
      <path d="M12 3.5C9.51 3.5 7.5 5.51 7.5 8v3.28c0 .58-.2 1.14-.57 1.59l-1.2 1.46A1.6 1.6 0 0 0 7 16.9h10a1.6 1.6 0 0 0 1.27-2.57l-1.2-1.46a2.6 2.6 0 0 1-.57-1.59V8c0-2.49-2.01-4.5-4.5-4.5Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M9.8 19.5a2.3 2.3 0 0 0 4.4 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  function init({ container, telefone, admin = false }) {
    const mount = document.querySelector(container);
    if (!mount) return;

    let notificacoes = [];
    let aberto = false;

    mount.innerHTML = `
      <div class="bell-wrap">
        <button type="button" class="bell-btn neu-btn" id="kp-bell-btn" aria-label="Notificações">
          ${BELL_SVG}
          <span class="bell-dot hidden" id="kp-bell-dot"></span>
        </button>
        <div class="bell-panel neu hidden" id="kp-bell-panel">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 6px 10px;">
            <strong style="font-size:.92rem;">Notificações</strong>
            <button type="button" id="kp-bell-marcar-todas" class="muted" style="font-size:.78rem;font-weight:800;background:none;">Marcar todas como lidas</button>
          </div>
          <div id="kp-bell-lista"></div>
        </div>
      </div>
    `;

    const btn = mount.querySelector('#kp-bell-btn');
    const dot = mount.querySelector('#kp-bell-dot');
    const panel = mount.querySelector('#kp-bell-panel');
    const lista = mount.querySelector('#kp-bell-lista');
    const btnMarcarTodas = mount.querySelector('#kp-bell-marcar-todas');

    function render() {
      const naoLidas = notificacoes.filter((n) => !n.lida).length;
      dot.classList.toggle('hidden', naoLidas === 0);

      if (!notificacoes.length) {
        lista.innerHTML = '<div class="bell-empty">Sem notificações por agora.</div>';
        return;
      }

      lista.innerHTML = notificacoes
        .map(
          (n) => `
        <div class="bell-item" data-id="${n._id}" style="cursor:pointer;${n.lida ? '' : 'background:rgba(249,115,22,.08);'}">
          <div class="t">${escapeHtml(n.titulo)}</div>
          <div class="d">${escapeHtml(n.descricao || '')}</div>
          <div class="when">${tempoRelativo(n.criadoEm)}</div>
        </div>`
        )
        .join('');

      lista.querySelectorAll('.bell-item').forEach((el) => {
        el.addEventListener('click', async () => {
          const id = el.dataset.id;
          try {
            await KPApi.marcarNotificacaoLida(id);
            const n = notificacoes.find((x) => String(x._id) === String(id));
            if (n) n.lida = true;
            render();
          } catch {
            /* silencioso */
          }
        });
      });
    }

    async function carregar() {
      try {
        const resp = admin ? await KPApi.listarNotificacoesAdmin() : await KPApi.listarNotificacoes(telefone);
        notificacoes = resp.notificacoes || [];
        render();
      } catch {
        notificacoes = [];
        render();
      }
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      aberto = !aberto;
      panel.classList.toggle('hidden', !aberto);
      if (aberto) carregar();
    });

    document.addEventListener('click', (e) => {
      if (!aberto) return;
      if (!mount.contains(e.target)) {
        aberto = false;
        panel.classList.add('hidden');
      }
    });

    btnMarcarTodas.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await KPApi.marcarTodasLidas(telefone, admin);
        notificacoes = notificacoes.map((n) => ({ ...n, lida: true }));
        render();
      } catch {
        /* silencioso */
      }
    });

    carregar();
    // Atualiza discretamente a cada 45s para refletir novas notificações.
    setInterval(carregar, 45000);
  }

  window.KPBell = { init };
})();