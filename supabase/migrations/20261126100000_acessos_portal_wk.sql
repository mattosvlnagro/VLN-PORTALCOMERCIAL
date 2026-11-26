-- =====================================================================
-- Portal Comercial WK — login e controle de acesso
-- O Supabase guarda SÓ usuários, papéis e permissões; os dados vêm do WK.
-- Nada aqui é acessível sem login (sem políticas para "anon").
-- =====================================================================

-- papéis
do $$ begin
  create type public.app_role as enum ('admin', 'user');
exception when duplicate_object then null; end $$;

-- perfis de acesso (modelos): quais páginas o perfil vê e quais pode editar
create table if not exists public.perfis_acesso (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  descricao text,
  created_at timestamptz not null default now()
);

create table if not exists public.perfil_paginas (
  perfil_id uuid not null references public.perfis_acesso(id) on delete cascade,
  page_key text not null,
  pode_ver boolean not null default true,
  pode_editar boolean not null default false,
  primary key (perfil_id, page_key),
  constraint editar_exige_ver check (not pode_editar or pode_ver)
);

-- dados do usuário (criado automaticamente no cadastro)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  perfil_id uuid references public.perfis_acesso(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);

-- liberações extras por usuário (além do perfil): ver (allowed) e editar (can_edit)
create table if not exists public.page_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  page_key text not null,
  allowed boolean not null default true,
  can_edit boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, page_key),
  constraint editar_exige_ver check (not can_edit or allowed)
);

-- verificação de papel sem recursão nas políticas
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke all on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

-- cria o profile quando um usuário é cadastrado
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------ segurança (RLS) ------------------------------
alter table public.perfis_acesso   enable row level security;
alter table public.perfil_paginas  enable row level security;
alter table public.profiles        enable row level security;
alter table public.user_roles      enable row level security;
alter table public.page_permissions enable row level security;

revoke all on public.perfis_acesso, public.perfil_paginas, public.profiles,
  public.user_roles, public.page_permissions from anon;

-- usuários logados acessam as tabelas (o RLS decide o que cada um vê/altera);
-- TRUNCATE ignora o RLS, então fica só com o servidor (service_role)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.perfis_acesso, public.perfil_paginas,
  public.profiles, public.user_roles, public.page_permissions to authenticated;
revoke truncate, trigger, references on public.perfis_acesso, public.perfil_paginas,
  public.profiles, public.user_roles, public.page_permissions from authenticated;
grant all on public.perfis_acesso, public.perfil_paginas, public.profiles,
  public.user_roles, public.page_permissions to service_role;

-- perfis de acesso: qualquer usuário logado lê; só administrador altera
drop policy if exists "perfis: ler (logado)" on public.perfis_acesso;
create policy "perfis: ler (logado)" on public.perfis_acesso
  for select to authenticated using (true);
drop policy if exists "perfis: admin altera" on public.perfis_acesso;
create policy "perfis: admin altera" on public.perfis_acesso
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "perfil_paginas: ler (logado)" on public.perfil_paginas;
create policy "perfil_paginas: ler (logado)" on public.perfil_paginas
  for select to authenticated using (true);
drop policy if exists "perfil_paginas: admin altera" on public.perfil_paginas;
create policy "perfil_paginas: admin altera" on public.perfil_paginas
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- profiles: cada um lê o seu; administrador lê e altera todos
drop policy if exists "profiles: ler o próprio" on public.profiles;
create policy "profiles: ler o próprio" on public.profiles
  for select to authenticated using (id = auth.uid() or public.has_role(auth.uid(), 'admin'));
drop policy if exists "profiles: admin altera" on public.profiles;
create policy "profiles: admin altera" on public.profiles
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- papéis: cada um lê o seu; administrador gerencia
drop policy if exists "user_roles: ler o próprio" on public.user_roles;
create policy "user_roles: ler o próprio" on public.user_roles
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
drop policy if exists "user_roles: admin altera" on public.user_roles;
create policy "user_roles: admin altera" on public.user_roles
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- liberações por usuário: cada um lê as suas; administrador gerencia
drop policy if exists "page_permissions: ler as próprias" on public.page_permissions;
create policy "page_permissions: ler as próprias" on public.page_permissions
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
drop policy if exists "page_permissions: admin altera" on public.page_permissions;
create policy "page_permissions: admin altera" on public.page_permissions
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- ------------------------------ perfis iniciais ------------------------------
insert into public.perfis_acesso (nome, descricao) values
  ('Comercial - visualização', 'Vê notas fiscais, pedidos, faturamento e carteira; não edita'),
  ('Comercial - edição', 'Vê e pode editar (quando a edição existir) notas, pedidos, faturamento e carteira')
on conflict (nome) do nothing;

insert into public.perfil_paginas (perfil_id, page_key, pode_ver, pode_editar)
select p.id, k.page_key, true, p.nome = 'Comercial - edição'
from public.perfis_acesso p
cross join (values ('wk_notas'), ('wk_pedidos'), ('wk_faturamento'), ('wk_carteira')) as k(page_key)
where p.nome in ('Comercial - visualização', 'Comercial - edição')
on conflict (perfil_id, page_key) do nothing;
