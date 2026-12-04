/**
 * Relatório em PDF do faturamento de granel e gordura no período (gerado no navegador).
 * Resumo, cargas, dias, tipo de produto, clientes por linha, bonificações e devoluções.
 * Frete (CT-e) ainda não entra.
 */
import type { VendaLinha } from "./faturamento.functions";

/** Linha da tela Faturamento já com o rateio das devoluções. */
export interface LinhaRelatorio extends VendaLinha {
  devolvida: boolean;
  nfsDevolucao: string;
  devolucao: number;
  toneladas: number;
  receitaLiquida: number;
  unidades: number;
}

const VERDE: [number, number, number] = [31, 107, 53];
const VERDE_CLARO: [number, number, number] = [234, 243, 236];
const CINZA: [number, number, number] = [95, 107, 102];

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const brl0 = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const n0 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const n2 = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (v: string | null) =>
  v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "";
const semana = (v: string) =>
  ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(`${v}T12:00:00`).getDay()];
const pct = (a: number, b: number) =>
  b ? `${(a / b).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })}` : "-";

/** Carga = mesma data e mesmo veículo (placas); sem placa na nota, cada NF é uma carga. */
const chaveCarga = (l: VendaLinha) => `${l.data}|${l.placas ? l.placas : `NF ${l.nf}`}`;

interface Soma {
  cargas: Set<string>;
  nfs: Set<number>;
  dias: Set<string>;
  clientes: Set<string>;
  kg: number;
  t: number;
  un: number;
  bruta: number;
  dev: number;
  liq: number;
  produtos: Set<string>;
  codigos: Set<string>;
  uf: string;
  municipio: string;
}
const novaSoma = (): Soma => ({
  cargas: new Set(),
  nfs: new Set(),
  dias: new Set(),
  clientes: new Set(),
  kg: 0,
  t: 0,
  un: 0,
  bruta: 0,
  dev: 0,
  liq: 0,
  produtos: new Set(),
  codigos: new Set(),
  uf: "",
  municipio: "",
});
function somar(m: Map<string, Soma>, k: string, l: LinhaRelatorio) {
  const s = m.get(k) ?? novaSoma();
  s.cargas.add(chaveCarga(l));
  if (l.nf) s.nfs.add(l.nf);
  if (l.data) s.dias.add(l.data);
  s.clientes.add(l.clienteCodigo || l.cliente);
  s.kg += l.kg;
  s.t += l.toneladas;
  s.un += l.unidades;
  s.bruta += l.valor;
  s.dev += l.devolucao;
  s.liq += l.receitaLiquida;
  s.produtos.add(l.resumo);
  if (l.codigo) s.codigos.add(l.codigo);
  s.uf = s.uf || l.uf;
  s.municipio = s.municipio || l.municipio;
  m.set(k, s);
  return s;
}

