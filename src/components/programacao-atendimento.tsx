/**
 * Programação por cliente/pedido em três passos: 1) pedido e volume, 2) datas, 3) transportadora.
 * Datas e transportadora podem ficar para depois. O atendimento compara o faturado no mês.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Carregando, Vazio } from "@/components/painel";
import { calculaAtendimento, type SituacaoParcela } from "@/lib/atendimento";
import { listarPedidosWk } from "@/lib/pedidos.functions";
import type { PedidoItemLinha, PedidoLinha } from "@/lib/pedidos.server";
import { mesesDoPeriodo } from "@/lib/periodo";
import { resumido } from "@/lib/produto-resumo";
import {
  alterarSituacao,
  atendimentoProgramacao,
  definirDatas,
  definirTransportadora,
  programacaoDosPedidos,
  salvarCarga,
  type Carga,
  type CategoriaCarga,
  type LocalCarga,
} from "@/lib/programacao.functions";
import { listarRemessas, type Remessa } from "@/lib/remessa.functions";

type Tonelagem = (codigo: string, produto: string, unidade: string, q: number) => number;
interface Transportadora {
  id: string;
  nome: string;
}

const hojeIso = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const br = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const n3 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const t1 = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} t`;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);
const corPct = (v: number | null) =>
  v == null ? "" : v >= 95 ? "text-[#1F6B35]" : v >= 70 ? "text-[#8A5300]" : "text-[#B3261E]";
const numero = (v: string) => {
  const s = v.trim();
  return s ? Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s) : NaN;
};

const SITUACAO: Record<SituacaoParcela, { rotulo: string; cls: string }> = {
  atendida: { rotulo: "atendida", cls: "border-[#BFDDC3] bg-[#E3F1E4] text-[#1F6B35]" },
  parcial: { rotulo: "parcial", cls: "border-[#C9D8F0] bg-[#E8F0FB] text-[#1F4E8C]" },
  atrasada: { rotulo: "atrasada", cls: "border-[#F2C7C3] bg-[#FBE4E2] text-[#B3261E]" },
  programada: { rotulo: "programada", cls: "border-[#D5DED2] bg-white text-[#5B6B60]" },
  carregada: {
    rotulo: "carregada, sem NF",
    cls: "border-[#F0DDB0] bg-[#FCF3DC] text-[#8A5300]",
  },
  semNota: { rotulo: "NF não encontrada", cls: "border-[#F0DDB0] bg-[#FCF3DC] text-[#8A5300]" },
  fora: { rotulo: "suspensa", cls: "border-[#DDD] bg-[#F2F2F2] text-[#888]" },
};

export function ProgramacaoAtendimento({
  inicio,
  fim,
  categoria,
  local,
  busca,
  aPartirDe,
  podeEditar,
  transportadoras,
  toneladasDe,
  versao,
  onAbrir,
  onSalvo,
}: {
  inicio: string;
  fim: string;
  categoria: CategoriaCarga;
  local: LocalCarga;
  busca: string;
  /** filtra as cargas com carregamento a partir deste dia ("" = mês todo) */
  aPartirDe: string;
  podeEditar: boolean;
  transportadoras: Transportadora[];
  toneladasDe: Tonelagem;
  /** muda quando uma parcela é salva/reprogramada fora daqui */
  versao: number;
  onAbrir: (c: Carga) => void;
  onSalvo: () => void;
}) {
  /** null = fechado; com pedido, o assistente já abre nele */
  const [novo, setNovo] = useState<Alvo | null>(null);
  const [fila, setFila] = useState<"" | "data" | "transportadora">("");
  const q = useQuery({
    queryKey: ["programacao-atendimento", inicio, fim, versao],
    queryFn: () => atendimentoProgramacao({ data: { inicio, fim } }),
    staleTime: 30_000,
    retry: false,
  });
  const hoje = hojeIso();
  const remessas = useQuery({
    queryKey: ["pedidos-remessa"],
    queryFn: () => listarRemessas(),
  }).data;

  const grupos = useMemo(() => {
    const m = new Map<string, Carga[]>();
    for (const c of q.data?.cargas ?? []) {
      if (c.categoria !== categoria || c.local !== local) continue;
      if (aPartirDe && c.dataCarregamento < aPartirDe) continue;
      const k = c.pedidoNumero ? `p|${c.pedidoNumero}` : `c|${c.cliente}|${c.produto}`;
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    const b = busca.trim().toLowerCase();
    return [...m.entries()]
      .map(([chave, cargas]) => {
        const entrega = (x: Carga) => (x.semData ? "9999" : x.dataEntrega || x.dataCarregamento);
        cargas.sort((a, b) => entrega(a).localeCompare(entrega(b)));
        const c = cargas[0]!;
        const at = calculaAtendimento(
          cargas.map((x) => ({
            id: x.id,
            data: x.semData ? "9999-99-99" : x.dataCarregamento,
            t: x.toneladas,
            situacao: x.situacao,
            temNf: Boolean(x.nf),
            nfT: q.data?.porCarga?.[x.id],
          })),
          // a nota do WK não diz o local: sem NF digitada, conta na VLN (ou no único local do pedido)
          // filtrando de hoje em diante, as notas do pedido são de cargas passadas
          !aPartirDe && localDasNotas(q.data?.cargas ?? [], c.pedidoNumero) === local
            ? (q.data?.faturado[c.pedidoNumero] ?? 0)
            : 0,
          hoje,
        );
        return {
          chave,
          cliente: c.cliente,
          pedido: c.pedidoNumero,
          produto: [...new Set(cargas.map((x) => x.produto))].join(", "),
          remessa: remessas?.[c.pedidoId],
          cargas,
          at,
        };
      })
      .filter(
        (g) =>
          !b ||
          [
            g.cliente,
            g.pedido,
            g.produto,
            g.remessa?.destinatarioNome,
            g.remessa?.destinatarioMunicipio,
            ...g.cargas.map((c) => c.transportadora),
          ]
            .join(" ")
            .toLowerCase()
            .includes(b),
      )
      .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
  }, [q.data, categoria, local, busca, hoje, remessas, aPartirDe]);

  // só entram na conta os pedidos ligados (carga avulsa não tem nota para comparar)
  const total = grupos
    .filter((g) => g.pedido || g.at.faturado > 0)
    .reduce(
      (s, g) => ({
        programado: s.programado + g.at.programado,
        atendido: s.atendido + g.at.atendido,
      }),
      { programado: 0, atendido: 0 },
    );
  const geral = total.programado > 0 ? (total.atendido / total.programado) * 100 : null;
  const pendentes = grupos
    .flatMap((g) => g.cargas.map((c) => ({ g, c })))
    .filter(({ c }) => !c.transportadora && !["carregado", "suspenso"].includes(c.situacao))
    .sort((a, b) => a.c.dataCarregamento.localeCompare(b.c.dataCarregamento));
  const semData = grupos
    .flatMap((g) => g.cargas.map((c) => ({ g, c })))
    .filter(({ c }) => c.semData && !["carregado", "suspenso"].includes(c.situacao));
  // visão principal: uma linha por cliente e produto, com os pedidos somados
  const linhas = resumoPorCliente(grupos);
  const [aberto, setAberto] = useState("");
  // cargas marcadas no detalhe do cliente, para cancelar uma ou várias
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [erroCancelar, setErroCancelar] = useState("");
  const limpaMarcas = () => {
    setMarcadas([]);
    setConfirmando(false);
    setErroCancelar("");
  };
  const atualiza = () => {
    void q.refetch();
    onSalvo();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2 text-sm">
          {(
            [
              [
                aPartirDe ? "Programado de hoje em diante" : "Programado no mês",
                t1(total.programado),
                "",
              ],
              ["Faturado do programado", t1(total.atendido), ""],
              ["Atendimento", pct(geral), corPct(geral)],
            ] as const
          ).map(([rotulo, valor, cor]) => (
            <div key={rotulo} className="rounded-xl border bg-card px-3 py-1.5">
              <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                {rotulo}
              </div>
              <div className={`text-lg font-semibold ${cor}`}>{valor}</div>
            </div>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant={fila === "data" ? "default" : "outline"}
            onClick={() => setFila((v) => (v === "data" ? "" : "data"))}
          >
            Sem data ({semData.length})
          </Button>
          <Button
            variant={fila === "transportadora" ? "default" : "outline"}
            onClick={() => setFila((v) => (v === "transportadora" ? "" : "transportadora"))}
          >
            Sem transportadora ({pendentes.length})
          </Button>
          {podeEditar ? (
            <Button onClick={() => setNovo({})}>
              <Plus className="mr-1 h-4 w-4" /> Programar pedido
            </Button>
          ) : null}
        </div>
      </div>

      {q.data?.erroNotas ? (
        <p className="text-xs text-[#B3261E]">
          Não foi possível ler as notas fiscais; o atendimento está incompleto ({q.data.erroNotas}).
        </p>
      ) : null}
      {q.isLoading ? (
        <Carregando mensagem="Lendo a programação e as notas fiscais…" compacto />
      ) : q.error ? (
        <p className="text-sm text-[#B3261E]">{(q.error as Error).message}</p>
      ) : fila === "data" ? (
        <FilaDatas
          itens={semData.map(({ g, c }) => ({ c, pedido: g.pedido }))}
          podeEditar={podeEditar}
          onSalvo={atualiza}
        />
      ) : fila === "transportadora" ? (
        <FilaTransportadora
          itens={pendentes.map(({ g, c }) => ({ c, pedido: g.pedido }))}
          transportadoras={transportadoras}
          podeEditar={podeEditar}
          onSalvo={atualiza}
        />
      ) : !grupos.length ? (
        <Vazio>Nada programado neste período.</Vazio>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2">Cliente / produto</th>
                <th className="px-3 py-2 text-right">Programado</th>
                <th className="px-3 py-2 text-right">Faturado</th>
                <th className="px-3 py-2 text-right">Falta</th>
                <th className="w-56 px-3 py-2">Atendimento</th>
                <th className="px-3 py-2">Situação</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const expandida = aberto === l.chave;
                const Seta = expandida ? ChevronDown : ChevronRight;
                return (
                  <Fragment key={l.chave}>
                    {(i === 0 ? l.bloco : l.bloco !== linhas[i - 1]!.bloco) ? (
                      <tr className={`border-b ${l.bloco ? "bg-[#FBE4E2]" : "bg-muted/60"}`}>
                        <td
                          colSpan={6}
                          className={`px-3 py-1.5 text-xs font-semibold uppercase ${l.bloco ? "text-[#B3261E]" : "text-muted-foreground"}`}
                        >
                          {l.bloco || "Demais clientes"}
                        </td>
                      </tr>
                    ) : null}
                    <tr
                      className="cursor-pointer border-b hover:bg-muted/40"
                      onClick={() => {
                        limpaMarcas();
                        setAberto(expandida ? "" : l.chave);
                      }}
                    >
                      <td className="px-3 py-2">
                        <button type="button" className="flex items-start gap-1.5 text-left">
                          <Seta className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <span>
                            <span className="block font-semibold">{l.cliente}</span>
                            <span className="block text-xs text-muted-foreground">
                              {l.produto}
                              {l.nota ? (
                                <span className="font-semibold text-[#B3261E]"> · {l.nota}</span>
                              ) : null}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2 text-right">{t1(l.programado)}</td>
                      <td className="px-3 py-2 text-right">{l.temPedido ? t1(l.faturado) : "—"}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {l.temPedido && l.falta > 0.001 ? t1(l.falta) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        {l.atendimento == null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full bg-current ${corPct(l.atendimento)}`}
                                style={{ width: `${Math.min(100, l.atendimento)}%` }}
                              />
                            </div>
                            <span
                              className={`w-10 text-right font-semibold ${corPct(l.atendimento)}`}
                            >
                              {pct(l.atendimento)}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-xs ${l.status.cls}`}
                        >
                          {l.status.texto}
                        </span>
                        {l.cargas.some((x) => q.data?.devolucoes?.[x.c.id]) ? (
                          <span className="ml-1 whitespace-nowrap rounded-md border border-[#F2C7C3] bg-[#FBE4E2] px-2 py-0.5 text-xs font-semibold text-[#B3261E]">
                            Com devolução
                          </span>
                        ) : null}
                      </td>
                    </tr>
                    {expandida ? (
                      <tr className="border-b bg-muted/20">
                        <td colSpan={6} className="px-3 py-2 pl-9">
                          <table className="w-full max-w-4xl text-xs">
                            <thead>
                              <tr className="text-left text-[10px] uppercase text-muted-foreground">
                                {podeEditar ? (
                                  <th className="w-6 py-1">
                                    <input
                                      type="checkbox"
                                      aria-label="Marcar todas"
                                      checked={
                                        marcadas.length > 0 &&
                                        marcadas.length === l.cargas.filter(podeCancelar).length
                                      }
                                      onChange={(e) => {
                                        setConfirmando(false);
                                        setMarcadas(
                                          e.target.checked
                                            ? l.cargas.filter(podeCancelar).map((x) => x.c.id)
                                            : [],
                                        );
                                      }}
                                    />
                                  </th>
                                ) : null}
                                <th className="py-1 pr-3">Pedido</th>
                                <th className="py-1 pr-3">Entrega</th>
                                <th className="py-1 pr-3">Carregamento</th>
                                <th className="py-1 pr-3 text-right">Volume</th>
                                <th className="py-1 pr-3">NF</th>
                                <th className="py-1 pr-3">Transportadora</th>
                                <th className="py-1">Situação</th>
                              </tr>
                            </thead>
                            <tbody>
                              {l.cargas.map(({ c, pedido, parcela }) => (
                                <tr
                                  key={c.id}
                                  className="cursor-pointer border-t hover:bg-muted/60"
                                  title={c.semData ? "Informar a data" : "Abrir a carga"}
                                  onClick={() => (c.semData ? setFila("data") : onAbrir(c))}
                                >
                                  {podeEditar ? (
                                    <td className="w-6 py-1" onClick={(e) => e.stopPropagation()}>
                                      <input
                                        type="checkbox"
                                        aria-label="Marcar carga"
                                        disabled={!podeCancelar({ c })}
                                        title={
                                          podeCancelar({ c })
                                            ? "Marcar para cancelar"
                                            : "Já carregada: não dá para cancelar aqui"
                                        }
                                        checked={marcadas.includes(c.id)}
                                        onChange={(e) => {
                                          setConfirmando(false);
                                          setMarcadas((m) =>
                                            e.target.checked
                                              ? [...m, c.id]
                                              : m.filter((id) => id !== c.id),
                                          );
                                        }}
                                      />
                                    </td>
                                  ) : null}
                                  <td className="py-1 pr-3 font-mono">{pedido || "—"}</td>
                                  <td className="py-1 pr-3">
                                    {c.dataEntrega ? br(c.dataEntrega) : "—"}
                                  </td>
                                  <td className="py-1 pr-3">
                                    {c.semData ? "a definir" : br(c.dataCarregamento)}
                                  </td>
                                  <td className="py-1 pr-3 text-right">{t1(c.toneladas)}</td>
                                  <td className="whitespace-nowrap py-1 pr-3">
                                    {c.nf
                                      ? `${c.nf}${q.data?.porCarga?.[c.id] != null ? ` · ${t1(q.data.porCarga![c.id]!)}` : ""}`
                                      : "—"}
                                    {q.data?.devolucoes?.[c.id] ? (
                                      <span className="ml-1 rounded border border-[#F2C7C3] bg-[#FBE4E2] px-1 font-semibold text-[#B3261E]">
                                        Devolução {q.data.devolucoes[c.id]}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="py-1 pr-3">{c.transportadora || "a definir"}</td>
                                  <td className="py-1">
                                    {pedido || c.nf ? SITUACAO[parcela].rotulo : "sem pedido"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {erroCancelar ? (
                            <p className="mt-1 text-xs text-[#B3261E]">{erroCancelar}</p>
                          ) : null}
                          {podeEditar ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {alvosDe(l.cargas).map((a) => (
                                <Button
                                  key={a.pedidoNumero || "avulsa"}
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setNovo(a)}
                                >
                                  <Plus className="mr-1 h-3.5 w-3.5" />
                                  {a.pedidoNumero ? `Adicionar · ${a.pedidoNumero}` : "Adicionar"}
                                </Button>
                              ))}
                              {marcadas.length && !confirmando ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="ml-auto text-[#B3261E]"
                                  onClick={() => setConfirmando(true)}
                                >
                                  <X className="mr-1 h-3.5 w-3.5" />
                                  Cancelar{" "}
                                  {marcadas.length === 1
                                    ? "a data marcada"
                                    : `as ${marcadas.length} datas marcadas`}
                                </Button>
                              ) : null}
                              {marcadas.length && confirmando ? (
                                <span className="ml-auto flex flex-wrap items-center gap-2 text-xs">
                                  <b className="text-[#B3261E]">
                                    Cancelar {marcadas.length} carga(s)?
                                  </b>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    disabled={cancelando}
                                    onClick={() => {
                                      setCancelando(true);
                                      setErroCancelar("");
                                      alterarSituacao({
                                        data: { ids: marcadas, situacao: "cancelado" },
                                      })
                                        .then(() => {
                                          limpaMarcas();
                                          atualiza();
                                        })
                                        .catch((e) =>
                                          setErroCancelar(
                                            e instanceof Error ? e.message : String(e),
                                          ),
                                        )
                                        .finally(() => setCancelando(false));
                                    }}
                                  >
                                    {cancelando ? "Cancelando…" : "Sim, cancelar"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={cancelando}
                                    onClick={() => setConfirmando(false)}
                                  >
                                    Não
                                  </Button>
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        Atendimento = peso faturado (NF digitada na carga; sem ela, notas do pedido) ÷ volume
        programado, com ou sem data (cada pedido conta no máximo 100%). Clique no cliente para ver
        as cargas.
      </p>

      {novo ? (
        <ProgramarPedido
          alvo={novo}
          mesInicial={inicio.slice(0, 7)}
          categoria={categoria}
          local={local}
          transportadoras={transportadoras}
          toneladasDe={toneladasDe}
          onFechar={() => setNovo(null)}
          onSalvo={() => {
            setNovo(null);
            void q.refetch();
            onSalvo();
          }}
        />
      ) : null}
    </div>
  );
}

interface Grupo {
  cliente: string;
  produto: string;
  pedido: string;
  /** pedido entregue a outro cliente (marcado em Pedidos) */
  remessa: Remessa | undefined;
  cargas: Carga[];
  at: ReturnType<typeof calculaAtendimento>;
}

/** Só dá para cancelar o que ainda não carregou. */
const podeCancelar = ({ c }: { c: Carga }) => c.situacao !== "carregado" && !c.nf;

interface Alvo {
  pedidoId?: string;
  pedidoNumero?: string;
  item?: number | null;
  cliente?: string;
}

/** Um "adicionar" por pedido presente na linha; carga avulsa só leva o nome do cliente. */
function alvosDe(cargas: { c: Carga; pedido: string }[]): Alvo[] {
  const m = new Map<string, Alvo>();
  for (const { c, pedido } of cargas)
    m.set(pedido, {
      pedidoId: c.pedidoId,
      pedidoNumero: pedido,
      item: c.pedidoItem,
      cliente: c.cliente,
    });
  return [...m.values()];
}

/** Onde contam as notas do pedido que não foram digitadas em nenhuma carga. */
function localDasNotas(cargas: Carga[], pedido: string): LocalCarga | undefined {
  const locais = cargas.filter((c) => c.pedidoNumero === pedido).map((c) => c.local);
  return locais.includes("VLN") ? "VLN" : locais.sort()[0];
}

/** Alguns cadastros repetem cidade e CNPJ no nome: "GSA - GOIÂNIA/GO - 00.000.000/0000-00". */
const nomeCurto = (n: string) => n.replace(/(\s+-\s+[^-]+\/[A-Z]{2})?\s+-\s+[\d./-]{14,}$/, "");

/** Quem recebe (destinatário da remessa ou o próprio cliente) e a observação sob o nome. */
function quemRecebe(g: Grupo) {
  if (g.remessa) {
    const r = g.remessa;
    const lugar = [r.destinatarioMunicipio, r.destinatarioUf].filter(Boolean).join("/");
    return {
      nome: nomeCurto(r.destinatarioNome),
      nota: lugar,
      bloco: g.cliente,
    };
  }
  // a Pontual compra para entregar a terceiros: sem marcação, falta informar quem recebe
  const falta = g.pedido && /atacadista pontual/i.test(g.cliente);
  return {
    nome: g.cliente,
    nota: falta ? "remessa não informada" : "",
    bloco: falta ? g.cliente : "",
  };
}

/** Soma os pedidos de cada destinatário/produto; quem está atrasado aparece primeiro. */
function resumoPorCliente(grupos: Grupo[]) {
  const m = new Map<string, Grupo[]>();
  for (const g of grupos) {
    const { nome, nota, bloco } = quemRecebe(g);
    const k = `${bloco}|${nome}|${nota}|${g.produto}`;
    m.set(k, [...(m.get(k) ?? []), g]);
  }
  return [...m.entries()]
    .map(([chave, gs]) => {
      const com = gs.filter((g) => g.pedido || g.at.faturado > 0);
      const programado = gs.reduce((s, g) => s + g.at.programado, 0);
      const previsto = com.reduce((s, g) => s + g.at.programado, 0);
      const atendido = com.reduce((s, g) => s + g.at.atendido, 0);
      const faturado = com.reduce((s, g) => s + g.at.faturado, 0);
      const falta = Math.max(0, previsto - atendido);
      const atendimento = previsto > 0 ? (atendido / previsto) * 100 : null;
      const cargas = gs.flatMap((g) =>
        g.cargas.map((c) => ({
          c,
          pedido: g.pedido,
          parcela: g.at.parcelas[c.id] ?? "programada",
        })),
      );
      const atrasadas = cargas.filter((x) => x.pedido && x.parcela === "atrasada").length;
      const proxima = cargas
        .filter((x) => !x.c.semData && ["programada", "parcial"].includes(x.parcela))
        .map((x) => x.c.dataEntrega || x.c.dataCarregamento)
        .filter((d) => d >= hojeIso())
        .sort()[0];
      // 0 atrasado, 1 em andamento, 2 sem data, 3 atendido
      const status =
        atendimento != null && atendimento >= 95
          ? { ordem: 3, texto: "Atendido", cls: SITUACAO.atendida.cls }
          : atrasadas
            ? { ordem: 0, texto: "Atrasado", cls: SITUACAO.atrasada.cls }
            : proxima
              ? { ordem: 1, texto: `Próxima ${br(proxima)}`, cls: SITUACAO.programada.cls }
              : cargas.some((x) => x.parcela === "carregada" || x.parcela === "semNota")
                ? { ordem: 2, texto: "Carregado, sem NF", cls: SITUACAO.carregada.cls }
                : cargas.some((x) => x.c.semData)
                  ? { ordem: 2, texto: "Falta definir data", cls: SITUACAO.parcial.cls }
                  : previsto > 0
                    ? { ordem: 1, texto: "Em aberto", cls: SITUACAO.programada.cls }
                    : {
                        ordem: 3,
                        texto: com.length ? "Suspenso" : "Sem pedido",
                        cls: SITUACAO.fora.cls,
                      };
      return {
        chave,
        cliente: quemRecebe(gs[0]!).nome,
        produto: gs[0]!.produto,
        nota: quemRecebe(gs[0]!).nota,
        bloco: quemRecebe(gs[0]!).bloco,
        temPedido: com.length > 0,
        programado,
        faturado,
        falta,
        atendimento,
        cargas,
        status,
      };
    })
    .sort(
      (a, b) =>
        // blocos de remessa primeiro; o restante ("") vem depois
        Number(!a.bloco) - Number(!b.bloco) ||
        a.bloco.localeCompare(b.bloco, "pt-BR") ||
        a.status.ordem - b.status.ordem ||
        b.falta - a.falta,
    );
}

/** Pedidos dos últimos meses, inclusive os já faturados (podem precisar de mais uma carga). */
function usePedidosParaProgramar() {
  const h = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const inicio = iso(new Date(h.getFullYear(), h.getMonth() - 3, 1));
  const fim = hojeIso();
  return useQuery({
    queryKey: ["pedidos-programar", inicio, fim],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const out = new Map<string, PedidoLinha>();
      for (const [a, b] of mesesDoPeriodo(inicio, fim)) {
        const r = await listarPedidosWk({ data: { inicio: a, fim: b } });
        for (const p of r.pedidos) out.set(p.id, p);
      }
      return [...out.values()]
        .filter((p) => p.situacao !== "Cancelado")
        .sort((a, b) => (b.emissao ?? "").localeCompare(a.emissao ?? ""));
    },
  });
}

interface Linha {
  entrega: string;
  data: string; // carregamento
  volume: string;
  transportadora: string;
}
const linhaVazia = (): Linha => ({ entrega: "", data: "", volume: "", transportadora: "" });

const PASSOS = ["1. Pedido e volume", "2. Datas de entrega", "3. Transportadora"];

function FilaDatas({
  itens,
  podeEditar,
  onSalvo,
}: {
  itens: { c: Carga; pedido: string }[];
  podeEditar: boolean;
  onSalvo: () => void;
}) {
  const [valor, setValor] = useState<Record<string, Partial<Linha>>>({});
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState("");
  const muda = (id: string, campo: keyof Linha, v: string) =>
    setValor((x) => ({ ...x, [id]: { ...x[id], [campo]: v } }));
  async function executar(id: string, acao: () => Promise<unknown>) {
    setSalvando(id);
    setErro("");
    try {
      await acao();
      setValor((x) => ({ ...x, [id]: {} }));
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando("");
    }
  }
  if (!itens.length) return <Vazio>Nenhum volume sem data neste mês.</Vazio>;
  return (
    <div className="space-y-2">
      {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-1.5">Cliente / produto</th>
              <th className="px-3 py-1.5 text-right">Sem data</th>
              <th className="px-3 py-1.5">Entrega</th>
              <th className="px-3 py-1.5">Carregamento</th>
              <th className="px-3 py-1.5">Volume</th>
              <th className="px-3 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {itens.map(({ c, pedido }) => {
              const emUnidade = c.quantidade != null;
              const disponivel = emUnidade ? c.quantidade! : c.toneladas;
              const unidade = emUnidade ? c.unidade : "t";
              const l = valor[c.id] ?? {};
              const v = l.volume === undefined ? disponivel : numero(l.volume);
              const entrega = l.entrega ?? c.dataEntrega ?? "";
              const invalido =
                !l.data ||
                !(v > 0 && v <= disponivel + 0.001) ||
                Boolean(entrega && l.data > entrega);
              return (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="px-3 py-1.5">
                    <div className="font-semibold">{c.cliente}</div>
                    <div className="text-muted-foreground">
                      {c.produto} {pedido ? `· ${pedido}` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {n3(disponivel)} {unidade}
                  </td>
                  <td className="px-3 py-1.5">
                    <Input
                      type="date"
                      className="h-8 w-36"
                      disabled={!podeEditar}
                      value={entrega}
                      onChange={(e) => muda(c.id, "entrega", e.target.value)}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <Input
                      type="date"
                      className="h-8 w-36"
                      disabled={!podeEditar}
                      value={l.data ?? ""}
                      onChange={(e) => muda(c.id, "data", e.target.value)}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <Input
                      className="h-8 w-24"
                      disabled={!podeEditar}
                      value={l.volume ?? String(disponivel).replace(".", ",")}
                      onChange={(e) => muda(c.id, "volume", e.target.value)}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">
                    {podeEditar ? (
                      <>
                        <Button
                          size="sm"
                          disabled={invalido || salvando === c.id}
                          onClick={() =>
                            void executar(c.id, () =>
                              definirDatas({
                                data: {
                                  id: c.id,
                                  dataCarregamento: l.data!,
                                  dataEntrega: entrega,
                                  fracao: Math.min(1, v / disponivel),
                                },
                              }),
                            )
                          }
                        >
                          Salvar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[#B3261E]"
                          disabled={salvando === c.id}
                          onClick={() =>
                            void executar(c.id, () =>
                              alterarSituacao({ data: { ids: [c.id], situacao: "cancelado" } }),
                            )
                          }
                        >
                          Cancelar volume
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilaTransportadora({
  itens,
  transportadoras,
  podeEditar,
  onSalvo,
}: {
  itens: { c: Carga; pedido: string }[];
  transportadoras: Transportadora[];
  podeEditar: boolean;
  onSalvo: () => void;
}) {
  const [valor, setValor] = useState<Record<string, string>>({});
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState("");
  async function salvar(id: string) {
    const transportadora = (valor[id] ?? "").trim();
    setSalvando(id);
    setErro("");
    try {
      await definirTransportadora({
        data: {
          id,
          transportadora,
          transportadoraId: transportadoras.find((t) => t.nome === transportadora)?.id ?? "",
        },
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando("");
    }
  }
  if (!itens.length) return <Vazio>Todas as cargas do mês já têm transportadora.</Vazio>;
  return (
    <div className="space-y-2">
      {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
      <datalist id="transportadoras-fila">
        {transportadoras.map((t) => (
          <option key={t.id} value={t.nome} />
        ))}
      </datalist>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-1.5">Carrega</th>
              <th className="px-3 py-1.5">Entrega</th>
              <th className="px-3 py-1.5">Cliente / produto</th>
              <th className="px-3 py-1.5">Destino</th>
              <th className="px-3 py-1.5 text-right">Volume</th>
              <th className="px-3 py-1.5">Transportadora</th>
            </tr>
          </thead>
          <tbody>
            {itens.map(({ c, pedido }) => (
              <tr key={c.id} className="border-b last:border-0">
                <td className="px-3 py-1.5 font-semibold">
                  {c.semData ? "—" : br(c.dataCarregamento)}
                </td>
                <td className="px-3 py-1.5">{c.dataEntrega ? br(c.dataEntrega) : "—"}</td>
                <td className="px-3 py-1.5">
                  <div className="font-semibold">{c.cliente}</div>
                  <div className="text-muted-foreground">
                    {c.produto} {pedido ? `· ${pedido}` : ""}
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  {[c.municipio, c.uf].filter(Boolean).join("/") || "—"}
                </td>
                <td className="px-3 py-1.5 text-right">{t1(c.toneladas)}</td>
                <td className="px-3 py-1.5">
                  {podeEditar ? (
                    <div className="flex gap-1">
                      <Input
                        className="h-8 min-w-[220px]"
                        list="transportadoras-fila"
                        value={valor[c.id] ?? ""}
                        onChange={(e) => setValor((v) => ({ ...v, [c.id]: e.target.value }))}
                      />
                      <Button
                        size="sm"
                        disabled={!(valor[c.id] ?? "").trim() || salvando === c.id}
                        onClick={() => void salvar(c.id)}
                      >
                        Salvar
                      </Button>
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProgramarPedido({
  alvo,
  mesInicial,
  categoria,
  local,
  transportadoras,
  toneladasDe,
  onFechar,
  onSalvo,
}: {
  alvo: Alvo;
  mesInicial: string;
  categoria: CategoriaCarga;
  local: LocalCarga;
  transportadoras: Transportadora[];
  toneladasDe: Tonelagem;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const pedidos = usePedidosParaProgramar();
  const [busca, setBusca] = useState(alvo.pedidoNumero || alvo.cliente || "");
  const [sel, setSel] = useState<{ p: PedidoLinha; i: PedidoItemLinha } | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([linhaVazia()]);
  const [passo, setPasso] = useState(1);
  const [volumeTotal, setVolumeTotal] = useState("");
  const [mes, setMes] = useState(mesInicial);
  const [transpResto, setTranspResto] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const jaQ = useQuery({
    queryKey: ["programacao-do-pedido", sel?.p.id],
    enabled: !!sel,
    staleTime: 0,
    retry: false,
    queryFn: () => programacaoDosPedidos({ data: { ids: [sel!.p.id] } }),
  });

  const opcoes = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return (pedidos.data ?? [])
      .flatMap((p) => p.itens.map((i) => ({ p, i })))
      .filter(
        ({ p, i }) =>
          !i.cancelado &&
          // sem saldo só aparece quando se procura (pedido todo faturado)
          (i.pendente > 0 || b.length >= 3) &&
          (i.categoria === "Gordura" ? "Gordura" : "Granel") === categoria &&
          (!b || `${p.numero} ${p.cliente} ${i.produto}`.toLowerCase().includes(b)),
      )
      .sort((x, y) => Number(y.i.pendente > 0) - Number(x.i.pendente > 0))
      .slice(0, 60);
  }, [pedidos.data, busca, categoria]);

  // aberto pelo "+" de um cliente: escolhe o item do pedido sozinho (só uma vez)
  const escolheu = useRef(false);
  useEffect(() => {
    if (escolheu.current || !alvo.pedidoNumero || !pedidos.data) return;
    escolheu.current = true;
    const doPedido = opcoes.filter(({ p }) => p.numero === alvo.pedidoNumero);
    const achado =
      doPedido.find(({ i }) => i.item === alvo.item) ??
      (doPedido.length === 1 ? doPedido[0] : undefined);
    if (achado) setSel(achado);
  }, [alvo, pedidos.data, opcoes]);

  // volume na unidade do item (t no granel; caixas/baldes na gordura)
  const granel = sel ? sel.i.unidade.trim().toUpperCase() === "TON" : true;
  const unidade = sel ? (granel ? "t" : sel.i.unidade) : "";
  const jaProgramado = (jaQ.data ?? [])
    .filter(
      (c) =>
        !["carregado", "cancelado"].includes(c.situacao) &&
        (c.pedidoItem == null || c.pedidoItem === sel?.i.item),
    )
    .reduce((s, c) => s + (granel ? c.toneladas : (c.quantidade ?? 0)), 0);
  const saldo = sel ? Math.max(0, Math.round((sel.i.pendente - jaProgramado) * 1000) / 1000) : 0;
  const total = numero(volumeTotal);
  // acima do disponível (inclusive pedido sem saldo) só com confirmação
  const excede = !!sel && total > saldo + 0.001;
  const [confirmado, setConfirmado] = useState("");
  const chaveExcesso = `${sel?.p.id}|${sel?.i.item}|${volumeTotal}`;
  const volumeOk =
    !jaQ.isLoading && !jaQ.error && total > 0 && (!excede || confirmado === chaveExcesso);
  const soma = linhas.reduce((s, l) => s + (numero(l.volume) || 0), 0);
  const resta = Math.round(((total || 0) - soma) * 1000) / 1000;
  const cheia = (l: Linha) => numero(l.volume) > 0;
  const completas = linhas.filter(cheia);
  const datasOk =
    linhas.every((l) => cheia(l) || !(l.entrega || l.data || l.volume)) &&
    linhas.every((l) => !l.data || !l.entrega || l.data <= l.entrega) &&
    resta >= -0.001;
  const pode = !!sel && volumeOk && datasOk && Boolean(mes);
  /** último dia do mês escolhido: referência do volume que ainda não tem data */
  const refMes = mes
    ? new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0))
        .toISOString()
        .slice(0, 10)
    : "";

  const muda = (n: number, campo: keyof Linha, v: string) =>
    setLinhas((l) => l.map((x, j) => (j === n ? { ...x, [campo]: v } : x)));

  async function salvar(soVolume = false) {
    if (!sel) return;
    setSalvando(true);
    setErro("");
    const { p, i } = sel;
    const usadas = soVolume ? [] : completas;
    const semDistribuir = soVolume ? total : resta;
    const partes = [
      ...usadas.map((l) => ({ ...l, v: numero(l.volume) })),
      ...(semDistribuir > 0.001
        ? [{ ...linhaVazia(), v: semDistribuir, transportadora: soVolume ? "" : transpResto }]
        : []),
    ];
    const datas = partes.map((l) => {
      const transportadora = l.transportadora.trim();
      return {
        data: l.data || refMes,
        semData: !l.data,
        dataEntrega: l.entrega,
        toneladas: granel ? l.v : toneladasDe(i.produtoCodigo, i.produto, i.unidade, l.v),
        quantidade: granel ? null : l.v,
        transportadora,
        transportadoraId: transportadoras.find((t) => t.nome === transportadora)?.id ?? "",
      };
    });
    try {
      await salvarCarga({
        data: {
          dataCarregamento: datas[0]!.data,
          produto: resumido(i.produtoCodigo, i.produto),
          produtoCodigo: i.produtoCodigo,
          categoria,
          local,
          cliente: p.cliente,
          clienteCodigo: p.clienteId,
          municipio: p.municipio,
          uf: p.uf,
          toneladas: datas[0]!.toneladas,
          quantidade: datas[0]!.quantidade,
          unidade: granel ? "" : i.unidade,
          pedidoId: p.id,
          pedidoNumero: p.numero,
          pedidoItem: i.item,
          dataEntrega: datas[0]!.dataEntrega,
          datas,
        },
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setSalvando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="w-full max-w-3xl space-y-3 rounded-xl border bg-card p-4 text-sm shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Programar pedido</h2>
          <button type="button" title="Fechar" onClick={onFechar}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-4 border-b pb-2 text-xs">
          {PASSOS.map((p, n) => (
            <span key={p} className={passo === n + 1 ? "font-semibold" : "text-muted-foreground"}>
              {p}
            </span>
          ))}
        </div>

        {!sel ? (
          <>
            <Input
              autoFocus
              placeholder="Buscar pedido, cliente ou produto…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            {pedidos.isLoading ? <Carregando mensagem="Lendo os pedidos…" compacto /> : null}
            {pedidos.error ? (
              <p className="text-[#B3261E]">{(pedidos.error as Error).message}</p>
            ) : null}
            <div className="max-h-[55vh] overflow-y-auto">
              {opcoes.map(({ p, i }) => (
                <button
                  key={`${p.id}-${i.item}`}
                  type="button"
                  onClick={() => {
                    setSel({ p, i });
                    setLinhas([linhaVazia()]);
                    setVolumeTotal("");
                  }}
                  className="flex w-full items-center gap-3 border-b px-1 py-1.5 text-left text-xs hover:bg-secondary"
                >
                  <span className="font-mono">{p.numero}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <b>{p.cliente}</b> · {resumido(i.produtoCodigo, i.produto)}
                  </span>
                  <span className={i.pendente > 0 ? "" : "text-[#B3261E]"}>
                    {i.pendente > 0
                      ? `saldo ${n3(i.pendente)} ${i.unidade.toUpperCase() === "TON" ? "t" : i.unidade}`
                      : "sem saldo"}
                  </span>
                </button>
              ))}
              {pedidos.data && !opcoes.length ? <Vazio>Nenhum pedido encontrado.</Vazio> : null}
            </div>
          </>
        ) : (
          <>
            <div className="rounded-lg bg-secondary p-2 text-xs">
              <b>{sel.p.cliente}</b> · {resumido(sel.i.produtoCodigo, sel.i.produto)} · pedido{" "}
              <span className="font-mono">{sel.p.numero}</span>
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => {
                  setSel(null);
                  setPasso(1);
                }}
              >
                trocar
              </button>
              <div className="mt-1">
                Saldo do pedido: <b>{n3(sel.i.pendente)}</b> {unidade} · já programado em aberto:{" "}
                <b>{n3(jaProgramado)}</b> · disponível para programar: <b>{n3(saldo)}</b> {unidade}
              </div>
              {jaQ.error ? (
                <div className="text-[#B3261E]">{(jaQ.error as Error).message}</div>
              ) : null}
            </div>

            {passo === 1 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold">Volume a programar ({unidade})</span>
                <Input
                  autoFocus
                  className={`w-36 ${total > saldo + 0.001 ? "border-[#B3261E]" : ""}`}
                  value={volumeTotal}
                  onChange={(e) => setVolumeTotal(e.target.value)}
                />
                <Button
                  variant="ghost"
                  onClick={() => setVolumeTotal(String(saldo).replace(".", ","))}
                >
                  Usar saldo total
                </Button>
                <span className="ml-2 text-xs font-semibold">Mês</span>
                <Input
                  type="month"
                  className="w-40"
                  value={mes}
                  onChange={(e) => setMes(e.target.value)}
                />
              </div>
            ) : null}

            {passo === 1 && excede && confirmado !== chaveExcesso && !jaQ.isLoading ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#F0DDB0] bg-[#FCF3DC] p-2 text-xs text-[#8A5300]">
                <span className="font-semibold">
                  {saldo > 0
                    ? `O volume passa do disponível no pedido (${n3(saldo)} ${unidade}). Deseja continuar?`
                    : "O pedido não possui mais quantidades disponíveis. Deseja continuar?"}
                </span>
                <Button size="sm" onClick={() => setConfirmado(chaveExcesso)}>
                  Sim, continuar
                </Button>
              </div>
            ) : null}

            {passo === 2 ? (
              <>
                <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 text-xs font-semibold text-muted-foreground">
                  <span>Data de entrega (opcional)</span>
                  <span>Data de carregamento (opcional)</span>
                  <span>Volume ({unidade})</span>
                  <span className="w-4" />
                </div>
                {linhas.map((l, n) => (
                  <div key={n} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2">
                    <Input
                      type="date"
                      value={l.entrega}
                      onChange={(e) => muda(n, "entrega", e.target.value)}
                    />
                    <Input
                      type="date"
                      className={
                        l.data && l.entrega && l.data > l.entrega ? "border-[#B3261E]" : ""
                      }
                      value={l.data}
                      onChange={(e) => muda(n, "data", e.target.value)}
                    />
                    <Input value={l.volume} onChange={(e) => muda(n, "volume", e.target.value)} />
                    <button
                      type="button"
                      title="Remover data"
                      disabled={linhas.length === 1}
                      onClick={() => setLinhas((x) => x.filter((_, j) => j !== n))}
                      className="disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setLinhas((l) => [
                        ...l,
                        {
                          ...linhaVazia(),
                          volume: resta > 0 ? String(resta).replace(".", ",") : "",
                        },
                      ])
                    }
                  >
                    <Plus className="mr-1 h-4 w-4" /> Outra data
                  </Button>
                  {linhas.length === 1 && !linhas[0]!.volume ? (
                    <Button variant="ghost" onClick={() => muda(0, "volume", volumeTotal)}>
                      Tudo nesta data
                    </Button>
                  ) : null}
                  <span className={`text-xs ${resta < -0.001 ? "text-[#B3261E]" : ""}`}>
                    {Math.abs(resta) <= 0.001
                      ? "Volume todo distribuído."
                      : resta > 0
                        ? `${n3(resta)} ${unidade} ficam sem data.`
                        : `Passou ${n3(-resta)} ${unidade}.`}
                  </span>
                </div>
              </>
            ) : null}

            {passo === 3 ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Opcional: o que ficar em branco vai para a fila “Sem transportadora”.
                </p>
                <datalist id="transportadoras-prog">
                  {transportadoras.map((t) => (
                    <option key={t.id} value={t.nome} />
                  ))}
                </datalist>
                {linhas.map((l, n) =>
                  cheia(l) ? (
                    <div key={n} className="flex flex-wrap items-center gap-2">
                      <span className="w-60 text-xs">
                        Entrega <b>{l.entrega ? br(l.entrega) : "—"}</b> · carrega{" "}
                        {l.data ? br(l.data) : "—"} · {l.volume} {unidade}
                      </span>
                      <Input
                        className="min-w-[240px] flex-1"
                        list="transportadoras-prog"
                        placeholder="Transportadora"
                        value={l.transportadora}
                        onChange={(e) => muda(n, "transportadora", e.target.value)}
                      />
                    </div>
                  ) : null,
                )}
                {resta > 0.001 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-60 text-xs">
                      Sem data · {n3(resta)} {unidade}
                    </span>
                    <Input
                      className="min-w-[240px] flex-1"
                      list="transportadoras-prog"
                      placeholder="Transportadora"
                      value={transpResto}
                      onChange={(e) => setTranspResto(e.target.value)}
                    />
                  </div>
                ) : null}
              </>
            ) : null}
            {erro ? <p className="text-[#B3261E]">{erro}</p> : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onFechar}>
                Cancelar
              </Button>
              {passo > 1 ? (
                <Button variant="outline" onClick={() => setPasso(passo - 1)}>
                  Voltar
                </Button>
              ) : null}
              {passo < 3 ? (
                <Button
                  variant="outline"
                  disabled={(passo === 1 ? !volumeOk || !mes : !pode) || salvando}
                  onClick={() => void salvar(passo === 1)}
                >
                  {salvando ? "Salvando…" : passo === 1 ? "Salvar só o volume" : "Salvar agora"}
                </Button>
              ) : null}
              {passo < 3 ? (
                <Button
                  disabled={passo === 1 ? !volumeOk : !datasOk}
                  onClick={() => setPasso(passo + 1)}
                >
                  Avançar
                </Button>
              ) : (
                <Button disabled={!pode || salvando} onClick={() => void salvar()}>
                  {salvando ? "Salvando…" : "Programar"}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
