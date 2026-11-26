import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard } from "@/components/page-guard";
import {
  Abas,
  Kpi,
  KpiGrid,
  PageHeader,
  Painel,
  Selo,
  TabelaPaginada,
  brl2,
  brlCurto,
  dataBR,
  n0,
  n2,
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mesesDoPeriodo } from "@/lib/periodo";
import { listarPedidosWk, notasDoPedidoWk, type NotaDoPedido } from "@/lib/pedidos.functions";
import { CampoDetalhe, DetalheWk } from "@/components/detalhe-wk";
import type { PedidoLinha } from "@/lib/pedidos.server";

export const Route = createFileRoute("/_authenticated/pedidos")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Pedidos — Portal Comercial WK" }] }),
});

/* ------------------------------ período ------------------------------ */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ATALHOS: { label: string; periodo: () => [string, string] }[] = [
  {
    label: "Este mês",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h)];
    },
  },
  {
    label: "Mês passado",
    periodo: () => {
      const h = new Date();
      return [
        iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)),
        iso(new Date(h.getFullYear(), h.getMonth(), 0)),
      ];
    },
  },
  {
    label: "Últimos 90 dias",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 89)), iso(h)];
    },
  },
  {
    label: "Este ano",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), 0, 1)), iso(h)];
    },
  },
];

type Linha = "Granel" | "Gordura" | "Todos";
const daLinha = (p: PedidoLinha, l: Linha) =>
  l === "Todos" || p.categoria === l || p.categoria === "Misto";