export async function gerarRelatorioPdf(opts: {
  inicio: string;
  fim: string;
  linhas: LinhaRelatorio[];
  bonificacoes: VendaLinha[];
  /** false = só devolve o PDF (testes) */
  salvar?: boolean;
}): Promise<ArrayBuffer> {
  const [{ jsPDF }, { default: autoTable }, { IMAGENS_PRODUTO }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    import("./produto-imagens"),
  ]);
  const { inicio, fim, linhas, bonificacoes } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const M = 12;
  let y = 0;

  /* ------------------------------ cabeçalho ------------------------------ */
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, W, 26, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Relatório de Faturamento - Granel e Gordura", M, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Período: ${dataBr(inicio)} a ${dataBr(fim)}`, M, 18);
  doc.setFontSize(8);
  doc.text(
    `Vila Nova Agroindustrial · gerado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`,
    M,
    23,
  );
  doc.setTextColor(0, 0, 0);
  y = 32;

  const titulo = (t: string, sub?: string) => {
    if (y > 260) {
      doc.addPage();
      y = 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...VERDE);
    doc.text(t, M, y);
    doc.setTextColor(0, 0, 0);
    y += 1.5;
    doc.setDrawColor(...VERDE);
    doc.setLineWidth(0.4);
    doc.line(M, y, W - M, y);
    y += 4;
    if (sub) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...CINZA);
      doc.text(sub, M, y);
      doc.setTextColor(0, 0, 0);
      y += 4;
    }
  };
  const estilo = {
    theme: "grid" as const,
    styles: {
      fontSize: 7.5,
      cellPadding: 1.4,
      lineColor: [220, 228, 222] as [number, number, number],
    },
    headStyles: { fillColor: VERDE, textColor: 255, fontStyle: "bold" as const, fontSize: 7.5 },
    footStyles: { fillColor: VERDE_CLARO, textColor: 20, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [248, 250, 248] as [number, number, number] },
    margin: { left: M, right: M },
    // totais (rodapé da tabela) alinhados à direita como os números das colunas
    didParseCell: (d: {
      section: string;
      cell: { text: string[]; styles: { halign: string } };
    }) => {
      if (
        d.section === "foot" &&
        /^[\d.,R$\s-]+$/.test(d.cell.text.join("")) &&
        d.cell.text.join("").trim()
      )
        d.cell.styles.halign = "right";
    },
  };
  const depois = () => {
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  };

  /* ------------------------------ 1. resumo ------------------------------ */
  const porGrupo = new Map<string, Soma>();
  const total = novaSoma();
  const totalMap = new Map<string, Soma>([["t", total]]);
  for (const l of linhas) {
    somar(porGrupo, l.grupo, l);
    somar(totalMap, "t", l);
  }
  const bon = novaSoma();
  const bonMap = new Map<string, Soma>([["b", bon]]);
  for (const b of bonificacoes)
    somar(bonMap, "b", {
      ...b,
      devolvida: false,
      nfsDevolucao: "",
      devolucao: 0,
      toneladas: b.kg / 1000,
      receitaLiquida: b.valor,
      unidades: b.categoria === "Gordura" ? b.quantidade : 0,
    });

  titulo(
    "1. Resumo do período",
    "Carga = mesma data e mesmo veículo (placas da nota); sem placa informada, cada NF conta como uma carga.",
  );
  const linhaResumo = (nome: string, s: Soma, comValor = true) => [
    nome,
    n0(s.cargas.size),
    n0(s.nfs.size),
    n0(s.dias.size),
    n0(s.clientes.size),
    n2(s.t),
    s.un ? n0(s.un) : "-",
    comValor ? brl0(s.bruta) : brl0(s.bruta),
    comValor ? brl0(s.dev) : "-",
    brl0(s.liq),
    s.t ? brl(s.liq / s.t) : "-",
  ];
  const ordemGrupos = ["Granel", "Gordura", "Outros"].filter((g) => porGrupo.has(g));
  autoTable(doc, {
    ...estilo,
    startY: y,
    head: [
      [
        "Linha",
        "Cargas",
        "NFs",
        "Dias",
        "Clientes",
        "Toneladas",
        "Unidades",
        "Receita bruta",
        "Devoluções",
        "Receita líquida",
        "Preço médio/t",
      ],
    ],
    body: [
      ...ordemGrupos.map((g) => linhaResumo(g, porGrupo.get(g)!)),
      ...(bonificacoes.length ? [linhaResumo("Bonificações", bon, false)] : []),
    ],
    foot: [linhaResumo("Total vendido", total)],
    columnStyles: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [i + 1, { halign: "right" as const }]),
    ),
  });
  depois();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const granel = porGrupo.get("Granel");
  const gordura = porGrupo.get("Gordura");
  const frases = [
    `${n0(total.cargas.size)} cargas em ${n0(total.dias.size)} dias de faturamento, ${n0(total.clientes.size)} clientes atendidos.`,
    granel
      ? `Granel: ${n2(granel.t)} t em ${n0(granel.cargas.size)} cargas (média ${n2(granel.t / (granel.cargas.size || 1))} t por carga).`
      : "",
    gordura
      ? `Gordura: ${n0(gordura.un)} unidades (${n2(gordura.t)} t) em ${n0(gordura.cargas.size)} cargas.`
      : "",
    total.dev
      ? `Devoluções: ${brl0(total.dev)} (${pct(total.dev, total.bruta)} da receita bruta).`
      : "Sem devoluções ligadas às vendas do período.",
  ].filter(Boolean);
  for (const f of frases) {
    doc.text(`• ${f}`, M, y);
    y += 4.5;
  }
  y += 3;

  /* ------------------------------ 2. por produto ------------------------------ */
  titulo("2. Por tipo de produto");
  const porProduto = new Map<string, Soma & { grupo: string }>();
  for (const l of linhas) {
    const s = somar(porProduto as Map<string, Soma>, l.resumo, l) as Soma & { grupo: string };
    s.grupo = l.grupo;
  }
  const produtos = [...porProduto.entries()].sort(
    (a, b) =>
      ordemGrupos.indexOf(a[1].grupo) - ordemGrupos.indexOf(b[1].grupo) || b[1].liq - a[1].liq,
  );
  const imagemDe = (s: Soma) =>
    [...s.codigos].map((c) => IMAGENS_PRODUTO[c.replace(/\D/g, "").padStart(8, "0")]).find(Boolean);
  autoTable(doc, {
    ...estilo,
    startY: y,
    head: [
      [
        "",
        "Produto",
        "Linha",
        "Cargas",
        "NFs",
        "Toneladas",
        "Unidades",
        "Receita líquida",
        "Preço médio/t",
      ],
    ],
    body: produtos.map(([nome, s]) => [
      "",
      nome,
      s.grupo,
      n0(s.cargas.size),
      n0(s.nfs.size),
      n2(s.t),
      s.un ? n0(s.un) : "-",
      brl0(s.liq),
      s.t ? brl(s.liq / s.t) : "-",
    ]),
    foot: [
      [
        "",
        "Total",
        "",
        n0(total.cargas.size),
        n0(total.nfs.size),
        n2(total.t),
        total.un ? n0(total.un) : "-",
        brl0(total.liq),
        total.t ? brl(total.liq / total.t) : "-",
      ],
    ],
    styles: { ...estilo.styles, minCellHeight: 11, valign: "middle" },
    columnStyles: {
      0: { cellWidth: 12 },
      1: { fontStyle: "bold" },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { halign: "right" },
      8: { halign: "right" },
    },
    didDrawCell: (d) => {
      if (d.section !== "body" || d.column.index !== 0) return;
      const s = produtos[d.row.index]?.[1];
      const img = s ? imagemDe(s) : undefined;
      if (!img) return;
      const lado = Math.min(d.cell.height - 1.5, 10);
      try {
        doc.addImage(
          img,
          "JPEG",
          d.cell.x + (d.cell.width - lado) / 2,
          d.cell.y + (d.cell.height - lado) / 2,
          lado,
          lado,
        );
      } catch {
        /* imagem inválida: segue sem ela */
      }
    },
  });
  depois();

  /* ------------------------------ 3. por dia ------------------------------ */
  titulo("3. Faturamento por dia");
  const porDia = new Map<string, { granel: Soma; gordura: Soma; outros: Soma; total: Soma }>();
  for (const l of linhas) {
    if (!l.data) continue;
    const d = porDia.get(l.data) ?? {
      granel: novaSoma(),
      gordura: novaSoma(),
      outros: novaSoma(),
      total: novaSoma(),
    };
    const alvo = l.grupo === "Granel" ? "granel" : l.grupo === "Gordura" ? "gordura" : "outros";
    somar(new Map([["x", d[alvo]]]), "x", l);
    somar(new Map([["x", d.total]]), "x", l);
    porDia.set(l.data, d);
  }
  const dias = [...porDia.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  autoTable(doc, {
    ...estilo,
    startY: y,
    head: [
      [
        "Data",
        "Cargas granel",
        "Toneladas granel",
        "Cargas gordura",
        "Unidades gordura",
        "Toneladas gordura",
        "Clientes",
        "Receita líquida",
      ],
    ],
    body: dias.map(([d, s]) => [
      `${dataBr(d)} (${semana(d)})`,
      s.granel.cargas.size ? n0(s.granel.cargas.size) : "-",
      s.granel.t ? n2(s.granel.t) : "-",
      s.gordura.cargas.size ? n0(s.gordura.cargas.size) : "-",
      s.gordura.un ? n0(s.gordura.un) : "-",
      s.gordura.t ? n2(s.gordura.t) : "-",
      n0(s.total.clientes.size),
      brl0(s.total.liq),
    ]),
    foot: [
      [
        `${n0(dias.length)} dias`,
        n0(granel?.cargas.size ?? 0),
        n2(granel?.t ?? 0),
        n0(gordura?.cargas.size ?? 0),
        n0(gordura?.un ?? 0),
        n2(gordura?.t ?? 0),
        n0(total.clientes.size),
        brl0(total.liq),
      ],
    ],
    columnStyles: Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [i + 1, { halign: "right" as const }]),
    ),
  });
  depois();

  /* ------------------------------ 4 e 5. clientes ------------------------------ */
  const clientesDe = (grupo: string) => {
    const m = new Map<string, Soma>();
    for (const l of linhas) if (l.grupo === grupo) somar(m, l.cliente || l.clienteCodigo, l);
    return [...m.entries()].sort((a, b) => b[1].liq - a[1].liq);
  };
  const tabelaClientes = (n: string, grupo: string, comUnidades: boolean) => {
    const lista = clientesDe(grupo);
    if (!lista.length) return;
    titulo(`${n}. Clientes atendidos - ${grupo}`, `${lista.length} clientes`);
    const s = porGrupo.get(grupo)!;
    autoTable(doc, {
      ...estilo,
      startY: y,
      head: [
        [
          "Cliente",
          "Município/UF",
          "Cargas",
          ...(comUnidades ? ["Unidades"] : []),
          "Toneladas",
          "Receita líquida",
          "Produtos",
        ],
      ],
      body: lista.map(([c, x]) => [
        c,
        [x.municipio, x.uf].filter(Boolean).join("/"),
        n0(x.cargas.size),
        ...(comUnidades ? [n0(x.un)] : []),
        n2(x.t),
        brl0(x.liq),
        [...x.produtos].join(", "),
      ]),
      foot: [
        [
          "Total",
          "",
          n0(s.cargas.size),
          ...(comUnidades ? [n0(s.un)] : []),
          n2(s.t),
          brl0(s.liq),
          "",
        ],
      ],
      columnStyles: comUnidades
        ? {
            0: { cellWidth: 52 },
            2: { halign: "right" },
            3: { halign: "right" },
            4: { halign: "right" },
            5: { halign: "right" },
          }
        : {
            0: { cellWidth: 58 },
            2: { halign: "right" },
            3: { halign: "right" },
            4: { halign: "right" },
          },
    });
    depois();
  };
  let secao = 4;
  if (granel) tabelaClientes(String(secao++), "Granel", false);
  if (gordura) tabelaClientes(String(secao++), "Gordura", true);
  if (porGrupo.has("Outros")) tabelaClientes(String(secao++), "Outros", false);

  /* ------------------------------ bonificações ------------------------------ */
  titulo(
    `${secao++}. Bonificações`,
    bonificacoes.length
      ? `${n0(bon.nfs.size)} notas · ${n0(bon.clientes.size)} clientes · ${brl0(bon.bruta)}`
      : "Nenhuma bonificação no período.",
  );
  if (bonificacoes.length) {
    autoTable(doc, {
      ...estilo,
      startY: y,
      head: [["Data", "NF", "Cliente", "UF", "Produto", "Quantidade", "Toneladas", "Valor"]],
      body: [...bonificacoes]
        .sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || (a.nf ?? 0) - (b.nf ?? 0))
        .map((b) => [
          dataBr(b.data),
          String(b.nf ?? ""),
          b.cliente,
          b.uf,
          b.resumo === "OUTROS" ? b.produto : b.resumo,
          `${n2(b.quantidade)} ${b.unidade}`.trim(),
          n2(b.kg / 1000),
          brl(b.valor),
        ]),
      foot: [["", "", "", "", "Total", "", n2(bon.kg / 1000), brl(bon.bruta)]],
      columnStyles: { 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } },
    });
    depois();
  }

  /* ------------------------------ devoluções ------------------------------ */
  const devs = new Map<
    number,
    {
      data: string | null;
      cliente: string;
      nfs: string;
      venda: number;
      dev: number;
      grupo: Set<string>;
    }
  >();
  for (const l of linhas) {
    if (!l.devolvida || !l.nf) continue;
    const d = devs.get(l.nf) ?? {
      data: l.data,
      cliente: l.cliente,
      nfs: l.nfsDevolucao,
      venda: 0,
      dev: 0,
      grupo: new Set<string>(),
    };
    d.venda += l.valor;
    d.dev += l.devolucao;
    d.grupo.add(l.grupo);
    devs.set(l.nf, d);
  }
  titulo(
    `${secao++}. Devoluções das vendas do período`,
    devs.size
      ? `${devs.size} notas de venda com devolução · ${brl0(total.dev)}`
      : "Nenhuma devolução.",
  );
  if (devs.size) {
    autoTable(doc, {
      ...estilo,
      startY: y,
      head: [
        [
          "NF venda",
          "Data",
          "Cliente",
          "Linha",
          "NF devolução",
          "Valor da venda",
          "Valor devolvido",
        ],
      ],
      body: [...devs.entries()]
        .sort((a, b) => (a[1].data ?? "").localeCompare(b[1].data ?? ""))
        .map(([nf, d]) => [
          String(nf),
          dataBr(d.data),
          d.cliente,
          [...d.grupo].join(", "),
          d.nfs,
          brl(d.venda),
          brl(d.dev),
        ]),
      columnStyles: { 5: { halign: "right" }, 6: { halign: "right" } },
    });
    depois();
  }

  /* ------------------------------ rodapé ------------------------------ */
  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...CINZA);
    const h = doc.internal.pageSize.getHeight();
    doc.text(
      "Fonte: WK Radar (somente consulta) · vendas CFOP 5.101-5.105, 5.116, 6.101, 6.102 · frete (CT-e) ainda não incluído",
      M,
      h - 6,
    );
    doc.text(`Página ${p} de ${paginas}`, W - M, h - 6, { align: "right" });
  }
  if (opts.salvar !== false) doc.save(`relatorio-faturamento_${inicio}_${fim}.pdf`);
  return doc.output("arraybuffer");
}
