/* Concept Lives — telas do painel administrativo */
(async function () {
  "use strict";
  var API = window.ConceptAPI, A = API.admin, U = window.ConceptUI, $ = U.$;
  var view = $("#view"), dlg = $("#dlg");
  var me = null, limpar = null, sujo = false, rota = 0;

  /* ---------- Montagem de tela (tudo como texto: nada vindo do público vira HTML) ---------- */
  function h(tag, attrs) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v; // só ícones fixos deste arquivo
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (k in e && k !== "list" && typeof v !== "string") e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(e, x); });
    else e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  function svg(d) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  }
  var I = {
    up: svg('<path d="M12 19V5m-6 6 6-6 6 6"/>'), down: svg('<path d="M12 5v14m-6-6 6 6 6-6"/>'),
    edit: svg('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/>'), trash: svg('<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/>'),
    open: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  };
  function icone(qual, rotulo, fn, off) {
    return h("button", { class: "ico", type: "button", "aria-label": rotulo, title: rotulo, html: I[qual], onclick: fn, disabled: !!off });
  }
  function botao(texto, tipo, fn, extra) {
    return h("button", Object.assign({ class: "btn" + (tipo ? " btn--" + tipo : ""), type: "button", onclick: fn }, extra || {}), texto);
  }
  function campo(rotulo, input, dica) {
    var id = input.id || (input.id = "f" + Math.random().toString(36).slice(2, 8));
    return h("div", { class: "field" }, h("label", { for: id }, rotulo), input, dica ? (dica.nodeType ? dica : h("p", { class: "field__hint" }, dica)) : null);
  }
  function entrada(attrs) { return h("input", Object.assign({ class: "input", type: "text" }, attrs)); }
  function chave(texto, ligado, fn, extra) {
    var inp = h("input", Object.assign({ type: "checkbox", role: "switch", checked: !!ligado, onchange: function () { fn && fn(inp.checked, inp); } }, extra || {}));
    var l = h("label", { class: "sw" }, inp, h("i", {}), texto ? h("span", {}, texto) : null);
    l.input = inp;
    return l;
  }
  function segmento(nome, opcoes, valor, fn) {
    return h("div", { class: "seg", role: "radiogroup" }, opcoes.map(function (o) {
      return h("label", {}, h("input", { type: "radio", name: nome, value: o[0], checked: o[0] === valor, onchange: function () { fn && fn(o[0]); } }), h("span", {}, o[1]));
    }));
  }

  /* ---------- Textos e datas ---------- */
  var SIT = { agendada: "Agendada", ao_vivo: "Ao vivo", encerrada: "Encerrada" };
  function situacao(l) {
    return h("span", { class: "st st--" + l.status }, h("span", { class: "dot" + (l.status === "ao_vivo" ? "" : l.status === "agendada" ? " dot--y" : " dot--off") }), SIT[l.status]);
  }
  function quando(iso) {
    if (!iso) return "Sem data";
    return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(" de ", " ").replace(" de ", " ").replace(".", "");
  }
  function dia(iso) { return iso ? new Date(iso).toLocaleDateString("pt-BR") : ""; }
  function plural(n, um, varios) { return n + " " + (Number(n) === 1 ? um : varios); }
  function paraCampoData(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function linkLive(l) { return new URL("live.html?aula=" + encodeURIComponent(l.slug), location.href.split("#")[0]).href; }
  function soDigitos(s) { return String(s || "").replace(/\D/g, ""); }
  function fone(s) {
    var d = soDigitos(s);
    if (d.length > 11 && d.indexOf("55") === 0) d = d.slice(2);
    return d.length === 11 ? "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7) : d.length === 10 ? "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6) : s || "";
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); U.toast("Link copiado."); }
    catch (e) { U.toast("Copie o link: " + texto, "y", 9000); }
  }
  function falha(e) { console.error(e); U.toast(API.mensagemErro(e), "err", 6000); }
  // Executa uma ação com o botão travado, para não salvar duas vezes.
  async function com(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { falha(e); } finally { if (btn) btn.disabled = false; }
  }

  /* ---------- Planilha (CSV que abre direto no Excel) ---------- */
  function csv(nome, colunas, linhas) {
    var cel = function (v) {
      v = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // impede que um texto vire fórmula no Excel
      return '"' + v.replace(/"/g, '""') + '"';
    };
    var txt = [colunas.map(function (c) { return cel(c[0]); }).join(";")]
      .concat(linhas.map(function (l) { return colunas.map(function (c) { return cel(c[1](l)); }).join(";"); })).join("\r\n");
    var a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + txt], { type: "text/csv;charset=utf-8" })), download: nome + ".csv" });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /* ---------- Janelas ---------- */
  function abrir() {
    var c = arguments;
    dlg.textContent = "";
    for (var i = 0; i < c.length; i++) add(dlg, c[i]);
    if (!dlg.open) dlg.showModal();
  }
  var aoFechar = null;
  function fechar() {
    var f = aoFechar;
    aoFechar = null;
    if (dlg.open) dlg.close();
    if (f) f();
  }
  dlg.addEventListener("click", function (e) { if (e.target === dlg) fechar(); });
  dlg.addEventListener("cancel", function (e) { e.preventDefault(); fechar(); }); // tecla Esc
  function confirmar(titulo, texto, rotulo, perigo) {
    return new Promise(function (ok) {
      var sim = false;
      abrir(h("h2", {}, titulo), h("p", {}, texto),
        h("div", { class: "dlg__end" }, botao("Cancelar", "ghost", fechar), botao(rotulo, perigo ? "danger" : "", function () { sim = true; fechar(); })));
      aoFechar = function () { ok(sim); };
    });
  }

  /* ---------- Situação da live ---------- */
  function entrarAoVivo(l, depois) {
    var link = entrada({ type: "url", value: l.youtube_id || "", placeholder: "https://youtube.com/live/..." });
    var ir = h("button", { class: "btn", type: "submit" }, "Entrar ao vivo");
    var f = h("form", { class: "form", novalidate: true, onsubmit: async function (e) {
      e.preventDefault();
      if (!U.youtubeId(link.value)) { link.setAttribute("aria-invalid", "true"); link.focus(); return U.toast("Cole o link da transmissão no YouTube.", "err"); }
      var r = await com(ir, function () { return A.saveLive({ id: l.id, slug: l.slug, youtube_id: link.value.trim(), status: "ao_vivo", chat_aberto: true, ativa: true }); });
      if (r) { fechar(); U.toast("Você está ao vivo."); depois(r); }
    } }, campo("Link da transmissão no YouTube", link), h("div", { class: "dlg__end" }, botao("Cancelar", "ghost", fechar), ir));
    abrir(h("h2", {}, "Entrar ao vivo"), h("p", {}, "O vídeo aparece na hora para quem está na página e o chat abre."), f);
  }
  async function encerrar(l, depois) {
    if (!(await confirmar("Encerrar a live?", "O chat fecha. O vídeo e os materiais continuam disponíveis.", "Encerrar"))) return;
    try { var r = await A.saveLive({ id: l.id, slug: l.slug, status: "encerrada", chat_aberto: false }); U.toast("Live encerrada."); depois(r); } catch (e) { falha(e); }
  }
  function acaoPrincipal(l, depois, sm) {
    if (l.status === "agendada") return botao("Entrar ao vivo", sm ? "sm" : "", function () { entrarAoVivo(l, depois); });
    if (l.status === "ao_vivo") return botao("Encerrar", "ghost" + (sm ? " btn--sm" : ""), function () { encerrar(l, depois); });
    return null;
  }

  /* ======================================================================
     LIVES
     ====================================================================== */
  async function telaLives() {
    var lives = await A.listLives();
    return function () {
      add(view, h("div", { class: "head" }, h("h1", {}, "Lives"), h("a", { class: "btn", href: "#/lives/nova" }, "Nova live")));
      if (!lives.length) return add(view, h("div", { class: "empty" }, h("p", {}, "Nenhuma live cadastrada ainda."), h("a", { class: "btn btn--ghost", href: "#/lives/nova" }, "Cadastrar a primeira")));
      add(view, h("ul", { class: "list" }, lives.map(function (l) {
        return h("li", { class: "row row--live" },
          situacao(l),
          h("div", {},
            h("a", { class: "row__title", href: "#/lives/" + l.id + "/dados" }, l.titulo),
            h("span", { class: "row__meta" }, [quando(l.inicio_em), plural(l.pessoas, "pessoa", "pessoas"), plural(l.materiais, "material", "materiais"), l.ativa ? null : "oculta"].filter(Boolean).join(" · "))),
          h("div", { class: "row__actions" }, acaoPrincipal(l, carregar, true), h("a", { class: "btn btn--ghost btn--sm", href: "#/lives/" + l.id + "/dados" }, "Abrir")));
      })));
    };
  }

  function formLive(l) {
    var novo = !l.id, slugManual = !novo;
    var t = entrada({ value: l.titulo || "", maxLength: 120, required: true });
    var s = entrada({ value: l.slug || "", maxLength: 60 });
    var dicaSlug = h("p", { class: "field__hint" });
    var d = h("textarea", { class: "input", maxLength: 600, rows: 3 });
    d.value = l.descricao || "";
    var p = entrada({ value: l.professor || "", maxLength: 80 });
    var y = entrada({ type: "url", value: l.youtube_id || "", placeholder: "https://youtube.com/live/..." });
    var q = entrada({ type: "datetime-local", value: paraCampoData(l.inicio_em) });
    var chat = chave("Chat aberto", l.chat_aberto !== false);
    var vis = chave("Visível no site", l.ativa !== false);
    var status = l.status || "agendada";
    var salvar = h("button", { class: "btn", type: "submit" }, novo ? "Cadastrar live" : "Salvar alterações");

    function mostraSlug() { dicaSlug.textContent = linkLive({ slug: A.slugify(s.value) || "sua-live" }); }
    t.addEventListener("input", function () { if (!slugManual) { s.value = A.slugify(t.value); mostraSlug(); } });
    s.addEventListener("input", function () { slugManual = true; mostraSlug(); });
    s.addEventListener("blur", function () { s.value = A.slugify(s.value); mostraSlug(); });
    mostraSlug();

    var f = h("form", { class: "form", novalidate: true, oninput: function () { sujo = true; }, onsubmit: async function (e) {
      e.preventDefault();
      [t, y].forEach(function (i) { i.removeAttribute("aria-invalid"); });
      var erro = function (i, m) { i.setAttribute("aria-invalid", "true"); i.focus(); U.toast(m, "err"); };
      if (t.value.trim().length < 3) return erro(t, "Digite o título da live.");
      if (y.value.trim() && !U.youtubeId(y.value)) return erro(y, "Este link do YouTube não é válido. Use o link da transmissão.");
      if (status === "ao_vivo" && !y.value.trim()) return erro(y, "Para ficar ao vivo, cole o link da transmissão.");
      var slug = A.slugify(s.value) || A.slugify(t.value);
      if (!slug) return erro(s, "Digite o link da live.");
      var r = await com(salvar, function () {
        return A.saveLive({
          id: l.id, titulo: t.value.trim(), slug: slug, descricao: d.value.trim() || null, professor: p.value.trim() || null,
          youtube_id: y.value.trim() || null, inicio_em: q.value ? new Date(q.value).toISOString() : null,
          status: status, chat_aberto: chat.input.checked, ativa: vis.input.checked,
        });
      });
      if (!r) return;
      sujo = false;
      U.toast(novo ? "Live cadastrada." : "Alterações salvas.");
      if (novo) location.hash = "#/lives/" + r.id + "/materiais"; else carregar();
    } },
      campo("Título", t),
      campo("Descrição", d),
      h("div", { class: "form__row" }, campo("Data e hora", q), campo("Quem apresenta", p)),
      campo("Transmissão no YouTube", y, "Pode ficar em branco até a transmissão existir."),
      campo("Link da live", s, dicaSlug),
      h("div", { class: "field" }, h("span", { class: "field__label" }, "Situação"), segmento("sit", [["agendada", "Agendada"], ["ao_vivo", "Ao vivo"], ["encerrada", "Encerrada"]], status, function (v) { status = v; })),
      chat, vis,
      h("div", { class: "form__end" }, salvar, novo ? h("a", { class: "btn btn--ghost", href: "#/lives" }, "Cancelar") : null));
    return f;
  }

  async function telaNova() {
    return function () {
      add(view, h("a", { class: "back", href: "#/lives" }, "← Lives"));
      add(view, h("div", { class: "head" }, h("h1", {}, "Nova live")));
      add(view, formLive({}));
      $(".input", view).focus();
    };
  }

  async function telaLive(id, aba) {
    var l = (await A.listLives()).filter(function (x) { return String(x.id) === id; })[0];
    if (!l) return function () { add(view, h("div", { class: "empty" }, h("p", {}, "Esta live não existe mais."), h("a", { class: "btn btn--ghost", href: "#/lives" }, "Ver todas"))); };
    var corpo = await ({ dados: abaDados, materiais: abaMateriais, chat: abaChat, presenca: abaPresenca }[aba] || abaDados)(l);
    return function () {
      add(view, h("a", { class: "back", href: "#/lives" }, "← Lives"));
      add(view, h("div", { class: "head" },
        h("div", {}, h("h1", {}, l.titulo), h("p", { class: "head__sub" }, situacao(l))),
        h("div", { class: "head__actions" },
          botao("Copiar link", "ghost", function () { copiar(linkLive(l)); }),
          h("a", { class: "btn btn--ghost", href: linkLive(l), target: "_blank", rel: "noopener" }, "Ver página"),
          acaoPrincipal(l, carregar))));
      add(view, h("nav", { class: "subtabs", "aria-label": "Live" }, [["dados", "Dados"], ["materiais", "Materiais"], ["chat", "Chat"], ["presenca", "Presença"]].map(function (x) {
        return h("a", { href: "#/lives/" + l.id + "/" + x[0], "aria-current": x[0] === aba ? "page" : null }, x[1]);
      })));
      corpo();
    };
  }

  async function abaDados(l) {
    return function () {
      add(view, formLive(l));
      add(view, h("div", { class: "danger-zone" }, h("span", {}, "Excluir apaga também os materiais, o chat e a presença."), botao("Excluir live", "danger", async function () {
        if (!(await confirmar("Excluir esta live?", "“" + l.titulo + "” será apagada com materiais, chat e presença. Não dá para desfazer. Para só tirar do site, desligue “Visível no site”.", "Excluir", true))) return;
        try { await A.deleteLive(l.id); sujo = false; U.toast("Live excluída."); location.hash = "#/lives"; } catch (e) { falha(e); }
      })));
    };
  }

  /* ---------- Materiais ---------- */
  async function abaMateriais(l) {
    var itens = await A.listMateriais(l.id);
    return function () {
      var caixa = h("div", {});
      add(view, caixa);
      desenha();

      async function recarrega() { itens = await A.listMateriais(l.id); if (caixa.isConnected) desenha(); }
      async function mover(i, para) {
        var nova = itens.slice();
        nova.splice(para, 0, nova.splice(i, 1)[0]);
        try {
          for (var k = 0; k < nova.length; k++) if (nova[k].ordem !== k + 1) await A.setMaterial(nova[k], { ordem: k + 1 });
        } catch (e) { falha(e); }
        await recarrega();
      }
      function desenha() {
        caixa.textContent = "";
        add(caixa, h("div", { class: "mod__bar" },
          h("span", { class: "row__meta" }, "Ao ligar “Liberado”, o material aparece na hora para quem está assistindo."),
          botao("Adicionar material", "", function () { janelaMaterial(l, null, itens.length, recarrega); })));
        if (!itens.length) return add(caixa, h("div", { class: "empty" }, h("p", {}, "Nenhum material nesta live.")));
        add(caixa, h("ul", { class: "list" }, itens.map(function (m, i) {
          return h("li", { class: "row row--mat" },
            h("div", {}, h("span", { class: "row__title" }, m.titulo), h("span", { class: "row__meta" }, [m.tipo, m.tamanho, m.arquivo_path ? null : "link"].filter(Boolean).join(" · "))),
            chave("Liberado", m.liberado, async function (v, inp) {
              inp.disabled = true;
              try { await A.setMaterial(m, { liberado: v }); m.liberado = v; U.toast(v ? "Material liberado." : "Material recolhido."); }
              catch (e) { inp.checked = !v; falha(e); }
              inp.disabled = false;
            }, { "aria-label": "Liberar " + m.titulo }),
            h("div", { class: "row__actions" },
              h("span", { class: "ord" }, icone("up", "Subir " + m.titulo, function () { mover(i, i - 1); }, i === 0), icone("down", "Descer " + m.titulo, function () { mover(i, i + 1); }, i === itens.length - 1)),
              icone("open", "Abrir " + m.titulo, async function () {
                var aba = window.open("", "_blank");
                try { var u = await API.urlMaterial(m); if (aba) { aba.opener = null; aba.location.href = /^blob:/.test(u) ? u : new URL(U.safeUrl(u), location.href).href; } }
                catch (e) { if (aba) aba.close(); falha(e); }
              }),
              icone("edit", "Editar " + m.titulo, function () { janelaMaterial(l, m, itens.length, recarrega); }),
              icone("trash", "Excluir " + m.titulo, async function () {
                if (!(await confirmar("Excluir este material?", "“" + m.titulo + "” sai da página e o arquivo é apagado.", "Excluir", true))) return;
                try { await A.deleteMaterial(m); U.toast("Material excluído."); } catch (e) { falha(e); }
                recarrega();
              })));
        })));
      }
    };
  }

  function janelaMaterial(l, m, total, depois) {
    var novo = !m;
    m = m || {};
    var modo = !novo && !m.arquivo_path ? "link" : "arquivo", arquivo = null;
    var t = entrada({ value: m.titulo || "", maxLength: 120 });
    var d = entrada({ value: m.descricao || "", maxLength: 200 });
    var u = entrada({ type: "url", value: m.arquivo_url || "", placeholder: "https://drive.google.com/..." });
    var lib = chave("Liberado para quem está assistindo", novo ? l.status !== "agendada" : m.liberado);
    var nome = h("b", {}, m.arquivo_path ? "Trocar o arquivo atual" : "Escolher arquivo");
    var info = h("span", {}, m.arquivo_path ? [m.tipo, m.tamanho].filter(Boolean).join(" · ") : "ou arraste para cá · até 50 MB");
    var inp = h("input", { type: "file", onchange: function () { usar(inp.files[0]); } });
    var drop = h("label", { class: "drop" }, inp, nome, info);
    ["dragover", "dragenter"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("is-over"); }); });
    drop.addEventListener("drop", function (e) { usar(e.dataTransfer.files[0]); });
    function usar(f) {
      if (!f) return;
      arquivo = f;
      nome.textContent = f.name;
      info.textContent = A.tamanho(f.size);
      if (!t.value.trim()) t.value = f.name.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").slice(0, 120);
    }
    var cArq = h("div", {}, drop), cLink = campo("Link do arquivo", u, "No Google Drive, deixe o arquivo como “Qualquer pessoa com o link”.");
    function mostra() { cArq.hidden = modo !== "arquivo"; cLink.hidden = modo !== "link"; }
    var salvar = h("button", { class: "btn", type: "submit" }, novo ? "Adicionar" : "Salvar");
    var f = h("form", { class: "form", novalidate: true, onsubmit: async function (e) {
      e.preventDefault();
      if (modo === "arquivo" && !arquivo && !m.arquivo_path) return U.toast("Escolha o arquivo.", "err");
      if (modo === "link" && !/^https?:\/\/\S+\.\S+/i.test(u.value.trim())) { u.setAttribute("aria-invalid", "true"); u.focus(); return U.toast("Cole um link que comece com https://", "err"); }
      if (t.value.trim().length < 2) { t.setAttribute("aria-invalid", "true"); t.focus(); return U.toast("Digite o nome do material.", "err"); }
      var o = { id: m.id, live_id: l.id, _antigo: m.arquivo_path || null, titulo: t.value.trim(), descricao: d.value.trim() || null, liberado: lib.input.checked };
      if (novo) o.ordem = total + 1;
      if (modo === "link") {
        o.arquivo_url = u.value.trim(); o.arquivo_path = null; o.tipo = A.extensao(new URL(o.arquivo_url).pathname) || "LINK"; o.tamanho = null;
      } else if (arquivo) {
        o.tipo = A.extensao(arquivo.name) || "ARQ"; o.tamanho = A.tamanho(arquivo.size);
      }
      salvar.textContent = arquivo && modo === "arquivo" ? "Enviando..." : "Salvando...";
      var r = await com(salvar, function () { return A.saveMaterial(o, modo === "arquivo" ? arquivo : null); });
      salvar.textContent = novo ? "Adicionar" : "Salvar";
      if (r) { fechar(); U.toast(novo ? "Material adicionado." : "Material salvo."); depois(); }
    } },
      segmento("modo", [["arquivo", "Enviar arquivo"], ["link", "Usar um link"]], modo, function (v) { modo = v; mostra(); }),
      cArq, cLink, campo("Nome do material", t), campo("Descrição (opcional)", d), lib,
      h("div", { class: "dlg__end" }, botao("Cancelar", "ghost", fechar), salvar));
    mostra();
    abrir(h("h2", {}, novo ? "Adicionar material" : "Editar material"), f);
  }

  /* ---------- Chat ---------- */
  async function abaChat(l) {
    var msgs = await API.listMessages(l.id);
    return function () {
      var ul = h("ul", { class: "mod__list" }), vazio = h("div", { class: "empty" }, h("p", {}, "Nenhuma mensagem ainda."));
      var vistos = {};
      var inp = entrada({ maxLength: 300, placeholder: "Responder no chat...", "aria-label": "Responder no chat" });
      var enviar = h("button", { class: "btn", type: "submit" }, "Enviar");
      var aberto = l.chat_aberto !== false;
      function estado() { inp.disabled = enviar.disabled = !aberto; inp.placeholder = aberto ? "Responder no chat..." : "O chat está fechado."; }
      function ajusta() { ul.hidden = !ul.children.length; vazio.hidden = !!ul.children.length; }
      function nova(m) {
        if (vistos[m.id]) return;
        vistos[m.id] = 1;
        var fim = ul.scrollHeight - ul.scrollTop - ul.clientHeight < 80;
        var acoes = h("div", { class: "row__actions" },
          !m.equipe && m.user_id !== me.id ? botao("Silenciar", "ghost btn--sm", async function () {
            if (!(await confirmar("Silenciar " + m.nome + "?", "A pessoa continua assistindo, mas não consegue mais escrever em nenhum chat. Dá para desfazer em Pessoas.", "Silenciar"))) return;
            try { await A.updatePessoa(m.user_id, { chat_bloqueado: true }); U.toast(U.firstName(m.nome) + " não pode mais escrever."); } catch (e) { falha(e); }
          }) : null,
          botao("Apagar", "ghost btn--sm", function (e) { com(e.currentTarget, async function () { await A.deleteMessage(m); tira(m.id); }); }));
        add(ul, h("li", { class: "mod__item", "data-id": String(m.id) },
          h("div", {}, h("div", { class: "mod__who" }, h("b", {}, m.nome), m.equipe ? h("span", { class: "tag tag--y", style: "margin:0" }, "Concept") : null, U.fmtTime(m.created_at)), h("p", { class: "mod__text" }, m.mensagem)),
          acoes));
        ajusta();
        if (fim) ul.scrollTop = ul.scrollHeight;
      }
      function tira(id) {
        var li = U.$$(".mod__item", ul).filter(function (x) { return x.dataset.id === String(id); })[0];
        if (li) li.remove();
        ajusta();
      }
      var f = h("form", { class: "mod__form", onsubmit: async function (e) {
        e.preventDefault();
        var txt = inp.value.trim();
        if (!txt) return;
        var m = await com(enviar, function () { return API.sendMessage(l.id, txt); });
        if (m) { inp.value = ""; nova(m); }
        estado();
        inp.focus();
      } }, inp, enviar);
      add(view, h("div", { class: "mod__bar" }, chave("Chat aberto", aberto, async function (v, i) {
        i.disabled = true;
        try { await A.saveLive({ id: l.id, slug: l.slug, chat_aberto: v }); aberto = v; U.toast(v ? "Chat aberto." : "Chat fechado."); } catch (e) { i.checked = !v; falha(e); }
        i.disabled = false;
        estado();
      })));
      add(view, [vazio, ul, f]);
      msgs.forEach(nova);
      ajusta();
      estado();
      ul.scrollTop = ul.scrollHeight;
      limpar = A.subscribeChat(l.id, { onMessage: nova, onDelete: tira });
    };
  }

  /* ---------- Presença ---------- */
  var COL_PRESENCA = [
    ["Nome", function (p) { return p.nome; }], ["E-mail", function (p) { return p.email; }], ["WhatsApp", function (p) { return soDigitos(p.whatsapp); }],
    ["Empresa", function (p) { return p.empresa; }], ["Entrou em", function (p) { return new Date(p.primeiro_acesso).toLocaleString("pt-BR"); }], ["Entradas", function (p) { return p.entradas; }],
  ];
  function celContato(p) {
    var d = soDigitos(p.whatsapp);
    return h("td", {}, p.email, d ? h("small", {}, h("a", { href: "https://wa.me/" + d, target: "_blank", rel: "noopener" }, fone(p.whatsapp))) : null);
  }
  async function abaPresenca(l) {
    var ps = await A.listPresenca(l.id);
    return function () {
      add(view, h("div", { class: "mod__bar" }, h("span", { class: "row__meta" }, plural(ps.length, "pessoa entrou", "pessoas entraram") + " nesta live."),
        botao("Baixar planilha", "ghost", function () { csv("presenca-" + l.slug, COL_PRESENCA, ps); }, { disabled: !ps.length })));
      if (!ps.length) return add(view, h("div", { class: "empty" }, h("p", {}, "Quando alguém entrar na live, aparece aqui.")));
      add(view, h("div", { class: "tb-wrap" }, h("table", { class: "tb" },
        h("thead", {}, h("tr", {}, h("th", {}, "Nome"), h("th", {}, "Contato"), h("th", {}, "Empresa"), h("th", { class: "num" }, "Entrou em"))),
        h("tbody", {}, ps.map(function (p) { return h("tr", {}, h("td", {}, p.nome), celContato(p), h("td", {}, p.empresa || ""), h("td", { class: "num" }, quando(p.primeiro_acesso))); })))));
    };
  }

  /* ======================================================================
     PESSOAS
     ====================================================================== */
  var COL_PESSOAS = [
    ["Nome", function (p) { return p.nome; }], ["E-mail", function (p) { return p.email; }], ["WhatsApp", function (p) { return soDigitos(p.whatsapp); }], ["Empresa", function (p) { return p.empresa; }],
    ["Cadastro", function (p) { return dia(p.created_at); }], ["Aulas", function (p) { return p.aulas; }], ["Aceitou contato", function (p) { return p.consentimento ? "Sim" : "Não"; }],
    ["Origem", function (p) { return p.utm_source; }], ["Campanha", function (p) { return p.utm_campaign; }], ["CRM", function (p) { return p.crm_status === "ok" ? "Enviado" : p.crm_status === "erro" ? "Erro" : ""; }],
  ];
  async function telaPessoas() {
    var todas = await A.listPessoas();
    return function () {
      var busca = entrada({ type: "search", placeholder: "Buscar por nome, e-mail ou empresa", "aria-label": "Buscar pessoas" });
      var filtro = h("select", { class: "input", "aria-label": "Filtrar" }, [["", "Todas"], ["equipe", "Equipe Concept"], ["admin", "Acesso ao painel"], ["chat_bloqueado", "Silenciadas no chat"], ["erro", "Erro no CRM"]].map(function (o) { return h("option", { value: o[0] }, o[1]); }));
      var caixa = h("div", {}), sub = h("p", { class: "head__sub" }), lim = 100;
      function lista() {
        var q = busca.value.trim().toLowerCase(), f = filtro.value;
        return todas.filter(function (p) {
          if (f === "erro" ? p.crm_status !== "erro" : f && !p[f]) return false;
          return !q || [p.nome, p.email, p.empresa, p.whatsapp].join(" ").toLowerCase().indexOf(q) > -1;
        });
      }
      function desenha() {
        var r = lista();
        sub.textContent = plural(todas.length, "cadastro", "cadastros");
        caixa.textContent = "";
        if (!r.length) return add(caixa, h("div", { class: "empty" }, h("p", {}, todas.length ? "Nenhuma pessoa encontrada." : "Os cadastros feitos no site aparecem aqui.")));
        add(caixa, h("div", { class: "tb-wrap" }, h("table", { class: "tb" },
          h("thead", {}, h("tr", {}, h("th", {}, "Nome"), h("th", {}, "Contato"), h("th", {}, "Empresa"), h("th", { class: "num" }, "Aulas"), h("th", { class: "num" }, "Cadastro"))),
          h("tbody", {}, r.slice(0, lim).map(function (p) {
            return h("tr", {},
              h("td", {}, h("button", { class: "nome", type: "button", onclick: function () { janelaPessoa(p); } }, p.nome), h("div", {},
                p.equipe ? h("span", { class: "tag tag--y" }, "Equipe") : null, p.admin ? h("span", { class: "tag" }, "Painel") : null,
                p.chat_bloqueado ? h("span", { class: "tag tag--err" }, "Silenciada") : null, p.crm_status === "erro" ? h("span", { class: "tag tag--err" }, "Erro no CRM") : null)),
              celContato(p), h("td", {}, p.empresa || ""), h("td", { class: "num" }, p.aulas), h("td", { class: "num" }, dia(p.created_at)));
          })))));
        if (r.length > lim) add(caixa, h("div", { class: "more" }, botao("Mostrar mais", "ghost", function () { lim += 200; desenha(); })));
      }
      function janelaPessoa(p) {
        var eu = p.id === me.id;
        var troca = function (campoNome) {
          return async function (v, i) {
            i.disabled = true;
            var pt = {}; pt[campoNome] = v;
            try { await A.updatePessoa(p.id, pt); p[campoNome] = v; desenha(); U.toast("Salvo."); } catch (e) { i.checked = !v; falha(e); }
            i.disabled = false;
          };
        };
        var linha = function (a, b) { return b ? [h("dt", {}, a), h("dd", {}, b)] : null; };
        var op = function (campoNome, tit, txt, off) { return chave(h("span", {}, tit, h("small", {}, txt)), p[campoNome], troca(campoNome), { disabled: !!off }); };
        abrir(h("h2", {}, p.nome),
          h("dl", { class: "info-list" }, linha("E-mail", p.email), linha("WhatsApp", fone(p.whatsapp)), linha("Empresa", p.empresa), linha("Cadastro", dia(p.created_at)),
            linha("Aulas", String(p.aulas)), linha("Aceitou contato", p.consentimento ? "Sim" : "Não"), linha("Origem", [p.utm_source, p.utm_campaign].filter(Boolean).join(" · ")),
            linha("CRM", p.crm_status === "ok" ? "Enviado" : p.crm_status === "erro" ? "Erro: " + (p.crm_erro || "") : null)),
          h("div", { class: "switches" },
            op("equipe", "Equipe Concept", "Mensagens com o selo “Concept” no chat."),
            op("admin", "Acesso ao painel", eu ? "Você não pode tirar o seu próprio acesso." : "Pode ver os cadastros e editar tudo aqui.", eu),
            op("chat_bloqueado", "Silenciada no chat", "Assiste, mas não escreve.", eu)),
          h("div", { class: "dlg__end" },
            eu ? null : botao("Excluir cadastro", "danger", async function () {
              if (!(await confirmar("Excluir este cadastro?", "Apaga a conta, as mensagens e a presença de " + p.nome + ". Não dá para desfazer. O que já foi enviado ao CRM continua lá.", "Excluir", true))) return;
              try { await A.excluirPessoa(p.id); todas = todas.filter(function (x) { return x.id !== p.id; }); desenha(); U.toast("Cadastro excluído."); } catch (e) { falha(e); }
            }),
            botao("Fechar", "ghost", fechar)));
      }
      busca.addEventListener("input", function () { lim = 100; desenha(); });
      filtro.addEventListener("change", function () { lim = 100; desenha(); });
      add(view, h("div", { class: "head" }, h("div", {}, h("h1", {}, "Pessoas"), sub), botao("Baixar planilha", "ghost", function () { csv("leads-concept-lives", COL_PESSOAS, lista()); }, { disabled: !todas.length })));
      add(view, h("div", { class: "tools" }, busca, filtro));
      add(view, caixa);
      desenha();
    };
  }

  /* ======================================================================
     AJUSTES
     ====================================================================== */
  async function telaAjustes() {
    var c = await API.getConfig();
    return function () {
      var campos = [
        ["entrada_selo", "Selo", "Aulas ao vivo", 40], ["entrada_titulo", "Título", "Marketing que gera resultado,", 90],
        ["entrada_destaque", "Final do título, em amarelo", "ao vivo.", 40], ["entrada_texto", "Texto de apoio", "Assista à aula, tire dúvidas no chat e baixe o material complementar na hora.", 200],
        ["politica_url", "Link da política de privacidade", "https://conceptagencia.com.br/", 300],
      ];
      var inps = {};
      var salvar = h("button", { class: "btn", type: "submit" }, "Salvar alterações");
      var f = h("form", { class: "form", novalidate: true, oninput: function () { sujo = true; }, onsubmit: async function (e) {
        e.preventDefault();
        var pu = inps.politica_url;
        if (pu.value.trim() && !/^https?:\/\//i.test(pu.value.trim())) { pu.setAttribute("aria-invalid", "true"); pu.focus(); return U.toast("O link precisa começar com https://", "err"); }
        var v = {};
        campos.forEach(function (x) { v[x[0]] = inps[x[0]].value.trim(); });
        if (await com(salvar, async function () { await A.saveConfig(v); return true; })) { sujo = false; U.toast("Alterações salvas."); }
      } }, campos.map(function (x) {
        inps[x[0]] = entrada({ value: c[x[0]] || "", placeholder: x[2], maxLength: x[3], type: x[0] === "politica_url" ? "url" : "text" });
        return campo(x[1], inps[x[0]]);
      }), h("div", { class: "form__end" }, salvar));
      add(view, h("div", { class: "head" }, h("div", {}, h("h1", {}, "Ajustes"), h("p", { class: "head__sub" }, "Textos da tela de entrada. Em branco, usa o texto padrão."))));
      add(view, f);
    };
  }

  /* ======================================================================
     NAVEGAÇÃO E ACESSO
     ====================================================================== */
  async function carregar() {
    var vez = ++rota;
    var p = location.hash.replace(/^#\/?/, "").split("/");
    var tela = p[0] === "pessoas" ? telaPessoas : p[0] === "ajustes" ? telaAjustes
      : p[1] === "nova" ? telaNova : p[1] ? function () { return telaLive(p[1], p[2] || "dados"); } : telaLives;
    U.$$("[data-nav]").forEach(function (a) {
      if (a.dataset.nav === (p[0] || "lives")) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    view.classList.add("is-loading");
    var pintar;
    try { pintar = await tela(); }
    catch (e) {
      falha(e);
      pintar = function () { add(view, h("div", { class: "empty" }, h("p", {}, "Não foi possível carregar. " + API.mensagemErro(e)), botao("Tentar de novo", "ghost", carregar))); };
    }
    if (vez !== rota) return; // a pessoa já foi para outra tela
    if (limpar) { limpar(); limpar = null; }
    sujo = false;
    view.textContent = "";
    view.classList.remove("is-loading");
    pintar();
  }
  // Sair com alterações não salvas pede confirmação.
  document.addEventListener("click", async function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#/"]');
    if (!a || !sujo) return;
    e.preventDefault();
    if (await confirmar("Sair sem salvar?", "As alterações desta tela serão perdidas.", "Sair sem salvar", true)) { sujo = false; location.hash = a.getAttribute("href"); }
  }, true);
  window.addEventListener("beforeunload", function (e) { if (sujo) e.preventDefault(); });
  window.addEventListener("hashchange", function () { fechar(); carregar(); window.scrollTo(0, 0); });

  function portao(texto, comConta) {
    $("#gate").hidden = false;
    $("#app").hidden = true;
    if (texto) $("#gate-text").textContent = texto;
    $("#gate-form").hidden = !!comConta || API.mode === "demo";
    $("#gate-out").hidden = !comConta;
    $("#gate-demo").hidden = API.mode !== "demo";
  }
  async function iniciar() {
    U.demoBadge();
    var s = await API.getSession();
    if (!s) return portao(API.mode === "demo" ? "Modo demonstração: sem banco de dados, tudo fica só neste navegador." : null);
    me = await API.getProfile();
    if (!me || !me.admin) return portao(API.mode === "demo" ? "Modo demonstração: sem banco de dados, tudo fica só neste navegador." : "A conta " + s.user.email + " não tem acesso ao painel. Peça a um administrador.", API.mode !== "demo");
    $("#gate").hidden = true;
    $("#app").hidden = false;
    carregar();
  }
  $("#gate-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var f = this, msg = f.querySelector(".form-msg"), b = f.querySelector('button[type="submit"]');
    msg.hidden = true;
    b.disabled = true;
    try { await API.signIn({ email: f.elements.email.value.trim().toLowerCase(), senha: f.elements.senha.value }); await iniciar(); }
    catch (err) { msg.textContent = API.mensagemErro(err); msg.hidden = false; }
    b.disabled = false;
  });
  $("#gate-demo").addEventListener("click", async function () { await A.entrarDemo(); iniciar(); });
  async function sair() { sujo = false; await API.signOut(); location.reload(); }
  $("#gate-out").addEventListener("click", sair);
  $("#sair").addEventListener("click", sair);

  iniciar().catch(function (e) { falha(e); portao("Não foi possível abrir o painel. " + API.mensagemErro(e)); });
})();
