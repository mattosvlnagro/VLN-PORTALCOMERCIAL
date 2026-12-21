import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Truck } from "lucide-react";
import {
  CargaVeiculo,
  HorariosVeiculo,
  ListaCadencia,
  OrdensVeiculo,
  QuadroCadencia,
} from "@/components/cadencia-quadro";
import { Selo } from "@/components/painel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cadenciaPublica, type VeiculoCadencia } from "@/lib/cadencia.functions";
import type { Ordem } from "@/lib/ordens.functions";
import { baixarOrdem, baixarOrdens } from "@/lib/ordem-imprimir";
import { ATIVO, STATUS, infoStatus, conjuntoPlacas, hora, isoDia, num } from "@/lib/cadencia-ui";
import { indiceRegras, REGRAS_PADRAO } from "@/lib/paletizacao";

/**
 * Cadência pública (sem login) para a fábrica acompanhar e imprimir as ordens.
 * Só leitura: o servidor valida o link (token criado pelo administrador na página Cadência).
 */
export const Route = createFileRoute("/cadencia-publica/$token")({
  ssr: false,
  component: Pagina,
  head: () => ({
    meta: [{ title: "Cadência — Vila Nova" }, { name: "robots", content: "noindex, nofollow" }],
  }),
});

function Pagina() {
  const { token } = Route.useParams();
  const q = useQuery({
    queryKey: ["cadencia-publica", token],
    queryFn: () => cadenciaPublica({ data: { token } }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const [aberto, setAberto] = useState<string | null>(null);
  const [erroPdf, setErroPdf] = useState("");
  const [vista, setVista] = useState<"quadro" | "lista">("quadro");

  const veiculos = useMemo(() => q.data?.veiculos ?? [], [q.data]);
  const ordens = useMemo(() => q.data?.ordens ?? {}, [q.data]);
  const pesos = q.data?.pesos ?? {};
  const regra = useMemo(() => indiceRegras(q.data?.regras ?? REGRAS_PADRAO), [q.data?.regras]);
  // só o que está em aberto: sem finalizados/cancelados
  const ativos = useMemo(() => veiculos.filter((v) => ATIVO(v.status)), [veiculos]);
  // lista: sem check-in; descargas e cargas com ordem criada (não cancelada)
  const veiculosLista = useMemo(
    () =>
      ativos.filter(
        (v) =>
          v.status !== "CHECKIN" &&
          (v.movimento === "DESCARREGAR" ||
            (ordens[v.id] ?? []).some((o) => o.status !== "cancelada")),
      ),
    [ativos, ordens],
  );
  const conta = (f: (v: VeiculoCadencia) => boolean) => ativos.filter(f).length;
  const imprimir = (o: Ordem) =>
    void baixarOrdem(o, q.data?.pesos ?? {}, q.data?.regras).catch((e: unknown) =>
      setErroPdf(e instanceof Error ? e.message : String(e)),
    );
  const sel = aberto ? veiculos.find((v) => v.id === aberto) : undefined;
  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-[#1F5B2E] px-4 py-3 text-white">
        <img
          src="/logos/vilanova.png"
          alt="Vila Nova"
          className="h-9 rounded-md bg-white px-1.5 py-1"
        />
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-tight">Cadência do pátio</h1>
          <p className="text-xs text-white/80">
            Acompanhamento de carga e descarga · só visualização
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3 text-sm">
          {q.data ? (
            <span className="hidden text-white/85 sm:inline">
              Pátio {conta((v) => v.status === "PATIO")} · Embarque{" "}
              {conta((v) => v.status === "EMBARQUE")} · Aguard. pedido{" "}
              {conta((v) => v.status === "AGUARDANDO_PEDIDO")} · Laudo{" "}
              {conta((v) => v.status === "AGUARDANDO_LAUDO")}
            </span>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void q.refetch()}
            disabled={q.isFetching}
          >
            <RefreshCw className={"mr-1.5 h-4 w-4 " + (q.isFetching ? "animate-spin" : "")} />
            {q.data?.lidoEm ? hora(q.data.lidoEm) : "Atualizar"}
          </Button>
        </div>
      </header>
      <main className="space-y-3 p-3 sm:p-4">
        {erro ? (
          <div className="mx-auto mt-10 max-w-md rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-center text-sm text-[#B3261E]">
            {erro}
          </div>
        ) : (
          <>
            {erroPdf ? <p className="text-sm text-[#B3261E]">{erroPdf}</p> : null}
            <div className="inline-flex overflow-hidden rounded-lg border bg-card text-sm">
              <button
                type="button"
                onClick={() => setVista("quadro")}
                className={
                  "px-3 py-1.5 font-medium " +
                  (vista === "quadro" ? "bg-[#1F5B2E] text-white" : "text-muted-foreground")
                }
              >
                Quadro
              </button>
              <button
                type="button"
                onClick={() => setVista("lista")}
                className={
                  "px-3 py-1.5 font-medium " +
                  (vista === "lista" ? "bg-[#1F5B2E] text-white" : "text-muted-foreground")
                }
              >
                Lista
              </button>
            </div>
            {vista === "quadro" ? (
              <QuadroCadencia
                veiculos={ativos}
                ordens={ordens}
                carregando={q.isLoading}
                semCheckin
                pesos={pesos}
                regra={regra}
                onAbrir={(v) => setAberto(v.id)}
                onImprimir={imprimir}
              />
            ) : (
              <ListaCadencia
                veiculos={veiculosLista}
                ordens={ordens}
                carregando={q.isLoading}
                pesos={pesos}
                regra={regra}
                onAbrir={(v) => setAberto(v.id)}
              />
            )}
            <p className="text-center text-xs text-muted-foreground">
              Atualiza sozinho a cada 1 minuto · clique num veículo para ver os horários e imprimir
              as ordens de carregamento
            </p>
          </>
        )}
      </main>
      {sel ? (
        <Dialog open onOpenChange={(o) => (!o ? setAberto(null) : null)}>
          <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <Truck className="h-5 w-5" />
                <span className="font-mono">{conjuntoPlacas(sel)}</span>
                <Selo tom={STATUS[sel.status].tom}>
                  {infoStatus(sel.status, sel.movimento).label}
                </Selo>
              </DialogTitle>
              <DialogDescription>
                {sel.motorista || "—"} · {sel.transportadora || "—"} ·{" "}
                {sel.movimento === "CARREGAR" ? "Carregar" : "Descarregar"}
                {sel.capacidade != null ? ` · ${num(sel.capacidade)} t` : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-xl border p-3">
              <b className="mb-2 block text-xs uppercase tracking-wide text-muted-foreground">
                Carga
              </b>
              <CargaVeiculo v={sel} ordens={ordens[sel.id] ?? []} />
            </div>
            <div className="rounded-xl border p-3">
              <b className="mb-2 block text-xs uppercase tracking-wide text-muted-foreground">
                Horário de cada etapa
              </b>
              <HorariosVeiculo v={sel} ordens={ordens[sel.id] ?? []} />
            </div>
            <div className="rounded-xl border p-3">
              <b className="mb-2 block text-xs uppercase tracking-wide text-muted-foreground">
                Ordens de carregamento
              </b>
              <OrdensVeiculo
                ordens={ordens[sel.id] ?? []}
                onImprimir={imprimir}
                onBaixarTodas={() =>
                  void baixarOrdens(
                    ordens[sel.id] ?? [],
                    q.data?.pesos ?? {},
                    q.data?.regras,
                    `ordens-${sel.placa}-${isoDia(new Date())}.pdf`,
                  )
                }
              />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
