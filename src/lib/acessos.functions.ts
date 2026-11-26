/**
 * Usuários, perfis de acesso e permissões (somente administrador).
 * Tabelas no Supabase: profiles, user_roles, perfis_acesso, perfil_paginas, page_permissions.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface PaginaPerm {
  page: string;
  ver: boolean;
  editar: boolean;
}
export interface PerfilAcesso {
  id: string;
  nome: string;
  descricao: string;
  paginas: PaginaPerm[];
}
export interface UsuarioAcesso {
  id: string;
  email: string;
  nome: string;
  criadoEm: string | null;
  ultimoAcesso: string | null;
  bloqueado: boolean;
  admin: boolean;
  perfilId: string | null;
  extras: PaginaPerm[];
}

async function exigeAdmin(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  if (error) throw error;
  if (!(data ?? []).some((r: { role: string }) => r.role === "admin"))
    throw new Error("Somente administradores podem gerenciar acessos.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

const ctxSb = (c: { supabase: unknown }) => c.supabase as SupabaseClient;

/* ------------------------------ leitura ------------------------------ */

export const listarAcessos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sa = await exigeAdmin(ctxSb(context), context.userId);
    const [{ data: auth, error: eA }, roles, profiles, perms, perfis, paginas] = await Promise.all([
      sa.auth.admin.listUsers({ perPage: 1000 }),
      sa.from("user_roles").select("user_id, role"),
      sa.from("profiles").select("id, display_name, perfil_id"),
      sa.from("page_permissions").select("user_id, page_key, allowed, can_edit"),
      sa.from("perfis_acesso").select("id, nome, descricao").order("nome"),
      sa.from("perfil_paginas").select("perfil_id, page_key, pode_ver, pode_editar"),
    ]);
    if (eA) throw eA;
    for (const r of [roles, profiles, perms, perfis, paginas]) if (r.error) throw r.error;

    const usuarios: UsuarioAcesso[] = (auth?.users ?? []).map((u) => {
      const p = (profiles.data ?? []).find((x: { id: string }) => x.id === u.id) as
        { display_name: string | null; perfil_id: string | null } | undefined;
      const banido = (u as { banned_until?: string | null }).banned_until;
      return {
        id: u.id,
        email: u.email ?? "",
        nome: p?.display_name ?? u.email?.split("@")[0] ?? "",
        criadoEm: u.created_at ?? null,
        ultimoAcesso: u.last_sign_in_at ?? null,
        bloqueado: Boolean(banido && Date.parse(banido) > Date.now()),
        admin: (roles.data ?? []).some(
          (r: { user_id: string; role: string }) => r.user_id === u.id && r.role === "admin",
        ),
        perfilId: p?.perfil_id ?? null,
        extras: (perms.data ?? [])
          .filter((x: { user_id: string }) => x.user_id === u.id)
          .map((x: { page_key: string; allowed: boolean; can_edit: boolean }) => ({
            page: x.page_key,
            ver: x.allowed,
            editar: x.can_edit,
          })),
      };
    });
    const listaPerfis: PerfilAcesso[] = (perfis.data ?? []).map(
      (p: { id: string; nome: string; descricao: string | null }) => ({
        id: p.id,
        nome: p.nome,
        descricao: p.descricao ?? "",
        paginas: (paginas.data ?? [])
          .filter((x: { perfil_id: string }) => x.perfil_id === p.id)
          .map((x: { page_key: string; pode_ver: boolean; pode_editar: boolean }) => ({
            page: x.page_key,
            ver: x.pode_ver,
            editar: x.pode_editar,
          })),
      }),
    );
    usuarios.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return { usuarios, perfis: listaPerfis, eu: context.userId };
  });

/* ------------------------------ usuários ------------------------------ */

export const criarUsuarioAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (i: {
      email: string;
      nome: string;
      senha: string;
      perfilId: string | null;
      admin: boolean;
    }) => ({
      email: String(i?.email ?? "")
        .trim()
        .toLowerCase(),
      nome: String(i?.nome ?? "").trim(),
      senha: String(i?.senha ?? ""),
      perfilId: i?.perfilId ? String(i.perfilId) : null,
      admin: Boolean(i?.admin),
    }),
  )
  .handler(async ({ data, context }) => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) throw new Error("E-mail inválido.");
    if (data.senha.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
    const sa = await exigeAdmin(ctxSb(context), context.userId);
    const { data: criado, error } = await sa.auth.admin.createUser({
      email: data.email,
      password: data.senha,
      email_confirm: true,
      user_metadata: { display_name: data.nome || data.email.split("@")[0] },
    });
    if (error)
      throw new Error(
        /already/i.test(error.message) ? "Este e-mail já tem acesso." : error.message,
      );
    const id = criado.user.id;
    // o trigger cria o profile; garante nome e perfil
    const { error: eP } = await sa
      .from("profiles")
      .upsert({ id, email: data.email, display_name: data.nome || null, perfil_id: data.perfilId });
    if (eP) throw eP;
    if (data.admin) {
      const { error: eR } = await sa.from("user_roles").insert({ user_id: id, role: "admin" });
      if (eR) throw eR;
    }
    return { id };
  });

