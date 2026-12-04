/**
 * Regras do Power BI (Faturamento · Vendas Detalhe) para produto, grupo e kg.
 * Mesmas tabelas da consulta "D produto" e das colunas "Resumido (VD)", "Grupo (VD)" e "Kg (VD)".
 */

/** Código do produto (numérico) → nome abreviado e kg por unidade. */
const PRODUTOS: Record<number, [string, number | null]> = {
  1021334: ["RBDPO", 1000],
  1020123: ["PKO", 1000],
  1020117: ["CPO", 1000],
  1040120: ["AGL", 1000],
  1020118: ["PKO", 1000],
  1022217: ["RBDPK", 1000],
  1030001: ["VN PALMA - Caixa", 24],
  1030002: ["VN PALMA - RENDE MAIS", 14.5],
  1020121: ["RBDPO - Hibrido", 1000],
  2022218: ["OR - Efluente", 1000],
  2040125: ["CPO - Acido", 1000],
  1030004: ["VN PALMISTE", 14.5],
  1030005: ["VN 25", 14.5],
  2022217: ["VN ALGODÃO", 14.5],
  1030006: ["VN PALMA - Caixa", 24],
  1030007: ["VN PALMA - Rende mais", 14.5],
  1030008: ["VN PALMISTE", 14.5],
  1030003: ["VN 46", 24],
  1030014: ["GORDURA VEGETAL - Granel", 1000],
  2050058: ["GLICERINA REFINADA", 1000],
  2040124: ["Torta de Palmiste", 1000],
  1030009: ["VN MULT", 14.5],
  1040122: ["CINZA", 1000],
  3052023: ["ACIDO CÍTRICO", null],
  2022216: ["RBDPK", 1000],
  1030011: ["VN 46", 24],
  1020124: ["PURICOTTON", 14.5],
  1030016: ["VN PALMA - 35F", 24],
  1030015: ["VN PALMA - 35B", 24],
  1030017: ["VN PALMA -35L", 24],
  1030018: ["VN PALMA - 35RB", 24],
  1030019: ["VN PALMA - 35RW", 24],
  1030010: ["VN MULT 42 - Caixa", 24],
  1030021: ["VN PALMA - 35B Caixa 20kg", 20],
  1030023: ["ÓLEO DE SOJA SATURADO", 1000],
  2050051: ["ÓLEO DE SOJA REFINADO", 1000],
};

const doCodigo = (codigo: string) => PRODUTOS[Number(codigo.replace(/\D/g, "")) || -1];

/** Nome resumido do produto (coluna "Resumido" do Power BI). */
export function resumido(codigo: string, nome: string): string {
  const a = doCodigo(codigo)?.[0];
  if (a) return a;
  const n = nome.trim().toUpperCase();
  if (!n) return "(sem produto)";
  if (n === "NOZES") return "NOZES";
  if (n.includes("BORRA")) return "BORRA";
  if (n.includes("FIBRA")) return "FIBRA";
  if (n.includes("CACHO")) return "BUCHA (CFV)";
  if (n.includes("FERTILIZANTE") || n.includes("FOSFATO")) return "FERTILIZANTE";
  if (n.includes("ARGILA")) return "ARGILA";
  if (n.includes("BALDE 3KG")) return "VN PALMA - Balde 3kg";
  if (n.includes("MARGARINA")) return "MARGARINA";
  if (n.includes("INSETICIDA")) return "INSETICIDA";
  return "OUTROS";
}

export type GrupoVenda = "Granel" | "Gordura" | "Outros";

const GRANEL = new Set([
  "CPO",
  "PKO",
  "RBDPO",
  "RBDPK",
  "AGL",
  "RBDPO - Hibrido",
  "CPO - Acido",
  "GORDURA VEGETAL - Granel",
  "ÓLEO DE SOJA REFINADO",
  "ÓLEO DE SOJA SATURADO",
]);

/** Grupo do produto pelo nome resumido (coluna "Grupo (VD)"). */
export function grupoVenda(resumo: string): GrupoVenda {
  if (GRANEL.has(resumo)) return "Granel";
  if (resumo.startsWith("VN ") || resumo === "PURICOTTON" || resumo === "MARGARINA")
    return "Gordura";
  return "Outros";
}

/** Categoria pela unidade de venda (coluna "Personalizar" = Categoria). */
export function categoriaUnidade(unidade: string): "Granel" | "Gordura" | "" {
  const u = unidade.trim().toUpperCase();
  if (u === "TON") return "Granel";
  if (["UN", "UND", "UNI", "UNID", "BD", "CX"].includes(u)) return "Gordura";
  return "";
}

/** Quantidade em kg (coluna "Kg (VD)"). */
/** Peso da embalagem escrito na descrição: "CAIXA 24KG" → 24; "BALDE 14,5KG" → 14,5. */
export function kgDaDescricao(nome: string): number | null {
  const m = [...nome.toUpperCase().matchAll(/(\d+(?:[.,]\d+)?)\s*KGS?\b/g)].pop();
  if (!m) return null;
  const v = Number(m[1]!.replace(",", "."));
  return v > 0 ? v : null;
}

/**
 * Quantidade em kg (coluna "Kg (VD)" do Power BI).
 * `kgTabela`: peso por unidade salvo no Supabase (produtos_peso), quando houver.
 */
export function kgDoItem(
  codigo: string,
  nome: string,
  unidade: string,
  quantidade: number,
  valor: number,
  kgTabela?: number | null,
): number {
  const n = nome.toUpperCase();
  const u = unidade.trim().toUpperCase();
  const k = doCodigo(codigo)?.[1];
  const kgUn = n.includes("BALDE 3KG")
    ? 3
    : k != null
      ? k
      : kgTabela != null && kgTabela > 0
        ? kgTabela
        : u === "TON"
          ? 1000
          : u === "KG"
            ? 1
            : kgDaDescricao(n);
  // quantidade em kg lançada como TON: mais de 100 t numa linha a menos de R$ 500/t
  if (u === "TON" && quantidade > 100 && valor / quantidade < 500) return quantidade;
  return kgUn == null ? 0 : quantidade * kgUn;
}

/** % de comissão (regra do Power BI): gordura 2% (Petyan 1%), granel 1%, Vila Nova / sem representante 0%. */
export function percentualComissao(
  representante: string,
  categoria: string,
  clienteCodigo: string,
  cliente: string,
): number {
  const r = representante.trim().toUpperCase();
  if (!r || r.startsWith("VILA NOVA")) return 0;
  const petyan = clienteCodigo === "53634" || cliente.toUpperCase().startsWith("PETYAN");
  if (categoria === "Gordura") return petyan ? 0.01 : 0.02;
  if (categoria === "Granel") return 0.01;
  return 0;
}
