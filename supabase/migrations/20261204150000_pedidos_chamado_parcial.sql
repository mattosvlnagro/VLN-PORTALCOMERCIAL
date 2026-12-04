-- Veículo chamado parcial: quantas toneladas já foram chamadas do saldo do pedido.
-- toneladas null = saldo todo. pendente_base = saldo (t) do pedido no momento da marcação,
-- para descontar o que já foi faturado depois (e não contar duas vezes).
alter table public.pedidos_chamado
  add column if not exists toneladas numeric(12, 3) check (toneladas is null or toneladas > 0),
  add column if not exists pendente_base numeric(12, 3);
