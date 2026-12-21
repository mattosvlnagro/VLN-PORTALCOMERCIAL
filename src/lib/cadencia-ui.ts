/**
 * Cadência: nomes, cores e ordem dos status e formatos de data/hora (usados na página
 * logada e na página pública).
 */
import type { StatusCadencia, VeiculoCadencia } from "./cadencia.functions";
import type { Ordem } from "./ordens.functions";
import { kgDoItem, resumido } from "./produto-resumo";
import { resumoPallets, type BuscaRegra, type ItemPallet } from "./paletizacao";

export interface InfoStatus {
  label: string;
  curto: string;
  descricao: string;
  cor: string;
  fundo: string;
  tom: "bom" | "alerta" | "aviso" | "neutro";
}

export const STATUS: Record<StatusCadencia, InfoStatus> = {
  CHECKIN: {
    label: "Check-in",
    curto: "Check-in",
    descricao: "Motorista chegou",
    cor: "#2563EB",
    fundo: "#EAF1FE",
    tom: "neutro",
  },
  PATIO: {
    label: "No pátio",
    curto: "Pátio",
    descricao: "Com ordem de carregamento",
    cor: "#B88A00",
    fundo: "#FBF5DC",
    tom: "aviso",
  },
  EMBARQUE: {
    label: "Embarque",
    curto: "Embarque",
    descricao: "Dentro da fábrica",
    cor: "#1F8A43",
    fundo: "#E3F3E7",
    tom: "bom",
  },
  AGUARDANDO_PEDIDO: {
    label: "Aguardando pedido",
    curto: "Aguard. pedido",
    descricao: "Carregado, aguarda pedido para faturar",
    cor: "#EA7317",
    fundo: "#FDF0E4",
    tom: "aviso",
  },
  AGUARDANDO_LAUDO: {
    label: "Aguardando laudo",
    curto: "Aguard. laudo",
    descricao: "Carregado e faturado, aguarda o laudo",
    cor: "#7C3AED",
    fundo: "#F1EAFE",
    tom: "aviso",
  },
  FINALIZADO: {
    label: "Finalizado (saiu)",
    curto: "Finalizado",
    descricao: "Saiu da fábrica",
    cor: "#5B6B60",
    fundo: "#EEF1EF",
    tom: "neutro",
  },
  CANCELADO: {
    label: "Cancelado",
    curto: "Cancelado",
    descricao: "Movimentação cancelada",
    cor: "#B3261E",
    fundo: "#FBE4E2",
    tom: "alerta",
  },
};

export const ORDEM_STATUS: StatusCadencia[] = [
  "CHECKIN",
  "PATIO",
  "EMBARQUE",
  "AGUARDANDO_PEDIDO",
  "AGUARDANDO_LAUDO",
  "FINALIZADO",
  "CANCELADO",
];
export const ATIVO = (s: StatusCadencia) => s !== "FINALIZADO" && s !== "CANCELADO";

/** Nome do status conforme o movimento (na descarga, "Embarque" é o desembarque). */
export function infoStatus(s: StatusCadencia, movimento?: string): InfoStatus {
  if (movimento !== "DESCARREGAR") return STATUS[s];
  if (s === "EMBARQUE")
    return {
      ...STATUS[s],
      label: "Desembarque",
      curto: "Descarregando",
      descricao: "Dentro da fábrica descarregando",
    };
  if (s === "PATIO") return { ...STATUS[s], descricao: "Aguardando para descarregar" };
  return STATUS[s];
}

/** Status que o veículo pode ter (a descarga não tem ordem, "aguardando pedido" nem laudo). */
export const statusDoMovimento = (movimento?: string) =>
  movimento === "DESCARREGAR"
    ? ORDEM_STATUS.filter((s) => s !== "AGUARDANDO_PEDIDO" && s !== "AGUARDANDO_LAUDO")
    : ORDEM_STATUS;

/** Próximo passo do fluxo (a descarga não espera pedido para faturar). */
export function proximo(v: VeiculoCadencia): StatusCadencia | null {
  switch (v.status) {
    case "CHECKIN":
      return "PATIO";
    case "PATIO":
      return "EMBARQUE";
    case "EMBARQUE":
      return v.movimento === "DESCARREGAR" ? "FINALIZADO" : "AGUARDANDO_PEDIDO";
    case "AGUARDANDO_PEDIDO":
      return "AGUARDANDO_LAUDO";
    case "AGUARDANDO_LAUDO":
      return "FINALIZADO";
    default:
      return null;
  }
}

/** Horário em que o veículo entrou em cada etapa. */
export const horariosVeiculo = (v: VeiculoCadencia): [StatusCadencia, string | null][] => [
  ["CHECKIN", v.checkin],
  ["PATIO", v.patioEm],
  ["EMBARQUE", v.embarqueEm],
  ["AGUARDANDO_PEDIDO", v.aguardandoPedidoEm],
  ["AGUARDANDO_LAUDO", v.aguardandoLaudoEm],
  ["FINALIZADO", v.saida],
];

/* ------------------------------ formatos ------------------------------ */

/** AAA-0000 ou Mercosul AAA-0A00 */
export const PLACA_OK = /^[A-Z]{3}-\d[A-Z0-9]\d{2}$/;
/** Maiúsculas e o hífen no lugar enquanto digita: "smn5a23" → "SMN-5A23". */
export function formatarPlaca(v: unknown): string {
  const s = String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 7);
  return s.length > 3 ? `${s.slice(0, 3)}-${s.slice(3)}` : s;
}
/** "SMN-5A23 / ABC-1D23 / XYZ-9A87" (cavalo, carreta e central) */
export const conjuntoPlacas = (v: { placa: string; placaCarreta: string; placaCentral: string }) =>
  [v.placa, v.placaCarreta, v.placaCentral].filter(Boolean).join(" / ");

