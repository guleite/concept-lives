// ============================================================================
//  Edge Function "crm-lead" — envia o lead para o CRM da Concept
//
//  Chamada pelo site quando a pessoa entra na aula (logo após cadastro/login).
//  As chaves do CRM ficam SÓ aqui no servidor (Secrets), nunca no navegador.
//
//  Secrets (Supabase → Edge Functions → Secrets):
//    CRM_PROVIDER       "webhook" (padrão) | "rdstation" | "hubspot"
//    CRM_WEBHOOK_URL    URL que recebe o lead (n8n, Make, Zapier, Kommo, Pipedrive, RD CRM...)
//    CRM_WEBHOOK_TOKEN  (opcional) enviado como "Authorization: Bearer <token>"
//    RD_API_KEY         chave da API do RD Station Marketing (se CRM_PROVIDER=rdstation)
//    HUBSPOT_TOKEN      token de app privado do HubSpot (se CRM_PROVIDER=hubspot)
//
//  Eventos enviados:
//    "cadastro"     → primeira vez que o lead chega ao CRM
//    "acesso_live"  → a pessoa entrou em uma aula (no máximo 1 vez a cada 6h por aula)
// ============================================================================
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// O Supabase entrega as chaves à função sozinho. As novas (SUPABASE_SECRET_KEYS)
// substituem a service_role, que sai de linha no início de 2027.
function chaveSecreta(): string {
  try {
    const novas = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const chave = novas.default ?? Object.values(novas)[0];
    if (chave) return String(chave);
  } catch { /* projeto ainda sem as chaves novas */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

type Lead = {
  id: string;
  nome: string;
  email: string;
  whatsapp: string | null;
  empresa: string | null;
  consentimento: boolean;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  created_at: string;
  crm_cadastro_enviado: boolean;
  crm_ultimo_envio: string | null;
  crm_ultima_live: string | null;
};
type Live = { slug: string; titulo: string } | null;
type Resultado = { ok: boolean; detalhe?: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "método não permitido" }, 405);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, chaveSecreta(), {
      auth: { persistSession: false },
    });

    // 1) Quem está chamando? (token da sessão da pessoa)
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !auth?.user) return json({ error: "não autenticado" }, 401);

    const { live_id } = await req.json().catch(() => ({ live_id: null }));

    // 2) Dados confiáveis vêm do banco, não do navegador
    const { data: leadRow, error: leadErr } = await admin.from("leads").select("*").eq("id", auth.user.id).maybeSingle();
    if (leadErr || !leadRow) return json({ error: "lead não encontrado" }, 404);
    const lead = leadRow as Lead;

    let live: Live = null;
    if (live_id) {
      const { data } = await admin.from("lives").select("slug,titulo").eq("id", live_id).maybeSingle();
      live = data;
    }

    const evento = lead.crm_cadastro_enviado ? "acesso_live" : "cadastro";

    // 3) Evita mandar o mesmo acesso repetido (ex.: pessoa recarregando a página)
    if (evento === "acesso_live" && lead.crm_ultimo_envio && lead.crm_ultima_live === (live?.slug ?? null)) {
      const horas = (Date.now() - new Date(lead.crm_ultimo_envio).getTime()) / 36e5;
      if (horas < 6) return json({ ok: true, ignorado: true, evento });
    }

    // 4) Envia
    const provider = (Deno.env.get("CRM_PROVIDER") ?? "webhook").toLowerCase();
    let r: Resultado;
    if (provider === "rdstation") r = await rdStation(lead, live, evento);
    else if (provider === "hubspot") r = await hubspot(lead);
    else r = await webhook(lead, live, evento);

    // 5) Registra o resultado no lead
    await admin
      .from("leads")
      .update(
        r.ok
          ? {
              crm_status: "ok",
              crm_erro: null,
              crm_cadastro_enviado: true,
              crm_ultimo_envio: new Date().toISOString(),
              crm_ultima_live: live?.slug ?? null,
            }
          : { crm_status: "erro", crm_erro: (r.detalhe ?? "erro desconhecido").slice(0, 500) },
      )
      .eq("id", lead.id);

    return json({ ok: r.ok, evento }, r.ok ? 200 : 502);
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});

