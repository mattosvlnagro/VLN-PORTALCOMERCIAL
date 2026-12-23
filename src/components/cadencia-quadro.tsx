/**
 * Quadro da Cadência (colunas por status) e blocos do detalhe do veículo.
 * Usado na página Cadência (logada) e na página pública (só leitura).
 */
import { useState, type ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Clock,
  DoorOpen,
  FileDown,
  FlaskConical,
  Hourglass,
  ParkingSquare,
  Droplets,
  Pencil,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Selo } from "@/components/painel";
import type { StatusCadencia, VeiculoCadencia } from "@/lib/cadencia.functions";
import type { Ordem } from "@/lib/ordens.functions";
import {
  ATIVO,
  STATUS,
  infoStatus,
  cargaDasOrdens,
  textoProduto,
  textoCapacidadeOrdens,
  dataCurta,
  diaHora,
  duracao,
  hora,
  horariosVeiculo,
  horas,
  num,
  produtosVeiculo,
  destinosVeiculo,
  proximo,
} from "@/lib/cadencia-ui";
import type { BuscaRegra } from "@/lib/paletizacao";

interface Coluna {
  chave: string;
  titulo: string;
  sub: string;
  cor: string;
  fundo: string;
  icone: ReactNode;
  filtro: (v: VeiculoCadencia) => boolean;
  /** status em que o veículo fica ao ser solto na coluna */
  status: StatusCadencia;
  /** coluna exclusiva de um tipo de movimento */
  movimento?: "CARREGAR" | "DESCARREGAR";
}

/** Colunas do quadro (o embarque é dividido em carga e descarga). */
const COLUNAS: Coluna[] = [
  {
    chave: "checkin",
    status: "CHECKIN",
    titulo: "Check-in",
    sub: "Motorista chegou",
    cor: STATUS.CHECKIN.cor,
    fundo: STATUS.CHECKIN.fundo,
    icone: <DoorOpen className="h-4 w-4" />,
    filtro: (v) => v.status === "CHECKIN",
  },
  {
    chave: "patio",
    status: "PATIO",
    titulo: "No pátio",
    sub: "Com ordem de carregamento",
    cor: STATUS.PATIO.cor,
    fundo: STATUS.PATIO.fundo,
    icone: <ParkingSquare className="h-4 w-4" />,
    filtro: (v) => v.status === "PATIO",
  },
  {
    chave: "carga",
    status: "EMBARQUE",
    movimento: "CARREGAR",
    titulo: "Carregando",
    sub: "Embarque · dentro da fábrica",
    cor: STATUS.EMBARQUE.cor,
    fundo: STATUS.EMBARQUE.fundo,
    icone: <ArrowUpFromLine className="h-4 w-4" />,
    filtro: (v) => v.status === "EMBARQUE" && v.movimento === "CARREGAR",
  },
  {
    chave: "pedido",
    status: "AGUARDANDO_PEDIDO",
    movimento: "CARREGAR",
    titulo: "Aguardando pedido",
    sub: "Carregado, aguarda faturar",
    cor: STATUS.AGUARDANDO_PEDIDO.cor,
    fundo: STATUS.AGUARDANDO_PEDIDO.fundo,
    icone: <Hourglass className="h-4 w-4" />,
    filtro: (v) => v.status === "AGUARDANDO_PEDIDO",
  },
  {
    chave: "laudo",
    status: "AGUARDANDO_LAUDO",
    movimento: "CARREGAR",
    titulo: "Aguardando laudo",
    sub: "Carregado, aguarda o laudo",
    cor: STATUS.AGUARDANDO_LAUDO.cor,
    fundo: STATUS.AGUARDANDO_LAUDO.fundo,
    icone: <FlaskConical className="h-4 w-4" />,
    filtro: (v) => v.status === "AGUARDANDO_LAUDO",
  },
  {
    chave: "descarga",
    status: "EMBARQUE",
    movimento: "DESCARREGAR",
    titulo: "Descarregando",
    sub: "Embarque · dentro da fábrica",
    cor: "#0E7490",
    fundo: "#E0F2F6",
    icone: <ArrowDownToLine className="h-4 w-4" />,
    filtro: (v) => v.status === "EMBARQUE" && v.movimento === "DESCARREGAR",
  },
];

