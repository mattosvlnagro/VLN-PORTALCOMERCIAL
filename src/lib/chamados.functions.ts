/**
 * Mapa de entregas: cargas (pedido + linha) com veículo já chamado para carregar.
 * Gravado só no Supabase (tabela pedidos_chamado) — nada vai para o WK.
 */
import { createServerFn } from "@tanstack/react-start";

export interface Chamado {
  pedidoId: string;
  categoria: "Granel" | "Gordura";
  pedidoNumero: string;
  cliente: string;
  por: string;
  em: string;
  toneladas: number | null; // null = saldo todo
  pendenteBase: number | null; // saldo (t) do pedido quando foi marcado
}
export interface AlvoChamado {
  pedidoId: string;
  categoria: "Granel" | "Gordura";
  pedidoNumero?: string;
  cliente?: string;
  toneladas?: number | null; // parcial; null/ausente = saldo todo
  pendenteBase?: number | null;
}

const txt = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

function erroSb(e: { message?: string } | null): never {
  const m = e?.message ?? "erro desconhecido";
  if (/row-level security|permission denied/i.test(m))
    throw new Error(
      "Você não tem permissão para marcar veículos chamados (peça acesso de edição em Pedidos).",
    );
  if (/relation .* does not exist|Could not find the table/i.test(m))
    throw new Error(
      "A tabela pedidos_chamado ainda não existe no Supabase (rode a migração 20261204120000_pedidos_chamado.sql).",
    );
  throw new Error(`Supabase: ${m}`);
}

/** Cargas marcadas, pela chave "pedidoId|categoria". */
export const listarChamados = createServerFn({ method: "GET" }).handler(async () => {
  const { sbDoUsuario } = await import("./supabase-usuario.server");
  const { sb } = await sbDoUsuario();
  const { data, error } = await sb
    .from("pedidos_chamado")
    .select("*");
  if (error) {
    if (/relation .* does not exist|Could not find the table/i.test(error.message ?? ""))
      return {} as Record<string, Chamado>;
    erroSb(error);
  }
  const r: Record<string, Chamado> = {};
  for (const x of data ?? []) {
    const c: Chamado = {
      pedidoId: String(x.pedido_id),
      categoria: x.categoria === "Gordura" ? "Gordura" : "Granel",
      pedidoNumero: String(x.pedido_numero ?? ""),
      cliente: String(x.cliente ?? ""),
      por: String(x.chamado_por_email ?? ""),
      em: String(x.chamado_em ?? ""),
      toneladas: x.toneladas == null ? null : Number(x.toneladas),
      pendenteBase: x.pendente_base == null ? null : Number(x.pendente_base),
    };
    r[`${c.pedidoId}|${c.categoria}`] = c;
  }
  return r;
});

/** Marca (ou desmarca) várias cargas de uma vez — ex.: todos os pedidos de um ponto do mapa. */
export const marcarChamados = createServerFn({ method: "POST" })
  .inputValidator((i: { alvos: AlvoChamado[]; marcar: boolean }) => {
    const alvos = (Array.isArray(i?.alvos) ? i.alvos : [])
      .slice(0, 200)
      .map((a) => ({
        pedidoId: txt(a?.pedidoId, 60),
        categoria: a?.categoria === "Gordura" ? ("Gordura" as const) : ("Granel" as const),
        pedidoNumero: txt(a?.pedidoNumero, 40),
        cliente: txt(a?.cliente, 200),
        toneladas:
          a?.toneladas != null && Number(a.toneladas) > 0
            ? Math.round(Number(a.toneladas) * 1000) / 1000
            : null,
        pendenteBase:
          a?.pendenteBase != null && Number.isFinite(Number(a.pendenteBase))
            ? Math.round(Number(a.pendenteBase) * 1000) / 1000
            : null,
      }))
      .filter((a) => a.pedidoId);
    if (!alvos.length) throw new Error("Nenhuma carga informada.");
    return { alvos, marcar: Boolean(i?.marcar) };
  })
  .handler(async ({ data }) => {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb, email } = await sbDoUsuario();
    if (data.marcar) {
      const { error } = await sb.from("pedidos_chamado").upsert(
        data.alvos.map((a) => ({
          pedido_id: a.pedidoId,
          categoria: a.categoria,
          pedido_numero: a.pedidoNumero || null,
          cliente: a.cliente || null,
          chamado_por_email: email || null,
          chamado_em: new Date().toISOString(),
          toneladas: a.toneladas,
          pendente_base: a.pendenteBase,
        })),
      );
      if (error) erroSb(error);
    } else {
      for (const cat of ["Granel", "Gordura"] as const) {
        const ids = data.alvos.filter((a) => a.categoria === cat).map((a) => a.pedidoId);
        if (!ids.length) continue;
        const { error } = await sb
          .from("pedidos_chamado")
          .delete()
          .eq("categoria", cat)
          .in("pedido_id", ids);
        if (error) erroSb(error);
      }
    }
    return { ok: true };
  });
