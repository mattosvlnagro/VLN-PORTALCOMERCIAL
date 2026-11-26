/**
 * Notas fiscais lidas direto da Radar.API do WK — SOMENTE LEITURA.
 *  GET /api/comercial/v1/nota-fiscal          (notas do período)
 *  GET /api/empresarial/v1/cliente            (nome, CNPJ, UF)
 *  GET /api/empresarial/v1/representante      (nome do representante)
 *  GET /api/empresarial/v1/natureza-operacao  (natureza e CFOP)
 *  GET /api/empresarial/v1/transportadora     (nome da transportadora)
 * A API não pagina: buscamos mês a mês e respeitamos o limite de 4 requisições/s (wkGet).
 */
import { wkGet, wkQuery } from "./wk.server";
import { clienteWk, representanteWk, enderecoTexto, enderecoWk } from "./produtos-wk";

/* ------------------------------ tipos da API ------------------------------ */

interface NfApi {
  id: string;
  numero?: number;
  serie?: string;
  tipo?: string; // Entrada | Saida
  finalidade?: string; // Normal | Complementar | Ajuste | Devolucao | ...
  dataEmissao?: string;
  idFilial?: string;
  idClienteFornecedor?: string;
  idNaturezaOperacaoProduto?: string;
  idNaturezaOperacaoServico?: string;
  representantes?: { id?: string }[] | null;
  vendedores?: { id?: string }[] | null;
  pedidos?: { id?: string; numero?: string }[] | null;
  total?: {
    valorTotalProdutos?: number;
    valorFrete?: number;
    valorTotalNotaFiscal?: number;
    valorLiquidoNotaFiscal?: number;
  } | null;
  transporte?: { fretePorConta?: string; idTransportadora?: string } | null;
  nfe?: { chaveAcesso?: string; status?: string } | null;
  historico?: { complementos?: string[] | null } | null;
  complemento?: { informacoesAdicionais?: { observacao?: string }[] | null } | null;
  volume?: {
    quantidade?: number;
    especie?: string;
    pesoBruto?: number;
    pesoLiquido?: number;
  } | null;
  chave?: string;
}

export interface PessoaApi {
  id: string;
  codigo?: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  cpfCnpj?: string;
  enderecos?: { tipo?: string; uf?: string; idMunicipio?: string }[] | null;
}

export interface NaturezaApi {
  id: string;
  nome?: string;
  cfop?: string;
}

/* ------------------------------ linha da tela ------------------------------ */

export interface NotaLinha {
  id: string;
  nf: number | null;
  serie: string;
  data: string | null; // yyyy-mm-dd
  tipo: string; // Saída | Entrada
  finalidade: string;
  situacao: string; // Autorizada, Cancelada...
  cancelada: boolean;
  clienteCodigo: string;
  cliente: string;
  cnpj: string;
  endereco: string; // endereço completo do cadastro
  municipio: string;
  telefone: string;
  uf: string;
  natureza: string;
  cfop: string;
  representante: string;
  transportadora: string;
  fretePorConta: string;
  pedidos: string;
  valorProdutos: number;
  valorFrete: number;
  valorTotal: number;
  pesoLiquido: number;
  historico: string; // resto do histórico (ex.: motivo da devolução)
  nfOrigem: string; // NF de venda devolvida (quando o histórico informa)
  pesoBruto: number;
  especie: string;
  chave: string;
}

/* ------------------------------ cadastros (cache) ------------------------------ */

const UMA_HORA = 60 * 60 * 1000;
export type Cache<T> = Map<string, { valor: T | null; ate: number }>;
/** Nome do cliente/fornecedor visto no histórico das notas (id do WK → nome). */
export const nomesHistorico = new Map<string, string>();
/** Nome do representante visto nas informações adicionais das notas (id do WK → nome). */
export const repsHistorico = new Map<string, string>();

