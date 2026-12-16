-- =====================================================================
-- Pedidos informados: registro à parte dos pedidos negociados (ex.: recados
-- do WhatsApp). Nada vai para o WK. O foco é o valor e os lotes usados —
-- um produto pode usar mais de um lote.
-- Cada item (produto) fica em "itens" (JSONB): { produto, produtoCodigo,
--   quantidade, unidade, embalagem, paletes, valor, lotes:[{codigo,quantidade}] }
-- =====================================================================
create table if not exists public.pedidos_informados (
  id bigint generated always as identity primary key,
  cliente_nome text not null check (length(trim(cliente_nome)) > 0),
  cliente_cnpj text,
  cliente_chave text,
  prazo text,                       -- "18 Dias", "21/28/35"…
  frete text,                       -- "CIF", "FOB", "Sem frete"…
  itens jsonb not null default '[]'::jsonb,
  observacao text,
  status text not null default 'aberto' check (status in ('aberto', 'faturado', 'cancelado')),
  criado_por_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists pedidos_informados_updated on public.pedidos_informados;
create trigger pedidos_informados_updated before update on public.pedidos_informados
  for each row execute function public.toca_updated_at();

alter table public.pedidos_informados enable row level security;

drop policy if exists "pedidos_informados: ler" on public.pedidos_informados;
create policy "pedidos_informados: ler" on public.pedidos_informados
  for select to authenticated using (public.pode_pagina('wk_pedidos_informados'));
drop policy if exists "pedidos_informados: incluir" on public.pedidos_informados;
create policy "pedidos_informados: incluir" on public.pedidos_informados
  for insert to authenticated with check (public.pode_pagina('wk_pedidos_informados', true));
drop policy if exists "pedidos_informados: alterar" on public.pedidos_informados;
create policy "pedidos_informados: alterar" on public.pedidos_informados
  for update to authenticated using (public.pode_pagina('wk_pedidos_informados', true))
  with check (public.pode_pagina('wk_pedidos_informados', true));
drop policy if exists "pedidos_informados: excluir" on public.pedidos_informados;
create policy "pedidos_informados: excluir" on public.pedidos_informados
  for delete to authenticated using (public.pode_pagina('wk_pedidos_informados', true));

revoke all on public.pedidos_informados from public, anon;
grant select, insert, update, delete on public.pedidos_informados to authenticated;

notify pgrst, 'reload schema';
