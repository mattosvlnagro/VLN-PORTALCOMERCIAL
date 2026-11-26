import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_KEYS, type PageKey } from "./pages";

export interface PageAccess {
  isAdmin: boolean;
  isCarrier: boolean;
  /** razão social da transportadora logada */
  carrierName?: string | null;
  pages: string[];
}

export async function getPageAccess(supabase: SupabaseClient, userId: string): Promise<PageAccess> {
  // Transportadoras não usam este portal: o login funciona, mas nenhuma página é liberada.
  const { data: vinc } = await supabase
    .from("transportadora_usuarios" as never)
    .select("transportadoras(id, ativo, razao_social)")
    .eq("user_id", userId)
    .maybeSingle();
  const { data: principal } = vinc
    ? { data: null }
    : await supabase
        .from("transportadoras" as never)
        .select("id, ativo, razao_social")
        .eq("user_id", userId)
        .maybeSingle();
  const carrier =
    ((vinc as { transportadoras?: unknown } | null)?.transportadoras as
      { ativo: boolean; razao_social: string | null } | null | undefined) ??
    (principal as { ativo: boolean; razao_social: string | null } | null);
  if (vinc || carrier) {
    const c = carrier ?? { ativo: false, razao_social: null };
    return {
      isAdmin: false,
      isCarrier: true,
      carrierName: c.razao_social ?? null,
      pages: [],
    };
  }
  const { data: roles, error: e1 } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (e1) throw e1;
  const isAdmin = (roles ?? []).some((r) => r.role === "admin");
  if (isAdmin) {
    return { isAdmin, isCarrier: false, pages: [...PAGE_KEYS, "acessos"] };
  }
  const { data: perms, error: e2 } = await supabase
    .from("page_permissions")
    .select("page_key")
    .eq("user_id", userId)
    .eq("allowed", true);
  if (e2) throw e2;
  return { isAdmin, isCarrier: false, pages: (perms ?? []).map((p) => p.page_key) };
}

export async function assertPageAccess(
  supabase: SupabaseClient,
  userId: string,
  page: PageKey,
): Promise<void> {
  const access = await getPageAccess(supabase, userId);
  if (!access.pages.includes(page)) {
    throw new Error(`Acesso não liberado para a página "${page}".`);
  }
}
