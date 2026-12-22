-- Local do cliente (CEP, município, UF, endereço) inserido à mão em "Nomes de clientes":
-- usado nos pedidos quando o WK não traz o município, para a carga aparecer no mapa de pedidos.
alter table public.cliente_nomes add column if not exists cep text;
alter table public.cliente_nomes add column if not exists municipio text;
alter table public.cliente_nomes add column if not exists uf text;
alter table public.cliente_nomes add column if not exists endereco text;
notify pgrst, 'reload schema';
