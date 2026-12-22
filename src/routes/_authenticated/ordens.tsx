import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link2 } from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
  Carregando,
  PageHeader,
  Painel,
  Selo,
  TabelaPaginada,
  dataBR,
  n2,
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { mesesDoPeriodo } from "@/lib/periodo";
import { listarPedidosWk } from "@/lib/pedidos.functions";
import {
  alterarStatusOrdem,
  atualizarTransporteOrdem,
  criarOrdem,
  salvarFaturamentoOrdem,
  chaveFat,
  type Palete,
  type Transporte,
  type Faturamento,
  type FaturamentoItem,
  type LoteFat,
  listarOrdens,
  reservasOrdens,
  pesosProdutos,
  type ItemOrdem,
  type Ordem,
  type StatusOrdem,
} from "@/lib/ordens.functions";
import type { PedidoLinha } from "@/lib/pedidos.server";
import { clientesDestino, listarRemessas } from "@/lib/remessa.functions";
import {
  acharCaracteristica,
  chaveCliente,
  excluirCaracteristica,
  listarCaracteristicas,
  salvarCaracteristicas,
  type Caracteristica,
} from "@/lib/caracteristicas.functions";
import { listarCadencia, type VeiculoCadencia } from "@/lib/cadencia.functions";
import transportadorasWk from "@/lib/transportadoras-wk.json";
import { kgDoItem } from "@/lib/produto-resumo";
import { REGRAS_PADRAO, indiceRegras, type BuscaRegra } from "@/lib/paletizacao";
import { listarRegrasPallet } from "@/lib/paletizacao.functions";
import { RegrasPaletizacao } from "@/components/regras-paletizacao";

export const Route = createFileRoute("/_authenticated/ordens")({
  // ?veiculo=<id>: abre a nova ordem já ligada ao veículo da Cadência
  validateSearch: (s: Record<string, unknown>): { veiculo?: string } =>
    typeof s["veiculo"] === "string" && /^[0-9a-f-]{36}$/i.test(s["veiculo"])
      ? { veiculo: s["veiculo"] }
      : {},
  component: Pagina,
  head: () => ({ meta: [{ title: "Ordem de carregamento — Portal Comercial WK" }] }),
});

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const TRANSPORTADORAS = Object.entries(transportadorasWk as Record<string, string>)
  .map(([id, nome]) => ({ id, nome }))
  .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

const STATUS: Record<StatusOrdem, { label: string; tom: "aviso" | "bom" | "alerta" }> = {
  aberta: { label: "Aberta (reserva)", tom: "aviso" },
  carregada: { label: "Carregada", tom: "bom" },
  cancelada: { label: "Cancelada", tom: "alerta" },
};

