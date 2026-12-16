import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Search, ClipboardPaste, MapPin } from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import { PageHeader, Painel, Selo, Vazio, n2, brl2 } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { clientesDestino } from "@/lib/remessa.functions";
import { chaveCliente } from "@/lib/caracteristicas.functions";
import {
  excluirPedidoInformado,
  listarPedidosInformados,
  salvarPedidoInformado,
  type PedidoInformado,
  type StatusPedInformado,
} from "@/lib/pedidos-informados.functions";
import {
  ITEM_VAZIO,
  lerPedidosWhatsapp,
  type ItemPed,
  type PedidoInformadoForm,
} from "@/lib/pedidos-informados-parser";

export const Route = createFileRoute("/_authenticated/pedidos-informados")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Pedidos informados — Portal Comercial WK" }] }),
});

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const UNIDADES = ["CX", "BD", "SC", "FD", "TON", "KG", "UN", "PC", "CT"];
const FRETES = ["", "CIF", "FOB", "SEM FRETE"];
const STATUS: Record<StatusPedInformado, { label: string; tom: "neutro" | "bom" | "alerta" }> = {
  aberto: { label: "Aberto", tom: "bom" },
  faturado: { label: "Faturado", tom: "neutro" },
  cancelado: { label: "Cancelado", tom: "alerta" },
};

const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const casa = (alvo: string, termo: string) => {
  const t = semAcento(alvo);
  const d = alvo.replace(/\D/g, "");
  return semAcento(termo.trim())
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => t.includes(w) || (/\d/.test(w) && d.includes(w.replace(/\D/g, ""))));
};
const totalEstimado = (itens: ItemPed[]) =>
  itens.reduce((s, i) => s + (i.valor ?? 0) * (i.quantidade ?? 0), 0);

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(
    access?.isAdmin || access?.editPages.includes("wk_pedidos_informados"),
  );
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["pedidos-informados"],
    queryFn: () => listarPedidosInformados(),
    retry: false,
  });
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState<"" | StatusPedInformado>("");
  const [editando, setEditando] = useState<PedidoInformado | "novo" | null>(null);

  const lista = useMemo(() => {
    const todos = q.data ?? [];
    return todos.filter((p) => {
      if (status && p.status !== status) return false;
      const alvo = `${p.clienteNome} ${p.clienteCnpj} ${p.prazo} ${p.frete} ${p.itens
        .map((i) => `${i.produto} ${i.unidade} ${i.lotes.map((l) => l.codigo).join(" ")}`)
        .join(" ")}`;
      return casa(alvo, busca);
    });
  }, [q.data, busca, status]);

  return (
    <PageGuard page="wk_pedidos_informados">
      <div className="space-y-4">
        <PageHeader
          title="Pedidos informados"
          subtitle="Registro à parte dos pedidos negociados (ex.: recados do WhatsApp). Foco no valor e nos lotes usados. Não vai para o WK."
          right={
            podeEditar ? (
              <Button onClick={() => setEditando("novo")}>
                <Plus className="mr-1.5 h-4 w-4" />
                Novo pedido
              </Button>
            ) : null
          }
        />

        <Painel title={`Pedidos (${lista.length})`}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="h-9 w-72 pl-8"
                placeholder="Cliente, CNPJ, produto, lote…"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
            <select
              className={SELECT}
              value={status}
              onChange={(e) => setStatus(e.target.value as "" | StatusPedInformado)}
            >
              <option value="">Todos os status</option>
              <option value="aberto">Aberto</option>
              <option value="faturado">Faturado</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </div>

          {q.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : q.error ? (
            <p className="text-sm text-[#B3261E]">
              {q.error instanceof Error ? q.error.message : String(q.error)}
            </p>
          ) : lista.length ? (
            <div className="space-y-2">
              {lista.map((p) => (
                <Cartao key={p.id} p={p} podeEditar={podeEditar} onAbrir={() => setEditando(p)} />
              ))}
            </div>
          ) : (
            <Vazio>
              {busca || status
                ? "Nenhum pedido com esse filtro."
                : "Nenhum pedido informado ainda. Clique em “Novo pedido” e cole o recado do WhatsApp."}
            </Vazio>
          )}
        </Painel>
      </div>

      {editando ? (
        <FormPedido
          inicial={editando === "novo" ? null : editando}
          podeEditar={podeEditar}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            void qc.invalidateQueries({ queryKey: ["pedidos-informados"] });
          }}
        />
      ) : null}
    </PageGuard>
  );
}