/** "Representante: FULANO" nas informações adicionais da nota. */
export function repDasObs(infos?: { observacao?: string }[] | null): string[] {
  return (infos ?? [])
    .map((x) => /Representante:\s*([^\r\n]+)/i.exec(x.observacao ?? "")?.[1]?.trim() ?? "")
    .filter(Boolean);
}
export const cacheClientes: Cache<PessoaApi> = new Map();
export const cacheRepres: Cache<PessoaApi> = new Map();
export const cacheTransp: Cache<PessoaApi> = new Map();
export const cacheNat: Cache<NaturezaApi> = new Map();

/** Com Fields, o WK devolve as chaves do 1º nível em PascalCase ("Numero"): padroniza. */
export function camel<T>(o: unknown): T {
  if (!o || typeof o !== "object" || Array.isArray(o)) return o as T;
  return Object.fromEntries(
    Object.entries(o as Record<string, unknown>).map(([k, v]) => [
      k[0]!.toLowerCase() + k.slice(1),
      v,
    ]),
  ) as T;
}

/** Busca cadastros por Id em lotes, guardando em memória por 1 hora.
 *  Sem permissão na rota (403): segue sem os nomes e registra o aviso. */
export async function porIds<T extends { id: string }>(
  rota: string,
  campos: string[],
  ids: string[],
  cache: Cache<T>,
  avisos: string[],
): Promise<Map<string, T>> {
  const agora = Date.now();
  const faltam = [...new Set(ids.filter(Boolean))].filter((id) => {
    const c = cache.get(id);
    return !c || c.ate < agora;
  });
  for (let i = 0; i < faltam.length; i += 40) {
    const lote = faltam.slice(i, i + 40);
    let dados: (T | null)[] = [];
    try {
      dados =
        (await wkGet<(T | null)[]>(`${rota}${wkQuery({ Ids: lote, Fields: campos })}`)).dados ?? [];
    } catch (e) {
      if (e instanceof Error && /\(403\)/.test(e.message)) {
        avisos.push(rota);
        break;
      }
      throw e;
    }
    const achados = new Map(
      dados
        .map((x) => camel<T>(x))
        .filter((x): x is T => !!x?.id)
        .map((x) => [x.id, x]),
    );
    for (const id of lote) cache.set(id, { valor: achados.get(id) ?? null, ate: agora + UMA_HORA });
  }
  const out = new Map<string, T>();
  for (const id of ids) {
    const v = cache.get(id)?.valor;
    if (v) out.set(id, v);
  }
  return out;
}

/* ------------------------------ notas do período ------------------------------ */

// Fields vai repetido na URL (Fields=Id&Fields=Numero...): só o necessário, a nota completa é grande
const CAMPOS_NF = [
  "Id",
  "Numero",
  "Serie",
  "Tipo",
  "Finalidade",
  "DataEmissao",
  "IdFilial",
  "IdClienteFornecedor",
  "IdNaturezaOperacaoProduto",
  "IdNaturezaOperacaoServico",
  "Representantes",
  "Vendedores",
  "Pedidos",
  "Total",
  "Transporte",
  "Nfe",
  "Historico",
  "Complemento",
  "Volume",
];

let fieldsAceito = true; // se o WK recusar o Fields, buscamos a nota completa

async function notasDoIntervalo(inicio: string, fim: string): Promise<NfApi[]> {
  const base = { DataEmissaoInicial: inicio, DataEmissaoFinal: fim };
  if (fieldsAceito) {
    try {
      const r = await wkGet<NfApi[]>(
        `/api/comercial/v1/nota-fiscal${wkQuery({ ...base, Fields: CAMPOS_NF })}`,
      );
      return (r.dados ?? []).map((x) => camel<NfApi>(x));
    } catch (e) {
      if (!(e instanceof Error && /HTTP 400/.test(e.message))) throw e;
      fieldsAceito = false;
    }
  }
  const r = await wkGet<NfApi[]>(`/api/comercial/v1/nota-fiscal${wkQuery(base)}`);
  return r.dados ?? [];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Quebra o período em meses (a API devolve tudo de uma vez, sem paginação). */
export function meses(inicio: string, fim: string): [string, string][] {
  const out: [string, string][] = [];
  let a = new Date(`${inicio}T00:00:00Z`);
  const f = new Date(`${fim}T00:00:00Z`);
  while (a <= f) {
    const ultimo = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0));
    const b = ultimo < f ? ultimo : f;
    out.push([iso(a), iso(b)]);
    a = new Date(b.getTime() + 86_400_000);
  }
  return out;
}

