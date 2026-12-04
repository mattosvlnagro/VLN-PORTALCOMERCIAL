/**
 * Funções do servidor da página Notas Fiscais (somente leitura no WK).
 */
import { createServerFn } from "@tanstack/react-start";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export const listarNotasWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string; atualizar?: boolean }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error("Informe as datas inicial e final.");
    if (inicio > fim) throw new Error("A data inicial é maior que a final.");
    const dias = (Date.parse(fim) - Date.parse(inicio)) / 86_400_000;
    if (dias > 366) throw new Error("Escolha um período de até 12 meses.");
    return { inicio, fim, atualizar: Boolean(input?.atualizar) };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(["wk_notas", "wk_relatorios"]);
    const { notasDoPeriodo } = await import("./notas-cache.server");
    return notasDoPeriodo(data.inicio, data.fim, data.atualizar);
  });

export interface NotaDevolvida {
  numero: number;
  id: string;
  data: string | null;
  valor: number;
  cliente: string;
  pedidos: string;
}

const cacheDevolvidas = new Map<number, { ate: number; v: NotaDevolvida | null }>();

/** Notas de venda que foram devolvidas (pelo número da NF de origem), consulta leve. */
export const notasDevolvidasWk = createServerFn({ method: "POST" })
  .inputValidator((input: { numeros: number[] }) => ({
    numeros: [...new Set((Array.isArray(input?.numeros) ? input.numeros : []).map(Number))]
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 60),
  }))
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_notas");
    const { wkGet, wkQuery } = await import("./wk.server");
    const { camel } = await import("./notas.server");
    const { clienteWk } = await import("./produtos-wk");
    const agora = Date.now();
    const inicio = agora;
    const out: Record<number, NotaDevolvida | null> = {};
    for (const numero of data.numeros) {
      const c = cacheDevolvidas.get(numero);
      if (c && c.ate > agora) {
        out[numero] = c.v;
        continue;
      }
      if (Date.now() - inicio > 20_000) break; // o resto vem na próxima chamada
      const r = await wkGet<Record<string, unknown>[]>(
        `/api/comercial/v1/nota-fiscal${wkQuery({
          NumeroInicial: numero,
          NumeroFinal: numero,
          Tipos: "Saida",
          Fields: [
            "Id",
            "Numero",
            "DataEmissao",
            "Total",
            "IdClienteFornecedor",
            "Pedidos",
            "Historico",
          ],
        })}`,
      );
      const n = (r.dados ?? [])
        .map((x) =>
          camel<{
            id?: string;
            numero?: number;
            dataEmissao?: string;
            total?: { valorTotalNotaFiscal?: number };
            idClienteFornecedor?: string;
            pedidos?: { numero?: string }[] | null;
            historico?: { complementos?: string[] | null } | null;
          }>(x),
        )
        .find((x) => x.numero === numero);
      const v: NotaDevolvida | null = n
        ? {
            numero,
            id: n.id ?? "",
            data: n.dataEmissao ? n.dataEmissao.slice(0, 10) : null,
            valor: n.total?.valorTotalNotaFiscal ?? 0,
            cliente:
              clienteWk(n.idClienteFornecedor)?.nome ||
              (n.historico?.complementos ?? [])
                .map((x) => x.replace(/^[\s-]+/, "").trim())
                .find((x) => x && !/^[\d.]+$/.test(x)) ||
              "",
            pedidos: (n.pedidos ?? [])
              .map((p) => p.numero)
              .filter(Boolean)
              .join(", "),
          }
        : null;
      cacheDevolvidas.set(numero, { ate: agora + 30 * 60 * 1000, v });
      out[numero] = v;
    }
    return out;
  });

/** Produtos das notas de um intervalo curto (até 8 dias): id da nota → descrições dos produtos. */
export const produtosDasNotasWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim) || inicio > fim) throw new Error("Período inválido.");
    if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 8)
      throw new Error("Intervalo muito longo.");
    return { inicio, fim };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_notas");
    const { itensDoIntervalo } = await import("./notas.server");
    const itens = await itensDoIntervalo(data.inicio, data.fim);
    const out: Record<string, string[]> = {};
    for (const [id, l] of itens) out[id] = [...new Set(l.map((i) => i.produto).filter(Boolean))];
    return out;
  });

/** Itens das notas de um intervalo curto (até 8 dias), para os relatórios avançados. */
export const itensNotasWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim) || inicio > fim) throw new Error("Período inválido.");
    if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 8)
      throw new Error("Intervalo muito longo.");
    return { inicio, fim };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(["wk_notas", "wk_relatorios"]);
    const { itensDoIntervalo } = await import("./notas.server");
    const itens = await itensDoIntervalo(data.inicio, data.fim);
    return [...itens.entries()].flatMap(([notaId, l]) =>
      l.map((i, idx) => ({ notaId, item: idx + 1, ...i })),
    );
  });
