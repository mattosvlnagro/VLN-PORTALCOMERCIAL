/**
 * Paletização das gorduras e região (IBGE) da UF.
 * As regras ficam no Supabase (tabela regras_paletizacao) e são editadas no portal;
 * REGRAS_PADRAO vale enquanto a tabela não existe.
 */

export interface RegraPallet {
  id: number | null;
  produtoCodigo: string;
  produto: string;
  categoria: string;
  qtdPallet: number;
  kg: number | null;
  tipo: string;
}

export const REGRAS_PADRAO: RegraPallet[] = [
  ["01030008", "GORDURA VEGETAL;PALMISTE PURIPALMA;BALDE 14,5KG", "GORDURA", 64, 14.5, "BD"],
  ["01030015", "GORDURA VEGETAL;PALMA PURIPALMA 35B;CAIXA 24KG", "GORDURA", 40, 24, "CX"],
  ["01030016", "GORDURA VEGETAL;PALMA PURIPALMA 35F;CAIXA 24KG", "GORDURA", 40, 24, "CX"],
  ["01030017", "GORDURA VEGETAL;PALMA PURIPALMA 35L;CAIXA 24KG", "GORDURA", 40, 24, "CX"],
  ["01030021", "GORDURA VEGETAL;PALMA PURIPALMA 35B;CAIXA 20KG", "GORDURA", 40, 20, "CX"],
  ["01030007", "GORDURA VEGETAL;PALMA PURIPALMA;BALDE 14,5KG", "GORDURA", 64, 14.5, "BD"],
  ["01030012", "MARGARINA;80% C/SAL PURIPALMA;BALDE 14,5KG", "MARGARINA", 48, 14.5, "BD"],
  ["01020124", "OLEO DE ALGODAO REFINADO;PURICOTTON;BALDE 14,5KG", "GORDURA", 48, 14.5, "BD"],
  ["01030009", "GORDURA VEGETAL;MULTIUSO 25 PURIPALMA;BALDE 14,5KG", "GORDURA", 48, 14.5, "BD"],
  ["01030022", "GORDURA VEGETAL;PALMA PURIPALMA;BALDE 3KG", "GORDURA", 180, 3, "BD"],
].map(([produtoCodigo, produto, categoria, qtdPallet, kg, tipo]) => ({
  id: null,
  produtoCodigo: String(produtoCodigo),
  produto: String(produto),
  categoria: String(categoria),
  qtdPallet: Number(qtdPallet),
  kg: Number(kg),
  tipo: String(tipo),
}));

/** Descrição comparável: sem acento, maiúscula, espaços simples. */
export const chaveProduto = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

export type BuscaRegra = (codigo: string, produto: string) => RegraPallet | undefined;

/** Procura a regra pelo código do produto e, sem ele, pela descrição. */
export function indiceRegras(regras: RegraPallet[]): BuscaRegra {
  const porCodigo = new Map<string, RegraPallet>();
  const porNome = new Map<string, RegraPallet>();
  for (const r of regras) {
    if (!(r.qtdPallet > 0)) continue;
    if (r.produtoCodigo) porCodigo.set(r.produtoCodigo.trim(), r);
    porNome.set(chaveProduto(r.produto), r);
  }
  return (codigo, produto) =>
    (codigo ? porCodigo.get(codigo.trim()) : undefined) ?? porNome.get(chaveProduto(produto));
}

export interface Paletes {
  cheios: number; // pallets fechados
  fracao: number; // pallets em fração (quantidade / por pallet)
  sobra: number; // unidades que não fecham pallet
  faltam: number; // unidades que faltam para fechar o próximo
}