/** Quantidades do pedido só dos itens da linha escolhida (granel em t, gordura em unidades). */
interface PedidoTela extends PedidoLinha {
  qPedida: number;
  qFaturada: number;
  qPendente: number;
  porUnidade: string; // "40 CX · 12 BD" (saldo a faturar)
  porUnidadePedida: string;
}
function quantidades(p: PedidoLinha, l: Linha): PedidoTela {
  const itens = p.itens.filter((i) => !i.cancelado && (l === "Todos" || i.categoria === l));
  // granel sempre em toneladas (item em KG é convertido)
  const fator = (i: (typeof itens)[number]) =>
    l === "Granel" && i.unidade.toUpperCase() === "KG" ? 0.001 : 1;
  const soma = (f: (i: (typeof itens)[number]) => number) =>
    itens.reduce((s, i) => s + f(i) * fator(i), 0);
  const agrupa = (f: (i: (typeof itens)[number]) => number) => {
    const m = new Map<string, number>();
    for (const i of itens) m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + f(i));
    return [...m]
      .filter(([, v]) => v > 0)
      .map(([u, v]) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${u}`)
      .join(" · ");
  };
  return {
    ...p,
    qPedida: soma((i) => i.quantidade),
    qFaturada: soma((i) => i.faturada),
    qPendente: soma((i) => i.pendente),
    porUnidade: agrupa((i) => i.pendente),
    porUnidadePedida: agrupa((i) => i.quantidade),
  };
}

type Aba = "todos" | "abertos" | "atrasados" | "faturados" | "cancelados";

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

const tomSituacao = (p: PedidoLinha) =>
  p.situacao === "Cancelado"
    ? "alerta"
    : p.situacao === "Faturado" || p.situacao === "Atendido"
      ? "bom"
      : p.situacao === "Bloqueado"
        ? "alerta"
        : "aviso";

/* ------------------------------ página ------------------------------ */

function Pagina() {
  // período e abas ficam guardados ao trocar de página (e os dados lidos ficam no cache por 1 hora)
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", () =>
    ATALHOS[2]!.periodo(),
  );
  const [rascunho, setRascunho] = useState<[string, string]>(periodo);
  const atualizarAgora = useRef(false);
  const [progresso, setProgresso] = useState("");

  const q = useQuery({
    queryKey: ["pedidos-wk", periodo[0], periodo[1]],
    // um mês por chamada: cada leitura do WK termina antes do limite de tempo do servidor
    queryFn: async () => {
      const meses = mesesDoPeriodo(periodo[0], periodo[1]);
      const lista = new Map<string, PedidoLinha>();
      const avisos = new Set<string>();
      const atualizar = atualizarAgora.current;
      atualizarAgora.current = false;
      let lidoEm = "";
      for (const [i, [a, b]] of meses.entries()) {
        setProgresso(meses.length > 1 ? `mês ${i + 1} de ${meses.length}` : "");
        const r = await listarPedidosWk({ data: { inicio: a, fim: b, atualizar } });
        for (const x of r.pedidos) lista.set(x.id, x);
        r.avisos.forEach((v) => avisos.add(v));
        lidoEm = r.lidoEm;
      }
      setProgresso("");
      return { pedidos: [...lista.values()], avisos: [...avisos], lidoEm };
    },
    retry: false,
    staleTime: 30 * 60 * 1000,
  });

  const [linha, setLinha] = useEstadoSalvo<Linha>("linha", "Granel");
  const [aba, setAba] = useEstadoSalvo<Aba>("aba", "todos");
  const [situacao, setSituacao] = useState("");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<PedidoLinha | null>(null);

  const lidos = q.data?.pedidos ?? [];
  const todos = useMemo(
    () => lidos.filter((p) => daLinha(p, linha)).map((p) => quantidades(p, linha)),
    [lidos, linha],
  );
  const situacoes = useMemo(
    () => [...new Set(todos.map((p) => p.situacao).filter(Boolean))].sort(),
    [todos],
  );

  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return todos.filter(
      (p) =>
        (aba === "todos" ||
          (aba === "abertos" && p.aberto) ||
          (aba === "atrasados" && p.diasAtraso !== null) ||
          (aba === "faturados" && (p.situacao === "Faturado" || p.situacao === "Atendido")) ||
          (aba === "cancelados" && p.situacao === "Cancelado")) &&
        (!situacao || p.situacao === situacao) &&
        (!b ||
          [
            p.numero,
            p.codigo,
            p.cliente,
            p.cnpj,
            p.endereco,
            p.representante,
            p.produtos,
            p.ordemCompra,
            p.observacao,
          ]
            .join(" ")
            .toLowerCase()
            .includes(b)),
    );
  }, [todos, aba, situacao, busca]);

  const validos = filtrados.filter((p) => p.situacao !== "Cancelado");
  const kpi = {
    pedidos: filtrados.length,
    total: validos.reduce((s, p) => s + p.valorTotal, 0),
    faturado: validos.reduce((s, p) => s + p.valorFaturado, 0),
    pendente: validos.reduce((s, p) => s + p.valorPendente, 0),
    abertos: validos.filter((p) => p.aberto).length,
    atrasados: validos.filter((p) => p.diasAtraso !== null).length,
    qPedida: validos.reduce((s, p) => s + p.qPedida, 0),
    qFaturada: validos.reduce((s, p) => s + p.qFaturada, 0),
    qPendente: validos.reduce((s, p) => s + p.qPendente, 0),
    porUnidade: (() => {
      const m = new Map<string, number>();
      for (const p of validos)
        for (const i of p.itens)
          if (!i.cancelado && (linha === "Todos" || i.categoria === linha))
            m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + i.pendente);
      return [...m]
        .filter(([, v]) => v > 0)
        .map(([u, v]) => `${n0(v)} ${u}`)
        .join(" · ");
    })(),
  };
  const unidadeQtd = linha === "Granel" ? "t" : "un.";
  const contagem = {
    todos: todos.length,
    abertos: todos.filter((p) => p.aberto).length,
    atrasados: todos.filter((p) => p.diasAtraso !== null).length,
    faturados: todos.filter((p) => p.situacao === "Faturado" || p.situacao === "Atendido").length,
    cancelados: todos.filter((p) => p.situacao === "Cancelado").length,
  };

  // ordenação e página
  const [sort, setSort] = useState("emissao");
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const ordenados = useMemo(() => {
    const k = sort as keyof PedidoTela;
    return [...filtrados].sort((a, b) => {
      const x = a[k] ?? "";
      const y = b[k] ?? "";
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "pt-BR");
      return desc ? -c : c;
    });
  }, [filtrados, sort, desc]);
  const paginaAtual = Math.min(page, Math.max(0, Math.ceil(ordenados.length / pageSize) - 1));
  const rows = ordenados.slice(paginaAtual * pageSize, (paginaAtual + 1) * pageSize);

  const colunas: Coluna[] = [
    { key: "emissao", label: "Emissão", sort: true, render: (r) => dataBR(r["emissao"]) },
    { key: "numero", label: "Pedido", sort: true, className: "font-medium" },
    { key: "entrega", label: "Entrega", sort: true, render: (r) => dataBR(r["entrega"]) },
    {
      key: "situacao",
      label: "Situação",
      sort: true,
      render: (r) => {
        const p = r as unknown as PedidoLinha;
        return (
          <span className="inline-flex flex-wrap items-center gap-1">
            <Selo tom={tomSituacao(p)}>{p.situacao || "—"}</Selo>
            {p.diasAtraso !== null ? <Selo tom="alerta">{p.diasAtraso} d atraso</Selo> : null}
          </span>
        );
      },
    },
    { key: "cliente", label: "Cliente", sort: true, className: "min-w-[220px]" },
    { key: "municipio", label: "Município", sort: true },
    { key: "uf", label: "UF", sort: true },
    { key: "representante", label: "Representante", sort: true },
    ...(linha !== "Todos"
      ? []
      : ([
          {
            key: "categoria",
            label: "Linha",
            sort: true,
            render: (r) => (
              <Selo
                tom={
                  r["categoria"] === "Granel"
                    ? "neutro"
                    : r["categoria"] === "Gordura"
                      ? "aviso"
                      : "neutro"
                }
              >
                {String(r["categoria"] ?? "—")}
              </Selo>
            ),
          },
        ] as Coluna[])),
    { key: "produtos", label: "Produtos", className: "min-w-[200px]" },
    { key: "qtdItens", label: "Itens", sort: true, align: "right" },
    {
      key: "pesoLiquido",
      label: "Peso líq. (kg)",
      sort: true,
      align: "right",
      render: (r) => n0(r["pesoLiquido"]),
    },
    { key: "fretePorConta", label: "Frete" },
    ...(linha === "Todos"
      ? []
      : ([
          {
            key: "qPedida",
            label: `Pedido (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) =>
              linha === "Gordura" ? String(r["porUnidadePedida"] || "—") : n2(r["qPedida"]),
          },
          {
            key: "qFaturada",
            label: `Faturado (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) => (linha === "Gordura" ? n0(r["qFaturada"]) : n2(r["qFaturada"])),
          },
          {
            key: "qPendente",
            label: `A faturar (${unidadeQtd})`,
            sort: true,
            align: "right",
            className: "font-semibold",
            render: (r) =>
              linha === "Gordura" ? String(r["porUnidade"] || "0") : n2(r["qPendente"]),
          },
        ] as Coluna[])),
    {
      key: "valorTotal",
      label: "Valor total",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorTotal"]),
    },
    {
      key: "valorFaturado",
      label: "Faturado",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorFaturado"]),
    },
    {
      key: "valorPendente",
      label: "A faturar",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorPendente"]),
    },
  ];

  function exportarCsv() {
    const cab = [
      "Pedido",
      "Código",
      "Emissão",
      "Entrega",
      "Situação",
      "Dias de atraso",
      "Cliente",
      "CNPJ/CPF",
      "UF",
      "Representante",
      "Ordem de compra",
      "Item",
      "Linha",
      "Código produto",
      "Produto",
      "Unidade",
      "Qtd pedida",
      "Qtd faturada",
      "Qtd pendente",
      "Vlr unitário",
      "Vlr total item",
      "Vlr a faturar",
      "Situação item",
    ];
    const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
    const linhas = ordenados.flatMap((p) =>
      (p.itens.filter((i) => linha === "Todos" || i.categoria === linha).length
        ? p.itens.filter((i) => linha === "Todos" || i.categoria === linha)
        : [null]
      ).map((i) => [
        p.numero,
        p.codigo,
        dataBR(p.emissao),
        dataBR(p.entrega),
        p.situacao,
        p.diasAtraso ?? "",
        p.cliente,
        p.cnpj,
        p.uf,
        p.representante,
        p.ordemCompra,
        i?.item ?? "",
        i?.categoria ?? p.categoria,
        i?.produtoCodigo ?? "",
        i?.produto ?? "",
        i?.unidade ?? "",
        i ? num(i.quantidade) : "",
        i ? num(i.faturada) : "",
        i ? num(i.pendente) : "",
        i ? num(i.valorUnitario) : "",
        i ? num(i.valorTotal) : "",
        i ? num(i.valorPendente) : "",
        i?.situacao ?? "",
      ]),
    );
    const csv = [cab, ...linhas]
      .map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `pedidos-wk_${linha.toLowerCase()}_${periodo[0]}_${periodo[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";
  const carregandoKpi = q.isLoading ? "…" : null;

  return (
    <PageGuard page="wk_pedidos">
      <div className="space-y-4">
        <PageHeader
          title="Pedidos"
          subtitle={
            q.data
              ? `Pedidos de venda do WK · lido às ${new Date(q.data.lidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
              : "Pedidos de venda, lidos direto do WK Radar"
          }
          right={
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  atualizarAgora.current = true;
                  void q.refetch();
                }}
                disabled={q.isFetching}
              >
                {q.isFetching ? `Lendo o WK…${progresso ? ` (${progresso})` : ""}` : "Atualizar"}
              </Button>
              <Button variant="outline" onClick={exportarCsv} disabled={!ordenados.length}>
                Exportar CSV
              </Button>
            </div>
          }
        />

        <Painel
          title="Período"
          subtitle="Pela data de emissão do pedido (até 12 meses por consulta)"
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
            Não foi possível ler os pedidos do WK: {erro}
          </div>
        ) : null}
        {q.data?.avisos.length ? (
          <div className="rounded-xl border border-[#F3D9AE] bg-[#FDF0DD] px-4 py-3 text-sm text-[#8A5300]">
            O usuário de sistema do WK ainda não tem permissão nestas rotas de cadastro, por isso
            alguns nomes aparecem como código (o nome do cliente vem do histórico das notas):{" "}
            <span className="font-mono text-xs">{q.data.avisos.join(", ")}</span>
          </div>
        ) : null}

        <Abas<Linha>
          abas={(["Granel", "Gordura", "Todos"] as Linha[]).map((l) => ({
            key: l,
            label: `${l === "Todos" ? "Granel + Gordura" : l} (${lidos.filter((p) => daLinha(p, l)).length})`,
          }))}
          valor={linha}
          onChange={(l) => {
            setLinha(l);
            setPage(0);
            setAberto(null);
            setSort("emissao");
          }}
        />

        <KpiGrid>
          <Kpi label="Pedidos" value={carregandoKpi ?? n0(kpi.pedidos)} hint="no filtro" />
          <Kpi
            label="Valor dos pedidos"
            value={carregandoKpi ?? brlCurto(kpi.total)}
            hint={`a faturar ${brlCurto(kpi.pendente)}`}
          />
          {linha === "Todos" ? (
            <>
              <Kpi label="Já faturado" value={carregandoKpi ?? brlCurto(kpi.faturado)} tone="bom" />
              <Kpi label="A faturar" value={carregandoKpi ?? brlCurto(kpi.pendente)} />
            </>
          ) : (
            <>
              <Kpi
                label={linha === "Granel" ? "Toneladas pedidas" : "Unidades pedidas"}
                value={carregandoKpi ?? n0(kpi.qPedida)}
                hint={linha === "Granel" ? "t" : "caixas + baldes + unidades"}
              />
              <Kpi
                label={linha === "Granel" ? "Toneladas a faturar" : "Unidades a faturar"}
                value={carregandoKpi ?? n0(kpi.qPendente)}
                tone="bom"
                hint={
                  linha === "Gordura" ? kpi.porUnidade || "—" : `faturado ${n0(kpi.qFaturada)} t`
                }
              />
            </>
          )}
          <Kpi
            label="Em aberto"
            value={carregandoKpi ?? n0(kpi.abertos)}
            hint="pedidos com saldo"
          />
          <Kpi
            label="Atrasados"
            value={carregandoKpi ?? n0(kpi.atrasados)}
            tone={kpi.atrasados ? "alerta" : "default"}
            hint="entrega vencida com saldo"
          />
        </KpiGrid>

        <Painel title="Pedidos" subtitle="Clique em um pedido para ver os itens">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Abas<Aba>
              abas={[
                { key: "todos", label: `Todos (${contagem.todos})` },
                { key: "abertos", label: `Em aberto (${contagem.abertos})` },
                { key: "atrasados", label: `Atrasados (${contagem.atrasados})` },
                { key: "faturados", label: `Faturados (${contagem.faturados})` },
                { key: "cancelados", label: `Cancelados (${contagem.cancelados})` },
              ]}
              valor={aba}
              onChange={(k) => {
                setAba(k);
                setPage(0);
              }}
            />
            <Input
              className="min-w-[240px] flex-1"
              placeholder="Buscar pedido, cliente, produto, representante, OC…"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setPage(0);
              }}
            />
            <select
              className={SELECT}
              value={situacao}
              onChange={(e) => {
                setSituacao(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Todas as situações</option>
              {situacoes.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </div>
          <TabelaPaginada
            colunas={colunas}
            rows={rows as unknown as Record<string, unknown>[]}
            total={ordenados.length}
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
            onRow={(r) => setAberto(r as unknown as PedidoLinha)}
            carregando={q.isLoading}
            vazio={erro ? "Sem dados." : "Nenhum pedido no período."}
          />
        </Painel>

        <DetalhePedido p={aberto} onFechar={() => setAberto(null)} />
      </div>
    </PageGuard>
  );
}

function DetalhePedido({ p, onFechar }: { p: PedidoLinha | null; onFechar: () => void }) {
  if (!p) return <DetalheWk tipo="pedido" id={null} titulo="" onFechar={onFechar} />;
  return (
    <DetalheWk
      tipo="pedido"
      id={p.id}
      titulo={`Pedido ${p.numero}`}
      subtitulo={`${p.cliente || "Cliente " + p.clienteId} · emitido em ${dataBR(p.emissao)} · entrega ${dataBR(p.entrega)}`}
      onFechar={onFechar}
      resumo={
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <CampoDetalhe label="Situação">
            <Selo tom={tomSituacao(p)}>{p.situacao}</Selo>
            {p.diasAtraso !== null ? ` · ${p.diasAtraso} dias de atraso` : ""}
          </CampoDetalhe>
          <CampoDetalhe label="Cliente">
            {[p.cliente, p.uf].filter(Boolean).join(" · ")}
          </CampoDetalhe>
          <CampoDetalhe label="CNPJ/CPF">{p.cnpj}</CampoDetalhe>
          <div className="col-span-2 sm:col-span-4">
            <CampoDetalhe label="Endereço">
              {p.endereco}
              {p.telefone ? ` · Tel. ${p.telefone}` : ""}
            </CampoDetalhe>
          </div>
          <CampoDetalhe label="Representante">{p.representante}</CampoDetalhe>
          <CampoDetalhe label="Ordem de compra">{p.ordemCompra}</CampoDetalhe>
          <CampoDetalhe label="Valor do pedido">{brl2(p.valorTotal)}</CampoDetalhe>
          <CampoDetalhe label="Faturado">{brl2(p.valorFaturado)}</CampoDetalhe>
          <CampoDetalhe label="A faturar">{brl2(p.valorPendente)}</CampoDetalhe>
          <div className="col-span-2 sm:col-span-4">
            <NotasDoPedido p={p} />
          </div>
        </div>
      }
      itens={
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-xs">
            <thead className="bg-secondary/60">
              <tr className="text-left">
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Un.</th>
                <th className="px-3 py-2 text-right">Pedida</th>
                <th className="px-3 py-2 text-right">Faturada</th>
                <th className="px-3 py-2 text-right">Pendente</th>
                <th className="px-3 py-2 text-right">Vlr unit.</th>
                <th className="px-3 py-2 text-right">Vlr total</th>
                <th className="px-3 py-2 text-right">A faturar</th>
                <th className="px-3 py-2">Situação</th>
              </tr>
            </thead>
            <tbody>
              {p.itens.map((i) => (
                <tr
                  key={i.item}
                  className={
                    "border-t " + (i.cancelado ? "text-muted-foreground line-through" : "")
                  }
                >
                  <td className="px-3 py-2">{i.item}</td>
                  <td className="px-3 py-2">
                    {i.produto}
                    {i.produtoCodigo ? (
                      <span className="ml-1 text-muted-foreground">({i.produtoCodigo})</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{i.unidade || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.quantidade)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.faturada)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.pendente)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorUnitario)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorTotal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorPendente)}</td>
                  <td className="px-3 py-2">{i.cancelado ? "Cancelado" : i.situacao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  );
}

/** Notas fiscais emitidas com este pedido (procuradas do mês da emissão até hoje). */
function NotasDoPedido({ p }: { p: PedidoLinha }) {
  const [progresso, setProgresso] = useState("");
  const temFaturamento = p.valorFaturado > 0 || /fatur|atend/i.test(p.situacao);
  const q = useQuery({
    queryKey: ["notas-do-pedido", p.numero],
    enabled: temFaturamento && Boolean(p.emissao),
    retry: false,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const hoje = new Date();
      const h = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
      const meses = mesesDoPeriodo(`${p.emissao!.slice(0, 7)}-01`, h).slice(0, 7);
      const out: NotaDoPedido[] = [];
      for (const [i, [a, b]] of meses.entries()) {
        setProgresso(`mês ${i + 1} de ${meses.length}`);
        out.push(...(await notasDoPedidoWk({ data: { numero: p.numero, inicio: a, fim: b } })));
      }
      setProgresso("");
      return out.sort((x, y) => (x.data ?? "").localeCompare(y.data ?? ""));
    },
  });
  const notas = q.data ?? [];
  const validas = notas.filter((n) => !n.cancelada && n.tipo === "Saída");
  return (
    <div className="rounded-xl border">
      <div className="flex items-center justify-between bg-secondary/60 px-3 py-2 text-xs font-semibold">
        <span>Notas fiscais deste pedido</span>
        {validas.length ? (
          <span className="tabular-nums">
            {validas.length} NF · {n2(validas.reduce((s, n) => s + n.pesoLiquido, 0) / 1000)} t ·{" "}
            {brl2(validas.reduce((s, n) => s + n.valorTotal, 0))}
          </span>
        ) : null}
      </div>
      {!temFaturamento ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Pedido ainda sem faturamento.</p>
      ) : q.isLoading ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          Procurando as notas no WK…{progresso ? ` (${progresso})` : ""}
        </p>
      ) : q.error ? (
        <p className="px-3 py-2 text-xs text-[#B3261E]">
          Não foi possível ler as notas: {q.error instanceof Error ? q.error.message : ""}
        </p>
      ) : !notas.length ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          Nenhuma nota encontrada com este pedido.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-3 py-1.5">NF</th>
                <th className="px-3 py-1.5">Emissão</th>
                <th className="px-3 py-1.5">Situação</th>
                <th className="px-3 py-1.5">CFOP</th>
                <th className="px-3 py-1.5">Produtos</th>
                <th className="px-3 py-1.5 text-right">Peso líq. (kg)</th>
                <th className="px-3 py-1.5 text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((n) => (
                <tr
                  key={n.id}
                  className={
                    "border-t " + (n.cancelada ? "text-muted-foreground line-through" : "")
                  }
                >
                  <td className="px-3 py-1.5 font-medium">
                    {n.nf ?? "—"}
                    {n.serie ? <span className="text-muted-foreground"> /{n.serie}</span> : null}
                  </td>
                  <td className="px-3 py-1.5">{dataBR(n.data)}</td>
                  <td className="px-3 py-1.5">
                    <Selo
                      tom={n.cancelada ? "alerta" : n.situacao === "Autorizada" ? "bom" : "aviso"}
                    >
                      {n.situacao}
                    </Selo>
                    {n.tipo !== "Saída" ? ` · ${n.tipo}` : ""}
                  </td>
                  <td className="px-3 py-1.5">{n.cfop}</td>
                  <td className="px-3 py-1.5">
                    {n.itens
                      .map(
                        (i) =>
                          `${i.produto} (${n2(i.quantidade)}${i.unidade ? " " + i.unidade : ""})`,
                      )
                      .join("; ")}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{n0(n.pesoLiquido)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{brl2(n.valorTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
