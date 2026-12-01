-- ============================================================================
--  CONCEPT LIVES — banco de dados (Supabase / Postgres)
--  Como usar: Supabase → SQL Editor → New query → cole TUDO → Run.
--  Pode rodar de novo sem problema: nada é apagado nem duplicado.
--
--  DEPOIS DE RODAR, vire administrador (uma vez só):
--    1) cadastre-se normalmente pela tela de entrada do site;
--    2) rode aqui, com o e-mail que você acabou de cadastrar:
--
--       update public.leads set admin = true, equipe = true
--       where email = 'seu-email@conceptagencia.com.br';
--
--  A partir daí, tudo é feito pelo painel (admin.html), sem SQL.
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
  crm_cadastro_enviado  boolean not null default false,
  crm_status            text,                            -- 'ok' | 'erro'
  crm_erro              text,
  crm_ultimo_envio      timestamptz,
  crm_ultima_live       text,
  ultimo_acesso         timestamptz,
  created_at            timestamptz not null default now()
);
alter table public.leads add column if not exists equipe         boolean not null default false; -- selo "Concept" no chat
alter table public.leads add column if not exists admin          boolean not null default false; -- acesso ao painel
alter table public.leads add column if not exists chat_bloqueado boolean not null default false; -- silenciado no chat
create index if not exists leads_email_idx on public.leads (lower(email));
alter table public.leads enable row level security;

-- Quem está conectado é administrador?
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.leads where id = (select auth.uid()) and admin);
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Pelo site, ninguém cria nem apaga leads direto; e o administrador só pode
-- mudar estes três campos (o resto vem do cadastro ou do servidor).
revoke insert, update, delete, truncate on public.leads from anon, authenticated;
grant update (equipe, admin, chat_bloqueado) on public.leads to authenticated;

drop policy if exists "lead vê o próprio cadastro" on public.leads;
create policy "lead vê o próprio cadastro" on public.leads
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "admin vê todos os leads" on public.leads;
create policy "admin vê todos os leads" on public.leads
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admin ajusta leads" on public.leads;
create policy "admin ajusta leads" on public.leads
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Cria o lead quando alguém se cadastra no site
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  consent boolean := coalesce(m ->> 'consentimento', 'false') = 'true';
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
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Excluir o cadastro de uma pessoa (pedido de LGPD). Apaga tudo dela.
create or replace function public.admin_excluir_pessoa(pessoa uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem excluir cadastros.';
  end if;
  if pessoa = (select auth.uid()) then
    raise exception 'Você não pode excluir o seu próprio cadastro.';
  end if;
  delete from auth.users where id = pessoa;
end;
$$;
revoke all on function public.admin_excluir_pessoa(uuid) from public, anon;
grant execute on function public.admin_excluir_pessoa(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) LIVES — cada aula (cadastradas pelo painel)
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
drop policy if exists "admin gerencia aulas" on public.lives;
create policy "admin gerencia aulas" on public.lives
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 3) MATERIAIS — arquivos para baixar. "liberado = true" faz aparecer na hora.
--    O arquivo pode ser enviado pelo painel (arquivo_path) ou ser um link (arquivo_url).
-- ---------------------------------------------------------------------------
create table if not exists public.materiais (
  id           uuid primary key default gen_random_uuid(),
  live_id      uuid not null references public.lives (id) on delete cascade,
  titulo       text not null,
  descricao    text,
  arquivo_url  text,
  tipo         text default 'PDF',
  tamanho      text,
  ordem        int not null default 0,
  liberado     boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table public.materiais alter column arquivo_url drop not null;
alter table public.materiais add column if not exists arquivo_path text;
alter table public.materiais drop constraint if exists materiais_tem_arquivo;
alter table public.materiais add constraint materiais_tem_arquivo
  check (arquivo_url is not null or arquivo_path is not null);
create index if not exists materiais_live_idx on public.materiais (live_id, ordem);

alter table public.materiais enable row level security;
drop policy if exists "logados veem materiais liberados" on public.materiais;
create policy "logados veem materiais liberados" on public.materiais
  for select to authenticated
  using (liberado and exists (select 1 from public.lives l where l.id = live_id and l.ativa));
drop policy if exists "admin gerencia materiais" on public.materiais;
create policy "admin gerencia materiais" on public.materiais
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Pasta protegida dos arquivos enviados pelo painel (até 50 MB cada).
-- Só baixa quem está conectado, e só o que já foi liberado.
insert into storage.buckets (id, name, public, file_size_limit)
values ('materiais', 'materiais', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "admin gerencia arquivos de materiais" on storage.objects;
create policy "admin gerencia arquivos de materiais" on storage.objects
  for all to authenticated
  using (bucket_id = 'materiais' and (select public.is_admin()))
  with check (bucket_id = 'materiais' and (select public.is_admin()));
drop policy if exists "logados baixam materiais liberados" on storage.objects;
create policy "logados baixam materiais liberados" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materiais'
    and exists (
      select 1 from public.materiais m
      join public.lives l on l.id = m.live_id
      where m.arquivo_path = objects.name and m.liberado and l.ativa
    )
  );

-- ---------------------------------------------------------------------------
-- 4) CHAT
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
drop policy if exists "admin lê o chat" on public.chat_mensagens;
create policy "admin lê o chat" on public.chat_mensagens
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admin apaga mensagens" on public.chat_mensagens;
create policy "admin apaga mensagens" on public.chat_mensagens
  for delete to authenticated using ((select public.is_admin()));

