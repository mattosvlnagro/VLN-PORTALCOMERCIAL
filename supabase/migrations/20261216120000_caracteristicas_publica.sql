-- =====================================================================
-- 1) Características do produto (granel) por cliente — vão na observação da ordem.
--    Cliente = o cliente do pedido ou, se for remessa (ex.: Atacadista Pontual),
--    o cliente que recebe. produto_codigo vazio = vale para todo granel do cliente.
-- 2) Perfil "Balança" passa a ver Notas Fiscais.
-- 3) Página pública da Cadência lida por uma função com o token do link
--    (sem precisar da chave de serviço no servidor).
-- =====================================================================

create table if not exists public.caracteristicas_cliente (
  id bigint generated always as identity primary key,
  cliente_chave text not null,          -- CNPJ (só números) ou nome em maiúsculas
  cliente_nome text not null,
  cliente_cnpj text,
  produto_codigo text not null default '',
  produto text,
  descricao text not null check (length(trim(descricao)) > 0),
  atualizado_por_email text,
  updated_at timestamptz not null default now(),
  unique (cliente_chave, produto_codigo)
);

alter table public.caracteristicas_cliente enable row level security;

drop policy if exists "caracteristicas: ler" on public.caracteristicas_cliente;
create policy "caracteristicas: ler" on public.caracteristicas_cliente
  for select to authenticated using (public.pode_pagina('wk_ordens'));
drop policy if exists "caracteristicas: incluir" on public.caracteristicas_cliente;
create policy "caracteristicas: incluir" on public.caracteristicas_cliente
  for insert to authenticated with check (public.pode_pagina('wk_ordens', true));
drop policy if exists "caracteristicas: alterar" on public.caracteristicas_cliente;
create policy "caracteristicas: alterar" on public.caracteristicas_cliente
  for update to authenticated using (public.pode_pagina('wk_ordens', true))
  with check (public.pode_pagina('wk_ordens', true));
drop policy if exists "caracteristicas: excluir" on public.caracteristicas_cliente;
create policy "caracteristicas: excluir" on public.caracteristicas_cliente
  for delete to authenticated using (public.pode_pagina('wk_ordens', true));

revoke all on public.caracteristicas_cliente from anon;
grant select, insert, update, delete on public.caracteristicas_cliente to authenticated;

-- 2) Balança: Notas Fiscais (só ver)
insert into public.perfil_paginas (perfil_id, page_key, pode_ver, pode_editar)
select id, 'wk_notas', true, false from public.perfis_acesso where nome = 'Balança'
on conflict (perfil_id, page_key) do update set pode_ver = true;

-- 3) Dados da página pública (só com um token ativo)
create or replace function public.cadencia_publica(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_desde timestamptz :=
    (((now() at time zone 'America/Belem')::date - 1)::timestamp) at time zone 'America/Belem';
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32,128}$'
     or not exists (select 1 from cadencia_links where token = p_token and ativo) then
    raise exception 'LINK_INATIVO';
  end if;

  return jsonb_build_object(
    'veiculos', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.checkin), '[]'::jsonb)
      from cadencia_veiculos v
      where v.status not in ('FINALIZADO', 'CANCELADO') or v.checkin >= v_desde
    ),
    'ordens', (
      select coalesce(jsonb_agg(
        to_jsonb(o) || jsonb_build_object(
          'cadencia_veiculos', (
            select to_jsonb(x) from (
              select cv.placa, cv.placa_carreta, cv.placa_central, cv.motorista
              from cadencia_veiculos cv where cv.id = o.veiculo_id
            ) x),
          'ordem_cargas', (
            select coalesce(jsonb_agg(to_jsonb(c) order by c.sequencia), '[]'::jsonb)
            from ordem_cargas c where c.ordem_id = o.id),
          'ordem_itens', (
            select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb)
            from ordem_itens i where i.ordem_id = o.id)
        ) order by o.numero), '[]'::jsonb)
      from ordens_transporte o
      where o.veiculo_id in (
        select v.id from cadencia_veiculos v
        where v.status not in ('FINALIZADO', 'CANCELADO') or v.checkin >= v_desde)
    ),
    'pesos', (
      select coalesce(jsonb_agg(jsonb_build_object('codigo', p.codigo, 'kg_por_unidade', p.kg_por_unidade)), '[]'::jsonb)
      from produtos_peso p
    ),
    'regras', (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from regras_paletizacao r)
  );
end;
$$;

revoke all on function public.cadencia_publica(text) from public;
grant execute on function public.cadencia_publica(text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
