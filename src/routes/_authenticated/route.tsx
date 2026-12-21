import {
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  Link,
  useRouterState,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAccess } from "@/components/page-guard";
import { PAGE_LABELS, PAGE_PATHS, type PageKey } from "@/lib/pages";
import { useEffect, useState, type ComponentType } from "react";
import {
  BarChart3,
  Boxes,
  CalendarClock,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  ClipboardList,
  Contact,
  IdCard,
  FileBarChart2,
  FileText,
  KeyRound,
  LogOut,
  Menu,
  PlugZap,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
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

type Icone = ComponentType<{ className?: string }>;
interface ItemMenu {
  to: string;
  label: string;
  titulo: string;
  icone: Icone;
}

/** Nome curto no menu (o nome completo aparece ao passar o mouse). */
const CURTO: Partial<Record<PageKey, string>> = {
  wk_faturamento: "Faturamento",
  wk_carteira: "Carteira",
  wk_relatorios: "Relatórios",
  wk_ordens: "Ordem de carregamento",
  wk_programacao: "Programação",
  wk_lotes: "Lotes",
  wk_cadencia: "Cadência",
};
const ICONE: Record<PageKey, Icone> = {
  wk_pedidos: ClipboardList,
  wk_notas: FileText,
  wk_faturamento: BarChart3,
  wk_carteira: Wallet,
  wk_relatorios: FileBarChart2,
  wk_ordens: ClipboardCheck,
  wk_programacao: CalendarClock,
  wk_lotes: Boxes,
  wk_cadencia: Truck,
};
const GRUPOS: { titulo: string; paginas: PageKey[] }[] = [
  {
    titulo: "Comercial",
    paginas: ["wk_pedidos", "wk_notas", "wk_faturamento", "wk_carteira", "wk_relatorios"],
  },
  { titulo: "Logística", paginas: ["wk_cadencia", "wk_ordens", "wk_programacao"] },
  { titulo: "Estoque", paginas: ["wk_lotes"] },
];

const CHAVE_MENU = "portal-wk:menu-compacto";
function lerCompacto() {
  try {
    return localStorage.getItem(CHAVE_MENU) === "1";
  } catch {
    return false;
  }
}

function AuthenticatedShell() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { access } = useAccess();
  const [compacto, setCompacto] = useState(lerCompacto);
  const [aberto, setAberto] = useState(false); // menu no celular
  const [trocarSenha, setTrocarSenha] = useState(false);
  const [email, setEmail] = useState("");
  const caminho = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ""));
  }, []);
  // fecha o menu do celular ao trocar de página
  useEffect(() => setAberto(false), [caminho]);

  function alternarCompacto() {
    setCompacto((c) => {
      try {
        localStorage.setItem(CHAVE_MENU, c ? "0" : "1");
      } catch {
        /* sem localStorage */
      }
      return !c;
    });
  }

  async function handleSignOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const pode = (p: PageKey) => Boolean(access?.pages.includes(p));
  const grupos = GRUPOS.map((g) => ({
    titulo: g.titulo,
    itens: g.paginas.filter(pode).map((p): ItemMenu => ({
      to: PAGE_PATHS[p],
      label: CURTO[p] ?? PAGE_LABELS[p],
      titulo: PAGE_LABELS[p],
      icone: ICONE[p],
    })),
  })).filter((g) => g.itens.length);
  const admin: ItemMenu[] = access?.isAdmin
    ? [
        { to: "/conexao-wk", label: "Conexão WK", titulo: "Conexão WK", icone: PlugZap },
        {
          to: "/ambiente-soap",
          label: "Ambiente PROD",
          titulo: "Ambiente PROD",
          icone: PlugZap,
        },
        {
          to: "/nomes-clientes",
          label: "Nomes de clientes",
          titulo: "Nomes de clientes",
          icone: Contact,
        },
        ...(!SEM_LOGIN_CLIENTE
          ? [
              {
                to: "/acessos",
                label: "Usuários e acessos",
                titulo: "Usuários e acessos",
                icone: Users,
              },
            ]
          : []),
      ]
    : [];
  if (pode("wk_cadencia")) {
    const log = grupos.find((g) => g.titulo === "Logística");
    const item: ItemMenu = {
      to: "/motoristas",
      label: "Motoristas",
      titulo: "Cadastro de motoristas",
      icone: IdCard,
    };
    if (log) log.itens.splice(1, 0, item);
  }
  if (admin.length) grupos.push({ titulo: "Administração", itens: admin });

  const atual = grupos.flatMap((g) => g.itens).find((i) => caminho.startsWith(i.to));
  const estreito = compacto && !aberto;
  const inicial = (email || "?").slice(0, 1).toUpperCase();

  return (
    <div className="flex min-h-screen bg-background">
      {/* fundo escuro do menu no celular */}
      {aberto ? (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setAberto(false)}
        />
      ) : null}

      <aside
        id="app-sidebar"
        className={
          "fixed inset-y-0 left-0 z-50 flex flex-col text-sidebar-foreground transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 " +
          (aberto ? "translate-x-0 " : "-translate-x-full ") +
          (estreito ? "w-[72px]" : "w-52")
        }
        style={{
          backgroundImage: "linear-gradient(180deg, #123F23 0%, #174D2B 45%, #1F5A33 100%)",
        }}
      >
        <div
          className={
            "flex h-16 shrink-0 items-center gap-3 border-b border-white/10 " +
            (estreito ? "justify-center px-2" : "px-4")
          }
        >
          <Link to="/" className="flex min-w-0 items-center gap-3" title="Portal Comercial">
            <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-white p-1 shadow-sm">
              <img
                src="/logos/vilanova.png"
                alt="Vila Nova Agroindustrial"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            {!estreito ? (
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-tight text-white">
                  Portal Comercial
                </div>
                <div className="truncate text-[11px] text-white/60">Vila Nova · WK Radar</div>
              </div>
            ) : null}
          </Link>
          <button
            type="button"
            className="ml-auto rounded-md p-1 text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Fechar menu"
            onClick={() => setAberto(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
          {grupos.map((g) => (
            <div key={g.titulo}>
              {estreito ? (
                <div className="mx-auto mb-2 h-px w-8 bg-white/15" />
              ) : (
                <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/45">
                  {g.titulo}
                </div>
              )}
              <div className="space-y-0.5">
                {g.itens.map((i) => {
                  const Ic = i.icone;
                  return (
                    <Link
                      key={i.to}
                      to={i.to}
                      title={i.titulo}
                      className={
                        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white [&.active]:bg-white [&.active]:text-[#174D2B] [&.active]:shadow-sm " +
                        (estreito ? "justify-center px-0" : "")
                      }
                      activeProps={{ className: "active" }}
                    >
                      <Ic className="h-[18px] w-[18px] shrink-0 opacity-90 group-[.active]:text-brand-orange" />
                      {!estreito ? <span className="truncate">{i.label}</span> : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {SEM_LOGIN_CLIENTE ? (
          <div className="border-t border-white/10 p-3 text-center text-xs text-white/75">
            Modo sem login (somente nesta máquina)
          </div>
        ) : (
          <div className="border-t border-white/10 p-3">
            <div
              className={"flex items-center gap-2.5 " + (estreito ? "flex-col" : "")}
              title={email}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-orange text-xs font-bold text-white">
                {inicial}
              </div>
              {!estreito ? (
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-white">{email || "—"}</div>
                  <div className="truncate text-[11px] text-white/55">
                    {access?.perfil ?? (access?.isAdmin ? "Administrador" : "Usuário")}
                  </div>
                </div>
              ) : null}
              <div className={"flex gap-1 " + (estreito ? "flex-col" : "")}>
                <button
                  type="button"
                  className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                  title="Alterar minha senha"
                  aria-label="Alterar minha senha"
                  onClick={() => setTrocarSenha(true)}
                >
                  <KeyRound className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                  title="Sair"
                  aria-label="Sair"
                  onClick={() => void handleSignOut()}
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={alternarCompacto}
          className="hidden h-9 items-center justify-center gap-2 border-t border-white/10 text-xs text-white/60 hover:bg-white/5 hover:text-white lg:flex"
          title={compacto ? "Expandir menu" : "Recolher menu"}
          aria-label={compacto ? "Expandir menu" : "Recolher menu"}
        >
          {compacto ? (
            <ChevronsRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronsLeft className="h-4 w-4" /> Recolher
            </>
          )}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* barra do topo (celular): abre o menu */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card/90 px-4 backdrop-blur lg:hidden">
          <button
            type="button"
            className="rounded-md p-1.5 hover:bg-muted"
            aria-label="Abrir menu"
            aria-controls="app-sidebar"
            aria-expanded={aberto}
            onClick={() => setAberto(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate text-sm font-semibold">
            {atual?.titulo ?? "Portal Comercial"}
          </span>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden px-2 py-2 sm:px-3 lg:px-4 lg:py-3">
          {access && !access.isAdmin && access.pages.length === 0 ? (
            <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center">
              <h1 className="text-lg font-semibold">Aguardando liberação</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Sua conta foi criada, mas ainda não tem acesso a nenhuma página. Peça ao
                administrador para liberar seu acesso.
              </p>
            </div>
          ) : (
            <div className="w-full">
              <Outlet />
            </div>
          )}
        </main>
      </div>
      {trocarSenha ? <MinhaSenhaDialog onClose={() => setTrocarSenha(false)} /> : null}
    </div>
  );
}
