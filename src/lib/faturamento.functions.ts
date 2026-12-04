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
  transportadora: string;
  motorista: string;
  placas: string;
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

/**
 * Uma parte (até 8 dias) de um mês: as notas do mês vêm do cache (leitura leve) e os itens
 * das vendas são lidos só para a parte, para cada chamada caber no limite de tempo do servidor.
 * Sem `parte`, devolve só as devoluções do mês.
 */
export const faturamentoMesWk = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { inicio: string; fim: string; parte?: [string, string]; atualizar?: boolean }) => {
      const inicio = String(input?.inicio ?? "");
      const fim = String(input?.fim ?? "");
      if (!DATA.test(inicio) || !DATA.test(fim))
        throw new Error("Informe as datas inicial e final.");
      if (inicio > fim) throw new Error("A data inicial é maior que a final.");
      if ((Date.parse(fim) - Date.parse(inicio)) / 86_400_000 > 31)
        throw new Error("Consulte um mês por vez.");
      const p = Array.isArray(input?.parte) ? input.parte.map(String) : null;
      if (p && (!DATA.test(p[0] ?? "") || !DATA.test(p[1] ?? "") || p[0]! > p[1]!))
        throw new Error("Parte inválida.");
      if (p && (Date.parse(p[1]!) - Date.parse(p[0]!)) / 86_400_000 > 8)
        throw new Error("Parte muito longa.");
      return {
        inicio,
        fim,
        parte: p ? ([p[0]!, p[1]!] as [string, string]) : null,
        atualizar: Boolean(input?.atualizar),
      };
    },
  )
  .handler(async ({ data }) => {
    const { garanteAcessoWk } = await import("./wk-acesso.server");
    await garanteAcessoWk(["wk_faturamento", "wk_relatorios"]);
    const { notasDoPeriodo } = await import("./notas-cache.server");
    const { itensDoIntervalo } = await import("./notas.server");
    // "atualizar" relê o mês só na primeira parte
    const primeira = !data.parte || data.parte[0] === data.inicio;
    const { notas, avisos, lidoEm } = await notasDoPeriodo(
      data.inicio,
      data.fim,
      data.atualizar && primeira,
    );
    const itens = data.parte ? await itensDoIntervalo(data.parte[0], data.parte[1]) : null;
    // peso das embalagens salvo no Supabase (produtos_peso); sem ele valem as regras fixas
    const { pesosDoSupabase } = await import("./supabase-usuario.server");
    const pesos = itens ? await pesosDoSupabase() : {};

    const vendas: VendaLinha[] = [];
    // bonificações (CFOP x.910 / x.911): mesma linha da venda, em lista separada
    const bonificacoes: VendaLinha[] = [];
    const devolucoes: DevolucaoVenda[] = [];
    for (const n of notas) {
      if (n.cancelada) continue;
      if (n.grupo === "devolucoes" && n.tipoDevolucao === "Devolução de venda") {
        // devoluções só uma vez por mês (na chamada sem parte ou na primeira parte)
        if (!primeira) continue;
        const nfsOrigem = [
          ...new Set(
            n.nfOrigem
              .split(",")
              .map((x) => Number(x.trim()))
              .filter((x) => x > 0),
          ),
        ];
        devolucoes.push({
          id: n.id,
          nf: n.nf,
          data: n.data,
          emitidaPor: n.emitidaPor,
          valor: n.valorTotal,
          kg: null, // kg proporcional ao valor devolvido
          nfsOrigem,
        });
        continue;
      }
      if (!itens || !data.parte) continue;
      if (n.tipo !== "Saída" || n.origem !== "nota" || !n.data) continue;
      const bonif = n.grupo === "bonificacoes";
      if (n.data < data.parte[0] || n.data > data.parte[1]) continue;
      if (/duplicatas\/\s*titulos negociados/i.test(n.cliente)) continue;
      (itens.get(n.id) ?? []).forEach((i, idx) => {
        const cfop = (i.cfop || n.cfop).replace(/\D/g, "");
        if (!bonif && !CFOP_VENDA.has(cfop)) return;
        if (PRODUTOS_FORA.includes(i.produto.trim().toUpperCase())) return;
        const resumo = resumido(i.codigo, i.produto);
        const grupo = grupoVenda(resumo);
        // categoria pela unidade de venda; sem unidade no de-para, pelo grupo do produto
        const categoria = categoriaUnidade(i.unidade) || (grupo === "Outros" ? "" : grupo);
        if (!categoria && !bonif) return;
        (bonif ? bonificacoes : vendas).push({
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
          kg: kgDoItem(i.codigo, i.produto, i.unidade, i.quantidade, i.valorTotal, pesos[i.codigo]),
          clienteCodigo: n.clienteCodigo,
          cliente: n.cliente,
          cnpj: n.cnpj,
          uf: n.uf,
          municipio: n.municipio,
          representante: n.representante,
          pedidos: n.pedidos,
          valor: i.valorTotal,
          transportadora: n.transportadora,
          motorista: n.motorista,
          placas: n.placas,
        });
      });
    }
    return { vendas, bonificacoes, devolucoes, avisos, lidoEm };
  });
