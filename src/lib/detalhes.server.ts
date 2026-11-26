/**
 * Detalhe de uma nota fiscal ou de um pedido (Radar.API, SOMENTE LEITURA):
 * observações, transporte, condição de pagamento, vencimentos e itens.
 */
import { wkGet } from "./wk.server";
import { FRETE, camel, cacheTransp, nome, porIds, type PessoaApi } from "./notas.server";
import { condicaoWk, produtoWk, transportadoraWk } from "./produtos-wk";

interface Parcela {
  numeroParcela?: number;
  dataVencimento?: string;
  valor?: number;
  observacoes?: string;
}
interface Bruto {
  numero?: number | string;
  dataEmissao?: string;
  observacao?: string;
  localEntrega?: {
    nome?: string;
    cpfCnpj?: string;
    cep?: string;
    logradouro?: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    observacoes?: string;
  } | null;
  complemento?: {
    informacoesAdicionais?: { observacao?: string; tipoMensagem?: string }[] | null;
    informacoesAdicionaisFisco?: string | null;
  } | null;
  informacoesExtras?: Record<string, string | null> | null;
  faturamento?: {
    valorTotalAPagar?: number;
    idCondicaoPagamento?: string | null;
    parcelas?: Parcela[] | null;
  } | null;
  transporte?: {
    fretePorConta?: string;
    idTransportadora?: string | null;
    viaTransporte?: string;
    codigoRastreio?: string;
    veiculos?: { placaVeiculo?: string | null; ufVeiculo?: string | null }[] | null;
  } | null;
  volume?: {
    quantidade?: number;
    especie?: string;
    pesoBruto?: number;
    pesoLiquido?: number;
  } | null;
  total?: {
    valorTotalProdutos?: number;
    valorFrete?: number;
    valorTotalNotaFiscal?: number;
    valorTotal?: number;
  } | null;
  itens?:
    | {
        produtoServico?: { id?: string } | null;
        quantidadeVenda?: number;
        valorUnitario?: number;
        valorTotal?: number;
        complemento?: string;
      }[]
    | null;
}

export interface Detalhe {
  localEntrega: string; // vazio = entrega no endereço do cadastro
  observacoes: { tipo: string; texto: string }[];
  transporte: {
    transportadora: string;
    fretePorConta: string;
    via: string;
    placas: string;
    rastreio: string;
    volumes: string;
    pesoBruto: number;
    pesoLiquido: number;
  };
  pagamento: {
    condicao: string;
    totalAPagar: number;
    parcelas: {
      numero: number;
      vencimento: string | null;
      dias: number | null;
      valor: number;
      obs: string;
    }[];
  };
  itens: {
    produto: string;
    codigo: string;
    unidade: string;
    quantidade: number;
    valorUnitario: number;
    valorTotal: number;
  }[];
  avisos: string[];
}

/** "24/11/2026" ou "2026-11-24T.." → "2026-11-24" */
function dataIso(v?: string | null): string | null {
  if (!v) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}

const VIA: Record<string, string> = {
  Rodoviario: "Rodoviário",
  Aereo: "Aéreo",
  Maritimo: "Marítimo",
  Ferroviario: "Ferroviário",
};

