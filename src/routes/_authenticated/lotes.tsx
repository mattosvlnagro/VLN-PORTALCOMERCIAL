import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { jaNoCache } from "@/lib/cache-navegador";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
  AvisoTecnico,
  DadosWk,
  Kpi,
  KpiGrid,
  PageHeader,
  Painel,
  Selo,
  TabelaPaginada,
  Vazio,
  dataBR,
  n0,
  n2,
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { emParalelo, mesesDoPeriodo } from "@/lib/periodo";
import { movimentosLotesWk } from "@/lib/lotes.functions";
import type { MovLote } from "@/lib/lotes.server";

export const Route = createFileRoute("/_authenticated/lotes")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Lotes e validade — Portal Comercial WK" }] }),
});

/* ------------------------------ período ------------------------------ */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mesesAtras = (n: number): [string, string] => {
  const h = new Date();
  return [iso(new Date(h.getFullYear(), h.getMonth() - (n - 1), 1)), iso(h)];
};
const ATALHOS: { label: string; periodo: () => [string, string] }[] = [
  { label: "Últimos 3 meses", periodo: () => mesesAtras(3) },
  { label: "Últimos 6 meses", periodo: () => mesesAtras(6) },
  { label: "Últimos 12 meses", periodo: () => mesesAtras(12) },
];

/* ------------------------------ lote (soma dos movimentos) ------------------------------ */

type Situacao = "vencido" | "vencendo" | "ok" | "sem-validade" | "zerado";

interface Lote {
  chave: string;
  produtoId: string;
  produtoCodigo: string;
  produto: string;
  unidade: string;
  lote: string;
  fabricacao: string | null;
  validade: string | null;
  diasParaVencer: number | null;
  /** primeira entrada de origem (produção/compra) no período */
  primeiraEntrada: string | null;
  quantidadeInicial: number;
  entradas: number;
  saidas: number;
  saldo: number;
  /** o lote já existia antes do período: o saldo considera só os movimentos lidos */
  parcial: boolean;
  locais: string;
  ultimoMovimento: string | null;
  situacao: Situacao;
  movimentos: MovLote[];
}

const VENCENDO_DIAS = 30;
const DIA = 86_400_000;
const hojeIso = () => iso(new Date());

function montarLotes(movs: MovLote[]): Lote[] {
  const grupos = new Map<string, MovLote[]>();
  for (const m of movs) {
    const k = `${m.produtoId}|${m.lote}`;
    const g = grupos.get(k);
    if (g) g.push(m);
    else grupos.set(k, [m]);
  }
  const hoje = Date.parse(`${hojeIso()}T00:00:00Z`);
  const out: Lote[] = [];
  for (const [chave, lista] of grupos) {
    lista.sort((a, b) => (a.data ?? "").localeCompare(b.data ?? ""));
    const p = lista[0]!;
    let inicial = 0;
    let entradas = 0;
    let saidas = 0;
    let primeira: string | null = null;
    let fabricacao: string | null = null;
    let validade: string | null = null;
    const porLocal = new Map<string, number>();
    for (const m of lista) {
      const q = m.entrada ? m.quantidade : -m.quantidade;
      porLocal.set(m.local, (porLocal.get(m.local) ?? 0) + q);
      fabricacao = m.fabricacao ?? fabricacao;
      validade = m.validade ?? validade;
      if (m.transferencia) continue; // só troca de local
      if (m.entrada) entradas += m.quantidade;
      else saidas += m.quantidade;
      if (m.origem) {
        inicial += m.quantidade;
        primeira ??= m.data;
      }
    }
    const saldo = entradas - saidas;
    const dias = validade ? Math.round((Date.parse(`${validade}T00:00:00Z`) - hoje) / DIA) : null;
    const situacao: Situacao =
      saldo <= 0.0001
        ? "zerado"
        : dias === null
          ? "sem-validade"
          : dias < 0
            ? "vencido"
            : dias <= VENCENDO_DIAS
              ? "vencendo"
              : "ok";
    out.push({
      chave,
      produtoId: p.produtoId,
      produtoCodigo: p.produtoCodigo,
      produto: p.produto,
      unidade: p.unidade,
      lote: p.lote,
      fabricacao,
      validade,
      diasParaVencer: dias,
      primeiraEntrada: primeira,
      quantidadeInicial: inicial,
      entradas,
      saidas,
      saldo: Math.abs(saldo) < 0.0001 ? 0 : saldo,
      parcial: inicial === 0,
      locais: [...porLocal]
        .filter(([, q]) => q > 0.0001)
        .map(([l]) => l || "—")
        .join(", "),
      ultimoMovimento: lista[lista.length - 1]?.data ?? null,
      situacao,
      movimentos: lista,
    });
  }
  return out;
}