const TIPO: Record<string, string> = { Saida: "Saída", Entrada: "Entrada" };
const FINALIDADE: Record<string, string> = {
  Normal: "Normal",
  Complementar: "Complementar",
  Ajuste: "Ajuste",
  Devolucao: "Devolução",
  Credito: "Crédito",
  Debito: "Débito",
  Outros: "Outros",
};
const STATUS: Record<string, string> = {
  ErroValidacao: "Erro de validação",
  AguardandoAutorizacao: "Aguardando autorização",
  Autorizada: "Autorizada",
  Denegada: "Denegada",
  Rejeitada: "Rejeitada",
  Cancelada: "Cancelada",
  Inutilizada: "Inutilizada",
};
export const FRETE: Record<string, string> = {
  Emitente: "Emitente (CIF)",
  Destinatario: "Destinatário (FOB)",
  Terceiro: "Terceiros",
  ProprioPorContaRemetente: "Próprio — remetente",
  ProprioPorContaDestinatario: "Próprio — destinatário",
  SemFrete: "Sem frete",
};

export const nome = (p?: PessoaApi) => (p ? p.razaoSocial || p.nomeFantasia || p.codigo || "" : "");
export const ufDe = (p?: PessoaApi) => {
  const e = p?.enderecos ?? [];
  return (e.find((x) => /principal|comercial/i.test(x.tipo ?? "")) ?? e[0])?.uf ?? "";
};

