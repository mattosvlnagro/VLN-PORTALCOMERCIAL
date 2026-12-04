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
import { limitar, ttlServidor } from "./cache-ttl";
import {
  clienteWk,
  produtoWk,
  transportadoraWk,
  representanteWk,
  enderecoTexto,
  enderecoWk,
  naturezaWk,
} from "./produtos-wk";
import { CFOP_NOMES } from "./cfop-nomes";
import { grupoDaNota, tipoDevolucao, type GrupoNota } from "./cfop";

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
  transporte?: {
    fretePorConta?: string;
    idTransportadora?: string;
    veiculos?: { placaVeiculo?: string | null }[] | null;
  } | null;
  nfe?: { chaveAcesso?: string; status?: string } | null;
  historico?: { complementos?: string[] | null } | null;
  complemento?: { informacoesAdicionais?: { observacao?: string }[] | null } | null;
  nfsReferidas?: { chaveAcesso?: string | null }[] | null;
  volume?: {
    quantidade?: number;
    especie?: string;
    pesoBruto?: number;
    pesoLiquido?: number;
  } | null;
  chave?: string;
  itens?:
    | {
        produtoServico?: { id?: string } | null;
        idNaturezaOperacao?: string | null;
        complemento?: string;
        quantidadeVenda?: number;
        valorUnitario?: number;
        valorTotal?: number;
        pesoLiquidoUnitario?: number;
      }[]
    | null;
}

