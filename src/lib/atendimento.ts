/**
 * Atendimento do mês: volume faturado no mês (notas fiscais do pedido) sobre o volume
 * programado para carregar no mês. O faturado cobre as datas da mais antiga para a mais nova.
 */
export interface Parcela {
  id: string;
  data: string; // yyyy-mm-dd (carregamento)
  t: number;
  situacao: string;
  /** a carga tem NF digitada */
  temNf?: boolean;
  /** peso da(s) NF(s) da própria carga; ausente quando a nota não foi encontrada */
  nfT?: number | undefined;
}
export type SituacaoParcela =
  "atendida" | "parcial" | "atrasada" | "programada" | "carregada" | "semNota" | "fora";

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
  const ativas = parcelas
    .filter((x) => !["cancelado", "suspenso"].includes(x.situacao))
    .sort((a, b) => a.data.localeCompare(b.data));
  let programado = 0;
  let proprio = 0; // faturado pelas NFs digitadas nas cargas
  let antes = 0; // volume das cargas sem NF já cobertas pelas notas do pedido
  for (const p of ativas) {
    programado += p.t;
    if (p.temNf) {
      proprio += p.nfT ?? 0;
      out[p.id] = p.nfT == null ? "semNota" : p.nfT >= p.t * CHEIO ? "atendida" : "parcial";
      continue;
    }
    const coberto = Math.min(p.t, Math.max(0, faturado - antes));
    antes += p.t;
    out[p.id] =
      p.t > 0 && coberto >= p.t * CHEIO
        ? "atendida"
        : coberto > 0.001
          ? "parcial"
          : p.situacao === "carregado"
            ? "carregada"
            : p.data < hoje
              ? "atrasada"
              : "programada";
  }
  const total = faturado + proprio;
  const atendido = Math.min(total, programado);
  return {
    programado,
    faturado: total,
    atendido,
    atendimento: programado > 0 ? (atendido / programado) * 100 : null,
    parcelas: out,
  };
}
