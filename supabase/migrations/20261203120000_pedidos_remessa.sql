-- =====================================================================
-- Remessa: pedido faturado para um cliente (ex.: Atacadista Pontual) mas
-- entregue para outro. Marcado no portal; nada é enviado ao WK.
-- =====================================================================

create table if not exists public.pedidos_remessa (
  pedido_id text primary key,              -- id do pedido no WK
  pedido_numero text,
  cliente_pedido text,                     -- quem comprou (nome no WK)
  destinatario_id text,                    -- id do cliente no WK (quando é cadastrado)
  destinatario_nome text not null check (length(trim(destinatario_nome)) > 0),
  destinatario_cnpj text,
  destinatario_municipio text,
  destinatario_uf text,
  observacao text,
  atualizado_por_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists pedidos_remessa_updated on public.pedidos_remessa;
create trigger pedidos_remessa_updated before update on public.pedidos_remessa
  for each row execute function public.toca_updated_at();

revoke all on public.pedidos_remessa from public, anon;
grant select, insert, update, delete on public.pedidos_remessa to authenticated;
revoke truncate, trigger, references on public.pedidos_remessa from authenticated;
grant all on public.pedidos_remessa to service_role;
alter table public.pedidos_remessa enable row level security;

drop policy if exists "pedidos_remessa: ler" on public.pedidos_remessa;
create policy "pedidos_remessa: ler" on public.pedidos_remessa for select to authenticated
  using (public.pode_pagina('wk_pedidos') or public.pode_pagina('wk_ordens')
         or public.pode_pagina('wk_programacao'));
drop policy if exists "pedidos_remessa: incluir" on public.pedidos_remessa;
create policy "pedidos_remessa: incluir" on public.pedidos_remessa for insert to authenticated
  with check (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true));
drop policy if exists "pedidos_remessa: alterar" on public.pedidos_remessa;
create policy "pedidos_remessa: alterar" on public.pedidos_remessa for update to authenticated
  using (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true))
  with check (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true));
drop policy if exists "pedidos_remessa: excluir" on public.pedidos_remessa;
create policy "pedidos_remessa: excluir" on public.pedidos_remessa for delete to authenticated
  using (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true));
