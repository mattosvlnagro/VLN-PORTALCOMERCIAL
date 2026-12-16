import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Link2, Pencil, Plus, RefreshCw, Search, Truck, Upload } from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
  Kpi,
  KpiGrid,
  PageHeader,
  Painel,
  Selo,
  TabelaPaginada,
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
import {
  CargaVeiculo,
  HorariosVeiculo,
  OrdensVeiculo,
  QuadroCadencia,
} from "@/components/cadencia-quadro";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import transportadorasWk from "@/lib/transportadoras-wk.json";
import {
  excluirVeiculoCadencia,
  historicoCadencia,
  importarPlanilhaCadencia,
  linkPublicoCadencia,
  listarCadencia,
  mudarStatusCadencia,
  novoLinkPublicoCadencia,
  salvarVeiculoCadencia,
  type DadosVeiculo,
  type Movimento,
  type StatusCadencia,
  type VeiculoCadencia,
} from "@/lib/cadencia.functions";
import {
  listarOrdens,
  pesosProdutos,
  vincularOrdemVeiculo,
  type Ordem,
} from "@/lib/ordens.functions";
import { listarRegrasPallet } from "@/lib/paletizacao.functions";
import { baixarOrdem, baixarOrdens } from "@/lib/ordem-imprimir";
import { lerPlanilhaCadencia, type ResultadoLeitura } from "@/lib/cadencia-planilha";
import {
  ATIVO,
  ORDEM_STATUS,
  STATUS,
  infoStatus,
  statusDoMovimento,
  dataCurta,
  diaHora,
  duracao,
  hora,
  PLACA_OK,
  conjuntoPlacas,
  destinosVeiculo,
  formatarPlaca,
  produtosVeiculo,
  isoDia,
  num,
  pad,
  proximo,
} from "@/lib/cadencia-ui";

export const Route = createFileRoute("/_authenticated/cadencia")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Cadência — Portal Comercial WK" }] }),
});

