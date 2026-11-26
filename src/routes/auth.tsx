import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { SEM_LOGIN_CLIENTE } from "@/lib/modo";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { pedirNovaSenha, solicitarAcessoTransportadora } from "@/lib/usuarios.functions";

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
        content: "Acesse o sistema de carteira e faturamento da Vila Nova.",
      },
      { property: "og:title", content: "Entrar — Portal Comercial WK" },
      {
        property: "og:description",
        content: "Acesse o sistema de carteira e faturamento da Vila Nova.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

type Mode = "signin" | "signup" | "forgot" | "transportadora";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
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
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (data.session) {
          navigate({ to: "/" });
        } else {
          setAwaitingConfirm(true);
        }
      } else {
        // 1) link por e-mail; 2) pedido para a Vila Nova (caso o e-mail não chegue)
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
          redirectTo: `${window.location.origin}/reset-password?type=recovery`,
        });
        await pedirNovaSenha({ data: { email } });
        if (error) console.warn("[recuperar senha]", error.message);
        setPedidoEnviado(true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ocorreu um erro. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  if (awaitingConfirm) {
    return (
      <AuthShell subtitle="Confirme seu e-mail">
        <p className="text-sm leading-relaxed text-[#344b3a]">
          Enviamos um link de confirmação para{" "}
          <span className="font-semibold text-[#102015]">{email}</span>. Clique no link para ativar
          sua conta e depois faça login.
        </p>
        <button
          type="button"
          className={`${BTN_PRIMARY} mt-6`}
          onClick={() => {
            setAwaitingConfirm(false);
            setMode("signin");
          }}
        >
          Voltar ao login
        </button>
      </AuthShell>
    );
  }

  if (pedidoEnviado) {
    return (
      <AuthShell subtitle="Recuperar senha">
        <p className="text-sm leading-relaxed text-[#344b3a]">
          Se o e-mail <span className="font-semibold text-[#102015]">{email}</span> estiver
          cadastrado, enviamos um link para criar uma nova senha. Confira também a caixa de spam.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-[#344b3a]">
          Se o e-mail não chegar, não precisa fazer nada: o seu pedido já foi registrado e a Vila
          Nova vai definir uma nova senha e te avisar.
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

  if (mode === "transportadora") {
    return (
      <AuthShell subtitle="Acesso para transportadoras">
        <PedidoTransportadora
          onVoltar={() => setMode("signin")}
          onEntrou={() => navigate({ to: "/" })}
        />
      </AuthShell>
    );
  }

  const subtitle =
    mode === "signin"
      ? "Acesso restrito a usuários do sistema"
      : mode === "signup"
        ? "Criar nova conta de acesso"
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
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "Mínimo de 6 caracteres" : "Digite sua senha"}
              className={INPUT}
            />
          </div>
        ) : null}

        <button type="submit" className={`${BTN_PRIMARY} mt-3`} disabled={loading}>
          {loading
            ? "Aguarde…"
            : mode === "signin"
              ? "Entrar no sistema"
              : mode === "signup"
                ? "Criar conta"
                : "Enviar link de recuperação"}
        </button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
        {mode === "signin" ? (
          <>
            <button type="button" className={LINK} onClick={() => setMode("forgot")}>
              Esqueci minha senha
            </button>
            <span className="text-[#102015]/25">•</span>
            <button type="button" className={LINK} onClick={() => setMode("signup")}>
              Criar conta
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

/** Transportadora cria o próprio acesso (e-mail confirmado na hora) e aguarda liberação. */
function PedidoTransportadora({
  onVoltar,
  onEntrou,
}: {
  onVoltar: () => void;
  onEntrou: () => void;
}) {
  const [f, setF] = useState({
    razao_social: "",
    cnpj: "",
    contato: "",
    telefone: "",
    email: "",
    senha: "",
    senha2: "",
  });
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (f.senha !== f.senha2) {
      toast.error("As senhas não conferem.");
      return;
    }
    setLoading(true);
    try {
      await solicitarAcessoTransportadora({
        data: {
          razao_social: f.razao_social,
          cnpj: f.cnpj,
          contato: f.contato,
          telefone: f.telefone,
          email: f.email,
          senha: f.senha,
        },
      });
      const { error } = await supabase.auth.signInWithPassword({
        email: f.email.trim().toLowerCase(),
        password: f.senha,
      });
      toast.success("Cadastro enviado! A Vila Nova vai liberar o seu acesso.");
      if (!error) onEntrou();
      else onVoltar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível enviar.");
    } finally {
      setLoading(false);
    }
  }

  const campo = (
    id: keyof typeof f,
    label: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`t-${id}`} className={LABEL}>
        {label}
      </Label>
      <Input id={`t-${id}`} value={f[id]} onChange={set(id)} className={INPUT} {...extra} />
    </div>
  );

  return (
    <>
      <p className="mb-4 text-sm leading-relaxed text-[#344b3a]">
        Cadastre a sua transportadora para acompanhar as suas viagens, enviar os comprovantes de
        entrega de cada nota e informar onde está a carga. O acesso é liberado pela Vila Nova.
      </p>
      <form onSubmit={enviar} className="space-y-3">
        {campo("razao_social", "Razão social", { required: true, maxLength: 200 })}
        {campo("cnpj", "CNPJ", { required: true, inputMode: "numeric", maxLength: 20 })}
        <div className="grid grid-cols-2 gap-3">
          {campo("contato", "Seu nome", { maxLength: 120 })}
          {campo("telefone", "Telefone / WhatsApp", { maxLength: 40 })}
        </div>
        {campo("email", "E-mail (será o seu login)", {
          type: "email",
          required: true,
          autoComplete: "email",
        })}
        <div className="grid grid-cols-2 gap-3">
          {campo("senha", "Senha", {
            type: "password",
            required: true,
            minLength: 8,
            autoComplete: "new-password",
            placeholder: "Mín. 8 caracteres",
          })}
          {campo("senha2", "Repita a senha", {
            type: "password",
            required: true,
            minLength: 8,
            autoComplete: "new-password",
          })}
        </div>
        <button type="submit" className={`${BTN_PRIMARY} mt-3`} disabled={loading}>
          {loading ? "Enviando…" : "Solicitar acesso"}
        </button>
      </form>
      <div className="mt-5 text-center text-sm">
        <button type="button" className={LINK} onClick={onVoltar}>
          ← Voltar ao login
        </button>
      </div>
    </>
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
