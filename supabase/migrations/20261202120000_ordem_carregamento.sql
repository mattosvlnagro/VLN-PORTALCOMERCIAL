-- =====================================================================
-- Ordem de carregamento (mesmo documento do Bsoft TMS) gerada pela Autorização:
--  - dados do motorista e do caminhão na autorização
--  - CNPJ / endereço do recebedor e espécie no item
--  - paletização padrão por produto (quantas unidades vão em cada palete)
-- Nada é enviado ao WK.
-- =====================================================================

alter table public.ordens_transporte
  add column if not exists prev_chegada date,
  add column if not exists motorista_nome text,
  add column if not exists motorista_cpf text,
  add column if not exists motorista_rg text,
  add column if not exists motorista_cnh text,
  add column if not exists motorista_fone text,
  add column if not exists proprietario_nome text,
  add column if not exists proprietario_cnpj text,
  add column if not exists rntrc text,
  add column if not exists veiculo_cidade text,
  add column if not exists placa1 text,
  add column if not exists placa2 text,
  add column if not exists placa3 text;

alter table public.ordem_itens
  add column if not exists cliente_cnpj text,
  add column if not exists cliente_endereco text,
  add column if not exists cliente_telefone text;

-- paletização padrão por produto
create table if not exists public.produtos_palete (
  produto_codigo text primary key,
  produto text,
  unidades_por_palete numeric(12, 3) not null check (unidades_por_palete > 0),
  camadas int check (camadas is null or camadas > 0),
  especie text,                        -- ex.: Balde, Caixa
  atualizado_por_email text,
  updated_at timestamptz not null default now()
);
drop trigger if exists produtos_palete_updated on public.produtos_palete;
create trigger produtos_palete_updated before update on public.produtos_palete
  for each row execute function public.toca_updated_at();

revoke all on public.produtos_palete from public, anon;
grant select, insert, update, delete on public.produtos_palete to authenticated;
revoke truncate, trigger, references on public.produtos_palete from authenticated;
grant all on public.produtos_palete to service_role;
alter table public.produtos_palete enable row level security;

drop policy if exists "produtos_palete: ler" on public.produtos_palete;
create policy "produtos_palete: ler" on public.produtos_palete for select to authenticated
  using (public.pode_pagina('wk_ordens') or public.pode_pagina('wk_pedidos')
         or public.pode_pagina('wk_programacao'));
drop policy if exists "produtos_palete: incluir" on public.produtos_palete;
create policy "produtos_palete: incluir" on public.produtos_palete for insert to authenticated
  with check (public.pode_pagina('wk_ordens', true));
drop policy if exists "produtos_palete: alterar" on public.produtos_palete;
create policy "produtos_palete: alterar" on public.produtos_palete for update to authenticated
  using (public.pode_pagina('wk_ordens', true)) with check (public.pode_pagina('wk_ordens', true));
drop policy if exists "produtos_palete: excluir" on public.produtos_palete;
create policy "produtos_palete: excluir" on public.produtos_palete for delete to authenticated
  using (public.pode_pagina('wk_ordens', true));
