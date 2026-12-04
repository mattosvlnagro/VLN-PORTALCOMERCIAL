/**
 * Remessa: pedido de um cliente (ex.: Atacadista Pontual) entregue a outro cliente.
 * Gravado só no Supabase (tabela pedidos_remessa) — nada vai para o WK.
 */
import { createServerFn } from "@tanstack/react-start";

export interface Remessa {
  pedidoId: string;
  pedidoNumero: string;
  clientePedido: string;
  destinatarioId: string;
  destinatarioNome: string;
  destinatarioCnpj: string;
  destinatarioMunicipio: string;
  destinatarioUf: string;
  observacao: string;
  atualizadoPor: string;
  atualizadoEm: string;
}

/** Cliente do cadastro do WK, para escolher o destinatário. */
export interface ClienteDestino {
  id: string;
  nome: string;
  cnpj: string;
  municipio: string;
  uf: string;
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para marcar remessas (peça acesso de edição em Pedidos).",
    );
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error(
      "A tabela de remessas ainda não existe no Supabase (rode a migração 20261203120000_pedidos_remessa.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

/** Todas as remessas marcadas, por id do pedido. */
export const listarRemessas = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("pedidos_remessa")
    .select(
      "pedido_id, pedido_numero, cliente_pedido, destinatario_id, destinatario_nome, destinatario_cnpj, destinatario_municipio, destinatario_uf, observacao, atualizado_por_email, updated_at",
    );
  if (error) {
    if (/relation .* does not exist|Could not find the table/i.test(error.message ?? ""))
      return {} as Record<string, Remessa>;
    erroSb(error);
  }
  const r: Record<string, Remessa> = {};
  for (const x of data ?? [])
    r[String(x.pedido_id)] = {
      pedidoId: String(x.pedido_id),
      pedidoNumero: String(x.pedido_numero ?? ""),
      clientePedido: String(x.cliente_pedido ?? ""),
      destinatarioId: String(x.destinatario_id ?? ""),
      destinatarioNome: String(x.destinatario_nome ?? ""),
      destinatarioCnpj: String(x.destinatario_cnpj ?? ""),
      destinatarioMunicipio: String(x.destinatario_municipio ?? ""),
      destinatarioUf: String(x.destinatario_uf ?? ""),
      observacao: String(x.observacao ?? ""),
      atualizadoPor: String(x.atualizado_por_email ?? ""),
      atualizadoEm: String(x.updated_at ?? ""),
    };
  return r;
});

export const salvarRemessa = createServerFn({ method: "POST" })
  .inputValidator((i: Partial<Remessa> & { remover?: boolean }) => {
    const pedidoId = txt(i?.pedidoId, 60);
    if (!pedidoId) throw new Error("Pedido não informado.");
    const destinatarioNome = txt(i?.destinatarioNome, 200);
    if (!i?.remover && !destinatarioNome) throw new Error("Informe o cliente que vai receber.");
    return {
      remover: Boolean(i?.remover),
      pedidoId,
      pedidoNumero: txt(i?.pedidoNumero, 40),
      clientePedido: txt(i?.clientePedido, 200),
      destinatarioId: txt(i?.destinatarioId, 40),
      destinatarioNome,
      destinatarioCnpj: txt(i?.destinatarioCnpj, 20),
      destinatarioMunicipio: txt(i?.destinatarioMunicipio, 80),
      destinatarioUf: txt(i?.destinatarioUf, 2).toUpperCase(),
      observacao: txt(i?.observacao, 500),
    };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    if (data.remover) {
      const { error } = await sb.from("pedidos_remessa").delete().eq("pedido_id", data.pedidoId);
      if (error) erroSb(error);
      return { ok: true };
    }
    const { error } = await sb.from("pedidos_remessa").upsert({
      pedido_id: data.pedidoId,
      pedido_numero: data.pedidoNumero || null,
      cliente_pedido: data.clientePedido || null,
      destinatario_id: data.destinatarioId || null,
      destinatario_nome: data.destinatarioNome,
      destinatario_cnpj: data.destinatarioCnpj || null,
      destinatario_municipio: data.destinatarioMunicipio || null,
      destinatario_uf: data.destinatarioUf || null,
      observacao: data.observacao || null,
      atualizado_por_email: email || null,
    });
    if (error) erroSb(error);
    return { ok: true };
  });

/** Clientes do cadastro do WK (nome, CNPJ, cidade/UF) para a busca do destinatário. */
export const clientesDestino = createServerFn({ method: "GET" }).handler(async () => {
  const { garanteAcessoWk } = await import("./wk-acesso.server");
  await garanteAcessoWk(["wk_pedidos", "wk_ordens", "wk_programacao"]);
  const clientes = (await import("./clientes-wk.json")).default as Record<
    string,
    { codigo: string; nome: string; cnpj: string; uf: string }
  >;
  const enderecos = (await import("./enderecos-wk.json")).default as Record<
    string,
    { municipio?: string; uf?: string }
  >;
  return Object.entries(clientes)
    .map(([id, c]): ClienteDestino => {
      const e = enderecos[c.codigo];
      return {
        id,
        nome: c.nome,
        cnpj: c.cnpj ?? "",
        municipio: e?.municipio ?? "",
        uf: (e?.uf || c.uf || "").toUpperCase(),
      };
    })
    .filter((c) => c.nome)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
});
