/**
 * PDF da Ordem de carregamento (gerado no navegador).
 * Cabeçalho com número e situação, dados da transportadora, cargas por Cliente → Pedido,
 * resumo por produto e campos de assinatura.
 */
import type { ItemOrdem, Ordem } from "./ordens.functions";

type Cor = [number, number, number];
const VERDE: Cor = [31, 107, 53];
const VERDE_ESC: Cor = [22, 78, 39];
const VERDE_CLARO: Cor = [236, 244, 238];
const AMBAR: Cor = [232, 163, 61];
const TINTA: Cor = [30, 42, 36];
const CINZA: Cor = [110, 120, 115];
const LINHA: Cor = [214, 224, 217];

const n3 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const t2 = (v: number) =>
  `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`;
const dataBr = (v: string | null | undefined) =>
  v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "-";

const STATUS: Record<string, { txt: string; cor: Cor }> = {
  aberta: { txt: "ABERTA", cor: AMBAR },
  carregada: { txt: "CARREGADA", cor: VERDE },
  cancelada: { txt: "CANCELADA", cor: [179, 38, 30] },
};

function porUnidade(itens: { unidade: string; quantidade: number }[]) {
  const m = new Map<string, number>();
  for (const i of itens) m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + i.quantidade);
  return [...m].map(([u, v]) => `${n3(v)} ${u}`).join("  +  ");
}

function clientes(itens: ItemOrdem[]) {
  const m = new Map<string, { cliente: string; destino: string; itens: ItemOrdem[] }>();
  for (const i of itens) {
    const k = i.cliente || "(sem cliente)";
    const c = m.get(k) ?? {
      cliente: k,
      destino: [i.municipio, i.uf].filter(Boolean).join(" / "),
      itens: [],
    };
    c.itens.push(i);
    m.set(k, c);
  }
  return [...m.values()]
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"))
    .map((c) => ({
      ...c,
      itens: [...c.itens].sort(
        (a, b) => a.pedidoNumero.localeCompare(b.pedidoNumero) || a.pedidoItem - b.pedidoItem,
      ),
    }));
}