export const atualizarUsuarioAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (i: {
      userId: string;
      nome?: string;
      perfilId?: string | null;
      admin?: boolean;
      bloqueado?: boolean;
      senha?: string;
    }) => i,
  )
  .handler(async ({ data, context }) => {
    const sa = await exigeAdmin(ctxSb(context), context.userId);
    const proprio = data.userId === context.userId;
    if (proprio && (data.admin === false || data.bloqueado === true))
      throw new Error("Você não pode tirar o seu próprio acesso de administrador nem se bloquear.");

    if (data.nome !== undefined || data.perfilId !== undefined) {
      const campos: Record<string, unknown> = {};
      if (data.nome !== undefined) campos["display_name"] = data.nome.trim() || null;
      if (data.perfilId !== undefined) campos["perfil_id"] = data.perfilId || null;
      const { error } = await sa.from("profiles").update(campos).eq("id", data.userId);
      if (error) throw error;
    }
    if (data.admin !== undefined) {
      if (data.admin) {
        const { error } = await sa
          .from("user_roles")
          .upsert({ user_id: data.userId, role: "admin" }, { onConflict: "user_id,role" });
        if (error) throw error;
      } else {
        const { error } = await sa
          .from("user_roles")
          .delete()
          .eq("user_id", data.userId)
          .eq("role", "admin");
        if (error) throw error;
      }
    }
    if (data.bloqueado !== undefined || data.senha) {
      if (data.senha && data.senha.length < 8)
        throw new Error("A senha precisa ter pelo menos 8 caracteres.");
      const { error } = await sa.auth.admin.updateUserById(data.userId, {
        ...(data.senha ? { password: data.senha } : {}),
        ...(data.bloqueado !== undefined
          ? { ban_duration: data.bloqueado ? "876000h" : "none" }
          : {}),
      });
      if (error) throw error;
    }
    return { ok: true };
  });

/** Liberação extra de uma página para um usuário (além do perfil). */
export const salvarPermissaoExtra = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { userId: string; page: string; ver: boolean; editar: boolean }) => ({
    userId: String(i?.userId ?? ""),
    page: String(i?.page ?? ""),
    ver: Boolean(i?.ver) || Boolean(i?.editar),
    editar: Boolean(i?.editar),
  }))
  .handler(async ({ data, context }) => {
    const sa = await exigeAdmin(ctxSb(context), context.userId);
    if (!data.ver) {
      const { error } = await sa
        .from("page_permissions")
        .delete()
        .eq("user_id", data.userId)
        .eq("page_key", data.page);
      if (error) throw error;
    } else {
      const { error } = await sa
        .from("page_permissions")
        .upsert(
          { user_id: data.userId, page_key: data.page, allowed: true, can_edit: data.editar },
          { onConflict: "user_id,page_key" },
        );
      if (error) throw error;
    }
    return { ok: true };
  });

/* ------------------------------ perfis ------------------------------ */

export const salvarPerfilAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (i: { id?: string | null; nome: string; descricao: string; paginas: PaginaPerm[] }) => ({
      id: i?.id ? String(i.id) : null,
      nome: String(i?.nome ?? "").trim(),
      descricao: String(i?.descricao ?? "").trim(),
      paginas: (Array.isArray(i?.paginas) ? i.paginas : []).map((p) => ({
        page: String(p.page),
        ver: Boolean(p.ver) || Boolean(p.editar),
        editar: Boolean(p.editar),
      })),
    }),
  )
  .handler(async ({ data, context }) => {
    if (!data.nome) throw new Error("Informe o nome do perfil.");
    const sa = await exigeAdmin(ctxSb(context), context.userId);
    let id = data.id;
    if (id) {
      const { error } = await sa
        .from("perfis_acesso")
        .update({ nome: data.nome, descricao: data.descricao || null })
        .eq("id", id);
      if (error) throw error;
    } else {
      const { data: novo, error } = await sa
        .from("perfis_acesso")
        .insert({ nome: data.nome, descricao: data.descricao || null })
        .select("id")
        .single();
      if (error)
        throw new Error(
          /duplicate/i.test(error.message) ? "Já existe um perfil com esse nome." : error.message,
        );
      id = (novo as { id: string }).id;
    }
    // páginas do perfil: grava as marcadas e remove as desmarcadas
    const marcadas = data.paginas.filter((p) => p.ver);
    if (marcadas.length) {
      const { error } = await sa.from("perfil_paginas").upsert(
        marcadas.map((p) => ({
          perfil_id: id,
          page_key: p.page,
          pode_ver: true,
          pode_editar: p.editar,
        })),
        { onConflict: "perfil_id,page_key" },
      );
      if (error) throw error;
    }
    const desmarcadas = data.paginas.filter((p) => !p.ver).map((p) => p.page);
    if (desmarcadas.length) {
      const { error } = await sa
        .from("perfil_paginas")
        .delete()
        .eq("perfil_id", id)
        .in("page_key", desmarcadas);
      if (error) throw error;
    }
    return { id };
  });