export async function detalhe(tipo: "nota" | "pedido", id: string): Promise<Detalhe> {
  if (!/^\d+$/.test(id)) throw new Error("Id inválido.");
  const rota =
    tipo === "nota" ? `/api/comercial/v1/nota-fiscal/${id}` : `/api/comercial/v1/pedido/${id}`;
  const r = await wkGet<Bruto | Bruto[]>(rota);
  const bruto = Array.isArray(r.dados) ? r.dados[0] : r.dados;
  if (!bruto)
    throw new Error(
      tipo === "nota" ? "Nota não encontrada no WK." : "Pedido não encontrado no WK.",
    );
  const d = camel<Bruto>(bruto);
  const avisos: string[] = [];

  // observações (informações adicionais da nota / observação do pedido)
  const observacoes: Detalhe["observacoes"] = [];
  if (d.observacao?.trim()) observacoes.push({ tipo: "Observação", texto: d.observacao.trim() });
  for (const o of d.complemento?.informacoesAdicionais ?? []) {
    const t = (o.observacao ?? "").replace(/\t+/g, " ").trim();
    if (t)
      observacoes.push({
        tipo: o.tipoMensagem === "Automatica" ? "Automática" : "Informações adicionais",
        texto: t,
      });
  }
  if (d.complemento?.informacoesAdicionaisFisco?.trim())
    observacoes.push({
      tipo: "Interesse do fisco",
      texto: d.complemento.informacoesAdicionaisFisco.trim(),
    });
  for (const [k, v] of Object.entries(d.informacoesExtras ?? {}))
    if (typeof v === "string" && v.trim() && !/^id/i.test(k))
      observacoes.push({ tipo: "Informação extra", texto: v.trim() });

  // transporte
  const idT = d.transporte?.idTransportadora ?? "";
  let transportadora = "";
  if (idT) {
    const t = await porIds<PessoaApi>(
      "/api/empresarial/v1/transportadora",
      ["Id", "Codigo", "RazaoSocial", "NomeFantasia"],
      [idT],
      cacheTransp,
      avisos,
    );
    transportadora = nome(t.get(idT)) || transportadoraWk(idT) || `Código WK ${idT}`;
  }
  const v = d.volume;

  // pagamento
  const emissao = dataIso(d.dataEmissao);
  const parcelas = (d.faturamento?.parcelas ?? []).map((p, i) => {
    const venc = dataIso(p.dataVencimento);
    return {
      numero: p.numeroParcela ?? i + 1,
      vencimento: venc,
      dias:
        venc && emissao ? Math.round((Date.parse(venc) - Date.parse(emissao)) / 86_400_000) : null,
      valor: p.valor ?? 0,
      obs: (p.observacoes ?? "").trim(),
    };
  });
  const idCond = d.faturamento?.idCondicaoPagamento ?? "";
  const prazo = parcelas.length
    ? parcelas
        .map((p) => (p.dias === null ? "?" : p.dias === 0 ? "à vista" : `${p.dias}`))
        .join("/") + (parcelas.some((p) => p.dias) ? " dias" : "")
    : "";
  const condicao =
    // prazo calculado pelas parcelas (o nome da condição vem do cadastro, ainda sem permissão)
    (prazo ? `${parcelas.length}x · ${prazo}` : "") ||
    condicaoWk(idCond) ||
    (idCond ? `Código WK ${idCond}` : "—");

  const itens = (d.itens ?? []).map((i) => {
    const p = produtoWk(i.produtoServico?.id);
    return {
      produto:
        p?.descricao ||
        i.complemento ||
        (i.produtoServico?.id ? `Produto ${i.produtoServico.id}` : ""),
      codigo: p?.codigo ?? "",
      unidade: p?.unidade ?? "",
      quantidade: i.quantidadeVenda ?? 0,
      valorUnitario: i.valorUnitario ?? 0,
      valorTotal: i.valorTotal ?? 0,
    };
  });

  const le = d.localEntrega;
  const localEntrega = le
    ? [
        le.nome,
        [le.logradouro, le.numero].filter(Boolean).join(", "),
        le.complemento,
        le.bairro,
        le.cep ? `CEP ${le.cep}` : "",
        le.cpfCnpj ? `CNPJ/CPF ${le.cpfCnpj}` : "",
        le.observacoes,
      ]
        .map((x) => (x ?? "").trim())
        .filter(Boolean)
        .join(" – ")
    : "";

  return {
    localEntrega,
    observacoes,
    transporte: {
      transportadora:
        transportadora || (d.transporte?.fretePorConta === "SemFrete" ? "Sem frete" : "—"),
      fretePorConta: FRETE[d.transporte?.fretePorConta ?? ""] ?? d.transporte?.fretePorConta ?? "",
      via: VIA[d.transporte?.viaTransporte ?? ""] ?? d.transporte?.viaTransporte ?? "",
      placas: (d.transporte?.veiculos ?? [])
        .map((x) => [x.placaVeiculo, x.ufVeiculo].filter(Boolean).join("/"))
        .filter(Boolean)
        .join(", "),
      rastreio: d.transporte?.codigoRastreio ?? "",
      volumes: v?.quantidade
        ? `${v.quantidade.toLocaleString("pt-BR")} ${v.especie ?? ""}`.trim()
        : "",
      pesoBruto: v?.pesoBruto ?? 0,
      pesoLiquido: v?.pesoLiquido ?? 0,
    },
    pagamento: {
      condicao,
      totalAPagar:
        d.faturamento?.valorTotalAPagar ??
        d.total?.valorTotalNotaFiscal ??
        d.total?.valorTotal ??
        0,
      parcelas,
    },
    itens,
    avisos: [...new Set(avisos)],
  };
}
