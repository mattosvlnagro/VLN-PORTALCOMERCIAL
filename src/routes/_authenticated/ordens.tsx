import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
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
  listarPaletes,
  salvarPalete,
  type Palete,
  type Transporte,
  listarOrdens,
  reservasOrdens,
  pesosProdutos,
  type ItemOrdem,
  type Ordem,
  type StatusOrdem,
} from "@/lib/ordens.functions";
import type { PedidoLinha } from "@/lib/pedidos.server";
import transportadorasWk from "@/lib/transportadoras-wk.json";
import { kgDoItem, resumido } from "@/lib/produto-resumo";
import produtosWk from "@/lib/produtos-wk.json";

export const Route = createFileRoute("/_authenticated/ordens")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Autorizações de carregamento — Portal Comercial WK" }] }),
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

/* paletização padrão (Supabase produtos_palete), carregada pela página */
let PALETES: Record<string, Palete> = {};
const paleteDe = (codigo: string) =>
  PALETES[codigo] ?? PALETES[codigo.replace(/\D/g, "").padStart(8, "0")];
/** quantos paletes (com 2 casas) ou null sem cadastro */
const paletesItem = (i: { produtoCodigo: string; quantidade: number }) => {
  const p = paleteDe(i.produtoCodigo);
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

/* ------------------------------ página ------------------------------ */

type Aba = StatusOrdem | "todas";

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(access?.isAdmin || access?.editPages.includes("wk_ordens"));
  const [aba, setAba] = useState<Aba>("aberta");
  const [nova, setNova] = useState(false);
  const [aberta, setAberta] = useState<Ordem | null>(null);

  // peso das embalagens (caixa/balde) salvo no Supabase
  const pesos = useQuery({
    queryKey: ["produtos-peso"],
    queryFn: () => pesosProdutos(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (pesos.data) PESOS = pesos.data;
  const paletes = useQuery({
    queryKey: ["produtos-palete"],
    queryFn: () => listarPaletes(),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  if (paletes.data) PALETES = Object.fromEntries(paletes.data.map((p) => [p.produtoCodigo, p]));
  const [paletizacao, setPaletizacao] = useState(false);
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
  const rows = visiveis.slice(page * pageSize, (page + 1) * pageSize).map((o) => {
    const itens = o.cargas.flatMap((c) => c.itens);
    return {
      ...o,
      qtdCargas: o.cargas.length,
      pedidos: [...new Set(itens.map((i) => i.pedidoNumero))].join(", "),
      clientes: [...new Set(itens.map((i) => i.cliente).filter(Boolean))].join(", "),
      total: totalPorUnidade(itens),
      toneladas: toneladas(itens),
    };
  });

  const colunas: Coluna[] = [
    { key: "numero", label: "Autorização", render: (r) => <b>#{String(r["numero"])}</b> },
    {
      key: "criadoEm",
      label: "Criada em",
      render: (r) => dataBR(String(r["criadoEm"]).slice(0, 10)),
    },
    { key: "transportadora", label: "Transportadora", className: "min-w-[200px]" },
    {
      key: "dataPrevista",
      label: "Carregamento previsto",
      render: (r) => dataBR(r["dataPrevista"]),
    },
    { key: "qtdCargas", label: "Cargas", align: "right" },
    { key: "pedidos", label: "Pedidos", className: "min-w-[160px]" },
    { key: "clientes", label: "Clientes", className: "min-w-[220px]" },
    { key: "total", label: "Quantidade", className: "whitespace-nowrap" },
    {
      key: "toneladas",
      label: "Toneladas previstas",
      align: "right",
      render: (r) => <b>{tTxt(Number(r["toneladas"]))}</b>,
    },
    {
      key: "status",
      label: "Situação",
      render: (r) => {
        const s = STATUS[r["status"] as StatusOrdem];
        return <Selo tom={s.tom}>{s.label}</Selo>;
      },
    },
    { key: "criadoPorEmail", label: "Criada por" },
  ];

  return (
    <PageGuard page="wk_ordens">
      <div className="space-y-4">
        <PageHeader
          title="Autorizações de carregamento"
          subtitle="Autorizações para a transportadora com as cargas e os pedidos · a autorização aberta reserva a quantidade no pedido"
          right={
            podeEditar ? (
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setPaletizacao(true)}>
                  Paletização
                </Button>
                <Button onClick={() => setNova(true)}>Nova autorização</Button>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">Somente visualização</span>
            )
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
          title="Autorizações"
          subtitle="Clique numa autorização para ver as cargas, imprimir ou mudar a situação"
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
            vazio="Nenhuma autorização."
          />
        </Painel>

        {paletizacao ? (
          <Paletizacao
            onFechar={() => setPaletizacao(false)}
            onSalvo={() => void paletes.refetch()}
          />
        ) : null}
        {nova ? (
          <NovaOrdem
            onFechar={() => setNova(false)}
            onCriada={(o) => {
              setNova(false);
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

function NovaOrdem({
  onFechar,
  onCriada,
}: {
  onFechar: () => void;
  onCriada: (o: { id: string; numero: number }) => void;
}) {
  const qc = useQueryClient();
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

  async function salvar() {
    setErro("");
    if (!transportadora.trim()) return setErro("Informe a transportadora.");
    if (!todosItens.some((i) => i.quantidade > 0))
      return setErro("Inclua pelo menos um pedido com quantidade.");
    if (problemas.length) return setErro(problemas[0]!);
    setSalvando(true);
    try {
      const t = TRANSPORTADORAS.find((x) => x.nome === transportadora.trim());
      const r = await criarOrdem({
        data: {
          transportadora: transportadora.trim(),
          transportadoraId: t?.id ?? null,
          dataPrevista: dataPrevista || null,
          observacao,
          transporte,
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
          <DialogTitle>Nova autorização de carregamento</DialogTitle>
          <DialogDescription>
            Escolha a transportadora, monte as cargas e inclua os pedidos com a quantidade de cada
            item. A quantidade fica reservada no pedido enquanto a autorização estiver aberta.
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

        <div className="space-y-3">
          {cargas.map((c, ci) => {
            const busca = (buscaPedido[c.chave] ?? "").trim().toLowerCase();
            const sugestoes = busca
              ? (pedidos.data ?? [])
                  .filter((p) =>
                    [p.numero, p.cliente, p.municipio, p.produtos, p.representante]
                      .join(" ")
                      .toLowerCase()
                      .includes(busca),
                  )
                  .slice(0, 8)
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
                    placeholder="Incluir pedido: digite o número, cliente, cidade ou produto…"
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
                          <b>{p.numero}</b> · {p.cliente} ·{" "}
                          {[p.municipio, p.uf].filter(Boolean).join("/")}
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
                                <td className="px-2 py-1">{i.produto}</td>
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
          <Button onClick={() => void salvar()} disabled={salvando}>
            {salvando ? "Salvando…" : "Criar autorização"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ detalhe ------------------------------ */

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
  if (!ordem) return null;
  const o = ordem;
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
            Autorização #{o.numero} · {o.transportadora}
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
            Resumo da autorização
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
              <label className="block text-[11px] text-muted-foreground">
                Observação
                <textarea
                  className="mt-0.5 min-h-[48px] w-full rounded-md border bg-background p-2 text-sm"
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
          <p className="rounded-lg border bg-secondary/40 p-2 text-sm">{o.observacao}</p>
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
                              <td className="py-0.5">{i.produto}</td>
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
                    Cancelar autorização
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

/* ------------------------------ PDF da autorização ------------------------------ */

async function imprimirOrdem(o: Ordem) {
  const { gerarPdfAutorizacao } = await import("@/lib/autorizacao-pdf");
  await gerarPdfAutorizacao(o, toneladasItem);
}

async function imprimirOrdemCarregamento(o: Ordem) {
  const { gerarOrdemCarregamentoPdf } = await import("@/lib/ordem-carregamento-pdf");
  await gerarOrdemCarregamentoPdf(o, (i) => toneladasItem(i) * 1000, PALETES);
}

/* ------------------------------ paletização ------------------------------ */

/** Produtos vendidos em caixa/balde (família 01/02) para cadastrar a paletização. */
const PRODUTOS_PALETE = Object.values(
  produtosWk as Record<string, { codigo: string; descricao: string; unidade: string }>,
)
  .filter(
    (p) => ["CX", "BD", "UN"].includes(p.unidade) && ["01", "02"].includes(p.codigo.slice(0, 2)),
  )
  .map((p) => ({ ...p, resumo: resumido(p.codigo, p.descricao) }))
  .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));

function Paletizacao({ onFechar, onSalvo }: { onFechar: () => void; onSalvo: () => void }) {
  const [linhas, setLinhas] = useState(() =>
    PRODUTOS_PALETE.map((p) => {
      const atual = paleteDe(p.codigo);
      return {
        codigo: p.codigo,
        produto: p.descricao,
        unidade: p.unidade,
        unidades: atual ? String(atual.unidadesPorPalete) : "",
        camadas: atual?.camadas ? String(atual.camadas) : "",
        especie:
          atual?.especie || (p.unidade === "CX" ? "Caixa" : p.unidade === "BD" ? "Balde" : ""),
        salvo: Boolean(atual),
      };
    }),
  );
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");

  async function salvarTudo() {
    setOcupado(true);
    setMsg("");
    try {
      for (const l of linhas) {
        const n = Number(l.unidades.replace(",", "."));
        if (n > 0)
          await salvarPalete({
            data: {
              produtoCodigo: l.codigo,
              produto: l.produto,
              unidadesPorPalete: n,
              camadas: l.camadas ? Number(l.camadas) : null,
              especie: l.especie,
            },
          });
        else if (l.salvo)
          await salvarPalete({
            data: {
              produtoCodigo: l.codigo,
              produto: l.produto,
              unidadesPorPalete: 0,
              camadas: null,
              especie: "",
              remover: true,
            },
          });
      }
      onSalvo();
      onFechar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  const muda = (k: number, campo: "unidades" | "camadas" | "especie", v: string) =>
    setLinhas((ls) => ls.map((l, j) => (j === k ? { ...l, [campo]: v } : l)));

  return (
    <Dialog open onOpenChange={(v) => (!v && !ocupado ? onFechar() : null)}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Paletização padrão</DialogTitle>
          <DialogDescription>
            Quantas caixas ou baldes vão em cada palete. A ordem de carregamento calcula os paletes
            e escreve a observação sozinha (ex.: “15 paletes de … em balde, 3 camadas”).
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-secondary/60 text-left">
              <tr>
                <th className="px-2 py-1.5">Produto</th>
                <th className="px-2 py-1.5">Un.</th>
                <th className="px-2 py-1.5 text-right">Unidades por palete</th>
                <th className="px-2 py-1.5 text-right">Camadas</th>
                <th className="px-2 py-1.5">Espécie</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, k) => (
                <tr key={l.codigo} className="border-t">
                  <td className="px-2 py-1">
                    {l.produto}
                    <span className="ml-1 text-muted-foreground">{l.codigo}</span>
                  </td>
                  <td className="px-2 py-1">{l.unidade}</td>
                  <td className="px-2 py-1 text-right">
                    <Input
                      className="ml-auto h-7 w-24 text-right"
                      inputMode="decimal"
                      value={l.unidades}
                      onChange={(e) => muda(k, "unidades", e.target.value)}
                    />
                  </td>
                  <td className="px-2 py-1 text-right">
                    <Input
                      className="ml-auto h-7 w-16 text-right"
                      inputMode="numeric"
                      value={l.camadas}
                      onChange={(e) => muda(k, "camadas", e.target.value)}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      className="h-7 w-24"
                      value={l.especie}
                      onChange={(e) => muda(k, "especie", e.target.value)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {msg ? <p className="text-sm text-[#B3261E]">{msg}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button onClick={() => void salvarTudo()} disabled={ocupado}>
            {ocupado ? "Salvando…" : "Salvar paletização"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
