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
    await garanteAcessoWk(
      data.tipo === "pedido" ? "wk_pedidos" : ["wk_notas", "wk_faturamento", "wk_pedidos"],
    );
    const { detalhe } = await import("./detalhes.server");
    return detalhe(data.tipo, data.id);
  });

// arquivo da NF-e (DANFE em PDF ou XML) já gerado pelo WK; guarda 1 hora (o documento não muda)
const cacheArquivos = new Map<string, { ate: number; nome: string; base64: string }>();

/** DANFE (PDF) ou XML da NF-e, baixado do WK (GET downloadpdfnfe / downloadxmlnfe). */
export const arquivoNfWk = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string; formato: "pdf" | "xml" }) => {
    const id = String(input?.id ?? "").replace(/\D/g, "");
    if (!id) throw new Error("Nota inválida.");
    return { id, formato: input?.formato === "xml" ? ("xml" as const) : ("pdf" as const) };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(["wk_notas", "wk_faturamento", "wk_pedidos"]);
    const chave = `${data.formato}|${data.id}`;
    const c = cacheArquivos.get(chave);
    if (c && c.ate > Date.now()) return { nome: c.nome, base64: c.base64 };
    const { wkGet, wkQuery } = await import("./wk.server");
    const rota = data.formato === "pdf" ? "downloadpdfnfe" : "downloadxmlnfe";
    const r = await wkGet<
      { id?: string; nomeArquivo?: string; pdfBase64?: string; xmlBase64?: string }[]
    >(`/api/comercial/v1/nota-fiscal/${rota}${wkQuery({ Ids: [data.id] })}`);
    const a = (r.dados ?? [])[0];
    const base64 = (data.formato === "pdf" ? a?.pdfBase64 : a?.xmlBase64) ?? "";
    if (!base64)
      throw new Error(
        "O WK não devolveu o arquivo desta nota (só existe para NF-e autorizada emitida pela Vila Nova).",
      );
    const nome = a?.nomeArquivo || `NFe_${data.id}.${data.formato}`;
    cacheArquivos.set(chave, { ate: Date.now() + 60 * 60 * 1000, nome, base64 });
    while (cacheArquivos.size > 30) cacheArquivos.delete(cacheArquivos.keys().next().value!);
    return { nome, base64 };
  });
