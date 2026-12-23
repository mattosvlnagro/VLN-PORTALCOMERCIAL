import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Link2, Pencil, Plus, RefreshCw, Search, Truck, Upload } from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import { Abas, Kpi, KpiGrid, PageHeader, Selo } from "@/components/painel";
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
  ListaCadencia,
  OrdensVeiculo,
  QuadroCadencia,
} from "@/components/cadencia-quadro";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { cpfValido, formatarCpf, nomeCompleto, soDigitos } from "@/lib/motorista";
import transportadorasWk from "@/lib/transportadoras-wk.json";
import {
  excluirVeiculoCadencia,
  redirecionarVeiculoCadencia,
  historicoCadencia,
  importarPlanilhaCadencia,
  linkPublicoCadencia,
  listarCadencia,
  listarMotoristasCadencia,
  salvarMotoristaCadencia,
  type Motorista,
  mudarStatusCadencia,
  novoLinkPublicoCadencia,
  salvarVeiculoCadencia,
  sinalizarVeiculoCadencia,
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
import { indiceRegras, REGRAS_PADRAO } from "@/lib/paletizacao";
import { baixarOrdem, baixarOrdens } from "@/lib/ordem-imprimir";
import { lerPlanilhaCadencia, type ResultadoLeitura } from "@/lib/cadencia-planilha";
import {
  ATIVO,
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

type Aba = "quadro" | "lista";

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
  const regra = useMemo(() => indiceRegras(pdf.regras ?? REGRAS_PADRAO), [pdf.regras]);
  // finalizados/cancelados são carregados a partir desta data (7 dias atrás)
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
  const [editando, setEditando] = useState<VeiculoCadencia | "novo" | null>(null);
  const [sinalizando, setSinalizando] = useState<VeiculoCadencia | null>(null);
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
      if (!t) return true;
      const ocs = (ordens[v.id] ?? []).map((o) => `#${o.numero} ${o.numero}`).join(" ");
      return `${v.placa} ${v.placaCarreta} ${v.placaCentral} ${v.motorista} ${v.transportadora} ${produtosVeiculo(v, ordens[v.id] ?? [])} ${destinosVeiculo(v, ordens[v.id] ?? [])} ${v.pedido} ${v.operacao} ${ocs}`
        .toLowerCase()
        .includes(t);
    });
  }, [todos, ordens, busca, movimento]);
  const ativos = useMemo(() => filtrados.filter((v) => ATIVO(v.status)), [filtrados]);
  const admin = Boolean(access?.isAdmin);
  // Lista: em aberto com ordem criada + todas as descargas (sem check-in).
  // Administrador vê também, no fim, os já carregados (finalizados desde a data escolhida).
  // administrador escolhe: todos, só os pendentes (em aberto) ou só os carregados
  const [verLista, setVerLista] = useEstadoSalvo<"todos" | "pendentes" | "carregados">(
    "lista-ver",
    "todos",
  );
  const veiculosLista = useMemo(() => {
    const abertos = filtrados.filter(
      (v) =>
        ATIVO(v.status) &&
        v.status !== "CHECKIN" &&
        (v.movimento === "DESCARREGAR" ||
          (ordens[v.id] ?? []).some((o) => o.status !== "cancelada")),
    );
    if (!admin || verLista === "pendentes") return abertos;
    const quando = (v: VeiculoCadencia) => Date.parse(v.saida || v.checkin);
    const carregados = filtrados
      .filter((v) => v.status === "FINALIZADO" && v.movimento === "CARREGAR")
      .sort((a, b) => quando(b) - quando(a));
    return verLista === "carregados" ? carregados : [...abertos, ...carregados];
  }, [filtrados, ordens, admin, verLista]);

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
      if (status === "FINALIZADO") {
        // as ordens do veículo passam para "carregada"
        void qc.invalidateQueries({ queryKey: ["ordens"] });
        void qc.invalidateQueries({ queryKey: ["reservas-ordens"] });
      }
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
      <div className="space-y-3">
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
              <Button variant="outline" onClick={() => setVerLink(true)}>
                <Link2 className="mr-1.5 h-4 w-4" />
                Link público
              </Button>
              {access?.isAdmin ? (
                <Button variant="outline" onClick={() => setVerImportar(true)}>
                  <Upload className="mr-1.5 h-4 w-4" />
                  Importar planilha
                </Button>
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
            label="Aguardando laudo"
            value={k ?? contar((v) => v.status === "AGUARDANDO_LAUDO")}
            hint={
              maiorEspera((v) => v.status === "AGUARDANDO_LAUDO") || "Carregados aguardando laudo"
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
              { key: "lista", label: `Lista (${veiculosLista.length})` },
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
        </div>

        {aba === "quadro" ? (
          <QuadroCadencia
            veiculos={filtrados}
            ordens={ordens}
            carregando={q.isLoading}
            podeEditar={podeEditar}
            ocupadoId={ocupado}
            pesos={pdf.pesos}
            regra={regra}
            onAbrir={(v) => setAberto(v.id)}
            onEditar={(v) => setEditando(v)}
            onSinalizar={(v) => setSinalizando(v)}
            onMudar={(v, s) => void mudar(v, s)}
            onImprimir={imprimir}
          />
        ) : (
          <>
            {admin ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <div className="flex gap-1">
                  {(
                    [
                      ["todos", "Todos"],
                      ["pendentes", "Somente pendentes"],
                      ["carregados", "Somente carregados"],
                    ] as const
                  ).map(([k, t]) => (
                    <Button
                      key={k}
                      size="sm"
                      variant={verLista === k ? "default" : "outline"}
                      className="h-8"
                      onClick={() => setVerLista(k)}
                    >
                      {t}
                    </Button>
                  ))}
                </div>
                {verLista !== "pendentes" ? (
                  <label className="flex items-center gap-2">
                    Carregados com check-in desde
                    <Input
                      type="date"
                      className="h-8 w-40"
                      value={desde}
                      onChange={(e) => e.target.value && setDesde(e.target.value)}
                    />
                  </label>
                ) : null}
              </div>
            ) : null}
            <ListaCadencia
              onImprimir={imprimir}
              veiculos={veiculosLista}
              ordens={ordens}
              carregando={q.isLoading}
              pesos={pdf.pesos}
              regra={regra}
              onAbrir={(v) => setAberto(v.id)}
            />
          </>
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
        {sinalizando ? (
          <SinalizarVeiculo
            veiculo={sinalizando}
            onFechar={() => setSinalizando(null)}
            onSalvo={() => {
              setSinalizando(null);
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
        {verLink ? (
          <LinkPublico podeGerar={Boolean(access?.isAdmin)} onFechar={() => setVerLink(false)} />
        ) : null}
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
  const [destinoRedir, setDestinoRedir] = useState("");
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
            {v.redirecionadoPara ? (
              <Selo tom="aviso">Redirecionado para {v.redirecionadoPara}</Selo>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {v.movimento === "CARREGAR" ? "Carregar" : "Descarregar"} ·{" "}
            {v.operacao || "sem operação"} · {v.transportadora || "sem transportadora"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
          <Campo r="Motorista" v={v.motorista} />
          {v.movimento === "DESCARREGAR" ? (
            <Campo
              r="Quantidade descarregada"
              v={v.quantidadeDescarga == null ? "" : `${num(v.quantidadeDescarga)} t`}
            />
          ) : (
            <Campo r="Capacidade" v={v.capacidade == null ? "" : `${num(v.capacidade)} t`} />
          )}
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
          {/* podeExcluir = administrador */}
          {podeExcluir &&
          v.movimento === "CARREGAR" &&
          !["FINALIZADO", "CANCELADO"].includes(v.status) ? (
            destinoRedir ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                Redirecionar para <b>{destinoRedir}</b> e finalizar aqui?
                <Button
                  size="sm"
                  disabled={ocupado}
                  onClick={() => {
                    setErro("");
                    setOcupado(true);
                    redirecionarVeiculoCadencia({ data: { id: v.id, para: destinoRedir } })
                      .then(() => {
                        onAlterado();
                        onFechar();
                      })
                      .catch((e: unknown) => setErro(e instanceof Error ? e.message : String(e)))
                      .finally(() => setOcupado(false));
                  }}
                >
                  Sim, redirecionar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDestinoRedir("")}>
                  Não
                </Button>
              </span>
            ) : (
              <select
                className={SELECT}
                value=""
                onChange={(e) => setDestinoRedir(e.target.value)}
                title="O veículo vai carregar em outro local e é finalizado aqui"
              >
                <option value="">Redirecionar para…</option>
                {["ETO", "ETL", "MEJER"].map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            )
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

function LinkPublico({ podeGerar, onFechar }: { podeGerar: boolean; onFechar: () => void }) {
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
            Para a fábrica e a balança acompanharem sem login: mostra o quadro e a lista e permite
            imprimir as ordens. Não permite alterar nada. Quem tiver o link consegue ver
            {podeGerar ? " — gere um novo se ele vazar (o anterior para de funcionar)." : "."}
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
              {podeGerar ? (
                <>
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
                </>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {podeGerar
                ? "Nenhum link ativo."
                : "Nenhum link ativo. Peça a um administrador para criar o link público."}
            </p>
            {podeGerar ? (
              <Button disabled={ocupado} onClick={() => void novo(false)}>
                Criar link público
              </Button>
            ) : null}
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
          motoristaId: veiculo.motoristaId,
          transportadora: veiculo.transportadora,
          capacidade: veiculo.capacidade,
          quantidadeDescarga: veiculo.quantidadeDescarga,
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
          motoristaId: "",
          transportadora: "",
          capacidade: null,
          quantidadeDescarga: null,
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
  const [qtdDesc, setQtdDesc] = useState(
    veiculo?.quantidadeDescarga == null ? "" : String(veiculo.quantidadeDescarga).replace(".", ","),
  );
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const qc = useQueryClient();
  const motQ = useQuery({
    queryKey: ["cadencia-motoristas"],
    queryFn: () => listarMotoristasCadencia(),
    staleTime: 60_000,
  });
  const motoristas = motQ.data?.motoristas ?? [];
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
    const cad =
      (ant.motoristaId && motoristas.find((m) => m.id === ant.motoristaId && m.ativo)) ||
      motoristas.find((m) => m.ativo && m.nome.toUpperCase() === ant.motorista.toUpperCase());
    setF((x) => ({
      ...x,
      motorista: x.motoristaId ? x.motorista : cad ? cad.nome : x.motorista,
      motoristaId: x.motoristaId || (cad ? cad.id : ""),
      placaCarreta: x.placaCarreta || ant.placaCarreta,
      placaCentral: x.placaCentral || ant.placaCentral,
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
    const trocouMotorista = !veiculo || f.motorista.trim() !== veiculo.motorista.trim();
    if (f.movimento === "CARREGAR" && trocouMotorista && !f.motoristaId)
      return setErro("Selecione um motorista cadastrado (ou cadastre um novo).");
    if (f.movimento === "DESCARREGAR" && !f.produto.trim())
      return setErro("Informe o produto da descarga.");
    const qd = Number(qtdDesc.replace(/\./g, "").replace(",", "."));
    if (f.movimento === "DESCARREGAR" && !(qd > 0))
      return setErro("Informe a quantidade da descarga (em toneladas).");
    setSalvando(true);
    try {
      await salvarVeiculoCadencia({
        data: {
          ...f,
          capacidade: cap.trim() ? Number(cap.replace(",", ".")) : null,
          quantidadeDescarga: f.movimento === "DESCARREGAR" ? qd : null,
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
          {f.movimento === "DESCARREGAR" ? (
            <Rotulo t="Motorista (descarga não exige cadastro)">
              <Input
                value={f.motorista}
                onChange={(e) =>
                  setF((x) => ({ ...x, motorista: e.target.value.toUpperCase(), motoristaId: "" }))
                }
                className="uppercase"
              />
            </Rotulo>
          ) : (
            <Rotulo t="Motorista cadastrado *">
              <CampoMotorista
                motoristas={motoristas}
                valorId={f.motoristaId}
                texto={f.motorista}
                legado={!!veiculo && !f.motoristaId}
                onEscolher={(m) => setF((x) => ({ ...x, motorista: m.nome, motoristaId: m.id }))}
                onLimpar={() => setF((x) => ({ ...x, motorista: "", motoristaId: "" }))}
                onNovo={(m) => {
                  void qc.invalidateQueries({ queryKey: ["cadencia-motoristas"] });
                  setF((x) => ({ ...x, motorista: m.nome, motoristaId: m.id }));
                }}
              />
            </Rotulo>
          )}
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
                  // carga exige motorista cadastrado: o nome digitado na descarga não vale
                  motorista: m === "CARREGAR" && !x.motoristaId ? "" : x.motorista,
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
          {f.movimento === "DESCARREGAR" ? (
            <>
              <Rotulo t="Produto da descarga *">
                <Input
                  value={f.produto}
                  onChange={(e) => set("produto", e.target.value.toUpperCase())}
                  list="cad-produtos"
                  placeholder="Ex.: RBD, AGL, PKO…"
                  className="uppercase"
                />
              </Rotulo>
              <Rotulo t="Quantidade descarregada (t) *">
                <Input
                  value={qtdDesc}
                  onChange={(e) => setQtdDesc(e.target.value.replace(/[^0-9.,]/g, ""))}
                  inputMode="decimal"
                  placeholder="Ex.: 28,500"
                />
              </Rotulo>
            </>
          ) : null}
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
        <datalist id="cad-produtos">
          {[...new Set([...unicos("produto"), "RBD", "AGL", "PKO", "CPO"])].map((x) => (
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

/** Escolha do motorista entre os cadastrados + cadastro rápido (nome completo, CPF e CNH). */
function CampoMotorista({
  motoristas,
  valorId,
  texto,
  legado,
  onEscolher,
  onLimpar,
  onNovo,
}: {
  motoristas: Motorista[];
  valorId: string;
  texto: string;
  legado: boolean;
  onEscolher: (m: Motorista) => void;
  onLimpar: () => void;
  onNovo: (m: Motorista) => void;
}) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const escolhido = motoristas.find((m) => m.id === valorId);
  const q = busca.trim().toUpperCase();
  const qd = soDigitos(busca);
  const achados = motoristas
    .filter((m) => m.ativo || m.id === valorId)
    .filter((m) => !q || m.nome.toUpperCase().includes(q) || (qd && m.cpf.includes(qd)))
    .slice(0, 8);

  if (valorId || (legado && texto)) {
    return (
      <div className="flex items-center gap-2">
        <div className="min-h-9 flex-1 rounded-md border px-3 py-2 text-sm">
          <div className="font-medium uppercase">{escolhido?.nome ?? texto}</div>
          {escolhido ? (
            <div className="text-xs text-muted-foreground">
              CPF {formatarCpf(escolhido.cpf)} · CNH {escolhido.cnh}
            </div>
          ) : legado ? (
            <div className="text-xs text-muted-foreground">Registro antigo (sem cadastro)</div>
          ) : null}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onLimpar}>
          Trocar
        </Button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Input
        value={busca}
        onChange={(e) => {
          setBusca(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        placeholder="Buscar por nome ou CPF…"
      />
      {aberto ? (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-background shadow-md">
          {achados.map((m) => (
            <button
              type="button"
              key={m.id}
              className="block w-full px-3 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => {
                onEscolher(m);
                setBusca("");
                setAberto(false);
              }}
            >
              <span className="font-medium uppercase">{m.nome}</span>
              <span className="ml-2 text-xs text-muted-foreground">{formatarCpf(m.cpf)}</span>
            </button>
          ))}
          {achados.length === 0 ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">
              Nenhum motorista encontrado.
            </div>
          ) : null}
          <button
            type="button"
            className="flex w-full items-center gap-1 border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-muted"
            onClick={() => {
              setCadastrando(true);
              setAberto(false);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Cadastrar novo motorista
          </button>
        </div>
      ) : null}
      {cadastrando ? (
        <NovoMotorista
          nomeInicial={q && !qd ? q : ""}
          onFechar={() => setCadastrando(false)}
          onSalvo={(m) => {
            setCadastrando(false);
            onNovo(m);
          }}
        />
      ) : null}
    </div>
  );
}

function NovoMotorista({
  nomeInicial,
  onFechar,
  onSalvo,
}: {
  nomeInicial: string;
  onFechar: () => void;
  onSalvo: (m: Motorista) => void;
}) {
  const [nome, setNome] = useState(nomeInicial);
  const [cpf, setCpf] = useState("");
  const [cnh, setCnh] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro("");
    if (!nomeCompleto(nome.trim())) return setErro("Informe o nome completo (nome e sobrenome).");
    if (!cpfValido(soDigitos(cpf))) return setErro("CPF inválido.");
    const c = soDigitos(cnh);
    if (c.length < 9 || c.length > 12) return setErro("Número da CNH inválido (9 a 12 dígitos).");
    setSalvando(true);
    try {
      const r = await salvarMotoristaCadencia({ data: { nome, cpf, cnh } });
      onSalvo(r.motorista);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o && !salvando ? onFechar() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cadastrar motorista</DialogTitle>
          <DialogDescription>
            Nome completo, CPF e número da carteira de habilitação (CNH).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Rotulo t="Nome completo *">
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value.toUpperCase())}
              className="uppercase"
              autoFocus
            />
          </Rotulo>
          <Rotulo t="CPF *">
            <Input
              value={cpf}
              onChange={(e) => setCpf(formatarCpf(e.target.value))}
              inputMode="numeric"
              placeholder="000.000.000-00"
              maxLength={14}
            />
          </Rotulo>
          <Rotulo t="Nº da CNH *">
            <Input
              value={cnh}
              onChange={(e) => setCnh(soDigitos(e.target.value).slice(0, 12))}
              inputMode="numeric"
              maxLength={12}
            />
          </Rotulo>
        </div>
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? "Salvando…" : "Cadastrar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Sinaliza o veículo no card: lavagem ou manutenção (com descrição), sem mudar o status. */
function SinalizarVeiculo({
  veiculo,
  onFechar,
  onSalvo,
}: {
  veiculo: VeiculoCadencia;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [tipo, setTipo] = useState<"" | "LAVAGEM" | "MANUTENCAO">(veiculo.sinalizacao);
  const [obs, setObs] = useState(veiculo.sinalizacaoObs);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro("");
    if (tipo === "MANUTENCAO" && obs.trim().length < 3) return setErro("Descreva a manutenção.");
    setSalvando(true);
    try {
      await sinalizarVeiculoCadencia({ data: { id: veiculo.id, sinalizacao: tipo, obs } });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  const opcoes: { v: "" | "LAVAGEM" | "MANUTENCAO"; t: string }[] = [
    { v: "", t: "Sem sinalização" },
    { v: "LAVAGEM", t: "Caminhão na lavagem" },
    { v: "MANUTENCAO", t: "Em manutenção" },
  ];
  return (
    <Dialog open onOpenChange={(o) => (!o && !salvando ? onFechar() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sinalizar {veiculo.placa}</DialogTitle>
          <DialogDescription>
            Aparece como um aviso no card do veículo; o status não muda.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {opcoes.map((o) => (
            <label key={o.v || "nenhuma"} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="sinal"
                checked={tipo === o.v}
                onChange={() => setTipo(o.v)}
              />
              {o.t}
            </label>
          ))}
          {tipo === "MANUTENCAO" ? (
            <Input
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Descrição da manutenção (ex.: troca de pneu)"
              maxLength={300}
              autoFocus
            />
          ) : null}
        </div>
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
