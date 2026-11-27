-- ============================================================================
--  CONCEPT LIVES — banco de dados (Supabase / Postgres)
--  Como usar: Supabase → SQL Editor → New query → cole TUDO → Run.
--  Pode rodar de novo sem problema (o script é idempotente).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) LEADS — uma linha por pessoa cadastrada (criada automaticamente no cadastro)
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id                    uuid primary key references auth.users (id) on delete cascade,
  nome                  text not null,
  email                 text not null,
  whatsapp              text,
  empresa               text,
  consentimento         boolean not null default false,
  consentimento_em      timestamptz,
  utm_source            text,
  utm_medium            text,
  utm_campaign          text,
  utm_content           text,
  utm_term              text,
  equipe                boolean not null default false,  -- marque TRUE para quem é da Concept (selo no chat)
  crm_cadastro_enviado  boolean not null default false,
  crm_status            text,                            -- 'ok' | 'erro'
  crm_erro              text,
  crm_ultimo_envio      timestamptz,
  crm_ultima_live       text,
  ultimo_acesso         timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists leads_email_idx on public.leads (lower(email));

alter table public.leads enable row level security;
drop policy if exists "lead vê o próprio cadastro" on public.leads;
create policy "lead vê o próprio cadastro" on public.leads
  for select to authenticated using ((select auth.uid()) = id);
-- (sem policy de UPDATE/DELETE: a pessoa não altera campos como "equipe" ou os do CRM)

