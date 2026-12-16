/**
 * Lotes de estoque (somente leitura no WK).
 * Fonte: movimentos de estoque da Radar.API (/api/estoque/v1/movimento-estoque),
 * que trazem o lote de cada entrada e saída (número, fabricação e validade).
 * O WK não tem uma rota de "saldo por lote": o saldo é a soma das entradas menos as saídas.
 */
import { wkGet, wkQuery } from "./wk.server";
import { produtoWk } from "./produtos-wk";

/** Um movimento de estoque que tem lote. */
export interface MovLote {
  id: string;
  data: string | null; // yyyy-mm-dd
  operacao: string; // enum do WK (ex.: EntradaDaProducao, Saida)
  entrada: boolean;
  /** entrada que cria o lote (produção, compra, desmonte, reclassificação) */
  origem: boolean;
  /** transferência entre locais (não muda o saldo total do lote) */
  transferencia: boolean;
  quantidade: number;
  produtoId: string;
  produtoCodigo: string;
  produto: string;
  unidade: string;
  lote: string;
  fabricacao: string | null;
  validade: string | null;
  local: string;
  documento: string;
}

const ENTRADAS = new Set([
  "AjusteDeEntrada",
  "AjustePositivoInventario",
  "Entrada",
  "EntradaDaProducao",
  "EntradaPorDesmonte",
  "EntradaPorReclassificacao",
  "EntradaPorTransferencia",
  "EstornoDeSaidaPorDevolucao",
  "RetornoReprocessoReparo",
]);
const ORIGEM = new Set([
  "Entrada",
  "EntradaDaProducao",
  "EntradaPorDesmonte",
  "EntradaPorReclassificacao",
]);
const TRANSFERENCIA = new Set(["EntradaPorTransferencia", "SaidaPorTransferencia"]);

type Obj = Record<string, unknown>;
/** A API às vezes devolve camelCase, às vezes PascalCase. */
const campo = (o: unknown, nome: string): unknown => {
  if (!o || typeof o !== "object") return undefined;
  const x = o as Obj;
  return x[nome] ?? x[nome.charAt(0).toUpperCase() + nome.slice(1)];
};
const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const dia = (v: unknown) => {
  const t = texto(v);
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
};

/* ------------------------- nomes dos locais de estoque ------------------------- */

let locais: { ate: number; mapa: Map<string, string> } | null = null;
let semPermissaoLocais = false;

async function nomesLocais(): Promise<Map<string, string>> {
  if (locais && locais.ate > Date.now()) return locais.mapa;
  const mapa = new Map<string, string>();
  try {
    const r = await wkGet<Obj[]>("/api/estoque/v1/local-armazenagem");
    for (const l of r.dados ?? []) {
      const id = texto(campo(l, "id"));
      const nome = texto(campo(l, "nome"));
      const codigo = texto(campo(l, "codigo"));
      if (id) mapa.set(id, [codigo, nome].filter(Boolean).join(" - ") || id);
    }
    semPermissaoLocais = false;
  } catch {
    semPermissaoLocais = true; // sem a rota de locais: mostra o código interno
  }
  locais = { ate: Date.now() + 6 * 60 * 60 * 1000, mapa };
  return mapa;
}

/* ------------------------------ movimentos do período ------------------------------ */

/** Movimentos com lote entre `inicio` e `fim` (um mês por chamada, a API não pagina). */
export async function movimentosComLote(
  inicio: string,
  fim: string,
): Promise<{ movimentos: MovLote[]; avisos: string[] }> {
  const r = await wkGet<Obj[]>(
    `/api/estoque/v1/movimento-estoque${wkQuery({ DataInicial: inicio, DataFinal: fim })}`,
  );
  const nomes = await nomesLocais();
  const out: MovLote[] = [];
  for (const m of r.dados ?? []) {
    const l = campo(m, "lote");
    const lote = texto(campo(l, "numero"));
    if (!lote) continue; // produto sem controle de lote
    const operacao = texto(campo(m, "operacao"));
    const item = campo(m, "item");
    const produtoId = texto(campo(item, "id"));
    const p = produtoWk(produtoId);
    const idLocal = texto(campo(m, "idLocal"));
    out.push({
      id: texto(campo(m, "id")),
      data: dia(campo(m, "dataMovimento")),
      operacao,
      entrada: ENTRADAS.has(operacao),
      origem: ORIGEM.has(operacao),
      transferencia: TRANSFERENCIA.has(operacao),
      quantidade: Math.abs(Number(campo(m, "quantidade")) || 0),
      produtoId,
      produtoCodigo: p?.codigo ?? "",
      produto: p?.descricao ?? (produtoId ? `Produto ${produtoId}` : "—"),
      unidade: p?.unidade ?? "",
      lote,
      fabricacao: dia(campo(l, "dataFabricacao")),
      validade: dia(campo(l, "dataValidade")),
      local: idLocal ? (nomes.get(idLocal) ?? idLocal) : "",
      documento: texto(campo(m, "numeroDocumento")),
    });
  }
  return {
    movimentos: out,
    avisos: semPermissaoLocais ? ["/api/estoque/v1/local-armazenagem"] : [],
  };
}
