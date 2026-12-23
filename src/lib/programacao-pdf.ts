/**
 * PDF gerencial da Programação de carregamento do mês (gerado no navegador).
 * Só o que está programado no mês: resumo, semanas, produtos, transportadoras, clientes
 * e a programação dia a dia. Canceladas ficam de fora.
 */
import type { Carga, Situacao } from "./programacao.functions";
import { LOGO_PROPORCAO, LOGO_VILANOVA } from "./logo-vilanova";

/** Destino da remessa (pedido entregue a outro cliente), por id do pedido. */
export interface RemessaPdf {
  destinatarioNome: string;
  destinatarioMunicipio: string;
  destinatarioUf: string;
}

type RGB = [number, number, number];
const VERDE: RGB = [31, 107, 53];
const VERDE_CLARO: RGB = [234, 243, 236];
const LARANJA: RGB = [231, 77, 15];
const CINZA: RGB = [95, 107, 102];

const SITUACAO: Record<Situacao, string> = {
  programado: "Programado",
  patio: "No pátio",
  carregado: "Carregado",
  nao_carregado: "Não carregado",
  reprogramado: "Reprogramado",
  suspenso: "Suspenso",
  cancelado: "Cancelado",
};
const COR_SIT: Partial<Record<Situacao, RGB>> = {
  carregado: [31, 107, 53],
  patio: [138, 83, 0],
  nao_carregado: [179, 38, 30],
  reprogramado: [31, 78, 140],
  suspenso: [109, 74, 160],
};

const n0 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const n1 = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (v: string | null) =>
  v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "";