/** Item da nota (resumido). */
export interface ItemNota {
  produtoId: string;
  codigo: string;
  produto: string;
  unidade: string;
  cfop: string;
  quantidade: number;
  valorTotal: number;
  /** peso líquido do item informado na nota (kg) */
  pesoLiquido: number;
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
  grupo: GrupoNota;
  tipoDevolucao: string;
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
  /** "Vila Nova" (nota própria) ou "Cliente" (nota emitida por terceiro, lançada na entrada) */
  emitidaPor: string;
  /** Granel ou Gordura (pela espécie dos volumes); vazio quando a nota não informa */
  categoria: string;
  motorista: string;
  /** placas do cavalo e da carreta */
  placas: string;
  dataEntrada: string | null;
  /** origem do registro no WK: nota fiscal ou lançamento de entrada (devolução de terceiro) */
  origem: "nota" | "entrada";
  itens: ItemNota[];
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
// rotas que responderam 403: não tenta de novo por 10 minutos (economiza tempo de resposta)
const semPermissao = new Map<string, number>();

export async function porIds<T extends { id: string }>(
  rota: string,
  campos: string[],
  ids: string[],
  cache: Cache<T>,
  avisos: string[],
): Promise<Map<string, T>> {
  const agora = Date.now();
  if ((semPermissao.get(rota) ?? 0) > agora) {
    avisos.push(rota);
    return new Map();
  }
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
        semPermissao.set(rota, agora + 10 * 60 * 1000);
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

/* ------------------------------ transporte ------------------------------ */

/** "MOTORISTA: FULANO / CAVALO: ABC-1234 / CARRETA: XYZ-9876" nas informações adicionais. */
function motoristaDasObs(
  infos?: { observacao?: string }[] | null,
  veiculos?: { placaVeiculo?: string | null }[] | null,
): { motorista: string; placas: string } {
  const texto = (infos ?? []).map((x) => x.observacao ?? "").join("\n");
  const campo = (rotulo: string) =>
    new RegExp(`${rotulo}\\s*:\\s*([^\\r\\n]+)`, "i").exec(texto)?.[1]?.trim() ?? "";
  const motorista = campo("MOTORISTA").replace(/\s+/g, " ");
  const placas = [
    ...(veiculos ?? []).map((v) => v.placaVeiculo ?? ""),
    campo("CAVALO") || campo("PLACA"),
    campo("CARRETA"),
  ]
    .map((x) => x.trim())
    .filter(Boolean);
  return { motorista, placas: [...new Set(placas)].join(" / ") };
}

/** Espécie dos volumes: GRANEL → Granel; caixas e baldes → Gordura. */
function categoriaEspecie(especie?: string | null): string {
  const e = (especie ?? "").toUpperCase();
  if (e.includes("GRANEL")) return "Granel";
  if (/CAIXA|BALDE|FARDO|UNID/.test(e)) return "Gordura";
  return "";
}

/* ------------------------------ itens das notas ------------------------------ */

function mapItens(itens: NfApi["itens"]): ItemNota[] {
  return (itens ?? []).map((i): ItemNota => {
    const id = i.produtoServico?.id ?? "";
    const p = produtoWk(id);
    const q = i.quantidadeVenda ?? 0;
    return {
      produtoId: id,
      codigo: p?.codigo ?? "",
      produto: p?.descricao || i.complemento || (id ? `Produto ${id}` : ""),
      unidade: p?.unidade ?? "",
      cfop: naturezaWk(i.idNaturezaOperacao)?.cfop ?? "",
      quantidade: q,
      valorTotal: i.valorTotal ?? 0,
      pesoLiquido: (i.pesoLiquidoUnitario ?? 0) * q,
    };
  });
}

const cacheItens = new Map<string, { ate: number; v: Map<string, ItemNota[]> }>();

/** Itens das notas (entradas e saídas) de um intervalo curto (os itens deixam a leitura pesada). */
export async function itensDoIntervalo(
  inicio: string,
  fim: string,
): Promise<Map<string, ItemNota[]>> {
  const chave = `${inicio}|${fim}`;
  const c = cacheItens.get(chave);
  if (c && c.ate > Date.now()) return c.v;
  const r = await wkGet<Record<string, unknown>[]>(
    `/api/comercial/v1/nota-fiscal${wkQuery({
      DataEmissaoInicial: inicio,
      DataEmissaoFinal: fim,
      Fields: ["Id", "Itens"],
    })}`,
  );
  const v = new Map<string, ItemNota[]>();
  for (const x of r.dados ?? []) {
    const n = camel<NfApi>(x);
    if (n?.id) v.set(n.id, mapItens(n.itens));
  }
  cacheItens.set(chave, { ate: Date.now() + Math.max(10 * 60 * 1000, ttlServidor(fim)), v });
  limitar(cacheItens, 120);
  return v;
}

/** Itens de uma nota (leitura da nota completa). */
export async function itensDaNota(id: string): Promise<ItemNota[]> {
  if (!/^\d+$/.test(id)) return [];
  const r = await wkGet<Record<string, unknown> | Record<string, unknown>[]>(
    `/api/comercial/v1/nota-fiscal/${id}`,
  );
  const b = Array.isArray(r.dados) ? r.dados[0] : r.dados;
  return b ? mapItens(camel<NfApi>(b).itens) : [];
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
  "NfsReferidas",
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
      // NF devolvida: pela chave das notas referenciadas (posições 26 a 34 = número da NF);
      // o número escrito no histórico pode estar errado, então só vale como reserva
      const nfsDaChave = (n.nfsReferidas ?? [])
        .map((r) => (r.chaveAcesso ?? "").replace(/\D/g, ""))
        .filter((c) => c.length === 44)
        .map((c) => String(Number(c.slice(25, 34))));
      const nfOrigem =
        [...new Set(nfsDaChave)].join(", ") ||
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
        ...(() => {
          const idNat = n.idNaturezaOperacaoProduto || n.idNaturezaOperacaoServico || "";
          const dp = naturezaWk(idNat);
          const cfop = nat?.cfop || dp?.cfop || "";
          const grupo = grupoDaNota(
            cfop,
            n.finalidade ?? "",
            n.tipo ?? "",
            Boolean((n.pedidos ?? []).length),
          );
          return {
            cfop,
            natureza: nat?.nome || dp?.nome || CFOP_NOMES[cfop.replace(/\D/g, "")] || "",
            grupo,
            tipoDevolucao: grupo === "devolucoes" ? tipoDevolucao(cfop, n.tipo ?? "") : "",
          };
        })(),
        representante: [...new Set(rep.length ? rep : repObs)].join(", "),
        transportadora:
          nome(transp.get(n.transporte?.idTransportadora ?? "")) ||
          transportadoraWk(n.transporte?.idTransportadora),
        ...motoristaDasObs(n.complemento?.informacoesAdicionais, n.transporte?.veiculos),
        categoria: categoriaEspecie(n.volume?.especie),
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
        emitidaPor: "Vila Nova",
        dataEntrada: null,
        origem: "nota",
        itens: mapItens(n.itens),
      };
    })
    .sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "") || (b.nf ?? 0) - (a.nf ?? 0));
  return { notas, avisos: [...new Set(avisos)] };
}

/* ------------------- devoluções de terceiros (lançamentos de entrada) ------------------- */

