/* Concept Lives — página da aula (player, chat ao vivo e materiais) */
(async function () {
  "use strict";
  var API = window.ConceptAPI;
  var U = window.ConceptUI;
  var $ = U.$;

  $("#ano").textContent = new Date().getFullYear();
  U.demoBadge();

  /* ---------- 1. Só entra quem está conectado ---------- */
  var session = await API.getSession();
  if (!session) { location.replace(U.carryParams("index.html")); return; }
  API.onAuth(function (ev) { if (ev === "SIGNED_OUT") location.replace(U.carryParams("index.html")); });

  var me = (await API.getProfile()) || { id: session.user.id, nome: session.user.email, equipe: false };
  $("#me-avatar").textContent = U.initials(me.nome);
  $("#me-name").textContent = U.firstName(me.nome);
  $("#painel").hidden = !me.admin;
  $("#logout").addEventListener("click", async function () {
    await API.signOut();
    location.replace(U.carryParams("index.html"));
  });

  /* ---------- 2. Fundo animado, mais calmo que na entrada ---------- */
  var player = $("#player");
  var bg = window.ConceptBG.start($("#bg"), {
    fps: 30, every: 4600, speed: 120, intensity: 0.75, spacing: 30, mouse: false,
    emitter: function () {
      var r = player.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
  });

  // Tira a tela de carregamento. Vindo do login (tela amarela), segura um instante
  // e abre do centro para fora; o CSS cuida da animação (html.from-warp).
  function done() {
    var hold = document.documentElement.classList.contains("from-warp") ? Math.max(0, 450 - performance.now()) : 0;
    setTimeout(function () {
      requestAnimationFrame(function () { $("#boot").classList.add("is-done"); });
    }, hold);
  }

  // Título + vídeo + chat na primeira tela: o CSS desconta a altura do bloco
  // de título (--info-h) para dimensionar o player.
  var infoEl = $("#info");
  function syncInfoH() { document.body.style.setProperty("--info-h", infoEl.offsetHeight + "px"); }
  syncInfoH();
  if ("ResizeObserver" in window) new ResizeObserver(syncInfoH).observe(infoEl);

  /* ---------- 3. Carrega a aula ---------- */
  var slug = new URLSearchParams(location.search).get("aula");
  var live = null;
  try { live = await API.getLive(slug); } catch (e) { console.error(e); }

  if (!live) {
    $("#live-title").textContent = "Nenhuma aula disponível agora";
    $("#live-desc").textContent = "Assim que a próxima aula for publicada, ela aparece aqui. Fique de olho no nosso Instagram.";
    renderPoster("Concept Lives", "Volte mais tarde para assistir à próxima aula.");
    $("#chat-form").hidden = true;
    $("#chat-status").hidden = true;
    renderMateriais([]);
    syncInfoH();
    done();
    return;
  }

  /* ---------- Player / status ---------- */
  var countdownTimer = 0;
  var ICON = {
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/></svg>',
  };

  function renderPoster(kicker, text, countdownTo) {
    clearInterval(countdownTimer);
    player.innerHTML =
      '<div class="poster"><div class="poster__inner">' +
      '<div class="poster__mark" aria-hidden="true"><span></span><span></span><span></span>' +
      '<img class="poster__o" src="assets/img/balao-o.png" alt=""></div>' +
      '<span class="poster__kicker"></span><div class="countdown" hidden></div><p class="poster__text"></p></div></div>';
    $(".poster__kicker", player).textContent = kicker;
    $(".poster__text", player).textContent = text;
    if (countdownTo) {
      var cd = $(".countdown", player);
      cd.hidden = false;
      var tick = function () {
        var s = Math.max(0, Math.floor((countdownTo - Date.now()) / 1000));
        var parts = [["dias", Math.floor(s / 86400)], ["horas", Math.floor(s / 3600) % 24], ["min", Math.floor(s / 60) % 60], ["seg", s % 60]];
        if (parts[0][1] === 0) parts.shift();
        cd.innerHTML = parts.map(function (p) { return "<div><b>" + String(p[1]).padStart(2, "0") + "</b><small>" + p[0] + "</small></div>"; }).join("");
        if (s === 0) { clearInterval(countdownTimer); player.dataset.key = ""; renderLive(); }
      };
      tick();
      countdownTimer = setInterval(tick, 1000);
    }
  }

  function renderPlayer() {
    var id = U.youtubeId(live.youtube_id);
    var start = live.inicio_em ? new Date(live.inicio_em).getTime() : 0;
    var waiting = live.status === "agendada" && start > Date.now();
    var key = waiting ? "wait:" + start : id ? "yt:" + id : "none:" + live.status;
    if (player.dataset.key === key) return;
    player.dataset.key = key;

    if (waiting) {
      renderPoster("A aula começa em", "Fique nesta página: o vídeo aparece aqui automaticamente.", start);
    } else if (id) {
      clearInterval(countdownTimer);
      var f = document.createElement("iframe");
      f.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
      f.title = live.titulo || "Aula ao vivo";
      f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      f.allowFullscreen = true;
      f.referrerPolicy = "strict-origin-when-cross-origin";
      player.innerHTML = "";
      player.appendChild(f);
    } else if (live.status === "encerrada") {
      renderPoster("Aula encerrada", "Obrigado por participar! Os materiais continuam disponíveis logo abaixo.");
    } else {
      renderPoster("Transmissão", "A transmissão aparece aqui assim que a aula começar.");
    }
  }

  function renderLive() {
    document.title = (live.titulo || "Aula ao vivo") + " · Concept Lives";
    $("#live-title").textContent = live.titulo || "Aula ao vivo";
    $("#live-desc").textContent = live.descricao || "";
    $("#live-desc").hidden = !live.descricao;

    var pill = $("#status-pill");
    var start = live.inicio_em ? new Date(live.inicio_em) : null;
    if (live.status === "ao_vivo") {
      pill.className = "pill pill--live";
      pill.innerHTML = '<span class="dot"></span>Ao vivo agora';
    } else if (live.status === "agendada") {
      pill.className = "pill pill--soon";
      pill.innerHTML = '<span class="dot dot--y"></span>';
      pill.appendChild(document.createTextNode(start ? "Começa " + U.fmtDate(start) : "Em breve"));
    } else {
      pill.className = "pill";
      pill.innerHTML = '<span class="dot dot--off"></span>Aula encerrada';
    }

    var meta = $("#live-meta");
    meta.innerHTML = "";
    if (live.professor) addMeta(meta, ICON.user, live.professor);
    if (start) addMeta(meta, ICON.cal, U.fmtDate(start));

    var aberto = live.chat_aberto !== false;
    $("#chat-form").hidden = !aberto;
    $("#chat-closed").hidden = aberto;
    renderPlayer();
    syncInfoH();
  }

  function addMeta(box, icon, text) {
    var s = document.createElement("span");
    s.innerHTML = icon;
    s.appendChild(document.createTextNode(text));
    box.appendChild(s);
  }

  renderLive();

  // Registra a presença na aula e envia o lead ao CRM (pelo servidor).
  API.registrarAcesso(live.id);
  API.syncCRM(live.id);

  /* ---------- 4. Chat ---------- */
  var list = $("#chat-list");
  var newBtn = $("#chat-new");
  var input = $("#chat-input");
  var sendBtn = $(".chat__send");
  var seen = new Set();
  var lastId = 0;
  var lastRendered = null;
  var unread = 0;

  function atBottom() { return list.scrollHeight - list.scrollTop - list.clientHeight < 80; }
  function toBottom(smooth) { list.scrollTo({ top: list.scrollHeight, behavior: smooth ? "smooth" : "auto" }); }

  function emptyState(on) {
    var e = $(".chat__empty", list);
    if (on && !e) {
      e = document.createElement("li");
      e.className = "chat__empty";
      e.textContent = "Ninguém falou ainda. Mande um oi e diga de onde está assistindo!";
      list.appendChild(e);
    } else if (!on && e) e.remove();
  }

  function addMsg(m, opts) {
    opts = opts || {};
    if (!m || seen.has(m.id)) return;
    seen.add(m.id);
    if (typeof m.id === "number" && m.id > lastId) lastId = m.id;
    emptyState(false);

    var stick = opts.forceScroll || atBottom();
    var mine = m.user_id === me.id;
    var t = new Date(m.created_at).getTime();
    var cont = lastRendered && lastRendered.user_id === m.user_id && t - lastRendered.t < 180000;

    var li = document.createElement("li");
    li.className = "msg" + (mine ? " msg--me" : "") + (m.equipe ? " msg--team" : "") + (cont ? " msg--cont" : "");
    li.dataset.id = m.id;

    var av = document.createElement("span");
    av.className = "avatar" + (mine ? " avatar--y" : "") + (m.equipe ? " avatar--team" : "");
    if (m.equipe) av.innerHTML = '<img src="assets/img/balao-o.png" alt="">';
    else av.textContent = U.initials(m.nome);
    if (!mine && !m.equipe) av.style.background = shade(m.user_id);

    var main = document.createElement("div");
    main.className = "msg__main";
    var meta = document.createElement("div");
    meta.className = "msg__meta";
    var name = document.createElement("span");
    name.className = "msg__name";
    name.textContent = mine ? "Você" : m.nome;
    meta.appendChild(name);
    if (m.equipe) {
      var tag = document.createElement("span");
      tag.className = "msg__tag";
      tag.textContent = "Concept";
      meta.appendChild(tag);
    }
    var time = document.createElement("time");
    time.className = "msg__time";
    time.dateTime = m.created_at;
    time.textContent = U.fmtTime(m.created_at);
    meta.appendChild(time);

    var text = document.createElement("p");
    text.className = "msg__text";
    text.style.margin = "0";
    text.textContent = m.mensagem;

    main.appendChild(meta);
    main.appendChild(text);
    li.appendChild(av);
    li.appendChild(main);
    list.appendChild(li);
    lastRendered = { user_id: m.user_id, t: t };

    while (list.children.length > 200) list.removeChild(list.firstChild);

    if (stick) toBottom(!opts.initial);
    else if (!opts.initial) {
      unread++;
      $("#chat-new-n").textContent = unread === 1 ? "1 nova mensagem" : unread + " novas mensagens";
      newBtn.hidden = false;
    }
  }

  // Cor de avatar estável por pessoa, nos cinzas da marca.
  var SHADES = ["#2b2d2a", "#33352f", "#3a3a33", "#2a2f2f", "#36312b", "#2f2b33"];
  function shade(id) {
    var h = 0;
    String(id).split("").forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return SHADES[h % SHADES.length];
  }

  list.addEventListener("scroll", function () {
    if (atBottom()) { unread = 0; newBtn.hidden = true; }
  }, { passive: true });
  newBtn.addEventListener("click", function () { toBottom(true); });

  try {
    var historico = await API.listMessages(live.id);
    if (!historico.length) emptyState(true);
    historico.forEach(function (m) { addMsg(m, { initial: true }); });
    toBottom(false);
  } catch (e) {
    console.error(e);
    emptyState(true);
  }

  input.addEventListener("input", function () { sendBtn.disabled = !input.value.trim(); });
  $("#chat-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var texto = input.value.trim().replace(/\s{3,}/g, "  ");
    if (!texto) return;
    sendBtn.disabled = true;
    try {
      var msg = await API.sendMessage(live.id, texto);
      input.value = "";
      addMsg(msg, { forceScroll: true });
      var r = sendBtn.getBoundingClientRect();
      bg.pulse(r.left + r.width / 2, r.top + r.height / 2, 0.8);
    } catch (err) {
      U.toast(API.mensagemErro(err), "err");
    }
    sendBtn.disabled = !input.value.trim();
    input.focus();
  });

  /* ---------- 5. Materiais (aparecem na hora em que forem liberados) ---------- */
  var shownMat = new Set();
  var firstLoad = true;
  var FILE_SVG = '<svg viewBox="0 0 48 58" aria-hidden="true"><path d="M4 0h28l16 16v38a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z" fill="currentColor"/><path d="M32 0v12a4 4 0 0 0 4 4h12Z" fill="#45473f"/></svg>';
  var DL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14"/></svg>';

  function renderMateriais(items) {
    var grid = $("#dl-grid");
    grid.innerHTML = "";
    var count = $("#dl-count");
    count.hidden = !items.length;
    count.textContent = items.length;
    if (!items.length) {
      grid.innerHTML = '<div class="dl-empty"><span class="dot dot--y"></span><span>O material complementar será liberado durante a aula. Ele aparece aqui na hora, sem precisar atualizar a página.</span></div>';
      firstLoad = false;
      return;
    }
    var fresh = [];
    items.forEach(function (m, i) {
      var a = document.createElement("a");
      a.className = "dl-card";
      if (m.arquivo_path) {
        a.href = "#materiais";
        a.addEventListener("click", function (e) { e.preventDefault(); baixar(m, a); });
      } else {
        a.href = U.safeUrl(m.arquivo_url);
        a.target = "_blank";
        a.rel = "noopener";
        a.setAttribute("download", "");
      }
      a.style.animationDelay = i * 60 + "ms";
      if (!firstLoad && !shownMat.has(m.id)) { a.classList.add("is-new"); fresh.push(m); }
      shownMat.add(m.id);

      var file = document.createElement("span");
      file.className = "dl-file";
      file.innerHTML = FILE_SVG;

      // Card enxuto: título + "TIPO · tamanho" (a descrição fica no tooltip)
      var info = document.createElement("span");
      info.className = "dl-info";
      var st = document.createElement("strong");
      st.textContent = m.titulo;
      info.appendChild(st);
      var sz = document.createElement("small");
      sz.textContent = [String(m.tipo || "Arquivo").toUpperCase(), m.tamanho].filter(Boolean).join(" · ");
      info.appendChild(sz);
      if (m.descricao) a.title = m.descricao;

      var go = document.createElement("span");
      go.className = "dl-go";
      go.innerHTML = DL_SVG;
      a.setAttribute("aria-label", "Baixar " + m.titulo);

      a.appendChild(file);
      a.appendChild(info);
      a.appendChild(go);
      grid.appendChild(a);
    });
    fresh.forEach(function (m) { U.toast("Material liberado: " + m.titulo, "y", 6000); });
    firstLoad = false;
  }

  // Arquivo enviado pelo painel: pede um link temporário na hora do clique.
  async function baixar(m, card) {
    if (card.dataset.busy) return;
    card.dataset.busy = "1";
    try {
      var l = document.createElement("a");
      l.href = await API.urlMaterial(m);
      l.download = API.nomeArquivo(m);
      document.body.appendChild(l);
      l.click();
      l.remove();
    } catch (e) {
      console.error(e);
      U.toast("Não foi possível baixar agora. Tente de novo em instantes.", "err");
    }
    delete card.dataset.busy;
  }

  async function loadMateriais() {
    try { renderMateriais(await API.listMateriais(live.id)); } catch (e) { console.error(e); }
  }
  await loadMateriais();

  /* ---------- 6. Tempo real (com plano B por consulta periódica) ---------- */
  var pollTimer = 0;
  function setStatus(on, text) {
    var el = $("#chat-status");
    el.innerHTML = '<span class="dot ' + (on ? "dot--y" : "dot--off") + '"></span>';
    var s = document.createElement("span");
    s.textContent = text;
    el.appendChild(s);
  }
  function startPolling() {
    if (pollTimer) return;
    setStatus(true, "ao vivo");
    pollTimer = setInterval(async function () {
      try {
        (await API.listMessagesSince(live.id, lastId)).forEach(function (m) { addMsg(m); });
        var fresh = await API.getLive(live.slug);
        if (fresh) { live = fresh; renderLive(); }
        await loadMateriais();
      } catch (e) { /* tenta de novo no próximo ciclo */ }
    }, 6000);
  }
  function stopPolling() { clearInterval(pollTimer); pollTimer = 0; }

  API.subscribeLive(live, me, {
    onMessage: function (m) {
      if (String(m.live_id || live.id) !== String(live.id)) return;
      addMsg(m);
    },
    onDelete: function (id) {
      var li = list.querySelector('[data-id="' + id + '"]');
      if (li) li.remove();
    },
    onMateriais: loadMateriais,
    onLive: function (l) { live = Object.assign(live, l); renderLive(); },
    onPresence: function (n) {
      $("#viewers").hidden = false;
      $("#viewers-n").textContent = n.toLocaleString("pt-BR");
    },
    onStatus: function (s) {
      if (s === "SUBSCRIBED") { stopPolling(); setStatus(true, "ao vivo"); }
      else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") startPolling();
    },
  });

  done();
})();
