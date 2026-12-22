-- Veículo FINALIZADO na Cadência → ordens de carregamento abertas dele passam para "carregada".
-- Feito no banco porque quem finaliza (ex.: Balança) pode não ter permissão de editar ordens,
-- e a atualização pela aplicação era ignorada sem erro.
create or replace function public.cadencia_finaliza_ordens()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'FINALIZADO' then
    update public.ordens_transporte set status = 'carregada'
     where veiculo_id = new.id and status = 'aberta';
  end if;
  return new;
end $$;
revoke all on function public.cadencia_finaliza_ordens() from public, anon;

drop trigger if exists cadencia_finaliza_ordens on public.cadencia_veiculos;
create trigger cadencia_finaliza_ordens after insert or update of status on public.cadencia_veiculos
  for each row execute function public.cadencia_finaliza_ordens();

-- corrige o que já ficou para trás
update public.ordens_transporte o set status = 'carregada'
  from public.cadencia_veiculos v
 where v.id = o.veiculo_id and v.status = 'FINALIZADO' and o.status = 'aberta';
