/**
 * Ordem de Carregamento (mesmo documento do Bsoft TMS), gerada a partir da Ordem.
 * Uma página por carga e recebedor: remetente, recebedor, pedidos/produtos com quantidade,
 * peso e paletes, motorista, caminhão e observações (com a paletização calculada).
 */
import type { ItemOrdem, Ordem, Palete } from "./ordens.functions";
import { LOGO_PROPORCAO, LOGO_VILANOVA } from "./logo-vilanova";

const REMETENTE = {
  nome: "VILA NOVA AGROINDUSTRIAL LTDA",
  cnpj: "27.053.643/0001-50",
  ie: "15.552.167-5",
  endereco:
    "FAZ VILA NOVA, MARGEM DIREITA DO RIO ACARA MIRIM, SN - 68680-000 - ZONA RURAL - TOMÉ-AÇU - PA",
  cabecalho1: "FAZ VILA NOVA, MARGEM DIREITA DO RIO ACARA MIRIM, SN - ZONA RURAL",
  cabecalho2: "CEP: 68680-000, TOMÉ-AÇU - PA, IE: 15.552.167-5",
  cabecalho3: "CNPJ: 27.053.643/0001-50, e-mail: DIRETORIA@VILANOVA.CC",
  fone: "(91) 99378-1988",
  unidade: "TOMÉ-AÇU - PA",
};

type Cor = [number, number, number];
const CINZA_BARRA: Cor = [229, 229, 229];
const TINTA: Cor = [25, 25, 25];
const SUAVE: Cor = [110, 110, 110];

const dataBr = (v: string | null | undefined) =>
  v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "";
const n0 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const n3 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const kg = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ------------------------------ Code 128 (B) ------------------------------ */

const C128 = [
  "212222",
  "222122",
  "222221",
  "121223",
  "121322",
  "131222",
  "122213",
  "122312",
  "132212",
  "221213",
  "221312",
  "231212",
  "112232",
  "122132",
  "122231",
  "113222",
  "123122",
  "123221",
  "223211",
  "221132",
  "221231",
  "213212",
  "223112",
  "312131",
  "311222",
  "321122",
  "321221",
  "312212",
  "322112",
  "322211",
  "212123",
  "212321",
  "232121",
  "111323",
  "131123",
  "131321",
  "112313",
  "132113",
  "132311",
  "211313",
  "231113",
  "231311",
  "112133",
  "112331",
  "132131",
  "113123",
  "113321",
  "133121",
  "313121",
  "211331",
  "231131",
  "213113",
  "213311",
  "213131",
  "311123",
  "311321",
  "331121",
  "312113",
  "312311",
  "332111",
  "314111",
  "221411",
  "431111",
  "111224",
  "111422",
  "121124",
  "121421",
  "141122",
  "141221",
  "112214",
  "112412",
  "122114",
  "122411",
  "142112",
  "142211",
  "241211",
  "221114",
  "413111",
  "241112",
  "134111",
  "111242",
  "121142",
  "121241",
  "114212",
  "124112",
  "124211",
  "411212",
  "421112",
  "421211",
  "212141",
  "214121",
  "412121",
  "111143",
  "111341",
  "131141",
  "114113",
  "114311",
  "411113",
  "411311",
  "113141",
  "114131",
  "311141",
  "411131",
  "211412",
  "211214",
  "211232",
  "2331112",
];

/** Larguras das barras (alternando barra/espaço) do texto em Code 128 B. */
function code128(texto: string): number[] {
  const cods = [104, ...[...texto].map((c) => Math.max(0, Math.min(94, c.charCodeAt(0) - 32)))];
  const soma = cods.reduce((s, c, i) => s + c * (i === 0 ? 1 : i), 0);
  cods.push(soma % 103, 106);
  return cods.flatMap((c) => [...C128[c]!].map(Number));
}

/* ------------------------------ agrupamento ------------------------------ */

interface Pagina {
  carga: Ordem["cargas"][number];
  cliente: string;
  itens: ItemOrdem[];
}

