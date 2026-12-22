/**
 * Ordens de carregamento para transportadoras (gravadas no Supabase).
 * Os pedidos vêm do WK (só leitura); aqui fica só a reserva das quantidades.
 * As permissões são do próprio Supabase (RLS): ver = páginas Ordens ou Pedidos,
 * gravar = editar a página Ordens.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Motorista e caminhão (como na Ordem de Carregamento do Bsoft). */
export interface Transporte {
  prevChegada: string | null;
  motoristaNome: string;
  motoristaCpf: string;
  motoristaRg: string;
  motoristaCnh: string;
  motoristaFone: string;
  proprietarioNome: string;
  proprietarioCnpj: string;
  rntrc: string;
  veiculoCidade: string;
  placa1: string;
  placa2: string;
  placa3: string;
}
const CAMPOS_TRANSPORTE: [keyof Transporte, string, number][] = [
  ["motoristaNome", "motorista_nome", 120],
  ["motoristaCpf", "motorista_cpf", 20],
  ["motoristaRg", "motorista_rg", 30],
  ["motoristaCnh", "motorista_cnh", 30],
  ["motoristaFone", "motorista_fone", 40],
  ["proprietarioNome", "proprietario_nome", 160],
  ["proprietarioCnpj", "proprietario_cnpj", 20],
  ["rntrc", "rntrc", 20],
  ["veiculoCidade", "veiculo_cidade", 80],
  ["placa1", "placa1", 10],
  ["placa2", "placa2", 10],
  ["placa3", "placa3", 10],
];

export type StatusOrdem = "aberta" | "carregada" | "cancelada";

/** Lote usado em um produto (um produto pode usar mais de um lote). */
export interface LoteFat {
  codigo: string;
  quantidade: number | null;
}
/** Informação de faturamento de um produto da ordem: valor e lotes. */
export interface FaturamentoItem {
  valor: number | null;
  lotes: LoteFat[];
}
/** "Informação para Faturamento" da ordem: uma observação + os itens por chave. */
export interface Faturamento {
  nota: string;
  /** chave = `${pedidoId}|${pedidoItem}` */
  itens: Record<string, FaturamentoItem>;
}
/** chave estável de um item da ordem para o faturamento. */
export const chaveFat = (pedidoId: string, pedidoItem: number | string) =>
  `${pedidoId}|${pedidoItem}`;

export interface ItemOrdem {
  pedidoId: string;
  pedidoNumero: string;
  pedidoItem: number;
  cliente: string;
  uf: string;
  municipio: string;
  produtoCodigo: string;
  produto: string;
  unidade: string;
  categoria: string;
  quantidade: number;
  clienteCnpj?: string;
  clienteEndereco?: string;
  clienteTelefone?: string;
}
export interface CargaOrdem {
  sequencia: number;
  descricao: string;
  dataCarregamento: string | null;
  itens: ItemOrdem[];
}
export interface Ordem {
  id: string;
  numero: number;
  transportadora: string;
  transportadoraId: string | null;
  dataPrevista: string | null;
  status: StatusOrdem;
  observacao: string;
  transporte: Transporte;
  criadoPorEmail: string;
  criadoEm: string;
  atualizadoEm: string;
  cargas: CargaOrdem[];
  /** informação para faturamento (valor e lotes por produto) */
  faturamento: Faturamento;
  /** veículo da Cadência (uma carreta pode ter várias ordens) */
  veiculoId: string | null;
  veiculoLigadoEm: string | null;
}

/** Supabase com o login do usuário (as regras de acesso valem). */
import { sbDoUsuario } from "./supabase-usuario.server";

