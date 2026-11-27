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
    if (low.indexOf("row-level security") > -1) return "O chat desta aula está fechado no momento.";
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
      var res = await sb.from("leads").select("id,nome,email,equipe").eq("id", s.user.id).maybeSingle();
      if (res.data) return res.data;
      var md = s.user.user_metadata || {};
      return { id: s.user.id, nome: md.nome || s.user.email.split("@")[0], email: s.user.email, equipe: false };
    };

    API.getLive = async function (slug) {
      var q = sb.from("lives").select("*").eq("ativa", true);
      if (slug) q = q.eq("slug", slug);
      else q = q.order("inicio_em", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
      var res = await q.limit(1).maybeSingle();
      if (res.error) throw res.error;
      return res.data;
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
      var res = await sb.from("materiais").select("id,titulo,descricao,arquivo_url,tipo,tamanho,ordem")
        .eq("live_id", liveId).order("ordem", { ascending: true }).order("created_at", { ascending: true });
      if (res.error) throw res.error;
      return res.data;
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
    return { id: s.user.id, nome: u.nome || s.user.user_metadata.nome, email: s.user.email, equipe: false };
  };

  API.getLive = async function () { await wait(250); return Object.assign({}, demo.live); };

  function seedMessages() {
    var msgs = LS.get("cl_demo_msgs", null);
    if (msgs) return msgs;
    var t = Date.now();
    msgs = [
      { id: 1, user_id: "equipe", nome: "Equipe Concept", equipe: true, mensagem: "Sejam bem-vindos! Deixem aqui de onde vocês estão assistindo.", created_at: new Date(t - 9 * 60000).toISOString() },
      { id: 2, user_id: "p1", nome: "Mariana Lopes", equipe: false, mensagem: "Brasília, Asa Norte!", created_at: new Date(t - 8 * 60000).toISOString() },
      { id: 3, user_id: "p2", nome: "Rafael Tavares", equipe: false, mensagem: "Boa tarde, pessoal. Vai ter o material depois?", created_at: new Date(t - 6 * 60000).toISOString() },
      { id: 4, user_id: "equipe", nome: "Equipe Concept", equipe: true, mensagem: "Vai sim, Rafael! Os materiais aparecem logo abaixo do vídeo.", created_at: new Date(t - 5 * 60000).toISOString() },
    ];
    LS.set("cl_demo_msgs", msgs);
    return msgs;
  }

  API.listMessages = async function () { return seedMessages().slice(-80); };
  API.listMessagesSince = async function (liveId, afterId) {
    return seedMessages().filter(function (m) { return m.id > (afterId || 0); });
  };

  var lastSent = 0;
  API.sendMessage = async function (liveId, texto) {
    if (Date.now() - lastSent < 2000) throw new Error("CHAT: Calma! Espere 2 segundos entre as mensagens.");
    lastSent = Date.now();
    var me = await API.getProfile();
    var msgs = seedMessages();
    var msg = { id: Date.now(), user_id: me.id, nome: me.nome, equipe: false, mensagem: texto, created_at: new Date().toISOString() };
    msgs.push(msg);
    LS.set("cl_demo_msgs", msgs.slice(-200));
    if (bc) bc.postMessage({ type: "msg", msg: msg });
    return msg;
  };

  // Na demonstração, o 3º material é "liberado ao vivo" 20s depois de abrir a página.
  var demoStart = Date.now();
  API.listMateriais = async function () {
    var list = (demo.materiais || []).slice();
    return Date.now() - demoStart > 20000 ? list : list.slice(0, Math.max(0, list.length - 1));
  };

  API.registrarAcesso = async function () {};
  API.syncCRM = async function (liveId) {
    var me = await API.getProfile();
    var log = LS.get("cl_demo_crm_log", []);
    log.push({ email: me && me.email, live: liveId, em: new Date().toISOString() });
    LS.set("cl_demo_crm_log", log.slice(-50));
    console.info("[CRM • demonstração] lead que seria enviado ao CRM:", me);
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
    if (bc) {
      bc.onmessage = function (e) {
        var d = e.data || {};
        if (d.type === "msg" && h.onMessage) h.onMessage(d.msg);
        if (d.type === "ping" && d.tab !== tabId) { peers[d.tab] = Date.now(); countPeers(); }
      };
      var ping = function () { bc.postMessage({ type: "ping", tab: tabId }); countPeers(); };
      ping();
      timers.push(setInterval(ping, 3000));
    } else {
      h.onPresence && h.onPresence(1);
    }
    // Algumas mensagens simuladas para mostrar o chat em tempo real.
    var falas = [
      ["Camila Souza", "Que aula boa! Já anotei várias ideias."],
      ["Diego Martins", "Qual o investimento mínimo pra começar no Meta Ads?"],
      ["Equipe Concept", "Ótima pergunta, Diego! Vamos responder no próximo bloco.", true],
      ["Lívia Rocha", "Baixei a planilha, muito útil."],
    ];
    if (!sessionStorage.getItem("cl_demo_sim")) {
      sessionStorage.setItem("cl_demo_sim", "1");
      falas.forEach(function (f, i) {
        timers.push(setTimeout(function () {
          var msg = { id: Date.now(), user_id: "sim" + i, nome: f[0], equipe: !!f[2], mensagem: f[1], created_at: new Date().toISOString() };
          h.onMessage && h.onMessage(msg);
        }, 9000 + i * 11000));
      });
    }
    timers.push(setTimeout(function () { h.onMateriais && h.onMateriais(); }, 20500));
    setTimeout(function () { h.onStatus && h.onStatus("SUBSCRIBED"); }, 300);
    return function () { timers.forEach(function (t) { clearTimeout(t); clearInterval(t); }); };
  };

  window.ConceptAPI = API;
})();