export async function gerarPdfAutorizacao(
  o: Ordem,
  toneladasItem: (i: ItemOrdem) => number,
  salvar = true,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 14;
  const todos = o.cargas.flatMap((c) => c.itens);
  const tTotal = todos.reduce((s, i) => s + toneladasItem(i), 0);
  const fim = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const cor = (c: Cor) => doc.setTextColor(c[0], c[1], c[2]);
  const preenche = (c: Cor) => doc.setFillColor(c[0], c[1], c[2]);
  const traco = (c: Cor) => doc.setDrawColor(c[0], c[1], c[2]);

  /* ------------------------------ cabeçalho ------------------------------ */
  preenche(VERDE);
  doc.rect(0, 0, W, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  cor(VERDE);
  doc.text("VILA NOVA AGROINDUSTRIAL LTDA", M, 14);
  doc.setFontSize(19);
  cor(TINTA);
  doc.text("Resumo da ordem de carregamento", M, 23);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  cor(CINZA);
  doc.text(
    `Emitida em ${new Date(o.criadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}${
      o.criadoPorEmail ? `  ·  por ${o.criadoPorEmail}` : ""
    }`,
    M,
    29,
  );

  // número + situação (caixa à direita)
  const bw = 52;
  const bx = W - M - bw;
  preenche(VERDE_CLARO);
  traco(LINHA);
  doc.roundedRect(bx, 9, bw, 22, 2, 2, "FD");
  doc.setFontSize(7.5);
  cor(CINZA);
  doc.text("Nº DA AUTORIZAÇÃO", bx + bw / 2, 14.5, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  cor(VERDE_ESC);
  doc.text(String(o.numero).padStart(6, "0"), bx + bw / 2, 23, { align: "center" });
  const st = STATUS[o.status] ?? STATUS["aberta"]!;
  preenche(st.cor);
  doc.roundedRect(bx + 11, 25.5, bw - 22, 4.6, 2.3, 2.3, "F");
  doc.setFontSize(7);
  doc.setTextColor(255, 255, 255);
  doc.text(st.txt, bx + bw / 2, 28.7, { align: "center" });

  traco(LINHA);
  doc.setLineWidth(0.3);
  doc.line(M, 35, W - M, 35);

  /* ------------------------------ dados principais ------------------------------ */
  let y = 40;
  const campos: [string, string][] = [
    ["TRANSPORTADORA", o.transportadora],
    ["DATA PREVISTA", dataBr(o.dataPrevista)],
    ["CARGAS", String(o.cargas.length)],
    ["TONELADAS PREVISTAS", t2(tTotal)],
  ];
  const larguras = [0.44, 0.2, 0.12, 0.24].map((f) => f * (W - 2 * M));
  let x = M;
  campos.forEach(([rot, val], k) => {
    const w = larguras[k]! - (k < 3 ? 3 : 0);
    const destaque = k === 3;
    preenche(destaque ? VERDE : [248, 250, 248]);
    traco(destaque ? VERDE : LINHA);
    doc.roundedRect(x, y, w, 17, 1.8, 1.8, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    destaque ? doc.setTextColor(220, 238, 226) : cor(CINZA);
    doc.text(rot, x + 3, y + 5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(k === 0 ? 9.5 : 12);
    destaque ? doc.setTextColor(255, 255, 255) : cor(TINTA);
    const linhas = doc.splitTextToSize(val || "-", w - 6) as string[];
    doc.text(linhas.slice(0, 2), x + 3, linhas.length > 1 && k === 0 ? y + 9.8 : y + 11.5);
    x += larguras[k]!;
  });
  y += 22;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  cor(CINZA);
  doc.text(`Quantidade total: ${porUnidade(todos)}`, M, y);
  y += 5;

  if (o.observacao) {
    const linhas = doc.splitTextToSize(o.observacao, W - 2 * M - 8) as string[];
    const h = 6 + linhas.length * 4.2;
    preenche([253, 246, 232]);
    traco([243, 217, 174]);
    doc.roundedRect(M, y, W - 2 * M, h, 1.8, 1.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(138, 83, 0);
    doc.text("OBSERVAÇÃO", M + 4, y + 4.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    cor(TINTA);
    doc.text(linhas, M + 4, y + 9);
    y += h + 5;
  } else y += 2;

  /* ------------------------------ cargas ------------------------------ */
  const garanteEspaco = (precisa: number) => {
    if (y + precisa > H - 16) {
      doc.addPage();
      y = 16;
    }
  };

  for (const c of o.cargas) {
    garanteEspaco(30);
    const tCarga = c.itens.reduce((s, i) => s + toneladasItem(i), 0);
    preenche(VERDE);
    doc.roundedRect(M, y, W - 2 * M, 9, 1.5, 1.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(255, 255, 255);
    const titulo = [
      `CARGA ${c.sequencia}`,
      c.descricao,
      c.dataCarregamento ? `carregar em ${dataBr(c.dataCarregamento)}` : "",
    ]
      .filter(Boolean)
      .join("   ·   ");
    doc.text(titulo, M + 4, y + 6);
    doc.text(t2(tCarga), W - M - 4, y + 6, { align: "right" });
    y += 11;

    for (const cl of clientes(c.itens)) {
      const tCli = cl.itens.reduce((s, i) => s + toneladasItem(i), 0);
      let pedidoAnterior = "";
      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M },
        theme: "plain",
        styles: {
          fontSize: 8.5,
          cellPadding: { top: 1.6, bottom: 1.6, left: 2.5, right: 2.5 },
          textColor: TINTA,
          lineColor: LINHA,
        },
        head: [
          [
            {
              content: cl.cliente,
              colSpan: 3,
              styles: { fontStyle: "bold", fontSize: 9.5, textColor: VERDE_ESC },
            },
            {
              content: cl.destino,
              colSpan: 2,
              styles: { halign: "right", textColor: CINZA, fontSize: 8.5 },
            },
          ],
          [
            "Pedido",
            "Item",
            "Produto",
            { content: "Quantidade", styles: { halign: "right" } },
            { content: "Toneladas", styles: { halign: "right" } },
          ],
        ],
        headStyles: { fillColor: VERDE_CLARO, textColor: CINZA, fontSize: 7.2, fontStyle: "bold" },
        body: cl.itens.map((i) => {
          const novo = i.pedidoNumero !== pedidoAnterior;
          pedidoAnterior = i.pedidoNumero;
          return [
            novo ? i.pedidoNumero : "",
            String(i.pedidoItem),
            i.produtoCodigo ? `${i.produtoCodigo} - ${i.produto}` : i.produto,
            `${n3(i.quantidade)} ${i.unidade}`,
            t2(toneladasItem(i)),
          ];
        }),
        foot: [
          [
            { content: `Subtotal do cliente`, colSpan: 3, styles: { textColor: CINZA } },
            { content: porUnidade(cl.itens), styles: { halign: "right" } },
            { content: t2(tCli), styles: { halign: "right" } },
          ],
        ],
        footStyles: { fontStyle: "bold", fillColor: [250, 251, 250], textColor: TINTA },
        columnStyles: {
          0: { cellWidth: 26, fontStyle: "bold" },
          1: { cellWidth: 11, halign: "center", textColor: CINZA },
          3: { cellWidth: 30, halign: "right" },
          4: { cellWidth: 24, halign: "right", fontStyle: "bold" },
        },
        tableLineWidth: 0.25,
        tableLineColor: LINHA,
        didParseCell: (d) => {
          // linha fina entre os pedidos
          if (d.section === "body") {
            const novoPedido = (d.row.raw as string[])[0] !== "" && d.row.index > 0;
            d.cell.styles.lineWidth = { top: novoPedido ? 0.2 : 0, bottom: 0, left: 0, right: 0 };
          }
        },
      });
      y = fim() + 4;
      garanteEspaco(20);
    }
    y += 2;
  }

  /* ------------------------------ resumo por produto ------------------------------ */
  const porProduto = new Map<string, { unidade: string; q: number; t: number }>();
  for (const i of todos) {
    const k = `${i.produto}|${i.unidade}`;
    const p = porProduto.get(k) ?? { unidade: i.unidade, q: 0, t: 0 };
    p.q += i.quantidade;
    p.t += toneladasItem(i);
    porProduto.set(k, p);
  }
  garanteEspaco(25 + porProduto.size * 6);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  cor(VERDE);
  doc.text("RESUMO POR PRODUTO", M, y + 2);
  autoTable(doc, {
    startY: y + 4,
    margin: { left: M, right: M },
    theme: "striped",
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: TINTA },
    headStyles: { fillColor: VERDE, textColor: 255, fontSize: 7.5 },
    alternateRowStyles: { fillColor: [247, 250, 247] },
    head: [
      [
        "Produto",
        { content: "Quantidade", styles: { halign: "right" } },
        { content: "Toneladas", styles: { halign: "right" } },
      ],
    ],
    body: [...porProduto.entries()]
      .sort((a, b) => b[1].t - a[1].t)
      .map(([k, p]) => [k.split("|")[0]!, `${n3(p.q)} ${p.unidade}`, t2(p.t)]),
    foot: [["Total da ordem", porUnidade(todos), t2(tTotal)]],
    footStyles: { fillColor: VERDE_CLARO, textColor: VERDE_ESC, fontStyle: "bold" },
    columnStyles: { 1: { halign: "right", cellWidth: 62 }, 2: { halign: "right", cellWidth: 28 } },
    didParseCell: (d) => {
      if (d.section === "foot" && d.column.index > 0) d.cell.styles.halign = "right";
    },
  });
  y = fim() + 7;

  /* ------------------------------ assinaturas ------------------------------ */
  if (y + 17 > H - 13) {
    doc.addPage();
    y = 20;
  }
  const larg = (W - 2 * M - 12) / 2;
  const assinatura = (x0: number, rotulo: string, sub: string) => {
    traco(TINTA);
    doc.setLineWidth(0.3);
    doc.line(x0, y + 8, x0 + larg, y + 8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    cor(TINTA);
    doc.text((doc.splitTextToSize(rotulo, larg) as string[])[0]!, x0, y + 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    cor(CINZA);
    doc.text(sub, x0, y + 16);
  };
  assinatura(M, "Expedição - Vila Nova Agroindustrial", "Nome / data");
  assinatura(M + larg + 12, `Transportador - ${o.transportadora}`, "Nome / documento / data");

  /* ------------------------------ rodapé ------------------------------ */
  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    traco(LINHA);
    doc.setLineWidth(0.2);
    doc.line(M, H - 11, W - M, H - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    cor(CINZA);
    doc.text(
      `Ordem de carregamento nº ${String(o.numero).padStart(6, "0")}  ·  ${o.transportadora}`,
      M,
      H - 7,
    );
    doc.text(`Página ${p} de ${paginas}`, W - M, H - 7, { align: "right" });
  }

  if (salvar) doc.save(`resumo-ordem-carregamento-${String(o.numero).padStart(6, "0")}.pdf`);
  return doc.output("arraybuffer");
}
