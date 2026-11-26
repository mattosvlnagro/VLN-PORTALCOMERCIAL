/**
 * Funções do servidor da página Pedidos (somente leitura no WK).
 */
import { createServerFn } from "@tanstack/react-start";
import type { PedidoLinha } from "./pedidos.server";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// mesmo período pedido de novo em poucos minutos não vai ao WK outra vez
const cache = new Map<
  string,
  { ate: number; dados: PedidoLinha[]; avisos: string[]; lidoEm: string }
>();
const CINCO_MIN = 5 * 60 * 1000;

export const listarPedidosWk = createServerFn({ method: "POST" })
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
    await garanteAcessoWk("wk_pedidos");
    const chave = `${data.inicio}|${data.fim}`;
    const c = cache.get(chave);
    if (c && !data.atualizar && c.ate > Date.now())
      return { pedidos: c.dados, avisos: c.avisos, lidoEm: c.lidoEm };
    const { buscarPedidos } = await import("./pedidos.server");
    const { pedidos, avisos } = await buscarPedidos(data.inicio, data.fim);
    const lidoEm = new Date().toISOString();
    cache.set(chave, { ate: Date.now() + CINCO_MIN, dados: pedidos, avisos, lidoEm });
    return { pedidos, avisos, lidoEm };
  });

export interface NotaDoPedido {
  id: string;
  nf: number | null;
  serie: string;
  data: string | null;
  tipo: string;
  finalidade: string;
  situacao: string;
  cancelada: boolean;
  cfop: string;
  natureza: string;
  pesoLiquido: number;
  valorTotal: number;
  itens: { produto: string; unidade: string; quantidade: number; valorTotal: number }[];
}

/** Notas fiscais de um mês que citam o pedido (o pedido vem na própria nota). */
export const notasDoPedidoWk = createServerFn({ method: "POST" })
  .inputValidator((input: { numero: string; inicio: string; fim: string }) => {
    const numero = String(input?.numero ?? "").trim();
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!numero) throw new Error("Informe o pedido.");
    if (!DATA.test(inicio) || !DATA.test(fim) || inicio > fim) throw new Error("Período inválido.");
    if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 31)
      throw new Error("Consulte um mês por vez.");
    return { numero, inicio, fim };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_pedidos");
    const { notasDoPeriodo } = await import("./notas-cache.server");
    const { itensDaNota } = await import("./notas.server");
    const { notas } = await notasDoPeriodo(data.inicio, data.fim);
    const achadas = notas.filter(
      (n) =>
        n.origem === "nota" &&
        n.pedidos
          .split(",")
          .map((x) => x.trim())
          .includes(data.numero),
    );
    const out: NotaDoPedido[] = [];
    for (const n of achadas)
      out.push({
        id: n.id,
        nf: n.nf,
        serie: n.serie,
        data: n.data,
        tipo: n.tipo,
        finalidade: n.finalidade,
        situacao: n.situacao,
        cancelada: n.cancelada,
        cfop: n.cfop,
        natureza: n.natureza,
        pesoLiquido: n.pesoLiquido,
        valorTotal: n.valorTotal,
        // os itens não vêm na lista de notas: lê a nota completa (poucas por pedido)
        itens: (await itensDaNota(n.id)).map((i) => ({
          produto: i.produto,
          unidade: i.unidade,
          quantidade: i.quantidade,
          valorTotal: i.valorTotal,
        })),
      });
    return out;
  });
