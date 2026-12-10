import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { jaNoCache } from "@/lib/cache-navegador";
import { useCallback, useMemo, useRef, useState } from "react";
import { Layers, Map as MapIcon } from "lucide-react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard, useAccess } from "@/components/page-guard";
import {
  Abas,
  Carregando,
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
  n2,
  type Coluna,
} from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { emParalelo, mesesDoPeriodo } from "@/lib/periodo";
import { listarPedidosWk, notasDoPedidoWk, type NotaDoPedido } from "@/lib/pedidos.functions";
import { reservasOrdens } from "@/lib/ordens.functions";
import { ArquivoNfLink, CampoDetalhe, DetalheWk } from "@/components/detalhe-wk";
import type { PedidoLinha } from "@/lib/pedidos.server";
import { MapaCargas } from "@/components/mapa-cargas";
import {
  clientesDestino,
  listarRemessas,
  salvarRemessa,
  type ClienteDestino,
  type Remessa,
} from "@/lib/remessa.functions";
import { listarChamados, marcarChamados, type AlvoChamado } from "@/lib/chamados.functions";
import {
  REGIOES,
  REGRAS_PADRAO,
  indiceRegras,
  paletizar,
  regiaoDaUf,
  resumoPallets,
} from "@/lib/paletizacao";
import { listarRegrasPallet } from "@/lib/paletizacao.functions";
import { RegrasPaletizacao } from "@/components/regras-paletizacao";

export const Route = createFileRoute("/_authenticated/pedidos")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Pedidos — Portal Comercial WK" }] }),
});

/* ------------------------------ período ------------------------------ */

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ATALHOS: { label: string; periodo: () => [string, string] }[] = [
  {
    label: "Este mês",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h)];
    },
  },
  {
    label: "Mês passado",
    periodo: () => {
      const h = new Date();
      return [
        iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)),
        iso(new Date(h.getFullYear(), h.getMonth(), 0)),
      ];
    },
  },
  {
    label: "Últimos 90 dias",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), h.getMonth(), h.getDate() - 89)), iso(h)];
    },
  },
  {
    label: "Este ano",
    periodo: () => {
      const h = new Date();
      return [iso(new Date(h.getFullYear(), 0, 1)), iso(h)];
    },
  },
];

type Linha = "Granel" | "Gordura" | "Todos";
const daLinha = (p: PedidoLinha, l: Linha) =>
  l === "Todos" || p.categoria === l || p.categoria === "Misto";