function erroSb(e: { message?: string; code?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para alterar ordens (peça acesso de edição em Ordem de carregamento).",
    );
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error(
      "As tabelas de ordens ainda não existem no Supabase (rode a migração 20261127120000_ordens_transporte.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

export const SELECT_ORDEM =
  "id, numero, veiculo_id, veiculo_ligado_em, transportadora, transportadora_id, data_prevista, status, observacao, faturamento, criado_por_email, created_at, updated_at, " +
  "prev_chegada, motorista_nome, motorista_cpf, motorista_rg, motorista_cnh, motorista_fone, proprietario_nome, " +
  "proprietario_cnpj, rntrc, veiculo_cidade, placa1, placa2, placa3, " +
  "cadencia_veiculos(placa, placa_carreta, placa_central, motorista), " +
  "ordem_cargas(id, sequencia, descricao, data_carregamento), " +
  "ordem_itens(carga_id, pedido_id, pedido_numero, pedido_item, cliente, uf, municipio, produto_codigo, produto, unidade, categoria, quantidade, cliente_cnpj, cliente_endereco, cliente_telefone)";

export interface LinhaSb {
  id: string;
  numero: number;
  transportadora: string;
  transportadora_id: string | null;
  data_prevista: string | null;
  status: StatusOrdem;
  observacao: string | null;
  criado_por_email: string | null;
  created_at: string;
  updated_at: string;
  prev_chegada?: string | null;
  [k: string]: unknown;
  ordem_cargas: {
    id: string;
    sequencia: number;
    descricao: string | null;
    data_carregamento: string | null;
  }[];
  ordem_itens: {
    carga_id: string;
    pedido_id: string;
    pedido_numero: string;
    pedido_item: number;
    cliente: string | null;
    uf: string | null;
    municipio: string | null;
    produto_codigo: string | null;
    produto: string | null;
    unidade: string | null;
    categoria: string | null;
    quantidade: number | string;
    cliente_cnpj?: string | null;
    cliente_endereco?: string | null;
    cliente_telefone?: string | null;
  }[];
}

/**
 * Motorista e placas da ordem; o que estiver vazio vem do veículo da Cadência ligado a ela
 * (placa do cavalo, carreta, central e motorista) — assim saem no PDF da ordem de carregamento.
 */
function transporteComVeiculo(o: LinhaSb): Transporte {
  const t = {
    prevChegada: o.prev_chegada ?? null,
    ...(Object.fromEntries(CAMPOS_TRANSPORTE.map(([k, col]) => [k, String(o[col] ?? "")])) as Omit<
      Transporte,
      "prevChegada"
    >),
  };
  const bruto = o["cadencia_veiculos"] as
    | {
        placa?: string | null;
        placa_carreta?: string | null;
        placa_central?: string | null;
        motorista?: string | null;
      }
    | {
        placa?: string | null;
        placa_carreta?: string | null;
        placa_central?: string | null;
        motorista?: string | null;
      }[]
    | null
    | undefined;
  const v = Array.isArray(bruto) ? bruto[0] : bruto;
  if (!v) return t;
  return {
    ...t,
    motoristaNome: t.motoristaNome || String(v.motorista ?? ""),
    placa1: t.placa1 || String(v.placa ?? ""),
    placa2: t.placa2 || String(v.placa_carreta ?? ""),
    placa3: t.placa3 || String(v.placa_central ?? ""),
  };
}

export function paraOrdem(o: LinhaSb): Ordem {
  return {
    id: o.id,
    numero: o.numero,
    transportadora: o.transportadora,
    transportadoraId: o.transportadora_id,
    dataPrevista: o.data_prevista,
    status: o.status,
    observacao: o.observacao ?? "",
    transporte: transporteComVeiculo(o),
    criadoPorEmail: o.criado_por_email ?? "",
    criadoEm: o.created_at,
    atualizadoEm: o.updated_at,
    faturamento: paraFaturamento(o["faturamento"]),
    veiculoId: (o["veiculo_id"] as string | null) ?? null,
    veiculoLigadoEm: (o["veiculo_ligado_em"] as string | null) ?? null,
    cargas: [...(o.ordem_cargas ?? [])]
      .sort((a, b) => a.sequencia - b.sequencia)
      .map((c) => ({
        sequencia: c.sequencia,
        descricao: c.descricao ?? "",
        dataCarregamento: c.data_carregamento,
        itens: (o.ordem_itens ?? [])
          .filter((i) => i.carga_id === c.id)
          .map((i) => ({
            pedidoId: i.pedido_id,
            pedidoNumero: i.pedido_numero,
            pedidoItem: i.pedido_item,
            cliente: i.cliente ?? "",
            uf: i.uf ?? "",
            municipio: i.municipio ?? "",
            produtoCodigo: i.produto_codigo ?? "",
            produto: i.produto ?? "",
            unidade: i.unidade ?? "",
            categoria: i.categoria ?? "",
            quantidade: Number(i.quantidade),
            clienteCnpj: i.cliente_cnpj ?? "",
            clienteEndereco: i.cliente_endereco ?? "",
            clienteTelefone: i.cliente_telefone ?? "",
          })),
      })),
  };
}

/* ------------------------------ leitura ------------------------------ */

export const listarOrdens = createServerFn({ method: "POST" })
  .inputValidator((input: { status?: StatusOrdem | "todas" }) => ({
    status: (["aberta", "carregada", "cancelada"] as const).includes(input?.status as StatusOrdem)
      ? (input.status as StatusOrdem)
      : ("todas" as const),
  }))
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    let q = sb.from("ordens_transporte").select(SELECT_ORDEM).order("numero", { ascending: false });
    if (data.status !== "todas") q = q.eq("status", data.status);
    const { data: rows, error } = await q.limit(500);
    if (error) erroSb(error);
    return (rows as unknown as LinhaSb[]).map(paraOrdem);
  });

