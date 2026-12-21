import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { jaNoCache } from "@/lib/cache-navegador";
import { useMemo, useRef, useState } from "react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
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
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { emParalelo, mesesDoPeriodo } from "@/lib/periodo";
import {
  listarNotasWk,
  notasDevolvidasWk,
  itensNotasWk,
  produtosDasNotasWk,
  type NotaDevolvida,
} from "@/lib/notas.functions";
import { GRUPOS, type GrupoNota } from "@/lib/cfop";
import { ArquivoNfLink, CampoDetalhe, DetalheWk } from "@/components/detalhe-wk";
import type { NotaLinha } from "@/lib/notas.server";

export const Route = createFileRoute("/_authenticated/notas")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Notas Fiscais — Portal Comercial WK" }] }),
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

/* ------------------------------ página ------------------------------ */

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Pagina() {
  const { access } = useAccess();
  // período e abas ficam guardados ao trocar de página (e os dados lidos ficam no cache por 1 hora)
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", () =>
    ATALHOS[0]!.periodo(),
  );
  const [rascunho, setRascunho] = useState<[string, string]>(periodo);
  const atualizarAgora = useRef(false);
  const [progresso, setProgresso] = useState("");

  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["notas-wk", periodo[0], periodo[1]],
    // um mês por chamada: cada leitura do WK termina antes do limite de tempo do servidor
    queryFn: async ({ queryKey }) => {
      // F5: usa a cópia guardada no navegador se ainda estiver válida
      const ja = await jaNoCache<{ notas: NotaLinha[]; avisos: string[]; lidoEm: string }>(
        queryClient,
        queryKey,
        atualizarAgora.current,
      );
      if (ja) return ja;
      const meses = mesesDoPeriodo(periodo[0], periodo[1]);
      const lista = new Map<string, NotaLinha>();
      const avisos = new Set<string>();
      const atualizar = atualizarAgora.current;
      atualizarAgora.current = false;
      let lidoEm = "";
      // 2 meses por vez: mais rápido sem sobrecarregar o WK
      const respostas = await emParalelo(
        meses,
        ([a, b]) => listarNotasWk({ data: { inicio: a, fim: b, atualizar } }),
        2,
        (feitos, total) => setProgresso(total > 1 ? `${feitos} de ${total} meses` : ""),
      );
      for (const r of respostas) {
        for (const x of r.notas) lista.set(x.id, x);
        r.avisos.forEach((v) => avisos.add(v));
        if (r.lidoEm > lidoEm) lidoEm = r.lidoEm;
      }
      setProgresso("");
      return { notas: [...lista.values()], avisos: [...avisos], lidoEm };
    },
    retry: false,
  });

  // filtros locais (sem ir ao WK de novo)
  const [tipo, setTipo] = useState("");
  const [situacao, setSituacao] = useState("");
  const [finalidade, setFinalidade] = useState("");
  const [uf, setUf] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [soDevolucao, setSoDevolucao] = useState(false);
  const [transportadora, setTransportadora] = useState("");
  const [motorista, setMotorista] = useState("");
  const [produto, setProduto] = useState("");
  // os campos acima são o rascunho; a tela só muda ao clicar em "Filtrar"
  const rascunhoFiltro = {
    tipo,
    situacao,
    finalidade,
    uf,
    municipio,
    busca,
    categoria,
    soDevolucao,
    transportadora,
    motorista,
    produto,
  };
  const [filtro, setFiltro] = useState(rascunhoFiltro);
  const alterado = JSON.stringify(rascunhoFiltro) !== JSON.stringify(filtro);
  const aplicarFiltro = () => {
    setFiltro(rascunhoFiltro);
    setPage(0);
  };
  const limparFiltro = () => {
    const vazio = {
      tipo: "",
      situacao: "",
      finalidade: "",
      uf: "",
      municipio: "",
      busca: "",
      categoria: "",
      soDevolucao: false,
      transportadora: "",
      motorista: "",
      produto: "",
    };
    setTipo("");
    setSituacao("");
    setFinalidade("");
    setUf("");
    setMunicipio("");
    setBusca("");
    setCategoria("");
    setSoDevolucao(false);
    setTransportadora("");
    setMotorista("");
    setProduto("");
    setFiltro(vazio);
    setPage(0);
  };
  const [aberta, setAberta] = useState<NotaLinha | null>(null);

  const [grupo, setGrupo] = useEstadoSalvo<GrupoNota>("grupo", "produtivas");
  const lidas = useMemo(() => q.data?.notas ?? [], [q.data]);
  const contagemGrupo = useMemo(() => {
    const c: Record<string, number> = {};
    for (const n of lidas) c[n.grupo] = (c[n.grupo] ?? 0) + 1;
    return c;
  }, [lidas]);

  // notas de devolução (de venda) lidas no período, por NF de venda devolvida
  const devolucaoDaNf = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const n of lidas) {
      if (n.grupo !== "devolucoes" || n.tipoDevolucao !== "Devolução de venda" || n.cancelada)
        continue;
      for (const o of n.nfOrigem.split(",").map((x) => Number(x.trim()))) {
        if (!(o > 0)) continue;
        const l = m.get(o) ?? [];
        if (n.nf && !l.includes(String(n.nf))) l.push(String(n.nf));
        m.set(o, l);
      }
    }
    return m;
  }, [lidas]);

  // Devoluções: dados da nota de venda devolvida (lidos do WK pelo número da NF de origem)
  const numerosDevolvidos = useMemo(
    () =>
      grupo !== "devolucoes"
        ? []
        : [
            ...new Set(
              lidas
                .filter((n) => n.grupo === "devolucoes" && n.tipoDevolucao === "Devolução de venda")
                .flatMap((n) => n.nfOrigem.split(",").map((x) => Number(x.trim())))
                .filter((x) => x > 0),
            ),
          ].sort((a, b) => a - b),
    [lidas, grupo],
  );
  const devolvidas = useQuery({
    queryKey: ["nf-devolvidas", numerosDevolvidos.join(",")],
    enabled: numerosDevolvidos.length > 0,
    retry: false,
    queryFn: async () => {
      const out: Record<number, NotaDevolvida | null> = {};
      let faltam = numerosDevolvidos;
      for (let volta = 0; faltam.length && volta < 20; volta++) {
        const r = await notasDevolvidasWk({ data: { numeros: faltam.slice(0, 60) } });
        Object.assign(out, r);
        faltam = faltam.filter((n) => !(n in out));
      }
      return out;
    },
  });

  // produtos das notas: lidos depois da lista, em partes de 7 dias (os itens são uma leitura pesada)
  const [progressoProd, setProgressoProd] = useState("");
  const produtos = useQuery({
    queryKey: ["produtos-notas", periodo[0], periodo[1]],
    enabled: Boolean(q.data),
    retry: false,
    queryFn: async ({ queryKey }) => {
      const ja = await jaNoCache<Record<string, string[]>>(queryClient, queryKey);
      if (ja) return ja;
      const partes: [string, string][] = [];
      let d = new Date(`${periodo[0]}T12:00:00`);
      while (iso(d) <= periodo[1]) {
        const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6, 12);
        partes.push([iso(d), iso(f) < periodo[1] ? iso(f) : periodo[1]]);
        d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1, 12);
      }
      const out: Record<string, string[]> = {};
      for (const [i, [a, b]] of partes.entries()) {
        setProgressoProd(`${i + 1} de ${partes.length}`);
        Object.assign(out, await produtosDasNotasWk({ data: { inicio: a, fim: b } }));
      }
      setProgressoProd("");
      return out;
    },
  });

  const todas = useMemo(
    () =>
      lidas
        .filter((n) => n.grupo === grupo)
        .map((nota) => {
          const n = { ...nota, produtos: (produtos.data?.[nota.id] ?? []).join("; ") };
          if (grupo !== "devolucoes")
            return {
              ...n,
              nfsDevolucao:
                n.tipo === "Saída" && n.nf ? (devolucaoDaNf.get(n.nf) ?? []).join(", ") : "",
            };
          const o = devolvidas.data?.[Number(n.nfOrigem.split(",")[0])];
          const dias =
            o?.data && n.data
              ? Math.round((Date.parse(n.data) - Date.parse(o.data)) / 86_400_000)
              : null;
          return {
            ...n,
            devData: o?.data ?? null,
            devValor: o?.valor ?? null,
            devPedido: o?.pedidos ?? "",
            devDias: dias,
          };
        }),
    [lidas, grupo, devolvidas.data, devolucaoDaNf, produtos.data],
  );
  const opcoes = useMemo(() => {
    const u = (k: keyof NotaLinha) =>
      [...new Set(todas.map((n) => String(n[k] ?? "")).filter(Boolean))].sort();
    // municípios da UF escolhida (ou de todas)
    const municipios = [
      ...new Set(
        todas
          .filter((n) => !uf || n.uf === uf)
          .map((n) => n.municipio)
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return {
      situacao: u("situacao"),
      finalidade: u("finalidade"),
      uf: u("uf"),
      municipios,
      categoria: u("categoria"),
      transportadora: u("transportadora"),
      motorista: u("motorista"),
      produto: [...new Set(todas.flatMap((n) => (n.produtos ? n.produtos.split("; ") : [])))].sort(
        (a, b) => a.localeCompare(b, "pt-BR"),
      ),
    };
  }, [todas, uf]);

  const filtradas = useMemo(() => {
    const b = filtro.busca.trim().toLowerCase();
    return todas.filter(
      (n) =>
        (!filtro.tipo || n.tipo === filtro.tipo) &&
        (!filtro.situacao || n.situacao === filtro.situacao) &&
        (!filtro.finalidade || n.finalidade === filtro.finalidade) &&
        (!filtro.uf || n.uf === filtro.uf) &&
        (!filtro.municipio || n.municipio === filtro.municipio) &&
        (!filtro.categoria ||
          (filtro.categoria === "-" ? !n.categoria : n.categoria === filtro.categoria)) &&
        (!filtro.transportadora || n.transportadora === filtro.transportadora) &&
        (!filtro.motorista || n.motorista === filtro.motorista) &&
        (!filtro.produto || n.produtos.split("; ").includes(filtro.produto)) &&
        (!filtro.soDevolucao ||
          (grupo === "devolucoes"
            ? true
            : Boolean((n as { nfsDevolucao?: string }).nfsDevolucao))) &&
        (!b ||
          [
            n.nf,
            n.nfOrigem,
            n.historico,
            n.cliente,
            n.clienteCodigo,
            n.cnpj,
            n.endereco,
            n.natureza,
            n.cfop,
            n.representante,
            n.pedidos,
            n.chave,
            n.transportadora,
            n.motorista,
            n.placas,
            n.produtos,
          ]
            .join(" ")
            .toLowerCase()
            .includes(b)),
    );
  }, [todas, filtro, grupo]);

  const validas = filtradas.filter((n) => !n.cancelada);
  const soma = (l: NotaLinha[]) => l.reduce((s, n) => s + (n.valorTotal || 0), 0);
  const kpi = {
    notas: filtradas.length,
    total: soma(validas),
    saidas: soma(validas.filter((n) => n.tipo === "Saída")),
    entradas: soma(validas.filter((n) => n.tipo === "Entrada")),
    canceladas: filtradas.length - validas.length,
    clientes: new Set(validas.map((n) => n.clienteCodigo || n.cliente)).size,
  };

  // ordenação e página
  const [sort, setSort] = useState("data");
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const ordenadas = useMemo(() => {
    const k = sort as keyof NotaLinha;
    return [...filtradas].sort((a, b) => {
      const x = a[k] ?? "";
      const y = b[k] ?? "";
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "pt-BR");
      return desc ? -c : c;
    });
  }, [filtradas, sort, desc]);
  const paginaAtual = Math.min(page, Math.max(0, Math.ceil(ordenadas.length / pageSize) - 1));
  const rows = ordenadas.slice(paginaAtual * pageSize, (paginaAtual + 1) * pageSize);

  const colunas: Coluna[] = [
    { key: "data", label: "Emissão", sort: true, render: (r) => dataBR(r["data"]) },
    { key: "nf", label: "NF", sort: true, align: "right", render: (r) => String(r["nf"] ?? "—") },
    { key: "serie", label: "Série" },
    { key: "tipo", label: "Tipo", sort: true },
    { key: "finalidade", label: "Finalidade", sort: true },
    {
      key: "situacao",
      label: "Situação",
      sort: true,
      render: (r) => (
        <Selo tom={r["cancelada"] ? "alerta" : r["situacao"] === "Autorizada" ? "bom" : "aviso"}>
          {String(r["situacao"] || "—")}
        </Selo>
      ),
    },
    { key: "cliente", label: "Cliente / Fornecedor", sort: true, className: "min-w-[220px]" },
    { key: "cnpj", label: "CNPJ/CPF" },
    { key: "municipio", label: "Município", sort: true },
    { key: "uf", label: "UF", sort: true },
    { key: "natureza", label: "Natureza da operação", sort: true, className: "min-w-[180px]" },
    { key: "cfop", label: "CFOP", sort: true },
    { key: "representante", label: "Representante", sort: true },
    { key: "pedidos", label: "Pedido" },
    {
      key: "produtos",
      label: "Produtos",
      className: "min-w-[220px]",
      render: (r) => (r["produtos"] ? String(r["produtos"]) : produtos.isFetching ? "…" : "—"),
    },
    { key: "categoria", label: "Categoria", sort: true },
    ...(grupo !== "devolucoes"
      ? ([
          {
            key: "nfsDevolucao",
            label: "NF de devolução",
            sort: true,
            render: (r) =>
              r["nfsDevolucao"] ? <Selo tom="alerta">{String(r["nfsDevolucao"])}</Selo> : "",
          },
        ] as Coluna[])
      : []),
    ...(grupo === "devolucoes"
      ? ([
          {
            key: "emitidaPor",
            label: "Emitida por",
            sort: true,
            render: (r) => (
              <Selo tom={r["emitidaPor"] === "Cliente" ? "aviso" : "neutro"}>
                {String(r["emitidaPor"] ?? "")}
              </Selo>
            ),
          },
          {
            key: "dataEntrada",
            label: "Entrada (lançamento)",
            sort: true,
            render: (r) => (r["dataEntrada"] ? dataBR(r["dataEntrada"]) : "—"),
          },
          { key: "tipoDevolucao", label: "Tipo de devolução", sort: true },
          { key: "nfOrigem", label: "NF devolvida", sort: true, className: "font-medium" },
          {
            key: "devData",
            label: "Emissão da NF devolvida",
            sort: true,
            render: (r) =>
              r["nfOrigem"] ? (devolvidas.isLoading ? "…" : dataBR(r["devData"])) : "—",
          },
          {
            key: "devValor",
            label: "Valor da NF devolvida",
            sort: true,
            align: "right",
            render: (r) =>
              r["devValor"] === null || r["devValor"] === undefined ? "—" : brl2(r["devValor"]),
          },
          { key: "devPedido", label: "Pedido da NF devolvida" },
          {
            key: "devDias",
            label: "Dias até devolver",
            sort: true,
            align: "right",
            render: (r) =>
              r["devDias"] === null || r["devDias"] === undefined ? "—" : String(r["devDias"]),
          },
        ] as Coluna[])
      : []),
    { key: "historico", label: "Histórico", className: "min-w-[220px]" },
    { key: "transportadora", label: "Transportadora", sort: true, className: "min-w-[180px]" },
    { key: "motorista", label: "Motorista", sort: true, className: "min-w-[180px]" },
    { key: "placas", label: "Placas" },
    { key: "fretePorConta", label: "Frete" },
    {
      key: "pesoLiquido",
      label: "Peso líq. (kg)",
      sort: true,
      align: "right",
      render: (r) => n0(r["pesoLiquido"]),
    },
    { key: "especie", label: "Espécie" },
    {
      key: "valorFrete",
      label: "Vlr frete",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorFrete"]),
    },
    {
      key: "valorTotal",
      label: "Valor total",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorTotal"]),
    },
    {
      key: "danfe",
      label: "DANFE",
      render: (r) =>
        r["origem"] === "nota" && !r["cancelada"] ? <ArquivoNfLink id={String(r["id"])} /> : "",
    },
  ];

  const [exportando, setExportando] = useState("");
  const [erroExport, setErroExport] = useState("");

  /** CSV com uma linha por produto da nota (itens lidos do WK em partes de 7 dias). */
  async function exportarCsv() {
    setErroExport("");
    try {
      const partes: [string, string][] = [];
      let d = new Date(`${periodo[0]}T12:00:00`);
      while (iso(d) <= periodo[1]) {
        const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6, 12);
        partes.push([iso(d), iso(f) < periodo[1] ? iso(f) : periodo[1]]);
        d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1, 12);
      }
      const itensPorNota = new Map<string, Awaited<ReturnType<typeof itensNotasWk>>>();
      for (const [i, [a, b]] of partes.entries()) {
        setExportando(`${i + 1}/${partes.length}`);
        for (const it of await itensNotasWk({ data: { inicio: a, fim: b } })) {
          const l = itensPorNota.get(it.notaId);
          if (l) l.push(it);
          else itensPorNota.set(it.notaId, [it]);
        }
      }
      const colunasCsv = colunas.filter((c) => c.key !== "danfe" && c.key !== "produtos");
      const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
      const cab = colunasCsv
        .map((c) => c.label)
        .concat([
          "Item",
          "Cód. produto",
          "Produto",
          "Un.",
          "CFOP do item",
          "Quantidade",
          "Valor do item",
          "Peso líquido (kg)",
          "Chave de acesso",
        ]);
      const linhas: string[][] = [];
      for (const n of ordenadas) {
        const base = colunasCsv.map((c) => {
          const v = n[c.key as keyof NotaLinha];
          if (c.key === "data") return dataBR(v);
          if (typeof v === "number") return v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
          return String(v ?? "");
        });
        const itens = itensPorNota.get(n.id) ?? [];
        if (!itens.length) linhas.push([...base, "", "", "", "", "", "", "", "", n.chave]);
        for (const it of itens)
          linhas.push([
            ...base,
            String(it.item),
            it.codigo,
            it.produto,
            it.unidade,
            it.cfop,
            num(it.quantidade),
            num(it.valorTotal),
            num(it.pesoLiquido),
            n.chave,
          ]);
      }
      const csv = [cab, ...linhas]
        .map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
        .join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      a.download = `notas-wk-por-produto_${periodo[0]}_${periodo[1]}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setErroExport(e instanceof Error ? e.message : String(e));
    } finally {
      setExportando("");
    }
  }

  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";

  return (
    <PageGuard page="wk_notas">
      <div className="space-y-3">
        <PageHeader
          title="Notas Fiscais"
          subtitle="Todas as notas fiscais do WK Radar: vendas, devoluções, bonificações e remessas"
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
              <Button
                variant="outline"
                onClick={() => void exportarCsv()}
                disabled={!ordenadas.length || Boolean(exportando)}
              >
                {exportando ? `Lendo produtos ${exportando}…` : "Exportar CSV (por produto)"}
              </Button>
            </div>
          }
        />

        <Painel
          title="Período"
          subtitle="As notas são lidas do WK mês a mês (até 12 meses por consulta)"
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
            Não foi possível ler as notas do WK: {erro}
          </div>
        ) : null}
        {erroExport ? (
          <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
            Não foi possível exportar com os produtos: {erroExport}
          </div>
        ) : null}

        {access?.isAdmin && q.data?.avisos.length ? (
          <AvisoTecnico titulo="Algumas rotas de cadastro do WK estão sem permissão (só administradores veem este aviso)">
            O usuário de sistema do WK ainda não tem permissão nestas rotas, por isso alguns nomes
            (cliente, representante, transportadora ou natureza) aparecem vazios:{" "}
            <span className="font-mono">{q.data.avisos.join(", ")}</span>
          </AvisoTecnico>
        ) : null}

        <Abas<GrupoNota>
          abas={GRUPOS.map((g) => ({
            key: g.key,
            label: `${g.label} (${contagemGrupo[g.key] ?? 0})`,
          }))}
          valor={grupo}
          onChange={(g) => {
            setGrupo(g);
            setPage(0);
            setAberta(null);
          }}
        />
        <p className="-mt-2 text-xs text-muted-foreground">
          {GRUPOS.find((g) => g.key === grupo)?.descricao}
        </p>

        <KpiGrid>
          <Kpi label="Notas" value={q.isLoading ? "…" : n0(kpi.notas)} hint="no filtro" />
          <Kpi
            label="Valor total"
            value={q.isLoading ? "…" : brlCurto(kpi.total)}
            hint="sem canceladas"
            tone="bom"
          />
          <Kpi label="Saídas" value={q.isLoading ? "…" : brlCurto(kpi.saidas)} />
          <Kpi label="Entradas" value={q.isLoading ? "…" : brlCurto(kpi.entradas)} />
          <Kpi
            label="Canceladas"
            value={q.isLoading ? "…" : n0(kpi.canceladas)}
            tone={kpi.canceladas ? "alerta" : "default"}
            hint="canceladas, inutilizadas ou denegadas"
          />
          <Kpi label="Clientes / fornecedores" value={q.isLoading ? "…" : n0(kpi.clientes)} />
        </KpiGrid>

        <Painel
          title="Todas as notas"
          subtitle="Escolha os filtros e clique em Filtrar (não leem o WK de novo)"
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              className="min-w-[240px] flex-1"
              placeholder="Buscar NF, cliente, produto, CNPJ, CFOP, pedido, representante…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => (e.key === "Enter" ? aplicarFiltro() : null)}
            />
            <select
              className={SELECT}
              value={tipo}
              onChange={(e) => {
                setTipo(e.target.value);
              }}
            >
              <option value="">Entradas e saídas</option>
              <option value="Saída">Saídas</option>
              <option value="Entrada">Entradas</option>
            </select>
            <select
              className={SELECT}
              value={finalidade}
              onChange={(e) => {
                setFinalidade(e.target.value);
              }}
            >
              <option value="">Todas as finalidades</option>
              {opcoes.finalidade.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={situacao}
              onChange={(e) => {
                setSituacao(e.target.value);
              }}
            >
              <option value="">Todas as situações</option>
              {opcoes.situacao.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={uf}
              onChange={(e) => {
                setUf(e.target.value);
                setMunicipio("");
              }}
            >
              <option value="">Todas as UFs</option>
              {opcoes.uf.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={municipio}
              onChange={(e) => {
                setMunicipio(e.target.value);
              }}
            >
              <option value="">
                {uf ? `Todos os municípios de ${uf}` : "Todos os municípios"}
              </option>
              {opcoes.municipios.map((o) => (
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
              <option value="-">Sem categoria</option>
            </select>
            <select
              className={`${SELECT} max-w-[240px]`}
              value={transportadora}
              onChange={(e) => setTransportadora(e.target.value)}
            >
              <option value="">Todas as transportadoras</option>
              {opcoes.transportadora.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[240px]`}
              value={motorista}
              onChange={(e) => setMotorista(e.target.value)}
            >
              <option value="">Todos os motoristas</option>
              {opcoes.motorista.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[280px]`}
              value={produto}
              onChange={(e) => setProduto(e.target.value)}
            >
              <option value="">
                {produtos.isFetching
                  ? `Carregando produtos…${progressoProd ? ` (${progressoProd})` : ""}`
                  : "Todos os produtos"}
              </option>
              {opcoes.produto.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            {grupo !== "devolucoes" ? (
              <label className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
                <input
                  type="checkbox"
                  checked={soDevolucao}
                  onChange={(e) => setSoDevolucao(e.target.checked)}
                />
                Só com devolução
              </label>
            ) : null}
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
            onRow={(r) => setAberta(r as unknown as NotaLinha)}
            carregando={q.isLoading}
            progresso={progresso ? `Lendo ${progresso}` : ""}
            vazio={erro ? "Sem dados." : "Nenhuma nota no período."}
          />
        </Painel>
        <DetalheWk
          tipo="nota"
          id={aberta?.id ?? null}
          titulo={aberta ? `NF ${aberta.nf ?? ""} · série ${aberta.serie}` : ""}
          subtitulo={
            aberta
              ? `${aberta.tipo} · ${aberta.finalidade} · emitida em ${dataBR(aberta.data)}`
              : ""
          }
          onFechar={() => setAberta(null)}
          resumo={
            aberta ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <CampoDetalhe label="Situação">
                  <Selo
                    tom={
                      aberta.cancelada
                        ? "alerta"
                        : aberta.situacao === "Autorizada"
                          ? "bom"
                          : "aviso"
                    }
                  >
                    {aberta.situacao}
                  </Selo>
                </CampoDetalhe>
                <CampoDetalhe label="Cliente / fornecedor">
                  {[aberta.cliente, aberta.uf].filter(Boolean).join(" · ")}
                </CampoDetalhe>
                <CampoDetalhe label="CNPJ/CPF">{aberta.cnpj}</CampoDetalhe>
                <div className="col-span-2 sm:col-span-4">
                  <CampoDetalhe label="Endereço">
                    {aberta.endereco}
                    {aberta.telefone ? ` · Tel. ${aberta.telefone}` : ""}
                  </CampoDetalhe>
                </div>
                <CampoDetalhe label="Representante">{aberta.representante}</CampoDetalhe>
                <CampoDetalhe label="Pedido">{aberta.pedidos}</CampoDetalhe>
                <CampoDetalhe label="NF de origem (devolução)">{aberta.nfOrigem}</CampoDetalhe>
                <CampoDetalhe label="Emitida por">
                  {aberta.emitidaPor}
                  {aberta.dataEntrada ? ` · lançada em ${dataBR(aberta.dataEntrada)}` : ""}
                </CampoDetalhe>
                <CampoDetalhe label="Transportadora">{aberta.transportadora}</CampoDetalhe>
                <CampoDetalhe label="Motorista">
                  {[aberta.motorista, aberta.placas].filter(Boolean).join(" · ")}
                </CampoDetalhe>
                <CampoDetalhe label="Valor total">{brl2(aberta.valorTotal)}</CampoDetalhe>
                <CampoDetalhe label="Chave de acesso">
                  <span className="break-all font-mono text-[11px]">{aberta.chave}</span>
                </CampoDetalhe>
              </div>
            ) : null
          }
        />
      </div>
    </PageGuard>
  );
}
