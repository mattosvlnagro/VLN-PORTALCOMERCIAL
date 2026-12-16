/**
 * Impressão das Ordens de carregamento fora da página Ordens (Cadência e página pública):
 * peso pelo cadastro de pesos e paletização pelas mesmas regras da página Pedidos.
 */
import { kgDoItem } from "./produto-resumo";
import { REGRAS_PADRAO, indiceRegras, type RegraPallet } from "./paletizacao";
import type { ItemOrdem, Ordem, Palete } from "./ordens.functions";

const ESPECIE: Record<string, string> = { BD: "Balde", CX: "Caixa", SC: "Saco", FD: "Fardo" };

export function calculosOrdem(pesos: Record<string, number>, regras: RegraPallet[] | undefined) {
  const regra = indiceRegras(regras?.length ? regras : REGRAS_PADRAO);
  const kgItem = (i: ItemOrdem) => {
    const q = Number(i.quantidade) || 0;
    const tab =
      pesos[i.produtoCodigo] ?? pesos[i.produtoCodigo.replace(/\D/g, "").padStart(8, "0")];
    return kgDoItem(i.produtoCodigo, i.produto, i.unidade, q, q * 1e6, tab);
  };
  const paleteDe = (i: ItemOrdem): Palete | undefined => {
    const r =
      regra(i.produtoCodigo, i.produto) ??
      regra(i.produtoCodigo.replace(/\D/g, "").padStart(8, "0"), i.produto);
    return r
      ? {
          produtoCodigo: r.produtoCodigo || i.produtoCodigo,
          produto: r.produto,
          unidadesPorPalete: r.qtdPallet,
          camadas: null,
          especie: ESPECIE[r.tipo.trim().toUpperCase()] ?? "",
        }
      : undefined;
  };
  return { kgItem, paleteDe };
}

/** Baixa uma ordem (PDF). */
export async function baixarOrdem(
  o: Ordem,
  pesos: Record<string, number>,
  regras: RegraPallet[] | undefined,
) {
  const { gerarOrdemCarregamentoPdf } = await import("./ordem-carregamento-pdf");
  const { kgItem, paleteDe } = calculosOrdem(pesos, regras);
  await gerarOrdemCarregamentoPdf(o, kgItem, paleteDe);
}

/** Baixa várias ordens num PDF só (ex.: todas as ordens de um veículo). */
export async function baixarOrdens(
  ordens: Ordem[],
  pesos: Record<string, number>,
  regras: RegraPallet[] | undefined,
  arquivo: string,
) {
  const { gerarOrdensCarregamentoPdf } = await import("./ordem-carregamento-pdf");
  const { kgItem, paleteDe } = calculosOrdem(pesos, regras);
  await gerarOrdensCarregamentoPdf(
    [...ordens].sort((a, b) => a.numero - b.numero),
    kgItem,
    paleteDe,
    arquivo,
  );
}
