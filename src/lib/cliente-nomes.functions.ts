/**
 * Nomes de clientes inseridos manualmente (tabela cliente_nomes no Supabase).
 * Serve de fallback quando o WK não devolve o nome do cliente no pedido.
 * Leitura: qualquer usuário logado. Escrita: só administrador (RLS).
 */
import { createServerFn } from "@tanstack/react-start";
import { sbDoUsuario } from "./supabase-usuario.server";

export interface ClienteNome {
  clienteId: string;
  nome: string;
  cnpj: string;
  observacao: string;
  atualizadoPorEmail: string;
  atualizadoEm: string;
}

/** Cliente sem nome encontrado nos pedidos (para o admin preencher). */
export interface ClienteSemNome {
  clienteId: string;
  cnpj: string;
  pedidoExemplo: string;
  qtdPedidos: number;
}

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error("Só o administrador pode alterar os nomes de clientes.");
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error("A tabela cliente_nomes ainda não existe no Supabase (rode a migração).");
  throw new Error(`Supabase: ${m}`);
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

const paraNome = (r: Record<string, unknown>): ClienteNome => ({
  clienteId: String(r["cliente_id"] ?? ""),
  nome: String(r["nome"] ?? ""),
  cnpj: String(r["cnpj"] ?? ""),
  observacao: String(r["observacao"] ?? ""),
  atualizadoPorEmail: String(r["atualizado_por_email"] ?? ""),
  atualizadoEm: String(r["updated_at"] ?? ""),
});

/** Todos os nomes manuais cadastrados. */
export const listarClienteNomes = createServerFn({ method: "GET" }).handler(async () => {
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("cliente_nomes")
    .select("cliente_id, nome, cnpj, observacao, atualizado_por_email, updated_at")
    .order("nome");
  if (error) erroSb(error);
  return (data ?? []).map((r) => paraNome(r as Record<string, unknown>));
});

/** Insere ou atualiza o nome manual de um cliente (só admin, pela RLS). */
export const salvarClienteNome = createServerFn({ method: "POST" })
  .inputValidator((i: { clienteId: string; nome: string; cnpj?: string; observacao?: string }) => {
    const clienteId = txt(i?.clienteId, 60);
    const nome = txt(i?.nome, 200);
    if (!clienteId) throw new Error("Informe o código (Id) do cliente.");
    if (!nome) throw new Error("Informe o nome do cliente.");
    return { clienteId, nome, cnpj: txt(i?.cnpj, 20), observacao: txt(i?.observacao, 300) };
  })
  .handler(async ({ data }) => {
    const { sb, email } = await sbDoUsuario();
    const { error } = await sb.from("cliente_nomes").upsert(
      {
        cliente_id: data.clienteId,
        nome: data.nome,
        cnpj: data.cnpj || null,
        observacao: data.observacao || null,
        atualizado_por_email: email || null,
      },
      { onConflict: "cliente_id" },
    );
    if (error) erroSb(error);
    return { ok: true };
  });

/** Remove o nome manual de um cliente (só admin, pela RLS). */
export const excluirClienteNome = createServerFn({ method: "POST" })
  .inputValidator((i: { clienteId: string }) => {
    const clienteId = txt(i?.clienteId, 60);
    if (!clienteId) throw new Error("Cliente inválido.");
    return { clienteId };
  })
  .handler(async ({ data }) => {
    const { sb } = await sbDoUsuario();
    const { error } = await sb.from("cliente_nomes").delete().eq("cliente_id", data.clienteId);
    if (error) erroSb(error);
    return { ok: true };
  });

/** Clientes que aparecem nos pedidos do período SEM nome (para preencher manualmente). */
export const clientesSemNome = createServerFn({ method: "POST" })
  .inputValidator((i: { inicio: string; fim: string }) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const inicio = txt(i?.inicio, 10);
    const fim = txt(i?.fim, 10);
    if (!d.test(inicio) || !d.test(fim)) throw new Error("Período inválido.");
    return { inicio, fim };
  })
  .handler(async ({ data }): Promise<ClienteSemNome[]> => {
    const { buscarPedidos } = await import("./pedidos.server");
    const { pedidos } = await buscarPedidos(data.inicio, data.fim);
    const mapa = new Map<string, ClienteSemNome>();
    for (const p of pedidos) {
      if (p.clienteId && !p.cliente.trim()) {
        const atual = mapa.get(p.clienteId);
        if (atual) atual.qtdPedidos += 1;
        else
          mapa.set(p.clienteId, {
            clienteId: p.clienteId,
            cnpj: p.cnpj ?? "",
            pedidoExemplo: p.numero ?? "",
            qtdPedidos: 1,
          });
      }
    }
    return [...mapa.values()].sort((a, b) => b.qtdPedidos - a.qtdPedidos);
  });
