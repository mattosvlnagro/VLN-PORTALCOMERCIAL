/**
 * Peças comuns das páginas no formato do Power BI: cabeçalho, filtros,
 * cartões de indicador, gráficos e tabela paginada.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Inbox,
  RefreshCw,
} from "lucide-react";
import { FiltersBar, type FilterDef } from "@/components/filters-bar";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
/** Filtros aplicados (chave → valor), enviados às funções do servidor. */
export type Filtros = Record<string, string>;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-03" → "mar/26" */
function mesCurto(m: string) {
  const [a, mm] = m.split("-");
  const i = Number(mm) - 1;
  return i >= 0 && i < 12 ? `${MESES[i]}/${String(a).slice(2)}` : m;
}

/* ---------------------------- cores (validadas) ---------------------------- */
// Paleta checada com o validador de cores (CVD/contraste): verde = receita,
// âmbar = devolução. Âmbar tem contraste baixo → sempre com legenda e tooltip.
export const COR = { verde: "#1F6B35", ambar: "#E8A33D", grade: "#E3EBDF", eixo: "#5B6B60" };

/* ------------------------------- formatação ------------------------------- */

export const brl0 = (v: unknown) =>
  v == null || Number.isNaN(Number(v))
    ? "—"
    : Number(v).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
        maximumFractionDigits: 0,
      });

export const brl2 = (v: unknown) =>
  v == null || Number.isNaN(Number(v))
    ? "—"
    : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const brlCurto = (v: unknown) => {
  const n = Number(v ?? 0);
  const a = Math.abs(n);
  if (a >= 1e9) return `R$ ${(n / 1e9).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} Bi`;
  if (a >= 1e6) return `R$ ${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} Mi`;
  if (a >= 1e3) return `R$ ${(n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return `R$ ${n.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
};

export const n0 = (v: unknown) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
export const n1 = (v: unknown) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const n2 = (v: unknown) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const pct = (v: unknown, d = 1) =>
  v == null
    ? "—"
    : `${(Number(v) * 100).toLocaleString("pt-BR", { maximumFractionDigits: d, minimumFractionDigits: d })}%`;
export const dataBR = (v: unknown) => {
  if (!v) return "—";
  const s = String(v);
  const [y, m, d] = s.slice(0, 10).split("-");
  return d ? `${d}/${m}/${y}` : s;
};

/* --------------------------------- layout --------------------------------- */

export function PageHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-1">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-[26px] text-foreground">
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
    </div>
  );
}

export function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "alerta" | "bom";
}) {
  return (
    <div
      className={
        "relative overflow-hidden rounded-xl border bg-card px-4 py-3.5 shadow-[0_1px_2px_rgba(16,32,21,0.04)] " +
        "before:absolute before:inset-y-0 before:left-0 before:w-[3px] " +
        (tone === "alerta"
          ? "before:bg-[#D2453A]"
          : tone === "bom"
            ? "before:bg-[#2E8B4A]"
            : "before:bg-transparent")
      }
    >
      <div className="truncate text-xs font-medium text-muted-foreground" title={label}>
        {label}
      </div>
      {value === "…" || value === "..." ? (
        <div className="wk-esqueleto mt-2 h-6 w-24" aria-label="carregando" />
      ) : (
        <div
          className={
            "mt-1 truncate text-[22px] font-semibold leading-tight tracking-tight tabular-nums " +
            (tone === "alerta"
              ? "text-[#B3261E]"
              : tone === "bom"
                ? "text-[#1F6B35]"
                : "text-foreground")
          }
        >
          {value}
        </div>
      )}
      {hint ? (
        <div className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{hint}</div>
      ) : null}
    </div>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  // colunas automáticas: os cartões sempre preenchem a linha (sem "sobra" na última)
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
      {children}
    </div>
  );
}

export function Painel({
  title,
  subtitle,
  children,
  className,
  right,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  right?: ReactNode;
}) {
  return (
    <section
      className={
        "rounded-xl border bg-card p-4 shadow-[0_1px_2px_rgba(16,32,21,0.04)] sm:p-5 " +
        (className ?? "")
      }
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-8 text-sm text-muted-foreground">
      <Inbox className="h-6 w-6 opacity-50" />
      {children}
    </div>
  );
}

