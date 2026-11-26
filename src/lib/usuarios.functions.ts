/**
 * Criação de usuários com o e-mail já confirmado (sem link de confirmação):
 *  - administrador cria usuário interno ou de transportadora com senha inicial;
 *  - transportadora pede acesso na tela de login (fica aguardando liberação);
 *  - administrador libera/suspende transportadoras e redefine senhas.
 * Usa a chave service_role somente no servidor.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

const limpo = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length ? s : null;
};
const soDigitos = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");
const emailValido = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;

function validaSenha(senha: unknown): string {
  const s = typeof senha === "string" ? senha : "";
  if (s.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
  if (s.length > 72) throw new Error("A senha pode ter no máximo 72 caracteres.");
  return s;
}

function validaCnpj(v: unknown, obrigatorio: boolean): string | null {
  const d = soDigitos(v);
  if (!d) {
    if (obrigatorio) throw new Error("Informe o CNPJ da transportadora.");
    return null;
  }
  if (d.length !== 14 && d.length !== 11) throw new Error("CNPJ (ou CPF) inválido.");
  return d;
}

/** Outros CNPJs (matriz/filiais) separados por vírgula, espaço ou linha; aceita a raiz (8 dígitos). */
function validaCnpjs(v: unknown): string[] {
  const lista = String(v ?? "")
    .split(/[\s,;]+/)
    .map((x) => x.replace(/[^0-9]/g, ""))
    .filter(Boolean);
  for (const d of lista) {
    if (![8, 11, 14].includes(d.length))
      throw new Error(`CNPJ inválido: ${d} (use 14 dígitos, ou 8 para a raiz da empresa).`);
  }
  return [...new Set(lista)].slice(0, 30);
}

async function admin(): Promise<Sb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function exigeAdmin(context: { supabase: unknown; userId: string }) {
  const { data, error } = await (context.supabase as Sb)
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  if (error) throw new Error(error.message);
  if (!((data ?? []) as { role: string }[]).some((r) => r.role === "admin")) {
    throw new Error("Somente administradores podem fazer isso.");
  }
}

/** Procura um login pelo e-mail (até 5.000 usuários). */
async function usuarioPorEmail(sa: Sb, email: string): Promise<{ id: string } | null> {
  for (let page = 1; page <= 5; page++) {
    const { data, error } = await sa.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const users = (data?.users ?? []) as { id: string; email?: string }[];
    const u = users.find((x) => (x.email ?? "").toLowerCase() === email);
    if (u) return { id: u.id };
    if (users.length < 1000) break;
  }
  return null;
}

/** Cria o login já confirmado; se o e-mail existir, devolve null. */
async function criarLogin(
  sa: Sb,
  email: string,
  senha: string,
  nome: string | null,
): Promise<string | null> {
  const { data, error } = await sa.auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: nome ? { display_name: nome } : {},
  });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return null;
    throw new Error(error.message);
  }
  return String(data.user.id);
}

