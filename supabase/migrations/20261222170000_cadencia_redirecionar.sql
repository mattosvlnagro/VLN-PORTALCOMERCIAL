-- Cadência: veículo que entrou aqui mas vai carregar em ETO, ETL ou MEJER (conta como finalizado).
alter table public.cadencia_veiculos add column if not exists redirecionado_para text
  check (redirecionado_para in ('ETO', 'ETL', 'MEJER'));

-- se o veículo voltar para um status anterior, o redirecionamento deixa de valer
create or replace function public.cadencia_limpa_redirecionamento()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status <> 'FINALIZADO' then new.redirecionado_para := null; end if;
  return new;
end $$;
drop trigger if exists cadencia_limpa_redirecionamento on public.cadencia_veiculos;
create trigger cadencia_limpa_redirecionamento before update of status on public.cadencia_veiculos
  for each row execute function public.cadencia_limpa_redirecionamento();
