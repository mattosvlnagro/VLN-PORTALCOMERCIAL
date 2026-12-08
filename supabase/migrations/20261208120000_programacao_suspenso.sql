-- Programação de carregamento: nova situação "suspenso"
-- (cliente suspendeu o recebimento; não conta como atrasada nem como "a carregar").
alter table public.programacao_cargas
  drop constraint if exists programacao_cargas_situacao_check;

alter table public.programacao_cargas
  add constraint programacao_cargas_situacao_check
  check (situacao in ('programado', 'patio', 'carregado', 'nao_carregado', 'reprogramado', 'suspenso', 'cancelado'));
