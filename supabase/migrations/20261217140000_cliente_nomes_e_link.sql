-- Nomes de clientes inseridos manualmente (quando o WK não devolve o nome).
-- Usado como fallback na resolução dos pedidos. Só o administrador edita.
create table if not exists public.cliente_nomes (
  cliente_id text primary key,
  nome text not null,
  cnpj text,
  observacao text,
  atualizado_por_email text,
  updated_at timestamptz not null default now()
);

drop trigger if exists cliente_nomes_updated on public.cliente_nomes;
create trigger cliente_nomes_updated before update on public.cliente_nomes
  for each row execute function public.toca_updated_at();

revoke all on public.cliente_nomes from public, anon;
grant select, insert, update, delete on public.cliente_nomes to authenticated;
revoke truncate, trigger, references on public.cliente_nomes from authenticated;
grant all on public.cliente_nomes to service_role;
alter table public.cliente_nomes enable row level security;

-- todos os usuários logados leem (para os nomes aparecerem nas telas)
drop policy if exists "cliente_nomes: todos leem" on public.cliente_nomes;
create policy "cliente_nomes: todos leem" on public.cliente_nomes
  for select to authenticated using (true);

-- só o administrador insere / edita / remove
drop policy if exists "cliente_nomes: admin escreve" on public.cliente_nomes;
create policy "cliente_nomes: admin escreve" on public.cliente_nomes
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- Link público da Cadência: quem vê a Cadência (ex.: a balança) pode LER o link
-- ativo para compartilhar/divulgar; criar e revogar continua só para administrador.
drop policy if exists "cadencia_links: ler ativo" on public.cadencia_links;
create policy "cadencia_links: ler ativo" on public.cadencia_links
  for select to authenticated
  using (ativo and public.pode_pagina('wk_cadencia', false));

notify pgrst, 'reload schema';
