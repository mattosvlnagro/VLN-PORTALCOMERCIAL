import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageGuard } from "@/components/page-guard";
import { Abas, PageHeader, Painel, Selo, dataBR } from "@/components/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  atualizarUsuarioAcesso,
  criarUsuarioAcesso,
  listarAcessos,
  salvarPerfilAcesso,
  salvarPermissaoExtra,
  type PaginaPerm,
  type PerfilAcesso,
  type UsuarioAcesso,
} from "@/lib/acessos.functions";
import { PAGE_KEYS, PAGE_LABELS } from "@/lib/pages";

export const Route = createFileRoute("/_authenticated/acessos")({
  component: Pagina,
  head: () => ({ meta: [{ title: "Usuários e Acessos — Portal Comercial WK" }] }),
});

const SELECT =
  "h-9 rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

function Pagina() {
  const [aba, setAba] = useState<"usuarios" | "perfis">("usuarios");
  const q = useQuery({ queryKey: ["acessos"], queryFn: () => listarAcessos(), retry: false });
  return (
    <PageGuard page="acessos">
      <div className="space-y-4">
        <PageHeader
          title="Usuários e Acessos"
          subtitle="Quem entra no portal, com qual perfil e em quais páginas pode ver ou editar"
        />
        <Abas
          abas={[
            { key: "usuarios", label: `Usuários (${q.data?.usuarios.length ?? 0})` },
            { key: "perfis", label: `Perfis de acesso (${q.data?.perfis.length ?? 0})` },
          ]}
          valor={aba}
          onChange={setAba}
        />
        {q.error ? (
          <div className="rounded-xl border border-[#F2C7C3] bg-[#FBE4E2] px-4 py-3 text-sm text-[#B3261E]">
            {q.error instanceof Error ? q.error.message : String(q.error)}
          </div>
        ) : null}
        {q.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
        {q.data && aba === "usuarios" ? (
          <Usuarios usuarios={q.data.usuarios} perfis={q.data.perfis} eu={q.data.eu} />
        ) : null}
        {q.data && aba === "perfis" ? <Perfis perfis={q.data.perfis} /> : null}
      </div>
    </PageGuard>
  );
}

/* ------------------------------ usuários ------------------------------ */

function Usuarios({
  usuarios,
  perfis,
  eu,
}: {
  usuarios: UsuarioAcesso[];
  perfis: PerfilAcesso[];
  eu: string;
}) {
  const qc = useQueryClient();
  const recarrega = () => qc.invalidateQueries({ queryKey: ["acessos"] });
  const atualizar = useMutation({
    mutationFn: (d: Parameters<typeof atualizarUsuarioAcesso>[0]["data"]) =>
      atualizarUsuarioAcesso({ data: d }),
    onSuccess: () => {
      toast.success("Acesso atualizado.");
      void recarrega();
    },
    onError: erro,
  });
  const [aberto, setAberto] = useState<string | null>(null);
  const nomePerfil = (id: string | null) => perfis.find((p) => p.id === id)?.nome ?? "";

  return (
    <div className="space-y-4">
      <NovoUsuario perfis={perfis} onCriado={recarrega} />
      <Painel title="Usuários" subtitle="Clique em “Detalhes” para senha e liberações extras">
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-secondary/60 text-left text-xs">
              <tr>
                <th className="px-3 py-2">Nome</th>
                <th className="px-3 py-2">E-mail</th>
                <th className="px-3 py-2">Perfil de acesso</th>
                <th className="px-3 py-2">Administrador</th>
                <th className="px-3 py-2">Bloqueado</th>
                <th className="px-3 py-2">Último acesso</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => (
                <FragmentoUsuario
                  key={u.id}
                  u={u}
                  eu={eu}
                  perfis={perfis}
                  aberto={aberto === u.id}
                  onAbrir={() => setAberto(aberto === u.id ? null : u.id)}
                  onAtualizar={(d) => atualizar.mutate({ userId: u.id, ...d })}
                  nomePerfil={nomePerfil}
                  onRecarregar={recarrega}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Painel>
    </div>
  );
}

function FragmentoUsuario({
  u,
  eu,
  perfis,
  aberto,
  onAbrir,
  onAtualizar,
  nomePerfil,
  onRecarregar,
}: {
  u: UsuarioAcesso;
  eu: string;
  perfis: PerfilAcesso[];
  aberto: boolean;
  onAbrir: () => void;
  onAtualizar: (d: {
    perfilId?: string | null;
    admin?: boolean;
    bloqueado?: boolean;
    senha?: string;
    nome?: string;
  }) => void;
  nomePerfil: (id: string | null) => string;
  onRecarregar: () => void;
}) {
  const proprio = u.id === eu;
  return (
    <>
      <tr className="border-t">
        <td className="px-3 py-2 font-medium">
          {u.nome} {proprio ? <Selo>você</Selo> : null}
        </td>
        <td className="px-3 py-2 text-xs">{u.email}</td>
        <td className="px-3 py-2">
          {u.admin ? (
            <span className="text-xs text-muted-foreground">Administrador (vê e edita tudo)</span>
          ) : (
            <select
              className={SELECT}
              value={u.perfilId ?? ""}
              onChange={(e) => onAtualizar({ perfilId: e.target.value || null })}
            >
              <option value="">Sem perfil (só liberações extras)</option>
              {perfis.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          )}
        </td>
        <td className="px-3 py-2">
          <Switch
            checked={u.admin}
            disabled={proprio}
            onCheckedChange={(v) => onAtualizar({ admin: v })}
          />
        </td>
        <td className="px-3 py-2">
          <Switch
            checked={u.bloqueado}
            disabled={proprio}
            onCheckedChange={(v) => onAtualizar({ bloqueado: v })}
          />
        </td>
        <td className="px-3 py-2 text-xs">{u.ultimoAcesso ? dataBR(u.ultimoAcesso) : "nunca"}</td>
        <td className="px-3 py-2 text-right">
          <Button size="sm" variant="ghost" onClick={onAbrir}>
            {aberto ? "Fechar" : "Detalhes"}
          </Button>
        </td>
      </tr>
      {aberto ? (
        <tr className="border-t bg-secondary/20">
          <td colSpan={7} className="px-3 py-3">
            <DetalheUsuario
              u={u}
              perfilNome={nomePerfil(u.perfilId)}
              perfil={perfis.find((p) => p.id === u.perfilId)}
              onAtualizar={onAtualizar}
              onRecarregar={onRecarregar}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function DetalheUsuario({
  u,
  perfil,
  perfilNome,
  onAtualizar,
  onRecarregar,
}: {
  u: UsuarioAcesso;
  perfil?: PerfilAcesso | undefined;
  perfilNome: string;
  onAtualizar: (d: { senha?: string; nome?: string }) => void;
  onRecarregar: () => void;
}) {
  const [nome, setNome] = useState(u.nome);
  const [senha, setSenha] = useState("");
  const extra = useMutation({
    mutationFn: (d: { page: string; ver: boolean; editar: boolean }) =>
      salvarPermissaoExtra({ data: { userId: u.id, ...d } }),
    onSuccess: onRecarregar,
    onError: erro,
  });
  const doPerfil = (k: string) => perfil?.paginas.find((p) => p.page === k);
  const doUsuario = (k: string) => u.extras.find((p) => p.page === k);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase text-muted-foreground">Dados e senha</div>
        <div className="flex gap-2">
          <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome" />
          <Button
            variant="outline"
            onClick={() => onAtualizar({ nome })}
            disabled={nome === u.nome}
          >
            Salvar nome
          </Button>
        </div>
        <div className="flex gap-2">
          <Input
            type="password"
            value={senha}
            autoComplete="new-password"
            onChange={(e) => setSenha(e.target.value)}
            placeholder="Nova senha (mín. 8 caracteres)"
          />
          <Button
            variant="outline"
            disabled={senha.length < 8}
            onClick={() => {
              onAtualizar({ senha });
              setSenha("");
            }}
          >
            Definir senha
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Criado em {dataBR(u.criadoEm)}. Informe a nova senha ao usuário por um canal seguro.
        </p>
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
          Páginas{" "}
          {u.admin ? "(administrador vê e edita tudo)" : `— perfil: ${perfilNome || "nenhum"}`}
        </div>
        <table className="w-full text-xs">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-1">Página</th>
              <th className="py-1">Pelo perfil</th>
              <th className="py-1 text-center">Ver (extra)</th>
              <th className="py-1 text-center">Editar (extra)</th>
            </tr>
          </thead>
          <tbody>
            {PAGE_KEYS.map((k) => {
              const p = doPerfil(k);
              const x = doUsuario(k);
              return (
                <tr key={k} className="border-t">
                  <td className="py-1">{PAGE_LABELS[k]}</td>
                  <td className="py-1">{p ? (p.editar ? "ver e editar" : "ver") : "—"}</td>
                  <td className="py-1 text-center">
                    <input
                      type="checkbox"
                      disabled={u.admin || extra.isPending}
                      checked={Boolean(x?.ver)}
                      onChange={(e) =>
                        extra.mutate({
                          page: k,
                          ver: e.target.checked,
                          editar: e.target.checked ? Boolean(x?.editar) : false,
                        })
                      }
                    />
                  </td>
                  <td className="py-1 text-center">
                    <input
                      type="checkbox"
                      disabled={u.admin || extra.isPending}
                      checked={Boolean(x?.editar)}
                      onChange={(e) =>
                        extra.mutate({
                          page: k,
                          ver: e.target.checked || Boolean(x?.ver),
                          editar: e.target.checked,
                        })
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-muted-foreground">
          As liberações extras somam às do perfil. A edição ainda não existe nas páginas: a marcação
          já fica gravada para quando for criada.
        </p>
      </div>
    </div>
  );
}

function NovoUsuario({ perfis, onCriado }: { perfis: PerfilAcesso[]; onCriado: () => void }) {
  const vazio = { nome: "", email: "", senha: "", perfilId: perfis[0]?.id ?? "", admin: false };
  const [f, setF] = useState(vazio);
  useEffect(() => {
    if (!f.perfilId && perfis[0]) setF((x) => ({ ...x, perfilId: perfis[0]!.id }));
  }, [perfis, f.perfilId]);
  const m = useMutation({
    mutationFn: () =>
      criarUsuarioAcesso({ data: { ...f, perfilId: f.admin ? null : f.perfilId || null } }),
    onSuccess: () => {
      toast.success(`Acesso criado para ${f.email}. Informe a senha ao usuário.`);
      setF({ ...vazio, perfilId: f.perfilId });
      onCriado();
    },
    onError: erro,
  });
  return (
    <Painel
      title="Novo usuário"
      subtitle="O acesso é só por convite: o usuário entra com o e-mail e a senha definidos aqui"
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Input
          className="w-48"
          placeholder="Nome"
          value={f.nome}
          onChange={(e) => setF({ ...f, nome: e.target.value })}
        />
        <Input
          className="w-64"
          type="email"
          required
          placeholder="E-mail"
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
        <Input
          className="w-56"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="Senha inicial (mín. 8)"
          value={f.senha}
          onChange={(e) => setF({ ...f, senha: e.target.value })}
        />
        <select
          className={SELECT}
          value={f.perfilId}
          disabled={f.admin}
          onChange={(e) => setF({ ...f, perfilId: e.target.value })}
        >
          {perfis.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
          <option value="">Sem perfil</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.admin} onCheckedChange={(v) => setF({ ...f, admin: v })} />
          Administrador
        </label>
        <Button type="submit" disabled={m.isPending}>
          {m.isPending ? "Criando…" : "Criar acesso"}
        </Button>
      </form>
    </Painel>
  );
}

/* ------------------------------ perfis ------------------------------ */

function Perfis({ perfis }: { perfis: PerfilAcesso[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {perfis.map((p) => (
        <EditorPerfil key={p.id} perfil={p} />
      ))}
      <EditorPerfil perfil={null} />
    </div>
  );
}

function EditorPerfil({ perfil }: { perfil: PerfilAcesso | null }) {
  const qc = useQueryClient();
  const inicial = (): PaginaPerm[] =>
    PAGE_KEYS.map((k) => {
      const p = perfil?.paginas.find((x) => x.page === k);
      return { page: k, ver: Boolean(p?.ver), editar: Boolean(p?.editar) };
    });
  const [nome, setNome] = useState(perfil?.nome ?? "");
  const [descricao, setDescricao] = useState(perfil?.descricao ?? "");
  const [paginas, setPaginas] = useState<PaginaPerm[]>(inicial);
  const m = useMutation({
    mutationFn: () =>
      salvarPerfilAcesso({ data: { id: perfil?.id ?? null, nome, descricao, paginas } }),
    onSuccess: () => {
      toast.success(perfil ? "Perfil salvo." : "Perfil criado.");
      if (!perfil) {
        setNome("");
        setDescricao("");
        setPaginas(inicial());
      }
      void qc.invalidateQueries({ queryKey: ["acessos"] });
    },
    onError: erro,
  });
  const muda = (k: string, campo: "ver" | "editar", v: boolean) =>
    setPaginas((ps) =>
      ps.map((p) =>
        p.page !== k
          ? p
          : campo === "ver"
            ? { ...p, ver: v, editar: v ? p.editar : false }
            : { ...p, editar: v, ver: v || p.ver },
      ),
    );

  return (
    <Painel
      title={perfil ? perfil.nome : "Novo perfil de acesso"}
      subtitle={perfil ? perfil.descricao : "Defina as páginas que o perfil vê e edita"}
    >
      <div className="space-y-2">
        <Input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Nome do perfil"
        />
        <Input
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          placeholder="Descrição"
        />
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1">Página</th>
              <th className="py-1 text-center">Visualizar</th>
              <th className="py-1 text-center">Editar</th>
            </tr>
          </thead>
          <tbody>
            {paginas.map((p) => (
              <tr key={p.page} className="border-t">
                <td className="py-1">
                  {PAGE_LABELS[p.page as (typeof PAGE_KEYS)[number]] ?? p.page}
                </td>
                <td className="py-1 text-center">
                  <input
                    type="checkbox"
                    checked={p.ver}
                    onChange={(e) => muda(p.page, "ver", e.target.checked)}
                  />
                </td>
                <td className="py-1 text-center">
                  <input
                    type="checkbox"
                    checked={p.editar}
                    onChange={(e) => muda(p.page, "editar", e.target.checked)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-end">
          <Button onClick={() => m.mutate()} disabled={m.isPending || !nome.trim()}>
            {m.isPending ? "Salvando…" : perfil ? "Salvar perfil" : "Criar perfil"}
          </Button>
        </div>
      </div>
    </Painel>
  );
}
