-- =====================================================================
-- Portal Comercial WK — Programação de carregamento
-- Substitui a planilha "PROGRAMAÇÃO DE CARREGAMENTO": uma linha por carga.
-- Pode (ou não) ser ligada a um pedido do WK e a uma autorização de carregamento.
-- Guarda quando foi programada, quando o veículo deve ser chamado e quando carregou.
-- Nada é enviado ao WK. Sem acesso para "anon".
-- =====================================================================

create table if not exists public.programacao_cargas (
  id uuid primary key default gen_random_uuid(),
  data_carregamento date not null,               -- dia programado para carregar
  chamar_em date,                                -- quando chamar o veículo
  produto text not null check (length(trim(produto)) > 0),
  produto_codigo text,
  cliente text not null check (length(trim(cliente)) > 0),
  cliente_codigo text,
  municipio text,
  uf text,
  toneladas numeric(14, 3) not null default 0 check (toneladas >= 0),
  quantidade numeric(14, 3),                     -- caixas/baldes (gordura)
  unidade text,
  pedido_id text,
  pedido_numero text,
  pedido_item int,
  ordem_id uuid references public.ordens_transporte(id) on delete set null,
  transportadora text,
  transportadora_id text,
  valor_frete numeric(14, 2),
  situacao text not null default 'programado'
    check (situacao in ('programado', 'patio', 'carregado', 'nao_carregado', 'reprogramado', 'cancelado')),
  status_viagem text not null default ''
    check (status_viagem in ('', 'em_viagem', 'no_cliente', 'descarregado')),
  data_entrega date,
  nf text,
  comentario text,
  reprogramada_de date,                          -- data anterior, quando reprogramada
  vezes_reprogramada int not null default 0,
  carregado_em timestamptz,
  carregado_por_email text,
  criado_por uuid default auth.uid() references auth.users(id) on delete set null,
  criado_por_email text,
  created_at timestamptz not null default now(),  -- quando foi programada
  updated_at timestamptz not null default now()
);
create index if not exists programacao_data_idx on public.programacao_cargas (data_carregamento);
create index if not exists programacao_pedido_idx on public.programacao_cargas (pedido_id);
create index if not exists programacao_situacao_idx on public.programacao_cargas (situacao);

-- histórico de cada mudança (quem, quando, de → para)
create table if not exists public.programacao_eventos (
  id bigint generated always as identity primary key,
  carga_id uuid not null references public.programacao_cargas(id) on delete cascade,
  evento text not null,
  detalhe text,
  por_email text,
  em timestamptz not null default now()
);
create index if not exists programacao_eventos_carga_idx on public.programacao_eventos (carga_id);

-- updated_at automático (função criada na migração das autorizações)
drop trigger if exists programacao_cargas_updated on public.programacao_cargas;
create trigger programacao_cargas_updated before update on public.programacao_cargas
  for each row execute function public.toca_updated_at();

-- permissões (só usuários logados; nada para anon)
revoke all on public.programacao_cargas, public.programacao_eventos from public, anon;
grant select, insert, update, delete on public.programacao_cargas to authenticated;
grant select, insert on public.programacao_eventos to authenticated;
revoke truncate, trigger, references on public.programacao_cargas, public.programacao_eventos
  from authenticated;
grant all on public.programacao_cargas, public.programacao_eventos to service_role;

alter table public.programacao_cargas enable row level security;
alter table public.programacao_eventos enable row level security;

-- ler: quem vê Programação, Autorizações ou Pedidos; gravar: quem pode EDITAR Programação
drop policy if exists "programacao: ler" on public.programacao_cargas;
create policy "programacao: ler" on public.programacao_cargas for select to authenticated
  using (public.pode_pagina('wk_programacao') or public.pode_pagina('wk_ordens')
         or public.pode_pagina('wk_pedidos'));
drop policy if exists "programacao: incluir" on public.programacao_cargas;
create policy "programacao: incluir" on public.programacao_cargas for insert to authenticated
  with check (public.pode_pagina('wk_programacao', true));
drop policy if exists "programacao: alterar" on public.programacao_cargas;
create policy "programacao: alterar" on public.programacao_cargas for update to authenticated
  using (public.pode_pagina('wk_programacao', true))
  with check (public.pode_pagina('wk_programacao', true));
drop policy if exists "programacao: excluir" on public.programacao_cargas;
create policy "programacao: excluir" on public.programacao_cargas for delete to authenticated
  using (public.pode_pagina('wk_programacao', true));

drop policy if exists "programacao eventos: ler" on public.programacao_eventos;
create policy "programacao eventos: ler" on public.programacao_eventos for select to authenticated
  using (public.pode_pagina('wk_programacao') or public.pode_pagina('wk_ordens'));
drop policy if exists "programacao eventos: incluir" on public.programacao_eventos;
create policy "programacao eventos: incluir" on public.programacao_eventos for insert to authenticated
  with check (public.pode_pagina('wk_programacao', true));

-- perfis existentes: "edição" pode editar a Programação; "visualização" só vê
insert into public.perfil_paginas (perfil_id, page_key, pode_ver, pode_editar)
select p.id, 'wk_programacao', true, p.nome = 'Comercial - edição'
from public.perfis_acesso p
where p.nome in ('Comercial - visualização', 'Comercial - edição')
on conflict (perfil_id, page_key) do nothing;
