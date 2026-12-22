/**
 * Gravação de pedidos no WK pelo SOAP (Ambiente SOAP), SEMPRE com o login do funcionário.
 *  - lê o pedido inteiro, altera só o que foi pedido e devolve ao GravarPedido (ler-alterar-gravar);
 *  - cancelar usa CancelarPedido (o WK não tem "excluir");
 *  - sem trava por padrão (qualquer pedido, com confirmação na tela). Para restringir, defina
 *    WK_ESCRITA_PEDIDOS com os pedidos aceitos, separados por vírgula ("1126-*" = prefixo).
 * A senha nunca é guardada nem registrada.
 */
import { envServidor as env } from "./env.server";
import { ehGordura, numeroWk } from "./soap-regras";
import { wkSoapGravacao, wkSoapPedidoBruto, type CredencialSoap } from "./wk.server";

export type AcaoPedido =
  | { tipo: "quantidade"; item: number; quantidade: string }
  | {
      /** libera MAIS quantidade de um lote (soma na linha existente do mesmo lote/local ou cria a linha) */
      tipo: "adicionar";
      item: number;
      lote: string;
      local: string;
      quantidade: string;
    }
  | { tipo: "duplicar"; manterLiberacoes: boolean }
  /** volta o pedido ao estado guardado antes da última gravação */
  | { tipo: "desfazer"; anterior: string; attrs: string }
  | { tipo: "cancelar" };

