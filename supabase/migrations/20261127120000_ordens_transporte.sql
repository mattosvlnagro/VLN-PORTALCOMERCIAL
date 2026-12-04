-- =====================================================================
-- Portal Comercial WK — Ordens de carregamento para transportadoras
-- Ordem → cargas → itens (pedido do WK + item + quantidade reservada).
-- Ordem "aberta" reserva a quantidade no pedido; "carregada" ou "cancelada" libera.
-- Nada é enviado ao WK: os pedidos só são lidos de lá.
-- Sem acesso para "anon"; leitura e gravação controladas pelas páginas do perfil.
-- =====================================================================

-- o usuário logado pode ver (ou editar) a página?  (admin pode tudo)
create or replace function public.pode_pagina(_page text, _editar boolean default false)
returns boolean
language sql stable security definer set search_path = public
as $$
  select
    public.has_role(auth.uid(), 'admin')
    or exists (
      select 1
      from public.profiles p
      join public.perfil_paginas pp on pp.perfil_id = p.perfil_id
      where p.id = auth.uid() and pp.page_key = _page and pp.pode_ver
        and (not _editar or pp.pode_editar)
    )
    or exists (
      select 1
      from public.page_permissions x
      where x.user_id = auth.uid() and x.page_key = _page and x.allowed
        and (not _editar or x.can_edit)
    );
$$;
revoke all on function public.pode_pagina(text, boolean) from public, anon;
grant execute on function public.pode_pagina(text, boolean) to authenticated, service_role;

create sequence if not exists public.ordens_transporte_numero_seq start 1;

create table if not exists public.ordens_transporte (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.ordens_transporte_numero_seq'),
  transportadora text not null check (length(trim(transportadora)) > 0),
  transportadora_id text,
  data_prevista date,
  status text not null default 'aberta' check (status in ('aberta', 'carregada', 'cancelada')),
  observacao text,
  criado_por uuid default auth.uid() references auth.users(id) on delete set null,
  criado_por_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter sequence public.ordens_transporte_numero_seq owned by public.ordens_transporte.numero;

create table if not exists public.ordem_cargas (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens_transporte(id) on delete cascade,
  sequencia int not null check (sequencia > 0),
  descricao text,
  data_carregamento date,
  unique (ordem_id, sequencia)
);

create table if not exists public.ordem_itens (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens_transporte(id) on delete cascade,
  carga_id uuid not null references public.ordem_cargas(id) on delete cascade,
  pedido_id text not null,
  pedido_numero text not null,
  pedido_item int not null,
  cliente text,
  uf text,
  municipio text,
  produto_codigo text,
  produto text,
  unidade text,
  categoria text,
  quantidade numeric(14, 3) not null check (quantidade > 0),
  created_at timestamptz not null default now()
);
create index if not exists ordem_itens_pedido_idx on public.ordem_itens (pedido_id, pedido_item);
create index if not exists ordem_itens_ordem_idx on public.ordem_itens (ordem_id);
create index if not exists ordem_cargas_ordem_idx on public.ordem_cargas (ordem_id);
create index if not exists ordens_status_idx on public.ordens_transporte (status);

-- updated_at automático
create or replace function public.toca_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ordens_transporte_updated on public.ordens_transporte;
create trigger ordens_transporte_updated before update on public.ordens_transporte
  for each row execute function public.toca_updated_at();

-- permissões (só usuários logados; nada para anon)
revoke all on public.ordens_transporte, public.ordem_cargas, public.ordem_itens from public, anon;
revoke all on sequence public.ordens_transporte_numero_seq from public, anon;
grant select, insert, update, delete on public.ordens_transporte, public.ordem_cargas,
  public.ordem_itens to authenticated;
revoke truncate, trigger, references on public.ordens_transporte, public.ordem_cargas,
  public.ordem_itens from authenticated;
grant usage, select on sequence public.ordens_transporte_numero_seq to authenticated;
grant all on public.ordens_transporte, public.ordem_cargas, public.ordem_itens to service_role;
grant usage, select on sequence public.ordens_transporte_numero_seq to service_role;

alter table public.ordens_transporte enable row level security;
alter table public.ordem_cargas enable row level security;
alter table public.ordem_itens enable row level security;

-- ler: quem vê Ordens ou Pedidos (Pedidos mostra a quantidade reservada)
-- gravar: quem pode EDITAR a página Ordens
do $$
declare t text;
begin
  foreach t in array array['ordens_transporte', 'ordem_cargas', 'ordem_itens'] loop
    execute format('drop policy if exists "%1$s: ler" on public.%1$I', t);
    execute format(
      'create policy "%1$s: ler" on public.%1$I for select to authenticated
         using (public.pode_pagina(''wk_ordens'') or public.pode_pagina(''wk_pedidos''))', t);
    execute format('drop policy if exists "%1$s: incluir" on public.%1$I', t);
    execute format(
      'create policy "%1$s: incluir" on public.%1$I for insert to authenticated
         with check (public.pode_pagina(''wk_ordens'', true))', t);
    execute format('drop policy if exists "%1$s: alterar" on public.%1$I', t);
    execute format(
      'create policy "%1$s: alterar" on public.%1$I for update to authenticated
         using (public.pode_pagina(''wk_ordens'', true))
         with check (public.pode_pagina(''wk_ordens'', true))', t);
    execute format('drop policy if exists "%1$s: excluir" on public.%1$I', t);
    execute format(
      'create policy "%1$s: excluir" on public.%1$I for delete to authenticated
         using (public.pode_pagina(''wk_ordens'', true))', t);
  end loop;
end $$;

-- perfis existentes: "edição" pode editar Ordens; "visualização" só vê
insert into public.perfil_paginas (perfil_id, page_key, pode_ver, pode_editar)
select p.id, 'wk_ordens', true, p.nome = 'Comercial - edição'
from public.perfis_acesso p
where p.nome in ('Comercial - visualização', 'Comercial - edição')
on conflict (perfil_id, page_key) do nothing;