/** Liga o login à transportadora (um login pertence a uma só transportadora). */
async function vincularLogin(sa: Sb, transportadoraId: string, userId: string, email: string) {
  const { data: outro } = await sa
    .from("transportadora_usuarios")
    .select("transportadora_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (outro && (outro as { transportadora_id: string }).transportadora_id !== transportadoraId)
    throw new Error("Este e-mail já é login de outra transportadora.");
  const { error } = await sa
    .from("transportadora_usuarios")
    .upsert(
      { user_id: userId, transportadora_id: transportadoraId, email },
      { onConflict: "user_id" },
    );
  if (error) throw new Error(error.message);
  // o primeiro login vira o principal
  await sa
    .from("transportadoras")
    .update({ user_id: userId })
    .eq("id", transportadoraId)
    .is("user_id", null);
}

/* ------------------------------ Transportadora pede acesso ------------------------------ */

export interface SolicitacaoInput {
  razao_social: string;
  cnpj: string;
  contato?: string;
  telefone?: string;
  email: string;
  senha: string;
}

/** Tela de login: a transportadora cria o próprio acesso (e-mail confirmado na hora). */
export const solicitarAcessoTransportadora = createServerFn({ method: "POST" })
  .inputValidator((input: SolicitacaoInput) => input)
  .handler(async ({ data }) => {
    const email = String(data.email ?? "")
      .trim()
      .toLowerCase();
    if (!emailValido(email)) throw new Error("Informe um e-mail válido.");
    const razao = limpo(data.razao_social);
    if (!razao || razao.length > 200) throw new Error("Informe a razão social.");
    const cnpj = validaCnpj(data.cnpj, true);
    const senha = validaSenha(data.senha);
    const sa = await admin();

    // trava simples contra abuso
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await sa
      .from("transportadoras")
      .select("id", { count: "exact", head: true })
      .is("aprovado_em", null)
      .gte("created_at", desde);
    if ((count ?? 0) >= 30) throw new Error("Muitos pedidos hoje. Tente novamente amanhã.");

    const { data: mesmoCnpj } = await sa
      .from("transportadoras")
      .select("id, user_id, cnpj")
      .not("user_id", "is", null);
    if (((mesmoCnpj ?? []) as { cnpj: string | null }[]).some((t) => soDigitos(t.cnpj) === cnpj)) {
      throw new Error(
        "Este CNPJ já tem acesso. Entre com o e-mail cadastrado ou fale com a Vila Nova.",
      );
    }

    const userId = await criarLogin(sa, email, senha, limpo(data.contato) ?? razao);
    if (!userId) {
      throw new Error(
        "Este e-mail já tem cadastro. Entre com sua senha ou use “Esqueci minha senha”.",
      );
    }

    const campos = {
      razao_social: razao.slice(0, 200),
      cnpj,
      email,
      telefone: limpo(data.telefone)?.slice(0, 40) ?? null,
      contato: limpo(data.contato)?.slice(0, 120) ?? null,
    };
    // o banco já vincula o login a um cadastro existente com o mesmo e-mail
    const { data: vinculada } = await sa
      .from("transportadoras")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    const res = vinculada
      ? await sa
          .from("transportadoras")
          .update(campos)
          .eq("id", (vinculada as { id: string }).id)
          .select("id")
          .single()
      : await sa
          .from("transportadoras")
          .insert({ ...campos, user_id: userId, ativo: false, aprovado_em: null })
          .select("id")
          .single();
    if (res.error) {
      await sa.auth.admin.deleteUser(userId).catch(() => undefined);
      throw new Error(res.error.message);
    }
    await vincularLogin(sa, String((res.data as { id: string }).id), userId, email);
    return { ok: true };
  });

/* ------------------------------ Administração ------------------------------ */

export interface TranspAcesso {
  id: string;
  razao_social: string;
  cnpj: string | null;
  /** outros CNPJs (matriz/filiais) ou raiz de 8 dígitos */
  cnpjs_extras: string[];
  email: string | null;
  telefone: string | null;
  contato: string | null;
  ativo: boolean;
  aprovado_em: string | null;
  created_at: string;
  user_id: string | null;
  confirmado: boolean;
  ultimo_acesso: string | null;
  viagens: number;
  /** todos os logins (e-mails) que entram como esta transportadora */
  logins: LoginTransp[];
}

export interface LoginTransp {
  user_id: string;
  email: string | null;
  principal: boolean;
  confirmado: boolean;
  ultimo_acesso: string | null;
}

export const listTransportadorasAcesso = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigeAdmin(context);
    const sa = await admin();
    const [t, v, u, l] = await Promise.all([
      sa.from("transportadoras").select("*").order("razao_social"),
      sa.from("viagens").select("transportadora_id").neq("status", "cancelada"),
      sa.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      sa.from("transportadora_usuarios").select("user_id, transportadora_id, email, created_at"),
    ]);
    const vinculos = (l.data ?? []) as {
      user_id: string;
      transportadora_id: string;
      email: string | null;
      created_at: string;
    }[];
    if (t.error) throw new Error(t.error.message);
    const porViagem = new Map<string, number>();
    for (const x of (v.data ?? []) as { transportadora_id: string | null }[]) {
      if (x.transportadora_id)
        porViagem.set(x.transportadora_id, (porViagem.get(x.transportadora_id) ?? 0) + 1);
    }
    const users = new Map(
      (
        (u.data?.users ?? []) as {
          id: string;
          email?: string | null;
          email_confirmed_at?: string | null;
          last_sign_in_at?: string | null;
        }[]
      ).map((x) => [x.id, x]),
    );
    return ((t.data ?? []) as Record<string, unknown>[]).map<TranspAcesso>((r) => {
      const uid = (r["user_id"] as string | null) ?? null;
      const usr = uid ? users.get(uid) : undefined;
      return {
        id: String(r["id"]),
        razao_social: String(r["razao_social"] ?? ""),
        cnpj: (r["cnpj"] as string | null) ?? null,
        cnpjs_extras: (r["cnpjs_extras"] as string[] | null) ?? [],
        email: (r["email"] as string | null) ?? null,
        telefone: (r["telefone"] as string | null) ?? null,
        contato: (r["contato"] as string | null) ?? null,
        ativo: Boolean(r["ativo"]),
        aprovado_em: (r["aprovado_em"] as string | null) ?? null,
        created_at: String(r["created_at"]),
        user_id: uid,
        confirmado: Boolean(usr?.email_confirmed_at),
        ultimo_acesso: usr?.last_sign_in_at ?? null,
        viagens: porViagem.get(String(r["id"])) ?? 0,
        logins: vinculos
          .filter((x) => x.transportadora_id === String(r["id"]))
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((x) => {
            const us = users.get(x.user_id);
            return {
              user_id: x.user_id,
              email: us?.email ?? x.email,
              principal: x.user_id === uid,
              confirmado: Boolean(us?.email_confirmed_at),
              ultimo_acesso: us?.last_sign_in_at ?? null,
            };
          }),
      };
    });
  });

