import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { jaNoCache } from "@/lib/cache-navegador";
import { useMemo, useRef, useState } from "react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
  Carregando,
  Kpi,
  KpiGrid,
  AvisoTecnico,
  DadosWk,
  PageHeader,
  Painel,
  Selo,
  TabelaPaginada,
  brl2,
  brlCurto,
  dataBR,
  n0,
  n2,
  pct,
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { emParalelo, mesesDoPeriodo } from "@/lib/periodo";
import {
  faturamentoMesWk,
  type DevolucaoVenda,
  type VendaLinha,
} from "@/lib/faturamento.functions";
import { percentualComissao } from "@/lib/produto-resumo";
import { CampoDetalhe, DetalheWk } from "@/components/detalhe-wk";

export const Route = createFileRoute("/_authenticated/faturamento")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Faturamento — Portal Comercial WK" }] }),
});

/* ------------------------------ período ------------------------------ */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hoje = () => new Date();
const ATALHOS: { label: string; periodo: () => [string, string] }[] = [
  {
    label: "Este mês",
    periodo: () => {
      const h = hoje();
      return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h)];
    },
  },
  {
    label: "Mês passado",
    periodo: () => {
      const h = hoje();
      return [
        iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)),
        iso(new Date(h.getFullYear(), h.getMonth(), 0)),
      ];
    },
  },
  {
    label: "Últimos 90 dias",
    periodo: () => {
      const h = hoje();
      return [iso(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 89)), iso(h)];
    },
  },
  {
    label: "Este ano",
    periodo: () => {
      const h = hoje();
      return [iso(new Date(h.getFullYear(), 0, 1)), iso(h)];
    },
  },
];

/** Devoluções chegam depois da venda: lê também até 2 meses após o fim do período (até hoje). */
function fimDevolucoes(fim: string): string {
  const f = new Date(`${fim}T00:00:00`);
  const limite = iso(new Date(f.getFullYear(), f.getMonth() + 3, 0));
  const h = iso(hoje());
  return limite < h ? limite : h > fim ? h : fim;
}

/* ------------------------------ linha calculada ------------------------------ */

type GrupoAba = "todos" | "Granel" | "Gordura" | "Outros";

interface Linha extends VendaLinha {
  repComissao: string;
  devolvida: boolean;
  /** números das notas de devolução desta NF de venda */
  nfsDevolucao: string;
  /** quantidade em unidades (gordura: caixas, baldes...) */
  unidades: number;
  devolucao: number; // R$ rateado no item
  toneladas: number; // líquido de devoluções
  receitaLiquida: number;
  pctComissao: number;
  comissao: number;
  precoMedio: number;
}

const REP_VN = "VILA NOVA AGROINDUSTRIAL LTDA";
const repComissao = (r: string) => {
  const t = r.trim();
  return !t || t.toUpperCase().startsWith("VILA NOVA") ? REP_VN : t;
};

function calcular(vendas: VendaLinha[], devolucoes: DevolucaoVenda[]): Linha[] {
  // total vendido por NF (todos os itens) e devoluções de venda ligadas a cada NF
  const vendaNf = new Map<number, { valor: number; kg: number }>();
  for (const v of vendas) {
    if (!v.nf) continue;
    const t = vendaNf.get(v.nf) ?? { valor: 0, kg: 0 };
    t.valor += v.valor;
    t.kg += v.kg;
    vendaNf.set(v.nf, t);
  }
  const devNf = new Map<
    number,
    { valor: number; kg: number | null; ids: Set<string>; nfs: Set<string> }
  >();
  for (const d of devolucoes)
    for (const nf of d.nfsOrigem) {
      if (!vendaNf.has(nf)) continue;
      const t = devNf.get(nf) ?? {
        valor: 0,
        kg: 0,
        ids: new Set<string>(),
        nfs: new Set<string>(),
      };
      if (t.ids.has(d.id)) continue; // cada nota de devolução conta uma vez
      t.ids.add(d.id);
      if (d.nf) t.nfs.add(String(d.nf));
      t.valor += d.valor;
      // sem itens na devolução (emitida pelo cliente): kg proporcional ao valor
      const kgD = d.kg ?? (d.valor / (vendaNf.get(nf)!.valor || 1)) * vendaNf.get(nf)!.kg;
      t.kg = (t.kg ?? 0) + kgD;
      devNf.set(nf, t);
    }

  return vendas.map((v) => {
    const venda = v.nf ? vendaNf.get(v.nf) : undefined;
    const dev = v.nf ? devNf.get(v.nf) : undefined;
    const devolucao = dev && venda?.valor ? (dev.valor * v.valor) / venda.valor : 0;
    const kgDev = dev && venda?.kg ? ((dev.kg ?? 0) * v.kg) / venda.kg : 0;
    const rep = repComissao(v.representante);
    const pctCom = percentualComissao(rep, v.categoria, v.clienteCodigo, v.cliente);
    const receitaLiquida = v.valor - devolucao;
    const toneladas = (v.kg - kgDev) / 1000;
    return {
      ...v,
      repComissao: rep,
      devolvida: Boolean(dev),
      nfsDevolucao: dev ? [...dev.nfs].join(", ") : "",
      unidades: v.categoria === "Gordura" ? v.quantidade : 0,
      devolucao,
      toneladas,
      receitaLiquida,
      pctComissao: pctCom,
      // (valor − frete) × %; NF devolvida não conta. Frete ainda não entra (CT-e depois).
      comissao: dev ? 0 : Math.max(0, v.valor) * pctCom,
      precoMedio: toneladas ? receitaLiquida / toneladas : 0,
    };
  });
}