/** Animação de carregamento: caminhão-tanque rodando pela estrada entre palmeiras. */
export function Carregando({
  mensagem = "Lendo os dados do WK…",
  detalhe,
  compacto,
}: {
  mensagem?: string;
  detalhe?: string;
  compacto?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={"flex flex-col items-center " + (compacto ? "py-2" : "py-10")}
    >
      <svg
        viewBox="0 0 300 74"
        className={compacto ? "h-12 w-full max-w-[260px]" : "h-20 w-full max-w-[340px]"}
        aria-hidden="true"
      >
        {/* palmeiras ao fundo */}
        {[30, 150, 262].map((x, i) => (
          <g key={x} opacity={0.35 + i * 0.1}>
            <rect x={x - 1.5} y={26} width={3} height={32} rx={1.5} fill="#8A6A3B" />
            <g className="wk-folha" style={{ animationDelay: `${i * 0.5}s` }}>
              {[-62, -28, 0, 28, 62].map((a) => (
                <ellipse
                  key={a}
                  cx={x}
                  cy={18}
                  rx={3.2}
                  ry={11}
                  fill="#2E8B4A"
                  transform={`rotate(${a} ${x} 27)`}
                />
              ))}
            </g>
          </g>
        ))}
        {/* estrada */}
        <line x1={0} y1={64} x2={300} y2={64} stroke="#C9D3CC" strokeWidth={3} />
        <line
          className="wk-estrada"
          x1={0}
          y1={70}
          x2={300}
          y2={70}
          stroke="#C9D3CC"
          strokeWidth={2}
          strokeDasharray="14 14"
        />
        {/* caminhão-tanque */}
        <g className="wk-caminhao">
          <g className="wk-balanco">
            <rect x={0} y={36} width={46} height={18} rx={8} fill="#E8A33D" />
            <rect x={4} y={41} width={38} height={3} rx={1.5} fill="#F5C77A" />
            <rect x={47} y={50} width={4} height={4} fill="#5B6B60" />
            <path d="M51 40 h10 l8 8 v8 h-18 z" fill="#1F6B35" />
            <path d="M55 42 h5 l5 5 h-10 z" fill="#CFE8D6" />
            <rect x={-2} y={53} width={72} height={3} rx={1.5} fill="#33433A" />
          </g>
          {[10, 24, 60].map((cx) => (
            <g key={cx} className="wk-roda">
              <circle cx={cx} cy={59} r={5} fill="#2A2F2C" />
              <rect x={cx - 0.8} y={55} width={1.6} height={8} fill="#9AA39D" />
            </g>
          ))}
        </g>
      </svg>
      <div className="relative mt-2 h-1 w-48 overflow-hidden rounded-full bg-secondary">
        <div className="wk-barra absolute top-0 h-full w-1/3 rounded-full bg-[#1F6B35]" />
      </div>
      <p className="mt-2 text-sm font-medium text-foreground">{mensagem}</p>
      {detalhe ? <p className="text-xs text-muted-foreground">{detalhe}</p> : null}
    </div>
  );
}

/* --------------------------------- filtros --------------------------------- */

export type Opcoes = Record<string, (string | number)[]>;

const items = (arr: (string | number)[] | undefined) =>
  (arr ?? []).map((v) => ({ value: String(v), label: String(v) }));

export interface FiltroDef {
  key: string;
  label: string;
  /** chave em opcoes_filtros; sem fonte = campo de texto */
  fonte?: string;
  /** lista fixa (vira um select) */
  opcoes?: string[];
  tipo?: "texto" | "data";
  /** lista pesquisável que aceita vários valores (enviados separados por |) */
  multiplo?: boolean;
}

/**
 * Barra de filtros: Ano (padrão = ano mais recente com venda), De/Até e
 * listas pesquisáveis. Devolve os filtros já aplicados (de/até resolvidos).
 */
