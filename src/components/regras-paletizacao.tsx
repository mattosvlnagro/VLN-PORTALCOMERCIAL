/**
 * Regras de paletização (Pedidos → "Regras de paletização"):
 * lista das regras + formulário para incluir ou alterar uma regra.
 * Alterações vão só para o Supabase — nada é enviado ao WK.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import produtosWk from "@/lib/produtos-wk.json";
import { chaveProduto, paletizar, textoPallet, type RegraPallet } from "@/lib/paletizacao";
import { excluirRegraPallet, salvarRegraPallet } from "@/lib/paletizacao.functions";

interface ProdutoCad {
  codigo: string;
  descricao: string;
  unidade: string;
}

interface Form {
  id: number | null;
  produto: string;
  produtoCodigo: string;
  categoria: string;
  tipo: string;
  qtdPallet: string;
  kg: string;
}

const CATEGORIAS = ["GORDURA", "MARGARINA", "OUTROS"];
const TIPOS = [
  ["BD", "BD — balde"],
  ["CX", "CX — caixa"],
  ["UN", "UN — unidade"],
  ["FD", "FD — fardo"],
  ["PCT", "PCT — pacote"],
] as const;

const SELECT =
  "h-9 w-full rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

/** "14,5" ou "14.5" → 14.5; "1.000,5" → 1000.5 */
const num = (s: string) => {
  const t = s.trim();
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
};
const nf = (v: number, d = 2) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
const kgDaDescricao = (d: string) => /(\d+(?:[.,]\d+)?)\s*KG/i.exec(d)?.[1] ?? "";

const vazio: Form = {
  id: null,
  produto: "",
  produtoCodigo: "",
  categoria: "GORDURA",
  tipo: "",
  qtdPallet: "",
  kg: "",
};
const doRegistro = (r: RegraPallet): Form => ({
  id: r.id,
  produto: r.produto,
  produtoCodigo: r.produtoCodigo,
  categoria: r.categoria || "GORDURA",
  tipo: r.tipo,
  qtdPallet: String(r.qtdPallet || ""),
  kg: r.kg == null ? "" : String(r.kg).replace(".", ","),
});

