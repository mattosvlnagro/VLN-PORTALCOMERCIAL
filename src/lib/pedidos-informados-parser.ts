/**
 * Lê o recado do WhatsApp e separa cliente, itens, valor, lotes, prazo e frete.
 * Exemplo:
 *   📍Cana cayana comércio de açúcar Ltda
 *   384 BD palmiste Puripalma 14,5Kg (8 paletes) lote 26L08-01
 *   R$238
 *   240 Cx Puripalma 35F 24Kg (6 paletes) lote 26L06-01
 *   R$225
 *   45/55/65
 *   CIF
 */

export interface LotePed {
  codigo: string;
  quantidade: number | null;
}
export interface ItemPed {
  produto: string;
  produtoCodigo: string;
  quantidade: number | null;
  unidade: string; // BD, CX, SC, FD…
  embalagem: string; // "24Kg", "14,5Kg"
  paletes: number | null;
  valor: number | null; // R$ informado
  lotes: LotePed[];
}
export interface PedidoInformadoForm {
  clienteNome: string;
  clienteCnpj: string;
  prazo: string;
  frete: string;
  observacao: string;
  itens: ItemPed[];
}

/** Código de lote no padrão da fábrica: 26L06-01, 26J26-01… (ano, mês-letra, dia-seq). */
const RE_LOTE = /\b\d{2}[A-Z]\d{2}-?\d{2}\b/i;
const RE_LOTE_SO = /^\s*(?:lote\s*)?(\d{2}[A-Z]\d{2}-?\d{2})\s*$/i;
/** Início de item: "560 Cx …", "2 BD …", "384 BD …". */
const RE_ITEM = /^\s*([\d.]+)\s*(BD|CX|SC|FD|UN|TON|KG|PC|CT)\b\s*(.*)$/i;
const RE_PRECO = /R\$\s*([\d.]+(?:,\d+)?)/i;
const RE_PESO = /(\d+(?:[.,]\d+)?)\s*KG\b/i;
const RE_PALETES = /\(?\s*(\d+)\s*paletes?\s*\)?/i;
const RE_PRAZO_DIAS = /^\s*(\d+)\s*dias?\s*$/i;
const RE_PRAZO_PARC = /^\s*\d+(?:\s*\/\s*\d+)+\s*$/;
const RE_FRETE = /^\s*(CIF|FOB|SEM\s*FRETE|COM\s*FRETE|FRETE\s*GR[ÁA]TIS)\s*$/i;

const numBr = (s: string): number | null => {
  const t = String(s).trim().replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Tira o emoji 📍 e rótulos do começo da linha do cliente. */
const limpaCliente = (s: string) =>
  s
    .replace(/^[\s📍•*\-·>]+/u, "")
    .replace(/^cliente\s*:?\s*/i, "")
    .trim();

/** Extrai o produto, limpando lote/peso/paletes que já foram capturados. */
function limpaProduto(resto: string): string {
  return resto
    .replace(RE_LOTE, " ")
    .replace(/\blotes?\b/gi, " ")
    .replace(RE_PALETES, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Lê um bloco (um cliente) em um pedido. */
function lerBloco(linhas: string[]): PedidoInformadoForm | null {
  const itens: ItemPed[] = [];
  let clienteNome = "";
  let prazo = "";
  let frete = "";
  const sobra: string[] = [];

  for (const bruta of linhas) {
    const linha = bruta.trim();
    if (!linha) continue;

    // cliente: primeira linha com 📍, senão a primeira linha "de texto"
    if (!clienteNome && (/^[\s]*📍/u.test(bruta) || itens.length === 0)) {
      const item = RE_ITEM.test(linha);
      const ehCondicao =
        RE_PRAZO_DIAS.test(linha) || RE_PRAZO_PARC.test(linha) || RE_FRETE.test(linha);
      if (!item && !ehCondicao && !RE_PRECO.test(linha) && !RE_LOTE_SO.test(linha)) {
        clienteNome = limpaCliente(linha);
        continue;
      }
    }

    // frete / prazo (valem para o pedido todo)
    if (RE_FRETE.test(linha)) {
      frete = linha.replace(/\s+/g, " ").toUpperCase();
      continue;
    }
    if (RE_PRAZO_DIAS.test(linha) || RE_PRAZO_PARC.test(linha)) {
      prazo = linha.replace(/\s+/g, "");
      continue;
    }

    // preço: vale para o último item
    const mp = RE_PRECO.exec(linha);
    if (mp && itens.length && !RE_ITEM.test(linha)) {
      itens[itens.length - 1]!.valor = numBr(mp[1]!);
      continue;
    }

    // lote sozinho: vale para o último item
    const ml = RE_LOTE_SO.exec(linha);
    if (ml && itens.length) {
      itens[itens.length - 1]!.lotes.push({
        codigo: ml[1]!.toUpperCase(),
        quantidade: null,
      });
      continue;
    }

    // item novo
    const mi = RE_ITEM.exec(linha);
    if (mi) {
      const quantidade = numBr(mi[1]!);
      const unidade = mi[2]!.toUpperCase();
      const resto = mi[3] ?? "";
      const peso = RE_PESO.exec(resto);
      const pal = RE_PALETES.exec(resto);
      const lot = RE_LOTE.exec(resto);
      const prc = RE_PRECO.exec(resto);
      const it: ItemPed = {
        produto: limpaProduto(prc ? resto.replace(prc[0], " ") : resto)
          .replace(RE_PESO, " ")
          .trim(),
        produtoCodigo: "",
        quantidade,
        unidade,
        embalagem: peso ? `${peso[1]!.replace(".", ",")}Kg` : "",
        paletes: pal ? numBr(pal[1]!) : null,
        valor: prc ? numBr(prc[1]!) : null,
        lotes: lot ? [{ codigo: lot[0].toUpperCase(), quantidade: null }] : [],
      };
      it.produto = it.produto.replace(/\s{2,}/g, " ").trim();
      itens.push(it);
      continue;
    }

    sobra.push(linha);
  }

  if (!clienteNome && !itens.length) return null;
  return {
    clienteNome,
    clienteCnpj: "",
    prazo,
    frete,
    observacao: sobra.join(" ").trim(),
    itens,
  };
}

/** Lê o texto colado. Cada 📍 começa um novo pedido; devolve a lista. */
export function lerPedidosWhatsapp(texto: string): PedidoInformadoForm[] {
  const linhas = String(texto ?? "").split(/\r?\n/);
  // separa em blocos por 📍 (ou um único bloco quando não houver)
  const blocos: string[][] = [];
  let atual: string[] | null = null;
  for (const l of linhas) {
    if (/^\s*📍/u.test(l)) {
      atual = [l];
      blocos.push(atual);
    } else {
      if (!atual) {
        atual = [];
        blocos.push(atual);
      }
      atual.push(l);
    }
  }
  return blocos.map((b) => lerBloco(b)).filter((p): p is PedidoInformadoForm => p !== null);
}

export const ITEM_VAZIO = (): ItemPed => ({
  produto: "",
  produtoCodigo: "",
  quantidade: null,
  unidade: "CX",
  embalagem: "",
  paletes: null,
  valor: null,
  lotes: [],
});
