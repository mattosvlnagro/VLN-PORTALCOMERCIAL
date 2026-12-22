/**
 * Pedidos de venda lidos direto da Radar.API do WK — SOMENTE LEITURA.
 *  GET /api/comercial/v1/pedido   (pedidos do período, com itens)
 * Nomes de cliente, representante, transportadora e produto vêm das rotas de cadastro;
 * sem permissão nelas (403), o nome do cliente é buscado no histórico das notas fiscais.
 */
import { wkGet, wkQuery } from "./wk.server";
import { clienteWk, produtoWk, representanteWk, enderecoTexto, enderecoWk } from "./produtos-wk";
import {
  FRETE,
  camel,
  cacheClientes,
  cacheRepres,
  cacheTransp,
  meses,
  nome,
  nomesHistorico,
  repDasObs,
  repsHistorico,
  porIds,
  ufDe,
  type Cache,
  type PessoaApi,
} from "./notas.server";

/* ------------------------------ tipos da API ------------------------------ */

interface ItemApi {
  numero?: number;
  produtoServico?: { tipo?: string; id?: string } | null;
  idUnidadeVenda?: string;
  complemento?: string;
  quantidadeVenda?: number;
  quantidadeFaturada?: number;
  quantidadePendente?: number;
  valorUnitario?: number;
  valorTotal?: number;
  situacao?: string;
  dataEntrega?: string | null;
  cancelado?: boolean;
}

interface PedidoApi {
  id: string;
  numero?: string;
  codigo?: string;
  dataEmissao?: string; // dd/MM/yyyy
  dataEntrega?: string; // dd/MM/yyyy
  dataHoraCancelamento?: string | null;
  situacao?: string;
  idCliente?: string;
  representantes?: { id?: string }[] | null;
  vendedores?: { id?: string }[] | null;
  numeroOrdemCompra?: string;
  observacao?: string;
  total?: { valorTotal?: number; valorTotalProdutos?: number; valorFrete?: number } | null;
  transporte?: { fretePorConta?: string; idTransportadora?: string | null } | null;
  volume?: { pesoLiquido?: number; pesoBruto?: number } | null;
  itens?: ItemApi[] | null;
}

interface ProdutoApi {
  id: string;
  codigo?: string;
  nome?: string;
  descricao?: string;
}

interface UnidadeApi {
  id: string;
  sigla?: string;
  codigo?: string;
  nome?: string;
  descricao?: string;
}

/* ------------------------------ linhas da tela ------------------------------ */

export interface PedidoItemLinha {
  item: number;
  produtoId: string;
  produto: string;
  produtoCodigo: string;
  unidade: string;
  categoria: Categoria;
  quantidade: number;
  faturada: number;
  pendente: number;
  valorUnitario: number;
  valorTotal: number;
  valorPendente: number;
  situacao: string;
  entrega: string | null;
  cancelado: boolean;
}

export type Categoria = "Granel" | "Gordura" | "Outros";

/** Mesma regra do Power BI: TON = Granel; caixa, balde e unidade = Gordura. */
function categoriaDe(unidade: string, codigo: string): Categoria {
  const u = unidade.trim().toUpperCase();
  if (u === "TON" || u === "T" || u === "KG") return "Granel";
  if (["UN", "UND", "UNI", "UNID", "BD", "CX"].includes(u)) return "Gordura";
  if (codigo.startsWith("0103")) return "Gordura";
  if (codigo.startsWith("0102") || codigo.startsWith("0104")) return "Granel";
  return "Outros";
}

export interface PedidoLinha {
  id: string;
  numero: string;
  codigo: string;
  emissao: string | null; // yyyy-mm-dd
  entrega: string | null;
  situacao: string;
  aberto: boolean; // ainda tem saldo a faturar
  clienteId: string;
  cliente: string;
  cnpj: string;
  endereco: string; // endereço completo do cadastro
  municipio: string;
  telefone: string;
  uf: string;
  representante: string;
  transportadora: string;
  fretePorConta: string;
  ordemCompra: string;
  observacao: string;
  produtos: string;
  categoria: Categoria | "Misto";
  qtdItens: number;
  pesoLiquido: number;
  valorTotal: number;
  valorFaturado: number;
  valorPendente: number;
  diasAtraso: number | null; // entrega já passou e ainda tem saldo
  itens: PedidoItemLinha[];
}

/* ------------------------------ apoio ------------------------------ */

const SITUACAO: Record<string, string> = {
  EmAnalise: "Em análise",
  Bloqueado: "Bloqueado",
  Pendente: "Pendente",
  Cancelado: "Cancelado",
  ParcialmenteFaturado: "Parcialmente faturado",
  Faturado: "Faturado",
  ParcialmenteAtendido: "Parcialmente atendido",
  Atendido: "Atendido",
};
const FECHADOS = new Set(["Cancelado", "Faturado", "Atendido"]);