export interface NovoUsuarioInput {
  tipo: "interno" | "transportadora";
  email: string;
  senha: string;
  nome?: string;
  razao_social?: string;
  cnpj?: string;
  /** outros CNPJs da transportadora, separados por vírgula */
  cnpjs_extras?: string;
  telefone?: string;
  contato?: string;
  /** usuário interno: páginas liberadas */
  paginas?: string[];
}

/** Administrador cria o acesso com senha inicial e e-mail já confirmado. */
export const criarUsuario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: NovoUsuarioInput) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const email = String(data.email ?? "")
      .trim()
      .toLowerCase();
    if (!emailValido(email)) throw new Error("Informe um e-mail válido.");
    const senha = validaSenha(data.senha);
    const sa = await admin();

    if (data.tipo === "transportadora") {
      const razao = limpo(data.razao_social);
      if (!razao) throw new Error("Informe a razão social.");
      const cnpj = validaCnpj(data.cnpj, false);
      const extras = validaCnpjs(data.cnpjs_extras).filter((x) => x !== cnpj);
      let userId = await criarLogin(sa, email, senha, limpo(data.contato) ?? razao);
      let aviso = "Acesso criado. Envie o e-mail e a senha para a transportadora.";
      if (!userId) {
        const existente = await usuarioPorEmail(sa, email);
        if (!existente) throw new Error("Não foi possível criar o login.");
        const { data: interno } = await sa
          .from("page_permissions")
          .select("id")
          .eq("user_id", existente.id)
          .limit(1);
        if ((interno ?? []).length)
          throw new Error("Este e-mail é de um usuário interno: use outro e-mail.");
        userId = existente.id;
        await sa.auth.admin.updateUserById(userId, { password: senha, email_confirm: true });
        aviso = "Este e-mail já tinha login: a senha foi trocada pela informada.";
      }
      const campos = {
        razao_social: razao.slice(0, 200),
        cnpj,
        cnpjs_extras: extras,
        email,
        telefone: limpo(data.telefone),
        contato: limpo(data.contato),
        user_id: userId,
        ativo: true,
        aprovado_em: new Date().toISOString(),
      };
      const { data: peloLogin } = await sa
        .from("transportadoras")
        .select("id")
        .eq("user_id", userId)
        .limit(1);
      const { data: peloEmail } = await sa
        .from("transportadoras")
        .select("id")
        .eq("email", email)
        .is("user_id", null)
        .limit(1);
      const id = (
        ((peloLogin ?? []) as { id: string }[])[0] ?? ((peloEmail ?? []) as { id: string }[])[0]
      )?.id;
      const res = id
        ? await sa.from("transportadoras").update(campos).eq("id", id).select("id").single()
        : await sa.from("transportadoras").insert(campos).select("id").single();
      if (res.error) throw new Error(res.error.message);
      await vincularLogin(sa, String((res.data as { id: string }).id), userId, email);
      return { ok: true, aviso };
    }

    const userId = await criarLogin(sa, email, senha, limpo(data.nome));
    if (!userId) throw new Error("Este e-mail já tem cadastro.");
    const paginas = (data.paginas ?? []).filter((p) => typeof p === "string").slice(0, 40);
    if (paginas.length) {
      const { error } = await sa.from("page_permissions").upsert(
        paginas.map((p) => ({ user_id: userId, page_key: p, allowed: true })),
        { onConflict: "user_id,page_key" },
      );
      if (error) throw new Error(error.message);
    }
    if (limpo(data.nome)) {
      await sa
        .from("profiles")
        .update({ display_name: limpo(data.nome) })
        .eq("id", userId);
    }
    return { ok: true, aviso: "Usuário criado. Envie o e-mail e a senha para a pessoa." };
  });