function Cartao({
  p,
  podeEditar,
  onAbrir,
}: {
  p: PedidoInformado;
  podeEditar: boolean;
  onAbrir: () => void;
}) {
  const s = STATUS[p.status];
  const total = totalEstimado(p.itens);
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="block w-full rounded-lg border p-3 text-left hover:bg-secondary/40"
    >
      <div className="flex flex-wrap items-center gap-2">
        <MapPin className="h-4 w-4 text-[#B45309]" />
        <b className="text-sm">{p.clienteNome}</b>
        <Selo tom={s.tom}>{s.label}</Selo>
        {p.prazo ? <span className="text-xs text-muted-foreground">{p.prazo}</span> : null}
        {p.frete ? <span className="text-xs text-muted-foreground">· {p.frete}</span> : null}
        {total > 0 ? (
          <span className="ml-auto text-sm font-semibold">{brl2(total)}</span>
        ) : (
          <span className="ml-auto text-xs text-muted-foreground">
            {podeEditar ? "abrir" : "ver"}
          </span>
        )}
      </div>
      <div className="mt-1.5 space-y-0.5">
        {p.itens.map((i, idx) => (
          <div key={idx} className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">
              {i.quantidade != null ? n2(i.quantidade) : ""} {i.unidade} {i.produto}
            </span>
            {i.embalagem ? ` · ${i.embalagem}` : ""}
            {i.paletes != null ? ` · ${n2(i.paletes)} pal` : ""}
            {i.valor != null ? ` · ${brl2(i.valor)}` : ""}
            {i.lotes.length
              ? ` · lote ${i.lotes
                  .map((l) => l.codigo + (l.quantidade != null ? ` (${n2(l.quantidade)})` : ""))
                  .join(", ")}`
              : ""}
          </div>
        ))}
      </div>
    </button>
  );
}

/* ------------------------------ formulário ------------------------------ */