/** "24/11/2026" ou "2026-11-24T..." → "2026-11-24" */
function dataIso(v?: string | null): string | null {
  if (!v) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}

const cacheProdutos: Cache<ProdutoApi> = new Map();
const cacheUnidades: Cache<UnidadeApi> = new Map();

let fieldsAceito = true;

async function pedidosDoIntervalo(inicio: string, fim: string): Promise<PedidoApi[]> {
  const base = { DataPedidoInicial: inicio, DataPedidoFinal: fim };
  if (fieldsAceito) {
    try {
      const campos = [
        "Id",
        "Numero",
        "Codigo",
        "DataEmissao",
        "DataEntrega",
        "DataHoraCancelamento",
        "Situacao",
        "IdCliente",
        "Representantes",
        "Vendedores",
        "NumeroOrdemCompra",
        "Observacao",
        "Total",
        "Transporte",
        "Volume",
        "Itens",
      ];
      const r = await wkGet<PedidoApi[]>(
        `/api/comercial/v1/pedido${wkQuery({ ...base, Fields: campos })}`,
      );
      return (r.dados ?? []).map((x) => camel<PedidoApi>(x));
    } catch (e) {
      if (!(e instanceof Error && /HTTP 400/.test(e.message))) throw e;
      fieldsAceito = false;
    }
  }
  const r = await wkGet<PedidoApi[]>(`/api/comercial/v1/pedido${wkQuery(base)}`);
  return r.dados ?? [];
}

/** Nomes de clientes pelo histórico das notas (consulta leve: só Id, cliente e histórico). */
async function nomesPeloHistorico(
  ids: string[],
  idsRep: string[],
  inicio: string,
  fim: string,
  prazo: number, // horário-limite (ms): para antes de estourar o tempo do servidor
) {
  const faltam = new Set(ids.filter((id) => id && !nomesHistorico.has(id)));
  const faltamRep = new Set(idsRep.filter((id) => id && !repsHistorico.has(id)));
  if (!faltam.size && !faltamRep.size) return;
  for (const [a, b] of meses(inicio, fim).reverse()) {
    if (Date.now() > prazo) break;
    const r = await wkGet<Record<string, unknown>[]>(
      `/api/comercial/v1/nota-fiscal${wkQuery({
        DataEmissaoInicial: a,
        DataEmissaoFinal: b,
        Fields: ["IdClienteFornecedor", "Historico", "Representantes", "Vendedores", "Complemento"],
      })}`,
    );
    for (const raw of r.dados ?? []) {
      const n = camel<{
        idClienteFornecedor?: string;
        historico?: { complementos?: string[] };
        representantes?: { id?: string }[] | null;
        vendedores?: { id?: string }[] | null;
        complemento?: { informacoesAdicionais?: { observacao?: string }[] | null } | null;
      }>(raw);
      const id = n.idClienteFornecedor ?? "";
      if (id && !nomesHistorico.has(id)) {
        const nomeHist = (n.historico?.complementos ?? [])
          .join(" - ")
          .split(/\s+-\s+|^\s*-\s*/)
          .map((x) => x.replace(/^[\s-]+/, "").trim())
          .find((x) => x && !/^[\d.]+$/.test(x));
        if (nomeHist) nomesHistorico.set(id, nomeHist);
      }
      faltam.delete(id);
      const ids = [...(n.representantes ?? []), ...(n.vendedores ?? [])].map((x) => x.id ?? "");
      const obs = repDasObs(n.complemento?.informacoesAdicionais);
      if (ids.length === 1 && ids[0] && obs.length === 1 && !repsHistorico.has(ids[0])) {
        repsHistorico.set(ids[0], obs[0]!);
        faltamRep.delete(ids[0]);
      }
    }
    if (!faltam.size && !faltamRep.size) break;
  }
}