// ---------------------------------------------------------------------------
// Webhook genérico: funciona com n8n, Make, Zapier e a maioria dos CRMs
// ---------------------------------------------------------------------------
async function webhook(lead: Lead, live: Live, evento: string): Promise<Resultado> {
  const url = Deno.env.get("CRM_WEBHOOK_URL");
  if (!url) return { ok: false, detalhe: "Secret CRM_WEBHOOK_URL não configurado" };
  const token = Deno.env.get("CRM_WEBHOOK_TOKEN");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({
      evento,
      origem: "concept-lives",
      nome: lead.nome,
      email: lead.email,
      whatsapp: lead.whatsapp,
      empresa: lead.empresa,
      consentimento: lead.consentimento,
      utm: {
        source: lead.utm_source,
        medium: lead.utm_medium,
        campaign: lead.utm_campaign,
        content: lead.utm_content,
        term: lead.utm_term,
      },
      aula: live ? { slug: live.slug, titulo: live.titulo } : null,
      cadastrado_em: lead.created_at,
      enviado_em: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? { ok: true } : { ok: false, detalhe: `Webhook respondeu ${res.status}: ${(await res.text()).slice(0, 300)}` };
}

// ---------------------------------------------------------------------------
// RD Station Marketing — API de conversões
// ---------------------------------------------------------------------------
async function rdStation(lead: Lead, live: Live, evento: string): Promise<Resultado> {
  const key = Deno.env.get("RD_API_KEY");
  if (!key) return { ok: false, detalhe: "Secret RD_API_KEY não configurado" };
  const identificador = evento === "cadastro" ? "concept-lives-cadastro" : `concept-lives-${live?.slug ?? "acesso"}`;
  const payload: Record<string, unknown> = {
    conversion_identifier: identificador,
    name: lead.nome,
    email: lead.email,
    mobile_phone: lead.whatsapp ?? undefined,
    company_name: lead.empresa ?? undefined,
    tags: ["concept-lives", ...(live ? [`live-${live.slug}`] : [])],
    traffic_source: lead.utm_source ?? undefined,
    traffic_medium: lead.utm_medium ?? undefined,
    traffic_campaign: lead.utm_campaign ?? undefined,
    traffic_value: lead.utm_term ?? undefined,
    available_for_mailing: lead.consentimento,
  };
  if (lead.consentimento) payload.legal_bases = [{ category: "communications", type: "consent", status: "granted" }];
  const res = await fetch(`https://api.rd.services/platform/conversions?api_key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ event_type: "CONVERSION", event_family: "CDP", payload }),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? { ok: true } : { ok: false, detalhe: `RD Station respondeu ${res.status}: ${(await res.text()).slice(0, 300)}` };
}

// ---------------------------------------------------------------------------
// HubSpot — cria o contato como lead (ou atualiza, se o e-mail já existir)
// ---------------------------------------------------------------------------
async function hubspot(lead: Lead): Promise<Resultado> {
  const token = Deno.env.get("HUBSPOT_TOKEN");
  if (!token) return { ok: false, detalhe: "Secret HUBSPOT_TOKEN não configurado" };
  const [firstname, ...resto] = lead.nome.split(" ");
  const properties: Record<string, string> = {
    email: lead.email,
    firstname,
    lastname: resto.join(" "),
    phone: lead.whatsapp ?? "",
    company: lead.empresa ?? "",
  };
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  let res = await fetch("https://api.hubapi.com/crm/v3/objects/contacts", {
    method: "POST",
    headers,
    body: JSON.stringify({ properties: { ...properties, lifecyclestage: "lead" } }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 409) {
    res = await fetch(
      `https://api.hubapi.com/crm/v3/objects/contacts/${encodeURIComponent(lead.email)}?idProperty=email`,
      { method: "PATCH", headers, body: JSON.stringify({ properties }), signal: AbortSignal.timeout(8000) },
    );
  }
  return res.ok ? { ok: true } : { ok: false, detalhe: `HubSpot respondeu ${res.status}: ${(await res.text()).slice(0, 300)}` };
}
