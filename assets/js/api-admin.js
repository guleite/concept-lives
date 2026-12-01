/* ==========================================================================
   Concept Lives — operações do painel (só administradores)
   A permissão de verdade está no banco (regras do schema.sql): mesmo que
   alguém abra este arquivo, o Supabase recusa quem não é administrador.
   ========================================================================== */
(function () {
  "use strict";
  var API = window.ConceptAPI;
  var A = (API.admin = {});
  var LIMITE = 50 * 1024 * 1024;
  var CAMPOS_LIVE = ["titulo", "slug", "descricao", "professor", "youtube_id", "status", "inicio_em", "chat_aberto", "ativa"];
  var CAMPOS_MAT = ["live_id", "titulo", "descricao", "arquivo_url", "arquivo_path", "tipo", "tamanho", "ordem", "liberado"];

  A.slugify = function (s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  };
  A.tamanho = function (bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / 1048576).toFixed(1).replace(".", ",") + " MB";
  };
  A.extensao = function (nome) {
    var m = String(nome || "").split(/[?#]/)[0].match(/\.([a-z0-9]{1,5})$/i);
    return m ? m[1].toUpperCase() : "";
  };
  function so(campos, obj) {
    var o = {};
    campos.forEach(function (c) { if (obj[c] !== undefined) o[c] = obj[c]; });
    return o;
  }
  function aleatorio() {
    var b = new Uint8Array(6);
    crypto.getRandomValues(b);
    return Array.from(b).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
  }
  function caminhoArquivo(liveId, file) {
    var ext = A.extensao(file.name).toLowerCase();
    var base = A.slugify(file.name.replace(/\.[^.]*$/, "")) || "arquivo";
    return liveId + "/" + aleatorio() + "-" + base + (ext ? "." + ext : "");
  }

  /* ======================================================================
     SUPABASE
     ====================================================================== */
  if (API.mode === "supabase") {
    var sb = API.client;
    var pega = function (res) { if (res.error) throw res.error; return res.data; };

    // O Supabase devolve no máximo 1000 linhas por vez: busca em páginas.
    var todas = async function (montar) {
      var out = [], de = 0;
      for (;;) {
        var parte = pega(await montar().range(de, de + 999));
        out = out.concat(parte);
        if (parte.length < 1000) return out;
        de += 1000;
      }
    };

    A.listLives = async function () {
      var r = await Promise.all([
        todas(function () { return sb.from("lives").select("*").order("created_at", { ascending: false }).order("id"); }),
        todas(function () { return sb.from("painel_lives").select("*").order("id"); }),
      ]);
      var n = {};
      r[1].forEach(function (x) { n[x.id] = x; });
      return r[0].map(function (l) {
        var x = n[l.id] || {};
        return Object.assign({}, l, { pessoas: x.pessoas || 0, mensagens: x.mensagens || 0, materiais: x.materiais || 0 });
      });
    };
    A.saveLive = async function (l) {
      var d = so(CAMPOS_LIVE, l);
      return pega(l.id
        ? await sb.from("lives").update(d).eq("id", l.id).select("*").single()
        : await sb.from("lives").insert(d).select("*").single());
    };
    A.deleteLive = async function (id) {
      var arqs = pega(await sb.from("materiais").select("arquivo_path").eq("live_id", id).not("arquivo_path", "is", null));
      pega(await sb.from("lives").delete().eq("id", id).select("id").single());
      if (arqs.length) await sb.storage.from("materiais").remove(arqs.map(function (a) { return a.arquivo_path; }));
    };

    A.listMateriais = async function (liveId) {
      return pega(await sb.from("materiais").select("*").eq("live_id", liveId)
        .order("ordem", { ascending: true }).order("created_at", { ascending: true }));
    };
    A.saveMaterial = async function (m, file) {
      var d = so(CAMPOS_MAT, m), antigo = m._antigo || null, novo = null; // _antigo: arquivo que estava salvo
      if (file) {
        if (file.size > LIMITE) throw new Error("O arquivo é maior que o limite de 50 MB. Use um link do Google Drive.");
        novo = caminhoArquivo(m.live_id, file);
        pega(await sb.storage.from("materiais").upload(novo, file, { contentType: file.type || "application/octet-stream" }));
        d.arquivo_path = novo;
        d.arquivo_url = null;
      }
      try {
        var r = pega(m.id
          ? await sb.from("materiais").update(d).eq("id", m.id).select("*").single()
          : await sb.from("materiais").insert(d).select("*").single());
        // trocou o arquivo (ou virou link): apaga o antigo
        if (antigo && antigo !== r.arquivo_path) await sb.storage.from("materiais").remove([antigo]);
        return r;
      } catch (e) {
        if (novo) await sb.storage.from("materiais").remove([novo]);
        throw e;
      }
    };
    A.setMaterial = async function (m, patch) {
      return pega(await sb.from("materiais").update(so(CAMPOS_MAT, patch)).eq("id", m.id).select("*").single());
    };
    A.deleteMaterial = async function (m) {
      pega(await sb.from("materiais").delete().eq("id", m.id).select("id").single());
      if (m.arquivo_path) await sb.storage.from("materiais").remove([m.arquivo_path]);
    };

    A.deleteMessage = async function (m) {
      pega(await sb.from("chat_mensagens").delete().eq("id", m.id).select("id").single());
    };
    A.subscribeChat = function (liveId, h) {
      var ch = sb.channel("painel:" + liveId + ":" + aleatorio());
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_mensagens", filter: "live_id=eq." + liveId },
        function (p) { h.onMessage(p.new); });
      ch.on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_mensagens" },
        function (p) { if (p.old) h.onDelete(p.old.id); });
      ch.subscribe();
      return function () { sb.removeChannel(ch); };
    };

    A.listPresenca = function (liveId) {
      return todas(function () { return sb.from("painel_presenca").select("*").eq("live_id", liveId).order("primeiro_acesso").order("id"); });
    };
    A.listPessoas = function () {
      return todas(function () { return sb.from("painel_pessoas").select("*").order("created_at", { ascending: false }).order("id"); });
    };
    A.updatePessoa = async function (id, patch) {
      var d = so(["equipe", "admin", "chat_bloqueado"], patch);
      pega(await sb.from("leads").update(d).eq("id", id).select("id").single());
    };
    A.excluirPessoa = async function (id) { pega(await sb.rpc("admin_excluir_pessoa", { pessoa: id })); };

    A.saveConfig = async function (cfg) {
      var linhas = Object.keys(cfg).map(function (k) { return { chave: k, valor: cfg[k], updated_at: new Date().toISOString() }; });
      pega(await sb.from("configuracoes").upsert(linhas, { onConflict: "chave" }).select("chave"));
    };
    return;
  }

  /* ======================================================================
     DEMONSTRAÇÃO (tudo no navegador)
     ====================================================================== */
  var D = API._demo, LS = D.LS;
  var LIMITE_DEMO = 1024 * 1024;
  var usuarios = function () { return LS.get("cl_demo_users", {}); };
  var acessos = function () { return LS.get("cl_demo_acessos", []); };
  var copia = function (o) { return Object.assign({}, o); };

  // Na demonstração qualquer pessoa pode abrir o painel com um clique.
  A.entrarDemo = async function () {
    var u = usuarios();
    u["equipe@conceptagencia.com.br"] = Object.assign(u["equipe@conceptagencia.com.br"] || {}, {
      id: "demo-admin", nome: "Equipe Concept", email: "equipe@conceptagencia.com.br", equipe: true, admin: true,
      created_at: (u["equipe@conceptagencia.com.br"] || {}).created_at || new Date().toISOString(), senha: "-",
    });
    LS.set("cl_demo_users", u);
    LS.set("cl_demo_session", D.sessionFor(u["equipe@conceptagencia.com.br"]));
  };

  A.listLives = async function () {
    var ac = acessos();
    return D.lives().map(function (l) {
      var quem = {};
      ac.forEach(function (a) { if (a.live_id === l.id) quem[a.user_id] = 1; });
      return Object.assign({}, l, {
        pessoas: Object.keys(quem).length,
        mensagens: D.mensagens().filter(D.daLive(l.id)).length,
        materiais: D.materiais().filter(function (m) { return m.live_id === l.id; }).length,
      });
    }).sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
  };
  A.saveLive = async function (l) {
    var all = D.lives();
    if (all.some(function (x) { return x.slug === l.slug && x.id !== l.id; })) throw new Error("lives_slug_key");
    var r;
    if (l.id) {
      all = all.map(function (x) { return x.id === l.id ? (r = Object.assign({}, x, so(CAMPOS_LIVE, l))) : x; });
    } else {
      r = Object.assign({ id: "l_" + aleatorio(), created_at: new Date().toISOString(), status: "agendada", chat_aberto: true, ativa: true }, so(CAMPOS_LIVE, l));
      all = all.concat([r]);
    }
    D.lives(all);
    D.avisar({ type: "live", live: r });
    return copia(r);
  };
  A.deleteLive = async function (id) {
    D.lives(D.lives().filter(function (l) { return l.id !== id; }));
    D.materiais(D.materiais().filter(function (m) {
      if (m.live_id === id && m.arquivo_path) localStorage.removeItem("cl_demo_file_" + m.arquivo_path);
      return m.live_id !== id;
    }));
    D.mensagens(D.mensagens().filter(function (m) { return !D.daLive(id)(m); }));
    LS.set("cl_demo_acessos", acessos().filter(function (a) { return a.live_id !== id; }));
  };

  A.listMateriais = async function (liveId) {
    return D.materiais().filter(function (m) { return m.live_id === liveId; })
      .sort(function (a, b) { return a.ordem - b.ordem; }).map(copia);
  };
  A.saveMaterial = async function (m, file) {
    var d = so(CAMPOS_MAT, m);
    if (file) {
      if (file.size > LIMITE_DEMO) throw new Error("Na demonstração o arquivo pode ter até 1 MB. Com o Supabase ligado, até 50 MB.");
      d.arquivo_path = caminhoArquivo(m.live_id, file);
      d.arquivo_url = null;
      var data = await new Promise(function (ok, err) {
        var fr = new FileReader();
        fr.onload = function () { ok(fr.result); };
        fr.onerror = err;
        fr.readAsDataURL(file);
      });
      try { LS.set("cl_demo_file_" + d.arquivo_path, data); } catch (e) { throw new Error("A demonstração ficou sem espaço neste navegador."); }
    }
    var all = D.materiais(), r;
    if (m.id) {
      all = all.map(function (x) {
        if (x.id !== m.id) return x;
        r = Object.assign({}, x, d);
        if (x.arquivo_path && x.arquivo_path !== r.arquivo_path) localStorage.removeItem("cl_demo_file_" + x.arquivo_path);
        return r;
      });
    } else {
      r = Object.assign({ id: "m_" + aleatorio(), created_at: new Date().toISOString(), liberado: true }, d);
      all = all.concat([r]);
    }
    D.materiais(all);
    D.avisar({ type: "materiais", live_id: r.live_id });
    return copia(r);
  };
  A.setMaterial = function (m, patch) { return A.saveMaterial(Object.assign({ id: m.id, live_id: m.live_id }, patch)); };
  A.deleteMaterial = async function (m) {
    if (m.arquivo_path) localStorage.removeItem("cl_demo_file_" + m.arquivo_path);
    D.materiais(D.materiais().filter(function (x) { return x.id !== m.id; }));
    D.avisar({ type: "materiais", live_id: m.live_id });
  };

  A.deleteMessage = async function (m) {
    D.mensagens(D.mensagens().filter(function (x) { return x.id !== m.id; }));
    D.avisar({ type: "del", id: m.id });
  };
  A.subscribeChat = function (liveId, h) {
    if (!D.bc) return function () {};
    var on = function (e) {
      var d = e.data || {};
      if (d.type === "msg" && D.daLive(liveId)(d.msg)) h.onMessage(d.msg);
      if (d.type === "del") h.onDelete(d.id);
    };
    D.bc.addEventListener("message", on);
    return function () { D.bc.removeEventListener("message", on); };
  };

  A.listPresenca = async function (liveId) {
    var por = {}, u = usuarios(), ids = {};
    Object.keys(u).forEach(function (k) { ids[u[k].id] = u[k]; });
    acessos().forEach(function (a) {
      if (a.live_id !== liveId || !ids[a.user_id]) return;
      var p = por[a.user_id] || (por[a.user_id] = Object.assign({}, so(["id", "nome", "email", "whatsapp", "empresa"], ids[a.user_id]), { primeiro_acesso: a.created_at, entradas: 0 }));
      p.entradas++;
    });
    return Object.keys(por).map(function (k) { return por[k]; });
  };
  A.listPessoas = async function () {
    var u = usuarios(), ac = acessos();
    return Object.keys(u).map(function (k) {
      var p = u[k], aulas = {};
      ac.forEach(function (a) { if (a.user_id === p.id) aulas[a.live_id] = 1; });
      return Object.assign(so(["id", "nome", "email", "whatsapp", "empresa", "consentimento", "equipe", "admin", "chat_bloqueado", "created_at"], p), {
        aulas: Object.keys(aulas).length, utm_source: (p.utm || {}).utm_source, utm_campaign: (p.utm || {}).utm_campaign, crm_status: null,
      });
    }).sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
  };
  A.updatePessoa = async function (id, patch) {
    var u = usuarios();
    Object.keys(u).forEach(function (k) { if (u[k].id === id) Object.assign(u[k], so(["equipe", "admin", "chat_bloqueado"], patch)); });
    LS.set("cl_demo_users", u);
  };
  A.excluirPessoa = async function (id) {
    var u = usuarios();
    Object.keys(u).forEach(function (k) { if (u[k].id === id) delete u[k]; });
    LS.set("cl_demo_users", u);
    LS.set("cl_demo_acessos", acessos().filter(function (a) { return a.user_id !== id; }));
    D.mensagens(D.mensagens().filter(function (m) { return m.user_id !== id; }));
  };
  A.saveConfig = async function (cfg) { LS.set("cl_demo_config", Object.assign(LS.get("cl_demo_config", {}), cfg)); };
})();