/** Libera, suspende ou corrige o cadastro de uma transportadora. */
export const atualizarTransportadoraAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      ativo?: boolean;
      razao_social?: string;
      cnpj?: string;
      cnpjs_extras?: string;
      telefone?: string;
      contato?: string;
      /** troca também o login (e-mail) da transportadora */
      email?: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const sa = await admin();
    const { data: t, error: e1 } = await sa
      .from("transportadoras")
      .select("id, user_id, aprovado_em, email")
      .eq("id", data.id)
      .maybeSingle();
    if (e1) throw new Error(e1.message);
    if (!t) throw new Error("Transportadora não encontrada.");
    const campos: Record<string, unknown> = {};
    if (data.ativo !== undefined) {
      campos["ativo"] = data.ativo;
      if (data.ativo && !t.aprovado_em) campos["aprovado_em"] = new Date().toISOString();
    }
    if (data.razao_social !== undefined) {
      const r = limpo(data.razao_social);
      if (!r) throw new Error("Informe a razão social.");
      campos["razao_social"] = r;
    }
    if (data.cnpj !== undefined) campos["cnpj"] = validaCnpj(data.cnpj, false);
    if (data.cnpjs_extras !== undefined) campos["cnpjs_extras"] = validaCnpjs(data.cnpjs_extras);
    if (data.telefone !== undefined) campos["telefone"] = limpo(data.telefone);
    if (data.contato !== undefined) campos["contato"] = limpo(data.contato);
    if (data.email !== undefined) {
      const novo = String(data.email).trim().toLowerCase();
      if (!emailValido(novo)) throw new Error("Informe um e-mail válido.");
      if (novo !== String(t.email ?? "").toLowerCase()) {
        if (t.user_id) {
          // login novo já confirmado; a senha continua a mesma
          const { error: eu } = await sa.auth.admin.updateUserById(t.user_id, {
            email: novo,
            email_confirm: true,
          });
          if (eu) {
            if (/already|registered|exists/i.test(eu.message))
              throw new Error("Este e-mail já é usado por outro login.");
            throw new Error(eu.message);
          }
          await sa.from("profiles").update({ email: novo }).eq("id", t.user_id);
          await sa.from("transportadora_usuarios").update({ email: novo }).eq("user_id", t.user_id);
        }
        campos["email"] = novo;
      }
    }
    const { error } = await sa.from("transportadoras").update(campos).eq("id", data.id);
    if (error) throw new Error(error.message);
    // ao liberar, garante o e-mail confirmado (acessos antigos criados por convite)
    if (data.ativo) {
      const { data: ls } = await sa
        .from("transportadora_usuarios")
        .select("user_id")
        .eq("transportadora_id", data.id);
      const ids = new Set(((ls ?? []) as { user_id: string }[]).map((x) => x.user_id));
      if (t.user_id) ids.add(t.user_id);
      for (const uid of ids) await sa.auth.admin.updateUserById(uid, { email_confirm: true });
    }
    return { ok: true };
  });