/** datetime-local (hora do navegador) */
const paraLocal = (s: string) => {
  const d = s ? new Date(s) : new Date();
  return `${isoDia(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const OPERACOES = ["VENDA", "COMPRA", "TRANSFERÊNCIA", "REMESSA", "DEVOLUÇÃO", "OUTRA"];
const TRANSPORTADORAS = [...new Set(Object.values(transportadorasWk as Record<string, string>))];

type Aba = "quadro" | "planilha";

/** Peso e paletização para o PDF das ordens. */
function useDadosPdf() {
  const pesos = useQuery({
    queryKey: ["produtos-peso"],
    queryFn: () => pesosProdutos(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const regras = useQuery({
    queryKey: ["regras-paletizacao"],
    queryFn: () => listarRegrasPallet(),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  return { pesos: pesos.data ?? {}, regras: regras.data?.regras };
}

/* ------------------------------ página ------------------------------ */

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(access?.isAdmin || access?.editPages.includes("wk_cadencia"));
  const podeOrdens = Boolean(access?.isAdmin || access?.editPages.includes("wk_ordens"));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const pdf = useDadosPdf();
  // finalizados/cancelados aparecem na planilha a partir desta data
  const [desde, setDesde] = useEstadoSalvo("desde", () => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return isoDia(d);
  });
  const q = useQuery({
    queryKey: ["cadencia", desde],
    queryFn: () => listarCadencia({ data: { desde } }),
    refetchInterval: 30_000, // balança, logística e fábrica veem as mudanças uns dos outros
    staleTime: 15_000,
    retry: false,
  });
  // relógio para os tempos de espera
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const [aba, setAba] = useEstadoSalvo<Aba>("aba", "quadro");
  const [busca, setBusca] = useState("");
  const [movimento, setMovimento] = useEstadoSalvo<"" | Movimento>("movimento", "");
  const [statusFiltro, setStatusFiltro] = useState<"" | StatusCadencia | "ATIVOS">("");
  const [editando, setEditando] = useState<VeiculoCadencia | "novo" | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [verLink, setVerLink] = useState(false);
  const [verImportar, setVerImportar] = useState(false);
  const [erroAcao, setErroAcao] = useState("");
  const [ocupado, setOcupado] = useState("");

  const todos = useMemo(() => q.data?.veiculos ?? [], [q.data]);
  const ordens = useMemo(() => q.data?.ordens ?? {}, [q.data]);
  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return todos.filter((v) => {
      if (movimento && v.movimento !== movimento) return false;
      if (statusFiltro === "ATIVOS" ? !ATIVO(v.status) : statusFiltro && v.status !== statusFiltro)
        return false;
      if (!t) return true;
      const ocs = (ordens[v.id] ?? []).map((o) => `#${o.numero} ${o.numero}`).join(" ");
      return `${v.placa} ${v.placaCarreta} ${v.placaCentral} ${v.motorista} ${v.transportadora} ${produtosVeiculo(v, ordens[v.id] ?? [])} ${destinosVeiculo(v, ordens[v.id] ?? [])} ${v.pedido} ${v.operacao} ${ocs}`
        .toLowerCase()
        .includes(t);
    });
  }, [todos, ordens, busca, movimento, statusFiltro]);
  const ativos = useMemo(() => filtrados.filter((v) => ATIVO(v.status)), [filtrados]);

  const hoje = isoDia(new Date());
  const contar = (f: (v: VeiculoCadencia) => boolean) => ativos.filter(f).length;
  const maiorEspera = (f: (v: VeiculoCadencia) => boolean) => {
    const l = ativos.filter(f);
    if (!l.length) return "";
    const v = l.reduce((a, b) => (Date.parse(a.statusEm) < Date.parse(b.statusEm) ? a : b));
    return `maior espera: ${duracao(v.statusEm)} (${v.placa})`;
  };
  const embCarga = contar((v) => v.status === "EMBARQUE" && v.movimento === "CARREGAR");
  const embDesc = contar((v) => v.status === "EMBARQUE" && v.movimento === "DESCARREGAR");
  const finalizadosHoje = filtrados.filter(
    (v) => v.status === "FINALIZADO" && v.saida && isoDia(new Date(v.saida)) === hoje,
  ).length;

  async function mudar(v: VeiculoCadencia, status: StatusCadencia) {
    setErroAcao("");
    setOcupado(v.id);
    try {
      await mudarStatusCadencia({ data: { id: v.id, status } });
      await qc.invalidateQueries({ queryKey: ["cadencia"] });
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado("");
    }
  }
  const imprimir = (o: Ordem) =>
    void baixarOrdem(o, pdf.pesos, pdf.regras).catch((e: unknown) =>
      setErroAcao(e instanceof Error ? e.message : String(e)),
    );

  const selecionado = aberto ? todos.find((v) => v.id === aberto) : undefined;
  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";
  const k = q.isLoading ? "…" : null;

  return (
    <PageGuard page="wk_cadencia">
      <div className="space-y-4">
        <PageHeader
          title="Cadência"
          subtitle="Movimentação de veículos de carga e descarga no pátio da Vila Nova"
          right={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => void q.refetch()}
                disabled={q.isFetching}
                title="Atualiza sozinho a cada 30 segundos"
              >
                <RefreshCw className={"mr-1.5 h-4 w-4 " + (q.isFetching ? "animate-spin" : "")} />
                {q.data?.lidoEm ? `Atualizado ${hora(q.data.lidoEm)}` : "Atualizar"}
              </Button>
              <Button
                variant="outline"
                onClick={() => exportarCsv(filtrados, ordens)}
                disabled={!filtrados.length}
              >
                Exportar CSV
              </Button>
              {access?.isAdmin ? (
                <>
                  <Button variant="outline" onClick={() => setVerImportar(true)}>
                    <Upload className="mr-1.5 h-4 w-4" />
                    Importar planilha
                  </Button>
                  <Button variant="outline" onClick={() => setVerLink(true)}>
                    <Link2 className="mr-1.5 h-4 w-4" />
                    Link público
                  </Button>
                </>
              ) : null}
              {podeEditar ? (
                <Button onClick={() => setEditando("novo")}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Check-in
                </Button>
              ) : null}
            </div>
          }
        />

        {erro ? <Aviso>{erro}</Aviso> : null}
        {erroAcao ? <Aviso>{erroAcao}</Aviso> : null}

        <KpiGrid>
          <Kpi
            label="Check-in"
            value={k ?? contar((v) => v.status === "CHECKIN")}
            hint={maiorEspera((v) => v.status === "CHECKIN") || "Motoristas que chegaram"}
          />
          <Kpi
            label="No pátio"
            value={k ?? contar((v) => v.status === "PATIO")}
            hint={maiorEspera((v) => v.status === "PATIO") || "Com ordem de carregamento"}
          />
          <Kpi
            label="Embarque"
            value={k ?? embCarga + embDesc}
            tone="bom"
            hint={`Carregando: ${embCarga} · Descarregando: ${embDesc}`}
          />
          <Kpi
            label="Aguardando pedido"
            value={k ?? contar((v) => v.status === "AGUARDANDO_PEDIDO")}
            tone={contar((v) => v.status === "AGUARDANDO_PEDIDO") ? "alerta" : "default"}
            hint={
              maiorEspera((v) => v.status === "AGUARDANDO_PEDIDO") ||
              "Carregados aguardando faturar"
            }
          />
          <Kpi
            label="Finalizados hoje"
            value={k ?? finalizadosHoje}
            hint={`${ativos.length} veículo(s) no fluxo agora`}
          />
        </KpiGrid>

        <div className="flex flex-wrap items-center gap-2">
          <Abas<Aba>
            abas={[
              { key: "quadro", label: `Quadro (${ativos.length})` },
              { key: "planilha", label: `Planilha (${filtrados.length})` },
            ]}
            valor={aba}
            onChange={setAba}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="h-9 w-64 pl-8"
              placeholder="Placa, motorista, ordem, destino…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <select
            className={SELECT}
            value={movimento}
            onChange={(e) => setMovimento(e.target.value as "" | Movimento)}
          >
            <option value="">Carga e descarga</option>
            <option value="CARREGAR">Só carregar</option>
            <option value="DESCARREGAR">Só descarregar</option>
          </select>
          {aba === "planilha" ? (
            <>
              <select
                className={SELECT}
                value={statusFiltro}
                onChange={(e) => setStatusFiltro(e.target.value as "" | StatusCadencia | "ATIVOS")}
              >
                <option value="">Todos os status</option>
                <option value="ATIVOS">Em andamento</option>
                {ORDEM_STATUS.map((s) => (
                  <option key={s} value={s}>
                    {STATUS[s].label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Finalizados desde
                <Input
                  type="date"
                  className="h-9 w-40"
                  value={desde}
                  onChange={(e) => e.target.value && setDesde(e.target.value)}
                />
              </label>
            </>
          ) : null}
        </div>

        {aba === "quadro" ? (
          <QuadroCadencia
            veiculos={filtrados}
            ordens={ordens}
            carregando={q.isLoading}
            podeEditar={podeEditar}
            ocupadoId={ocupado}
            onAbrir={(v) => setAberto(v.id)}
            onEditar={(v) => setEditando(v)}
            onMudar={(v, s) => void mudar(v, s)}
            onImprimir={imprimir}
          />
        ) : (
          <Planilha
            lista={filtrados}
            ordens={ordens}
            carregando={q.isLoading}
            onAbrir={(id) => setAberto(id)}
          />
        )}

        {editando ? (
          <FormVeiculo
            veiculo={editando === "novo" ? null : editando}
            historicos={todos}
            onFechar={() => setEditando(null)}
            onSalvo={() => {
              setEditando(null);
              void qc.invalidateQueries({ queryKey: ["cadencia"] });
            }}
          />
        ) : null}
        {selecionado ? (
          <DetalheVeiculo
            v={selecionado}
            ordens={ordens[selecionado.id] ?? []}
            podeEditar={podeEditar}
            podeOrdens={podeOrdens}
            podeExcluir={Boolean(access?.isAdmin)}
            onFechar={() => setAberto(null)}
            onEditar={() => {
              setAberto(null);
              setEditando(selecionado);
            }}
            onMudar={(s) => void mudar(selecionado, s)}
            onImprimir={imprimir}
            onBaixarTodas={() =>
              void baixarOrdens(
                ordens[selecionado.id] ?? [],
                pdf.pesos,
                pdf.regras,
                `ordens-${selecionado.placa}-${isoDia(new Date())}.pdf`,
              )
            }
            onGerarOrdem={() =>
              void navigate({ to: "/ordens", search: { veiculo: selecionado.id } })
            }
            onAlterado={() => void qc.invalidateQueries({ queryKey: ["cadencia"] })}
            onExcluido={() => {
              setAberto(null);
              void qc.invalidateQueries({ queryKey: ["cadencia"] });
            }}
          />
        ) : null}
        {verLink ? <LinkPublico onFechar={() => setVerLink(false)} /> : null}
        {verImportar ? (
          <ImportarPlanilha
            onFechar={() => setVerImportar(false)}
            onImportado={() => void qc.invalidateQueries({ queryKey: ["cadencia"] })}
          />
        ) : null}
      </div>
    </PageGuard>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
      {children}
    </div>
  );
}

/* ------------------------------ planilha ------------------------------ */

function Planilha({
  lista,
  ordens,
  carregando,
  onAbrir,
}: {
  lista: VeiculoCadencia[];
  ordens: Record<string, Ordem[]>;
  carregando: boolean;
  onAbrir: (id: string) => void;
}) {
  const [sort, setSort] = useEstadoSalvo("planilha-ordem", "checkin");
  const [desc, setDesc] = useEstadoSalvo("planilha-desc", true);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const ordenados = useMemo(() => {
    const v = (x: VeiculoCadencia) => {
      if (sort === "status") return ORDEM_STATUS.indexOf(x.status);
      const y = x[sort as keyof VeiculoCadencia];
      return typeof y === "number" ? y : String(y ?? "");
    };
    return [...lista].sort((a, b) => {
      const x = v(a);
      const y = v(b);
      const r =
        typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return desc ? -r : r;
    });
  }, [lista, sort, desc]);
  const pagina = Math.min(page, Math.max(0, Math.ceil(ordenados.length / pageSize) - 1));
  const tHora = (k: string) => (r: Record<string, unknown>) => (
    <span className="whitespace-nowrap tabular-nums">{diaHora(r[k] as string | null)}</span>
  );
  const colunas: Coluna[] = [
    {
      key: "placa",
      label: "Cavalo",
      sort: true,
      render: (r) => <b className="whitespace-nowrap font-mono">{String(r["placa"])}</b>,
    },
    {
      key: "placaCarreta",
      label: "Carreta",
      sort: true,
      render: (r) => (
        <span className="whitespace-nowrap font-mono">{String(r["placaCarreta"] || "—")}</span>
      ),
    },
    {
      key: "placaCentral",
      label: "Central",
      sort: true,
      render: (r) => (
        <span className="whitespace-nowrap font-mono">{String(r["placaCentral"] || "—")}</span>
      ),
    },
    { key: "motorista", label: "Motorista", sort: true },
    { key: "transportadora", label: "Transportadora", sort: true },
    {
      key: "capacidade",
      label: "Cap. (t)",
      sort: true,
      align: "right",
      render: (r) => num(r["capacidade"] as number | null),
    },
    {
      key: "movimento",
      label: "Movimento",
      sort: true,
      render: (r) => (r["movimento"] === "CARREGAR" ? "Carregar" : "Descarregar"),
    },
    {
      key: "produto",
      label: "Produto",
      sort: true,
      render: (r) => (
        <b className="block max-w-[260px]">
          {produtosVeiculo(r as unknown as VeiculoCadencia, ordens[String(r["id"])] ?? []) || "—"}
        </b>
      ),
    },
    {
      key: "destino",
      label: "Destino / origem",
      sort: true,
      render: (r) => (
        <span className="block max-w-[260px]">
          {destinosVeiculo(r as unknown as VeiculoCadencia, ordens[String(r["id"])] ?? []) || "—"}
        </span>
      ),
    },
    {
      key: "operacao",
      label: "Operação",
      sort: true,
      render: (r) => (
        <span
          className={
            "font-semibold " +
            (r["operacao"] === "VENDA"
              ? "text-[#B3261E]"
              : r["operacao"] === "COMPRA"
                ? "text-[#0E7490]"
                : "")
          }
        >
          {String(r["operacao"] || "—")}
        </span>
      ),
    },
    {
      key: "ordens",
      label: "Ordens",
      render: (r) => (ordens[String(r["id"])] ?? []).map((o) => `#${o.numero}`).join(", ") || "—",
    },
    { key: "checkin", label: "Check-in", sort: true, render: tHora("checkin") },
    { key: "patioEm", label: "Pátio", sort: true, render: tHora("patioEm") },
    { key: "embarqueEm", label: "Embarque", sort: true, render: tHora("embarqueEm") },
    {
      key: "aguardandoPedidoEm",
      label: "Aguard. pedido",
      sort: true,
      render: tHora("aguardandoPedidoEm"),
    },
    { key: "saida", label: "Saída", sort: true, render: tHora("saida") },
    {
      key: "pesoLiquido",
      label: "Peso líq. (t)",
      sort: true,
      align: "right",
      render: (r) => num(r["pesoLiquido"] as number | null),
    },
    {
      key: "status",
      label: "Status",
      sort: true,
      render: (r) => {
        const s = infoStatus(r["status"] as StatusCadencia, String(r["movimento"]));
        return (
          <div>
            <Selo tom={s.tom}>{s.curto.toUpperCase()}</Selo>
            {ATIVO(r["status"] as StatusCadencia) ? (
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                há {duracao(String(r["statusEm"]))}
              </div>
            ) : null}
          </div>
        );
      },
    },
  ];
  return (
    <Painel
      title="Planilha de movimentações"
      subtitle="Mesmas colunas do controle em Excel, com o horário de cada etapa · clique numa linha para ver as ordens e o histórico"
    >
      <TabelaPaginada
        colunas={colunas}
        rows={
          ordenados.slice(pagina * pageSize, (pagina + 1) * pageSize) as unknown as Record<
            string,
            unknown
          >[]
        }
        total={ordenados.length}
        page={pagina}
        pageSize={pageSize}
        onPage={setPage}
        sort={sort}
        desc={desc}
        onSort={(c) => {
          if (c === sort) setDesc((d) => !d);
          else {
            setSort(c);
            setDesc(!["placa", "motorista", "transportadora", "produto", "destino"].includes(c));
          }
          setPage(0);
        }}
        onRow={(r) => onAbrir(String(r["id"]))}
        carregando={carregando}
        vazio="Nenhum veículo para este filtro."
      />
    </Painel>
  );
}

function exportarCsv(lista: VeiculoCadencia[], ordens: Record<string, Ordem[]>) {
  const dh = (s: string | null) => (s ? `${dataCurta(s)} ${hora(s)}` : "");
  const cab = [
    "Placa cavalo",
    "Placa carreta",
    "Placa central",
    "Motorista",
    "Transportadora",
    "Cap. veículo",
    "Empresa",
    "Movimento",
    "Produto",
    "Destino",
    "Operação",
    "Ordens",
    "Ordens geradas em",
    "Check-in",
    "Pátio",
    "Embarque",
    "Aguardando pedido",
    "Saída",
    "Peso entrada (t)",
    "Peso saída (t)",
    "Peso líquido (t)",
    "Status",
    "Observação",
  ];
  const linhas = lista.map((v) => {
    const ocs = ordens[v.id] ?? [];
    return [
      v.placa,
      v.placaCarreta,
      v.placaCentral,
      v.motorista,
      v.transportadora,
      v.capacidade == null ? "" : v.capacidade.toLocaleString("pt-BR"),
      v.empresa,
      v.movimento,
      produtosVeiculo(v, ocs),
      destinosVeiculo(v, ocs),
      v.operacao,
      ocs.map((o) => o.numero).join(", "),
      ocs.map((o) => dh(o.criadoEm)).join(", "),
      dh(v.checkin),
      dh(v.patioEm),
      dh(v.embarqueEm),
      dh(v.aguardandoPedidoEm),
      dh(v.saida),
      v.pesoEntrada == null ? "" : v.pesoEntrada.toLocaleString("pt-BR"),
      v.pesoSaida == null ? "" : v.pesoSaida.toLocaleString("pt-BR"),
      v.pesoLiquido == null ? "" : v.pesoLiquido.toLocaleString("pt-BR"),
      infoStatus(v.status, v.movimento).label.toUpperCase(),
      v.observacao,
    ];
  });
  const csv = [cab, ...linhas]
    .map((c) => c.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `cadencia_${isoDia(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ------------------------------ detalhe do veículo ------------------------------ */

function DetalheVeiculo({
  v,
  ordens,
  podeEditar,
  podeOrdens,
  podeExcluir,
  onFechar,
  onEditar,
  onMudar,
  onImprimir,
  onBaixarTodas,
  onGerarOrdem,
  onAlterado,
  onExcluido,
}: {
  v: VeiculoCadencia;
  ordens: Ordem[];
  podeEditar: boolean;
  podeOrdens: boolean;
  podeExcluir: boolean;
  onFechar: () => void;
  onEditar: () => void;
  onMudar: (s: StatusCadencia) => void;
  onImprimir: (o: Ordem) => void;
  onBaixarTodas: () => void;
  onGerarOrdem: () => void;
  onAlterado: () => void;
  onExcluido: () => void;
}) {
  const h = useQuery({
    queryKey: ["cadencia-historico", v.id, v.status],
    queryFn: () => historicoCadencia({ data: { id: v.id } }),
    retry: false,
  });
  // ordens já geradas e ainda sem veículo (para ligar a este)
  const livres = useOrdensSemVeiculo(podeOrdens);
  const semVeiculo = livres.data ?? [];
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const s = infoStatus(v.status, v.movimento);
  const prox = proximo(v);
  const hist = h.data ?? [];

  async function ligar(ordemId: string, veiculoId: string | null) {
    setErro("");
    setOcupado(true);
    try {
      await vincularOrdemVeiculo({ data: { ordemId, veiculoId } });
      void livres.refetch();
      onAlterado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o ? onFechar() : null)}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Truck className="h-5 w-5" />
            <span className="font-mono">{conjuntoPlacas(v)}</span>
            <Selo tom={s.tom}>{s.label}</Selo>
          </DialogTitle>
          <DialogDescription>
            {v.movimento === "CARREGAR" ? "Carregar" : "Descarregar"} ·{" "}
            {v.operacao || "sem operação"} · {v.transportadora || "sem transportadora"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
          <Campo r="Motorista" v={v.motorista} />
          <Campo r="Capacidade" v={v.capacidade == null ? "" : `${num(v.capacidade)} t`} />
          <Campo r="Empresa" v={v.empresa} />
          {v.pesoEntrada != null || v.pesoSaida != null || v.pesoLiquido != null ? (
            <Campo
              r="Pesos da balança (entrada / saída / líquido)"
              v={`${num(v.pesoEntrada)} / ${num(v.pesoSaida)} / ${num(v.pesoLiquido)} t`}
            />
          ) : null}
          {v.pedido ? <Campo r="Pedido (observação)" v={v.pedido} /> : null}
          {v.observacao ? <Campo r="Observação" v={v.observacao} /> : null}
        </div>

        <Secao titulo={ordens.length ? "Carga (das ordens de carregamento)" : "Carga"}>
          <CargaVeiculo v={v} ordens={ordens} />
        </Secao>

        <Secao titulo="Horário de cada etapa">
          <HorariosVeiculo v={v} ordens={ordens} />
          <p className="mt-2 text-xs text-muted-foreground">
            Tempo total desde o check-in:{" "}
            {duracao(v.checkin, v.saida ? Date.parse(v.saida) : Date.now())}
          </p>
        </Secao>

        {v.movimento === "DESCARREGAR" && !ordens.length ? null : (
          <Secao
            titulo={`Ordens de carregamento (${ordens.length})`}
            direita={
              podeOrdens ? (
                <Button size="sm" variant="outline" onClick={onGerarOrdem}>
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Gerar ordem
                </Button>
              ) : null
            }
          >
            <OrdensVeiculo
              ordens={ordens}
              onImprimir={onImprimir}
              onBaixarTodas={onBaixarTodas}
              {...(podeOrdens
                ? {
                    acoes: (o: Ordem) => (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-muted-foreground"
                        disabled={ocupado}
                        onClick={() => void ligar(o.id, null)}
                        title="Tira a ordem deste veículo (a ordem continua existindo)"
                      >
                        Desligar
                      </Button>
                    ),
                  }
                : {})}
            />
            {podeOrdens ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  {semVeiculo.length
                    ? "Adicionar ordem em aberto que já existe:"
                    : livres.isLoading
                      ? "Lendo as ordens…"
                      : "Nenhuma ordem em aberto sem veículo para adicionar."}
                </span>
                <select
                  className={SELECT + (semVeiculo.length ? "" : " hidden")}
                  value=""
                  disabled={ocupado}
                  onChange={(e) => e.target.value && void ligar(e.target.value, v.id)}
                >
                  <option value="">Escolha a ordem…</option>
                  {semVeiculo.map((o) => (
                    <option key={o.id} value={o.id}>
                      {rotuloOrdem(o)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </Secao>
        )}

        <Secao titulo="Histórico de status">
          {h.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : hist.length ? (
            <ol className="space-y-1">
              {hist.map((x, i) => (
                <li key={`${x.em}${i}`} className="flex items-center gap-2 text-sm">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: STATUS[x.status]?.cor }}
                  />
                  <span className="w-40 font-medium">
                    {STATUS[x.status] ? infoStatus(x.status, v.movimento).label : x.status}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{diaHora(x.em)}</span>
                  {x.por ? (
                    <span className="ml-auto truncate text-xs text-muted-foreground">{x.por}</span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">Sem histórico.</p>
          )}
        </Secao>

        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {podeEditar && prox ? (
            <Button onClick={() => onMudar(prox)}>
              Mover para {infoStatus(prox, v.movimento).label}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          ) : null}
          {podeEditar ? (
            <>
              <Button variant="outline" onClick={onEditar}>
                <Pencil className="mr-1.5 h-4 w-4" />
                Editar
              </Button>
              <select
                className={SELECT}
                value=""
                onChange={(e) => e.target.value && onMudar(e.target.value as StatusCadencia)}
                title="Mover para qualquer status"
              >
                <option value="">Mover para…</option>
                {statusDoMovimento(v.movimento)
                  .filter((x) => x !== v.status)
                  .map((x) => (
                    <option key={x} value={x}>
                      {infoStatus(x, v.movimento).label}
                    </option>
                  ))}
              </select>
            </>
          ) : null}
          {podeExcluir ? (
            confirmar ? (
              <span className="ml-auto flex items-center gap-2 text-sm">
                Excluir de vez?
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setErro("");
                    excluirVeiculoCadencia({ data: { id: v.id } })
                      .then(onExcluido)
                      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)));
                  }}
                >
                  Sim, excluir
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmar(false)}>
                  Não
                </Button>
              </span>
            ) : (
              <Button
                variant="ghost"
                className="ml-auto text-muted-foreground"
                onClick={() => setConfirmar(true)}
              >
                Excluir
              </Button>
            )
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Secao({
  titulo,
  direita,
  children,
}: {
  titulo: string;
  direita?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <b className="text-xs uppercase tracking-wide text-muted-foreground">{titulo}</b>
        {direita}
      </div>
      {children}
    </div>
  );
}

function Campo({ r, v }: { r: string; v: string }) {
  return (
    <div>
      <span className="text-xs text-muted-foreground">{r}</span>
      <div className="font-medium">{v || "—"}</div>
    </div>
  );
}

/* ------------------------------ link público ------------------------------ */

function LinkPublico({ onFechar }: { onFechar: () => void }) {
  const q = useQuery({
    queryKey: ["cadencia-link"],
    queryFn: () => linkPublicoCadencia(),
    retry: false,
  });
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const url = q.data?.token ? `${window.location.origin}/cadencia-publica/${q.data.token}` : "";

  async function novo(revogar: boolean) {
    setErro("");
    setOcupado(true);
    try {
      await novoLinkPublicoCadencia({ data: { revogar } });
      await q.refetch();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o ? onFechar() : null)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Link público da Cadência</DialogTitle>
          <DialogDescription>
            Para a fábrica acompanhar sem login: mostra o quadro e permite imprimir as ordens. Não
            permite alterar nada. Quem tiver o link consegue ver — gere um novo se ele vazar (o
            anterior para de funcionar).
          </DialogDescription>
        </DialogHeader>
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : url ? (
          <div className="space-y-2">
            <Input
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Criado em {diaHora(q.data?.criadoEm)}
              {q.data?.por ? ` por ${q.data.por}` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  void navigator.clipboard.writeText(url).then(() => {
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 2000);
                  })
                }
              >
                {copiado ? "Copiado!" : "Copiar link"}
              </Button>
              <Button variant="outline" asChild>
                <a href={url} target="_blank" rel="noreferrer">
                  Abrir
                </a>
              </Button>
              <Button variant="outline" disabled={ocupado} onClick={() => void novo(false)}>
                Gerar outro link
              </Button>
              <Button
                variant="ghost"
                className="text-[#B3261E]"
                disabled={ocupado}
                onClick={() => void novo(true)}
              >
                Desativar
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Nenhum link ativo.</p>
            <Button disabled={ocupado} onClick={() => void novo(false)}>
              Criar link público
            </Button>
          </div>
        )}
        {erro || (q.error instanceof Error ? q.error.message : "") ? (
          <p className="text-sm text-[#B3261E]">
            {erro || (q.error instanceof Error ? q.error.message : "")}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ formulário ------------------------------ */

/** Ordens já geradas (abertas ou carregadas) que ainda não estão em nenhum veículo. */
function useOrdensSemVeiculo(ativo: boolean) {
  return useQuery({
    queryKey: ["ordens-sem-veiculo"],
    queryFn: async () =>
      (await listarOrdens({ data: { status: "todas" } })).filter(
        (o) => !o.veiculoId && o.status === "aberta",
      ),
    enabled: ativo,
    staleTime: 30_000,
    retry: false,
  });
}
const rotuloOrdem = (o: Ordem) => {
  const clientes = [...new Set(o.cargas.flatMap((c) => c.itens.map((i) => i.cliente)))];
  return `#${o.numero} · ${o.transportadora} · ${clientes.slice(0, 2).join(", ")}${clientes.length > 2 ? "…" : ""} · gerada ${diaHora(o.criadoEm)}${o.status === "carregada" ? " · carregada" : ""}`;
};

function FormVeiculo({
  veiculo,
  historicos,
  onFechar,
  onSalvo,
}: {
  veiculo: VeiculoCadencia | null;
  historicos: VeiculoCadencia[];
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [f, setF] = useState<DadosVeiculo>(() =>
    veiculo
      ? {
          id: veiculo.id,
          placa: veiculo.placa,
          placaCarreta: veiculo.placaCarreta,
          placaCentral: veiculo.placaCentral,
          motorista: veiculo.motorista,
          transportadora: veiculo.transportadora,
          capacidade: veiculo.capacidade,
          empresa: veiculo.empresa,
          movimento: veiculo.movimento,
          produto: veiculo.produto,
          destino: veiculo.destino,
          operacao: veiculo.operacao,
          pedido: veiculo.pedido,
          checkin: paraLocal(veiculo.checkin),
          status: veiculo.status,
          observacao: veiculo.observacao,
        }
      : {
          id: null,
          placa: "",
          placaCarreta: "",
          placaCentral: "",
          motorista: "",
          transportadora: "",
          capacidade: null,
          empresa: "VNA",
          movimento: "CARREGAR",
          produto: "",
          destino: "",
          operacao: "VENDA",
          pedido: "",
          checkin: paraLocal(""),
          status: "CHECKIN",
          observacao: "",
        },
  );
  const [cap, setCap] = useState(veiculo?.capacidade == null ? "" : String(veiculo.capacidade));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const set = <K extends keyof DadosVeiculo>(k: K, v: DadosVeiculo[K]) =>
    setF((x) => ({ ...x, [k]: v }));

  // sugestões a partir do que já foi lançado
  const unicos = (k: keyof VeiculoCadencia) =>
    [...new Set(historicos.map((v) => String(v[k] ?? "")).filter(Boolean))].sort();
  const sugTransp = [...new Set([...unicos("transportadora"), ...TRANSPORTADORAS])];

  /** placa já conhecida: preenche carreta, central, motorista, transportadora e capacidade */
  function completarPlaca() {
    if (veiculo) return;
    const p = formatarPlaca(f.placa);
    const ant = historicos
      .filter((v) => v.placa === p)
      .sort((a, b) => Date.parse(b.checkin) - Date.parse(a.checkin))[0];
    if (!ant) return;
    setF((x) => ({
      ...x,
      placaCarreta: x.placaCarreta || ant.placaCarreta,
      placaCentral: x.placaCentral || ant.placaCentral,
      motorista: x.motorista || ant.motorista,
      transportadora: x.transportadora || ant.transportadora,
    }));
    if (!cap && ant.capacidade != null) setCap(String(ant.capacidade));
  }

  async function salvar() {
    setErro("");
    for (const [nome, pl] of [
      ["do cavalo", f.placa],
      ["da carreta", f.placaCarreta],
      ["da central", f.placaCentral],
    ] as const)
      if ((pl || nome === "do cavalo") && !PLACA_OK.test(pl))
        return setErro(`Placa ${nome} incompleta: use o formato AAA-0000 (ou AAA-0A00).`);
    setSalvando(true);
    try {
      await salvarVeiculoCadencia({
        data: {
          ...f,
          capacidade: cap.trim() ? Number(cap.replace(",", ".")) : null,
          checkin: new Date(f.checkin).toISOString(),
        },
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o && !salvando ? onFechar() : null)}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{veiculo ? `Editar ${veiculo.placa}` : "Check-in de veículo"}</DialogTitle>
          <DialogDescription>
            O motorista chegou: registre o veículo (substitui a linha da planilha). As ordens de
            carregamento são adicionadas depois, no detalhe do veículo (produtos e destinos vêm
            delas).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
            <Rotulo t="Placa do cavalo *">
              <Input
                value={f.placa}
                onChange={(e) => set("placa", formatarPlaca(e.target.value))}
                onBlur={completarPlaca}
                placeholder="AAA-0000"
                maxLength={8}
                className="font-mono uppercase"
                autoFocus={!veiculo}
              />
            </Rotulo>
            <Rotulo t="Placa da carreta">
              <Input
                value={f.placaCarreta}
                onChange={(e) => set("placaCarreta", formatarPlaca(e.target.value))}
                placeholder="AAA-0000"
                maxLength={8}
                className="font-mono uppercase"
              />
            </Rotulo>
            <Rotulo t="Placa da central (se houver)">
              <Input
                value={f.placaCentral}
                onChange={(e) => set("placaCentral", formatarPlaca(e.target.value))}
                placeholder="AAA-0000"
                maxLength={8}
                className="font-mono uppercase"
              />
            </Rotulo>
          </div>
          <Rotulo t="Motorista">
            <Input
              value={f.motorista}
              onChange={(e) => set("motorista", e.target.value.toUpperCase())}
              list="cad-motoristas"
              className="uppercase"
            />
          </Rotulo>
          <Rotulo t="Transportadora">
            <Input
              value={f.transportadora}
              onChange={(e) => set("transportadora", e.target.value)}
              list="cad-transp"
            />
          </Rotulo>
          <Rotulo t="Movimento">
            <select
              className={SELECT + " w-full"}
              value={f.movimento}
              onChange={(e) => {
                const m = e.target.value as Movimento;
                setF((x) => ({
                  ...x,
                  movimento: m,
                  operacao:
                    !veiculo && (x.operacao === "VENDA" || x.operacao === "COMPRA")
                      ? m === "CARREGAR"
                        ? "VENDA"
                        : "COMPRA"
                      : x.operacao,
                  destino:
                    !veiculo && m === "DESCARREGAR" && !x.destino
                      ? "VILA NOVA AGROINDUSTRIAL"
                      : x.destino,
                }));
              }}
            >
              <option value="CARREGAR">Carregar</option>
              <option value="DESCARREGAR">Descarregar</option>
            </select>
          </Rotulo>
          <Rotulo t="Empresa">
            <Input
              value={f.empresa}
              onChange={(e) => set("empresa", e.target.value.toUpperCase())}
            />
          </Rotulo>
          <Rotulo t="Operação">
            <select
              className={SELECT + " w-full"}
              value={f.operacao}
              onChange={(e) => set("operacao", e.target.value)}
            >
              <option value="">—</option>
              {[...new Set([...OPERACOES, f.operacao].filter(Boolean))].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </Rotulo>
          <Rotulo t="Check-in (chegada) *">
            <Input
              type="datetime-local"
              value={f.checkin}
              onChange={(e) => set("checkin", e.target.value)}
            />
          </Rotulo>
          <Rotulo t="Status">
            <select
              className={SELECT + " w-full"}
              value={f.status}
              onChange={(e) => set("status", e.target.value as StatusCadencia)}
            >
              {statusDoMovimento(f.movimento).map((s) => (
                <option key={s} value={s}>
                  {infoStatus(s, f.movimento).label}
                </option>
              ))}
            </select>
          </Rotulo>
        </div>
        <datalist id="cad-motoristas">
          {unicos("motorista").map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <datalist id="cad-transp">
          {sugTransp.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : veiculo ? "Salvar alterações" : "Registrar check-in"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Rotulo({ t, children }: { t: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-muted-foreground">
      {t}
      <div className="mt-1">{children}</div>
    </label>
  );
}

/* ------------------------------ importar planilha (histórico) ------------------------------ */

function ImportarPlanilha({
  onFechar,
  onImportado,
}: {
  onFechar: () => void;
  onImportado: () => void;
}) {
  const [lendo, setLendo] = useState(false);
  const [leitura, setLeitura] = useState<ResultadoLeitura | null>(null);
  const [progresso, setProgresso] = useState("");
  const [resultado, setResultado] = useState<{ incluidas: number; ignoradas: number } | null>(null);
  const [erro, setErro] = useState("");
  const [importando, setImportando] = useState(false);

  async function ler(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro("");
    setLeitura(null);
    setResultado(null);
    setLendo(true);
    try {
      setLeitura(await lerPlanilhaCadencia(arquivo));
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setLendo(false);
    }
  }

  async function importar() {
    if (!leitura) return;
    setErro("");
    setImportando(true);
    let incluidas = 0;
    let ignoradas = 0;
    try {
      const lote = 150; // lotes pequenos: a checagem de repetidas vai na URL
      for (let i = 0; i < leitura.linhas.length; i += lote) {
        setProgresso(
          `${Math.min(i + lote, leitura.linhas.length).toLocaleString("pt-BR")} de ${leitura.linhas.length.toLocaleString("pt-BR")} linhas`,
        );
        const r = await importarPlanilhaCadencia({
          data: { linhas: leitura.linhas.slice(i, i + lote) },
        });
        incluidas += r.incluidas;
        ignoradas += r.ignoradas;
      }
      setResultado({ incluidas, ignoradas });
      onImportado();
    } catch (e) {
      setErro(
        `${e instanceof Error ? e.message : String(e)} (já gravadas: ${incluidas}; pode importar de novo, as repetidas são ignoradas)`,
      );
    } finally {
      setImportando(false);
      setProgresso("");
    }
  }

  const cont = (st: StatusCadencia) => leitura?.linhas.filter((l) => l.status === st).length ?? 0;
  return (
    <Dialog open onOpenChange={(o) => (!o && !importando ? onFechar() : null)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar histórico da planilha</DialogTitle>
          <DialogDescription>
            Escolha a planilha &quot;CONTROLE DE OPERAÇÕES&quot; (.xlsb ou .xlsx). Cada linha vira
            um veículo na Cadência, com os horários de check-in, 1ª pesagem (embarque), 2ª pesagem
            (carregado) e entrega da NF (saída) e os pesos. Pode importar de novo depois: linhas já
            importadas são ignoradas.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="file"
          accept=".xlsb,.xlsx,.xls"
          disabled={lendo || importando}
          onChange={(e) => void ler(e.target.files?.[0])}
        />
        {lendo ? (
          <p className="text-sm text-muted-foreground">
            Lendo a planilha… arquivos grandes (.xlsb) podem levar cerca de 1 minuto.
          </p>
        ) : null}
        {leitura ? (
          <div className="space-y-2 rounded-xl border p-3 text-sm">
            <p>
              <b>{leitura.linhas.length.toLocaleString("pt-BR")}</b> linhas · de{" "}
              {dataCurta(leitura.de)} a {dataCurta(leitura.ate)}
            </p>
            <p className="text-muted-foreground">
              Finalizados: {cont("FINALIZADO").toLocaleString("pt-BR")} · em andamento:{" "}
              {leitura.linhas.length - cont("FINALIZADO") - cont("CANCELADO")} (veículos em
              andamento que já estão na Cadência com a mesma placa não são duplicados)
            </p>
            {leitura.avisos.length ? (
              <details>
                <summary className="cursor-pointer text-[#8A5300]">
                  {leitura.avisos.length} aviso(s) da planilha
                </summary>
                <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-xs text-muted-foreground">
                  {leitura.avisos.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
        {resultado ? (
          <p className="rounded-lg bg-[#E3F1E4] px-3 py-2 text-sm text-[#1F6B35]">
            Importação concluída: {resultado.incluidas.toLocaleString("pt-BR")} incluída(s),{" "}
            {resultado.ignoradas.toLocaleString("pt-BR")} já existiam ou foram ignoradas. Para ver o
            histórico, use a aba Planilha e ajuste &quot;Finalizados desde&quot;.
          </p>
        ) : null}
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={importando}>
            Fechar
          </Button>
          <Button
            onClick={() => void importar()}
            disabled={!leitura || importando || Boolean(resultado)}
          >
            {importando
              ? `Importando… ${progresso}`
              : `Importar ${leitura ? leitura.linhas.length.toLocaleString("pt-BR") : ""} linhas`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
