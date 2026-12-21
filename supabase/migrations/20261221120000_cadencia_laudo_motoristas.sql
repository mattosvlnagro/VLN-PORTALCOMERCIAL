-- =====================================================================
-- Cadência:
--  1) novo status AGUARDANDO_LAUDO (depois de AGUARDANDO_PEDIDO; só carga)
--  2) cadastro de motoristas (nome completo, CPF, CNH) — obrigatório no check-in novo
-- Rode este arquivo no SQL Editor do Supabase (pode rodar de novo sem problema).
-- =====================================================================

-- ---------- 1) status AGUARDANDO_LAUDO ----------
alter table public.cadencia_veiculos add column if not exists aguardando_laudo_em timestamptz;

alter table public.cadencia_veiculos drop constraint if exists cadencia_veiculos_status_check;
alter table public.cadencia_veiculos add constraint cadencia_veiculos_status_check
  check (status in ('CHECKIN', 'PATIO', 'EMBARQUE', 'AGUARDANDO_PEDIDO', 'AGUARDANDO_LAUDO', 'FINALIZADO', 'CANCELADO'));

create or replace function public.cadencia_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- inclusão: mantém os horários que vieram (ex.: importação); senão usa o do status
    case new.status
      when 'PATIO' then new.patio_em := coalesce(new.patio_em, new.status_em);
      when 'EMBARQUE' then new.embarque_em := coalesce(new.embarque_em, new.status_em);
      when 'AGUARDANDO_PEDIDO' then new.aguardando_pedido_em := coalesce(new.aguardando_pedido_em, new.status_em);
      when 'AGUARDANDO_LAUDO' then new.aguardando_laudo_em := coalesce(new.aguardando_laudo_em, new.status_em);
      when 'FINALIZADO' then new.saida := coalesce(new.saida, new.status_em);
      when 'CANCELADO' then new.cancelado_em := coalesce(new.cancelado_em, new.status_em);
      else null;
    end case;
    if new.status not in ('FINALIZADO', 'CANCELADO') then new.saida := null; end if;
  elsif new.status is distinct from old.status then
    new.status_em := now();
    case new.status
      when 'PATIO' then new.patio_em := now();
      when 'EMBARQUE' then new.embarque_em := now();
      when 'AGUARDANDO_PEDIDO' then new.aguardando_pedido_em := now();
      when 'AGUARDANDO_LAUDO' then new.aguardando_laudo_em := now();
      when 'FINALIZADO' then new.saida := now();
      when 'CANCELADO' then new.cancelado_em := now();
      else null;
    end case;
    if new.status not in ('FINALIZADO', 'CANCELADO') then new.saida := null; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.cadencia_status() from public, anon;

-- ---------- 2) motoristas ----------
create table if not exists public.cadencia_motoristas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) >= 5),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),          -- só dígitos
  cnh text not null check (cnh ~ '^[0-9]{9,12}$'),        -- número da carteira de habilitação (só dígitos)
  ativo boolean not null default true,
  criado_por_email text,
  atualizado_por_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists cadencia_motoristas_cpf on public.cadencia_motoristas (cpf);
create index if not exists cadencia_motoristas_nome on public.cadencia_motoristas (nome);

create or replace function public.cadencia_motoristas_atualiza()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists cadencia_motoristas_atualiza on public.cadencia_motoristas;
create trigger cadencia_motoristas_atualiza before update on public.cadencia_motoristas
  for each row execute function public.cadencia_motoristas_atualiza();

revoke all on public.cadencia_motoristas from public, anon;
grant select, insert, update, delete on public.cadencia_motoristas to authenticated;
revoke truncate, trigger, references on public.cadencia_motoristas from authenticated;
grant all on public.cadencia_motoristas to service_role;
alter table public.cadencia_motoristas enable row level security;

drop policy if exists "motoristas: ler" on public.cadencia_motoristas;
create policy "motoristas: ler" on public.cadencia_motoristas for select to authenticated
  using (public.pode_pagina('wk_cadencia'));
drop policy if exists "motoristas: incluir" on public.cadencia_motoristas;
create policy "motoristas: incluir" on public.cadencia_motoristas for insert to authenticated
  with check (public.pode_pagina('wk_cadencia', true));
drop policy if exists "motoristas: alterar" on public.cadencia_motoristas;
create policy "motoristas: alterar" on public.cadencia_motoristas for update to authenticated
  using (public.pode_pagina('wk_cadencia', true))
  with check (public.pode_pagina('wk_cadencia', true));
-- excluir: só administrador (os demais desativam o cadastro)
drop policy if exists "motoristas: excluir" on public.cadencia_motoristas;
create policy "motoristas: excluir" on public.cadencia_motoristas for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- o veículo aponta para o motorista cadastrado (o texto "motorista" continua para o histórico)
alter table public.cadencia_veiculos
  add column if not exists motorista_id uuid references public.cadencia_motoristas(id) on delete set null;
create index if not exists cadencia_veiculos_motorista on public.cadencia_veiculos (motorista_id);

-- descarga: quantidade recebida, informada à mão (toneladas)
alter table public.cadencia_veiculos add column if not exists quantidade_descarga numeric(14,3);

notify pgrst, 'reload schema';

-- sinalização no card (lavagem / manutenção com descrição)
alter table public.cadencia_veiculos add column if not exists sinalizacao text check (sinalizacao in ('LAVAGEM', 'MANUTENCAO'));
alter table public.cadencia_veiculos add column if not exists sinalizacao_obs text;
notify pgrst, 'reload schema';
