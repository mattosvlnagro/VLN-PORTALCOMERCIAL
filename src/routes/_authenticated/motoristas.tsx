import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Ban, CheckCircle2, Pencil, Plus, Search } from "lucide-react";
import { PageGuard, useAccess } from "@/components/page-guard";
import { PageHeader, Selo } from "@/components/painel";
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
  listarMotoristasCadencia,
  salvarMotoristaCadencia,
  type Motorista,
} from "@/lib/cadencia.functions";
import { cpfValido, formatarCpf, nomeCompleto, soDigitos } from "@/lib/motorista";

export const Route = createFileRoute("/_authenticated/motoristas")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Motoristas — Portal Comercial WK" }] }),
});

const erroMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const SELECT =
  "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring";

function Pagina() {
  const { access } = useAccess();
  const podeEditar = Boolean(access?.isAdmin || access?.editPages.includes("wk_cadencia"));
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["cadencia-motoristas"],
    queryFn: () => listarMotoristasCadencia(),
    retry: false,
  });
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"ativos" | "bloqueados" | "todos">("ativos");
  const [editando, setEditando] = useState<Motorista | "novo" | null>(null);
  const [ocupado, setOcupado] = useState("");
  const [erro, setErro] = useState("");

  const todos = useMemo(() => q.data?.motoristas ?? [], [q.data]);
  const lista = useMemo(() => {
    const t = busca.trim().toUpperCase();
    const d = soDigitos(busca);
    return todos
      .filter((m) => (filtro === "todos" ? true : filtro === "ativos" ? m.ativo : !m.ativo))
      .filter(
        (m) =>
          !t || m.nome.toUpperCase().includes(t) || (d && (m.cpf.includes(d) || m.cnh.includes(d))),
      );
  }, [todos, busca, filtro]);
  const nBloq = todos.filter((m) => !m.ativo).length;

  async function alternarBloqueio(m: Motorista) {
    if (
      m.ativo &&
      !window.confirm(
        `Bloquear ${m.nome}?\n\nEle deixa de aparecer na escolha do check-in. Veículos já lançados não mudam e você pode desbloquear depois.`,
      )
    )
      return;
    setErro("");
    setOcupado(m.id);
    try {
      await salvarMotoristaCadencia({
        data: { id: m.id, nome: m.nome, cpf: m.cpf, cnh: m.cnh, ativo: !m.ativo },
      });
      await qc.invalidateQueries({ queryKey: ["cadencia-motoristas"] });
    } catch (e) {
      setErro(erroMsg(e));
    } finally {
      setOcupado("");
    }
  }

  return (
    <PageGuard page="wk_cadencia">
      <div className="space-y-3">
        <PageHeader
          title="Motoristas"
          subtitle="Cadastro usado no check-in da Cadência: o motorista precisa estar cadastrado"
          right={
            podeEditar ? (
              <Button onClick={() => setEditando("novo")}>
                <Plus className="mr-1.5 h-4 w-4" /> Novo motorista
              </Button>
            ) : undefined
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1 sm:max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, CPF ou CNH…"
              className="pl-8"
            />
          </div>
          <select
            className={SELECT}
            value={filtro}
            onChange={(e) => setFiltro(e.target.value as typeof filtro)}
          >
            <option value="ativos">Ativos</option>
            <option value="bloqueados">Bloqueados{nBloq ? ` (${nBloq})` : ""}</option>
            <option value="todos">Todos</option>
          </select>
          <span className="text-xs text-muted-foreground">
            {q.isLoading ? "Carregando…" : `${lista.length} de ${todos.length}`}
          </span>
        </div>
        {q.error ? (
          <p className="rounded-md border border-[#B3261E]/30 bg-[#FBE4E2] px-3 py-2 text-sm text-[#B3261E]">
            {erroMsg(q.error)}
          </p>
        ) : null}
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-secondary/70 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2">Nome completo</th>
                <th className="px-3 py-2">CPF</th>
                <th className="px-3 py-2">CNH</th>
                <th className="px-3 py-2">Situação</th>
                {podeEditar ? <th className="px-3 py-2 text-right">Ações</th> : null}
              </tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className="border-t">
                  <td
                    className={"px-3 py-2 font-medium uppercase " + (m.ativo ? "" : "opacity-60")}
                  >
                    {m.nome}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{formatarCpf(m.cpf)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{m.cnh}</td>
                  <td className="px-3 py-2">
                    <Selo tom={m.ativo ? "bom" : "alerta"}>{m.ativo ? "Ativo" : "Bloqueado"}</Selo>
                  </td>
                  {podeEditar ? (
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2"
                          onClick={() => setEditando(m)}
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className={"h-7 px-2 " + (m.ativo ? "text-[#B3261E]" : "text-[#1F6B35]")}
                          disabled={ocupado === m.id}
                          onClick={() => void alternarBloqueio(m)}
                        >
                          {m.ativo ? (
                            <>
                              <Ban className="mr-1 h-3.5 w-3.5" /> Bloquear
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Desbloquear
                            </>
                          )}
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
              {!lista.length ? (
                <tr>
                  <td
                    colSpan={podeEditar ? 5 : 4}
                    className="px-3 py-8 text-center text-sm text-muted-foreground"
                  >
                    {q.isLoading ? "Carregando…" : "Nenhum motorista encontrado."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      {editando ? (
        <FormMotorista
          motorista={editando === "novo" ? null : editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            void qc.invalidateQueries({ queryKey: ["cadencia-motoristas"] });
          }}
        />
      ) : null}
    </PageGuard>
  );
}

function FormMotorista({
  motorista,
  onFechar,
  onSalvo,
}: {
  motorista: Motorista | null;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [nome, setNome] = useState(motorista?.nome ?? "");
  const [cpf, setCpf] = useState(formatarCpf(motorista?.cpf ?? ""));
  const [cnh, setCnh] = useState(motorista?.cnh ?? "");
  const [ativo, setAtivo] = useState(motorista?.ativo ?? true);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro("");
    if (!nomeCompleto(nome.trim())) return setErro("Informe o nome completo (nome e sobrenome).");
    if (!cpfValido(soDigitos(cpf))) return setErro("CPF inválido.");
    const c = soDigitos(cnh);
    if (c.length < 9 || c.length > 12) return setErro("Número da CNH inválido (9 a 12 dígitos).");
    setSalvando(true);
    try {
      await salvarMotoristaCadencia({ data: { id: motorista?.id ?? null, nome, cpf, cnh, ativo } });
      onSalvo();
    } catch (e) {
      setErro(erroMsg(e));
    } finally {
      setSalvando(false);
    }
  }

  const campo = "grid gap-1 text-xs font-medium text-muted-foreground";
  return (
    <Dialog open onOpenChange={(o) => (!o && !salvando ? onFechar() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{motorista ? "Editar motorista" : "Novo motorista"}</DialogTitle>
          <DialogDescription>
            Nome completo, CPF e número da carteira de habilitação (CNH).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className={campo}>
            Nome completo *
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value.toUpperCase())}
              className="uppercase"
              autoFocus
            />
          </label>
          <label className={campo}>
            CPF *
            <Input
              value={cpf}
              onChange={(e) => setCpf(formatarCpf(e.target.value))}
              inputMode="numeric"
              placeholder="000.000.000-00"
              maxLength={14}
            />
          </label>
          <label className={campo}>
            Nº da CNH *
            <Input
              value={cnh}
              onChange={(e) => setCnh(soDigitos(e.target.value).slice(0, 12))}
              inputMode="numeric"
              maxLength={12}
            />
          </label>
          {motorista ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!ativo}
                onChange={(e) => setAtivo(!e.target.checked)}
              />
              Bloqueado (não aparece no check-in)
            </label>
          ) : null}
        </div>
        {erro ? <p className="text-sm text-[#B3261E]">{erro}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
