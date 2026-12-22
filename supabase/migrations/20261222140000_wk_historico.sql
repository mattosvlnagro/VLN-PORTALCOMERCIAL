-- Histórico do que foi gravado no WK pela aplicação (o WK não preenche "Liberado por" via API).
-- Só o administrador lê e grava; ninguém altera nem apaga.
create table if not exists public.wk_historico (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  user_id uuid not null default auth.uid(),
  usuario_email text not null default '',
  usuario_wk text not null default '',
  pedido text not null,
  acao text not null,
  item int,
  quantidade text not null default '',
  lote text not null default '',
  detalhe text not null default ''
);
create index if not exists wk_historico_pedido_idx on public.wk_historico (pedido, criado_em desc);

alter table public.wk_historico enable row level security;
revoke all on public.wk_historico from anon, authenticated;
grant select, insert on public.wk_historico to authenticated;

drop policy if exists wk_historico_ler on public.wk_historico;
create policy wk_historico_ler on public.wk_historico for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));
drop policy if exists wk_historico_gravar on public.wk_historico;
create policy wk_historico_gravar on public.wk_historico for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin') and user_id = auth.uid());