/** Administrador define uma nova senha (e confirma o e-mail). */
export const definirSenhaUsuario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; senha: string }) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const senha = validaSenha(data.senha);
    const sa = await admin();
    const { error } = await sa.auth.admin.updateUserById(data.userId, {
      password: senha,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);
    await sa
      .from("pedidos_senha")
      .update({ atendido_em: new Date().toISOString(), atendido_por: context.userId })
      .eq("user_id", data.userId)
      .is("atendido_em", null);
    return { ok: true };
  });

/* ------------------------------ Esqueci minha senha ------------------------------ */

/**
 * Registra o pedido de nova senha (tela de login). Responde sempre "ok", exista ou não
 * o e-mail, para não revelar quem tem cadastro.
 */
export const pedirNovaSenha = createServerFn({ method: "POST" })
  .inputValidator((input: { email: string }) => input)
  .handler(async ({ data }) => {
    const email = String(data.email ?? "")
      .trim()
      .toLowerCase();
    if (!emailValido(email)) throw new Error("Informe um e-mail válido.");
    const sa = await admin();
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count: total } = await sa
      .from("pedidos_senha")
      .select("id", { count: "exact", head: true })
      .gte("criado_em", desde);
    if ((total ?? 0) >= 200) throw new Error("Muitos pedidos hoje. Fale com a Vila Nova.");
    const { count: meus } = await sa
      .from("pedidos_senha")
      .select("id", { count: "exact", head: true })
      .eq("email", email)
      .is("atendido_em", null);
    if ((meus ?? 0) > 0) return { ok: true };
    const u = await usuarioPorEmail(sa, email);
    if (u) await sa.from("pedidos_senha").insert({ email, user_id: u.id });
    return { ok: true };
  });

export interface PedidoSenha {
  id: string;
  email: string;
  user_id: string | null;
  criado_em: string;
  nome: string | null;
}

export const listPedidosSenha = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigeAdmin(context);
    const sa = await admin();
    const { data, error } = await sa
      .from("pedidos_senha")
      .select("id, email, user_id, criado_em")
      .is("atendido_em", null)
      .order("criado_em", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as Omit<PedidoSenha, "nome">[];
    const ids = linhas.map((l) => l.user_id).filter(Boolean) as string[];
    const nomes = new Map<string, string>();
    if (ids.length) {
      const { data: t } = await sa
        .from("transportadora_usuarios")
        .select("user_id, transportadoras(razao_social)")
        .in("user_id", ids);
      for (const x of (t ?? []) as {
        user_id: string;
        transportadoras: { razao_social: string } | null;
      }[])
        if (x.transportadoras) nomes.set(x.user_id, x.transportadoras.razao_social);
    }
    return linhas.map<PedidoSenha>((l) => ({
      ...l,
      nome: l.user_id ? (nomes.get(l.user_id) ?? null) : null,
    }));
  });

export const dispensarPedidoSenha = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const sa = await admin();
    const { error } = await sa
      .from("pedidos_senha")
      .update({ atendido_em: new Date().toISOString(), atendido_por: context.userId })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------ Vários logins por transportadora ------------------------------ */

