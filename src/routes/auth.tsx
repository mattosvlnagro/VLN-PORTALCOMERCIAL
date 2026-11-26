import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { SEM_LOGIN_CLIENTE } from "@/lib/modo";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  // modo sem login (só local): a tela de login não é usada
  beforeLoad: () => {
    if (SEM_LOGIN_CLIENTE) throw redirect({ to: "/conexao-wk", replace: true });
  },
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "Entrar — Portal Comercial WK" },
      {
        name: "description",
        content: "Acesse o Portal Comercial da Vila Nova.",
      },
      { property: "og:title", content: "Entrar — Portal Comercial WK" },
      {
        property: "og:description",
        content: "Acesse o Portal Comercial da Vila Nova.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

// Acesso só por convite: os usuários são criados pelo administrador em "Usuários e Acessos".
type Mode = "signin" | "forgot";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [pedidoEnviado, setPedidoEnviado] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        navigate({ to: "/" });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
          redirectTo: `${window.location.origin}/reset-password?type=recovery`,
        });
        if (error) console.warn("[recuperar senha]", error.message);
        setPedidoEnviado(true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ocorreu um erro. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  if (pedidoEnviado) {
    return (
      <AuthShell subtitle="Recuperar senha">
        <p className="text-sm leading-relaxed text-[#344b3a]">
          Se o e-mail <span className="font-semibold text-[#102015]">{email}</span> estiver
          cadastrado, enviamos um link para criar uma nova senha. Confira também a caixa de spam.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-[#344b3a]">
          Se o e-mail não chegar, peça ao administrador do portal para definir uma nova senha.
        </p>
        <button
          type="button"
          className={`${BTN_PRIMARY} mt-6`}
          onClick={() => {
            setPedidoEnviado(false);
            setMode("signin");
          }}
        >
          Voltar ao login
        </button>
      </AuthShell>
    );
  }

  const subtitle =
    mode === "signin"
      ? "Acesso restrito a usuários do sistema"
      : "Informe seu e-mail para recuperar a senha";

  return (
    <AuthShell subtitle={subtitle}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email" className={LABEL}>
            E-mail
          </Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nome@vilanova.agr.br"
            className={INPUT}
          />
        </div>
        {mode !== "forgot" ? (
          <div className="space-y-2">
            <Label htmlFor="password" className={LABEL}>
              Senha
            </Label>
            <Input
              id="password"
              type="password"
              required
              minLength={6}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Digite sua senha"
              className={INPUT}
            />
          </div>
        ) : null}

        <button type="submit" className={`${BTN_PRIMARY} mt-3`} disabled={loading}>
          {loading
            ? "Aguarde…"
            : mode === "signin"
              ? "Entrar no sistema"
              : "Enviar link de recuperação"}
        </button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
        {mode === "signin" ? (
          <>
            <button type="button" className={LINK} onClick={() => setMode("forgot")}>
              Esqueci minha senha
            </button>
          </>
        ) : (
          <button type="button" className={LINK} onClick={() => setMode("signin")}>
            ← Voltar ao login
          </button>
        )}
      </div>
    </AuthShell>
  );
}

const LABEL = "text-sm font-semibold text-[#1f3a26]";
const INPUT =
  "h-12 rounded-2xl border-[#102015]/15 bg-white px-4 text-base text-[#102015] shadow-none placeholder:text-[#102015]/40 focus-visible:border-[#569432] focus-visible:ring-4 focus-visible:ring-[#569432]/25";
const BTN_PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[#2E7D32] text-base font-bold text-white shadow-[0_10px_18px_rgba(10,24,14,0.18)] transition-colors hover:bg-[#256b2a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#569432]/40 disabled:cursor-not-allowed disabled:opacity-70";
const LINK = "font-medium text-[#345F32] underline-offset-4 hover:text-[#E74D0F] hover:underline";

function AuthShell({ subtitle, children }: { subtitle: string; children: React.ReactNode }) {
  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10"
      style={{
        background:
          "radial-gradient(900px 520px at 85% 10%, rgba(141,191,67,0.28), transparent 60%)," +
          "radial-gradient(700px 480px at 10% 95%, rgba(231,77,15,0.14), transparent 60%)," +
          "linear-gradient(135deg, #0c1d12 0%, #174D2B 55%, #345F32 100%)",
      }}
    >
      {/* folha decorativa, discreta, no fundo */}
      <svg
        aria-hidden="true"
        viewBox="0 0 200 200"
        className="pointer-events-none absolute -right-24 -bottom-24 h-[520px] w-[520px] text-white/[0.05]"
        fill="currentColor"
      >
        <path d="M100 10C150 40 180 90 160 150c-12 36-48 44-60 40-12 4-48-4-60-40C20 90 50 40 100 10Z" />
      </svg>

      <main className="relative w-full max-w-md rounded-[28px] border border-white/40 bg-[#f3f7f1]/95 p-8 shadow-[0_24px_60px_rgba(0,0,0,0.35)] backdrop-blur sm:p-10">
        <div className="mb-8 flex items-center gap-4">
          <div className="flex h-16 w-24 shrink-0 items-center justify-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-[#102015]/10">
            <img
              src="/logos/vilanova.png"
              alt="Vila Nova Agroindustrial"
              className="max-h-full max-w-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold leading-tight text-[#174D2B]">
              Portal Comercial WK
            </h1>
            <p className="mt-1 text-sm text-[#102015]/65">{subtitle}</p>
          </div>
        </div>

        {children}
      </main>

      <p className="absolute bottom-4 left-0 right-0 text-center text-xs text-white/55">
        Vila Nova Agroindustrial
      </p>
    </div>
  );
}