export async function buscarNotas(
  inicio: string,
  fim: string,
): Promise<{ notas: NotaLinha[]; avisos: string[] }> {
  const avisos: string[] = [];
  const brutas: NfApi[] = [];
  for (const [a, b] of meses(inicio, fim)) brutas.push(...(await notasDoIntervalo(a, b)));

  // uma nota pode vir repetida na virada dos intervalos
  const unicas = [...new Map(brutas.filter((n) => n?.id).map((n) => [n.id, n])).values()];

  const idsRep = unicas.flatMap((n) => [
    ...(n.representantes ?? []).map((r) => r.id ?? ""),
    ...(n.vendedores ?? []).map((r) => r.id ?? ""),
  ]);
  const [clientes, repres, transp, nats] = [
    await porIds<PessoaApi>(
      "/api/empresarial/v1/cliente",
      ["Id", "Codigo", "RazaoSocial", "NomeFantasia", "CpfCnpj", "Enderecos"],
      unicas.map((n) => n.idClienteFornecedor ?? ""),
      cacheClientes,
      avisos,
    ),
    await porIds<PessoaApi>(
      "/api/empresarial/v1/representante",
      ["Id", "Codigo", "RazaoSocial", "NomeFantasia"],
      idsRep,
      cacheRepres,
      avisos,
    ),
    await porIds<PessoaApi>(
      "/api/empresarial/v1/transportadora",
      ["Id", "Codigo", "RazaoSocial", "NomeFantasia"],
      unicas.map((n) => n.transporte?.idTransportadora ?? ""),
      cacheTransp,
      avisos,
    ),
    await porIds<NaturezaApi>(
      "/api/empresarial/v1/natureza-operacao",
      ["Id", "Nome", "Cfop"],
      unicas.map((n) => n.idNaturezaOperacaoProduto || n.idNaturezaOperacaoServico || ""),
      cacheNat,
      avisos,
    ),
  ];

  const notas = unicas
    .map((n): NotaLinha => {
      const c = clientes.get(n.idClienteFornecedor ?? "");
      const nat = nats.get(n.idNaturezaOperacaoProduto || n.idNaturezaOperacaoServico || "");
      // sem acesso ao cadastro, o nome vem do histórico da nota ("42.677", " - Cliente S.A.")
      // Ex.: ["42.677", " - Flora S.A."] ou ["41.548 - - Mantiqueira Ltda. - Devolução de Gordura - Motivo: CNPJ Incorreto."]
      const partes = (n.historico?.complementos ?? [])
        .join(" - ")
        .split(/\s+-\s+|^\s*-\s*/)
        .map((x) => x.replace(/^[\s-]+/, "").trim())
        .filter(Boolean);
      const numeros = partes.filter((x) => /^[\d.]+$/.test(x));
      const textos = partes.filter((x) => !/^[\d.]+$/.test(x));
      const clienteHist = textos[0] ?? "";
      if (clienteHist && n.idClienteFornecedor)
        nomesHistorico.set(n.idClienteFornecedor, clienteHist);
      const obsHist = textos.slice(1).join(" — ");
      const nfOrigem =
        (n.finalidade === "Devolucao" &&
          numeros.map((x) => x.replace(/\./g, "")).find((x) => x !== String(n.numero ?? ""))) ||
        "";
      // ... e o representante das informações adicionais ("Representante: FULANO")
      const repObs = repDasObs(n.complemento?.informacoesAdicionais);
      const idsRepNf = [...(n.representantes ?? []), ...(n.vendedores ?? [])].map(
        (r) => r.id ?? "",
      );
      if (repObs.length === 1 && idsRepNf.length === 1 && idsRepNf[0])
        repsHistorico.set(idsRepNf[0], repObs[0]!);
      const rep = [...(n.representantes ?? []), ...(n.vendedores ?? [])]
        .map(
          (r) =>
            nome(repres.get(r.id ?? "")) ||
            representanteWk(r.id) ||
            repsHistorico.get(r.id ?? "") ||
            "",
        )
        .filter(Boolean);
      const status = n.nfe?.status ?? "";
      return {
        id: n.id,
        nf: n.numero ?? null,
        serie: n.serie ?? "",
        data: n.dataEmissao ? n.dataEmissao.slice(0, 10) : null,
        tipo: TIPO[n.tipo ?? ""] ?? n.tipo ?? "",
        finalidade: FINALIDADE[n.finalidade ?? ""] ?? n.finalidade ?? "",
        situacao: STATUS[status] ?? (status || "Sem NF-e"),
        cancelada: status === "Cancelada" || status === "Inutilizada" || status === "Denegada",
        clienteCodigo:
          c?.codigo || clienteWk(n.idClienteFornecedor)?.codigo || n.idClienteFornecedor || "",
        cliente: nome(c) || clienteWk(n.idClienteFornecedor)?.nome || clienteHist,
        historico: obsHist,
        nfOrigem,
        cnpj: c?.cpfCnpj || clienteWk(n.idClienteFornecedor)?.cnpj || "",
        ...(() => {
          const e = enderecoWk(c?.codigo || clienteWk(n.idClienteFornecedor)?.codigo);
          return {
            endereco: enderecoTexto(e),
            municipio: e?.municipio ?? "",
            telefone: e?.telefone ?? "",
          };
        })(),
        uf: ufDe(c) || clienteWk(n.idClienteFornecedor)?.uf || "",
        natureza: nat?.nome ?? "",
        cfop: nat?.cfop ?? "",
        representante: [...new Set(rep.length ? rep : repObs)].join(", "),
        transportadora: nome(transp.get(n.transporte?.idTransportadora ?? "")),
        fretePorConta:
          FRETE[n.transporte?.fretePorConta ?? ""] ?? n.transporte?.fretePorConta ?? "",
        pedidos: (n.pedidos ?? [])
          .map((p) => p.numero)
          .filter(Boolean)
          .join(", "),
        valorProdutos: n.total?.valorTotalProdutos ?? 0,
        valorFrete: n.total?.valorFrete ?? 0,
        valorTotal: n.total?.valorTotalNotaFiscal ?? 0,
        pesoLiquido: n.volume?.pesoLiquido ?? 0,
        pesoBruto: n.volume?.pesoBruto ?? 0,
        especie: n.volume?.especie ?? "",
        chave: n.nfe?.chaveAcesso || "",
      };
    })
    .sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "") || (b.nf ?? 0) - (a.nf ?? 0));
  return { notas, avisos: [...new Set(avisos)] };
}