export function paletizar(quantidade: number, porPallet: number): Paletes {
  const q = Math.round(Math.max(0, quantidade) * 1000) / 1000;
  if (!(porPallet > 0) || q <= 0) return { cheios: 0, fracao: 0, sobra: 0, faltam: 0 };
  const cheios = Math.floor(q / porPallet + 1e-9);
  const sobra = Math.round((q - cheios * porPallet) * 1000) / 1000;
  return {
    cheios,
    fracao: q / porPallet,
    sobra: sobra > 0.0005 ? sobra : 0,
    faltam: sobra > 0.0005 ? Math.round((porPallet - sobra) * 1000) / 1000 : 0,
  };
}

const nf = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/** "2 pallets + 30 BD (não fecha pallet, faltam 34)" / "não fecha pallet: 30 BD, faltam 34". */
export function textoPallet(p: Paletes, unidade: string) {
  const u = unidade || "un";
  const pal = `${p.cheios} pallet${p.cheios === 1 ? "" : "s"}`;
  if (!p.sobra) return pal;
  const s = `${nf(p.sobra)} ${u}, faltam ${nf(p.faltam)}`;
  return p.cheios ? `${pal} + não fecha pallet: ${s}` : `não fecha pallet: ${s}`;
}

export interface ItemPallet {
  produtoCodigo: string;
  produto: string;
  unidade: string;
  quantidade: number;
}
export interface ResumoPallets {
  cheios: number;
  fracao: number;
  sobras: { produto: string; unidade: string; porPallet: number; sobra: number; faltam: number }[];
  semRegra: string[];
  detalhe: string[]; // "PRODUTO: texto" por item
}

/** Soma os pallets de vários itens (cada produto paletizado separado). */
export function resumoPallets(itens: ItemPallet[], regra: BuscaRegra): ResumoPallets {
  const r: ResumoPallets = { cheios: 0, fracao: 0, sobras: [], semRegra: [], detalhe: [] };
  // mesmo produto em mais de um item: soma antes de paletizar
  const porProduto = new Map<string, ItemPallet>();
  for (const i of itens) {
    if (!(i.quantidade > 0)) continue;
    const k = i.produtoCodigo || chaveProduto(i.produto);
    const a = porProduto.get(k);
    porProduto.set(k, a ? { ...a, quantidade: a.quantidade + i.quantidade } : { ...i });
  }
  for (const i of porProduto.values()) {
    const rg = regra(i.produtoCodigo, i.produto);
    if (!rg) {
      r.semRegra.push(i.produto);
      continue;
    }
    const p = paletizar(i.quantidade, rg.qtdPallet);
    r.cheios += p.cheios;
    r.fracao += p.fracao;
    if (p.sobra)
      r.sobras.push({
        produto: i.produto,
        unidade: i.unidade,
        porPallet: rg.qtdPallet,
        sobra: p.sobra,
        faltam: p.faltam,
      });
    r.detalhe.push(`${i.produto}: ${textoPallet(p, i.unidade)} (${rg.qtdPallet}/pallet)`);
  }
  return r;
}

/* ------------------------------ região ------------------------------ */

export const REGIOES = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"] as const;
export type Regiao = (typeof REGIOES)[number];
const UF_REGIAO: Record<string, Regiao> = {
  AC: "Norte",
  AP: "Norte",
  AM: "Norte",
  PA: "Norte",
  RO: "Norte",
  RR: "Norte",
  TO: "Norte",
  AL: "Nordeste",
  BA: "Nordeste",
  CE: "Nordeste",
  MA: "Nordeste",
  PB: "Nordeste",
  PE: "Nordeste",
  PI: "Nordeste",
  RN: "Nordeste",
  SE: "Nordeste",
  DF: "Centro-Oeste",
  GO: "Centro-Oeste",
  MT: "Centro-Oeste",
  MS: "Centro-Oeste",
  ES: "Sudeste",
  MG: "Sudeste",
  RJ: "Sudeste",
  SP: "Sudeste",
  PR: "Sul",
  RS: "Sul",
  SC: "Sul",
};
/** Região do IBGE pela UF ("" se a UF não for reconhecida). */
export const regiaoDaUf = (uf: string): Regiao | "" => UF_REGIAO[uf.trim().toUpperCase()] ?? "";