function paginas(o: Ordem): Pagina[] {
  const out: Pagina[] = [];
  for (const c of o.cargas) {
    const m = new Map<string, ItemOrdem[]>();
    for (const i of c.itens) {
      const k = i.cliente || "(sem cliente)";
      m.set(k, [...(m.get(k) ?? []), i]);
    }
    for (const [cliente, itens] of [...m].sort((a, b) => a[0].localeCompare(b[0], "pt-BR")))
      out.push({
        carga: c,
        cliente,
        itens: [...itens].sort(
          (a, b) => a.pedidoNumero.localeCompare(b.pedidoNumero) || a.pedidoItem - b.pedidoItem,
        ),
      });
  }
  return out;
}

/** Espécie do volume pela unidade: CX = Caixa, BD = Balde, TON = Granel. */
const especieDe = (i: ItemOrdem, p?: Palete) => {
  if (p?.especie) return p.especie;
  const u = i.unidade.toUpperCase();
  if (u === "CX") return "Caixa";
  if (u === "BD") return "Balde";
  if (u === "TON" || u === "KG") return "Granel";
  return u;
};

/* ------------------------------ PDF ------------------------------ */

export async function gerarOrdemCarregamentoPdf(
  o: Ordem,
  kgItem: (i: ItemOrdem) => number,
  paleteDe: (i: ItemOrdem) => Palete | undefined,
  salvar = true,
  /** desenha dentro de um PDF já aberto (várias ordens num arquivo só) */
  emDoc?: { doc: import("jspdf").jsPDF; novaPagina: boolean },
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = emDoc?.doc ?? new jsPDF({ unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const M = 8;
  const L = W - 2 * M;
  const fim = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const cor = (c: Cor) => doc.setTextColor(c[0], c[1], c[2]);
  const t = o.transporte;
  const emissao = new Date(o.criadoEm);
  const emissaoTxt = `${emissao.toLocaleDateString("pt-BR")} ${emissao.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  const pal = paleteDe;

  const barra = (titulo: string, y: number) => {
    doc.setFillColor(...CINZA_BARRA);
    doc.rect(M, y, L, 4.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    cor(TINTA);
    doc.text(titulo, W / 2, y + 3.3, { align: "center" });
    return y + 4.6;
  };
  /** "Rótulo valor" em sequência numa linha; devolve o x final. */
  const campo = (rot: string, val: string, x: number, y: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    cor(TINTA);
    doc.text(rot, x, y);
    const w = doc.getTextWidth(rot) + 1.2;
    doc.setFont("helvetica", "normal");
    doc.text(val || "", x + w, y);
    return x + w + doc.getTextWidth(val || "");
  };

  const lista = paginas(o);
  lista.forEach((pg, idx) => {
    if (idx || emDoc?.novaPagina) doc.addPage();
    const nro = lista.length > 1 ? `${o.numero}-${idx + 1}` : String(o.numero);

    /* cabeçalho */
    doc.addImage(LOGO_VILANOVA, "JPEG", M, 8, 34, 34 / LOGO_PROPORCAO);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    cor(TINTA);
    doc.text(REMETENTE.nome, 47, 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(REMETENTE.cabecalho1, 47, 15);
    doc.text(`${REMETENTE.cabecalho2} - Fone: ${REMETENTE.fone}`, 47, 18.6);
    doc.text(REMETENTE.cabecalho3, 47, 22.2);
    // código de barras com o número
    const barras = code128(nro);
    const modulos = barras.reduce((s, b) => s + b, 0);
    const bw = Math.min(0.32, 34 / modulos);
    let bx = W - M - modulos * bw;
    barras.forEach((b, k) => {
      if (k % 2 === 0) {
        doc.setFillColor(0, 0, 0);
        doc.rect(bx, 8, b * bw, 13, "F");
      }
      bx += b * bw;
    });
    doc.setFontSize(8);
    doc.text(nro, W - M - (modulos * bw) / 2, 24.5, { align: "center" });

    /* ordem */
    let y = barra("Ordem de Carregamento", 28);
    y += 3.6;
    let x = campo("Emissão", emissaoTxt, M + 1, y);
    x = campo("Prev. Chegada", dataBr(t.prevChegada), x + 3, y);
    x = campo("Prev. Carregamento", dataBr(pg.carga.dataCarregamento ?? o.dataPrevista), x + 3, y);
    x = campo("Unidade", REMETENTE.unidade, Math.max(x + 4, 124), y);
    campo("Nro", nro, Math.max(x + 4, 178), y);
    y += 4;
    campo("Transportadora", o.transportadora, M + 1, y);
    if (pg.carga.descricao) campo("Carga", pg.carga.descricao, 118, y);
    y += 2;

    /* remetente */
    y = barra("Dados Remetente", y);
    y += 3.6;
    campo("Remetente", `${REMETENTE.nome} - ${REMETENTE.cnpj}`, M + 1, y);
    campo("Telefone(s):", REMETENTE.fone, 140, y);
    y += 4;
    campo("Endereço", REMETENTE.endereco, M + 1, y);
    campo("Insc. Est:", REMETENTE.ie, 168, y);
    y += 2;

    /* carregamento */
    y = barra("Dados Carregamento", y);
    y += 3.8;
    const i0 = pg.itens[0]!;
    campo("Recebedor", `${pg.cliente}${i0.clienteCnpj ? ` - ${i0.clienteCnpj}` : ""}`, M + 1, y);
    campo("Telefone(s):", i0.clienteTelefone || "", 140, y);
    y += 4;
    const end = i0.clienteEndereco || [i0.municipio, i0.uf].filter(Boolean).join(" - ");
    const endLinhas = doc.splitTextToSize(end, L - 20) as string[];
    campo("Endereço", endLinhas[0] ?? "", M + 1, y);
    for (const l of endLinhas.slice(1)) {
      y += 3.4;
      doc.text(l, M + 15, y);
    }
    y += 1.6;

    const linhas = pg.itens.map((i) => {
      const p = pal(i);
      const plts = p ? i.quantidade / p.unidadesPorPalete : null;
      return {
        i,
        p,
        plts,
        peso: kgItem(i),
      };
    });
    const totPeso = linhas.reduce((s, l) => s + l.peso, 0);
    const totPlt = linhas.reduce((s, l) => s + (l.plts ?? 0), 0);
    const temPlt = linhas.some((l) => l.plts != null);
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [
        ["Pedido", "Código", "Produto", "Espécie", "Qtde", "Peso (kg)", "Paletes", "Cidade/UF"],
      ],
      body: [
        ...linhas.map((l) => [
          l.i.pedidoNumero,
          l.i.produtoCodigo || "—",
          l.i.produto,
          especieDe(l.i, l.p),
          `${n3(l.i.quantidade)} ${l.i.unidade}`,
          kg(l.peso),
          l.plts == null ? "—" : n3(Math.round(l.plts * 100) / 100),
          [l.i.municipio, l.i.uf].filter(Boolean).join(" / "),
        ]),
        [
          { content: "Total", colSpan: 5, styles: { fontStyle: "bold", halign: "center" } },
          { content: kg(totPeso), styles: { fontStyle: "bold" } },
          {
            content: temPlt ? n3(Math.round(totPlt * 100) / 100) : "—",
            styles: { fontStyle: "bold" },
          },
          "",
        ],
      ],
      theme: "plain",
      styles: {
        fontSize: 7.5,
        cellPadding: 1.1,
        textColor: TINTA,
        lineColor: [225, 225, 225],
        lineWidth: 0.1,
      },
      headStyles: { fillColor: CINZA_BARRA, fontStyle: "bold", halign: "center" },
      columnStyles: {
        0: { cellWidth: 16, halign: "center" },
        1: { cellWidth: 17, halign: "center" },
        3: { cellWidth: 15, halign: "center" },
        4: { cellWidth: 24, halign: "right" },
        5: { cellWidth: 20, halign: "right" },
        6: { cellWidth: 14, halign: "right" },
        7: { cellWidth: 32 },
      },
    });
    y = fim() + 3;

    /* motorista */
    y = barra("Dados Motorista", y);
    y += 3.8;
    campo("Motorista", [t.motoristaCpf, t.motoristaNome].filter(Boolean).join(" - "), M + 1, y);
    campo("RG", t.motoristaRg, 92, y);
    campo("CNH", t.motoristaCnh, 128, y);
    campo("Fone", t.motoristaFone, 165, y);
    y += 2;

    /* caminhão */
    y = barra("Dados Caminhão", y);
    y += 3.8;
    campo(
      "Proprietário",
      [t.proprietarioNome, t.proprietarioCnpj].filter(Boolean).join(" - "),
      M + 1,
      y,
    );
    campo("RNTRC", t.rntrc, 160, y);
    y += 4;
    campo("1ª Placa", t.placa1, M + 1, y);
    campo("2ª Placa", t.placa2, 62, y);
    campo("3ª Placa", t.placa3, 112, y);
    campo("Cidade Cav.", t.veiculoCidade, 150, y);
    y += 2;

    /* observações */
    y = barra("Observações", y);
    y += 3.8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    cor(TINTA);
    const obs: string[] = [];
    for (const l of linhas) {
      if (!l.p || l.plts == null) continue;
      // só cargas paletizadas (gorduras com regra de paletização):
      // "384 BD - GORDURA VEGETAL;PALMISTE PURIPALMA;BALDE 14,5KG - 8 PALLETS"
      const inteiros = Math.floor(l.plts + 1e-9);
      const sobra = Math.round((l.i.quantidade - inteiros * l.p.unidadesPorPalete) * 1000) / 1000;
      obs.push(
        `${n3(l.i.quantidade)} ${l.i.unidade} - ${l.i.produto} - ${n0(inteiros)} PALLET${inteiros === 1 ? "" : "S"}` +
          (sobra > 0 ? ` + ${n3(sobra)} ${l.i.unidade} AVULSOS` : ""),
      );
    }
    if (o.observacao) obs.push(...o.observacao.split(/\r?\n/));
    for (const l of obs) {
      for (const parte of doc.splitTextToSize(l, L - 2) as string[]) {
        doc.text(parte, M + 1, y);
        y += 3.4;
      }
    }

    /* assinaturas */
    y = Math.max(y + 14, 150);
    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(0.2);
    [
      ["Expedição Vila Nova", M + 10],
      ["Motorista", W / 2 + 10],
    ].forEach(([rot, xx]) => {
      doc.line(xx as number, y, (xx as number) + 75, y);
      doc.setFontSize(7.5);
      cor(SUAVE);
      doc.text(rot as string, (xx as number) + 37.5, y + 3.6, { align: "center" });
    });

    /* rodapé */
    doc.setDrawColor(60, 60, 60);
    doc.line(M, y + 12, W - M, y + 12);
    doc.setFontSize(6.5);
    cor(SUAVE);
    doc.text(`Página ${idx + 1} de ${lista.length}`, M + 25, y + 15.5);
    doc.text(`Ordem de carregamento #${o.numero} · Portal Comercial WK`, W / 2, y + 15.5, {
      align: "center",
    });
  });

  if (emDoc) return new ArrayBuffer(0);
  const buf = doc.output("arraybuffer");
  if (salvar) doc.save(`ordem-carregamento-${o.numero}.pdf`);
  return buf;
}

/** Várias ordens num PDF só (ex.: todas as ordens de um veículo da Cadência). */
export async function gerarOrdensCarregamentoPdf(
  ordens: Ordem[],
  kgItem: (i: ItemOrdem) => number,
  paleteDe: (i: ItemOrdem) => Palete | undefined,
  arquivo: string,
): Promise<void> {
  if (!ordens.length) return;
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  for (const [i, o] of ordens.entries())
    await gerarOrdemCarregamentoPdf(o, kgItem, paleteDe, false, { doc, novaPagina: i > 0 });
  doc.save(arquivo);
}
