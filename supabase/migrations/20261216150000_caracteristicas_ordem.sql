-- Características do granel cadastradas para os clientes de uma ordem (campo calculado
-- "caracteristicas" no select de ordens_transporte). Na remessa vale o cliente que recebe.
-- Assim o PDF também traz as características de ordens criadas antes do cadastro.
create or replace function public.caracteristicas(o public.ordens_transporte)
returns text[]
language sql stable security definer set search_path = public
as $$
  with it as (
    select distinct
      coalesce(nullif(trim(r.destinatario_cnpj), ''), i.cliente_cnpj, '') as cnpj,
      coalesce(nullif(trim(r.destinatario_nome), ''), i.cliente, '') as nome,
      coalesce(i.produto_codigo, '') as prod
    from ordem_itens i
    left join pedidos_remessa r on r.pedido_id = i.pedido_id
    where i.ordem_id = o.id and i.categoria = 'Granel'
  ), k as (
    select prod,
      case when length(regexp_replace(cnpj, '\D', '', 'g')) >= 11
           then regexp_replace(cnpj, '\D', '', 'g')
           else upper(regexp_replace(trim(nome), '\s+', ' ', 'g')) end as chave,
      upper(regexp_replace(trim(nome), '\s+', ' ', 'g')) as chave_nome
    from it
  ), d as (
    select (
      select c.descricao from caracteristicas_cliente c
      where c.cliente_chave in (k.chave, k.chave_nome)
        and (c.produto_codigo = k.prod or c.produto_codigo = '')
      order by (c.produto_codigo = '') limit 1
    ) as descricao
    from k
  )
  select coalesce(array_agg(distinct descricao) filter (where descricao is not null), '{}')
  from d;
$$;
revoke all on function public.caracteristicas(public.ordens_transporte) from public, anon;
grant execute on function public.caracteristicas(public.ordens_transporte) to authenticated, service_role;

-- página pública: inclui as características em cada ordem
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
          'caracteristicas', to_jsonb(public.caracteristicas(o)),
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