/** Quantidade reservada (ordens abertas) por pedido e item: "pedidoId|item" → quantidade. */
export const reservasOrdens = createServerFn({ method: "GET" }).handler(async () => {
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("ordem_itens")
    .select("pedido_id, pedido_item, quantidade, ordens_transporte!inner(numero, status)")
    .eq("ordens_transporte.status", "aberta");
  if (error) erroSb(error);
  const out: Record<string, { quantidade: number; ordens: number[] }> = {};
  for (const r of (data ?? []) as unknown as {
    pedido_id: string;
    pedido_item: number;
    quantidade: number | string;
    ordens_transporte: { numero: number } | { numero: number }[];
  }[]) {
    const k = `${r.pedido_id}|${r.pedido_item}`;
    const o = out[k] ?? { quantidade: 0, ordens: [] };
    o.quantidade += Number(r.quantidade);
    const ord = Array.isArray(r.ordens_transporte) ? r.ordens_transporte : [r.ordens_transporte];
    for (const x of ord) if (!o.ordens.includes(x.numero)) o.ordens.push(x.numero);
    out[k] = o;
  }
  return out;
});

/* ------------------------------ gravação ------------------------------ */

interface NovaOrdem {
  transportadora: string;
  transportadoraId?: string | null;
  dataPrevista?: string | null;
  observacao?: string;
  transporte?: Partial<Transporte>;
  cargas: { descricao?: string; dataCarregamento?: string | null; itens: ItemOrdem[] }[];
  /** veículo da Cadência que vai levar esta ordem (opcional) */
  veiculoId?: string | null;
}

function transporteSb(t: Partial<Transporte> | undefined) {
  const out: Record<string, string | null> = {
    prev_chegada: DATA.test(String(t?.prevChegada ?? "")) ? String(t!.prevChegada) : null,
  };
  for (const [k, col, max] of CAMPOS_TRANSPORTE) {
    let v = txt(t?.[k], max);
    if (k.startsWith("placa")) v = v.toUpperCase();
    out[col] = v || null;
  }
  return out;
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v: unknown, max = 300) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const numOuNull = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Lê o faturamento gravado (JSON) com validação. */
function paraFaturamento(bruto: unknown): Faturamento {
  const o = (bruto ?? {}) as Record<string, unknown>;
  const itensBrutos = (o["itens"] ?? {}) as Record<string, unknown>;
  const itens: Record<string, FaturamentoItem> = {};
  for (const [k, v] of Object.entries(itensBrutos)) {
    const it = (v ?? {}) as Record<string, unknown>;
    const lotes = (Array.isArray(it["lotes"]) ? (it["lotes"] as unknown[]) : [])
      .slice(0, 30)
      .map((l): LoteFat => {
        const lo = (l ?? {}) as Record<string, unknown>;
        return {
          codigo: txt(lo["codigo"], 40).toUpperCase(),
          quantidade: numOuNull(lo["quantidade"]),
        };
      })
      .filter((l) => l.codigo || l.quantidade != null);
    const valor = numOuNull(it["valor"]);
    if (valor != null || lotes.length) itens[String(k).slice(0, 120)] = { valor, lotes };
  }
  return { nota: txt(o["nota"], 2000), itens };
}

/** Sanitiza o faturamento recebido do navegador antes de gravar. */
function faturamentoSb(bruto: unknown): Faturamento {
  return paraFaturamento(bruto);
}

