/**
 * KaliPay — Wizard "Criar produto" (criar.html)
 * Upload de ficheiros obrigatorio para todos os tipos de produto.
 * A capa agora é enviada diretamente como imagem (upload), sem precisar de link.
 */
(function () {
  const user = KPAuth.require();
  if (!user) return;

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const TOTAL_STEPS = 7;
  const MAX_CAPA_BYTES = 4_500_000; // ~4.5MB antes de virar base64 (dá margem para o limite de 6MB no backend)

  const estado = {
    step: 1,
    tipo: 'Ebook',
    titulo: '',
    descricao: '',
    preco: 1500,
    ficheiros: [],      // nomes dos ficheiros para exibir
    ficheiroFiles: [],  // File objects reais
    linkGrupo: '',       // link de convite (só para tipo "Grupo privado")
    capa: '',           // agora guarda a imagem em base64 (data:image/...)
    previews: [],
    carteiraId: '',
    contexto: '',
    produtoCriado: null,
  };

  let carteirasDisponiveis = []; // carregadas do backend (nunca de localStorage)

  // ---- Dots ----
  function renderDots() {
    $('#dots').innerHTML = Array.from({ length: TOTAL_STEPS })
      .map((_, i) => `<span class="dot ${i + 1 === estado.step ? 'on' : ''}"></span>`)
      .join('');
  }

  function irParaStep(n) {
    estado.step = n;
    $$('.step-pane').forEach((p) => p.classList.add('hidden'));
    $(`.step-pane[data-step="${n}"]`).classList.remove('hidden');
    renderDots();

    const bar = $('#wiz-bar');
    if (n === TOTAL_STEPS) {
      bar.classList.add('hidden');
    } else {
      bar.classList.remove('hidden');
      $('#btn-back').style.visibility = n === 1 ? 'hidden' : 'visible';
      $('#btn-next').textContent = n === 6 ? 'Enviar para validação' : 'Próximo';
    }

    if (n === 5) renderCarteiras();
    if (n === 6) atualizarResumo();
  }

  // ---- Step 1: tipo ----
  const hints = {
    Ebook: 'Venda livros digitais, manuais e guias em PDF. Pode adicionar até 5 ficheiros.',
    Templates: 'Modelos prontos em PDF, Word, Excel, PowerPoint, Figma ou imagem.',
    'Grupo privado': 'Venda acesso a grupos pagos no WhatsApp, Telegram ou outra comunidade.',
    Videoaula: 'Tutoriais e aulas MP4 com envio automático depois do pagamento.',
  };
  function isGrupoPrivado() {
    return estado.tipo === 'Grupo privado';
  }

  function atualizarVarianteStep3() {
    const ehGrupo = isGrupoPrivado();
    $('#step3-ficheiro').classList.toggle('hidden', ehGrupo);
    $('#step3-grupo').classList.toggle('hidden', !ehGrupo);
  }

  $('#tipos').addEventListener('click', (e) => {
    const btn = e.target.closest('.type-card');
    if (!btn) return;
    $$('.type-card').forEach((b) => b.classList.remove('on'));
    btn.classList.add('on');
    estado.tipo = btn.dataset.tipo;
    $('#hint-text').textContent = hints[estado.tipo] || '';
    atualizarVarianteStep3();
  });

  // ---- Step 2: dados ----
  $('#titulo').addEventListener('input', (e) => {
    estado.titulo = e.target.value;
    $('#c-titulo').textContent = e.target.value.length;
  });
  $('#descricao').addEventListener('input', (e) => {
    estado.descricao = e.target.value;
    $('#c-desc').textContent = e.target.value.length;
  });
  $('#preco').addEventListener('input', (e) => {
    estado.preco = Number(e.target.value);
  });

  // ---- Step 3: upload de ficheiros ----
  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function renderFicheirosList() {
    const list = $('#file-list');
    const zone = $('#drop-zone');
    const chk = $('#chk-file');

    if (!estado.ficheiroFiles.length) {
      list.innerHTML = '';
      zone.classList.remove('has-file');
      chk.className = 'bad';
      chk.textContent = 'FALTA — Adicionar pelo menos 1 ficheiro (obrigatório)';
    } else {
      zone.classList.add('has-file');
      chk.className = 'ok';
      chk.textContent = estado.ficheiroFiles.length + ' ficheiro(s) adicionado(s)';
      list.innerHTML = estado.ficheiroFiles.map((f, i) => `
        <div class="file-item">
          <span class="fname">${i + 1}. ${escapeHtml(f.name)}</span>
          <span class="fsize">${formatBytes(f.size)}</span>
        </div>
      `).join('');
    }
  }

  const fileInput = $('#file-input');
  fileInput.addEventListener('change', () => {
    const newFiles = Array.from(fileInput.files);
    // merge, max 5
    newFiles.forEach((f) => {
      if (estado.ficheiroFiles.length < 5 && !estado.ficheiroFiles.find(x => x.name === f.name)) {
        estado.ficheiroFiles.push(f);
        estado.ficheiros.push(f.name);
      }
    });
    renderFicheirosList();
    fileInput.value = '';
  });

  // Drag-and-drop
  const dropZone = $('#drop-zone');
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.style.borderColor = 'var(--blue)'; });
  dropZone.addEventListener('dragleave', () => { dropZone.style.borderColor = ''; });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.style.borderColor = '';
    const files = Array.from(e.dataTransfer.files);
    files.forEach((f) => {
      if (estado.ficheiroFiles.length < 5 && !estado.ficheiroFiles.find(x => x.name === f.name)) {
        estado.ficheiroFiles.push(f);
        estado.ficheiros.push(f.name);
      }
    });
    renderFicheirosList();
  });

  // ---- Step 3 (variante B): link de convite do grupo privado ----
  function renderLinkGrupoUi() {
    const chk = $('#chk-link-grupo');
    if (!chk) return;
    if (estado.linkGrupo && LINK_HTTPS_REGEX.test(estado.linkGrupo)) {
      chk.className = 'ok';
      chk.textContent = 'Link de convite adicionado';
    } else {
      chk.className = 'bad';
      chk.textContent = 'FALTA — Adicionar o link de convite (obrigatório)';
    }
  }

  const LINK_HTTPS_REGEX = /^https:\/\//i;
  const linkGrupoInput = $('#link-grupo');
  if (linkGrupoInput) {
    linkGrupoInput.addEventListener('input', (e) => {
      estado.linkGrupo = e.target.value.trim();
      renderLinkGrupoUi();
    });
  }

  // ---- Step 4: capa (agora upload de imagem, NÃO precisa de link) ----
  // HTML esperado no lugar do antigo <input id="capa" type="text" ...>:
  //   <div id="capa-drop" class="drop-zone">
  //     <input type="file" id="capa-input" accept="image/*" hidden />
  //     <img id="capa-preview" class="hidden" alt="Pré-visualização da capa" />
  //     <span id="capa-placeholder">Clica ou arrasta uma imagem para a capa</span>
  //   </div>
  //   <p id="chk-capa" class="bad">FALTA — Adicionar capa obrigatória</p>
  function lerImagemComoBase64(file) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Escolhe um ficheiro de imagem (JPG, PNG, WEBP...).'));
        return;
      }
      if (file.size > MAX_CAPA_BYTES) {
        reject(new Error('Imagem demasiado grande. Escolhe uma foto até ~4MB.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      reader.readAsDataURL(file);
    });
  }

  function atualizarUiCapa() {
    const chk = $('#chk-capa');
    const preview = $('#capa-preview');
    const placeholder = $('#capa-placeholder');
    if (!chk) return;
    if (estado.capa) {
      chk.className = 'ok';
      chk.textContent = 'Capa adicionada';
      if (preview) { preview.src = estado.capa; preview.classList.remove('hidden'); }
      if (placeholder) placeholder.classList.add('hidden');
    } else {
      chk.className = 'bad';
      chk.textContent = 'FALTA — Adicionar capa obrigatória';
      if (preview) preview.classList.add('hidden');
      if (placeholder) placeholder.classList.remove('hidden');
    }
  }

  async function handleCapaFile(file) {
    if (!file) return;
    try {
      estado.capa = await lerImagemComoBase64(file);
      atualizarUiCapa();
    } catch (err) {
      alert(err.message);
    }
  }

  const capaInput = $('#capa-input');
  if (capaInput) {
    capaInput.addEventListener('change', () => handleCapaFile(capaInput.files[0]));
  }
  const capaDrop = $('#capa-drop');
  if (capaDrop) {
    capaDrop.addEventListener('click', () => capaInput && capaInput.click());
    capaDrop.addEventListener('dragover', (e) => { e.preventDefault(); capaDrop.style.borderColor = 'var(--blue)'; });
    capaDrop.addEventListener('dragleave', () => { capaDrop.style.borderColor = ''; });
    capaDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      capaDrop.style.borderColor = '';
      handleCapaFile(e.dataTransfer.files[0]);
    });
  }

  const previewInput = $('#preview');
  if (previewInput) {
    previewInput.addEventListener('input', (e) => {
      const v = e.target.value.trim();
      estado.previews = v ? [v] : [];
    });
  }

  // ---- Step 5: carteira de destino (carregada de verdade do backend) ----
  async function carregarCarteirasDisponiveis() {
    try {
      const { carteiras } = await KPApi.listarCarteiras(user.telefoneRaw);
      carteirasDisponiveis = carteiras || [];
    } catch {
      carteirasDisponiveis = [];
    }
  }

  function getWallets() {
    return carteirasDisponiveis;
  }

  async function renderCarteiras() {
    const box = $('#lista-carteiras-produto');
    const chk = $('#chk-carteira');
    box.innerHTML = '<p class="muted" style="font-size:.9rem;">A carregar carteiras…</p>';
    await carregarCarteirasDisponiveis();
    const wallets = getWallets();

    if (!wallets.length) {
      box.innerHTML = '<div class="empty-box">Ainda não ligaste nenhuma carteira.<br /><span class="muted">Vais precisar de ligar uma para publicar produtos.</span></div><a class="btn btn-primary btn-pill" href="/carteira.html" target="_blank" style="margin-top:12px;display:inline-block;">Ligar carteira</a>';
      chk.className = 'bad';
      chk.textContent = 'FALTA — Liga uma carteira antes de continuar';
      return;
    }

    // Se a carteira selecionada anteriormente já não existir (ex: foi removida), limpa a seleção.
    if (estado.carteiraId && !wallets.find((w) => w.id === estado.carteiraId)) {
      estado.carteiraId = '';
    }

    box.innerHTML = wallets.map((w) => {
      const isMpesa = w.metodo === 'mpesa';
      const logo = isMpesa ? '/assets/mpesa.jpg' : '/assets/emola.png';
      const nomeMetodo = isMpesa ? 'M-Pesa' : 'eMola';
      const selecionada = estado.carteiraId === w.id;
      return `
      <div class="wallet-card ${selecionada ? 'on' : ''}" data-carteira="${w.id}" style="cursor:pointer;">
        <img src="${logo}" alt="${nomeMetodo}" />
        <div>
          <strong>${escapeHtml(w.apelido || nomeMetodo)}</strong>
          <p class="muted" style="font-size:.88rem;margin-top:2px;">+258 ${w.numero} · ${w.titular || ''}</p>
        </div>
      </div>`;
    }).join('');

    $$('.wallet-card[data-carteira]').forEach((el) => {
      el.addEventListener('click', () => {
        estado.carteiraId = el.dataset.carteira;
        renderCarteiras();
      });
    });

    if (estado.carteiraId) {
      chk.className = 'ok';
      chk.textContent = 'Carteira de destino escolhida';
    } else {
      chk.className = 'bad';
      chk.textContent = 'FALTA — Escolher a carteira de destino';
    }
  }


  $('#contexto').addEventListener('input', (e) => {
    estado.contexto = e.target.value;
    $('#c-ctx').textContent = e.target.value.length;
  });
  function atualizarResumo() {
    $('#r-titulo').textContent = estado.titulo || 'Sem título';
    $('#r-meta').textContent = `${estado.tipo} · ${Number(estado.preco).toLocaleString('pt-MZ')} MZN`;
    if (isGrupoPrivado()) {
      $('#r-ficheiros').textContent = estado.linkGrupo
        ? 'Entrega por link de convite: ' + estado.linkGrupo
        : 'Sem link de convite';
    } else {
      $('#r-ficheiros').textContent = estado.ficheiroFiles.length
        ? estado.ficheiroFiles.length + ' ficheiro(s): ' + estado.ficheiroFiles.map(f => f.name).join(', ')
        : 'Sem ficheiros';
    }
    const carteira = getWallets().find((w) => w.id === estado.carteiraId);
    if (carteira) {
      const nomeMetodo = carteira.metodo === 'mpesa' ? 'M-Pesa' : 'eMola';
      $('#r-carteira').textContent = `Recebe em: ${carteira.apelido || nomeMetodo} (+258 ${carteira.numero})`;
    } else {
      $('#r-carteira').textContent = 'Recebe em: —';
    }
  }

  // ---- Validacao por step ----
  function validarStep(n) {
    if (n === 2) {
      if (!estado.titulo.trim()) return 'Indica um título para o produto.';
      if (!estado.preco || estado.preco < 20) return 'O preço mínimo é 20 MZN.';
      if (estado.preco > 45000) return 'O preço máximo é 45 000 MZN.';
    }
    if (n === 3) {
      if (isGrupoPrivado()) {
        if (!estado.linkGrupo || !LINK_HTTPS_REGEX.test(estado.linkGrupo)) {
          return 'Indica o link de convite do grupo (tem de começar por https://).';
        }
      } else if (!estado.ficheiroFiles.length) {
        return 'Faz upload de pelo menos 1 ficheiro. O ficheiro é obrigatório para publicar o produto.';
      }
    }
    if (n === 4) {
      if (!estado.capa) return 'A capa é obrigatória — clica para escolher uma imagem.';
    }
    if (n === 5) {
      if (!estado.carteiraId) return 'Escolhe qual carteira vai receber o dinheiro deste produto.';
    }
    return null;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---- Navegacao ----
  $('#btn-back').addEventListener('click', () => {
    if (estado.step > 1) irParaStep(estado.step - 1);
  });

  $('#btn-next').addEventListener('click', async () => {
    const erro = validarStep(estado.step);
    if (erro) return alert(erro);

    if (estado.step === 6) {
      await enviarProduto();
      return;
    }
    if (estado.step < TOTAL_STEPS) irParaStep(estado.step + 1);
  });

  async function enviarProduto() {
    const btn = $('#btn-next');
    btn.disabled = true;
    btn.textContent = 'A enviar...';

    // Double-check ficheiro OU link de grupo, consoante o tipo
    if (isGrupoPrivado()) {
      if (!estado.linkGrupo || !LINK_HTTPS_REGEX.test(estado.linkGrupo)) {
        alert('É obrigatório indicar o link de convite do grupo (https://).');
        btn.disabled = false;
        btn.textContent = 'Enviar para validação';
        return;
      }
    } else if (!estado.ficheiroFiles.length) {
      alert('É obrigatório fazer upload de pelo menos 1 ficheiro.');
      btn.disabled = false;
      btn.textContent = 'Enviar para validação';
      return;
    }
    // Double-check carteira
    if (!estado.carteiraId) {
      alert('É obrigatório escolher a carteira de destino.');
      btn.disabled = false;
      btn.textContent = 'Enviar para validação';
      return;
    }

    try {
      const { produto } = await KPApi.criarProduto({
        titulo: estado.titulo.trim(),
        descricao: estado.descricao.trim(),
        tipo: estado.tipo,
        preco: estado.preco,
        ficheiros: isGrupoPrivado() ? [] : estado.ficheiros,
        linkGrupo: isGrupoPrivado() ? estado.linkGrupo : '',
        capa: estado.capa,
        previews: estado.previews,
        carteiraId: estado.carteiraId,
        status: 'Ativo',
        vendedorNome: user.nome,
        vendedorTelefone: user.telefoneRaw,
      });
      estado.produtoCriado = produto;

      const link = `${location.origin}/p.html?slug=${produto.slug}`;
      $('#link-final').value = link;
      $('#btn-wa').href = `https://wa.me/?text=${encodeURIComponent('Confere o meu produto: ' + link)}`;
      $('#btn-ver').href = link;
      irParaStep(7);
    } catch (e) {
      alert(e.message || 'Erro ao criar produto. Tenta novamente.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar para validação';
    }
  }

  $('#btn-copy').addEventListener('click', () => {
    $('#link-final').select();
    document.execCommand('copy');
    $('#btn-copy').textContent = 'Copiado!';
    setTimeout(() => ($('#btn-copy').textContent = 'Copiar'), 1500);
  });

  // ---- Init ----
  renderFicheirosList();
  renderLinkGrupoUi();
  atualizarUiCapa();
  atualizarVarianteStep3();
  irParaStep(1);
})();