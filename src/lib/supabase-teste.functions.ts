/**
 * Teste da conexão com o Supabase configurado no .env (somente leitura).
 * Devolve só o endereço e o resultado de cada teste — nunca as chaves.
 */
import { createServerFn } from "@tanstack/react-start";

type Teste = { nome: string; status: number | string; ok: boolean; detalhe: string; ms: number };

export const statusSupabase = createServerFn({ method: "GET" }).handler(async () => {
  const { garanteAcessoWk } = await import("./wk-acesso.server");
  await garanteAcessoWk();
  const { envServidor } = await import("./env.server");
  const { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } =
    await import("@/integrations/supabase/public-config");

  const urlEnv = envServidor("SUPABASE_URL") || envServidor("VITE_SUPABASE_URL");
  const url = (urlEnv || PUBLIC_SUPABASE_URL).replace(/\/+$/, "");
  const chavePublica =
    envServidor("SUPABASE_PUBLISHABLE_KEY") ||
    envServidor("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    envServidor("SUPABASE_ANON_KEY") ||
    envServidor("VITE_SUPABASE_ANON_KEY");
  const chaveServico = envServidor("SUPABASE_SERVICE_ROLE_KEY");
  const publica =
    chavePublica ||
    (urlEnv && urlEnv !== PUBLIC_SUPABASE_URL ? "" : PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  async function testa(nome: string, caminho: string, chave: string): Promise<Teste> {
    const t0 = Date.now();
    if (!chave)
      return { nome, status: "—", ok: false, detalhe: "chave não definida no .env", ms: 0 };
    try {
      const headers: Record<string, string> = { apikey: chave };
      // chaves antigas (JWT) também vão no Authorization
      if (chave.split(".").length === 3) headers["Authorization"] = `Bearer ${chave}`;
      const r = await fetch(url + caminho, { headers, signal: AbortSignal.timeout(15_000) });
      const txt = (await r.text()).slice(0, 300);
      let detalhe = r.ok ? "OK" : txt;
      try {
        const j = JSON.parse(txt);
        if (!r.ok) detalhe = j.message || j.msg || j.error_description || j.error || txt;
        if (j.code === "exceed_egress_quota" || /quota|restrict/i.test(txt)) detalhe = `${detalhe}`;
      } catch {
        /* resposta não-JSON */
      }
      return {
        nome,
        status: r.status,
        ok: r.ok,
        detalhe: String(detalhe).slice(0, 300),
        ms: Date.now() - t0,
      };
    } catch (e) {
      return {
        nome,
        status: "erro",
        ok: false,
        detalhe: e instanceof Error ? e.message : String(e),
        ms: Date.now() - t0,
      };
    }
  }

  const testes = [
    await testa("Auth (login) — chave pública", "/auth/v1/health", publica),
    await testa("Banco (REST) — chave pública", "/rest/v1/", publica),
    await testa("Banco (REST) — service_role", "/rest/v1/", chaveServico),
    await testa("Auth admin — service_role", "/auth/v1/admin/users?per_page=1", chaveServico),
  ];

  return {
    host: new URL(url).host,
    urlVemDe: urlEnv ? "do .env" : "padrão do código (projeto antigo)",
    chaves: {
      publica: chavePublica ? "definida no .env" : publica ? "padrão do código" : "vazia",
      servico: chaveServico ? "definida no .env" : "vazia",
    },
    testes,
  };
});