export function useFiltrosPainel(defs: FiltroDef[], opts?: { semAno?: boolean; opcoes?: Opcoes }) {
  const opcoes = opts?.opcoes;
  const anoAtual = new Date().getFullYear();
  const anos = (opcoes?.["anos"] ?? [anoAtual, anoAtual - 1, anoAtual - 2]).map(String);
  const anoPadrao = opts?.semAno ? "" : (anos[0] ?? "");
  const padrao: Record<string, string> = anoPadrao ? { ano: anoPadrao } : {};
  const [editando, setEditando] = useEstadoSalvo<Record<string, string> | null>(
    "filtros-editando",
    null,
  );
  const [applied, setApplied] = useEstadoSalvo<Record<string, string> | null>("filtros", null);
  const values = editando ?? applied ?? padrao;
  const efetivo = applied ?? padrao;

  const filterDefs: FilterDef[] = useMemo(() => {
    const d: FilterDef[] = [];
    if (!opts?.semAno) d.push({ key: "ano", label: "Ano", type: "select", options: anos });
    d.push({ key: "from", label: "De", type: "date" }, { key: "to", label: "Até", type: "date" });
    for (const f of defs) {
      if (f.opcoes) d.push({ key: f.key, label: f.label, type: "select", options: f.opcoes });
      else if (f.fonte)
        d.push({
          key: f.key,
          label: f.label,
          type: "combo",
          items: items(opcoes?.[f.fonte]),
          ...(f.multiplo ? { multiple: true } : {}),
        });
      else d.push({ key: f.key, label: f.label, type: f.tipo === "data" ? "date" : "text" });
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defs, opcoes, anos.join(","), opts?.semAno]);

  const filtros: Filtros = useMemo(() => {
    const f: Filtros = { ...efetivo };
    const ano = f["ano"];
    delete f["ano"];
    if (ano && !f["from"] && !f["to"]) {
      f["from"] = `${ano}-01-01`;
      f["to"] = `${ano}-12-31`;
    }
    return f;
  }, [efetivo]);

  const barra = (
    <FiltersBar
      defs={filterDefs}
      values={values}
      onChange={(k, v) => setEditando({ ...values, [k]: v })}
      onSearch={() => {
        setApplied(values);
        setEditando(null);
      }}
      onClear={() => {
        setApplied({});
        setEditando(null);
      }}
    />
  );

  const resumo =
    filtros["from"] || filtros["to"]
      ? `${dataBR(filtros["from"]) === "—" ? "início" : dataBR(filtros["from"])} a ${dataBR(filtros["to"]) === "—" ? "hoje" : dataBR(filtros["to"])}`
      : "todo o período";

  return { filtros, barra, resumo };
}

/* -------------------------------- gráficos -------------------------------- */

type Linha = Record<string, unknown>;

function TooltipBox({ title, rows }: { title: string; rows: [string, string, string?][] }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-semibold">{title}</div>
      {rows.map(([k, v, cor]) => (
        <div key={k} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {cor ? (
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: cor }} />
            ) : null}
            {k}
          </span>
          <span className="font-medium tabular-nums">{v}</span>
        </div>
      ))}
    </div>
  );
}