const isoHoje = () => new Date().toISOString().slice(0, 10);
const somaDias = (iso: string, d: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

/* ------------------------------ busca ------------------------------ */

// Nomes de cliente inseridos manualmente no Supabase (tabela cliente_nomes).
// Fallback para quando o WK não devolve o nome. Guarda por 1 minuto.
interface NomeManual {
  nome: string;
  cnpj: string;
  cep: string;
  municipio: string;
  uf: string;
  endereco: string;
}
let cacheNomesManuais: { ate: number; v: Map<string, NomeManual> } | null = null;
async function nomesManuais(): Promise<Map<string, NomeManual>> {
  if (cacheNomesManuais && cacheNomesManuais.ate > Date.now()) return cacheNomesManuais.v;
  try {
    const { sbDoUsuario } = await import("./supabase-usuario.server");
    const { sb } = await sbDoUsuario();
    let res = await sb
      .from("cliente_nomes")
      .select("cliente_id, nome, cnpj, cep, municipio, uf, endereco");
    // colunas de local ainda não criadas no Supabase: segue só com nome e CNPJ
    if (res.error) res = await sb.from("cliente_nomes").select("cliente_id, nome, cnpj");
    if (res.error) throw res.error;
    const v = new Map<string, NomeManual>();
    for (const r of (res.data ?? []) as unknown as Record<string, unknown>[]) {
      const id = String(r["cliente_id"] ?? "");
      if (id)
        v.set(id, {
          nome: String(r["nome"] ?? ""),
          cnpj: String(r["cnpj"] ?? ""),
          cep: String(r["cep"] ?? ""),
          municipio: String(r["municipio"] ?? ""),
          uf: String(r["uf"] ?? "").toUpperCase(),
          endereco: String(r["endereco"] ?? ""),
        });
    }
    cacheNomesManuais = { ate: Date.now() + 60_000, v };
    return v;
  } catch {
    return cacheNomesManuais?.v ?? new Map();
  }
}

export async function buscarPedidos(
  inicio: string,
  fim: string,
): Promise<{ pedidos: PedidoLinha[]; avisos: string[] }> {
  const inicioExec = Date.now();
  const avisos: string[] = [];
  const brutos: PedidoApi[] = [];
  for (const [a, b] of meses(inicio, fim)) brutos.push(...(await pedidosDoIntervalo(a, b)));
  const unicos = [...new Map(brutos.filter((p) => p?.id).map((p) => [p.id, p])).values()];

  const idsCli = unicos.map((p) => p.idCliente ?? "");
  const clientes = await porIds<PessoaApi>(
    "/api/empresarial/v1/cliente",
    ["Id", "Codigo", "RazaoSocial", "NomeFantasia", "CpfCnpj", "Enderecos"],
    idsCli,
    cacheClientes,
    avisos,
  );
  const repres = await porIds<PessoaApi>(
    "/api/empresarial/v1/representante",
    ["Id", "Codigo", "RazaoSocial", "NomeFantasia"],
    unicos.flatMap((p) =>
      [...(p.representantes ?? []), ...(p.vendedores ?? [])].map((r) => r.id ?? ""),
    ),
    cacheRepres,
    avisos,
  );
  const transp = await porIds<PessoaApi>(
    "/api/empresarial/v1/transportadora",
    ["Id", "Codigo", "RazaoSocial", "NomeFantasia"],
    unicos.map((p) => p.transporte?.idTransportadora ?? ""),
    cacheTransp,
    avisos,
  );
  const itensTodos = unicos.flatMap((p) => p.itens ?? []);
  const produtos = await porIds<ProdutoApi>(
    "/api/empresarial/v1/produto",
    ["Id", "Codigo", "Nome", "Descricao"],
    itensTodos.map((i) => i.produtoServico?.id ?? ""),
    cacheProdutos,
    avisos,
  );
  const unidades = await porIds<UnidadeApi>(
    "/api/empresarial/v1/unidade-medida-produto",
    ["Id", "Sigla", "Codigo", "Nome", "Descricao"],
    itensTodos.map((i) => i.idUnidadeVenda ?? ""),
    cacheUnidades,
    avisos,
  );

  // sem o cadastro de clientes: nome pelo histórico das notas (do início do período até hoje)
  const cliSemNome = idsCli.filter((id) => id && !clientes.has(id) && !clienteWk(id));
  const repSemNome = unicos
    .flatMap((p) => [...(p.representantes ?? []), ...(p.vendedores ?? [])].map((r) => r.id ?? ""))
    .filter((id) => id && !repres.has(id) && !representanteWk(id));
  if (cliSemNome.length || repSemNome.length) {
    // procura nas notas do próprio período e dos 45 dias seguintes (o de-para cobre o resto);
    // poucas chamadas, para a resposta caber no limite de tempo do servidor publicado
    const hojeIso = isoHoje();
    const limite = somaDias(fim, 45);
    await nomesPeloHistorico(
      cliSemNome,
      repSemNome,
      inicio,
      limite < hojeIso ? limite : hojeIso,
      inicioExec + 15_000,
    );
  }

  const manuais = await nomesManuais();

  const hoje = isoHoje();
  const pedidos = unicos
    .map((p): PedidoLinha => {
      const c = clientes.get(p.idCliente ?? "");
      const man = manuais.get(p.idCliente ?? "");
      const itens = (p.itens ?? []).map((i): PedidoItemLinha => {
        const pr = produtos.get(i.produtoServico?.id ?? "");
        const un = unidades.get(i.idUnidadeVenda ?? "");
        const dp = produtoWk(i.produtoServico?.id); // de-para pelo TXT de vendas
        const pendente = i.cancelado ? 0 : (i.quantidadePendente ?? 0);
        const unidade = (un ? un.sigla || un.codigo || un.nome || "" : "") || dp?.unidade || "";
        return {
          item: i.numero ?? 0,
          produtoId: i.produtoServico?.id ?? "",
          produto:
            (pr ? pr.nome || pr.descricao || pr.codigo : "") ||
            dp?.descricao ||
            i.complemento ||
            (i.produtoServico?.id ? `Produto ${i.produtoServico.id}` : ""),
          produtoCodigo: pr?.codigo || dp?.codigo || "",
          unidade: unidade,
          categoria: categoriaDe(unidade, pr?.codigo || dp?.codigo || ""),
          quantidade: i.quantidadeVenda ?? 0,
          faturada: i.quantidadeFaturada ?? 0,
          pendente,
          valorUnitario: i.valorUnitario ?? 0,
          valorTotal: i.valorTotal ?? 0,
          valorPendente: pendente * (i.valorUnitario ?? 0),
          situacao: SITUACAO[i.situacao ?? ""] ?? i.situacao ?? "",
          entrega: dataIso(i.dataEntrega),
          cancelado: Boolean(i.cancelado),
        };
      });
      const situacao = p.situacao ?? "";
      const valorPendente = itens.reduce((s, i) => s + i.valorPendente, 0);
      const valorFaturado = itens.reduce((s, i) => s + i.faturada * i.valorUnitario, 0);
      const aberto = !FECHADOS.has(situacao) && valorPendente > 0.005;
      const entrega = dataIso(p.dataEntrega);
      const rep = [...(p.representantes ?? []), ...(p.vendedores ?? [])]
        .map(
          (r) =>
            nome(repres.get(r.id ?? "")) ||
            representanteWk(r.id) ||
            repsHistorico.get(r.id ?? "") ||
            "",
        )
        .filter(Boolean);
      return {
        id: p.id,
        numero: p.numero ?? "",
        codigo: p.codigo ?? "",
        emissao: dataIso(p.dataEmissao),
        entrega,
        situacao: SITUACAO[situacao] ?? situacao,
        aberto,
        clienteId: p.idCliente ?? "",
        cliente:
          nome(c) ||
          clienteWk(p.idCliente)?.nome ||
          man?.nome ||
          nomesHistorico.get(p.idCliente ?? "") ||
          "",
        cnpj: c?.cpfCnpj || clienteWk(p.idCliente)?.cnpj || man?.cnpj || "",
        ...(() => {
          const e = enderecoWk(c?.codigo || clienteWk(p.idCliente)?.codigo);
          // local digitado à mão (Nomes de clientes) vale mais que o do cadastro do WK
          const manual = man?.municipio
            ? [
                man.endereco,
                man.municipio && man.uf ? `${man.municipio}/${man.uf}` : man.municipio,
                man.cep ? `CEP ${man.cep}` : "",
              ]
                .filter(Boolean)
                .join(" – ")
            : "";
          return {
            endereco: manual || enderecoTexto(e) || man?.endereco || "",
            municipio: man?.municipio || e?.municipio || "",
            telefone: e?.telefone ?? "",
          };
        })(),
        uf: (man?.municipio && man.uf) || ufDe(c) || clienteWk(p.idCliente)?.uf || man?.uf || "",
        representante: [...new Set(rep)].join(", "),
        transportadora: nome(transp.get(p.transporte?.idTransportadora ?? "")),
        fretePorConta:
          FRETE[p.transporte?.fretePorConta ?? ""] ?? p.transporte?.fretePorConta ?? "",
        ordemCompra: p.numeroOrdemCompra ?? "",
        observacao: (p.observacao ?? "").trim(),
        produtos: [...new Set(itens.map((i) => i.produto).filter(Boolean))].join(", "),
        categoria: (() => {
          const cats = [
            ...new Set(itens.filter((i) => i.categoria !== "Outros").map((i) => i.categoria)),
          ];
          return cats.length > 1 ? "Misto" : (cats[0] ?? "Outros");
        })(),
        qtdItens: itens.length,
        pesoLiquido: p.volume?.pesoLiquido ?? 0,
        valorTotal: p.total?.valorTotal ?? itens.reduce((s, i) => s + i.valorTotal, 0),
        valorFaturado,
        valorPendente: aberto ? valorPendente : 0,
        diasAtraso:
          aberto && entrega && entrega < hoje
            ? Math.round((Date.parse(hoje) - Date.parse(entrega)) / 86_400_000)
            : null,
        itens,
      };
    })
    .sort(
      (a, b) =>
        (b.emissao ?? "").localeCompare(a.emissao ?? "") || b.numero.localeCompare(a.numero),
    );

  return { pedidos, avisos: [...new Set(avisos)] };
}