/** Quantidades do pedido só dos itens da linha escolhida (granel em t, gordura em unidades). */
interface PedidoTela extends PedidoLinha {
  qPedida: number;
  qFaturada: number;
  qPendente: number;
  porUnidade: string; // "40 CX · 12 BD" (saldo a faturar)
  porUnidadePedida: string;
}
function quantidades(p: PedidoLinha, l: Linha): PedidoTela {
  const itens = p.itens.filter((i) => !i.cancelado && (l === "Todos" || i.categoria === l));
  // granel sempre em toneladas (item em KG é convertido)
  const fator = (i: (typeof itens)[number]) =>
    l === "Granel" && i.unidade.toUpperCase() === "KG" ? 0.001 : 1;
  const soma = (f: (i: (typeof itens)[number]) => number) =>
    itens.reduce((s, i) => s + f(i) * fator(i), 0);
  const agrupa = (f: (i: (typeof itens)[number]) => number) => {
    const m = new Map<string, number>();
    for (const i of itens) m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + f(i));
    return [...m]
      .filter(([, v]) => v > 0)
      .map(([u, v]) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${u}`)
      .join(" · ");
  };
  return {
    ...p,
    qPedida: soma((i) => i.quantidade),
    qFaturada: soma((i) => i.faturada),
    qPendente: soma((i) => i.pendente),
    porUnidade: agrupa((i) => i.pendente),
    porUnidadePedida: agrupa((i) => i.quantidade),
  };
}

type Aba = "todos" | "abertos" | "atrasados" | "faturados" | "cancelados";

/** "GORDURA VEGETAL;PALMA PURIPALMA;BALDE 14,5KG" → "PALMA PURIPALMA · BALDE 14,5KG" */
const resumoCurto = (produto: string) => {
  const p = produto
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);
  return p.length > 1 ? p.slice(1).join(" · ") : produto;
};

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

const tomSituacao = (p: PedidoLinha) =>
  p.situacao === "Cancelado"
    ? "alerta"
    : p.situacao === "Faturado" || p.situacao === "Atendido"
      ? "bom"
      : p.situacao === "Bloqueado"
        ? "alerta"
        : "aviso";

/* ------------------------------ página ------------------------------ */

function Pagina() {
  // período e abas ficam guardados ao trocar de página (e os dados lidos ficam no cache por 1 hora)
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", () =>
    ATALHOS[2]!.periodo(),
  );
  const [rascunho, setRascunho] = useState<[string, string]>(periodo);
  const atualizarAgora = useRef(false);
  const [progresso, setProgresso] = useState("");

  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["pedidos-wk", periodo[0], periodo[1]],
    // um mês por chamada: cada leitura do WK termina antes do limite de tempo do servidor
    queryFn: async ({ queryKey }) => {
      // F5: usa a cópia guardada no navegador se ainda estiver válida
      const ja = await jaNoCache<{ pedidos: PedidoLinha[]; avisos: string[]; lidoEm: string }>(
        queryClient,
        queryKey,
        atualizarAgora.current,
      );
      if (ja) return ja;
      const meses = mesesDoPeriodo(periodo[0], periodo[1]);
      const lista = new Map<string, PedidoLinha>();
      const avisos = new Set<string>();
      const atualizar = atualizarAgora.current;
      atualizarAgora.current = false;
      let lidoEm = "";
      // 2 meses por vez: mais rápido sem sobrecarregar o WK
      const respostas = await emParalelo(
        meses,
        ([a, b]) => listarPedidosWk({ data: { inicio: a, fim: b, atualizar } }),
        2,
        (feitos, total) => setProgresso(total > 1 ? `${feitos} de ${total} meses` : ""),
      );
      for (const r of respostas) {
        for (const x of r.pedidos) lista.set(x.id, x);
        r.avisos.forEach((v) => avisos.add(v));
        if (r.lidoEm > lidoEm) lidoEm = r.lidoEm;
      }
      setProgresso("");
      return { pedidos: [...lista.values()], avisos: [...avisos], lidoEm };
    },
    retry: false,
  });

  const [linha, setLinha] = useEstadoSalvo<Linha>("linha", "Granel");
  const [aba, setAba] = useEstadoSalvo<Aba>("aba", "todos");
  const [situacao, setSituacao] = useState("");
  const [busca, setBusca] = useState("");
  const [regiao, setRegiao] = useState("");
  const [uf, setUf] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [representante, setRepresentante] = useState("");
  const [cliente, setCliente] = useState("");
  // período da data de entrega (filtra os pedidos já lidos pela emissão)
  const [entregaDe, setEntregaDe] = useState("");
  const [entregaAte, setEntregaAte] = useState("");
  const [aberto, setAberto] = useState<PedidoLinha | null>(null);

  const lidos = useMemo(() => q.data?.pedidos ?? [], [q.data]);
  // quantidade reservada nas ordens de carregamento abertas (Supabase)
  const reservas = useQuery({
    queryKey: ["reservas-ordens"],
    queryFn: () => reservasOrdens(),
    staleTime: 60_000,
    retry: false,
  });
  // remessas marcadas no portal (pedido entregue a outro cliente)
  const remessasQ = useQuery({
    queryKey: ["pedidos-remessa"],
    queryFn: () => listarRemessas(),
    staleTime: 60_000,
    retry: false,
  });
  const remessas = useMemo(() => remessasQ.data ?? {}, [remessasQ.data]);
  // cargas com veículo já chamado (saem do mapa)
  const chamadosQ = useQuery({
    queryKey: ["pedidos-chamado"],
    queryFn: () => listarChamados(),
    staleTime: 30_000,
    retry: false,
  });
  const chamados = useMemo(() => chamadosQ.data ?? {}, [chamadosQ.data]);
  // regras de paletização das gorduras (Supabase; padrão enquanto a tabela não existe)
  const regrasQ = useQuery({
    queryKey: ["regras-paletizacao"],
    queryFn: () => listarRegrasPallet(),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const regras = useMemo(() => regrasQ.data?.regras ?? REGRAS_PADRAO, [regrasQ.data]);
  const buscaRegra = useMemo(() => indiceRegras(regras), [regras]);
  const [verRegras, setVerRegras] = useState(false);
  const marcarNoMapa = useCallback(
    async (alvos: AlvoChamado[], marcar: boolean) => {
      if (!alvos.length) return;
      await marcarChamados({ data: { alvos, marcar } });
      await queryClient.invalidateQueries({ queryKey: ["pedidos-chamado"] });
    },
    [queryClient],
  );
  const { access } = useAccess();
  const podeEditarRemessa = Boolean(
    access?.isAdmin ||
    access?.editPages.includes("wk_pedidos") ||
    access?.editPages.includes("wk_ordens"),
  );
  const todos = useMemo(
    () =>
      lidos
        .filter((p) => daLinha(p, linha))
        .map((p) => {
          const t = quantidades(p, linha);
          const itens = p.itens.filter(
            (i) => !i.cancelado && (linha === "Todos" || i.categoria === linha),
          );
          const fator = (u: string) => (linha === "Granel" && u.toUpperCase() === "KG" ? 0.001 : 1);
          const res = (i: (typeof itens)[number]) =>
            reservas.data?.[`${p.id}|${i.item}`]?.quantidade ?? 0;
          const qReservada = itens.reduce((s, i) => s + res(i) * fator(i.unidade), 0);
          const ordensReserva = [
            ...new Set(itens.flatMap((i) => reservas.data?.[`${p.id}|${i.item}`]?.ordens ?? [])),
          ];
          // pallets do saldo a faturar das gorduras (cada produto pela sua regra)
          const pal = resumoPallets(
            itens
              .filter((i) => i.categoria === "Gordura")
              .map((i) => ({
                produtoCodigo: i.produtoCodigo,
                produto: i.produto,
                unidade: i.unidade,
                quantidade: i.pendente,
              })),
            buscaRegra,
          );
          return {
            ...t,
            qReservada,
            qDisponivel: Math.max(0, t.qPendente - qReservada),
            ordensReserva: ordensReserva.map((n) => `#${n}`).join(", "),
            regiao: regiaoDaUf(p.uf),
            pallets: pal.cheios,
            palletsFracao: pal.fracao,
            palletsDetalhe: pal.detalhe.join("\n"),
            sobraPallet: pal.sobras,
            semRegraPallet: pal.semRegra,
          };
        }),
    [lidos, linha, reservas.data, buscaRegra],
  );
  const situacoes = useMemo(
    () => [...new Set(todos.map((p) => p.situacao).filter(Boolean))].sort(),
    [todos],
  );

  const opcoes = useMemo(() => {
    const u = (l: string[]) =>
      [...new Set(l.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return {
      uf: u(todos.filter((p) => !regiao || p.regiao === regiao).map((p) => p.uf)),
      // municípios da UF escolhida (ou de todas)
      municipio: u(todos.filter((p) => !uf || p.uf === uf).map((p) => p.municipio)),
      representante: u(todos.flatMap((p) => p.representante.split(", "))),
      cliente: u(todos.map((p) => p.cliente)),
    };
  }, [todos, uf, regiao]);

  // data de entrega do pedido; sem ela, vale a de algum item dentro do período
  const naEntrega = useCallback(
    (p: PedidoLinha) => {
      if (!entregaDe && !entregaAte) return true;
      const dentro = (d: string | null | undefined) => {
        const x = (d ?? "").slice(0, 10);
        return Boolean(x) && (!entregaDe || x >= entregaDe) && (!entregaAte || x <= entregaAte);
      };
      return p.entrega ? dentro(p.entrega) : p.itens.some((i) => dentro(i.entrega));
    },
    [entregaDe, entregaAte],
  );

  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return todos.filter(
      (p) =>
        (aba === "todos" ||
          (aba === "abertos" && p.aberto) ||
          (aba === "atrasados" && p.diasAtraso !== null) ||
          (aba === "faturados" && (p.situacao === "Faturado" || p.situacao === "Atendido")) ||
          (aba === "cancelados" && p.situacao === "Cancelado")) &&
        (!situacao || p.situacao === situacao) &&
        (!regiao || p.regiao === regiao) &&
        (!uf || p.uf === uf) &&
        (!municipio || p.municipio === municipio) &&
        (!representante || p.representante.split(", ").includes(representante)) &&
        (!cliente || p.cliente === cliente) &&
        naEntrega(p) &&
        (!b ||
          [
            p.numero,
            p.codigo,
            p.cliente,
            p.cnpj,
            p.endereco,
            p.representante,
            p.produtos,
            p.ordemCompra,
            p.observacao,
            remessas[p.id]?.destinatarioNome ?? "",
          ]
            .join(" ")
            .toLowerCase()
            .includes(b)),
    );
  }, [
    todos,
    aba,
    situacao,
    busca,
    regiao,
    uf,
    municipio,
    representante,
    cliente,
    remessas,
    naEntrega,
  ]);

  // mapa: saldo a entregar de todas as linhas, respeitando UF, município, representante, cliente e busca
  const paraMapa = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return lidos
      .filter(
        (p) =>
          p.aberto &&
          p.situacao !== "Cancelado" &&
          (!regiao || regiaoDaUf(p.uf) === regiao) &&
          (!uf || p.uf === uf) &&
          (!municipio || p.municipio === municipio) &&
          (!representante || p.representante.split(", ").includes(representante)) &&
          (!cliente || p.cliente === cliente) &&
          naEntrega(p) &&
          (!b ||
            [
              p.numero,
              p.codigo,
              p.cliente,
              p.cnpj,
              p.endereco,
              p.representante,
              p.produtos,
              p.ordemCompra,
              remessas[p.id]?.destinatarioNome ?? "",
            ]
              .join(" ")
              .toLowerCase()
              .includes(b)),
      )
      .map((p) => {
        // remessa: o ponto de entrega é o cliente que recebe
        const r = remessas[p.id];
        if (!r) return p;
        return {
          ...p,
          cliente: r.destinatarioNome,
          clienteId: r.destinatarioId || `remessa:${r.destinatarioNome}`,
          municipio: r.destinatarioMunicipio || p.municipio,
          uf: r.destinatarioUf || p.uf,
          remessaDe: p.cliente,
        };
      });
  }, [lidos, busca, regiao, uf, municipio, representante, cliente, remessas, naEntrega]);
  const [verMapa, setVerMapa] = useState(false);
  const fecharMapa = useCallback(() => setVerMapa(false), []);

  const validos = filtrados.filter((p) => p.situacao !== "Cancelado");
  const kpi = {
    pedidos: filtrados.length,
    total: validos.reduce((s, p) => s + p.valorTotal, 0),
    faturado: validos.reduce((s, p) => s + p.valorFaturado, 0),
    pendente: validos.reduce((s, p) => s + p.valorPendente, 0),
    abertos: validos.filter((p) => p.aberto).length,
    atrasados: validos.filter((p) => p.diasAtraso !== null).length,
    qPedida: validos.reduce((s, p) => s + p.qPedida, 0),
    qFaturada: validos.reduce((s, p) => s + p.qFaturada, 0),
    qPendente: validos.reduce((s, p) => s + p.qPendente, 0),
    pallets: validos.reduce((s, p) => s + p.pallets, 0),
    comSobra: validos.filter((p) => p.sobraPallet.length).length,
    porUnidade: (() => {
      const m = new Map<string, number>();
      for (const p of validos)
        for (const i of p.itens)
          if (!i.cancelado && (linha === "Todos" || i.categoria === linha))
            m.set(i.unidade || "?", (m.get(i.unidade || "?") ?? 0) + i.pendente);
      return [...m]
        .filter(([, v]) => v > 0)
        .map(([u, v]) => `${n0(v)} ${u}`)
        .join(" · ");
    })(),
  };
  const unidadeQtd = linha === "Granel" ? "t" : "un.";
  const contagem = {
    todos: todos.length,
    abertos: todos.filter((p) => p.aberto).length,
    atrasados: todos.filter((p) => p.diasAtraso !== null).length,
    faturados: todos.filter((p) => p.situacao === "Faturado" || p.situacao === "Atendido").length,
    cancelados: todos.filter((p) => p.situacao === "Cancelado").length,
  };

  // ordenação e página
  const [sort, setSort] = useState("emissao");
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const ordenados = useMemo(() => {
    const k = sort as keyof PedidoTela;
    return [...filtrados].sort((a, b) => {
      const x = a[k] ?? "";
      const y = b[k] ?? "";
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "pt-BR");
      return desc ? -c : c;
    });
  }, [filtrados, sort, desc]);
  const paginaAtual = Math.min(page, Math.max(0, Math.ceil(ordenados.length / pageSize) - 1));
  const rows = ordenados.slice(paginaAtual * pageSize, (paginaAtual + 1) * pageSize);

  const colunas: Coluna[] = [
    { key: "emissao", label: "Emissão", sort: true, render: (r) => dataBR(r["emissao"]) },
    { key: "numero", label: "Pedido", sort: true, className: "font-medium" },
    { key: "entrega", label: "Entrega", sort: true, render: (r) => dataBR(r["entrega"]) },
    {
      key: "situacao",
      label: "Situação",
      sort: true,
      render: (r) => {
        const p = r as unknown as PedidoLinha;
        return (
          <span className="inline-flex flex-wrap items-center gap-1">
            <Selo tom={tomSituacao(p)}>{p.situacao || "—"}</Selo>
            {p.diasAtraso !== null ? <Selo tom="alerta">{p.diasAtraso} d atraso</Selo> : null}
          </span>
        );
      },
    },
    {
      key: "cliente",
      label: "Cliente",
      sort: true,
      className: "min-w-[220px]",
      render: (r) => {
        const p = r as unknown as PedidoLinha;
        const rem = remessas[p.id];
        return (
          <div>
            <div>{p.cliente}</div>
            {rem ? (
              <div className="mt-0.5 text-xs font-medium text-[#B45309]">
                Remessa → {rem.destinatarioNome}
                {rem.destinatarioMunicipio || rem.destinatarioUf ? (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · {[rem.destinatarioMunicipio, rem.destinatarioUf].filter(Boolean).join("/")}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      },
    },
    { key: "municipio", label: "Município", sort: true },
    { key: "uf", label: "UF", sort: true },
    { key: "regiao", label: "Região", sort: true, render: (r) => String(r["regiao"] || "—") },
    { key: "representante", label: "Representante", sort: true },
    ...(linha !== "Todos"
      ? []
      : ([
          {
            key: "categoria",
            label: "Linha",
            sort: true,
            render: (r) => (
              <Selo
                tom={
                  r["categoria"] === "Granel"
                    ? "neutro"
                    : r["categoria"] === "Gordura"
                      ? "aviso"
                      : "neutro"
                }
              >
                {String(r["categoria"] ?? "—")}
              </Selo>
            ),
          },
        ] as Coluna[])),
    { key: "produtos", label: "Produtos", className: "min-w-[200px]" },
    { key: "qtdItens", label: "Itens", sort: true, align: "right" },
    {
      key: "pesoLiquido",
      label: "Peso líq. (kg)",
      sort: true,
      align: "right",
      render: (r) => n0(r["pesoLiquido"]),
    },
    { key: "fretePorConta", label: "Frete" },
    ...(linha === "Todos"
      ? []
      : ([
          {
            key: "qPedida",
            label: `Pedido (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) =>
              linha === "Gordura" ? String(r["porUnidadePedida"] || "—") : n2(r["qPedida"]),
          },
          {
            key: "qFaturada",
            label: `Faturado (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) => (linha === "Gordura" ? n0(r["qFaturada"]) : n2(r["qFaturada"])),
          },
          {
            key: "qPendente",
            label: `A faturar (${unidadeQtd})`,
            sort: true,
            align: "right",
            className: "font-semibold",
            render: (r) =>
              linha === "Gordura" ? String(r["porUnidade"] || "0") : n2(r["qPendente"]),
          },
          {
            key: "qReservada",
            label: `Reservada (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) =>
              Number(r["qReservada"]) ? (
                <span title={`Autorizações ${String(r["ordensReserva"])}`}>
                  {linha === "Gordura" ? n0(r["qReservada"]) : n2(r["qReservada"])}
                </span>
              ) : (
                "—"
              ),
          },
          {
            key: "qDisponivel",
            label: `Disponível (${unidadeQtd})`,
            sort: true,
            align: "right",
            render: (r) => (linha === "Gordura" ? n0(r["qDisponivel"]) : n2(r["qDisponivel"])),
          },
        ] as Coluna[])),
    ...(linha === "Granel"
      ? []
      : ([
          {
            key: "pallets",
            label: "Pallets (a faturar)",
            sort: true,
            align: "right",
            render: (r) => {
              const p = r as unknown as (typeof todos)[number];
              if (!p.palletsFracao && !p.semRegraPallet.length) return "—";
              return (
                <span title={p.palletsDetalhe || undefined} className="font-semibold">
                  {n0(p.pallets)}
                </span>
              );
            },
          },
          {
            key: "sobraPallet",
            label: "Sobra (não fecha pallet)",
            className: "min-w-[220px]",
            render: (r) => {
              const p = r as unknown as (typeof todos)[number];
              if (!p.sobraPallet.length && !p.semRegraPallet.length) return "—";
              return (
                <div className="space-y-0.5 text-xs">
                  {p.sobraPallet.map((s) => (
                    <div key={s.produto} title={`${s.produto} · ${s.porPallet} por pallet`}>
                      <span className="font-medium text-[#B45309]">Não fecha pallet:</span>{" "}
                      {n0(s.sobra)} {s.unidade} · faltam {n0(s.faltam)}
                      <span className="text-muted-foreground"> ({resumoCurto(s.produto)})</span>
                    </div>
                  ))}
                  {p.semRegraPallet.map((s) => (
                    <div key={s} className="text-muted-foreground" title={s}>
                      Sem regra de paletização: {resumoCurto(s)}
                    </div>
                  ))}
                </div>
              );
            },
          },
        ] as Coluna[])),
    {
      key: "valorTotal",
      label: "Valor total",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorTotal"]),
    },
    {
      key: "valorFaturado",
      label: "Faturado",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorFaturado"]),
    },
    {
      key: "valorPendente",
      label: "A faturar",
      sort: true,
      align: "right",
      render: (r) => brl2(r["valorPendente"]),
    },
  ];

  function exportarCsv() {
    const cab = [
      "Pedido",
      "Código",
      "Emissão",
      "Entrega",
      "Situação",
      "Dias de atraso",
      "Cliente",
      "CNPJ/CPF",
      "Município",
      "UF",
      "Região",
      "Remessa para",
      "Representante",
      "Ordem de compra",
      "Item",
      "Linha",
      "Código produto",
      "Produto",
      "Unidade",
      "Qtd pedida",
      "Qtd faturada",
      "Qtd pendente",
      "Vlr unitário",
      "Vlr total item",
      "Vlr a faturar",
      "Situação item",
      "Qtd/pallet",
      "Pallets (pendente)",
      "Sobra (não fecha pallet)",
      "Faltam p/ fechar pallet",
    ];
    const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
    const linhas = ordenados.flatMap((p) =>
      (p.itens.filter((i) => linha === "Todos" || i.categoria === linha).length
        ? p.itens.filter((i) => linha === "Todos" || i.categoria === linha)
        : [null]
      ).map((i) => [
        p.numero,
        p.codigo,
        dataBR(p.emissao),
        dataBR(p.entrega),
        p.situacao,
        p.diasAtraso ?? "",
        p.cliente,
        p.cnpj,
        p.municipio,
        p.uf,
        p.regiao,
        remessas[p.id]
          ? `${remessas[p.id]!.destinatarioNome} (${[remessas[p.id]!.destinatarioMunicipio, remessas[p.id]!.destinatarioUf].filter(Boolean).join("/")})`
          : "",
        p.representante,
        p.ordemCompra,
        i?.item ?? "",
        i?.categoria ?? p.categoria,
        i?.produtoCodigo ?? "",
        i?.produto ?? "",
        i?.unidade ?? "",
        i ? num(i.quantidade) : "",
        i ? num(i.faturada) : "",
        i ? num(i.pendente) : "",
        i ? num(i.valorUnitario) : "",
        i ? num(i.valorTotal) : "",
        i ? num(i.valorPendente) : "",
        i?.situacao ?? "",
        ...(() => {
          const rg =
            i && i.categoria === "Gordura" ? buscaRegra(i.produtoCodigo, i.produto) : undefined;
          if (!i || !rg) return ["", "", "", ""];
          const pl = paletizar(i.pendente, rg.qtdPallet);
          return [
            rg.qtdPallet,
            pl.cheios,
            pl.sobra ? num(pl.sobra) : "",
            pl.sobra ? num(pl.faltam) : "",
          ];
        })(),
      ]),
    );
    const csv = [cab, ...linhas]
      .map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `pedidos-wk_${linha.toLowerCase()}_${periodo[0]}_${periodo[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const erro = q.error instanceof Error ? q.error.message : q.error ? String(q.error) : "";
  const carregandoKpi = q.isLoading ? "…" : null;

  return (
    <PageGuard page="wk_pedidos">
      <div className="space-y-4">
        <PageHeader
          title="Pedidos"
          subtitle="Pedidos de venda do WK Radar: saldos, entregas, paletização e mapa"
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
          title="Período"
          subtitle="Pela data de emissão do pedido (até 12 meses por consulta)"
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
            Não foi possível ler os pedidos do WK: {erro}
          </div>
        ) : null}
        {access?.isAdmin && q.data?.avisos.length ? (
          <AvisoTecnico titulo="Algumas rotas de cadastro do WK estão sem permissão (só administradores veem este aviso)">
            O usuário de sistema do WK ainda não tem permissão nestas rotas de cadastro, por isso
            alguns nomes aparecem como código (o nome do cliente vem do histórico das notas):{" "}
            <span className="font-mono">{q.data.avisos.join(", ")}</span>
          </AvisoTecnico>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Abas<Linha>
            abas={(["Granel", "Gordura", "Todos"] as Linha[]).map((l) => ({
              key: l,
              label: `${l === "Todos" ? "Granel + Gordura" : l} (${lidos.filter((p) => daLinha(p, l)).length})`,
            }))}
            valor={linha}
            onChange={(l) => {
              setLinha(l);
              setPage(0);
              setAberto(null);
              setSort("emissao");
            }}
          />
          <Button variant="outline" className="ml-auto gap-2" onClick={() => setVerRegras(true)}>
            <Layers className="h-4 w-4" />
            Regras de paletização
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            disabled={q.isLoading}
            onClick={() => setVerMapa(true)}
          >
            <MapIcon className="h-4 w-4" />
            Ver entregas no mapa
            {paraMapa.length ? (
              <span className="rounded-full bg-muted px-1.5 text-xs">{paraMapa.length}</span>
            ) : null}
          </Button>
        </div>
        {verMapa ? (
          <MapaCargas
            pedidos={paraMapa}
            linhaInicial={linha === "Todos" ? "Ambos" : linha}
            onFechar={fecharMapa}
            chamados={chamados}
            podeMarcar={podeEditarRemessa || Boolean(access?.editPages.includes("wk_programacao"))}
            onMarcar={marcarNoMapa}
            regras={regras}
          />
        ) : null}
        <RegrasPaletizacao
          aberto={verRegras}
          onFechar={() => setVerRegras(false)}
          regras={regras}
          origem={regrasQ.data?.origem ?? "padrao"}
          podeEditar={podeEditarRemessa}
          erroLeitura={
            regrasQ.error instanceof Error
              ? regrasQ.error.message
              : regrasQ.error
                ? String(regrasQ.error)
                : undefined
          }
        />

        <KpiGrid>
          <Kpi label="Pedidos" value={carregandoKpi ?? n0(kpi.pedidos)} hint="no filtro" />
          <Kpi
            label="Valor dos pedidos"
            value={carregandoKpi ?? brlCurto(kpi.total)}
            hint={`a faturar ${brlCurto(kpi.pendente)}`}
          />
          {linha === "Todos" ? (
            <>
              <Kpi label="Já faturado" value={carregandoKpi ?? brlCurto(kpi.faturado)} tone="bom" />
              <Kpi label="A faturar" value={carregandoKpi ?? brlCurto(kpi.pendente)} />
            </>
          ) : (
            <>
              <Kpi
                label={linha === "Granel" ? "Toneladas pedidas" : "Unidades pedidas"}
                value={carregandoKpi ?? n0(kpi.qPedida)}
                hint={linha === "Granel" ? "t" : "caixas + baldes + unidades"}
              />
              <Kpi
                label={linha === "Granel" ? "Toneladas a faturar" : "Unidades a faturar"}
                value={carregandoKpi ?? n0(kpi.qPendente)}
                tone="bom"
                hint={
                  linha === "Gordura"
                    ? `${kpi.porUnidade || "—"} · ${n0(kpi.pallets)} pallets fechados${kpi.comSobra ? ` · ${kpi.comSobra} pedido(s) com sobra` : ""}`
                    : `faturado ${n0(kpi.qFaturada)} t`
                }
              />
            </>
          )}
          <Kpi
            label="Em aberto"
            value={carregandoKpi ?? n0(kpi.abertos)}
            hint="pedidos com saldo"
          />
          <Kpi
            label="Atrasados"
            value={carregandoKpi ?? n0(kpi.atrasados)}
            tone={kpi.atrasados ? "alerta" : "default"}
            hint="entrega vencida com saldo"
          />
        </KpiGrid>

        <Painel title="Pedidos" subtitle="Clique em um pedido para ver os itens">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Abas<Aba>
              abas={[
                { key: "todos", label: `Todos (${contagem.todos})` },
                { key: "abertos", label: `Em aberto (${contagem.abertos})` },
                { key: "atrasados", label: `Atrasados (${contagem.atrasados})` },
                { key: "faturados", label: `Faturados (${contagem.faturados})` },
                { key: "cancelados", label: `Cancelados (${contagem.cancelados})` },
              ]}
              valor={aba}
              onChange={(k) => {
                setAba(k);
                setPage(0);
              }}
            />
            <Input
              className="min-w-[240px] flex-1"
              placeholder="Buscar pedido, cliente, produto, representante, OC…"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setPage(0);
              }}
            />
            <select
              className={SELECT}
              value={situacao}
              onChange={(e) => {
                setSituacao(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Todas as situações</option>
              {situacoes.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={regiao}
              onChange={(e) => {
                setRegiao(e.target.value);
                if (e.target.value && uf && regiaoDaUf(uf) !== e.target.value) {
                  setUf("");
                  setMunicipio("");
                }
                setPage(0);
              }}
            >
              <option value="">Todas as regiões</option>
              {REGIOES.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={SELECT}
              value={uf}
              onChange={(e) => {
                setUf(e.target.value);
                setMunicipio("");
                setPage(0);
              }}
            >
              <option value="">Todas as UFs</option>
              {opcoes.uf.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[220px]`}
              value={municipio}
              onChange={(e) => {
                setMunicipio(e.target.value);
                setPage(0);
              }}
            >
              <option value="">
                {uf ? `Todos os municípios de ${uf}` : "Todos os municípios"}
              </option>
              {opcoes.municipio.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[240px]`}
              value={representante}
              onChange={(e) => {
                setRepresentante(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Todos os representantes</option>
              {opcoes.representante.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className={`${SELECT} max-w-[260px]`}
              value={cliente}
              onChange={(e) => {
                setCliente(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Todos os clientes</option>
              {opcoes.cliente.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <label
              className="flex items-center gap-1 text-xs text-muted-foreground"
              title="Data de entrega do pedido (dentro do período de emissão buscado acima)"
            >
              Entrega de
              <Input
                type="date"
                className="h-9 w-36"
                value={entregaDe}
                max={entregaAte || undefined}
                onChange={(e) => {
                  setEntregaDe(e.target.value);
                  setPage(0);
                }}
              />
              até
              <Input
                type="date"
                className="h-9 w-36"
                value={entregaAte}
                min={entregaDe || undefined}
                onChange={(e) => {
                  setEntregaAte(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            {regiao ||
            uf ||
            municipio ||
            representante ||
            cliente ||
            situacao ||
            busca ||
            entregaDe ||
            entregaAte ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setRegiao("");
                  setUf("");
                  setMunicipio("");
                  setRepresentante("");
                  setCliente("");
                  setSituacao("");
                  setBusca("");
                  setEntregaDe("");
                  setEntregaAte("");
                  setPage(0);
                }}
              >
                Limpar
              </Button>
            ) : null}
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
            onSort={(k) => {
              if (k === sort) setDesc((d) => !d);
              else {
                setSort(k);
                setDesc(true);
              }
              setPage(0);
            }}
            onRow={(r) => setAberto(r as unknown as PedidoLinha)}
            carregando={q.isLoading}
            progresso={progresso ? `Lendo ${progresso}` : ""}
            vazio={erro ? "Sem dados." : "Nenhum pedido no período."}
          />
        </Painel>

        <DetalhePedido
          p={aberto}
          reservas={reservas.data ?? {}}
          remessa={aberto ? remessas[aberto.id] : undefined}
          podeEditarRemessa={podeEditarRemessa}
          onFechar={() => setAberto(null)}
        />
      </div>
    </PageGuard>
  );
}

function DetalhePedido({
  p,
  reservas,
  remessa,
  podeEditarRemessa,
  onFechar,
}: {
  p: PedidoLinha | null;
  reservas: Record<string, { quantidade: number; ordens: number[] }>;
  remessa: Remessa | undefined;
  podeEditarRemessa: boolean;
  onFechar: () => void;
}) {
  if (!p) return <DetalheWk tipo="pedido" id={null} titulo="" onFechar={onFechar} />;
  return (
    <DetalheWk
      tipo="pedido"
      id={p.id}
      titulo={`Pedido ${p.numero}`}
      subtitulo={`${p.cliente || "Cliente " + p.clienteId} · emitido em ${dataBR(p.emissao)} · entrega ${dataBR(p.entrega)}`}
      onFechar={onFechar}
      resumo={
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <CampoDetalhe label="Situação">
            <Selo tom={tomSituacao(p)}>{p.situacao}</Selo>
            {p.diasAtraso !== null ? ` · ${p.diasAtraso} dias de atraso` : ""}
          </CampoDetalhe>
          <CampoDetalhe label="Cliente">
            {[p.cliente, p.uf].filter(Boolean).join(" · ")}
          </CampoDetalhe>
          <CampoDetalhe label="CNPJ/CPF">{p.cnpj}</CampoDetalhe>
          <div className="col-span-2 sm:col-span-4">
            <RemessaDoPedido p={p} remessa={remessa} podeEditar={podeEditarRemessa} />
          </div>
          <div className="col-span-2 sm:col-span-4">
            <CampoDetalhe label="Endereço">
              {p.endereco}
              {p.telefone ? ` · Tel. ${p.telefone}` : ""}
            </CampoDetalhe>
          </div>
          <CampoDetalhe label="Representante">{p.representante}</CampoDetalhe>
          <CampoDetalhe label="Ordem de compra">{p.ordemCompra}</CampoDetalhe>
          <CampoDetalhe label="Valor do pedido">{brl2(p.valorTotal)}</CampoDetalhe>
          <CampoDetalhe label="Faturado">{brl2(p.valorFaturado)}</CampoDetalhe>
          <CampoDetalhe label="A faturar">{brl2(p.valorPendente)}</CampoDetalhe>
          <div className="col-span-2 sm:col-span-4">
            <NotasDoPedido p={p} />
          </div>
        </div>
      }
      itens={
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-xs">
            <thead className="bg-secondary/60">
              <tr className="text-left">
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Un.</th>
                <th className="px-3 py-2 text-right">Pedida</th>
                <th className="px-3 py-2 text-right">Faturada</th>
                <th className="px-3 py-2 text-right">Pendente</th>
                <th className="px-3 py-2 text-right">Reservada</th>
                <th className="px-3 py-2 text-right">Disponível</th>
                <th className="px-3 py-2 text-right">Vlr unit.</th>
                <th className="px-3 py-2 text-right">Vlr total</th>
                <th className="px-3 py-2 text-right">A faturar</th>
                <th className="px-3 py-2">Situação</th>
              </tr>
            </thead>
            <tbody>
              {p.itens.map((i) => (
                <tr
                  key={i.item}
                  className={
                    "border-t " + (i.cancelado ? "text-muted-foreground line-through" : "")
                  }
                >
                  <td className="px-3 py-2">{i.item}</td>
                  <td className="px-3 py-2">
                    {i.produto}
                    {i.produtoCodigo ? (
                      <span className="ml-1 text-muted-foreground">({i.produtoCodigo})</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">{i.unidade || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.quantidade)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.faturada)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n2(i.pendente)}</td>
                  <td
                    className="px-3 py-2 text-right tabular-nums"
                    title={
                      reservas[`${p.id}|${i.item}`]
                        ? `Autorizações ${reservas[`${p.id}|${i.item}`]!.ordens.map((n) => `#${n}`).join(", ")}`
                        : ""
                    }
                  >
                    {reservas[`${p.id}|${i.item}`]
                      ? n2(reservas[`${p.id}|${i.item}`]!.quantidade)
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {n2(Math.max(0, i.pendente - (reservas[`${p.id}|${i.item}`]?.quantidade ?? 0)))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorUnitario)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorTotal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl2(i.valorPendente)}</td>
                  <td className="px-3 py-2">{i.cancelado ? "Cancelado" : i.situacao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  );
}

/** Notas fiscais emitidas com este pedido (procuradas do mês da emissão até hoje). */
function NotasDoPedido({ p }: { p: PedidoLinha }) {
  const [progresso, setProgresso] = useState("");
  const temFaturamento = p.valorFaturado > 0 || /fatur|atend/i.test(p.situacao);
  const q = useQuery({
    queryKey: ["notas-do-pedido", p.numero],
    enabled: temFaturamento && Boolean(p.emissao),
    retry: false,
    queryFn: async () => {
      const hoje = new Date();
      const h = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
      const meses = mesesDoPeriodo(`${p.emissao!.slice(0, 7)}-01`, h).slice(0, 7);
      const out: NotaDoPedido[] = [];
      for (const [i, [a, b]] of meses.entries()) {
        setProgresso(`mês ${i + 1} de ${meses.length}`);
        out.push(...(await notasDoPedidoWk({ data: { numero: p.numero, inicio: a, fim: b } })));
      }
      setProgresso("");
      return out.sort((x, y) => (x.data ?? "").localeCompare(y.data ?? ""));
    },
  });
  const notas = q.data ?? [];
  const validas = notas.filter((n) => !n.cancelada && n.tipo === "Saída");
  return (
    <div className="rounded-xl border">
      <div className="flex items-center justify-between bg-secondary/60 px-3 py-2 text-xs font-semibold">
        <span>Notas fiscais deste pedido</span>
        {validas.length ? (
          <span className="tabular-nums">
            {validas.length} NF · {n2(validas.reduce((s, n) => s + n.pesoLiquido, 0) / 1000)} t ·{" "}
            {brl2(validas.reduce((s, n) => s + n.valorTotal, 0))}
          </span>
        ) : null}
      </div>
      {!temFaturamento ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Pedido ainda sem faturamento.</p>
      ) : q.isLoading ? (
        <Carregando
          compacto
          mensagem="Procurando as notas no WK…"
          {...(progresso ? { detalhe: progresso } : {})}
        />
      ) : q.error ? (
        <p className="px-3 py-2 text-xs text-[#B3261E]">
          Não foi possível ler as notas: {q.error instanceof Error ? q.error.message : ""}
        </p>
      ) : !notas.length ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          Nenhuma nota encontrada com este pedido.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-3 py-1.5">NF</th>
                <th className="px-3 py-1.5">Emissão</th>
                <th className="px-3 py-1.5">Situação</th>
                <th className="px-3 py-1.5">CFOP</th>
                <th className="px-3 py-1.5">Produtos</th>
                <th className="px-3 py-1.5 text-right">Peso líq. (kg)</th>
                <th className="px-3 py-1.5 text-right">Valor</th>
                <th className="px-3 py-1.5">DANFE</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((n) => (
                <tr
                  key={n.id}
                  className={
                    "border-t " + (n.cancelada ? "text-muted-foreground line-through" : "")
                  }
                >
                  <td className="px-3 py-1.5 font-medium">
                    {n.nf ?? "—"}
                    {n.serie ? <span className="text-muted-foreground"> /{n.serie}</span> : null}
                  </td>
                  <td className="px-3 py-1.5">{dataBR(n.data)}</td>
                  <td className="px-3 py-1.5">
                    <Selo
                      tom={n.cancelada ? "alerta" : n.situacao === "Autorizada" ? "bom" : "aviso"}
                    >
                      {n.situacao}
                    </Selo>
                    {n.tipo !== "Saída" ? ` · ${n.tipo}` : ""}
                  </td>
                  <td className="px-3 py-1.5">{n.cfop}</td>
                  <td className="px-3 py-1.5">
                    {n.itens
                      .map(
                        (i) =>
                          `${i.produto} (${n2(i.quantidade)}${i.unidade ? " " + i.unidade : ""})`,
                      )
                      .join("; ")}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{n0(n.pesoLiquido)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{brl2(n.valorTotal)}</td>
                  <td className="px-3 py-1.5">
                    {!n.cancelada ? <ArquivoNfLink id={n.id} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ remessa ------------------------------ */

/** Pedido entregue para outro cliente: mostra e permite marcar quem recebe (só no Supabase). */
function RemessaDoPedido({
  p,
  remessa,
  podeEditar,
}: {
  p: PedidoLinha;
  remessa: Remessa | undefined;
  podeEditar: boolean;
}) {
  const queryClient = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({
    destinatarioId: "",
    destinatarioNome: "",
    destinatarioCnpj: "",
    destinatarioMunicipio: "",
    destinatarioUf: "",
    observacao: "",
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const clientes = useQuery({
    queryKey: ["clientes-destino"],
    queryFn: () => clientesDestino(),
    enabled: editando,
    staleTime: 3_600_000,
  });
  const lista = clientes.data ?? [];
  const rotulo = (c: ClienteDestino) =>
    `${c.nome} — ${[c.municipio, c.uf].filter(Boolean).join("/")}${c.cnpj ? ` — ${c.cnpj}` : ""}`;

  function abrir() {
    setErro("");
    setForm({
      destinatarioId: remessa?.destinatarioId ?? "",
      destinatarioNome: remessa?.destinatarioNome ?? "",
      destinatarioCnpj: remessa?.destinatarioCnpj ?? "",
      destinatarioMunicipio: remessa?.destinatarioMunicipio ?? "",
      destinatarioUf: remessa?.destinatarioUf ?? "",
      observacao: remessa?.observacao ?? "",
    });
    setEditando(true);
  }

  function escolher(texto: string) {
    const c = lista.find((x) => rotulo(x) === texto);
    if (c)
      setForm((f) => ({
        ...f,
        destinatarioId: c.id,
        destinatarioNome: c.nome,
        destinatarioCnpj: c.cnpj,
        destinatarioMunicipio: c.municipio,
        destinatarioUf: c.uf,
      }));
    else setForm((f) => ({ ...f, destinatarioId: "", destinatarioNome: texto }));
  }

  async function gravar(remover = false) {
    setSalvando(true);
    setErro("");
    try {
      await salvarRemessa({
        data: {
          remover,
          pedidoId: p.id,
          pedidoNumero: p.numero,
          clientePedido: p.cliente,
          ...form,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["pedidos-remessa"] });
      setEditando(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  if (!editando)
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">Remessa</span>
        {remessa ? (
          <span>
            <b className="text-[#B45309]">→ {remessa.destinatarioNome}</b>
            <span className="text-muted-foreground">
              {[remessa.destinatarioMunicipio, remessa.destinatarioUf].filter(Boolean).length
                ? ` · ${[remessa.destinatarioMunicipio, remessa.destinatarioUf].filter(Boolean).join("/")}`
                : ""}
              {remessa.destinatarioCnpj ? ` · ${remessa.destinatarioCnpj}` : ""}
              {remessa.observacao ? ` · ${remessa.observacao}` : ""}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground">entregue para o próprio cliente do pedido</span>
        )}
        {podeEditar ? (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={abrir}>
            {remessa ? "Alterar" : "Marcar remessa para outro cliente"}
          </Button>
        ) : null}
      </div>
    );

  return (
    <div className="space-y-2 rounded-lg border bg-secondary/30 p-3 text-sm">
      <div className="font-medium">Remessa — quem vai receber a carga do pedido {p.numero}?</div>
      <label className="block text-xs text-muted-foreground">
        Cliente que recebe (busque no cadastro do WK ou digite o nome)
        <Input
          className="mt-1"
          list={`clientes-destino-${p.id}`}
          placeholder={clientes.isLoading ? "Carregando clientes…" : "Nome, cidade ou CNPJ"}
          value={
            form.destinatarioId
              ? rotulo({
                  id: form.destinatarioId,
                  nome: form.destinatarioNome,
                  cnpj: form.destinatarioCnpj,
                  municipio: form.destinatarioMunicipio,
                  uf: form.destinatarioUf,
                })
              : form.destinatarioNome
          }
          onChange={(e) => escolher(e.target.value)}
        />
        <datalist id={`clientes-destino-${p.id}`}>
          {lista.map((c) => (
            <option key={c.id} value={rotulo(c)} />
          ))}
        </datalist>
      </label>
      <div className="grid grid-cols-[1fr_80px_1fr] gap-2">
        <label className="text-xs text-muted-foreground">
          Município
          <Input
            className="mt-1"
            value={form.destinatarioMunicipio}
            onChange={(e) => setForm((f) => ({ ...f, destinatarioMunicipio: e.target.value }))}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          UF
          <Input
            className="mt-1 uppercase"
            maxLength={2}
            value={form.destinatarioUf}
            onChange={(e) =>
              setForm((f) => ({ ...f, destinatarioUf: e.target.value.toUpperCase() }))
            }
          />
        </label>
        <label className="text-xs text-muted-foreground">
          CNPJ/CPF
          <Input
            className="mt-1"
            value={form.destinatarioCnpj}
            onChange={(e) => setForm((f) => ({ ...f, destinatarioCnpj: e.target.value }))}
          />
        </label>
      </div>
      <label className="block text-xs text-muted-foreground">
        Observação (opcional)
        <Input
          className="mt-1"
          value={form.observacao}
          onChange={(e) => setForm((f) => ({ ...f, observacao: e.target.value }))}
        />
      </label>
      {erro ? <div className="text-xs text-[#B3261E]">{erro}</div> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={salvando || !form.destinatarioNome.trim()}
          onClick={() => gravar()}
        >
          {salvando ? "Salvando…" : "Salvar remessa"}
        </Button>
        {remessa ? (
          <Button size="sm" variant="ghost" disabled={salvando} onClick={() => gravar(true)}>
            Tirar remessa
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={salvando} onClick={() => setEditando(false)}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
