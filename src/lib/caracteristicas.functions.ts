/**
 * Características do produto (granel) por cliente — vão na observação da ordem de
 * carregamento. Gravado só no Supabase (tabela caracteristicas_cliente) — nada vai para o WK.
 */
import { createServerFn } from "@tanstack/react-start";

export interface Caracteristica {
  id: number;
  clienteChave: string;
  clienteNome: string;
  clienteCnpj: string;
  produtoCodigo: string; // "" = vale para todo granel do cliente
  produto: string;
  descricao: string;
  atualizadoPor: string;
  atualizadoEm: string;
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Chave do cliente: CNPJ só com números ou, sem CNPJ, o nome em maiúsculas. */
export function chaveCliente(cnpj: string, nome: string): string {
  const d = String(cnpj ?? "").replace(/\D/g, "");
  return d.length >= 11
    ? d
    : String(nome ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, " ");
}

const semTabela = (m: string) => /relation .* does not exist|Could not find the table/i.test(m);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para alterar as características (peça acesso de edição em Ordem de carregamento).",
    );
  if (semTabela(m))
    throw new Error(
      "A tabela caracteristicas_cliente ainda não existe no Supabase (rode a migração 20261216120000_caracteristicas_publica.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

export const listarCaracteristicas = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("caracteristicas_cliente")
    .select("*")
    .order("cliente_nome")
    .order("produto_codigo");
  if (error) {
    if (semTabela(error.message ?? "")) return [] as Caracteristica[];
    erroSb(error);
  }
  return (data ?? []).map((x: Record<string, unknown>): Caracteristica => ({
    id: Number(x["id"]),
    clienteChave: String(x["cliente_chave"] ?? ""),
    clienteNome: String(x["cliente_nome"] ?? ""),
    clienteCnpj: String(x["cliente_cnpj"] ?? ""),
    produtoCodigo: String(x["produto_codigo"] ?? ""),
    produto: String(x["produto"] ?? ""),
    descricao: String(x["descricao"] ?? ""),
    atualizadoPor: String(x["atualizado_por_email"] ?? ""),
    atualizadoEm: String(x["updated_at"] ?? ""),
  }));
});

export interface CaracteristicaEntrada {
  clienteNome: string;
  clienteCnpj?: string;
  produtoCodigo?: string;
  produto?: string;
  descricao: string;
}

/** Grava (inclui ou substitui) as características de cliente + produto. */
export const salvarCaracteristicas = createServerFn({ method: "POST" })
  .inputValidator((i: { itens: CaracteristicaEntrada[] }) => {
    const itens = (Array.isArray(i?.itens) ? i.itens : []).slice(0, 100).map((x) => {
      const clienteNome = txt(x?.clienteNome, 200).toUpperCase();
      const clienteCnpj = txt(x?.clienteCnpj, 30);
      const descricao = txt(x?.descricao, 2000);
      if (!clienteNome) throw new Error("Informe o cliente.");
      if (!descricao) throw new Error(`Escreva as características de ${clienteNome}.`);
      return {
        cliente_chave: chaveCliente(clienteCnpj, clienteNome),
        cliente_nome: clienteNome,
        cliente_cnpj: clienteCnpj || null,
        produto_codigo: txt(x?.produtoCodigo, 40),
        produto: txt(x?.produto, 200) || null,
        descricao,
      };
    });
    return { itens };
  })
  .handler(async ({ data }) => {
    if (!data.itens.length) return { gravadas: 0 };
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    const linhas = data.itens.map((x) => ({
      ...x,
      atualizado_por_email: email || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await sb
      .from("caracteristicas_cliente")
      .upsert(linhas, { onConflict: "cliente_chave,produto_codigo" });
    if (error) erroSb(error);
    return { gravadas: linhas.length };
  });

export const excluirCaracteristica = createServerFn({ method: "POST" })
  .inputValidator((i: { id: number }) => {
    const id = Number(i?.id);
    if (!(id > 0)) throw new Error("Registro inválido.");
    return { id };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    const { error } = await sb.from("caracteristicas_cliente").delete().eq("id", data.id);
    if (error) erroSb(error);
    return { ok: true };
  });

/** Características para cliente + produto: a do produto, senão a geral do cliente. */
export function acharCaracteristica(
  lista: Caracteristica[],
  clienteCnpj: string,
  clienteNome: string,
  produtoCodigo: string,
): Caracteristica | undefined {
  const k = chaveCliente(clienteCnpj, clienteNome);
  const kNome = chaveCliente("", clienteNome);
  const doCliente = lista.filter((c) => c.clienteChave === k || c.clienteChave === kNome);
  return (
    doCliente.find((c) => c.produtoCodigo && c.produtoCodigo === produtoCodigo) ??
    doCliente.find((c) => !c.produtoCodigo)
  );
}
