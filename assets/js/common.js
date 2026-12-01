/* Concept Lives — utilidades compartilhadas (carregado no <head>) */
(function () {
  "use strict";
  var U = {};

  U.$ = function (sel, root) { return (root || document).querySelector(sel); };
  U.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  U.initials = function (nome) {
    var p = String(nome || "?").trim().split(/\s+/).filter(Boolean);
    if (!p.length) return "?";
    return ((p[0][0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  };

  U.firstName = function (nome) { return String(nome || "").trim().split(/\s+/)[0] || ""; };

  U.fmtTime = function (iso) {
    try { return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; }
  };

  U.fmtDate = function (iso) {
    try {
      return new Date(iso).toLocaleString("pt-BR", { weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  };

  // Aceita o ID (11 caracteres) ou qualquer link do YouTube (watch, youtu.be, live, embed, shorts).
  U.youtubeId = function (v) {
    v = String(v || "").trim();
    if (/^[\w-]{11}$/.test(v)) return v;
    var m = v.match(/(?:v=|youtu\.be\/|embed\/|live\/|shorts\/)([\w-]{11})/);
    return m ? m[1] : "";
  };

  // Só deixa passar links http(s) ou caminhos relativos (evita "javascript:").
  U.safeUrl = function (u) {
    u = String(u || "").trim();
    if (/^https?:\/\//i.test(u) || /^[\w./-][\w./%?=&#-]*$/.test(u)) return u;
    return "#";
  };

  U.toast = function (texto, tipo, ms) {
    var box = U.$(".toasts");
    if (!box) {
      box = document.createElement("div");
      box.className = "toasts";
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
    }
    // Com uma janela aberta, o aviso precisa ficar dentro dela para aparecer por cima.
    var host = U.$("dialog[open]") || document.body;
    if (box.parentNode !== host) host.appendChild(box);
    var t = document.createElement("div");
    t.className = "toast" + (tipo ? " toast--" + tipo : "");
    var i = document.createElement("span");
    i.className = "toast__icon";
    i.textContent = tipo === "err" ? "!" : "✓";
    var s = document.createElement("span");
    s.textContent = texto;
    t.appendChild(i);
    t.appendChild(s);
    box.appendChild(t);
    setTimeout(function () {
      t.classList.add("is-out");
      setTimeout(function () { t.remove(); }, 320);
    }, ms || 4200);
  };

  U.demoBadge = function () {
    if (!window.ConceptAPI || window.ConceptAPI.mode !== "demo") return;
    var b = document.createElement("div");
    b.className = "demo-badge";
    b.title = "Dados salvos só neste navegador. Para ligar o banco de dados, preencha o Supabase em assets/js/config.js.";
    b.innerHTML = "<strong>Modo demonstração</strong><span>sem banco de dados</span>";
    document.body.appendChild(b);
  };

  // Leva os parâmetros ?aula= e UTMs de uma página para a outra.
  U.carryParams = function (href) {
    var cur = new URLSearchParams(location.search);
    var keep = new URLSearchParams();
    ["aula", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(function (k) {
      if (cur.get(k)) keep.set(k, cur.get(k));
    });
    var q = keep.toString();
    return href + (q ? "?" + q : "");
  };

  window.ConceptUI = U;
})();
