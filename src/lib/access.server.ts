import type { SupabaseClient } from "@supabase/supabase-js";
import { PAGE_KEYS, type PageKey } from "./pages";

export interface PageAccess {
  isAdmin: boolean;
  /** mantido por compatibilidade (este portal não tem acesso de transportadora) */
  isCarrier: boolean;
  carrierName?: string | null;
  /** páginas que o usuário pode ver */
  pages: string[];
  /** páginas em que o usuário pode editar (quando a edição existir) */
  editPages: string[];
  /** nome do perfil de acesso do usuário */
  perfil: string | null;
}

/**
 * Acesso = papel administrador (tudo) OU perfil de acesso (páginas do perfil)
 * + liberações extras do próprio usuário (page_permissions).
 */
export async function getPageAccess(supabase: SupabaseClient, userId: string): Promise<PageAccess> {
  const { data: roles, error: e1 } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (e1) throw e1;
  const isAdmin = (roles ?? []).some((r: { role: string }) => r.role === "admin");
  if (isAdmin) {
    return {
      isAdmin,
      isCarrier: false,
      pages: [...PAGE_KEYS, "acessos"],
      editPages: [...PAGE_KEYS],
      perfil: "Administrador",
    };
  }

  const ver = new Set<string>();
  const editar = new Set<string>();

  const { data: prof } = await supabase
    .from("profiles")
    .select("perfil_id, perfis_acesso(nome, perfil_paginas(page_key, pode_ver, pode_editar))")
    .eq("id", userId)
    .maybeSingle();
  const perfil = (
    prof as unknown as {
      perfis_acesso?: {
        nome?: string;
        perfil_paginas?: { page_key: string; pode_ver: boolean; pode_editar: boolean }[];
      } | null;
    } | null
  )?.perfis_acesso;
  for (const p of perfil?.perfil_paginas ?? []) {
    if (p.pode_ver) ver.add(p.page_key);
    if (p.pode_editar) editar.add(p.page_key);
  }

  const { data: perms, error: e2 } = await supabase
    .from("page_permissions")
    .select("page_key, allowed, can_edit")
    .eq("user_id", userId);
  if (e2) throw e2;
  for (const p of (perms ?? []) as { page_key: string; allowed: boolean; can_edit: boolean }[]) {
    if (p.allowed) ver.add(p.page_key);
    if (p.can_edit) editar.add(p.page_key);
  }

  return {
    isAdmin: false,
    isCarrier: false,
    pages: [...ver],
    editPages: [...editar].filter((k) => ver.has(k)),
    perfil: perfil?.nome ?? null,
  };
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