-- Cria o lead quando alguém se cadastra no site
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  consent boolean := coalesce((m ->> 'consentimento')::boolean, false);
begin
  insert into public.leads (
    id, nome, email, whatsapp, empresa, consentimento, consentimento_em,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term
  ) values (
    new.id,
    left(coalesce(nullif(trim(m ->> 'nome'), ''), split_part(new.email, '@', 1)), 80),
    new.email,
    left(m ->> 'whatsapp', 20),
    left(nullif(trim(m ->> 'empresa'), ''), 80),
    consent,
    case when consent then now() end,
    left(m ->> 'utm_source', 120), left(m ->> 'utm_medium', 120), left(m ->> 'utm_campaign', 120),
    left(m ->> 'utm_content', 120), left(m ->> 'utm_term', 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2) LIVES — cada aula. Para trocar de aula, edite/insira uma linha aqui.
-- ---------------------------------------------------------------------------
create table if not exists public.lives (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,                 -- usado no link: live.html?aula=<slug>
  titulo       text not null,
  descricao    text,
  professor    text,
  youtube_id   text,                                 -- ID ou link da live no YouTube
  status       text not null default 'agendada'
               check (status in ('agendada', 'ao_vivo', 'encerrada')),
  inicio_em    timestamptz,                          -- mostra contagem regressiva até começar
  chat_aberto  boolean not null default true,
  ativa        boolean not null default true,        -- FALSE esconde a aula do site
  created_at   timestamptz not null default now()
);

alter table public.lives enable row level security;
drop policy if exists "logados veem aulas ativas" on public.lives;
create policy "logados veem aulas ativas" on public.lives
  for select to authenticated using (ativa);

-- ---------------------------------------------------------------------------
-- 3) MATERIAIS — arquivos para baixar. "liberado = true" faz aparecer na hora.
-- ---------------------------------------------------------------------------
create table if not exists public.materiais (
  id           uuid primary key default gen_random_uuid(),
  live_id      uuid not null references public.lives (id) on delete cascade,
  titulo       text not null,
  descricao    text,
  arquivo_url  text not null,                        -- link direto do arquivo (Hostinger, Drive, Storage...)
  tipo         text default 'PDF',                   -- PDF, XLSX, ZIP, PPT...
  tamanho      text,                                 -- ex.: '4,2 MB'
  ordem        int not null default 0,
  liberado     boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists materiais_live_idx on public.materiais (live_id, ordem);

alter table public.materiais enable row level security;
drop policy if exists "logados veem materiais liberados" on public.materiais;
create policy "logados veem materiais liberados" on public.materiais
  for select to authenticated
  using (liberado and exists (select 1 from public.lives l where l.id = live_id and l.ativa));

-- ---------------------------------------------------------------------------
-- 4) CHAT
--    Moderação: para apagar uma mensagem, exclua a linha no Table Editor.
--    Ela some na hora da tela de todo mundo.
-- ---------------------------------------------------------------------------
create table if not exists public.chat_mensagens (
  id          bigint generated always as identity primary key,
  live_id     uuid not null references public.lives (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nome        text not null default '',
  equipe      boolean not null default false,
  mensagem    text not null check (char_length(mensagem) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index if not exists chat_live_idx on public.chat_mensagens (live_id, id desc);

alter table public.chat_mensagens enable row level security;
drop policy if exists "logados leem o chat" on public.chat_mensagens;
create policy "logados leem o chat" on public.chat_mensagens
  for select to authenticated
  using (exists (select 1 from public.lives l where l.id = live_id and l.ativa));
drop policy if exists "logados escrevem no chat aberto" on public.chat_mensagens;
create policy "logados escrevem no chat aberto" on public.chat_mensagens
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.lives l where l.id = live_id and l.ativa and l.chat_aberto)
  );

-- Preenche nome/selo a partir do cadastro (ninguém finge ser outra pessoa)
-- e segura flood: no máximo 1 mensagem a cada 2 segundos por pessoa.
create or replace function public.chat_antes_de_inserir()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.leads%rowtype;
begin
  select * into l from public.leads where id = new.user_id;
  new.nome := coalesce(l.nome, 'Participante');
  new.equipe := coalesce(l.equipe, false);
  new.mensagem := trim(new.mensagem);
  new.created_at := now();
  if exists (
    select 1 from public.chat_mensagens
    where user_id = new.user_id and created_at > now() - interval '2 seconds'
  ) then
    raise exception 'CHAT: Calma! Espere 2 segundos entre as mensagens.';
  end if;
  return new;
end;
$$;

drop trigger if exists chat_antes_de_inserir on public.chat_mensagens;
create trigger chat_antes_de_inserir
  before insert on public.chat_mensagens
  for each row execute function public.chat_antes_de_inserir();

-- ---------------------------------------------------------------------------
-- 5) ACESSOS — quem entrou em qual aula (presença, relatórios, remarketing)
-- ---------------------------------------------------------------------------
create table if not exists public.acessos (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  live_id     uuid not null references public.lives (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists acessos_live_idx on public.acessos (live_id, user_id);

alter table public.acessos enable row level security;
drop policy if exists "pessoa registra o próprio acesso" on public.acessos;
create policy "pessoa registra o próprio acesso" on public.acessos
  for insert to authenticated with check (user_id = (select auth.uid()));

create or replace function public.acesso_atualiza_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leads set ultimo_acesso = now() where id = new.user_id;
  return new;
end;
$$;

drop trigger if exists acesso_atualiza_lead on public.acessos;
create trigger acesso_atualiza_lead
  after insert on public.acessos
  for each row execute function public.acesso_atualiza_lead();

-- ---------------------------------------------------------------------------
-- 6) TEMPO REAL — chat, materiais e status da aula atualizam sem recarregar
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['chat_mensagens', 'materiais', 'lives'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7) AULA DE EXEMPLO (edite à vontade no Table Editor)
-- ---------------------------------------------------------------------------
insert into public.lives (slug, titulo, descricao, professor, youtube_id, status, inicio_em)
values (
  'aula-1',
  'Tráfego pago que vira venda: do clique ao cliente',
  'Uma aula prática sobre como planejar campanhas, ler métricas e transformar investimento em oportunidades de negócio.',
  'Equipe Concept',
  null,
  'agendada',
  now() + interval '2 days'
)
on conflict (slug) do nothing;

insert into public.materiais (live_id, titulo, descricao, arquivo_url, tipo, tamanho, ordem, liberado)
select l.id, x.titulo, x.descricao, x.url, x.tipo, x.tamanho, x.ordem, x.liberado
from public.lives l
cross join (values
  ('Slides da aula', 'Apresentação completa em PDF.', 'https://conceptagencia.com.br/', 'PDF', '4,2 MB', 1, true),
  ('Checklist de campanha', 'Os 25 pontos para revisar antes de publicar.', 'https://conceptagencia.com.br/', 'PDF', '1,1 MB', 2, false)
) as x (titulo, descricao, url, tipo, tamanho, ordem, liberado)
where l.slug = 'aula-1'
  and not exists (select 1 from public.materiais m where m.live_id = l.id);

-- ---------------------------------------------------------------------------
-- CONSULTAS ÚTEIS (rode no SQL Editor quando precisar)
-- ---------------------------------------------------------------------------
-- Leads com quantidade de aulas assistidas:
--   select l.nome, l.email, l.whatsapp, l.empresa, l.created_at, l.crm_status,
--          count(a.id) as acessos
--   from public.leads l left join public.acessos a on a.user_id = l.id
--   group by l.id order by l.created_at desc;
--
-- Quem participou de uma aula específica:
--   select distinct l.nome, l.email, l.whatsapp
--   from public.acessos a join public.leads l on l.id = a.user_id
--   join public.lives v on v.id = a.live_id where v.slug = 'aula-1';
--
-- Marcar alguém da Concept (aparece com selo "Concept" no chat):
--   update public.leads set equipe = true where email = 'fulano@conceptagencia.com.br';
--
-- Colocar a aula no ar:
--   update public.lives set status = 'ao_vivo', youtube_id = 'COLE_O_ID_AQUI' where slug = 'aula-1';
--
-- Liberar um material na hora:
--   update public.materiais set liberado = true where titulo = 'Checklist de campanha';
--
-- Leads que falharam no envio ao CRM:
--   select nome, email, crm_erro, crm_ultimo_envio from public.leads where crm_status = 'erro';
