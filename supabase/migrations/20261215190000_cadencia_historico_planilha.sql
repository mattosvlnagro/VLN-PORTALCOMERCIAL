-- =====================================================================
-- Cadência: histórico da planilha "CONTROLE DE OPERAÇÕES" (importação pelo portal)
--  - pesos da balança (1ª e 2ª pesagem e peso líquido)
--  - chave_planilha: evita importar a mesma linha duas vezes
--  - ao INCLUIR, os horários informados são mantidos (antes o gatilho trocava por "agora")
-- =====================================================================
alter table public.cadencia_veiculos
  add column if not exists peso_entrada numeric,
  add column if not exists peso_saida numeric,
  add column if not exists peso_liquido numeric,
  add column if not exists chave_planilha text;
create unique index if not exists cadencia_veiculos_chave_planilha on public.cadencia_veiculos (chave_planilha);

create or replace function public.cadencia_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- inclusão: mantém os horários que vieram (ex.: importação); senão usa o do status
    case new.status
      when 'PATIO' then new.patio_em := coalesce(new.patio_em, new.status_em);
      when 'EMBARQUE' then new.embarque_em := coalesce(new.embarque_em, new.status_em);
      when 'AGUARDANDO_PEDIDO' then new.aguardando_pedido_em := coalesce(new.aguardando_pedido_em, new.status_em);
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
