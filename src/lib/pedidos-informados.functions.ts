/**
 * Pedidos informados: registro à parte (não vai para o WK). Gravado no Supabase
 * com o login do usuário (as regras de acesso valem).
 */
import { createServerFn } from "@tanstack/react-start";
import type { ItemPed, LotePed } from "./pedidos-informados-parser";
import { chaveCliente } from "./caracteristicas.functions";

export type StatusPedInformado = "aberto" | "faturado" | "cancelado";

export interface PedidoInformado {
  id: number;
  clienteNome: string;
  clienteCnpj: string;
  clienteChave: string;
  prazo: string;
  frete: string;
  itens: ItemPed[];
  observacao: string;
  status: StatusPedInformado;
  criadoPor: string;
  criadoEm: string;
  atualizadoEm: string;
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const numOk = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const semTabela = (m: string) => /relation .* does not exist|Could not find the table/i.test(m);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para alterar pedidos informados (peça acesso de edição nesta página).",
    );
  if (semTabela(m))
    throw new Error(
      "A tabela pedidos_informados ainda não existe no Supabase (rode a migração 20261216180000_pedidos_informados.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

function limpaItens(bruto: unknown): ItemPed[] {
  const arr = Array.isArray(bruto) ? bruto : [];
  return arr.slice(0, 60).map((x): ItemPed => {
    const o = (x ?? {}) as Record<string, unknown>;
    const lotes = (Array.isArray(o["lotes"]) ? (o["lotes"] as unknown[]) : [])
      .slice(0, 30)
      .map((l): LotePed => {
        const lo = (l ?? {}) as Record<string, unknown>;
        return { codigo: txt(lo["codigo"], 40).toUpperCase(), quantidade: numOk(lo["quantidade"]) };
      })
      .filter((l) => l.codigo || l.quantidade != null);
    return {
      produto: txt(o["produto"], 200),
      produtoCodigo: txt(o["produtoCodigo"], 40),
      quantidade: numOk(o["quantidade"]),
      unidade: txt(o["unidade"], 10).toUpperCase(),
      embalagem: txt(o["embalagem"], 30),
      paletes: numOk(o["paletes"]),
      valor: numOk(o["valor"]),
      lotes,
    };
  });
}

function paraPedido(x: Record<string, unknown>): PedidoInformado {
  return {
    id: Number(x["id"]),
    clienteNome: String(x["cliente_nome"] ?? ""),
    clienteCnpj: String(x["cliente_cnpj"] ?? ""),
    clienteChave: String(x["cliente_chave"] ?? ""),
    prazo: String(x["prazo"] ?? ""),
    frete: String(x["frete"] ?? ""),
    itens: limpaItens(x["itens"]),
    observacao: String(x["observacao"] ?? ""),
    status: (["aberto", "faturado", "cancelado"].includes(String(x["status"]))
      ? x["status"]
      : "aberto") as StatusPedInformado,
    criadoPor: String(x["criado_por_email"] ?? ""),
    criadoEm: String(x["created_at"] ?? ""),
    atualizadoEm: String(x["updated_at"] ?? ""),
  };
}

export const listarPedidosInformados = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("pedidos_informados")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) {
    if (semTabela(error.message ?? "")) return [] as PedidoInformado[];
    erroSb(error);
  }
  return (data ?? []).map((x: Record<string, unknown>) => paraPedido(x));
});

export interface PedidoInformadoEntrada {
  id?: number | null;
  clienteNome: string;
  clienteCnpj?: string;
  prazo?: string;
  frete?: string;
  observacao?: string;
  status?: StatusPedInformado;
  itens: ItemPed[];
}

export const salvarPedidoInformado = createServerFn({ method: "POST" })
  .inputValidator((i: PedidoInformadoEntrada) => {
    const clienteNome = txt(i?.clienteNome, 200);
    if (!clienteNome) throw new Error("Informe o cliente.");
    const itens = limpaItens(i?.itens).filter((x) => x.produto || x.quantidade != null);
    if (!itens.length) throw new Error("Inclua pelo menos um produto.");
    const clienteCnpj = txt(i?.clienteCnpj, 30);
    const status = (
      ["aberto", "faturado", "cancelado"].includes(String(i?.status)) ? i!.status : "aberto"
    ) as StatusPedInformado;
    return {
      id: i?.id ?? null,
      clienteNome,
      clienteCnpj,
      clienteChave: chaveCliente(clienteCnpj, clienteNome),
      prazo: txt(i?.prazo, 60),
      frete: txt(i?.frete, 40),
      observacao: txt(i?.observacao, 2000),
      status,
      itens,
    };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const linha = {
      cliente_nome: data.clienteNome,
      cliente_cnpj: data.clienteCnpj || null,
      cliente_chave: data.clienteChave || null,
      prazo: data.prazo || null,
      frete: data.frete || null,
      observacao: data.observacao || null,
      status: data.status,
      itens: data.itens,
    };
    if (data.id) {
      const { error } = await sb.from("pedidos_informados").update(linha).eq("id", data.id);
      if (error) erroSb(error);
      return { id: data.id };
    }
    const { data: ins, error } = await sb
      .from("pedidos_informados")
      .insert({ ...linha, criado_por_email: email || null })
      .select("id")
      .single();
    if (error) erroSb(error);
    return { id: Number((ins as { id: number }).id) };
  });

export const excluirPedidoInformado = createServerFn({ method: "POST" })
  .inputValidator((i: { id: number }) => {
    const id = Number(i?.id);
    if (!(id > 0)) throw new Error("Registro inválido.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    const { error } = await sb.from("pedidos_informados").delete().eq("id", data.id);
    if (error) erroSb(error);
    return { ok: true };
  });
