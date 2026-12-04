-- Programação: separa Granel / Gordura e marca a transportadora confirmada.
alter table public.programacao_cargas
  add column if not exists categoria text not null default 'Granel'
    check (categoria in ('Granel', 'Gordura')),
  add column if not exists transportadora_confirmada boolean not null default false;
create index if not exists programacao_categoria_idx on public.programacao_cargas (categoria);