const SITUACAO: Record<Situacao, { label: string; tom: "bom" | "alerta" | "aviso" | "neutro" }> = {
  vencido: { label: "Vencido", tom: "alerta" },
  vencendo: { label: `Vence em até ${VENCENDO_DIAS} dias`, tom: "aviso" },
  ok: { label: "Dentro da validade", tom: "bom" },
  "sem-validade": { label: "Sem validade", tom: "neutro" },
  zerado: { label: "Sem saldo", tom: "neutro" },
};

const OPERACAO: Record<string, string> = {
  AjusteDeEntrada: "Ajuste de entrada",
  AjustePositivoInventario: "Ajuste positivo de inventário",
  Entrada: "Entrada",
  EntradaDaProducao: "Entrada da produção",
  EntradaPorDesmonte: "Entrada por desmonte",
  EntradaPorReclassificacao: "Entrada por reclassificação",
  EntradaPorTransferencia: "Entrada por transferência",
  EstornoDeSaidaPorDevolucao: "Devolução (estorno de saída)",
  RetornoReprocessoReparo: "Retorno de reprocesso",
  AjusteDeSaida: "Ajuste de saída",
  AjusteNegativoDeInventario: "Ajuste negativo de inventário",
  Saida: "Saída",
  BaixaParaProducao: "Baixa para produção",
  SaidaParaDesmonte: "Saída para desmonte",
  SaidaPorReclassificacao: "Saída por reclassificação",
  SaidaPorTransferencia: "Saída por transferência",
  EstornoDeEntradaPorDevolucao: "Devolução (estorno de entrada)",
  RemessaParaReprocessoReparo: "Remessa para reprocesso",
  BaixaPorPerda: "Baixa por perda",
};

type Aba = "saldo" | "vencendo" | "vencidos" | "todos";
const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const qtd = (v: number, un: string) => `${n2(v)}${un ? ` ${un}` : ""}`;

/* ------------------------------ página ------------------------------ */