interface EntradaApi {
  id: string;
  numeroDocumento?: string;
  chaveAcesso?: string | null;
  propria?: boolean;
  indicadorNf?: string;
  idNaturezaOperacaoProduto?: string | null;
  idFornecedorCliente?: string | null;
  dataEmissao?: string;
  dataEntrada?: string;
  total?: { valorTotal?: number } | null;
  historico?: { complementos?: string[] | null } | null;
  documentosReferenciados?:
    | { numero?: string; nfPropria?: boolean; chaveAcesso?: string | null; valorTotal?: number }[]
    | null;
}

/** "24/11/2026" → "2026-11-24" */
const dataBr = (v?: string | null) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
};
const fmtCnpj = (d: string) =>
  d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : d;

/**
 * Notas de devolução emitidas pelo cliente (não aparecem na lista de notas da Vila Nova):
 * lançamentos de entrada com indicador "Devolução/Retorno" e nota não própria.
 */
export async function buscarDevolucoesTerceiros(inicio: string, fim: string): Promise<NotaLinha[]> {
  const out: NotaLinha[] = [];
  for (const [a, b] of meses(inicio, fim)) {
    const r = await wkGet<Record<string, unknown>[]>(
      `/api/compras/v1/registro-entrada${wkQuery({
        DataEmissaoInicial: a,
        DataEmissaoFinal: b,
        Fields: [
          "Id",
          "NumeroDocumento",
          "ChaveAcesso",
          "Propria",
          "IndicadorNf",
          "IdNaturezaOperacaoProduto",
          "IdFornecedorCliente",
          "DataEmissao",
          "DataEntrada",
          "Total",
          "Historico",
          "DocumentosReferenciados",
        ],
      })}`,
    );
    for (const raw of r.dados ?? []) {
      const e = camel<EntradaApi>(raw);
      if (e.propria !== false || e.indicadorNf !== "DevolucaoRetorno") continue;
      const chave = (e.chaveAcesso ?? "").replace(/\D/g, "");
      const cli = clienteWk(e.idFornecedorCliente);
      const end = enderecoWk(cli?.codigo);
      const dp = naturezaWk(e.idNaturezaOperacaoProduto);
      const refs = (e.documentosReferenciados ?? []).filter(
        (x) => x.nfPropria !== false || /27053643/.test(x.chaveAcesso ?? ""),
      );
      const nfsDev = [
        ...new Set(
          refs
            .map((x) => {
              const c = (x.chaveAcesso ?? "").replace(/\D/g, "");
              return c.length === 44
                ? String(Number(c.slice(25, 34)))
                : String(Number((x.numero ?? "").replace(/\D/g, "")) || "");
            })
            .filter((x) => x && x !== "0"),
        ),
      ];
      const hist = (e.historico?.complementos ?? [])
        .join(" - ")
        .split(/\s+-\s+|^\s*-\s*/)
        .map((x) => x.replace(/^[\s-]+/, "").trim())
        .filter((x) => x && !/^[\d.]+$/.test(x));
      out.push({
        id: `entrada-${e.id}`,
        nf: Number((e.numeroDocumento ?? "").replace(/\D/g, "")) || null,
        serie: chave.length === 44 ? String(Number(chave.slice(22, 25))) : "",
        data: dataBr(e.dataEmissao),
        dataEntrada: dataBr(e.dataEntrada),
        tipo: "Entrada",
        finalidade: "Devolução",
        situacao: "Lançada",
        cancelada: false,
        clienteCodigo: cli?.codigo || e.idFornecedorCliente || "",
        cliente: cli?.nome || hist[0] || "",
        cnpj: cli?.cnpj || (chave.length === 44 ? fmtCnpj(chave.slice(6, 20)) : ""),
        endereco: enderecoTexto(end),
        municipio: end?.municipio ?? "",
        telefone: end?.telefone ?? "",
        uf: cli?.uf || end?.uf || "",
        cfop: dp?.cfop ?? "",
        natureza:
          dp?.nome ||
          CFOP_NOMES[(dp?.cfop ?? "").replace(/\D/g, "")] ||
          "Devolução emitida pelo cliente",
        grupo: "devolucoes",
        tipoDevolucao: "Devolução de venda",
        representante: "",
        transportadora: "",
        fretePorConta: "",
        pedidos: "",
        valorProdutos: e.total?.valorTotal ?? 0,
        valorFrete: 0,
        valorTotal: e.total?.valorTotal ?? 0,
        pesoLiquido: 0,
        pesoBruto: 0,
        especie: "",
        categoria: "",
        motorista: "",
        placas: "",
        historico: hist.slice(1).join(" — "),
        nfOrigem: nfsDev.join(", "),
        chave,
        emitidaPor: "Cliente",
        origem: "entrada",
        itens: [],
      });
    }
  }
  return out;
}
