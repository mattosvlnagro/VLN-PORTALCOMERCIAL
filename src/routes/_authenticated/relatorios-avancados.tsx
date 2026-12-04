import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useEstadoSalvo } from "@/lib/estado-salvo";
import { PageGuard } from "@/components/page-guard";
import { Carregando, PageHeader, Painel } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EXEMPLOS, TABELAS, type ResultadoSql } from "@/lib/sql-local";

export const Route = createFileRoute("/_authenticated/relatorios-avancados")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Relatórios avançados — Portal Comercial WK" }] }),
});

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const inicioMes = () => {
  const h = new Date();
  return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h)] as [string, string];
};
const POR_PAGINA = 200;

function Pagina() {
  const [periodo, setPeriodo] = useEstadoSalvo<[string, string]>("periodo", inicioMes);
  const [sql, setSql] = useEstadoSalvo("sql", EXEMPLOS[0]!.sql);
  const [aberta, setAberta] = useState<string | null>("vendas");
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [erro, setErro] = useState("");
  const [res, setRes] = useState<ResultadoSql | null>(null);
  const [pagina, setPagina] = useState(0);
  const editor = useRef<HTMLTextAreaElement>(null);

  async function executar(recarregar = false) {
    setErro("");
    setRodando(true);
    try {
      if (!periodo[0] || !periodo[1] || periodo[0] > periodo[1])
        throw new Error("Confira as datas do período.");
      if ((Date.parse(periodo[1]) - Date.parse(periodo[0])) / 86_400_000 > 366)
        throw new Error("Escolha um período de até 12 meses.");
      const { executarSql } = await import("@/lib/sql-local");
      const r = await executarSql(sql, periodo[0], periodo[1], setProgresso, recarregar);
      setRes(r);
      setPagina(0);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setRodando(false);
      setProgresso("");
    }
  }

  /** Insere um texto na posição do cursor do editor. */
  function inserir(texto: string) {
    const el = editor.current;
    if (!el) return setSql(sql + texto);
    const a = el.selectionStart;
    const b = el.selectionEnd;
    const novo = sql.slice(0, a) + texto + sql.slice(b);
    setSql(novo);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = a + texto.length;
    });
  }

  function exportarCsv() {
    if (!res) return;
    const fmt = (v: unknown) =>
      typeof v === "number"
        ? v.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
        : String(v ?? "");
    const csv = [res.colunas, ...res.linhas.map((l) => l.map(fmt))]
      .map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `consulta-wk_${periodo[0]}_${periodo[1]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const totalPaginas = res ? Math.max(1, Math.ceil(res.linhas.length / POR_PAGINA)) : 1;
  const visiveis = res ? res.linhas.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA) : [];

  return (
    <PageGuard page="wk_relatorios">
      <div className="space-y-4">
        <PageHeader
          title="Relatórios avançados"
          subtitle="Editor SQL sobre os dados do WK · somente consulta (SELECT), nada é alterado no WK"
        />

        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          {/* tabelas e colunas */}
          <Painel title="Tabelas" subtitle="Clique para inserir no editor">
            <div className="max-h-[640px] space-y-1 overflow-y-auto pr-1 text-sm">
              {TABELAS.map((t) => (
                <div key={t.nome} className="rounded-lg border">
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <button
                      type="button"
                      className="w-5 text-muted-foreground"
                      onClick={() => setAberta(aberta === t.nome ? null : t.nome)}
                      aria-label={aberta === t.nome ? "Recolher" : "Expandir"}
                    >
                      {aberta === t.nome ? "▾" : "▸"}
                    </button>
                    <button
                      type="button"
                      className="font-mono font-semibold text-[#1F6B35] hover:underline"
                      onClick={() => inserir(t.nome)}
                      title={t.descricao}
                    >
                      {t.nome}
                    </button>
                    {res?.carregadas[t.nome] !== undefined ? (
                      <span className="ml-auto text-[11px] text-muted-foreground">
                        {res.carregadas[t.nome]!.toLocaleString("pt-BR")} linhas
                      </span>
                    ) : null}
                  </div>
                  {aberta === t.nome ? (
                    <div className="border-t px-2 py-1.5">
                      <p className="mb-1 text-[11px] text-muted-foreground">{t.descricao}</p>
                      <ul className="space-y-0.5">
                        {t.colunas.map((c) => (
                          <li key={c.nome} className="flex items-baseline gap-2">
                            <button
                              type="button"
                              className="font-mono text-xs hover:text-[#1F6B35] hover:underline"
                              onClick={() => inserir(c.nome)}
                              title={c.descricao}
                            >
                              {c.nome}
                            </button>
                            <span className="text-[10px] uppercase text-muted-foreground">
                              {c.tipo}
                            </span>
                            <span className="truncate text-[11px] text-muted-foreground">
                              {c.descricao}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </Painel>

          <div className="min-w-0 space-y-4">
            <Painel
              title="Consulta"
              subtitle="SQL do SQLite (SELECT / WITH, JOIN, GROUP BY, funções de data e texto). Ctrl+Enter executa."
            >
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <label className="text-xs text-muted-foreground">
                  De
                  <Input
                    type="date"
                    className="mt-1 w-40"
                    value={periodo[0]}
                    disabled={rodando}
                    onChange={(e) => setPeriodo([e.target.value, periodo[1]])}
                  />
                </label>
                <label className="text-xs text-muted-foreground">
                  Até
                  <Input
                    type="date"
                    className="mt-1 w-40"
                    value={periodo[1]}
                    disabled={rodando}
                    onChange={(e) => setPeriodo([periodo[0], e.target.value])}
                  />
                </label>
                <select
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value=""
                  disabled={rodando}
                  onChange={(e) => {
                    const ex = EXEMPLOS.find((x) => x.titulo === e.target.value);
                    if (ex) setSql(ex.sql);
                  }}
                >
                  <option value="">Exemplos de consulta…</option>
                  {EXEMPLOS.map((x) => (
                    <option key={x.titulo}>{x.titulo}</option>
                  ))}
                </select>
              </div>
              <textarea
                ref={editor}
                value={sql}
                spellCheck={false}
                disabled={rodando}
                onChange={(e) => setSql(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void executar();
                  } else if (e.key === "Tab") {
                    e.preventDefault();
                    inserir("  ");
                  }
                }}
                className="min-h-[220px] w-full resize-y rounded-lg border bg-[#0F1A14] p-3 font-mono text-[13px] leading-relaxed text-[#D7F0DE] focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button onClick={() => void executar()} disabled={rodando}>
                  {rodando ? "Executando…" : "Executar (Ctrl+Enter)"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void executar(true)}
                  disabled={rodando}
                  title="Lê de novo do WK as tabelas usadas na consulta"
                >
                  Recarregar dados do WK
                </Button>
                <Button variant="outline" onClick={exportarCsv} disabled={!res?.linhas.length}>
                  Exportar CSV
                </Button>
                <span className="text-xs text-muted-foreground">
                  Os dados do período são copiados do WK (somente leitura) e a consulta roda nessa
                  cópia, no seu navegador.
                </span>
              </div>
              {erro ? (
                <div className="mt-3 rounded-lg border border-[#F2C7C3] bg-[#FBE4E2] px-3 py-2 font-mono text-xs text-[#B3261E]">
                  {erro}
                </div>
              ) : null}
            </Painel>

            <Painel
              title="Resultado"
              subtitle={
                res
                  ? `${res.linhas.length.toLocaleString("pt-BR")} linhas · ${res.colunas.length} colunas · ${res.ms} ms`
                  : "Execute uma consulta para ver o resultado"
              }
            >
              {rodando ? (
                <Carregando
                  mensagem="Lendo os dados do WK…"
                  {...(progresso ? { detalhe: progresso } : {})}
                />
              ) : res ? (
                res.linhas.length ? (
                  <>
                    <div className="max-h-[560px] overflow-auto rounded-xl border">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-secondary">
                          <tr>
                            {res.colunas.map((c) => (
                              <th
                                key={c}
                                className="whitespace-nowrap px-2 py-1.5 text-left font-mono"
                              >
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {visiveis.map((l, i) => (
                            <tr key={i} className="border-t">
                              {l.map((v, j) => (
                                <td
                                  key={j}
                                  className={
                                    "whitespace-nowrap px-2 py-1 " +
                                    (typeof v === "number" ? "text-right tabular-nums" : "")
                                  }
                                >
                                  {v === null ? (
                                    <span className="text-muted-foreground">null</span>
                                  ) : typeof v === "number" ? (
                                    v.toLocaleString("pt-BR", { maximumFractionDigits: 4 })
                                  ) : (
                                    String(v)
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {totalPaginas > 1 ? (
                      <div className="mt-2 flex items-center justify-end gap-2 text-xs">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pagina === 0}
                          onClick={() => setPagina(pagina - 1)}
                        >
                          Anterior
                        </Button>
                        <span>
                          Página {pagina + 1} de {totalPaginas}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pagina + 1 >= totalPaginas}
                          onClick={() => setPagina(pagina + 1)}
                        >
                          Próxima
                        </Button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    A consulta não retornou linhas.
                  </p>
                )
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Escolha o período, escreva a consulta e clique em Executar.
                </p>
              )}
            </Painel>
          </div>
        </div>
      </div>
    </PageGuard>
  );
}
