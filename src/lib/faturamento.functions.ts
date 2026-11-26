/**
 * Faturamento geral (como o "Faturamento · Vendas Detalhe" do Power BI) — somente leitura no WK.
 * Uma linha por item das notas de venda; as devoluções de venda vêm junto para o rateio.
 * Frete (CT-e) entra depois.
 */
import { createServerFn } from "@tanstack/react-start";
import {
  categoriaUnidade,
  grupoVenda,
  kgDoItem,
  resumido,
  type GrupoVenda,
} from "./produto-resumo";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** CFOPs de venda considerados no Power BI (CFOP do item). */
const CFOP_VENDA = new Set(["5101", "5102", "5103", "5104", "5105", "5116", "6101", "6102"]);
const PRODUTOS_FORA = [
  "ANULACAO DE VALORES DE SERVICOS DE TRANSPORTE",
  "CFF - CACHO DE FRUTO FRESCO DE DENDE",
  "CFF - CACHOS DE FRUTO FRESCO 3º.",
  "OLEO DE PALMA(NÃO USAR ESSE PRODUTO)",
  "SUCATA DE ESTRUTURA",
];

export interface VendaLinha {
  id: string;
  notaId: string;
  data: string | null;
  nf: number | null;
  serie: string;
  cfop: string;
  resumo: string;
  grupo: GrupoVenda;
  categoria: string;
  codigo: string;
  produto: string;
  unidade: string;
  quantidade: number;
  kg: number;
  clienteCodigo: string;
  cliente: string;
  cnpj: string;
  uf: string;
  municipio: string;
  representante: string;
  pedidos: string;
  valor: number;
}

export interface DevolucaoVenda {
  id: string;
  nf: number | null;
  data: string | null;
  emitidaPor: string;
  valor: number;
  /** kg devolvido pelos itens da nota (null quando a nota não traz itens) */
  kg: number | null;
  /** números das NFs de venda devolvidas */
  nfsOrigem: number[];
}

export const faturamentoMesWk = createServerFn({ method: "POST" })
  .inputValidator((input: { inicio: string; fim: string; atualizar?: boolean }) => {
    const inicio = String(input?.inicio ?? "");
    const fim = String(input?.fim ?? "");
    if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error("Informe as datas inicial e final.");
    if (inicio > fim) throw new Error("A data inicial é maior que a final.");
    if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 31)
      throw new Error("Consulte um mês por vez.");
    return { inicio, fim, atualizar: Boolean(input?.atualizar) };
  })
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk("wk_faturamento");
    const { notasDoPeriodo } = await import("./notas-cache.server");
    const { notas, avisos, lidoEm } = await notasDoPeriodo(data.inicio, data.fim, data.atualizar);

    const vendas: VendaLinha[] = [];
    const devolucoes: DevolucaoVenda[] = [];
    for (const n of notas) {
      if (n.cancelada) continue;
      if (n.grupo === "devolucoes" && n.tipoDevolucao === "Devolução de venda") {
        const nfsOrigem = [
          ...new Set(
            n.nfOrigem
              .split(",")
              .map((x) => Number(x.trim()))
              .filter((x) => x > 0),
          ),
        ];
        const kg = n.itens.length
          ? n.itens.reduce(
              (s, i) => s + kgDoItem(i.codigo, i.produto, i.unidade, i.quantidade, i.valorTotal),
              0,
            )
          : null;
        devolucoes.push({
          id: n.id,
          nf: n.nf,
          data: n.data,
          emitidaPor: n.emitidaPor,
          valor: n.valorTotal,
          kg,
          nfsOrigem,
        });
        continue;
      }
      if (n.tipo !== "Saída" || n.origem !== "nota") continue;
      if (/duplicatas\/\s*titulos negociados/i.test(n.cliente)) continue;
      n.itens.forEach((i, idx) => {
        const cfop = (i.cfop || n.cfop).replace(/\D/g, "");
        if (!CFOP_VENDA.has(cfop)) return;
        if (PRODUTOS_FORA.includes(i.produto.trim().toUpperCase())) return;
        const resumo = resumido(i.codigo, i.produto);
        const grupo = grupoVenda(resumo);
        // categoria pela unidade de venda; sem unidade no de-para, pelo grupo do produto
        const categoria = categoriaUnidade(i.unidade) || (grupo === "Outros" ? "" : grupo);
        if (!categoria) return;
        vendas.push({
          id: `${n.id}-${idx}`,
          notaId: n.id,
          data: n.data,
          nf: n.nf,
          serie: n.serie,
          cfop: `${cfop.slice(0, 1)}.${cfop.slice(1)}`,
          resumo,
          grupo,
          categoria,
          codigo: i.codigo,
          produto: i.produto,
          unidade: i.unidade,
          quantidade: i.quantidade,
          kg: kgDoItem(i.codigo, i.produto, i.unidade, i.quantidade, i.valorTotal),
          clienteCodigo: n.clienteCodigo,
          cliente: n.cliente,
          cnpj: n.cnpj,
          uf: n.uf,
          municipio: n.municipio,
          representante: n.representante,
          pedidos: n.pedidos,
          valor: i.valorTotal,
        });
      });
    }
    return { vendas, devolucoes, avisos, lidoEm };
  });
