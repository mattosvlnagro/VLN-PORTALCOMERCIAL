/**
 * Separação das notas fiscais pelo CFOP (e, sem CFOP, pela finalidade da nota).
 * CFOP no formato "5.101" ou "5101": 1º dígito = entrada (1/2/3) ou saída (5/6/7);
 * os 3 últimos = operação.
 */
export type GrupoNota = "produtivas" | "devolucoes" | "bonificacoes" | "remessas" | "outras";

export const GRUPOS: { key: GrupoNota; label: string; descricao: string }[] = [
  {
    key: "produtivas",
    label: "Notas produtivas",
    descricao: "Vendas (CFOP 5/6/7.101 a 5/6/7.125, 4xx, 501/502, 651 a 656)",
  },
  {
    key: "devolucoes",
    label: "Devoluções",
    descricao:
      "Notas de devolução (x.201 a x.209, x.410 a x.413, x.553, x.556, x.660 a x.662) e a nota devolvida",
  },
  {
    key: "bonificacoes",
    label: "Bonificações",
    descricao: "Bonificação, doação, brinde e amostra grátis (x.910 e x.911)",
  },
  {
    key: "remessas",
    label: "Remessas",
    descricao: "Remessas e retornos (x.9xx, exceto 910/911) e transferências (x.151 a x.159)",
  },
  { key: "outras", label: "Outras", descricao: "Compras e demais operações" },
];

const DEVOLUCAO = new Set([
  201, 202, 203, 204, 208, 209, 410, 411, 412, 413, 553, 556, 660, 661, 662,
]);

export function grupoDaNota(
  cfop: string,
  finalidade: string,
  tipo: string,
  temPedido: boolean,
): GrupoNota {
  const d = cfop.replace(/\D/g, "");
  if (d.length === 4) {
    const entrada = "123".includes(d[0]!);
    const op = Number(d.slice(1));
    if (DEVOLUCAO.has(op)) return "devolucoes";
    if (op === 910 || op === 911) return "bonificacoes";
    if ((op >= 151 && op <= 159) || (op >= 900 && op <= 999)) return "remessas";
    if (
      !entrada &&
      ((op >= 101 && op <= 125) ||
        (op >= 401 && op <= 405) ||
        op === 501 ||
        op === 502 ||
        (op >= 651 && op <= 656))
    )
      return "produtivas";
    return "outras";
  }
  // sem CFOP (natureza ainda não identificada)
  if (/devolu/i.test(finalidade)) return "devolucoes";
  if (/sa[ií]da/i.test(tipo) && temPedido) return "produtivas";
  return "outras";
}

/** Devolução de venda (entrada) ou de compra (saída). */
export function tipoDevolucao(cfop: string, tipo: string): string {
  const d = cfop.replace(/\D/g, "");
  const entrada = d ? "123".includes(d[0]!) : /entrada/i.test(tipo);
  return entrada ? "Devolução de venda" : "Devolução de compra";
}
