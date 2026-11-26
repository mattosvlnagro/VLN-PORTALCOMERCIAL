import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface AccessInfo {
  isAdmin: boolean;
  isCarrier: boolean;
  carrierName?: string | null;
  pages: string[];
  userId: string;
}

export const getMyAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getPageAccess } = await import("./access.server");
    const a = await getPageAccess(context.supabase, context.userId);
    return { ...a, userId: context.userId };
  });

export interface AdminUserRow {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string | null;
  role: "admin" | "user";
  pages: string[];
}

export const listAdminUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: myRoles, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw error;
    if (!(myRoles ?? []).some((r) => r.role === "admin")) {
      throw new Error("Somente administradores podem acessar esta área.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.listUsers();
    if (authErr) throw authErr;
    const { data: allRoles, error: rolesErr } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role");
    if (rolesErr) throw rolesErr;
    const { data: perms, error: permsErr } = await supabaseAdmin
      .from("page_permissions")
      .select("user_id, page_key, allowed");
    if (permsErr) throw permsErr;
    const { data: profiles, error: profErr } = await supabaseAdmin
      .from("profiles")
      .select("id, display_name");
    if (profErr) throw profErr;
    // Transportadoras aparecem na seção própria, não na lista de usuários internos.
    const { data: carriers } = await supabaseAdmin
      .from("transportadoras" as never)
      .select("user_id");
    const { data: logins } = await supabaseAdmin
      .from("transportadora_usuarios" as never)
      .select("user_id");
    const carrierIds = new Set([
      ...((carriers ?? []) as { user_id: string | null }[]).map((c) => c.user_id),
      ...((logins ?? []) as { user_id: string }[]).map((c) => c.user_id),
    ]);

    return authData.users
      .filter((u) => !carrierIds.has(u.id))
      .map<AdminUserRow>((u) => ({
        id: u.id,
        email: u.email ?? null,
        displayName:
          profiles?.find((p) => p.id === u.id)?.display_name ?? u.email?.split("@")[0] ?? null,
        createdAt: u.created_at ?? null,
        role: (allRoles ?? []).some((r) => r.user_id === u.id && r.role === "admin")
          ? "admin"
          : "user",
        pages: (perms ?? []).filter((p) => p.user_id === u.id && p.allowed).map((p) => p.page_key),
      }));
  });

export const setPagePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; pageKey: string; allowed: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { data: myRoles, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw error;
    if (!(myRoles ?? []).some((r) => r.role === "admin")) {
      throw new Error("Somente administradores podem alterar acessos.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.allowed) {
      const { error: upErr } = await supabaseAdmin
        .from("page_permissions")
        .upsert(
          { user_id: data.userId, page_key: data.pageKey, allowed: true },
          { onConflict: "user_id,page_key" },
        );
      if (upErr) throw upErr;
    } else {
      const { error: delErr } = await supabaseAdmin
        .from("page_permissions")
        .delete()
        .eq("user_id", data.userId)
        .eq("page_key", data.pageKey);
      if (delErr) throw delErr;
    }
    return { ok: true };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; role: "admin" | "user" }) => input)
  .handler(async ({ data, context }) => {
    if (data.userId === context.userId) {
      throw new Error("Você não pode alterar o seu próprio papel.");
    }
    const { data: myRoles, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw error;
    if (!(myRoles ?? []).some((r) => r.role === "admin")) {
      throw new Error("Somente administradores podem alterar papéis.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: delErr } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.userId);
    if (delErr) throw delErr;
    const { error: insErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: data.userId, role: data.role });
    if (insErr) throw insErr;
    return { ok: true };
  });
