/**
 * Quem pode usar as funções do WK.
 *  - Modo sem login (só local, ver modo.ts): libera.
 *  - Caso contrário: exige login do Supabase e, por padrão, usuário administrador
 *    (ou a página informada liberada em page_permissions).
 */
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { semLoginServidor } from "./modo";
import {
  PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  PUBLIC_SUPABASE_URL,
} from "@/integrations/supabase/public-config";
import type { PageKey } from "./pages";

/** `pagina`: uma página ou uma lista (basta ter acesso a uma delas). */
export async function garanteAcessoWk(pagina?: PageKey | PageKey[]): Promise<void> {
  if (semLoginServidor()) return;

  const url = import.meta.env["VITE_SUPABASE_URL"] || PUBLIC_SUPABASE_URL;
  const chave = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const auth = getRequest()?.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token.split(".").length !== 3) throw new Error("Faça login para continuar.");

  const supabase = createClient(url, chave, {
    global: { headers: { Authorization: `Bearer ${token}`, apikey: chave } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  const userId = data?.claims?.sub;
  if (error || !userId) throw new Error("Sessão inválida. Faça login de novo.");

  const { getPageAccess } = await import("./access.server");
  const a = await getPageAccess(supabase, userId);
  if (a.isAdmin) return;
  const lista = Array.isArray(pagina) ? pagina : pagina ? [pagina] : [];
  if (lista.some((p) => a.pages.includes(p))) return;
  throw new Error("Acesso não liberado.");
}
