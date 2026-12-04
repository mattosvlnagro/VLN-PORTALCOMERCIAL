-- =====================================================================
-- Mapa de entregas: carga (pedido + linha) com veículo já chamado para carregar.
-- Marcada/desmarcada no portal para sair do mapa. Nada é enviado ao WK.
-- =====================================================================

create table if not exists public.pedidos_chamado (
  pedido_id text not null,                 -- id do pedido no WK
  categoria text not null check (categoria in ('Granel', 'Gordura')),
  pedido_numero text,
  cliente text,
  chamado_por_email text,
  chamado_em timestamptz not null default now(),
  primary key (pedido_id, categoria)
);

revoke all on public.pedidos_chamado from public, anon;
grant select, insert, update, delete on public.pedidos_chamado to authenticated;
revoke truncate, trigger, references on public.pedidos_chamado from authenticated;
grant all on public.pedidos_chamado to service_role;
alter table public.pedidos_chamado enable row level security;

drop policy if exists "pedidos_chamado: ler" on public.pedidos_chamado;
create policy "pedidos_chamado: ler" on public.pedidos_chamado for select to authenticated
  using (public.pode_pagina('wk_pedidos') or public.pode_pagina('wk_ordens')
         or public.pode_pagina('wk_programacao'));
drop policy if exists "pedidos_chamado: incluir" on public.pedidos_chamado;
create policy "pedidos_chamado: incluir" on public.pedidos_chamado for insert to authenticated
  with check (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true)
              or public.pode_pagina('wk_programacao', true));
drop policy if exists "pedidos_chamado: alterar" on public.pedidos_chamado;
create policy "pedidos_chamado: alterar" on public.pedidos_chamado for update to authenticated
  using (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true)
         or public.pode_pagina('wk_programacao', true))
  with check (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true)
              or public.pode_pagina('wk_programacao', true));
drop policy if exists "pedidos_chamado: excluir" on public.pedidos_chamado;
create policy "pedidos_chamado: excluir" on public.pedidos_chamado for delete to authenticated
  using (public.pode_pagina('wk_pedidos', true) or public.pode_pagina('wk_ordens', true)
         or public.pode_pagina('wk_programacao', true));
