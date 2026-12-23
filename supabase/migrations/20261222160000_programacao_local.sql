-- Programação: local de carregamento (VLN é a fábrica; ETO, ETL e MEJER só granel).
alter table public.programacao_cargas add column if not exists local text not null default 'VLN'
  check (local in ('VLN', 'ETO', 'ETL', 'MEJER'));