export const pad = (n: number) => String(n).padStart(2, "0");
export const isoDia = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dataCurta = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? "—"
    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const hora = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** "14/12 13:30" */
export const diaHora = (s: string | null | undefined) =>
  s ? `${dataCurta(s).slice(0, 5)} ${hora(s)}` : "—";
/** "2h15" / "35 min" / "3d 4h" */
export function duracao(desde: string, ate = Date.now()) {
  const min = Math.max(0, Math.round((ate - Date.parse(desde)) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${pad(min % 60)}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
export const horas = (desde: string) => (Date.now() - Date.parse(desde)) / 3_600_000;
export const num = (v: number | null) =>
  v == null
    ? "—"
    : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ------------------------- carga vinda das ordens de carregamento ------------------------- */

export interface ProdutoCarga {
  codigo: string;
  nome: string;
  resumo: string;
  quantidade: number;
  unidade: string;
}
export interface DestinoCarga {
  cliente: string;
  local: string;
}

/** Produtos (com código e quantidade somada) e destinos das ordens do veículo (sem as canceladas). */
export function cargaDasOrdens(ordens: Ordem[]): {
  produtos: ProdutoCarga[];
  destinos: DestinoCarga[];
} {
  const produtos = new Map<string, ProdutoCarga>();
  const destinos = new Map<string, DestinoCarga>();
  for (const o of ordens) {
    if (o.status === "cancelada") continue;
    for (const c of o.cargas)
      for (const i of c.itens) {
        const k = `${i.produtoCodigo || i.produto}|${i.unidade}`;
        const p = produtos.get(k);
        if (p) p.quantidade += Number(i.quantidade) || 0;
        else
          produtos.set(k, {
            codigo: i.produtoCodigo,
            nome: i.produto,
            resumo: resumido(i.produtoCodigo, i.produto),
            quantidade: Number(i.quantidade) || 0,
            unidade: i.unidade,
          });
        if (i.cliente && !destinos.has(i.cliente))
          destinos.set(i.cliente, {
            cliente: i.cliente,
            local: [i.municipio, i.uf].filter(Boolean).join("/"),
          });
      }
  }
  return { produtos: [...produtos.values()], destinos: [...destinos.values()] };
}

const qtdTxt = (q: number) => q.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
/** "01030007 VN PALMA - Rende mais (1.200 BD)" */
export const textoProduto = (p: ProdutoCarga) =>
  `${p.codigo ? `${p.codigo} ` : ""}${p.resumo} (${qtdTxt(p.quantidade)} ${p.unidade})`;
/** Produtos das ordens; sem ordem, o produto digitado no check-in. */
export const produtosVeiculo = (v: VeiculoCadencia, ordens: Ordem[]) => {
  const { produtos } = cargaDasOrdens(ordens);
  return produtos.length ? produtos.map(textoProduto).join(" · ") : v.produto;
};
/** Destinos (clientes) das ordens; sem ordem, o destino digitado no check-in. */
export const destinosVeiculo = (v: VeiculoCadencia, ordens: Ordem[]) => {
  const { destinos } = cargaDasOrdens(ordens);
  return destinos.length
    ? destinos.map((d) => (d.local ? `${d.cliente} (${d.local})` : d.cliente)).join(" · ")
    : v.destino;
};

/* --------------------- capacidade gerada nas ordens (t e pallets) --------------------- */

export interface CargaResumo {
  toneladas: number;
  paletes: number;
  temOrdem: boolean;
}

/** Toneladas e pallets que as ordens de carregamento do veículo geraram (sem as canceladas). */
export function cargaResumoOrdens(
  ordens: Ordem[],
  pesos: Record<string, number>,
  regra?: BuscaRegra,
): CargaResumo {
  let kg = 0;
  let temItem = false;
  const itens: ItemPallet[] = [];
  for (const o of ordens) {
    if (o.status === "cancelada") continue;
    for (const c of o.cargas)
      for (const i of c.itens) {
        temItem = true;
        const q = Number(i.quantidade) || 0;
        const tab =
          pesos[i.produtoCodigo] ?? pesos[i.produtoCodigo.replace(/\D/g, "").padStart(8, "0")];
        // valor alto (q*1e6) desliga a heurística de "kg lançado como TON"
        kg += kgDoItem(i.produtoCodigo, i.produto, i.unidade, q, q * 1e6, tab);
        itens.push({
          produtoCodigo: i.produtoCodigo,
          produto: i.produto,
          unidade: i.unidade,
          quantidade: q,
        });
      }
  }
  const r = regra ? resumoPallets(itens, regra) : null;
  return { toneladas: kg / 1000, paletes: r ? r.cheios + r.fracao : 0, temOrdem: temItem };
}

/** "32,5 t · 14 plt" a partir das ordens; vazio se não houver ordem. */
export const textoCapacidadeOrdens = (
  ordens: Ordem[],
  pesos: Record<string, number>,
  regra?: BuscaRegra,
): string => {
  const c = cargaResumoOrdens(ordens, pesos, regra);
  if (!c.temOrdem) return "";
  const t = c.toneladas
    ? `${c.toneladas.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} t`
    : "";
  const p = c.paletes ? `${c.paletes} plt` : "";
  return [t, p].filter(Boolean).join(" · ");
};