-- Preenche nome/selo a partir do cadastro (ninguém finge ser outra pessoa),
-- barra quem foi silenciado e segura flood (1 mensagem a cada 2 segundos).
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
  if coalesce(l.chat_bloqueado, false) then
    raise exception 'CHAT: Você não pode enviar mensagens neste chat.';
  end if;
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
revoke all on function public.chat_antes_de_inserir() from public, anon, authenticated;

drop trigger if exists chat_antes_de_inserir on public.chat_mensagens;
create trigger chat_antes_de_inserir
  before insert on public.chat_mensagens
  for each row execute function public.chat_antes_de_inserir();

-- ---------------------------------------------------------------------------
-- 5) ACESSOS — quem entrou em qual aula (presença e relatórios)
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
drop policy if exists "admin vê os acessos" on public.acessos;
create policy "admin vê os acessos" on public.acessos
  for select to authenticated using ((select public.is_admin()));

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
revoke all on function public.acesso_atualiza_lead() from public, anon, authenticated;

drop trigger if exists acesso_atualiza_lead on public.acessos;
create trigger acesso_atualiza_lead
  after insert on public.acessos
  for each row execute function public.acesso_atualiza_lead();

-- ---------------------------------------------------------------------------
-- 6) CONFIGURAÇÕES — textos da tela de entrada, editados no painel
-- ---------------------------------------------------------------------------
create table if not exists public.configuracoes (
  chave       text primary key,
  valor       text not null default '',
  updated_at  timestamptz not null default now()
);
alter table public.configuracoes enable row level security;
drop policy if exists "todos leem as configurações" on public.configuracoes;
create policy "todos leem as configurações" on public.configuracoes
  for select to anon, authenticated using (true);
drop policy if exists "admin edita as configurações" on public.configuracoes;
create policy "admin edita as configurações" on public.configuracoes
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 7) VISÕES DO PAINEL — respeitam as regras acima (só o admin vê os dados)
-- ---------------------------------------------------------------------------
drop view if exists public.painel_lives;
create view public.painel_lives with (security_invoker = true) as
select
  l.id,
  (select count(distinct a.user_id) from public.acessos a where a.live_id = l.id) as pessoas,
  (select count(*) from public.chat_mensagens c where c.live_id = l.id)           as mensagens,
  (select count(*) from public.materiais m where m.live_id = l.id)                as materiais
from public.lives l;

drop view if exists public.painel_presenca;
create view public.painel_presenca with (security_invoker = true) as
select
  a.live_id, p.id, p.nome, p.email, p.whatsapp, p.empresa,
  min(a.created_at) as primeiro_acesso,
  count(*)          as entradas
from public.acessos a
join public.leads p on p.id = a.user_id
group by a.live_id, p.id;

drop view if exists public.painel_pessoas;
create view public.painel_pessoas with (security_invoker = true) as
select
  p.id, p.nome, p.email, p.whatsapp, p.empresa, p.consentimento, p.consentimento_em,
  p.utm_source, p.utm_medium, p.utm_campaign,
  p.equipe, p.admin, p.chat_bloqueado, p.crm_status, p.crm_erro, p.ultimo_acesso, p.created_at,
  (select count(distinct a.live_id) from public.acessos a where a.user_id = p.id) as aulas
from public.leads p;

revoke all on public.painel_lives, public.painel_presenca, public.painel_pessoas from anon;
grant select on public.painel_lives, public.painel_presenca, public.painel_pessoas to authenticated;

-- ---------------------------------------------------------------------------
-- 8) TEMPO REAL — chat, materiais e status da aula atualizam sem recarregar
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