/** Lê o faturamento do período no WK (partes de 7 dias + meses seguintes para as devoluções). */
async function lerFaturamento(
  inicio: string,
  fim: string,
  atualizar: boolean,
  onProgresso: (t: string) => void,
) {
  const mesesVenda = mesesDoPeriodo(inicio, fim);
  const fimDev = fimDevolucoes(fim);
  const mesesDev =
    fimDev > fim
      ? mesesDoPeriodo(iso(new Date(new Date(`${fim}T00:00:00`).getTime() + 86_400_000)), fimDev)
      : [];
  // cada mês de venda em partes de até 7 dias (os itens das notas são uma leitura pesada)
  const partes = (m: [string, string]): [string, string][] => {
    const out: [string, string][] = [];
    let d = new Date(`${m[0]}T12:00:00`);
    while (iso(d) <= m[1]) {
      const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6, 12);
      const fim = iso(f) < m[1] ? iso(f) : m[1];
      out.push([iso(d), fim]);
      d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1, 12);
    }
    return out;
  };
  const todos = [
    ...mesesVenda.flatMap((m) =>
      partes(m).map((parte) => ({ m, venda: true, parte: parte as [string, string] | null })),
    ),
    ...mesesDev.map((m) => ({ m, venda: false, parte: null as [string, string] | null })),
  ];
  const vendas = new Map<string, VendaLinha>();
  const bonificacoes = new Map<string, VendaLinha>();
  const devolucoes = new Map<string, DevolucaoVenda>();
  const avisos = new Set<string>();
  let lidoEm = "";
  // 2 partes por vez: mais rápido sem sobrecarregar o WK
  const respostas = await emParalelo(
    todos,
    ({ m, parte }) =>
      faturamentoMesWk({
        data: { inicio: m[0], fim: m[1], atualizar, ...(parte ? { parte } : {}) },
      }),
    2,
    (feitos, total) => onProgresso(`${feitos} de ${total} partes`),
  );
  respostas.forEach((r, i) => {
    const venda = todos[i]!.venda;
    if (venda) for (const x of r.vendas) vendas.set(x.id, x);
    if (venda) for (const x of r.bonificacoes) bonificacoes.set(x.id, x);
    for (const d of r.devolucoes) devolucoes.set(d.id, d);
    r.avisos.forEach((v) => avisos.add(v));
    if (venda && r.lidoEm > lidoEm) lidoEm = r.lidoEm;
  });
  onProgresso("");
  return {
    linhas: calcular([...vendas.values()], [...devolucoes.values()]),
    bonificacoes: [...bonificacoes.values()],
    avisos: [...avisos],
    lidoEm,
    fimDev,
  };
}

