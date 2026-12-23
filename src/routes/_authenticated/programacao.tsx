import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileText,
  MapPin,
  Pause,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Search,
  Users,
  X,
} from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import { Carregando, Vazio, dataBR, n2 } from "@/components/painel";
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
  alterarSituacao,
  eventosCarga,
  excluirCarga,
  listarProgramacao,
  salvarCarga,
  type Carga,
  type CargaForm,
  type CategoriaCarga,
  type Situacao,
  LOCAIS,
  type LocalCarga,
} from "@/lib/programacao.functions";
import { listarOrdens, pesosProdutos } from "@/lib/ordens.functions";
import { listarRemessas, type Remessa } from "@/lib/remessa.functions";
import { listarPedidosWk } from "@/lib/pedidos.functions";
import type { PedidoLinha } from "@/lib/pedidos.server";
import { mesesDoPeriodo } from "@/lib/periodo";
import { gerarProgramacaoPdf } from "@/lib/programacao-pdf";
import { grupoVenda, kgDoItem, resumido } from "@/lib/produto-resumo";
import transportadorasWk from "@/lib/transportadoras-wk.json";
import produtosWk from "@/lib/produtos-wk.json";
import {
  REGRAS_PADRAO,
  indiceRegras,
  paletizar,
  textoPallet,
  type BuscaRegra,
  type Paletes,
} from "@/lib/paletizacao";
import { listarRegrasPallet } from "@/lib/paletizacao.functions";
import { ProgramacaoAtendimento } from "@/components/programacao-atendimento";

export const Route = createFileRoute("/_authenticated/programacao")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Programação de carregamento — Portal Comercial WK" }] }),
});

/* ------------------------------ apoio ------------------------------ */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const somaDias = (s: string, n: number) => {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const HOJE = () => iso(new Date());
/** último dia do mês "yyyy-mm" */
const fimDoMes = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return iso(new Date(y!, mm!, 0));
};
const somaMes = (m: string, n: number) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(y!, mm! - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const nomeMes = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y!, mm! - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};
/** dia (local) de um timestamp */
const diaDe = (v: string) => iso(new Date(v));
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const diaSemana = (s: string) => SEMANA[new Date(`${s}T12:00:00`).getDay()] ?? "";
const t2 = (v: number) =>
  `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`;
const dataHora = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const TRANSPORTADORAS = Object.entries(transportadorasWk as Record<string, string>)
  .map(([id, nome]) => ({ id, nome }))
  .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

/** Produtos de venda (famílias 01, 02 e 03) com o nome resumido da planilha (RBDPO, CPO…). */
const PRODUTOS = Object.values(
  produtosWk as Record<string, { codigo: string; descricao: string; unidade: string }>,
)
  .filter((p) => ["01", "02", "03"].includes(p.codigo.slice(0, 2)))
  .map((p) => ({ ...p, resumo: resumido(p.codigo, p.descricao) }))
  .sort((a, b) => a.resumo.localeCompare(b.resumo, "pt-BR"));

let PESOS: Record<string, number> = {};

/* ------------------------------ paletização (gordura) ------------------------------ */
let REGRA: BuscaRegra = indiceRegras(REGRAS_PADRAO);
const DESCRICAO = new Map(
  Object.values(
    produtosWk as Record<string, { codigo: string; descricao: string; unidade: string }>,
  ).map((p) => [p.codigo, p.descricao]),
);
/** Pallets da carga de gordura pela regra de paletização (null = granel / sem quantidade). */
function palletDe(c: {
  categoria?: CategoriaCarga | undefined;
  produtoCodigo?: string | undefined;
  produto?: string | undefined;
  quantidade?: number | null | undefined;
  unidade?: string | undefined;
}): { p: Paletes; texto: string; porPallet: number } | { semRegra: true } | null {
  if (c.categoria !== "Gordura" || !c.quantidade || !(c.quantidade > 0)) return null;
  const cod = c.produtoCodigo ?? "";
  const rg = REGRA(cod, DESCRICAO.get(cod) ?? c.produto ?? "");
  if (!rg) return { semRegra: true };
  const p = paletizar(c.quantidade, rg.qtdPallet);
  return { p, texto: textoPallet(p, c.unidade || rg.tipo), porPallet: rg.qtdPallet };
}
/** Soma de pallets (fração) e quantas cargas não fecham pallet. */
function somaPallets(l: Carga[]) {
  let pal = 0;
  let cheios = 0;
  let sobra = 0;
  for (const c of l) {
    const x = palletDe(c);
    if (x && "p" in x) {
      pal += x.p.fracao;
      cheios += x.p.cheios;
      if (x.p.sobra) sobra += 1;
    }
  }
  return { pal, cheios, sobra };
}
const nPal = (v: number) =>
  `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} pallet${Math.abs(v - 1) < 1e-9 ? "" : "s"}`;
const toneladasDe = (codigo: string, produto: string, unidade: string, q: number) => {
  const tab = PESOS[codigo] ?? PESOS[codigo.replace(/\D/g, "").padStart(8, "0")];
  return Math.round((kgDoItem(codigo, produto, unidade, q, q * 1e6, tab) / 1000) * 1000) / 1000;
};

const SIT: Record<
  Situacao,
  { label: string; icone: ReactNode; cls: string; tom: "neutro" | "bom" | "alerta" | "aviso" }
> = {
  programado: {
    label: "Programado",
    icone: <Clock className="h-3.5 w-3.5" />,
    cls: "border-[#D5DED2] bg-white text-[#5B6B60]",
    tom: "neutro",
  },
  patio: {
    label: "No pátio",
    icone: <MapPin className="h-3.5 w-3.5" />,
    cls: "border-[#F2D7A6] bg-[#FDF0DD] text-[#8A5300]",
    tom: "aviso",
  },
  carregado: {
    label: "Carregado",
    icone: <Check className="h-3.5 w-3.5" />,
    cls: "border-[#BFDDC3] bg-[#E3F1E4] text-[#1F6B35]",
    tom: "bom",
  },
  nao_carregado: {
    label: "Não carregado",
    icone: <X className="h-3.5 w-3.5" />,
    cls: "border-[#F2C7C3] bg-[#FBE4E2] text-[#B3261E]",
    tom: "alerta",
  },
  reprogramado: {
    label: "Reprogramado",
    icone: <RotateCcw className="h-3.5 w-3.5" />,
    cls: "border-[#C9D8F0] bg-[#E8F0FB] text-[#1F4E8C]",
    tom: "neutro",
  },
  suspenso: {
    label: "Suspenso",
    icone: <Pause className="h-3.5 w-3.5" />,
    cls: "border-[#D9CCEB] bg-[#F1EBF8] text-[#5B3A8C]",
    tom: "neutro",
  },
  cancelado: {
    label: "Cancelado",
    icone: <X className="h-3.5 w-3.5" />,
    cls: "border-[#DDD] bg-[#F2F2F2] text-[#888] line-through",
    tom: "neutro",
  },
};

/** ainda vai carregar (suspensa pelo cliente não conta: não fica atrasada nem "a carregar") */
const pendente = (c: Carga) => !["carregado", "cancelado", "suspenso"].includes(c.situacao);
/** pode ser reprogramada / suspensa */
const emAberto = (c: Carga) => !["carregado", "cancelado"].includes(c.situacao);
const chamarEm = (c: Carga) => somaDias(c.dataCarregamento, -1);
/** Gordura: caixas/baldes; o resto é granel. */
const categoriaDoProduto = (resumo: string, unidade: string): CategoriaCarga =>
  grupoVenda(resumo) === "Gordura" || ["CX", "BD", "UN", "UND"].includes(unidade.toUpperCase())
    ? "Gordura"
    : "Granel";

function Chip({ sit }: { sit: Situacao }) {
  const s = SIT[sit];
  return (
    <span
      className={
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
        s.cls
      }
    >
      {s.icone}
      {s.label}
    </span>
  );
}

/* ------------------------------ página ------------------------------ */