const diaMes = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}`;
const SEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const semana = (v: string) => SEM[new Date(`${v}T12:00:00`).getDay()] ?? "";
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

interface Soma {
  cargas: number;
  t: number;
  carregadas: number;
  tCarregadas: number;
  suspensas: number;
  qtd: Map<string, number>; // gordura: quantidade por unidade
}
const nova = (): Soma => ({
  cargas: 0,
  t: 0,
  carregadas: 0,
  tCarregadas: 0,
  suspensas: 0,
  qtd: new Map(),
});
function somar(m: Map<string, Soma>, k: string, c: Carga) {
  const s = m.get(k) ?? nova();
  s.cargas += 1;
  s.t += c.toneladas;
  if (c.situacao === "carregado") {
    s.carregadas += 1;
    s.tCarregadas += c.toneladas;
  }
  if (c.situacao === "suspenso") s.suspensas += 1;
  if (c.quantidade && c.unidade) s.qtd.set(c.unidade, (s.qtd.get(c.unidade) ?? 0) + c.quantidade);
  m.set(k, s);
}
const textoQtd = (s: Soma) => [...s.qtd].map(([u, v]) => `${n0(v)} ${u}`).join(" · ");

/** Semanas do mês (segunda a domingo), cortadas no início e no fim do mês. */
function semanasDoMes(mes: string) {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(y!, m!, 0).getDate();
  const out: { ini: string; fim: string }[] = [];
  let ini = 1;
  while (ini <= ultimo) {
    const d = new Date(y!, m! - 1, ini);
    const dow = (d.getDay() + 6) % 7; // segunda = 0
    const fim = Math.min(ultimo, ini + (6 - dow));
    const f = (n: number) => `${mes}-${String(n).padStart(2, "0")}`;
    out.push({ ini: f(ini), fim: f(fim) });
    ini = fim + 1;
  }
  return out;
}

export async function gerarProgramacaoPdf(opts: {
  mes: string; // yyyy-mm
  nomeMes: string; // "dezembro de 2026"
  categoria: "Granel" | "Gordura";
  local?: string;
  cargas: Carga[];
  remessas: Record<string, RemessaPdf>;
  /** filtros aplicados na tela (texto livre para o cabeçalho) */
  filtros?: string;
  salvar?: boolean;
}): Promise<ArrayBuffer> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const { mes, nomeMes, categoria } = opts;
  const gordura = categoria === "Gordura";
  // só o que está programado no mês (canceladas fora)
  const cargas = opts.cargas
    .filter((c) => c.situacao !== "cancelado" && c.dataCarregamento.startsWith(mes))
    // "Reprogramado" é controle interno: no PDF sai como programado
    .map((c): Carga => (c.situacao === "reprogramado" ? { ...c, situacao: "programado" } : c))
    .sort(
      (a, b) =>
        a.dataCarregamento.localeCompare(b.dataCarregamento) ||
        a.produto.localeCompare(b.produto) ||
        a.cliente.localeCompare(b.cliente),
    );

  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  let y = 0;

  /* ------------------------------ cabeçalho ------------------------------ */
  const titulo = `Programação de carregamento · ${opts.local ? `${opts.local} · ` : ""}${categoria}`;
  const mesTitulo = nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1);
  doc.setFillColor(...VERDE);
  doc.rect(0, 0, W, 24, "F");
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(M, 5, 44, 44 / LOGO_PROPORCAO + 3, 2, 2, "F");
  doc.addImage(LOGO_VILANOVA, "JPEG", M + 2, 6.5, 40, 40 / LOGO_PROPORCAO);
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(titulo, M + 50, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.text(`${mesTitulo}${opts.filtros ? ` · ${opts.filtros}` : ""}`, M + 50, 17.5);
  doc.setFontSize(8);
  doc.text(
    `Vila Nova Agroindustrial · gerado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`,
    W - M,
    17.5,
    { align: "right" },
  );
  doc.setTextColor(0, 0, 0);
  y = 31;

  const secao = (t: string, sub?: string) => {
    if (y > H - 40) {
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
  /** cabeçalho e total acompanham o alinhamento à direita das colunas numéricas */
  const alinhar = (d: {
    section: string;
    column: { index: number };
    cell: { styles: { halign: string } };
    table: unknown;
  }) => {
    const cs = (d.table as { styles?: { columnStyles?: Record<number, { halign?: string }> } })
      .styles?.columnStyles?.[d.column.index];
    if ((d.section === "head" || d.section === "foot") && cs?.halign === "right")
      d.cell.styles.halign = "right";
  };
  const estilo = {
    theme: "grid" as const,
    styles: {
      fontSize: 8,
      cellPadding: 1.5,
      lineColor: [220, 228, 222] as RGB,
      valign: "middle" as const,
    },
    headStyles: { fillColor: VERDE, textColor: 255, fontStyle: "bold" as const, fontSize: 8 },
    footStyles: { fillColor: VERDE_CLARO, textColor: 20, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [248, 250, 248] as RGB },
    margin: { left: M, right: M },
    didParseCell: alinhar as never,
  };
  const depois = () => {
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  };

  if (!cargas.length) {
    doc.setFontSize(11);
    doc.text("Nenhuma carga programada neste mês.", M, y + 6);
  } else {
    /* ------------------------------ 1. indicadores ------------------------------ */
    const total = nova();
    const tot = new Map([["t", total]]);
    cargas.forEach((c) => somar(tot, "t", c));
    const aCarregar = cargas.filter((c) => c.situacao !== "carregado" && c.situacao !== "suspenso");
    const tACarregar = aCarregar.reduce((s, c) => s + c.toneladas, 0);
    const clientes = new Set(cargas.map((c) => c.clienteCodigo || c.cliente)).size;
    const diasComCarga = new Set(cargas.map((c) => c.dataCarregamento)).size;

    const cards: [string, string, string][] = [
      ["Cargas no mês", n0(total.cargas), `${diasComCarga} dias com carregamento`],
      [
        "Toneladas",
        `${n1(total.t)} t`,
        gordura && total.qtd.size
          ? textoQtd(total)
          : `média ${n1(total.t / total.cargas)} t por carga`,
      ],
      [
        "Carregadas",
        `${n0(total.carregadas)} · ${n1(total.tCarregadas)} t`,
        `${pct(total.tCarregadas, total.t)} das toneladas`,
      ],
      [
        "A carregar",
        `${n0(aCarregar.length)} · ${n1(tACarregar)} t`,
        `${pct(tACarregar, total.t)} das toneladas`,
      ],
      [
        "Suspensas",
        n0(total.suspensas),
        total.suspensas ? "cliente suspendeu o recebimento" : "nenhuma suspensão",
      ],
      ["Clientes", n0(clientes), "atendidos no mês"],
    ];
    const gap = 3;
    const cw = (W - 2 * M - gap * (cards.length - 1)) / cards.length;
    cards.forEach(([rot, val, sub], i) => {
      const x = M + i * (cw + gap);
      doc.setFillColor(...VERDE_CLARO);
      doc.setDrawColor(200, 222, 205);
      doc.roundedRect(x, y, cw, 21, 2, 2, "FD");
      doc.setFillColor(...(i === 3 ? LARANJA : VERDE));
      doc.rect(x, y + 2, 1.2, 17, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...CINZA);
      doc.text(rot.toUpperCase(), x + 4, y + 5.5);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(20, 20, 20);
      doc.text(val, x + 4, y + 12.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...CINZA);
      doc.text(doc.splitTextToSize(sub, cw - 6)[0] ?? "", x + 4, y + 17.5);
    });
    doc.setTextColor(0, 0, 0);
    y += 28;

    /* ------------------------------ 2. semanas (gráfico) + situação ------------------------------ */
    const semanas = semanasDoMes(mes).map((s) => {
      const l = cargas.filter((c) => c.dataCarregamento >= s.ini && c.dataCarregamento <= s.fim);
      return {
        ...s,
        cargas: l.length,
        t: l.reduce((a, c) => a + c.toneladas, 0),
        tCarr: l.filter((c) => c.situacao === "carregado").reduce((a, c) => a + c.toneladas, 0),
      };
    });
    const larg = (W - 2 * M - 8) / 2;
    secao(
      "Programação por semana",
      "Toneladas programadas em cada semana do mês (verde escuro = já carregado)",
    );
    const gx = M;
    const gy = y;
    const gh = 44;
    const maxT = Math.max(1, ...semanas.map((s) => s.t));
    const bw = Math.min(22, (larg - 10) / semanas.length - 4);
    semanas.forEach((s, i) => {
      const x = gx + 6 + i * ((larg - 10) / semanas.length);
      const h = (s.t / maxT) * (gh - 14);
      const hc = (s.tCarr / maxT) * (gh - 14);
      doc.setFillColor(198, 224, 203);
      doc.rect(x, gy + gh - 8 - h, bw, h, "F");
      doc.setFillColor(...VERDE);
      doc.rect(x, gy + gh - 8 - hc, bw, hc, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(20, 20, 20);
      if (s.t) doc.text(`${n0(s.t)} t`, x + bw / 2, gy + gh - 9.5 - h, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...CINZA);
      doc.text(`${diaMes(s.ini)}–${diaMes(s.fim)}`, x + bw / 2, gy + gh - 4, { align: "center" });
      doc.text(`${s.cargas} carga${s.cargas === 1 ? "" : "s"}`, x + bw / 2, gy + gh, {
        align: "center",
      });
    });
    doc.setDrawColor(200, 210, 204);
    doc.line(gx + 2, gy + gh - 8, gx + larg, gy + gh - 8);

    // situação, ao lado do gráfico
    const porSit = new Map<string, Soma>();
    cargas.forEach((c) => somar(porSit, c.situacao, c));
    autoTable(doc, {
      ...estilo,
      startY: gy - 8,
      margin: { left: M + larg + 8, right: M },
      head: [["Situação", "Cargas", "Toneladas", "% t"]],
      body: [...porSit]
        .sort((a, b) => b[1].t - a[1].t)
        .map(([k, s]) => [SITUACAO[k as Situacao] ?? k, n0(s.cargas), n2(s.t), pct(s.t, total.t)]),
      foot: [["Total", n0(total.cargas), n2(total.t), "100%"]],
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
    });
    const fimSit = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    y = Math.max(gy + gh + 6, fimSit + 7);

    /* ------------------------------ 3. produto e transportadora ------------------------------ */
    const porProd = new Map<string, Soma>();
    const porTransp = new Map<string, Soma>();
    cargas.forEach((c) => {
      somar(porProd, c.produto || "(sem produto)", c);
      somar(porTransp, c.transportadora || "(a definir)", c);
    });
    secao("Por produto e por transportadora");
    const yIni = y;
    autoTable(doc, {
      ...estilo,
      startY: yIni,
      margin: { left: M, right: M + larg + 8 },
      head: [
        gordura
          ? ["Produto", "Cargas", "Quantidade", "Toneladas", "% t"]
          : ["Produto", "Cargas", "Toneladas", "Carregadas (t)", "% t"],
      ],
      body: [...porProd]
        .sort((a, b) => b[1].t - a[1].t)
        .map(([k, s]) =>
          gordura
            ? [k, n0(s.cargas), textoQtd(s), n2(s.t), pct(s.t, total.t)]
            : [k, n0(s.cargas), n2(s.t), n2(s.tCarregadas), pct(s.t, total.t)],
        ),
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
      },
    });
    const fimProd = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    autoTable(doc, {
      ...estilo,
      startY: yIni,
      margin: { left: M + larg + 8, right: M },
      head: [["Transportadora", "Cargas", "Toneladas", "Carregadas"]],
      body: [...porTransp]
        .sort((a, b) => b[1].t - a[1].t)
        .map(([k, s]) => [k, n0(s.cargas), n2(s.t), `${s.carregadas} de ${s.cargas}`]),
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
    });
    const fimTr = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    y = Math.max(fimProd, fimTr) + 7;

    /* ------------------------------ 4. clientes ------------------------------ */
    const porCli = new Map<string, Soma>();
    const infoCli = new Map<string, { nome: string; uf: string; remessa: Set<string> }>();
    cargas.forEach((c) => {
      const k = c.clienteCodigo || c.cliente;
      somar(porCli, k, c);
      const i = infoCli.get(k) ?? { nome: c.cliente, uf: c.uf, remessa: new Set<string>() };
      const r = opts.remessas[c.pedidoId];
      if (r) i.remessa.add(r.destinatarioNome);
      infoCli.set(k, i);
    });
    secao(
      "Por cliente",
      "Toneladas programadas no mês por cliente (remessa = entregue a outro cliente)",
    );
    autoTable(doc, {
      ...estilo,
      startY: y,
      head: [["Cliente", "UF", "Remessa para", "Cargas", "Toneladas", "Carregadas (t)", "% t"]],
      body: [...porCli]
        .sort((a, b) => b[1].t - a[1].t)
        .map(([k, s]) => {
          const i = infoCli.get(k)!;
          return [
            i.nome,
            i.uf,
            [...i.remessa].join(", "),
            n0(s.cargas),
            n2(s.t),
            n2(s.tCarregadas),
            pct(s.t, total.t),
          ];
        }),
      foot: [["Total", "", "", n0(total.cargas), n2(total.t), n2(total.tCarregadas), "100%"]],
      columnStyles: {
        0: { cellWidth: 95 },
        1: { cellWidth: 12 },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
      },
    });
    depois();

    /* ------------------------------ 5. dia a dia ------------------------------ */
    doc.addPage();
    y = 16;
    secao("Programação dia a dia", `${n0(total.cargas)} cargas · ${n2(total.t)} t`);
    const linhas: (string | { content: string; colSpan?: number; styles?: object })[][] = [];
    const porDia = new Map<string, Carga[]>();
    cargas.forEach((c) =>
      porDia.set(c.dataCarregamento, [...(porDia.get(c.dataCarregamento) ?? []), c]),
    );
    for (const [dia, l] of porDia) {
      const t = l.reduce((a, c) => a + c.toneladas, 0);
      linhas.push([
        {
          content: `${semana(dia)}, ${dataBr(dia)}  ·  ${l.length} carga${l.length === 1 ? "" : "s"}  ·  ${n2(t)} t`,
          colSpan: gordura ? 10 : 9,
          styles: { fillColor: VERDE_CLARO, fontStyle: "bold", textColor: VERDE },
        },
      ]);
      for (const c of l) {
        const r = opts.remessas[c.pedidoId];
        const cli = r
          ? `${c.cliente}\nRemessa > ${r.destinatarioNome}${r.destinatarioMunicipio || r.destinatarioUf ? ` (${[r.destinatarioMunicipio, r.destinatarioUf].filter(Boolean).join("/")})` : ""}`
          : c.cliente;
        const base = [
          `${diaMes(c.dataCarregamento)} ${semana(c.dataCarregamento)}`,
          c.produto,
          cli,
          c.uf,
          n2(c.toneladas),
        ];
        if (gordura) base.push(c.quantidade ? `${n0(c.quantidade)} ${c.unidade}` : "");
        linhas.push([
          ...base,
          c.transportadora || "(a definir)",
          SITUACAO[c.situacao],
          c.nf || "",
          c.pedidoNumero || "",
          c.dataEntrega ? dataBr(c.dataEntrega) : "",
        ]);
      }
    }
    autoTable(doc, {
      ...estilo,
      startY: y,
      head: [
        [
          "Data",
          "Produto",
          "Cliente",
          "UF",
          "Carga (t)",
          ...(gordura ? ["Qtde"] : []),
          "Transportadora",
          "Situação",
          "NF",
          "Pedido",
          "Entrega",
        ],
      ],
      body: linhas as never,
      foot: [
        [
          "Total",
          "",
          `${n0(total.cargas)} cargas`,
          "",
          n2(total.t),
          ...(gordura ? [textoQtd(total)] : []),
          "",
          "",
          "",
          "",
          "",
        ],
      ],
      columnStyles: gordura
        ? {
            0: { cellWidth: 17 },
            2: { cellWidth: 70 },
            3: { cellWidth: 9 },
            4: { halign: "right", cellWidth: 17 },
            5: { halign: "right", cellWidth: 22 },
            8: { cellWidth: 14 },
          }
        : {
            0: { cellWidth: 17 },
            2: { cellWidth: 80 },
            3: { cellWidth: 9 },
            4: { halign: "right", cellWidth: 17 },
            7: { cellWidth: 14 },
          },
      didParseCell: (d: {
        section: string;
        column: { index: number };
        cell: { raw: unknown; styles: { textColor: unknown; fontStyle: string; halign: string } };
        table: unknown;
      }) => {
        alinhar(d);
        const colSit = gordura ? 7 : 6;
        if (d.section === "body" && d.column.index === colSit) {
          const sit = (Object.keys(SITUACAO) as Situacao[]).find((k) => SITUACAO[k] === d.cell.raw);
          const cor = sit ? COR_SIT[sit] : undefined;
          if (cor) {
            d.cell.styles.textColor = cor;
            d.cell.styles.fontStyle = "bold";
          }
        }
      },
    });
  }

  /* ------------------------------ rodapé ------------------------------ */
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...CINZA);
    doc.text(`${titulo} · ${mesTitulo}`, M, H - 6);
    doc.text(`Página ${i} de ${n}`, W - M, H - 6, { align: "right" });
  }

  if (opts.salvar !== false) doc.save(`programacao_${categoria.toLowerCase()}_${mes}.pdf`);
  return doc.output("arraybuffer");
}