function Campo({
  label,
  obrigatorio,
  erro,
  ajuda,
  children,
  className,
}: {
  label: string;
  obrigatorio?: boolean;
  erro?: string | undefined;
  ajuda?: ReactNode | undefined;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block space-y-1 text-sm ${className ?? ""}`}>
      <span className="font-medium">
        {label}
        {obrigatorio ? <span className="text-[#B3261E]"> *</span> : null}
      </span>
      {children}
      {erro ? (
        <span className="block text-xs text-[#B3261E]">{erro}</span>
      ) : ajuda ? (
        <span className="block text-xs text-muted-foreground">{ajuda}</span>
      ) : null}
    </label>
  );
}

export function RegrasPaletizacao({
  aberto,
  onFechar,
  regras,
  origem,
  podeEditar,
  erroLeitura,
}: {
  aberto: boolean;
  onFechar: () => void;
  regras: RegraPallet[];
  origem: "supabase" | "padrao";
  podeEditar: boolean;
  erroLeitura?: string | undefined;
}) {
  const queryClient = useQueryClient();
  const editavel = podeEditar && origem === "supabase";
  const [form, setForm] = useState<Form | null>(null); // null = lista
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [filtro, setFiltro] = useState("");

  // produtos embalados do cadastro (caixa, balde, unidade…) para escolher no formulário
  const produtos = useMemo(
    () =>
      Object.values(produtosWk as Record<string, ProdutoCad>)
        .filter((p) => ["CX", "BD", "UN", "UND", "PCT", "FD"].includes(p.unidade.toUpperCase()))
        .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR")),
    [],
  );
  const porDescricao = useMemo(
    () => new Map(produtos.map((p) => [chaveProduto(p.descricao), p])),
    [produtos],
  );

  const lista = useMemo(() => {
    const f = chaveProduto(filtro);
    return regras.filter(
      (r) => !f || chaveProduto(`${r.produto} ${r.produtoCodigo} ${r.categoria}`).includes(f),
    );
  }, [regras, filtro]);

  /* --------------------------- formulário --------------------------- */

  const abrir = (f: Form) => {
    setForm(f);
    setTentou(false);
    setErro("");
    setOk("");
  };
  const muda = (campo: keyof Form, v: string) =>
    setForm((f) => {
      if (!f) return f;
      const n = { ...f, [campo]: v };
      if (campo === "produto") {
        const p = porDescricao.get(chaveProduto(v));
        if (p) {
          n.produto = p.descricao;
          n.produtoCodigo = p.codigo;
          n.tipo = p.unidade.toUpperCase() === "UND" ? "UN" : p.unidade.toUpperCase();
          n.kg = kgDaDescricao(p.descricao);
          n.categoria = p.descricao.toUpperCase().startsWith("MARGARINA") ? "MARGARINA" : "GORDURA";
        }
      }
      return n;
    });

  const cadastro = form ? porDescricao.get(chaveProduto(form.produto)) : undefined;
  const erros = useMemo(() => {
    const e: Partial<Record<keyof Form, string>> = {};
    if (!form) return e;
    if (!form.produto.trim()) e.produto = "Informe o produto.";
    else {
      const dup = regras.find(
        (r) =>
          r.id !== form.id &&
          (chaveProduto(r.produto) === chaveProduto(form.produto) ||
            (form.produtoCodigo && r.produtoCodigo === form.produtoCodigo.trim())),
      );
      if (dup) e.produto = "Já existe uma regra para este produto — altere a existente.";
    }
    const q = num(form.qtdPallet);
    if (!form.qtdPallet.trim()) e.qtdPallet = "Informe quantas unidades fecham um pallet.";
    else if (!(q > 0) || !Number.isInteger(q))
      e.qtdPallet = "Use um número inteiro maior que zero.";
    if (form.kg.trim() && !(num(form.kg) > 0)) e.kg = "Peso inválido.";
    if (!form.tipo) e.tipo = "Escolha o tipo de embalagem.";
    return e;
  }, [form, regras]);
  const valido = Object.keys(erros).length === 0;

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setTentou(true);
    if (!form) return;
    if (!valido) {
      setErro("Confira os campos destacados em vermelho.");
      return;
    }
    if (!podeEditar) {
      setErro("Você não tem acesso de edição em Pedidos para alterar as regras.");
      return;
    }
    setSalvando(true);
    setErro("");
    try {
      await salvarRegraPallet({
        data: {
          id: form.id,
          produto: form.produto,
          produtoCodigo: form.produtoCodigo,
          categoria: form.categoria,
          tipo: form.tipo,
          qtdPallet: num(form.qtdPallet),
          kg: form.kg.trim() ? num(form.kg) : null,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["regras-paletizacao"] });
      setOk(form.id ? `Regra alterada: ${form.produto}` : `Regra incluída: ${form.produto}`);
      setForm(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(r: RegraPallet) {
    if (!r.id) return;
    if (!window.confirm(`Excluir a regra de paletização de\n${r.produto}?`)) return;
    setErro("");
    setOk("");
    try {
      await excluirRegraPallet({ data: { id: r.id } });
      await queryClient.invalidateQueries({ queryKey: ["regras-paletizacao"] });
      setOk(`Regra excluída: ${r.produto}`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }

  // prévia do pallet com os valores digitados
  const previa = (() => {
    if (!form) return null;
    const q = num(form.qtdPallet);
    if (!(q > 0) || !Number.isInteger(q)) return null;
    const kg = num(form.kg);
    const u = form.tipo || "un";
    const ex = Math.round(q * 1.5 + 3);
    return {
      pallet: `1 pallet = ${nf(q, 0)} ${u}${kg > 0 ? ` · ${nf(q * kg)} kg` : ""}`,
      exemplo: `${nf(ex, 0)} ${u} → ${textoPallet(paletizar(ex, q), u)}`,
    };
  })();

  const avisos = (
    <>
      {erroLeitura ? (
        <div className="rounded-md border border-[#F2C7C3] bg-[#FBE4E2] px-3 py-2 text-xs text-[#B3261E]">
          Não foi possível ler as regras do Supabase: {erroLeitura}
        </div>
      ) : origem === "padrao" ? (
        <div className="rounded-md border border-[#F3D9AE] bg-[#FDF0DD] px-3 py-2 text-xs text-[#8A5300]">
          Mostrando as regras padrão. Para incluir e alterar regras, rode a migração{" "}
          <span className="font-mono">20261210120000_regras_paletizacao.sql</span> no Supabase.
        </div>
      ) : !podeEditar ? (
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Somente leitura — para alterar, peça acesso de edição em Pedidos.
        </div>
      ) : null}
      {erro ? (
        <div className="rounded-md border border-[#F2C7C3] bg-[#FBE4E2] px-3 py-2 text-xs text-[#B3261E]">
          {erro}
        </div>
      ) : null}
      {ok ? (
        <div className="rounded-md border border-[#BFE3C8] bg-[#E7F5EA] px-3 py-2 text-xs text-[#1F6B35]">
          {ok}
        </div>
      ) : null}
    </>
  );

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (!v) {
          setForm(null);
          setOk("");
          setErro("");
          onFechar();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-auto">
        {form ? (
          /* ------------------------------ formulário ------------------------------ */
          <form onSubmit={enviar} className="space-y-4" noValidate>
            <DialogHeader>
              <DialogTitle>
                {form.id ? "Alterar regra de paletização" : "Nova regra de paletização"}
              </DialogTitle>
              <DialogDescription>
                Quantas unidades do produto fecham um pallet. Campos com * são obrigatórios.
              </DialogDescription>
            </DialogHeader>
            {avisos}

            <datalist id="produtos-paletizacao">
              {produtos.map((p) => (
                <option key={p.codigo} value={p.descricao}>
                  {p.codigo} · {p.unidade}
                </option>
              ))}
            </datalist>

            <Campo
              label="Produto"
              obrigatorio
              erro={tentou ? erros.produto : undefined}
              ajuda={
                !form.produto.trim() ? (
                  "Digite parte do nome e escolha o produto do cadastro do WK."
                ) : cadastro ? (
                  <span className="text-[#1F6B35]">
                    Produto do cadastro · código {cadastro.codigo} · unidade {cadastro.unidade}
                  </span>
                ) : (
                  <span className="text-[#8A5300]">
                    Não encontrado no cadastro — a regra vale para pedidos com esta descrição exata
                    (ou pelo código, se informado).
                  </span>
                )
              }
            >
              <Input
                list="produtos-paletizacao"
                autoFocus
                value={form.produto}
                placeholder="Ex.: GORDURA VEGETAL;PALMA PURIPALMA;BALDE 14,5KG"
                onChange={(e) => muda("produto", e.target.value)}
              />
            </Campo>

            <div className="grid gap-4 sm:grid-cols-3">
              <Campo label="Código no WK" ajuda="Preenchido ao escolher o produto.">
                <Input
                  value={form.produtoCodigo}
                  onChange={(e) => muda("produtoCodigo", e.target.value)}
                />
              </Campo>
              <Campo label="Categoria" obrigatorio>
                <select
                  className={SELECT}
                  value={form.categoria}
                  onChange={(e) => muda("categoria", e.target.value)}
                >
                  {[...new Set([...CATEGORIAS, form.categoria].filter(Boolean))].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Campo>
              <Campo label="Tipo de embalagem" obrigatorio erro={tentou ? erros.tipo : undefined}>
                <select
                  className={SELECT}
                  value={form.tipo}
                  onChange={(e) => muda("tipo", e.target.value)}
                >
                  <option value="">Escolha…</option>
                  {TIPOS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                  {form.tipo && !TIPOS.some(([v]) => v === form.tipo) ? (
                    <option value={form.tipo}>{form.tipo}</option>
                  ) : null}
                </select>
              </Campo>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Campo
                label="Quantidade por pallet"
                obrigatorio
                erro={tentou ? erros.qtdPallet : undefined}
                ajuda="Unidades (baldes, caixas…) em um pallet fechado."
              >
                <Input
                  inputMode="numeric"
                  value={form.qtdPallet}
                  placeholder="Ex.: 64"
                  onChange={(e) => muda("qtdPallet", e.target.value)}
                />
              </Campo>
              <Campo
                label="Peso da embalagem (kg)"
                erro={tentou ? erros.kg : undefined}
                ajuda="Opcional · usado para mostrar o peso do pallet."
              >
                <Input
                  inputMode="decimal"
                  value={form.kg}
                  placeholder="Ex.: 14,5"
                  onChange={(e) => muda("kg", e.target.value)}
                />
              </Campo>
              <div className="rounded-md border bg-muted/30 p-3 text-xs">
                <div className="mb-1 font-medium text-foreground">Prévia</div>
                {previa ? (
                  <>
                    <div>{previa.pallet}</div>
                    <div className="mt-1 text-muted-foreground">Ex.: {previa.exemplo}</div>
                  </>
                ) : (
                  <div className="text-muted-foreground">Informe a quantidade por pallet.</div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button
                type="button"
                variant="ghost"
                className="gap-1.5"
                onClick={() => setForm(null)}
              >
                <ArrowLeft className="h-4 w-4" />
                Voltar à lista
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={salvando}>
                  {salvando ? "Salvando…" : form.id ? "Salvar alterações" : "Incluir regra"}
                </Button>
              </div>
            </div>
          </form>
        ) : (
          /* -------------------------------- lista -------------------------------- */
          <div className="space-y-3">
            <DialogHeader>
              <DialogTitle>Regras de paletização</DialogTitle>
              <DialogDescription>
                Usadas na coluna Pallets da tabela e no mapa de entregas das gorduras. Ficam só no
                portal — nada vai para o WK.
              </DialogDescription>
            </DialogHeader>
            {avisos}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="min-w-[220px] flex-1"
                placeholder="Buscar produto, código ou categoria…"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
              />
              <Button className="gap-1.5" onClick={() => abrir({ ...vazio })}>
                <Plus className="h-4 w-4" />
                Nova regra
              </Button>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Produto</th>
                    <th className="px-2 py-2 font-medium">Categoria</th>
                    <th className="px-2 py-2 text-right font-medium">Qtd/Pallet</th>
                    <th className="px-2 py-2 text-right font-medium">KG</th>
                    <th className="px-2 py-2 font-medium">Tipo</th>
                    <th className="px-2 py-2 text-right font-medium">Kg/pallet</th>
                    <th className="w-24 px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lista.map((r) => (
                    <tr key={r.id ?? r.produto} className="border-t">
                      <td className="px-3 py-1.5">
                        <div>{r.produto}</div>
                        {r.produtoCodigo ? (
                          <div className="text-xs text-muted-foreground">{r.produtoCodigo}</div>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5">{r.categoria || "—"}</td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
                        {nf(r.qtdPallet, 0)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {r.kg == null ? "—" : nf(r.kg)}
                      </td>
                      <td className="px-2 py-1.5">{r.tipo || "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                        {r.kg ? nf(r.kg * r.qtdPallet, 0) : "—"}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1 px-2"
                            title="Alterar esta regra"
                            onClick={() => abrir(doRegistro(r))}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Alterar
                          </Button>
                          {editavel ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 text-[#B3261E]"
                              title="Excluir esta regra"
                              onClick={() => void excluir(r)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!lista.length ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                        Nenhuma regra encontrada.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