/** Cria mais um login (e-mail) para a transportadora, já confirmado. */
export const adicionarLoginTransportadora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { transportadoraId: string; email: string; senha: string }) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const email = String(data.email ?? "")
      .trim()
      .toLowerCase();
    if (!emailValido(email)) throw new Error("Informe um e-mail válido.");
    const senha = validaSenha(data.senha);
    const sa = await admin();
    const { data: t } = await sa
      .from("transportadoras")
      .select("id, razao_social")
      .eq("id", data.transportadoraId)
      .maybeSingle();
    if (!t) throw new Error("Transportadora não encontrada.");
    let userId = await criarLogin(sa, email, senha, (t as { razao_social: string }).razao_social);
    let aviso = "Login criado. Envie o e-mail e a senha para a pessoa.";
    if (!userId) {
      const existente = await usuarioPorEmail(sa, email);
      if (!existente) throw new Error("Não foi possível criar o login.");
      const [{ data: interno }, { data: admins }] = await Promise.all([
        sa.from("page_permissions").select("id").eq("user_id", existente.id).limit(1),
        sa.from("user_roles").select("id").eq("user_id", existente.id).eq("role", "admin").limit(1),
      ]);
      if ((interno ?? []).length || (admins ?? []).length)
        throw new Error("Este e-mail é de um usuário interno: use outro e-mail.");
      userId = existente.id;
      await sa.auth.admin.updateUserById(userId, { password: senha, email_confirm: true });
      aviso = "Este e-mail já tinha login: ele foi ligado à transportadora e a senha foi trocada.";
    }
    await vincularLogin(sa, data.transportadoraId, userId, email);
    return { ok: true, aviso };
  });

/** Troca o e-mail de um login da transportadora (a senha continua a mesma). */
export const alterarEmailLogin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string; email: string }) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    const novo = String(data.email ?? "")
      .trim()
      .toLowerCase();
    if (!emailValido(novo)) throw new Error("Informe um e-mail válido.");
    const sa = await admin();
    const { data: v } = await sa
      .from("transportadora_usuarios")
      .select("transportadora_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!v) throw new Error("Login não encontrado.");
    const { error } = await sa.auth.admin.updateUserById(data.userId, {
      email: novo,
      email_confirm: true,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message))
        throw new Error("Este e-mail já é usado por outro login.");
      throw new Error(error.message);
    }
    await sa.from("transportadora_usuarios").update({ email: novo }).eq("user_id", data.userId);
    await sa.from("profiles").update({ email: novo }).eq("id", data.userId);
    // login principal: o cadastro acompanha o e-mail
    await sa.from("transportadoras").update({ email: novo }).eq("user_id", data.userId);
    return { ok: true };
  });

/** Remove um login da transportadora (o login é excluído e deixa de entrar no sistema). */
export const removerLoginTransportadora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { userId: string }) => input)
  .handler(async ({ data, context }) => {
    await exigeAdmin(context);
    if (data.userId === context.userId) throw new Error("Você não pode remover o próprio login.");
    const sa = await admin();
    const { data: v } = await sa
      .from("transportadora_usuarios")
      .select("transportadora_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!v) throw new Error("Login não encontrado.");
    const tid = (v as { transportadora_id: string }).transportadora_id;
    await sa.from("transportadora_usuarios").delete().eq("user_id", data.userId);
    // se era o principal, passa para outro login (ou fica sem)
    const { data: t } = await sa
      .from("transportadoras")
      .select("user_id")
      .eq("id", tid)
      .maybeSingle();
    if ((t as { user_id: string | null } | null)?.user_id === data.userId) {
      const { data: outro } = await sa
        .from("transportadora_usuarios")
        .select("user_id, email")
        .eq("transportadora_id", tid)
        .order("created_at")
        .limit(1);
      const o = ((outro ?? []) as { user_id: string; email: string | null }[])[0];
      await sa
        .from("transportadoras")
        .update({ user_id: o?.user_id ?? null, ...(o?.email ? { email: o.email } : {}) })
        .eq("id", tid);
    }
    const { error } = await sa.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
