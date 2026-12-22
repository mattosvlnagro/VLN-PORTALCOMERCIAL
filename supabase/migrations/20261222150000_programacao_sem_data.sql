-- Programação: volume do pedido ainda sem data de carregamento. A data fica como referência do
-- mês (último dia) e a linha não aparece na lista por data até a data ser informada.
alter table public.programacao_cargas add column if not exists sem_data boolean not null default false;
