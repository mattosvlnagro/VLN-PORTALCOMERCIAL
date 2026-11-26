/** Detalhe de nota fiscal ou pedido, lido do WK sob demanda (somente leitura). */
import { createServerFn } from "@tanstack/react-start";

export const detalheWk = createServerFn({ method: "POST" })
  .inputValidator((input: { tipo: "nota" | "pedido"; id: string }) => ({
    tipo: input?.tipo === "pedido" ? ("pedido" as const) : ("nota" as const),
    id: String(input?.id ?? "").replace(/\D/g, ""),
  }))
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(data.tipo === "nota" ? "wk_notas" : "wk_pedidos");
    const { detalhe } = await import("./detalhes.server");
    return detalhe(data.tipo, data.id);
  });