function Pagina() {
  const { access } = useAccess();
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", () => mesesAtras(6));
  const [rascunho, setRascunho] = useState<[string, string]>(periodo);
  const atualizarAgora = useRef(false);
  const [progresso, setProgresso] = useState("");
  const queryClient = useQueryClient();

  const q = useQuery({
    queryKey: ["lotes-wk", periodo[0], periodo[1]],
    queryFn: async ({ queryKey }) => {
      const ja = await jaNoCache<{ movimentos: MovLote[]; avisos: string[]; lidoEm: string }>(
        queryClient,
        queryKey,
        atualizarAgora.current,
      );
      if (ja) return ja;
      const atualizar = atualizarAgora.current;
      atualizarAgora.current = false;
      const respostas = await emParalelo(
        mesesDoPeriodo(periodo[0], periodo[1]),
        ([a, b]) => movimentosLotesWk({ data: { inicio: a, fim: b, atualizar } }),
        2,
        (feitos, total) => setProgresso(total > 1 ? `${feitos} de ${total} meses` : ""),
      );
      const movimentos = new Map<string, MovLote>();
      const avisos = new Set<string>();
      let lidoEm = "";
      for (const r of respostas) {
        for (const m of r.movimentos)
          movimentos.set(m.id || `${m.lote}|${m.data}|${m.quantidade}`, m);
        r.avisos.forEach((v) => avisos.add(v));
        if (r.lidoEm > lidoEm) lidoEm = r.lidoEm;
      }
      setProgresso("");
      return { movimentos: [...movimentos.values()], avisos: [...avisos], lidoEm };
    },
    retry: false,
  });

  const lotes = useMemo(() => montarLotes(q.data?.movimentos ?? []), [q.data]);

  const [aba, setAba] = useEstadoSalvo<Aba>("aba", "saldo");
  const [produto, setProduto] = useEstadoSalvo("produto", "");
  const [busca, setBusca] = useState("");
  const [sort, setSort] = useEstadoSalvo("ordem", "validade");
  const [desc, setDesc] = useEstadoSalvo("desc", false);
  const [page, setPage] = useState(0);
  const [aberto, setAberto] = useState<string | null>(null);
  const pageSize = 50;

  const produtos = useMemo(
    () =>
      [...new Map(lotes.map((l) => [l.produtoId, l.produto])).entries()].sort((a, b) =>
        a[1].localeCompare(b[1]),
      ),
    [lotes],
  );

  const doProduto = useMemo(
    () => (produto ? lotes.filter((l) => l.produtoId === produto) : lotes),
    [lotes, produto],
  );
  const contagem = {
    saldo: doProduto.filter((l) => l.saldo > 0).length,
    vencendo: doProduto.filter((l) => l.situacao === "vencendo").length,
    vencidos: doProduto.filter((l) => l.situacao === "vencido").length,
    todos: doProduto.length,
  };

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return doProduto.filter((l) => {
      if (aba === "saldo" && l.saldo <= 0) return false;
      if (aba === "vencendo" && l.situacao !== "vencendo") return false;
      if (aba === "vencidos" && l.situacao !== "vencido") return false;
      if (!t) return true;
      return `${l.lote} ${l.produto} ${l.produtoCodigo} ${l.locais}`.toLowerCase().includes(t);
    });
  }, [doProduto, aba, busca]);

  const ordenados = useMemo(() => {
    const v = (l: Lote): string | number => {
      const x = l[sort as keyof Lote];
      if (sort === "validade" || sort === "fabricacao" || sort === "primeiraEntrada")
        return (x as string | null) ?? (desc ? "" : "9999-12-31");
      return typeof x === "number" ? x : String(x ?? "");
    };
    return [...filtrados].sort((a, b) => {
      const x = v(a);
      const y = v(b);
      const r =
        typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return desc ? -r : r;
    });
  }, [filtrados, sort, desc]);

  const paginaAtual = Math.min(page, Math.max(0, Math.ceil(ordenados.length / pageSize) - 1));
  const rows = ordenados.slice(paginaAtual * pageSize, (paginaAtual + 1) * pageSize);
  const selecionado = aberto ? lotes.find((l) => l.chave === aberto) : undefined;

  // saldo somado por unidade (produtos diferentes podem ter unidades diferentes)
  const saldoPorUnidade = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of doProduto) if (l.saldo > 0) m.set(l.unidade, (m.get(l.unidade) ?? 0) + l.saldo);
    return [...m.entries()];
  }, [doProduto]);

  const colunas: Coluna[] = [
    {
      key: "lote",
      label: "Lote",
      sort: true,
      render: (r) => <span className="font-mono text-xs font-semibold">{String(r["lote"])}</span>,
    },
    {
      key: "produto",
      label: "Produto",
      sort: true,
      render: (r) => (
        <div className="min-w-[180px]">
          <div className="font-medium">{String(r["produto"])}</div>
          {r["produtoCodigo"] ? (
            <div className="text-xs text-muted-foreground">{String(r["produtoCodigo"])}</div>
          ) : null}
        </div>
      ),
    },
    { key: "fabricacao", label: "Fabricação", sort: true, render: (r) => dataBR(r["fabricacao"]) },
    {
      key: "validade",
      label: "Validade",
      sort: true,
      render: (r) => {
        const d = r["diasParaVencer"] as number | null;
        return (
          <div>
            <div>{dataBR(r["validade"])}</div>
            {d !== null && (r["saldo"] as number) > 0 ? (
              <div
                className={
                  "text-xs " +
                  (d < 0
                    ? "text-[#B3261E]"
                    : d <= VENCENDO_DIAS
                      ? "text-[#8A5300]"
                      : "text-muted-foreground")
                }
              >
                {d < 0
                  ? `vencido há ${n0(-d)} dias`
                  : d === 0
                    ? "vence hoje"
                    : `faltam ${n0(d)} dias`}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "quantidadeInicial",
      label: "Qtd. inicial",
      sort: true,
      align: "right",
      render: (r) =>
        r["parcial"] ? (
          <span
            className="text-muted-foreground"
            title="A entrada do lote é anterior ao período consultado"
          >
            antes do período
          </span>
        ) : (
          qtd(r["quantidadeInicial"] as number, String(r["unidade"]))
        ),
    },
    {
      key: "saidas",
      label: "Saídas",
      sort: true,
      align: "right",
      render: (r) => qtd(r["saidas"] as number, String(r["unidade"])),
    },
    {
      key: "saldo",
      label: "Saldo",
      sort: true,
      align: "right",
      render: (r) => (
        <span className="font-semibold">
          {qtd(r["saldo"] as number, String(r["unidade"]))}
          {r["parcial"] ? (
            <span title="Saldo parcial: o lote entrou antes do período"> *</span>
          ) : null}
        </span>
      ),
    },
    { key: "locais", label: "Local", render: (r) => String(r["locais"] || "—") },
    {
      key: "situacao",
      label: "Situação",
      sort: true,
      render: (r) => {
        const s = SITUACAO[r["situacao"] as Situacao];
        return <Selo tom={s.tom}>{s.label}</Selo>;
      },
    },
  ];

  function exportarCsv() {
    const cab = [
      "Lote",
      "Código",
      "Produto",
      "Unidade",
      "Fabricação",
      "Validade",
      "Dias para vencer",
      "Qtd. inicial",
      "Entradas",
      "Saídas",
      "Saldo",
      "Saldo parcial",
      "Local",
      "Situação",
    ];
    const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
    const linhas = ordenados.map((l) => [
      l.lote,
      l.produtoCodigo,
      l.produto,
      l.unidade,
      dataBR(l.fabricacao),
      dataBR(l.validade),
      l.diasParaVencer ?? "",
      l.parcial ? "" : num(l.quantidadeInicial),
      num(l.entradas),
      num(l.saidas),
      num(l.saldo),
      l.parcial ? "sim" : "não",
      l.locais,
      SITUACAO[l.situacao].label,
    ]);
    const csv = [cab, ...linhas]
      .map((c) => c.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `lotes_${periodo[0]}_${periodo[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";
  const k = q.isLoading ? "…" : null;
  const parciais = doProduto.filter((l) => l.parcial && l.saldo !== 0).length;

  return (
    <PageGuard page="wk_lotes">
      <div className="space-y-3">
        <PageHeader
          title="Lotes e validade"
          subtitle="Saldo por lote, quantidade inicial e validade, a partir dos movimentos de estoque do WK"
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
              <Button variant="outline" onClick={exportarCsv} disabled={!ordenados.length}>
                Exportar CSV
              </Button>
            </div>
          }
        />

        <Painel
          title="Período dos movimentos"
          subtitle="O saldo soma as entradas e saídas do período: escolha um período que comece antes da entrada dos lotes (até 12 meses)"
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
              disabled={
                q.isFetching ||
                !rascunho[0] ||
                !rascunho[1] ||
                rascunho[0] > rascunho[1] ||
                (Date.parse(rascunho[1]) - Date.parse(rascunho[0])) / DIA > 366 ||
                (rascunho[0] === periodo[0] && rascunho[1] === periodo[1])
              }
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
            Não foi possível ler os movimentos de estoque do WK: {erro}
          </div>
        ) : null}
        {access?.isAdmin && q.data?.avisos.length ? (
          <AvisoTecnico titulo="Rota de locais de estoque sem permissão (só administradores veem este aviso)">
            O usuário de sistema do WK não tem permissão em{" "}
            <span className="font-mono">{q.data.avisos.join(", ")}</span>, por isso o local aparece
            com o código interno.
          </AvisoTecnico>
        ) : null}

        <KpiGrid>
          <Kpi
            label="Lotes com saldo"
            value={k ?? n0(contagem.saldo)}
            hint={`${n0(contagem.todos)} lotes movimentados no período`}
          />
          <Kpi
            label="Saldo em lotes"
            value={
              k ??
              (saldoPorUnidade.length
                ? saldoPorUnidade.map(([u, v]) => qtd(v, u)).join(" · ")
                : "0")
            }
            hint={
              saldoPorUnidade.length > 1
                ? "Somado por unidade"
                : produto
                  ? "Do produto escolhido"
                  : "Todos os produtos"
            }
          />
          <Kpi
            label={`Vencem em até ${VENCENDO_DIAS} dias`}
            value={k ?? n0(contagem.vencendo)}
            tone={contagem.vencendo ? "alerta" : "default"}
            hint="Lotes com saldo"
          />
          <Kpi
            label="Vencidos com saldo"
            value={k ?? n0(contagem.vencidos)}
            tone={contagem.vencidos ? "alerta" : "bom"}
          />
        </KpiGrid>

        <Painel
          title="Lotes"
          subtitle={
            parciais
              ? `* ${n0(parciais)} lote(s) entraram antes do período: saldo parcial. Aumente o período para ver o saldo completo.`
              : "Clique em um lote para ver os movimentos"
          }
          right={
            <div className="flex flex-wrap items-center gap-2">
              <select
                className={SELECT}
                value={produto}
                onChange={(e) => {
                  setProduto(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">Todos os produtos</option>
                {produtos.map(([id, nome]) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
              </select>
              <Input
                className="h-9 w-56"
                placeholder="Buscar lote, produto ou local"
                value={busca}
                onChange={(e) => {
                  setBusca(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          }
        >
          <div className="mb-3">
            <Abas<Aba>
              abas={[
                { key: "saldo", label: `Com saldo (${contagem.saldo})` },
                { key: "vencendo", label: `Vencendo (${contagem.vencendo})` },
                { key: "vencidos", label: `Vencidos (${contagem.vencidos})` },
                { key: "todos", label: `Todos (${contagem.todos})` },
              ]}
              valor={aba}
              onChange={(a) => {
                setAba(a);
                setPage(0);
              }}
            />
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
            onSort={(c) => {
              if (c === sort) setDesc((d) => !d);
              else {
                setSort(c);
                setDesc(c !== "validade" && c !== "lote" && c !== "produto");
              }
              setPage(0);
            }}
            onRow={(r) => setAberto((a) => (a === r["chave"] ? null : String(r["chave"])))}
            carregando={q.isLoading}
            progresso={progresso}
            vazio={erro ? "Sem dados." : "Nenhum lote encontrado para este filtro."}
          />
        </Painel>

        {selecionado ? <DetalheLote lote={selecionado} onFechar={() => setAberto(null)} /> : null}
      </div>
    </PageGuard>
  );
}

function DetalheLote({ lote, onFechar }: { lote: Lote; onFechar: () => void }) {
  let acumulado = 0;
  const linhas = lote.movimentos.map((m) => {
    if (!m.transferencia) acumulado += m.entrada ? m.quantidade : -m.quantidade;
    return { m, acumulado };
  });
  return (
    <Painel
      title={`Lote ${lote.lote} · ${lote.produto}`}
      subtitle={`Fabricação ${dataBR(lote.fabricacao)} · Validade ${dataBR(lote.validade)} · Qtd. inicial ${
        lote.parcial ? "antes do período" : qtd(lote.quantidadeInicial, lote.unidade)
      } · Saldo ${qtd(lote.saldo, lote.unidade)}`}
      right={
        <Button size="sm" variant="outline" onClick={onFechar}>
          Fechar
        </Button>
      }
    >
      {linhas.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Data</th>
                <th className="py-2 pr-3 font-medium">Movimento</th>
                <th className="py-2 pr-3 font-medium">Documento</th>
                <th className="py-2 pr-3 font-medium">Local</th>
                <th className="py-2 pr-3 text-right font-medium">Quantidade</th>
                <th className="py-2 text-right font-medium">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map(({ m, acumulado: s }) => (
                <tr
                  key={m.id || `${m.data}${m.operacao}${m.quantidade}`}
                  className="border-b last:border-0"
                >
                  <td className="py-2 pr-3">{dataBR(m.data)}</td>
                  <td className="py-2 pr-3">{OPERACAO[m.operacao] ?? m.operacao}</td>
                  <td className="py-2 pr-3">{m.documento || "—"}</td>
                  <td className="py-2 pr-3">{m.local || "—"}</td>
                  <td
                    className={
                      "py-2 pr-3 text-right tabular-nums " +
                      (m.transferencia
                        ? "text-muted-foreground"
                        : m.entrada
                          ? "text-[#1F6B35]"
                          : "text-[#B3261E]")
                    }
                  >
                    {m.entrada ? "+" : "−"}
                    {qtd(m.quantidade, lote.unidade)}
                  </td>
                  <td className="py-2 text-right tabular-nums">{qtd(s, lote.unidade)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Vazio>Sem movimentos.</Vazio>
      )}
    </Painel>
  );
}
