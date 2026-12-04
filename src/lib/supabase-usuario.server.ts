/**
 * Supabase com o login do usuário (as regras de acesso RLS valem) — só no servidor.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** Avisado ao navegador quando, no modo sem login local, falta entrar com o usuário. */
export const PRECISA_LOGIN = "ORDENS_PRECISA_LOGIN";

export async function sbDoUsuario(): Promise<{ sb: SupabaseClient; email: string }> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const auth = getRequest()?.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const temToken = token.split(".").length === 3;

  if (!temToken) {
    const { semLoginServidor } = await import("./modo");
    if (!semLoginServidor()) throw new Error("Faça login para continuar.");
    // modo sem login (só no npm run dev local): usa a chave de serviço, se existir no .env;
    // senão a página pede o login do usuário só para as Ordens
    const { envServidor } = await import("./env.server");
    if (!envServidor("SUPABASE_SERVICE_ROLE_KEY")) throw new Error(PRECISA_LOGIN);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return { sb: supabaseAdmin as unknown as SupabaseClient, email: "local (sem login)" };
  }

  const { createClient } = await import("@supabase/supabase-js");
  const { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } =
    await import("@/integrations/supabase/public-config");
  const url = import.meta.env["VITE_SUPABASE_URL"] || PUBLIC_SUPABASE_URL;
  const chave = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const sb = createClient(url, chave, {
    global: { headers: { Authorization: `Bearer ${token}`, apikey: chave } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw new Error("Sessão inválida. Faça login de novo.");
  return { sb, email: String(data.claims["email"] ?? "") };
}

// peso por unidade (kg) dos produtos: muda pouco, guarda 1 hora
let cachePesos: { ate: number; v: Record<string, number> } | null = null;

/** codigo do produto → kg por unidade (tabela produtos_peso do Supabase). */
export async function pesosDoSupabase(): Promise<Record<string, number>> {
  if (cachePesos && cachePesos.ate > Date.now()) return cachePesos.v;
  try {
    const { sb } = await sbDoUsuario();
    const { data, error } = await sb.from("produtos_peso").select("codigo, kg_por_unidade");
    if (error) throw error;
    const v = Object.fromEntries(
      (data ?? []).map((r: { codigo: string; kg_por_unidade: number | string }) => [
        r.codigo,
        Number(r.kg_por_unidade),
      ]),
    );
    cachePesos = { ate: Date.now() + 60 * 60 * 1000, v };
    return v;
  } catch {
    return cachePesos?.v ?? {}; // sem Supabase: segue com as regras fixas e a descrição
  }
}
