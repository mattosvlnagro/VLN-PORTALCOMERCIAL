-- =====================================================================
-- Cadência × Ordens de carregamento + link público da cadência.
--  - um veículo pode ter várias ordens (várias entregas): ordens_transporte.veiculo_id
--  - ao ligar a primeira ordem, o veículo em CHECKIN passa para PATIO (com o horário)
--  - quem vê a Cadência (ex.: Balança) lê as ordens ligadas a um veículo (para imprimir/baixar)
--  - link público (sem login) para a fábrica acompanhar: token guardado aqui, lido só pelo servidor
-- Nada é enviado ao WK.
-- =====================================================================

alter table public.ordens_transporte
  add column if not exists veiculo_id uuid references public.cadencia_veiculos(id) on delete set null,
  add column if not exists veiculo_ligado_em timestamptz;
create index if not exists ordens_transporte_veiculo_idx on public.ordens_transporte (veiculo_id);

-- ordem ligada a um veículo: guarda a hora e leva o veículo de CHECKIN para PATIO
create or replace function public.ordem_liga_veiculo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.veiculo_id is not null
     and (tg_op = 'INSERT' or new.veiculo_id is distinct from old.veiculo_id) then
    new.veiculo_ligado_em := now();
  elsif new.veiculo_id is null then
    new.veiculo_ligado_em := null;
  end if;
  return new;
end $$;
revoke all on function public.ordem_liga_veiculo() from public, anon;

create or replace function public.ordem_veiculo_patio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.veiculo_id is not null
     and (tg_op = 'INSERT' or new.veiculo_id is distinct from old.veiculo_id) then
    update public.cadencia_veiculos
       set status = 'PATIO', atualizado_por_email = coalesce(new.criado_por_email, atualizado_por_email)
     where id = new.veiculo_id and status = 'CHECKIN';
  end if;
  return new;
end $$;
revoke all on function public.ordem_veiculo_patio() from public, anon;

drop trigger if exists ordens_transporte_liga_veiculo on public.ordens_transporte;
create trigger ordens_transporte_liga_veiculo before insert or update of veiculo_id on public.ordens_transporte
  for each row execute function public.ordem_liga_veiculo();
drop trigger if exists ordens_transporte_veiculo_patio on public.ordens_transporte;
create trigger ordens_transporte_veiculo_patio after insert or update of veiculo_id on public.ordens_transporte
  for each row execute function public.ordem_veiculo_patio();

-- leitura das ordens ligadas a veículos por quem vê a Cadência (somam com as políticas existentes)
drop policy if exists "ordens_transporte: ler (cadência)" on public.ordens_transporte;
create policy "ordens_transporte: ler (cadência)" on public.ordens_transporte for select to authenticated
  using (veiculo_id is not null and public.pode_pagina('wk_cadencia'));
drop policy if exists "ordem_cargas: ler (cadência)" on public.ordem_cargas;
create policy "ordem_cargas: ler (cadência)" on public.ordem_cargas for select to authenticated
  using (public.pode_pagina('wk_cadencia') and exists (
    select 1 from public.ordens_transporte o where o.id = ordem_id and o.veiculo_id is not null));
drop policy if exists "ordem_itens: ler (cadência)" on public.ordem_itens;
create policy "ordem_itens: ler (cadência)" on public.ordem_itens for select to authenticated
  using (public.pode_pagina('wk_cadencia') and exists (
    select 1 from public.ordens_transporte o where o.id = ordem_id and o.veiculo_id is not null));

-- regras de paletização: a Cadência também lê (PDF da ordem)
drop policy if exists "regras_paletizacao: ler" on public.regras_paletizacao;
create policy "regras_paletizacao: ler" on public.regras_paletizacao for select to authenticated
  using (public.pode_pagina('wk_pedidos') or public.pode_pagina('wk_ordens')
         or public.pode_pagina('wk_programacao') or public.pode_pagina('wk_cadencia'));

-- link público da cadência (sem login): só administrador cria/vê/revoga;
-- a página pública valida o token pelo servidor (chave de serviço), nunca pelo navegador
create table if not exists public.cadencia_links (
  token text primary key check (length(token) >= 32),
  ativo boolean not null default true,
  criado_por_email text,
  created_at timestamptz not null default now(),
  revogado_em timestamptz
);
revoke all on public.cadencia_links from public, anon;
grant select, insert, update, delete on public.cadencia_links to authenticated;
revoke truncate, trigger, references on public.cadencia_links from authenticated;
grant all on public.cadencia_links to service_role;
alter table public.cadencia_links enable row level security;
drop policy if exists "cadencia_links: admin" on public.cadencia_links;
create policy "cadencia_links: admin" on public.cadencia_links for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));