type Aba = "todas" | "pendentes" | "carregadas" | "problemas" | "suspensas" | "canceladas";

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(access?.isAdmin || access?.editPages.includes("wk_programacao"));
  const hoje = HOJE();
  const [mes, setMes] = useState(hoje.slice(0, 7)); // "yyyy-mm"
  const inicio = `${mes}-01`;
  const fim = fimDoMes(mes);
  const [cat, setCat] = useState<CategoriaCarga>("Granel");
  const [local, setLocal] = useState<LocalCarga>("VLN");
  const [aba, setAba] = useState<Aba>("todas");
  const [busca, setBusca] = useState("");
  const [fTransp, setFTransp] = useState("");
  const [fProduto, setFProduto] = useState("");
  const [fDia, setFDia] = useState("");
  /** só as cargas de hoje até o fim do mês (vale no mês atual) */
  const [soAFrente, setSoAFrente] = useState(false);
  const deHoje = soAFrente && mes === hoje.slice(0, 7);
  const [fCliente, setFCliente] = useState("");
  const [clientesAberto, setClientesAberto] = useState(() => {
    try {
      return localStorage.getItem("portal-wk:prog-clientes") !== "0";
    } catch {
      return true;
    }
  });
  const alternarClientes = () =>
    setClientesAberto((v) => {
      try {
        localStorage.setItem("portal-wk:prog-clientes", v ? "0" : "1");
      } catch {
        /* ignora */
      }
      return !v;
    });
  const [sel, setSel] = useState<Set<string>>(new Set());
  /** "atendimento" = por cliente/pedido; "cargas" = lista por data */
  const [visao, setVisao] = useState<"atendimento" | "cargas">("atendimento");
  const [versao, setVersao] = useState(0);
  /** parcela aberta a partir da visão de atendimento (pode ser de outro mês) */
  const [aberta, setAberta] = useState<Carga | null>(null);
  const [editando, setEditando] = useState<Partial<CargaForm> | null>(null);
  const [reprogramar, setReprogramar] = useState<string[] | null>(null);
  const [erroAcao, setErroAcao] = useState("");

  const pesos = useQuery({
    queryKey: ["produtos-peso"],
    queryFn: () => pesosProdutos(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (pesos.data) PESOS = pesos.data;
  // regras de paletização (as mesmas da tela Pedidos)
  const regrasQ = useQuery({
    queryKey: ["regras-paletizacao"],
    queryFn: () => listarRegrasPallet(),
    staleTime: 5 * 60_000,
    retry: false,
  });
  REGRA = useMemo(() => indiceRegras(regrasQ.data?.regras ?? REGRAS_PADRAO), [regrasQ.data]);

  const q = useQuery({
    queryKey: ["programacao", inicio, fim],
    queryFn: () => listarProgramacao({ data: { inicio, fim } }),
    staleTime: 20_000,
    retry: false,
  });
  // próximos 7 dias (podem passar para o mês seguinte)
  const q7 = useQuery({
    queryKey: ["programacao", hoje, somaDias(hoje, 7)],
    queryFn: () => listarProgramacao({ data: { inicio: hoje, fim: somaDias(hoje, 7) } }),
    staleTime: 20_000,
    retry: false,
  });
  const tudo = q.data ?? [];
  const todas = tudo.filter((c) => c.categoria === cat && c.local === local);
  const remessas = useRemessas();

  const filtradas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return todas.filter((c) => {
      if (deHoje && c.dataCarregamento < hoje) return false;
      if (fTransp && c.transportadora !== fTransp) return false;
      if (fProduto && c.produto !== fProduto) return false;
      if (b) {
        const t = [
          c.cliente,
          c.produto,
          c.transportadora,
          c.nf,
          c.pedidoNumero,
          c.comentario,
          c.uf,
          textoRemessa(remessas[c.pedidoId]),
        ]
          .join(" ")
          .toLowerCase();
        if (!t.includes(b)) return false;
      }
      return true;
    });
  }, [todas, busca, fTransp, fProduto, remessas, deHoje, hoje]);

  const porAba = (a: Aba, c: Carga) =>
    a === "todas"
      ? c.situacao !== "cancelado"
      : a === "pendentes"
        ? pendente(c)
        : a === "carregadas"
          ? c.situacao === "carregado"
          : a === "problemas"
            ? c.situacao === "nao_carregado" ||
              c.situacao === "reprogramado" ||
              (pendente(c) && c.dataCarregamento < hoje)
            : a === "suspensas"
              ? c.situacao === "suspenso"
              : c.situacao === "cancelado";
  const visiveis = filtradas.filter((c) => porAba(aba, c));
  const contar = (a: Aba) => filtradas.filter((c) => porAba(a, c)).length;

  const somaT = (l: Carga[]) => l.reduce((s, c) => s + c.toneladas, 0);

  // clientes programados (do que está visível na aba/filtros) — para a coluna lateral/filtro
  const clientesProg = useMemo(() => {
    const m = new Map<string, { cliente: string; n: number; t: number }>();
    for (const c of visiveis) {
      const k = c.cliente || "(sem cliente)";
      const o = m.get(k) ?? { cliente: k, n: 0, t: 0 };
      o.n += 1;
      o.t += c.toneladas;
      m.set(k, o);
    }
    return [...m.values()].sort((a, b) => b.t - a.t || a.cliente.localeCompare(b.cliente, "pt-BR"));
  }, [visiveis]);
  // a tabela respeita o cliente escolhido na coluna lateral
  const visiveisCli = fCliente
    ? visiveis.filter((c) => (c.cliente || "(sem cliente)") === fCliente)
    : visiveis;

  const transportadoras = [...new Set(todas.map((c) => c.transportadora).filter(Boolean))].sort();
  const produtos = [...new Set(todas.map((c) => c.produto).filter(Boolean))].sort();

  // agrupado por dia
  const dias = useMemo(() => {
    const m = new Map<string, Carga[]>();
    for (const c of visiveisCli) {
      const l = m.get(c.dataCarregamento) ?? [];
      l.push(c);
      m.set(c.dataCarregamento, l);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visiveisCli]);

  async function mudar(ids: string[], situacao: Situacao) {
    setErroAcao("");
    try {
      await alterarSituacao({ data: { ids, situacao } });
      setSel(new Set());
      await Promise.all([q.refetch(), q7.refetch()]);
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : String(e));
    }
  }

  function exportarCsv() {
    const cab = [
      "Data",
      "Semana",
      "Produto",
      "Cliente",
      "UF",
      "Remessa para",
      "Carga (t)",
      "Qtde",
      "Unidade",
      "Pallets",
      "Paletização",
      "Situação",
      "Pedido",
      "Data de entrega",
      "NF",
      "Comentário",
      "Transportadora",
      "Programado em",
      "Carregado em",
      "Reprogramada de",
    ];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const num = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));
    const linhas = visiveisCli.map((c) =>
      [
        dataBR(c.dataCarregamento),
        diaSemana(c.dataCarregamento),
        c.produto,
        c.cliente,
        c.uf,
        remessas[c.pedidoId]
          ? `${remessas[c.pedidoId]!.destinatarioNome} (${lugarRemessa(remessas[c.pedidoId]!)})`
          : "",
        num(c.toneladas),
        num(c.quantidade),
        c.unidade,
        ...(() => {
          const x = palletDe(c);
          if (!x) return ["", ""];
          if ("semRegra" in x) return ["", "sem regra de paletização"];
          return [String(x.p.cheios), x.texto];
        })(),
        SIT[c.situacao].label,
        c.pedidoNumero,
        c.dataEntrega ? dataBR(c.dataEntrega) : "",
        c.nf,
        c.comentario,
        c.transportadora,
        dataHora(c.criadoEm),
        c.carregadoEm ? dataBR(diaDe(c.carregadoEm)) : "",
        c.reprogramadaDe ? dataBR(c.reprogramadaDe) : "",
      ]
        .map(esc)
        .join(";"),
    );
    const blob = new Blob(["﻿" + [cab.map(esc).join(";"), ...linhas].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `programacao_${local}_${cat.toLowerCase()}_${mes}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const [gerandoPdf, setGerandoPdf] = useState(false);
  async function exportarPdf() {
    setGerandoPdf(true);
    setErroAcao("");
    try {
      const filtros = [
        fProduto ? `produto ${fProduto}` : "",
        fTransp ? `transportadora ${fTransp}` : "",
        busca.trim() ? `busca "${busca.trim()}"` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      await gerarProgramacaoPdf({
        mes,
        nomeMes: nomeMes(mes),
        categoria: cat,
        local,
        cargas: filtradas,
        remessas,
        filtros,
      });
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : String(e));
    } finally {
      setGerandoPdf(false);
    }
  }

  const idsSel = [...sel];
  const todasSel = visiveisCli.length > 0 && visiveisCli.every((c) => sel.has(c.id));
  const listaDias = fDia ? dias.filter(([d]) => d === fDia) : dias;
  const ativas = filtradas.filter((c) => c.situacao !== "cancelado");
  const nCarregadas = ativas.filter((c) => c.situacao === "carregado").length;
  const nAtrasadas = ativas.filter((c) => pendente(c) && c.dataCarregamento < hoje).length;
  const nSuspensas = ativas.filter((c) => c.situacao === "suspenso").length;
  const selSuspensas = idsSel.filter(
    (id) => todas.find((c) => c.id === id)?.situacao === "suspenso",
  ).length;

  return (
    <PageGuard page="wk_programacao">
      <div className="space-y-3">
        {/* cabeçalho */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-[26px] text-foreground">
              Programação de carregamento
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {ativas.length} cargas · {t2(somaT(ativas))}
              {cat === "Gordura" ? ` · ${nPal(somaPallets(ativas).pal)}` : ""} · {nCarregadas}{" "}
              carregadas
              {nAtrasadas ? (
                <span className="font-semibold text-[#B3261E]"> · {nAtrasadas} atrasada(s)</span>
              ) : null}
              {nSuspensas ? (
                <span className="font-semibold text-[#5B3A8C]"> · {nSuspensas} suspensa(s)</span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border bg-card p-0.5">
              {LOCAIS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setLocal(k);
                    if (k !== "VLN") setCat("Granel");
                    setSel(new Set());
                    setFTransp("");
                    setFProduto("");
                    setFDia("");
                  }}
                  className={
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition-colors " +
                    (local === k
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-secondary-foreground")
                  }
                >
                  {k}
                </button>
              ))}
            </div>
            <div
              className={`rounded-lg border bg-card p-0.5 ${local === "VLN" ? "inline-flex" : "hidden"}`}
            >
              {(["Granel", "Gordura"] as CategoriaCarga[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setCat(k);
                    setSel(new Set());
                    setFProduto("");
                    setFDia("");
                  }}
                  className={
                    "rounded-md px-4 py-1.5 text-sm font-semibold transition-colors " +
                    (cat === k
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-secondary-foreground")
                  }
                >
                  {k}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              title="PDF gerencial do mês (só o que está programado no mês)"
              onClick={exportarPdf}
              disabled={gerandoPdf || !filtradas.some((c) => c.situacao !== "cancelado")}
            >
              <FileText className="mr-1 h-4 w-4" />
              {gerandoPdf ? "Gerando…" : "PDF do mês"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Exportar CSV"
              onClick={exportarCsv}
              disabled={!visiveisCli.length}
            >
              <Download className="h-4 w-4" />
            </Button>
            {podeEditar ? (
              <Button
                onClick={() =>
                  setEditando({
                    dataCarregamento: somaDias(hoje, 1),
                    categoria: cat,
                    local,
                    toneladas: cat === "Granel" ? 40 : 0,
                  })
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Nova carga
              </Button>
            ) : null}
          </div>
        </div>

        <ProximosDias
          cargas={(q7.data ?? []).filter((c) => c.categoria === cat && c.local === local)}
          hoje={hoje}
          dia={fDia}
          onDia={(d) => {
            setFDia(d === fDia ? "" : d);
            if (d.slice(0, 7) !== mes) setMes(d.slice(0, 7));
          }}
        />

        {q.error || erroAcao ? (
          <div className="rounded-lg border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-2.5 text-sm text-[#B3261E]">
            {erroAcao || (q.error instanceof Error ? q.error.message : String(q.error))}
          </div>
        ) : null}

        {/* filtros */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border bg-card">
            <button
              type="button"
              className="px-2 py-2 text-muted-foreground hover:text-secondary-foreground"
              title="Mês anterior"
              onClick={() => {
                setMes(somaMes(mes, -1));
                setFDia("");
              }}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <label className="relative cursor-pointer px-1 py-1.5 text-sm font-semibold capitalize text-secondary-foreground">
              {nomeMes(mes)}
              <input
                type="month"
                className="absolute inset-0 cursor-pointer opacity-0"
                value={mes}
                onChange={(e) => {
                  if (e.target.value) setMes(e.target.value);
                  setFDia("");
                }}
              />
            </label>
            <button
              type="button"
              className="px-2 py-2 text-muted-foreground hover:text-secondary-foreground"
              title="Próximo mês"
              onClick={() => {
                setMes(somaMes(mes, 1));
                setFDia("");
              }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {mes !== hoje.slice(0, 7) ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setMes(hoje.slice(0, 7));
                setFDia("");
              }}
            >
              Mês atual
            </Button>
          ) : null}
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Buscar cliente, produto, NF, transportadora…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          {visao === "cargas" ? (
            <>
              <select
                className="h-9 rounded-lg border bg-card px-2 text-sm text-secondary-foreground"
                value={fTransp}
                onChange={(e) => setFTransp(e.target.value)}
              >
                <option value="">Todas as transportadoras</option>
                {transportadoras.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                className="h-9 rounded-lg border bg-card px-2 text-sm text-secondary-foreground"
                value={fProduto}
                onChange={(e) => setFProduto(e.target.value)}
              >
                <option value="">Todos os produtos</option>
                {produtos.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </>
          ) : null}
        </div>

        <div className="flex gap-1">
          {(
            [
              ["atendimento", "Por cliente e atendimento"],
              ["cargas", "Lista por data"],
            ] as const
          ).map(([k, l]) => (
            <Button
              key={k}
              size="sm"
              variant={visao === k ? "default" : "outline"}
              onClick={() => setVisao(k)}
            >
              {l}
            </Button>
          ))}
          {mes === hoje.slice(0, 7) ? (
            <Button
              size="sm"
              variant={soAFrente ? "default" : "outline"}
              className="ml-2"
              aria-pressed={soAFrente}
              onClick={() => {
                setSoAFrente((v) => !v);
                setSel(new Set());
                setFDia("");
              }}
            >
              De hoje até o fim do mês
            </Button>
          ) : null}
        </div>

        {visao === "atendimento" ? (
          <ProgramacaoAtendimento
            inicio={inicio}
            fim={fim}
            categoria={cat}
            local={local}
            busca={busca}
            aPartirDe={deHoje ? hoje : ""}
            podeEditar={podeEditar}
            transportadoras={TRANSPORTADORAS}
            toneladasDe={toneladasDe}
            versao={versao}
            onAbrir={(c) => {
              setAberta(c);
              setEditando(cargaParaForm(c));
            }}
            onSalvo={() => {
              void q.refetch();
              void q7.refetch();
            }}
          />
        ) : null}

        {visao === "cargas" ? (
          <>
            {/* situação */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b text-sm">
              {(
                [
                  ["todas", "Todas"],
                  ["pendentes", "A carregar"],
                  ["carregadas", "Carregadas"],
                  ["problemas", "Atrasos e reprogramações"],
                  ["suspensas", "Suspensas"],
                  ["canceladas", "Canceladas"],
                ] as [Aba, string][]
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setAba(k);
                    setSel(new Set());
                  }}
                  className={
                    "-mb-px border-b-2 pb-2 transition-colors " +
                    (aba === k
                      ? "border-primary font-semibold text-secondary-foreground"
                      : "border-transparent text-muted-foreground hover:text-secondary-foreground")
                  }
                >
                  {l} <span className="text-xs text-muted-foreground">{contar(k)}</span>
                </button>
              ))}
              {fDia ? (
                <button
                  type="button"
                  className="mb-2 ml-auto inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs"
                  onClick={() => setFDia("")}
                >
                  {diaSemana(fDia)} {dataBR(fDia)} <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>

            {/* clientes programados (coluna lateral / filtro) + tabela */}
            <div className="flex items-start gap-3">
              <ListaClientes
                clientes={clientesProg}
                sel={fCliente}
                aberto={clientesAberto}
                onSel={(c) => {
                  setFCliente(c === fCliente ? "" : c);
                  setSel(new Set());
                }}
                onToggle={alternarClientes}
              />
              <div className="min-w-0 flex-1 space-y-3">
                {q.isLoading ? (
                  <Carregando mensagem="Lendo a programação…" compacto />
                ) : !listaDias.length ? (
                  <Vazio>Nenhuma carga neste período.</Vazio>
                ) : (
                  <div className="overflow-x-auto rounded-xl border bg-card">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {podeEditar ? (
                            <th className="w-9 py-1.5 pl-4">
                              <input
                                type="checkbox"
                                className="accent-[#1F6B35]"
                                checked={todasSel}
                                onChange={() =>
                                  setSel(
                                    todasSel ? new Set() : new Set(visiveisCli.map((c) => c.id)),
                                  )
                                }
                              />
                            </th>
                          ) : null}
                          <th className="px-3 py-1.5">Data</th>
                          <th className="px-3 py-1.5">Produto</th>
                          <th className="min-w-[260px] px-3 py-1.5">Cliente</th>
                          <th className="px-3 py-1.5 text-right">Carga</th>
                          <th className="px-3 py-1.5">Transportadora</th>
                          <th className="px-3 py-1.5">Situação</th>
                          <th className="px-3 py-1.5">NF</th>
                          <th className="px-3 py-1.5">Entrega</th>
                          <th className="w-10 px-3 py-1.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {listaDias.map(([dia, lista]) => {
                          const ehHoje = dia === hoje;
                          const passado = dia < hoje;
                          return (
                            <Fragment key={dia}>
                              {lista.map((c, idx) => {
                                const atrasada = pendente(c) && c.dataCarregamento < hoje;
                                return (
                                  <tr
                                    key={c.id}
                                    className={
                                      "group cursor-pointer transition-colors hover:bg-[#F6FAF4] " +
                                      (idx === 0
                                        ? "border-t-2 border-[#DDE5D9] "
                                        : "border-t border-[#EEF1EC] ") +
                                      (ehHoje && !sel.has(c.id) ? "bg-[#F4FAF2] " : "") +
                                      (sel.has(c.id) ? "bg-[#EEF6EC] " : "") +
                                      (c.situacao === "cancelado"
                                        ? "text-muted-foreground line-through "
                                        : "")
                                    }
                                    onClick={() => setEditando({ ...cargaParaForm(c) })}
                                  >
                                    {podeEditar ? (
                                      <td
                                        className="py-1.5 pl-4"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <input
                                          type="checkbox"
                                          className="accent-[#1F6B35]"
                                          checked={sel.has(c.id)}
                                          onChange={() =>
                                            setSel((s) => {
                                              const n = new Set(s);
                                              if (n.has(c.id)) n.delete(c.id);
                                              else n.add(c.id);
                                              return n;
                                            })
                                          }
                                        />
                                      </td>
                                    ) : null}
                                    <td
                                      className={
                                        "whitespace-nowrap px-3 py-1.5 tabular-nums " +
                                        (passado
                                          ? "text-muted-foreground"
                                          : "text-secondary-foreground")
                                      }
                                    >
                                      <span className="font-semibold">{dataBR(dia)}</span>
                                      <span className="ml-1.5 text-xs text-muted-foreground">
                                        {diaSemana(dia)}
                                      </span>
                                      {ehHoje && idx === 0 ? (
                                        <span className="ml-1.5 text-[10px] font-bold uppercase text-[#1F6B35]">
                                          hoje
                                        </span>
                                      ) : null}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-secondary-foreground">
                                      {c.produto}
                                    </td>
                                    <td className="px-3 py-1.5">
                                      <span className="font-medium">{c.cliente}</span>
                                      {c.uf ? (
                                        <span className="ml-1.5 text-xs text-muted-foreground">
                                          {c.uf}
                                        </span>
                                      ) : null}
                                      {remessas[c.pedidoId] ? (
                                        <div className="mt-0.5 text-xs font-medium text-[#B45309]">
                                          Remessa → {remessas[c.pedidoId]!.destinatarioNome}
                                          {lugarRemessa(remessas[c.pedidoId]!) ? (
                                            <span className="font-normal text-muted-foreground">
                                              {" "}
                                              · {lugarRemessa(remessas[c.pedidoId]!)}
                                            </span>
                                          ) : null}
                                        </div>
                                      ) : null}
                                      {c.comentario ? (
                                        <div className="mt-0.5 line-clamp-1 max-w-[340px] text-xs text-muted-foreground">
                                          {c.comentario}
                                        </div>
                                      ) : null}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                                      {n2(c.toneladas)} t
                                      {cat === "Gordura" && c.quantidade ? (
                                        <div className="text-xs text-muted-foreground">
                                          {n2(c.quantidade)} {c.unidade}
                                        </div>
                                      ) : null}
                                      {(() => {
                                        const x = palletDe(c);
                                        if (!x) return null;
                                        if ("semRegra" in x)
                                          return (
                                            <div className="text-[11px] text-[#B3261E]">
                                              sem regra de paletização
                                            </div>
                                          );
                                        return (
                                          <div
                                            className={`max-w-[220px] whitespace-normal text-[11px] font-medium ${
                                              x.p.sobra ? "text-[#B45309]" : "text-[#1F6B35]"
                                            }`}
                                            title={`${x.porPallet} ${c.unidade || "un"} por pallet`}
                                          >
                                            {x.texto}
                                          </div>
                                        );
                                      })()}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-1.5">
                                      {c.transportadora ? (
                                        <span
                                          className="block max-w-[240px] truncate"
                                          title={c.transportadora}
                                        >
                                          {c.transportadora}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-[#B3261E]">a definir</span>
                                      )}
                                    </td>
                                    <td
                                      className="whitespace-nowrap px-3 py-1.5"
                                      title={`Programado em ${dataHora(c.criadoEm)}${
                                        c.criadoPorEmail ? ` por ${c.criadoPorEmail}` : ""
                                      }`}
                                    >
                                      <Situ sit={c.situacao} />
                                      {c.situacao === "carregado" && c.carregadoEm ? (
                                        <span className="ml-1 text-xs text-muted-foreground">
                                          {dataBR(diaDe(c.carregadoEm)).slice(0, 5)}
                                        </span>
                                      ) : null}
                                      {atrasada ? (
                                        <div className="text-[11px] font-semibold text-[#B3261E]">
                                          atrasada
                                        </div>
                                      ) : c.situacao === "suspenso" ? (
                                        <div className="text-[11px] text-[#5B3A8C]">
                                          cliente suspendeu
                                        </div>
                                      ) : c.reprogramadaDe && pendente(c) ? (
                                        <div className="text-[11px] text-muted-foreground">
                                          era {dataBR(c.reprogramadaDe).slice(0, 5)}
                                        </div>
                                      ) : null}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">
                                      {c.nf || <span className="text-muted-foreground/50">—</span>}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                                      {c.dataEntrega ? dataBR(c.dataEntrega).slice(0, 5) : ""}
                                    </td>
                                    <td
                                      className="px-3 py-1.5 text-right"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {podeEditar && pendente(c) ? (
                                        <button
                                          type="button"
                                          title="Marcar como carregado"
                                          className="rounded-md p-1 text-muted-foreground opacity-0 transition hover:bg-[#E3F1E4] hover:text-[#1F6B35] group-hover:opacity-100"
                                          onClick={() => mudar([c.id], "carregado")}
                                        >
                                          <Check className="h-4 w-4" />
                                        </button>
                                      ) : null}
                                    </td>
                                  </tr>
                                );
                              })}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* ações em lote */}
            {podeEditar && idsSel.length ? (
              <div className="fixed bottom-5 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-2xl border bg-card px-3 py-2 text-sm shadow-[0_12px_32px_rgba(10,24,14,0.18)]">
                <span className="px-2 font-semibold">{idsSel.length} selecionada(s)</span>
                <span className="mx-1 h-5 w-px bg-border" />
                <Button size="sm" onClick={() => mudar(idsSel, "carregado")}>
                  <Check className="mr-1 h-4 w-4" /> Carregado
                </Button>
                <Button size="sm" variant="ghost" onClick={() => mudar(idsSel, "patio")}>
                  No pátio
                </Button>
                <Button size="sm" variant="ghost" onClick={() => mudar(idsSel, "nao_carregado")}>
                  Não carregado
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setReprogramar(idsSel)}>
                  Reprogramar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[#5B3A8C]"
                  title="Cliente suspendeu o recebimento (não conta como atrasada)"
                  onClick={() => mudar(idsSel, "suspenso")}
                >
                  <Pause className="mr-1 h-4 w-4" /> Suspender
                </Button>
                {selSuspensas ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Volta a ficar programada"
                    onClick={() => mudar(idsSel, "programado")}
                  >
                    <Play className="mr-1 h-4 w-4" /> Retomar
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[#B3261E]"
                  onClick={() => mudar(idsSel, "cancelado")}
                >
                  Cancelar
                </Button>
                <span className="mx-1 h-5 w-px bg-border" />
                <button
                  type="button"
                  title="Limpar seleção"
                  className="rounded-md p-1 text-muted-foreground hover:bg-secondary"
                  onClick={() => setSel(new Set())}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {editando ? (
          <EditarCarga
            inicial={editando}
            podeEditar={podeEditar}
            carga={
              editando.id
                ? (todas.find((c) => c.id === editando.id) ??
                  (aberta?.id === editando.id ? aberta : undefined))
                : undefined
            }
            onFechar={() => setEditando(null)}
            onDuplicar={(f) => {
              const { id: _id, ...resto } = f;
              setEditando(resto);
            }}
            onSalvo={() => {
              setEditando(null);
              setVersao((v) => v + 1);
              void q.refetch();
              void q7.refetch();
            }}
            onReprogramar={(id) => {
              setEditando(null);
              setReprogramar([id]);
            }}
          />
        ) : null}

        <Reprogramar
          ids={reprogramar}
          onFechar={() => setReprogramar(null)}
          onFeito={() => {
            setReprogramar(null);
            setVersao((v) => v + 1);
            setSel(new Set());
            void q.refetch();
            void q7.refetch();
          }}
        />
      </div>
    </PageGuard>
  );
}

function cargaParaForm(c: Carga): Partial<CargaForm> {
  return {
    id: c.id,
    categoria: c.categoria,
    local: c.local,
    dataCarregamento: c.dataCarregamento,
    produto: c.produto,
    produtoCodigo: c.produtoCodigo,
    cliente: c.cliente,
    clienteCodigo: c.clienteCodigo,
    uf: c.uf,
    toneladas: c.toneladas,
    quantidade: c.quantidade,
    unidade: c.unidade,
    pedidoId: c.pedidoId,
    pedidoNumero: c.pedidoNumero,
    pedidoItem: c.pedidoItem,
    ordemId: c.ordemId,
    transportadora: c.transportadora,
    transportadoraId: c.transportadoraId,
    valorFrete: c.valorFrete,
    statusViagem: c.statusViagem,
    dataEntrega: c.dataEntrega,
    nf: c.nf,
    dataNf: c.nf && c.carregadoEm ? diaDe(c.carregadoEm) : null,
    comentario: c.comentario,
  };
}

/* ------------------------------ próximos dias ------------------------------ */

/** Faixa com os próximos 7 dias: quantos veículos, toneladas e o que já precisa ser chamado. */
function ProximosDias({
  cargas,
  hoje,
  dia,
  onDia,
}: {
  cargas: Carga[];
  hoje: string;
  dia: string;
  onDia: (d: string) => void;
}) {
  const lista = Array.from({ length: 7 }, (_, i) => somaDias(hoje, i));
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
      {lista.map((d) => {
        const l = cargas.filter((c) => c.dataCarregamento === d && pendente(c));
        const t = l.reduce((s, c) => s + c.toneladas, 0);
        const pal = l.some((c) => c.categoria === "Gordura") ? somaPallets(l).pal : null;
        const chamar = l.filter((c) => chamarEm(c) <= hoje && c.situacao !== "patio").length;
        const porTransp = [...groupBy(l, (c) => c.transportadora || "a definir")]
          .map(([k, v]) => `${k}: ${v.length}`)
          .join("\n");
        const ativo = dia === d;
        return (
          <button
            key={d}
            type="button"
            title={porTransp || "Nenhuma carga"}
            onClick={() => onDia(d)}
            className={
              "rounded-lg border bg-card px-2 py-1.5 text-left transition-shadow hover:shadow-sm " +
              (ativo ? "border-primary ring-1 ring-primary" : "") +
              (chamar && !ativo ? " border-[#E8A33D]" : "")
            }
          >
            <div className="flex items-center justify-between text-[11px]">
              <span
                className={
                  d === hoje ? "font-bold text-[#1F6B35]" : "font-semibold text-muted-foreground"
                }
              >
                {d === hoje ? "Hoje" : diaSemana(d)} {dataBR(d).slice(0, 5)}
              </span>
              {chamar ? <Phone className="h-3 w-3 text-[#C77C0E]" /> : null}
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-base font-bold tabular-nums leading-tight text-secondary-foreground">
                {l.length}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {l.length === 1 ? "veíc." : "veíc."}
              </span>
            </div>
            <div className="text-[10px] leading-tight text-muted-foreground">
              {l.length ? `${Math.round(t)} t${pal != null ? ` · ${nPal(pal)}` : ""}` : "—"}
              {chamar ? <span className="ml-1 font-semibold text-[#C77C0E]">· chamar</span> : null}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* --------------------- coluna lateral: clientes programados --------------------- */

/** Lista recolhível dos clientes programados; clicar filtra a tabela por cliente. */
function ListaClientes({
  clientes,
  sel,
  aberto,
  onSel,
  onToggle,
}: {
  clientes: { cliente: string; n: number; t: number }[];
  sel: string;
  aberto: boolean;
  onSel: (c: string) => void;
  onToggle: () => void;
}) {
  const [busca, setBusca] = useState("");
  const lista = busca.trim()
    ? clientes.filter((c) => c.cliente.toLowerCase().includes(busca.trim().toLowerCase()))
    : clientes;

  if (!aberto)
    return (
      <button
        type="button"
        onClick={onToggle}
        title="Mostrar clientes programados"
        className="flex shrink-0 flex-col items-center gap-2 rounded-xl border bg-card px-1.5 py-2 text-muted-foreground hover:text-secondary-foreground"
      >
        <ChevronRight className="h-4 w-4" />
        <Users className="h-4 w-4" />
        <span className="text-[11px] font-semibold [writing-mode:vertical-rl]">
          Clientes ({clientes.length})
        </span>
        {sel ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
      </button>
    );

  return (
    <div className="sticky top-2 w-52 shrink-0 self-start rounded-xl border bg-card lg:w-60">
      <div className="flex items-center gap-1.5 border-b px-2.5 py-2">
        <Users className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold">Clientes ({clientes.length})</span>
        <button
          type="button"
          onClick={onToggle}
          title="Recolher"
          className="ml-auto rounded-md p-0.5 text-muted-foreground hover:text-secondary-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>
      {clientes.length > 8 ? (
        <div className="px-2 pt-2">
          <Input
            className="h-7 text-xs"
            placeholder="Filtrar cliente…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      ) : null}
      <div className="max-h-[60vh] overflow-y-auto p-1.5">
        {sel ? (
          <button
            type="button"
            onClick={() => onSel(sel)}
            className="mb-1 flex w-full items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-secondary"
          >
            <X className="h-3 w-3" /> limpar filtro
          </button>
        ) : null}
        {lista.length ? (
          lista.map((c) => {
            const ativo = c.cliente === sel;
            return (
              <button
                key={c.cliente}
                type="button"
                onClick={() => onSel(c.cliente)}
                title={c.cliente}
                className={
                  "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors " +
                  (ativo ? "bg-primary/10 font-semibold text-primary" : "hover:bg-secondary")
                }
              >
                <span className="min-w-0 flex-1 truncate">{c.cliente}</span>
                <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                  {c.n} · {Math.round(c.t)}t
                </span>
              </button>
            );
          })
        ) : (
          <p className="px-2 py-3 text-center text-[11px] text-muted-foreground">
            {clientes.length ? "Nenhum cliente com esse filtro." : "Nenhum cliente programado."}
          </p>
        )}
      </div>
    </div>
  );
}

function Situ({ sit }: { sit: Situacao }) {
  const cor: Record<Situacao, string> = {
    programado: "bg-[#9AA79E]",
    patio: "bg-[#E8A33D]",
    carregado: "bg-[#2E8B4A]",
    nao_carregado: "bg-[#D2453A]",
    reprogramado: "bg-[#3C73C4]",
    suspenso: "bg-[#8B6BC2]",
    cancelado: "bg-[#C4C4C4]",
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <span className={"h-2 w-2 rounded-full " + cor[sit]} />
      {SIT[sit].label}
    </span>
  );
}

function groupBy<T>(l: T[], k: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of l) m.set(k(x), [...(m.get(k(x)) ?? []), x]);
  return m;
}

/* ------------------------------ reprogramar ------------------------------ */

function Reprogramar({
  ids,
  onFechar,
  onFeito,
}: {
  ids: string[] | null;
  onFechar: () => void;
  onFeito: () => void;
}) {
  const [data, setData] = useState(somaDias(HOJE(), 1));
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  return (
    <Dialog open={Boolean(ids)} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reprogramar {ids?.length ?? 0} carga(s)</DialogTitle>
          <DialogDescription>
            Use quando a carga realmente mudou de dia (fica como reprogramada e a data anterior vai
            para o histórico). Para só corrigir uma data digitada errada, edite a carga.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-xs">
            <span className="mb-1 block font-semibold">Nova data de carregamento</span>
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold">Motivo (opcional)</span>
            <Input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: cliente pediu para adiar"
            />
          </label>
          {erro ? <div className="text-sm text-[#B3261E]">{erro}</div> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onFechar}>
              Voltar
            </Button>
            <Button
              disabled={salvando || !ids?.length}
              onClick={async () => {
                setErro("");
                setSalvando(true);
                try {
                  await alterarSituacao({
                    data: { ids: ids ?? [], situacao: "reprogramado", novaData: data, motivo },
                  });
                  setMotivo("");
                  onFeito();
                } catch (e) {
                  setErro(e instanceof Error ? e.message : String(e));
                } finally {
                  setSalvando(false);
                }
              }}
            >
              Reprogramar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ editar / nova ------------------------------ */

/** Remessas marcadas em Pedidos (pedido entregue a outro cliente), por id do pedido. */
function useRemessas() {
  const q = useQuery({
    queryKey: ["pedidos-remessa"],
    queryFn: () => listarRemessas(),
    staleTime: 60_000,
    retry: false,
  });
  return q.data ?? ({} as Record<string, Remessa>);
}
const textoRemessa = (r?: Remessa) =>
  r
    ? [r.destinatarioNome, r.destinatarioMunicipio, r.destinatarioUf, r.destinatarioCnpj].join(" ")
    : "";
const lugarRemessa = (r: Remessa) =>
  [r.destinatarioMunicipio, r.destinatarioUf].filter(Boolean).join("/");

function usePedidosAbertos(ativo: boolean) {
  const [progresso, setProgresso] = useState("");
  const h = new Date();
  const inicio = iso(new Date(h.getFullYear(), h.getMonth() - 3, 1));
  const fim = iso(h);
  const q = useQuery({
    queryKey: ["pedidos-abertos-ordem", inicio, fim],
    enabled: ativo,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const meses = mesesDoPeriodo(inicio, fim);
      const out = new Map<string, PedidoLinha>();
      for (const [i, [a, b]] of meses.entries()) {
        setProgresso(`mês ${i + 1} de ${meses.length}`);
        const r = await listarPedidosWk({ data: { inicio: a, fim: b } });
        for (const p of r.pedidos) out.set(p.id, p);
      }
      setProgresso("");
      return [...out.values()]
        .filter((p) => p.aberto && p.situacao !== "Cancelado")
        .sort((a, b) => (b.emissao ?? "").localeCompare(a.emissao ?? ""));
    },
  });
  return { ...q, progresso };
}

function Campo({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={"block text-xs " + (className ?? "")}>
      <span className="mb-1 block font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function EditarCarga({
  inicial,
  carga,
  podeEditar,
  onFechar,
  onSalvo,
  onDuplicar,
  onReprogramar,
}: {
  inicial: Partial<CargaForm>;
  carga?: Carga | undefined;
  podeEditar: boolean;
  onFechar: () => void;
  onSalvo: () => void;
  onDuplicar: (f: Partial<CargaForm>) => void;
  onReprogramar: (id: string) => void;
}) {
  const [f, setF] = useState<Partial<CargaForm>>(inicial);
  /** datas a mais na nova programação (mesmo cliente e produto) */
  const [extras, setExtras] = useState<
    { data: string; toneladas: number | null; quantidade: number | null }[]
  >([]);
  const [buscarPedido, setBuscarPedido] = useState(false);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);
  const novo = !f.id;
  const set = <K extends keyof CargaForm>(k: K, v: CargaForm[K]) => setF((x) => ({ ...x, [k]: v }));

  const pedidos = usePedidosAbertos(buscarPedido);
  const remessasEd = useRemessas();
  const ordens = useQuery({
    queryKey: ["ordens", "todas"],
    queryFn: () => listarOrdens({ data: { status: "todas" } }),
    staleTime: 60_000,
    retry: false,
  });
  const ordensAbertas = (ordens.data ?? []).filter(
    (o) => o.status === "aberta" || o.id === f.ordemId,
  );
  const eventos = useQuery({
    queryKey: ["programacao-eventos", f.id],
    enabled: Boolean(f.id),
    queryFn: () => eventosCarga({ data: { id: f.id! } }),
    retry: false,
  });

  // NFs do pedido ligado: o carregamento pode ter sido antecipado ou atrasado, então procura
  // dos 3 meses antes da data programada até hoje e mostra as mais próximas primeiro
  const b = busca.trim().toLowerCase();
  const achados = (pedidos.data ?? [])
    .filter(
      (p) =>
        !b ||
        p.numero.toLowerCase().includes(b) ||
        p.cliente.toLowerCase().includes(b) ||
        p.produtos.toLowerCase().includes(b) ||
        textoRemessa(remessasEd[p.id]).toLowerCase().includes(b),
    )
    .slice(0, 30);

  function usarItem(p: PedidoLinha, i: PedidoLinha["itens"][number]) {
    const t = toneladasDe(i.produtoCodigo, i.produto, i.unidade, i.pendente);
    const ton = i.unidade.toUpperCase() === "TON" ? Math.min(40, i.pendente) : Math.min(40, t);
    setF((x) => ({
      ...x,
      pedidoId: p.id,
      pedidoNumero: p.numero,
      pedidoItem: i.item,
      cliente: p.cliente,
      clienteCodigo: p.clienteId,
      uf: p.uf,
      categoria: i.categoria === "Gordura" ? "Gordura" : "Granel",
      produto: resumido(i.produtoCodigo, i.produto),
      produtoCodigo: i.produtoCodigo,
      unidade: i.unidade.toUpperCase() === "TON" ? "" : i.unidade,
      quantidade:
        i.unidade.toUpperCase() === "TON"
          ? null
          : Math.round(i.pendente * Math.min(1, ton / (t || ton || 1)) * 1000) / 1000,
      toneladas: Math.round(ton * 1000) / 1000,
      transportadora: x.transportadora || p.transportadora,
      dataEntrega: x.dataEntrega || p.entrega,
    }));
    setBuscarPedido(false);
  }

  async function salvar() {
    setErro("");
    setSalvando(true);
    try {
      const t = TRANSPORTADORAS.find((x) => x.nome === (f.transportadora ?? "").trim());
      const datas =
        novo && extras.length
          ? [
              {
                data: f.dataCarregamento ?? "",
                toneladas: Number(f.toneladas) || 0,
                quantidade: f.quantidade ?? null,
              },
              ...extras.filter((x) => x.data),
            ]
          : undefined;
      await salvarCarga({
        data: {
          ...(f as CargaForm),
          transportadoraId: t?.id ?? f.transportadoraId ?? "",
          toneladas: Number(f.toneladas) || 0,
          ...(datas ? { datas } : {}),
        },
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  const so = !podeEditar;
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {novo ? "Nova carga" : `Carga · ${f.cliente ?? ""}`}
            {carga ? <Chip sit={carga.situacao} /> : null}
          </DialogTitle>
          <DialogDescription>
            {carga
              ? `Programada em ${dataHora(carga.criadoEm)}${carga.criadoPorEmail ? ` por ${carga.criadoPorEmail}` : ""}${
                  carga.carregadoEm ? ` · carregada em ${dataHora(carga.carregadoEm)}` : ""
                }`
              : "Ligue a um pedido do WK (opcional) ou preencha cliente e produto à mão."}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={so} className="space-y-3">
          {/* pedido */}
          <div className="rounded-xl border bg-[#F7FAF6] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm">
                {f.pedidoNumero ? (
                  <>
                    Pedido <b>{f.pedidoNumero}</b>
                    {f.pedidoItem ? ` · item ${f.pedidoItem}` : ""}
                  </>
                ) : (
                  <span className="text-muted-foreground">Sem pedido vinculado</span>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setBuscarPedido((v) => !v)}
                >
                  {buscarPedido
                    ? "Fechar busca"
                    : f.pedidoNumero
                      ? "Trocar pedido"
                      : "Vincular pedido"}
                </Button>
                {f.pedidoNumero ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setF((x) => ({ ...x, pedidoId: "", pedidoNumero: "", pedidoItem: null }))
                    }
                  >
                    Desvincular
                  </Button>
                ) : null}
              </div>
            </div>
            {buscarPedido ? (
              <div className="mt-3 space-y-2">
                <Input
                  autoFocus
                  placeholder="Número do pedido, cliente ou produto…"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
                {pedidos.isLoading ? (
                  <Carregando
                    mensagem="Lendo pedidos em aberto do WK…"
                    detalhe={pedidos.progresso}
                    compacto
                  />
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-lg border bg-white">
                    {achados.map((p) => (
                      <div key={p.id} className="border-b px-3 py-2 last:border-b-0">
                        <div className="text-xs">
                          <b>{p.numero}</b> · {p.cliente}{" "}
                          <span className="text-muted-foreground">
                            {p.uf} · emissão {dataBR(p.emissao)}
                          </span>
                          {remessasEd[p.id] ? (
                            <div className="font-medium text-[#B45309]">
                              Remessa → {remessasEd[p.id]!.destinatarioNome}
                              {lugarRemessa(remessasEd[p.id]!)
                                ? ` · ${lugarRemessa(remessasEd[p.id]!)}`
                                : ""}
                            </div>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.itens
                            .filter((i) => !i.cancelado && i.pendente > 0)
                            .map((i) => (
                              <button
                                key={i.item}
                                type="button"
                                className="rounded-full border px-2 py-0.5 text-[11px] hover:bg-secondary"
                                onClick={() => usarItem(p, i)}
                              >
                                {resumido(i.produtoCodigo, i.produto)} · pendente {n2(i.pendente)}{" "}
                                {i.unidade}
                              </button>
                            ))}
                        </div>
                      </div>
                    ))}
                    {!achados.length ? (
                      <div className="px-3 py-4 text-sm text-muted-foreground">
                        Nenhum pedido em aberto.
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Campo label="Data de carregamento *">
              <Input
                type="date"
                value={f.dataCarregamento ?? ""}
                onChange={(e) => set("dataCarregamento", e.target.value)}
              />
            </Campo>
            <Campo label="Local">
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={f.local ?? "VLN"}
                onChange={(e) => {
                  set("local", e.target.value as LocalCarga);
                  if (e.target.value !== "VLN") set("categoria", "Granel");
                }}
              >
                {LOCAIS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label="Tipo *">
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={f.categoria ?? "Granel"}
                disabled={(f.local ?? "VLN") !== "VLN"}
                onChange={(e) => set("categoria", e.target.value as CategoriaCarga)}
              >
                <option value="Granel">Granel</option>
                <option value="Gordura">Gordura</option>
              </select>
            </Campo>
            <Campo label="Produto *">
              <Input
                list="prog-produtos"
                value={f.produto ?? ""}
                onChange={(e) => {
                  const p = PRODUTOS.find((x) => x.resumo === e.target.value);
                  setF((x) => ({
                    ...x,
                    produto: e.target.value,
                    ...(p
                      ? {
                          produtoCodigo: p.codigo,
                          unidade: p.unidade === "TON" ? "" : p.unidade,
                          categoria: categoriaDoProduto(p.resumo, p.unidade),
                        }
                      : {}),
                  }));
                }}
              />
              <datalist id="prog-produtos">
                {[...new Set(PRODUTOS.map((p) => p.resumo))].map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </Campo>
            <Campo label="Carga (t) *">
              <Input
                type="number"
                step="0.001"
                value={f.toneladas ?? ""}
                onChange={(e) =>
                  set("toneladas", e.target.value === "" ? 0 : Number(e.target.value))
                }
              />
            </Campo>
            <Campo label="Cliente *" className="col-span-2 md:col-span-3">
              <Input value={f.cliente ?? ""} onChange={(e) => set("cliente", e.target.value)} />
            </Campo>
            <Campo label="UF">
              <Input
                maxLength={2}
                value={f.uf ?? ""}
                onChange={(e) => set("uf", e.target.value.toUpperCase())}
              />
            </Campo>
            {(f.categoria ?? "Granel") === "Gordura" ? (
              <>
                <Campo label="Qtde (caixas/baldes)">
                  <Input
                    type="number"
                    value={f.quantidade ?? ""}
                    onChange={(e) =>
                      set("quantidade", e.target.value === "" ? null : Number(e.target.value))
                    }
                  />
                </Campo>
                <Campo label="Unidade">
                  <Input
                    value={f.unidade ?? ""}
                    onChange={(e) => set("unidade", e.target.value.toUpperCase())}
                    placeholder="CX, BD…"
                  />
                </Campo>
                {(() => {
                  const x = palletDe(f);
                  if (!x) return null;
                  return (
                    <div
                      className={`col-span-2 self-end rounded-md border px-3 py-2 text-xs ${
                        "semRegra" in x
                          ? "border-[#F2C7C3] bg-[#FBE4E2] text-[#B3261E]"
                          : x.p.sobra
                            ? "border-[#F3D9AE] bg-[#FDF0DD] text-[#8A5300]"
                            : "border-[#BFE3C8] bg-[#E7F5EA] text-[#1F6B35]"
                      }`}
                    >
                      {"semRegra" in x ? (
                        "Produto sem regra de paletização (cadastre em Pedidos → Regras de paletização)."
                      ) : (
                        <>
                          <b>Paletização:</b> {x.texto}
                          <span className="opacity-80"> · {x.porPallet} por pallet</span>
                        </>
                      )}
                    </div>
                  );
                })()}
              </>
            ) : null}
            <Campo label="Transportadora" className="col-span-2">
              <Input
                list="prog-transp"
                value={f.transportadora ?? ""}
                onChange={(e) => set("transportadora", e.target.value)}
              />
              <datalist id="prog-transp">
                {TRANSPORTADORAS.map((t) => (
                  <option key={t.id} value={t.nome} />
                ))}
              </datalist>
            </Campo>
            <Campo label="Valor do frete (R$)">
              <Input
                type="number"
                step="0.01"
                value={f.valorFrete ?? ""}
                onChange={(e) =>
                  set("valorFrete", e.target.value === "" ? null : Number(e.target.value))
                }
              />
            </Campo>
            <Campo label="Ordem de carregamento">
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={f.ordemId ?? ""}
                onChange={(e) => set("ordemId", e.target.value || null)}
              >
                <option value="">Nenhuma</option>
                {ordensAbertas.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.numero} · {o.transportadora}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label="Data de entrega">
              <Input
                type="date"
                value={f.dataEntrega ?? ""}
                onChange={(e) => set("dataEntrega", e.target.value || null)}
              />
            </Campo>
            <Campo label="NF">
              <Input
                value={f.nf ?? ""}
                inputMode="numeric"
                placeholder="Número da nota"
                onChange={(e) => set("nf", e.target.value)}
              />
            </Campo>
            <Campo label="Data da NF (opcional)">
              <Input
                type="date"
                value={f.dataNf ?? ""}
                onChange={(e) => set("dataNf", e.target.value || null)}
              />
              <span className="text-[10px] text-muted-foreground">
                com NF, a carga fica como carregada; em branco, usa a data de carregamento
              </span>
            </Campo>
            {novo ? (
              <Campo label={extras.length ? "Veículos por data" : "Quantas cargas iguais?"}>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={f.repetir ?? 1}
                  onChange={(e) => set("repetir", Number(e.target.value) || 1)}
                />
              </Campo>
            ) : null}
            <Campo label="Comentários" className="col-span-2 md:col-span-4">
              <Input
                value={f.comentario ?? ""}
                onChange={(e) => set("comentario", e.target.value)}
              />
            </Campo>
          </div>

          {novo ? (
            <VariasDatas
              principal={{
                data: f.dataCarregamento ?? "",
                toneladas: f.toneladas ?? null,
                quantidade: f.quantidade ?? null,
              }}
              gordura={(f.categoria ?? "Granel") === "Gordura"}
              unidade={f.unidade ?? ""}
              repetir={Math.max(1, Number(f.repetir) || 1)}
              extras={extras}
              onExtras={setExtras}
            />
          ) : null}
        </fieldset>

        {erro ? <div className="text-sm text-[#B3261E]">{erro}</div> : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="flex gap-2">
            {!novo && podeEditar ? (
              <>
                <Button variant="outline" onClick={() => onDuplicar({ ...f })}>
                  <Copy className="mr-1 h-4 w-4" /> Duplicar
                </Button>
                {carga && emAberto(carga) ? (
                  <Button
                    variant="outline"
                    title="A carga mudou de dia: fica como reprogramada e a data anterior vai para o histórico"
                    onClick={() => onReprogramar(carga.id)}
                  >
                    <RotateCcw className="mr-1 h-4 w-4" /> Reprogramar
                  </Button>
                ) : null}
                {carga && emAberto(carga) ? (
                  <Button
                    variant="outline"
                    className={carga.situacao === "suspenso" ? "" : "text-[#5B3A8C]"}
                    title={
                      carga.situacao === "suspenso"
                        ? "Volta a ficar programada"
                        : "Cliente suspendeu o recebimento (não conta como atrasada)"
                    }
                    onClick={async () => {
                      setErro("");
                      try {
                        await alterarSituacao({
                          data: {
                            ids: [carga.id],
                            situacao: carga.situacao === "suspenso" ? "programado" : "suspenso",
                          },
                        });
                        onSalvo();
                      } catch (e) {
                        setErro(e instanceof Error ? e.message : String(e));
                      }
                    }}
                  >
                    {carga.situacao === "suspenso" ? (
                      <>
                        <Play className="mr-1 h-4 w-4" /> Retomar
                      </>
                    ) : (
                      <>
                        <Pause className="mr-1 h-4 w-4" /> Suspender
                      </>
                    )}
                  </Button>
                ) : null}
                {confirmaExcluir ? (
                  <Button
                    variant="destructive"
                    onClick={async () => {
                      try {
                        await excluirCarga({ data: { id: f.id! } });
                        onSalvo();
                      } catch (e) {
                        setErro(e instanceof Error ? e.message : String(e));
                      }
                    }}
                  >
                    Confirmar exclusão
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    className="text-[#B3261E]"
                    onClick={() => setConfirmaExcluir(true)}
                  >
                    Excluir (lançada por engano)
                  </Button>
                )}
              </>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onFechar}>
              Fechar
            </Button>
            {podeEditar ? (
              <Button onClick={salvar} disabled={salvando}>
                {salvando ? "Salvando…" : novo ? "Programar" : "Salvar"}
              </Button>
            ) : null}
          </div>
        </div>

        {!novo ? (
          <div className="rounded-xl border p-3">
            <div className="mb-2 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <CalendarClock className="h-4 w-4" /> Histórico
            </div>
            {eventos.isLoading ? (
              <div className="text-xs text-muted-foreground">Carregando…</div>
            ) : (
              <ul className="space-y-1 text-xs">
                {(eventos.data ?? []).map((e, i) => (
                  <li key={i} className="flex flex-wrap gap-2">
                    <span className="tabular-nums text-muted-foreground">{dataHora(e.em)}</span>
                    <b>{e.evento}</b>
                    {e.detalhe ? <span>{e.detalhe}</span> : null}
                    {e.porEmail ? (
                      <span className="text-muted-foreground">· {e.porEmail}</span>
                    ) : null}
                  </li>
                ))}
                {!eventos.data?.length ? (
                  <li className="text-muted-foreground">Sem registros.</li>
                ) : null}
              </ul>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ várias datas ------------------------------ */

/** Nova programação: mesma carga (cliente, produto, pedido) em várias datas de uma vez.
 *  A transportadora pode ser informada depois, carga por carga. */
function VariasDatas({
  principal,
  gordura,
  unidade,
  repetir,
  extras,
  onExtras,
}: {
  principal: { data: string; toneladas: number | null; quantidade: number | null };
  gordura: boolean;
  unidade: string;
  repetir: number;
  extras: { data: string; toneladas: number | null; quantidade: number | null }[];
  onExtras: (l: { data: string; toneladas: number | null; quantidade: number | null }[]) => void;
}) {
  const ultima = extras.length ? extras[extras.length - 1]!.data : principal.data;
  const proxima = (d: string, pularDomingo = true) => {
    let n = somaDias(d || HOJE(), 1);
    if (pularDomingo && new Date(`${n}T12:00:00`).getDay() === 0) n = somaDias(n, 1);
    return n;
  };
  const adicionar = (qtd = 1) => {
    const novas = [...extras];
    let d = ultima;
    for (let i = 0; i < qtd; i++) {
      d = proxima(d);
      novas.push({ data: d, toneladas: principal.toneladas, quantidade: principal.quantidade });
    }
    onExtras(novas);
  };
  const altera = (i: number, k: "data" | "toneladas" | "quantidade", v: string) =>
    onExtras(
      extras.map((x, j) =>
        j !== i ? x : { ...x, [k]: k === "data" ? v : v === "" ? null : Number(v) },
      ),
    );
  const nDatas = 1 + extras.filter((x) => x.data).length;
  const tTotal =
    ((principal.toneladas ?? 0) + extras.reduce((s, x) => s + (x.toneladas ?? 0), 0)) * repetir;
  return (
    <div className="rounded-xl border bg-[#F7FAF6] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <b>Programar várias datas</b>
          <span className="ml-1 text-xs text-muted-foreground">
            mesmo cliente e produto; a transportadora você informa depois, carga por carga
          </span>
        </div>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => adicionar(1)}>
            <Plus className="mr-1 h-4 w-4" /> Data
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Acrescenta os próximos 5 dias (pula domingo)"
            onClick={() => adicionar(5)}
          >
            +5 dias
          </Button>
        </div>
      </div>
      {extras.length ? (
        <div className="mt-2 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-36">
              {dataBR(principal.data)} {diaSemana(principal.data)}
            </span>
            <span>
              {n2(principal.toneladas ?? 0)} t
              {gordura && principal.quantidade ? ` · ${n2(principal.quantidade)} ${unidade}` : ""}
            </span>
            <span className="italic">(data do formulário)</span>
          </div>
          {extras.map((x, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                className="h-8 w-36"
                value={x.data}
                onChange={(e) => altera(i, "data", e.target.value)}
              />
              <span className="w-8 text-xs text-muted-foreground">{diaSemana(x.data)}</span>
              <Input
                type="number"
                step="0.001"
                className="h-8 w-24"
                title="Toneladas"
                value={x.toneladas ?? ""}
                onChange={(e) => altera(i, "toneladas", e.target.value)}
              />
              <span className="text-xs text-muted-foreground">t</span>
              {gordura ? (
                <>
                  <Input
                    type="number"
                    className="h-8 w-24"
                    title="Quantidade"
                    value={x.quantidade ?? ""}
                    onChange={(e) => altera(i, "quantidade", e.target.value)}
                  />
                  <span className="text-xs text-muted-foreground">{unidade || "un"}</span>
                </>
              ) : null}
              <button
                type="button"
                title="Remover esta data"
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary"
                onClick={() => onExtras(extras.filter((_, j) => j !== i))}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div className="pt-1 text-xs font-semibold text-secondary-foreground">
            Serão criadas {nDatas * repetir} carga(s) em {nDatas} data(s) · {n2(tTotal)} t
          </div>
        </div>
      ) : null}
    </div>
  );
}