export interface ResultadoGravacao {
  simulado: boolean;
  resumo: string[];
  codigoNovo?: string;
  /** estado do pedido ANTES da gravação, para o botão Desfazer */
  anterior?: { corpo: string; attrs: string };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Códigos liberados para gravar. */
export function pedidoLiberado(codigo: string): boolean {
  const lista = (env("WK_ESCRITA_PEDIDOS") || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return lista.some((p) =>
    p === "*" ? true : p.endsWith("*") ? codigo.startsWith(p.slice(0, -1)) : p === codigo,
  );
}

/* ----------------------------- mini manipulador de XML ----------------------------- */

interface Filho {
  nome: string;
  ini: number;
  fim: number;
}

/** Filhos diretos de um trecho XML (conteúdo interno de um elemento). */
function filhos(xml: string): Filho[] {
  const out: Filho[] = [];
  const re = /<(\/?)((?:[\w.-]+:)?)([\w.-]+)([^>]*?)(\/?)>/g;
  let prof = 0;
  let atual: { nome: string; ini: number } | null = null;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const fecha = m[1] === "/";
    const auto = m[5] === "/";
    if (!fecha) {
      if (prof === 0) {
        if (auto) out.push({ nome: m[3]!, ini: m.index, fim: m.index + m[0].length });
        else atual = { nome: m[3]!, ini: m.index };
      }
      if (!auto) prof++;
    } else {
      prof--;
      if (prof === 0 && atual) {
        out.push({ nome: atual.nome, ini: atual.ini, fim: m.index + m[0].length });
        atual = null;
      }
    }
  }
  return out;
}

const interno = (el: string) => el.slice(el.indexOf(">") + 1, el.lastIndexOf("</"));
const prefixoDe = (el: string) => /^<((?:[\w.-]+:)?)/.exec(el)?.[1] ?? "";
const cm = (xml: string, nome: string) => filhos(xml).find((f) => f.nome === nome);

/** Troca o conteúdo de um filho direto. `valor` null = vazio (nil). */
function trocaFilho(xml: string, nome: string, valor: string | null): string {
  const f = cm(xml, nome);
  if (!f) throw new Error(`Campo ${nome} não encontrado no pedido devolvido pelo WK.`);
  const p = prefixoDe(xml.slice(f.ini, f.fim));
  const novo =
    valor === null ? `<${p}${nome} i:nil="true"/>` : `<${p}${nome}>${esc(valor)}</${p}${nome}>`;
  return xml.slice(0, f.ini) + novo + xml.slice(f.fim);
}

const valorDe = (xml: string, nome: string): string => {
  const f = cm(xml, nome);
  return f ? interno(xml.slice(f.ini, f.fim)).trim() : "";
};

/** Mantém o estilo decimal do valor atual (vírgula ou ponto). */
function nesteEstilo(novo: string, atual: string): string {
  const n = novo.trim().replace(/\s/g, "");
  if (!/^\d+([.,]\d+)?$/.test(n)) throw new Error(`Quantidade inválida: ${novo}`);
  return atual.includes(",") ? n.replace(".", ",") : n.replace(",", ".");
}

/** Pega o <Pedido> dentro de BuscarPedidosResult/GravarPedidoResult e já o monta como <tem:pedido>. */
function extraiPedido(raw: string, resultado: string): { corpo: string; attrs: string } {
  const abre = new RegExp(`<((?:[\\w.-]+:)?)${resultado}\\b([^>]*?)(/?)>`).exec(raw);
  if (!abre || abre[3] === "/") throw new Error("O WK não devolveu o pedido.");
  const fecha = raw.indexOf(`</${abre[1]}${resultado}>`);
  const dentro = raw.slice(abre.index + abre[0].length, fecha);
  const lista = filhos(dentro).filter((f) => f.nome === "Pedido");
  if (lista.length !== 1) throw new Error(`O WK devolveu ${lista.length} pedidos (esperado: 1).`);
  const el = dentro.slice(lista[0]!.ini, lista[0]!.fim);
  const tag = /^<[^>]*>/.exec(el)![0];
  const decl = (s: string) => [...s.matchAll(/xmlns:([\w.-]+)="([^"]*)"/g)];
  const proprios = new Map(decl(tag).map((m) => [m[1]!, m[2]!] as const));
  const todos = new Map<string, string>();
  for (const m of decl(raw.slice(0, abre.index + abre[0].length))) todos.set(m[1]!, m[2]!);
  for (const [k, v] of proprios) todos.set(k, v);
  todos.set("i", "http://www.w3.org/2001/XMLSchema-instance");
  const attrs = [...todos].map(([k, v]) => `xmlns:${k}="${v}"`).join(" ");
  return { corpo: interno(el), attrs };
}

/* --------------------------------- ações no pedido --------------------------------- */

function itensDe(corpo: string): { itens: Filho[]; bloco: Filho } {
  const bloco = cm(corpo, "ItensPedido");
  if (!bloco) throw new Error("Pedido sem itens.");
  const inner = interno(corpo.slice(bloco.ini, bloco.fim));
  const base = bloco.ini + corpo.slice(bloco.ini).indexOf(">") + 1;
  const itens = filhos(inner)
    .filter((f) => f.nome === "ItemPedido")
    .map((f) => ({ nome: f.nome, ini: base + f.ini, fim: base + f.fim }));
  return { itens, bloco };
}

function liberacoesDe(item: string): string[] {
  const b = cm(item, "Liberacoes");
  if (!b) return [];
  const inner = item.slice(b.ini, b.fim);
  if (/\/>$/.test(inner)) return [];
  return filhos(interno(inner))
    .filter((f) => f.nome === "LiberacaoItemPedido")
    .map((f) => interno(inner).slice(f.ini, f.fim));
}

const textoDe = (xml: string) =>
  xml
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Quantidade já faturada (saiu em nota) de um item: não pode ser desfeita. */
function faturadaDe(inner: string): number {
  const n = numeroWk(valorDe(inner, "QuantidadeFaturada"));
  return Number.isFinite(n) ? n : 0;
}

/** Total liberado de um item (soma das linhas de liberação). */
const liberadoDe = (inner: string): number =>
  liberacoesDe(inner).reduce((t, x) => t + (numeroWk(valorDe(interno(x), "Quantidade")) || 0), 0);

const liberadoPorItem = (corpo: string): number[] =>
  itensDe(corpo).itens.map((it) => liberadoDe(interno(corpo.slice(it.ini, it.fim))));

const arred = (n: number) => Math.round(n * 10000) / 10000;

/** Aplica a ação ao corpo do pedido; devolve o novo corpo e as linhas de resumo. */
function aplica(
  corpo: string,
  acao: Exclude<AcaoPedido, { tipo: "desfazer" }>,
): { corpo: string; resumo: string[] } {
  const resumo: string[] = [];
  if (acao.tipo === "duplicar") {
    let c = corpo;
    for (const campo of ["Codigo", "CodigoProprio", "Apontamento"])
      if (cm(c, campo)) c = trocaFilho(c, campo, null);
    resumo.push("Pedido novo: sem código, sem código próprio e sem apontamentos (o WK numera).");
    const { itens } = itensDe(c);
    let novo = c;
    for (const it of [...itens].reverse()) {
      let item = novo.slice(it.ini, it.fim);
      const p = prefixoDe(item);
      let inner = interno(item);
      if (cm(inner, "QuantidadeFaturada")) inner = trocaFilho(inner, "QuantidadeFaturada", "0");
      if (!acao.manterLiberacoes && cm(inner, "Liberacoes"))
        inner = trocaFilho(inner, "Liberacoes", null);
      const abre = /^<[^>]*>/.exec(item)![0];
      item = `${abre}${inner}</${p}ItemPedido>`;
      novo = novo.slice(0, it.ini) + item + novo.slice(it.fim);
    }
    resumo.push(
      acao.manterLiberacoes ? "Liberações copiadas." : "Liberações NÃO copiadas (ficam em branco).",
    );
    resumo.push(`${itens.length} item(ns) copiado(s); quantidade faturada zerada.`);
    return { corpo: novo, resumo };
  }
  if (acao.tipo === "cancelar") throw new Error("Cancelar não passa por aqui.");

  const { itens } = itensDe(corpo);
  const it = itens[acao.item];
  if (!it) throw new Error(`Item ${acao.item + 1} não existe no pedido.`);
  const item = corpo.slice(it.ini, it.fim);
  const abre = /^<[^>]*>/.exec(item)![0];
  const p = prefixoDe(item);
  let inner = interno(item);
  const faturada = faturadaDe(inner);

  if (acao.tipo === "quantidade") {
    const atual = valorDe(inner, "Quantidade");
    const nova = nesteEstilo(acao.quantidade, atual);
    if (numeroWk(nova) < faturada)
      throw new Error(
        `Item ${acao.item + 1}: já foram faturados ${faturada}; a quantidade não pode ficar abaixo disso.`,
      );
    inner = trocaFilho(inner, "Quantidade", nova);
    resumo.push(`Item ${acao.item + 1}: quantidade ${atual || "—"} → ${nova}.`);
    resumo.push("Valores totais e liberações não são recalculados aqui: confira no WK.");
  } else {
    const gordura = ehGordura(
      valorDe(inner, "CodigoItem"),
      textoDe(
        inner.slice(cm(inner, "UnidadeMedida")?.ini ?? 0, cm(inner, "UnidadeMedida")?.fim ?? 0),
      ),
    );
    const lote = gordura ? acao.lote.trim() : "";
    const local = acao.local.trim();
    if (gordura && !lote) throw new Error("Escolha o lote.");
    if (!gordura && !/^[0-9A-Za-z._-]+$/.test(local))
      throw new Error("Informe o local de estocagem (tanque).");
    // vírgula ou ponto como o WK usa na quantidade do próprio item (ex.: 80,0000)
    const estilo = valorDe(inner, "Quantidade");
    const add = numeroWk(acao.quantidade);
    if (!Number.isFinite(add) || add <= 0)
      throw new Error("Informe uma quantidade maior que zero.");
    const atuais = liberacoesDe(inner);
    const nomeLote = (x: string) => valorDe(valorDe(interno(x), "Lote"), "NumeroLote");
    const localDe = (x: string) => valorDe(interno(x), "LocalEstocagem");
    // granel: cada liberação é uma linha nova (como o WK faz), sem mexer nas que existem
    const idx = gordura
      ? atuais.findIndex((x) => nomeLote(x) === lote && (!local || localDe(x) === local))
      : -1;
    let lista: string[];
    if (!gordura) {
      const pedida = numeroWk(estilo) || 0;
      const falta = arred(pedida - liberadoDe(inner));
      if (add > falta)
        throw new Error(`Item ${acao.item + 1}: só falta liberar ${Math.max(0, falta)}.`);
      const pl = atuais[0] ? prefixoDe(atuais[0]) : p;
      const el = (nome: string, valor: string) => `<${pl}${nome}>${esc(valor)}</${pl}${nome}>`;
      const casas = valorDe(inner, "CasasDecimaisQuantidade");
      const zero = estilo.includes(",") ? "0,0000" : "0.0000";
      // campos em ordem alfabética (exigência do WCF); granel não tem lote
      const nova =
        `<${pl}LiberacaoItemPedido>` +
        (casas ? el("CasasDecimaisQuantidade", casas) : "") +
        el("LocalEstocagem", local) +
        el("PesoBruto", zero) +
        el("PesoLiquido", zero) +
        el("Quantidade", nesteEstilo(acao.quantidade, estilo)) +
        el("QuantidadeVolumes", "0") +
        el("TipoProducao", "EXTERNO") +
        `</${pl}LiberacaoItemPedido>`;
      lista = [...atuais, nova];
      resumo.push(
        `Item ${acao.item + 1}: nova liberação de granel, quantidade ${nesteEstilo(acao.quantidade, estilo)}.`,
      );
    } else if (idx >= 0) {
      // mesmo lote: só SOMA (nunca reduz nem troca o que já foi liberado)
      const x = atuais[idx]!;
      const ab = /^<[^>]*>/.exec(x)![0];
      let ii = interno(x);
      const atual = valorDe(ii, "Quantidade");
      const total = arred((numeroWk(atual) || 0) + add);
      ii = trocaFilho(ii, "Quantidade", nesteEstilo(String(total), atual));
      lista = atuais.map((y, j) =>
        j === idx ? `${ab}${ii}</${prefixoDe(x)}LiberacaoItemPedido>` : y,
      );
      resumo.push(
        `Item ${acao.item + 1}: lote ${lote} recebe +${acao.quantidade} (de ${atual || "0"} para ${total}).`,
      );
    } else {
      const modelo = atuais[0];
      const pl = modelo ? prefixoDe(modelo) : p;
      const x =
        modelo ??
        `<${pl}LiberacaoItemPedido><${pl}LocalEstocagem></${pl}LocalEstocagem><${pl}Lote><${pl}NumeroLote></${pl}NumeroLote></${pl}Lote><${pl}Quantidade></${pl}Quantidade></${pl}LiberacaoItemPedido>`;
      const ab = /^<[^>]*>/.exec(x)![0];
      let ii = interno(x);
      ii = trocaFilho(
        ii,
        "Quantidade",
        nesteEstilo(acao.quantidade, valorDe(ii, "Quantidade") || estilo),
      );
      if (cm(ii, "LocalEstocagem")) ii = trocaFilho(ii, "LocalEstocagem", local || null);
      const lt = cm(ii, "Lote");
      if (!lt) throw new Error("Este modelo de liberação não tem Lote.");
      const bloco = ii.slice(lt.ini, lt.fim);
      const pb = prefixoDe(bloco);
      const novoLote = /\/>$/.test(bloco)
        ? `<${pb}Lote><${pb}NumeroLote>${esc(lote)}</${pb}NumeroLote></${pb}Lote>`
        : `${/^<[^>]*>/.exec(bloco)![0]}${trocaFilho(interno(bloco), "NumeroLote", lote)}</${pb}Lote>`;
      ii = ii.slice(0, lt.ini) + novoLote + ii.slice(lt.fim);
      lista = [...atuais, `${ab}${ii}</${prefixoDe(x)}LiberacaoItemPedido>`];
      resumo.push(
        `Item ${acao.item + 1}: nova liberação do lote ${lote}, quantidade ${acao.quantidade}.`,
      );
    }
    const lp = cm(inner, "Liberacoes");
    if (!lp) throw new Error("Item sem o campo Liberacoes.");
    const pref = prefixoDe(inner.slice(lp.ini, lp.fim));
    inner = `${inner.slice(0, lp.ini)}<${pref}Liberacoes>${lista.join("")}</${pref}Liberacoes>${inner.slice(lp.fim)}`;
    resumo.push(
      gordura
        ? "O que já estava liberado não é alterado. Pesos e volumes da nova linha seguem o modelo: confira no WK."
        : "O que já estava liberado não é alterado.",
    );
  }
  const novoItem = `${abre}${inner}</${p}ItemPedido>`;
  return { corpo: corpo.slice(0, it.ini) + novoItem + corpo.slice(it.fim), resumo };
}

/* ------------------------------------- entrada ------------------------------------- */

export async function gravarPedidoSoap(
  codigo: string,
  acao: AcaoPedido,
  simular: boolean,
  cred: CredencialSoap,
): Promise<ResultadoGravacao> {
  if (!pedidoLiberado(codigo)) {
    throw new Error(
      `Gravação travada para o pedido ${codigo}. Para liberar, inclua-o em WK_ESCRITA_PEDIDOS (ex.: 1126-000059,${codigo}).`,
    );
  }
  console.info(
    `[wk-escrita] usuario=${cred.usuario} acao=${acao.tipo} pedido=${codigo} simular=${simular}`,
  );

  if (acao.tipo === "cancelar") {
    const cru = await wkSoapPedidoBruto(codigo, cred);
    const { corpo } = extraiPedido(cru, "BuscarPedidosResult");
    const { itens } = itensDe(corpo);
    const fat = itens.filter((it) => faturadaDe(interno(corpo.slice(it.ini, it.fim))) > 0);
    if (fat.length)
      throw new Error(
        `O pedido tem faturamento em nota (itens: ${fat.map((f) => itens.indexOf(f) + 1).join(", ")}) e não pode ser cancelado.`,
      );
    if (simular)
      return { simulado: true, resumo: [`Cancelaria o pedido ${codigo} (CancelarPedido).`] };
    const nsC = "http://schemas.datacontract.org/2004/07/WCF.Server.Areas.Comercial";
    await wkSoapGravacao(
      "CancelarPedido",
      `<tem:filtroAcaoPedido xmlns:c="${nsC}"><c:CodigoPedido>${esc(codigo)}</c:CodigoPedido></tem:filtroAcaoPedido>`,
      cred,
    );
    return { simulado: false, resumo: [`Pedido ${codigo} cancelado no WK.`] };
  }

  const raw = await wkSoapPedidoBruto(codigo, cred);
  const { corpo, attrs } = extraiPedido(raw, "BuscarPedidosResult");

  if (acao.tipo === "desfazer") {
    if (valorDe(acao.anterior, "Codigo") !== codigo)
      throw new Error("O estado guardado é de outro pedido.");
    const fat = (c: string) =>
      itensDe(c).itens.map((it) => faturadaDe(interno(c.slice(it.ini, it.fim))));
    if (fat(corpo).join("|") !== fat(acao.anterior).join("|"))
      throw new Error(
        "O faturamento do pedido mudou depois da gravação; não dá para desfazer por aqui. Ajuste no WK.",
      );
    const resumo = [
      "Restaura o pedido ao estado de antes da última gravação (quantidades e liberações).",
    ];
    if (simular) return { simulado: true, resumo };
    await wkSoapGravacao(
      "GravarPedido",
      `<tem:pedido ${acao.attrs}>${acao.anterior}</tem:pedido>`,
      cred,
    );
    // o WK responde "ok" mesmo quando ignora um campo: relê para confirmar
    const depois = extraiPedido(await wkSoapPedidoBruto(codigo, cred), "BuscarPedidosResult");
    const agora = liberadoPorItem(depois.corpo).map(arred).join(" / ");
    const antes = liberadoPorItem(acao.anterior).map(arred).join(" / ");
    return {
      simulado: false,
      resumo: [
        ...resumo,
        agora === antes
          ? `Conferido no WK: liberado voltou a ${antes}.`
          : `ATENÇÃO: o WK NÃO desfez a liberação (liberado agora ${agora}, deveria ser ${antes}). Ajuste no WK.`,
      ],
    };
  }

  const r = aplica(corpo, acao);
  if (simular) return { simulado: true, resumo: r.resumo };

  const resp = await wkSoapGravacao(
    "GravarPedido",
    `<tem:pedido ${attrs}>${r.corpo}</tem:pedido>`,
    cred,
  );
  const conferencia: string[] = [];
  if (acao.tipo === "adicionar") {
    try {
      const depois = extraiPedido(await wkSoapPedidoBruto(codigo, cred), "BuscarPedidosResult");
      const agora = arred(liberadoPorItem(depois.corpo)[acao.item] ?? 0);
      const esperado = arred(liberadoPorItem(r.corpo)[acao.item] ?? 0);
      conferencia.push(
        agora === esperado
          ? `Conferido no WK: liberado agora ${agora}.`
          : `ATENÇÃO: o WK mostra liberado ${agora}, esperado ${esperado}. Confira no WK.`,
      );
    } catch {
      conferencia.push("Não foi possível reler o pedido para conferir: confira no WK.");
    }
  }
  let codigoNovo: string | undefined;
  try {
    const salvo = extraiPedido(resp, "GravarPedidoResult");
    codigoNovo = valorDe(salvo.corpo, "Codigo") || undefined;
  } catch {
    /* resposta sem pedido: segue */
  }
  return {
    simulado: false,
    resumo: [
      ...r.resumo,
      codigoNovo ? `Gravado. Código no WK: ${codigoNovo}.` : "Gravado no WK.",
      ...conferencia,
    ],
    ...(codigoNovo ? { codigoNovo } : {}),
    ...(acao.tipo === "duplicar" ? {} : { anterior: { corpo, attrs } }),
  };
}