/* ------------------------------ página ------------------------------ */

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Pagina() {
  const { access } = useAccess();
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", () =>
    ATALHOS[0]!.periodo(),
  );
  const [rascunho, setRascunho] = useState<[string, string]>(periodo);
  const atualizarAgora = useRef(false);
  const [progresso, setProgresso] = useState("");
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [dialogoPdf, setDialogoPdf] = useState(false);
  const [periodoPdf, setPeriodoPdf] = useState<[string, string]>(periodo);
  const [progressoPdf, setProgressoPdf] = useState("");
  const [erroPdf, setErroPdf] = useState("");
  const queryClient = useQueryClient();
  async function gerarPdf() {
    const [a, b] = periodoPdf;
    setErroPdf("");
    if (!a || !b || a > b) return setErroPdf("Confira as datas.");
    if ((Date.parse(b) - Date.parse(a)) / 86_400_000 > 366)
      return setErroPdf("Escolha um período de até 12 meses.");
    setGerandoPdf(true);
    try {
      // mesmo período da tela: usa os dados já lidos; outro período: lê do WK (fica no cache)
      const dados =
        a === periodo[0] && b === periodo[1] && q.data
          ? q.data
          : await queryClient.fetchQuery({
              queryKey: ["faturamento-wk", a, b],
              queryFn: () => lerFaturamento(a, b, false, setProgressoPdf),
            });
      setProgressoPdf("montando o PDF");
      const { gerarRelatorioPdf } = await import("@/lib/relatorio-pdf");
      await gerarRelatorioPdf({
        inicio: a,
        fim: b,
        linhas: dados.linhas,
        bonificacoes: dados.bonificacoes,
      });
      setDialogoPdf(false);
    } catch (e) {
      setErroPdf(e instanceof Error ? e.message : String(e));
    } finally {
      setGerandoPdf(false);
      setProgressoPdf("");
    }
  }

  const q = useQuery({
    queryKey: ["faturamento-wk", periodo[0], periodo[1]],
    // um mês por chamada (limite de tempo do servidor); os meses seguintes só trazem devoluções
    queryFn: async ({ queryKey }) => {
      const atualizar = atualizarAgora.current;
      atualizarAgora.current = false;
      // F5: usa a cópia guardada no navegador se ainda estiver válida
      const ja = await jaNoCache<Awaited<ReturnType<typeof lerFaturamento>>>(
        queryClient,
        queryKey,
        atualizar,
      );
      if (ja) return ja;
      return lerFaturamento(periodo[0], periodo[1], atualizar, setProgresso);
    },
    retry: false,
  });

  // filtros (rascunho → aplicar)
  const [resumo, setResumo] = useState("");
  const [cliente, setCliente] = useState("");
  const [rep, setRep] = useState("");
  const [uf, setUf] = useState("");
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [soDevolucao, setSoDevolucao] = useState(false);
  const rascunhoFiltro = { resumo, cliente, rep, uf, busca, categoria, soDevolucao };
  const [filtro, setFiltro] = useState(rascunhoFiltro);
  const alterado = JSON.stringify(rascunhoFiltro) !== JSON.stringify(filtro);
  const aplicarFiltro = () => {
    setFiltro(rascunhoFiltro);
    setPage(0);
  };
  const limparFiltro = () => {
    setResumo("");
    setCliente("");
    setRep("");
    setUf("");
    setBusca("");
    setCategoria("");
    setSoDevolucao(false);
    setFiltro({
      resumo: "",
      cliente: "",
      rep: "",
      uf: "",
      busca: "",
      categoria: "",
      soDevolucao: false,
    });
    setPage(0);
  };

  const [aba, setAba] = useEstadoSalvo<GrupoAba>("grupo", "todos");
  const lidas = useMemo(() => q.data?.linhas ?? [], [q.data]);
  const contagem = useMemo(() => {
    const c: Record<string, number> = { todos: lidas.length };
    for (const l of lidas) c[l.grupo] = (c[l.grupo] ?? 0) + 1;
    return c;
  }, [lidas]);
  const daAba = useMemo(
    () => (aba === "todos" ? lidas : lidas.filter((l) => l.grupo === aba)),
    [lidas, aba],
  );
  const opcoes = useMemo(() => {
    const u = (f: (l: Linha) => string) =>
      [...new Set(daAba.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return {
      resumo: u((l) => l.resumo),
      cliente: u((l) => l.cliente),
      rep: u((l) => l.repComissao),
      uf: u((l) => l.uf),
      categoria: u((l) => l.categoria),
    };
  }, [daAba]);

  const filtradas = useMemo(() => {
    const b = filtro.busca.trim().toLowerCase();
    return daAba.filter(
      (l) =>
        (!filtro.resumo || l.resumo === filtro.resumo) &&
        (!filtro.cliente || l.cliente === filtro.cliente) &&
        (!filtro.rep || l.repComissao === filtro.rep) &&
        (!filtro.uf || l.uf === filtro.uf) &&
        (!filtro.categoria || l.categoria === filtro.categoria) &&
        (!filtro.soDevolucao || l.devolvida) &&
        (!b ||
          [l.nf, l.cliente, l.cnpj, l.produto, l.resumo, l.repComissao, l.pedidos, l.cfop]
            .join(" ")
            .toLowerCase()
            .includes(b)),
    );
  }, [daAba, filtro]);

  const tot = useMemo(() => {
    const s = (f: (l: Linha) => number) => filtradas.reduce((a, l) => a + f(l), 0);
    const bruta = s((l) => l.valor);
    const dev = s((l) => l.devolucao);
    const liq = bruta - dev;
    const ton = s((l) => l.toneladas);
    const com = s((l) => l.comissao);
    const un = s((l) => l.unidades);
    return {
      bruta,
      dev,
      liq,
      ton,
      com,
      un,
      pm: ton ? liq / ton : 0,
      nfs: new Set(filtradas.map((l) => l.nf)).size,
      clientes: new Set(filtradas.map((l) => l.clienteCodigo || l.cliente)).size,
    };
  }, [filtradas]);

  // ordenação e página
  const [sort, setSort] = useState("data");
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const ordenadas = useMemo(() => {
    const k = sort as keyof Linha;
    return [...filtradas].sort((a, b) => {
      const x = a[k] ?? "";
      const y = b[k] ?? "";
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "pt-BR");
      return (desc ? -c : c) || (b.nf ?? 0) - (a.nf ?? 0);
    });
  }, [filtradas, sort, desc]);
  const paginaAtual = Math.min(page, Math.max(0, Math.ceil(ordenadas.length / pageSize) - 1));
  const rows = ordenadas.slice(paginaAtual * pageSize, (paginaAtual + 1) * pageSize);
  const [aberta, setAberta] = useState<Linha | null>(null);

  const colunas: Coluna[] = [
    { key: "data", label: "Data", sort: true, render: (r) => dataBR(r["data"]) },
    { key: "resumo", label: "Resumido", sort: true },
    { key: "categoria", label: "Categoria", sort: true },
    { key: "produto", label: "Produto", sort: true, className: "min-w-[220px]" },
    { key: "cliente", label: "Cliente", sort: true, className: "min-w-[220px]" },
    { key: "cnpj", label: "CNPJ" },
    { key: "uf", label: "UF", sort: true },
    { key: "repComissao", label: "Representante", sort: true, className: "min-w-[180px]" },
    { key: "nf", label: "NF", sort: true, align: "right", render: (r) => String(r["nf"] ?? "—") },
    { key: "cfop", label: "CFOP", sort: true },
    {
      key: "devolvida",
      label: "Devolução",
      sort: true,
      render: (r) =>
        r["devolvida"] ? (
          <Selo tom="alerta">
            Devolução realizada{r["nfsDevolucao"] ? ` · NF ${String(r["nfsDevolucao"])}` : ""}
          </Selo>
        ) : (
          ""
        ),
    },
    ...(aba === "Gordura" || aba === "todos"
      ? ([
          {
            key: "unidades",
            label: "Unidades",
            sort: true,
            align: "right",
            render: (r) => (Number(r["unidades"]) ? n0(r["unidades"]) : "—"),
          },
        ] as Coluna[])
      : []),
    {
      key: "toneladas",
      label: "Toneladas",
      sort: true,
      align: "right",
      render: (r) => n2(r["toneladas"]),
    },
    {
      key: "valor",
      label: "Receita bruta",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valor"]),
    },
    {
      key: "devolucao",
      label: "Devoluções",
      sort: true,
      align: "right",
      render: (r) => (Number(r["devolucao"]) ? brl2(r["devolucao"]) : "—"),
    },
    {
      key: "receitaLiquida",
      label: "Receita líquida",
      sort: true,
      align: "right",
      render: (r) => brl2(r["receitaLiquida"]),
    },
    {
      key: "pctComissao",
      label: "% Comissão (regra)",
      sort: true,
      align: "right",
      render: (r) => pct(r["pctComissao"], 0),
    },
    {
      key: "comissao",
      label: "Comissão (R$)",
      sort: true,
      align: "right",
      render: (r) => brl2(r["comissao"]),
    },
    {
      key: "precoMedio",
      label: "Preço médio (R$/t)",
      sort: true,
      align: "right",
      render: (r) => (Number(r["precoMedio"]) ? brl2(r["precoMedio"]) : "—"),
    },
  ];

  function exportarCsv() {
    const cab = colunas
      .flatMap((c) => (c.key === "produto" ? ["Código do produto", c.label] : [c.label]))
      .concat("NF de devolução", "Pedido", "Quantidade", "Unidade");
    const num = (v: number, d = 2) =>
      v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
    const fmt = (key: string, v: unknown): string => {
      if (key === "data") return dataBR(v as string | null);
      if (key === "devolvida") return v ? "Devolução realizada" : "";
      if (key === "unidades") return v ? num(Number(v), 0) : "";
      if (key === "pctComissao") return num(Number(v) * 100, 0) + "%";
      if (typeof v === "number") return num(v);
      return String(v ?? "");
    };
    const linhas = ordenadas.map((l) =>
      colunas
        .flatMap((c) => {
          const v = l[c.key as keyof Linha];
          return c.key === "produto" ? [String(l.codigo ?? ""), fmt(c.key, v)] : [fmt(c.key, v)];
        })
        .concat(l.nfsDevolucao, l.pedidos, num(l.quantidade, 3), l.unidade),
    );
    const csv = [cab, ...linhas]
      .map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `faturamento-wk_${periodo[0]}_${periodo[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";
  const carregando = q.isLoading;
  const v = (x: string) => (carregando ? "…" : x);

  return (
    <PageGuard page="wk_faturamento">
      <div className="space-y-3">
        <PageHeader
          title="Faturamento"
          subtitle="Vendas por item de nota fiscal, lidas do WK Radar"
          right={
            <div className="flex gap-2">
              <DadosWk
                lidoEm={q.data?.lidoEm}
                atualizando={q.isFetching}
                progresso={progresso}
                onAtualizar={() => {
                  atualizarAgora.current = true;
                  void q.refetch();
                }}
              />
              <Button variant="outline" onClick={exportarCsv} disabled={!ordenadas.length}>
                Exportar CSV
              </Button>
              <Button
                onClick={() => {
                  setPeriodoPdf(periodo);
                  setErroPdf("");
                  setDialogoPdf(true);
                }}
                title="Resumo do período: cargas, dias, produtos, clientes, bonificações e devoluções"
              >
                Relatório PDF
              </Button>
            </div>
          }
        />

        <Painel
          title="Período"
          subtitle="Data de emissão da NF de venda. As devoluções são procuradas até 2 meses depois do período."
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted-foreground">
              De
              <Input
                type="date"
                className="mt-1 w-40"
                value={rascunho[0]}
                onChange={(e) => setRascunho([e.target.value, rascunho[1]])}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Até
              <Input
                type="date"
                className="mt-1 w-40"
                value={rascunho[1]}
                onChange={(e) => setRascunho([rascunho[0], e.target.value])}
              />
            </label>
            <Button
              onClick={() => {
                setPage(0);
                setPeriodo(rascunho);
              }}
              disabled={q.isFetching || (rascunho[0] === periodo[0] && rascunho[1] === periodo[1])}
            >
              Buscar
            </Button>
            <div className="flex flex-wrap gap-1">
              {ATALHOS.map((a) => (
                <Button
                  key={a.label}
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const p = a.periodo();
                    setRascunho(p);
                    setPeriodo(p);
                    setPage(0);
                  }}
                >
                  {a.label}
                </Button>
              ))}
            </div>
          </div>
        </Painel>

        {erro ? (
          <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
            Não foi possível ler o faturamento do WK: {erro}
          </div>
        ) : null}
        {access?.isAdmin && q.data?.avisos.length ? (
          <AvisoTecnico titulo="Algumas rotas de cadastro do WK estão sem permissão (só administradores veem este aviso)">
            Algumas rotas do WK ainda estão sem permissão; os nomes vêm dos de-paras:{" "}
            <span className="font-mono">{q.data.avisos.join(", ")}</span>
          </AvisoTecnico>
        ) : null}

        <Abas<GrupoAba>
          abas={(["todos", "Granel", "Gordura", "Outros"] as GrupoAba[]).map((g) => ({
            key: g,
            label: `${g === "todos" ? "Todos" : g} (${contagem[g] ?? 0})`,
          }))}
          valor={aba}
          onChange={(g) => {
            setAba(g);
            setPage(0);
            setAberta(null);
          }}
        />

        <KpiGrid>
          <Kpi
            label="Receita bruta"
            value={v(brlCurto(tot.bruta))}
            hint="valor das notas de venda"
          />
          <Kpi
            label="Devoluções"
            value={v(brlCurto(tot.dev))}
            tone={tot.dev ? "alerta" : "default"}
            hint={tot.bruta ? `${pct(tot.dev / tot.bruta)} da receita bruta` : ""}
          />
          <Kpi
            label="Receita líquida"
            value={v(brlCurto(tot.liq))}
            tone="bom"
            hint="bruta − devoluções"
          />
          <Kpi label="Volume" value={v(`${n0(tot.ton)} t`)} hint="líquido de devoluções" />
          {aba === "Gordura" || aba === "todos" ? (
            <Kpi
              label="Gordura em unidades"
              value={v(`${n0(tot.un)} un`)}
              hint="caixas, baldes e fardos vendidos"
            />
          ) : null}
          <Kpi
            label="Preço médio"
            value={v(`${brl2(tot.pm)}/t`)}
            hint="receita líquida ÷ toneladas"
          />
          <Kpi
            label="Comissão"
            value={v(brlCurto(tot.com))}
            hint={tot.liq ? `${pct(tot.com / tot.liq)} da líquida · ainda sem descontar frete` : ""}
          />
          <Kpi
            label="NFs · clientes"
            value={v(`${n0(tot.nfs)} · ${n0(tot.clientes)}`)}
            hint="no filtro"
          />
        </KpiGrid>

        <Painel
          title="Detalhe por nota fiscal"
          subtitle="Uma linha por item de venda (CFOP 5.101–5.105, 5.116, 6.101, 6.102). Devolução rateada pelo valor do item."
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              className="min-w-[240px] flex-1"
              placeholder="Buscar NF, cliente, CNPJ, produto, pedido, representante…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => (e.key === "Enter" ? aplicarFiltro() : null)}
            />
            <select className={SELECT} value={resumo} onChange={(e) => setResumo(e.target.value)}>
              <option value="">Todos os produtos</option>
              {opcoes.resumo.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[260px]`}
              value={cliente}
              onChange={(e) => setCliente(e.target.value)}
            >
              <option value="">Todos os clientes</option>
              {opcoes.cliente.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[240px]`}
              value={rep}
              onChange={(e) => setRep(e.target.value)}
            >
              <option value="">Todos os representantes</option>
              {opcoes.rep.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select className={SELECT} value={uf} onChange={(e) => setUf(e.target.value)}>
              <option value="">Todas as UFs</option>
              {opcoes.uf.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
            >
              <option value="">Todas as categorias</option>
              {opcoes.categoria.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <label className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
              <input
                type="checkbox"
                checked={soDevolucao}
                onChange={(e) => setSoDevolucao(e.target.checked)}
              />
              Só com devolução
            </label>
            <Button onClick={aplicarFiltro} variant={alterado ? "default" : "outline"}>
              Filtrar
            </Button>
            <Button variant="ghost" onClick={limparFiltro}>
              Limpar
            </Button>
            {alterado ? (
              <span className="self-center text-xs text-[#8A5300]">
                Filtros alterados — clique em Filtrar
              </span>
            ) : null}
          </div>
          <TabelaPaginada
            colunas={colunas}
            rows={rows as unknown as Record<string, unknown>[]}
            total={ordenadas.length}
            page={paginaAtual}
            pageSize={pageSize}
            onPage={setPage}
            sort={sort}
            desc={desc}
            onSort={(k) => {
              if (k === sort) setDesc((d) => !d);
              else {
                setSort(k);
                setDesc(true);
              }
              setPage(0);
            }}
            onRow={(r) => setAberta(r as unknown as Linha)}
            carregando={carregando}
            progresso={progresso ? `Lendo ${progresso}` : ""}
            vazio={erro ? "Sem dados." : "Nenhuma venda no período."}
          />
          {ordenadas.length ? (
            <div className="mt-3 flex flex-wrap justify-end gap-x-6 gap-y-1 border-t pt-3 text-sm tabular-nums">
              <span>
                Toneladas <b>{n2(tot.ton)}</b>
              </span>
              {tot.un ? (
                <span>
                  Unidades (gordura) <b>{n0(tot.un)}</b>
                </span>
              ) : null}
              <span>
                Receita bruta <b>{brl2(tot.bruta)}</b>
              </span>
              <span>
                Devoluções <b>{brl2(tot.dev)}</b>
              </span>
              <span>
                Receita líquida <b>{brl2(tot.liq)}</b>
              </span>
              <span>
                Comissão <b>{brl2(tot.com)}</b>
              </span>
              <span>
                Preço médio <b>{brl2(tot.pm)}/t</b>
              </span>
            </div>
          ) : null}
        </Painel>

        <Dialog open={dialogoPdf} onOpenChange={(v) => (!gerandoPdf ? setDialogoPdf(v) : null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Relatório PDF</DialogTitle>
              <DialogDescription>
                Escolha o período (data de emissão das notas de venda).
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-muted-foreground">
                Data inicial
                <Input
                  type="date"
                  className="mt-1 w-40"
                  value={periodoPdf[0]}
                  disabled={gerandoPdf}
                  onChange={(e) => setPeriodoPdf([e.target.value, periodoPdf[1]])}
                />
              </label>
              <label className="text-xs text-muted-foreground">
                Data final
                <Input
                  type="date"
                  className="mt-1 w-40"
                  value={periodoPdf[1]}
                  disabled={gerandoPdf}
                  onChange={(e) => setPeriodoPdf([periodoPdf[0], e.target.value])}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-1">
              {ATALHOS.map((x) => (
                <Button
                  key={x.label}
                  size="sm"
                  variant="ghost"
                  disabled={gerandoPdf}
                  onClick={() => setPeriodoPdf(x.periodo())}
                >
                  {x.label}
                </Button>
              ))}
            </div>
            {erroPdf ? <p className="text-sm text-[#B3261E]">{erroPdf}</p> : null}
            {gerandoPdf ? (
              <Carregando
                compacto
                mensagem={
                  progressoPdf === "montando o PDF" ? "Montando o PDF…" : "Lendo os dados do WK…"
                }
                {...(progressoPdf && progressoPdf !== "montando o PDF"
                  ? { detalhe: progressoPdf }
                  : {})}
              />
            ) : null}
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" disabled={gerandoPdf} onClick={() => setDialogoPdf(false)}>
                Cancelar
              </Button>
              <Button onClick={() => void gerarPdf()} disabled={gerandoPdf}>
                {gerandoPdf ? "Gerando…" : "Gerar PDF"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <DetalheWk
          tipo="nota"
          id={aberta?.notaId ?? null}
          titulo={aberta ? `NF ${aberta.nf ?? ""} · série ${aberta.serie}` : ""}
          subtitulo={aberta ? `Venda · emitida em ${dataBR(aberta.data)}` : ""}
          onFechar={() => setAberta(null)}
          resumo={
            aberta ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <CampoDetalhe label="Cliente">
                  {[aberta.cliente, aberta.uf].filter(Boolean).join(" · ")}
                </CampoDetalhe>
                <CampoDetalhe label="CNPJ/CPF">{aberta.cnpj}</CampoDetalhe>
                <CampoDetalhe label="Representante">{aberta.repComissao}</CampoDetalhe>
                <CampoDetalhe label="Pedido">{aberta.pedidos}</CampoDetalhe>
                <CampoDetalhe label="Produto">
                  {aberta.resumo} · {n2(aberta.toneladas)} t
                  {aberta.unidades ? ` · ${n0(aberta.unidades)} un` : ""}
                </CampoDetalhe>
                <CampoDetalhe label="Receita líquida do item">
                  {brl2(aberta.receitaLiquida)}
                </CampoDetalhe>
                <CampoDetalhe label="Devolução">
                  {aberta.devolvida
                    ? `${brl2(aberta.devolucao)}${aberta.nfsDevolucao ? ` · NF ${aberta.nfsDevolucao}` : ""}`
                    : "—"}
                </CampoDetalhe>
                <CampoDetalhe label="Comissão">
                  {pct(aberta.pctComissao, 0)} · {brl2(aberta.comissao)}
                </CampoDetalhe>
              </div>
            ) : null
          }
        />
      </div>
    </PageGuard>
  );
}
