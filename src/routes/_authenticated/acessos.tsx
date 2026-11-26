import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageGuard, useAccess } from "@/components/page-guard";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { listAdminUsers, setPagePermission, setUserRole } from "@/lib/access.functions";
import { PAGES } from "@/lib/pages";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  atualizarTransportadoraAcesso,
  criarUsuario,
  definirSenhaUsuario,
  dispensarPedidoSenha,
  listPedidosSenha,
  listTransportadorasAcesso,
  adicionarLoginTransportadora,
  alterarEmailLogin,
  removerLoginTransportadora,
  type LoginTransp,
  type PedidoSenha,
  type TranspAcesso,
} from "@/lib/usuarios.functions";

export const Route = createFileRoute("/_authenticated/acessos")({
  component: AcessosPage,
  head: () => ({
    meta: [
      { title: "Acessos — Carteira & Faturamento" },
      {
        name: "description",
        content: "Controle de acessos: administradores liberam páginas por usuário.",
      },
      { property: "og:title", content: "Acessos — Carteira & Faturamento" },
      {
        property: "og:description",
        content: "Controle de acessos: administradores liberam páginas por usuário.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function AcessosPage() {
  const { access } = useAccess();
  const qc = useQueryClient();

  const { data: users, isLoading } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => listAdminUsers(),
  });

  const setPagePerm = useMutation({
    mutationFn: (input: { userId: string; pageKey: string; allowed: boolean }) =>
      setPagePermission({ data: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success("Permissão atualizada.");
    },
    onError: (e) =>
      toast.error(`Erro ao salvar: ${e instanceof Error ? e.message : "tente novamente"}`),
  });

  const setRole = useMutation({
    mutationFn: (input: { userId: string; role: "admin" | "user" }) => setUserRole({ data: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success("Papel atualizado.");
    },
    onError: (e) =>
      toast.error(`Erro ao salvar: ${e instanceof Error ? e.message : "tente novamente"}`),
  });

  if (!access?.isAdmin) {
    return (
      <PageGuard page="acessos">
        <p className="text-sm text-muted-foreground">Apenas administradores acessam esta página.</p>
      </PageGuard>
    );
  }

  return (
    <PageGuard page="acessos">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Acessos</h1>
            <p className="text-sm text-muted-foreground">
              Libere páginas para cada usuário. Administradores têm acesso total. Usuários criados
              aqui já entram com o e-mail confirmado.
            </p>
          </div>
          <NovoUsuarioBotao />
        </div>

        <PedidosSenha />

        <TransportadorasAcesso />

        <h2 className="pt-2 text-lg font-semibold">Usuários internos</h2>

        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : (
          <div className="space-y-3">
            {(users ?? []).map((u) => (
              <UserAccessCard
                key={u.id}
                user={u}
                currentUserId={access.userId}
                onTogglePage={(page, allowed) =>
                  setPagePerm.mutate({ userId: u.id, pageKey: page, allowed })
                }
                onSetRole={(role) => setRole.mutate({ userId: u.id, role })}
                pending={setPagePerm.isPending || setRole.isPending}
              />
            ))}
          </div>
        )}
      </div>
    </PageGuard>
  );
}

function UserAccessCard({
  user,
  currentUserId,
  onTogglePage,
  onSetRole,
  pending,
}: {
  user: {
    id: string;
    email: string | null;
    role: "admin" | "user";
    pages: string[];
  };
  currentUserId: string;
  onTogglePage: (page: string, allowed: boolean) => void;
  onSetRole: (role: "admin" | "user") => void;
  pending: boolean;
}) {
  const allowedPages = new Set(user.pages);
  const [senha, setSenha] = useState(false);

  return (
    <Card>
      <CardContent className="pt-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="font-medium">{user.email ?? user.id}</span>
          {user.role === "admin" ? (
            <Badge>Administrador</Badge>
          ) : (
            <Badge variant="secondary">Usuário</Badge>
          )}
          {user.id === currentUserId ? (
            <span className="text-xs text-muted-foreground">(você)</span>
          ) : null}
          {user.id !== currentUserId ? (
            <div className="ml-auto flex gap-4">
              <button
                className="text-xs text-primary underline-offset-4 hover:underline"
                onClick={() => setSenha(true)}
              >
                Nova senha
              </button>
              <button
                className="text-xs text-primary underline-offset-4 hover:underline"
                onClick={() => onSetRole(user.role === "admin" ? "user" : "admin")}
                disabled={pending}
              >
                {user.role === "admin" ? "Remover administrador" : "Tornar administrador"}
              </button>
            </div>
          ) : null}
        </div>

        {senha ? (
          <NovaSenha
            userId={user.id}
            nome={user.email ?? "usuário"}
            email={user.email}
            onClose={() => setSenha(false)}
          />
        ) : null}
        {user.role === "admin" ? (
          <p className="text-xs text-muted-foreground">
            Administradores veem todas as páginas automaticamente.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PAGES.filter((p) => p.key !== "acessos").map((p) => (
              <label
                key={p.key}
                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <span>{p.label}</span>
                <Switch
                  checked={allowedPages.has(p.key)}
                  disabled={pending}
                  onCheckedChange={(v) => onTogglePage(p.key, v)}
                />
              </label>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ------------------------------ Novo usuário ------------------------------ */

function NovoUsuarioBotao() {
  const [aberto, setAberto] = useState<null | "interno" | "transportadora">(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setAberto("transportadora")}>
        + Transportadora
      </Button>
      <Button onClick={() => setAberto("interno")}>+ Usuário interno</Button>
      {aberto ? <NovoUsuarioDialog tipo={aberto} onClose={() => setAberto(null)} /> : null}
    </div>
  );
}

function senhaAleatoria() {
  const a = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const r = new Uint32Array(10);
  crypto.getRandomValues(r);
  return Array.from(r, (x) => a[x % a.length]).join("");
}

function NovoUsuarioDialog({
  tipo,
  onClose,
}: {
  tipo: "interno" | "transportadora";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    email: "",
    senha: senhaAleatoria(),
    nome: "",
    razao_social: "",
    cnpj: "",
    cnpjs_extras: "",
    telefone: "",
    contato: "",
  });
  const [paginas, setPaginas] = useState<string[]>([]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const criar = useMutation({
    mutationFn: () => criarUsuario({ data: { tipo, ...f, paginas } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success(r.aviso);
      const txt = `Acesso ao sistema Vila Nova\n${window.location.origin}\nE-mail: ${f.email.trim().toLowerCase()}\nSenha: ${f.senha}`;
      void navigator.clipboard?.writeText(txt).then(
        () => toast.success("Endereço, e-mail e senha copiados para enviar."),
        () => undefined,
      );
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const campo = (k: keyof typeof f, label: string, extra: Record<string, unknown> = {}) => (
    <label className="block space-y-1 text-sm">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <Input value={f[k]} onChange={set(k)} {...extra} />
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {tipo === "transportadora" ? "Nova transportadora com acesso" : "Novo usuário interno"}
          </DialogTitle>
          <DialogDescription>
            O e-mail já fica confirmado. Ao criar, o endereço do sistema, o e-mail e a senha são
            copiados para você enviar à pessoa.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {tipo === "transportadora" ? (
            <>
              {campo("razao_social", "Razão social *")}
              <div className="grid grid-cols-2 gap-3">
                {campo("cnpj", "CNPJ (filtra as notas dela)")}
                {campo("telefone", "Telefone")}
              </div>
              {campo(
                "cnpjs_extras",
                "Outros CNPJs da empresa (matriz/filiais), separados por vírgula",
              )}
              {campo("contato", "Contato")}
            </>
          ) : (
            campo("nome", "Nome")
          )}
          {campo("email", "E-mail (login) *", { type: "email" })}
          {campo("senha", "Senha inicial (mín. 8)")}
          {tipo === "interno" ? (
            <div>
              <div className="mb-1 text-xs font-semibold text-muted-foreground">
                Páginas liberadas
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PAGES.filter((p) => p.key !== "acessos").map((p) => (
                  <label key={p.key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={paginas.includes(p.key)}
                      onChange={(e) =>
                        setPaginas((x) =>
                          e.target.checked ? [...x, p.key] : x.filter((y) => y !== p.key),
                        )
                      }
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={
              criar.isPending ||
              !f.email.trim() ||
              f.senha.length < 8 ||
              (tipo === "transportadora" && !f.razao_social.trim())
            }
            onClick={() => criar.mutate()}
          >
            {criar.isPending ? "Criando…" : "Criar acesso"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ Transportadoras ------------------------------ */

const dataCurta = (v: string | null) =>
  v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

function TransportadorasAcesso() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["transp-acesso"],
    queryFn: () => listTransportadorasAcesso(),
  });
  const [editar, setEditar] = useState<TranspAcesso | null>(null);
  const atualizar = useMutation({
    mutationFn: (x: { id: string; ativo: boolean }) => atualizarTransportadoraAcesso({ data: x }),
    onSuccess: (_r, x) => {
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success(x.ativo ? "Acesso liberado." : "Acesso suspenso.");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const lista = (data ?? []) as TranspAcesso[];
  const pendentes = lista.filter((t) => !t.ativo && !t.aprovado_em && t.user_id);

  return (
    <Card>
      <CardContent className="space-y-3 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">Transportadoras</h2>
          {pendentes.length ? (
            <Badge variant="destructive">{pendentes.length} aguardando liberação</Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          A transportadora vê somente as próprias viagens e notas. Com o CNPJ preenchido, ela só
          consegue lançar notas emitidas para ela. Pedidos feitos na tela de login aparecem aqui
          para liberar.
        </p>
        {isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : error ? (
          <p className="text-sm text-destructive">{(error as Error).message}</p>
        ) : lista.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma transportadora cadastrada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-2 py-2">Transportadora</th>
                  <th className="px-2 py-2">Logins (e-mails)</th>
                  <th className="px-2 py-2">Viagens</th>
                  <th className="px-2 py-2">Acesso</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {lista.map((t) => (
                  <tr key={t.id} className="border-b last:border-0">
                    <td className="px-2 py-2">
                      <div className="font-medium">{t.razao_social}</div>
                      <div className="text-xs text-muted-foreground">
                        {[
                          t.cnpj ? `CNPJ ${t.cnpj}` : "sem CNPJ",
                          t.cnpjs_extras.length ? `+ ${t.cnpjs_extras.join(", ")}` : null,
                          t.contato,
                          t.telefone,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-xs">
                      <LoginsTransportadora t={t} />
                    </td>
                    <td className="px-2 py-2 text-xs">{t.viagens}</td>
                    <td className="px-2 py-2">
                      {!t.ativo && !t.aprovado_em && t.user_id ? (
                        <Button
                          size="sm"
                          disabled={atualizar.isPending}
                          onClick={() => atualizar.mutate({ id: t.id, ativo: true })}
                        >
                          Liberar acesso
                        </Button>
                      ) : (
                        <label className="flex items-center gap-2 text-xs">
                          <Switch
                            checked={t.ativo}
                            disabled={atualizar.isPending || !t.user_id}
                            onCheckedChange={(v) => atualizar.mutate({ id: t.id, ativo: v })}
                          />
                          {t.ativo ? "liberado" : "suspenso"}
                        </label>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditar(t)}>
                        Editar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      {editar ? <EditarTransportadora t={editar} onClose={() => setEditar(null)} /> : null}
    </Card>
  );
}

function EditarTransportadora({ t, onClose }: { t: TranspAcesso; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    razao_social: t.razao_social,
    cnpj: t.cnpj ?? "",
    cnpjs_extras: t.cnpjs_extras.join(", "),
    telefone: t.telefone ?? "",
    contato: t.contato ?? "",
  });
  const salvar = useMutation({
    mutationFn: () => atualizarTransportadoraAcesso({ data: { id: t.id, ...f } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success("Cadastro atualizado.");
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Editar transportadora</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {(
            [
              ["razao_social", "Razão social"],
              ["cnpj", "CNPJ principal"],
              [
                "cnpjs_extras",
                "Outros CNPJs (matriz/filiais, separados por vírgula; 8 dígitos = toda a empresa)",
              ],
              ["contato", "Contato"],
              ["telefone", "Telefone"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="block space-y-1 text-sm">
              <span className="text-xs font-semibold text-muted-foreground">{label}</span>
              <Input value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} />
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={salvar.isPending} onClick={() => salvar.mutate()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NovaSenha({
  userId,
  nome,
  email,
  onClose,
}: {
  userId: string;
  nome: string;
  email: string | null;
  onClose: () => void;
}) {
  const [senha, setSenha] = useState(senhaAleatoria());
  const salvar = useMutation({
    mutationFn: () => definirSenhaUsuario({ data: { userId, senha } }),
    onSuccess: () => {
      toast.success("Senha alterada.");
      const txt = `Acesso ao sistema Vila Nova\n${window.location.origin}\nE-mail: ${email ?? ""}\nSenha: ${senha}`;
      void navigator.clipboard?.writeText(txt).then(
        () => toast.success("Endereço, e-mail e senha copiados para enviar."),
        () => undefined,
      );
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Nova senha · {nome}</DialogTitle>
          <DialogDescription>
            A senha atual deixa de valer. Mínimo de 8 caracteres.
          </DialogDescription>
        </DialogHeader>
        <Input value={senha} onChange={(e) => setSenha(e.target.value)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={salvar.isPending || senha.length < 8} onClick={() => salvar.mutate()}>
            Definir senha
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ Pedidos de nova senha ------------------------------ */

function PedidosSenha() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["pedidos-senha"],
    queryFn: () => listPedidosSenha(),
    refetchInterval: 120_000,
  });
  const [senha, setSenha] = useState<PedidoSenha | null>(null);
  const dispensar = useMutation({
    mutationFn: (id: string) => dispensarPedidoSenha({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pedidos-senha"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const lista = (data ?? []) as PedidoSenha[];
  if (!lista.length) return null;
  return (
    <Card className="border-[#E8A33D]/60 bg-[#FFF8EC]">
      <CardContent className="space-y-2 pt-5">
        <h2 className="text-base font-semibold">Pedidos de nova senha ({lista.length})</h2>
        <p className="text-xs text-muted-foreground">
          Feitos em “Esqueci minha senha”. Se o link por e-mail não chegou, defina uma nova senha e
          avise a pessoa.
        </p>
        <ul className="divide-y rounded-lg border bg-card">
          {lista.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{p.nome ?? p.email}</div>
                <div className="text-xs text-muted-foreground">
                  {p.nome ? `${p.email} · ` : ""}pedido em {dataCurta(p.criado_em)}
                </div>
              </div>
              {p.user_id ? (
                <Button size="sm" onClick={() => setSenha(p)}>
                  Definir nova senha
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={dispensar.isPending}
                onClick={() => dispensar.mutate(p.id)}
              >
                Dispensar
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
      {senha?.user_id ? (
        <NovaSenha
          userId={senha.user_id}
          nome={senha.nome ?? senha.email}
          email={senha.email}
          onClose={() => {
            setSenha(null);
            void qc.invalidateQueries({ queryKey: ["pedidos-senha"] });
          }}
        />
      ) : null}
    </Card>
  );
}

/* ------------------------------ Logins da transportadora ------------------------------ */

function LoginsTransportadora({ t }: { t: TranspAcesso }) {
  const qc = useQueryClient();
  const [senha, setSenha] = useState<LoginTransp | null>(null);
  const [email, setEmail] = useState<LoginTransp | null>(null);
  const [novo, setNovo] = useState(false);
  const remover = useMutation({
    mutationFn: (userId: string) => removerLoginTransportadora({ data: { userId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success("Login removido.");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  return (
    <div className="space-y-1.5">
      {t.logins.length === 0 ? <div className="text-muted-foreground">sem login</div> : null}
      {t.logins.map((l) => (
        <div key={l.user_id} className="rounded-md border bg-card px-2 py-1">
          <div className="font-medium">
            {l.email ?? "—"}
            {l.principal ? (
              <span className="ml-1 text-[10px] text-muted-foreground">(principal)</span>
            ) : null}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {l.confirmado ? "confirmado" : "não confirmado (confirma ao liberar)"} · último acesso{" "}
            {dataCurta(l.ultimo_acesso)}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-3 text-[11px]">
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setSenha(l)}
            >
              Nova senha
            </button>
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setEmail(l)}
            >
              Trocar e-mail
            </button>
            <button
              type="button"
              className="text-destructive hover:underline"
              disabled={remover.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Remover o login ${l.email ?? ""}? Ele deixa de entrar no sistema (os outros logins da ${t.razao_social} continuam).`,
                  )
                )
                  remover.mutate(l.user_id);
              }}
            >
              Remover
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="text-[11px] font-semibold text-primary hover:underline"
        onClick={() => setNovo(true)}
      >
        + Adicionar e-mail de acesso
      </button>
      {senha ? (
        <NovaSenha
          userId={senha.user_id}
          nome={senha.email ?? t.razao_social}
          email={senha.email}
          onClose={() => setSenha(null)}
        />
      ) : null}
      {email ? <TrocarEmailLogin login={email} onClose={() => setEmail(null)} /> : null}
      {novo ? <NovoLogin t={t} onClose={() => setNovo(false)} /> : null}
    </div>
  );
}

function NovoLogin({ t, onClose }: { t: TranspAcesso; onClose: () => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState(senhaAleatoria());
  const criar = useMutation({
    mutationFn: () =>
      adicionarLoginTransportadora({ data: { transportadoraId: t.id, email, senha } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success(r.aviso);
      const txt = `Acesso ao sistema Vila Nova\n${window.location.origin}\nE-mail: ${email.trim().toLowerCase()}\nSenha: ${senha}`;
      void navigator.clipboard?.writeText(txt).then(
        () => toast.success("Endereço, e-mail e senha copiados para enviar."),
        () => undefined,
      );
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Novo e-mail de acesso · {t.razao_social}</DialogTitle>
          <DialogDescription>
            Mais uma pessoa da transportadora com login próprio. O e-mail já fica confirmado e ela
            vê as mesmas viagens e notas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground">E-mail (login)</span>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground">
              Senha inicial (mín. 8)
            </span>
            <Input value={senha} onChange={(e) => setSenha(e.target.value)} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={criar.isPending || !email.trim() || senha.length < 8}
            onClick={() => criar.mutate()}
          >
            {criar.isPending ? "Criando…" : "Criar login"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TrocarEmailLogin({ login, onClose }: { login: LoginTransp; onClose: () => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState(login.email ?? "");
  const salvar = useMutation({
    mutationFn: () => alterarEmailLogin({ data: { userId: login.user_id, email } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transp-acesso"] });
      toast.success("E-mail alterado. A senha continua a mesma.");
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Trocar e-mail do login</DialogTitle>
          <DialogDescription>
            A pessoa passa a entrar com o e-mail novo e a mesma senha. O e-mail antigo deixa de
            funcionar.
          </DialogDescription>
        </DialogHeader>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={salvar.isPending || !email.trim()} onClick={() => salvar.mutate()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