function FormPedido({
  inicial,
  podeEditar,
  onFechar,
  onSalvo,
}: {
  inicial: PedidoInformado | null;
  podeEditar: boolean;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [clienteNome, setClienteNome] = useState(inicial?.clienteNome ?? "");
  const [clienteCnpj, setClienteCnpj] = useState(inicial?.clienteCnpj ?? "");
  const [prazo, setPrazo] = useState(inicial?.prazo ?? "");
  const [frete, setFrete] = useState(inicial?.frete ?? "");
  const [observacao, setObservacao] = useState(inicial?.observacao ?? "");
  const [status, setStatus] = useState<StatusPedInformado>(inicial?.status ?? "aberto");
  const [itens, setItens] = useState<ItemPed[]>(
    inicial?.itens.length ? inicial.itens : [ITEM_VAZIO()],
  );
  const [colar, setColar] = useState("");
  const [avisoColar, setAvisoColar] = useState("");
  const [buscaCli, setBuscaCli] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const clientes = useQuery({
    queryKey: ["clientes-destino"],
    queryFn: () => clientesDestino(),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const sugestoesCli =
    buscaCli.trim().length >= 1
      ? (clientes.data ?? [])
          .filter((c) => casa(`${c.nome} ${c.cnpj} ${c.municipio} ${c.uf}`, buscaCli))
          .sort(
            (a, b) =>
              Number(!semAcento(a.nome).startsWith(semAcento(buscaCli.trim()))) -
                Number(!semAcento(b.nome).startsWith(semAcento(buscaCli.trim()))) ||
              a.nome.localeCompare(b.nome, "pt-BR"),
          )
          .slice(0, 30)
      : [];

  function aplicar(p: PedidoInformadoForm) {
    setClienteNome(p.clienteNome);
    setBuscaCli("");
    if (p.prazo) setPrazo(p.prazo);
    if (p.frete) setFrete(p.frete);
    if (p.observacao) setObservacao((o) => [o, p.observacao].filter(Boolean).join(" · "));
    setItens(p.itens.length ? p.itens : [ITEM_VAZIO()]);
    // tenta casar o cliente com o cadastro do WK (pega CNPJ)
    const achado = (clientes.data ?? []).find((c) => casa(c.nome, p.clienteNome));
    if (achado) setClienteCnpj(achado.cnpj);
  }

  function lerColado() {
    setAvisoColar("");
    const pedidos = lerPedidosWhatsapp(colar);
    if (!pedidos.length) {
      setAvisoColar("Não consegui identificar um pedido no texto. Preencha abaixo manualmente.");
      return;
    }
    aplicar(pedidos[0]!);
    if (pedidos.length > 1)
      setAvisoColar(
        `O texto tem ${pedidos.length} clientes. Carreguei só o primeiro (${pedidos[0]!.clienteNome}); salve-o e cole os outros em novos pedidos.`,
      );
    setColar("");
  }

  const setItem = (idx: number, p: Partial<ItemPed>) =>
    setItens((xs) => xs.map((x, i) => (i === idx ? { ...x, ...p } : x)));
  const addItem = () => setItens((xs) => [...xs, ITEM_VAZIO()]);
  const delItem = (idx: number) => setItens((xs) => xs.filter((_, i) => i !== idx));

  async function salvar() {
    setErro("");
    setSalvando(true);
    try {
      await salvarPedidoInformado({
        data: {
          id: inicial?.id ?? null,
          clienteNome,
          clienteCnpj,
          prazo,
          frete,
          observacao,
          status,
          itens,
        },
      });
      onSalvo();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  const bloqueado = !podeEditar || salvando;
  const total = totalEstimado(itens);

  return (
    <Dialog open onOpenChange={(v) => (!v && !salvando ? onFechar() : null)}>
      <DialogContent className="max-h-[95vh] w-[96vw] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial ? "Pedido informado" : "Novo pedido informado"}</DialogTitle>
          <DialogDescription>
            Registro à parte, só no portal. Cole o recado do WhatsApp para adiantar e ajuste o valor
            e os lotes. Um produto pode usar mais de um lote.
          </DialogDescription>
        </DialogHeader>

        {podeEditar ? (
          <section className="rounded-xl border bg-secondary/30 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <ClipboardPaste className="h-3.5 w-3.5" />
              Colar recado do WhatsApp
            </div>
            <textarea
              className="min-h-[90px] w-full rounded-md border bg-background p-2 text-sm"
              placeholder={
                "📍Cliente\n384 BD palmiste Puripalma 14,5Kg (8 paletes) lote 26L08-01\nR$238\n45/55/65\nCIF"
              }
              value={colar}
              onChange={(e) => setColar(e.target.value)}
            />
            <div className="mt-1.5 flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={lerColado} disabled={!colar.trim()}>
                Ler texto e preencher
              </Button>
              {avisoColar ? (
                <span className="text-xs text-[#B45309]">{avisoColar}</span>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Separa cliente, produtos, valor, lotes, prazo e frete.
                </span>
              )}
            </div>
          </section>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground">
            Cliente *
            <div className="relative">
              <Input
                className="h-9"
                placeholder="Nome do cliente (ou pesquise no cadastro do WK)"
                value={buscaCli || clienteNome}
                disabled={bloqueado}
                onChange={(e) => {
                  setBuscaCli(e.target.value);
                  setClienteNome(e.target.value);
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
                        setClienteNome(c.nome);
                        setClienteCnpj(c.cnpj);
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
              ) : null}
            </div>
          </label>
          <label className="text-xs text-muted-foreground">
            CNPJ (opcional)
            <Input
              className="h-9"
              value={clienteCnpj}
              disabled={bloqueado}
              onChange={(e) => setClienteCnpj(e.target.value)}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Prazo
            <Input
              className="h-9"
              placeholder="18 Dias, 21/28/35…"
              value={prazo}
              disabled={bloqueado}
              onChange={(e) => setPrazo(e.target.value)}
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Frete
            <input
              list="fretes-pi"
              className={SELECT + " w-full"}
              value={frete}
              disabled={bloqueado}
              onChange={(e) => setFrete(e.target.value.toUpperCase())}
            />
            <datalist id="fretes-pi">
              {FRETES.filter(Boolean).map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Produtos</h3>
            {podeEditar ? (
              <Button size="sm" variant="outline" onClick={addItem}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Produto
              </Button>
            ) : null}
          </div>
          {itens.map((it, idx) => (
            <ItemForm
              key={idx}
              it={it}
              podeEditar={podeEditar}
              onMudar={(p) => setItem(idx, p)}
              {...(itens.length > 1 ? { onRemover: () => delItem(idx) } : {})}
            />
          ))}
        </div>

        <label className="text-xs text-muted-foreground">
          Observação
          <textarea
            className="mt-1 min-h-[52px] w-full rounded-md border bg-background p-2 text-sm"
            value={observacao}
            disabled={bloqueado}
            onChange={(e) => setObservacao(e.target.value)}
          />
        </label>

        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {inicial && podeEditar ? <BotaoExcluir id={inicial.id} onExcluido={onSalvo} /> : null}
          {total > 0 ? (
            <span className="text-sm text-muted-foreground">
              Total estimado (qtde × valor): <b className="text-foreground">{brl2(total)}</b>
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {podeEditar ? (
              <select
                className={SELECT}
                value={status}
                onChange={(e) => setStatus(e.target.value as StatusPedInformado)}
              >
                <option value="aberto">Aberto</option>
                <option value="faturado">Faturado</option>
                <option value="cancelado">Cancelado</option>
              </select>
            ) : null}
            <Button variant="ghost" onClick={onFechar} disabled={salvando}>
              Fechar
            </Button>
            {podeEditar ? (
              <Button onClick={() => void salvar()} disabled={salvando}>
                {salvando ? "Salvando…" : "Salvar"}
              </Button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BotaoExcluir({ id, onExcluido }: { id: number; onExcluido: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function excluir() {
    setErro("");
    setOcupado(true);
    try {
      await excluirPedidoInformado({ data: { id } });
      onExcluido();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  }
  if (!confirmar)
    return (
      <Button variant="ghost" className="text-[#B3261E]" onClick={() => setConfirmar(true)}>
        <Trash2 className="mr-1.5 h-4 w-4" />
        Excluir
      </Button>
    );
  return (
    <span className="flex items-center gap-2 text-sm">
      {erro ? <span className="text-[#B3261E]">{erro}</span> : "Excluir de vez?"}
      <Button size="sm" variant="destructive" disabled={ocupado} onClick={() => void excluir()}>
        {ocupado ? "…" : "Sim, excluir"}
      </Button>
      <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => setConfirmar(false)}>
        Não
      </Button>
    </span>
  );
}

function ItemForm({
  it,
  podeEditar,
  onMudar,
  onRemover,
}: {
  it: ItemPed;
  podeEditar: boolean;
  onMudar: (p: Partial<ItemPed>) => void;
  onRemover?: () => void;
}) {
  const bloqueado = !podeEditar;
  const setLote = (i: number, p: Partial<(typeof it.lotes)[number]>) =>
    onMudar({ lotes: it.lotes.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const addLote = () => onMudar({ lotes: [...it.lotes, { codigo: "", quantidade: null }] });
  const delLote = (i: number) => onMudar({ lotes: it.lotes.filter((_, k) => k !== i) });
  const n = (v: string): number | null => (v.trim() === "" ? null : Number(v.replace(",", ".")));

  return (
    <section className="rounded-lg border p-2.5">
      <div className="grid gap-2 sm:grid-cols-[72px_80px_minmax(0,1fr)_90px_70px_100px]">
        <label className="text-[11px] text-muted-foreground">
          Qtde
          <Input
            className="h-8"
            inputMode="decimal"
            value={it.quantidade ?? ""}
            disabled={bloqueado}
            onChange={(e) => onMudar({ quantidade: n(e.target.value) })}
          />
        </label>
        <label className="text-[11px] text-muted-foreground">
          Unid.
          <input
            list="unidades-pi"
            className={SELECT + " w-full"}
            value={it.unidade}
            disabled={bloqueado}
            onChange={(e) => onMudar({ unidade: e.target.value.toUpperCase() })}
          />
          <datalist id="unidades-pi">
            {UNIDADES.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </label>
        <label className="text-[11px] text-muted-foreground">
          Produto
          <Input
            className="h-8"
            value={it.produto}
            disabled={bloqueado}
            onChange={(e) => onMudar({ produto: e.target.value })}
          />
        </label>
        <label className="text-[11px] text-muted-foreground">
          Embalagem
          <Input
            className="h-8"
            placeholder="24Kg"
            value={it.embalagem}
            disabled={bloqueado}
            onChange={(e) => onMudar({ embalagem: e.target.value })}
          />
        </label>
        <label className="text-[11px] text-muted-foreground">
          Paletes
          <Input
            className="h-8"
            inputMode="decimal"
            value={it.paletes ?? ""}
            disabled={bloqueado}
            onChange={(e) => onMudar({ paletes: n(e.target.value) })}
          />
        </label>
        <label className="text-[11px] text-muted-foreground">
          Valor (R$)
          <Input
            className="h-8"
            inputMode="decimal"
            value={it.valor ?? ""}
            disabled={bloqueado}
            onChange={(e) => onMudar({ valor: n(e.target.value) })}
          />
        </label>
      </div>

      <div className="mt-2">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">
            Lotes usados {it.lotes.length ? `(${it.lotes.length})` : ""}
          </span>
          {podeEditar ? (
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={addLote}>
              <Plus className="mr-1 h-3 w-3" />
              lote
            </Button>
          ) : null}
          {onRemover ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-6 px-2 text-[11px] text-[#B3261E]"
              onClick={onRemover}
            >
              <Trash2 className="mr-1 h-3 w-3" />
              remover produto
            </Button>
          ) : null}
        </div>
        {it.lotes.length ? (
          <div className="space-y-1.5">
            {it.lotes.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  className="h-8 w-40 font-mono"
                  placeholder="26L06-01"
                  value={l.codigo}
                  disabled={bloqueado}
                  onChange={(e) => setLote(i, { codigo: e.target.value.toUpperCase() })}
                />
                <Input
                  className="h-8 w-28"
                  inputMode="decimal"
                  placeholder="qtde (opc.)"
                  value={l.quantidade ?? ""}
                  disabled={bloqueado}
                  onChange={(e) =>
                    setLote(i, {
                      quantidade: e.target.value.trim() === "" ? null : n(e.target.value),
                    })
                  }
                />
                {podeEditar ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 text-muted-foreground"
                    onClick={() => delLote(i)}
                    aria-label="Remover lote"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Nenhum lote informado. Use “+ lote” — dá para informar vários lotes neste produto.
          </p>
        )}
      </div>
    </section>
  );
}
