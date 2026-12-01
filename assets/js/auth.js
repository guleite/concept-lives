/* Concept Lives — tela de entrada (login, cadastro, recuperar senha) */
(function () {
  "use strict";
  var API = window.ConceptAPI;
  var U = window.ConceptUI;
  var cfg = window.CONCEPT_CONFIG || {};
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  API.captureUTM();
  U.$("#ano").textContent = new Date().getFullYear();
  U.$("#link-privacidade").href = U.safeUrl((cfg.marca && cfg.marca.politicaPrivacidade) || "#");
  U.demoBadge();

  /* ---------- Textos editados no painel (Ajustes) ---------- */
  var textos = U.$$("[data-cfg]").map(function (el) { return { el: el, chave: el.dataset.cfg, padrao: el.textContent }; });
  function aplicaTextos(c) {
    textos.forEach(function (t) {
      var v = String((c && c[t.chave]) || "").trim() || t.padrao;
      // destaque curto não quebra no meio
      t.el.textContent = t.chave === "entrada_destaque" && v.length <= 16 ? v.replace(/ /g, " ") : v;
    });
    if (c && /^https?:\/\//i.test(c.politica_url || "")) U.$("#link-privacidade").href = c.politica_url;
  }
  // Aplica na hora o que ficou guardado da última visita e depois confere no banco.
  try { aplicaTextos(JSON.parse(localStorage.getItem("cl_cfg"))); } catch (e) { /* sem cópia guardada */ }
  API.getConfig().then(function (c) {
    aplicaTextos(c);
    localStorage.setItem("cl_cfg", JSON.stringify(c));
  }).catch(function (e) { console.warn("[textos] usando os padrões:", e.message || e); });

  /* ---------- Animação de fundo ---------- */
  var wrap = U.$("#card-wrap");
  function cardCenter() {
    var r = wrap.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  var bg = window.ConceptBG.start(U.$("#bg"), { emitter: cardCenter });
  function syncVignette() {
    var c = cardCenter();
    var v = U.$("#vignette");
    v.style.setProperty("--vx", ((c.x / window.innerWidth) * 100).toFixed(1) + "%");
    v.style.setProperty("--vy", ((c.y / window.innerHeight) * 100).toFixed(1) + "%");
  }
  syncVignette();
  window.addEventListener("resize", syncVignette);
  window.addEventListener("scroll", syncVignette, { passive: true });

  window.ConceptBG.bubbles(U.$("#bubbles"), [
    "Estratégia", "Tráfego pago", "Branding", "Redes sociais", "Design", "Sites que convertem",
    "Resultados", "Planejamento", "Leads", "ROAS", "Conteúdo", "Brasília · DF", "Bora crescer!",
    "Ao vivo agora", "Que aula!", "Material liberado", "Dúvida respondida", "Inteligência de mercado",
    "Criatividade", "Tecnologia", "Oportunidades", "Performance",
  ], {
    every: 3000, max: 5,
    // No desktop os balões sobem atrás do cartão (e ficam desfocados pelo vidro), longe do texto.
    zone: function () {
      if (window.innerWidth < 960) return Math.random() * 88 + 2;
      return Math.random() < 0.12 ? Math.random() * 2 : 50 + Math.random() * 44;
    },
  });

  /* ---------- Troca entre Entrar / Criar conta / Recuperar ---------- */
  var COPY = {
    login: ["Bem-vindo de volta", "Entre para assistir à aula."],
    signup: ["Crie sua conta", "Leva menos de um minuto e é gratuito."],
    reset: ["Recuperar senha", "Enviamos um link para você criar uma nova senha."],
    newpass: ["Crie uma nova senha", "Depois é só entrar na aula."],
  };
  var ORDER = { login: 0, signup: 1, reset: 2, newpass: 3 };
  var current = "login";

  function show(view, focus) {
    if (!COPY[view]) return;
    var tabs = U.$("#tabs");
    var prev = U.$("#form-" + current);
    var from = ORDER[view] >= ORDER[current] ? "14px" : "-14px";
    // leva o e-mail digitado para o próximo formulário
    var typed = prev && prev.elements.email ? prev.elements.email.value : "";
    current = view;
    tabs.dataset.active = view;
    tabs.hidden = view === "newpass";
    U.$$(".tab").forEach(function (t) { t.setAttribute("aria-selected", String(t.dataset.go === view)); });
    U.$("#card-title").textContent = COPY[view][0];
    U.$("#card-sub").textContent = COPY[view][1];
    ["login", "signup", "reset", "newpass"].forEach(function (v) {
      var f = U.$("#form-" + v);
      var on = v === view;
      f.hidden = !on;
      if (on) {
        f.style.setProperty("--from", from);
        f.classList.remove("is-in");
        void f.offsetWidth;
        f.classList.add("is-in");
        if (typed && f.elements.email && !f.elements.email.value) f.elements.email.value = typed;
      }
    });
    if (focus !== false) {
      var first = U.$("#form-" + view + " .input");
      if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 80);
      bg.pulse(null, null, 0.7);
    }
  }

  U.$$("[data-go]").forEach(function (b) {
    b.addEventListener("click", function () { show(b.dataset.go); });
  });

  var isRecovery = /type=recovery/.test(location.hash);
  show(isRecovery ? "newpass" : /cadastro|signup/.test(location.hash) ? "signup" : "login", false);
  API.onAuth(function (ev) { if (ev === "PASSWORD_RECOVERY") show("newpass"); });

  // Quem já está conectado vai direto para a aula.
  if (!isRecovery) {
    API.getSession().then(function (s) { if (s) location.replace(U.carryParams("live.html")); });
  }

  /* ---------- Utilidades do formulário ---------- */
  var EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.7-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  U.$$(".eye").forEach(function (b) {
    b.innerHTML = EYE_OPEN;
    b.addEventListener("click", function () {
      var inp = document.getElementById(b.dataset.eye);
      var show = inp.type === "password";
      inp.type = show ? "text" : "password";
      b.innerHTML = show ? EYE_OFF : EYE_OPEN;
      b.setAttribute("aria-label", show ? "Esconder senha" : "Mostrar senha");
    });
  });

  function maskPhone(v) {
    var d = v.replace(/\D/g, "");
    if (d.length > 11 && d.indexOf("55") === 0) d = d.slice(2);
    d = d.slice(0, 11);
    if (!d.length) return "";
    if (d.length <= 2) return "(" + d;
    if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }
  var whats = U.$("#su-whats");
  whats.addEventListener("input", function () { whats.value = maskPhone(whats.value); });

  function setMsg(form, text, kind) {
    var p = form.querySelector(".form-msg");
    if (!text) { p.hidden = true; return; }
    p.textContent = text;
    p.className = "form-msg" + (kind ? " form-msg--" + kind : "");
    p.hidden = false;
  }
  function invalid(form, input, text) {
    U.$$(".input", form).forEach(function (i) { i.removeAttribute("aria-invalid"); });
    if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
    setMsg(form, text);
    return false;
  }
  function busy(form, on, label) {
    var b = form.querySelector('button[type="submit"]');
    var lab = b.querySelector(".btn__label");
    b.disabled = on;
    b.classList.toggle("is-busy", on);
    if (on) {
      b.dataset.label = lab.textContent;
      lab.textContent = label || "Aguarde...";
      b.insertAdjacentHTML("afterbegin", '<span class="spinner" aria-hidden="true"></span>');
    } else {
      lab.textContent = b.dataset.label || lab.textContent;
      var sp = b.querySelector(".spinner");
      if (sp) sp.remove();
    }
  }

  function go(fromEl) {
    var warp = U.$("#warp");
    var r = fromEl.getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    warp.style.setProperty("--wx", x + "px");
    warp.style.setProperty("--wy", y + "px");
    bg.pulse(x, y, 1.6);
    try { sessionStorage.setItem("cl_warp", "1"); } catch (e) {}
    requestAnimationFrame(function () { warp.classList.add("is-on"); });
    setTimeout(function () { location.href = U.carryParams("live.html"); }, 720);
  }

  // Ao voltar pelo botão "voltar" do navegador, a página pode vir da memória
  // ainda coberta de amarelo: recolhe a transição.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) U.$("#warp").classList.remove("is-on");
  });

  /* ---------- ENTRAR ---------- */
  U.$("#form-login").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = this, el = f.elements;
    setMsg(f);
    var email = el.email.value.trim().toLowerCase();
    var senha = el.senha.value;
    if (!EMAIL.test(email)) return invalid(f, el.email, "Digite um e-mail válido.");
    if (senha.length < 6) return invalid(f, el.senha, "A senha tem pelo menos 6 caracteres.");
    busy(f, true, "Entrando...");
    try {
      await API.signIn({ email: email, senha: senha });
      go(f.querySelector('button[type="submit"]'));
    } catch (err) {
      busy(f, false);
      setMsg(f, API.mensagemErro(err));
    }
  });

  /* ---------- CRIAR CONTA ---------- */
  U.$("#form-signup").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = this, el = f.elements;
    setMsg(f);
    var nome = el.nome.value.trim().replace(/\s+/g, " ");
    var email = el.email.value.trim().toLowerCase();
    var digits = el.whatsapp.value.replace(/\D/g, "");
    var empresa = el.empresa.value.trim();
    var senha = el.senha.value;
    if (nome.length < 3) return invalid(f, el.nome, "Digite seu nome.");
    if (!EMAIL.test(email)) return invalid(f, el.email, "Digite um e-mail válido.");
    if (digits.length < 10 || digits.length > 11) return invalid(f, el.whatsapp, "Digite o WhatsApp com DDD, ex.: (61) 99999-9999.");
    if (senha.length < 6) return invalid(f, el.senha, "A senha precisa ter pelo menos 6 caracteres.");
    if (!el.consentimento.checked) return invalid(f, null, "Para continuar, marque a caixa de consentimento.");
    if (el.website.value) return; // robô

    busy(f, true, "Criando sua conta...");
    try {
      var r = await API.signUp({
        nome: nome, email: email, whatsapp: "+55" + digits, empresa: empresa,
        senha: senha, consentimento: true,
      });
      if (r.needsConfirmation) {
        busy(f, false);
        setMsg(f, "Quase lá! Enviamos um link de confirmação para " + email + ". Abra o e-mail para liberar seu acesso à aula.", "ok");
        return;
      }
      go(f.querySelector('button[type="submit"]'));
    } catch (err) {
      busy(f, false);
      setMsg(f, API.mensagemErro(err));
    }
  });

  /* ---------- RECUPERAR SENHA ---------- */
  U.$("#form-reset").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = this, el = f.elements;
    setMsg(f);
    var email = el.email.value.trim().toLowerCase();
    if (!EMAIL.test(email)) return invalid(f, el.email, "Digite um e-mail válido.");
    busy(f, true, "Enviando...");
    try {
      await API.resetPassword(email);
      setMsg(f, "Se este e-mail tiver cadastro, o link chega em instantes. Confira também a caixa de spam.", "ok");
    } catch (err) {
      setMsg(f, API.mensagemErro(err));
    }
    busy(f, false);
  });

  /* ---------- NOVA SENHA ---------- */
  U.$("#form-newpass").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = this, el = f.elements;
    setMsg(f);
    if (el.senha.value.length < 6) return invalid(f, el.senha, "A senha precisa ter pelo menos 6 caracteres.");
    busy(f, true, "Salvando...");
    try {
      await API.updatePassword(el.senha.value);
      history.replaceState(null, "", location.pathname + location.search);
      go(f.querySelector('button[type="submit"]'));
    } catch (err) {
      busy(f, false);
      setMsg(f, API.mensagemErro(err));
    }
  });
})();
