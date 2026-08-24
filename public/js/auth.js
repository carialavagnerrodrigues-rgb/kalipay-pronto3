/**
 * KPAuth — sessão do utilizador no browser (frontend)
 * Fala com /api/auth (backend). Guarda o utilizador em localStorage.
 *
 * Interface usada pelo resto do site:
 *   KPAuth.login({ telefoneRaw, senha })    -> Promise<user>
 *   KPAuth.register({ nome, telefoneRaw, email, senha }) -> Promise<user>
 *   KPAuth.trocarSenha({ telefoneRaw, senhaAtual, novaSenha }) -> Promise<void>
 *   KPAuth.require()                        -> user | redireciona p/ /entrar.html
 *   KPAuth.get()                            -> user | null (não redireciona)
 *   KPAuth.logout()                         -> limpa sessão e redireciona p/ /entrar.html
 *   KPAuth.isAdminPhone(telefone9)          -> boolean
 */
(function () {
  const STORAGE_KEY = 'kalipay_user';
  const TOKEN_KEY = 'kalipay_token';
  // Mesmo valor por omissão usado no backend (/api/auth.js) quando
  // ADMIN_PHONE não está definido nas env vars. Serve só para dar feedback
  // rápido no formulário de registo — a validação real é sempre no servidor.
  const ADMIN_PHONE_FALLBACK = '840777366';

  async function req(path, body) {
    const res = await fetch('/api/' + path.replace(/^\/+/, ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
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

  function salvarSessao(user, token) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
      if (token) localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* localStorage indisponível (modo privado, etc.) — sessão não persiste */
    }
  }

  function lerSessao() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function limparSessao() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* nada a fazer */
    }
  }

  const KPAuth = {
    async login({ telefoneRaw, senha }) {
      const data = await req('auth', { action: 'login', telefoneRaw, senha });
      salvarSessao(data.user, data.token);
      return data.user;
    },

    async register({ nome, telefoneRaw, email, senha }) {
      const data = await req('auth', { action: 'register', nome, telefoneRaw, email, senha });
      salvarSessao(data.user, data.token);
      return data.user;
    },

    async trocarSenha({ telefoneRaw, senhaAtual, novaSenha }) {
      await req('auth', { action: 'trocar-senha', telefoneRaw, senhaAtual, novaSenha });
      // Atualiza a sessão local para já não pedir troca de senha novamente.
      const user = lerSessao();
      if (user) {
        user.precisaTrocarSenha = false;
        salvarSessao(user);
      }
    },

    get() {
      return lerSessao();
    },

    getToken() {
      try {
        return localStorage.getItem(TOKEN_KEY) || null;
      } catch {
        return null;
      }
    },

    require() {
      const user = lerSessao();
      if (!user) {
        location.href = '/entrar.html';
        return null;
      }
      return user;
    },

    logout() {
      limparSessao();
      location.href = '/entrar.html';
    },

    isAdminPhone(telefone9) {
      const tel = String(telefone9 || '').replace(/\D/g, '').slice(-9);
      return tel === ADMIN_PHONE_FALLBACK;
    },
  };

  window.KPAuth = KPAuth;
})();
