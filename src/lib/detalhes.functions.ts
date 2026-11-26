/** Detalhe de nota fiscal ou pedido, lido do WK sob demanda (somente leitura). */
import { createServerFn } from "@tanstack/react-start";

export const detalheWk = createServerFn({ method: "POST" })
  .inputValidator((input: { tipo: "nota" | "pedido"; id: string }) => {
    const bruto = String(input?.id ?? "");
    // "entrada-123" = lançamento de entrada (devolução emitida por terceiro)
    const tipo = bruto.startsWith("entrada-")
      ? ("entrada" as const)
      : input?.tipo === "pedido"
        ? ("pedido" as const)
        : ("nota" as const);
    return { tipo, id: bruto.replace(/^entrada-/, "").replace(/\D/g, "") };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(data.tipo === "pedido" ? "wk_pedidos" : "wk_notas");
    const { detalhe } = await import("./detalhes.server");
    return detalhe(data.tipo, data.id);
  });