export function QuadroCadencia({
  veiculos,
  ordens,
  carregando,
  semCheckin = false,
  podeEditar = false,
  ocupadoId = "",
  pesos = {},
  regra,
  onAbrir,
  onEditar,
  onSinalizar,
  onMudar,
  onImprimir,
}: {
  veiculos: VeiculoCadencia[];
  ordens: Record<string, Ordem[]>;
  carregando: boolean;
  /** página pública: sem a coluna Check-in */
  semCheckin?: boolean;
  podeEditar?: boolean;
  ocupadoId?: string;
  pesos?: Record<string, number>;
  regra?: BuscaRegra;
  onAbrir: (v: VeiculoCadencia) => void;
  onEditar?: (v: VeiculoCadencia) => void;
  onSinalizar?: (v: VeiculoCadencia) => void;
  onMudar?: (v: VeiculoCadencia, s: StatusCadencia) => void;
  onImprimir: (o: Ordem) => void;
}) {
  const ativos = veiculos.filter((v) => ATIVO(v.status));
  const [arrastando, setArrastando] = useState<VeiculoCadencia | null>(null);
  const [sobre, setSobre] = useState("");
  const arrastavel = podeEditar && !!onMudar;
  /** a coluna aceita o veículo arrastado? (outra coluna, movimento compatível) */
  const aceita = (c: Coluna) =>
    !!arrastando && !c.filtro(arrastando) && (!c.movimento || c.movimento === arrastando.movimento);
  function soltar(c: Coluna) {
    const v = arrastando;
    setArrastando(null);
    setSobre("");
    if (v && onMudar && aceita(c)) onMudar(v, c.status);
  }
  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div
        className={
          "grid gap-3 px-1 " +
          (semCheckin ? "min-w-[1100px] grid-cols-5" : "min-w-[1320px] grid-cols-6")
        }
      >
        {COLUNAS.filter((c) => !(semCheckin && c.chave === "checkin")).map((c) => {
          const lista = ativos
            .filter(c.filtro)
            .sort((a, b) => Date.parse(a.statusEm) - Date.parse(b.statusEm));
          return (
            <section
              key={c.chave}
              className={
                "flex max-h-[72vh] min-h-[320px] flex-col overflow-hidden rounded-xl border bg-card shadow-[0_1px_2px_rgba(16,32,21,0.04)] transition-shadow " +
                (arrastando && aceita(c)
                  ? sobre === c.chave
                    ? "ring-2 ring-offset-1"
                    : "opacity-100 ring-1 ring-dashed"
                  : arrastando
                    ? "opacity-50"
                    : "")
              }
              style={arrastando && aceita(c) ? { ["--tw-ring-color" as string]: c.cor } : undefined}
              onDragOver={(e) => {
                if (!aceita(c)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (sobre !== c.chave) setSobre(c.chave);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre("");
              }}
              onDrop={(e) => {
                e.preventDefault();
                soltar(c);
              }}
            >
              <header
                className="flex items-start justify-between gap-2 border-b px-3 py-2.5"
                style={{ background: c.fundo, borderTop: `3px solid ${c.cor}` }}
              >
                <div className="min-w-0">
                  <h2
                    className="flex items-center gap-1.5 text-[12px] font-semibold"
                    style={{ color: c.cor }}
                  >
                    {c.icone}
                    {c.titulo}
                  </h2>
                  <p className="text-[10px] text-muted-foreground">{c.sub}</p>
                </div>
                <span
                  className="rounded-md px-2 py-0.5 text-xs font-bold text-white"
                  style={{ background: c.cor }}
                >
                  {carregando ? "…" : lista.length}
                </span>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {lista.length ? (
                  lista.map((v) => (
                    <CartaoVeiculo
                      key={v.id}
                      v={v}
                      ordens={ordens[v.id] ?? []}
                      cor={c.cor}
                      pesos={pesos}
                      regra={regra}
                      podeEditar={podeEditar}
                      ocupado={ocupadoId === v.id}
                      arrastavel={arrastavel && ocupadoId !== v.id}
                      onArrastar={(a) => {
                        setArrastando(a ? v : null);
                        if (!a) setSobre("");
                      }}
                      onAbrir={() => onAbrir(v)}
                      {...(onEditar ? { onEditar: () => onEditar(v) } : {})}
                      {...(onSinalizar ? { onSinalizar: () => onSinalizar(v) } : {})}
                      {...(onMudar ? { onMudar: (s: StatusCadencia) => onMudar(v, s) } : {})}
                      onImprimir={onImprimir}
                    />
                  ))
                ) : (
                  <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                    {carregando ? "Carregando…" : "Nenhum veículo"}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CartaoVeiculo({
  v,
  ordens,
  cor,
  pesos,
  regra,
  podeEditar,
  ocupado,
  arrastavel,
  onArrastar,
  onAbrir,
  onEditar,
  onSinalizar,
  onMudar,
  onImprimir,
}: {
  v: VeiculoCadencia;
  ordens: Ordem[];
  cor: string;
  pesos: Record<string, number>;
  regra: BuscaRegra | undefined;
  podeEditar: boolean;
  ocupado: boolean;
  arrastavel: boolean;
  onArrastar: (ativo: boolean) => void;
  onAbrir: () => void;
  onEditar?: () => void;
  onSinalizar?: () => void;
  onMudar?: (s: StatusCadencia) => void;
  onImprimir: (o: Ordem) => void;
}) {
  const prox = proximo(v);
  const carga = cargaDasOrdens(ordens);
  // capacidade = o que a OC gerou (t · pallets); sem OC, a capacidade do veículo
  const capTxt =
    textoCapacidadeOrdens(ordens, pesos, regra) ||
    (v.movimento === "DESCARREGAR" && v.quantidadeDescarga != null
      ? `${num(v.quantidadeDescarga)} t`
      : v.capacidade != null
        ? `${num(v.capacidade)} t`
        : "");
  const h = horas(v.statusEm);
  const corEspera = h >= 6 ? "text-[#B3261E]" : h >= 2 ? "text-[#8A5300]" : "text-muted-foreground";
  const semOrdem = v.movimento === "CARREGAR" && !ordens.length && v.status !== "CHECKIN";
  return (
    <article
      draggable={arrastavel}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", v.id);
        onArrastar(true);
      }}
      onDragEnd={() => onArrastar(false)}
      className={
        (arrastavel ? "cursor-grab active:cursor-grabbing " : "cursor-pointer ") +
        "rounded-md border bg-background px-2 py-1 text-[9px] leading-tight shadow-sm transition-shadow hover:shadow-md"
      }
      style={
        v.sinalizacao
          ? { border: "2px solid #B3261E", background: "#FFF6F5" }
          : { borderLeft: `3px solid ${cor}` }
      }
      onClick={onAbrir}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="font-mono text-[11px] font-bold tracking-wide text-foreground">
            {v.placa}
          </span>
        </div>
        <span
          className={
            "shrink-0 rounded-full px-1.5 py-px text-[8px] font-semibold " +
            (v.movimento === "CARREGAR"
              ? "bg-[#E3F1E4] text-[#1F6B35]"
              : "bg-[#E0F2F6] text-[#0E7490]")
          }
        >
          {v.movimento === "CARREGAR" ? "Carregar" : "Descarregar"}
          {v.operacao ? ` · ${v.operacao}` : ""}
        </span>
      </div>
      {v.transportadora ? (
        <div
          className="mt-0.5 text-[10px] font-semibold leading-snug text-foreground"
          title={`Transportadora: ${v.transportadora}`}
        >
          {v.transportadora}
        </div>
      ) : null}
      {v.redirecionadoPara ? (
        <div className="mt-0.5 rounded bg-[#FDECC8] px-1.5 py-0.5 text-[9px] font-semibold text-[#8A5300]">
          Redirecionado → {v.redirecionadoPara}
        </div>
      ) : null}
      {v.sinalizacao ? (
        <div
          className={
            "mt-0.5 flex items-start gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold " +
            (v.sinalizacao === "LAVAGEM"
              ? "bg-[#E0F2F6] text-[#0E7490]"
              : "bg-[#FDECC8] text-[#8A5300]")
          }
          title={v.sinalizacao === "LAVAGEM" ? "Na lavagem" : `Manutenção: ${v.sinalizacaoObs}`}
        >
          {v.sinalizacao === "LAVAGEM" ? (
            <Droplets className="mt-px h-3 w-3 shrink-0" />
          ) : (
            <Wrench className="mt-px h-3 w-3 shrink-0" />
          )}
          <span className="min-w-0 break-words">
            {v.sinalizacao === "LAVAGEM" ? "Na lavagem" : `Manutenção: ${v.sinalizacaoObs}`}
          </span>
        </div>
      ) : null}
      <dl className="mt-0.5 space-y-px">
        <div
          className="truncate"
          title={`${v.motorista}${v.placaCarreta || v.placaCentral ? ` · ${[v.placaCarreta, v.placaCentral].filter(Boolean).join(" / ")}` : ""}`}
        >
          <span className="font-medium">{v.motorista || "—"}</span>
          {v.placaCarreta || v.placaCentral ? (
            <span className="font-mono text-[8px] text-muted-foreground">
              {" "}
              · {[v.placaCarreta, v.placaCentral].filter(Boolean).join(" / ")}
            </span>
          ) : null}
        </div>
        {carga.produtos.length ? (
          <div>
            <dt className="text-muted-foreground">Produtos{capTxt ? ` · ${capTxt}` : ""}:</dt>
            {carga.produtos.map((p) => (
              <dd
                key={`${p.codigo}${p.unidade}`}
                className="truncate font-semibold"
                title={`${p.codigo} ${p.nome}`}
              >
                <span className="font-mono text-[9px] font-normal text-muted-foreground">
                  {p.codigo}
                </span>{" "}
                {p.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {p.unidade} ·{" "}
                {p.resumo}
              </dd>
            ))}
          </div>
        ) : (
          <LinhaCartao r="Produto" v={`${v.produto || "—"}${capTxt ? ` · ${capTxt}` : ""}`} forte />
        )}
        {carga.destinos.length ? (
          <div>
            <dt className="text-muted-foreground">
              {carga.destinos.length > 1 ? `Destinos (${carga.destinos.length}):` : "Destino:"}
            </dt>
            {carga.destinos.map((d) => (
              <dd key={d.cliente} className="truncate" title={`${d.cliente} ${d.local}`}>
                {d.cliente}
                {d.local ? <span className="text-muted-foreground"> · {d.local}</span> : null}
              </dd>
            ))}
          </div>
        ) : (
          <LinhaCartao r={v.movimento === "CARREGAR" ? "Destino" : "Origem"} v={v.destino} />
        )}
      </dl>
      {ordens.length ? (
        <div className="mt-1 flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
          {ordens.map((o) => {
            const rot =
              o.status === "aberta"
                ? "Aberta"
                : o.status === "carregada"
                  ? "Carregada"
                  : "Cancelada";
            const cor =
              o.status === "carregada"
                ? "border-[#1F8A43] bg-[#E3F3E7] text-[#1F6B35]"
                : o.status === "cancelada"
                  ? "border-[#B3261E] bg-[#FBE4E2] text-[#B3261E] line-through"
                  : "border-[#B88A00] bg-[#FBF5DC] text-[#8A6A00]";
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onImprimir(o)}
                title={`Ordem #${o.numero} · ${rot} · gerada ${diaHora(o.criadoEm)} · clique para imprimir`}
                className={
                  "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[8px] font-semibold hover:brightness-95 " +
                  cor
                }
              >
                <FileDown className="h-3 w-3" />
                OC #{o.numero} · {rot}
              </button>
            );
          })}
        </div>
      ) : semOrdem ? (
        <p className="mt-1 text-[9px] font-medium text-[#B3261E]">Sem ordem de carregamento</p>
      ) : null}
      <div className="mt-1 flex items-center justify-between gap-2 border-t pt-1 text-[8px]">
        <span className="text-muted-foreground" title="Check-in (chegada do motorista)">
          Check-in {diaHora(v.checkin)}
        </span>
        <span
          className={"flex items-center gap-1 font-medium " + corEspera}
          title="Tempo no status atual"
        >
          <Clock className="h-3 w-3" />
          {duracao(v.statusEm)}
        </span>
      </div>
      {podeEditar && onMudar ? (
        <div className="mt-1 flex gap-1" onClick={(e) => e.stopPropagation()}>
          {prox ? (
            <Button
              size="sm"
              className="h-5 min-w-0 flex-1 px-2 text-[9px]"
              disabled={ocupado}
              onClick={() => onMudar(prox)}
              title={`Mover para ${infoStatus(prox, v.movimento).label}`}
            >
              <span className="truncate">
                {ocupado ? "…" : infoStatus(prox, v.movimento).curto}
              </span>
              <ArrowRight className="ml-1 h-3 w-3 shrink-0" />
            </Button>
          ) : null}
          {onSinalizar ? (
            <Button
              size="sm"
              variant="ghost"
              className={"h-5 w-6 shrink-0 p-0 " + (v.sinalizacao ? "text-[#8A5300]" : "")}
              onClick={onSinalizar}
              aria-label="Sinalizar lavagem ou manutenção"
              title="Sinalizar: lavagem / manutenção"
            >
              <Wrench className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {onEditar ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-5 w-6 shrink-0 p-0"
              onClick={onEditar}
              aria-label="Editar"
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function LinhaCartao({ r, v, forte }: { r: string; v: string; forte?: boolean }) {
  return (
    <div className="flex min-w-0 gap-1">
      <dt className="shrink-0 text-muted-foreground">{r}:</dt>
      <dd className={"truncate " + (forte ? "font-semibold text-foreground" : "")} title={v}>
        {v || "—"}
      </dd>
    </div>
  );
}

/**
 * Visualização em lista (uma linha por placa), no mesmo formato da planilha de pátio:
 * placa, motorista, transportadora, cap., identificação da carga e check-in/status.
 */
export function ListaCadencia({
  veiculos,
  ordens,
  carregando,
  pesos = {},
  regra,
  onAbrir,
  onImprimir,
}: {
  veiculos: VeiculoCadencia[];
  ordens: Record<string, Ordem[]>;
  carregando?: boolean;
  pesos?: Record<string, number>;
  regra?: BuscaRegra;
  onAbrir?: (v: VeiculoCadencia) => void;
  onImprimir?: (o: Ordem) => void;
}) {
  if (carregando && !veiculos.length)
    return <p className="p-4 text-sm text-muted-foreground">Carregando…</p>;
  if (!veiculos.length) return <p className="p-4 text-sm text-muted-foreground">Nenhum veículo.</p>;
  const th = "border px-2 py-1.5 text-left font-semibold whitespace-nowrap";
  const td = "border px-2 py-1.5 align-middle";
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-secondary/70 text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="border px-2 py-1" colSpan={4} />
            <th className="border px-2 py-1 text-center font-semibold" colSpan={6}>
              Identificação da carga
            </th>
            <th className="border px-2 py-1 text-center font-semibold" colSpan={3}>
              Check-in pátio
            </th>
          </tr>
          <tr className="bg-secondary/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className={th}>Placa</th>
            <th className={th}>Motorista</th>
            <th className={th}>Transportadora</th>
            <th className={th}>OC</th>
            <th className={th + " text-right"}>Cap. (OC)</th>
            <th className={th}>Empresa</th>
            <th className={th}>Movimento</th>
            <th className={th}>Produto</th>
            <th className={th}>Destino</th>
            <th className={th}>Operação</th>
            <th className={th}>Data</th>
            <th className={th}>Hora</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {veiculos.map((v) => {
            const s = infoStatus(v.status, v.movimento);
            const prod = produtosVeiculo(v, ordens[v.id] ?? []) || "—";
            const dest = destinosVeiculo(v, ordens[v.id] ?? []) || "—";
            const capOC =
              textoCapacidadeOrdens(ordens[v.id] ?? [], pesos, regra) ||
              (v.movimento === "DESCARREGAR" && v.quantidadeDescarga != null
                ? `${num(v.quantidadeDescarga)} t`
                : v.capacidade != null
                  ? `${num(v.capacidade)} t`
                  : "—");
            return (
              <tr
                key={v.id}
                className={
                  "hover:bg-secondary/40 " +
                  (onAbrir ? "cursor-pointer " : "") +
                  (v.status === "CANCELADO" ? "opacity-60" : "")
                }
                onClick={() => onAbrir?.(v)}
              >
                <td className={td + " whitespace-nowrap font-mono font-semibold"}>
                  {v.placa || "—"}
                </td>
                <td className={td}>{v.motorista || "—"}</td>
                <td className={td}>
                  {v.transportadora || "—"}
                  {v.redirecionadoPara ? (
                    <span className="block font-semibold text-[#8A5300]">
                      Redirecionado → {v.redirecionadoPara}
                    </span>
                  ) : null}
                </td>
                <td className={td + " whitespace-nowrap"}>
                  {(ordens[v.id] ?? []).filter((o) => o.status !== "cancelada").length ? (
                    <span className="flex flex-wrap gap-1">
                      {(ordens[v.id] ?? [])
                        .filter((o) => o.status !== "cancelada")
                        .map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            disabled={!onImprimir}
                            onClick={(e) => {
                              e.stopPropagation();
                              onImprimir?.(o);
                            }}
                            title={`Ordem #${o.numero} · ${o.status === "carregada" ? "Carregada" : "Aberta"}${onImprimir ? " · clique para imprimir" : ""}`}
                            className={
                              "rounded-md border px-1.5 py-0.5 text-[10px] font-semibold " +
                              (o.status === "carregada"
                                ? "border-[#1F8A43] bg-[#E3F3E7] text-[#1F6B35]"
                                : "border-[#B88A00] bg-[#FBF5DC] text-[#8A6A00]")
                            }
                          >
                            #{o.numero}
                          </button>
                        ))}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className={td + " whitespace-nowrap text-right tabular-nums"}>{capOC}</td>
                <td className={td + " whitespace-nowrap text-center"}>{v.empresa || "—"}</td>
                <td className={td + " whitespace-nowrap"}>
                  {v.movimento === "CARREGAR" ? "Carregar" : "Descarregar"}
                </td>
                <td className={td}>
                  <span className="block max-w-[220px] truncate" title={prod}>
                    {prod}
                  </span>
                </td>
                <td className={td}>
                  <span className="block max-w-[220px] truncate" title={dest}>
                    {dest}
                  </span>
                </td>
                <td
                  className={
                    td +
                    " whitespace-nowrap font-semibold " +
                    (v.operacao === "VENDA"
                      ? "text-[#B3261E]"
                      : v.operacao === "COMPRA"
                        ? "text-[#0E7490]"
                        : "")
                  }
                >
                  {v.operacao || "—"}
                </td>
                <td className={td + " whitespace-nowrap tabular-nums"}>
                  {dataCurta(v.checkin) || "—"}
                </td>
                <td className={td + " whitespace-nowrap tabular-nums"}>{hora(v.checkin) || "—"}</td>
                <td className={td + " whitespace-nowrap"}>
                  <Selo tom={s.tom}>{s.curto.toUpperCase()}</Selo>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Linha do tempo: horário de cada etapa (e o tempo em cada uma). */
export function HorariosVeiculo({ v, ordens }: { v: VeiculoCadencia; ordens: Ordem[] }) {
  const lista = horariosVeiculo(v).filter(
    ([s]) =>
      !((s === "AGUARDANDO_PEDIDO" || s === "AGUARDANDO_LAUDO") && v.movimento === "DESCARREGAR"),
  );
  const primeiraOrdem = [...ordens].sort(
    (a, b) => Date.parse(a.criadoEm) - Date.parse(b.criadoEm),
  )[0];
  return (
    <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {lista.map(([s, em], i) => {
        const prox = lista.slice(i + 1).find(([, x]) => x)?.[1];
        const fim = prox ?? (em && v.status === s ? new Date().toISOString() : null);
        return (
          <li
            key={s}
            className="rounded-lg border px-2.5 py-2"
            style={{ borderTop: `3px solid ${em ? STATUS[s].cor : "#D8DED9"}` }}
          >
            <div className="text-[11px] font-semibold" style={{ color: STATUS[s].cor }}>
              {infoStatus(s, v.movimento).curto}
            </div>
            <div className="text-sm font-semibold tabular-nums">{em ? diaHora(em) : "—"}</div>
            {em && fim ? (
              <div className="text-[11px] text-muted-foreground">
                {duracao(em, Date.parse(fim))}
              </div>
            ) : null}
            {s === "PATIO" && primeiraOrdem ? (
              <div className="text-[11px] text-muted-foreground">
                1ª ordem gerada {diaHora(primeiraOrdem.criadoEm)}
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Ordens do veículo com impressão (uma a uma ou todas num PDF). */
export function OrdensVeiculo({
  ordens,
  onImprimir,
  onBaixarTodas,
  acoes,
}: {
  ordens: Ordem[];
  onImprimir: (o: Ordem) => void;
  onBaixarTodas: () => void;
  acoes?: (o: Ordem) => ReactNode;
}) {
  if (!ordens.length)
    return <p className="text-sm text-muted-foreground">Nenhuma ordem de carregamento ligada.</p>;
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border">
        {ordens.map((o) => {
          const itens = o.cargas.flatMap((c) => c.itens);
          const clientes = [...new Set(itens.map((i) => i.cliente))];
          const produtos = cargaDasOrdens([{ ...o, status: "aberta" }]).produtos;
          return (
            <li key={o.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <b className="font-mono">#{o.numero}</b>
              <Selo
                tom={
                  o.status === "cancelada" ? "alerta" : o.status === "carregada" ? "bom" : "aviso"
                }
              >
                {o.status === "aberta"
                  ? "Aberta"
                  : o.status === "carregada"
                    ? "Carregada"
                    : "Cancelada"}
              </Selo>
              <span className="text-xs text-muted-foreground">
                gerada {diaHora(o.criadoEm)}
                {o.veiculoLigadoEm && o.veiculoLigadoEm.slice(0, 16) !== o.criadoEm.slice(0, 16)
                  ? ` · ligada ao veículo ${diaHora(o.veiculoLigadoEm)}`
                  : ""}
              </span>
              <span className="min-w-0 flex-1 text-xs">
                <span className="block truncate" title={clientes.join(", ")}>
                  {clientes.length} entrega(s): {clientes.join(", ")}
                </span>
                <span
                  className="block truncate text-muted-foreground"
                  title={produtos.map(textoProduto).join(" · ")}
                >
                  {produtos.map(textoProduto).join(" · ")}
                </span>
              </span>
              <Button size="sm" variant="outline" className="h-7" onClick={() => onImprimir(o)}>
                <FileDown className="mr-1 h-3.5 w-3.5" />
                PDF
              </Button>
              {acoes?.(o)}
            </li>
          );
        })}
      </ul>
      {ordens.length > 1 ? (
        <Button size="sm" onClick={onBaixarTodas}>
          <FileDown className="mr-1.5 h-4 w-4" />
          Baixar todas as ordens ({ordens.length}) num PDF
        </Button>
      ) : null}
    </div>
  );
}

/** Produtos (com código e quantidade) e destinos das ordens; sem ordem, o que foi digitado. */
export function CargaVeiculo({ v, ordens }: { v: VeiculoCadencia; ordens: Ordem[] }) {
  const { produtos, destinos } = cargaDasOrdens(ordens);
  if (!produtos.length && !destinos.length)
    return (
      <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <span className="text-xs text-muted-foreground">Produto</span>
          <div className="font-medium">{v.produto || "—"}</div>
        </div>
        <div>
          <span className="text-xs text-muted-foreground">
            {v.movimento === "CARREGAR" ? "Destino" : "Origem"}
          </span>
          <div className="font-medium">{v.destino || "—"}</div>
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Produtos e destinos aparecem quando a ordem de carregamento for ligada ao veículo.
        </p>
      </div>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <span className="text-xs text-muted-foreground">Produtos</span>
        <table className="mt-1 w-full text-sm">
          <tbody>
            {produtos.map((p) => (
              <tr key={`${p.codigo}${p.unidade}`} className="border-b last:border-0">
                <td className="py-1 pr-2 font-mono text-xs text-muted-foreground">
                  {p.codigo || "—"}
                </td>
                <td className="py-1 pr-2" title={p.nome}>
                  <div className="font-medium">{p.resumo}</div>
                  <div className="text-[11px] text-muted-foreground">{p.nome}</div>
                </td>
                <td className="whitespace-nowrap py-1 text-right tabular-nums">
                  {p.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {p.unidade}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <span className="text-xs text-muted-foreground">
          {destinos.length > 1 ? `Destinos (${destinos.length})` : "Destino"}
        </span>
        <ul className="mt-1 space-y-1 text-sm">
          {destinos.map((d) => (
            <li key={d.cliente}>
              <span className="font-medium">{d.cliente}</span>
              {d.local ? <span className="text-muted-foreground"> · {d.local}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
