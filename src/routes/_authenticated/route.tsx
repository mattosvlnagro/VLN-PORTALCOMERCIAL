import { Outlet, createFileRoute, redirect, useNavigate, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAccess } from "@/components/page-guard";
import { PAGE_KEYS, PAGE_LABELS, PAGE_PATHS } from "@/lib/pages";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { MinhaSenhaDialog } from "@/components/minha-senha";
import { SEM_LOGIN_CLIENTE } from "@/lib/modo";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (SEM_LOGIN_CLIENTE) return; // modo sem login (só local)
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      throw redirect({ to: "/auth" });
    }
  },
  component: AuthenticatedShell,
});

const NAV_ITEM =
  "block rounded-full px-4 py-2 text-sm font-medium text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-white [&.active]:bg-sidebar-primary [&.active]:font-semibold [&.active]:text-sidebar-primary-foreground [&.active]:shadow-sm";

function AuthenticatedShell() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { access } = useAccess();
  const [menuHidden, setMenuHidden] = useState(false);
  const [trocarSenha, setTrocarSenha] = useState(false);

  async function handleSignOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const visiblePages = PAGE_KEYS.filter((p) => access?.pages.includes(p));

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        id="app-sidebar"
        hidden={menuHidden}
        className={
          menuHidden
            ? "hidden"
            : "sticky top-0 flex h-screen w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground"
        }
        style={{
          backgroundImage: "linear-gradient(180deg, #174D2B 0%, #1d5a33 55%, #345F32 100%)",
        }}
      >
        <div className="border-b border-sidebar-border px-4 py-5">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm">
              <img
                src="/logos/vilanova.png"
                alt="Vila Nova Agroindustrial"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight">Portal Comercial</div>
              <div className="truncate text-xs text-sidebar-foreground/70">
                Vila Nova · dados direto do WK
              </div>
            </div>
          </Link>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visiblePages.map((p) => (
            <Link
              key={p}
              to={PAGE_PATHS[p]}
              className={NAV_ITEM}
              activeProps={{ className: "active" }}
            >
              {PAGE_LABELS[p]}
            </Link>
          ))}
          {access?.isAdmin ? (
            <Link to="/conexao-wk" className={NAV_ITEM} activeProps={{ className: "active" }}>
              Conexão WK
            </Link>
          ) : null}
          {access?.isAdmin && !SEM_LOGIN_CLIENTE ? (
            <Link to="/acessos" className={NAV_ITEM} activeProps={{ className: "active" }}>
              Usuários e Acessos
            </Link>
          ) : null}
        </nav>
        {SEM_LOGIN_CLIENTE ? (
          <div className="border-t border-sidebar-border p-3 text-center text-xs text-white/75">
            Modo sem login (somente nesta máquina)
          </div>
        ) : null}
        <div hidden={SEM_LOGIN_CLIENTE} className="space-y-2 border-t border-sidebar-border p-3">
          <button
            type="button"
            className="w-full rounded-full px-4 py-1.5 text-xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            onClick={() => setTrocarSenha(true)}
          >
            Alterar minha senha
          </button>
          <button
            type="button"
            className="w-full rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/20"
            onClick={() => void handleSignOut()}
          >
            Sair
          </button>
        </div>
      </aside>
      <main
        className="min-w-0 flex-1 overflow-x-hidden p-4 sm:p-6"
        style={{
          backgroundImage:
            "radial-gradient(900px 420px at 15% 0%, rgba(141,191,67,0.14), transparent 60%), radial-gradient(760px 420px at 95% 5%, rgba(231,77,15,0.06), transparent 62%)",
        }}
      >
        <Button
          variant="outline"
          size="icon"
          className="mb-4"
          aria-label={menuHidden ? "Mostrar menu lateral" : "Ocultar menu lateral"}
          title={menuHidden ? "Mostrar menu lateral" : "Ocultar menu lateral"}
          aria-controls="app-sidebar"
          aria-expanded={!menuHidden}
          onClick={() => setMenuHidden((hidden) => !hidden)}
        >
          {menuHidden ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
        {access && !access.isAdmin && access.pages.length === 0 ? (
          <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center">
            <h1 className="text-lg font-semibold">Aguardando liberação</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Sua conta foi criada, mas ainda não tem acesso a nenhuma página. Peça ao administrador
              para liberar seu acesso.
            </p>
          </div>
        ) : (
          <Outlet />
        )}
      </main>
      {trocarSenha ? <MinhaSenhaDialog onClose={() => setTrocarSenha(false)} /> : null}
    </div>
  );
}
