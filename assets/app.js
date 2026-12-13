// Página de login e consentimento do conector icloud-mcp.
// Segurança: sessão só na memória (nada em cookies ou localStorage), texto sempre via textContent,
// destino do redirecionamento conferido antes de sair, e a página se recusa a rodar dentro de um frame.
"use strict";

(() => {
  // Não roda dentro de frames (proteção contra clickjacking, já que o GitHub Pages não permite cabeçalhos).
  if (window.top !== window.self) {
    try {
      window.top.location.replace(window.location.href);
    } catch {
      // bloqueado pelo navegador: a página continua invisível
    }
    return;
  }
  document.documentElement.classList.add("visivel");

  const SUPABASE_URL = "https://wzayzeudlbaningjnrqi.supabase.co";
  const CHAVE_PUBLICA = "sb_publishable_P6_1dYy30IiKBwnNOfY1qA_LOVIiq0l";
  const DOMINIOS_CLAUDE = ["claude.ai", "claude.com"];

  const $ = (id) => document.getElementById(id);
  const mensagem = $("mensagem");
  const telas = ["form-login", "sec-cadastro", "form-codigo", "sec-consentimento"];

  function mostrar(...ids) {
    for (const t of telas) $(t).hidden = !ids.includes(t);
  }
  function avisar(texto, erro = false) {
    mensagem.textContent = texto;
    mensagem.classList.toggle("erro", erro);
  }

  const memoria = new Map();
  const armazenamento = {
    getItem: (k) => (memoria.has(k) ? memoria.get(k) : null),
    setItem: (k, v) => memoria.set(k, v),
    removeItem: (k) => memoria.delete(k),
  };
  const sb = window.supabase.createClient(SUPABASE_URL, CHAVE_PUBLICA, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: armazenamento,
    },
  });

  const idAutorizacao = new URLSearchParams(window.location.search).get("authorization_id") ?? "";
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(idAutorizacao)) {
    mostrar();
    avisar("Pedido de autorização inválido ou ausente. Volte ao Claude e conecte o iCloud de novo.", true);
    return;
  }

  /** Só deixa sair para o Claude (HTTPS) ou para um app local no seu próprio computador (loopback). */
  function destinoPermitido(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (u.protocol === "https:" && DOMINIOS_CLAUDE.some((d) => host === d || host.endsWith(`.${d}`))) return true;
    if (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(host)) return true;
    return false;
  }

  async function sairPara(url) {
    await sb.auth.signOut({ scope: "local" }).catch(() => {});
    memoria.clear();
    window.location.replace(url);
  }

  let fatorId = null;

  async function depoisDoLogin() {
    const { data: nivel, error: e1 } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (e1) throw e1;
    if (nivel.currentLevel === "aal2") return consentimento();

    const { data: fatores, error: e2 } = await sb.auth.mfa.listFactors();
    if (e2) throw e2;
    const verificado = (fatores.totp ?? []).find((f) => f.status === "verified");
    if (verificado) {
      fatorId = verificado.id;
      mostrar("form-codigo");
      avisar("Digite o código de 6 dígitos do seu app autenticador.");
      $("codigo").focus();
      return;
    }
    // Primeiro acesso: limpa cadastros incompletos e cadastra o TOTP.
    for (const f of fatores.all ?? []) {
      if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
    }
    const { data: novo, error: e3 } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "icloud-mcp" });
    if (e3) throw e3;
    fatorId = novo.id;
    $("qr").src = novo.totp.qr_code;
    $("segredo").textContent = novo.totp.secret;
    mostrar("sec-cadastro", "form-codigo");
    avisar("Primeiro acesso: leia o QR code no app autenticador (ou digite a chave) e confirme com o código.");
  }

  async function consentimento() {
    const { data, error } = await sb.auth.oauth.getAuthorizationDetails(idAutorizacao);
    if (error || !data) {
      avisar("Este pedido de autorização expirou ou não existe. Volte ao Claude e tente de novo.", true);
      mostrar();
      return;
    }
    if (!("authorization_id" in data) && data.redirect_url) {
      if (!destinoPermitido(data.redirect_url)) {
        avisar("Destino de retorno não reconhecido. Por segurança, nada foi liberado.", true);
        mostrar();
        return;
      }
      avisar("Acesso já autorizado antes. Voltando ao Claude…");
      return sairPara(data.redirect_url);
    }
    const destino = data.redirect_uri ?? "";
    $("cliente").textContent = data.client?.name || "Um aplicativo";
    let host = "(desconhecido)";
    try {
      host = new URL(destino).host;
    } catch {
      // mantém "desconhecido"
    }
    $("destino").textContent = host;
    $("escopos").textContent = data.scope?.trim() || "acesso padrão";
    const confiavel = destinoPermitido(destino);
    $("alerta").hidden = confiavel;
    $("permitir").disabled = !confiavel;
    mostrar("sec-consentimento");
    avisar(confiavel ? "Confira e decida." : "Atenção: este pedido não vem do Claude. Só é possível negar.", !confiavel);
  }

  async function decidir(permitir) {
    $("permitir").disabled = true;
    $("negar").disabled = true;
    const fn = permitir ? sb.auth.oauth.approveAuthorization : sb.auth.oauth.denyAuthorization;
    const { data, error } = await fn.call(sb.auth.oauth, idAutorizacao, { skipBrowserRedirect: true });
    if (error || !data?.redirect_url || !destinoPermitido(data.redirect_url)) {
      avisar("Não foi possível concluir. Volte ao Claude e tente de novo.", true);
      return;
    }
    avisar(permitir ? "Autorizado. Voltando ao Claude…" : "Acesso negado. Voltando…");
    await sairPara(data.redirect_url);
  }

  $("form-login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const botao = $("entrar");
    botao.disabled = true;
    avisar("Entrando…");
    const email = $("email").value.trim();
    const senha = $("senha").value;
    $("senha").value = "";
    try {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) {
        avisar("E-mail ou senha incorretos, ou muitas tentativas. Aguarde um pouco e tente de novo.", true);
        return;
      }
      await depoisDoLogin();
    } catch {
      avisar("Algo deu errado. Recarregue a página e tente de novo.", true);
    } finally {
      botao.disabled = false;
    }
  });

  $("form-codigo").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const codigo = $("codigo").value.replace(/\D/g, "");
    $("codigo").value = "";
    if (codigo.length !== 6 || !fatorId) {
      avisar("O código tem 6 dígitos.", true);
      return;
    }
    $("confirmar").disabled = true;
    try {
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: fatorId, code: codigo });
      if (error) {
        avisar("Código incorreto ou expirado. Use o código atual do app.", true);
        return;
      }
      $("qr").removeAttribute("src");
      $("segredo").textContent = "";
      await consentimento();
    } catch {
      avisar("Algo deu errado. Recarregue a página e tente de novo.", true);
    } finally {
      $("confirmar").disabled = false;
    }
  });

  $("permitir").addEventListener("click", () => decidir(true));
  $("negar").addEventListener("click", () => decidir(false));

  mostrar("form-login");
  avisar("Entre com a sua conta do conector para continuar.");
  $("email").focus();
})();