/** Colunas de placa/motorista do veículo da Cadência, só para o que estiver vazio na ordem. */
async function camposDoVeiculo(
  sb: Awaited<ReturnType<typeof sbDoUsuario>>["sb"],
  veiculoId: string,
  transporte: Record<string, string | null>,
  /** true: o veículo manda (vínculo/troca); false: só preenche o que estiver vazio na ordem */
  sobrescrever = false,
): Promise<Record<string, string | null>> {
  const { data } = await sb
    .from("cadencia_veiculos")
    .select("placa, placa_carreta, placa_central, motorista, motorista_id")
    .eq("id", veiculoId)
    .maybeSingle();
  const v = data as {
    placa?: string | null;
    placa_carreta?: string | null;
    placa_central?: string | null;
    motorista?: string | null;
    motorista_id?: string | null;
  } | null;
  if (!v) return {};
  const out: Record<string, string | null> = {};
  const placa = (x: unknown) =>
    String(x ?? "")
      .toUpperCase()
      .slice(0, 10);
  const vazio = (k: string) => sobrescrever || !transporte[k];
  if (vazio("motorista_nome") && v.motorista) {
    const nome = String(v.motorista).slice(0, 120);
    // outro motorista na ordem: os documentos do anterior não valem mais
    if (sobrescrever && transporte["motorista_nome"] && transporte["motorista_nome"] !== nome) {
      out["motorista_cpf"] = null;
      out["motorista_cnh"] = null;
      out["motorista_rg"] = null;
      out["motorista_fone"] = null;
    }
    out["motorista_nome"] = nome;
  }
  // motorista cadastrado: CPF e CNH vêm do cadastro
  if (v.motorista_id && (sobrescrever || !transporte["motorista_cpf"])) {
    const { data: m } = await sb
      .from("cadencia_motoristas")
      .select("cpf, cnh")
      .eq("id", v.motorista_id)
      .maybeSingle();
    const c = String((m as { cpf?: string } | null)?.cpf ?? "");
    if (c.length === 11)
      out["motorista_cpf"] = `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
    const h = String((m as { cnh?: string } | null)?.cnh ?? "");
    if (h) out["motorista_cnh"] = h;
  }
  if (vazio("placa1") && v.placa) out["placa1"] = placa(v.placa);
  if (sobrescrever) {
    out["placa2"] = v.placa_carreta ? placa(v.placa_carreta) : null;
    out["placa3"] = v.placa_central ? placa(v.placa_central) : null;
  } else {
    if (!transporte["placa2"] && v.placa_carreta) out["placa2"] = placa(v.placa_carreta);
    if (!transporte["placa3"] && v.placa_central) out["placa3"] = placa(v.placa_central);
  }
  return out;
}

export const criarOrdem = createServerFn({ method: "POST" })
  .inputValidator((input: NovaOrdem) => {
    const transportadora = txt(input?.transportadora, 200);
    if (!transportadora) throw new Error("Informe a transportadora.");
    const cargas = (Array.isArray(input?.cargas) ? input.cargas : [])
      .map((c) => ({
        descricao: txt(c?.descricao, 200),
        dataCarregamento: DATA.test(String(c?.dataCarregamento ?? ""))
          ? String(c.dataCarregamento)
          : null,
        itens: (Array.isArray(c?.itens) ? c.itens : [])
          .map((i) => ({
            pedidoId: txt(i?.pedidoId, 40),
            pedidoNumero: txt(i?.pedidoNumero, 40),
            pedidoItem: Math.trunc(Number(i?.pedidoItem)),
            cliente: txt(i?.cliente),
            uf: txt(i?.uf, 4),
            municipio: txt(i?.municipio, 120),
            produtoCodigo: txt(i?.produtoCodigo, 40),
            produto: txt(i?.produto),
            unidade: txt(i?.unidade, 10),
            categoria: txt(i?.categoria, 20),
            quantidade: Math.round(Number(i?.quantidade) * 1000) / 1000,
            clienteCnpj: txt(i?.clienteCnpj, 30),
            clienteEndereco: txt(i?.clienteEndereco, 300),
            clienteTelefone: txt(i?.clienteTelefone, 60),
          }))
          .filter((i) => i.pedidoId && i.pedidoNumero && i.pedidoItem > 0 && i.quantidade > 0),
      }))
      .filter((c) => c.itens.length);
    if (!cargas.length)
      throw new Error("Inclua pelo menos uma carga com um pedido e a quantidade.");
    if (cargas.length > 30) throw new Error("No máximo 30 cargas por ordem.");
    return {
      transportadora,
      transportadoraId: txt(input?.transportadoraId, 40) || null,
      dataPrevista: DATA.test(String(input?.dataPrevista ?? ""))
        ? String(input.dataPrevista)
        : null,
      observacao: txt(input?.observacao, 4000),
      transporte: transporteSb(input?.transporte),
      cargas,
      veiculoId:
        input?.veiculoId && /^[0-9a-f-]{36}$/i.test(String(input.veiculoId))
          ? String(input.veiculoId)
          : null,
    };
  })
  .handler(async ({ data }) => {
    const { sb, email } = await sbDoUsuario();
    // placa/motorista do veículo da Cadência (preenche o que vier vazio na ordem)
    const doVeiculo = data.veiculoId
      ? await camposDoVeiculo(sb, data.veiculoId, data.transporte)
      : {};
    const { data: ordem, error: e1 } = await sb
      .from("ordens_transporte")
      .insert({
        transportadora: data.transportadora,
        transportadora_id: data.transportadoraId,
        data_prevista: data.dataPrevista,
        observacao: data.observacao || null,
        ...data.transporte,
        ...doVeiculo,
        ...(data.veiculoId ? { veiculo_id: data.veiculoId } : {}),
        criado_por_email: email || null,
      })
      .select("id, numero")
      .single();
    if (e1 || !ordem) erroSb(e1);
    const desfaz = async () => {
      await sb.from("ordens_transporte").delete().eq("id", ordem.id);
    };
    const { data: cargas, error: e2 } = await sb
      .from("ordem_cargas")
      .insert(
        data.cargas.map((c, i) => ({
          ordem_id: ordem.id,
          sequencia: i + 1,
          descricao: c.descricao || null,
          data_carregamento: c.dataCarregamento,
        })),
      )
      .select("id, sequencia");
    if (e2 || !cargas) {
      await desfaz();
      erroSb(e2);
    }
    const idCarga = new Map(cargas.map((c) => [c.sequencia as number, c.id as string]));
    const { error: e3 } = await sb.from("ordem_itens").insert(
      data.cargas.flatMap((c, i) =>
        c.itens.map((it) => ({
          ordem_id: ordem.id,
          carga_id: idCarga.get(i + 1),
          pedido_id: it.pedidoId,
          pedido_numero: it.pedidoNumero,
          pedido_item: it.pedidoItem,
          cliente: it.cliente || null,
          uf: it.uf || null,
          municipio: it.municipio || null,
          produto_codigo: it.produtoCodigo || null,
          produto: it.produto || null,
          unidade: it.unidade || null,
          categoria: it.categoria || null,
          quantidade: it.quantidade,
          cliente_cnpj: it.clienteCnpj || null,
          cliente_endereco: it.clienteEndereco || null,
          cliente_telefone: it.clienteTelefone || null,
        })),
      ),
    );
    if (e3) {
      await desfaz();
      erroSb(e3);
    }
    return { id: ordem.id as string, numero: ordem.numero as number };
  });

/** Muda a situação: carregada ou cancelada liberam a reserva; aberta reserva de novo. */
export const alterarStatusOrdem = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string; status: StatusOrdem }) => {
    const id = txt(input?.id, 40);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Ordem inválida.");
    if (!["aberta", "carregada", "cancelada"].includes(input?.status))
      throw new Error("Situação inválida.");
    return { id, status: input.status };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("ordens_transporte")
      .update({ status: data.status })
      .eq("id", data.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Ordem não encontrada ou sem permissão para alterar.");
    return { ok: true };
  });

/* ------------------------------ peso das embalagens ------------------------------ */

/** Peso (kg) por unidade de cada produto, salvo no Supabase (tabela produtos_peso). */
export const pesosProdutos = createServerFn({ method: "GET" }).handler(async () => {
  const { pesosDoSupabase } = await import("./supabase-usuario.server");
  return pesosDoSupabase();
});

/** Atualiza motorista, caminhão, previsão de chegada e observação de uma ordem. */
export const atualizarTransporteOrdem = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string; transporte: Partial<Transporte>; observacao?: string }) => {
    const id = txt(input?.id, 40);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Ordem inválida.");
    return {
      id,
      transporte: transporteSb(input?.transporte),
      observacao: input?.observacao == null ? undefined : txt(input.observacao, 4000),
    };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    const upd: Record<string, unknown> = { ...data.transporte };
    if (data.observacao !== undefined) upd["observacao"] = data.observacao || null;
    const { data: r, error } = await sb
      .from("ordens_transporte")
      .update(upd)
      .eq("id", data.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Ordem não encontrada ou sem permissão para alterar.");
    return { ok: true };
  });

/* ------------------------------ paletização ------------------------------ */

export interface Palete {
  produtoCodigo: string;
  produto: string;
  unidadesPorPalete: number;
  camadas: number | null;
  especie: string;
}

/** Paletização padrão: código do produto → unidades por palete. */
export const listarPaletes = createServerFn({ method: "GET" }).handler(async () => {
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("produtos_palete")
    .select("produto_codigo, produto, unidades_por_palete, camadas, especie");
  if (error) {
    if (/relation .* does not exist|Could not find the table/i.test(error.message ?? ""))
      return [] as Palete[];
    erroSb(error);
  }
  return (data ?? []).map((r): Palete => ({
    produtoCodigo: String(r.produto_codigo),
    produto: String(r.produto ?? ""),
    unidadesPorPalete: Number(r.unidades_por_palete),
    camadas: r.camadas == null ? null : Number(r.camadas),
    especie: String(r.especie ?? ""),
  }));
});

export const salvarPalete = createServerFn({ method: "POST" })
  .inputValidator((i: Palete & { remover?: boolean }) => {
    const produtoCodigo = txt(i?.produtoCodigo, 40);
    if (!produtoCodigo) throw new Error("Informe o produto.");
    const unidades = Number(i?.unidadesPorPalete);
    if (!i?.remover && !(unidades > 0)) throw new Error("Informe quantas unidades vão no palete.");
    const camadas =
      i?.camadas == null || (i.camadas as unknown) === "" ? null : Math.trunc(Number(i.camadas));
    return {
      remover: Boolean(i?.remover),
      produtoCodigo,
      produto: txt(i?.produto, 200),
      unidades,
      camadas: camadas && camadas > 0 ? camadas : null,
      especie: txt(i?.especie, 40),
    };
  })
  .handler(async ({ data }) => {
    const { sb, email } = await sbDoUsuario();
    if (data.remover) {
      const { error } = await sb
        .from("produtos_palete")
        .delete()
        .eq("produto_codigo", data.produtoCodigo);
      if (error) erroSb(error);
      return { ok: true };
    }
    const { error } = await sb.from("produtos_palete").upsert({
      produto_codigo: data.produtoCodigo,
      produto: data.produto || null,
      unidades_por_palete: data.unidades,
      camadas: data.camadas,
      especie: data.especie || null,
      atualizado_por_email: email || null,
    });
    if (error) erroSb(error);
    return { ok: true };
  });

/** Liga (ou desliga, com veiculoId null) uma ordem a um veículo da Cadência. */
export const vincularOrdemVeiculo = createServerFn({ method: "POST" })
  .inputValidator((i: { ordemId: string; veiculoId: string | null }) => {
    const ordemId = String(i?.ordemId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(ordemId)) throw new Error("Ordem inválida.");
    const v = i?.veiculoId ? String(i.veiculoId) : null;
    if (v && !/^[0-9a-f-]{36}$/i.test(v)) throw new Error("Veículo inválido.");
    return { ordemId, veiculoId: v };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    // ao ligar, também grava placa/motorista do veículo na ordem (o que estiver vazio)
    let extra: Record<string, string | null> = {};
    if (data.veiculoId) {
      const { data: atual } = await sb
        .from("ordens_transporte")
        .select("motorista_nome, placa1, placa2, placa3")
        .eq("id", data.ordemId)
        .maybeSingle();
      // o veículo manda: placa e motorista da ordem passam a ser os dele
      extra = await camposDoVeiculo(
        sb,
        data.veiculoId,
        (atual ?? {}) as Record<string, string | null>,
        true,
      );
    }
    // ligar: só ordem em aberto (desligar vale para qualquer uma)
    let q = sb
      .from("ordens_transporte")
      .update({ veiculo_id: data.veiculoId, ...extra })
      .eq("id", data.ordemId);
    if (data.veiculoId) q = q.eq("status", "aberta");
    const { data: r, error } = await q.select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Ordem não encontrada ou sem permissão para alterar.");
    return { ok: true };
  });

/** Grava a "Informação para Faturamento" (valor e lotes por produto) da ordem. */
export const salvarFaturamentoOrdem = createServerFn({ method: "POST" })
  .inputValidator((i: { id: string; faturamento: Faturamento }) => {
    const id = String(i?.id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Ordem inválida.");
    return { id, faturamento: faturamentoSb(i?.faturamento) };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    const { data: r, error } = await sb
      .from("ordens_transporte")
      .update({ faturamento: data.faturamento })
      .eq("id", data.id)
      .select("id");
    if (error) erroSb(error);
    if (!r?.length) throw new Error("Ordem não encontrada ou sem permissão para alterar.");
    return { ok: true };
  });
