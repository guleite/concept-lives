/* ==========================================================================
   Concept Lives — camada de dados
   Usa o Supabase quando configurado; senão, roda em modo demonstração
   (tudo salvo só neste navegador, com chat sincronizado entre abas).
   ========================================================================== */
(function () {
  "use strict";
  var cfg = window.CONCEPT_CONFIG || {};
  var hasSupabase = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase && window.supabase.createClient);
  var API = { mode: hasSupabase ? "supabase" : "demo" };
  var MSG_FIELDS = "id,user_id,nome,equipe,mensagem,created_at";

  function urlBase() {
    return location.origin + location.pathname.replace(/[^/]*$/, "");
  }

  /* ---------------- UTM (vai junto com o lead para o CRM) ---------------- */
  var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  API.captureUTM = function () {
    var p = new URLSearchParams(location.search);
    var found = {};
    UTM_KEYS.forEach(function (k) {
      if (p.get(k)) found[k] = p.get(k).slice(0, 120);
    });
    if (Object.keys(found).length) sessionStorage.setItem("cl_utm", JSON.stringify(found));
  };
  API.getUTM = function () {
    try { return JSON.parse(sessionStorage.getItem("cl_utm") || "{}"); } catch (e) { return {}; }
  };

  /* ---------------- Qual aula mostrar quando o link não diz qual ----------------
     1º a que está ao vivo; 2º a próxima agendada; 3º a última encerrada. */
  API.escolherLive = function (lives) {
    var agora = Date.now();
    var t = function (l) { return l.inicio_em ? new Date(l.inicio_em).getTime() : 0; };
    var recente = function (a, b) { return (t(b) || new Date(b.created_at || 0)) - (t(a) || new Date(a.created_at || 0)); };
    var de = function (s) { return lives.filter(function (l) { return l.status === s; }); };
    var aoVivo = de("ao_vivo").sort(recente)[0];
    if (aoVivo) return aoVivo;
    var agendadas = de("agendada");
    var proxima = agendadas.filter(function (l) { return t(l) > agora - 6 * 36e5; }).sort(function (a, b) { return t(a) - t(b); })[0];
    return proxima || agendadas.filter(function (l) { return !t(l); })[0] || de("encerrada").sort(recente)[0] || lives.slice().sort(recente)[0] || null;
  };

  // Nome do arquivo na hora de baixar: título do material + extensão original.
  API.nomeArquivo = function (m) {
    var ext = (String(m.arquivo_path || m.arquivo_url || "").split(/[?#]/)[0].match(/\.([a-z0-9]{1,5})$/i) || [])[1];
    var base = String(m.titulo || "material").replace(/[\\/:*?"<>|]+/g, " ").trim();
    return base + (ext ? "." + ext.toLowerCase() : "");
  };

  /* ---------------- Mensagens de erro em português ---------------- */
  API.mensagemErro = function (err) {
    var m = String((err && (err.message || err.error_description || err.msg)) || err || "");
    var low = m.toLowerCase();
    if (low.indexOf("invalid login credentials") > -1) return "E-mail ou senha incorretos.";
    if (low.indexOf("already registered") > -1 || low.indexOf("already been registered") > -1)
      return "Este e-mail já tem cadastro. Use a aba Entrar.";
    if (low.indexOf("email not confirmed") > -1) return "Confirme seu e-mail pelo link que enviamos antes de entrar.";
    if (low.indexOf("password should be") > -1 || low.indexOf("weak password") > -1)
      return "A senha precisa ter pelo menos 6 caracteres.";
    if (low.indexOf("rate limit") > -1 || low.indexOf("for security purposes") > -1)
      return "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.";
    if (low.indexOf("unable to validate email") > -1 || low.indexOf("invalid format") > -1)
      return "Confira o e-mail digitado.";
    if (low.indexOf("failed to fetch") > -1 || low.indexOf("network") > -1)
      return "Sem conexão com o servidor. Verifique sua internet.";
    if (m.indexOf("CHAT:") === 0) return m.replace("CHAT:", "").trim();
    if (low.indexOf("row-level security") > -1 && low.indexOf("chat_mensagens") > -1) return "O chat desta aula está fechado no momento.";
    if (low.indexOf("row-level security") > -1 || low.indexOf("permission denied") > -1 || low.indexOf("json object requested") > -1)
      return "Você não tem permissão para fazer isso.";
    if (low.indexOf("lives_slug_key") > -1) return "Já existe uma live com esse link. Escolha outro.";
    if (low.indexOf("exceeded the maximum allowed size") > -1 || low.indexOf("payload too large") > -1)
      return "O arquivo é maior que o limite de 50 MB. Use um link do Google Drive.";
    return m || "Algo deu errado. Tente novamente.";
  };

  /* ======================================================================
     MODO SUPABASE
     ====================================================================== */
  if (hasSupabase) {
    var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    API.client = sb;

    API.getSession = async function () {
      return (await sb.auth.getSession()).data.session;
    };
    API.onAuth = function (cb) {
      return sb.auth.onAuthStateChange(function (event, session) { cb(event, session); });
    };

    API.signUp = async function (d) {
      var meta = Object.assign(
        { nome: d.nome, whatsapp: d.whatsapp, empresa: d.empresa || null, consentimento: !!d.consentimento },
        API.getUTM()
      );
      var res = await sb.auth.signUp({
        email: d.email,
        password: d.senha,
        options: { data: meta, emailRedirectTo: urlBase() + "live.html" },
      });
      if (res.error) throw res.error;
      var u = res.data.user;
      // Com confirmação de e-mail ligada, o Supabase não acusa e-mail repetido: devolve identities vazio.
      if (u && Array.isArray(u.identities) && u.identities.length === 0) throw new Error("User already registered");
      return { session: res.data.session, needsConfirmation: !res.data.session };
    };

    API.signIn = async function (d) {
      var res = await sb.auth.signInWithPassword({ email: d.email, password: d.senha });
      if (res.error) throw res.error;
      return res.data.session;
    };

    API.resetPassword = async function (email) {
      var res = await sb.auth.resetPasswordForEmail(email, { redirectTo: urlBase() + "index.html" });
      if (res.error) throw res.error;
    };

    API.updatePassword = async function (senha) {
      var res = await sb.auth.updateUser({ password: senha });
      if (res.error) throw res.error;
    };

    API.signOut = async function () {
      await sb.auth.signOut();
    };

    API.getProfile = async function () {
      var s = await API.getSession();
      if (!s) return null;
      var res = await sb.from("leads").select("id,nome,email,equipe,admin").eq("id", s.user.id).maybeSingle();
      if (res.data) return res.data;
      var md = s.user.user_metadata || {};
      return { id: s.user.id, nome: md.nome || s.user.email.split("@")[0], email: s.user.email, equipe: false, admin: false };
    };

    API.getConfig = async function () {
      var res = await sb.from("configuracoes").select("chave,valor");
      if (res.error) throw res.error;
      var c = {};
      res.data.forEach(function (r) { c[r.chave] = r.valor; });
      return c;
    };

    API.getLive = async function (slug) {
      var q = sb.from("lives").select("*").eq("ativa", true);
      if (slug) q = q.eq("slug", slug);
      var res = await q.order("created_at", { ascending: false }).limit(200);
      if (res.error) throw res.error;
      return slug ? res.data[0] || null : API.escolherLive(res.data);
    };

    API.listMessages = async function (liveId) {
      var res = await sb.from("chat_mensagens").select(MSG_FIELDS).eq("live_id", liveId)
        .order("created_at", { ascending: false }).limit(80);
      if (res.error) throw res.error;
      return res.data.reverse();
    };

    API.listMessagesSince = async function (liveId, afterId) {
      var res = await sb.from("chat_mensagens").select(MSG_FIELDS).eq("live_id", liveId)
        .gt("id", afterId || 0).order("id", { ascending: true }).limit(100);
      if (res.error) throw res.error;
      return res.data;
    };

    API.sendMessage = async function (liveId, texto) {
      var res = await sb.from("chat_mensagens").insert({ live_id: liveId, mensagem: texto }).select(MSG_FIELDS).single();
      if (res.error) throw res.error;
      return res.data;
    };

    API.listMateriais = async function (liveId) {
      var res = await sb.from("materiais").select("id,titulo,descricao,arquivo_url,arquivo_path,tipo,tamanho,ordem")
        .eq("live_id", liveId).eq("liberado", true)
        .order("ordem", { ascending: true }).order("created_at", { ascending: true });
      if (res.error) throw res.error;
      return res.data;
    };

    // Arquivo enviado pelo painel: gera um link temporário, só para quem está conectado.
    API.urlMaterial = async function (m) {
      if (!m.arquivo_path) return m.arquivo_url;
      var res = await sb.storage.from("materiais").createSignedUrl(m.arquivo_path, 3600, { download: API.nomeArquivo(m) });
      if (res.error) throw res.error;
      return res.data.signedUrl;
    };

    API.registrarAcesso = async function (liveId) {
      try { await sb.from("acessos").insert({ live_id: liveId }); } catch (e) { /* não bloqueia a aula */ }
    };

    // Envia o lead ao CRM pela Edge Function "crm-lead" (as chaves do CRM ficam só no servidor).
    API.syncCRM = async function (liveId) {
      try {
        var res = await sb.functions.invoke("crm-lead", { body: { live_id: liveId } });
        if (res.error) console.warn("[CRM] não sincronizado:", res.error.message || res.error);
      } catch (e) {
        console.warn("[CRM] não sincronizado:", e);
      }
    };

    API.subscribeLive = function (live, me, h) {
      var ch = sb.channel("live:" + live.id, { config: { presence: { key: me.id } } });
      ch.on("postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_mensagens", filter: "live_id=eq." + live.id },
        function (p) { h.onMessage && h.onMessage(p.new); });
      ch.on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_mensagens" },
        function (p) { h.onDelete && p.old && h.onDelete(p.old.id); });
      ch.on("postgres_changes",
        { event: "*", schema: "public", table: "materiais", filter: "live_id=eq." + live.id },
        function () { h.onMateriais && h.onMateriais(); });
      ch.on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "lives", filter: "id=eq." + live.id },
        function (p) { h.onLive && h.onLive(p.new); });
      ch.on("presence", { event: "sync" }, function () {
        h.onPresence && h.onPresence(Object.keys(ch.presenceState()).length);
      });
      ch.subscribe(function (status) {
        h.onStatus && h.onStatus(status);
        if (status === "SUBSCRIBED") ch.track({ nome: me.nome, desde: Date.now() });
      });
      return function () { sb.removeChannel(ch); };
    };

    window.ConceptAPI = API;
    return;
  }

  /* ======================================================================
     MODO DEMONSTRAÇÃO (sem Supabase) — nada sai do navegador
     ====================================================================== */
  var LS = {
    get: function (k, d) {
      try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; }
    },
    set: function (k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  };
  var bc = "BroadcastChannel" in window ? new BroadcastChannel("concept-lives-demo") : null;
  var authCbs = [];
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var demo = cfg.demo || {};
  var LIVE_DEMO = "demo-live";

  async function hash(s) {
    if (window.crypto && crypto.subtle) {
      var b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
    }
    return btoa(unescape(encodeURIComponent(s)));
  }
  function sessionFor(u) {
    return { user: { id: u.id, email: u.email, user_metadata: { nome: u.nome } } };
  }
  function emitAuth(ev, s) { authCbs.forEach(function (cb) { cb(ev, s); }); }

  API.getSession = async function () { return LS.get("cl_demo_session", null); };
  API.onAuth = function (cb) { authCbs.push(cb); return { data: { subscription: { unsubscribe: function () {} } } }; };

  API.signUp = async function (d) {
    await wait(650);
    var users = LS.get("cl_demo_users", {});
    var key = d.email.toLowerCase();
    if (users[key]) throw new Error("User already registered");
    if (!d.senha || d.senha.length < 6) throw new Error("Password should be at least 6 characters");
    var u = {
      id: "u_" + Math.random().toString(36).slice(2, 10),
      nome: d.nome, email: key, whatsapp: d.whatsapp, empresa: d.empresa || null,
      consentimento: !!d.consentimento, senha: await hash(d.senha),
      utm: API.getUTM(), created_at: new Date().toISOString(),
    };
    users[key] = u;
    LS.set("cl_demo_users", users);
    var s = sessionFor(u);
    LS.set("cl_demo_session", s);
    emitAuth("SIGNED_IN", s);
    return { session: s, needsConfirmation: false };
  };

  API.signIn = async function (d) {
    await wait(550);
    var u = LS.get("cl_demo_users", {})[d.email.toLowerCase()];
    if (!u || u.senha !== (await hash(d.senha))) throw new Error("Invalid login credentials");
    var s = sessionFor(u);
    LS.set("cl_demo_session", s);
    emitAuth("SIGNED_IN", s);
    return s;
  };

  API.resetPassword = async function () { await wait(600); };
  API.updatePassword = async function () { await wait(400); };
  API.signOut = async function () { localStorage.removeItem("cl_demo_session"); emitAuth("SIGNED_OUT", null); };

  API.getProfile = async function () {
    var s = await API.getSession();
    if (!s) return null;
    var u = LS.get("cl_demo_users", {})[s.user.email] || {};
    return { id: s.user.id, nome: u.nome || s.user.user_metadata.nome, email: s.user.email, equipe: !!u.equipe, admin: !!u.admin };
  };

  /* ---------- Dados de exemplo (o painel edita estes mesmos dados) ---------- */
  function lives(v) {
    if (v) { LS.set("cl_demo_lives", v); return v; }
    var l = LS.get("cl_demo_lives", null);
    return l || lives([Object.assign({ created_at: new Date().toISOString(), ativa: true }, demo.live, { id: LIVE_DEMO })]);
  }
  function materiais(v) {
    if (v) { LS.set("cl_demo_materiais", v); return v; }
    var m = LS.get("cl_demo_materiais", null);
    return m || materiais((demo.materiais || []).map(function (x, i) {
      return Object.assign({ live_id: LIVE_DEMO, ordem: i + 1, liberado: true, created_at: new Date().toISOString() }, x);
    }));
  }
  function mensagens(v) {
    if (v) { LS.set("cl_demo_msgs", v.slice(-300)); return v; }
    var msgs = LS.get("cl_demo_msgs", null);
    if (msgs) return msgs;
    var t = Date.now();
    return mensagens([
      { id: 1, user_id: "equipe", nome: "Equipe Concept", equipe: true, mensagem: "Sejam bem-vindos! Deixem aqui de onde vocês estão assistindo.", created_at: new Date(t - 9 * 60000).toISOString() },
      { id: 2, user_id: "p1", nome: "Mariana Lopes", equipe: false, mensagem: "Brasília, Asa Norte!", created_at: new Date(t - 8 * 60000).toISOString() },
      { id: 3, user_id: "p2", nome: "Rafael Tavares", equipe: false, mensagem: "Boa tarde, pessoal. Vai ter o material depois?", created_at: new Date(t - 6 * 60000).toISOString() },
      { id: 4, user_id: "equipe", nome: "Equipe Concept", equipe: true, mensagem: "Vai sim, Rafael! Os materiais aparecem logo abaixo do vídeo.", created_at: new Date(t - 5 * 60000).toISOString() },
    ]);
  }
  function daLive(liveId) {
    return function (m) { return (m.live_id || LIVE_DEMO) === liveId; };
  }
  function avisar(ev) { if (bc) bc.postMessage(ev); }

  API.getConfig = async function () { return LS.get("cl_demo_config", {}); };

  API.getLive = async function (slug) {
    await wait(200);
    var on = lives().filter(function (l) { return l.ativa !== false; });
    var l = slug ? on.filter(function (x) { return x.slug === slug; })[0] : API.escolherLive(on);
    return l ? Object.assign({}, l) : null;
  };

  API.listMessages = async function (liveId) { return mensagens().filter(daLive(liveId)).slice(-80); };
  API.listMessagesSince = async function (liveId, afterId) {
    return mensagens().filter(daLive(liveId)).filter(function (m) { return m.id > (afterId || 0); });
  };

  var lastSent = 0;
  API.sendMessage = async function (liveId, texto) {
    var me = await API.getProfile();
    var u = LS.get("cl_demo_users", {})[me.email] || {};
    if (u.chat_bloqueado) throw new Error("CHAT: Você não pode enviar mensagens neste chat.");
    if (Date.now() - lastSent < 2000) throw new Error("CHAT: Calma! Espere 2 segundos entre as mensagens.");
    lastSent = Date.now();
    var msg = { id: Date.now(), live_id: liveId, user_id: me.id, nome: me.nome, equipe: me.equipe, mensagem: texto, created_at: new Date().toISOString() };
    mensagens(mensagens().concat(msg));
    avisar({ type: "msg", msg: msg });
    return msg;
  };

  API.listMateriais = async function (liveId) {
    return materiais()
      .filter(function (m) { return m.live_id === liveId && m.liberado; })
      .sort(function (a, b) { return a.ordem - b.ordem; });
  };
  API.urlMaterial = async function (m) {
    if (!m.arquivo_path) return m.arquivo_url;
    var data = LS.get("cl_demo_file_" + m.arquivo_path, null);
    if (!data) throw new Error("Arquivo não encontrado nesta demonstração.");
    return URL.createObjectURL(await (await fetch(data)).blob());
  };

  API.registrarAcesso = async function (liveId) {
    var me = await API.getProfile();
    var a = LS.get("cl_demo_acessos", []);
    a.push({ user_id: me.id, live_id: liveId, created_at: new Date().toISOString() });
    LS.set("cl_demo_acessos", a.slice(-500));
  };
  API.syncCRM = async function () {
    console.info("[CRM • demonstração] lead que seria enviado ao CRM:", await API.getProfile());
  };

  API.subscribeLive = function (live, me, h) {
    var timers = [];
    var tabId = Math.random().toString(36).slice(2);
    var peers = {};
    function countPeers() {
      var now = Date.now();
      Object.keys(peers).forEach(function (k) { if (now - peers[k] > 6000) delete peers[k]; });
      h.onPresence && h.onPresence(1 + Object.keys(peers).length);
    }
    function onEvent(e) {
      var d = e.data || {};
      if (d.type === "msg" && daLive(live.id)(d.msg) && h.onMessage) h.onMessage(d.msg);
      if (d.type === "del" && h.onDelete) h.onDelete(d.id);
      // o localStorage da outra aba pode levar um instante para chegar aqui
      if (d.type === "materiais" && d.live_id === live.id && h.onMateriais) setTimeout(h.onMateriais, 400);
      if (d.type === "live" && d.live.id === live.id && h.onLive) h.onLive(d.live);
      if (d.type === "ping" && d.tab !== tabId) { peers[d.tab] = Date.now(); countPeers(); }
    }
    if (bc) {
      bc.addEventListener("message", onEvent);
      var ping = function () { avisar({ type: "ping", tab: tabId }); countPeers(); };
      ping();
      timers.push(setInterval(ping, 3000));
    } else {
      h.onPresence && h.onPresence(1);
    }
    // Algumas mensagens simuladas para mostrar o chat em tempo real (só na aula de exemplo).
    var falas = [
      ["Camila Souza", "Que aula boa! Já anotei várias ideias."],
      ["Diego Martins", "Qual o investimento mínimo pra começar no Meta Ads?"],
      ["Equipe Concept", "Ótima pergunta, Diego! Vamos responder no próximo bloco.", true],
      ["Lívia Rocha", "Baixei a planilha, muito útil."],
    ];
    if (live.id === LIVE_DEMO && live.status === "ao_vivo" && !sessionStorage.getItem("cl_demo_sim")) {
      sessionStorage.setItem("cl_demo_sim", "1");
      falas.forEach(function (f, i) {
        timers.push(setTimeout(function () {
          var msg = { id: Date.now(), live_id: live.id, user_id: "sim" + i, nome: f[0], equipe: !!f[2], mensagem: f[1], created_at: new Date().toISOString() };
          mensagens(mensagens().concat(msg));
          avisar({ type: "msg", msg: msg });
          h.onMessage && h.onMessage(msg);
        }, 9000 + i * 11000));
      });
    }
    setTimeout(function () { h.onStatus && h.onStatus("SUBSCRIBED"); }, 300);
    return function () {
      if (bc) bc.removeEventListener("message", onEvent);
      timers.forEach(function (x) { clearTimeout(x); clearInterval(x); });
    };
  };

  // Ganchos usados pelo painel (api-admin.js) no modo demonstração.
  API._demo = { LS: LS, bc: bc, hash: hash, sessionFor: sessionFor, lives: lives, materiais: materiais, mensagens: mensagens, daLive: daLive, avisar: avisar };

  window.ConceptAPI = API;
})();