/** Barras horizontais (ranking). `extra` = linhas a mais no tooltip. */
export function Ranking({
  data,
  valor,
  formato = brlCurto,
  top = 10,
  extra,
  altura,
  onClick,
}: {
  data: Linha[];
  valor: string;
  formato?: (v: unknown) => string;
  top?: number;
  extra?: (r: Linha) => [string, string][];
  altura?: number;
  onClick?: (nome: string) => void;
}) {
  const rows = data
    .slice(0, top)
    .map((r) => ({ ...r, nome: String(r["nome"] ?? "—"), v: Number(r[valor] ?? 0) }));
  if (!rows.length) return <Vazio>Sem dados no período.</Vazio>;
  const h = altura ?? Math.max(160, rows.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout="vertical" margin={{ left: 4, right: 56, top: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={COR.grade} />
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="nome"
          width={150}
          tick={{ fontSize: 11, fill: COR.eixo }}
          tickFormatter={(s: string) => (s.length > 24 ? s.slice(0, 23) + "…" : s)}
        />
        <Tooltip
          cursor={{ fill: "rgba(31,107,53,0.06)" }}
          content={({ active, payload }) =>
            active && payload?.[0] ? (
              <TooltipBox
                title={String(payload[0].payload.nome)}
                rows={[
                  ["Valor", formato(payload[0].payload.v), COR.verde],
                  ...(extra ? extra(payload[0].payload as Linha) : []),
                ]}
              />
            ) : null
          }
        />
        <Bar
          dataKey="v"
          fill={COR.verde}
          radius={[0, 4, 4, 0]}
          barSize={16}
          label={{
            position: "right",
            fontSize: 11,
            fill: COR.eixo,
            formatter: (v: unknown) => formato(v),
          }}
          onClick={
            (onClick ? (d: { nome?: string }) => d.nome && onClick(d.nome) : undefined) as never
          }
          style={onClick ? { cursor: "pointer" } : undefined}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Colunas por mês. Com `devolucao`, empilha líquida (verde) + devolução (âmbar) = bruta. */
export function PorMes({
  data,
  valor,
  devolucao,
  nomes = ["Receita líquida", "Devoluções"],
  formato = brlCurto,
  eixo = (v: unknown) => brlCurto(v).replace("R$ ", ""),
  altura = 260,
}: {
  data: Linha[];
  valor: string;
  devolucao?: string;
  nomes?: [string, string];
  formato?: (v: unknown) => string;
  eixo?: (v: unknown) => string;
  altura?: number;
}) {
  if (!data.length) return <Vazio>Sem dados no período.</Vazio>;
  const rows = data.map((r) => ({
    mes: mesCurto(String(r["mes"])),
    a: Number(r[valor] ?? 0),
    b: devolucao ? Number(r[devolucao] ?? 0) : 0,
  }));
  return (
    <ResponsiveContainer width="100%" height={altura}>
      <BarChart data={rows} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={COR.grade} />
        <XAxis
          dataKey="mes"
          tick={{ fontSize: 11, fill: COR.eixo }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: COR.eixo }}
          tickFormatter={(v) => eixo(v)}
          width={60}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: "rgba(31,107,53,0.06)" }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <TooltipBox
                title={String(label)}
                rows={[
                  [nomes[0], formato(payload[0]?.payload.a), COR.verde],
                  ...(devolucao
                    ? ([
                        [nomes[1], formato(payload[0]?.payload.b), COR.ambar],
                        ["Total", formato(payload[0]?.payload.a + payload[0]?.payload.b)],
                      ] as [string, string, string?][])
                    : []),
                ]}
              />
            ) : null
          }
        />
        {devolucao ? <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} /> : null}
        <Bar
          dataKey="a"
          name={nomes[0]}
          stackId="s"
          fill={COR.verde}
          radius={devolucao ? [0, 0, 0, 0] : [4, 4, 0, 0]}
          stroke="#fff"
          strokeWidth={devolucao ? 1 : 0}
        />
        {devolucao ? (
          <Bar
            dataKey="b"
            name={nomes[1]}
            stackId="s"
            fill={COR.ambar}
            radius={[4, 4, 0, 0]}
            stroke="#fff"
            strokeWidth={1}
          />
        ) : null}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Barras de participação simples (categoria, status…), com % do total. */
export function Participacao({
  data,
  valor,
  formato = brlCurto,
  cores,
}: {
  data: Linha[];
  valor: string;
  formato?: (v: unknown) => string;
  cores?: Record<string, string>;
}) {
  const total = data.reduce((a, r) => a + Number(r[valor] ?? 0), 0);
  if (!data.length || total === 0) return <Vazio>Sem dados no período.</Vazio>;
  return (
    <div className="space-y-2.5">
      {data.map((r) => {
        const v = Number(r[valor] ?? 0);
        const p = v / total;
        const nome = String(r["nome"] ?? "—");
        return (
          <div key={nome}>
            <div className="flex justify-between text-xs">
              <span className="font-medium">{nome}</span>
              <span className="tabular-nums text-muted-foreground">
                {formato(v)} · {pct(p)}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-[#E3EEDF]">
              <div
                className="h-2 rounded-full"
                style={{
                  width: `${Math.max(1, p * 100)}%`,
                  background: cores?.[nome] ?? COR.verde,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* --------------------------- tabela paginada --------------------------- */

export interface Coluna {
  key: string;
  label: string;
  align?: "right";
  sort?: boolean;
  render?: (r: Linha) => ReactNode;
  className?: string;
}

export function TabelaPaginada({
  colunas,
  rows,
  total,
  page,
  pageSize,
  onPage,
  sort,
  desc,
  onSort,
  onRow,
  carregando,
  progresso,
  vazio = "Nenhum registro.",
}: {
  colunas: Coluna[];
  rows: Linha[];
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  sort?: string;
  desc?: boolean;
  onSort?: (k: string) => void;
  onRow?: (r: Linha) => void;
  carregando?: boolean;
  /** texto do andamento da leitura (ex.: "mês 1 de 3") */
  progresso?: string;
  vazio?: string;
}) {
  if (carregando) return <Carregando {...(progresso ? { detalhe: progresso } : {})} />;
  if (!rows.length) return <Vazio>{vazio}</Vazio>;
  return (
    <div className="space-y-2">
      <div className="max-h-[70vh] overflow-auto rounded-lg border">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-[#F3F6F2] shadow-[0_1px_0_var(--color-border)]">
            <TableRow className="hover:bg-transparent">
              {colunas.map((c) => (
                <TableHead
                  key={c.key}
                  className={
                    (c.align === "right" ? "text-right " : "") +
                    "h-10 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                  }
                >
                  {c.sort && onSort ? (
                    <button
                      type="button"
                      className={
                        "group inline-flex items-center gap-1 uppercase hover:text-foreground " +
                        (sort === c.key ? "text-foreground" : "")
                      }
                      onClick={() => onSort(c.key)}
                    >
                      {c.label}
                      {sort === c.key ? (
                        desc ? (
                          <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUp className="h-3 w-3" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-50" />
                      )}
                    </button>
                  ) : (
                    c.label
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow
                key={String(r["id"] ?? r["nf"] ?? i)}
                className={
                  "even:bg-[#FAFCF9] hover:bg-[#EEF5EC] " + (onRow ? "cursor-pointer" : "")
                }
                onClick={onRow ? () => onRow(r) : undefined}
              >
                {colunas.map((c) => (
                  <TableCell
                    key={c.key}
                    className={
                      (c.align === "right" ? "text-right tabular-nums " : "") +
                      "py-2.5 text-[13px] " +
                      (c.className ?? "")
                    }
                  >
                    {c.render ? c.render(r) : String(r[c.key] ?? "—")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {total > pageSize ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            <b className="font-semibold text-foreground">
              {n0(page * pageSize + 1)}–{n0(Math.min(total, (page + 1) * pageSize))}
            </b>{" "}
            de {n0(total)} registros
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2"
              disabled={page === 0}
              onClick={() => onPage(page - 1)}
              aria-label="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {paginas(page, Math.ceil(total / pageSize)).map((p, i) =>
              p < 0 ? (
                <span key={`e${i}`} className="px-1">
                  …
                </span>
              ) : (
                <Button
                  key={p}
                  variant={p === page ? "default" : "ghost"}
                  size="sm"
                  className="h-8 min-w-8 px-2 tabular-nums"
                  onClick={() => onPage(p)}
                >
                  {p + 1}
                </Button>
              ),
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2"
              disabled={(page + 1) * pageSize >= total}
              onClick={() => onPage(page + 1)}
              aria-label="Próxima página"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">{n0(total)} registros</div>
      )}
    </div>
  );
}

/** Números de página a mostrar (−1 = reticências). */
function paginas(atual: number, total: number): number[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const s = new Set([0, total - 1, atual - 1, atual, atual + 1]);
  const l = [...s].filter((p) => p >= 0 && p < total).sort((a, b) => a - b);
  const out: number[] = [];
  l.forEach((p, i) => {
    if (i && p - l[i - 1]! > 1) out.push(-1);
    out.push(p);
  });
  return out;
}

/** Estado de ordenação + página para TabelaPaginada. */
export function useTabela(sortInicial: string, pageSize = 50) {
  const [page, setPage] = useEstadoSalvo("tabela-pagina", 0);
  const [sort, setSort] = useEstadoSalvo("tabela-ordem", sortInicial);
  const [desc, setDesc] = useEstadoSalvo("tabela-desc", true);
  return {
    page,
    setPage,
    sort,
    desc,
    pageSize,
    onSort: (k: string) => {
      if (k === sort) setDesc((d) => !d);
      else {
        setSort(k);
        setDesc(true);
      }
      setPage(0);
    },
    input: { offset: page * pageSize, limit: pageSize, sort, desc },
  };
}

export function Selo({
  children,
  tom = "neutro",
}: {
  children: ReactNode;
  tom?: "neutro" | "bom" | "alerta" | "aviso";
}) {
  const cls =
    tom === "bom"
      ? "bg-[#E3F1E4] text-[#1F6B35]"
      : tom === "alerta"
        ? "bg-[#FBE4E2] text-[#B3261E]"
        : tom === "aviso"
          ? "bg-[#FDF0DD] text-[#8A5300]"
          : "bg-secondary text-secondary-foreground";
  return (
    <span className={"inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold " + cls}>
      {children}
    </span>
  );
}

export function Abas<T extends string>({
  abas,
  valor,
  onChange,
}: {
  abas: { key: T; label: ReactNode }[];
  valor: T;
  onChange: (k: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap gap-0.5 rounded-lg border bg-muted/60 p-0.5">
      {abas.map((a) => (
        <button
          key={a.key}
          type="button"
          onClick={() => onChange(a.key)}
          className={
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors " +
            (valor === a.key
              ? "bg-card text-foreground shadow-sm ring-1 ring-black/5"
              : "text-muted-foreground hover:text-foreground")
          }
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

export { Cell };

/**
 * "Dados do WK de 10/12 às 15:13 · Atualizar": os dados ficam guardados no navegador
 * e só são lidos de novo do WK quando o usuário clica em Atualizar.
 */
export function DadosWk({
  lidoEm,
  onAtualizar,
  atualizando,
  progresso,
}: {
  lidoEm?: string | null | undefined;
  onAtualizar: () => void;
  atualizando?: boolean | undefined;
  progresso?: string | undefined;
}) {
  const d = lidoEm ? new Date(lidoEm) : null;
  const quando =
    d && !Number.isNaN(d.getTime())
      ? `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
      : "";
  const horas = d ? (Date.now() - d.getTime()) / 3_600_000 : 0;
  return (
    <div className="inline-flex h-9 items-center overflow-hidden rounded-md border bg-card text-xs shadow-[0_1px_2px_rgba(16,32,21,0.04)]">
      <span
        className="flex items-center gap-1.5 px-3 text-muted-foreground"
        title="Os dados lidos do WK ficam guardados neste navegador. Clique em Atualizar para ler de novo."
      >
        <Database className={"h-3.5 w-3.5 " + (horas > 24 ? "text-[#C77C0E]" : "")} />
        {atualizando
          ? `Lendo o WK…${progresso ? ` (${progresso})` : ""}`
          : quando
            ? `Dados de ${quando}`
            : "Sem dados"}
      </span>
      <button
        type="button"
        onClick={onAtualizar}
        disabled={atualizando}
        className="flex h-full items-center gap-1.5 border-l px-3 font-medium text-primary transition-colors hover:bg-secondary disabled:opacity-60"
      >
        <RefreshCw className={"h-3.5 w-3.5 " + (atualizando ? "animate-spin" : "")} />
        Atualizar
      </button>
    </div>
  );
}

/** Aviso técnico (ex.: rotas do WK sem permissão): só para administradores, recolhido. */
export function AvisoTecnico({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-[#F3D9AE] bg-[#FDF8EE] px-4 py-2 text-xs text-[#8A5300]">
      <summary className="cursor-pointer list-none font-medium marker:hidden">
        <span className="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
        {titulo}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
