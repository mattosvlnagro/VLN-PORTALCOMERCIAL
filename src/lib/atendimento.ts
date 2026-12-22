/**
 * Atendimento do mês: volume faturado no mês (notas fiscais do pedido) sobre o volume
 * programado para carregar no mês. O faturado cobre as datas da mais antiga para a mais nova.
 */
export interface Parcela {
  id: string;
  data: string; // yyyy-mm-dd (carregamento)
  t: number;
  situacao: string;
}
export type SituacaoParcela = "atendida" | "parcial" | "atrasada" | "programada" | "fora";

export interface Atendimento {
  programado: number;
  faturado: number;
  /** faturado que conta para o programado (não passa de 100%) */
  atendido: number;
  atendimento: number | null;
  parcelas: Record<string, SituacaoParcela>;
}

/** peso da balança raramente fecha exato: 95% do programado conta como atendido */
const CHEIO = 0.95;

export function calculaAtendimento(
  parcelas: Parcela[],
  faturado: number,
  hoje: string,
): Atendimento {
  const out: Atendimento["parcelas"] = {};
  for (const p of parcelas) out[p.id] = "fora";
  let antes = 0;
  for (const p of parcelas
    .filter((x) => !["cancelado", "suspenso"].includes(x.situacao))
    .sort((a, b) => a.data.localeCompare(b.data))) {
    const coberto = Math.min(p.t, Math.max(0, faturado - antes));
    antes += p.t;
    out[p.id] =
      p.t > 0 && coberto >= p.t * CHEIO
        ? "atendida"
        : coberto > 0.001
          ? "parcial"
          : p.data < hoje
            ? "atrasada"
            : "programada";
  }
  const atendido = Math.min(faturado, antes);
  return {
    programado: antes,
    faturado,
    atendido,
    atendimento: antes > 0 ? (atendido / antes) * 100 : null,
    parcelas: out,
  };
}
