-- =====================================================================
-- Peso por unidade de cada produto (kg por caixa / balde; TON = 1000 kg)
-- Lido da descrição do produto no WK (ex.: "CAIXA 24KG", "BALDE 14,5KG").
-- Usado para calcular as toneladas previstas das autorizações e do faturamento.
-- Leitura: qualquer usuário logado. Alteração: só administrador.
-- =====================================================================
create table if not exists public.produtos_peso (
  codigo text primary key,
  descricao text,
  unidade text,
  kg_por_unidade numeric(12, 3) not null check (kg_por_unidade > 0),
  embalagem text,
  origem text,
  atualizado_em timestamptz not null default now()
);

revoke all on public.produtos_peso from public, anon;
grant select, insert, update, delete on public.produtos_peso to authenticated;
revoke truncate, trigger, references on public.produtos_peso from authenticated;
grant all on public.produtos_peso to service_role;
alter table public.produtos_peso enable row level security;

drop policy if exists "produtos_peso: ler (logado)" on public.produtos_peso;
create policy "produtos_peso: ler (logado)" on public.produtos_peso
  for select to authenticated using (true);
drop policy if exists "produtos_peso: admin altera" on public.produtos_peso;
create policy "produtos_peso: admin altera" on public.produtos_peso
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

insert into public.produtos_peso (codigo, descricao, unidade, kg_por_unidade, embalagem, origem)
values
  ('01020117', 'Óleo Bruto de Palma - CPO', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01020118', 'Óleo Bruto de Palmiste- PKO', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01020124', 'OLEO DE ALGODAO REFINADO;PURICOTTON;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01021334', 'Óleo Refinado De Palma - PORBD', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01022217', 'Óleo de Palmiste Refinado - PKRBD', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01030001', 'Gordura Vegetal Pregiata VN Palma - Caixa 24Kg', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030002', 'Gordura Vegetal Pregiata VN Palma - Balde 14,5Kg', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030003', 'Gordura Vegetal Pregiata VN 46 - Caixa 24Kg', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030004', 'Gordura Vegetal Pregiata VN Palmiste - Balde 14,5Kg', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030006', 'GORDURA VEGETAL;PALMA PURIPALMA;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030007', 'GORDURA VEGETAL;PALMA PURIPALMA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030008', 'GORDURA VEGETAL;PALMISTE PURIPALMA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030009', 'GORDURA VEGETAL;MULTIUSO 25 PURIPALMA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030010', 'GORDURA VEGETAL;MULTIUSO 42 PURIPALMA;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030011', 'GORDURA VEGETAL;MULTIUSO 46 PURIPALMA;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030012', 'MARGARINA;80% C/SAL PURIPALMA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030013', 'MARGARINA;80% S-SAL PURIPALMA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030014', 'GORDURA VEGETAL;PALMA;TON', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01030015', 'GORDURA VEGETAL;PALMA PURIPALMA 35B;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030016', 'GORDURA VEGETAL;PALMA PURIPALMA 35F;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030017', 'GORDURA VEGETAL;PALMA PURIPALMA 35L;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030018', 'GORDURA VEGETAL;PALMA PURIPALMA 35RB;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030019', 'GORDURA VEGETAL;PALMA PURIPALMA 35RW;CAIXA 24KG', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030020', 'Gordura Vegetal Pregiata VN Palma - Caixa 24Kg', 'CX', 24.0, 'Caixa', 'descrição do produto'),
  ('01030021', 'GORDURA VEGETAL;PALMA PURIPALMA 35B;CAIXA 20KG', 'CX', 20.0, 'Caixa', 'descrição do produto'),
  ('01030022', 'GORDURA VEGETAL;PALMA PURIPALMA;BALDE 3KG', 'BD', 3.0, 'Balde', 'descrição do produto'),
  ('01030023', 'ÓLEO DE SOJA SATURADO', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01030024', 'GORDURA VEGETAL;PALMA SELETA;BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('01030025', 'GORDURA VEGETAL;PALMA DIPALMA;BALDE 14KG', 'BD', 14.0, 'Balde', 'descrição do produto'),
  ('01040120', 'Ácido Graxo de Palma', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01040122', 'Cinza', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01040123', 'Borra- Subproduto', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01042174', 'Fibra de Dendê', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02011866', 'Cff - Cacho De Fruto Fresco De Dende', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02022212', 'NOZES', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02022216', 'OLEO DE PALMISTE REFINADO - PKRBD', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02022217', 'ÓLEO DE ALGODÃO REFINADO - BALDE 14,5KG', 'BD', 14.5, 'Balde', 'descrição do produto'),
  ('02022218', 'Óleo Recuperado - Efluente', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02040124', 'Torta de Palmiste', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02040125', 'Óleo Ácido de Palma', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('02050058', 'GLICERINA REFINADA', 'TON', 1000, 'Granel (TON)', 'unidade TON/KG'),
  ('01030005', 'VN 25 (embalagem do Power BI)', 'BD', 14.5, 'Balde', 'Power BI')
on conflict (codigo) do update set
  descricao = excluded.descricao,
  unidade = excluded.unidade,
  kg_por_unidade = excluded.kg_por_unidade,
  embalagem = excluded.embalagem,
  origem = excluded.origem,
  atualizado_em = now();