/** "39,40 TON · 1.200 CX" */
function totalPorUnidade(itens: { unidade: string; quantidade: number }[]) {
  const m = new Map<string, number>();
  for (const i of itens) m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + i.quantidade);
  return [...m]
    .map(([u, v]) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${u}`)
    .join(" · ");
}

/** Toneladas previstas do item (TON direto; KG ÷ 1000; caixa/balde pelo kg da embalagem). */
// peso por unidade salvo no Supabase (produtos_peso); carregado pela página
let PESOS: Record<string, number> = {};
function toneladasItem(i: {
  produtoCodigo: string;
  produto: string;
  unidade: string;
  quantidade: number;
}) {
  const q = Number(i.quantidade) || 0;
  const tab = PESOS[i.produtoCodigo] ?? PESOS[i.produtoCodigo.replace(/\D/g, "").padStart(8, "0")];
  return kgDoItem(i.produtoCodigo, i.produto, i.unidade, q, q * 1e6, tab) / 1000;
}
const toneladas = (
  itens: { produtoCodigo: string; produto: string; unidade: string; quantidade: number }[],
) => itens.reduce((s, i) => s + toneladasItem(i), 0);
const tTxt = (t: number) =>
  `${t.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`;
/** "1.200 CX · 28,80 t previstas" */
const resumoQtd = (itens: ItemOrdem[]) =>
  `${totalPorUnidade(itens)} · ${tTxt(toneladas(itens))} previstas`;

/** Itens da carga agrupados por Cliente → Pedido (em ordem alfabética do cliente). */
function porClientePedido(itens: ItemOrdem[]) {
  const clientes = new Map<
    string,
    { cliente: string; destino: string; pedidos: Map<string, ItemOrdem[]> }
  >();
  for (const i of itens) {
    const k = i.cliente || "(sem cliente)";
    const c = clientes.get(k) ?? {
      cliente: k,
      destino: [i.municipio, i.uf].filter(Boolean).join("/"),
      pedidos: new Map<string, ItemOrdem[]>(),
    };
    const l = c.pedidos.get(i.pedidoNumero) ?? [];
    l.push(i);
    c.pedidos.set(i.pedidoNumero, l);
    clientes.set(k, c);
  }
  return [...clientes.values()]
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"))
    .map((c) => ({
      cliente: c.cliente,
      destino: c.destino,
      itens: [...c.pedidos.values()].flat(),
      pedidos: [...c.pedidos.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([numero, l]) => ({
          numero,
          itens: [...l].sort((a, b) => a.pedidoItem - b.pedidoItem),
        })),
    }));
}

const chaveItem = (pedidoId: string, item: number) => `${pedidoId}|${item}`;

/* paletização: as mesmas regras da página Pedidos (Supabase regras_paletizacao) */
let REGRA: BuscaRegra = indiceRegras(REGRAS_PADRAO);
const ESPECIE: Record<string, string> = { BD: "Balde", CX: "Caixa", SC: "Saco", FD: "Fardo" };
/** Regra do produto (pelo código e, sem ele, pela descrição) no formato usado no PDF. */
const paleteDe = (i: { produtoCodigo: string; produto: string }): Palete | undefined => {
  const r =
    REGRA(i.produtoCodigo, i.produto) ??
    REGRA(i.produtoCodigo.replace(/\D/g, "").padStart(8, "0"), i.produto);
  return r
    ? {
        produtoCodigo: r.produtoCodigo || i.produtoCodigo,
        produto: r.produto,
        unidadesPorPalete: r.qtdPallet,
        camadas: null,
        especie: ESPECIE[r.tipo.trim().toUpperCase()] ?? "",
      }
    : undefined;
};
/** quantos paletes (com 2 casas) ou null sem regra */
const paletesItem = (i: { produtoCodigo: string; produto: string; quantidade: number }) => {
  const p = paleteDe(i);
  return p ? Math.round((i.quantidade / p.unidadesPorPalete) * 100) / 100 : null;
};

const TRANSPORTE_VAZIO: Transporte = {
  prevChegada: null,
  motoristaNome: "",
  motoristaCpf: "",
  motoristaRg: "",
  motoristaCnh: "",
  motoristaFone: "",
  proprietarioNome: "",
  proprietarioCnpj: "",
  rntrc: "",
  veiculoCidade: "",
  placa1: "",
  placa2: "",
  placa3: "",
};

/** Campos do motorista e do caminhão (mesmos da Ordem de Carregamento do Bsoft). */
function CamposTransporte({
  valor,
  onChange,
}: {
  valor: Transporte;
  onChange: (t: Transporte) => void;
}) {
  const campo = (
    k: keyof Transporte,
    rot: string,
    cls = "",
    extra: Record<string, unknown> = {},
  ) => (
    <label className={"text-[11px] text-muted-foreground " + cls}>
      {rot}
      <Input
        className="mt-0.5 h-8"
        value={(valor[k] as string | null) ?? ""}
        onChange={(e) => onChange({ ...valor, [k]: e.target.value })}
        {...extra}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
      {campo("motoristaNome", "Motorista", "col-span-2 md:col-span-2")}
      {campo("motoristaCpf", "CPF")}
      {campo("motoristaRg", "RG")}
      {campo("motoristaCnh", "CNH")}
      {campo("motoristaFone", "Fone")}
      {campo("proprietarioNome", "Proprietário do caminhão", "col-span-2 md:col-span-2")}
      {campo("proprietarioCnpj", "CNPJ/CPF do proprietário")}
      {campo("rntrc", "RNTRC")}
      {campo("veiculoCidade", "Cidade do cavalo", "col-span-2")}
      {campo("placa1", "1ª placa (cavalo)")}
      {campo("placa2", "2ª placa")}
      {campo("placa3", "3ª placa")}
      {campo("prevChegada", "Previsão de chegada", "", { type: "date" })}
    </div>
  );
}

/* --------------------- colunas da lista (por usuário) --------------------- */

/** Sinal de que a ordem já está ligada a um veículo da Cadência. */
function SeloVinculo({ placa }: { placa?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-[#E3F1E4] px-2 py-0.5 text-[11px] font-semibold text-[#1F6B35]"
      title="Ordem vinculada a um veículo da Cadência"
    >
      <Link2 className="h-3 w-3" />
      Vinculada{placa ? ` · ${placa}` : ""}
    </span>
  );
}

const DEF_COLUNAS: Record<string, Coluna> = {
  numero: { key: "numero", label: "Ordem", render: (r) => <b>#{String(r["numero"])}</b> },
  criadoEm: {
    key: "criadoEm",
    label: "Criada em",
    render: (r) => dataBR(String(r["criadoEm"]).slice(0, 10)),
  },
  transportadora: { key: "transportadora", label: "Transportadora", className: "min-w-[200px]" },
  motorista: {
    key: "motorista",
    label: "Motorista",
    className: "min-w-[180px]",
    render: (r) => String(r["motorista"] || "—"),
  },
  placa: {
    key: "placa",
    label: "Placas",
    className: "whitespace-nowrap",
    render: (r) => String(r["placa"] || "—"),
  },
  dataPrevista: {
    key: "dataPrevista",
    label: "Carregamento previsto",
    render: (r) => dataBR(r["dataPrevista"]),
  },
  qtdCargas: { key: "qtdCargas", label: "Cargas", align: "right" },
  pedidos: { key: "pedidos", label: "Pedidos", className: "min-w-[160px]" },
  clientes: { key: "clientes", label: "Clientes", className: "min-w-[220px]" },
  total: { key: "total", label: "Quantidade", className: "whitespace-nowrap" },
  toneladas: {
    key: "toneladas",
    label: "Toneladas previstas",
    align: "right",
    render: (r) => <b>{tTxt(Number(r["toneladas"]))}</b>,
  },
  status: {
    key: "status",
    label: "Situação",
    render: (r) => {
      const s = STATUS[r["status"] as StatusOrdem];
      const placa = (r["transporte"] as { placa1?: string } | undefined)?.placa1 ?? "";
      return (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Selo tom={s.tom}>{s.label}</Selo>
          {r["veiculoId"] ? <SeloVinculo placa={placa} /> : null}
        </span>
      );
    },
  },
  criadoPorEmail: { key: "criadoPorEmail", label: "Criada por" },
};

const COLUNAS_PADRAO = [
  "numero",
  "criadoEm",
  "transportadora",
  "motorista",
  "placa",
  "dataPrevista",
  "qtdCargas",
  "pedidos",
  "clientes",
  "total",
  "toneladas",
  "status",
  "criadoPorEmail",
];
const CHAVE_COLS = "portal-wk:ordens-colunas";
function lerCols(): string[] {
  try {
    const raw = localStorage.getItem(CHAVE_COLS);
    if (!raw) return COLUNAS_PADRAO;
    const arr = (JSON.parse(raw) as unknown[]).filter(
      (k): k is string => typeof k === "string" && k in DEF_COLUNAS,
    );
    return arr.length ? arr : COLUNAS_PADRAO;
  } catch {
    return COLUNAS_PADRAO;
  }
}

/** Escolher e ordenar as colunas da lista (guardado no navegador do usuário). */
function SeletorColunas({ sel, onChange }: { sel: string[]; onChange: (s: string[]) => void }) {
  const visiveis = new Set(sel);
  const toggle = (k: string) => {
    if (visiveis.has(k)) {
      if (sel.length <= 1) return; // mantém ao menos uma coluna
      onChange(sel.filter((x) => x !== k));
    } else {
      onChange([...sel, k]);
    }
  };
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sel.length) return;
    const novo = [...sel];
    const tmp = novo[i]!;
    novo[i] = novo[j]!;
    novo[j] = tmp;
    onChange(novo);
  };
  const ocultas = Object.keys(DEF_COLUNAS).filter((k) => !visiveis.has(k));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Colunas</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="max-h-[70vh] overflow-y-auto p-2">
          <div className="px-1 pb-1 text-xs font-medium text-muted-foreground">
            Visíveis · ordene com ↑ ↓
          </div>
          {sel.map((k, i) => (
            <div
              key={k}
              className="flex items-center gap-1.5 rounded-md px-1 py-1 text-sm hover:bg-secondary/60"
            >
              <Checkbox checked onCheckedChange={() => toggle(k)} />
              <span className="min-w-0 flex-1 truncate">{DEF_COLUNAS[k]?.label}</span>
              <button
                type="button"
                className="px-1 text-muted-foreground disabled:opacity-30"
                disabled={i === 0}
                onClick={() => mover(i, -1)}
                aria-label="Subir"
              >
                ↑
              </button>
              <button
                type="button"
                className="px-1 text-muted-foreground disabled:opacity-30"
                disabled={i === sel.length - 1}
                onClick={() => mover(i, 1)}
                aria-label="Descer"
              >
                ↓
              </button>
            </div>
          ))}
          {ocultas.length ? (
            <>
              <div className="px-1 pb-1 pt-3 text-xs font-medium text-muted-foreground">
                Ocultas
              </div>
              {ocultas.map((k) => (
                <div
                  key={k}
                  className="flex items-center gap-1.5 rounded-md px-1 py-1 text-sm hover:bg-secondary/60"
                >
                  <Checkbox checked={false} onCheckedChange={() => toggle(k)} />
                  <span className="min-w-0 flex-1 truncate">{DEF_COLUNAS[k]?.label}</span>
                </div>
              ))}
            </>
          ) : null}
          <div className="flex justify-end pt-2">
            <Button size="sm" variant="ghost" onClick={() => onChange([...COLUNAS_PADRAO])}>
              Restaurar padrão
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ------------------------------ página ------------------------------ */

type Aba = StatusOrdem | "todas";

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(access?.isAdmin || access?.editPages.includes("wk_ordens"));
  const [aba, setAba] = useState<Aba>("aberta");
  const [nova, setNova] = useState(false);
  const [verCarac, setVerCarac] = useState(false);
  const [aberta, setAberta] = useState<Ordem | null>(null);
  const { veiculo: veiculoBusca } = Route.useSearch();
  const navigate = useNavigate();
  // veio da Cadência (Gerar ordem): abre a nova ordem ligada ao veículo
  useEffect(() => {
    if (veiculoBusca && podeEditar) setNova(true);
  }, [veiculoBusca, podeEditar]);

  // peso das embalagens (caixa/balde) salvo no Supabase
  const pesos = useQuery({
    queryKey: ["produtos-peso"],
    queryFn: () => pesosProdutos(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (pesos.data) PESOS = pesos.data;
  // regras de paletização: as mesmas da página Pedidos
  const regrasQ = useQuery({
    queryKey: ["regras-paletizacao"],
    queryFn: () => listarRegrasPallet(),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const regras = useMemo(() => regrasQ.data?.regras ?? REGRAS_PADRAO, [regrasQ.data]);
  REGRA = useMemo(() => indiceRegras(regras), [regras]);
  const [verRegras, setVerRegras] = useState(false);
  const podeEditarRegras = Boolean(access?.isAdmin || access?.editPages.includes("wk_pedidos"));
  const ordens = useQuery({
    queryKey: ["ordens", "todas"],
    queryFn: () => listarOrdens({ data: { status: "todas" } }),
    staleTime: 30_000,
    retry: false,
  });
  const lista = useMemo(() => ordens.data ?? [], [ordens.data]);
  const contagem = useMemo(() => {
    const c: Record<string, number> = { todas: lista.length };
    for (const o of lista) c[o.status] = (c[o.status] ?? 0) + 1;
    return c;
  }, [lista]);
  const visiveis = aba === "todas" ? lista : lista.filter((o) => o.status === aba);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const [colsSel, setColsSel] = useState<string[]>(lerCols);
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_COLS, JSON.stringify(colsSel));
    } catch {
      /* sem localStorage: segue com o padrão da sessão */
    }
  }, [colsSel]);
  const rows = visiveis.slice(page * pageSize, (page + 1) * pageSize).map((o) => {
    const itens = o.cargas.flatMap((c) => c.itens);
    const tr = o.transporte;
    return {
      ...o,
      motorista: tr.motoristaNome || "",
      placa: [tr.placa1, tr.placa2, tr.placa3].filter(Boolean).join(" / "),
      qtdCargas: o.cargas.length,
      pedidos: [...new Set(itens.map((i) => i.pedidoNumero))].join(", "),
      clientes: [...new Set(itens.map((i) => i.cliente).filter(Boolean))].join(", "),
      total: totalPorUnidade(itens),
      toneladas: toneladas(itens),
    };
  });

  const colunas: Coluna[] = colsSel.map((k) => DEF_COLUNAS[k]).filter(Boolean) as Coluna[];

  return (
    <PageGuard page="wk_ordens">
      <div className="space-y-3">
        <PageHeader
          title="Ordem de carregamento"
          subtitle="Ordens para a transportadora com as cargas e os pedidos · a ordem aberta reserva a quantidade no pedido"
          right={
            <div className="flex items-center gap-2">
              <SeletorColunas sel={colsSel} onChange={setColsSel} />
              <Button variant="outline" onClick={() => setVerRegras(true)}>
                Regras de paletização
              </Button>
              <Button variant="outline" onClick={() => setVerCarac(true)}>
                Características (granel)
              </Button>
              {podeEditar ? (
                <Button onClick={() => setNova(true)}>Nova ordem</Button>
              ) : (
                <span className="text-xs text-muted-foreground">Somente visualização</span>
              )}
            </div>
          }
        />

        {ordens.error ? (
          <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
            {ordens.error instanceof Error ? ordens.error.message : String(ordens.error)}
          </div>
        ) : null}

        <Abas<Aba>
          abas={[
            { key: "aberta", label: `Abertas (${contagem["aberta"] ?? 0})` },
            { key: "carregada", label: `Carregadas (${contagem["carregada"] ?? 0})` },
            { key: "cancelada", label: `Canceladas (${contagem["cancelada"] ?? 0})` },
            { key: "todas", label: `Todas (${contagem["todas"] ?? 0})` },
          ]}
          valor={aba}
          onChange={(a) => {
            setAba(a);
            setPage(0);
          }}
        />

        <Painel
          title="Ordens"
          subtitle="Clique numa ordem para ver as cargas, imprimir ou mudar a situação"
        >
          <TabelaPaginada
            colunas={colunas}
            rows={rows as unknown as Record<string, unknown>[]}
            total={visiveis.length}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onRow={(r) => setAberta(lista.find((o) => o.id === r["id"]) ?? null)}
            carregando={ordens.isLoading}
            vazio="Nenhuma ordem."
          />
        </Painel>

        <RegrasPaletizacao
          aberto={verRegras}
          onFechar={() => setVerRegras(false)}
          regras={regras}
          origem={regrasQ.data?.origem ?? "padrao"}
          podeEditar={podeEditarRegras}
          erroLeitura={
            regrasQ.error instanceof Error
              ? regrasQ.error.message
              : regrasQ.error
                ? String(regrasQ.error)
                : undefined
          }
        />
        {verCarac ? (
          <CaracteristicasClientes podeEditar={podeEditar} onFechar={() => setVerCarac(false)} />
        ) : null}
        {nova ? (
          <NovaOrdem
            veiculoInicial={veiculoBusca ?? null}
            onFechar={() => {
              setNova(false);
              if (veiculoBusca) void navigate({ to: "/cadencia" });
            }}
            onCriada={(o) => {
              setNova(false);
              if (veiculoBusca) {
                void navigate({ to: "/cadencia" });
                return;
              }
              setAba("aberta");
              void ordens.refetch().then((r) => {
                const criada = r.data?.find((x) => x.id === o.id);
                if (criada) setAberta(criada);
              });
            }}
          />
        ) : null}
        <DetalheOrdem
          ordem={aberta}
          podeEditar={podeEditar}
          onFechar={() => setAberta(null)}
          onAlterada={(id) =>
            void ordens.refetch().then((r) => setAberta(r.data?.find((x) => x.id === id) ?? null))
          }
        />
      </div>
    </PageGuard>
  );
}

/* ------------------------------ nova ordem ------------------------------ */

interface ItemForm extends ItemOrdem {
  pendente: number;
}
/** Características do produto (granel) de um cliente, confirmadas antes de criar a ordem. */
interface BlocoCarac {
  chave: string;
  clienteNome: string;
  clienteCnpj: string;
  remessaDe: string; // cliente do pedido, quando a entrega é remessa para outro
  produtoCodigo: string;
  produto: string;
  texto: string;
  original: string;
}

/** Texto sem acento, em minúsculas (para a busca). */
const semAcento = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function useCaracteristicas(ativo = true) {
  return useQuery({
    queryKey: ["caracteristicas-cliente"],
    queryFn: () => listarCaracteristicas(),
    staleTime: 60_000,
    retry: false,
    enabled: ativo,
  });
}

interface CargaForm {
  chave: number;
  descricao: string;
  dataCarregamento: string;
  itens: ItemForm[];
}

function usePedidosAbertos() {
  const [progresso, setProgresso] = useState("");
  const h = new Date();
  const inicio = iso(new Date(h.getFullYear(), h.getMonth() - 3, 1));
  const fim = iso(h);
  const q = useQuery({
    queryKey: ["pedidos-abertos-ordem", inicio, fim],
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

/** Veículos da Cadência que podem receber ordem (quem não vê a Cadência não recebe a lista). */
function useVeiculosCadencia() {
  const desde = iso(new Date());
  return useQuery({
    queryKey: ["cadencia", desde],
    queryFn: () => listarCadencia({ data: { desde } }),
    staleTime: 30_000,
    retry: false,
  });
}

function NovaOrdem({
  veiculoInicial,
  onFechar,
  onCriada,
}: {
  veiculoInicial: string | null;
  onFechar: () => void;
  onCriada: (o: { id: string; numero: number }) => void;
}) {
  const qc = useQueryClient();
  const cad = useVeiculosCadencia();
  const veiculos = (cad.data?.veiculos ?? []).filter(
    (v) => v.movimento === "CARREGAR" && !["FINALIZADO", "CANCELADO"].includes(v.status),
  );
  const [veiculoId, setVeiculoId] = useState<string>(veiculoInicial ?? "");
  const [preenchido, setPreenchido] = useState("");
  const pedidos = usePedidosAbertos();
  const reservas = useQuery({
    queryKey: ["reservas-ordens"],
    queryFn: () => reservasOrdens(),
    staleTime: 30_000,
    retry: false,
  });
  const [transportadora, setTransportadora] = useState("");
  const [dataPrevista, setDataPrevista] = useState(iso(new Date()));
  const [observacao, setObservacao] = useState("");
  const [transporte, setTransporte] = useState<Transporte>(TRANSPORTE_VAZIO);
  const [verTransporte, setVerTransporte] = useState(false);
  const [cargas, setCargas] = useState<CargaForm[]>([
    { chave: 1, descricao: "", dataCarregamento: "", itens: [] },
  ]);
  const [buscaPedido, setBuscaPedido] = useState<Record<number, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const caract = useCaracteristicas();
  const remessas = useQuery({
    queryKey: ["pedidos-remessa"],
    queryFn: () => listarRemessas(),
    staleTime: 60_000,
    retry: false,
  });
  const [confirmarCarac, setConfirmarCarac] = useState<BlocoCarac[] | null>(null);

  /** veículo escolhido: traz transportadora, motorista e placa da Cadência */
  function usarVeiculo(v: VeiculoCadencia | undefined) {
    if (!v) return;
    setPreenchido(v.id);
    if (v.transportadora) setTransportadora((t) => t || v.transportadora);
    setTransporte((t) => ({
      ...t,
      motoristaNome: t.motoristaNome || v.motorista,
      placa1: t.placa1 || v.placa,
      placa2: t.placa2 || v.placaCarreta,
      placa3: t.placa3 || v.placaCentral,
    }));
  }
  useEffect(() => {
    if (veiculoId && preenchido !== veiculoId)
      usarVeiculo(cad.data?.veiculos.find((v) => v.id === veiculoId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veiculoId, cad.data]);

  /** já reservado em outras ordens + já colocado nesta ordem (outras linhas) */
  const usado = (pedidoId: string, item: number, excetoCarga?: number, excetoIdx?: number) => {
    let q = reservas.data?.[chaveItem(pedidoId, item)]?.quantidade ?? 0;
    cargas.forEach((c) =>
      c.itens.forEach((i, idx) => {
        if (
          i.pedidoId === pedidoId &&
          i.pedidoItem === item &&
          !(c.chave === excetoCarga && idx === excetoIdx)
        )
          q += i.quantidade || 0;
      }),
    );
    return q;
  };

  function adicionarPedido(cargaChave: number, p: PedidoLinha) {
    setCargas((cs) =>
      cs.map((c) => {
        if (c.chave !== cargaChave) return c;
        const novos: ItemForm[] = p.itens
          .filter((i) => !i.cancelado && i.pendente > 0)
          .filter((i) => !c.itens.some((x) => x.pedidoId === p.id && x.pedidoItem === i.item))
          .map((i) => {
            const disponivel = Math.max(0, i.pendente - usado(p.id, i.item));
            return {
              pedidoId: p.id,
              pedidoNumero: p.numero,
              pedidoItem: i.item,
              cliente: p.cliente,
              uf: p.uf,
              municipio: p.municipio,
              produtoCodigo: i.produtoCodigo,
              produto: i.produto,
              unidade: i.unidade,
              categoria: i.categoria,
              quantidade: Math.round(disponivel * 1000) / 1000,
              pendente: i.pendente,
              clienteCnpj: p.cnpj,
              clienteEndereco: p.endereco,
              clienteTelefone: p.telefone,
            };
          });
        const itens = [...c.itens, ...novos].sort(
          (a, b) =>
            a.cliente.localeCompare(b.cliente, "pt-BR") ||
            a.pedidoNumero.localeCompare(b.pedidoNumero) ||
            a.pedidoItem - b.pedidoItem,
        );
        return { ...c, itens };
      }),
    );
    setBuscaPedido((b) => ({ ...b, [cargaChave]: "" }));
  }

  const todosItens = cargas.flatMap((c) => c.itens);
  const problemas = cargas.flatMap((c) =>
    c.itens
      .map((i, idx) => {
        const disp = i.pendente - usado(i.pedidoId, i.pedidoItem, c.chave, idx);
        return i.quantidade > disp + 0.0005
          ? `Pedido ${i.pedidoNumero} item ${i.pedidoItem}: ${n2(i.quantidade)} ${i.unidade} é mais que o disponível (${n2(Math.max(0, disp))}).`
          : "";
      })
      .filter(Boolean),
  );

  /** um bloco por cliente (o que recebe, na remessa) + produto granel da ordem */
  function blocosCaracteristicas(): BlocoCarac[] {
    const m = new Map<string, BlocoCarac>();
    for (const i of todosItens) {
      if (!(i.quantidade > 0) || i.categoria !== "Granel") continue;
      const r = remessas.data?.[i.pedidoId];
      const nome = r?.destinatarioNome || i.cliente;
      const cnpj = r ? r.destinatarioCnpj : i.clienteCnpj;
      const chave = `${chaveCliente(cnpj ?? "", nome)}|${i.produtoCodigo}`;
      if (m.has(chave)) continue;
      const achou = acharCaracteristica(caract.data ?? [], cnpj ?? "", nome, i.produtoCodigo);
      m.set(chave, {
        chave,
        clienteNome: nome,
        clienteCnpj: cnpj ?? "",
        remessaDe: r ? i.cliente : "",
        produtoCodigo: i.produtoCodigo,
        produto: i.produto,
        texto: achou?.descricao ?? "",
        original: achou?.descricao ?? "",
      });
    }
    return [...m.values()];
  }

  function salvar() {
    setErro("");
    if (!transportadora.trim()) return setErro("Informe a transportadora.");
    if (!todosItens.some((i) => i.quantidade > 0))
      return setErro("Inclua pelo menos um pedido com quantidade.");
    if (problemas.length) return setErro(problemas[0]!);
    const blocos = blocosCaracteristicas();
    if (blocos.length) return setConfirmarCarac(blocos);
    void gravar([]);
  }

  async function gravar(blocos: BlocoCarac[]) {
    setErro("");
    setSalvando(true);
    try {
      // o texto confirmado fica só nesta ordem (o cadastro do cliente não muda)
      const comTexto = blocos.filter((b) => b.texto.trim());
      const carac = comTexto
        .map((b) =>
          comTexto.length > 1
            ? `${b.clienteNome} - ${b.produto}:\n${b.texto.trim()}`
            : b.texto.trim(),
        )
        .join("\n\n");
      const obsFinal = [observacao.trim(), carac].filter(Boolean).join("\n\n");
      const t = TRANSPORTADORAS.find((x) => x.nome === transportadora.trim());
      const r = await criarOrdem({
        data: {
          transportadora: transportadora.trim(),
          transportadoraId: t?.id ?? null,
          dataPrevista: dataPrevista || null,
          observacao: obsFinal,
          transporte,
          veiculoId: veiculoId || null,
          cargas: cargas
            .map((c) => ({
              descricao: c.descricao,
              dataCarregamento: c.dataCarregamento || null,
              itens: c.itens.filter((i) => i.quantidade > 0),
            }))
            .filter((c) => c.itens.length),
        },
      });
      void qc.invalidateQueries({ queryKey: ["reservas-ordens"] });
      void qc.invalidateQueries({ queryKey: ["caracteristicas-cliente"] });
      setConfirmarCarac(null);
      onCriada(r);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => (!v && !salvando ? onFechar() : null)}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nova ordem de carregamento</DialogTitle>
          <DialogDescription>
            Escolha a transportadora, monte as cargas e inclua os pedidos com a quantidade de cada
            item. A quantidade fica reservada no pedido enquanto a ordem estiver aberta.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_170px]">
          <label className="text-xs text-muted-foreground">
            Transportadora
            <Input
              list="lista-transportadoras"
              className="mt-1"
              placeholder="Digite ou escolha a transportadora"
              value={transportadora}
              onChange={(e) => setTransportadora(e.target.value)}
            />
            <datalist id="lista-transportadoras">
              {TRANSPORTADORAS.map((t) => (
                <option key={t.id} value={t.nome} />
              ))}
            </datalist>
          </label>
          <label className="text-xs text-muted-foreground">
            Carregamento previsto
            <Input
              type="date"
              className="mt-1"
              value={dataPrevista}
              onChange={(e) => setDataPrevista(e.target.value)}
            />
          </label>
        </div>
        {veiculos.length || veiculoId ? (
          <label className="text-xs text-muted-foreground">
            Veículo da Cadência (a ordem fica ligada a ele; um veículo pode ter várias ordens)
            <select
              className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={veiculoId}
              onChange={(e) => setVeiculoId(e.target.value)}
            >
              <option value="">Sem veículo (ligar depois)</option>
              {veiculos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.placa} · {v.motorista || "sem motorista"} · {v.transportadora || "—"} ·{" "}
                  {v.status === "CHECKIN" ? "check-in" : v.status.toLowerCase().replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="rounded-xl border p-3">
          <button
            type="button"
            className="text-sm font-semibold text-secondary-foreground"
            onClick={() => setVerTransporte((v) => !v)}
          >
            {verTransporte ? "▾" : "▸"} Motorista e caminhão{" "}
            <span className="font-normal text-muted-foreground">
              (opcional · pode preencher depois)
            </span>
          </button>
          {verTransporte ? (
            <div className="mt-2">
              <CamposTransporte valor={transporte} onChange={setTransporte} />
            </div>
          ) : null}
        </div>
        <label className="text-xs text-muted-foreground">
          Observação para a transportadora
          <textarea
            className="mt-1 min-h-[56px] w-full rounded-md border bg-background p-2 text-sm"
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
          />
        </label>

        {pedidos.isLoading ? (
          <Carregando
            compacto
            mensagem="Lendo os pedidos em aberto no WK…"
            {...(pedidos.progresso ? { detalhe: pedidos.progresso } : {})}
          />
        ) : pedidos.error ? (
          <p className="text-sm text-[#B3261E]">
            {pedidos.error instanceof Error ? pedidos.error.message : String(pedidos.error)}
          </p>
        ) : null}
        {remessas.error ? (
          <p className="text-xs text-[#B45309]">
            Não consegui carregar as remessas: a pesquisa pelo cliente de remessa não vai funcionar
            ({remessas.error instanceof Error ? remessas.error.message : "erro"}).
          </p>
        ) : null}

        <div className="space-y-3">
          {cargas.map((c, ci) => {
            const busca = semAcento((buscaPedido[c.chave] ?? "").trim());
            const palavras = busca.split(/\s+/).filter(Boolean);
            const sugestoes = palavras.length
              ? (pedidos.data ?? [])
                  .filter((p) => {
                    const r = remessas.data?.[p.id];
                    const alvo = semAcento(
                      [
                        p.numero,
                        p.cliente,
                        p.cnpj,
                        p.cnpj.replace(/\D/g, ""),
                        p.municipio,
                        p.uf,
                        p.produtos,
                        p.representante,
                        // cliente que recebe (remessa do Pontual): nome, CNPJ, cidade, observação
                        r?.destinatarioNome ?? "",
                        r?.destinatarioCnpj ?? "",
                        (r?.destinatarioCnpj ?? "").replace(/\D/g, ""),
                        r?.destinatarioMunicipio ?? "",
                        r?.destinatarioUf ?? "",
                        r?.observacao ?? "",
                      ].join(" "),
                    );
                    return palavras.every((w) => alvo.includes(w));
                  })
                  .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"))
                  .slice(0, 25)
              : [];
            return (
              <section key={c.chave} className="rounded-xl border p-3">
                <div className="mb-2 flex flex-wrap items-end gap-2">
                  <h3 className="mr-2 text-sm font-semibold">Carga {ci + 1}</h3>
                  <Input
                    className="h-8 w-56"
                    placeholder="Descrição (opcional)"
                    value={c.descricao}
                    onChange={(e) =>
                      setCargas((cs) =>
                        cs.map((x) =>
                          x.chave === c.chave ? { ...x, descricao: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <label className="text-[11px] text-muted-foreground">
                    Data da carga
                    <Input
                      type="date"
                      className="h-8 w-40"
                      value={c.dataCarregamento}
                      onChange={(e) =>
                        setCargas((cs) =>
                          cs.map((x) =>
                            x.chave === c.chave ? { ...x, dataCarregamento: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {c.itens.length ? resumoQtd(c.itens) : "sem pedidos"}
                  </span>
                  {cargas.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCargas((cs) => cs.filter((x) => x.chave !== c.chave))}
                    >
                      Remover carga
                    </Button>
                  ) : null}
                </div>

                <div className="relative">
                  <Input
                    className="h-8"
                    placeholder="Incluir pedido: pesquise pelo cliente (ou cliente de remessa), CNPJ, número do pedido, cidade ou produto…"
                    value={buscaPedido[c.chave] ?? ""}
                    disabled={!pedidos.data}
                    onChange={(e) => setBuscaPedido((b) => ({ ...b, [c.chave]: e.target.value }))}
                  />
                  {sugestoes.length ? (
                    <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-background shadow-lg">
                      {sugestoes.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="block w-full border-b px-3 py-1.5 text-left text-xs hover:bg-secondary"
                          onClick={() => adicionarPedido(c.chave, p)}
                        >
                          <b>{p.cliente}</b> · pedido {p.numero} ·{" "}
                          {[p.municipio, p.uf].filter(Boolean).join("/")}
                          {remessas.data?.[p.id] ? (
                            <span className="ml-1 font-semibold text-[#B45309]">
                              remessa para {remessas.data[p.id]!.destinatarioNome}
                            </span>
                          ) : null}
                          <span className="block text-muted-foreground">
                            {p.produtos} · a faturar:{" "}
                            {totalPorUnidade(
                              p.itens
                                .filter((i) => !i.cancelado)
                                .map((i) => ({ unidade: i.unidade, quantidade: i.pendente })),
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : busca && pedidos.data ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Nenhum pedido em aberto encontrado (últimos 3 meses).
                    </p>
                  ) : null}
                </div>

                {c.itens.length ? (
                  <div className="mt-2 overflow-x-auto rounded-lg border">
                    <table className="w-full text-xs">
                      <thead className="bg-secondary/60 text-left">
                        <tr>
                          <th className="px-2 py-1.5">Pedido</th>
                          <th className="px-2 py-1.5">Cliente</th>
                          <th className="px-2 py-1.5">Produto</th>
                          <th className="px-2 py-1.5 text-right">A faturar</th>
                          <th className="px-2 py-1.5 text-right">Reservado</th>
                          <th className="px-2 py-1.5 text-right">Disponível</th>
                          <th className="px-2 py-1.5 text-right">Nesta carga</th>
                          <th className="px-2 py-1.5 text-right">t previstas</th>
                          <th className="px-2 py-1.5 text-right">Paletes</th>
                          <th className="px-2 py-1.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {c.itens.map((i, idx) => {
                          const reservado = usado(i.pedidoId, i.pedidoItem, c.chave, idx);
                          const disp = Math.max(0, i.pendente - reservado);
                          const acima = i.quantidade > disp + 0.0005;
                          const novoCliente = idx === 0 || c.itens[idx - 1]!.cliente !== i.cliente;
                          return (
                            <Fragment key={`${i.pedidoId}-${i.pedidoItem}`}>
                              {novoCliente ? (
                                <tr className="border-t bg-[#EAF3EC]">
                                  <td colSpan={10} className="px-2 py-1 font-semibold">
                                    {i.cliente || "(sem cliente)"}
                                    <span className="ml-2 font-normal text-muted-foreground">
                                      {[i.municipio, i.uf].filter(Boolean).join("/")}
                                    </span>
                                  </td>
                                </tr>
                              ) : null}
                              <tr className="border-t">
                                <td className="px-2 py-1 font-medium">
                                  {i.pedidoNumero}
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · item {i.pedidoItem}
                                  </span>
                                </td>
                                <td className="px-2 py-1">
                                  {i.cliente}
                                  <span className="text-muted-foreground">
                                    {" "}
                                    {[i.municipio, i.uf].filter(Boolean).join("/")}
                                  </span>
                                </td>
                                <td className="px-2 py-1">
                                  {i.produtoCodigo ? (
                                    <span className="font-mono text-xs text-muted-foreground">
                                      {i.produtoCodigo}{" "}
                                    </span>
                                  ) : null}
                                  {i.produto}
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">
                                  {n2(i.pendente)} {i.unidade}
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">
                                  {n2(reservado)}
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">{n2(disp)}</td>
                                <td className="px-2 py-1 text-right">
                                  <Input
                                    type="number"
                                    min={0}
                                    step="0.001"
                                    className={
                                      "ml-auto h-7 w-28 text-right " +
                                      (acima ? "border-[#B3261E]" : "")
                                    }
                                    value={Number.isFinite(i.quantidade) ? i.quantidade : 0}
                                    onChange={(e) => {
                                      const v = Number(e.target.value.replace(",", "."));
                                      setCargas((cs) =>
                                        cs.map((x) =>
                                          x.chave !== c.chave
                                            ? x
                                            : {
                                                ...x,
                                                itens: x.itens.map((y, j) =>
                                                  j === idx ? { ...y, quantidade: v } : y,
                                                ),
                                              },
                                        ),
                                      );
                                    }}
                                  />
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums font-medium">
                                  {n2(toneladasItem(i))}
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">
                                  {paletesItem(i) ?? (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </td>
                                <td className="px-2 py-1">
                                  <button
                                    type="button"
                                    className="text-muted-foreground hover:text-[#B3261E]"
                                    aria-label="Remover"
                                    onClick={() =>
                                      setCargas((cs) =>
                                        cs.map((x) =>
                                          x.chave !== c.chave
                                            ? x
                                            : { ...x, itens: x.itens.filter((_, j) => j !== idx) },
                                        ),
                                      )
                                    }
                                  >
                                    ✕
                                  </button>
                                </td>
                              </tr>
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
            );
          })}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setCargas((cs) => [
                ...cs,
                {
                  chave: Math.max(...cs.map((x) => x.chave)) + 1,
                  descricao: "",
                  dataCarregamento: "",
                  itens: [],
                },
              ])
            }
          >
            + Adicionar carga
          </Button>
        </div>

        {problemas.length ? <p className="text-xs text-[#B3261E]">{problemas[0]}</p> : null}
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className="mr-auto text-sm text-muted-foreground">
            {cargas.length} carga(s) · {todosItens.length} item(ns)
            {todosItens.length ? ` · ${resumoQtd(todosItens)}` : ""}
          </span>
          <Button variant="ghost" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={() => salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Criar ordem"}
          </Button>
        </div>
      </DialogContent>
      {confirmarCarac ? (
        <ConfirmarCaracteristicas
          blocos={confirmarCarac}
          salvando={salvando}
          erro={erro}
          onMudar={setConfirmarCarac}
          onVoltar={() => setConfirmarCarac(null)}
          onConfirmar={() => void gravar(confirmarCarac)}
        />
      ) : null}
    </Dialog>
  );
}

/** Antes de criar a ordem: confirma (e pode editar) as características do granel. */
function ConfirmarCaracteristicas({
  blocos,
  salvando,
  erro,
  onMudar,
  onVoltar,
  onConfirmar,
}: {
  blocos: BlocoCarac[];
  salvando: boolean;
  erro: string;
  onMudar: (b: BlocoCarac[]) => void;
  onVoltar: () => void;
  onConfirmar: () => void;
}) {
  const set = (chave: string, p: Partial<BlocoCarac>) =>
    onMudar(blocos.map((b) => (b.chave === chave ? { ...b, ...p } : b)));
  const vazios = blocos.filter((b) => !b.texto.trim()).length;
  return (
    <Dialog open onOpenChange={(v) => (!v && !salvando ? onVoltar() : null)}>
      <DialogContent className="max-h-[96vh] w-[96vw] max-w-[1400px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Confirmar características do produto</DialogTitle>
          <DialogDescription>
            Carregamento a granel: as características abaixo vão na observação desta ordem. Vieram
            do cadastro do cliente e podem ser editadas aqui (a edição vale só para esta ordem).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {blocos.map((b) => (
            <section key={b.chave} className="rounded-xl border p-3">
              <div className="mb-1.5 text-sm">
                <b>{b.clienteNome}</b>
                {b.remessaDe ? (
                  <span className="ml-1 text-xs font-semibold text-[#B45309]">
                    (remessa do pedido de {b.remessaDe})
                  </span>
                ) : null}
                <div className="text-xs text-muted-foreground">
                  {b.produtoCodigo ? `${b.produtoCodigo} · ` : ""}
                  {b.produto}
                  {!b.original ? " · sem características cadastradas para este cliente" : ""}
                </div>
              </div>
              <textarea
                className="min-h-[320px] w-full resize-y rounded-md border bg-background p-3 font-mono text-sm leading-relaxed"
                rows={Math.max(
                  14,
                  b.texto
                    .split("\n")
                    .reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 120)), 0) + 2,
                )}
                placeholder="Ex.: DENSIDADE RELATIVA 50°C/20°C: 0,891 - 0,899 || COR LOVIBOND … || TEMPERATURA: 50-60°C&#10;TBHQ: 100PPM / ACIDO CITRICO: 25 PPM"
                value={b.texto}
                onChange={(e) => set(b.chave, { texto: e.target.value })}
              />
            </section>
          ))}
        </div>
        {vazios ? (
          <p className="text-xs text-[#B45309]">
            {vazios === 1 ? "Um produto está" : `${vazios} produtos estão`} sem características — a
            ordem sai sem elas.
          </p>
        ) : null}
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2 border-t pt-3">
          <Button variant="ghost" onClick={onVoltar} disabled={salvando}>
            Voltar
          </Button>
          <Button onClick={onConfirmar} disabled={salvando}>
            {salvando ? "Salvando…" : "Confirmar e criar ordem"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Cadastro das características do granel por cliente. */
function CaracteristicasClientes({
  podeEditar,
  onFechar,
}: {
  podeEditar: boolean;
  onFechar: () => void;
}) {
  const qc = useQueryClient();
  const q = useCaracteristicas();
  const [busca, setBusca] = useState("");
  const [ed, setEd] = useState<Partial<Caracteristica> | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [buscaCli, setBuscaCli] = useState("");
  const clientes = useQuery({
    queryKey: ["clientes-destino"],
    queryFn: () => clientesDestino(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  /** todas as palavras precisam aparecer (sem acento; CNPJ com ou sem pontuação) */
  const casa = (alvo: string, termo: string) => {
    const t = semAcento(alvo);
    const d = alvo.replace(/\D/g, "");
    return semAcento(termo.trim())
      .split(/\s+/)
      .filter(Boolean)
      .every(
        (w) =>
          t.includes(w) || (/^\d+$/.test(w.replace(/\D/g, "")) && d.includes(w.replace(/\D/g, ""))),
      );
  };
  const lista = (q.data ?? []).filter((c) =>
    casa(`${c.clienteNome} ${c.clienteCnpj} ${c.produtoCodigo} ${c.produto} ${c.descricao}`, busca),
  );
  const sugestoesCli =
    ed && buscaCli.trim().length >= 1
      ? (clientes.data ?? [])
          .filter((c) => casa(`${c.nome} ${c.cnpj} ${c.municipio} ${c.uf}`, buscaCli))
          // quem começa com o que foi digitado aparece primeiro
          .sort(
            (a, b) =>
              Number(!semAcento(a.nome).startsWith(semAcento(buscaCli.trim()))) -
                Number(!semAcento(b.nome).startsWith(semAcento(buscaCli.trim()))) ||
              a.nome.localeCompare(b.nome, "pt-BR"),
          )
          .slice(0, 30)
      : [];

  async function gravar() {
    if (!ed) return;
    setErro("");
    setOcupado(true);
    try {
      await salvarCaracteristicas({
        data: {
          itens: [
            {
              clienteNome: ed.clienteNome ?? "",
              clienteCnpj: ed.clienteCnpj ?? "",
              produtoCodigo: ed.produtoCodigo ?? "",
              produto: ed.produto ?? "",
              descricao: ed.descricao ?? "",
            },
          ],
        },
      });
      // mudou cliente/produto de um registro que já existia: tira o antigo
      if (
        ed.id &&
        (q.data ?? []).some(
          (c) =>
            c.id === ed.id &&
            (c.clienteChave !== chaveCliente(ed.clienteCnpj ?? "", ed.clienteNome ?? "") ||
              c.produtoCodigo !== (ed.produtoCodigo ?? "").trim()),
        )
      )
        await excluirCaracteristica({ data: { id: ed.id } });
      setEd(null);
      setBuscaCli("");
      void qc.invalidateQueries({ queryKey: ["caracteristicas-cliente"] });
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  async function excluir(id: number) {
    setErro("");
    try {
      await excluirCaracteristica({ data: { id } });
      void qc.invalidateQueries({ queryKey: ["caracteristicas-cliente"] });
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Dialog open onOpenChange={(v) => (!v ? onFechar() : null)}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Características do produto por cliente (granel)</DialogTitle>
          <DialogDescription>
            Vão na observação das ordens de carregamento a granel. Na remessa (ex.: Atacadista
            Pontual), vale o cliente que recebe. Produto em branco = vale para todo granel do
            cliente.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-72"
            placeholder="Pesquisar cliente, CNPJ, produto ou texto…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {podeEditar ? (
            <Button
              size="sm"
              className="ml-auto"
              onClick={() => {
                setBuscaCli("");
                setEd({ produtoCodigo: "" });
              }}
            >
              Novo cadastro
            </Button>
          ) : null}
        </div>
        {ed ? (
          <section className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">
            <label className="text-xs text-muted-foreground">
              Cliente * (pesquise no cadastro do WK)
              <div className="relative">
                <Input
                  className="h-8"
                  placeholder="Nome, CNPJ ou cidade do cliente…"
                  value={buscaCli || ed.clienteNome || ""}
                  onChange={(e) => {
                    setBuscaCli(e.target.value);
                    setEd({ ...ed, clienteNome: e.target.value });
                  }}
                />
                {sugestoesCli.length ? (
                  <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-background shadow-lg">
                    {sugestoesCli.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="block w-full border-b px-3 py-1.5 text-left text-xs text-foreground hover:bg-secondary"
                        onClick={() => {
                          setEd({ ...ed, clienteNome: c.nome, clienteCnpj: c.cnpj });
                          setBuscaCli("");
                        }}
                      >
                        <b>{c.nome}</b>
                        <span className="block text-muted-foreground">
                          {[c.cnpj, [c.municipio, c.uf].filter(Boolean).join("/")]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : buscaCli.trim().length >= 1 && clientes.isLoading ? (
                  <p className="mt-1 text-[11px]">Lendo o cadastro de clientes…</p>
                ) : buscaCli.trim().length >= 1 && clientes.data ? (
                  <p className="mt-1 text-[11px]">
                    Nenhum cliente do cadastro com essa pesquisa (pode salvar com o nome digitado).
                  </p>
                ) : null}
              </div>
            </label>
            <label className="text-xs text-muted-foreground">
              CNPJ (opcional)
              <Input
                className="h-8"
                value={ed.clienteCnpj ?? ""}
                onChange={(e) => setEd({ ...ed, clienteCnpj: e.target.value })}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Código do produto (em branco = todos)
              <Input
                className="h-8"
                value={ed.produtoCodigo ?? ""}
                onChange={(e) => setEd({ ...ed, produtoCodigo: e.target.value })}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Produto (descrição)
              <Input
                className="h-8"
                value={ed.produto ?? ""}
                onChange={(e) => setEd({ ...ed, produto: e.target.value })}
              />
            </label>
            <label className="text-xs text-muted-foreground sm:col-span-2">
              Características *
              <textarea
                className="mt-1 min-h-[110px] w-full rounded-md border bg-background p-2 font-mono text-xs"
                value={ed.descricao ?? ""}
                onChange={(e) => setEd({ ...ed, descricao: e.target.value })}
              />
            </label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEd(null);
                  setBuscaCli("");
                }}
                disabled={ocupado}
              >
                Cancelar
              </Button>
              <Button size="sm" onClick={() => void gravar()} disabled={ocupado}>
                {ocupado ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </section>
        ) : null}
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : lista.length ? (
          <div className="space-y-2">
            {lista.map((c) => (
              <div key={c.id} className="rounded-lg border p-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{c.clienteNome}</b>
                  {c.clienteCnpj ? (
                    <span className="text-xs text-muted-foreground">{c.clienteCnpj}</span>
                  ) : null}
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px]">
                    {c.produtoCodigo ? `${c.produtoCodigo} · ${c.produto}` : "todo granel"}
                  </span>
                  {podeEditar ? (
                    <span className="ml-auto flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7"
                        onClick={() => {
                          setBuscaCli("");
                          setEd(c);
                        }}
                      >
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[#B3261E]"
                        onClick={() => void excluir(c.id)}
                      >
                        Excluir
                      </Button>
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 whitespace-pre-line font-mono text-xs text-muted-foreground">
                  {c.descricao}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nenhuma característica cadastrada{busca ? " com essa pesquisa" : ""}.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ detalhe ------------------------------ */

/* --------------------- Informação para Faturamento --------------------- */

function FaturamentoSecao({
  o,
  podeEditar,
  onAlterada,
}: {
  o: Ordem;
  podeEditar: boolean;
  onAlterada: (id: string) => void;
}) {
  const itens = o.cargas.flatMap((c) => c.itens);
  const [nota, setNota] = useState(o.faturamento.nota);
  const [mapa, setMapa] = useState<Record<string, FaturamentoItem>>(() => ({
    ...o.faturamento.itens,
  }));
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [salvo, setSalvo] = useState(false);

  const fatDe = (ch: string): FaturamentoItem => mapa[ch] ?? { valor: null, lotes: [] };
  const setFat = (ch: string, f: FaturamentoItem) => {
    setSalvo(false);
    setMapa((p) => ({ ...p, [ch]: f }));
  };
  const addLote = (ch: string) => {
    const f = fatDe(ch);
    setFat(ch, { ...f, lotes: [...f.lotes, { codigo: "", quantidade: null }] });
  };
  const setLote = (ch: string, idx: number, novo: LoteFat) => {
    const f = fatDe(ch);
    setFat(ch, { ...f, lotes: f.lotes.map((l, j) => (j === idx ? novo : l)) });
  };
  const delLote = (ch: string, idx: number) => {
    const f = fatDe(ch);
    setFat(ch, { ...f, lotes: f.lotes.filter((_, j) => j !== idx) });
  };

  const preenchidos = itens.filter((i) => {
    const f = mapa[chaveFat(i.pedidoId, i.pedidoItem)];
    return f && (f.valor != null || f.lotes.some((l) => l.codigo.trim()));
  }).length;

  async function salvar() {
    setErro("");
    setOcupado(true);
    try {
      const limpos: Record<string, FaturamentoItem> = {};
      for (const i of itens) {
        const ch = chaveFat(i.pedidoId, i.pedidoItem);
        const f = mapa[ch];
        if (!f) continue;
        const lotes = f.lotes.filter((l) => l.codigo.trim());
        if (f.valor != null || lotes.length) limpos[ch] = { valor: f.valor, lotes };
      }
      const fat: Faturamento = { nota: nota.trim(), itens: limpos };
      await salvarFaturamentoOrdem({ data: { id: o.id, faturamento: fat } });
      setSalvo(true);
      onAlterada(o.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  // modo leitura (sem permissão de edição): só mostra o que está preenchido
  if (!podeEditar) {
    if (!preenchidos && !nota.trim()) return null;
    return (
      <section className="rounded-xl border p-3">
        <h3 className="mb-2 text-sm font-semibold">Informação para Faturamento</h3>
        <div className="space-y-1.5">
          {itens.map((i) => {
            const f = mapa[chaveFat(i.pedidoId, i.pedidoItem)];
            const lotes = f?.lotes.filter((l) => l.codigo.trim()) ?? [];
            if (!f || (f.valor == null && !lotes.length)) return null;
            return (
              <div key={chaveFat(i.pedidoId, i.pedidoItem)} className="text-xs">
                <b>{i.produto}</b>
                {f.valor != null ? ` · R$ ${n2(f.valor)}` : ""}
                {lotes.length
                  ? ` · lote(s): ${lotes
                      .map((l) => l.codigo + (l.quantidade != null ? ` (${n2(l.quantidade)})` : ""))
                      .join(", ")}`
                  : ""}
              </div>
            );
          })}
          {nota.trim() ? (
            <p className="whitespace-pre-line pt-1 text-xs text-muted-foreground">{nota}</p>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-xl border p-3">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        onClick={() => setAberto((v) => !v)}
      >
        <h3 className="text-sm font-semibold">
          Informação para Faturamento
          <span className="ml-2 font-normal text-muted-foreground">
            {preenchidos ? `${preenchidos} de ${itens.length} produto(s)` : "não informado"}
          </span>
        </h3>
        <span className="text-xs text-muted-foreground">{aberto ? "ocultar" : "preencher"}</span>
      </button>

      {aberto ? (
        <div className="mt-3 space-y-3">
          {itens.map((i) => {
            const ch = chaveFat(i.pedidoId, i.pedidoItem);
            const f = fatDe(ch);
            return (
              <div key={ch} className="rounded-lg border p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 text-xs">
                    <b>{i.produto}</b>
                    <span className="text-muted-foreground">
                      {" "}
                      · Pedido {i.pedidoNumero} item {i.pedidoItem} · {i.cliente}
                    </span>
                  </div>
                  <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    R$
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      className="h-8 w-28"
                      value={f.valor ?? ""}
                      onChange={(e) =>
                        setFat(ch, {
                          ...f,
                          valor: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </label>
                </div>
                <div className="mt-2 space-y-1.5">
                  {f.lotes.map((l, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        className="h-8 flex-1"
                        placeholder="Lote (ex.: 26L06-01)"
                        value={l.codigo}
                        onChange={(e) =>
                          setLote(ch, idx, { ...l, codigo: e.target.value.toUpperCase() })
                        }
                      />
                      <Input
                        type="number"
                        step="0.001"
                        min="0"
                        className="h-8 w-28"
                        placeholder="Qtde"
                        value={l.quantidade ?? ""}
                        onChange={(e) =>
                          setLote(ch, idx, {
                            ...l,
                            quantidade: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-[#B3261E]"
                        onClick={() => delLote(ch, idx)}
                      >
                        remover
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => addLote(ch)}
                  >
                    + lote
                  </Button>
                </div>
              </div>
            );
          })}

          <label className="block text-[11px] text-muted-foreground">
            Observação de faturamento
            <textarea
              className="mt-0.5 min-h-[48px] w-full rounded-md border bg-background p-2 text-sm"
              value={nota}
              onChange={(e) => {
                setSalvo(false);
                setNota(e.target.value);
              }}
            />
          </label>

          {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
          <div className="flex items-center justify-end gap-2">
            {salvo ? <span className="text-xs text-[#1F6B35]">Salvo.</span> : null}
            <Button size="sm" onClick={() => void salvar()} disabled={ocupado}>
              {ocupado ? "Salvando…" : "Salvar faturamento"}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function DetalheOrdem({
  ordem,
  podeEditar,
  onFechar,
  onAlterada,
}: {
  ordem: Ordem | null;
  podeEditar: boolean;
  onFechar: () => void;
  onAlterada: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState("");
  const [editTransp, setEditTransp] = useState<Transporte | null>(null);
  const [obsEdit, setObsEdit] = useState("");
  const caracOrdem = useCaracteristicas(Boolean(ordem));
  const remessasOrdem = useQuery({
    queryKey: ["pedidos-remessa"],
    queryFn: () => listarRemessas(),
    staleTime: 60_000,
    retry: false,
    enabled: Boolean(ordem),
  });
  if (!ordem) return null;
  const o = ordem;

  /** ordens antigas (ou criadas sem confirmar): traz da base as características dos clientes */
  function inserirCaracteristicas() {
    const vistos = new Map<string, { titulo: string; texto: string }>();
    for (const i of o.cargas.flatMap((c) => c.itens)) {
      if (!(i.quantidade > 0) || i.categoria !== "Granel") continue;
      const r = remessasOrdem.data?.[i.pedidoId];
      const nome = r?.destinatarioNome || i.cliente;
      const cnpj = r ? r.destinatarioCnpj : i.clienteCnpj;
      const chave = `${chaveCliente(cnpj ?? "", nome)}|${i.produtoCodigo}`;
      if (vistos.has(chave)) continue;
      const achou = acharCaracteristica(caracOrdem.data ?? [], cnpj ?? "", nome, i.produtoCodigo);
      if (achou?.descricao.trim())
        vistos.set(chave, { titulo: `${nome} - ${i.produto}`, texto: achou.descricao.trim() });
    }
    const blocos = [...vistos.values()];
    if (!blocos.length) {
      setErro("Não há características cadastradas para os clientes granel desta ordem.");
      return;
    }
    setErro("");
    const carac = blocos
      .map((b) => (blocos.length > 1 ? `${b.titulo}:\n${b.texto}` : b.texto))
      .join("\n\n");
    setObsEdit((atual) => [atual.trim(), carac].filter(Boolean).join("\n\n"));
  }
  const tr = o.transporte;
  const temTransp = Boolean(tr.motoristaNome || tr.placa1 || tr.proprietarioNome);

  async function salvarTransp() {
    if (!editTransp) return;
    setErro("");
    setOcupado("transporte");
    try {
      await atualizarTransporteOrdem({
        data: { id: o.id, transporte: editTransp, observacao: obsEdit },
      });
      setEditTransp(null);
      onAlterada(o.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado("");
    }
  }
  const itens = o.cargas.flatMap((c) => c.itens);

  async function mudar(status: StatusOrdem) {
    setErro("");
    setOcupado(status);
    try {
      await alterarStatusOrdem({ data: { id: o.id, status } });
      void qc.invalidateQueries({ queryKey: ["reservas-ordens"] });
      setConfirmar(false);
      onAlterada(o.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado("");
    }
  }

  return (
    <Dialog open onOpenChange={(v) => (!v ? onFechar() : null)}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Ordem #{o.numero} · {o.transportadora}
          </DialogTitle>
          <DialogDescription>
            Criada em{" "}
            {new Date(o.criadoEm).toLocaleString("pt-BR", {
              dateStyle: "short",
              timeStyle: "short",
            })}
            {o.criadoPorEmail ? ` por ${o.criadoPorEmail}` : ""} · carregamento previsto{" "}
            {dataBR(o.dataPrevista)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Selo tom={STATUS[o.status].tom}>{STATUS[o.status].label}</Selo>
          {o.veiculoId ? <SeloVinculo placa={o.transporte.placa1} /> : null}
          <span className="text-sm text-muted-foreground">
            {o.cargas.length} carga(s) · {resumoQtd(itens)}
          </span>
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => void imprimirOrdemCarregamento(o)}
            title="Documento para a portaria e o motorista: uma página por recebedor"
          >
            Ordem de carregamento (PDF)
          </Button>
          <Button size="sm" variant="outline" onClick={() => void imprimirOrdem(o)}>
            Resumo da ordem
          </Button>
        </div>
        <div className="rounded-xl border p-3 text-sm">
          <div className="mb-1 flex items-center justify-between">
            <b className="text-xs uppercase tracking-wide text-muted-foreground">
              Motorista e caminhão
            </b>
            {podeEditar && !editTransp ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditTransp({ ...tr });
                  setObsEdit(o.observacao);
                }}
              >
                {temTransp ? "Editar" : "Preencher"}
              </Button>
            ) : null}
          </div>
          {editTransp ? (
            <div className="space-y-2">
              <CamposTransporte valor={editTransp} onChange={setEditTransp} />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">Observação</span>
                <Button size="sm" variant="outline" type="button" onClick={inserirCaracteristicas}>
                  Inserir características do cadastro
                </Button>
              </div>
              <label className="block text-[11px] text-muted-foreground">
                <textarea
                  className="mt-0.5 min-h-[120px] w-full rounded-md border bg-background p-2 text-sm"
                  value={obsEdit}
                  onChange={(e) => setObsEdit(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditTransp(null)}>
                  Voltar
                </Button>
                <Button size="sm" onClick={() => void salvarTransp()} disabled={Boolean(ocupado)}>
                  {ocupado === "transporte" ? "Salvando…" : "Salvar"}
                </Button>
              </div>
            </div>
          ) : temTransp ? (
            <div className="grid gap-1 text-xs sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Motorista:</span> {tr.motoristaNome}
                {tr.motoristaCpf ? ` · CPF ${tr.motoristaCpf}` : ""}
                {tr.motoristaCnh ? ` · CNH ${tr.motoristaCnh}` : ""}
              </div>
              <div>
                <span className="text-muted-foreground">Placas:</span>{" "}
                {[tr.placa1, tr.placa2, tr.placa3].filter(Boolean).join(" / ") || "—"}
              </div>
              <div>
                <span className="text-muted-foreground">Proprietário:</span>{" "}
                {tr.proprietarioNome || "—"}
                {tr.rntrc ? ` · RNTRC ${tr.rntrc}` : ""}
              </div>
              <div>
                <span className="text-muted-foreground">Previsão de chegada:</span>{" "}
                {dataBR(tr.prevChegada)}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Ainda não informado. A ordem de carregamento sai com esses campos em branco.
            </p>
          )}
        </div>
        {o.observacao ? (
          <p className="whitespace-pre-line rounded-lg border bg-secondary/40 p-2 text-sm">
            {o.observacao}
          </p>
        ) : null}

        {o.cargas.map((c) => (
          <section key={c.sequencia} className="rounded-xl border p-3">
            <h3 className="mb-2 text-sm font-semibold">
              Carga {c.sequencia}
              {c.descricao ? ` · ${c.descricao}` : ""}
              {c.dataCarregamento ? ` · ${dataBR(c.dataCarregamento)}` : ""}
              <span className="ml-2 font-normal text-muted-foreground">{resumoQtd(c.itens)}</span>
            </h3>
            <div className="space-y-2">
              {porClientePedido(c.itens).map((cl) => (
                <div key={cl.cliente} className="overflow-hidden rounded-lg border">
                  <div className="flex flex-wrap items-baseline gap-2 bg-secondary/60 px-3 py-1.5 text-xs">
                    <b className="text-sm">{cl.cliente}</b>
                    {cl.destino ? (
                      <span className="text-muted-foreground">{cl.destino}</span>
                    ) : null}
                    <span className="ml-auto font-medium">{resumoQtd(cl.itens)}</span>
                  </div>
                  {cl.pedidos.map((pd) => (
                    <div key={pd.numero} className="border-t px-3 py-1.5">
                      <div className="text-xs font-semibold text-[#1F6B35]">Pedido {pd.numero}</div>
                      <table className="w-full text-xs">
                        <tbody>
                          {pd.itens.map((i) => (
                            <tr key={i.pedidoItem}>
                              <td className="w-16 py-0.5 text-muted-foreground">
                                item {i.pedidoItem}
                              </td>
                              <td className="py-0.5">
                                {i.produtoCodigo ? (
                                  <span className="font-mono text-xs text-muted-foreground">
                                    {i.produtoCodigo}{" "}
                                  </span>
                                ) : null}
                                {i.produto}
                              </td>
                              <td className="py-0.5 text-right tabular-nums">
                                {i.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}{" "}
                                {i.unidade}
                              </td>
                              <td className="w-24 py-0.5 text-right tabular-nums text-muted-foreground">
                                {tTxt(toneladasItem(i))}
                              </td>
                              <td className="w-24 py-0.5 text-right tabular-nums text-muted-foreground">
                                {paletesItem(i) != null ? `${n2(paletesItem(i))} plt` : ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}

        <FaturamentoSecao o={o} podeEditar={podeEditar} onAlterada={onAlterada} />

        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        {podeEditar ? (
          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            {o.status === "aberta" ? (
              <>
                <Button onClick={() => void mudar("carregada")} disabled={Boolean(ocupado)}>
                  {ocupado === "carregada" ? "Salvando…" : "Marcar como carregada"}
                </Button>
                {confirmar ? (
                  <Button
                    variant="outline"
                    className="border-[#B3261E] text-[#B3261E]"
                    onClick={() => void mudar("cancelada")}
                    disabled={Boolean(ocupado)}
                  >
                    {ocupado === "cancelada" ? "Cancelando…" : "Confirmar cancelamento"}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => setConfirmar(true)}
                    disabled={Boolean(ocupado)}
                  >
                    Cancelar ordem
                  </Button>
                )}
              </>
            ) : (
              <Button
                variant="outline"
                onClick={() => void mudar("aberta")}
                disabled={Boolean(ocupado)}
              >
                {ocupado === "aberta" ? "Salvando…" : "Reabrir (reservar de novo)"}
              </Button>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ PDF da ordem ------------------------------ */

async function imprimirOrdem(o: Ordem) {
  const { gerarPdfAutorizacao } = await import("@/lib/autorizacao-pdf");
  await gerarPdfAutorizacao(o, toneladasItem);
}

async function imprimirOrdemCarregamento(o: Ordem) {
  const { gerarOrdemCarregamentoPdf } = await import("@/lib/ordem-carregamento-pdf");
  await gerarOrdemCarregamentoPdf(o, (i) => toneladasItem(i) * 1000, paleteDe);
}
