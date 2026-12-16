-- =====================================================================
-- Cadência: placas do conjunto (cavalo = coluna placa, carreta e central/2ª carreta, se houver).
-- =====================================================================
alter table public.cadencia_veiculos
  add column if not exists placa_carreta text,
  add column if not exists placa_central text;
comment on column public.cadencia_veiculos.placa is 'Placa do cavalo (AAA-0000 ou Mercosul AAA-0A00)';
